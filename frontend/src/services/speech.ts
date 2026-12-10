/**
 * Native speech recognition — the mic that works on the phone.
 *
 * VERIFIED PROBLEM (round 3): the in-app mic button, the home-screen
 * widget and the notification Speak action all funnel into
 * `useSpeechRecognition`, which on native uses
 * @capacitor-community/speech-recognition (Android's SpeechRecognizer,
 * fa-IR, no popup). Android System WebView does NOT expose SpeechRecognition
 * (a Chrome-only API), so the native plugin is the only listen path on
 * the phone. RECORD_AUDIO was already in the Android manifest.
 *
 * ROUND 4 DIAGNOSIS — why start() hangs forever on Mahdi's Samsung
 * (verified against the installed @capacitor-community/speech-recognition
 * v7.0.1 sources in .verify-overhaul/frontend/node_modules):
 *
 * 1. `start()` resolves as soon as the native `startListening()` call is
 *    INVOICED, not when listening begins. With `partialResults: true`
 *    the plugin's `beginListening()` calls `call.resolve()` right after
 *    `startListening()` returns. Only the `listeningState: "started"`
 *    event (from `onBeginningOfSpeech`) proves the recognizer is alive.
 *    Round 3 treated a resolved start as "listening" — a hung service
 *    left the UI thinking it was listening until the 8s watchdog fired
 *    the generic "Voice input failed. Try again."
 * 2. Two silent-death paths where JS hears NOTHING: (a) `startListening()`
 *    returns but the service never calls back — a zombie bind, no
 *    onReady / onBeginningOfSpeech / onError; (b) `onError` fires after
 *    the call was already resolved, so the reject is dropped and NO
 *    "stopped" event is sent. Both end in the watchdog.
 * 3. The plugin's `stop()` NEVER resolves its PluginCall on the success
 *    path (no `call.resolve()` in `stop()`), so awaiting it hangs
 *    forever. Callers must fire-and-forget it.
 * 4. `beginListening()` destroys and recreates the SpeechRecognizer on
 *    EVERY start — the prime suspect for the zombie bind on Samsung.
 * 5. `getSupportedLanguages()` broadcasts to the Google app
 *    (`com.google.android.googlequicksearchbox`). If that app is
 *    missing/disabled the broadcast never returns and the promise hangs
 *    — so the probe below always runs it behind a timeout.
 * 6. `release()` used to only remove JS listeners and never stopped the
 *    native recognizer. A zombied session stayed hot, so the next start
 *    could hit ERROR_RECOGNIZER_BUSY and hang again. It now stops the
 *    recognizer FIRST (fire-and-forget), then removes the listeners.
 *
 * The hook owns the "started" gate and the watchdog; this service only
 * reports the facts (permission / availability / service probe) and
 * translates plugin failures into codes.
 *
 * ROUND 12 — on-device recognition, no server fallback: every start
 * passes `preferOffline: true` (RecognizerIntent.EXTRA_PREFER_OFFLINE,
 * added to the plugin by the patch in frontend/patches/), so speech
 * is recognised on the phone whenever the language's offline pack is
 * installed. The round-9 server transcription fallback (record audio,
 * POST /voice/transcribe) is DELETED: audio never leaves the device
 * for transcription. When on-device recognition is unavailable for
 * the language (no offline pack), the recognizer's network-class
 * errors map to "offline-unavailable" and the notice names the fix —
 * download the offline pack, or type (typing works fully offline).
 * Whether fa-IR recognition works in airplane mode on Mahdi's phone
 * is what the airplane-mode test plan verifies; the listing/Data
 * Safety wording follows that result.
 *
 * The real plugin is loaded lazily (dynamic import) so this module is
 * importable in a plain Node test: tests inject a stub plugin through
 * createNativeSpeech() and never touch the native recognizer.
 */

export type SpeechErrorCode =
  | "unsupported"
  | "not-allowed"
  | "no-speech"
  | "audio-capture"
  | "network"
  | "language-not-supported"
  | "aborted"
  | "stalled"
  | "service-missing"
  | "unknown"
  /** Round 12 — on-device recognition is not available for this
      language on this phone: the recognizer was asked to prefer
      offline (EXTRA_PREFER_OFFLINE) and still reported a network
      failure, so the offline language pack is missing. The notice
      names the fix (download the pack, or type). There is NO
      server transcription fallback any more — audio never leaves
      the device for transcription. */
  | "offline-unavailable";

export type NativeSpeechPermissionState = "prompt" | "denied" | "granted";

/** The only surface this module needs from the native plugin. */
export type NativeSpeechPlugin = {
  available: () => Promise<{ available: boolean }>;
  checkPermissions: () => Promise<{
    speechRecognition: NativeSpeechPermissionState;
  }>;
  requestPermissions: () => Promise<{
    speechRecognition: NativeSpeechPermissionState;
  }>;
  /** Broadcasts to the Google app; may hang forever if it is missing. */
  getSupportedLanguages?: () => Promise<{ languages: string[] }>;
  start: (options: {
    language?: string;
    maxResults?: number;
    prompt?: string;
    popup?: boolean;
    partialResults?: boolean;
    /** Round 12 — ask the recognizer to stay on-device
        (RecognizerIntent.EXTRA_PREFER_OFFLINE, added to the
        plugin by the patch in frontend/patches/). */
    preferOffline?: boolean;
  }) => Promise<{ matches?: string[] }>;
  stop: () => Promise<void>;
  addListener: {
    (event: "partialResults", cb: (data: { matches: string[] }) => void): Promise<{
      remove: () => Promise<void>;
    }>;
    (event: "listeningState", cb: (data: { status: "started" | "stopped" }) => void): Promise<{
      remove: () => Promise<void>;
    }>;
    /**
     * Round 11 — the patched plugin emits this when the recognizer
     * dies mid-session (onError). Unpatched, onError only rejects
     * the already-resolved start call, so JS never hears about it.
     * `error` is the plugin's own message (see getErrorText);
     * `code` is the SpeechRecognizer error constant.
     */
    (event: "recognitionError", cb: (data: { error: string; code: number }) => void): Promise<{
      remove: () => Promise<void>;
    }>;
  };
};

export type NativeSpeechCallbacks = {
  /** A session started (speech began). */
  onStarted: () => void;
  /** Live text — interim and final matches both arrive here. */
  onPartial: (text: string) => void;
  /** The last partial text, committed as final when the session ends. */
  onFinal: (text: string) => void;
  /** The session ended (utterance done, or an error ended it). */
  onStopped: (hadText: boolean) => void;
  /**
   * Round 11 — the recognizer died mid-session (the patched
   * plugin's "recognitionError" event). Fires after onStarted, so
   * the session was live: the hook must name the failure instead
   * of going silent. (Round 12: there is no server recorder to
   * fall back to — the named cause is the whole answer, with
   * typing as the always-available path.)
   */
  onError: (code: SpeechErrorCode) => void;
};

export type NativeSpeechStartResult =
  | { ok: true }
  | { ok: false; code: SpeechErrorCode };

/**
 * Merge a late final transcript into the committed finals.
 *
 * Partials are PREFIXES, not deltas: the final onResults text is the
 * COMPLETE utterance, so when it starts with the interim text already
 * committed, the committed prefix is REPLACED, not appended — otherwise
 * the user gets "hello hello world". When the late text is unrelated,
 * it is appended; when it is already there, nothing changes.
 */
export function mergeLateFinal(
  base: string,
  committedPartial: string,
  late: string,
): string {
  const clean = late.trim();
  if (!clean) return base;
  const committed = committedPartial.trim();
  const trimmedBase = base.trimEnd();
  if (
    committed &&
    trimmedBase.endsWith(committed) &&
    clean.startsWith(committed)
  ) {
    const stripped = trimmedBase
      .slice(0, trimmedBase.length - committed.length)
      .trimEnd();
    return stripped ? `${stripped} ${clean}` : clean;
  }
  if (trimmedBase.endsWith(clean)) return base;
  return trimmedBase ? `${trimmedBase} ${clean}` : clean;
}

/** One-time probe of the on-device recognition service. */
export type SpeechServiceProbe = {
  /** SpeechRecognizer.isRecognitionAvailable() on the device. */
  available: boolean;
  /** RECORD_AUDIO grant state at probe time (no request is made). */
  permission: NativeSpeechPermissionState;
  /** The Google recognition service behind getSupportedLanguages(). */
  googleService: "ok" | "missing" | "timeout" | "unchecked";
  /** Languages the service reports, when the call returned. */
  languages: string[];
};

export type NativeSpeechDeps = {
  /**
   * Loads the plugin. The promise MUST fulfill with the WRAPPER
   * `{ plugin }`, never with the plugin proxy itself — see
   * ensurePlugin: a promise fulfilling with the Capacitor proxy
   * hangs every awaiter forever.
   */
  loadPlugin: () => Promise<{ plugin: NativeSpeechPlugin | null }>;
  /** Probe timeout for the Google-app broadcast. Default 5000 ms. */
  probeTimeoutMs?: number;
};

function mapStartError(message: string): SpeechErrorCode {
  const text = message.toLowerCase();
  if (/insufficient permissions|permission/i.test(text)) return "not-allowed";
  // Round 12: a network failure after EXTRA_PREFER_OFFLINE means
  // on-device recognition is not available for this language on
  // this phone (no offline pack) — name that, not a generic
  // "needs network", and never fall back to a server.
  if (/network|server error/i.test(text)) return "offline-unavailable";
  if (/no match|no speech/i.test(text)) return "no-speech";
  if (/audio/i.test(text)) return "audio-capture";
  if (/busy|recognizer/i.test(text)) return "unknown";
  return "unknown";
}

/**
 * Map a SpeechRecognizer error constant (the patched plugin's
 * "recognitionError" event carries it as `code`) to a
 * SpeechErrorCode. The numeric code is authoritative; the
 * message text is only a fallback for unknown codes.
 *
 * Round 12: with EXTRA_PREFER_OFFLINE set, the network-class
 * errors (ERROR_NETWORK_TIMEOUT 1, ERROR_NETWORK 2,
 * ERROR_SERVER 4 — the service's cloud backend failed) all mean
 * the same thing to the user: on-device recognition is not
 * available for this language on this phone yet. They map to
 * "offline-unavailable", whose notice names the fix (download
 * the offline language pack, or type — typing works offline).
 */
export function mapRecognitionError(
  code: number,
  message: string,
): SpeechErrorCode {
  switch (code) {
    case 1: // ERROR_NETWORK_TIMEOUT
    case 2: // ERROR_NETWORK
    case 4: // ERROR_SERVER
      return "offline-unavailable";
    case 3: // ERROR_AUDIO
      return "audio-capture";
    case 6: // ERROR_SPEECH_TIMEOUT
    case 7: // ERROR_NO_MATCH
      return "no-speech";
    case 9: // ERROR_INSUFFICIENT_PERMISSIONS
      return "not-allowed";
    default:
      return mapStartError(message ?? "");
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([
    p,
    new Promise<"timeout">((resolve) =>
      setTimeout(() => resolve("timeout"), ms),
    ),
  ]);
}

export function createNativeSpeech(deps: NativeSpeechDeps) {
  let pluginPromise: Promise<{ plugin: NativeSpeechPlugin | null }> | null = null;
  let listeners: Array<{ remove: () => Promise<void> }> = [];
  let lastText = "";
  let sessionHadText = false;
  let probePromise: Promise<SpeechServiceProbe> | null = null;
  let probeCache: SpeechServiceProbe | null = null;

  /**
   * Load the plugin once. THE TRAP (root cause of the mic failing
   * in rounds 3–8, found in round 9): the load promise fulfills
   * with the Capacitor plugin PROXY, and a promise must NEVER
   * fulfill with a proxy — awaiting it hangs forever, because
   * promise assimilation calls proxy.then, which Capacitor routes
   * to a non-existent native method
   * ("SpeechRecognition.then() is not implemented on android").
   * Every `await ensurePlugin()` hung in that call, the native
   * start never ran, and only the 8s watchdog ever fired.
   * The conversion happens at the load boundary
   * (loadNativeSpeechPlugin fulfills with the plain wrapper
   * `{ plugin }`), so this promise fulfills with a plain object,
   * which is safe to await. Callers unwrap with
   * `const { plugin: native } = await ensurePlugin();`
   */
  async function ensurePlugin(): Promise<{
    plugin: NativeSpeechPlugin | null;
  }> {
    if (!pluginPromise) {
      pluginPromise = deps.loadPlugin();
    }
    return pluginPromise;
  }

  async function releaseListeners(): Promise<void> {
    const handles = listeners;
    listeners = [];
    for (const handle of handles) {
      await handle.remove().catch(() => undefined);
    }
  }

  /**
   * Probe the on-device recognition service without asking for anything.
   * Cached: the Google-app broadcast is slow and can hang, so it runs
   * once per service behind a timeout and the result is reused.
   */
  async function probe(): Promise<SpeechServiceProbe> {
    if (probeCache) return probeCache;
    if (probePromise) return probePromise;
    probePromise = (async () => {
      const { plugin: native } = await ensurePlugin();
      if (!native) {
        probeCache = {
          available: false,
          permission: "denied",
          googleService: "missing",
          languages: [],
        };
        return probeCache;
      }
      let available = false;
      try {
        available = (await native.available()).available;
      } catch {
        available = false;
      }
      let permission: NativeSpeechPermissionState = "denied";
      try {
        permission = (await native.checkPermissions()).speechRecognition;
      } catch {
        permission = "denied";
      }
      let googleService: SpeechServiceProbe["googleService"] = "unchecked";
      let languages: string[] = [];
      if (typeof native.getSupportedLanguages === "function") {
        const result = await withTimeout(
          native.getSupportedLanguages().catch(() => null),
          deps.probeTimeoutMs ?? 5000,
        );
        if (result === "timeout") {
          googleService = "timeout";
        } else if (result && Array.isArray(result.languages)) {
          googleService = "ok";
          languages = result.languages;
        } else {
          googleService = "missing";
        }
      }
      probeCache = { available, permission, googleService, languages };
      return probeCache;
    })();
    return probePromise;
  }

  /**
   * Start one native listening session. Safe to call again to restart
   * (listeners are registered once per service instance). Returns
   * "unsupported" when there is no recognizer — the caller then tries
   * Web Speech, which reports "unsupported" in a WebView. Any other
   * failure is reported with its own code.
   *
   * NOTE: a resolved start does NOT mean listening began — only the
   * `listeningState: "started"` event proves it. The hook gates on
   * that event; a start that never fires it is a "stalled" error.
   */
  async function start(
    language: string,
    callbacks: NativeSpeechCallbacks,
  ): Promise<NativeSpeechStartResult> {
    const { plugin: native } = await ensurePlugin();
    if (!native) return { ok: false, code: "unsupported" };

    try {
      let permission = await native.checkPermissions();
      if (permission.speechRecognition !== "granted") {
        permission = await native.requestPermissions();
      }
      if (permission.speechRecognition !== "granted") {
        return { ok: false, code: "not-allowed" };
      }
      const { available } = await native.available();
      if (!available) return { ok: false, code: "unsupported" };
    } catch {
      return { ok: false, code: "unsupported" };
    }

    lastText = "";
    sessionHadText = false;
    if (listeners.length === 0) {
      try {
        listeners.push(
          await native.addListener("partialResults", ({ matches }) => {
            const text = (matches?.[0] ?? "").trim();
            if (!text) return;
            lastText = text;
            sessionHadText = true;
            callbacks.onPartial(text);
          }),
          await native.addListener("listeningState", ({ status }) => {
            if (status === "started") {
              callbacks.onStarted();
              return;
            }
            if (lastText) callbacks.onFinal(lastText);
            const hadText = sessionHadText;
            lastText = "";
            sessionHadText = false;
            callbacks.onStopped(hadText);
          }),
          // Round 11 — the mid-session error channel. The plugin
          // only emits this when patched (see patches/); on an
          // unpatched plugin this listener simply never fires and
          // behaviour is unchanged.
          await native.addListener("recognitionError", ({ error, code }) => {
            callbacks.onError(mapRecognitionError(code ?? 0, error ?? ""));
          }),
        );
      } catch {
        await releaseListeners();
        return { ok: false, code: "unsupported" };
      }
    }

    try {
      // No popup: hands-free means no Google dialog in the way.
      // partialResults: live text while talking, final matches too.
      // preferOffline (round 12): recognition stays on the phone
      // whenever the device has the language's offline pack; if
      // it does not, the recognizer reports a network-class
      // error and the user is told honestly — audio is never
      // sent to a server for transcription.
      await native.start({
        language,
        maxResults: 1,
        popup: false,
        partialResults: true,
        preferOffline: true,
      });
    } catch (error) {
      return {
        ok: false,
        code: mapStartError(error instanceof Error ? error.message : String(error ?? "")),
      };
    }
    return { ok: true };
  }

  async function stop(): Promise<void> {
    const { plugin: native } = await ensurePlugin();
    if (!native) return;
    // The plugin's stop() NEVER resolves its PluginCall on the success
    // path — never await it, fire and forget. The "stopped" event (or
    // the hook's own commit) settles the transcript.
    void native.stop().catch(() => undefined);
  }

  async function release(): Promise<void> {
    const { plugin: native } = await ensurePlugin();
    if (native) {
      // Stop the native recognizer FIRST (fire-and-forget — it never
      // settles), otherwise a zombied session stays hot and the next
      // start can hit ERROR_RECOGNIZER_BUSY.
      void native.stop().catch(() => undefined);
    }
    lastText = "";
    sessionHadText = false;
    await releaseListeners();
  }

  /**
   * Read back the last matches[0] any partialResults event delivered
   * and clear it. The final onResults matches arrive as a
   * partialResults event AFTER the user stops — after the hook's
   * generation guard rightly stopped listening to the session's
   * callbacks — so the finished utterance is harvested through this
   * instead of being lost. Returns "" when nothing arrived.
   */
  function takeLastText(): string {
    const text = lastText;
    lastText = "";
    return text;
  }

  return { start, stop, release, probe, takeLastText };
}

/** The real plugin, loaded only on demand (never on the web). */
/**
 * Load the native plugin module. Fulfills with the plain wrapper
 * `{ plugin }` — NEVER with the plugin proxy itself: a promise
 * fulfilling with the Capacitor proxy hangs every awaiter forever
 * (promise assimilation calls proxy.then, which Capacitor routes
 * to a non-existent native method — "SpeechRecognition.then() is
 * not implemented on android"; that hang was the root cause of the
 * mic failing in rounds 3–8). The conversion happens here, in a
 * .then() callback on the module import: .then() receives the
 * module (and the proxy inside it) as plain arguments, with no
 * assimilation, and this promise fulfills with the wrapper object.
 */
export function loadNativeSpeechPlugin(): Promise<{
  plugin: NativeSpeechPlugin | null;
}> {
  return import("@capacitor-community/speech-recognition").then(
    (mod) => ({
      plugin: mod.SpeechRecognition as unknown as NativeSpeechPlugin,
    }),
    () => ({ plugin: null }),
  );
}

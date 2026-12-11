#!/usr/bin/env node
/**
 * Native speech service tests — runs in plain Node, no phone needed.
 *
 * Compiles frontend/src/services/speech.ts with the repo's tsc, then
 * exercises createNativeSpeech() with a stub plugin:
 *  - happy path: permission granted + recognizer available -> start is
 *    called with fa-IR, popup false, partialResults true; partial
 *    results arrive live; a stopped session commits the last text as
 *    final;
 *  - permission denied -> not-allowed, start never called;
 *  - permission prompt -> requested, granted -> starts;
 *  - recognizer unavailable / plugin missing -> unsupported;
 *  - start rejecting with a network message -> network code;
 *  - restart on the same service registers listeners only once;
 *  - stop() ends the session, release() removes the listeners.
 *  - round 4: probe() reports the on-device service (Google app
 *    present/missing/timeout, languages) and is cached; stop() never
 *    waits for the plugin's stop() (it never resolves); release()
 *    stops the recognizer before removing the listeners.
 *  - round 7: takeLastText() reads back the final onResults text that
 *    arrives as a late partialResults event after stop(); mergeLateFinal()
 *    replaces (never duplicates) a committed interim when the final
 *    text extends it.
 *  - round 9: the plugin is a Capacitor proxy — start() and probe()
 *    must settle instead of hanging on it (awaiting a proxy hangs
 *    forever; that was the root cause of the mic failing in rounds
 *    3–8 — see ensurePlugin in speech.ts).
 *  - round 11: the patched plugin's "recognitionError" event (the
 *    mid-session error channel) reaches onError with the mapped
 *    code; the listener is registered exactly once.
 *  - round 12: every start prefers on-device recognition
 *    (preferOffline); network-class recognizer errors map to
 *    "offline-unavailable" (no offline pack), never to a server
 *    fallback; and a source guard proves the server transcription
 *    path is deleted (no transcribeAudio / serverTranscription /
 *    "/voice/transcribe" call anywhere in the app sources).
 *
 * Usage (from the frontend verification copy):
 *   node scripts/test-speech.mjs
 * Exit code 0 = all cases pass.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const serviceTs = join(here, "..", "src", "services", "speech.ts");
const outDir = mkdtempSync(join(tmpdir(), "echomind-speech-test-"));

const tsc = join(here, "..", "node_modules", ".bin", "tsc");
const compiled = spawnSync(
  tsc,
  [
    serviceTs,
    "--module",
    "commonjs",
    "--target",
    "es2020",
    "--moduleResolution",
    "node",
    "--esModuleInterop",
    "--skipLibCheck",
    "--outDir",
    outDir,
  ],
  { encoding: "utf-8" },
);
if (compiled.status !== 0) {
  console.error(compiled.stdout, compiled.stderr);
  throw new Error("tsc failed to compile speech.ts");
}

const { createNativeSpeech, mergeLateFinal, mapRecognitionError } = await import(join(outDir, "speech.js"));

function stubPlugin(overrides = {}) {
  const listeners = { partialResults: [], listeningState: [], recognitionError: [] };
  const calls = { start: [], stop: 0, removed: 0, available: 0 };
  const state = {
    permission: "granted",
    requestResult: "granted",
    available: true,
    startError: null,
    languages: ["fa-IR", "en-GB"],
    languagesHang: false,
  };
  return {
    listeners,
    calls,
    state,
    plugin: {
      available: async () => {
        calls.available += 1;
        return { available: state.available };
      },
      checkPermissions: async () => ({
        speechRecognition: state.permission,
      }),
      requestPermissions: async () => ({
        speechRecognition: state.requestResult,
      }),
      getSupportedLanguages: async () => {
        if (state.languagesHang) return new Promise(() => {});
        return { languages: state.languages };
      },
      start: async (options) => {
        calls.start.push(options);
        if (state.startError) throw new Error(state.startError);
        return {};
      },
      stop: async () => {
        calls.stop += 1;
      },
      addListener: async (event, cb) => {
        listeners[event].push(cb);
        return {
          remove: async () => {
            calls.removed += 1;
          },
        };
      },
    },
    firePartial: (text) => {
      for (const cb of listeners.partialResults) cb({ matches: [text] });
    },
    fireState: (status) => {
      for (const cb of listeners.listeningState) cb({ status });
    },
    // Round 11 — the patched plugin's mid-session error event.
    fireError: (error, code = 0) => {
      for (const cb of listeners.recognitionError) cb({ error, code });
    },
  };
}

function callbacks() {
  const seen = { started: 0, partials: [], finals: [], stopped: [], errors: [] };
  return {
    seen,
    cbs: {
      onStarted: () => {
        seen.started += 1;
      },
      onPartial: (text) => {
        seen.partials.push(text);
      },
      onFinal: (text) => {
        seen.finals.push(text);
      },
      onStopped: (hadText) => {
        seen.stopped.push(hadText);
      },
      onError: (code) => {
        seen.errors.push(code);
      },
    },
  };
}

try {
  // --- happy path --------------------------------------------------------
  {
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { seen, cbs } = callbacks();
    const result = await speech.start("fa-IR", cbs);
    assert.deepEqual(result, { ok: true });
    assert.equal(stub.calls.start.length, 1);
    assert.deepEqual(stub.calls.start[0], {
      language: "fa-IR",
      maxResults: 1,
      popup: false,
      partialResults: true,
      // Round 12: recognition must prefer on-device
      // (EXTRA_PREFER_OFFLINE) on every start.
      preferOffline: true,
    });
    stub.fireState("started");
    assert.equal(seen.started, 1);
    stub.firePartial("برو تو");
    stub.firePartial("برو تو اینستاگرام");
    assert.deepEqual(seen.partials, ["برو تو", "برو تو اینستاگرام"]);
    stub.fireState("stopped");
    assert.deepEqual(seen.finals, ["برو تو اینستاگرام"]);
    assert.deepEqual(seen.stopped, [true]);
  }

  // --- empty session: stopped with no text --------------------------------
  {
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { seen, cbs } = callbacks();
    await speech.start("fa-IR", cbs);
    stub.fireState("stopped");
    assert.deepEqual(seen.finals, []);
    assert.deepEqual(seen.stopped, [false]);
  }

  // --- permission denied ---------------------------------------------------
  {
    const stub = stubPlugin();
    stub.state.permission = "denied";
    stub.state.requestResult = "denied";
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { cbs } = callbacks();
    const result = await speech.start("fa-IR", cbs);
    assert.deepEqual(result, { ok: false, code: "not-allowed" });
    assert.equal(stub.calls.start.length, 0);
  }

  // --- permission prompt -> granted -----------------------------------------
  {
    const stub = stubPlugin();
    stub.state.permission = "prompt";
    stub.state.requestResult = "granted";
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { cbs } = callbacks();
    const result = await speech.start("en-GB", cbs);
    assert.deepEqual(result, { ok: true });
    assert.equal(stub.calls.start[0].language, "en-GB");
  }

  // --- recognizer unavailable / plugin missing ------------------------------
  {
    const stub = stubPlugin();
    stub.state.available = false;
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { cbs } = callbacks();
    assert.deepEqual(await speech.start("fa-IR", cbs), {
      ok: false,
      code: "unsupported",
    });
    assert.equal(stub.calls.start.length, 0);

    const missing = createNativeSpeech({ loadPlugin: async () => ({ plugin: null }) });
    assert.deepEqual(await missing.start("fa-IR", cbs), {
      ok: false,
      code: "unsupported",
    });
  }

  // --- start rejection maps to a code -----------------------------------------
  {
    const stub = stubPlugin();
    stub.state.startError = "Network error";
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { cbs } = callbacks();
    // Round 12: a network failure after preferOffline means
    // on-device recognition is unavailable for this language —
    // never a server fallback.
    assert.deepEqual(await speech.start("fa-IR", cbs), {
      ok: false,
      code: "offline-unavailable",
    });
  }

  // --- restart registers listeners once; stop + release -----------------------
  {
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { cbs } = callbacks();
    await speech.start("fa-IR", cbs);
    await speech.start("fa-IR", cbs);
    assert.equal(stub.listeners.partialResults.length, 1);
    assert.equal(stub.listeners.listeningState.length, 1);
    assert.equal(stub.listeners.recognitionError.length, 1);
    assert.equal(stub.calls.start.length, 2);
    await speech.stop();
    assert.equal(stub.calls.stop, 1);
    await speech.release();
    assert.equal(stub.calls.removed, 3);
  }

  // --- probe: service present, languages reported, cached ---------------------
  {
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
      probeTimeoutMs: 200,
    });
    const probe = await speech.probe();
    assert.deepEqual(probe, {
      available: true,
      permission: "granted",
      googleService: "ok",
      languages: ["fa-IR", "en-GB"],
    });
    const again = await speech.probe();
    assert.equal(again, probe);
    assert.equal(stub.calls.available, 1);
  }

  // --- probe: no getSupportedLanguages -> unchecked ----------------------------
  {
    const stub = stubPlugin();
    delete stub.plugin.getSupportedLanguages;
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
      probeTimeoutMs: 200,
    });
    const probe = await speech.probe();
    assert.equal(probe.googleService, "unchecked");
    assert.deepEqual(probe.languages, []);
  }

  // --- probe: Google app broadcast hangs -> timeout ------------------------------
  {
    const stub = stubPlugin();
    stub.state.languagesHang = true;
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
      probeTimeoutMs: 50,
    });
    const probe = await speech.probe();
    assert.equal(probe.googleService, "timeout");
  }

  // --- probe: plugin missing -> service-missing facts ------------------------------
  {
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: null }),
      probeTimeoutMs: 200,
    });
    const probe = await speech.probe();
    assert.deepEqual(probe, {
      available: false,
      permission: "denied",
      googleService: "missing",
      languages: [],
    });
  }

  // --- stop() never waits for the plugin's stop() (it never resolves) --------------
  {
    const stub = stubPlugin();
    stub.plugin.stop = () => new Promise(() => {});
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { cbs } = callbacks();
    await speech.start("fa-IR", cbs);
    const result = await Promise.race([
      speech.stop().then(() => "returned"),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 300)),
    ]);
    assert.equal(result, "returned");
  }

  // --- release() stops the recognizer before removing listeners ----------------------
  {
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { cbs } = callbacks();
    await speech.start("fa-IR", cbs);
    await speech.release();
    assert.equal(stub.calls.stop, 1);
    assert.equal(stub.calls.removed, 3);
  }

  // --- round 7: takeLastText() harvests the late final -------------------------
  // The plugin delivers the final onResults matches as a partialResults
  // event AFTER stop() — after the hook's generation guard stopped
  // listening. The hook reads it back through takeLastText().
  {
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { seen, cbs } = callbacks();
    await speech.start("fa-IR", cbs);
    stub.firePartial("سلام");
    assert.deepEqual(seen.partials, ["سلام"]);
    await speech.stop();
    // The final result arrives late, after the stop (onResults).
    stub.firePartial("سلام، حقوق مصرف‌کننده من چیست؟");
    assert.equal(
      speech.takeLastText(),
      "سلام، حقوق مصرف‌کننده من چیست؟",
    );
    // Taking clears it — a second harvest finds nothing.
    assert.equal(speech.takeLastText(), "");
    // A fresh start also clears it.
    await speech.start("fa-IR", cbs);
    assert.equal(speech.takeLastText(), "");
  }

  // --- round 7: mergeLateFinal() never duplicates the interim ------------------
  {
    // The final extends the committed interim: replace, not append.
    assert.equal(
      mergeLateFinal("سلام", "سلام", "سلام، حقوق مصرف‌کننده من چیست؟"),
      "سلام، حقوق مصرف‌کننده من چیست؟",
    );
    // The final equals the committed interim: unchanged.
    assert.equal(mergeLateFinal("سلام", "سلام", "سلام"), "سلام");
    // The final is unrelated: appended.
    assert.equal(
      mergeLateFinal(
        "برو تو اینستاگرام",
        "برو تو اینستاگرام",
        "ایمیلم را چک کن",
      ),
      "برو تو اینستاگرام ایمیلم را چک کن",
    );
    // Empty late text: base unchanged.
    assert.equal(mergeLateFinal("سلام", "سلام", ""), "سلام");
    // Empty base: the late text stands alone.
    assert.equal(mergeLateFinal("", "", "سلام"), "سلام");
    // The late text is already the tail: unchanged.
    assert.equal(mergeLateFinal("سلام دنیا", "", "دنیا"), "سلام دنیا");
  }

  // --- round 11: mid-session error channel ("recognitionError") --------
  // ROOT CAUSE of the round-10 phone failures: the native recognizer
  // dies mid-session and the plugin's onError only rejects the
  // already-resolved start call — JS never hears about it, so the
  // session ends in total silence. The patched plugin notifies
  // "recognitionError"; the service must forward it to onError with
  // the mapped code, and register the listener exactly once.
  {
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { seen, cbs } = callbacks();
    await speech.start("fa-IR", cbs);
    assert.equal(stub.listeners.recognitionError.length, 1);
    stub.fireState("started");
    assert.equal(seen.started, 1);
    // The recognizer dies mid-session: the error reaches the hook.
    stub.fireError("Network error", 2);
    assert.deepEqual(seen.errors, ["offline-unavailable"]);
    // A second, unrelated death maps independently.
    stub.fireError("No match", 7);
    assert.deepEqual(seen.errors, ["offline-unavailable", "no-speech"]);
  }

  // --- round 11: error message -> code mapping ---------------------------
  {
    const cases = [
      ["Network timeout", "offline-unavailable"],
      ["Audio recording error", "audio-capture"],
      ["Insufficient permissions", "not-allowed"],
      ["No speech input", "no-speech"],
      ["RecognitionService busy", "unknown"],
      ["Client side error", "unknown"],
      ["Server error", "offline-unavailable"],
      ["Didn't understand, please try again.", "unknown"],
    ];
    for (const [message, code] of cases) {
      const stub = stubPlugin();
      const speech = createNativeSpeech({
        loadPlugin: async () => ({ plugin: stub.plugin }),
      });
      const { seen, cbs } = callbacks();
      await speech.start("fa-IR", cbs);
      stub.fireState("started");
      stub.fireError(message, 0);
      assert.deepEqual(seen.errors, [code], `error "${message}"`);
      await speech.release();
    }
  }

  // --- round 9: the plugin is a Capacitor proxy — awaiting it must not hang ---
  // ROOT CAUSE of the mic failing in rounds 3–8: the load promise
  // fulfilled with the Capacitor plugin proxy, and `await`ing a
  // proxy hangs forever (promise assimilation calls proxy.then,
  // which Capacitor routes to a non-existent native method:
  // "SpeechRecognition.then() is not implemented on android").
  // Every native start hung in `await ensurePlugin()` and only the
  // 8s watchdog ever fired. The mimic below behaves like the real
  // proxy: any property access returns a method function, and
  // "then" rejects. start() AND probe() must both settle — a hang
  // fails the race as "timeout".
  {
    const capacitorProxyLike = (target) =>
      new Proxy(target, {
        get(t, prop) {
          if (prop === "then") {
            return () =>
              Promise.reject(
                new Error(
                  '"SpeechRecognition.then()" is not implemented on android',
                ),
              );
          }
          const value = t[prop];
          return typeof value === "function" ? value.bind(t) : value;
        },
      });
    const withTimeout = (promise, ms) =>
      Promise.race([
        promise.then((v) => ({ settled: true, value: v })),
        new Promise((resolve) =>
          setTimeout(() => resolve({ settled: false }), ms),
        ),
      ]);
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: capacitorProxyLike(stub.plugin) }),
    });
    const { cbs } = callbacks();
    const started = await withTimeout(speech.start("fa-IR", cbs), 3000);
    assert.equal(
      started.settled,
      true,
      "start() hung on the proxy (await-the-proxy trap)",
    );
    assert.deepEqual(started.value, { ok: true });
    assert.equal(stub.calls.start.length, 1);
    const probed = await withTimeout(speech.probe(), 3000);
    assert.equal(
      probed.settled,
      true,
      "probe() hung on the proxy (await-the-proxy trap)",
    );
    assert.equal(probed.value.available, true);
    assert.equal(probed.value.googleService, "ok");
    await speech.stop();
    await speech.release();
  }

    // --- round 12: offline preference + no server fallback ---------------
  {
    // Numeric SpeechRecognizer codes are authoritative.
    assert.equal(mapRecognitionError(1, ""), "offline-unavailable"); // NETWORK_TIMEOUT
    assert.equal(mapRecognitionError(2, ""), "offline-unavailable"); // NETWORK
    assert.equal(mapRecognitionError(4, ""), "offline-unavailable"); // SERVER
    assert.equal(mapRecognitionError(3, ""), "audio-capture"); // AUDIO
    assert.equal(mapRecognitionError(6, ""), "no-speech"); // SPEECH_TIMEOUT
    assert.equal(mapRecognitionError(7, ""), "no-speech"); // NO_MATCH
    assert.equal(mapRecognitionError(9, ""), "not-allowed"); // INSUFFICIENT_PERMISSIONS
    assert.equal(mapRecognitionError(8, "RecognitionService busy"), "unknown"); // BUSY
    // Unknown code falls back to the message text.
    assert.equal(mapRecognitionError(0, "Network error"), "offline-unavailable");

    // A live session dying with a network error ends as
    // offline-unavailable — the honest "no offline pack" cause.
    const stub = stubPlugin();
    const speech = createNativeSpeech({
      loadPlugin: async () => ({ plugin: stub.plugin }),
    });
    const { seen, cbs } = callbacks();
    await speech.start("fa-IR", cbs);
    stub.fireState("started");
    stub.fireError("Network timeout", 1);
    assert.deepEqual(seen.errors, ["offline-unavailable"]);
    await speech.release();

    // Source guard: the server transcription path is deleted.
    // Audio must never leave the device for transcription, so
    // no app source may reference the old client, and the
    // service file itself must not exist.
    const { readFileSync, existsSync } = await import("node:fs");
    const srcDir = join(here, "..", "src");
    const guarded = [
      join(srcDir, "services", "speech.ts"),
      join(srcDir, "services", "api.ts"),
      join(srcDir, "app", "hooks", "useSpeechRecognition.ts"),
      join(srcDir, "app", "components", "ChatInput.tsx"),
    ];
    for (const file of guarded) {
      const text = readFileSync(file, "utf-8");
      assert.ok(!text.includes("transcribeAudio"), `${file} must not reference transcribeAudio`);
      assert.ok(!text.includes("getServerTranscription"), `${file} must not reference getServerTranscription`);
      assert.ok(!text.includes('"/voice/transcribe"'), `${file} must not call /voice/transcribe`);
      assert.ok(!text.includes("new MediaRecorder"), `${file} must not record audio for a server`);
      assert.ok(!text.includes("getUserMedia"), `${file} must not capture audio for a server`);
    }
    assert.ok(
      !existsSync(join(srcDir, "services", "serverTranscription.ts")),
      "serverTranscription.ts must be deleted",
    );
  }

console.log("speech: all cases pass");
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

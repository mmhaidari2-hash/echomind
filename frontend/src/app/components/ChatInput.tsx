"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { copy } from "../lib/copy";
import { getPhotoService } from "../../services/photos";
import { LISTEN_MODE, LISTEN_REQUEST, LISTEN_STOP_REQUEST } from "./NativeShell";
import {
  detectTextDirection,
  localeDir,
  type Locale,
  type TextDir,
} from "../lib/direction";
import {
  useSpeechRecognition,
  type SpeechErrorCode,
} from "../hooks/useSpeechRecognition";

export type ChatAttachment = {
  id: string;
  file: File;
  /** Object URL for image thumbnails, revoked on remove/submit. */
  previewUrl?: string;
};

/** A press held at least this long is a hold (release stops); a
    shorter press is a tap (listening continues until tapped again). */
const HOLD_MS = 300;

type ChatInputProps = {
  locale: Locale;
  value: string;
  onChange: (value: string) => void;
  onSend: (payload: { text: string; attachments: File[] }) => void;
  disabled?: boolean;
  leading?: ReactNode;
  /** Textarea id — the desktop chat panel mounts a second ChatInput,
      so it passes its own id; duplicate ids would break labels. */
  composerId?: string;
};

function IconMic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden
    >
      <rect
        x="9"
        y="3.5"
        width="6"
        height="11"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path
        d="M6.5 11.5a5.5 5.5 0 0 0 11 0"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M12 17v3.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconPaperclip({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden
    >
      <rect
        x="3.5"
        y="5"
        width="17"
        height="14"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <circle cx="9" cy="10" r="1.6" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="m5 17 4-4 3.5 3.5L16 13l3 3"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconPhoto({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden
    >
      <rect
        x="3.5"
        y="5"
        width="17"
        height="14"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <circle cx="9" cy="10" r="1.6" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="m5 17 4-4 3.5 3.5L16 13l3 3"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconCamera({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden
    >
      <path
        d="M8.2 7.2 9 5.5h6l.8 1.7H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.2Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="13" r="3.1" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function IconSend({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden
    >
      <path
        d="M4.4 11.1 19.2 4.6a.8.8 0 0 1 1.1.9l-3.8 14.4a.8.8 0 0 1-1.3.4l-4.4-3.7-2.5 2.5a.6.6 0 0 1-1-.4v-3.7Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconClose({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden
    >
      <path
        d="M7 7l10 10M17 7 7 17"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ListeningWave() {
  return (
    <span className="echomind-wave" aria-hidden>
      <span />
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

function speechNotice(
  t: (typeof copy)[Locale],
  listening: boolean,
  starting: boolean,
  error: SpeechErrorCode | null,
  held: boolean,
  transcribing: boolean,
): string | null {
  if (listening || starting) return held ? t.recordingHold : t.recording;
  if (transcribing) return t.transcribing;
  if (!error || error === "aborted") return null;
  if (error === "unsupported") return t.speechUnsupported;
  if (error === "not-allowed") return t.micDenied;
  if (error === "no-speech") return t.speechNoSpeech;
  if (error === "network") return t.speechNetwork;
  if (error === "audio-capture") return t.speechAudio;
  if (error === "stalled") return t.speechStalled;
  if (error === "service-missing") return t.speechServiceMissing;
  if (error === "key-missing") return t.transcribeKeyMissing;
  if (error === "server-old") return t.transcribeServerOld;
  if (error === "server-busy") return t.transcribeServerBusy;
  if (error === "bad-audio") return t.transcribeBadAudio;
  if (error === "sign-in") return t.answerSignIn;
  if (error === "offline") return t.answerPhoneOffline;
  if (error === "timeout") return t.answerTimeout;
  return t.speechUnknown;
}

export default function ChatInput({
  locale,
  value,
  onChange,
  onSend,
  disabled = false,
  leading,
  composerId = "echomind-composer",
}: ChatInputProps) {
  const t = copy[locale];
  const fallbackDir = localeDir(locale);
  const dir: TextDir = useMemo(
    () => detectTextDirection(value, fallbackDir),
    [value, fallbackDir],
  );

  const fileInputId = useId();
  const cameraInputId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const speechAnchorRef = useRef("");
  /** What the live voice sync last wrote into the draft — the
      auto-send below only fires when the draft is still exactly
      this, so text the user typed during the harvest window is
      never stolen. */
  const lastSyncedRef = useRef("");
  /** Typed submit while listening: the voice harvest that follows
      must NOT auto-send a second message — the heard text stays as
      a draft instead. Timestamped (not a plain flag) so a later
      voice session is never suppressed by a stale submit. */
  const suppressVoiceSendUntilRef = useRef(0);
  /** Live mirror of `listening`, so the widget/notification handler
      below can tell whether a session is already running without
      re-subscribing on every state change. */
  const listeningRef = useRef(false);
  const startingRef = useRef(false);
  /** Whether the current listen session was started by a hold or a
      tap — the composer's listening notice reads it from the event
      below. */
  const listenModeRef = useRef<"hold" | "tap">("tap");
  /** Hold-to-talk press bookkeeping (mic button). */
  const micPressStartRef = useRef(0);
  const micPressedRef = useRef(false);
  const micPressHandledRef = useRef(0);

  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  /** Shown when a photo could not be added — e.g. permission denied.
      Never claims access that was not granted. */
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  /** True while the mic button is physically held down — drives the
      red recording state and the "release to stop" notice. */
  const [micPressed, setMicPressed] = useState(false);

  /** Round 7 — a finished voice utterance ACTS. The hook fires this
      once per listen period that produced text, ~700ms after the
      stop, once the plugin's late final text has been harvested.
      The utterance becomes a SENT message, and the always-answer
      path in handleSend replies to it (or names the cause) — the
      round-5 failure was "it hears my voice but does nothing
      afterwards" because nothing ever sent the transcript. A send
      already in flight (disabled) or text the user typed during the
      harvest window keeps the heard text as a draft instead. */
  const handleVoiceSessionEnd = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const anchor = speechAnchorRef.current.trim();
      const full = [anchor, trimmed].filter(Boolean).join(" ");
      if (Date.now() < suppressVoiceSendUntilRef.current) {
        suppressVoiceSendUntilRef.current = 0;
        onChange(full);
        return;
      }
      if (disabled) {
        onChange(full);
        return;
      }
      const current = textareaRef.current?.value ?? "";
      if (current.trim() !== lastSyncedRef.current.trim()) {
        // The user typed during the harvest window — append the
        // heard text and let them send it themselves.
        onChange([current.trim(), trimmed].filter(Boolean).join(" "));
        return;
      }
      onSend({ text: full, attachments: [] });
      onChange("");
      speechAnchorRef.current = "";
    },
    [disabled, onChange, onSend],
  );

  const {
    listening,
    starting,
    transcribing,
    supported,
    probed,
    serviceProbe,
    transcript,
    error: speechError,
    lang: speechLang,
    start: startListening,
    stop: stopListening,
  } = useSpeechRecognition({ locale, onSessionEnd: handleVoiceSessionEnd });

  const notice = speechNotice(t, listening, starting, speechError, micPressed, transcribing);
  /** The mic is dead and the user should know before tapping: the
      availability probe finished and there is no recognizer (no
      native plugin and no Web Speech). A small muted line, not a
      modal — the mic button stays tappable so the full notice
      appears on tap. When the service probe says the on-device
      recognizer itself is missing, name that instead of the generic
      "not supported" line. */
  const voiceUnavailable = probed && !supported;
  const voiceUnavailableHint =
    serviceProbe &&
    (!serviceProbe.available ||
      serviceProbe.googleService === "missing" ||
      serviceProbe.googleService === "timeout")
      ? t.speechServiceMissing
      : t.speechUnsupported;

  const canSend =
    !disabled && (value.trim().length > 0 || attachments.length > 0);

  const resizeField = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    // One clean line only: the dock never grows, long text scrolls
    // inside the field (mockups 1 & 3).
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 44)}px`;
  }, []);

  useEffect(() => {
    resizeField();
  }, [value, resizeField]);

  /** Raycast-style command bar: ⌘K focuses the composer from anywhere
      in the app (the chip next to the mic does the same on tap). */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        textareaRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!attachOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!attachMenuRef.current?.contains(event.target as Node)) {
        setAttachOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [attachOpen]);

  useEffect(() => {
    if (!listening) return;
    const prefix = speechAnchorRef.current.trim();
    const next = [prefix, transcript].filter(Boolean).join(" ");
    lastSyncedRef.current = next;
    onChange(next);
  }, [listening, transcript, onChange]);

  useEffect(() => {
    listeningRef.current = listening;
  }, [listening]);

  useEffect(() => {
    startingRef.current = starting;
  }, [starting]);

  /** Home-screen widget / persistent notification / ?listen=1:
      start listening without hunting for the mic button.
      The request arrives as a window event when the app is already
      open, and as a sessionStorage flag (set by NativeShell before
      this component mounted) on a cold start from the widget — both
      funnel into the same start path as the mic button, and the
      existing error notice covers mic-denied / unsupported honestly.
      The flag is consumed once and expires after 60s, so a stale
      request never starts the mic on a later visit. A stop request
      is honoured unconditionally — it must cancel even a start that
      is still pending, which the tap-toggle could not do in round 3. */
  useEffect(() => {
    const FLAG = LISTEN_REQUEST;
    const consumeFlag = (): boolean => {
      try {
        const raw = window.sessionStorage.getItem(FLAG);
        if (!raw) return false;
        window.sessionStorage.removeItem(FLAG);
        return Date.now() - Number(raw) < 60_000;
      } catch {
        return false;
      }
    };
    const consumeUrlParam = (): boolean => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get("listen") !== "1") return false;
        params.delete("listen");
        const query = params.toString();
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
        );
        return true;
      } catch {
        return false;
      }
    };
    const startIfRequested = () => {
      if (listeningRef.current || startingRef.current) return;
      speechAnchorRef.current = textareaRef.current?.value ?? "";
      startListening();
    };
    const onRequest = (event: Event) => {
      const mode =
        (event as CustomEvent<{ mode?: "hold" | "tap" }>).detail?.mode ??
        "tap";
      listenModeRef.current = mode;
      startIfRequested();
    };
    const onStopRequest = () => {
      // Unconditional: a stop request must cancel even a pending start.
      stopListening();
    };
    // Round 10 — mode-only: the mic's tap-release retargets the
    // listening notice's mode without starting anything (see the
    // LISTEN_MODE handler above).
    const onMode = (event: Event) => {
      const mode = (event as CustomEvent<{ mode?: "hold" | "tap" }>).detail
        ?.mode;
      if (mode === "hold" || mode === "tap") listenModeRef.current = mode;
    };
    if (consumeFlag() || consumeUrlParam()) startIfRequested();
    window.addEventListener(FLAG, onRequest);
    window.addEventListener(LISTEN_STOP_REQUEST, onStopRequest);
    window.addEventListener(LISTEN_MODE, onMode);
    return () => {
      window.removeEventListener(FLAG, onRequest);
      window.removeEventListener(LISTEN_STOP_REQUEST, onStopRequest);
      window.removeEventListener(LISTEN_MODE, onMode);
    };
  }, [startListening, stopListening]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("echomind-listening", {
        detail: { listening, mode: listenModeRef.current },
      }),
    );
  }, [listening]);

  const addFilesList = (list: File[]) => {
    if (!list.length) return;
    const next = list.map((file) => ({
      id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
      file,
      previewUrl: file.type.startsWith("image/")
        ? URL.createObjectURL(file)
        : undefined,
    }));
    setAttachments((prev) => [...prev, ...next].slice(0, 6));
    setAttachOpen(false);
  };

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    addFilesList(Array.from(list));
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const item = prev.find((entry) => entry.id === id);
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((entry) => entry.id !== id);
    });
  };

  /** Photo library — native Capacitor Camera on the phone, the hidden
      file input on the web. A denied permission is reported honestly
      instead of pretending the photo was attached. */
  const pickPhotoFromLibrary = async () => {
    setAttachOpen(false);
    setPhotoNotice(null);
    const service = await getPhotoService();
    const result = await service.pickFromLibrary();
    if (result.ok) {
      addFilesList([result.file]);
      return;
    }
    if (result.reason === "denied") {
      setPhotoNotice(t.photoDenied);
      return;
    }
    if (result.reason === "error") {
      setPhotoNotice(t.photoError);
      return;
    }
    if (result.reason === "web-fallback") {
      fileRef.current?.click();
    }
    // "cancelled": the user closed the picker — nothing to say.
  };

  /** Camera capture — same shape as the library flow. */
  const takePhoto = async () => {
    setAttachOpen(false);
    setPhotoNotice(null);
    const service = await getPhotoService();
    const result = await service.takePhoto();
    if (result.ok) {
      addFilesList([result.file]);
      return;
    }
    if (result.reason === "denied") {
      setPhotoNotice(t.photoDenied);
      return;
    }
    if (result.reason === "error") {
      setPhotoNotice(t.photoError);
      return;
    }
    if (result.reason === "web-fallback") {
      cameraRef.current?.click();
    }
  };

  /** Hold-to-talk, exactly as Mahdi specified: press-and-hold starts
      listening and the mic turns RED while held; releasing stops it
      and it goes back to gold immediately. A quick tap also starts
      listening (tap mode) and the mic itself is the red STOP control.
      Stopping must ALWAYS work — releasing cancels even a start that
      is still pending (the hook's generation token makes that true). */
  const onMicPointerDown = (event: React.PointerEvent) => {
    if (disabled) return;
    event.preventDefault();
    micPressHandledRef.current = Date.now();
    micPressStartRef.current = Date.now();
    micPressedRef.current = true;
    setMicPressed(true);
    if (listeningRef.current || startingRef.current) {
      // Tapping the mic while listening (or starting) stops it.
      stopListening();
      return;
    }
    listenModeRef.current = "hold";
    speechAnchorRef.current = value;
    startListening();
  };

  const endMicPress = () => {
    if (!micPressedRef.current) return;
    micPressedRef.current = false;
    setMicPressed(false);
    // Round 10 — same latent race as the mic button's click
    // restart: the click after a hold of 600ms+ would reach
    // onMicClick (the 600ms guard measures from pointerdown) and
    // toggleListening would restart the session the release had
    // just stopped.
    // Refresh the handled timestamp so the guard suppresses it;
    // a keyboard / assistive click (no pointer events) still works.
    micPressHandledRef.current = Date.now();
    const heldMs = Date.now() - micPressStartRef.current;
    if (heldMs >= HOLD_MS) {
      // It was a hold: releasing stops listening. A stop during a
      // pending start cancels it.
      stopListening();
      return;
    }
    // A quick tap: the session keeps listening in tap mode — correct
    // the mode the composer's listening notice reads.
    if (listeningRef.current || startingRef.current) {
      listenModeRef.current = "tap";
      window.dispatchEvent(
        new CustomEvent("echomind-listening", {
          detail: { listening: true, mode: "tap" },
        }),
      );
    }
  };

  const onMicClick = () => {
    // Pointer events already handled this press (touch/mouse). Only
    // a keyboard / assistive activation reaches here without one.
    if (Date.now() - micPressHandledRef.current < 600) return;
    toggleListening();
  };

  const toggleListening = () => {
    // A tap while starting must stop, not restart — round 3 restarted.
    if (listening || starting) {
      stopListening();
      return;
    }
    listenModeRef.current = "tap";
    speechAnchorRef.current = value;
    startListening();
  };

  const submit = () => {
    if (!canSend) return;
    if (listening) {
      // A typed send while listening: the voice harvest that follows
      // must not auto-send a second message (see the suppress window
      // in handleVoiceSessionEnd).
      suppressVoiceSendUntilRef.current = Date.now() + 1500;
      stopListening();
    }
    onSend({
      text: value.trim(),
      attachments: attachments.map((item) => item.file),
    });
    for (const item of attachments) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    onChange("");
    setAttachments([]);
    setPhotoNotice(null);
    speechAnchorRef.current = "";
    requestAnimationFrame(resizeField);
  };

  const micRecording = listening || starting || micPressed || transcribing;

  return (
    <div className="pointer-events-none z-30 shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
      <div className="pointer-events-auto mx-auto w-full max-w-3xl">
        {leading}
        {notice ? (
          <p
            className="echomind-glass mb-2 flex items-center justify-center gap-2 rounded-2xl px-3 py-2 text-center text-xs text-ink-soft"
            role="status"
          >
            {listening || starting ? <ListeningWave /> : null}
            <span>
              {notice}
              {listening ? ` · ${speechLang}` : ""}
            </span>
          </p>
        ) : null}

        {!notice && voiceUnavailable ? (
          <p className="mb-2 text-center text-[11px] text-muted" role="status">
            {voiceUnavailableHint}
          </p>
        ) : null}

        {photoNotice ? (
          <p
            className="echomind-glass mb-2 rounded-2xl px-3 py-2 text-center text-xs text-ink-soft"
            role="status"
          >
            {photoNotice}
          </p>
        ) : null}

        {attachments.length > 0 ? (
          <ul className="mb-2 flex flex-wrap gap-2">
            {attachments.map((item) => (
              <li
                key={item.id}
                className="echomind-chip-glass flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-ink-soft"
              >
                {item.previewUrl ? (
                  <img
                    src={item.previewUrl}
                    alt=""
                    className="h-6 w-6 shrink-0 rounded-full object-cover"
                  />
                ) : null}
                <span className="truncate">{item.file.name}</span>
                <button
                  type="button"
                  className="rounded-full p-0.5 text-muted hover:text-ink"
                  aria-label={t.removeAttachment}
                  onClick={() => removeAttachment(item.id)}
                >
                  <IconClose className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="echomind-glass-bevel flex min-h-[3.5rem] items-center gap-0.5 rounded-full px-1.5 py-1.5 max-[420px]:px-1 sm:gap-1 sm:px-2">
          <div className="relative shrink-0" ref={attachMenuRef}>
            <button
              type="button"
              aria-label={t.attach}
              aria-expanded={attachOpen}
              disabled={disabled}
              onClick={() => setAttachOpen((open) => !open)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 disabled:opacity-40 max-[420px]:h-7 max-[420px]:w-7 sm:h-11 sm:w-11"
            >
              <IconPaperclip className="h-5 w-5 max-[420px]:h-4 max-[420px]:w-4" />
            </button>
            {attachOpen ? (
              <div
                className="echomind-glass-blur absolute bottom-[calc(100%+0.5rem)] start-0 z-40 min-w-[10.5rem] overflow-hidden rounded-2xl"
                role="menu"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-sm text-ink-soft hover:bg-white/[0.06]"
                  onClick={() => void pickPhotoFromLibrary()}
                >
                  <IconPhoto className="h-4 w-4 text-gold" />
                  {t.photoLibrary}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-sm text-ink-soft hover:bg-white/[0.06]"
                  onClick={() => void takePhoto()}
                >
                  <IconCamera className="h-4 w-4 text-gold" />
                  {t.takePhoto}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-sm text-ink-soft hover:bg-white/[0.06]"
                  onClick={() => fileRef.current?.click()}
                >
                  <IconPaperclip className="h-4 w-4 text-gold" />
                  {t.files}
                </button>
              </div>
            ) : null}
            <input
              id={fileInputId}
              ref={fileRef}
              type="file"
              className="hidden"
              accept="image/*,application/pdf,.txt,.md"
              multiple
              onChange={(event) => {
                addFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <input
              id={cameraInputId}
              ref={cameraRef}
              type="file"
              className="hidden"
              accept="image/*"
              capture="environment"
              onChange={(event) => {
                addFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </div>

          {/* Visible photo button (render-match): the photo picker
              used to hide behind the paperclip menu — this button
              calls the same pickPhotoFromLibrary directly. */}
          <button
            type="button"
            aria-label={t.photoLibrary}
            disabled={disabled}
            onClick={() => void pickPhotoFromLibrary()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 disabled:opacity-40 max-[420px]:h-7 max-[420px]:w-7 sm:h-11 sm:w-11"
          >
            <IconPhoto className="h-5 w-5 max-[420px]:h-4 max-[420px]:w-4" />
          </button>

          <label className="sr-only" htmlFor={composerId}>
            {t.placeholder}
          </label>
          {/* Cascading deck: padding-inline-end reserves the mic +
              send width (100px) so typed text and the placeholder
              can never run up against — or look collided with — the
              buttons, in LTR and RTL alike (logical property
              mirrors). The ≤380px placeholder shrink in globals.css
              stays. Below 380px the attach/mic/send buttons shrink
              (28/30/30px) and the pill loses 4px of side padding:
              at 360px the field has 336 − 12 − (28 + 30 + 30) − 6
              − 100 = 130px for text, and the placeholder measures
              119px in both languages (real-font measurement) — the
              full "Message EchoMind…" fits. The shrink runs to
              420px, not 380px: at 381–420px the buttons are
              full-size while the placeholder is 15px, so without
              the extension it clips ~4px there (measured). */}
          <textarea
            id={composerId}
            ref={textareaRef}
            dir={dir}
            lang={dir === "rtl" ? "fa" : "en"}
            rows={1}
            value={value}
            disabled={disabled}
            placeholder={t.placeholder}
            className={`max-h-11 min-h-[2.75rem] min-w-0 flex-1 resize-none overflow-y-auto whitespace-nowrap bg-transparent pe-[100px] ps-0.5 py-2.5 text-[15px] leading-6 text-ink placeholder:text-muted focus:outline-none max-[420px]:pe-[72px] max-[420px]:ps-0 sm:text-[16px] ${
              dir === "rtl" ? "font-fa" : ""
            }`}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
          />

          <button
            type="button"
            aria-label={listening ? t.voiceStop : t.voiceStart}
            aria-pressed={listening}
            onPointerDown={onMicPointerDown}
            onPointerUp={endMicPress}
            onPointerCancel={endMicPress}
            onPointerLeave={endMicPress}
            onClick={onMicClick}
            onContextMenu={(event) => event.preventDefault()}
            className={`relative flex h-10 w-10 shrink-0 touch-none select-none items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 max-[420px]:h-[30px] max-[420px]:w-[30px] sm:h-11 sm:w-11 ${
              micRecording
                ? "echomind-medallion-recording"
                : "echomind-medallion"
            } ${voiceUnavailable ? "opacity-60" : ""}`}
          >
            {listening || starting ? (
              <span
                className={`pointer-events-none absolute -inset-1 rounded-full ${
                  micRecording
                    ? "echomind-mic-ring-recording"
                    : "echomind-mic-ring"
                }`}
              />
            ) : null}
            <IconMic
              className={`relative h-5 w-5 ${listening || starting ? "echomind-pulse" : ""}`}
            />
          </button>

          <button
            type="button"
            className="echomind-medallion-gold flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 disabled:cursor-not-allowed disabled:opacity-40 max-[420px]:h-[30px] max-[420px]:w-[30px] sm:h-11 sm:w-11"
            aria-label={t.send}
            disabled={!canSend}
            onClick={submit}
          >
            <IconSend className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}

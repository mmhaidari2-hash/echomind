# EchoMind — Speech stays on the device (round 12, 10 Dec 2026)

## The rule

**Audio never leaves the phone for transcription.** Speech is
recognised on the device, or the user is told honestly why it
cannot be. There is no server transcription fallback in the app.

## How recognition works now

- Native path: `@capacitor-community/speech-recognition` 7.0.1
  (Android `SpeechRecognizer`), languages `fa-IR` / `en-GB`,
  no popup, partial results on.
- Every start passes `preferOffline: true`, which the plugin
  patch (`frontend/patches/@capacitor-community+speech-recognition+7.0.1.patch`)
  turns into `RecognizerIntent.EXTRA_PREFER_OFFLINE`. The
  recognition service then stays on-device whenever the
  language's offline pack is installed.
- If the offline pack for the language is missing, the service
  reports a network-class error (`ERROR_NETWORK_TIMEOUT`,
  `ERROR_NETWORK`, or `ERROR_SERVER`). The app maps those to
  `offline-unavailable` and shows, in the command's language:

  > EN: "On-device voice recognition isn't available for this
  > language on this phone yet — the offline language pack is
  > missing. Download it in Settings → Google → Speech
  > recognition → Offline speech recognition, or type instead:
  > typing works fully offline."

  > FA: «تشخیص گفتار روی خود گوشی برای این زبان هنوز روی این گوشی
  > در دسترس نیست — بستهٔ زبان آفلاین نصب نشده. از تنظیمات ←
  > گوگل ← تشخیص گفتار ← تشخیص گفتار آفلاین دانلودش کن، یا تایپ
  > کن: تایپ کاملاً آفلاین کار می‌کند.»

- Typing is always available and fully offline; the
  deterministic engines (open apps, receipts, undo) never need
  a network connection.

## What was deleted

The round-9 server transcription fallback — record with
MediaRecorder, `POST /voice/transcribe`, Gemini transcribes —
is removed from the app:

- `frontend/src/services/serverTranscription.ts` — deleted.
- `transcribeAudio` / `TranscribeResponse` in
  `frontend/src/services/api.ts` — deleted.
- The hook's server session, fallback attempts and
  `transcribing` state — deleted.
- `frontend/scripts/test-server-transcription.mjs` — deleted.
- `frontend/scripts/test-speech.mjs` now guards the deletion:
  no app source may reference `transcribeAudio`,
  `getServerTranscription`, a `"/voice/transcribe"` call, or
  audio capture for a server, and `serverTranscription.ts`
  must not exist.

## Backend endpoint

`POST /voice/transcribe` still exists in the backend
(`backend/app/api/endpoints/voice.py`) and its backend tests
still pass, but **the app never calls it**. It is kept
server-side only so the endpoint contract is not silently
broken for any other client; if it is ever revived for the
app, it must return behind an explicit, default-off user
consent declared in the privacy page and Play Data Safety —
it must never ship silently.

## What still needs on-device proof

`EXTRA_PREFER_OFFLINE` is a preference the recognition
service honours when it can; it is not by itself proof that
Persian recognition works with no network on a given phone.
The airplane-mode test plan
(`echomind-voice-airplane-test-plan.md`, Mahdi's S26 Ultra)
is the proof: it must show fa-IR and en-GB commands heard
and acted on in airplane mode, with typed controls passing.
Until it passes:

- listing copy says deterministic actions/receipts work fully
  offline and attributes voice recognition to the device's
  speech services with Persian offline "being verified";
- Play Data Safety answers must match the test result;
- the airplane-mode screenshot slot stays unpublished.

If the test shows Persian needs the network on Mahdi's
phone, the honest outcomes are already written in the test
plan's decision table (offline-pack guidance in-app +
listing wording that says recognition may need a connection
when no offline pack is installed). Either way, no audio is
sent to EchoMind's server: the only network speech path that
can exist is the device speech service's own, under the
device provider's policy, and the privacy page says exactly
that.

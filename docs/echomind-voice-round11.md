# EchoMind — round 11: the mid-session native error channel (F1–F5)

## The report

Mahdi tested the round-10 APK on his Samsung (2026-11-29 ~05:03 GMT)
and reported two failures:

1. Orb — «برام اینستاگرام رو باز کن» (open Instagram for me) — it
   did NOT open.
2. Bottom mic — «یه بلیت برای اسپانیا برای دو روز دیگه مادرید
   برام پیدا کن ارزون» (find me a cheap ticket to Madrid, Spain,
   for two days from now) — NOTHING changed.

And his standing complaint: «قرار ما این بود که از اینترنت گوشی
استفاده کنی نه از کلید چمنی قرار شد اینو فیکس کنی» — the agreement
was that EchoMind uses the phone's internet, not the Gemini key.

## What the investigation found

Both failures have ONE root cause, and the Gemini key is a red
herring for both:

**The native Android speech recognizer dies mid-session, and the
app has NO error channel for it — so sessions end in total
silence.** The plugin's Java `onError` only calls `stopListening()`
and rejects the already-resolved start call; it never calls
`notifyListeners`. The hook has no error path after `onStarted`
fires. The round-10 restart fix is present and correct; the 56/56
probe never exercised the phone's native path (it drives the mock
server path).

The two reports are the same silence wearing two faces:

- The orb "open Instagram" is a DETERMINISTIC command (the
  round-8 parser + launcher, no backend, no key). It failed
  because the voice session died mid-utterance and nothing ever
  reached the parser — no transcript, no error, no fallback.
- The Madrid flight request is NOT a missing-key problem either:
  flight search/booking does not exist at all
  (`backend/app/services/travel.py` has hardcoded prices, no
  Duffel/Amadeus, no booking). No key makes it work. What made
  it LOOK like a bug is the same silence: the app said nothing
  instead of saying it cannot do that yet. (Flight search/booking
  is deliberately NOT built in this round — F6 in the brief — it
  needs Mahdi's provider decision first.)

The phone-internet point, stated plainly: the phone's internet
(round 6) is how the app REACHES the server; the Gemini key is
the brain that writes smart answers and transcribes server audio.
The deterministic commands (open Instagram) need NEITHER — which
is why the orb failure is a real bug regardless of keys, and why
this round fixes the silence itself instead of waiting for a key.

## The fixes (F1–F5, staging only)

### F1 — the mid-session native error channel

The plugin Java lives in
`frontend/node_modules/@capacitor-community/speech-recognition`
(NOT in the repo), so it is patched repo-side with
**patch-package**: `frontend/patches/@capacitor-community+speech-recognition+7.0.1.patch`
plus `"postinstall": "patch-package"` in `frontend/package.json`
(`patch-package@^8.0.1` as a devDependency). CI's `npm ci` runs
postinstall, so the patch lands in the APK build. Verified with a
fresh `npm ci` in the overlay: the patched Java is in
`node_modules` (`recognitionError` at line 295).

The patch itself (one hunk in `SpeechRecognition.java`,
`onError`): after `stopListening()`, it notifies
`"recognitionError"` with `{ error, code }` — the error message
and the `SpeechRecognizer` error constant — before the (dropped)
`call.reject`. The reject stays: on an unpatched plugin the
listener simply never fires and behaviour is unchanged.

JS side (`frontend/src/services/speech.ts`):

- `NativeSpeechPlugin.addListener` gains the `"recognitionError"`
  overload (`{ error: string; code: number }`).
- `NativeSpeechCallbacks` gains `onError(code)`.
- `start()` registers the error listener alongside
  `partialResults` / `listeningState` and forwards it through the
  existing `mapStartError` ("Network error" → `network`,
  "No match" / "No speech input" → `no-speech`,
  "Audio recording error" → `audio-capture`,
  "Insufficient permissions" → `not-allowed`,
  "RecognitionService busy" → `unknown`, …).

Hook side (`frontend/src/app/hooks/useSpeechRecognition.ts`,
`runNativeStart` callbacks):

- `onError(code)`: ignores stale generations, sessions the user
  already stopped, and sessions the server already owns. Otherwise
  it names the failure (`setError(code)`) AND tries the server
  session — the same fallback the start-failure paths use. If the
  server session starts, the dead native session is released (and
  the error is cleared by the recovery — the notice reads
  "recording" again, not a failure). If the server cannot start
  either, the session ends with the named cause — the native code,
  unless the server attempt already named a more precise one
  (e.g. the microphone permission).

### F2 — silence becomes a message

- **No-results watchdog** (hook, `NO_RESULTS_MS = 6000`): armed
  in the native `onStarted`, cleared by any partial/final/stop.
  A live session with ZERO partials for 6s ends visibly as
  `no-speech`. The guard re-checks for text at fire time, so a
  partial landing in the same tick wins. The recognizer's own
  speech timeout is in the same range — this only fires when even
  that never arrives (the F1 case, unpatched).
- **Harvest**: `stop()`'s 700 ms harvest now sets
  `setError("no-speech")` when the final text is empty AND no
  error is already set (read through a new `errorRef` mirror —
  the harvest runs outside the render that set the error). An
  error already set (e.g. the F1 mid-session error) wins.

### F3 — transliterated open-app commands (cheap local patch only)

`frontend/src/app/lib/openAppCommand.ts`: the parser now accepts
the Persian-script verb `اوپن` (`اوپن اینستاگرام` → instagram —
proven `null` before this round) and the "google …" names in
Persian script (`گوگل درایو`, `گوگل داکس`, `گوگل شیت`,
`گوگل کالندر`). The bilingual retry is deliberately NOT built:
server transcription is the real fix for mixed-language speech,
and it is gated on PR #2 + the Gemini key.

### F4 — the launcher is bounded

`frontend/src/services/appLauncher.ts`: a ~5 s timeout around
each `canOpenUrl` / `openUrl` call (`LAUNCHER_TIMEOUT_MS`, with a
race that clears its timer and never leaves an unhandled
rejection). A hung plugin call used to strand a send forever
(`sending=true`, no reply, no error); now it ends as `"error"`
like any other plugin failure. Worst case for an app with two
targets (package + scheme) is 2 × 5 s ≈ 10 s before the reply —
bounded, and the composer is usable again afterwards.

### F5 — the server stop is bounded

`frontend/src/services/serverTranscription.ts`: `stop()` races
the `onstop` promise against a 3 s timeout
(`SERVER_STOP_TIMEOUT_MS`) and proceeds with whatever chunks
arrived (possibly none → `no-speech`). A recorder that never
fires `onstop` used to strand the hook in "transcribing" forever.
The hook's server `stop()` branch is now wrapped in
try/finally so `transcribing` / `transcribingRef` ALWAYS clear —
`start()` ignores every press while `transcribingRef` is true, so
a stuck flag bricked the mic until reload.

## Verification (overlay `~/workspace/echomind/.verify-round11/`)

Built from the round-10 overlay (rsync `--link-dest`) + staging
rsync. **Overlay-build lesson: never rsync staging over the
overlay with `--delete`** — the staging tree is sparse (files
that exist on the branch, e.g. `lib/direction.ts`,
`lib/travelIntent.ts`, are absent locally), and `--delete` wiped
the overlay's gap files. The gap files were restored from the
round-10 overlay (`--ignore-existing`, no `--delete`); tsc then
passed.

- Fresh `npm ci` in the overlay — **exit 0**; the patched Java
  lands in `node_modules` (`recognitionError`, line 295).
- `npx tsc --noEmit` — **exit 0, 0 errors**.
- `node scripts/test-speech.mjs` — **pass** (new round-11 cases:
  the `recognitionError` event reaches `onError` with the mapped
  code for 8 messages; the listener is registered exactly once).
- `node scripts/test-server-transcription.mjs` — **24/24** (new:
  `stop()` returns in ~3 s when `onstop` never fires).
- `node scripts/test-network.mjs` — **5/5**.
- `node scripts/test-open-app.mjs` — **63/63** (was 45: +16
  transliterated parser cases, +2 launcher-timeout cases).
- `export:android` (mock URL baked) — **exit 0**; the built page
  chunk contains `recognitionError` and `اوپن`.
- Headless probe `probe-round11.mjs` — **42/42** at 412 px
  (fa locale, mock API, fake MediaRecorder + getUserMedia, fake
  native speech plugin — see below):
  - **A (F1):** live fake native session → `recognitionError`
    "Network error" with NO recorder → the VISIBLE named error
    «تشخیص گفتار به اتصال شبکه نیاز دارد.» (not silence), 0
    transcribe calls, nothing sent.
  - **A2 (F1):** same error with the recorder available → the
    server session takes over (`getUserMedia` + `recorder-start`),
    the transcript auto-sends, Instagram opens
    (`com.instagram.android`), exactly 1 transcribe POST.
  - **B (F2):** live session, 6 s with zero partials → visible
    «صدایی شنیده نشد…» at ~5.9 s, 0 transcribe calls.
  - **C (F2):** session stopped with an empty transcript → the
    harvest names it «صدایی شنیده نشد…», nothing sent, 0 calls.
  - **D (F4):** typed "open instagram" with a hanging launcher
    plugin → the visible «نتونستم «اینستاگرام» رو باز کنم…»
    reply after ~10.1 s (2 × 5 s: package + scheme), nothing
    launched, the composer takes a new message again.
  - **E (F5):** native start fails → server records with a
    recorder whose `onstop` never fires → the transcript still
    auto-sends after ~4.1 s, Instagram opens, exactly 1
    transcribe POST.
  - **F (F3):** typed «اوپن اینستاگرام» → Instagram opens
    (`com.instagram.android`) with the «باز می‌کنم…»
    confirmation.

### The probe seam (read before reusing it)

The native plugin cannot run in headless Chrome — its web
implementation throws `unimplemented` for `start()`. The probe
stubs it with a `window.Capacitor` Proxy installed by an init
script BEFORE `@capacitor/core` loads: `createCapacitor` reuses
the object and overwrites `registerPlugin` on it, and the proxy
stashes the real one and hands the plugin modules a wrapper that
swaps the probe-controlled fake in for `"SpeechRecognition"` (and
for `"AppLauncher"` when `window.__launcherFake` is set). The
fake's `start()` resolves, and the probe fires `listeningState`
/ `recognitionError` on demand; the app code under test is
untouched — the same category as the existing MediaRecorder stub.
Two probe-only findings, neither an app bug:

1. Headless Chrome HAS a native `MediaRecorder`, so merely
   omitting the fake media script does NOT make the server path
   unavailable — its real `getUserMedia` rejects `NotFoundError`
   and the server attempt then names "no microphone". Case A
   shadows `window.MediaRecorder` to `undefined` instead.
2. After a send, the composer is empty, so the send button is
   correctly disabled — "usable again" is proven by typing a new
   message and seeing send enable, not by reading the button
   right after the send.

## Files changed (staging only — no push, no merge, no APK)

| File | Change |
|---|---|
| `frontend/patches/@capacitor-community+speech-recognition+7.0.1.patch` | NEW — Java `onError` emits `recognitionError` |
| `frontend/package.json` / `frontend/package-lock.json` | `patch-package@^8.0.1` (dev) + `postinstall` hook |
| `frontend/src/services/speech.ts` | `recognitionError` listener type + `onError` callback, registered in `start()` |
| `frontend/src/app/hooks/useSpeechRecognition.ts` | F1 `onError` (name + server fallback), F2 6 s no-results watchdog + empty-harvest `no-speech` (+ `errorRef`), F5 server-stop `finally` |
| `frontend/src/app/lib/openAppCommand.ts` | F3 `اوپن <name>` + `گوگل …` names |
| `frontend/src/services/appLauncher.ts` | F4 5 s timeout per plugin call |
| `frontend/src/services/serverTranscription.ts` | F5 3 s `onstop` bound |
| `frontend/scripts/test-speech.mjs` | F1 service cases (error mapping × 8, listener-once) |
| `frontend/scripts/test-server-transcription.mjs` | F5 stuck-recorder case |
| `frontend/scripts/test-open-app.mjs` | F3 16 parser cases + F4 2 timeout cases |
| `docs/echomind-voice-round11.md` | This doc |

## Honest limits — what only the phone can prove

- **The Java emit itself is not exercised headless.** The probe
  proves the chain from the JS event listener to the visible
  notice, and the fresh `npm ci` proves the patch lands in
  `node_modules` — but the Android `onError` → `notifyListeners`
  hop only runs on a real phone. The phone test is the gate: say
  "open Instagram" to the orb, watch it open; and a mid-session
  death must now show a named error (or recover on the server)
  instead of silence.
- **Live transcription still needs PR #2 + the Gemini key.** The
  server fallback is proven headless against a mocked endpoint;
  the real Gemini call is untested, and the live Railway backend
  is still the stale build without `/voice/transcribe`.
- **Flight search/booking does not exist.** Even with the Gemini
  key, "find me a cheap ticket to Madrid" cannot work yet — no
  provider is wired. What this round changes is the silence: the
  app must now say what it cannot do instead of saying nothing.
  (The always-answer fallback for unsupported requests still
  depends on the PR #2 merge for live chat; the voice errors
  fixed here are local and ship with the APK.)
- **The 6 s watchdog is a judgement call.** A user who taps the
  mic and then thinks for more than 6 s before speaking will get
  "No speech detected" — in line with Android's own speech
  timeout, and far better than recording silence indefinitely.
- No push, no CI, no APK for round 11 — staging only, branch
  `doodombeh/echomind-next`.

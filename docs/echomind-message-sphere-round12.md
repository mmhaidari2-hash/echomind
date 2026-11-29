# EchoMind — round 12: the Message Sphere (کرهٔ پیام‌ها)

## The report

Mahdi, on the launcher detour: «بیخیاله این لانچر اینا شو. گفتم
پروژه خودمونو انجام بده» — drop the launcher, do our own project.
Then his idea, in his words:

> «اون میکروفونی که وسطه رو نذار... اونو فشار میدیم پیام‌هایی که
> تو می‌خوای به من بدی اونا بیاد رو، مثلا کاری که می‌خوای انجام
> بدی یا انجام دادی، تو لیسته اونا مشخص بشه، بیاد رو اون دایره،
> مثلا بگه اینا رو من انجام دادم، تو لیسته چک کن»
>
> «مثل کره بچرخه، دونه دونه پیام‌ها رو بچرخونیم، اینجور چیزی»

Translation: remove the microphone from the middle orb; pressing
the orb shows the messages EchoMind wants to give him — work it
did ("I did these, check the list") and work it wants to do — and
the sphere ROTATES, cycling through the messages one by one, like
a globe.

## What changed (staging only)

### 1. The orb is no longer a microphone

`frontend/src/app/components/HomeHub.tsx`:

- All orb voice handling is gone: no `LISTEN_REQUEST` /
  `LISTEN_STOP_REQUEST` dispatch from the orb, no hold-to-talk, no
  tap-to-listen, no `onOrbPointerDown` / `endOrbPress` /
  `onOrbClick`, no `echomind-listening` listener in HomeHub. The
  file contains zero `LISTEN_*` / `echomind-listening` strings
  (asserted statically in the probe's build checks).
- The teacher line is now a message-sphere line:
  - closed, no unread: «روی دایره بزن — پیام‌ها رو ببین» /
    "Tap the sphere to see your messages";
  - closed, unread N: «۴ پیام تازه — روی دایره بزن» / "N new
    messages — tap the sphere" (Persian digits in fa);
  - open: «پیام‌ها — روی پیام بزن تا لیست کامل رو ببینی» /
    "Messages — tap a message to see the full list".
- The orb keeps its thinking / executing visual states (core spin
  while thinking, pulse while executing) — those are not voice.
  `OrbState` "listening" / "recording" are no longer set from
  here; the states still exist in `Glass.tsx` / `globals.css` for
  the component's own API, and nothing else uses them.
- The orb button lost `touch-none` (it was there to own the hold
  gesture); it is a plain tap button now, with
  `aria-pressed={messageOpen}` and `data-sphere-orb="true"`.

Voice lives where it already worked and is untouched:
the composer mic (`ChatInput.tsx`, round-9 server transcription +
round-11 error channel), the home-screen Mic widget + Speak
notification (`NativeShell.tsx` `requestListen()` → ChatInput),
typed submit + the open-app parser. `speech.ts`,
`useSpeechRecognition`, `serverTranscription.ts`, `appLauncher.ts`
were not touched. `ChatInput.tsx` still listens for
`LISTEN_MODE` / `LISTEN_STOP_REQUEST` (widget + notification
paths) and still dispatches `echomind-listening` (now with no
listener in HomeHub — harmless, and a future listener could use
it); `LISTEN_MODE` currently has no dispatchers left, since the
orb was its only one. Neither file was edited in this round.

### 2. The Message Sphere

New files:

- `frontend/src/services/messageSphere.ts` — pure logic (no
  React, no API import), compiled + tested in plain Node exactly
  like `taskNotifications.ts`:
  - `deriveSphereMessages(projects, lang)`: flattens projects +
    tasks into one feed, ordered attention first (failed, then
    needs_owner), then the most recent done (by `updated_at`
    desc), then running / proposed. The detail line for terminal
    messages reuses `taskNotificationText` — the same
    done/failed/needs-owner wording as the notification contract —
    so the sphere and the notifications never disagree. Running
    shows the step count («۲ از ۳ مرحله انجام شد»); proposed asks
    for confirmation.
  - Unread: `computeUnreadSphere` — only terminal transitions
    count, and only while the seen map (`MESSAGE_SPHERE_SEEN_KEY`,
    the `TASK_SEEN_KEY` pattern) does not record that task at that
    status. `markSphereSeen` marks the current feed seen.
  - `advanceSphereIndex` (wraps, never moves for 0–1 messages),
    `formatSphereCounter` («۲ از ۵» / "2 of 5"), `toFaDigits`,
    `sphereStatusLabel`.
- `frontend/src/app/hooks/useSphereMessages.ts` — loads the same
  projects + tasks as `DelegatedWork` (`listProjects` +
  `listProjectTasks`, same 30 s `useLiveRefresh`), derives the
  feed, tracks the unread count. Two deliberate separations:
  - It NEVER calls `taskNotifier.check()`. `DelegatedWork` owns
    the notification contract; a second caller could schedule the
    same terminal transition twice. The sphere owns only its own
    unread badge (seen = viewed in the sphere).
  - The feed is derived from the stored raw source with
    `useMemo`, not stored derived. The page mounts with locale
    "en" and only then reads the stored "fa" — deriving once at
    load time left the detail lines English while the rest of the
    sphere was Persian. The probe caught this (see below); the
    re-derive fixes it with no refetch.
  - Probe hook (test-only, inert in production): when the page
    sets `window.__echomindTestMessages` before the load runs,
    the loader returns that data instead of calling the API. A
    headless build has no Clerk session, so the real loader always
    fails auth there. The app itself never sets this global; only
    the probe's init script does. All ordering / unread / rotation
    logic under test is the real production code — only the data
    source is substituted, the same category as the probe's fake
    MediaRecorder and fake speech plugin.
- `frontend/src/app/components/MessageSphere.tsx` — the card
  under the orb, mounted only while open:
  - One message at a time: status pill, project name,
    instruction, detail line. Tapping the message (or the
    «لیست کامل رو ببین» button) calls `onOpenList`.
  - Auto-advance every ~4 s; pause while touched (resumes 2.5 s
    after release), while the tab is hidden, and with 0–1
    messages. Manual: prev/next buttons, dots, swipe (≥40 px).
    Counter («۲ از ۵») + dots. Chevron directions mirror in RTL.
  - Honest empty states, bilingual: loading "…"; signed out →
    the calm `SignInPrompt` («برای دیدن پیام‌ها وارد شوید»);
    load failure → «پیام‌ها بارگذاری نشدند.»; no tasks →
    «هنوز پیامی نیست — کاری که به اکومایند بسپاری، نتیجه‌اش اینجا
    می‌چرخه.» Nothing is mocked or invented.
  - The crossfade is framer-motion on the card content only;
    reduced motion renders a plain swap (the messages still cycle
    — the turning is the content changing, not a spinning element).

### 3. Rotation, confined to the orb (the GPU lesson)

`frontend/src/app/globals.css` adds `.echomind-sphere-rotator`
(one slow revolution, ~16 s) + `@keyframes
echomind-sphere-turn`, and a reduced-motion rule that stops it.
`HomeHub` wraps `LivingOrb` in that span only while the sphere
is open, so the specular highlight sweeps around the sphere while
the messages cycle — the "like a globe" Mahdi asked for.

The rule from rounds 3/5 is obeyed exactly: NO transform or
animation was added to the orbit container or to any of the 8
node buttons. The container keeps its round-5 `translateZ(0)`
layer and its static rings; the nodes stay plain positioned
buttons. The only moving elements are the orb wrapper (inside the
orb button) and the message card below the orbit, in normal flow.
The probe asserts all 9 buttons (orb + 8 nodes) still have
geometry after the rotation runs.

### 4. Tap a message → the full list

`frontend/src/app/components/DelegatedWork.tsx`: the section
gains `id="echomind-delegated-work"` (one attribute, nothing
else changed). `HomeHub.openFullList` closes the sphere, then
scrolls to it after the layout settles (rAF + 60 ms): closing
the sphere shortens the hero above the list, so scrolling in the
same tick aimed at a target that moved mid-scroll (the first
probe run measured top −131 that way).

### 5. Unread badge

A small gold count badge rides on the orb button itself
(`data-sphere-badge`) while `unreadCount > 0`. Opening the
sphere marks the current messages seen (the owner is viewing
them), which clears the badge; while it stays open, a refresh
marks newly arrived terminal transitions seen too, because the
sphere auto-advances through all of them.

## Verification (overlay `~/workspace/echomind/.verify-round12/`)

Built from the round-11 overlay (rsync `--link-dest`, no
`--delete` — the round-11 lesson) + staging rsync.

- `npx tsc --noEmit` — **exit 0, 0 errors**.
- `node scripts/test-message-sphere.mjs` — **11/11** (new:
  ordering, detail wording fa+en, honest empty feed, unread
  rules incl. changed-status-again, seen-map storage round-trip
  + corrupt fallback, advance wrap, counter, status labels).
- `node scripts/test-speech.mjs` — **pass** (unchanged).
- `node scripts/test-server-transcription.mjs` — **24/24**.
- `node scripts/test-network.mjs` — **5/5**.
- `node scripts/test-open-app.mjs` — **63/63**.
- `node scripts/test-task-notifications.mjs` — **pass**.
- `NEXT_PUBLIC_API_URL=http://127.0.0.1:18080/api/v1 npm run
  export:android` — **exit 0**; the built page chunk contains
  `echomind-sphere-rotator`, «روی دایره بزن», and
  `__echomindTestMessages`.
- Headless probe `probe-round12.mjs` — **44/44** at 412 px (fa
  locale, mock API, fake MediaRecorder + fake native speech
  plugin; results in `probe12/probe-results.json`):
  - **S1 (6 probe tasks, 2 projects):** badge «۴» before the
    tap; teacher «۴ پیام تازه — روی دایره بزن»; orb does not
    rotate while closed; orb tap opens the sphere on the FAILED
    message first, counter «۱ از ۶», detail «انجام نشد، علتش:
    build broke»; opening clears the badge; the orb rotates
    while open; the tap dispatches **0** listen events and
    starts **0** speech sessions; auto-advance turns to the
    needs_owner message at ~4 s («۲ از ۶»); manual next →
    most-recent done («۳ از ۶»); dot 6 → proposed («۶ از ۶»);
    holding the card 5 s pauses the cycle (still «۶ از ۶»);
    releasing resumes and wraps to «۱ از ۶»; tapping a message
    scrolls the full list into view (top 113, main scrollTop
    997) and closes the sphere; all 9 orbit buttons keep
    geometry after rotation.
  - **S2 (no data, signed out):** no badge; orb tap still opens;
    honest empty state — the sign-in prompt, no invented
    messages; 0 listen events.
  - **S3 (mic still works):** mic tap → fake start called,
    listening notice «در حال شنیدن…» for ~6 s (trace sampled
    every 400 ms), then the honest no-speech notice from the
    round-11 watchdog; second tap stops the session; 0
    listen-request events anywhere.

### Two bugs the probe caught (both fixed in this round)

1. **The feed stayed English after the locale flipped to fa.**
   The page mounts with locale "en" and only then reads the
   stored "fa"; the hook derived the feed once at load time, so
   the detail lines read "Not done — reason: build broke" while
   the teacher line, counter and status pill were already
   Persian. Fixed by deriving from the stored raw source with
   `useMemo` (re-derive on lang, no refetch). The probe's detail
   check now passes with the Persian wording.
2. **"Check the list" scrolled to a moving target.** Closing
   the sphere and scrolling in the same tick measured top −131
   — the unmount shortened the hero mid-scroll. Fixed by
   scrolling after the layout settles (rAF + 60 ms); the probe
   now measures top 113 with the list in view. The probe's
   scroll assertion was also relaxed from "top ≥ 0" to
   "intersects the viewport + the page actually scrolled", which
   is the honest form of "the list is in view".

### Probe-harness notes (not app bugs)

- The first probe run was 39/44: the two bugs above, plus the
  hold test tapped the card CENTRE — which is the message
  button, so the "hold" actually opened the list and closed the
  sphere (the release/resume and message-tap checks then failed
  on the closed card). The hold now targets the card's eyebrow
  line (a plain `<p>`). The S3 mic check also failed on the
  first run (`waitNotice` never saw "در حال شنیدن" although the
  session ran — a probe timing flake); the reworked S3 samples
  the notice every 400 ms and the trace shows the listening
  notice for ~5.7 s, so the mic behaviour itself is proven, not
  the wait loop.
- The S3 trace also shows the round-11 6 s no-results watchdog
  doing its job: with zero partials the session ends as the
  visible «صدایی شنیده نشد» instead of silence.

## Files changed (staging only — no push, no CI, no APK)

| File | Change |
|---|---|
| `frontend/src/services/messageSphere.ts` | NEW — pure feed derivation, unread, advance, counter |
| `frontend/src/app/hooks/useSphereMessages.ts` | NEW — data hook (same loader as DelegatedWork, no notifier) |
| `frontend/src/app/components/MessageSphere.tsx` | NEW — the cycling message card |
| `frontend/src/app/components/HomeHub.tsx` | Orb is a message sphere, not a mic; badge; teacher lines |
| `frontend/src/app/components/DelegatedWork.tsx` | `id="echomind-delegated-work"` on the section (one attribute) |
| `frontend/src/app/globals.css` | `.echomind-sphere-rotator` + turn keyframes + reduced-motion |
| `frontend/scripts/test-message-sphere.mjs` | NEW — 11 Node cases |
| `docs/echomind-message-sphere-round12.md` | This doc |

Not touched (as briefed): `ChatInput.tsx`, `NativeShell.tsx`,
`speech.ts`, `useSpeechRecognition.ts`,
`serverTranscription.ts`, `appLauncher.ts`, `page.tsx`,
`taskNotifications.ts`, `Glass.tsx`.

## Honest limits — what only the phone can prove

- **Rotation smoothness on Samsung WebView is unproven
  headlessly.** The probe proves the rotation class is applied
  only to the orb wrapper, the nodes keep geometry, and nothing
  on the container or nodes moves — but whether the 16 s turn
  renders smoothly (and whether the nodes stay painted while it
  turns) only the phone can show. Same GPU caveat as rounds 3/5:
  if nodes vanish while the sphere turns, the rotation — not the
  nodes — is the suspect, and the fix would be to drop the turn,
  not to touch the nodes.
- **Live task data still needs PR #2 merge + the backend.**
  The sphere reads the real projects/tasks endpoints; on the
  stale Railway backend (and without sign-in) it honestly shows
  the sign-in empty state, as the probe's S2 proves. With PR #2
  merged and Mahdi signed in, the same feed fills with his real
  delegated work.
- **The probe data hook is test-only.** `__echomindTestMessages`
  is never set by the app; it only substitutes the task list in
  the headless probe (no Clerk session there). It cannot leak
  user data and it never calls the API.
- **Double polling.** `MessageSphere` and `DelegatedWork` each
  poll projects + tasks every 30 s (same endpoints, same
  cadence). Two identical GETs per cycle on a personal app — a
  known trade-off for keeping this round additive; a shared
  cache would be a separate change.
- No push, no CI, no APK for round 12 — staging only, branch
  `doodombeh/echomind-next`, base round-11 commit `8cb4d26b`.

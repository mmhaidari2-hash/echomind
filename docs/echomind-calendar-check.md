# EchoMind calendar check (9 Dec 2026)

Mahdi typed «تقویم رو چک کن» on his 8 Dec 2026 phone test and
EchoMind answered with the honest no-model message, because no
calendar engine existed. This slice adds it: a deterministic,
offline, bilingual calendar read that answers from the phone's
own calendar — today or tomorrow — or says honestly why it
cannot.

## How a command flows

1. `frontend/src/app/lib/calendarCommand.ts` — pure parser.
   Recognises the check family in Persian and English:
   «تقویم رو چک کن», «امروز چی دارم», «برنامه فردام چیه», «ببین
   امروز چیزی دارم یا نه», "check my calendar", "what's on
   today", "any meetings tomorrow". Word order is free,
   possessives tolerated («تقویمم», «برنامه‌م», "my calendar"),
   tomorrow only when a tomorrow word appears without a today
   word. Guards keep look-alikes in chat («تقویم میلادی چیه»,
   «برنامه تلویزیون چیه», "what's on tv today", «یه جلسه بذار»,
   "schedule a meeting").
2. `frontend/src/app/page.tsx` — engine order: open-app runs
   FIRST, so «تقویم رو باز کن» and the bare «تقویم» keep opening
   the Calendar app (the established, phone-tested meaning).
   Only check-shaped commands reach the calendar branch. The
   reply speaks the command's language, like the open-app
   receipts.
3. `frontend/src/services/calendarService.ts` — permission flow
   (check, ask the system once, else the honest permission
   reply), the local-day window (DST-safe), and exact filtering:
   timed events by overlap, all-day events by UTC date matching
   the local date. Plugin calls are time-bounded (round-11
   lesson).
4. `CalendarPlugin.java` (EchoMindCalendar) — read-only
   `CalendarContract.Instances` query over a window widened by a
   day each side (all-day events sit at UTC midnight), visible
   calendars only, cancelled instances skipped, cap 200.
   Permission missing returns `granted: false` — never a fake
   empty day. Registered in `MainActivity`; `READ_CALENDAR` in
   the manifest (runtime-requested).

## Exact reply texts

Events today (EN): `Today you have:` then one `• 09:30–10:30
Dentist` line per event (start order, titles verbatim, at most
15 listed then `…and {n} more.`). FA: `امروز این‌ها رو داری:`
with Persian digits (`• ۰۹:۳۰–۱۰:۳۰ Dentist`).

No events: EN `Nothing on your calendar today.` / FA `امروز
چیزی تو تقویمت نیست.` (tomorrow variants likewise). All-day
lines: `• all day — Birthday` / `• تمام روز — Birthday`.

Permission missing: EN "I can't read your calendar yet —
calendar permission is off. Allow it in Settings → Apps →
EchoMind → Permissions → Calendar, then ask me again." FA
«هنوز نمی‌تونم تقویمت رو بخونم — اجازهٔ تقویم خاموشه. توی
تنظیمات ← برنامه‌ها ← EchoMind ← مجوزها ← تقویم روشنش کن،
بعد دوباره بپرس.» Browser: "I can only read your calendar
from the phone app, not from the browser." Failure: "I
couldn't read your calendar just now — try again in a moment."

## Tests

`frontend/scripts/test-calendar.mjs` (Node, stub deps, native
plugin untouched): parser FA/EN today+tomorrow, chat guards,
open-app/calendar engine order, exact reply strings, service
permission/filter/window behaviour, and a permanent
Mahdi-style hard-test section starting from his real
«تقویم رو چک کن». CI: new `frontend-tests.yml` (typecheck +
open-app + calendar + verify-android) runs on pull requests;
the APK and backend workflows gained `pull_request` triggers
so a PR proves the Java compiles and the backend suite stays
green.

## Honest limitations

- One day per command (today or tomorrow). «امروز و فردا چی
  دارم» answers today.
- Read-only: creating/cancelling events is a later slice; those
  phrasings stay chat by guard.
- A multi-day timed event that started yesterday is listed with
  its start/end times (no date shown).
- The bare noun «تقویم» still opens the Calendar app (open-app
  engine wins, by design); a check needs a check/question word.
- Not yet phone-tested: the native read and the permission
  dialog need Mahdi's device test after merge, like every
  EchoMind slice. No APK ships before his hard tests pass on
  the phone.

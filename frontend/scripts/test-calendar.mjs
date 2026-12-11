#!/usr/bin/env node
/**
 * Calendar-check tests — runs in plain Node, no phone needed.
 *
 * Compiles frontend/src/app/lib/calendarCommand.ts (with
 * openAppCommand.ts, copy.ts) and frontend/src/services/
 * calendarService.ts (with appLauncher.ts) using the repo's tsc,
 * then exercises them with stub plugin deps (the native plugin is
 * never touched):
 *  - parser: «تقویم رو چک کن» and its colloquial family in
 *    Persian and English — «امروز چی دارم», «برنامه فردام چیه»,
 *    «ببین امروز چیزی دارم یا نه», "what's on today", "any
 *    meetings tomorrow" — today vs tomorrow, word-order and
 *    possessive tolerance;
 *  - guards: chat that must NOT become a calendar check
 *    («امروز هوا چطوره», «تقویم میلادی چیه», "what's on tv
 *    today", "schedule a meeting", «یه جلسه بذار»);
 *  - engine order (the page checks open-app first): «تقویم رو
 *    باز کن» and the bare «تقویم» still open the Calendar app,
 *    «تقویم رو چک کن» reads the calendar;
 *  - reply text: exact FA+EN strings for events today, no
 *    events, tomorrow, all-day lines, the 15-event cap, and the
 *    permission / unavailable / error lines;
 *  - service: not-native -> unavailable; permission denied ->
 *    permission (no read attempted); granted -> events filtered
 *    to the exact local day (timed overlap, all-day by UTC date);
 *    plugin failure -> error.
 *  - Mahdi-style hard tests (permanent): his real colloquial
 *    commands, starting with the «تقویم رو چک کن» he typed on
 *    8 Dec 2026. No APK ships to Mahdi unless every one passes.
 *
 * Usage (from the frontend directory):
 *   node scripts/test-calendar.mjs
 * Exit code 0 = all cases pass.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const calendarTs = join(here, "..", "src", "app", "lib", "calendarCommand.ts");
const openAppTs = join(here, "..", "src", "app", "lib", "openAppCommand.ts");
const copyTs = join(here, "..", "src", "app", "lib", "copy.ts");
const serviceTs = join(here, "..", "src", "services", "calendarService.ts");
const launcherTs = join(here, "..", "src", "services", "appLauncher.ts");
const outDir = mkdtempSync(join(tmpdir(), "echomind-calendar-test-"));

const tsc = join(here, "..", "node_modules", ".bin", "tsc");
const compiled = spawnSync(
  tsc,
  [
    calendarTs,
    openAppTs,
    copyTs,
    serviceTs,
    launcherTs,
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
  throw new Error("tsc failed to compile calendarCommand/calendarService");
}

const { parseCalendarCommand, formatCalendarReply } = await import(
  join(outDir, "app", "lib", "calendarCommand.js")
);
const { parseOpenAppCommand } = await import(
  join(outDir, "app", "lib", "openAppCommand.js")
);
const { copy } = await import(join(outDir, "app", "lib", "copy.js"));
const { createCalendarService, calendarWindow, filterEventsForWindow } =
  await import(join(outDir, "services", "calendarService.js"));

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}
let hardPassed = 0;
async function hardCheck(name, fn) {
  await fn();
  passed += 1;
  hardPassed += 1;
  console.log(`ok ${passed} - [hard] ${name}`);
}

// ---- parser: Persian, today ----
const faToday = [
  "تقویم رو چک کن",
  "تقویم رو چک کنی",
  "تقویمم رو چک کن",
  "چک کن تقویم رو",
  "تقویم رو نگا کن",
  "تقویم رو بررسی کن",
  "امروز تقویم رو ببین",
  "تقویم امروز",
  "تقویم رو ببین",
  "امروز چی دارم",
  "امروز چی دارم؟",
  "چی دارم امروز",
  "چی دارم",
  "برنامه‌م چیه",
  "برنامه امروزم چیه",
  "امروز برنامه‌م چیه",
  "برنامه امروز",
  "ببین امروز چیزی دارم یا نه",
  "امروز جلسه دارم؟",
  "جلسه دارم",
  "امروز قرار دارم",
  "می‌تونی تقویم رو چک کنی",
  "لطفا تقویم رو چک کن",
  "امشب چی دارم",
  "باز امروز چی دارم",
];
for (const text of faToday) {
  await check(`FA "${text}" -> check today`, () => {
    assert.deepEqual(parseCalendarCommand(text), { kind: "check", day: "today" });
  });
}

// ---- parser: Persian, tomorrow ----
const faTomorrow = [
  "تقویم فردا رو چک کن",
  "فردا چی دارم",
  "برنامه فردام چیه",
  "تقویم فردا",
  "ببین فردا جلسه دارم",
  "فردا برنامه‌م چیه",
  "چی دارم فردا",
  "فردا تقویم رو ببین",
  "برنامه فردا چیه",
];
for (const text of faTomorrow) {
  await check(`FA "${text}" -> check tomorrow`, () => {
    assert.deepEqual(parseCalendarCommand(text), { kind: "check", day: "tomorrow" });
  });
}

// ---- parser: English, today ----
const enToday = [
  "check my calendar",
  "check the calendar",
  "check calendar",
  "what's on today",
  "whats on today",
  "what is on today",
  "what do i have today",
  "do i have anything today",
  "any meetings today",
  "what's my schedule today",
  "check my calendar please",
  "can you check my calendar",
  "what's on my calendar today",
  "do i have a meeting today",
  "calendar today",
  "my schedule today",
  "anything today",
  "see my calendar",
  "look at my calendar",
];
for (const text of enToday) {
  await check(`EN "${text}" -> check today`, () => {
    assert.deepEqual(parseCalendarCommand(text), { kind: "check", day: "today" });
  });
}

// ---- parser: English, tomorrow ----
const enTomorrow = [
  "check my calendar for tomorrow",
  "tomorrow check my calendar",
  "any meetings tomorrow",
  "what's on tomorrow",
  "my schedule tomorrow",
  "do i have anything tomorrow",
  "meetings tomorrow",
  "what do i have tomorrow",
  "check my calendar tomorrow",
];
for (const text of enTomorrow) {
  await check(`EN "${text}" -> check tomorrow`, () => {
    assert.deepEqual(parseCalendarCommand(text), { kind: "check", day: "tomorrow" });
  });
}

// ---- parser: chat that must NOT become a calendar check ----
const notCalendar = [
  "امروز هوا چطوره",
  "تقویم میلادی چیه",
  "برنامه نویسی چیه",
  "برنامه تلویزیون چیه",
  "امروز چندمه",
  "ساعت چنده",
  "تقویم رو باز کن",
  "کروم رو باز کن",
  "یه جلسه بذار فردا",
  "جلسه فردا رو کنسل کن",
  "تقویم",
  "چک کن",
  "دارم میرم جلسه",
  "تقویم چیه",
  "امروز میرم سفر",
  "what's the weather today",
  "what's on tv today",
  "open my calendar",
  "what is a calendar",
  "check the weather",
  "schedule a meeting tomorrow",
  "cancel my meeting tomorrow",
  "what's happening today",
  "calendar",
  "check",
  "i have a car",
  "add a meeting tomorrow",
];
for (const text of notCalendar) {
  await check(`"${text}" -> not a calendar check`, () => {
    assert.equal(parseCalendarCommand(text), null);
  });
}

// ---- engine order: the page checks open-app first ----
function route(text) {
  const open = parseOpenAppCommand(text);
  if (open) return open.kind === "open" ? `open:${open.appId}` : "open:unknown";
  const cal = parseCalendarCommand(text);
  if (cal) return `calendar:${cal.day}`;
  return "chat";
}
const routes = [
  ["تقویم رو باز کن", "open:calendar"],
  ["تقویم", "open:calendar"],
  ["open calendar", "open:calendar"],
  ["کروم رو باز کن", "open:chrome"],
  ["تقویم رو چک کن", "calendar:today"],
  ["امروز چی دارم", "calendar:today"],
  ["check my calendar", "calendar:today"],
  ["برنامه فردام چیه", "calendar:tomorrow"],
  ["امروز هوا چطوره", "chat"],
];
for (const [text, expected] of routes) {
  await check(`route "${text}" -> ${expected}`, () => {
    assert.equal(route(text), expected);
  });
}

// ---- reply text: exact FA+EN strings ----
const utc = (iso) => Date.parse(iso);
const dentist = { title: "Dentist", startMs: utc("2026-12-09T09:30:00Z"), endMs: utc("2026-12-09T10:30:00Z"), allDay: false };
const gym = { title: "Gym", startMs: utc("2026-12-09T07:00:00Z"), endMs: utc("2026-12-09T08:00:00Z"), allDay: false };

await check("EN events today: sorted, 24h times, verbatim titles", () => {
  assert.equal(
    formatCalendarReply([dentist, gym], "today", "en", copy.en, "UTC"),
    "Today you have:\n• 07:00–08:00 Gym\n• 09:30–10:30 Dentist",
  );
});
await check("FA events today: Persian header and digits", () => {
  assert.equal(
    formatCalendarReply([dentist, gym], "today", "fa", copy.fa, "UTC"),
    "امروز این‌ها رو داری:\n• ۰۷:۰۰–۰۸:۰۰ Gym\n• ۰۹:۳۰–۱۰:۳۰ Dentist",
  );
});
await check("EN no events today", () => {
  assert.equal(
    formatCalendarReply([], "today", "en", copy.en, "UTC"),
    "Nothing on your calendar today.",
  );
});
await check("FA no events today", () => {
  assert.equal(
    formatCalendarReply([], "today", "fa", copy.fa, "UTC"),
    "امروز چیزی تو تقویمت نیست.",
  );
});
await check("EN no events tomorrow", () => {
  assert.equal(
    formatCalendarReply([], "tomorrow", "en", copy.en, "UTC"),
    "Nothing on your calendar tomorrow.",
  );
});
await check("FA no events tomorrow", () => {
  assert.equal(
    formatCalendarReply([], "tomorrow", "fa", copy.fa, "UTC"),
    "فردا چیزی تو تقویمت نیست.",
  );
});
const birthday = { title: "Birthday", startMs: utc("2026-12-10T00:00:00Z"), endMs: utc("2026-12-11T00:00:00Z"), allDay: true };
await check("EN tomorrow with an all-day event", () => {
  assert.equal(
    formatCalendarReply([birthday], "tomorrow", "en", copy.en, "UTC"),
    "Tomorrow you have:\n• all day — Birthday",
  );
});
await check("FA tomorrow with an all-day event", () => {
  assert.equal(
    formatCalendarReply([birthday], "tomorrow", "fa", copy.fa, "UTC"),
    "فردا این‌ها رو داری:\n• تمام روز — Birthday",
  );
});
await check("empty title reads as No title / بدون عنوان", () => {
  const untitled = { title: "  ", startMs: utc("2026-12-09T12:00:00Z"), endMs: utc("2026-12-09T12:00:00Z"), allDay: false };
  assert.equal(
    formatCalendarReply([untitled], "today", "en", copy.en, "UTC"),
    "Today you have:\n• 12:00 No title",
  );
  assert.equal(
    formatCalendarReply([untitled], "today", "fa", copy.fa, "UTC"),
    "امروز این‌ها رو داری:\n• ۱۲:۰۰ بدون عنوان",
  );
});
await check("more than 15 events: 15 listed, the rest counted", () => {
  const many = Array.from({ length: 17 }, (_, i) => ({
    title: `Event ${i + 1}`,
    startMs: utc("2026-12-09T00:00:00Z") + i * 3600000,
    endMs: utc("2026-12-09T00:00:00Z") + i * 3600000 + 1800000,
    allDay: false,
  }));
  const reply = formatCalendarReply(many, "today", "en", copy.en, "UTC");
  const lines = reply.split("\n");
  assert.equal(lines.length, 17); // header + 15 events + more-line
  assert.equal(lines[16], "…and 2 more.");
});
await check("permission lines name the missing permission and the fix", () => {
  assert.equal(
    copy.en.calendarPermission,
    "I can't read your calendar yet — calendar permission is off. Allow it in Settings → Apps → EchoMind → Permissions → Calendar, then ask me again.",
  );
  assert.equal(
    copy.fa.calendarPermission,
    "هنوز نمی‌تونم تقویمت رو بخونم — اجازهٔ تقویم خاموشه. توی تنظیمات ← برنامه‌ها ← EchoMind ← مجوزها ← تقویم روشنش کن، بعد دوباره بپرس.",
  );
});
await check("unavailable and error lines are exact", () => {
  assert.equal(
    copy.en.calendarUnavailable,
    "I can only read your calendar from the phone app, not from the browser.",
  );
  assert.equal(
    copy.fa.calendarUnavailable,
    "تقویم رو فقط از اپ گوشی می‌تونم بخونم، نه از مرورگر.",
  );
  assert.equal(
    copy.en.calendarError,
    "I couldn't read your calendar just now — try again in a moment.",
  );
  assert.equal(
    copy.fa.calendarError,
    "الان نتونستم تقویمت رو بخونم — یه لحظه دیگه دوباره بپرس.",
  );
});

// ---- service: stub deps, no native plugin ----
function stubDeps(overrides = {}) {
  const calls = [];
  const deps = {
    isNative: () => true,
    checkPermission: async () => {
      calls.push(["checkPermission"]);
      return overrides.check ?? true;
    },
    requestPermission: async () => {
      calls.push(["requestPermission"]);
      return overrides.request ?? true;
    },
    getEvents: async (beginMs, endMs) => {
      calls.push(["getEvents", beginMs, endMs]);
      if (overrides.eventsError) throw new Error("plugin failed");
      return overrides.events ?? { granted: true, events: [] };
    },
    ...overrides.deps,
  };
  return { calls, deps };
}
const now = new Date(2026, 11, 9, 12, 0, 0); // local noon, 9 Dec 2026

await check("not native -> unavailable, no plugin calls", async () => {
  const { calls, deps } = stubDeps({ deps: { isNative: () => false } });
  const service = createCalendarService(deps);
  assert.deepEqual(await service.checkCalendar("today", now), {
    ok: false,
    day: "today",
    reason: "unavailable",
  });
  assert.deepEqual(calls, []);
});
await check("permission denied -> permission, calendar never read", async () => {
  const { calls, deps } = stubDeps({ check: false, request: false });
  const service = createCalendarService(deps);
  assert.deepEqual(await service.checkCalendar("today", now), {
    ok: false,
    day: "today",
    reason: "permission",
  });
  assert.deepEqual(calls, [["checkPermission"], ["requestPermission"]]);
});
await check("permission granted on request -> the day is read", async () => {
  const { calls, deps } = stubDeps({ check: false, request: true });
  const service = createCalendarService(deps);
  const result = await service.checkCalendar("today", now);
  assert.equal(result.ok, true);
  assert.equal(calls[2][0], "getEvents");
});
await check("revoked between check and read -> permission, not a fake empty day", async () => {
  const { deps } = stubDeps({ events: { granted: false, events: [] } });
  const service = createCalendarService(deps);
  assert.deepEqual(await service.checkCalendar("tomorrow", now), {
    ok: false,
    day: "tomorrow",
    reason: "permission",
  });
});
await check("plugin failure -> error", async () => {
  const { deps } = stubDeps({ eventsError: true });
  const service = createCalendarService(deps);
  assert.deepEqual(await service.checkCalendar("today", now), {
    ok: false,
    day: "today",
    reason: "error",
  });
});
await check("today window is the local day; tomorrow starts where today ends", () => {
  const today = calendarWindow("today", now);
  const tomorrow = calendarWindow("tomorrow", now);
  const begin = new Date(today.beginMs);
  assert.equal(begin.getHours(), 0);
  assert.equal(begin.getMinutes(), 0);
  assert.equal(begin.getDate(), 9);
  assert.equal(tomorrow.beginMs, today.endMs);
  const hours = (today.endMs - today.beginMs) / 3600000;
  assert.ok([23, 24, 25].includes(hours), `day length ${hours}h`);
});
await check("filtering: timed by overlap, all-day by UTC date", () => {
  const window = calendarWindow("today", now);
  const beginDate = new Date(window.beginMs);
  const allDayStart = Date.UTC(
    beginDate.getFullYear(),
    beginDate.getMonth(),
    beginDate.getDate(),
  );
  const inside = { title: "Inside", startMs: window.beginMs + 3600000, endMs: window.beginMs + 7200000, allDay: false };
  const yesterday = { title: "Yesterday", startMs: window.beginMs - 7200000, endMs: window.beginMs - 3600000, allDay: false };
  const overnight = { title: "Overnight", startMs: window.beginMs - 3600000, endMs: window.beginMs + 3600000, allDay: false };
  const allDayToday = { title: "AllDay", startMs: allDayStart, endMs: allDayStart + 86400000, allDay: true };
  const allDayYesterday = { title: "OldAllDay", startMs: allDayStart - 86400000, endMs: allDayStart, allDay: true };
  const kept = filterEventsForWindow(
    [inside, yesterday, overnight, allDayToday, allDayYesterday],
    window,
  );
  assert.deepEqual(
    kept.map((event) => event.title),
    ["Inside", "Overnight", "AllDay"],
  );
});
await check("service returns only the asked day's events", async () => {
  const window = calendarWindow("tomorrow", now);
  const tomorrowEvent = { title: "Tomorrow thing", startMs: window.beginMs + 3600000, endMs: window.beginMs + 7200000, allDay: false };
  const todayEvent = { title: "Today thing", startMs: window.beginMs - 3600000, endMs: window.beginMs - 1800000, allDay: false };
  const { deps } = stubDeps({
    events: { granted: true, events: [todayEvent, tomorrowEvent] },
  });
  const service = createCalendarService(deps);
  const result = await service.checkCalendar("tomorrow", now);
  assert.deepEqual(result, { ok: true, day: "tomorrow", events: [tomorrowEvent] });
});

// ---- Mahdi-style hard tests (permanent, 9 Dec 2026) ----
// Mahdi's rule: EchoMind must understand colloquial, natural
// language — the user never memorises exact phrases. These are
// his real commands and their natural variants. No APK ships to
// Mahdi unless every one passes.
const hardCalendar = [
  ["تقویم رو چک کن", "today"], // his 8 Dec 2026 phone-test command
  ["امروز چی دارم", "today"],
  ["برنامه فردام چیه", "tomorrow"],
  ["ببین امروز چیزی دارم یا نه", "today"],
  ["تقویمم رو چک کن", "today"],
  ["فردا جلسه دارم؟", "tomorrow"],
  ["امروز چی دارم؟", "today"],
  ["چک کن تقویم رو", "today"],
  ["check my calendar", "today"],
  ["what's on today", "today"],
  ["any meetings tomorrow", "tomorrow"],
];
for (const [text, day] of hardCalendar) {
  await hardCheck(`"${text}" -> calendar ${day}`, () => {
    assert.equal(route(text), `calendar:${day}`);
  });
}
const hardGuards = [
  ["تقویم رو باز کن", "open:calendar"],
  ["تقویم", "open:calendar"],
  ["امروز هوا چطوره", "chat"],
  ["کروم رو باز کن", "open:chrome"],
];
for (const [text, expected] of hardGuards) {
  await hardCheck(`"${text}" -> ${expected} (calendar must not steal it)`, () => {
    assert.equal(route(text), expected);
  });
}
await hardCheck("«تقویم رو چک کن» answered in Persian, events verbatim", () => {
  const reply = formatCalendarReply([dentist], "today", "fa", copy.fa, "UTC");
  assert.equal(reply, "امروز این‌ها رو داری:\n• ۰۹:۳۰–۱۰:۳۰ Dentist");
});
await hardCheck("empty day answered honestly in Persian", () => {
  const reply = formatCalendarReply([], "today", "fa", copy.fa, "UTC");
  assert.equal(reply, "امروز چیزی تو تقویمت نیست.");
});

rmSync(outDir, { recursive: true, force: true });

console.log(
  `test-calendar: ${passed} cases passed (Mahdi-style hard tests: ${hardPassed} passed)`,
);

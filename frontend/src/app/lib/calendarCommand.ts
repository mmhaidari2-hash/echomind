/**
 * "Check my calendar" commands — deterministic, local, no backend.
 *
 * Mahdi typed «تقویم رو چک کن» on his phone test (8 Dec 2026) and
 * EchoMind answered with the honest no-model message, because no
 * calendar engine existed. This module is that engine's command
 * side: it recognises a calendar-check command in English or
 * Persian and says which day to read (today or tomorrow). The
 * calendar read itself lives in services/calendarService.ts, the
 * native side in CalendarPlugin.java. The reply text is built
 * here (formatCalendarReply) from the copy table, so the exact
 * words are unit-tested in plain Node.
 *
 * Rules, deliberately strict so chat messages never misfire (the
 * same discipline as openAppCommand.ts):
 * - the WHOLE message must be the command (after the shared
 *   normalisation: lower-casing, Persian normalisation, stripping
 *   a leading "please" / «لطفا» and trailing punctuation);
 * - a calendar anchor must be present: the calendar noun
 *   («تقویم» / «کالندر» / "calendar") with a check verb or a day
 *   word, the «چی دارم» family («امروز چی دارم», «ببین امروز چیزی
 *   دارم یا نه», «جلسه دارم؟»), a possessive/day schedule phrase
 *   («برنامه‌م چیه», «برنامه فردام چیه»), or the English schedule
 *   forms ("what's on today", "any meetings tomorrow", "what do
 *   i have today", "my schedule tomorrow");
 * - colloquial verbs count the way people talk: «چک کن» / «چکش
 *   کن», «ببین» / «ببینم», «نگا کن», «بررسی کن»; word order is
 *   free («چک کن تقویم رو», «امروز تقویم رو ببین», "tomorrow
 *   check my calendar") and possessives are tolerated
 *   («تقویمم», «برنامه‌م», "my calendar");
 * - the day is tomorrow only when a tomorrow word («فردا» /
 *   "tomorrow") appears without a today word; everything else
 *   reads today («تقویم رو چک کن» means today);
 * - guards keep look-alikes in chat: open verbs belong to the
 *   open-app engine («تقویم رو باز کن» opens the Calendar app —
 *   the page checks open-app FIRST, so the bare noun «تقویم»
 *   keeps its established open-app meaning and this parser does
 *   not claim it); create/cancel verbs are not checks («یه جلسه
 *   بذار», «جلسه رو کنسل کن», "schedule a meeting"); topic
 *   questions stay chat («تقویم میلادی چیه», «برنامه تلویزیون
 *   چیه», «امروز هوا چطوره», "what's on tv today", "what is a
 *   calendar"); movement statements stay chat («دارم میرم
 *   جلسه»).
 *
 * The parser is pure text-in / decision-out, so voice transcripts
 * reuse it unchanged, exactly like the open-app parser.
 */

import {
  normalizeCommandText,
  stripCommandPleasantries,
} from "./openAppCommand";

export type CalendarDay = "today" | "tomorrow";

export type CalendarCommand = { kind: "check"; day: CalendarDay };

export type CalendarEventItem = {
  title: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
};

/** The reply strings, from the copy table (copy.ts). Declared
    here so the formatter stays pure and testable without the UI. */
export type CalendarCopy = {
  calendarTodayHeader: string;
  calendarTomorrowHeader: string;
  calendarNoneToday: string;
  calendarNoneTomorrow: string;
  calendarAllDay: string;
  calendarNoTitle: string;
  calendarMore: string;
};

const FA_TOMORROW = new Set(["فردا", "فردام", "فردای"]);
const FA_TODAY = new Set(["امروز", "امروزم", "امشب"]);
const EN_TOMORROW = new Set(["tomorrow", "tomorrows"]);
const EN_TODAY = new Set(["today", "tonight"]);

const FA_CALENDAR_NOUN = new Set(["تقویم", "تقویمم", "کالندر", "کالندرم"]);
const FA_CHECK_VERB = new Set([
  "چک", "چکش", "ببین", "ببینم", "ببینید", "ببینیم",
  "نگا", "نگاه", "بررسی",
]);
const FA_HAVE_OBJECT = new Set(["چی", "چیزی", "جلسه", "قرار", "کاری", "برنامه"]);

/** Words that make the message something else entirely: creating
    or cancelling events (not this slice), calendar-system topic
    questions, TV schedules, date questions, movement. */
const FA_GUARD = new Set([
  "بذار", "بزار", "بساز", "اضافه", "ثبت", "کنسل", "لغو", "حذف",
  "میلادی", "شمسی", "قمری", "تلویزیون", "چندم", "چندمه",
  "میرم", "رفتم", "هوا",
]);
const EN_GUARD = new Set([
  "add", "create", "book", "cancel", "cancelled", "canceled",
  "delete", "remove", "reschedule", "weather", "tv", "television",
  "news", "going",
]);
const EN_MEETING_WORD = new Set([
  "meeting", "meetings", "event", "events",
  "appointment", "appointments", "plan", "plans",
]);

function hasSequence(tokens: string[], sequence: string[]): boolean {
  for (let i = 0; i + sequence.length <= tokens.length; i += 1) {
    if (sequence.every((word, j) => tokens[i + j] === word)) return true;
  }
  return false;
}

/**
 * Parse a whole message as a calendar-check command.
 * Returns the day to read, or null when the message is not a
 * calendar check at all (it falls through to chat — or to the
 * open-app engine, which the page checks first).
 */
export function parseCalendarCommand(text: string): CalendarCommand | null {
  let normalized = stripCommandPleasantries(normalizeCommandText(text));
  if (!normalized) return null;
  // Apostrophes are spelling, not meaning: "what's" -> "whats".
  normalized = normalized.replace(/['’]/g, "");
  // «ببین امروز چیزی دارم یا نه» / "check my calendar or not" — the
  // "or not" tail is part of the question, not a second clause.
  normalized = normalized.replace(/\s+(?:یا نه|or not)$/, "");
  // Question form counts as a command, same as open-app:
  // «می‌تونی تقویم رو چک کنی؟», "can you check my calendar?"
  normalized = normalized
    .replace(/^(?:می\s?تونی|می\s?تونید|می\s?توانی|می\s?توانید|میتونی|میتونید)\s+/, "")
    .replace(/^(?:can you|could you)\s+/, "");
  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const has = (word: string) => tokens.includes(word);
  const hasAny = (set: Set<string>) => tokens.some((token) => set.has(token));

  // --- guards: other intents keep their own engines / chat ---
  // Open verbs belong to the open-app engine («تقویم رو باز کن»,
  // "open my calendar"). «باز» counts only with its verb family,
  // so «باز امروز چی دارم» ("again — what do I have today") is
  // still a check.
  if (
    has("اوپن") ||
    has("open") ||
    has("launch") ||
    hasSequence(tokens, ["باز", "کن"]) ||
    hasSequence(tokens, ["باز", "کنی"]) ||
    hasSequence(tokens, ["باز", "کنید"]) ||
    hasSequence(tokens, ["بازش", "کن"]) ||
    tokens.some((token) =>
      ["بازکن", "بازکنی", "بازکنید", "بازشکن", "بازشکنی", "بازشکنید"].includes(token),
    )
  ) {
    return null;
  }
  if (hasAny(FA_GUARD) || hasAny(EN_GUARD)) return null;
  if (hasSequence(tokens, ["می", "رم"])) return null; // «دارم می‌رم جلسه»
  // "schedule a meeting" is creating, "my schedule" is checking.
  if (
    hasSequence(tokens, ["schedule", "a"]) ||
    hasSequence(tokens, ["schedule", "an"]) ||
    hasSequence(tokens, ["schedule", "the"])
  ) {
    return null;
  }
  // Definitional questions stay chat: "what is a calendar".
  if (hasSequence(tokens, ["what", "is", "a"]) || hasSequence(tokens, ["whats", "a"])) {
    return null;
  }

  const tomorrowWord = hasAny(FA_TOMORROW) || hasAny(EN_TOMORROW);
  const todayWord = hasAny(FA_TODAY) || hasAny(EN_TODAY);
  const dayWord = tomorrowWord || todayWord;
  const day: CalendarDay = tomorrowWord && !todayWord ? "tomorrow" : "today";

  // --- Persian anchors ---
  const faNoun = hasAny(FA_CALENDAR_NOUN);
  const faCheck = hasAny(FA_CHECK_VERB);
  const faHave = has("دارم") && hasAny(FA_HAVE_OBJECT);
  // «برنامه‌م» (normalised «برنامه م» / «برنامه ام», or joined
  // «برنامم») and «برنامه» with a day word («برنامه امروز»).
  const faSchedule =
    has("برنامم") ||
    hasSequence(tokens, ["برنامه", "م"]) ||
    hasSequence(tokens, ["برنامه", "ام"]) ||
    (has("برنامه") && dayWord);
  const faQuestion = has("چیه");
  const faMatch =
    (faNoun && (faCheck || dayWord || faHave)) ||
    faHave ||
    (faSchedule && (faQuestion || faCheck || dayWord || faHave)) ||
    (has("برنامه") && dayWord);

  // --- English anchors ---
  const enNoun = has("calendar") || has("calender");
  const enCheck = has("check") || has("look") || has("see");
  const whatsOn =
    hasSequence(tokens, ["whats", "on"]) || hasSequence(tokens, ["what", "is", "on"]);
  const doIHave =
    (hasSequence(tokens, ["do", "i", "have"]) ||
      hasSequence(tokens, ["have", "i", "got"]) ||
      hasSequence(tokens, ["i", "have"])) &&
    // A day word anchors the bare form too: "what do i have
    // today" asks about the day's schedule, same as the
    // meeting-word and "anything" forms. (Caught by the suite's
    // first run, 10 Dec 2026.)
    (hasAny(EN_MEETING_WORD) || has("anything") || dayWord);
  const anyEvents = has("any") && hasAny(EN_MEETING_WORD);
  const meetingDay = hasAny(EN_MEETING_WORD) && dayWord;
  const anythingDay = has("anything") && dayWord;
  const enSchedule =
    (has("my") && has("schedule")) || (has("schedule") && dayWord);
  const enMatch =
    (enNoun && (enCheck || dayWord || whatsOn || anyEvents || doIHave)) ||
    whatsOn ||
    doIHave ||
    anyEvents ||
    meetingDay ||
    anythingDay ||
    enSchedule;

  if (!faMatch && !enMatch) return null;
  return { kind: "check", day };
}

/** At most this many events are listed; the rest are counted
    honestly ("…and 3 more.") instead of flooding the chat. */
const MAX_LISTED_EVENTS = 15;

/**
 * Build the calendar reply in the command's language. Event
 * titles are verbatim; times are formatted for the reply locale
 * (Persian digits for fa, 24-hour for en-GB). Events are listed
 * in start order. `timeZone` exists for deterministic tests; the
 * app passes nothing and gets the phone's zone.
 */
export function formatCalendarReply(
  events: CalendarEventItem[],
  day: CalendarDay,
  locale: "en" | "fa",
  strings: CalendarCopy,
  timeZone?: string,
): string {
  if (events.length === 0) {
    return day === "tomorrow"
      ? strings.calendarNoneTomorrow
      : strings.calendarNoneToday;
  }
  const timeFormat = new Intl.DateTimeFormat(
    locale === "fa" ? "fa-IR" : "en-GB",
    {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    },
  );
  const sorted = [...events].sort(
    (a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title),
  );
  const lines = sorted.slice(0, MAX_LISTED_EVENTS).map((event) => {
    const title = event.title.trim() || strings.calendarNoTitle;
    if (event.allDay) return `• ${strings.calendarAllDay} — ${title}`;
    const start = timeFormat.format(new Date(event.startMs));
    if (event.endMs > event.startMs) {
      const end = timeFormat.format(new Date(event.endMs));
      return `• ${start}–${end} ${title}`;
    }
    return `• ${start} ${title}`;
  });
  const header =
    day === "tomorrow"
      ? strings.calendarTomorrowHeader
      : strings.calendarTodayHeader;
  const rest = sorted.length - lines.length;
  const more =
    rest > 0 ? `\n${strings.calendarMore.replace("{n}", String(rest))}` : "";
  return `${header}\n${lines.join("\n")}${more}`;
}

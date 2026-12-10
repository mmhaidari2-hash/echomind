/**
 * Read the phone's calendar — the "check my calendar" action.
 *
 * Mahdi typed «تقویم رو چک کن» (8 Dec 2026 phone test) and got the
 * honest no-model message, because no calendar read existed. This
 * service is the read side: it asks the native EchoMindCalendar
 * plugin (CalendarPlugin.java) for the events in a day window and
 * filters them to the exact local day.
 *
 * The service is honest, never silent, never invents events:
 * - not native (web / PWA) -> "unavailable": the calendar lives
 *   on the phone, not in a browser;
 * - calendar permission off (after one system request) ->
 *   "permission": the reply names what is missing and how to
 *   grant it;
 * - the plugin call failed or hung -> "error".
 *
 * Window and filtering: the window is the local day (midnight to
 * midnight, DST-safe via the Date constructor). The native side
 * queries a window widened by a day on each side, because Android
 * stores all-day events at UTC midnight — in a timezone behind
 * UTC, today's all-day event begins "yesterday" in local time.
 * Filtering therefore happens here, where the local date is
 * known: timed events must overlap the window; all-day events
 * must carry the target local date as their UTC date.
 *
 * The real plugin is loaded lazily (dynamic import) so this
 * module is importable in a plain Node test: tests inject stub
 * deps through createCalendarService() and never touch the
 * native plugin — the same pattern as services/appLauncher.ts.
 */

import type { CalendarDay, CalendarEventItem } from "../app/lib/calendarCommand";
import { withTimeout } from "./appLauncher";

/** The only surface the service needs from the native plugin. */
export type CalendarDeps = {
  isNative: () => boolean;
  /** True when READ_CALENDAR is already granted. */
  checkPermission: () => Promise<boolean>;
  /** Ask the system once; true when the user grants it. */
  requestPermission: () => Promise<boolean>;
  /** Raw events around the window (native widens it); granted is
      false when permission was revoked between check and read. */
  getEvents: (
    beginMs: number,
    endMs: number,
  ) => Promise<{ granted: boolean; events: CalendarEventItem[] }>;
};

/** Round-11 lesson, same bound as the app launcher: a hung plugin
    call must end as an honest "error", never strand the send. */
const CALENDAR_TIMEOUT_MS = 5000;

export type CalendarCheckResult =
  | { ok: true; day: CalendarDay; events: CalendarEventItem[] }
  | { ok: false; day: CalendarDay; reason: "permission" | "unavailable" | "error" };

/** The local-day window for today/tomorrow. Date-constructor
    arithmetic keeps 23/25-hour DST days correct. */
export function calendarWindow(
  day: CalendarDay,
  now: Date,
): { beginMs: number; endMs: number } {
  const start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + (day === "tomorrow" ? 1 : 0),
  );
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  return { beginMs: start.getTime(), endMs: end.getTime() };
}

function localDateKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function utcDateKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`;
}

/** Keep only the events that belong to the window's local day:
    timed events by overlap, all-day events by UTC date matching
    the window's local date (Android stores all-day starts at UTC
    midnight of the calendar date). */
export function filterEventsForWindow(
  events: CalendarEventItem[],
  window: { beginMs: number; endMs: number },
): CalendarEventItem[] {
  const targetDate = localDateKey(window.beginMs);
  return events.filter((event) =>
    event.allDay
      ? utcDateKey(event.startMs) === targetDate
      : event.startMs < window.endMs && event.endMs > window.beginMs,
  );
}

export function createCalendarService(deps: CalendarDeps) {
  return {
    async checkCalendar(
      day: CalendarDay,
      now: Date = new Date(),
    ): Promise<CalendarCheckResult> {
      if (!deps.isNative()) {
        return { ok: false, day, reason: "unavailable" };
      }
      try {
        let granted = await withTimeout(
          deps.checkPermission(),
          CALENDAR_TIMEOUT_MS,
        );
        if (!granted) {
          granted = await withTimeout(
            deps.requestPermission(),
            CALENDAR_TIMEOUT_MS,
          );
        }
        if (!granted) return { ok: false, day, reason: "permission" };
        const window = calendarWindow(day, now);
        const raw = await withTimeout(
          deps.getEvents(window.beginMs, window.endMs),
          CALENDAR_TIMEOUT_MS,
        );
        if (!raw.granted) return { ok: false, day, reason: "permission" };
        return {
          ok: true,
          day,
          events: filterEventsForWindow(raw.events, window),
        };
      } catch {
        return { ok: false, day, reason: "error" };
      }
    },
  };
}

export type CalendarService = ReturnType<typeof createCalendarService>;

type EchoMindCalendarPlugin = {
  checkPermissions: () => Promise<{ calendar: string }>;
  requestPermissions: (options?: {
    permissions: string[];
  }) => Promise<{ calendar: string }>;
  getEvents: (options: {
    beginMs: number;
    endMs: number;
  }) => Promise<{ granted: boolean; events: CalendarEventItem[] }>;
};

let realService: CalendarService | null = null;

/** The production service, backed by the native EchoMindCalendar
    plugin (CalendarPlugin.java, registered in MainActivity). */
export async function getCalendarService(): Promise<CalendarService> {
  if (realService) return realService;
  const [{ registerPlugin, Capacitor }] = await Promise.all([
    import("@capacitor/core"),
  ]);
  const plugin = registerPlugin<EchoMindCalendarPlugin>("EchoMindCalendar");
  const deps: CalendarDeps = {
    isNative: () => Capacitor.isNativePlatform(),
    checkPermission: async () =>
      (await plugin.checkPermissions()).calendar === "granted",
    requestPermission: async () =>
      (await plugin.requestPermissions({ permissions: ["calendar"] }))
        .calendar === "granted",
    getEvents: (beginMs, endMs) => plugin.getEvents({ beginMs, endMs }),
  };
  realService = createCalendarService(deps);
  return realService;
}

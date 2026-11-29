/**
 * Message Sphere — the pure logic behind round 12 (the orb is no
 * longer a microphone; it is the sphere that shows EchoMind's
 * messages to the owner, one by one, like a globe turning).
 *
 * Mahdi's idea, in his words: «اون میکروفونی که وسطه رو نذار...
 * اونو فشار میدیم پیام‌هایی که تو می‌خوای به من بدی اونا بیاد رو،
 * مثلا کاری که می‌خوای انجام بدی یا انجام دادی، تو لیسته اونا
 * مشخص بشه... مثلا بگه اینا رو من انجام دادم، تو لیسته چک کن» +
 * «مثل کره بچرخه، دونه دونه پیام‌ها رو بچرخونیم».
 *
 * The feed is the REAL delegated-task list — nothing is mocked or
 * invented. Ordering: attention first (failed, then needs_owner),
 * then the most recent done, then running / proposed. The wording
 * for terminal messages is reused from taskNotifications.ts
 * (taskNotificationText — the same done/failed/needs-owner wording
 * as the notification contract), so the sphere and the
 * notifications never disagree.
 *
 * Unread: a terminal transition is unread until the owner views it
 * in the sphere. Seen state lives in localStorage under
 * MESSAGE_SPHERE_SEEN_KEY, the same pattern as TASK_SEEN_KEY —
 * a map of task id -> last-seen status. Non-terminal tasks never
 * count as unread (they are work in progress, not news).
 *
 * This module is pure (no React, no API import) so the Node test
 * script can compile it with tsc exactly like
 * test-task-notifications.mjs does for taskNotifications.ts. The
 * data loading lives in the useSphereMessages hook.
 */

import { taskNotificationText, type TaskLike } from "./taskNotifications";
import type { Locale } from "../app/lib/direction";

/** A delegated task as the sphere needs it. DelegatedTask (api.ts)
    is structurally compatible; the plan is optional here because
    the step count is only used for the running detail line. */
export type SphereTaskLike = TaskLike & {
  project_id: string;
  plan?: Array<{ status: string }>;
  created_at?: string;
  updated_at?: string;
};

export type SphereProjectLike = {
  id: string;
  name: string;
};

export type SphereProjectWithTasks = {
  project: SphereProjectLike;
  tasks: SphereTaskLike[];
};

export type SphereMessageGroup = "attention" | "done" | "active";

export type SphereMessage = {
  id: string;
  projectId: string;
  projectName: string;
  instruction: string;
  status: string;
  group: SphereMessageGroup;
  /** The one line under the instruction: the notification-contract
      wording for terminal messages, the step count for running
      ones, the confirmation ask for proposed ones. */
  detail: string;
  doneSteps: number;
  totalSteps: number;
  updatedAt: string;
};

/** localStorage key for the last-seen status of every task shown
    in the sphere. Separate from TASK_SEEN_KEY on purpose: the
    notifier records what it ANNOUNCED, the sphere records what the
    owner VIEWED. */
export const MESSAGE_SPHERE_SEEN_KEY = "echomind.message-sphere-seen";

export type SphereSeenMap = Record<string, string>;

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Latin digits -> Persian digits (fa locale only). */
export function toFaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)] ?? d);
}

/** "۲ از ۵" / "2 of 5" — the sphere counter, 1-based. */
export function formatSphereCounter(index: number, total: number, lang: Locale): string {
  if (total <= 0) return lang === "fa" ? "۰ از ۰" : "0 of 0";
  const current = toFaDigits(index + 1);
  const all = toFaDigits(total);
  return lang === "fa" ? `${current} از ${all}` : `${index + 1} of ${total}`;
}

export function sphereStatusLabel(status: string, lang: Locale): string {
  switch (status) {
    case "done":
      return lang === "fa" ? "انجام شد" : "Done";
    case "failed":
      return lang === "fa" ? "ناموفق" : "Failed";
    case "needs_owner":
      return lang === "fa" ? "نیاز به شما دارد" : "Needs you";
    case "running":
      return lang === "fa" ? "در حال اجرا" : "Running";
    case "proposed":
      return lang === "fa" ? "پیشنهاد شده" : "Proposed";
    default:
      return status;
  }
}

function sphereRank(status: string): number {
  switch (status) {
    case "failed":
      return 0;
    case "needs_owner":
      return 1;
    case "done":
      return 2;
    case "running":
      return 3;
    case "proposed":
      return 4;
    default:
      return 5;
  }
}

function sphereGroup(status: string): SphereMessageGroup {
  if (status === "failed" || status === "needs_owner") return "attention";
  if (status === "done") return "done";
  return "active";
}

function sphereDetail(task: SphereTaskLike, lang: Locale, doneSteps: number, totalSteps: number): string {
  const notice = taskNotificationText(task, lang);
  if (notice) return notice.body;
  if (task.status === "proposed") {
    return lang === "fa"
      ? "نیاز به تأیید شما دارد — از لیست تأیید کنید."
      : "Needs your confirmation — confirm it from the list.";
  }
  if (task.status === "running") {
    return lang === "fa"
      ? `${toFaDigits(doneSteps)} از ${toFaDigits(totalSteps)} مرحله انجام شد`
      : `${doneSteps}/${totalSteps} steps done`;
  }
  return (task.instruction || "").trim();
}

/**
 * Flatten projects + tasks into the sphere feed, ordered:
 * attention (failed, then needs_owner) first, then the most
 * recent done, then running / proposed. Within a rank, most
 * recently updated first; tasks without a timestamp keep their
 * input order (stable sort).
 */
export function deriveSphereMessages(
  projects: SphereProjectWithTasks[],
  lang: Locale,
): SphereMessage[] {
  const messages: SphereMessage[] = [];
  for (const { project, tasks } of projects) {
    for (const task of tasks ?? []) {
      const plan = task.plan ?? [];
      const doneSteps = plan.filter((step) => step.status === "done").length;
      messages.push({
        id: task.id,
        projectId: project.id,
        projectName: project.name,
        instruction: (task.instruction || "").trim(),
        status: task.status,
        group: sphereGroup(task.status),
        detail: sphereDetail(task, lang, doneSteps, plan.length),
        doneSteps,
        totalSteps: plan.length,
        updatedAt: task.updated_at ?? task.created_at ?? "",
      });
    }
  }
  const byUpdated = (a: SphereMessage, b: SphereMessage) =>
    b.updatedAt.localeCompare(a.updatedAt);
  messages.sort((a, b) => sphereRank(a.status) - sphereRank(b.status) || byUpdated(a, b));
  return messages;
}

export function isSphereTerminal(status: string): boolean {
  return status === "done" || status === "failed" || status === "needs_owner";
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  } catch {
    /* No storage (private mode, SSR) — callers get an empty map. */
  }
  return null;
}

export function loadSeenSphereStatuses(storage: StorageLike | null = defaultStorage()): SphereSeenMap {
  try {
    const raw = storage?.getItem(MESSAGE_SPHERE_SEEN_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as SphereSeenMap;
    }
    return {};
  } catch {
    return {};
  }
}

export function saveSeenSphereStatuses(
  seen: SphereSeenMap,
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    storage?.setItem(MESSAGE_SPHERE_SEEN_KEY, JSON.stringify(seen));
  } catch {
    /* Private mode — the in-memory map in the hook still dedupes
       this session. */
  }
}

/**
 * Terminal messages the owner has not viewed in the sphere yet:
 * a terminal status the seen map does not record, or records with
 * a different (older) status. Non-terminal tasks are never unread.
 */
export function computeUnreadSphere(
  messages: SphereMessage[],
  seen: SphereSeenMap,
): SphereMessage[] {
  return messages.filter(
    (message) => isSphereTerminal(message.status) && seen[message.id] !== message.status,
  );
}

/** Mark every current message seen (call when the sphere opens, and
    while it stays open — it auto-advances through all of them). */
export function markSphereSeen(
  messages: SphereMessage[],
  seen: SphereSeenMap,
): SphereSeenMap {
  const next: SphereSeenMap = { ...seen };
  for (const message of messages) next[message.id] = message.status;
  return next;
}

/** One step through the feed, wrapping at the ends. A single
    message (or none) never moves. */
export function advanceSphereIndex(
  current: number,
  total: number,
  direction: 1 | -1,
): number {
  if (total <= 1) return 0;
  const next = (current + direction) % total;
  return next < 0 ? next + total : next;
}

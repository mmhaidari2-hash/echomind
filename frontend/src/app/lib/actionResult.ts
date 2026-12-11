/**
 * The deterministic-engine contract — receipts + undo (9 Dec 2026).
 *
 * Spec: goals/echomind-mobile-assistant/files/
 * echomind-receipts-undo-spec.md (benchmark flaw 1: the giants
 * broke the basics with phantom success confirmations).
 *
 * Every deterministic engine execution returns an ActionResult:
 *  - a past-tense receipt in the command's language, sent only
 *    after the action actually happened ("Opened Chrome." is
 *    said after the launcher confirms, never before);
 *  - an explicit `undoable` flag — no engine may leave it
 *    undefined, and an undoable result must carry its `undo`;
 *  - the match confidence (exact / fuzzy / clarified), so the
 *    log shows where the matcher was unsure.
 *
 * Undo handlers are registered per engine (registerUndoHandler)
 * because log records persist on the phone as plain data — a
 * function cannot be stored. The record carries the structured
 * `action` string; the engine's handler interprets it.
 *
 * This module is pure types + tiny runtime guards, importable in
 * a plain Node test like the other engine modules.
 */

export type ConfidenceLevel = "exact" | "fuzzy" | "clarified";

export type ActionOutcome = "done" | "failed" | "clarified";

/** Why an action cannot be taken back — drives the honest
    cannot-undo sentence instead of a generic shrug. */
export type CannotUndoReason =
  | "app-opened"
  | "message-sent"
  | "call-placed"
  | "info-only"
  | "not-reversible";

export type UndoOutcome = {
  ok: boolean;
  /** Past-tense receipt for the undo itself, in the undo
      command's language («آلارم ساعت هفت و نیم رو لغو کردم.»). */
  receipt: string;
};

export type ActionResult = {
  /** Engine id: "open-app" / "alarm" / "timer" / "calendar-check" … */
  engine: string;
  /** Structured action: "open:chrome", "alarm.set:07:30". */
  action: string;
  result: ActionOutcome;
  /** What the user was told. Never empty for a done action. */
  receipt: string;
  /** REQUIRED and explicit for every engine execution. */
  undoable: boolean;
  /** Present iff undoable — performs the reversal. */
  undo?: () => Promise<UndoOutcome>;
  confidence: ConfidenceLevel;
  /** Human name of the thing an undo would act on, per language
      ("the 7:30 alarm" / «آلارم هفت و نیم») — used by the undo
      receipts and the offer question. For open-app this is the
      app label. */
  undoLabel?: { en: string; fa: string };
  /** Set when undoable is false and the reason has its own
      honest sentence. */
  cannotUndoReason?: CannotUndoReason;
};

/** The per-engine declaration the contract test enforces: every
    registered engine states up front whether its actions can be
    undone. An engine without a declaration fails the suite. */
export type EngineContract = {
  engine: string;
  undoable: boolean;
};

export const ENGINE_CONTRACTS: EngineContract[] = [
  // Opening an app cannot be taken back — the user closes it.
  // The honest cannot-undo sentence says exactly that.
  { engine: "open-app", undoable: false },
  // Reading the calendar changes nothing — there is nothing to
  // take back. «برگردون» after a calendar check answers with
  // the info-only sentence ("That was just an answer…").
  { engine: "calendar-check", undoable: false },
];

/** Returns a list of contract problems (empty = valid). Used by
    the unit test so an engine that forgets `undoable` turns the
    suite red instead of silently shipping. */
export function validateEngineContracts(
  contracts: EngineContract[] = ENGINE_CONTRACTS,
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const contract of contracts) {
    if (!contract.engine) problems.push("engine contract with no engine id");
    if (seen.has(contract.engine))
      problems.push(`duplicate engine contract: ${contract.engine}`);
    seen.add(contract.engine);
    if (typeof contract.undoable !== "boolean")
      problems.push(
        `engine "${contract.engine}" does not declare undoable explicitly`,
      );
  }
  return problems;
}

/** Runtime guard for a single result. Throws on a contract
    breach — engines call this before returning, tests call it
    directly. */
export function assertActionResult(result: ActionResult): void {
  if (!result.engine) throw new Error("ActionResult: missing engine");
  if (!result.action) throw new Error("ActionResult: missing action");
  if (typeof result.undoable !== "boolean")
    throw new Error(
      `ActionResult (${result.engine}): undoable must be declared explicitly`,
    );
  if (result.undoable && typeof result.undo !== "function")
    throw new Error(
      `ActionResult (${result.engine}): undoable result without an undo`,
    );
  if (result.result === "done" && !result.receipt)
    throw new Error(
      `ActionResult (${result.engine}): a done action must carry its receipt`,
    );
}

/** What an engine's undo handler receives: the persisted record
    (structured action + label), never a stored function. */
export type UndoRecordView = {
  id: string;
  engine: string;
  action: string;
  undoLabel?: { en: string; fa: string };
};

export type UndoHandler = (
  record: UndoRecordView,
  locale: "en" | "fa",
) => Promise<UndoOutcome>;

const undoHandlers = new Map<string, UndoHandler>();

/** Engines with reversible actions register how to reverse them.
    Open-app registers nothing: its actions are not reversible,
    and the cannot-undo sentence covers it. */
export function registerUndoHandler(
  engine: string,
  handler: UndoHandler,
): void {
  undoHandlers.set(engine, handler);
}

export function getUndoHandler(engine: string): UndoHandler | null {
  return undoHandlers.get(engine) ?? null;
}

/** Test hook: clear registrations between cases. */
export function clearUndoHandlers(): void {
  undoHandlers.clear();
}

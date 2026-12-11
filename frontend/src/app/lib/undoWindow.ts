/**
 * The undo window + performing an undo (9 Dec 2026,
 * receipts+undo spec §4).
 *
 * Spoken undo is single-layer: «برگردون» always means "the last
 * thing", never a deep stack («کدوم رو؟» is the ambiguity this
 * slice exists to kill). The window on the last done action
 * closes when a new action happens, after 5 minutes, or when
 * the user dismisses the receipt card. Tap-to-undo from the log
 * has no window: any still-live reversible action can be undone
 * from its row.
 *
 * Resolution outcomes:
 *  - undo: the last done action is reversible and in-window;
 *  - offer: the last action cannot be undone, but an earlier
 *    reversible action is still live — say so honestly about
 *    the last one and ask about the earlier one («کروم برگردون
 *    نداره. آلارم هفت و نیم هنوز هست؛ لغوش کنم؟»);
 *  - cannot: the last action cannot be undone and nothing
 *    reversible is live;
 *  - already-undone: the last event was an undo — a second
 *    «برگردون» is not a redo, it is nothing left;
 *  - nothing: no done action, window expired, or dismissed.
 *
 * Performing an undo goes through the engine's registered
 * handler (actionResult.ts). The original record becomes
 * `undone`; a new record with `undoOf` carries the undo's own
 * receipt. A failed undo is recorded as failed and answered
 * honestly — never as a phantom success.
 */

import { copy } from "./copy";
import {
  getUndoHandler,
  type UndoOutcome,
} from "./actionResult";
import type { ActionLog, ActionRecord } from "./actionLog";

export const UNDO_WINDOW_MS = 5 * 60 * 1000;

export type UndoResolution =
  | { kind: "undo"; record: ActionRecord }
  | { kind: "offer"; last: ActionRecord; candidate: ActionRecord }
  | { kind: "cannot"; last: ActionRecord }
  | { kind: "already-undone" }
  | { kind: "nothing" };

export function resolveUndo(
  records: ActionRecord[],
  now: number,
  dismissedRecordId?: string | null,
): UndoResolution {
  // Newest first (the log's list order). Failed and clarified
  // records did nothing, so they never become the undo target
  // and never close the window.
  const last = records.find(
    (record) => record.result === "done" || record.result === "undone",
  );
  if (!last) return { kind: "nothing" };
  if (last.undoOf || last.result === "undone")
    return { kind: "already-undone" };
  if (dismissedRecordId && dismissedRecordId === last.id)
    return { kind: "nothing" };
  if (last.undoable) {
    return now - last.ts <= UNDO_WINDOW_MS
      ? { kind: "undo", record: last }
      : { kind: "nothing" };
  }
  const candidate = records.find(
    (record) =>
      record.id !== last.id &&
      record.undoable &&
      record.result === "done" &&
      !record.undoOf,
  );
  return candidate
    ? { kind: "offer", last, candidate }
    : { kind: "cannot", last };
}

/** The honest cannot-undo sentence for a record, in the undo
    command's language. Short, factual, with the next step when
    there is one — no theatrical apology. */
export function cannotUndoReceipt(
  record: ActionRecord,
  locale: "en" | "fa",
): string {
  const text = copy[locale];
  const label = record.undoLabel?.[locale] ?? "";
  switch (record.cannotUndoReason) {
    case "app-opened":
      return text.undoCannotApp.replace("{app}", label);
    case "message-sent":
      return text.undoCannotMessage;
    case "call-placed":
      return text.undoCannotCall;
    case "info-only":
      return text.undoCannotInfo;
    default:
      return text.undoCannotGeneric;
  }
}

/** The offer question: honest about the last action, specific
    about the still-live reversible one. */
export function undoOfferReceipt(
  last: ActionRecord,
  candidate: ActionRecord,
  locale: "en" | "fa",
): string {
  const text = copy[locale];
  return text.undoOffer
    .replace("{last}", cannotUndoReceipt(last, locale))
    .replace("{thing}", candidate.undoLabel?.[locale] ?? candidate.action);
}

export type PerformUndoResult = {
  outcome: UndoOutcome;
  /** The undo's own log record (done or failed). */
  record: ActionRecord;
};

/** Run one record's undo through its engine handler and log the
    result. A missing handler is an honest failure, never a
    silent success. */
export async function performUndo(
  log: ActionLog,
  record: ActionRecord,
  utterance: string,
  locale: "en" | "fa",
): Promise<PerformUndoResult> {
  const text = copy[locale];
  const handler = getUndoHandler(record.engine);
  let outcome: UndoOutcome;
  if (!handler) {
    outcome = {
      ok: false,
      receipt: text.undoFailed.replace(
        "{thing}",
        record.undoLabel?.[locale] ?? record.action,
      ),
    };
  } else {
    try {
      outcome = await handler(
        {
          id: record.id,
          engine: record.engine,
          action: record.action,
          undoLabel: record.undoLabel,
        },
        locale,
      );
    } catch {
      outcome = {
        ok: false,
        receipt: text.undoFailed.replace(
          "{thing}",
          record.undoLabel?.[locale] ?? record.action,
        ),
      };
    }
  }
  if (outcome.ok) log.markUndone(record.id);
  const undoRecord = log.append({
    engine: record.engine,
    utterance,
    action: `undo:${record.action}`,
    result: outcome.ok ? "done" : "failed",
    receipt: outcome.receipt,
    undoable: false,
    undoOf: record.id,
    confidence: "exact",
    undoLabel: record.undoLabel,
  });
  return { outcome, record: undoRecord };
}

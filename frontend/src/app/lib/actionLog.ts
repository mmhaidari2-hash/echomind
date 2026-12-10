/**
 * The action log — "What I did" (9 Dec 2026).
 *
 * Spec: goals/echomind-mobile-assistant/files/
 * echomind-receipts-undo-spec.md §2.
 *
 * Every deterministic engine execution leaves a record the user
 * can read: what was asked, what was done, when, and the receipt
 * that was spoken. The log is the proof behind "It says what it
 * did" — and the place where a still-live reversible action
 * (tomorrow's alarm) can be undone by tap after the spoken-undo
 * window has closed.
 *
 * Privacy rules, enforced by the record shape:
 *  - on-device only: records persist in the app's private
 *    filesDir on the phone (EchoMindActionLog native plugin,
 *    services/actionLogStorage.ts), never uploaded, no
 *    account, no analytics. The storage adapter is injectable
 *    so tests run against in-memory stores; web/dev falls
 *    back to localStorage, clearly a development store.
 *  - no message bodies: the record type has no field for sent
 *    message text — only the structured action and a label
 *    (e.g. the recipient). append() builds the record field by
 *    field, so extra fields a caller passes cannot leak in.
 *  - retention cap: the newest 500 records or 30 days,
 *    whichever ends first; older records are pruned on append.
 *  - clearing the log clears history only — it never undoes
 *    actions, and the UI says so where the button lives.
 *
 * Pure logic over an injected storage adapter, so the Node test
 * suite exercises it with an in-memory store.
 */

import type {
  ActionOutcome,
  CannotUndoReason,
  ConfidenceLevel,
} from "./actionResult";

export type ActionRecord = {
  id: string;
  /** Epoch milliseconds (device-local time is a display concern). */
  ts: number;
  engine: string;
  /** The command as spoken/typed. */
  utterance: string;
  /** Structured action: "open:chrome", "undo:open:chrome". */
  action: string;
  result: ActionOutcome | "undone";
  /** The receipt the user was told. */
  receipt: string;
  undoable: boolean;
  /** Set when this record is itself an undo of another record. */
  undoOf?: string;
  confidence: ConfidenceLevel;
  undoLabel?: { en: string; fa: string };
  cannotUndoReason?: CannotUndoReason;
};

export type NewActionRecord = Omit<ActionRecord, "id" | "ts"> & {
  ts?: number;
};

export type ActionLogStorage = {
  read: () => string | null;
  write: (value: string) => void;
};

export const ACTION_LOG_MAX_RECORDS = 500;
export const ACTION_LOG_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const ACTION_LOG_STORAGE_KEY = "echomind.actionLog.v1";

let idCounter = 0;
function nextId(now: number): string {
  idCounter += 1;
  return `act_${now.toString(36)}_${idCounter.toString(36)}`;
}

export type ActionLog = {
  append: (record: NewActionRecord) => ActionRecord;
  /** Newest first. */
  list: () => ActionRecord[];
  markUndone: (id: string) => void;
  clear: () => void;
};

/** Parse a stored log payload into records. Anything that is
    not a JSON array of record-shaped items reads as an empty
    log, never a crash — the assistant must keep answering.
    Shared by the log itself and the storage migration
    (services/actionLogStorage.ts), so both apply exactly the
    same record filter. */
export function parseActionLogRecords(
  raw: string | null,
): ActionRecord[] {
  try {
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ActionRecord =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as ActionRecord).id === "string" &&
        typeof (item as ActionRecord).ts === "number",
    );
  } catch {
    return [];
  }
}

export function createActionLog(
  storage: ActionLogStorage,
  now: () => number = () => Date.now(),
): ActionLog {
  function load(): ActionRecord[] {
    return parseActionLogRecords(storage.read());
  }

  function save(records: ActionRecord[]): void {
    try {
      storage.write(JSON.stringify(records));
    } catch {
      // Storage full/blocked: the in-memory answer still went
      // out; losing history must not break the action itself.
    }
  }

  function prune(records: ActionRecord[]): ActionRecord[] {
    const cutoff = now() - ACTION_LOG_MAX_AGE_MS;
    return records
      .filter((record) => record.ts >= cutoff)
      .slice(0, ACTION_LOG_MAX_RECORDS);
  }

  return {
    append(input) {
      const ts = input.ts ?? now();
      // Built field by field: only the fields below can ever
      // reach storage — no message bodies, no stray payloads.
      const record: ActionRecord = {
        id: nextId(ts),
        ts,
        engine: input.engine,
        utterance: input.utterance,
        action: input.action,
        result: input.result,
        receipt: input.receipt,
        undoable: input.undoable,
        confidence: input.confidence,
        ...(input.undoOf ? { undoOf: input.undoOf } : {}),
        ...(input.undoLabel ? { undoLabel: input.undoLabel } : {}),
        ...(input.cannotUndoReason
          ? { cannotUndoReason: input.cannotUndoReason }
          : {}),
      };
      const records = prune([record, ...load()]);
      save(records);
      return record;
    },
    list() {
      return load();
    },
    markUndone(id) {
      const records = load().map((record) =>
        record.id === id ? { ...record, result: "undone" as const } : record,
      );
      save(records);
    },
    clear() {
      save([]);
    },
  };
}

/** The web/dev fallback storage: browser localStorage. On the
    phone the production store is the native filesDir plugin
    (services/actionLogStorage.ts) — localStorage is evictable
    by the OS and is NOT the durable store. It remains as the
    legacy source the one-time migration reads, and as the
    store for browser development. On the server (SSR) it is
    a no-op store; the page re-reads after mount. */
export function browserActionLogStorage(): ActionLogStorage {
  return {
    read: () => {
      try {
        return window.localStorage.getItem(ACTION_LOG_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    write: (value) => {
      try {
        window.localStorage.setItem(ACTION_LOG_STORAGE_KEY, value);
      } catch {
        // See save(): history loss must not break actions.
      }
    },
  };
}

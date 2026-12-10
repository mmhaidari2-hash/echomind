/**
 * Durable action-log storage — filesDir, not localStorage
 * (10 Dec 2026).
 *
 * The action log is the proof behind "It says what it did".
 * WebView localStorage can be evicted by the OS under storage
 * pressure and vanishes when WebView data is cleared, so the
 * production store is the native EchoMindActionLog plugin
 * (ActionLogPlugin.java): one JSON file in the app's private
 * filesDir, written atomically (temp file + rename), with a
 * corrupt file preserved as .bak and read back as an empty
 * log.
 *
 * This module adapts that async native bridge to the log's
 * synchronous storage interface (app/lib/actionLog.ts):
 * - an in-memory cache serves read()/write() synchronously,
 *   so existing callers and tests keep working unchanged;
 * - writes go through to the native file on a serialized
 *   queue (write-through; flush() awaits the queue, for
 *   tests and shutdown);
 * - ready() performs the startup load + one-time migration:
 *     native file exists  -> it wins; any leftover
 *       localStorage copy is stale and is cleared;
 *     native file missing + legacy localStorage records ->
 *       import them (same record filter as the log itself),
 *       write the native file, clear the localStorage copy;
 *     neither             -> empty log.
 *   Migration is idempotent: after it, the native file exists
 *   and the legacy copy is gone, so a second run changes
 *   nothing. Records appended before ready() resolves are
 *   merged with the loaded native records by id, so an early
 *   action can never clobber history.
 *
 * Failure honesty: a native read/write failure never breaks
 * an action — the cache keeps serving, ready() still
 * resolves, and the next write retries the file. Losing
 * history must not break the assistant; pretending history
 * is durable when it is not would be worse, so the dev/web
 * fallback (localStorage) is labelled dev-only wherever it
 * is used.
 *
 * The real plugin is loaded lazily (dynamic import) so this
 * module is importable in a plain Node test: tests inject a
 * fake bridge through createDurableActionLogStorage() — the
 * same pattern as services/calendarService.ts.
 */

import {
  ACTION_LOG_MAX_AGE_MS,
  ACTION_LOG_MAX_RECORDS,
  ACTION_LOG_STORAGE_KEY,
  browserActionLogStorage,
  parseActionLogRecords,
  type ActionLogStorage,
  type ActionRecord,
} from "../app/lib/actionLog";

/** The only surface this module needs from the native plugin.
    Mirrors ActionLogPlugin.java exactly: readLog validates
    the file (corrupt -> preserved as .bak, exists:false,
    recovered:true); writeLog is atomic (temp + rename) and
    rejects non-JSON-array content. */
export type ActionLogBridge = {
  readLog: () => Promise<{
    exists: boolean;
    content?: string;
    recovered?: boolean;
  }>;
  writeLog: (content: string) => Promise<void>;
};

/** The legacy (pre-filesDir) store the migration reads. The
    production legacy store is browserActionLogStorage(). */
export type LegacyLogStore = ActionLogStorage & {
  clear: () => void;
};

export type DurableActionLogStorage = {
  /** Synchronous storage for createActionLog(). */
  storage: ActionLogStorage;
  /** Startup load + migration. Always resolves. */
  ready: Promise<void>;
  /** Await all queued native writes (tests, shutdown). */
  flush: () => Promise<void>;
  /** True when the durable native store is backing the log;
      false in web/dev (localStorage fallback). */
  isDurable: () => boolean;
};

function pruneRecords(
  records: ActionRecord[],
  now: number,
): ActionRecord[] {
  const cutoff = now - ACTION_LOG_MAX_AGE_MS;
  return records
    .filter((record) => record.ts >= cutoff)
    .slice(0, ACTION_LOG_MAX_RECORDS);
}

/** Merge two record lists by id, newest first. Used when a
    write raced the startup load: neither side's records are
    lost. */
function mergeRecords(
  a: ActionRecord[],
  b: ActionRecord[],
  now: number,
): ActionRecord[] {
  const byId = new Map<string, ActionRecord>();
  for (const record of [...a, ...b]) {
    if (!byId.has(record.id)) byId.set(record.id, record);
  }
  return pruneRecords(
    [...byId.values()].sort((x, y) => y.ts - x.ts),
    now,
  );
}

export function createDurableActionLogStorage(
  resolveBridge: () => Promise<ActionLogBridge | null>,
  legacy: LegacyLogStore,
  now: () => number = () => Date.now(),
): DurableActionLogStorage {
  // Synchronous first paint: whatever the legacy store holds
  // is visible immediately; ready() reconciles with the
  // native file right after mount.
  let cache: string | null = null;
  try {
    cache = legacy.read();
  } catch {
    cache = null;
  }
  let loaded = false;
  let bridge: ActionLogBridge | null = null;
  let writeQueue: Promise<void> = Promise.resolve();
  // Records the cache was seeded with (the legacy copy) and
  // the last value written before ready() resolved. Only the
  // difference between the two counts as a pre-ready write —
  // the seed itself must never resurrect over native history
  // (e.g. records the user cleared after migration).
  const seedById = new Map(
    parseActionLogRecords(cache).map((record) => [record.id, record]),
  );
  let preReadyWrite: string | null = null;

  function queueWrite(value: string): void {
    const target = bridge;
    if (!target) return;
    writeQueue = writeQueue
      .then(() => target.writeLog(value))
      .catch(() => {
        // History loss must not break actions; the cache
        // still holds the records and the next write retries.
      });
  }

  const storage: ActionLogStorage = {
    read: () => cache,
    write: (value) => {
      cache = value;
      if (!loaded) {
        // Before ready(): the value stays in cache and
        // ready() merges the genuinely new/changed records
        // with the native records, then persists.
        preReadyWrite = value;
        return;
      }
      if (bridge) {
        queueWrite(value);
      } else {
        // Web/dev fallback: localStorage IS the store.
        try {
          legacy.write(value);
        } catch {
          // See queueWrite: history loss must not break
          // actions.
        }
      }
    },
  };

  async function loadAndMigrate(): Promise<void> {
    try {
      bridge = await resolveBridge();
    } catch {
      bridge = null;
    }
    if (!bridge) {
      // Web/dev: no native store. The cache already mirrors
      // the legacy store; writes pass through to it. Nothing
      // is migrated or cleared.
      loaded = true;
      return;
    }
    let nativeRecords: ActionRecord[] = [];
    let nativeExists = false;
    try {
      const result = await bridge.readLog();
      nativeExists = result.exists;
      if (result.exists) {
        nativeRecords = parseActionLogRecords(result.content ?? null);
      }
    } catch {
      // Native read failed: fall through with whatever the
      // cache holds; writes below still try to persist it.
    }

    const pendingRecords = (
      preReadyWrite ? parseActionLogRecords(preReadyWrite) : []
    ).filter((record) => {
      const seed = seedById.get(record.id);
      return !seed || JSON.stringify(seed) !== JSON.stringify(record);
    });
    const seedRecords = [...seedById.values()];
    let finalRecords: ActionRecord[];
    if (nativeExists) {
      // Native wins; merge any pre-ready writes by id. A
      // leftover legacy copy is stale (migration already ran
      // in an earlier build) — clear it so it can never be
      // re-imported over newer history.
      finalRecords = mergeRecords(nativeRecords, pendingRecords, now());
      try {
        legacy.clear();
      } catch {
        // Clearing is best-effort; the native file wins on
        // every future load regardless.
      }
    } else if (seedRecords.length > 0 || pendingRecords.length > 0) {
      // One-time migration: import the legacy records (plus
      // any pre-ready writes), then clear the legacy copy.
      // Idempotent — next run takes the native-exists branch
      // above.
      finalRecords = mergeRecords(seedRecords, pendingRecords, now());
      try {
        legacy.clear();
      } catch {
        // See above.
      }
    } else {
      finalRecords = [];
    }

    cache = JSON.stringify(finalRecords);
    loaded = true;
    // Persist the reconciled state (also creates the native
    // file on first run, which is what makes the migration
    // one-time).
    queueWrite(cache);
  }

  const ready = loadAndMigrate().catch(() => {
    loaded = true;
  });

  return {
    storage,
    ready,
    flush: () => writeQueue,
    isDurable: () => bridge !== null,
  };
}

/** The production legacy store: the old localStorage copy,
    with the clear the migration needs. */
export function legacyLocalStorageLogStore(): LegacyLogStore {
  const base = browserActionLogStorage();
  return {
    read: base.read,
    write: base.write,
    clear: () => {
      try {
        window.localStorage.removeItem(ACTION_LOG_STORAGE_KEY);
      } catch {
        // SSR / blocked storage: nothing to clear.
      }
    },
  };
}

type EchoMindActionLogPlugin = {
  readLog: () => Promise<{
    exists: boolean;
    content?: string;
    recovered?: boolean;
  }>;
  writeLog: (options: { content: string }) => Promise<void>;
};

let production: DurableActionLogStorage | null = null;

/** The production storage, backed by the native
    EchoMindActionLog plugin (ActionLogPlugin.java, registered
    in MainActivity) on the phone, and by the dev-only
    localStorage fallback in a browser. The bridge resolves
    inside ready(), so constructing this is synchronous and
    SSR-safe. */
export function createProductionActionLogStorage(): DurableActionLogStorage {
  if (production) return production;
  const legacy = legacyLocalStorageLogStore();
  let bridge: ActionLogBridge | null = null;
  async function resolveBridge(): Promise<ActionLogBridge | null> {
    if (bridge) return bridge;
    try {
      const { registerPlugin, Capacitor } = await import(
        "@capacitor/core"
      );
      if (!Capacitor.isNativePlatform()) return null;
      const plugin =
        registerPlugin<EchoMindActionLogPlugin>("EchoMindActionLog");
      bridge = {
        readLog: () => plugin.readLog(),
        writeLog: (content) => plugin.writeLog({ content }),
      };
      return bridge;
    } catch {
      return null;
    }
  }
  production = createDurableActionLogStorage(resolveBridge, legacy);
  return production;
}

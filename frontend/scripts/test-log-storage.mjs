#!/usr/bin/env node
/**
 * Durable action-log storage tests — runs in plain Node.
 *
 * Exercises services/actionLogStorage.ts (the filesDir
 * adapter + one-time localStorage migration) against a fake
 * native bridge that implements the EchoMindActionLog plugin
 * contract exactly as ActionLogPlugin.java does:
 * - writeLog validates a JSON array, writes a temp file,
 *   then renames it over the main file (atomic);
 * - readLog validates the main file; a corrupt file is
 *   preserved as .bak and reported { exists: false,
 *   recovered: true }; a leftover temp file is ignored.
 *
 * Cases: write/read round-trip, atomic-write crash (partial
 * temp file ignored, previous log intact), corrupt main
 * file -> .bak preserved + empty log, localStorage ->
 * filesDir migration (records preserved, legacy cleared,
 * second run a no-op, cleared history never resurrects),
 * write-before-ready merge, 500-record / 30-day pruning,
 * web fallback passthrough, and Mahdi-style hard tests:
 * the log survives an app restart and «برگردون» still
 * resolves to the migrated alarm.
 *
 * Usage (from the frontend verification copy):
 *   node scripts/test-log-storage.mjs
 * Exit code 0 = all cases pass.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(here, "..", "src");
const lib = (...parts) => join(srcRoot, "app", "lib", ...parts);
const svc = (...parts) => join(srcRoot, "services", ...parts);
const outDir = mkdtempSync(join(tmpdir(), "echomind-log-storage-test-"));

const tsc = join(here, "..", "node_modules", ".bin", "tsc");
const compiled = spawnSync(
  tsc,
  [
    lib("copy.ts"),
    lib("actionResult.ts"),
    lib("actionLog.ts"),
    lib("undoCommand.ts"),
    lib("undoWindow.ts"),
    svc("actionLogStorage.ts"),
    "--module",
    "commonjs",
    "--target",
    "es2020",
    "--moduleResolution",
    "node",
    "--esModuleInterop",
    "--skipLibCheck",
    "--rootDir",
    srcRoot,
    "--outDir",
    outDir,
  ],
  { encoding: "utf-8" },
);
if (compiled.status !== 0) {
  console.error(compiled.stdout, compiled.stderr);
  throw new Error("tsc failed to compile log-storage modules");
}

const { createActionLog, ACTION_LOG_MAX_RECORDS } = await import(
  join(outDir, "app", "lib", "actionLog.js")
);
const { parseUndoCommand } = await import(
  join(outDir, "app", "lib", "undoCommand.js")
);
const { resolveUndo } = await import(
  join(outDir, "app", "lib", "undoWindow.js")
);
const { createDurableActionLogStorage } = await import(
  join(outDir, "services", "actionLogStorage.js")
);

let passed = 0;
let failed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    failures.push(`${name}: ${error.message}`);
  }
}
async function checkAsync(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    failures.push(`${name}: ${error.message}`);
  }
}

/** In-memory filesDir implementing the plugin contract. */
function fakeFilesDir() {
  const fs = { main: null, tmp: null, bak: null, crashNextWrite: false };
  const bridge = {
    async readLog() {
      if (fs.main === null) return { exists: false };
      try {
        const parsed = JSON.parse(fs.main);
        if (!Array.isArray(parsed)) throw new Error("not an array");
        return { exists: true, content: fs.main };
      } catch {
        fs.bak = fs.main;
        fs.main = null;
        return { exists: false, recovered: true };
      }
    },
    async writeLog(content) {
      const parsed = JSON.parse(content);
      if (!Array.isArray(parsed)) throw new Error("not an array");
      if (fs.crashNextWrite) {
        fs.crashNextWrite = false;
        fs.tmp = content.slice(0, Math.floor(content.length / 2));
        throw new Error("simulated crash mid-write");
      }
      fs.tmp = content;
      fs.main = fs.tmp;
      fs.tmp = null;
    },
  };
  return { fs, bridge };
}

/** In-memory legacy localStorage store. */
function fakeLegacy(initial = null) {
  let value = initial;
  return {
    read: () => value,
    write: (next) => {
      value = next;
    },
    clear: () => {
      value = null;
    },
    peek: () => value,
  };
}

const NOW = 1_800_000_000_000;
const now = () => NOW;

function recordInput(overrides = {}) {
  return {
    engine: "open-app",
    utterance: "کروم رو باز کن",
    action: "open:chrome",
    result: "done",
    receipt: "کروم رو باز کردم.",
    undoable: false,
    confidence: "exact",
    cannotUndoReason: "app-opened",
    undoLabel: { en: "Chrome", fa: "کروم" },
    ...overrides,
  };
}

function alarmInput(overrides = {}) {
  return recordInput({
    engine: "alarm",
    utterance: "ساعت هفت و نیم آلارم بذار",
    action: "alarm:set:07:30",
    receipt: "آلارم ساعت هفت و نیم رو گذاشتم.",
    undoable: true,
    cannotUndoReason: undefined,
    undoLabel: { en: "the 7:30 alarm", fa: "آلارم هفت و نیم" },
    ...overrides,
  });
}

function legacyPayload(records) {
  return JSON.stringify(records);
}

function storedRecord(overrides = {}) {
  return {
    id: "act_legacy_1",
    ts: NOW - 60_000,
    engine: "open-app",
    utterance: "کروم رو باز کن",
    action: "open:chrome",
    result: "done",
    receipt: "کروم رو باز کردم.",
    undoable: false,
    confidence: "exact",
    cannotUndoReason: "app-opened",
    undoLabel: { en: "Chrome", fa: "کروم" },
    ...overrides,
  };
}

// ---- Round-trip + restart survival -------------------------

await checkAsync("round-trip: append persists to filesDir", async () => {
  const { fs, bridge } = fakeFilesDir();
  const durable = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await durable.ready;
  const log = createActionLog(durable.storage, now);
  log.append(recordInput());
  log.append(alarmInput());
  await durable.flush();
  const onDisk = JSON.parse(fs.main);
  assert.equal(onDisk.length, 2);
  assert.equal(onDisk[0].action, "alarm:set:07:30");
});

await checkAsync("hard: log survives an app restart", async () => {
  const { bridge } = fakeFilesDir();
  const first = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await first.ready;
  const log1 = createActionLog(first.storage, now);
  log1.append(recordInput());
  log1.append(alarmInput());
  await first.flush();

  // Restart: brand-new storage + log over the same filesDir,
  // empty legacy store (migration already cleared it).
  const second = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await second.ready;
  const log2 = createActionLog(second.storage, now);
  const records = log2.list();
  assert.equal(records.length, 2);
  assert.equal(records[0].receipt, "آلارم ساعت هفت و نیم رو گذاشتم.");
  assert.equal(second.isDurable(), true);
});

// ---- Atomic-write crash ------------------------------------

await checkAsync("crash mid-write: previous log intact, partial tmp ignored", async () => {
  const { fs, bridge } = fakeFilesDir();
  const durable = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await durable.ready;
  const log = createActionLog(durable.storage, now);
  log.append(recordInput());
  await durable.flush();
  const goodMain = fs.main;

  fs.crashNextWrite = true;
  log.append(alarmInput());
  await durable.flush();
  assert.equal(fs.main, goodMain, "main file must be untouched by the crashed write");
  assert.ok(fs.tmp && fs.tmp.length < fs.main.length + 200, "partial tmp left behind");

  // Restart: the partial tmp is ignored, the good log loads.
  const restarted = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await restarted.ready;
  const records = createActionLog(restarted.storage, now).list();
  assert.equal(records.length, 1);
  assert.equal(records[0].action, "open:chrome");

  // The next successful write recovers cleanly.
  const log2 = createActionLog(restarted.storage, now);
  log2.append(alarmInput());
  await restarted.flush();
  assert.equal(JSON.parse(fs.main).length, 2);
  assert.equal(fs.tmp, null);
});

// ---- Corrupt main file -------------------------------------

await checkAsync("corrupt main file: .bak preserved, empty log, append works", async () => {
  const { fs, bridge } = fakeFilesDir();
  fs.main = "{torn write, not json";
  const durable = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await durable.ready;
  assert.equal(fs.bak, "{torn write, not json");
  const log = createActionLog(durable.storage, now);
  assert.deepEqual(log.list(), []);
  log.append(recordInput());
  await durable.flush();
  assert.equal(JSON.parse(fs.main).length, 1);
  assert.equal(fs.bak, "{torn write, not json", "backup survives later writes");
});

// ---- Migration ---------------------------------------------

await checkAsync("migration: localStorage records imported, legacy cleared", async () => {
  const { fs, bridge } = fakeFilesDir();
  const legacy = fakeLegacy(
    legacyPayload([
      storedRecord({ id: "act_l2", ts: NOW - 30_000, action: "open:whatsapp" }),
      storedRecord({ id: "act_l1", ts: NOW - 90_000 }),
    ]),
  );
  const durable = createDurableActionLogStorage(async () => bridge, legacy, now);
  await durable.ready;
  await durable.flush();
  const records = createActionLog(durable.storage, now).list();
  assert.equal(records.length, 2);
  assert.equal(records[0].id, "act_l2");
  assert.equal(legacy.peek(), null, "legacy copy cleared after import");
  assert.equal(JSON.parse(fs.main).length, 2);
});

await checkAsync("migration: second run is a no-op (idempotent)", async () => {
  const { fs, bridge } = fakeFilesDir();
  const legacy = fakeLegacy(legacyPayload([storedRecord()]));
  const first = createDurableActionLogStorage(async () => bridge, legacy, now);
  await first.ready;
  await first.flush();
  const afterFirst = fs.main;

  const second = createDurableActionLogStorage(async () => bridge, legacy, now);
  await second.ready;
  await second.flush();
  assert.equal(createActionLog(second.storage, now).list().length, 1);
  assert.equal(fs.main, afterFirst, "no duplicate import on second run");
});

await checkAsync("migration: cleared history never resurrects from stale legacy", async () => {
  const { fs, bridge } = fakeFilesDir();
  // Native file exists and is empty (user cleared the log);
  // a stale legacy copy still holds pre-clear records.
  fs.main = "[]";
  const legacy = fakeLegacy(legacyPayload([storedRecord()]));
  const durable = createDurableActionLogStorage(async () => bridge, legacy, now);
  await durable.ready;
  await durable.flush();
  assert.deepEqual(createActionLog(durable.storage, now).list(), []);
  assert.equal(legacy.peek(), null);
});

await checkAsync("migration: corrupt legacy payload imports nothing, still clears", async () => {
  const { fs, bridge } = fakeFilesDir();
  const legacy = fakeLegacy("not json at all");
  const durable = createDurableActionLogStorage(async () => bridge, legacy, now);
  await durable.ready;
  await durable.flush();
  assert.deepEqual(createActionLog(durable.storage, now).list(), []);
  assert.equal(fs.main, "[]");
});

// ---- Write before ready ------------------------------------

await checkAsync("write before ready merges with native records", async () => {
  const { fs, bridge } = fakeFilesDir();
  fs.main = legacyPayload([storedRecord({ id: "act_native", ts: NOW - 120_000 })]);
  let releaseRead;
  const readGate = new Promise((resolve) => {
    releaseRead = resolve;
  });
  const slowBridge = {
    readLog: async () => {
      await readGate;
      return bridge.readLog();
    },
    writeLog: (content) => bridge.writeLog(content),
  };
  const durable = createDurableActionLogStorage(async () => slowBridge, fakeLegacy(), now);
  const log = createActionLog(durable.storage, now);
  log.append(alarmInput()); // lands before ready() resolves
  releaseRead();
  await durable.ready;
  await durable.flush();
  const records = log.list();
  assert.equal(records.length, 2);
  assert.equal(records[0].action, "alarm:set:07:30");
  assert.equal(records[1].id, "act_native");
  assert.equal(JSON.parse(fs.main).length, 2);
});

// ---- Pruning ------------------------------------------------

await checkAsync("pruning: 500-record cap still enforced over durable storage", async () => {
  const { fs, bridge } = fakeFilesDir();
  const durable = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await durable.ready;
  const log = createActionLog(durable.storage, now);
  for (let i = 0; i < ACTION_LOG_MAX_RECORDS + 5; i += 1) {
    log.append(recordInput({ ts: NOW - i * 1000 }));
  }
  await durable.flush();
  assert.equal(log.list().length, ACTION_LOG_MAX_RECORDS);
  assert.equal(JSON.parse(fs.main).length, ACTION_LOG_MAX_RECORDS);
});

await checkAsync("pruning: 30-day cap drops old migrated records", async () => {
  const { bridge } = fakeFilesDir();
  const legacy = fakeLegacy(
    legacyPayload([
      storedRecord({ id: "act_fresh", ts: NOW - 1000 }),
      storedRecord({ id: "act_old", ts: NOW - 31 * 24 * 60 * 60 * 1000 }),
    ]),
  );
  const durable = createDurableActionLogStorage(async () => bridge, legacy, now);
  await durable.ready;
  const records = createActionLog(durable.storage, now).list();
  assert.deepEqual(records.map((r) => r.id), ["act_fresh"]);
});

// ---- Web fallback -------------------------------------------

await checkAsync("web fallback: no bridge -> localStorage passthrough, nothing cleared", async () => {
  const legacy = fakeLegacy(legacyPayload([storedRecord()]));
  const durable = createDurableActionLogStorage(async () => null, legacy, now);
  await durable.ready;
  assert.equal(durable.isDurable(), false);
  const log = createActionLog(durable.storage, now);
  assert.equal(log.list().length, 1);
  log.append(alarmInput());
  assert.equal(JSON.parse(legacy.peek()).length, 2, "writes land in localStorage");
});

// ---- Mahdi hard tests ---------------------------------------

await checkAsync("hard: «برگردون» still undoes the migrated alarm", async () => {
  const { bridge } = fakeFilesDir();
  const legacy = fakeLegacy(
    legacyPayload([
      storedRecord({
        id: "act_alarm",
        ts: NOW - 30_000,
        engine: "alarm",
        utterance: "ساعت هفت و نیم آلارم بذار",
        action: "alarm:set:07:30",
        receipt: "آلارم ساعت هفت و نیم رو گذاشتم.",
        undoable: true,
        cannotUndoReason: undefined,
        undoLabel: { en: "the 7:30 alarm", fa: "آلارم هفت و نیم" },
      }),
    ]),
  );
  const durable = createDurableActionLogStorage(async () => bridge, legacy, now);
  await durable.ready;
  await durable.flush();

  // Restart, then Mahdi says «برگردون».
  const restarted = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await restarted.ready;
  const records = createActionLog(restarted.storage, now).list();
  const undo = parseUndoCommand("برگردون");
  assert.ok(undo, "«برگردون» must parse as an undo command");
  const resolution = resolveUndo(records, NOW);
  assert.equal(resolution.kind, "undo");
  assert.equal(resolution.record.id, "act_alarm");
});

check("hard: «برگردون خونه» after restart still never undoes", () => {
  assert.equal(parseUndoCommand("برگردون خونه"), null);
});

await checkAsync("hard: markUndone persists across restart", async () => {
  const { bridge } = fakeFilesDir();
  const first = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await first.ready;
  const log1 = createActionLog(first.storage, now);
  const record = log1.append(alarmInput());
  log1.markUndone(record.id);
  await first.flush();

  const second = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await second.ready;
  const records = createActionLog(second.storage, now).list();
  assert.equal(records[0].result, "undone");
  assert.equal(resolveUndo(records, NOW).kind, "already-undone");
});

await checkAsync("hard: clear() empties filesDir and stays empty after restart", async () => {
  const { fs, bridge } = fakeFilesDir();
  const first = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await first.ready;
  const log1 = createActionLog(first.storage, now);
  log1.append(recordInput());
  log1.clear();
  await first.flush();
  assert.equal(fs.main, "[]");

  const second = createDurableActionLogStorage(async () => bridge, fakeLegacy(), now);
  await second.ready;
  assert.deepEqual(createActionLog(second.storage, now).list(), []);
});

rmSync(outDir, { recursive: true, force: true });

console.log(`log-storage: ${passed} passed, ${failed} failed`);
for (const failure of failures) console.error(`FAIL ${failure}`);
process.exit(failed === 0 ? 0 : 1);

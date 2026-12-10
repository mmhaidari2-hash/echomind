#!/usr/bin/env node
/**
 * Receipts + undo tests — runs in plain Node, no phone needed.
 *
 * Compiles the deterministic-engine modules with the repo's tsc,
 * then exercises them directly:
 *  - the ActionResult contract: every engine declares
 *    `undoable` explicitly or the suite goes red (spec §6);
 *  - the action log: order, 500-record / 30-day caps, clear,
 *    and the no-message-body rule (spec §2);
 *  - the undo matcher: FA+EN phrases, «نه نه» prefixes, and the
 *    «برگردون خونه» guard (spec §3);
 *  - the undo window: last-action only, 5 minutes, dismissal,
 *    the offer case (alarm → Chrome → «برگردون»), already-undone
 *    (spec §4);
 *  - performing an undo through a fake alarm/timer engine:
 *    success receipts, honest failure receipts, missing handler;
 *  - confidence honesty: exact / fuzzy / ambiguous levels, the
 *    clarifying question, and one-turn answers («اولی»,
 *    "the first one", «آره») (spec §5);
 *  - Mahdi-style hard tests (permanent): his real phrasings.
 *    Wrong action = zero: an honest "can't" always beats a
 *    wrong guess. No APK ships to Mahdi unless every one passes.
 *
 * Usage (from the frontend verification copy):
 *   node scripts/test-receipts-undo.mjs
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
const outDir = mkdtempSync(join(tmpdir(), "echomind-receipts-undo-test-"));

const tsc = join(here, "..", "node_modules", ".bin", "tsc");
const compiled = spawnSync(
  tsc,
  [
    lib("openAppCommand.ts"),
    lib("copy.ts"),
    lib("actionResult.ts"),
    lib("actionLog.ts"),
    lib("undoCommand.ts"),
    lib("undoWindow.ts"),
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
  throw new Error("tsc failed to compile receipts+undo modules");
}

const out = (...parts) => join(outDir, "app", "lib", ...parts);
const {
  parseOpenAppCommand,
  matchOpenAppCommand,
  parseClarifyAnswer,
  openAppReplyLocale,
} = await import(out("openAppCommand.js"));
const { copy } = await import(out("copy.js"));
const {
  ENGINE_CONTRACTS,
  validateEngineContracts,
  assertActionResult,
  registerUndoHandler,
  clearUndoHandlers,
} = await import(out("actionResult.js"));
const { createActionLog, ACTION_LOG_MAX_RECORDS } = await import(
  out("actionLog.js")
);
const { parseUndoCommand } = await import(out("undoCommand.js"));
const {
  UNDO_WINDOW_MS,
  resolveUndo,
  performUndo,
  cannotUndoReceipt,
  undoOfferReceipt,
} = await import(out("undoWindow.js"));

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
  console.log(`ok ${passed} - HARD ${name}`);
}

// ---- fixtures: a fake alarm/timer engine + in-memory log ----
const ALARM_LABEL = { en: "the 7:30 alarm", fa: "آلارم هفت و نیم" };
const TIMER_LABEL = { en: "the timer", fa: "تایمر" };
let alarmAlive = true;
let timerAlive = true;
function registerFakeEngines() {
  clearUndoHandlers();
  registerUndoHandler("alarm", async (_record, locale) =>
    alarmAlive
      ? {
          ok: true,
          receipt:
            locale === "fa"
              ? "آلارم ساعت هفت و نیم رو لغو کردم."
              : "Cancelled the 7:30 alarm.",
        }
      : {
          ok: false,
          receipt:
            locale === "fa"
              ? "نتونستم برگردونم — آلارم هفت و نیم دیگه نیست."
              : "I couldn't undo it — the 7:30 alarm is already gone.",
        },
  );
  registerUndoHandler("timer", async (_record, locale) =>
    timerAlive
      ? {
          ok: true,
          receipt:
            locale === "fa" ? "تایمر رو لغو کردم." : "Cancelled the timer.",
        }
      : {
          ok: false,
          receipt:
            locale === "fa"
              ? "نتونستم برگردونم — تایمر دیگه نیست."
              : "I couldn't undo it — the timer is already gone.",
        },
  );
}
registerFakeEngines();

function memoryStorage() {
  let value = null;
  return {
    read: () => value,
    write: (next) => {
      value = next;
    },
    raw: () => value,
  };
}
let clock = 1_700_000_000_000;
const now = () => clock;
function freshLog() {
  return createActionLog(memoryStorage(), now);
}
function appendAlarm(log, ts = clock) {
  return log.append({
    engine: "alarm",
    utterance: "آلارم بذار ساعت هفت و نیم",
    action: "alarm.set:07:30",
    result: "done",
    receipt: "آلارم ساعت هفت و نیم رو گذاشتم.",
    undoable: true,
    confidence: "exact",
    undoLabel: ALARM_LABEL,
    ts,
  });
}
function appendTimer(log, ts = clock) {
  return log.append({
    engine: "timer",
    utterance: "set a timer",
    action: "timer.set:10m",
    result: "done",
    receipt: "Timer set for 10 minutes.",
    undoable: true,
    confidence: "exact",
    undoLabel: TIMER_LABEL,
    ts,
  });
}
function appendChrome(log, ts = clock) {
  return log.append({
    engine: "open-app",
    utterance: "کروم رو باز کن",
    action: "open:chrome",
    result: "done",
    receipt: "«کروم» رو باز کردم.",
    undoable: false,
    confidence: "exact",
    undoLabel: { en: "Chrome", fa: "کروم" },
    cannotUndoReason: "app-opened",
    ts,
  });
}

// ---- the ActionResult contract (spec §6) ----
await check("engine contracts are valid and include open-app", () => {
  assert.deepEqual(validateEngineContracts(), []);
  const openApp = ENGINE_CONTRACTS.find((c) => c.engine === "open-app");
  assert.equal(openApp?.undoable, false);
});
await check("an engine without explicit undoable fails validation", () => {
  const problems = validateEngineContracts([{ engine: "mystery" }]);
  assert.ok(problems.some((p) => p.includes("undoable")));
});
await check("assertActionResult rejects undoable without an undo", () => {
  assert.throws(() =>
    assertActionResult({
      engine: "alarm",
      action: "alarm.set:07:30",
      result: "done",
      receipt: "done",
      undoable: true,
      confidence: "exact",
    }),
  );
});
await check("assertActionResult rejects a done action with no receipt", () => {
  assert.throws(() =>
    assertActionResult({
      engine: "open-app",
      action: "open:chrome",
      result: "done",
      receipt: "",
      undoable: false,
      confidence: "exact",
    }),
  );
});
await check("assertActionResult accepts a well-formed result", () => {
  assertActionResult({
    engine: "open-app",
    action: "open:chrome",
    result: "done",
    receipt: "Opened Chrome.",
    undoable: false,
    confidence: "exact",
  });
});

// ---- the action log (spec §2) ----
await check("log lists newest first with receipts", () => {
  const log = freshLog();
  appendAlarm(log);
  appendChrome(log);
  const records = log.list();
  assert.equal(records.length, 2);
  assert.equal(records[0].action, "open:chrome");
  assert.equal(records[1].action, "alarm.set:07:30");
});
await check("log never stores a message body", () => {
  const storage = memoryStorage();
  const log = createActionLog(storage, now);
  const record = log.append({
    engine: "message-draft",
    utterance: "به علی پیام بده",
    action: "message.sent:ali",
    result: "done",
    receipt: "پیام فرستاده شد.",
    undoable: false,
    confidence: "exact",
    body: "secret message text",
  });
  assert.equal("body" in record, false);
  assert.equal(storage.raw().includes("secret message text"), false);
});
await check("log caps at 500 records, oldest dropped", () => {
  const log = freshLog();
  for (let i = 0; i < ACTION_LOG_MAX_RECORDS + 5; i += 1) {
    log.append({
      engine: "open-app",
      utterance: `cmd ${i}`,
      action: `open:app${i}`,
      result: "done",
      receipt: "done",
      undoable: false,
      confidence: "exact",
    });
  }
  const records = log.list();
  assert.equal(records.length, ACTION_LOG_MAX_RECORDS);
  assert.equal(records[0].action, `open:app${ACTION_LOG_MAX_RECORDS + 4}`);
});
await check("log prunes records older than 30 days", () => {
  const log = freshLog();
  appendAlarm(log, clock - 31 * 24 * 60 * 60 * 1000);
  appendChrome(log, clock);
  const records = log.list();
  assert.equal(records.length, 1);
  assert.equal(records[0].action, "open:chrome");
});
await check("markUndone flips the record; clear empties history only", () => {
  const log = freshLog();
  const alarm = appendAlarm(log);
  log.markUndone(alarm.id);
  assert.equal(log.list()[0].result, "undone");
  log.clear();
  assert.deepEqual(log.list(), []);
});
await check("a corrupt store reads as an empty log, never a crash", () => {
  const log = createActionLog(
    { read: () => "{not json", write: () => {} },
    now,
  );
  assert.deepEqual(log.list(), []);
});

// ---- the undo matcher (spec §3) ----
const strongUndo = [
  "برگردون",
  "برش گردون",
  "لغوش کن",
  "همون رو لغو کن",
  "پاکش کن",
  "کنسلش کن",
  "نه نه، برگردون",
  "اشتباه شد، برگردون",
  "undo",
  "undo that",
  "scratch that",
  "cancel that",
  "take it back",
  "no, undo",
  "wait, undo that",
];
for (const text of strongUndo) {
  await check(`undo "${text}" -> strong undo`, () => {
    assert.deepEqual(parseUndoCommand(text), { kind: "undo", weak: false });
  });
}
for (const text of ["ولش کن", "never mind", "forget it"]) {
  await check(`undo "${text}" -> weak undo`, () => {
    assert.deepEqual(parseUndoCommand(text), { kind: "undo", weak: true });
  });
}
const notUndo = [
  "برگردون خونه",
  "برگردون به خونه",
  "کروم رو برگردون",
  "لغو کن جلسه رو",
  "undo the meeting",
  "cancel my subscription",
  "سلام",
  "",
];
for (const text of notUndo) {
  await check(`undo "${text}" -> not an undo command`, () => {
    assert.equal(parseUndoCommand(text), null);
  });
}

// ---- the undo window (spec §4) ----
await check("window: nothing done -> nothing", () => {
  assert.deepEqual(resolveUndo([], clock), { kind: "nothing" });
});
await check("window: last reversible action in window -> undo it", () => {
  const log = freshLog();
  const alarm = appendAlarm(log);
  const resolution = resolveUndo(log.list(), clock);
  assert.equal(resolution.kind, "undo");
  assert.equal(resolution.record.id, alarm.id);
});
await check("window: after 5 minutes the spoken window is closed", () => {
  const log = freshLog();
  appendAlarm(log, clock);
  assert.deepEqual(
    resolveUndo(log.list(), clock + UNDO_WINDOW_MS + 1000),
    { kind: "nothing" },
  );
});
await check("window: a failed action does not close the window", () => {
  const log = freshLog();
  appendAlarm(log, clock);
  log.append({
    engine: "open-app",
    utterance: "فو رو باز کن",
    action: "open:unknown:فو",
    result: "failed",
    receipt: "اپی به اسم «فو» نمی‌شناسم.",
    undoable: false,
    confidence: "exact",
    ts: clock + 1000,
  });
  assert.equal(resolveUndo(log.list(), clock + 2000).kind, "undo");
});
await check("window: dismissed receipt card closes the window", () => {
  const log = freshLog();
  const alarm = appendAlarm(log);
  assert.deepEqual(resolveUndo(log.list(), clock, alarm.id), {
    kind: "nothing",
  });
});
await check("window: last not undoable + live reversible -> offer", () => {
  const log = freshLog();
  const alarm = appendAlarm(log, clock);
  appendChrome(log, clock + 1000);
  const resolution = resolveUndo(log.list(), clock + 2000);
  assert.equal(resolution.kind, "offer");
  assert.equal(resolution.candidate.id, alarm.id);
  assert.equal(resolution.last.action, "open:chrome");
});
await check("window: last not undoable, nothing live -> cannot", () => {
  const log = freshLog();
  appendChrome(log);
  assert.equal(resolveUndo(log.list(), clock).kind, "cannot");
});

// ---- performing an undo ----
await check("performUndo: alarm undone, original marked, undo logged", async () => {
  alarmAlive = true;
  const log = freshLog();
  const alarm = appendAlarm(log);
  const { outcome, record } = await performUndo(log, alarm, "برگردون", "fa");
  assert.equal(outcome.ok, true);
  assert.equal(outcome.receipt, "آلارم ساعت هفت و نیم رو لغو کردم.");
  const records = log.list();
  assert.equal(records.find((r) => r.id === alarm.id).result, "undone");
  assert.equal(record.undoOf, alarm.id);
  assert.equal(record.result, "done");
});
await check("performUndo: English receipt for an English undo", async () => {
  timerAlive = true;
  const log = freshLog();
  const timer = appendTimer(log);
  const { outcome } = await performUndo(log, timer, "scratch that", "en");
  assert.equal(outcome.receipt, "Cancelled the timer.");
});
await check("performUndo: already-gone alarm fails honestly", async () => {
  alarmAlive = false;
  const log = freshLog();
  const alarm = appendAlarm(log);
  const { outcome, record } = await performUndo(log, alarm, "برگردون", "fa");
  assert.equal(outcome.ok, false);
  assert.equal(
    outcome.receipt,
    "نتونستم برگردونم — آلارم هفت و نیم دیگه نیست.",
  );
  assert.equal(record.result, "failed");
  assert.equal(log.list().find((r) => r.id === alarm.id).result, "done");
  alarmAlive = true;
});
await check("performUndo: missing handler is an honest failure", async () => {
  clearUndoHandlers();
  const log = freshLog();
  const alarm = appendAlarm(log);
  const { outcome } = await performUndo(log, alarm, "undo", "en");
  assert.equal(outcome.ok, false);
  assert.equal(
    outcome.receipt,
    "I couldn't undo it — the 7:30 alarm is already gone.",
  );
  registerFakeEngines();
});
await check("window: undo after a successful undo -> already-undone", async () => {
  alarmAlive = true;
  const log = freshLog();
  const alarm = appendAlarm(log);
  await performUndo(log, alarm, "برگردون", "fa");
  assert.deepEqual(resolveUndo(log.list(), clock), {
    kind: "already-undone",
  });
});

// ---- honest cannot-undo sentences (exact texts) ----
await check("cannot-undo: app opened, FA + EN", () => {
  const log = freshLog();
  const chrome = appendChrome(log);
  assert.equal(
    cannotUndoReceipt(chrome, "fa"),
    "کروم باز شده؛ برگردون نداره. خودت ببندش.",
  );
  assert.equal(
    cannotUndoReceipt(chrome, "en"),
    "Chrome is open — that can't be undone. You can close it.",
  );
});
await check("cannot-undo: message sent / call placed / info only", () => {
  const base = { undoLabel: { en: "x", fa: "x" } };
  assert.equal(
    cannotUndoReceipt({ ...base, cannotUndoReason: "message-sent" }, "fa"),
    "پیام فرستاده شد؛ دیگه برگشت نداره.",
  );
  assert.equal(
    cannotUndoReceipt({ ...base, cannotUndoReason: "call-placed" }, "en"),
    "The call was already placed — it can't be undone.",
  );
  assert.equal(
    cannotUndoReceipt({ ...base, cannotUndoReason: "info-only" }, "fa"),
    "اون فقط یه جواب بود؛ چیزی برای برگردوندن نیست.",
  );
});
await check("offer sentence: honest about last, specific about candidate", () => {
  const log = freshLog();
  const alarm = appendAlarm(log, clock);
  const chrome = appendChrome(log, clock + 1000);
  assert.equal(
    undoOfferReceipt(chrome, alarm, "fa"),
    "کروم باز شده؛ برگردون نداره. خودت ببندش. آلارم هفت و نیم هنوز هست؛ لغوش کنم؟",
  );
  assert.equal(
    undoOfferReceipt(chrome, alarm, "en"),
    "Chrome is open — that can't be undone. You can close it. the 7:30 alarm is still set — cancel it?",
  );
});
await check("copy: nothing/already-undone sentences are exact", () => {
  assert.equal(copy.fa.undoNothing, "چیزی برای برگردوندن نیست.");
  assert.equal(copy.en.undoNothing, "There's nothing to undo.");
  assert.equal(copy.fa.undoAlready, "برگردونده شد؛ دیگه چیزی نیست.");
  assert.equal(copy.en.undoAlready, "Already undone — nothing left to undo.");
});

// ---- confidence honesty (spec §5) ----
await check("match: exact name -> open, confidence exact", () => {
  assert.deepEqual(matchOpenAppCommand("open chrome"), {
    kind: "open",
    appId: "chrome",
    confidence: "exact",
  });
  assert.deepEqual(matchOpenAppCommand("کروم"), {
    kind: "open",
    appId: "chrome",
    confidence: "exact",
  });
});
await check("match: unique typo -> open, confidence fuzzy", () => {
  assert.deepEqual(matchOpenAppCommand("جیمل رو باز کن"), {
    kind: "open",
    appId: "gmail",
    confidence: "fuzzy",
  });
});
await check("match: two close candidates -> clarify, opens nothing", () => {
  assert.deepEqual(matchOpenAppCommand("open dove"), {
    kind: "clarify",
    candidates: ["drive", "docs"],
  });
});
await check("match: just outside the typo limit -> one-candidate clarify", () => {
  assert.deepEqual(matchOpenAppCommand("open chrm"), {
    kind: "clarify",
    candidates: ["chrome"],
  });
  assert.deepEqual(matchOpenAppCommand("تلگر رو باز کن"), {
    kind: "clarify",
    candidates: ["telegram"],
  });
});
await check("match: loose verb with a candidate clarifies; without, chat", () => {
  assert.deepEqual(matchOpenAppCommand("go to chrm"), {
    kind: "clarify",
    candidates: ["chrome"],
  });
  assert.equal(matchOpenAppCommand("go to the airport"), null);
  assert.equal(matchOpenAppCommand("برو به خونه"), null);
});
await check("match: questions about an app stay chat (no clarify)", () => {
  assert.equal(matchOpenAppCommand("کروم چیه؟"), null);
  assert.equal(matchOpenAppCommand("what is chrome"), null);
  assert.equal(matchOpenAppCommand("open the drive to the airport"), null);
});
await check("match: strict verb, no candidate -> honest unknown", () => {
  assert.deepEqual(matchOpenAppCommand("open foobar"), {
    kind: "unknown",
    name: "foobar",
  });
});
await check("wrapper: parseOpenAppCommand behaviour is unchanged", () => {
  assert.deepEqual(parseOpenAppCommand("open dove"), {
    kind: "unknown",
    name: "dove",
  });
  assert.deepEqual(parseOpenAppCommand("open chrm"), {
    kind: "unknown",
    name: "chrm",
  });
  assert.deepEqual(parseOpenAppCommand("کروم رو باز کن"), {
    kind: "open",
    appId: "chrome",
  });
});
await check("clarify copy: two-option and one-option questions", () => {
  assert.equal(
    copy.fa.clarifyTwo.replace("{a}", "واتساپ").replace("{b}", "تلگرام"),
    "واتساپ رو باز کنم یا تلگرام رو؟",
  );
  assert.equal(
    copy.en.clarifyTwo.replace("{a}", "WhatsApp").replace("{b}", "Telegram"),
    "Open WhatsApp or Telegram?",
  );
  assert.equal(copy.fa.clarifyOne.replace("{a}", "کروم"), "منظورت کرومه؟");
  assert.equal(copy.en.clarifyOne.replace("{a}", "Chrome"), "Did you mean Chrome?");
  assert.equal(
    copy.fa.clarifyUnclear,
    "نفهمیدم کدوم رو می‌گی. مثلاً بگو: کروم رو باز کن.",
  );
});

// ---- clarify answers (one turn) ----
await check("answer: candidate name, FA + EN", () => {
  assert.deepEqual(parseClarifyAnswer("درایو", ["drive", "docs"]), {
    appId: "drive",
  });
  assert.deepEqual(parseClarifyAnswer("docs", ["drive", "docs"]), {
    appId: "docs",
  });
});
await check("answer: ordinals pick by position", () => {
  assert.deepEqual(parseClarifyAnswer("اولی", ["drive", "docs"]), {
    appId: "drive",
  });
  assert.deepEqual(parseClarifyAnswer("دومی", ["drive", "docs"]), {
    appId: "docs",
  });
  assert.deepEqual(parseClarifyAnswer("the first one", ["drive", "docs"]), {
    appId: "drive",
  });
});
await check("answer: yes only resolves a single candidate", () => {
  assert.deepEqual(parseClarifyAnswer("آره", ["chrome"]), { appId: "chrome" });
  assert.deepEqual(parseClarifyAnswer("yes", ["chrome"]), { appId: "chrome" });
  assert.equal(parseClarifyAnswer("yes", ["drive", "docs"]), "unclear");
});
await check("answer: don't-know and short misses are unclear, no action", () => {
  assert.equal(parseClarifyAnswer("نمی دونم", ["drive", "docs"]), "unclear");
  assert.equal(parseClarifyAnswer("xyz", ["drive", "docs"]), "unclear");
  assert.equal(parseClarifyAnswer("دومی", ["chrome"]), "unclear");
});
await check("answer: a fresh command is not an answer", () => {
  assert.equal(parseClarifyAnswer("open chrome", ["drive", "docs"]), null);
  assert.equal(parseClarifyAnswer("کروم رو باز کن", ["drive", "docs"]), null);
  assert.equal(parseClarifyAnswer("chrome", ["drive", "docs"]), null);
});

// ---- Mahdi-style hard tests (permanent) ----
await hardCheck("«نه نه، برگردون» after an alarm cancels it", async () => {
  alarmAlive = true;
  const log = freshLog();
  appendAlarm(log);
  const cmd = parseUndoCommand("نه نه، برگردون");
  assert.deepEqual(cmd, { kind: "undo", weak: false });
  const resolution = resolveUndo(log.list(), clock);
  assert.equal(resolution.kind, "undo");
  const { outcome } = await performUndo(
    log,
    resolution.record,
    "نه نه، برگردون",
    openAppReplyLocale("نه نه، برگردون", "en"),
  );
  assert.equal(outcome.receipt, "آلارم ساعت هفت و نیم رو لغو کردم.");
});
await hardCheck("«لغوش کن» after Chrome -> honest cannot-undo", () => {
  const log = freshLog();
  appendChrome(log);
  const resolution = resolveUndo(log.list(), clock);
  assert.equal(resolution.kind, "cannot");
  assert.equal(
    cannotUndoReceipt(resolution.last, "fa"),
    "کروم باز شده؛ برگردون نداره. خودت ببندش.",
  );
});
await hardCheck("«برگردون» with nothing done -> nothing to undo", () => {
  assert.deepEqual(resolveUndo([], clock), { kind: "nothing" });
  assert.equal(copy.fa.undoNothing, "چیزی برای برگردوندن نیست.");
});
await hardCheck("«برگردون» twice -> second is already-undone", async () => {
  alarmAlive = true;
  const log = freshLog();
  appendAlarm(log);
  const first = resolveUndo(log.list(), clock);
  await performUndo(log, first.record, "برگردون", "fa");
  assert.deepEqual(resolveUndo(log.list(), clock), {
    kind: "already-undone",
  });
  assert.equal(copy.fa.undoAlready, "برگردونده شد؛ دیگه چیزی نیست.");
});
await hardCheck("alarm -> Chrome -> «برگردون» offers the alarm", () => {
  const log = freshLog();
  appendAlarm(log, clock);
  appendChrome(log, clock + 1000);
  const resolution = resolveUndo(log.list(), clock + 2000);
  assert.equal(resolution.kind, "offer");
  assert.equal(
    undoOfferReceipt(resolution.last, resolution.candidate, "fa"),
    "کروم باز شده؛ برگردون نداره. خودت ببندش. آلارم هفت و نیم هنوز هست؛ لغوش کنم؟",
  );
});
await hardCheck('"scratch that" after a timer cancels it (EN receipt)', async () => {
  timerAlive = true;
  const log = freshLog();
  appendTimer(log);
  const resolution = resolveUndo(log.list(), clock);
  const { outcome } = await performUndo(
    log,
    resolution.record,
    "scratch that",
    openAppReplyLocale("scratch that", "fa"),
  );
  assert.equal(outcome.receipt, "Cancelled the timer.");
});
await hardCheck("«برگردون خونه» never triggers an undo", () => {
  assert.equal(parseUndoCommand("برگردون خونه"), null);
});
await hardCheck("«ولش کن» with an empty window stays chat", () => {
  const cmd = parseUndoCommand("ولش کن");
  assert.equal(cmd.weak, true);
  assert.deepEqual(resolveUndo([], clock), { kind: "nothing" });
});
await hardCheck("«اشتباه شد، برگردون» undoes", async () => {
  alarmAlive = true;
  const log = freshLog();
  appendAlarm(log);
  assert.deepEqual(parseUndoCommand("اشتباه شد، برگردون"), {
    kind: "undo",
    weak: false,
  });
  const resolution = resolveUndo(log.list(), clock);
  const { outcome } = await performUndo(log, resolution.record, "اشتباه شد، برگردون", "fa");
  assert.equal(outcome.ok, true);
});
await hardCheck("ambiguous name asks, answer «درایو» opens Drive", () => {
  const match = matchOpenAppCommand("open dove");
  assert.equal(match.kind, "clarify");
  assert.deepEqual(parseClarifyAnswer("درایو", match.candidates), {
    appId: "drive",
  });
  assert.deepEqual(parseClarifyAnswer("اولی", match.candidates), {
    appId: "drive",
  });
  assert.equal(parseClarifyAnswer("نمی دونم", match.candidates), "unclear");
});
await hardCheck("«کروم چیه؟» is chat, never a clarify", () => {
  assert.equal(matchOpenAppCommand("کروم چیه؟"), null);
});
await hardCheck("log after 3 actions shows all three, undone marked", async () => {
  alarmAlive = true;
  const log = freshLog();
  const alarm = appendAlarm(log, clock);
  appendTimer(log, clock + 1000);
  appendChrome(log, clock + 2000);
  await performUndo(log, alarm, "برگردون", "fa");
  const records = log.list();
  assert.equal(records.length, 4); // 3 actions + the undo record
  assert.equal(records.find((r) => r.id === alarm.id).result, "undone");
  assert.ok(records.every((r) => typeof r.receipt === "string" && r.receipt));
});

rmSync(outDir, { recursive: true, force: true });

console.log(
  `test-receipts-undo: ${passed} cases passed (Mahdi-style hard tests: ${hardPassed} passed)`,
);

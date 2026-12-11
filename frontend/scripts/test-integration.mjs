#!/usr/bin/env node
/**
 * Integration tests — PRs #11 + #12 + #14 unified (10 Dec 2026).
 *
 * The three slices were built on separate branches; this suite
 * proves they behave as ONE dispatch, in the page's order:
 * undo-offer answer → clarify answer → undo → Gmail cleanup →
 * calendar check → open-app → travel → chat.
 *
 * It mirrors page.tsx's dispatch at library level (stub calendar
 * deps, stub launcher, in-memory log storage) and checks the
 * seams where the slices touch:
 *  - «تقویم رو چک کن» answers from the calendar AND leaves an
 *    info-only log record (engine "calendar-check",
 *    undoable: false, cannotUndoReason: "info-only");
 *  - «برگردون» right after a calendar check answers with the
 *    honest info-only sentence, never a fake undo;
 *  - «کروم رو باز کن» still opens Chrome, logs a done record and
 *    receipts in the command's language;
 *  - «تقویم رو باز کن» and the bare «تقویم» still open the
 *    Calendar app — the calendar-check parser must not steal
 *    them even though it now runs BEFORE open-app;
 *  - an ambiguous app name still clarifies and opens nothing;
 *  - the calendar-check engine is registered in
 *    ENGINE_CONTRACTS with an explicit undoable declaration.
 *
 * Mahdi-style hard tests are marked HARD. Wrong action = zero.
 *
 * Usage (from the frontend directory):
 *   node scripts/test-integration.mjs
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
const outDir = mkdtempSync(join(tmpdir(), "echomind-integration-test-"));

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
    lib("calendarCommand.ts"),
    svc("calendarService.ts"),
    svc("appLauncher.ts"),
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
  throw new Error("tsc failed to compile integration modules");
}

const outLib = (...parts) => join(outDir, "app", "lib", ...parts);
const outSvc = (...parts) => join(outDir, "services", ...parts);
const { matchOpenAppCommand, parseClarifyAnswer, openAppReplyLocale, OPEN_APP_TARGETS } =
  await import(outLib("openAppCommand.js"));
const { copy } = await import(outLib("copy.js"));
const { ENGINE_CONTRACTS, validateEngineContracts, assertActionResult } =
  await import(outLib("actionResult.js"));
const { createActionLog } = await import(outLib("actionLog.js"));
const { parseUndoCommand } = await import(outLib("undoCommand.js"));
const { resolveUndo, cannotUndoReceipt } = await import(outLib("undoWindow.js"));
const { parseCalendarCommand, formatCalendarReply } = await import(
  outLib("calendarCommand.js")
);
const { createCalendarService } = await import(outSvc("calendarService.js"));

let passed = 0;
let hardPassed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}
async function hardCheck(name, fn) {
  await fn();
  passed += 1;
  hardPassed += 1;
  console.log(`ok ${passed} - HARD ${name}`);
}

// ---- fixtures: in-memory log, stub calendar, stub launcher ----
function memoryStorage() {
  let value = null;
  return {
    read: () => value,
    write: (next) => {
      value = next;
    },
  };
}

const NOW = new Date(2026, 11, 10, 9, 0); // local 10 Dec 2026, 09:00
const GYM = {
  title: "Gym",
  startMs: new Date(2026, 11, 10, 7, 0).getTime(),
  endMs: new Date(2026, 11, 10, 8, 0).getTime(),
  allDay: false,
};

function calendarStub(granted = true, events = [GYM]) {
  return createCalendarService({
    isNative: () => true,
    checkPermission: async () => granted,
    requestPermission: async () => granted,
    getEvents: async () => ({ granted, events }),
  });
}

/**
 * The page dispatch, mirrored at library level in the unified
 * order. Returns { route, reply } and writes the same log
 * records page.tsx writes. The Gmail-cleanup and travel engines
 * are out of scope here (their own suites cover them); nothing
 * below may fall into them.
 */
async function dispatch(text, { log, calendar, opened }) {
  const replyLocale = openAppReplyLocale(text, "en");

  const undoCommand = parseUndoCommand(text);
  if (undoCommand) {
    const resolution = resolveUndo(log.list(), Date.now(), null);
    if (!(undoCommand.weak && resolution.kind === "nothing")) {
      if (resolution.kind === "cannot")
        return { route: "undo", reply: cannotUndoReceipt(resolution.last, replyLocale) };
      if (resolution.kind === "already-undone")
        return { route: "undo", reply: copy[replyLocale].undoAlready };
      if (resolution.kind === "nothing")
        return { route: "undo", reply: copy[replyLocale].undoNothing };
      return { route: "undo", reply: `undo:${resolution.kind}` };
    }
  }

  const calendarCommand = parseCalendarCommand(text);
  if (calendarCommand) {
    const result = await calendar.checkCalendar(calendarCommand.day, NOW);
    let reply;
    if (result.ok) {
      reply = formatCalendarReply(result.events, result.day, replyLocale, copy[replyLocale], "UTC");
    } else if (result.reason === "permission") {
      reply = copy[replyLocale].calendarPermission;
    } else if (result.reason === "unavailable") {
      reply = copy[replyLocale].calendarUnavailable;
    } else {
      reply = copy[replyLocale].calendarError;
    }
    const actionResult = {
      engine: "calendar-check",
      action: `calendar:check:${calendarCommand.day}`,
      result: result.ok ? "done" : "failed",
      receipt: reply,
      undoable: false,
      confidence: "exact",
      cannotUndoReason: "info-only",
    };
    assertActionResult(actionResult);
    log.append({ ...actionResult, utterance: text });
    return { route: "calendar", reply };
  }

  const openAppMatch = matchOpenAppCommand(text);
  if (openAppMatch) {
    if (openAppMatch.kind === "clarify") {
      const labels = openAppMatch.candidates.map(
        (appId) => OPEN_APP_TARGETS[appId].label[replyLocale],
      );
      const reply =
        labels.length >= 2
          ? copy[replyLocale].clarifyTwo.replace("{a}", labels[0]).replace("{b}", labels[1])
          : copy[replyLocale].clarifyOne.replace("{a}", labels[0]);
      log.append({
        engine: "open-app",
        utterance: text,
        action: "open:clarify",
        result: "clarified",
        receipt: reply,
        undoable: false,
        confidence: "clarified",
      });
      return { route: "clarify", reply, candidates: openAppMatch.candidates };
    }
    if (openAppMatch.kind === "unknown") {
      const reply = copy[replyLocale].openAppUnknown.replace("{app}", openAppMatch.name);
      log.append({
        engine: "open-app",
        utterance: text,
        action: `open:unknown:${openAppMatch.name}`,
        result: "failed",
        receipt: reply,
        undoable: false,
        confidence: "exact",
      });
      return { route: "open-unknown", reply };
    }
    opened.push(openAppMatch.appId);
    const label = OPEN_APP_TARGETS[openAppMatch.appId].label[replyLocale];
    const reply = copy[replyLocale].openAppOpened.replace("{app}", label);
    const actionResult = {
      engine: "open-app",
      action: `open:${openAppMatch.appId}`,
      result: "done",
      receipt: reply,
      undoable: false,
      confidence: openAppMatch.confidence,
      undoLabel: OPEN_APP_TARGETS[openAppMatch.appId].label,
      cannotUndoReason: "app-opened",
    };
    assertActionResult(actionResult);
    log.append({ ...actionResult, utterance: text });
    return { route: "open", reply };
  }

  return { route: "chat", reply: null };
}

function freshWorld(calendar = calendarStub()) {
  return { log: createActionLog(memoryStorage()), calendar, opened: [] };
}

// ---- contract seam ----
await check("engine contracts valid, calendar-check registered info-only", () => {
  assert.deepEqual(validateEngineContracts(), []);
  const cal = ENGINE_CONTRACTS.find((c) => c.engine === "calendar-check");
  assert.ok(cal, "calendar-check contract missing");
  assert.equal(cal.undoable, false);
});

// ---- calendar seam ----
await hardCheck("«تقویم رو چک کن» -> calendar answer + info-only log entry", async () => {
  const world = freshWorld();
  const { route, reply } = await dispatch("تقویم رو چک کن", world);
  assert.equal(route, "calendar");
  assert.ok(reply.startsWith("امروز این‌ها رو داری:"), reply);
  assert.ok(reply.includes("Gym"), reply);
  const records = world.log.list();
  assert.equal(records.length, 1);
  assert.equal(records[0].engine, "calendar-check");
  assert.equal(records[0].action, "calendar:check:today");
  assert.equal(records[0].result, "done");
  assert.equal(records[0].undoable, false);
  assert.equal(records[0].cannotUndoReason, "info-only");
  assert.equal(records[0].receipt, reply);
  assert.deepEqual(world.opened, []);
});

await hardCheck("«برگردون» after a calendar check -> honest info-only cannot-undo", async () => {
  const world = freshWorld();
  await dispatch("تقویم رو چک کن", world);
  const { route, reply } = await dispatch("برگردون", world);
  assert.equal(route, "undo");
  assert.equal(reply, "اون فقط یه جواب بود؛ چیزی برای برگردوندن نیست.");
});

await hardCheck("calendar permission missing -> honest permission reply + failed log entry", async () => {
  const world = freshWorld(calendarStub(false));
  const { route, reply } = await dispatch("تقویم رو چک کن", world);
  assert.equal(route, "calendar");
  assert.equal(reply, copy.fa.calendarPermission);
  const records = world.log.list();
  assert.equal(records.length, 1);
  assert.equal(records[0].result, "failed");
  assert.equal(records[0].undoable, false);
});

await hardCheck("empty day -> honest nothing, still logged", async () => {
  const world = freshWorld(calendarStub(true, []));
  const { route, reply } = await dispatch("امروز چی دارم", world);
  assert.equal(route, "calendar");
  assert.equal(reply, "امروز چیزی تو تقویمت نیست.");
  assert.equal(world.log.list().length, 1);
});

// ---- open-app seam (calendar must not steal) ----
await hardCheck("«تقویم رو باز کن» still opens the Calendar app", async () => {
  const world = freshWorld();
  const { route, reply } = await dispatch("تقویم رو باز کن", world);
  assert.equal(route, "open");
  assert.deepEqual(world.opened, ["calendar"]);
  assert.equal(reply, copy.fa.openAppOpened.replace("{app}", OPEN_APP_TARGETS.calendar.label.fa));
  assert.equal(world.log.list()[0].engine, "open-app");
});

await hardCheck("bare «تقویم» still opens the Calendar app", async () => {
  const world = freshWorld();
  const { route } = await dispatch("تقویم", world);
  assert.equal(route, "open");
  assert.deepEqual(world.opened, ["calendar"]);
});

await hardCheck("«کروم رو باز کن» -> receipt + done log entry", async () => {
  const world = freshWorld();
  const { route, reply } = await dispatch("کروم رو باز کن", world);
  assert.equal(route, "open");
  assert.equal(reply, copy.fa.openAppOpened.replace("{app}", OPEN_APP_TARGETS.chrome.label.fa));
  const records = world.log.list();
  assert.equal(records.length, 1);
  assert.equal(records[0].action, "open:chrome");
  assert.equal(records[0].result, "done");
  assert.equal(records[0].receipt, reply);
});

await hardCheck("«لغوش کن» after Chrome -> app-opened cannot-undo, not info-only", async () => {
  const world = freshWorld();
  await dispatch("کروم رو باز کن", world);
  const { route, reply } = await dispatch("لغوش کن", world);
  assert.equal(route, "undo");
  assert.equal(reply, copy.fa.undoCannotApp.replace("{app}", OPEN_APP_TARGETS.chrome.label.fa));
});

// ---- clarify seam ----
await hardCheck("ambiguous name still clarifies and opens nothing", async () => {
  const world = freshWorld();
  const { route, candidates } = await dispatch("open dove", world);
  assert.equal(route, "clarify");
  assert.deepEqual(world.opened, []);
  assert.deepEqual(parseClarifyAnswer("درایو", candidates), { appId: "drive" });
  assert.equal(world.log.list()[0].result, "clarified");
});

// ---- order seam: mixed session ----
await hardCheck("mixed session: calendar, open, undo targets the LAST action honestly", async () => {
  const world = freshWorld();
  await dispatch("تقویم رو چک کن", world);
  await dispatch("کروم رو باز کن", world);
  const { reply } = await dispatch("برگردون", world);
  // Last done action is Chrome (app-opened) — the calendar read
  // before it is info-only and cannot be undone either, so the
  // answer names Chrome, never a fake undo.
  assert.equal(reply, copy.fa.undoCannotApp.replace("{app}", OPEN_APP_TARGETS.chrome.label.fa));
  const records = world.log.list();
  assert.equal(records.length, 2);
  assert.equal(records[0].engine, "open-app");
  assert.equal(records[1].engine, "calendar-check");
});

await hardCheck("«کروم چیه؟» stays chat through the whole dispatch", async () => {
  const world = freshWorld();
  const { route } = await dispatch("کروم چیه؟", world);
  assert.equal(route, "chat");
  assert.equal(world.log.list().length, 0);
});

await hardCheck("EN \"what do i have today\" -> calendar (first-run parser fix)", async () => {
  const world = freshWorld();
  const { route, reply } = await dispatch("what do i have today", world);
  assert.equal(route, "calendar");
  assert.ok(reply.startsWith("Today you have:"), reply);
});

console.log(
  `test-integration: ${passed} cases passed (Mahdi-style hard tests: ${hardPassed} passed)`,
);
rmSync(outDir, { recursive: true, force: true });

#!/usr/bin/env node
/**
 * Open-app command tests — runs in plain Node, no phone needed.
 *
 * Compiles frontend/src/app/lib/openAppCommand.ts and
 * frontend/src/services/appLauncher.ts with the repo's tsc, then
 * exercises them with stub plugin deps (the native plugin is never
 * touched):
 *  - parser: every known app in English and Persian, the "please" /
 *    «لطفا» forms, "open the X app", "go to X", unknown apps, and
 *    chat messages that must NOT match ("open the claim for my
 *    train", "open the drive to the airport");
 *  - round 11: Persian-script "open" («اوپن اینستاگرام») and the
 *    "google …" names in Persian script («گوگل درایو»);
 *  - launcher: not-native -> unavailable; bank -> unmapped (no
 *    plugin calls); installed -> opened with the right package;
 *    not installed -> not-installed and openUrl never called;
 *    installed but won't launch -> error; plugin throws -> error;
 *    package missing but scheme works -> opened via the scheme.
 *  - round 11: a hung plugin call (canOpenUrl / openUrl never
 *    settling) ends as "error" after the ~5s bound instead of
 *    stranding the send forever;
 *
 * Usage (from the frontend verification copy):
 *   node scripts/test-open-app.mjs
 * Exit code 0 = all cases pass.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const parserTs = join(here, "..", "src", "app", "lib", "openAppCommand.ts");
const serviceTs = join(here, "..", "src", "services", "appLauncher.ts");
const outDir = mkdtempSync(join(tmpdir(), "echomind-open-app-test-"));

const tsc = join(here, "..", "node_modules", ".bin", "tsc");
const compiled = spawnSync(
  tsc,
  [
    parserTs,
    serviceTs,
    "--module",
    "commonjs",
    "--target",
    "es2020",
    "--moduleResolution",
    "node",
    "--esModuleInterop",
    "--skipLibCheck",
    "--outDir",
    outDir,
  ],
  { encoding: "utf-8" },
);
if (compiled.status !== 0) {
  console.error(compiled.stdout, compiled.stderr);
  throw new Error("tsc failed to compile openAppCommand/appLauncher");
}

const { parseOpenAppCommand } = await import(
  join(outDir, "app", "lib", "openAppCommand.js")
);
const { createAppLauncher } = await import(
  join(outDir, "services", "appLauncher.js")
);

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

// ---- parser: English ----
const enOpen = [
  ["open Instagram", "instagram"],
  ["Open the Instagram app", "instagram"],
  ["launch youtube", "youtube"],
  ["open google drive", "drive"],
  ["open Google Docs", "docs"],
  ["open sheets", "sheets"],
  ["open calendar", "calendar"],
  ["open gmail", "gmail"],
  ["open bank", "bank"],
  ["please open instagram", "instagram"],
  ["open instagram.", "instagram"],
  ["go to youtube", "youtube"],
  ["open insta", "instagram"],
  ["open google calendar", "calendar"],
];
for (const [text, appId] of enOpen) {
  await check(`EN "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: Persian ----
const faOpen = [
  ["اینستا رو باز کن", "instagram"],
  ["اپ اینستا رو باز کن", "instagram"],
  ["باز کن اینستاگرام", "instagram"],
  ["اینستاگرام رو باز کن", "instagram"],
  ["یوتیوب رو باز کن", "youtube"],
  ["جیمیل رو باز کن", "gmail"],
  ["تقویم رو باز کن", "calendar"],
  ["درایو رو باز کن", "drive"],
  ["داکس رو باز کن", "docs"],
  ["شیت رو باز کن", "sheets"],
  ["بانک رو باز کن", "bank"],
  ["لطفا اینستا رو باز کن", "instagram"],
  ["باز کن اینستاگرام رو", "instagram"],
  ["کالندر رو باز کن", "calendar"],
];
for (const [text, appId] of faOpen) {
  await check(`FA "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: round 11 — Persian-script "open" (اوپن) ----
const faOpenTransliterated = [
  ["اوپن اینستاگرام", "instagram"],
  ["اوپن اینستا", "instagram"],
  ["اوپن یوتیوب", "youtube"],
  ["اوپن جیمیل", "gmail"],
  ["اوپن درایو", "drive"],
  ["اوپن گوگل درایو", "drive"],
  ["اوپن داکس", "docs"],
  ["اوپن گوگل داکس", "docs"],
  ["اوپن شیت", "sheets"],
  ["اوپن تقویم", "calendar"],
  ["اوپن گوگل کالندر", "calendar"],
  ["اوپن بانک", "bank"],
  ["گوگل درایو رو باز کن", "drive"],
  ["گوگل داکس رو باز کن", "docs"],
  ["گوگل شیت رو باز کن", "sheets"],
  ["گوگل کالندر رو باز کن", "calendar"],
];
for (const [text, appId] of faOpenTransliterated) {
  await check(`FA transliterated "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: fix 30 Nov 2026 — qualifiers + possessives ----
// Mahdi typed «آخرین جیمیل‌مو باز کن» and the app said it does not
// know that app. The qualifier («آخرین») and possessive («مو»)
// around the real name must not hide it.
const faQualified = [
  ["آخرین جیمیل‌مو باز کن", "gmail"],
  ["جیمیل‌مو باز کن", "gmail"],
  ["باز کن جیمیل‌مو", "gmail"],
  ["اوپن جیمیل‌مو", "gmail"],
  ["آخرین اینستاگرام رو باز کن", "instagram"],
  ["ایمیلم رو باز کن", "gmail"],
  ["آخرین ایمیلم رو باز کن", "gmail"],
  ["open my latest gmail", "gmail"],
  ["open my email", "gmail"],
];
for (const [text, appId] of faQualified) {
  await check(`qualified "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: flexible keywords, 30 Nov 2026 — Yahoo + fillers ----
// Mahdi: "flexible باشه، باید کلمات کلیدی رو بشناسه" — people phrase
// it differently every time («یاهو وسطی رو باز کن»، «یاهو اینو باز کن»).
const faFlexible = [
  ["یاهو رو باز کن", "yahoo"],
  ["یاهو وسطی رو باز کن", "yahoo"],
  ["یاهو اینو باز کن", "yahoo"],
  ["یاهو میل رو باز کن", "yahoo"],
  ["اوپن یاهو", "yahoo"],
  ["باز کن یاهو", "yahoo"],
  ["یه جیمیل باز کن", "gmail"],
  ["جیمیل آخرین رو باز کن", "gmail"],
  ["اینستاگرام هم باز کن", "instagram"],
  ["یوتیوب مثلا باز کن", "youtube"],
];
for (const [text, appId] of faFlexible) {
  await check(`flexible "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: fix 6 Dec 2026 — typos, «منو», question form ----
// Mahdi's phone test: «ایمل منو باز کن» (typo of «ایمیل») was not
// recognised, and «می‌تونی جیمیل منو باز کنی» fell through to chat.
// The synonym table, the «منو» qualifier, the question form and a
// narrow edit-distance step must open Gmail for all of these.
const faPhoneTest20261206 = [
  ["ایمل منو باز کن", "gmail"],
  ["ایمیل منو باز کن", "gmail"],
  ["ایمل رو باز کن", "gmail"],
  ["می‌تونی جیمیل منو باز کنی", "gmail"],
  ["میتونی ایمل رو باز کنی", "gmail"],
  ["می‌تونی ایمیلم رو باز کنی؟", "gmail"],
  ["جیمیل رو بازش کن", "gmail"],
  ["اینستا رو باز کنی", "instagram"],
  ["جمیل رو باز کن", "gmail"],
  ["اینستاگرم رو باز کن", "instagram"],
  ["can you open gmail", "gmail"],
  ["can you open my email", "gmail"],
];
for (const [text, appId] of faPhoneTest20261206) {
  await check(`phone-test 2026-12-06 "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: unknown apps ----
await check('FA "آخرین فایل رو باز کن" -> unknown "فایل"', () => {
  assert.deepEqual(parseOpenAppCommand("آخرین فایل رو باز کن"), {
    kind: "unknown",
    name: "فایل",
  });
});
await check('EN "open foo" -> unknown "foo"', () => {
  assert.deepEqual(parseOpenAppCommand("open foo"), {
    kind: "unknown",
    name: "foo",
  });
});
await check('FA "فو رو باز کن" -> unknown "فو"', () => {
  assert.deepEqual(parseOpenAppCommand("فو رو باز کن"), {
    kind: "unknown",
    name: "فو",
  });
});

// ---- parser: must NOT match (falls through to chat) ----
const notCommands = [
  "hello",
  "open the claim for my train",
  "open the drive to the airport",
  "I want to open instagram",
  "اینستاگرام چیه؟",
  "می‌تونی برام یه شعر بگی",
  "می‌تونی جیمیل منو چک کنی",
  "ایمل چیه",
  "open the document for my claim",
  "",
  "   ",
];
for (const text of notCommands) {
  await check(`not a command: "${text}"`, () => {
    assert.equal(parseOpenAppCommand(text), null);
  });
}

// ---- launcher service (stub plugin deps) ----
// A map value of "hang" makes that call never settle (a stuck
// plugin) — the round-11 timeout must still end it as "error".
function stubDeps({ native = true, canOpen = {}, open = {} } = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      isNative: () => native,
      canOpenUrl: async (url) => {
        calls.push(["canOpenUrl", url]);
        if (canOpen[url] instanceof Error) throw canOpen[url];
        if (canOpen[url] === "hang") return new Promise(() => {});
        return { value: canOpen[url] ?? false };
      },
      openUrl: async (url) => {
        calls.push(["openUrl", url]);
        if (open[url] instanceof Error) throw open[url];
        if (open[url] === "hang") return new Promise(() => {});
        return { completed: open[url] ?? false };
      },
    },
  };
}

await check("not native -> unavailable, plugin never called", async () => {
  const { calls, deps } = stubDeps({ native: false });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("instagram"), {
    ok: false,
    appId: "instagram",
    reason: "unavailable",
  });
  assert.deepEqual(calls, []);
});

await check("bank -> unmapped, plugin never called", async () => {
  const { calls, deps } = stubDeps();
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("bank"), {
    ok: false,
    appId: "bank",
    reason: "unmapped",
  });
  assert.deepEqual(calls, []);
});

await check("installed instagram -> opened via package", async () => {
  const { calls, deps } = stubDeps({
    canOpen: { "com.instagram.android": true },
    open: { "com.instagram.android": true },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("instagram"), {
    ok: true,
    appId: "instagram",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.instagram.android"],
    ["openUrl", "com.instagram.android"],
  ]);
});

await check("installed yahoo -> opened via package", async () => {
  const { calls, deps } = stubDeps({
    canOpen: { "com.yahoo.mobile.client.android.mail": true },
    open: { "com.yahoo.mobile.client.android.mail": true },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("yahoo"), {
    ok: true,
    appId: "yahoo",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.yahoo.mobile.client.android.mail"],
    ["openUrl", "com.yahoo.mobile.client.android.mail"],
  ]);
});

await check("yahoo not installed -> not-installed", async () => {
  const { calls, deps } = stubDeps();
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("yahoo"), {
    ok: false,
    appId: "yahoo",
    reason: "not-installed",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.yahoo.mobile.client.android.mail"],
  ]);
});

await check(
  "not installed -> not-installed, openUrl never called",
  async () => {
    const { calls, deps } = stubDeps();
    const service = createAppLauncher(deps);
    assert.deepEqual(await service.openApp("youtube"), {
      ok: false,
      appId: "youtube",
      reason: "not-installed",
    });
    assert.deepEqual(calls, [
      ["canOpenUrl", "com.google.android.youtube"],
      ["canOpenUrl", "vnd.youtube://"],
    ]);
  },
);

await check("installed but won't launch -> error", async () => {
  const { deps } = stubDeps({
    canOpen: { "com.google.android.gm": true },
    open: { "com.google.android.gm": false },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("gmail"), {
    ok: false,
    appId: "gmail",
    reason: "error",
  });
});

await check("plugin throws -> error", async () => {
  const { deps } = stubDeps({
    canOpen: { "com.instagram.android": new Error("no bridge") },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("instagram"), {
    ok: false,
    appId: "instagram",
    reason: "error",
  });
});

await check("package missing but scheme works -> opened via scheme", async () => {
  const { calls, deps } = stubDeps({
    canOpen: { "com.instagram.android": false, "instagram://": true },
    open: { "instagram://": true },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("instagram"), {
    ok: true,
    appId: "instagram",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.instagram.android"],
    ["canOpenUrl", "instagram://"],
    ["openUrl", "instagram://"],
  ]);
});

await check("hung canOpenUrl -> error after the timeout (not forever)", async () => {
  const { deps } = stubDeps({
    canOpen: { "com.instagram.android": "hang" },
  });
  const service = createAppLauncher(deps);
  const startedAt = Date.now();
  assert.deepEqual(await service.openApp("instagram"), {
    ok: false,
    appId: "instagram",
    reason: "error",
  });
  const elapsedMs = Date.now() - startedAt;
  assert.ok(
    elapsedMs >= 4500 && elapsedMs < 12000,
    `openApp took ${elapsedMs}ms (expected ~5000ms timeout)`,
  );
});

await check("hung openUrl -> error after the timeout (not forever)", async () => {
  const { deps } = stubDeps({
    canOpen: { "com.instagram.android": true },
    open: { "com.instagram.android": "hang" },
  });
  const service = createAppLauncher(deps);
  const startedAt = Date.now();
  assert.deepEqual(await service.openApp("instagram"), {
    ok: false,
    appId: "instagram",
    reason: "error",
  });
  const elapsedMs = Date.now() - startedAt;
  assert.ok(
    elapsedMs >= 4500 && elapsedMs < 12000,
    `openApp took ${elapsedMs}ms (expected ~5000ms timeout)`,
  );
});

rmSync(outDir, { recursive: true, force: true });

console.log(`test-open-app: ${passed} cases passed`);

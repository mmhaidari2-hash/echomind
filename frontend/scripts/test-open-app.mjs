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
 *  - 7 Dec 2026: Chrome/WhatsApp/Telegram/Maps/Settings with rich
 *    aliases, natural verbs («برو به», «بیار», «نشون بده»,
 *    «ببرم», «وارد شو»), word-order + bare-name tolerance, and
 *    loose-verb false-positive guards («برو به خونه» stays chat);
 *  - Mahdi-style hard tests (permanent): his real colloquial
 *    commands. No APK ships to Mahdi unless every one passes.
 *  - 7 Dec 2026 phone test (13:46): «اینستاگرام رد بازکن» must
 *    open Instagram (the «رد» slip for «رو» + joined «بازکن»),
 *    «اینستاگرام چیه؟» stays chat, and receipts speak the
 *    command's language (Persian command -> «کروم رو باز کردم.»,
 *    English command -> "Opened Chrome.").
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
const copyTs = join(here, "..", "src", "app", "lib", "copy.ts");
const serviceTs = join(here, "..", "src", "services", "appLauncher.ts");
const outDir = mkdtempSync(join(tmpdir(), "echomind-open-app-test-"));

const tsc = join(here, "..", "node_modules", ".bin", "tsc");
const compiled = spawnSync(
  tsc,
  [
    parserTs,
    copyTs,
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

const { parseOpenAppCommand, openAppReplyLocale, OPEN_APP_TARGETS } =
  await import(join(outDir, "app", "lib", "openAppCommand.js"));
const { copy } = await import(join(outDir, "app", "lib", "copy.js"));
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

// ---- parser: fix 7 Dec 2026 — Chrome + new apps, rich aliases ----
// Mahdi's phone retest: «کروم رو باز کن» matched the intent but
// Chrome was missing from the table. His permanent rule: EchoMind
// must understand colloquial language — rich aliases per app, so
// nobody memorises exact phrases. Camera / Clock / Calculator /
// Files stay OUT (OEM-varying packages, no reliable launch target).
const faNewApps = [
  ["کروم رو باز کن", "chrome"],
  ["گوگل کروم رو باز کن", "chrome"],
  ["براوزر رو باز کن", "chrome"],
  ["مرورگر رو باز کن", "chrome"],
  ["انجین سرچ رو باز کن", "chrome"],
  ["انجین کروم رو باز کن", "chrome"],
  ["واتساپ رو باز کن", "whatsapp"],
  ["واتس‌اپ رو باز کن", "whatsapp"],
  ["تلگرام رو باز کن", "telegram"],
  ["نقشه رو باز کن", "maps"],
  ["مپ رو باز کن", "maps"],
  ["گوگل مپ رو باز کن", "maps"],
  ["تنظیمات رو باز کن", "settings"],
  ["open chrome", "chrome"],
  ["open google chrome", "chrome"],
  ["open browser", "chrome"],
  ["open whatsapp", "whatsapp"],
  ["open telegram", "telegram"],
  ["open maps", "maps"],
  ["open google maps", "maps"],
  ["open settings", "settings"],
  ["اوپن کروم", "chrome"],
  ["اوپن واتساپ", "whatsapp"],
];
for (const [text, appId] of faNewApps) {
  await check(`new apps 2026-12-07 "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: fix 7 Dec 2026 — natural open verbs ----
// «برو به گوگل کروم» fell through to chat on Mahdi's phone. The
// everyday verbs count as commands when the name is a known app.
const faNaturalVerbs = [
  ["برو به گوگل کروم", "chrome"],
  ["برو به کروم", "chrome"],
  ["برو توی کروم", "chrome"],
  ["برو کروم", "chrome"],
  ["بریم کروم", "chrome"],
  ["بریم تو کروم", "chrome"],
  ["کروم رو بیار", "chrome"],
  ["بیار کروم", "chrome"],
  ["براوزر رو بیار", "chrome"],
  ["کروم رو نشون بده", "chrome"],
  ["نشون بده کروم", "chrome"],
  ["منو ببر کروم", "chrome"],
  ["ببرم تو کروم", "chrome"],
  ["ببرم کروم", "chrome"],
  ["وارد کروم شو", "chrome"],
  ["وارد شو به کروم", "chrome"],
  ["می‌تونی کروم رو بیار", "chrome"],
  ["می‌تونی منو ببری کروم", "chrome"],
  ["برو به اینستا", "instagram"],
  ["واتساپ رو بیار", "whatsapp"],
  ["نقشه رو نشون بده", "maps"],
  ["تلگرام رو بیار", "telegram"],
  ["برو به تنظیمات", "settings"],
  ["go to chrome", "chrome"],
  ["go to whatsapp", "whatsapp"],
  ["bring up chrome", "chrome"],
  ["pull up instagram", "instagram"],
  ["show me gmail", "gmail"],
  ["show me my email", "gmail"],
  ["take me to maps", "maps"],
  ["open up telegram", "telegram"],
  ["open my chrome", "chrome"],
];
for (const [text, appId] of faNaturalVerbs) {
  await check(`natural verbs 2026-12-07 "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: fix 7 Dec 2026 — word order + bare name ----
// «کروم منو باز کن» and the bare name alone («کروم») open the app;
// a question ABOUT the app must not.
const faWordOrder = [
  ["کروم منو باز کن", "chrome"],
  ["کروم رو بیار", "chrome"],
  ["کروم", "chrome"],
  ["کروم منو", "chrome"],
  ["کروم رو", "chrome"],
  ["گوگل کروم", "chrome"],
  ["اپ کروم", "chrome"],
  ["اینستا", "instagram"],
  ["جیمیل", "gmail"],
  ["ایمیل", "gmail"],
  ["واتساپ", "whatsapp"],
  ["نقشه", "maps"],
  ["تنظیمات", "settings"],
  ["chrome", "chrome"],
  ["gmail", "gmail"],
  ["اینستاگرامم", "instagram"],
  ["بانکم", "bank"],
];
for (const [text, appId] of faWordOrder) {
  await check(`word order 2026-12-07 "${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}

// ---- parser: fix 7 Dec 2026 — loose-verb false-positive guards ----
// A loose verb + a non-app is an ordinary sentence: chat (null),
// never a wrong open and never an error. Questions about an app
// and open questions stay chat too.
const faGuards = [
  "برو به خونه",
  "منو ببر خونه",
  "ببرم دکتر",
  "نشون بده ببینم",
  "عکس رو نشون بده",
  "یه چایی بیار",
  "برو بیرون",
  "بریم خونه",
  "کروم چیه؟",
  "اینستا چطور کار می‌کنه",
  "امروز هوا چطوره؟",
  "یه جوک بگو",
  "این کارو کن",
  "شیر",
  "go to the airport",
];
for (const text of faGuards) {
  await check(`guard 2026-12-07 not a command: "${text}"`, () => {
    assert.equal(parseOpenAppCommand(text), null);
  });
}

// ---- Mahdi-style hard tests (permanent, 7 Dec 2026) ----
// Mahdi's APK-delivery rule: before any APK reaches him, it must
// pass HARD tests run the way HE talks — colloquial Persian,
// synonyms, varied word orders, open questions. This suite is his
// real commands, kept in the repo for every future build. If a
// change breaks one of these, the build does not ship.
let hardPassed = 0;
async function hardCheck(name, fn) {
  await fn();
  hardPassed += 1;
  passed += 1;
  console.log(`ok ${passed} - MAHDI HARD TEST: ${name}`);
}
const mahdiHardOpen = [
  ["برو به گوگل کروم", "chrome"],
  ["کروم رو باز کن", "chrome"],
  ["کروم", "chrome"],
  ["براوزر رو بیار", "chrome"],
  ["منو ببر کروم", "chrome"],
  ["ایمل منو باز کن", "gmail"],
  ["می‌تونی جیمیل منو باز کنی", "gmail"],
  ["اینستا رو باز کن", "instagram"],
  ["مرورگر رو باز کن", "chrome"],
  ["انجین سرچ رو بیار", "chrome"],
  ["کروم منو باز کن", "chrome"],
  ["کروم منو بیار", "chrome"],
  ["بریم تو کروم", "chrome"],
  ["ببرم تو کروم", "chrome"],
  ["وارد کروم شو", "chrome"],
  ["واتساپ رو بیار", "whatsapp"],
  ["تلگرام رو باز کن", "telegram"],
  ["نقشه رو نشون بده", "maps"],
  ["تنظیمات رو باز کن", "settings"],
  ["لطفا کروم رو باز کن", "chrome"],
  ["می‌تونی کروم رو باز کنی", "chrome"],
  ["آخرین جیمیل‌مو باز کن", "gmail"],
  ["یاهو وسطی رو باز کن", "yahoo"],
  ["یوتیوب رو بیار", "youtube"],
  ["کرومو باز کن", "chrome"],
  ["جیمیلو باز کن", "gmail"],
  ["کروم رو بازش کن", "chrome"],
  ["بریم اینستا", "instagram"],
  ["واتساپو بیار", "whatsapp"],
  // 7 Dec 2026 phone test (13:46): «رد» is the one-letter slip
  // for «رو» and «بازکن» the verb typed joined — both must open.
  ["اینستاگرام رو باز کن", "instagram"],
  ["اینستاگرام رد بازکن", "instagram"],
  ["اینستاگرام رد باز کن", "instagram"],
  ["اینستاگرام رو بازکن", "instagram"],
  ["کروم رد باز کن", "chrome"],
  ["بازکن کروم", "chrome"],
  ["اینستاگرام رد بیار", "instagram"],
  // English colloquial parity (7 Dec 2026): English is the market,
  // Persian the moat — the same tolerance must hold in English.
  ["go to chrome", "chrome"],
  ["bring up chrome", "chrome"],
  ["open my chrome", "chrome"],
  ["show me gmail", "gmail"],
  ["chrome", "chrome"],
  ["can you open whatsapp", "whatsapp"],
  ["take me to maps", "maps"],
  ["pull up instagram", "instagram"],
  ["open up telegram", "telegram"],
  ["برو به chrome", "chrome"],
];
for (const [text, appId] of mahdiHardOpen) {
  await hardCheck(`"${text}" -> open ${appId}`, () => {
    assert.deepEqual(parseOpenAppCommand(text), {
      kind: "open",
      appId,
    });
  });
}
const mahdiHardChat = [
  "امروز هوا چطوره؟",
  "یه جوک بگو",
  "برو به خونه",
  "کروم چیه؟",
  "اینستاگرام چیه؟",
  "اینستاگرام رد شد",
  "کروم رد کن",
  "اینستا چطور کار می‌کنه",
  "می‌تونی برام یه شعر بگی",
  "این کارو کن",
  "نشون بده ببینم",
  "کرومو دیدی؟",
  "منو ببر خونه",
  "what's the weather today",
  "show me the money",
  "take me to the airport",
];
for (const text of mahdiHardChat) {
  await hardCheck(`"${text}" -> chat, no app opens`, () => {
    assert.equal(parseOpenAppCommand(text), null);
  });
}

// ---- receipts speak the command's language (7 Dec 2026) ----
// Mahdi's phone test: «کروم رو باز کن» was answered "Opened
// Chrome." — the receipt followed the UI toggle, not the command.
// The reply language now comes from the command text itself, and
// the receipt string is built exactly as page.tsx builds it
// (copy[replyLocale].openAppOpened with the same-locale label).
function receiptFor(text, uiLocale) {
  const command = parseOpenAppCommand(text);
  assert.equal(command?.kind, "open", `"${text}" should open an app`);
  const replyLocale = openAppReplyLocale(text, uiLocale);
  const label = OPEN_APP_TARGETS[command.appId].label[replyLocale];
  return copy[replyLocale].openAppOpened.replace("{app}", label);
}
await hardCheck('"کروم رو باز کن" -> Persian receipt, even with EN UI', () => {
  assert.equal(receiptFor("کروم رو باز کن", "en"), "«کروم» رو باز کردم.");
});
await hardCheck('"open Chrome" -> English receipt, even with FA UI', () => {
  assert.equal(receiptFor("open Chrome", "fa"), "Opened Chrome.");
});
await hardCheck('"اینستاگرام رد بازکن" -> Persian Instagram receipt', () => {
  assert.equal(
    receiptFor("اینستاگرام رد بازکن", "en"),
    "«اینستاگرام» رو باز کردم.",
  );
});
await hardCheck('"WhatsApp" (bare) -> English receipt', () => {
  assert.equal(receiptFor("WhatsApp", "fa"), "Opened WhatsApp.");
});
await hardCheck('"برو به chrome" (code-switch) -> Persian receipt', () => {
  assert.equal(receiptFor("برو به chrome", "en"), "«کروم» رو باز کردم.");
});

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

await check("installed chrome -> opened via package", async () => {
  const { calls, deps } = stubDeps({
    canOpen: { "com.android.chrome": true },
    open: { "com.android.chrome": true },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("chrome"), {
    ok: true,
    appId: "chrome",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.android.chrome"],
    ["openUrl", "com.android.chrome"],
  ]);
});

await check("chrome package missing but scheme works -> opened via scheme", async () => {
  const { calls, deps } = stubDeps({
    canOpen: { "com.android.chrome": false, "googlechrome://": true },
    open: { "googlechrome://": true },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("chrome"), {
    ok: true,
    appId: "chrome",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.android.chrome"],
    ["canOpenUrl", "googlechrome://"],
    ["openUrl", "googlechrome://"],
  ]);
});

await check("installed whatsapp -> opened via package", async () => {
  const { calls, deps } = stubDeps({
    canOpen: { "com.whatsapp": true },
    open: { "com.whatsapp": true },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("whatsapp"), {
    ok: true,
    appId: "whatsapp",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.whatsapp"],
    ["openUrl", "com.whatsapp"],
  ]);
});

await check("telegram not installed -> not-installed", async () => {
  const { calls, deps } = stubDeps();
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("telegram"), {
    ok: false,
    appId: "telegram",
    reason: "not-installed",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "org.telegram.messenger"],
    ["canOpenUrl", "tg://"],
  ]);
});

await check("installed maps -> opened via package", async () => {
  const { calls, deps } = stubDeps({
    canOpen: { "com.google.android.apps.maps": true },
    open: { "com.google.android.apps.maps": true },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("maps"), {
    ok: true,
    appId: "maps",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.google.android.apps.maps"],
    ["openUrl", "com.google.android.apps.maps"],
  ]);
});

await check("installed settings -> opened via package", async () => {
  const { calls, deps } = stubDeps({
    canOpen: { "com.android.settings": true },
    open: { "com.android.settings": true },
  });
  const service = createAppLauncher(deps);
  assert.deepEqual(await service.openApp("settings"), {
    ok: true,
    appId: "settings",
  });
  assert.deepEqual(calls, [
    ["canOpenUrl", "com.android.settings"],
    ["openUrl", "com.android.settings"],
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

console.log(
  `test-open-app: ${passed} cases passed (Mahdi-style hard tests: ${hardPassed} passed)`,
);

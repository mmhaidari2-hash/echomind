#!/usr/bin/env node
/**
 * Message-sphere service tests — runs in plain Node, no phone needed.
 *
 * Compiles frontend/src/services/messageSphere.ts with the repo's
 * tsc, then exercises the pure feed logic:
 *  - derive: attention (failed, then needs_owner) first, then the
 *    most recent done, then running / proposed; no projects or no
 *    tasks -> an honest empty feed, never invented messages;
 *  - detail: terminal messages reuse the notification-contract
 *    wording (taskNotificationText); running shows the step count,
 *    proposed asks for confirmation;
 *  - unread: only terminal transitions count; a seen status is not
 *    unread; a changed status is unread again; marking seen clears
 *    the badge; the seen map round-trips through storage and a
 *    corrupt value falls back to {};
 *  - advance: next / previous wrap at the ends; 0–1 messages never
 *    move;
 *  - counter: "۲ از ۵" in fa, "2 of 5" in en.
 *
 * Usage (from the frontend verification copy):
 *   node scripts/test-message-sphere.mjs
 * Exit code 0 = all cases pass.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const serviceTs = join(here, "..", "src", "services", "messageSphere.ts");
const outDir = mkdtempSync(join(tmpdir(), "echomind-sphere-test-"));

const tsc = join(here, "..", "node_modules", ".bin", "tsc");
const compiled = spawnSync(
  tsc,
  [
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
  throw new Error("tsc failed to compile messageSphere.ts");
}

const {
  MESSAGE_SPHERE_SEEN_KEY,
  advanceSphereIndex,
  computeUnreadSphere,
  deriveSphereMessages,
  formatSphereCounter,
  loadSeenSphereStatuses,
  markSphereSeen,
  saveSeenSphereStatuses,
  sphereStatusLabel,
  toFaDigits,
} = await import(join(outDir, "services", "messageSphere.js"));

let passed = 0;
function check(label, fn) {
  fn();
  passed += 1;
  console.log(`[PASS] ${label}`);
}

function task(id, status, updatedAt, overrides = {}) {
  return {
    id,
    project_id: "proj-1",
    instruction: `task ${id}`,
    status,
    result: overrides.result ?? null,
    plan: overrides.plan ?? [],
    created_at: "2026-11-29T00:00:00Z",
    updated_at: updatedAt,
  };
}

const projects = [
  {
    project: { id: "proj-1", name: "Launcher" },
    tasks: [
      task("done-old", "done", "2026-11-28T10:00:00Z"),
      task("failed-1", "failed", "2026-11-29T08:00:00Z", { result: "build broke" }),
      task("running-1", "running", "2026-11-29T09:00:00Z", {
        plan: [
          { status: "done" },
          { status: "done" },
          { status: "running" },
        ],
      }),
      task("needs-1", "needs_owner", "2026-11-29T08:30:00Z", { result: "your call" }),
      task("done-new", "done", "2026-11-29T09:30:00Z"),
      task("proposed-1", "proposed", "2026-11-29T09:15:00Z"),
    ],
  },
];

check("derive: attention first, then most recent done, then running/proposed", () => {
  const feed = deriveSphereMessages(projects, "en");
  assert.deepEqual(
    feed.map((m) => m.id),
    ["failed-1", "needs-1", "done-new", "done-old", "running-1", "proposed-1"],
  );
  assert.equal(feed[0].group, "attention");
  assert.equal(feed[2].group, "done");
  assert.equal(feed[4].group, "active");
  assert.equal(feed[0].projectName, "Launcher");
});

check("derive: detail reuses the notification-contract wording (fa)", () => {
  const feed = deriveSphereMessages(projects, "fa");
  const failed = feed.find((m) => m.id === "failed-1");
  assert.equal(failed.detail, "انجام نشد، علتش: build broke");
  const done = feed.find((m) => m.id === "done-new");
  assert.equal(done.detail, "انجام شد: task done-new");
  const needs = feed.find((m) => m.id === "needs-1");
  assert.equal(needs.detail, "نیاز به شما دارد: your call");
  const running = feed.find((m) => m.id === "running-1");
  assert.equal(running.detail, "۲ از ۳ مرحله انجام شد");
  assert.equal(running.doneSteps, 2);
  assert.equal(running.totalSteps, 3);
  const proposed = feed.find((m) => m.id === "proposed-1");
  assert.match(proposed.detail, /تأیید/);
});

check("derive: detail in en", () => {
  const feed = deriveSphereMessages(projects, "en");
  assert.equal(feed.find((m) => m.id === "failed-1").detail, "Not done — reason: build broke");
  assert.equal(feed.find((m) => m.id === "done-new").detail, "Done: task done-new");
  assert.equal(feed.find((m) => m.id === "running-1").detail, "2/3 steps done");
});

check("derive: no projects / no tasks -> honest empty feed", () => {
  assert.deepEqual(deriveSphereMessages([], "en"), []);
  assert.deepEqual(
    deriveSphereMessages([{ project: { id: "p", name: "Empty" }, tasks: [] }], "fa"),
    [],
  );
});

check("unread: only terminal transitions, unseen first", () => {
  const feed = deriveSphereMessages(projects, "en");
  const unread = computeUnreadSphere(feed, {});
  assert.deepEqual(
    unread.map((m) => m.id),
    ["failed-1", "needs-1", "done-new", "done-old"],
  );
});

check("unread: a seen status is not unread; a changed status is", () => {
  const feed = deriveSphereMessages(projects, "en");
  const seen = { "failed-1": "failed", "done-new": "done", "done-old": "running" };
  const unread = computeUnreadSphere(feed, seen);
  // done-old was seen as "running" but is now "done" -> unread again.
  assert.deepEqual(
    unread.map((m) => m.id),
    ["needs-1", "done-old"],
  );
});

check("unread: marking seen clears the badge", () => {
  const feed = deriveSphereMessages(projects, "en");
  const seen = markSphereSeen(feed, {});
  assert.equal(computeUnreadSphere(feed, seen).length, 0);
  // Marking seen keeps an older entry for a task that is gone now.
  assert.equal(seen["failed-1"], "failed");
});

check("seen map: storage round-trip, corrupt value falls back to {}", () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };
  saveSeenSphereStatuses({ "a-1": "done" }, storage);
  assert.deepEqual(loadSeenSphereStatuses(storage), { "a-1": "done" });
  assert.equal(store.get(MESSAGE_SPHERE_SEEN_KEY), JSON.stringify({ "a-1": "done" }));
  store.set(MESSAGE_SPHERE_SEEN_KEY, "{not json");
  assert.deepEqual(loadSeenSphereStatuses(storage), {});
});

check("advance: next / previous wrap; 0–1 messages never move", () => {
  assert.equal(advanceSphereIndex(0, 5, 1), 1);
  assert.equal(advanceSphereIndex(4, 5, 1), 0);
  assert.equal(advanceSphereIndex(0, 5, -1), 4);
  assert.equal(advanceSphereIndex(2, 5, -1), 1);
  assert.equal(advanceSphereIndex(0, 1, 1), 0);
  assert.equal(advanceSphereIndex(0, 1, -1), 0);
  assert.equal(advanceSphereIndex(0, 0, 1), 0);
});

check("counter: Persian digits in fa, plain in en", () => {
  assert.equal(formatSphereCounter(1, 5, "fa"), "۲ از ۵");
  assert.equal(formatSphereCounter(1, 5, "en"), "2 of 5");
  assert.equal(formatSphereCounter(0, 0, "fa"), "۰ از ۰");
  assert.equal(toFaDigits(12), "۱۲");
});

check("status labels: fa + en", () => {
  assert.equal(sphereStatusLabel("failed", "fa"), "ناموفق");
  assert.equal(sphereStatusLabel("needs_owner", "fa"), "نیاز به شما دارد");
  assert.equal(sphereStatusLabel("done", "en"), "Done");
  assert.equal(sphereStatusLabel("running", "en"), "Running");
  assert.equal(sphereStatusLabel("proposed", "fa"), "پیشنهاد شده");
});

rmSync(outDir, { recursive: true, force: true });
console.log(`\ntest-message-sphere: ${passed}/${passed} passed`);

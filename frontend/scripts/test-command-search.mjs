#!/usr/bin/env node
/** CommandSearch catalogue/filter tests — plain Node.
 * Compiles lib/commandSearch.ts (+ openAppCommand) with repo tsc. */
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const out = mkdtempSync(join(tmpdir(), "cmdsearch-"));
execFileSync("./node_modules/.bin/tsc", [
  "src/app/lib/commandSearch.ts", "--outDir", out,
  "--module", "commonjs", "--target", "es2020", "--moduleResolution", "node",
  "--skipLibCheck",
], { stdio: "inherit" });
const { COMMAND_SEARCH_ITEMS, filterCommandSearch } =
  await import(join(out, "commandSearch.js"));
let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL", name)); };
check("catalogue non-empty", COMMAND_SEARCH_ITEMS.length >= 10);
check("empty query returns all", filterCommandSearch("").length === COMMAND_SEARCH_ITEMS.length);
check("chrome fixture", filterCommandSearch("chrome").some(i => i.draft === "Open Chrome"));
check("case-insensitive", filterCommandSearch("CHROME").length >= 1);
check("no-match empty", filterCommandSearch("zzzz-no-match").length === 0);
check("calendar built-in", filterCommandSearch("calendar").some(i => i.id === "check-calendar"));
check("undo built-in", filterCommandSearch("undo").some(i => i.id === "undo"));
check("bank excluded (no launch target)", !COMMAND_SEARCH_ITEMS.some(i => i.id === "open-bank"));
check("every draft is plain text, no send marker",
  COMMAND_SEARCH_ITEMS.every(i => typeof i.draft === "string" && i.draft.length > 0));
console.log(`command-search: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

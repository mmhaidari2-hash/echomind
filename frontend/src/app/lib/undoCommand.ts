/**
 * "Undo that" commands — deterministic, local, no backend
 * (9 Dec 2026, receipts+undo spec §3).
 *
 * The undo matcher runs BEFORE every other engine in dispatch
 * (the same priority open-app earned over the topic engines in
 * PR #10): when the undo window is active and the whole message
 * is an undo phrase, the undo happens and no other engine eats
 * the sentence.
 *
 * Guards, deliberately strict:
 *  - the WHOLE message must be the undo command (after the same
 *    normalisation as open-app, plus stripping leading
 *    «نه نه» / «اشتباه شد» / "no, wait" prefixes): «برگردون
 *    خونه» ("go back home") is an ordinary sentence and must
 *    never trigger an undo;
 *  - «ولش کن» / "never mind" are WEAK: they mean "undo" only
 *    when a reversible action sits in the window; with an empty
 *    window they are ordinary chat ("forget it") and dispatch
 *    falls through without a reply.
 */

import { normalizeCommandText } from "./openAppCommand";

export type UndoCommand = { kind: "undo"; weak: boolean };

/** Leading words that ride along with an undo («نه نه، برگردون»,
    «اشتباه شد، لغوش کن», "no wait, undo that"). Stripped
    repeatedly so «نه نه» and «نه» both work. */
const PREFIXES = [
  "اشتباه شد",
  "اشتباه کردم",
  "نه نه",
  "نه",
  "وای",
  "no no",
  "no",
  "wait",
  "oops",
  "sorry",
];

const STRONG_FA = new Set([
  "برگردون",
  "برگردونش",
  "برش گردون",
  "لغوش کن",
  "لغوش کنید",
  "لغوشکن",
  "لغو کن",
  "لغو کنید",
  "همون رو لغو کن",
  "همین رو لغو کن",
  "همون لغو کن",
  "پاکش کن",
  "کنسلش کن",
  "کنسل کن",
]);

const WEAK_FA = new Set(["ولش کن", "ولش", "پاک کن", "بی خیال", "بیخیال"]);

const STRONG_EN = new Set([
  "undo",
  "undo that",
  "undo it",
  "scratch that",
  "cancel that",
  "cancel it",
  "take it back",
  "take that back",
  "never mind that",
  "nevermind that",
]);

const WEAK_EN = new Set(["never mind", "nevermind", "forget it"]);

function stripUndoPrefixes(text: string): string {
  let rest = text;
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of PREFIXES) {
      if (rest === prefix) return rest;
      if (rest.startsWith(prefix)) {
        const next = rest.charAt(prefix.length);
        if (next === " " || next === "،" || next === ",") {
          rest = rest.slice(prefix.length).replace(/^[\s،,]+/, "").trim();
          changed = true;
        }
      }
    }
  }
  return rest;
}

export function parseUndoCommand(text: string): UndoCommand | null {
  const normalized = normalizeCommandText(text)
    .replace(/^(please|لطفا|لطفاً)\s+/g, "")
    .replace(/\s+(please|لطفا|لطفاً)$/g, "")
    .trim();
  if (!normalized) return null;
  const core = stripUndoPrefixes(normalized);
  if (STRONG_FA.has(core) || STRONG_EN.has(core))
    return { kind: "undo", weak: false };
  if (WEAK_FA.has(core) || WEAK_EN.has(core))
    return { kind: "undo", weak: true };
  return null;
}

/**
 * "Open the app" commands — deterministic, local, no backend.
 *
 * Mahdi said "open the Instagram app" and EchoMind did nothing,
 * because the capability did not exist at all. This module is the
 * command side of round 8: it recognises an open-app command in
 * English or Persian and maps it to a known app. The launch itself
 * lives in services/appLauncher.ts.
 *
 * Rules, deliberately strict so chat messages never misfire:
 * - the WHOLE message must be the command (after trimming,
 *   lower-casing, Persian normalisation and stripping a leading
 *   "please" / «لطفا» and trailing punctuation);
 * - English: `open|launch [the] <name> [app]`, `go to <name>`;
 * - Persian-script "open": `اوپن <name>` (round 11 — the user says
 *   the English verb with Persian letters);
 * - Persian: `<name> رو|را باز کن`, `باز کن <name>`, `<name> باز کن`,
 *   with an optional leading «اپ»;
 * - a name is matched EXACTLY (whole-word) against the table below.
 *   No substring matching: "open the drive to the airport" must
 *   stay a chat message, not open Google Drive. The one exception
 *   is bank: any name containing "bank" / «بانک» maps to the bank
 *   target, which is deliberately unmapped (there is no single bank
 *   app) so the UI can ask which bank app instead of guessing;
 * - an open-shaped message naming an app that is not in the table
 *   returns { kind: "unknown", name } so the UI can say so
 *   truthfully, instead of sending it to chat as if it were a
 *   question. Only names of one or two words count as unknown;
 *   longer text is not an open command at all and falls through
 *   to chat.
 *
 * Fix (30 Nov 2026 — Mahdi typed «آخرین جیمیل‌مو باز کن» and the
 * app said it does not know that app): the name may carry
 * qualifiers («آخرین»، "my latest") and a possessive («مو»/«م»,
 * "my") around the real app name. Those words are stripped before
 * the exact match, so «آخرین جیمیل‌مو» still opens Gmail — while
 * "open the drive to the airport" still falls through to chat,
 * because after stripping only "the" the remainder is not an
 * exact app name. "ایمیل"/"email" is a Gmail alias.
 *
 * Flexible keywords (30 Nov 2026 — Mahdi: "flexible باشه، باید
 * کلمات کلیدی رو بشناسه"): people phrase it differently every
 * time («یاهو وسطی رو باز کن»، «یاهو اینو باز کن»), so the
 * qualifier list is deliberately broad — demonstratives, position
 * words («وسطی»، "middle"), fillers («فلان»، "مثلا") — and Yahoo
 * Mail is a mapped app (he has two Yahoo accounts; the app itself
 * is one). The match is still exact AFTER stripping, so a chat
 * message can never misfire into an open.
 *
 * No backend is involved: the live backend is stale and has no
 * Gemini key, so a command that needs the server would only fail.
 * The backend Persian intent layer (backend/app/services/persian.py,
 * services/intent.py) has no "open app" patterns to stay consistent
 * with — it only normalises text, detects language, and parses
 * dates and money.
 *
 * Fix (6 Dec 2026 — Mahdi's phone test: «ایمل منو باز کن» was not
 * recognised, and «می‌تونی جیمیل منو باز کنی» fell through to chat):
 * - «ایمل» (the everyday typo of «ایمیل») and «منو» ("my …") are in
 *   the synonym / qualifier tables, so «ایمل منو» still opens Gmail;
 * - a light deterministic fuzzy step: after the exact match fails,
 *   the cleaned name is compared with every known name by edit
 *   distance (1 typo, or 2 for names of 7+ letters) and opens the
 *   app only when exactly one app is closest — «جمیل» opens Gmail,
 *   an ambiguous typo opens nothing;
 * - the question form counts as a command: a leading «می‌تونی» /
 *   "can you" and the verb forms «باز کنی» / «بازش کن» are accepted,
 *   so «می‌تونی جیمیل منو باز کنی» opens Gmail instead of reaching
 *   the chat engine.
 */

export type OpenAppId =
  | "instagram"
  | "youtube"
  | "gmail"
  | "yahoo"
  | "drive"
  | "docs"
  | "sheets"
  | "calendar"
  | "bank";

export type OpenAppTarget = {
  id: OpenAppId;
  /** Android package name — the primary launch target.
      null means there is no single app to open (bank). */
  pkg: string | null;
  /** URL scheme fallback, tried only if the package launch fails.
      null means there is no known scheme. */
  scheme: string | null;
  label: { en: string; fa: string };
};

export const OPEN_APP_TARGETS: Record<OpenAppId, OpenAppTarget> = {
  instagram: {
    id: "instagram",
    pkg: "com.instagram.android",
    scheme: "instagram://",
    label: { en: "Instagram", fa: "اینستاگرام" },
  },
  youtube: {
    id: "youtube",
    pkg: "com.google.android.youtube",
    scheme: "vnd.youtube://",
    label: { en: "YouTube", fa: "یوتیوب" },
  },
  gmail: {
    id: "gmail",
    pkg: "com.google.android.gm",
    scheme: "googlegmail://",
    label: { en: "Gmail", fa: "جیمیل" },
  },
  yahoo: {
    id: "yahoo",
    pkg: "com.yahoo.mobile.client.android.mail",
    scheme: null,
    label: { en: "Yahoo Mail", fa: "یاهو میل" },
  },
  drive: {
    id: "drive",
    pkg: "com.google.android.apps.docs",
    scheme: null,
    label: { en: "Drive", fa: "درایو" },
  },
  docs: {
    id: "docs",
    pkg: "com.google.android.apps.docs.editors.docs",
    scheme: null,
    label: { en: "Docs", fa: "داکس" },
  },
  sheets: {
    id: "sheets",
    pkg: "com.google.android.apps.docs.editors.sheets",
    scheme: null,
    label: { en: "Sheets", fa: "شیت" },
  },
  calendar: {
    id: "calendar",
    pkg: "com.google.android.calendar",
    scheme: null,
    label: { en: "Calendar", fa: "تقویم" },
  },
  bank: {
    id: "bank",
    pkg: null,
    scheme: null,
    label: { en: "Bank", fa: "بانک" },
  },
};

export type OpenAppCommand =
  | { kind: "open"; appId: OpenAppId }
  | { kind: "unknown"; name: string };

/** Exact names per app, in the language the user speaks.
    Round 11: Persian-script transliterations of the English names
    too — a user speaking Persian often says the English name with
    Persian letters ("اوپن اینستاگرام" is "open Instagram"), and the
    "google …" names in Persian script ("گوگل درایو"). */
const NAMES: Array<{ appId: OpenAppId; names: string[] }> = [
  { appId: "instagram", names: ["instagram", "insta", "اینستاگرام", "اینستا"] },
  { appId: "youtube", names: ["youtube", "یوتیوب"] },
  { appId: "gmail", names: ["gmail", "email", "جیمیل", "ایمیل", "ایمیلم", "ایمل"] },
  { appId: "yahoo", names: ["yahoo", "yahoo mail", "یاهو", "یاهو میل", "ایمیل یاهو"] },
  { appId: "drive", names: ["drive", "google drive", "درایو", "گوگل درایو"] },
  { appId: "docs", names: ["docs", "google docs", "داکس", "گوگل داکس"] },
  { appId: "sheets", names: ["sheets", "google sheets", "شیت", "گوگل شیت"] },
  { appId: "calendar", names: ["calendar", "google calendar", "تقویم", "کالندر", "گوگل کالندر"] },
  { appId: "bank", names: ["bank", "بانک"] },
];

function normalize(text: string): string {
  return text
    .replace(/[\u064A]/g, "ی") // Arabic Yeh -> Persian Yeh
    .replace(/[\u0643]/g, "ک") // Arabic Kaf -> Persian Kaf
    .replace(/[\u0640\u064B-\u0652]/g, "") // tatweel + vowel marks
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, " ") // zero-width chars -> space
    .toLowerCase()
    .replace(/[.!?؟،,;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripPleasantries(text: string): string {
  return text
    .replace(/^(please|لطفا|لطفاً)\s+/g, "")
    .replace(/\s+(please|لطفا|لطفاً)$/g, "")
    .trim();
}

/** Words that only qualify the app ("my latest Gmail", «آخرین جیمیل‌مو»)
    and never name one — stripped before the exact match, in both
    languages. */
const QUALIFIERS = new Set([
  "آخرین", "اولین", "جدید", "جدیدترین", "این", "آن", "اون",
  "اینو", "اونو", "اینا", "اونا", "همین", "همون",
  "وسطی", "وسط", "اولی", "دومی", "آخری", "بالایی", "پایینی",
  "یه", "فلان", "مثلا", "دیگه", "هم",
  "مو", "م", "ام", "من", "منو",
  "my", "latest", "newest", "new", "the", "this", "that",
]);

/** Strip leading/trailing qualifier words; keep at least one word. */
function stripQualifiers(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  let start = 0;
  let end = words.length;
  while (start < end - 1 && QUALIFIERS.has(words[start])) start += 1;
  while (end > start + 1 && QUALIFIERS.has(words[end - 1])) end -= 1;
  return words.slice(start, end).join(" ");
}

/** A word with a Persian possessive ending («ایمیلم»، «اینستاگرامم»)
    still names the app — strip the ending, but ONLY when the stem
    is itself a known name. Without that guard, «اینستاگرام» would
    lose its final «م» and become «اینستاگر». The stripped form is
    only ever used to check against the known names below, so a
    non-app word can never misfire into an open. */
const KNOWN_NAMES = new Set(NAMES.flatMap((entry) => entry.names));
function stripPossessive(word: string): string {
  for (const ending of ["مو", "ام", "م"]) {
    if (word.length > ending.length + 1 && word.endsWith(ending)) {
      const stem = word.slice(0, -ending.length);
      if (KNOWN_NAMES.has(stem)) return stem;
    }
  }
  return word;
}

/** The name with qualifiers and possessives removed, for matching
    and for display («آخرین جیمیل‌مو» reads as «جیمیل»). */
function plainName(name: string): string {
  return stripQualifiers(name.split(/\s+/).map(stripPossessive).join(" "));
}

/** Levenshtein edit distance — small inputs only (app names). */
function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return rows[a.length][b.length];
}

/** Typo tolerance, deliberately narrow and deterministic: one edit
    (two for names of 7+ letters), and only when exactly one app is
    closest. «جمیل» opens Gmail; a typo equally close to two apps
    opens nothing. Runs only inside an open-shaped message, after
    the exact match has failed, so chat text can never misfire. */
function fuzzyLookup(candidate: string): OpenAppId | null {
  if (candidate.length < 3) return null;
  let best: OpenAppId | null = null;
  let bestDistance = Infinity;
  let tied = false;
  for (const entry of NAMES) {
    for (const known of entry.names) {
      const limit = known.length >= 7 ? 2 : 1;
      const distance = editDistance(candidate, known);
      if (distance > limit) continue;
      if (distance < bestDistance) {
        best = entry.appId;
        bestDistance = distance;
        tied = false;
      } else if (distance === bestDistance && best !== entry.appId) {
        tied = true;
      }
    }
  }
  return tied ? null : best;
}

function lookupName(name: string): OpenAppId | null {
  const cleaned = name.replace(/^اپ\s+/, "").trim();
  for (const candidate of [cleaned, plainName(cleaned)]) {
    if (!candidate) continue;
    for (const entry of NAMES) {
      if (entry.names.includes(candidate)) return entry.appId;
    }
  }
  // Bank is the only substring match: "my bank", «بانکم», "banking".
  if (/\bbank\b/.test(cleaned) || cleaned.includes("بانک")) return "bank";
  return fuzzyLookup(plainName(cleaned));
}

/** Extract the app name from an open-shaped message, or null. */
function extractName(normalized: string): string | null {
  // Question form counts as a command: «می‌تونی جیمیل منو باز کنی؟»,
  // "can you open gmail?" — strip the leading "can you" first.
  // (normalize() turned the ZWNJ in «می‌تونی» into a space.)
  const text = normalized
    .replace(/^(?:می\s?تونی|می\s?تونید|می\s?توانی|می\s?توانید|میتونی|میتونید)\s+/, "")
    .replace(/^(?:can you|could you)\s+/, "");
  // English: open|launch [the] <name> [app]  /  go to <name>
  const en = text.match(/^(?:open|launch)\s+(?:the\s+)?(.+?)(?:\s+app)?$/);
  if (en) return en[1].trim();
  const goTo = text.match(/^go to\s+(.+)$/);
  if (goTo) return goTo[1].trim();
  // Persian-script "open": اوپن <name> — the user says the English
  // verb with Persian letters (round 11: "اوپن اینستاگرام" was null).
  const faOpen = text.match(/^اوپن\s+(.+?)(?:\s+اپ)?$/);
  if (faOpen) return faOpen[1].trim();
  // Persian: <name> رو|را باز کن  /  باز کن <name>  /  <name> باز کن,
  // with the spoken verb forms «باز کنی» / «بازش کن» too (6 Dec 2026).
  const verb = "(?:باز کن|باز کنی|باز کنید|بازش کن|بازش کنی|بازش کنید)";
  const faPost = text.match(new RegExp(`^(.+?)\\s+(?:رو|را)\\s+${verb}$`));
  if (faPost) return faPost[1].trim();
  const faPre = text.match(new RegExp(`^${verb}\\s+(.+)$`));
  if (faPre) return faPre[1].trim().replace(/\s+(رو|را)$/, "");
  const faBare = text.match(new RegExp(`^(.+?)\\s+${verb}$`));
  if (faBare) return faBare[1].trim();
  return null;
}

/**
 * Parse a whole message as an open-app command.
 * Returns the app to open, an unknown-name result for an open-shaped
 * message naming an app that is not in the table, or null when the
 * message is not an open command at all (it falls through to chat).
 */
export function parseOpenAppCommand(text: string): OpenAppCommand | null {
  const normalized = stripPleasantries(normalize(text));
  if (!normalized) return null;
  const name = extractName(normalized);
  if (name === null) return null;
  const appId = lookupName(name);
  if (appId) return { kind: "open", appId };
  // Unknown app — but only for a short name. Longer text is a chat
  // message that happens to start with "open", not a command.
  // Show the name without its qualifiers («آخرین فو» reads as «فو»).
  const display = plainName(name);
  if (display.split(/\s+/).length <= 2) return { kind: "unknown", name: display };
  return null;
}

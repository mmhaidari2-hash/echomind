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
 * - strict verbs — English: `open|launch [the] <name> [app]`;
 *   Persian-script "open": `اوپن <name>` (round 11 — the user says
 *   the English verb with Persian letters); Persian: `<name>
 *   رو|را باز کن`, `باز کن <name>`, `<name> باز کن`, with an
 *   optional leading «اپ». An open-shaped message naming an app
 *   that is not in the table returns { kind: "unknown", name } so
 *   the UI can say so truthfully, instead of sending it to chat
 *   as if it were a question. Only names of one or two words
 *   count as unknown; longer text is not an open command at all
 *   and falls through to chat;
 * - loose verbs (7 Dec 2026): `go to <name>`, `bring up <name>`,
 *   `show me <name>`, `take me to <name>`, «برو به» / «بریم»,
 *   «بیار», «نشون بده», «ببرم» («منو ببر کروم»), «وارد شو» — the
 *   way people actually talk, in English and Persian alike.
 *   These count only when the name matches a known app; «برو به
 *   خونه» and "take me to the airport" are chat, never an error
 *   and never a wrong open;
 * - the bare app name alone («کروم», «کروم منو», "chrome") opens
 *   the app — exact match only, so a question about the app
 *   («کروم چیه؟») stays chat;
 * - a name is matched EXACTLY (whole-word) against the table
 *   below, after qualifier/possessive stripping, with one narrow
 *   typo step (see the 6 Dec note). No substring matching: "open
 *   the drive to the airport" must stay a chat message, not open
 *   Google Drive. The one exception is bank: any name containing
 *   "bank" / «بانک» maps to the bank target, which is
 *   deliberately unmapped (there is no single bank app) so the UI
 *   can ask which bank app instead of guessing;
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
 *
 * Fix (7 Dec 2026 — Mahdi's phone retest + his permanent rule that
 * EchoMind must understand colloquial, natural language; the user
 * must never memorise exact phrases):
 * - Chrome was missing («کروم رو باز کن» matched the intent but
 *   replied "unknown app"). Chrome, WhatsApp, Telegram, Maps and
 *   Settings join the table, each with rich everyday aliases
 *   («براوزر»، «مرورگر»، «انجین سرچ» → Chrome; «واتس‌اپ» → WhatsApp;
 *   «نقشه»/«مپ» → Maps). Camera / Clock / Calculator / Files are
 *   deliberately NOT in the table: their Android packages vary by
 *   OEM and the launcher opens by package or URL scheme only, so
 *   there is no reliable target to open — naming one would be a
 *   guess. They join when the launcher gains a standard-intent
 *   route (e.g. CATEGORY_APP_* intents).
 * - Natural open verbs: «برو به» / «برو توی» / «بریم», «بیار»,
 *   «نشون بده», «ببرم» («منو ببر کروم»), «وارد شو» — alongside the
 *   existing «باز کن» family. These loose verbs only count when
 *   the name matches a known app; «برو به خونه» and «نشون بده
 *   ببینم» fall through to chat, never open a wrong app. The
 *   strict verbs («باز کن», "open", «اوپن») keep the honest
 *   "unknown app" reply for names outside the table.
 * - Word-order / possessive tolerance: «کروم منو باز کن» and even
 *   the bare app name alone («کروم») open the app. The bare-name
 *   path is exact-match only (after qualifier/possessive
 *   stripping), so a question ABOUT the app («کروم چیه؟»,
 *   «اینستا چطور کار می‌کنه») still falls through to chat.
 * - Alias matching is ZWNJ-proof: table names are normalised the
 *   same way as user input, so «واتس‌اپ» matches however it is
 *   typed.
 *
 * The parser is pure text-in / decision-out with no UI or native
 * dependency, so voice transcripts reuse it unchanged (hands-free
 * voice is the next priority; nothing here blocks it).
 *
 * Fix (7 Dec 2026, phone test 13:46 — two bugs):
 * - «اینستاگرام رد بازکن» did not open Instagram: «رد» is a
 *   one-letter dictation/typing slip for the object marker «رو»,
 *   and «بازکن» is the verb typed joined. The slip broke the
 *   strict pattern, the message fell through to chat, and the
 *   backend Instagram guidance answered instead of the app
 *   opening. The object-marker slot now also accepts «رد»
 *   (only there, only inside an open-shaped message — «رد» as an
 *   ordinary word elsewhere is untouched), and the joined verb
 *   forms («بازکن», «بازشکن») count. An open command for a known
 *   app therefore always reaches the launcher before any
 *   topic/plugin engine; the backend guidance carries the same
 *   guard as a second line of defence.
 * - The receipt spoke the UI's language, not the command's
 *   («کروم رو باز کن» -> "Opened Chrome."). Receipts now follow
 *   the command's language (openAppReplyLocale): a Persian
 *   command gets «کروم رو باز کردم.», an English one "Opened
 *   Chrome." — the reply answers in the language it was spoken to.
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
  | "chrome"
  | "whatsapp"
  | "telegram"
  | "maps"
  | "settings"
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
  chrome: {
    id: "chrome",
    pkg: "com.android.chrome",
    scheme: "googlechrome://",
    label: { en: "Chrome", fa: "کروم" },
  },
  whatsapp: {
    id: "whatsapp",
    pkg: "com.whatsapp",
    scheme: "whatsapp://",
    label: { en: "WhatsApp", fa: "واتساپ" },
  },
  telegram: {
    id: "telegram",
    pkg: "org.telegram.messenger",
    scheme: "tg://",
    label: { en: "Telegram", fa: "تلگرام" },
  },
  maps: {
    id: "maps",
    pkg: "com.google.android.apps.maps",
    scheme: null,
    label: { en: "Maps", fa: "نقشه" },
  },
  settings: {
    id: "settings",
    pkg: "com.android.settings",
    scheme: null,
    label: { en: "Settings", fa: "تنظیمات" },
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
    "google …" names in Persian script ("گوگل درایو").
    7 Dec 2026: rich everyday aliases per app — the words people
    actually say («براوزر»، «مرورگر»، «انجین سرچ» for Chrome,
    «واتس‌اپ», «نقشه»/«مپ»), so nobody memorises exact phrases.
    Names are normalised before matching (see LOOKUP_NAMES), so a
    ZWNJ alias like «واتس‌اپ» matches however it is typed. */
const NAMES: Array<{ appId: OpenAppId; names: string[] }> = [
  { appId: "instagram", names: ["instagram", "insta", "اینستاگرام", "اینستا"] },
  { appId: "youtube", names: ["youtube", "یوتیوب"] },
  { appId: "gmail", names: ["gmail", "email", "جیمیل", "ایمیل", "ایمیلم", "ایمل"] },
  { appId: "yahoo", names: ["yahoo", "yahoo mail", "یاهو", "یاهو میل", "ایمیل یاهو"] },
  { appId: "drive", names: ["drive", "google drive", "درایو", "گوگل درایو"] },
  { appId: "docs", names: ["docs", "google docs", "داکس", "گوگل داکس"] },
  { appId: "sheets", names: ["sheets", "google sheets", "شیت", "گوگل شیت"] },
  { appId: "calendar", names: ["calendar", "google calendar", "تقویم", "کالندر", "گوگل کالندر"] },
  {
    appId: "chrome",
    names: [
      "chrome", "google chrome", "browser",
      "کروم", "گوگل کروم", "براوزر", "مرورگر", "انجین سرچ", "انجین کروم",
    ],
  },
  { appId: "whatsapp", names: ["whatsapp", "whats app", "واتساپ", "واتس‌اپ"] },
  { appId: "telegram", names: ["telegram", "تلگرام"] },
  { appId: "maps", names: ["maps", "google maps", "نقشه", "مپ", "گوگل مپ"] },
  { appId: "settings", names: ["settings", "تنظیمات"] },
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

/** The same normalisation for the sibling deterministic engines
    (undo, clarify answers, calendar check), so every matcher
    reads Persian the same way. */
export function normalizeCommandText(text: string): string {
  return normalize(text);
}

/** The shared pleasantry stripper, exported for the
    calendar-check parser (calendarCommand.ts) so every
    deterministic engine prepares a command exactly the same
    way — one rule, no drift between engines. */
export const stripCommandPleasantries = stripPleasantries;

/** The name table normalised exactly like user input, so an alias
    written with a ZWNJ («واتس‌اپ») matches the same alias typed
    with a space or without one. All matching below uses this. */
const LOOKUP_NAMES = NAMES.map((entry) => ({
  appId: entry.appId,
  names: entry.names.map((name) => normalize(name)),
}));

function stripPleasantries(text: string): string {
  return text
    .replace(/^(please|لطفا|لطفاً)\s+/g, "")
    .replace(/\s+(please|لطفا|لطفاً)$/g, "")
    // Voice transcripts start with discourse fillers («خب کروم رو
    // باز کن») and end with «دیگه» («اینستا رو باز کن دیگه») —
    // hard-test 11 Dec 2026. Stripping them only matters when the
    // remainder is an open command; chat text still falls through.
    .replace(/^(?:خب|خوب|امم|ام|آهان|باشه|اوه)\s+/g, "")
    .replace(/\s+دیگه$/g, "")
    .trim();
}

/** Words that only qualify the app ("my latest Gmail", «آخرین جیمیل‌مو»)
    and never name one — stripped before the exact match, in both
    languages. */
const QUALIFIERS = new Set([
  "آخرین", "اولین", "جدید", "جدیدترین", "این", "آن", "اون",
  "اینو", "اونو", "اینا", "اونا", "همین", "همون",
  "وسطی", "وسط", "اولی", "دومی", "آخری", "بالایی", "پایینی",
  "یه", "فلان", "مثلا", "دیگه", "هم", "لحظه", "دقیقه",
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
const KNOWN_NAMES = new Set(LOOKUP_NAMES.flatMap((entry) => entry.names));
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
  for (const entry of LOOKUP_NAMES) {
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

/** Exact match only — the candidate itself, or the candidate with
    qualifiers and possessives stripped («کروم منو» → «کروم»). */
function exactLookup(name: string): OpenAppId | null {
  const cleaned = name.replace(/^اپ\s+/, "").trim();
  for (const candidate of [cleaned, plainName(cleaned)]) {
    if (!candidate) continue;
    for (const entry of LOOKUP_NAMES) {
      if (entry.names.includes(candidate)) return entry.appId;
    }
  }
  return null;
}

function lookupName(name: string): OpenAppId | null {
  const exact = exactLookup(name);
  if (exact) return exact;
  const cleaned = name.replace(/^اپ\s+/, "").trim();
  // Bank is the only substring match: "my bank", «بانکم», "banking".
  if (/\bbank\b/.test(cleaned) || cleaned.includes("بانک")) return "bank";
  return fuzzyLookup(plainName(cleaned));
}

/** The app name inside an open-shaped message, or null. `loose`
    marks the everyday verbs («برو به», «بیار», "go to") that are
    also ordinary sentence words: they count as a command only
    when the name matches a known app, otherwise the message is
    chat («برو به خونه» must never open anything). The strict
    verbs («باز کن», "open", «اوپن») signal clear open intent, so
    an unknown name there earns the honest "unknown app" reply. */
type ExtractedName = { name: string; loose: boolean };

function extractName(normalized: string): ExtractedName | null {
  // Question form counts as a command: «می‌تونی جیمیل منو باز کنی؟»,
  // "can you open gmail?" — strip the leading "can you" first.
  // (normalize() turned the ZWNJ in «می‌تونی» into a space.)
  const text = normalized
    .replace(/^(?:می\s?تونی|می\s?تونید|می\s?توانی|می\s?توانید|میتونی|میتونید)\s+/, "")
    .replace(/^(?:can you|could you)\s+/, "");
  // --- strict verbs ---
  // English: open|launch [up] [the] <name> [app]
  const en = text.match(
    /^(?:open|launch)\s+(?:up\s+)?(?:the\s+)?(.+?)(?:\s+app)?$/,
  );
  if (en) return { name: en[1].trim(), loose: false };
  // Persian-script "open": اوپن <name> — the user says the English
  // verb with Persian letters (round 11: "اوپن اینستاگرام" was null).
  const faOpen = text.match(/^اوپن\s+(.+?)(?:\s+اپ)?$/);
  if (faOpen) return { name: faOpen[1].trim(), loose: false };
  // Persian: <name> رو|را باز کن  /  باز کن <name>  /  <name> باز کن,
  // with the spoken verb forms «باز کنی» / «بازش کن» too (6 Dec 2026).
  // 7 Dec 2026 phone test: the object marker also arrives as «رد»
  // (a one-letter slip for «رو» — «اینستاگرام رد بازکن») and the
  // verb typed joined («بازکن»). «رد» counts ONLY in this marker
  // slot inside an open-shaped message, so the ordinary word
  // «رد» elsewhere can never misfire into an open.
  const particle = "(?:رو|را|رد)";
  const openVerb =
    "(?:بازش کنید|بازشکنید|بازش کنی|بازشکنی|بازش کن|بازشکن|باز کنید|بازکنید|باز کنی|بازکنی|باز کن|بازکن)";
  const faPost = text.match(new RegExp(`^(.+?)\\s+${particle}\\s+${openVerb}$`));
  if (faPost) return { name: faPost[1].trim(), loose: false };
  const faPre = text.match(new RegExp(`^${openVerb}\\s+(.+)$`));
  if (faPre)
    return {
      name: faPre[1].trim().replace(new RegExp(`\\s+${particle}$`), ""),
      loose: false,
    };
  const faBare = text.match(new RegExp(`^(.+?)\\s+${openVerb}$`));
  if (faBare) return { name: faBare[1].trim(), loose: false };
  // --- loose verbs (7 Dec 2026 — the way people actually talk) ---
  // English: go to <name>  /  bring up <name>  /  pull up <name>  /
  // show me <name>  /  take me to <name> — colloquial English gets
  // the same tolerance as colloquial Persian (English is the
  // market, Persian the moat).
  const goTo = text.match(/^go to\s+(.+)$/);
  if (goTo) return { name: goTo[1].trim(), loose: true };
  const bringUp = text.match(/^(?:bring|pull)\s+up\s+(.+?)(?:\s+app)?$/);
  if (bringUp) return { name: bringUp[1].trim(), loose: true };
  const showMe = text.match(/^show\s+(?:me\s+)?(.+?)(?:\s+app)?$/);
  if (showMe) return { name: showMe[1].trim(), loose: true };
  const takeMeTo = text.match(/^take\s+me\s+to\s+(.+)$/);
  if (takeMeTo) return { name: takeMeTo[1].trim(), loose: true };
  // «برو به کروم» / «برو توی کروم» / «بریم کروم» / «برو کروم»
  const faGo = text.match(
    /^(?:برو|بریم|بری|برید)\s+(?:(?:به|توی|تو)\s+)?(.+)$/,
  );
  if (faGo) return { name: faGo[1].trim(), loose: true };
  // «منو ببر کروم» / «ببرم تو کروم» / «ببر کروم»
  const faTake = text.match(
    /^(?:منو\s+)?(?:ببرم|ببری|ببرید|ببر)\s+(?:(?:به|توی|تو)\s+)?(.+)$/,
  );
  if (faTake) return { name: faTake[1].trim(), loose: true };
  // «وارد کروم شو» / «وارد شو به کروم»
  const faEnterPost = text.match(/^وارد\s+(.+?)\s+(?:شوید|شو|شی)$/);
  if (faEnterPost) return { name: faEnterPost[1].trim(), loose: true };
  const faEnterPre = text.match(/^وارد\s+(?:شوید|شو|شی)\s+(?:به\s+)?(.+)$/);
  if (faEnterPre) return { name: faEnterPre[1].trim(), loose: true };
  // «بیار» and «نشون بده» in all three word orders:
  // <name> رو بیار  /  بیار <name>  /  <name> بیار
  const bringVerb = "(?:بیارید|بیاری|بیارش|بیار)";
  const showVerb = "(?:نشونش بدید|نشونش بده|نشونش بدی|نشون بدید|نشون بده|نشون بدی)";
  for (const verb of [bringVerb, showVerb]) {
    const post = text.match(new RegExp(`^(.+?)\\s+${particle}\\s+${verb}$`));
    if (post) return { name: post[1].trim(), loose: true };
    const pre = text.match(new RegExp(`^${verb}\\s+(.+)$`));
    if (pre)
      return {
        name: pre[1].trim().replace(new RegExp(`\\s+${particle}$`), ""),
        loose: true,
      };
    const bare = text.match(new RegExp(`^(.+?)\\s+${verb}$`));
    if (bare) return { name: bare[1].trim(), loose: true };
  }
  return null;
}

/** The bare app name alone («کروم», «کروم منو», "chrome") opens
    the app — exact match only, after stripping a leading «اپ», a
    trailing «رو|را», qualifiers and possessives. Exactness is the
    guard: any extra word («کروم چیه؟») breaks the match and the
    message stays chat. No fuzzy step here — a bare typo («شیر»)
    is a chat word, not a command. */
function bareNameLookup(normalized: string): OpenAppId | null {
  const candidate = normalized.replace(/\s+(?:رو|را|رد)$/, "").trim();
  if (!candidate) return null;
  return exactLookup(candidate);
}

/**
 * Parse a whole message as an open-app command.
 * Returns the app to open, an unknown-name result for a strict
 * open-shaped message naming an app that is not in the table, or
 * null when the message is not an open command at all (it falls
 * through to chat).
 */
export function parseOpenAppCommand(text: string): OpenAppCommand | null {
  const normalized = stripPleasantries(normalize(text));
  if (!normalized) return null;
  const extracted = extractName(normalized);
  if (extracted === null) {
    const bare = bareNameLookup(normalized);
    return bare ? { kind: "open", appId: bare } : null;
  }
  const appId = lookupName(extracted.name);
  if (appId) return { kind: "open", appId };
  // A loose verb with a non-app name is an ordinary sentence
  // («برو به خونه») — chat, never an error and never a wrong open.
  if (extracted.loose) return null;
  // Unknown app — but only for a short name. Longer text is a chat
  // message that happens to start with "open", not a command.
  // Show the name without its qualifiers («آخرین فو» reads as «فو»).
  const display = plainName(extracted.name);
  if (display.split(/\s+/).length <= 2) return { kind: "unknown", name: display };
  return null;
}

/**
 * Confidence honesty (9 Dec 2026 — receipts+undo spec §5).
 *
 * The matcher has three rule-based levels, no probabilities:
 *  - exact: a known name/alias (or the bare name) — act;
 *  - fuzzy: exactly one app is closest within the typo limit —
 *    act, as before («جمیل» opens Gmail);
 *  - ambiguous: two apps are close (equal edit distance, or
 *    within one edit of each other), or the name sits just
 *    outside the typo limit of one app — ASK, never guess.
 *    Siri guesses instead of admitting ignorance; EchoMind asks
 *    one short question («واتساپ رو باز کنم یا تلگرام رو؟»).
 *
 * matchOpenAppCommand is the detailed matcher the dispatch uses.
 * parseOpenAppCommand above keeps its pre-slice behaviour
 * exactly (an ambiguous typo there still reads as "unknown"),
 * so nothing that relied on it changes silently.
 */
export type OpenAppMatch =
  | { kind: "open"; appId: OpenAppId; confidence: "exact" | "fuzzy" }
  | { kind: "clarify"; candidates: OpenAppId[] }
  | { kind: "unknown"; name: string };

type FuzzyCandidate = {
  appId: OpenAppId;
  distance: number;
  /** The typo limit of the name that produced this distance. */
  limit: number;
};

/** Every app within one edit beyond its typo limit, best first.
    The +1 band is what turns "just missed" into a clarifying
    question instead of a shrug. */
function fuzzyCandidates(candidate: string): FuzzyCandidate[] {
  if (candidate.length < 3) return [];
  const bestByApp = new Map<OpenAppId, FuzzyCandidate>();
  for (const entry of LOOKUP_NAMES) {
    for (const known of entry.names) {
      const limit = known.length >= 7 ? 2 : 1;
      const distance = editDistance(candidate, known);
      if (distance > limit + 1) continue;
      const current = bestByApp.get(entry.appId);
      if (!current || distance < current.distance) {
        bestByApp.set(entry.appId, { appId: entry.appId, distance, limit });
      }
    }
  }
  return [...bestByApp.values()].sort((a, b) => a.distance - b.distance);
}

export function matchOpenAppCommand(text: string): OpenAppMatch | null {
  const normalized = stripPleasantries(normalize(text));
  if (!normalized) return null;
  const extracted = extractName(normalized);
  if (extracted === null) {
    // Bare name: exact only, as before — a bare typo is a chat
    // word («کروم چیه؟» must stay chat, clarify included).
    const bare = bareNameLookup(normalized);
    return bare ? { kind: "open", appId: bare, confidence: "exact" } : null;
  }
  const exact = exactLookup(extracted.name);
  if (exact) return { kind: "open", appId: exact, confidence: "exact" };
  const cleaned = extracted.name.replace(/^اپ\s+/, "").trim();
  // Bank substring rule — a deliberate rule match, not a guess.
  if (/\bbank\b/.test(cleaned) || cleaned.includes("بانک"))
    return { kind: "open", appId: "bank", confidence: "exact" };
  const candidates = fuzzyCandidates(plainName(cleaned));
  const within = candidates.filter((c) => c.distance <= c.limit);
  if (within.length > 0) {
    const best = within[0].distance;
    const close = within.filter((c) => c.distance <= best + 1);
    if (close.length >= 2)
      return {
        kind: "clarify",
        candidates: close.slice(0, 2).map((c) => c.appId),
      };
    return { kind: "open", appId: within[0].appId, confidence: "fuzzy" };
  }
  if (candidates.length > 0) {
    // Just outside the typo limit: one short question
    // («منظورت کرومه؟») instead of a wrong open or a shrug.
    // A loose verb reaches here only with a real candidate, so
    // «برو به خونه» still falls through to chat below.
    return {
      kind: "clarify",
      candidates: candidates.slice(0, 2).map((c) => c.appId),
    };
  }
  if (extracted.loose) return null;
  const display = plainName(extracted.name);
  if (display.split(/\s+/).length <= 2)
    return { kind: "unknown", name: display };
  return null;
}

/**
 * The user's answer to a clarifying question, interpreted in the
 * same turn (spec §5): a candidate name, an ordinal («اولی» /
 * "the first one"), or a yes for a single candidate. Returns
 * the chosen app, "unclear" for an answer-shaped reply that
 * resolves nothing (the caller answers «نفهمیدم کدوم رو می‌گی»
 * and acts on nothing), or null when the text is not an answer
 * at all — a fresh command or chat, which the caller then
 * processes normally. The pending question lives one turn.
 */
export type ClarifyAnswer = { appId: OpenAppId } | "unclear" | null;

const ORDINALS: Array<{ index: number; words: string[] }> = [
  {
    index: 0,
    words: ["اولی", "اولیش", "اول", "first", "the first one", "first one", "1"],
  },
  {
    index: 1,
    words: ["دومی", "دومیش", "دوم", "second", "the second one", "second one", "2"],
  },
];
const YES_WORDS = new Set(["آره", "اره", "بله", "آری", "yes", "yeah", "yep", "ok", "okay"]);
const DONT_KNOW = new Set([
  "نمی دونم",
  "نمیدونم",
  "نمی دانم",
  "i don't know",
  "i dont know",
  "not sure",
  "dunno",
]);

export function parseClarifyAnswer(
  text: string,
  candidates: OpenAppId[],
): ClarifyAnswer {
  const normalized = stripPleasantries(normalize(text));
  if (!normalized || candidates.length === 0) return null;
  for (const ordinal of ORDINALS) {
    if (ordinal.words.includes(normalized)) {
      const appId = candidates[ordinal.index];
      return appId ? { appId } : "unclear";
    }
  }
  if (YES_WORDS.has(normalized))
    return candidates.length === 1 ? { appId: candidates[0] } : "unclear";
  if (DONT_KNOW.has(normalized) || normalized === "نه" || normalized === "no")
    return "unclear";
  const exact = exactLookup(normalized);
  if (exact) return candidates.includes(exact) ? { appId: exact } : null;
  const fuzzy = fuzzyCandidates(plainName(normalized)).filter((c) =>
    candidates.includes(c.appId),
  );
  if (fuzzy.length > 0) {
    const best = fuzzy[0].distance;
    const close = fuzzy.filter((c) => c.distance <= best + 1);
    if (close.length === 1 && fuzzy[0].distance <= fuzzy[0].limit)
      return { appId: fuzzy[0].appId };
    return "unclear";
  }
  // A fresh open command is not an answer — let dispatch run it.
  if (matchOpenAppCommand(text) !== null) return null;
  // Short and unresolvable reads as an answer that missed;
  // longer text is chat and falls through.
  return normalized.split(/\s+/).length <= 4 ? "unclear" : null;
}

/** The language the open-app reply should speak: the COMMAND's
    language, not the UI toggle's. Mahdi's phone test (7 Dec 2026):
    «کروم رو باز کن» was answered "Opened Chrome." — the receipt
    must answer in the language it was spoken to. Persian script
    anywhere in the command means Persian (a Persian command may
    carry an English app name — «برو به chrome»); Latin letters
    with no Persian script mean English ("open Chrome", bare
    "WhatsApp"). Anything else keeps the UI locale. Same rule as
    the backend guidance reply language, so every EchoMind reply
    follows the user's language the same way. */
export function openAppReplyLocale(
  text: string,
  fallback: "en" | "fa",
): "en" | "fa" {
  if (/[\u0600-\u06FF]/.test(text)) return "fa";
  if (/[A-Za-z]/.test(text)) return "en";
  return fallback;
}

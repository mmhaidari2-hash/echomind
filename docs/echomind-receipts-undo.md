# EchoMind — Receipts + Undo

**Status (10 Dec 2026):** built on PR #12 branch
`doodombeh/echomind-receipts-undo-20261209` @ `24c67684`
(9 files). Local tests: 79/79 (incl. 12 Mahdi-style hard
tests) + open-app regression 260/260. CI pending the GitHub
App Workflows permission; merge pending Mahdi's approval.
Not on `main` yet.

Every deterministic action now leaves proof and, where possible,
a way back. Spec:
`goals/echomind-mobile-assistant/files/echomind-receipts-undo-spec.md`
(benchmark flaw 1: the giants broke the basics with phantom
success confirmations).

**"It says what it did. If it can't, it says so."**

## The contract

Every engine execution returns an `ActionResult`
(`frontend/src/app/lib/actionResult.ts`):

- a past-tense receipt in the command's language, sent only
  after the action actually happened;
- an explicit `undoable` flag — an engine that forgets it
  fails the unit test (`validateEngineContracts`);
- the match confidence: `exact`, `fuzzy`, or `clarified`.

## The action log ("What I did")

`frontend/src/app/lib/actionLog.ts` — every execution is
recorded on the phone only (webview local storage; never
uploaded, no account, no analytics):

- newest 500 records or 30 days, whichever ends first;
- no message bodies — the record shape has no field for them;
- clearing the log clears history only, never actions (the UI
  says so next to the button).

The log surface is one tap from home. Rows show time, receipt
and status (done / undone / didn't work / asked first);
still-live reversible actions carry a tap-to-undo button.

## Undo

Spoken undo is single-layer (`undoWindow.ts`): «برگردون» /
"undo that" always means the last done action, inside a
5-minute window that a new action or dismissing the receipt
card also closes. Tap-to-undo from the log has no window.

- Undo matching runs before every other engine
  (`undoCommand.ts`), whole-message only — «برگردون خونه»
  ("go back home") never triggers it.
- «ولش کن» / "never mind" are weak: they undo only when a
  reversible action is in the window, otherwise they stay
  ordinary chat.
- Last action not reversible but an earlier one still live →
  honest cannot-undo for the last + one specific offer
  («کروم برگردون نداره. آلارم هفت و نیم هنوز هست؛ لغوش کنم؟»).
- A second undo after a successful one answers
  «برگردونده شد؛ دیگه چیزی نیست.» — there is no redo.
- Open-app actions are not reversible; the honest sentence is
  «کروم باز شده؛ برگردون نداره. خودت ببندش.» Engines with
  reversible actions (alarm/timer, next slice) register an
  undo handler; until then the machinery answers honestly,
  which is the correct behaviour.

## Confidence honesty

The open-app matcher (`matchOpenAppCommand`) has three
rule-based levels, no probabilities:

- **exact** — known name/alias or bare name: act;
- **fuzzy** — exactly one app closest within the typo limit:
  act («جمیل» opens Gmail, as before);
- **ambiguous** — two apps close, or a name just outside the
  typo limit: ask one short question («واتساپ رو باز کنم یا
  تلگرام رو؟» / «منظورت کرومه؟») and open nothing.

Answers («اولی», "the first one", «آره» for a single
candidate) resolve in the same turn; an unclear answer gets
«نفهمیدم کدوم رو می‌گی. مثلاً بگو: کروم رو باز کن.» and no
action. The pending question lives one turn. Questions about
an app («کروم چیه؟») stay chat — clarify never fires there.
`parseOpenAppCommand` keeps its pre-slice behaviour exactly
for existing callers/tests.

## Tests

`frontend/scripts/test-receipts-undo.mjs` — contract, log,
undo matcher/window/perform, clarify + answers, exact
FA+EN receipt texts, and Mahdi-style hard tests (wrong
action = zero). Run: `node scripts/test-receipts-undo.mjs`.

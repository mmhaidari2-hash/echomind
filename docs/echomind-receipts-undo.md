# EchoMind — Receipts + Undo

Every deterministic action now leaves proof and, where possible,
a way back. Spec:
`goals/echomind-mobile-assistant/files/echomind-receipts-undo-spec.md`
(benchmark flaw 1: the giants broke the basics with phantom
success confirmations).

**"It says what it did. If it can't, it says so."**

**Status (10 Dec 2026):** built on PR #12 branch
`doodombeh/echomind-receipts-undo-20261209` @ `24c67684`
(9 files). Local tests: 79/79 (incl. 12 Mahdi-style hard
tests) + open-app regression 260/260. CI pending the GitHub
App Workflows permission; merge pending Mahdi's approval.
Not on `main` yet. The filesDir storage migration stacks on
PR #12 (`doodombeh/echomind-log-filesdir-20261210b`) and
merges after it.

**Integration (10 Dec 2026):** PRs #11 (calendar check), #12
(receipts+undo) and #14 (filesDir log) are unified on
`doodombeh/echomind-integration-20261210` so the merge into
main is conflict-free. Dispatch order: undo-offer answer →
clarify answer → undo → Gmail cleanup → calendar check →
open-app → travel → chat. Calendar reads log through this
contract as info-only (`engine: "calendar-check"`,
`cannotUndoReason: "info-only"`): «برگردون» after a calendar
check answers «اون فقط یه جواب بود؛ چیزی برای برگردوندن
نیست.» instead of pretending a read can be taken back.
`frontend/scripts/test-integration.mjs` proves the seams
(13 cases, 12 Mahdi-style hard tests).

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
recorded on the phone only (never uploaded, no account, no
analytics):

- newest 500 records or 30 days, whichever ends first;
- no message bodies — the record shape has no field for them;
- clearing the log clears history only, never actions (the UI
  says so next to the button).

### Storage: durable filesDir (10 Dec 2026)

Receipts that vanish are not receipts, so the log no longer
lives in WebView localStorage (evictable by the OS, gone when
WebView data is cleared). The production store is the native
`EchoMindActionLog` plugin
(`frontend/android/app/src/main/java/com/echomind/assistant/ActionLogPlugin.java`,
registered in `MainActivity`): one JSON file
(`action-log.json`) in the app's private filesDir, which only
uninstalling the app removes. No permission is needed and no
other app can read it.

- **Atomic writes:** content goes to `action-log.json.tmp`,
  is flushed to disk, then renamed over the main file. A
  crash mid-write leaves the previous log intact; a leftover
  temp file is ignored by reads.
- **Corrupt file:** if the main file is not a JSON array, it
  is preserved as `action-log.json.bak` and the log reads
  back empty — the assistant keeps answering, and the corrupt
  bytes survive for diagnosis.
- **JS adapter:** `frontend/src/services/actionLogStorage.ts`
  adapts the async plugin to the log's synchronous storage
  interface with an in-memory cache and a serialized
  write-through queue, so callers and tests are unchanged.
  A native failure never breaks an action; the cache keeps
  serving and the next write retries.
- **One-time migration:** on first run with no native file,
  any records in the old localStorage copy
  (`echomind.actionLog.v1`) are imported (same record filter
  and 500/30-day pruning as the log itself), written to
  filesDir, and the localStorage copy is cleared. The
  migration is idempotent — once the native file exists it
  always wins, a stale localStorage copy is cleared, and
  cleared history can never resurrect. Records appended in
  the first moments before the native load lands are merged
  by id, so an early action cannot clobber history.
- **Web/dev fallback:** in a browser there is no native
  store; the adapter passes through to localStorage. That is
  a development store only — on the phone, filesDir is the
  store.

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

`frontend/scripts/test-log-storage.mjs` — the durable
storage adapter against a fake native bridge implementing
the plugin contract: write/read round-trip, atomic-write
crash (partial temp file ignored), corrupt main file ->
.bak preserved + empty log, localStorage -> filesDir
migration (preserved, cleared, idempotent, no
resurrection), write-before-ready merge, 500/30-day
pruning, web fallback, and hard tests (log survives
restart; «برگردون» still undoes the migrated alarm).
Run: `node scripts/test-log-storage.mjs`.

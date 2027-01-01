# Qa Access (moved verbatim from CLAUDE.md)

## QA debug access (29 Sept 2026; was branch `qa-access-v2`, now on `main`) — read `QA_ACCESS.md`

Claude Code's login `claude@groovy.op` (role `qa`) is defined once, in `main`'s
`USER_DEFS`/`QA_ROLE`; the identity and its write fences are in BOARD.md → "The QA
identity". What this adds, not repeated here: the read-everything decision
(`isQaRead()`), `js/env.js` (the emulator switch, **localhost only**), the snapshot and
probe tools, and the emulator proof (`tests/rules-emulator-qa.js`: a read matrix, a write
matrix and a regression differential over every path parsed from the rules).

* **The one write the test login has (1 Jan 2027): employee details.** It may update the detail fields of an
  existing `employees/{id}` record (name, designation, department, salary, join date, phone, address, notes,
  K40 id, shift times, date of birth, reports-to, office and the grade fields), never create or delete one,
  never its own record, never pay type, bank, CNIC, status or the owner-only keys. Every such write carries
  `qaEditLog`, a new 10 to 40 character id, and creates the `activity/<that id>` row (written as `claude`) in the
  same batch or transaction; `firestore.rules` (`qaEmpEdit()`, and the `activity` create) refuse it otherwise.
  The old app's write guard passes it only inside the employee edit save's own transaction (`js/shared.js`,
  opt-in per transaction, the root list `_QA_WRITE_OK_ROOTS` is unchanged), and the HRM portal's read-only
  adapter passes only that one shape (`hrm-portal/src/data/readOnly.ts`). Everything else stays look-only.
  Proof: `tests/rules-emulator-qa-employee-edit.js`, `tests/qa-access.test.js`,
  `hrm-portal/tests/qa.readonly.test.ts`. Older dated records below describe the state before this exception.
* **Never add a second `signedIn()` gate or a `request.auth != null` rule** — a test fails
  (`tests/qa-read-guard.test.js`). Every new `allow read` starts `isQaRead() ||` — except
  the Master Accounts family `ma_*` (next bullet); every new
  personal-data collection is therefore readable by QA — that is the decision, so decide
  whether the collection should exist, not whether QA may read it.
* **The exception: Master Accounts (`ma_*`, 15 collections) is owner-only by design** —
  afnan and ammar, "just for me and Ammar" — and QA is REFUSED there. Its read rules stay
  `isMasterAccounts()` alone; `tests/qa-read-guard.test.js` exempts them by name and holds
  that the exemption stays shut, `tests/rules-emulator-qa.js` part 1b proves the refusal, and
  `tools/qa-snapshot-lib.js` keeps them out of the default snapshot (`8573391`). **Held
  live only by a one-off:** `tools/qa-probe.js` still has no `ma_` line, but a REST list of all
  15 as the QA account on 29 Sept 2026 answered 403 for each (ambiguous between "block not
  published" and "block published, QA refused" — "Master Accounts" → "On `main` since").
  `QA_ACCESS.md` said QA reads owner-only collections; corrected 29 Sept 2026 (same change, second
  commit). See "Master Accounts" → "The gate".
* **A read no longer proves the QA rules are live** (it reads `pos` either way); the e2e
  harness's gate updates a nonexistent document instead.
* **Not verified from a session:** what the Console has published, as TEXT (behaviour
  is a different thing — see the 29 Sept 2026 blocks below), and the emulator switch
  inside a signed-in browser (`?env=emulator`, localhost only — the live e2e below did not use
  it). ~~whether the Auth account exists~~ — **SUPERSEDED 29 Sept
  2026: it exists and can sign in (blocks below).** ~~(gstatic is blocked)~~ — **SUPERSEDED
  29 Sept 2026:** that premise is false, and a headless QA session has signed in and rendered the
  Board page (the e2e block below, "Sandbox limits"). (`QA_ACCESS.md` §1 called the account's
  existence "Unknown"; corrected 29 Sept 2026, same change, second commit.) **Branch state,
  verified this run:** no remote branch named `qa-access*` exists (`git branch -r` and `git
  ls-remote --heads` find none) and `dc98484`, `b680d0b`, `b1872f4` and `08b530a` are ancestors of
  `origin/main`.
* **VERIFIED FROM A SESSION, 29 Sept 2026 — the live QA account, one run of
  `tools/qa-probe.js --live --sandbox-writes`.** Source: that tool's own output (exit 0,
  "All as designed."), relayed by the session that ran it to the agent that wrote this entry,
  which did not re-run it (a re-run creates and deletes documents in the live project). The
  "Firestore rules — published" section also mentions a live probe, reported there; whether
  that is this same run is not known.
  * **Environment:** `GROOVY_QA_URL`, `GROOVY_QA_EMAIL` and `GROOVY_QA_PASSWORD` are set in the
    session environment (verified: a set/not-set check on 29 Sept; values never printed and
    never written here).
  * **The working command** is `QA_PASSWORD="$GROOVY_QA_PASSWORD" NODE_USE_ENV_PROXY=1 node
    tools/qa-probe.js --live --sandbox-writes`. Verified by reading `tools/qa-probe.js`: with
    `--live` it reads only `QA_PASSWORD` from the environment (`QA_PROJECT` and
    `FIRESTORE_EMULATOR_HOST` matter only to `--emulator`; it reads none of `GROOVY_QA_PASSWORD`,
    `GROOVY_QA_EMAIL`, `GROOVY_QA_URL`), the email is hardcoded as `claude@groovy.op`, and it
    calls Node's built-in `fetch`, hence `NODE_USE_ENV_PROXY=1` per the README. A run of the
    probe without that variable was not tried; a plain `fetch` to the roots of
    `identitytoolkit.googleapis.com` and `firestore.googleapis.com` reached them (see "Sandbox
    limits").
  * **Sign-in:** it signed in as the QA account, so the Auth account exists and is enabled
    (verified by the sign-in itself), and the signed-in uid matched the uid pinned in the repo's
    `isQa()` (the probe exits 1 on a mismatch). The uid is deliberately not written here.
  * **27 writes refused:** every one of the probe's 27 create attempts against real collections
    got HTTP 403 — including the three `hrm_notifications` creates, which `tools/qa-probe.js` lines
    97–98 (read) define as `{forUser:'afnan',title:'probe'}`, `{forRole:'owner',title:'probe'}`
    and `{forUser:'claude',forRole:'owner',title:'probe'}` — the last is the row `qaOwnNotice()`
    exists to refuse (its own bell plus a whole role's); **the probe never sends the ALLOWED
    shape**, `{forUser:'claude'}` with no `forRole`, so "QA can write its own bell row" is not
    exercised by it; `user_profiles` with a foreign uid; `board_items`;
    `board_lists`; `mood_boards`; `payslips`; `employees`; `acct_entries`; `wh_sales`.
  * **35 reads open:** all 35 top-level collection lists in the probe's list returned HTTP 200,
    including `employees`, `payslips`, `acct_entries`, `wh_sales`, `acct_vendors`,
    `payroll_runs`, `mood_boards`, `board_lists`, `board_items`. `integration_secrets`,
    `passkeys` and `passkey_challenges` returned 403.
  * **The sandbox step:** a QA-only board list, one item assigned only to itself and a comment
    were created (200 each); the same list and item with a second person added were refused (403);
    the item and the list were then deleted. A read-only before/after listing of QA-owned
    documents (`board_lists`, `board_items` and `mood_boards` owned by QA, QA's
    `hrm_notifications`, QA's `user_profiles` row) showed no difference.
  * **What this shows about the live Console — behaviour only.** For those requests, the live
    project behaves as the repo's QA rules describe: role-gated reads open to QA, writes
    fenced. It does NOT show the Console's rules text, and it does not show that the published
    file equals the repo file.
  * **Limits of the probe** (verified: a read of `tools/qa-probe.js`): reads are top-level
    `?pageSize=1` lists only, so subcollections (`mood_boards/*/comments`,
    `board_items/*/comments`, …) are not read, and a 200 means the list was allowed, not that the
    collection holds data. Refusals are tested for CREATES of fresh documents only — never for
    an update or a delete of an existing document.
  * **Hypothesis, unverified:** the probe's sandbox step creates a comment under
    `board_items/<id>/comments` and then deletes only the item and the list. Read from the
    source (lines 139–145): the comment's id is generated inline and not kept, and no delete is
    issued for it, although the file's header says everything is "deleted straight after".
    Firestore does not delete a subcollection with its parent document, so one test comment
    (body "probe") probably survives under the deleted item. The session that ran the probe
    tried to list it as the QA account and was refused (403), so it could not be looked for
    from a session; only someone with Console or Admin access can confirm it.
* **VERIFIED FROM A SESSION, 29 Sept 2026 (later) — the Board e2e run LIVE as the QA account:
  6 of 7 checks; the 7th is a permission refusal, reproduced in the emulator.** Source: `tests/e2e/board.e2e.js` against
  `https://groovyoperations.netlify.app` (serving `v259`) at checkout `a436e8b`, 16:21:05 →
  16:21:30 UTC, read from the run's own `docs/board-screens/a436e8b/report.md` and `report.json`
  (both gitignored — `.gitignore` line 26 — so they exist only in that checkout) and its stdout
  (exit 1). Output goes to `docs/board-screens/<checkout>/`.
  * **Passed (6):** signed in with the `qa` role · signed in WITHOUT Remember me (no kept session,
    no saved password) · the rules refused it a write to `pos` (`permission-denied` — the run's own
    check that `isQa()` is deployed) · the same for `bug_reports` · the sandbox is a private QA
    list it runs alone · the composer takes the caret. The containment gate held. **0 page
    errors, 0 console errors.** No screenshots: it aborted before its screen matrix
    (`screens: []`).
  * **Failed (1), "the run completed":** *"timed out waiting for the new item — the app said:
    Refused — this item may be locked, or firestore.rules is not deployed yet. — the composer
    still holds: e2e a436e8b …"*. The run created a QA-owned `QA Sandbox` `board_lists` document
    (its id is in the report; not written here — the report records the creation and nothing about
    removal) and no `board_items` document (the item write was the refused step).
  * **The cause, reproduced in the local Firestore emulator** (a `demo-` project; it cannot reach
    live) by the earlier agent and re-run in this session from its scratch script
    (`qa-batch-repro.js`, scratchpad, not in the repo) against the repo's `firestore.rules`. The app
    creates an item with ONE `writeBatch`: `board_items/{id}` plus `board_items/{id}/activity/{a}`
    (`js/theboard.js` `tbCreateFromQuick`, lines 1782–1786, read). The activity `create` rule
    (`firestore.rules` L1131–1132, read: `… && ( !isQa() || tbOwnsItem(id) )`) judges ownership with
    `tbOwnsItem`, which reads the parent through `exists()`/`get()` — the state BEFORE the batch, in
    which the item does not exist yet — so for QA the batch is refused. Emulator results: QA item +
    activity in one batch → PERMISSION_DENIED (the emulator log names L1131 among its errors); QA
    item alone → allowed; QA activity row as a separate write afterwards → allowed; the same batch
    by a simulated ordinary user (`saim`) → allowed; QA writing activity on a real person's
    item, and QA batching a QA-flagged item into a real list → still refused (the fences intact).
  * **An untested-in-the-repo candidate fix, NOT applied:** judge ownership on the state after the
    batch — a `tbOwnsItemAfter()` built on `existsAfter()`/`getAfter()`, used by the activity and
    comments `create` rules only. On an in-memory copy of the rules, in the same emulator run, it
    turned the batch from refused to allowed and left the two fence checks refused (the run
    reported 11 passed, 1 failed — the 1 being the batch against the unchanged repo rules). It is
    not in the repo, has not been through `tests/rules-emulator-board.js` or
    `tests/rules-emulator-qa.js`, and would need a republish.
  * **Hypothesis, unverified: the live Console's `board_items` rules equal the repo's.** The
    app's message is shown for ANY permission error (`js/theboard.js` 1503–1505, read), so it does
    not say which rule refused. The probe's sandbox step (reported, above) created an item and then
    a comment as SEPARATE writes and got 200 for both — consistent with the emulator result and not
    evidence against a matching Console; a mismatch is not excluded.
  * **What is therefore FALSE on live today: "the QA account can create a Board item through the
    app."** Verified by the e2e failure above (the composer's one-batch path). A direct REST create
    of an item by QA is not affected (the probe's sandbox step, reported), so the limit is on the
    app's write path, not on the account's fence. Until the rule is fixed and republished, the
    harness's live run stops at its creation step and produces no screenshots.
  * **Environment prerequisite:** the proxy CA in Chrome's NSS store — reported by that run, not
    re-run; see "Sandbox limits".

## Look-only rule for pages (28 Dec 2026): `qaCanLook()`
* Every new page, tab or panel must open for qa through `qaCanLook()` (js/shared.js: true only for the QA session). Never add `'claude'` to a username list.
* Gate the VIEW with `qaCanLook()` and keep the WRITE check on the old list: the page opens, every save is refused by the write guard (`_gvInstallQaWriteGuard`) and by the rules.
* The test fails otherwise: `tests/qa-look-everywhere.test.js` renders every page id as QA. A page closed on purpose goes on its `CLOSED_ON_PURPOSE` list with a reason (today: Master Accounts, owner decision).
* A page that reads a collection QA cannot read needs `isQaRead() ||` on that rule first (`tests/qa-read-guard.test.js`); list it in the PR.

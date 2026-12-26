# Firestore rules PUBLISHING PROTOCOL (both Claude sessions)

Project `groovy-gatepass`. Afnan's session (HRM / operations / QC) and Ammar's session (printing / embellishments / HRM portal) may BOTH publish `firestore.rules`. Because two sessions publish, live and the repo have drifted before, and every publish was a race. Follow this every time. Owner: Afnan.

## The one rule (22 Dec 2026)
EVERY publish of `firestore.rules`, by either session, goes through the GitHub workflow `publish-firestore-rules` as a PATCH request. No `firebase deploy` from a Mac or PC, no Console editor. A publish from a computer is invisible to the other session and to the ledger, and it is what stopped our diet publish at the live md5 guard twice (live went 49f2f7da -> 9c24dd5c -> 6cd1f06b; about 1.5 hours of rebasing each time).
Only exception: GitHub Actions itself is down. Then the owner runs the same tool from Google Cloud Shell (`tools/rules/publish/README.md`, "Fallback") and the session records the row by hand.

## Patches, not snapshots
A request does not carry a finished rules file. It carries an EDIT SET that the workflow applies to whatever is live at the moment of the release:
- `edits`: a list of `{old_text, new_text}`. Each `old_text` must occur EXACTLY ONCE in the live text (crude-stripped: no indentation, no `//` lines). Missing or ambiguous anchor = the run stops with `CONFLICT`, names who published the live text, and changes nothing.
- `transform`: a named, deterministic, behaviour-preserving rewrite. After one is live, a list in live may read `sp('...')`: take anchors from `live/LATEST.rules`, never from an older draft (an old anchor stops with `CONFLICT`). Today: `lists` (the long field-name lists only, 8 or more items, never a list of people: `['a','b',...]` becomes `sp('a,b,...')`, frees about 5 KB compiled; the first thing to use when a rule does not fit) and `diet` (about 12 KB: `tools/rules/tierA.js` + `tierB.js`: `sp()` string lists + the service-scope helpers). The workflow proves it on the spot: the inlining checker (`tools/rules/chk/check.js`) must find 0 mismatches between the text before and after, on every match path and every allow, and the scope lint 0 violations.
So when the other session publishes while your request waits, your request is not dead: it is applied to their text.

## What the approval means (read this before approving)
1. Job `preview` (no key at all) applies the patch to the live text and puts on the run page: live md5, the md5 that WILL be published, node count and delta, added / removed blocks, the equivalence proof, the changed lines.
2. The reviewer (Afnan or Ammar) approves THE PATCH. Job `publish` then fetches live again, applies the same patch, runs every check again and releases.
3. If live moved between the preview and the release and the patch still applies cleanly and every check passes, it IS published, on the newer text. The published md5 is then not the previewed one; the summary and the ledger row say "live moved after the preview". The approval is of the patch, not of one md5.
4. A request that must not move sets `pin_result_md5`: the release stops (`PIN_MISMATCH`) unless the result is byte-identical to the pinned md5. Use it for tightening / removal steps.
5. A request dies at `expires_at` (default: 120 minutes after its preview). An approval after that publishes nothing (`EXPIRED`).
6. A snapshot (a finished file: `candidate_ref` + `candidate_path` + `expected_live_md5`) is only for a rollback. It cannot be moved onto a new live text and stops with `LIVE_MD5_MISMATCH` when live changed.

## How a session asks (one command, then one push)
    node tools/rules/publish/propose.js <yyyymmdd>-<hhmm>utc-<who>-<word> --who "<Afnan's|Ammar's> Claude" --session <afnan|ammar> \
         --what "<one line>" [--edits edits.json] [--transform diet] [--pin]
It previews on the latest known live text, prints what the reviewer will see and writes `rules-publish-requests/<id>.json`. Put ONLY that file on `main` and push: the run starts by itself. Tell the reviewer the id, the "will publish" md5 and the one-line change. Fields, results and stop codes: `tools/rules/publish/README.md`.

## Checks the workflow runs (twice: at the preview and again at the release)
a. Fetch the LIVE ruleset; its text is the base (never `main`'s or a branch's `firestore.rules`). A rollback copy `ROLLBACK-live-<date>-<hhmm>utc-<md5 first 8>.rules` is saved on branch `rules-live-log` on every run.
b. Anchors exactly once (edits); equivalence proof and scope lint (transform).
c. Deploy text = its own crude strip (`grep -v '^\s*//' f | sed 's/^[ \t]*//' | grep -v '^$'`); `rules_version`, balanced braces, no open catch-all.
d. Block check: every `match` block of live must be in the result. A removal on purpose is named in `allow_removed_blocks` and lands in the ledger row.
e. Size: the COMPILED size, calculated before anyone is asked to approve (`tools/rules/csize.js`, no key, no Google call). Over the cap = `SIZE_CAP` at the PREVIEW; less than 1,000 B left = a `NEAR THE CAP` warning on the run page. The calculated and the real limits:
   - Cap: the compiled rules must be SMALLER than 256,000 B. Live 756be312 (26 Dec 2026, 12:52 UTC) is 252,075 B: 3,925 B are free (calculated). The transform `lists` is in it already; the next step for more room is `diet`.
   - The calculation gives exactly Google's figure on all three refusals whose text we have: 272,411 B (19 Dec, 19,963 nodes), 256,960 B (21 Dec, 19,007 nodes), 257,904 B (26 Dec, 19,389 nodes, md5 d99c2a8a). Every text Google accepted calculates under the cap. Verified: `publish/test/size.unit.test.js`. It is still a model of Google's compiler: Google's own check at the release is the judge, it is atomic and leaves live untouched.
   - AST nodes (`tools/rules/ast.js`) are only the second guard, default ceiling 19,300 (was 19,500, too generous: 19,389 was refused, and so was 19,007 with long names in it; 19,224 is live). Names, paths and list items count too, so nodes alone never prove that a text fits.
   - Recalibrate after any refusal with a figure: add the text to `size.unit.test.js`; `tools/rules/CompiledSize.java` measures with Google's own compiler from the emulator jar.
f. Compile test by Google, then release, then re-fetch: live md5 must equal the released md5 (`VERIFY_FAILED` = say so at once).
g. Soft lock: a fresh `PUBLISHING:` line of the OTHER session in `NOTES.md` on `main` stops the run (`LOCKED`) unless the request sets `override_lock` to the reason.
Still the session's job before asking: the emulator suites (`tests/rules-emulator-*.js`) on the text the preview shows, for any edit that changes behaviour.

## Soft lock (only for multi-step work)
A single patch needs no lock: the workflow re-applies it. Take the lock when you need live to hold still across several requests (additive now, tightening later): add `PUBLISHING: <who> since <UTC time>, base md5 <md5>` to the lock section of `NOTES.md`, push, remove it when done. `<who>` must contain Afnan or Ammar. Stale after 2 hours.

## Order
1. Additive rules BEFORE the code that needs them.
2. Tightening or removal AFTER the code is live and caches have refreshed (sw.js `CACHE_VERSION` bumped). Pin these.

## After publish (the workflow does 1 and 2)
1. Re-fetch and verify: done by the run.
2. Ledger row: written by the run to `LEDGER.md` on branch `rules-live-log`. That file IS the live ledger from 22 Dec 2026 on; nothing is copied by hand.
3. Repo file: when your change must be in the repo's `firestore.rules` (tests read it), set it to a short `//` header + `live/LATEST.rules` of `rules-live-log`; the crude strip of the repo file must equal the published md5. Update the md5 allow-list in `tests/ph-mod-classic.test.js`. Push.
4. Tell the owner the release time (UTC) and what changed. Tell the other session through `NOTES.md`.

## Never
1. Publish from a computer's CLI or from the Console editor.
2. Send a snapshot for a normal change.
3. Approve a run without reading its preview.
4. Take the other session's fresh lock away.

## Named databases (`hrm`): same flow, one more key (added 23 Dec 2026, not yet used live)
The HRM data moves to a second Firestore database in the same project (plan: `/Users/ammarshah/groovy-project-files/hrm/second-db/PLAN.md`). Its rules are the file `firestore.hrm.rules`; `firebase.json` lists both databases. The publish flow is unchanged and is chosen by ONE optional request key:
- `"database": "<id>"` in the request file (also `--database <id>` in `propose.js`, and the workflow input `database`). Absent or `(default)` = exactly the behaviour before; nothing else in the flow changes for `firestore.rules`.
- Release name used: `projects/groovy-gatepass/releases/cloud.firestore/database/<id>` (the CLI's name for `firebase deploy --only firestore:<id>`). Hypothesis, unverified against Google: no named database has been released to yet. The first `fetch` request for the new database shows it.
- BASE and LEDGER per database: log branch files `live/<id>/LATEST.rules` + `LATEST.json` and `LEDGER-<id>.md` (the default keeps `live/LATEST.rules` and `LEDGER.md`). **A new ledger section for `hrm` is needed**: it starts empty; the first row is written by the first publish. Rollback copies stay in `live/ROLLBACK-live-*.rules` (md5 in the name tells them apart).
- FIRST release of a database that has no rules yet: live is the EMPTY text (md5 `d41d8cd98f00b204e9800998ecf8427e`). A patch cannot apply to an empty text, so the first publish is a SNAPSHOT of `firestore.hrm.rules` from `main` (`candidate_ref` = the commit, `candidate_path` = `firestore.hrm.rules`, `expected_live_md5` = the empty md5, `expected_candidate_md5` = crude-strip md5, `database` = `<id>`). The tool then CREATES the release (`POST .../releases`) instead of PATCHing it. This is the one place a snapshot of a new file is right: there is nothing to race. Every later change is a patch.
- The protocol rules apply per database: fetch live of THAT database and compare with the last row of ITS ledger; soft lock and approval are shared (one `NOTES.md` lock line, one `rules-publish` Environment).
- Rulesets are project-wide objects, only releases are per database. So the post-release `RACE SUSPECT` check can warn about a ruleset another run created for the other database in the same minutes. Read the name and the run list before worrying.
- The 256,000 B compiled cap is per ruleset, so `hrm` has its own budget. The node ceiling (`RULES_MAX_NODES`) is checked per request on that database's text.
- **Database id: Firestore requires 4 to 63 characters (verified 23 Dec 2026, firebase.google.com/docs/firestore/manage-databases). `hrm` is 3 characters and cannot be created. The tool refuses ids that Firestore would refuse. Pick the id before anything is created (e.g. `hrm-db` or `grvy-hrm`) and change it in `firebase.json`, the client/function handles and the request files.**
- Additive-before-code order, tightening-after, pins: unchanged. Removing the moved HRM blocks from `firestore.rules` later is a pinned tightening request on the DEFAULT database, after the cutover is stable; it needs `allow_removed_blocks` naming each removed path.

## LIVE LEDGER until 22 Dec 2026 (newest last)
Older releases are not in this ledger. Rows below were verified from the 19 and 20 Dec 2026 session notes in `docs/claude/rules-and-credentials.md` and the owner's PC files (sources as relayed; not re-fetched from Firebase when this table was written).

| UTC time | who | live md5 | bytes | what changed | rollback file |
|---|---|---|---|---|---|
| 2026-12-19 09:38:34 | Afnan's Claude | 26d154e6d9d8d7be77268be924bc47ee | 143,169 | M3 `po_qc_entries` block | ROLLBACK-live-0754utc-4319cc50.rules |
| 2026-12-19 11:51:49 | Afnan's Claude | 412df9cb0300e38d946f69bafbca87a4 | 143,636 | HRM: `!isFulfil()` removed from empReadOwn/psReadOwn; srq custom shifts | ROLLBACK-live-hrm-pre-edit-26d154e6.rules |
| 2026-12-19 12:39:42 | Afnan's Claude | 49f2f7da75aecee977c3f710668b76d4 | 141,467 | Denim rules + compaction | ROLLBACK-live-1151utc-412df9cb.rules |
| 2026-12-20 14:43:51 | Ammar (his session) | 9c24dd5c6b95a706da7cd5ac7b405ef3 | 143,733 | leave rules v2 (`hrm_policy_public`, `leave_adjustments`, `hrm_public`), qom/qdn helpers, `signup_requests` write block removed | LIVE-1443utc-20dec-9c24dd5c.rules is the file of THIS version (saved by Afnan's Claude); the before-Ammar rollback is ROLLBACK-live-1239utc-49f2f7da-denim.rules |
| 2026-12-22 09:07:01 | Ammar's Claude (loans thread, from his Mac) | c6498e3458ec468289d26804045460f2 | 142,563 | Mustafa approves and edits loans (approve touches only approval keys, not a request he last edited); optional `outTime` on `attendance_requests` create; SIZE: every single-level document path rewritten as `dp('coll', id)` (expands back to the old text byte for byte), which freed about 600 estimated nodes; accepted first try | ROLLBACK-live-0906utc-9c24dd5c.rules (`~/rules-deploy-22dec/loans-att`) |
| 2026-12-22 09:10 | Ammar's Claude (loans thread, from his Mac) | 6cd1f06b54fec280e486e66db336715d | 142,622 | Mustafa's loan approve/edit refused when the loan's employee is himself (`!empIsMine(get(dp('employees', d.employeeId)).data)`) | ROLLBACK-live-0908utc-c6498e34.rules (same folder) |

Rows after this one are in `LEDGER.md` on branch `rules-live-log` (`git show origin/rules-live-log:LEDGER.md`), written by the workflow.

Rollback files older than 22 Dec 2026 are in `grvy-rules-deploy` on the owner's PC; newer ones are on branch `rules-live-log` (`live/ROLLBACK-live-*.rules`). The rules diet is no longer a stored candidate file: it is the `diet` transform, applied to live by the workflow (`rules-candidates/diet-*.rules` on branch `ccr-04503767-u2ty4l` are stale, never publish them).

## 50% cap override rules: PUBLISHED 23 Dec 2026 10:54 UTC (run 51314220168)
Status: LIVE (live md5 now 841f8879ecb3185d80d688782b6cebe1, after the QC patch too). Still to do: sync the repo `firestore.rules` payslips block (same edit, repo formatting) per step 5 below; not done in this PR (left noted). The steps below are the record of how it was published.
For Afnan's Claude. Source: PR "Draft: rules behind the 50% deduction cap" (branch `claude/cap-rules-candidate-*`). Files: `hrm-portal/rules/cap-override.rules.txt` (what and why), `hrm-portal/rules/cap-override.edits.json` (the patch, ONE edit), `tests/rules-emulator-hrm-cap.js` (emulator suite). Ammar asked for it; Afnan's session publishes (docs/claude/rules-publish-protocol.md, "The one rule").
What it does: `payslips` create/update refuse any change to `deductionDetail.capOverride` unless the writer is an owner (afnan, ammar), and require `{on?:bool, reason:string 1..300 with a visible character}` when `on` is true or absent. Mustafa and Arfat: unchanged except they cannot set or change that one key. Nothing else changes.
Order (additive rules go BEFORE the code): the rule is additive-for-owners and tightening-for-managers on a key NO screen writes yet, so publish it BEFORE the owner override screen ships; merging this PR changes no served file and needs no code.
Steps:
1. `git fetch origin main rules-live-log`; read `git show origin/rules-live-log:live/LATEST.json`: its md5 must equal the last row of the live ledger (`LEDGER.md` on `rules-live-log`, else the table above). Different = someone published: STOP, re-read `live/LATEST.rules`, check the anchor still matches once, re-preview.
2. Take the soft lock in `NOTES.md` only if you will do more than one step (`PUBLISHING: <who> since <UTC>, base md5 <md5>`); a fresh lock by Ammar's session = ask the owner.
3. Ask for the publish (patch request, never `firebase deploy`, never the Console):
       node tools/rules/publish/propose.js <yyyymmdd>-<hhmm>utc-afnan-capoverride --who "Afnan's Claude" --session afnan \
            --what "Payslips: capOverride owners only, reason required" --edits hrm-portal/rules/cap-override.edits.json
   Add `--pin` to stop if live moved. The preview must say: 1 edit at the payslips block, match blocks added 0 / missing 0, about +78 nodes (ceiling 19,500). Put ONLY the one `rules-publish-requests/<id>.json` on `main` and push; the run waits for the owner's approval.
4. Size: compiled size is unknown until a release (see the cap-override.rules.txt footer). If the run stops `SIZE_CAP`, live is untouched: send the same request with `--transform diet` (check with Afnan: it is his diet).
5. After the run: re-fetch live, check the md5 equals the run's "published" md5, add the ledger row (the workflow writes it to `rules-live-log`), copy the new live text into the repo `firestore.rules` payslips block (same edit, in the repo file's formatting) and note it in `NOTES.md`; tell the owner.
6. Verify (a session cannot sign in as a worker or Mustafa): `PATCH=1 EMU_DEPS=<deps> firebase emulators:exec --only firestore --project demo-groovy-ops "node tests/rules-emulator-hrm-cap.js"` (see the suite header; needs Java 21) against the repo copy after step 5 with `RULES_FILE=firestore.rules`.
Revert: `Rollback` in `tools/rules/publish/README.md` with the run's `ROLLBACK-live-*.rules`, or the reversed edit. The database `hrm-db` (`firestore.hrm.rules`) has the same payslips block and needs the same edit when it first goes live.

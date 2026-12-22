# Firestore rules PUBLISHING PROTOCOL (both Claude sessions)

Project `groovy-gatepass`. Afnan's session (HRM / operations / QC) and Ammar's session (printing / embellishments / HRM portal) may BOTH publish `firestore.rules`. Because two sessions publish, live and the repo have drifted before. Follow this every time. Owner: Afnan.

## Who and how
1. Either session may publish. The owner's PC (or any machine with a `firebase login` for the afnanbit2 account) runs the deploy; the session prepares and checks.
2. Publish by CLI only. Never from the Console editor for this file: its error for the size cap is just "unknown error".
3. Deploy file = crude strip of the candidate: `grep -v '^\s*//' firestore.rules | sed 's/^[ \t]*//' | grep -v '^$' > firestore.rules.publish.stripped`.
4. Deploy: `npx -y firebase-tools@latest deploy --only firestore:rules --project groovy-gatepass --debug` (`--debug` prints the compiled-size error).
5. The PC folder `grvy-rules-deploy` holds `fetch-live-rules.js` (fetches the live ruleset through the Firebase Rules API, releases/cloud.firestore -> rulesets) and all rollback files. Those scripts are not in the repo. On that PC Avast re-signs HTTPS: gcloud needs a CA bundle with the Avast root.

## Publishing from GitHub (no PC)
A GitHub Actions workflow (`.github/workflows/publish-firestore-rules.yml`, tool in `tools/rules/publish/`) can fetch live, check a candidate and publish it with no PC involved. It follows the rules below (live md5 must equal the last ledger row, rollback copy saved, block check, crude strip, re-fetch and verify). The Google key exists only as the Environment secret `FIREBASE_RULES_SA_KEY` of the GitHub Environment `rules-publish`.
- Who: Afnan and Ammar Shah have identical access (owner decision). Both are required reviewers on `rules-publish` (either one can approve), both may request publishes, and "Prevent self-review" stays OFF so the requester may approve their own run.
- Request: a session adds ONE new file `rules-publish-requests/<id>.json` on `main` and pushes, or an owner uses "Run workflow" in GitHub. Fields, examples and exit codes: `tools/rules/publish/README.md`.
- Approval: a publish waits for a reviewer. They get a GitHub notification and tap Review deployments, then Approve, in the GitHub mobile app or browser. Reject publishes nothing. Read the run title (mode, who, what) before approving.
- Results: git branch `rules-live-log` (`runs/<id>/result.json`, `live/LATEST.rules`, `live/ROLLBACK-live-*.rules`, `LEDGER.md`); read with plain git. Copy each published row of its `LEDGER.md` into the LIVE LEDGER below.
- One-time owner setup (Google key, Environment, reviewers, secret): docs/claude/rules-publish-setup.md. Until that is done, runs cannot reach Google.

## Before ANY publish (all of a to h)
a. Fetch the LIVE ruleset text (Rules API / `fetch-live-rules.js`). Compute its md5.
b. Compare with the LAST row of the LIVE LEDGER below. If different: STOP. Someone else published. Find out who, take the live text as the new base, add the row they missed. Never publish over it.
c. The base of every candidate is ALWAYS the live text. NEVER `main`'s or any branch's `firestore.rules`.
d. Block check: the list of `match` blocks of the candidate must include every block of live. A missing block silently denies an in-use feature. Exception only if the removal is intended and written in the ledger row.
e. Save a rollback copy of live, named with the UTC time and md5: `ROLLBACK-live-<hhmm>utc-<md5 first 8>.rules`.
f. Size: COMPILED executables must stay under 256,000 B (enforced at release creation). It tracks the AST node count, not the source text and not where helpers sit. Live was about 18,536 nodes at 12:39 UTC on 19 Dec; 19,963 nodes was rejected at 272,411 B. Count the nodes of live and of the candidate and prove headroom, or write "headroom unknown". Every new rule must be paid for. The node counter is NOT in the repo: it lived in a session scratchpad (unverified that it still exists); if you need one, build it and commit it under `tests/`, then fix this line. `tests/rules-size.test.js` only guards comment growth.
g. Equivalence / emulator checks recorded: run the rules emulator suites (`tests/rules-emulator-*.js`) on the exact stripped candidate; for a refactor prove it equals live. Write the results in the ledger row or in NOTES.md.
h. Soft lock: add this line to the LIVE LEDGER / lock section of `NOTES.md`: `PUBLISHING: <who> since <UTC time>, base md5 <md5>`. Commit and push it before publishing if you can reach git. A lock older than 2 hours is stale. If you see a fresh lock by someone else, do not publish: ask the owner. Remove your line when done.

## Order
1. Additive rules BEFORE the code that needs them.
2. Tightening or removal AFTER the code is live and caches have refreshed (sw.js `CACHE_VERSION` bumped).

## After publish
1. Re-fetch live. Its md5 must equal the md5 of what you deployed. If not, say so at once.
2. Append a row to the LIVE LEDGER below (same commit).
3. In the same session update the repo `firestore.rules` (short `//` header + the exact published text). The crude strip of the repo file must equal the published md5. Update the md5 allow-list in `tests/ph-mod-classic.test.js`. Push.
4. Tell the owner the release time (UTC) and what changed. Tell the other session through `NOTES.md`.
5. Remove your PUBLISHING lock line.

## Never
1. Publish from the Console editor for this file.
2. Publish a candidate not derived from the freshest live text.
3. Publish while a fresh lock exists.
4. Skip the rollback file.

## LIVE LEDGER (newest last)
Older releases are not in this ledger. Rows below were verified from the 19 and 20 Dec 2026 session notes in `docs/claude/rules-and-credentials.md` and the owner's PC files (sources as relayed; not re-fetched from Firebase when this table was written).

| UTC time | who | live md5 | bytes | what changed | rollback file |
|---|---|---|---|---|---|
| 2026-12-19 09:38:34 | Afnan's Claude | 26d154e6d9d8d7be77268be924bc47ee | 143,169 | M3 `po_qc_entries` block | ROLLBACK-live-0754utc-4319cc50.rules |
| 2026-12-19 11:51:49 | Afnan's Claude | 412df9cb0300e38d946f69bafbca87a4 | 143,636 | HRM: `!isFulfil()` removed from empReadOwn/psReadOwn; srq custom shifts | ROLLBACK-live-hrm-pre-edit-26d154e6.rules |
| 2026-12-19 12:39:42 | Afnan's Claude | 49f2f7da75aecee977c3f710668b76d4 | 141,467 | Denim rules + compaction | ROLLBACK-live-1151utc-412df9cb.rules |
| 2026-12-20 14:43:51 | Ammar (his session) | 9c24dd5c6b95a706da7cd5ac7b405ef3 | 143,733 | leave rules v2 (`hrm_policy_public`, `leave_adjustments`, `hrm_public`), qom/qdn helpers, `signup_requests` write block removed | LIVE-1443utc-20dec-9c24dd5c.rules is the file of THIS version (saved by Afnan's Claude); the before-Ammar rollback is ROLLBACK-live-1239utc-49f2f7da-denim.rules |
| 2026-12-22 09:07:01 | Ammar's Claude (loans thread, from his Mac) | c6498e3458ec468289d26804045460f2 | 142,563 | Mustafa approves and edits loans (approve touches only approval keys, not a request he last edited); optional `outTime` on `attendance_requests` create; SIZE: every single-level document path rewritten as `dp('coll', id)` (expands back to the old text byte for byte), which freed about 600 estimated nodes; accepted first try | ROLLBACK-live-0906utc-9c24dd5c.rules (`~/rules-deploy-22dec/loans-att`) |
| 2026-12-22 09:10 | Ammar's Claude (loans thread, from his Mac) | 6cd1f06b54fec280e486e66db336715d | 142,622 | Mustafa's loan approve/edit refused when the loan's employee is himself (`!empIsMine(get(dp('employees', d.employeeId)).data)`) | ROLLBACK-live-0908utc-c6498e34.rules (same folder) |
| 2026-12-22 10:36 | Ammar's Claude (loans thread, from his Mac) | f56d9b680382dbce74ea24f47ebe4dc7 | 142,910 | `advance_requests` write is owners + Mustafa only (`isPatternAdmin()`, Arfat refused, still reads); optional `leaveAnnualAfterMonths` (0 to 36) on `hrm_policy_public/leave` | ROLLBACK-live-1036utc-6cd1f06b.rules (`~/rules-deploy-22dec/loans-att`) |

All rollback files are in `grvy-rules-deploy` on the owner's PC. At the time of writing the repo branch `ccr-04503767-u2ty4l` carries a not-deployed diet candidate built on 49f2f7da, which is NOT live and is now stale against the last row: rebuild it on the live text before any use (rule c).

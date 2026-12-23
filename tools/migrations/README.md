# tools/migrations: employee dedupe and private-record split

Runbook for Ammar. You run every production command yourself. Nothing here runs by itself, nothing deletes an employee record
unless a flag says so, and every script is a dry run until you add `--apply --confirm-project=<same project id>`.

Project id used below: `groovy-gatepass` (it is the `projectId` in `index.html`; check it matches what you expect). Replace it
if you rehearse on another project.

## 0. One-time setup (about 10 minutes)

1. Node 18 or newer. In the repo root: `npm install` (installs `firebase-admin`, already listed in `package.json`).
2. Credentials. The scripts read a service account JSON FILE whose path is in `GOOGLE_APPLICATION_CREDENTIALS`. They never read it from a flag and never print it.
   - Create a key in the Firebase Console (Project settings, Service accounts) with the narrowest role that can read and write Firestore. Save it OUTSIDE the repo, for example `~/secrets/groovy-migrate.json`, and `chmod 600` it. `.gitignore` also blocks `*service-account*.json` and `*credentials*.json` inside the repo, as a backstop only.
   - Set it only in the terminal you use: `export GOOGLE_APPLICATION_CREDENTIALS=$HOME/secrets/groovy-migrate.json`. Do not paste the file, its contents or any key into chat, an issue or a commit.
   - When the migration is finished, delete the key in the Console and the file on disk.
3. Output folders `./backups/` and `./migration-reports/` are git-ignored. They hold salary, CNIC and bank data in clear text (backups) or names (reports). Keep them off shared drives. Note `netlify.toml` publishes the repo root: never `git add -f` them.
4. Rehearsal without touching production (optional, recommended once): run the emulator test, `tests/migrations-emulator.js` (instructions in its header). It runs these exact commands against a throwaway local database.

Exit codes: 0 fine, 1 stopped with a message (nothing half-done), 2 `verify` found a mismatch.

## 1. Backup (read only on Firestore, about 1 minute for a few thousand docs: estimate, not measured on live)

```
node tools/migrations/backup.js --project groovy-gatepass                                   # dry run: counts only
node tools/migrations/backup.js --project groovy-gatepass --apply --confirm-project=groovy-gatepass
```
Changes: writes `./backups/groovy-gatepass-<UTC time>/` with one `.jsonl` file per collection (subcollections included) and
`manifest.json` (doc counts and sha256 per file); verifies the files itself. Exports `employees, payslips, payroll_runs,
pay_rates, piece_paid, loans, advance_requests, increment_logs, hrm_policies, staff_directory, user_profiles, user_accounts,
signup_requests, attendance_corrections, leave_requests, employee_exits, overtime_approvals` plus `attendance_excuses,
employee_purchases, hrm_discounts, policy_change_log` and, once they exist, `employees_archive, employee_id_map,
employee_private`. A collection that does not exist is listed as "not present", not an error. All names were checked against
`firestore.rules` match blocks and `js/hrm*.js` (17 Dec 2026). **Not backed up:** the Realtime Database attendance tree (it is not
touched by anything here).
Rollback: none needed (read only). To put data back: step 11.

## 2. Dedupe dry run (reads only, about 1 minute)

```
node tools/migrations/dedupe-employees.js --project groovy-gatepass
```
Writes a report folder `./migration-reports/dedupe-groovy-gatepass-<time>/`: `summary.md` (counts), `mapping.csv`
(`oldId,newId,reason,confidence`), `ambiguous.md` and `ambiguous.csv` (groups that need YOUR decision, with the evidence),
`archive-plan.json`, `writes.log.jsonl` (every write it WOULD make, marked "intended"). Nothing in Firestore changes.
Reports show names, department, designation, status, join date, machine id, username and the LAST 4 digits of CNIC and phone.
They never show salary, bank account, or a full CNIC or phone number.

How it decides (one person = records that share a username, a machine (K40) id, a CNIC (13 digits) or the same normalised name):
- The kept record is the ACTIVE one (the app's own meaning, `status !== 'inactive'`, `js/hrm.js:530`); with no active record, the one with the most linked history documents (payslips, loans, ...), then a machine id, then the most recent update.
- Two or more ACTIVE records for one person are never merged automatically; they go to `ambiguous.md`. Same for two different machine ids or CNICs in one group.
- By default a duplicate is archived only if it shares a username, machine id or CNIC with the kept record ("high"). A name-only match is "medium" and is listed for you instead; `--min-confidence medium` accepts those.
- A phone number shared by records that otherwise share nothing is only reported.

## 3. Review (you, no command)

Open `summary.md`, then `ambiguous.md`. Compare `mapping.csv` against the 39 live people. For each ambiguous group decide which
record is right and fix it in the app (deactivate the wrong one, correct the machine id), then re-run step 2: the report is
recomputed from the live data every time.

## 4. Dedupe apply (about 1 to 2 minutes for ~560 docs)

```
node tools/migrations/dedupe-employees.js --project groovy-gatepass --apply --confirm-project=groovy-gatepass
```
Only after a fresh step 1 backup and a dry run you were happy with. For each duplicate, in one all-or-nothing batch:
1. copies the doc to `employees_archive/{oldId}` with `archivedAt, archivedBy, mergedInto, reason, originalId`;
2. writes `employee_id_map/{oldId}` = `{newId, ...}`;
3. marks the original `archived:true, mergedInto, active:false, status:'inactive'`. The record is NOT deleted.
Re-running does nothing for what is done; a run that stopped half way is finished by running it again. The same report folder is written, with `writes.log.jsonl` showing every write intended and then made.

Optional flags, all OFF unless you pass them:
- `--repoint` rewrites `employeeId` on payslips, loans, advance_requests, leave_requests, piece_paid, increment_logs, employee_purchases and hrm_discounts that point at an archived id (old id kept as `employeeIdWas`). It does NOT touch `attendance_corrections, overtime_approvals, attendance_excuses, employee_exits`: their document id contains the employee id and the rules insist on it, so they are only counted in `summary.md`. Paid payslips are history; rewriting them is your call.
- `--release-username` blanks `username` on archived copies (old value in `usernameWas`).
- `--delete-originals` deletes the original after its archive copy exists. You said archive only; this is here only if you change your mind.

What the app still shows (read from the code): no file under `js/` reads an `archived` field, so the flag alone hides nothing; the duplicates are hidden because `status` is `inactive` (`js/hrm.js:530`). `js/hrm.js:76` still loads every doc, so history screens still find archived copies (wanted). `js/hrm.js:90` picks the signed-in person with `allEmployees.find(x => x.username === session.u)`, which can return an archived copy that kept the same username; the 557 inactive duplicates already create this exposure today. `--release-username` removes it. See the dedupe section of `summary.md`.

Rollback of step 4 (restores the employee docs to their backup state; the extra `employees_archive` and `employee_id_map` docs stay, harmless, delete them in the Console if you want them gone):
```
node tools/migrations/restore.js --project groovy-gatepass --from <backup folder> --collection employees --only-ids-from <report folder>/archive-plan.json                # dry run
node tools/migrations/restore.js --project groovy-gatepass --from <backup folder> --collection employees --only-ids-from <report folder>/archive-plan.json --apply --confirm-project=groovy-gatepass
```
`--only-ids-from` limits it to the docs the dedupe touched, so edits made to other employees since the backup are kept. If you used `--repoint`, also restore `payslips, loans, advance_requests, ...` the same way (that overwrites the whole collection back to the backup moment: later edits to those docs are lost, so do it soon).

## 5. Split: copy (adds docs only, about 1 minute)

```
node tools/migrations/split-employee-private.js copy --project groovy-gatepass                       # dry run
node tools/migrations/split-employee-private.js copy --project groovy-gatepass --apply --confirm-project=groovy-gatepass
```
Creates `employee_private/{id}` with salary, CNIC, bank, loan figures, advance balance, purchasing deduction and the piece
reference income (list and sources in `docs/auth/split-design.md`). Originals stay. Rollback: delete the `employee_private`
docs in the Console (nothing reads them yet).

## 6. Split: verify (read only)

```
node tools/migrations/split-employee-private.js verify --project groovy-gatepass
```
Field by field, every doc, by salted hash; exit code 0 means everything matches, 2 means look at `summary.md` and `details.json`.

## 7. Publish the rules, step 1 (Console, BEFORE the client deploy)

`docs/auth/split-proposed-rules.md`, step 1: adds the `employee_private` block. Afnan reviews and republishes from the repo file
(CLAUDE.md: a change to `firestore.rules` needs a Console republish). Why before the client: the new client writes both records in
one transaction; if the rule is missing those writes are refused and payment, advance and loan writes fail. This is a change from
the order you listed (client deploy, then rules): rules first is the safe order. Tested in the emulator
(`tests/rules-emulator-employee-private.js`). Rollback: republish the previous rules.

## 8. Client deploy (separate reviewed PR, NOT written yet)

The dual-read and dual-write change to `js/hrm.js` and the payroll files, with the exact list in `docs/auth/split-design.md`
section 4. Afnan reviews it (his file). Rollback: redeploy the previous version; reads fall back to `employees`.
After a few normal days: repeat step 6. If dual-write was off for a while, run `copy --refresh --apply ...` first.

## 9. Later, only after Ammar's go: remove the old fields

Preconditions: step 6 reports a full match; the server change in `docs/auth/split-design.md` section 5 (sign-up CNIC matching reads `employee_private`) is deployed; the client in step 8 is live.
```
node tools/migrations/backup.js --project groovy-gatepass --apply --confirm-project=groovy-gatepass         # fresh, same day
node tools/migrations/split-employee-private.js remove-old --project groovy-gatepass                        # dry run: shows what would go
node tools/migrations/split-employee-private.js remove-old --project groovy-gatepass --apply --confirm-project=groovy-gatepass --confirm-remove-old --backup-dir <backup folder>
```
It refuses without all three flags, and without a verified backup of this project made in the last 24 hours that contains both
`employees` and `employee_private`. It removes a doc's fields only if the private doc holds the same values; any other doc is
listed as "blocked" and left alone. Then publish rules step 2 (`split-proposed-rules.md`).

Rollback (step 5 to 9), either one:
```
node tools/migrations/split-employee-private.js rollback --project groovy-gatepass --apply --confirm-project=groovy-gatepass                 # fields back from employee_private
node tools/migrations/split-employee-private.js rollback --project groovy-gatepass --from-backup <backup folder> --apply --confirm-project=groovy-gatepass
```
Restores only fields that are missing on `employees`. `--overwrite-differing` also replaces a different value; `--drop-private` deletes the `employee_private` docs afterwards. Both are off by default.

## 10. Logs and reports

Every run writes `writes.log.jsonl` in its report folder: one line per write, `intended` (planned) and `done` (made), with the document path and the field NAMES, never values. Keep the folders for the record.

## 11. Restore from a backup (any step)

```
node tools/migrations/restore.js --project groovy-gatepass --from <backup folder> [--collection employees,payslips] [--only-missing]   # dry run
node tools/migrations/restore.js --project groovy-gatepass --from <backup folder> --collection employees --apply --confirm-project=groovy-gatepass
```
Checks the sha256 of every file first. Creates missing docs and overwrites docs that differ; it never deletes a doc that is not in the backup. A backup of another project is refused for a real project (it can be rehearsed into a `demo-` project).

## What was and was not verified (17 Dec 2026)

Verified: unit and in-memory tests (`node tests/run.js migrations`), the real command line tools against the Firestore emulator
(`tests/migrations-emulator.js`, 23 checks), the proposed rules in the emulator (`tests/rules-emulator-employee-private.js`, 40 checks).
Not verified: anything against the live project (no credentials were available and none were looked for); run times above are
estimates; the grouping on the real 596 docs (the fixture is invented, built from the SHAPE in the labels file only, so the live
dry run may show ambiguous groups the fixture does not have).

## HRM second database copy (`hrm-second-db.js`)

Copies the 22 existing HRM collections from one database of the project to another (default `(default)` to `hrm`), with a dry run,
an idempotent resumable `--copy`, a per-document SHA-256 `--verify` (prints counts and doc ids only, never values) and `--reverse`
(rollback). It never deletes anything. Exact commands for rehearsal, cutover and reverse: `groovy-project-files/hrm/second-db/RUNBOOK.md`.
`node tools/migrations/hrm-second-db.js --help` lists the options. Tests: `tests/hrm-db-migration.test.js` (fake stores; the Firestore
emulator was not available on the build machine, so the real adapter `lib/hrm-db-store.js` is rehearsed on `restore-drill`).

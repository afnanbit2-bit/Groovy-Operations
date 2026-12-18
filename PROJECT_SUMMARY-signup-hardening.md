Note (merge, 18 Dec 2026): this sign-up hardening file was PROJECT_SUMMARY.md and its decisions file was DECISIONS.md on branch oge1ny; main already held the HRM portal files under those names, so these two were renamed with the suffix -signup-hardening.
# Sign-up hardening: project summary (17 Dec 2026)

Branch `claude/project-thread-oge1ny` (draft PR #117). Figures labelled "reported by agent run, not independently re-run" come from the
earlier agents of this project; the live-test numbers were run by the author of this file in the sandbox. Nothing was run against
live Firebase or Netlify.

## 1. What was built

- Employee self sign-up: public request and activate screens (index.html, js/auth.js), three Netlify functions (`signup-request`,
  `signup-admin`, `signup-activate`) with a pure core and shared server module, 48 hour single-use codes (`HR-dddd-cc`), 5 wrong tries lock a code,
  one account per employee, "send to" is the masked number already on the employee record (the typed number is never used for delivery),
  username written to the employee record only when empty, passkey sign-in adds an `empId` claim.
- Rules: `signup_requests` and `user_accounts` blocks; employees and payslips read lockdown (owner or manager, or the person's own
  record); an unauthenticated probe of every collection; per-role read and write matrix (docs/auth/rules-matrix*.md).
- Migration tools (tools/migrations): backup and restore, employee dedupe (archive, never delete), `employee_private` split
  (copy, verify, remove-old, rollback), with a runbook. Design and proposed rules in docs/auth/split-*.md.
- This task: `tools/signup-test/live-test.js` (one command live test, cleanup, self-test), `tests/signup-live-test.test.js`,
  `tools/signup-test/phone-test.md`, `docs/auth/netlify-setup.md`, this file and DECISIONS-signup-hardening.md. No existing file was edited.

## 2. Done criteria, pass or fail, with evidence

| Criterion | Result | Evidence |
|---|---|---|
| No collection allows an unauthenticated read or write | PASS | Reported by agent run, not independently re-run: 0 of 146 collections on origin/main rules and 0 of 148 on branch rules; RTDB attendance denies signed-out read and write (tests/rules-emulator-unauth.js). |
| Employees and payslips readable only by owner or manager (afnan, ammar, mustafa, arfat) or the person's own record | PASS | Reported by agent run, not independently re-run: rules-emulator-employees 61 pass; writesafety 52; rules-emulator-signup 83; employees-hardening 121. |
| No new test failures | PASS | Reported by agent run, not independently re-run: full node suite 36351 passed, 15 failing-assertion suites identical to the origin/main baseline; hrm 937 pass 2 fail and qa 823 pass 1 fail, same failures on origin/main. This task's own run: the full suite did not finish inside a 580 second limit here (not a result); the suites that match signup, migrations, invariants, auth, passkey and login ran clean: 1671 assertions passed, 0 failed. |
| Migrations do not lose data and are rehearsed | PASS (rehearsal only) | Reported by agent run, not independently re-run: `node tests/run.js migrations` 161 pass; migrations-emulator 23/23; employee-private rules emulator 40/40. Nothing run on live data. |
| Sign-up rules of the plan hold | PASS (code and tests) | Reported by agent run, not independently re-run: 48h code, 5 wrong tries lock, one account per employee, masked on-file `sendTo`, typed number never used, passkey `empId` claim, username only when empty. |
| One-command live test exists and works in the sandbox | PASS | Run here: `tests/signup-live-test.test.js` 36 assertions with emulators (18 stub tier, 17 emulator tier incl. the REAL firestore.rules, plus 1 tier marker), 19 without. The emulator tier includes the 12 access checks, cleanup dry run, refusals, apply, idempotence and bystander safety. |
| Live test run against production | NOT DONE (by design) | Ammar runs it after publishing rules and deploying. |
| Phone and PC test | NOT DONE | Checklist written (tools/signup-test/phone-test.md); needs a person. |
| HR approve screen | FAIL (not built) | Wired to the portal thread; approval is the curl path for now. |
| Sign-up can be switched off before merge | PASS (code and tests) | Env `SIGNUP_ENABLED`, default OFF: `signup-request` and `signup-activate` answer 503, `signup-status` says `{open:false}`, the login hides both links. Tests: signup-flow, signup-ui, signup-live-test. Not run on Netlify. See docs/auth/netlify-setup.md section 6. |

## 3. Decisions and assumptions

See DECISIONS-signup-hardening.md. Main ones: sign-up stays off by default only because the PR is an unmerged draft; the live test uses a REAL employee that
Ammar chooses (he declined a fake test employee); approval is by `signup-admin` with his owner token; lockdown is client first then rules;
the split is rules first then client; the two are separate rule publishes.

## 4. What Ammar must run manually, in order

Replace `groovy-gatepass` only if you rehearse elsewhere. Run each from the repo root. Never paste a key, token or code into chat.
Setup once: `npm install`, then a service account file OUTSIDE the repo with `export GOOGLE_APPLICATION_CREDENTIALS=$HOME/secrets/groovy-migrate.json`
(details: tools/migrations/README.md section 0). Delete the key and file when finished.

1. Backup (read only on Firestore).
   `node tools/migrations/backup.js --project groovy-gatepass` (dry run), then add `--apply --confirm-project=groovy-gatepass`.
   Changes: writes `./backups/...` (git-ignored; holds salary, CNIC and bank in clear text, keep it off shared drives). Rollback: none needed.
2. Dedupe dry run. `node tools/migrations/dedupe-employees.js --project groovy-gatepass`. Changes: writes `./migration-reports/...` only.
3. Review the ambiguous list: open `summary.md` and `ambiguous.md` in the report folder; fix wrong records in the app (deactivate the wrong one, correct a machine id); rerun step 2 until you are happy. No command changes data here.
4. Dedupe apply, after a fresh step 1 backup the same day.
   `node tools/migrations/dedupe-employees.js --project groovy-gatepass --apply --confirm-project=groovy-gatepass`
   Changes: for each duplicate, copies it to `employees_archive`, writes `employee_id_map`, marks the original archived and inactive (never deleted). Consider `--release-username` (blanks the username on archived copies, so the app cannot pick a stale copy for the signed-in person).
   Rollback: `restore.js --collection employees --only-ids-from <report>/archive-plan.json` (dry run, then `--apply --confirm-project=...`).
5. Netlify `FIREBASE_SERVICE_ACCOUNT` (and optional `SIGNUP_CODE_PEPPER`): follow docs/auth/netlify-setup.md. Check first whether it is already set (other functions use it). Production scope only. Changes: a Netlify environment variable. Rollback: remove it (but not if other functions already relied on it).
6. Deploy the client, THEN publish the rules. Combined order and why:
   - Lockdown (this branch): client FIRST, rules SECOND. The new client reads only the person's own record for non-owner, non-manager accounts; the lockdown rules refuse whole-collection reads of employees and payslips for those accounts. Rules first would break every existing worker and viewer account until the client arrives. The new client on the old rules works.
   - Merging the PR deploys the client and the sign-up functions together (Netlify deploys on every push to `main`). MERGING DOES NOT TURN SIGN-UP ON: it is OFF until the Netlify variable `SIGNUP_ENABLED` is set to `1` and the site redeployed (step 9). While off, the two login links are hidden and the public functions answer 503. Read the Netlify deploy list yourself and confirm `CACHE_VERSION` in the deployed `/sw.js` (v441 on this branch; the merge will bump it past origin/main).
   - Then run the 403 check from docs/auth/netlify-setup.md section 4.
   - Then publish `firestore.rules`: paste the COMPLETE current file from the repo (read it fresh), save the Console's current rules text to a file first (that is your rollback), compare the two for unrelated pending changes, publish. Rollback: republish the saved text.
   - Later, the `employee_private` split (Phase B) is the reverse: rules for `employee_private` FIRST (`docs/auth/split-proposed-rules.md` step 1, a separate publish), THEN the client change (not written yet, a separate reviewed PR for js/hrm.js, which is Afnan's). Reason: the new client writes both records in one transaction and the refusal of a missing rule would fail payments, advances and loans. Step 2 rules (after remove-old) is a third, separate publish.
   - Split data steps (can run any time after step 4, before the Phase B client): `node tools/migrations/split-employee-private.js copy --project groovy-gatepass` (dry run, then `--apply --confirm-project=groovy-gatepass`), then `... verify --project groovy-gatepass`. Adds `employee_private` docs only; originals stay. Rollback: delete those docs in the Console.
7. Live test, after steps 5 and 6 are both done:
   Get your owner token from the browser console (`await auth.currentUser.getIdToken()`) and load it without echo: `read -rs OWNER_ID_TOKEN && export OWNER_ID_TOKEN` (paste, Enter). Then
   `node tools/signup-test/live-test.js run --machine-id <id> --cnic-last6 <6 digits> --mobile <number> --auto-approve`
   (or without `--auto-approve` for the printed curl route and a hidden code prompt). It needs a REAL active employee with a machine id and no login yet (your own record is fine). It creates one test request, one Auth user, one account, writes the test username onto that employee record, then checks what the new account can and cannot read.
   Cleanup, always after: `node tools/signup-test/live-test.js cleanup --project groovy-gatepass` (dry run), then add `--apply --confirm-project=groovy-gatepass`. It removes the Auth user, the account, the request and the reservation, and clears the test username on the employee. Rollback of the test itself is this cleanup.
8. Phone and PC test: tools/signup-test/phone-test.md. Run cleanup after it too.
   The live test needs sign-up ON while it runs: set `SIGNUP_ENABLED=1` and redeploy first (docs/auth/netlify-setup.md section 6); the script prints a clear message on a 503. Switch it off again afterwards if step 8 is not done.
9. Turn sign-up on, as the LAST step: only after the live test (7) and the phone test (8) have passed, set `SIGNUP_ENABLED=1` in Netlify (Production) and redeploy, check `/.netlify/functions/signup-status` shows `{"open":true}`, then tell HR to start approving and tell staff where the links are. To close it again: remove the variable and redeploy.

## 5. Known issues

- Sign-up now has an on or off switch (this fixes the earlier gap): env `SIGNUP_ENABLED`, OFF unless `1` or `true`. Enforced on the server (503 from `signup-request` and `signup-activate`), mirrored on the login screen via the public `signup-status` function. Not yet exercised on Netlify. `signup-admin` ignores the switch on purpose. Two small residues: the deployed login page asks `signup-status` once per load, so a page opened before the switch flipped needs a reload; and if `signup-status` is unreachable the links stay hidden even when sign-up is on.
- HR approve screen not wired (portal thread); approval is the `signup-admin` function.
- `hrm_notifications` is readable and writable by any signed-in account (advance and loan amounts). The fix needs a query change in js/hrm.js.
- 29 collections are open-write to any signed-in account (reported by agent run).
- `employee_private` split Phase B client change not done (js/hrm.js is Afnan's; separate reviewed PR).
- `signup-core.js:155` matches CNIC on `employees.cnic` and will fail after `remove-old` unless it also reads `employee_private`.
- `payslips` and `employee_exits` carry salary copies not covered by the split.
- Backups and `employees_archive` hold CNIC and bank details in clear text; `backups/` is git-ignored because Netlify publishes the repo root.
- Fingerprint login claim propagation (`empId`) is unverified on real devices. `fingerprintAllowed` is written but no code enforces it (searched passkey.js and js/).
- Confetti and the fade have not been seen in a real browser.
- Archiving does not hide duplicates in the app unless `--release-username` is used or the client filters archived records.
- The live test touches a real employee record (it sets and then clears `username`); cleanup is mandatory, and until it runs that person cannot sign up for real.
- The self-test proves the script and the rules in the emulator, not Netlify, real Google endpoints or the real data.

## 6. Next steps

1. Ammar: sections 4 steps 1 to 9.
2. (done on this branch) the sign-up on/off switch. Remaining: confirm `signup-status` on the deployed site before step 9.
3. Wire the HR approve screen (portal thread) to `signup-admin`.
4. Phase B client for `employee_private` (Afnan reviews), then `remove-old` and the `signup-core` change.
5. Close `hrm_notifications`, then the 29 open-write collections, then self-service reset (plan A3).

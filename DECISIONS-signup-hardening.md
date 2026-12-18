Note (merge, 18 Dec 2026): this file was DECISIONS.md on branch oge1ny; renamed because main holds the HRM portal DECISIONS.md.
# Decisions and assumptions (sign-up hardening, 17 Dec 2026)

One line each, with the reason. "Assumption" means not confirmed by Ammar or Afnan.

## Live test and tools
- The live test uses a real, active employee that Ammar chooses (his own record is the default suggestion): matching needs real machine id, CNIC and phone, and he declined a fake test employee (auth-plan section 16).
- Test marker is the request name `ZZ TEST WORKER (delete me)` plus a `zz.test.` username prefix: the only two server-side fields the marker can live in without changing any function.
- Cleanup finds objects by that marker and deletes an Auth user or account only when it is tied to a marker request: a stray `zz.test.*` look-alike or a real user is never touched (tested).
- Cleanup is a dry run by default and needs `--apply --confirm-project=<same id>`: the same guard as tools/migrations.
- Cleanup also clears the `username` that activation wrote onto the employee record, only when it equals the test username: otherwise the real person could not sign up later (one account per employee).
- Approval is by `signup-admin` with the owner's own ID token read from `OWNER_ID_TOKEN`: the HR approve screen is not wired, and the token must never go through chat.
- `--auto-approve` is opt-in; the default prints the curl commands and asks for the code on a hidden prompt: Ammar sees each step and the code never touches shell history.
- The state file lives in the home folder (mode 0600), not the repo: the repo root is published by Netlify and the file holds a throwaway password.
- The test password is random and kept in the state file so a rerun can resume; `SIGNUP_TEST_PASSWORD` overrides it. Assumption: a throwaway password in a private file is acceptable.
- Cleanup removes the password from the state file: the account is gone, so the secret is dead weight.
- The public web API key is read from `index.html` at run time, not copied into the tool: one source of truth (it is a public client key, not a secret).
- Signs in over the Firebase REST API with the Bearer token: it evaluates the real rules exactly as the browser SDK would, without needing the SDK.
- A read that should be denied counts as denied only on HTTP 403: a 404 or 200 is a failure, so a typo in a path cannot pass as "denied".
- "Another employee" is taken from `--other-employee-id`, or found with the owner token; otherwise that check says NOT VERIFIED rather than passing.
- Self-test has two tiers: a no-dependency stub tier that always runs (CI installs nothing) and an emulator tier that runs only when the emulators and firebase-admin are present: so `node tests/run.js` stays green everywhere and the rules are still tested where they can be.
- The stub tier's fake Google endpoints have a fixed policy: it proves the script's logic, not the rules; the emulator tier proves the rules. Stated in the test header.
- The self-test refuses any project id not starting with `demo-` and needs the emulator hosts set: it cannot reach live Firebase.
- Every printed line passes a redactor for the password, code, tokens, CNIC and mobile: a second guard behind not logging them.

## Ordering and process
- Lockdown order is client first, then rules: the lockdown rules refuse whole-collection reads that the old client makes.
- Split Phase B order is rules first, then client: the new client writes both records in one transaction and a missing rule would fail payments.
- The lockdown and the split are separate rule publishes: each is verified and rolled back on its own.
- The Netlify variable is set before the merge and the deploy is read by a human: functions must work the moment the links appear; the deploy list is the human's to read (CLAUDE.md).
- Netlify scope recommendation is Production only: a preview with the key could write to live data from unreviewed code.
- Optional `SIGNUP_CODE_PEPPER` is recommended set before the first code: otherwise rotating the service account silently kills open codes.
- Verify-the-key check is a harmless `signup-admin` call with a fake token (403 means configured, 500 means not): no endpoint reports "configured", and adding one would touch netlify functions, which this task may not edit.
- Assumption: the Netlify and Firebase screen names in netlify-setup.md are from general knowledge and may differ; the doc says so.
- Existing files were not edited (firestore.rules, js/*.js, netlify functions, sw.js, .gitignore): sw.js is not bumped because no served file changed; the `tools/`, `docs/` and `tests/` files are not served by the app.
- The two summary files sit at the repo root as asked; Netlify publishes the repo root, so they can be fetched from the site after a merge (publish directory is the repo root). They hold no secrets or personal data.

## Evidence handling
- Figures from earlier agents are quoted as "reported by agent run, not independently re-run": this file's author did not repeat them.
- Sign-up is OFF by default behind the env switch `SIGNUP_ENABLED` (Ammar's requirement: he flips it himself). Decision: the server is the authority (503 `Sign-up is not open yet.`, same JSON shape as other failures, no enumeration risk) and the public `signup-status` function only tells the login screen what to show. `signup-admin` ignores the switch so HR can work the queue while it is off. Any failure to read the status keeps the links hidden. Turning it on is the LAST runbook step, after the live and phone tests. This replaces the earlier note that merging turned sign-up on.

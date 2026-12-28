# PROJECT_SUMMARY.md (HRM portal: server-side gate, Node 20)

Branch `claude/project-thread-jz73bd`, draft PR #118. Nothing was merged, deployed, published or written to production, and no secret was set.
Every number below comes from a command run in this session; what could not be checked is under "Not verified".

## 1. What was built

- **Node 20, own commit** (`bb4c94c`): `NODE_VERSION = "20"` in `netlify.toml` (CI already pinned 20 in both jobs; README text updated).
- **Edge gate** `netlify/edge-functions/hrm-gate.js` (thin, Deno) on `/hrm`, `/hrm/`, `/hrm/*`; all logic in `netlify/lib/hrm-gate.mjs`.
  Serves only with a valid signed HttpOnly+Secure+SameSite=Lax `hrm_gate` cookie whose role the `HRM_ACCESS` switch allows.
  Page loads are redirected to `/hrm/enter.html`; assets get 403; any error, missing or short `HRM_COOKIE_SECRET` fails closed.
- **`hrm-session` function**: POST with a Firebase ID token verifies it itself (RS256 against Google's x509 set; iss, aud=`groovy-gatepass`
  (read from index.html), exp, iat, auth_time, sub), derives the role (claim, else generated USER_DEFS), and sets the 1-hour cookie only when the
  switch allows the role. DELETE clears it. In-memory rate limits.
- **Switch** `HRM_ACCESS` = `owner` (default) | `managers` | `all`, enforced in the edge function and in `hrm-session` (no cookie issued for a refused role).
- **Portal front end**: bootstrap `public/enter.html`; `src/auth/gate.ts` (status check, token exchange, reload, renew, refusal); "Not available yet" page;
  sign-out clears the cookie; `?devrole` stays localhost-only and never skips the server on a real host. Nav stays display-only (README says so).
- **Generated server table** `netlify/lib/hrm-userdefs.mjs` from `js/auth.js` by the same generator as the portal's table (drift fails a test).
- **Tests**: `tests/hrm-gate.test.js` (168), `tests/netlify-node20.test.js` (52; 129 with `npm ci` done), `tests/deno/hrm-gate-edge.deno.js` (56, by hand),
  Vitest `gate.test.ts` (15 new; 31 total, was 16), wiring suite +9 checks (44).
- Docs: `hrm-portal/README.md` ("Server-side gate"), `docs/claude/architecture.md`, `DECISIONS.md`, this file.

## 2. What is enforced where (plainly)

| Layer | Enforces | Does NOT |
|---|---|---|
| Edge function | which roles may load the portal's files and routes (switch) | protect data; stop someone allowed from reading the bundle |
| `hrm-session` | token validity, role derivation, no cookie for a refused role | rate-limit across instances |
| Portal nav / route filter | what is shown | **nothing**: cosmetic |
| **Firestore rules** (sign-up/rules thread) | **the only fence around data** | not part of this change |

The bundle is not secret and contains no secret. A "gated" portal is not a "safe data" portal. Workers must stay on `owner`/`managers` until the rules lockdown is live.

## 3. Done criteria

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Opening /hrm while signed in lands in the portal without a second login | **NOT VERIFIED on a real deploy.** Logic passes. | Same origin + `getAuth()` was never run with a real account. Flow tested: `gate.test.ts` (no cookie -> token exchange -> reload), `hrm-gate` suite (token and role), Deno run of the real edge file. Needs the preview checklist, step 6. |
| 2 | Back to GRVY Ops fades to white and returns | **PASS (Phase 0 evidence, not re-run this round)** | Vitest exit-fade test passes (31/31); the PR's Phase 0 Chromium run measured the fade. Gate adds a plain Back button on the refusal page. |
| 3 | Main app unchanged and its cache not broken by /hrm | **PASS** | `git diff origin/main --stat -- index.html js css attendance-sync firestore.rules` is empty; `sw.js` is the only root file changed vs main (the Phase 0 guard; this round did not touch it); `node tests/check-cache-version.js origin/main`: "no precached file changed — nothing to bump"; wiring suite 44/44 incl. sw guard. |
| 4 | Builds on Node 20 and tests no worse than main | **PASS** | Portal `npm run build` (typecheck + vite) on Node 20.20.2 ok, `enter.html` in output. Suites: see section 4; same failing set as main on 18 and 20. |
| 5 | A worker sees only the worker menu AND is blocked server-side until the switch | **PASS in tests; NOT VERIFIED live** | Worker menu: shell test (`['home','my-team','my-profile']`). Server: matrix owner\|managers\|all x owner\|manager\|worker\|unapproved\|none, 15 cells in `hrm-gate` and 25 under real Deno (56/56): worker served only under `all`. `hrm-session` issues no cookie to a worker under owner/managers. No real Netlify edge run. |

## 4. Test counts: before and after Node 20

Method: `node tests/run.js <suite>` one suite at a time, 8 in parallel, each Node binary from `npm i node@18` / `node@20` (Node 22 not used).

| Run | Node | Suites | Failing | Sum of "N assertions passed" |
|---|---|---|---|---|
| `origin/main` | 18.20.8 | 263 | 18 | 35232 |
| `origin/main` | 20.20.2 | 263 | 18 (identical set) | 35232 |
| this branch | 20.20.2 | 266 (+hrm-portal-wiring, hrm-gate, netlify-node20) | 18 (identical set to main) | 35496 |

The 18 are the 16 known failures (master-accounts-couriers-screens, monitor, patterns, ph-integration, ph-jobcopy, ph-mod-admin, ph-mod-calendar,
ph-mod-cutting, ph-mod-monitor, ph-mod-queue, ph-mod-reports, piece-profile, profile, qc-dept-retire, shopify-ignore, theboard) plus `master-accounts`
and `master-accounts-couriers`, which only fail because the substring filter also runs `-couriers-screens` (DECISIONS D22). None is mine.
New suites on Node 18: `hrm-gate` needs Node 20 (global `crypto`; the site now runs 20), `netlify-node20` and the wiring suite pass.
Browser smoke suites (`smoke-*.js`) were not run this round.

## 5. Netlify functions under Node 20.20.2

Each file: `node --check`, `require()` load (nothing invoked; deps from the lockfile via `npm ci`), esbuild bundle (`bundle, platform node, target node20, cjs`).
Files that need `firebase-admin` were bundled WITH it included.

| File | check | load | bundle |
|---|---|---|---|
| `netlify/functions/admin-rename-display.js` | ok | ok | ok |
| `netlify/functions/admin-reset-password.js` | ok | ok | ok |
| `netlify/functions/admin-seed-profiles.js` | ok | ok | ok |
| `netlify/functions/board-reminder.js` | ok | ok | ok |
| `netlify/functions/board-seed.js` | ok | ok | ok |
| `netlify/functions/hrm-session.js` | ok | ok | ok |
| `netlify/functions/iclock.js` | ok | ok | ok |
| `netlify/functions/image-search.js` | ok | ok | ok |
| `netlify/functions/instagram-business-discovery.js` | ok | ok | ok |
| `netlify/functions/instagram-token-refresh.js` | ok | ok | ok |
| `netlify/functions/link-preview.js` | ok | ok | ok |
| `netlify/functions/ma-attach.js` | ok | ok | ok |
| `netlify/functions/ma-backup.js` | ok | ok | ok |
| `netlify/functions/ma-rollup-background.js` | ok | ok | ok |
| `netlify/functions/ma-rollup-now-background.js` | ok | ok | ok |
| `netlify/functions/ma-share.js` | ok | ok | ok |
| `netlify/functions/marketing-code-rollup.js` | ok | ok | ok |
| `netlify/functions/marketing-discounts.js` | ok | ok | ok |
| `netlify/functions/passkey.js` | ok | ok | ok |
| `netlify/functions/shopify-catalog-now-background.js` | ok | ok | ok |
| `netlify/functions/postex-payments-background.js` | ok | ok | ok |
| `netlify/functions/postex-reconcile-background.js` | ok | ok | ok |
| `netlify/functions/postex-reconcile-now-background.js` | ok | ok | ok |
| `netlify/functions/postex-status.js` | ok | ok | ok |
| `netlify/functions/postex-sync-background.js` | ok | ok | ok |
| `netlify/functions/shopify-article-rollup-background.js` | ok | ok | ok |
| `netlify/functions/shopify-article-rollup-now-background.js` | ok | ok | ok |
| `netlify/functions/shopify-catalog-sync.js` | ok | ok | ok |
| `netlify/functions/shopify-inventory-snapshot.js` | ok | ok | ok |
| `netlify/functions/shopify-inventory.js` | ok | ok | ok |
| `netlify/functions/shopify-order-backfill.js` | ok | ok | ok |
| `netlify/functions/shopify-order-refresh-background.js` | ok | ok | ok |
| `netlify/functions/shopify-order-refresh-now-background.js` | ok | ok | ok |
| `netlify/functions/shopify-order-sync.js` | ok | ok | ok |
| `netlify/functions/shopify-sync-watchdog-background.js` | ok | ok | ok |
| `netlify/functions/shopify-weekly-close.js` | ok | ok | ok |
| `netlify/lib/hrm-gate.mjs` | ok | ok | ok |
| `netlify/lib/hrm-userdefs.mjs` | ok | ok | ok |
| `netlify/lib/ma-server.js` | ok | ok | ok |
| `netlify/lib/postex-core.js` | ok | ok | ok |
| `netlify/lib/postex-health.js` | ok | ok | ok |
| `netlify/lib/postex-reconcile.js` | ok | ok | ok |
| `netlify/lib/shopify-order-refresh.js` | ok | ok | ok |
| `netlify/lib/shopify-order-status.js` | ok | ok | ok |

41 of 41 pass all three. "Invoke the pure ones" was done through the repo's own suites (which call the pure parts of `postex-*`, `shopify-*`, `link-preview`, `ma-*`,
etc.) and they pass identically on 18 and 20 (section 4); the new `hrm-session` was also bundled and run as a bundle on Node 20 (a bad token answered 401).
Nothing was invoked against the network or Firebase. **A real deploy preview cannot be made from this sandbox.**

## 6. What Ammar must run, in order (nothing here was run by me)

1. **Read and approve** PR #118 (draft). Rollback: close it.
2. **Make a secret** (any machine): `openssl rand -base64 48`. Keep it out of chat.
3. **Set env vars in Netlify** (Site configuration, Environment variables; scopes **Functions and Runtime**; contexts Production **and Deploy Previews**):
   - `HRM_COOKIE_SECRET` = the value above.
   - `HRM_ACCESS` = `owner` (or leave it unset: same thing).
   CLI alternative (syntax unverified here): `netlify env:set HRM_COOKIE_SECRET "<value>"` and `netlify env:set HRM_ACCESS owner`.
   Rollback: delete `HRM_COOKIE_SECRET` (the gate closes for everyone, including owners).
4. **Deploy preview of the PR branch.** Read its real URL from the PR's Netlify status (do not construct it). Check the Netlify build log shows Node 20.
5. **Preview checklist** (replace `$P` by the real preview URL):
   - `curl -sI $P/hrm/` -> 302, `Location: /hrm/enter.html?...`; also `$P/hrm` and `$P/hrm/leave`.
   - `curl -sI $P/hrm/assets/` any hashed file (name from the page source after sign-in) -> 403.
   - `curl -s $P/hrm/_session` -> `{"ok":false}`.
   - `curl -s -X POST $P/.netlify/functions/hrm-session` -> 401 (secret set) or 503 (not set); never 200, never a Set-Cookie.
   - Netlify UI: Edge Functions tab lists `hrm-gate` on `/hrm`, `/hrm/`, `/hrm/*`; if only `/hrm/*` shows, check `curl -sI $P/hrm/` anyway.
   - Existing functions are not 5xx and show no "Cannot find module" in the function log: `$P/.netlify/functions/link-preview` (POST, no token: 401 expected),
     `$P/.netlify/functions/postex-status`, `$P/.netlify/functions/ma-share?t=x` (404/410 expected, not 500), `passkey`; in the Functions tab the
     scheduled ones still show their cron (e.g. `board-reminder`, `ma-backup`, `shopify-order-sync`).
6. **Sign-in checks on the preview, in a normal browser tab** (same tab, not a new one):
   - Sign in to the main app as an **owner**, then open `$P/hrm/`: you pass through `enter.html` for a moment and land in the portal with NO second login. DevTools > Application > Cookies: `hrm_gate`, HttpOnly, Secure, SameSite Lax, Path /hrm.
   - Back to GRVY Ops fades to white and returns to `/`.
   - Sign in as a **manager** and a **worker**: both see "Not available yet" and have no `hrm_gate` cookie; typing `/hrm/payroll` also goes back to it.
   - Sign out from the portal: cookie gone.
7. **Merge** (your decision): `gh pr ready 118` then merge in GitHub. Before merging re-read `CACHE_VERSION` on both sides (branch `v438`; `origin/main` was `v437` at last fetch); if main moved, bump past both. Rollback: revert the merge commit; or revert only `bb4c94c` to go back to Node 18.
8. **Open to managers** (optional): `HRM_ACCESS=managers`, redeploy (env changes need one). Rollback: set back to `owner`.
9. **Open to workers: ONLY after the Firestore rules lockdown from the sign-up thread is live**: `HRM_ACCESS=all`, redeploy. Rollback: `owner`, redeploy. Store, viewer, fulfilment and every other role-scoped login now map to `worker` (own records only; DECISIONS.md D6 superseded 19 Dec 2026, Ammar); QA stays the pinned read-only identity.

## 7. Known issues and limits

- Never run on real Netlify: edge env access (`Netlify.env`), whether `/hrm/*` covers `/hrm/`, the deploy-time bundling of `../lib/hrm-gate.mjs` into the edge function, and the Google certificate fetch from the function are all unverified there. (Deno ran the real edge file locally; esbuild bundled the function; Google's real certs parsed.)
- Env changes need a new deploy; scope must include Runtime for the edge function.
- The cookie is trusted for up to 1 hour after a role change.
- Rate limiting is per function instance and in memory.
- `hrm-session` and the gate treat `store`/`viewer`-type roles as unapproved even under `all` (D6). The one exception is the pinned QA account (section I below).
- Portal data screens do not exist yet; the gate protects an empty shell today. Data safety rests on Firestore rules.
- `tests/hrm-gate.test.js` requires Node 20+. Real-ID-token verification was only exercised with locally generated keys.
- `scripts/serve.mjs` does not emulate the gate.

## 8. Next steps

1. Run section 6. 2. Decide how store/viewer/other scoped roles get portal access (a `role` claim of `worker`, or a mapping). 3. Ask the rules thread to confirm the lockdown before `all`.
4. Issue custom claims (auth plan A1) so USER_DEFS fallback can go. 5. If a hard rate limit is needed, move it to a shared store.

---

# Phase 1 summary

## What is wired
- Data layer (`hrm-portal/src/data/`): typed, registry shim, `ScopedStore`, Firestore and fake adapters, dev fixtures.
- My Profile v2 (`/my-profile`): hero (banner picker, photo, about, ask-me chips), facts, tabs Overview / Requests / Security implemented; edit drawer writes (merge) only to `user_profiles/{uid}`.
- Security tab: change password (Firebase reauth + updatePassword) and a read-only Sign-in devices card.
- `GradeBadge.vue` (locked shield, exact mock SVG/CSS), focal tooltip, chip in profile menu; `gradeFor` ported with parity test.
- My Team (`/my-team`): full-bleed org chart (panzoom + d3-hierarchy), node click opens `/public-profile/:pid` with public fields only.
- Sign-up Requests (`/signup-requests`, `/signup-request/:rid`): list, filters, add form, Approve / Reject / Regenerate dialogs, code dialog, WhatsApp to the number on file, username and role validation.
- Nav: those routes are real; everything else keeps "Not built yet".

## What is stubbed or not wired
- Attendance, Leave, Payslips tabs: "arrives in phase N". Overview stat cards show a dash.
- Requests tab: no submit (no backend or rules).
- Sign-up backend: NOT deployed. Feature flag OFF by default and the screen shows an honest "backend not deployed" state. Only the fake API (localhost `?devsignup=fake`) is exercised. Approval is never client-side.
- Add sign-in device: labelled "coming with sign-up".
- Org chart on real data: empty state until `reportsTo` exists.

## Tests
- Vitest under Node 20: 12 files, 116 tests, all pass (scope enforcement, registry, grade parity, password parity, username, whatsapp, org tree, sign-up API, components/screens). `vue-tsc --noEmit` clean; `npm run build` ok.
- Playwright against the built portal with the fake adapter: 44 combinations (worker/manager/owner, dark/light, 1280/360): no console errors, no failed requests, no horizontal overflow. Screenshots reviewed against the mock.
- Repo: `hrm-portal-wiring` 44/44, `invariants` 806/806, `netlify-node20` 52/52 (esbuild step skipped, as before).

## Next
- Phase 2 onward per plan. Before sign-up goes live: server function owner-checks, `user_accounts` and `signup_requests` rules, republish rules.


# Phase 2 summary

Branch `claude/project-thread-jz73bd`, draft PR #118 (same PR as Phases 0 and 1; no new PR). Nothing here is published, merged or switched on.

## What is wired (works today against the data and rules that exist)

- Leave, approver view (Approvals, All requests, Balances, New request, decision dialog with the 10 to 300 character note and the payslip-guard confirm). Only afnan, ammar, mustafa can decide or enter leave (the rules). Respects `leaveActive`.
- Payslip History: the signed-in person's own payslips, list and detail, one query by employeeId.
- Notifications inbox and the bell's unread dot (only items addressed to the person; Mark read writes `readBy` only).
- Home per role: greeting and clock, KPI cards (dash where the data is not available or not built), important-notice banner, Announcements card, Reports card, Needs your decision, Quickies.

## What is built but behind a flag (OFF in a real build, ON in the localhost simulation)

- Kiosk Requests (list, filters, drawer with timeline and HR actions, new-request modal) and the station screen: `VITE_KIOSK_REQUESTS=live`, new collection `kiosk_requests`, proposed rules in `hrm-portal/rules/kiosk_requests.rules.txt`.
- Announcements (post, edit, pin, expire, repost, read counts, Got it, banner, anniversaries): `VITE_ANNOUNCEMENTS=live`, new collections `announcements` and `announcement_reads`, proposed rules in `hrm-portal/rules/announcements.rules.txt`.
- Worker self-service writes (own leave request, attendance request, advance request): `VITE_SELF_SERVICE=live`. Today's rules refuse all three. No rules were proposed for them (see DECISIONS.md F). Leave self-service also shows "not switched on yet" to a worker because a worker cannot read the policy.

## What is stubbed

- Shift Requests (no collection; shift changes go through the Kiosk). Owner/manager approval, payment and clearing of advances (Phase 6). Attendance request approval only marks the request; the correction is still made in GRVY Ops (Phase 3). Reports tiles open the Reports stub (Phase 3). Birthdays (no birth date stored). Leave Calendar tab (Phase 3). Payslip PDF download (disabled, the PDF is made in GRVY Ops).

## Tests

- Vitest (Node 20): 16 files, 2,413 tests, all pass (Phase 1 baseline: 12 files, 116 tests). 2,216 of the new tests are leave parity checks against the original `js/hrm-leave.js` and `js/hrm-shifts.js`. Others: request state machines, kiosk machine, announcement audience and read tracking, notification addressing, data layer refusing a worker's role/salary/link/other-person/pre-approved writes, the feature gate, and every Phase 2 screen mounted per role with a call log (flag-off screens make no call to the gated collections).
- Firestore emulator (java 21, `demo-portal`): `tests/rules-emulator-hrm-portal.js`, 92 tests pass: principals owner, manager P4, manager P3, manager without the empId claim, worker, another worker, unapproved sign-in, anonymous, QA, for read and write, plus shape, immutability and transitions. A mutation run (loosening the grade check, the delete rule and the read-id rule) failed 6 tests, so the tests do bite. The rules text is spliced into a COPY of the real `firestore.rules`; the real file is untouched.
- Playwright on the built portal (fake adapter, `?devrole=`): 104 screen/role/theme/width combinations (dark and light, 1280 and 360, worker/manager/owner), no console errors, no failed requests, no horizontal overflow. Screenshots reviewed against the mock.
- Typecheck and build under Node 20.20.2 pass. Repo checks `invariants`, `hrm-portal-wiring`, `netlify-node20` pass.

## 6b. What Ammar runs, in order (nothing below was run by me)

1. Review the two proposals: `hrm-portal/rules/kiosk_requests.rules.txt` and `hrm-portal/rules/announcements.rules.txt`. Decide the open questions in DECISIONS.md G (worker-readable leave policy, worker self-service rules). The HR poster question was answered on 18 Dec 2026: Mustafa plus the owners (section Y-5).
2. Re-run the emulator test on your machine (needs Java 21):
   `mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase`
   `cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-portal "node tests/rules-emulator-hrm-portal.js"`
   Expect `92 passed, 0 failed`.
3. In a SEPARATE commit on a branch, paste each proposal inside `match /databases/{database}/documents { ... }` in `firestore.rules`, then re-run the existing rules emulator suites (for example `tests/rules-emulator-hrm-leave.js`, `rules-emulator-hrm-excuse.js`, `rules-emulator-qa.js`) and `node tests/run.js` so nothing else moved. (A change to `firestore.rules` also needs the usual repo checks.)
4. Publish: Firebase Console, Firestore Database, Rules, paste the COMPLETE `firestore.rules` from the repo file (never a local copy), Publish. Rollback: Console, Rules, history, restore the previous version (or delete the two pasted blocks and publish again). The new collections are empty, so there is no data to undo.
5. Turn the screens on: Netlify, Site configuration, Environment variables: add `VITE_KIOSK_REQUESTS=live` and/or `VITE_ANNOUNCEMENTS=live`, then trigger a deploy (these are read at BUILD time). Rollback: remove the variable and redeploy; the screens go back to "needs rules published" and make no calls.
6. Leave `VITE_SELF_SERVICE` unset until the self-service rules (DECISIONS.md F) exist and are emulator tested.
7. Afnan (main app, not done here): `js/profile.js:611` full-replace save; see DECISIONS.md G.

## Risks and unverified

- Every write path was exercised against FakeAdapter and (for the two new collections) the emulator only. Nothing was run against live Firestore, so real query shapes (the worker's `where employeeUsername == login`, `forRole in [...]`) are verified against the rules text and emulator semantics, not against production.
- The `QueryOpts.fresh` check relies on Firestore's `metadata.fromCache`; not exercised against a real offline client.
- Whether the `empId` claim is present for owners and managers is unknown; the kiosk proposal needs it for the manager grade check (an owner does not).
- Visual match was reviewed from screenshots against the mock; pixel parity was not measured.


# Phase 3 summary

Branch `claude/project-thread-jz73bd`, draft PR #118 (same PR as Phases 0 to 2; no new PR). Nothing here is merged, published or switched on. Roster and Shift Assignments are cancelled and not built.

## What is wired (works today against the data and rules that exist)

- Attendance, Daily and Monthly tabs (no scroll bar under the tabs, sync pill with the thresholds of the main app: no heartbeat = never, last sync failed = error, older than 5 minutes = stale), read from the K40 feed in the Realtime Database through a READ-ONLY adapter. Owner and manager see the whole team; a worker sees only their own last 10 days.
- Employee Checkin (the raw punch log: date, person, IN/OUT filters, device "K40", the push key as id).
- Shift Timings: the seven department templates, per-person overrides (read only), people with no shift, a "Rules in force" card. READ works for owner and manager; SAVE is behind a switch (below).
- Overtime: the month's overtime days waiting for approval, the maths of the main app; Approve / Reject behind a switch.
- Reports hub and report view for owner and manager: Attendance summary, Late and early leave, Overtime, Leave balance and the Headcount dashboard, each with range, department / grade / person filters, group by, saved views (this browser), stat cards with change against the earlier period, an in-house SVG chart, a sortable table with totals, Export CSV. Home's Reports card shows three real reports (favourites first).
- Attendance Requests approver view: Approve / Reject (see the flags: the correction is made only when the switch is on).

## What is built but behind a flag (OFF in a real build, ON in the localhost simulation)

- `VITE_SHIFT_SETTINGS_WRITE=live`: Shift Timings save (policy patch, policy log, notification). Owners only (afnan, ammar).
- `VITE_OVERTIME_WRITE=live`: overtime Approve / Reject (`overtime_approvals`).
- `VITE_CORRECTIONS_WRITE=live`: correct a day, void a correction, excuse a day, and approving an attendance request makes the correction (`attendance_corrections`, `attendance_excuses`). With it OFF, approving a request only marks it, and the screen says so.
- `VITE_SELF_SERVICE=live` (Phase 2): a worker sending an attendance request. Still no rules for `attendance_requests`.

## What is stubbed

- Payroll register (owner, Phase 7) and Advances and loans outstanding (owner, Phase 6): tile and report page exist, with a note and no figures. Roster, Shift Assignments: cancelled. Every other nav entry keeps the "Not built yet" stub.

## Rule versus code (details: DECISIONS.md section I)

The decided rules and the code differ in 13 places (approvers include Ammar; overtime counts from the shift end, not minute 31; the 3 hour cap is stored but not applied; templates and overtime are off until their policy switches are on; and more). The portal ports the CODE, because that is what is live. Ammar: please decide which side is wrong for 2 and 3 in particular; the portal will follow the code once it changes.

## Tests (Node 20.20.2)

- Vitest: 23 files, 2,579 tests, all pass (Phase 2: 16 files, 2,413). `vue-tsc --noEmit` clean; `npm run build` clean with NO CSS warning.
- New this phase: parity tests against the original JS (`shifts`, `attendance`, `overtime`), adapter read-only test, gate / scope tests, store tests (what each flag writes: exactly three documents for a shift save; none with a switch off; the paid-payslip guard; a worker reads only their own punches), reports aggregation, CSV and chart tests, screen tests for every Phase 3 screen and role.
- Playwright on the built portal (`?devrole=` and `?devfloor=1`, fake feed): 168 page loads (owner, manager, worker x 1280 and 360 x dark and light x 14 pages: home, attendance daily and monthly, check-ins, attendance requests, shift timings, overtime, reports hub, five reports, the payroll stub): no console error or warning, no page error, no horizontal overflow, the requested theme applied. The tabs have no scroll bar (computed `scrollbar-width: none`, `scrollWidth == clientWidth`; my first check counted the 1px bottom border). Screenshots reviewed against the mock.
- Repo suites: full `node tests/run.js` after the change: 15 failed, 36,287 passed, the SAME 15 failures as the run before the change (master-accounts-couriers-screens x2, patterns, ph-integration, ph-jobcopy, ph-mod-admin, -calendar, -cutting, -monitor, -queue, -reports, piece-profile, qc-dept-retire, shopify-ignore, theboard): all known main failures, none touched by this phase. `invariants` (806), `hrm-portal-wiring` (44) and `netlify-node20` (52) pass.

## What Ammar runs, in order (nothing below was run by me)

1. Review DECISIONS.md section I (rule versus code) and section K (gotchas). Decide the two overtime questions.
2. Before ANY switch: confirm the published Console rules contain `attendance_corrections`, `attendance_excuses`, `overtime_approvals`, `policy_change_log`, `hrm_policies` as in the repo `firestore.rules` (Console, Firestore Database, Rules; compare with the repo file; if they differ, paste the COMPLETE repo `firestore.rules` and Publish; rollback is Rules history, restore the previous version).
3. Turn a screen's writes on one at a time (build-time variables, read at BUILD time): Netlify, Site configuration, Environment variables, add `VITE_OVERTIME_WRITE=live` (then `VITE_CORRECTIONS_WRITE=live`, then `VITE_SHIFT_SETTINGS_WRITE=live`), then Deploys, Trigger deploy. Local check first: `cd hrm-portal && VITE_OVERTIME_WRITE=live npm run build && node scripts/serve.mjs 4173`. Rollback: delete the variable, redeploy. Reads and the rest of the portal are unaffected either way.
4. After switching one on, test with one harmless day in GRVY Ops side by side: approve one overtime day in the portal and check it appears in GRVY Ops Overtime, with the same minutes and the same approver; correct one day and check the Attendance screen of GRVY Ops shows "corrected" on it.
5. Optional: run the rules emulator suites that already exist for these collections (`tests/rules-emulator-hrm-*.js`, needs Java 21). The portal's own code path is not covered by an emulator test.
6. Not done and not mine: the sync.js UTC-date bug (DECISIONS.md P3-3).

## Risks and unverified

- Nothing was run against live Firestore or the live Realtime Database. Real query shapes (range reads on `date`, `from_date`) are exercised against FakeAdapter only; the main app uses the same ranges.
- The Console publish state of the five rules above is unverified.
- Report figures are checked against the ported maths and the original `_computeAttendanceRange`, but no report was compared with the same report in GRVY Ops on real data.
- Visual match was reviewed from screenshots against the mock (the Reports screens against `portal-mock/screens-c.js`, which is newer than the old `shots-c` pictures); pixel parity was not measured.
- Reading 22+ days of the feed for a month report means one RTDB read per day (cached for the session); a slow connection makes a report slow to open.


# Phase 4 summary (Holidays)

Branch `claude/project-thread-jz73bd`, draft PR #118 (same PR as Phases 0 to 3; no new PR). Nothing here is merged, published or switched on. Details: DECISIONS.md "Phase 4" (P4-1..15, write path M, gotchas N).

## What is wired (works today against the data and rules that exist)

- Holidays screen (nav `holidays`, visible to all three roles): year tabs with counts, List and Calendar (Monday-first month grid, Sundays marked), the table with Date, Day, Holiday, Type (Fixed date / Moon sighting), Source and When, the line "Mon-Sat week, Sunday off. Leave and attendance skip these days.", the mock's footer note, and the licence footer (ISC code, CC BY-SA 4.0 data).
- The list IS `hrm_policies/main.holidays` as the main app stores it (`[{date, name}]`), read through the same reader (`shiftPolicy`) the leave and attendance maths use. No new collection, no shape change, no second list.
- Owner draft flow (works against the dev data; saving is behind the switch below): "Suggest holidays for {year}" from `date-holidays` 4.0.1 (Pakistan, English names, loaded only when pressed), the draft card of the mock, Add holiday, Remove, moon-dependent days flagged "Date depends on moon sighting: HR confirms" with Confirm / -1 day / +1 day, Save disabled until every moon date is confirmed.
- Home: the owner's Quickies gain "Open holidays" (the mock has it). Manager and worker see the list read-only (no edit controls anywhere).

## What is built but behind a flag (OFF in a real build, ON in the localhost simulation)

- `VITE_HOLIDAYS_WRITE=live`: Save holidays (patch `hrm_policies/main`, add `policy_change_log`, add `hrm_notifications`), owners only (Afnan, Ammar), reason required. The existing rule already allows exactly this for owners; no rule change.

## What is stubbed or open

- A WORKER in a real build sees "This login cannot read the holiday list": `hrm_policies` is read by owner and manager only (it also holds salary bands). Showing holidays to workers needs a rules decision (DECISIONS.md P4-6). Not built, not guessed.
- Managers cannot edit (the rules say owners only), although the brief said owner/manager (P4-5).
- Source badge is derived, not stored (P4-9). Eid is one day from the package; day two, Chaand Raat and extra days are added by hand. The mock's "Fill expected dates" is not built.

## Tests (Node 20.20.2)

- Vitest: 27 files, 2,636 tests, all pass (Phase 3: 23 files, 2,579). 57 new: `holidays.parity` (22: the ORIGINAL `hshiftValidateHolidays` / summary / day words on 18 inputs, and the list the portal writes read back by the original `hshiftPolicy`, `hshiftHolidayOf` and `hleaveCountDays`), `holidays.logic` (14: the real package for 2026 and 2027: 5 Feb, 23 Mar, 1 May, 28 May, 14 Aug, 9 Nov, 25 Dec fixed and not flagged; Eid al-Fitr, Eid al-Adha, Ashura, Mawlid flagged and unconfirmed; the 14 Aug 2027 clash; confirm and shift; save plan), `holidays.stores` (10: flag off writes nothing, flag on writes exactly three documents in the main app order, manager and worker refused, one shared list for leave and attendance, worker read denied, the gate), `holidays.screens` (11: three roles, no edit controls for manager and worker, calendar, suggest-confirm-save, Home). `vue-tsc --noEmit` clean; `npm run build` clean (the only warning is the old chunk-size note).
- Playwright on the built portal (`?devrole=` and `?devholidays=1`): 24 page runs (owner, manager, worker list x 1280 and 360 x dark and light; worker calendar; owner draft; owner confirmed and saved): no console error, no page error, no failed request, no horizontal overflow. Screenshots were read against the mock (`/tmp/shots4/`, not kept in the repo).
- Repo suites: `invariants` (806), `hrm-portal-wiring` (44) and `netlify-node20` (52) pass. The full 25 minute suite was NOT run: nothing outside `hrm-portal/` changed except these three docs, so the 15 known main failures are untouched.

## What Ammar runs, in order (nothing below was run by me)

1. Review DECISIONS.md P4-5 (owners only), P4-6 (worker read) and P4-9 (source not stored). Decide P4-6.
2. Install: `cd hrm-portal && npm ci` (the lock file gained `date-holidays` and its four dependencies). Netlify's build command already runs `npm ci`.
3. Check rules first, in the Console (Firestore Database, Rules): `hrm_policies` update must be `isOwner()` and `policy_change_log` write `isOwner()`, as in the repo `firestore.rules`. If the Console differs, paste the COMPLETE repo `firestore.rules` and Publish (rollback: Rules history).
4. Turn saving on: Netlify, Site configuration, Environment variables, add `VITE_HOLIDAYS_WRITE=live`, Deploys, Trigger deploy. Local check first: `cd hrm-portal && VITE_HOLIDAYS_WRITE=live npm run build && node scripts/serve.mjs 4173`. Rollback: delete the variable, redeploy.
5. Before the first real save: Shift Timings must be switched ON in GRVY Ops, Policy Engine (holidays only count while shift templates are in force). Then sign in as Afnan, open Holidays, press "Suggest holidays for 2027", confirm or shift each moon date against the announcement, add Eid day two and Chaand Raat by hand, Save with a reason. Check in GRVY Ops, Policy Engine that the list shows the same days and that Attendance shows "Public holiday" on one of them.
6. Optional: when Eid is announced, change the date the same way (Holidays, Add holiday or edit the date, Save). Every save notifies all employees and is kept in the policy log.

## Risks and unverified

- Nothing was run against live Firestore. The write uses the same documents as the main app, against FakeAdapter only; the Console publish state of the rules is unverified.
- The package's dates are estimates and its data is third-party (Urdu Wikipedia, CC BY-SA); every moon date and the fixed dates should be checked by HR once. Fixed dates in the 2026 and 2027 output match the national calendar I know (5 Feb, 23 Mar, 1 May, 28 May, 14 Aug, 9 Nov, 25 Dec), which is memory, not a checked source. Pakistan's government can add or move holidays by notification; the package cannot know.
- The licence reading (ShareAlike limited to the data set) is mine, not a legal opinion.
- The gate accepts either of two switches for `hrm_policies` (P4-4): with only the holidays switch on, the gate alone would not stop a shift-timings save; the Shift Timings store and screen still refuse it.
- Visual match was reviewed from screenshots against the mock's code and screen, not pixel-measured.

# Phase 5 summary (Recruitment)

## What is wired
- Four screens under Recruitment (owner and manager only; workers are sent home): Openings (list, drawer, 5-step Post a Job with live preview), Candidate book (list and kanban, stage moves, notes, contact), Interviews (upcoming, week, done, feedback), Onboarding (progress per person, joining checklist template, five sign-up tasks).
- Runs today on the localhost simulation (`?devrole=owner|manager|worker`) with the mock's cast.

## Built but behind a flag (OFF in a real build)
- All writes, behind `VITE_RECRUITMENT_WRITE=live`. Four NEW collections; no rules exist for them yet (proposed in `hrm-portal/rules/recruitment.rules.txt`, tested on the emulator, NOT published).

## Not built (by design)
- Resume upload, Convert to employee, Exit clearance (Phase 6 and outside-service limits; see DECISIONS.md P5-9, P5-10).

## Tests (Node 20.20.2)
- Vitest 31 files, 2,718 tests passed; typecheck clean; build OK.
- Rules emulator `tests/rules-emulator-hrm-portal.js`: 250 passed, 0 failed (92 earlier plus 158 new).
- Playwright: 4 screens x owner/manager/worker x 1280/360 x dark/light, 0 console errors, no horizontal overflow; post-a-job steps 1 to 5, candidate drawer, schedule dialog stacking, interview tabs and template tab at both widths and both themes.
- `node tests/run.js` hrm-portal-wiring (44), invariants (806), netlify-node20 (52) pass.

## What Ammar runs, in order (nothing below was run by me)
1. Review DECISIONS.md P5-3 (who may post), P5-6 (start/closing date rule), P5-12 (ref collisions).
2. Open `hrm-portal/rules/recruitment.rules.txt`, splice it into `firestore.rules` inside `match /databases/{database}/documents`, and publish from the repo file in the Console. Not done by me.
3. Turn writing on: Netlify, Environment variables, `VITE_RECRUITMENT_WRITE=live`, trigger deploy.
4. Sign in as Afnan, post one test opening, add a candidate, book an interview, start onboarding for one person.

## Risks and unverified
- Nothing ran against live Firestore; the rules are proven on the emulator only and are not published.
- Visual match reviewed from screenshots against the mock, not pixel-measured.
- Mock's start/closing rule is ambiguous (P5-6).


---

# Phase 6 summary (Employees, Exits, Advances, Loans, Piece rates, Policy Engine)

## What is wired
- Seven screens (owner and manager only; workers are sent Home, except Advances where a worker sees only their own): Employees (list, Login column, detail, add and edit form, owner only fingerprint switch), Exits (five tabs, behind the `exitActive` policy switch), Advances (approve, reject, mark paid, clear, new), Loans (tiles, tabs, new loan with the calculated plan, grade limits), Piece Rates (rate card, add, void), Policy Engine (typed cards in five groups, pay rules read only, recent changes), Change Log. Onboarding gains the "Exit clearance" tab (mock template).
- Pure logic ported from the main app and parity tested in a vm: payroll policy, loans policy, exits, piece rates, employee form checks, policy definitions.
- Runs today on the localhost simulation (`?devrole=owner|manager|worker&devp6=1`; `devp6` adds an archived person, a duplicate username, a closed exit and `user_accounts`).

## Built but behind a flag (OFF in a real build)
- Five switches: `VITE_EMPLOYEES_WRITE`, `VITE_EXITS_WRITE`, `VITE_ADVANCES_WRITE`, `VITE_LOANS_WRITE`, `VITE_POLICY_WRITE` (also covers piece rates and the gratuity table). Reads are always on. One NEW collection needs rules: `user_accounts` (proposed in `hrm-portal/rules/user_accounts.rules.txt`, emulator tested, NOT published). Everything else uses the rules already in `firestore.rules`.

## Not built (by design)
- Employee delete, duplicate cleanup, staff directory rebuild, Add Increment, exit settlement prepare/approve and statement, payroll guard, grade bands / loan table / deduction order / discount ladder editing and the re-grade apply, "Request a change" for managers (DECISIONS.md P6-4, P6-6, P6-7, P6-9).

## Tests (Node 20.20.2)
- Vitest 37 files, 2,799 tests passed (2,718 before Phase 6 plus 81 new); `vue-tsc` clean; build OK.
- Rules emulator `tests/rules-emulator-hrm-portal.js`: 258 passed, 0 failed (250 before plus 8 new: user_accounts x4, real rules x4).
- Playwright: 8 screens x owner/manager/worker x 1280/360 x light/dark = 96 page loads, 0 console errors or warnings, no horizontal overflow, theme applied, workers sent Home from the seven staff screens.
- `node tests/run.js` hrm-portal-wiring (44), invariants (806), netlify-node20 (52) pass.
- `sw.js`, `firestore.rules`, `js/`, `attendance-sync/` untouched.

## What Ammar runs, in order (nothing below was run by me)
1. Review DECISIONS.md P6-4 (staff directory not rebuilt), P6-6 (pay rules read only), P6-13 (loan rules stricter than old code), (the Login column question was answered on 18 Dec 2026: Mustafa reads it, read only; DECISIONS.md Y-3).
2. Splice `hrm-portal/rules/user_accounts.rules.txt` into `firestore.rules` inside `match /databases/{database}/documents` and publish from the repo file. Not done by me.
3. Turn writing on one switch at a time in Netlify (start with `VITE_POLICY_WRITE=live`, then Advances, then Employees, then Loans, then Exits), trigger a deploy after each.
4. Sign in as Afnan. Change one policy setting and read the log. Approve one test advance. Switch fingerprint on for one person and check the Login column.

## Risks and unverified
- Nothing ran against live Firestore. The exit and loan documents built by the TypeScript ports were not run through the real rules (hypothesis, unverified).
- Without the `user_accounts` rule the Login column shows "unknown" and the switch is refused.
- Visual match was reviewed from screenshots, not pixel measured.


---

# Phase 7 summary (Payroll)

Branch `claude/project-thread-jz73bd`, draft PR #118 (same PR as Phases 0 to 6; no new PR). Nothing here is merged, published or switched on. Details: DECISIONS.md "Phase 7" (P7-1..11, rule versus code W, gotchas X).

## What is wired
- Payroll screen (`/payroll`, owner and manager; a worker is sent Home): tabs Due, All staff, Runs, History, Period sheet (`?tab=` and `?run=` in the address). Strip counts, per person plan and payable, register totals and CSV export come from the ported engine.
- Payslip dialog: Approve and Unapprove (stored fixed-pay drafts), Mark paid, Pay selected. Mark paid is one transaction with the loan, advance, purchase and piece-lock side effects and the same refusals as GRVY Ops (`loan-changed`, `passes-changed`, `piece-already-paid`).
- Reports: the Period sheet tile opens `/payroll?tab=sheet`.
- Pure engine ported with parity tests that run the ORIGINAL `js/` in a vm (`src/logic/payPeriods.ts`, `payrollCore.ts`, `pieceCore.ts`, `purchasesCore.ts`, `ppol.ts`, `payIndividual.ts`, `pieceExt.ts`).

## Built but behind a flag (OFF in a real build)
- `VITE_PAYROLL_WRITE` (approve, unapprove, mark paid, pay selected and their side effects). Reads are always on.

## Not built (by design; each is refused with a sentence pointing to GRVY Ops)
- Save or recalculate a draft, piece-rate draft and approval, approve while overtime counts for the period, Exit settlement, payslip PDF, the "Advances and loans outstanding" report.

## Tests (Node 20.20.2)
- Vitest 41 files, 2,850 tests passed (37 files and 2,799 before Phase 7; plus 51: parity 15 + writer parity 4, writes 20, screens 12). `vue-tsc --noEmit` clean. `npm run build` OK.
- Rules emulator `tests/rules-emulator-hrm-portal.js`: 266 passed, 0 failed (258 before plus 8 new real-rules cases for the Phase 7 writes).
- Playwright: 52 combos (owner, manager, worker x 1280 and 360 x light and dark; the five tabs and the slip dialog), 0 console or page errors, no horizontal overflow, worker sent Home.
- `node tests/run.js` hrm-portal-wiring (44), invariants (806), netlify-node20 (52) pass.
- Mutation checks: a deliberate change in the port made 5 parity tests fail; a change to the balance-changed condition made 1 writes test fail.
- `sw.js`, `firestore.rules`, `js/`, `attendance-sync/` untouched.

## What Ammar runs, in order (nothing below was run by me)
See the whole-build list below (step 9). In short: review DECISIONS.md P7-3, P7-7 and W; then turn on `VITE_PAYROLL_WRITE=live` and test with one harmless slip beside GRVY Ops. No rules to publish for Phase 7.

## Risks and unverified
- No real past payroll run was compared (no production credentials here). The engine is proven equal to the original JS on fuzz and fixtures only.
- Mark paid and the real rules were exercised on the emulator and the fake adapter only, never on live Firestore.
- Payslip read is open to every signed-in user in the existing rules until the sign-up lockdown.
- Visual match was reviewed from screenshots, not pixel measured.

---

# WHOLE-BUILD DELIVERABLE (Phases 0 to 7, final)

Branch `claude/project-thread-jz73bd`, draft PR #118, base `be80766` for Phase 7. Nothing was merged, deployed, published or written to production, and no secret was set. Every figure below comes from commands run in the sessions that built it; what could not be checked is marked.

## A. What was built, per phase
- **Phase 0**: Node 20, server-side gate (edge function and `hrm-session`), `HRM_ACCESS` switch, portal shell. Section 1 above.
- **Phase 1**: data layer (registry, `ScopedStore`, Firestore and fake adapters), My Profile, My Team org chart, Sign-up Requests.
- **Phase 2**: Leave approver view, own Payslip History, Notifications, Home per role, Kiosk requests and Announcements (behind switches).
- **Phase 3**: Attendance (daily, monthly), Employee Checkin, Shift Timings, Overtime, Reports hub with five reports, Attendance Requests approver view. Roster and Shift Assignments cancelled.
- **Phase 4**: Holidays (list, calendar, owner draft from `date-holidays`).
- **Phase 5**: Recruitment (openings, candidates, interviews, onboarding).
- **Phase 6**: Employees, Exits, Advances approvals, Loans, Piece rates, Policy Engine, Change Log.
- **Phase 7**: Payroll (this section). No placeholder screens remain.

## B. Done criteria
| Criterion | Result | Evidence |
|---|---|---|
| Gate, no second login, fade back, main app unchanged, Node 20, role blocking | As in section 3 above (Phase 0 table). Criterion 1 is NOT VERIFIED on a real deploy; 2 to 5 pass in tests. | Section 3 |
| Payroll engine equals the original | PASS on fuzz and fixtures (8,000 + 8,000 + 7,000 cases and more); real past runs NOT compared | `tests/payroll.parity.test.ts`, `payroll.writer.parity.test.ts` |
| Pay writes off by default and atomic | PASS in tests | `payroll.writes.test.ts` (20), flag default OFF |
| Pay access owner or manager only, worker blocked | PASS in tests and Playwright | `payroll.screens.test.ts`, `/tmp` Playwright run (52 combos, 0 problems) |
| Existing rules cover every Phase 7 write | PASS on the emulator | 266 passed, 0 failed |
| No change to `sw.js`, `firestore.rules`, `js/`, `attendance-sync/` | PASS | `git diff` shows none of them touched in Phase 7 |
| Behaviour on live Firebase and Netlify | NOT VERIFIED | Nothing was deployed from here |

## C. Decisions and assumptions
DECISIONS.md holds all of them (P0 to P7, sections A to X). Ammar answered on 18 Dec 2026 (DECISIONS.md section Y): Mustafa may approve and pay (DECIDED), overtime counts from minute 31 (DECIDED; the policy value is staged as manual step M-OT1 below), Mustafa reads the Login column (DECIDED), only owners approve loans (DECIDED), the announcements poster is Mustafa plus the owners (DECIDED), the opening's date is the issue date (DECIDED), hierarchy and org chart (DEFERRED by Ammar, later). **Still open and needing Ammar:** P7-3 (what Payroll will not do) and P4-6 (can a worker read the holiday list).

## D. WHAT AMMAR MUST RUN MANUALLY, IN ORDER
Nothing here was run by me. Do each step, check it, then go on.
1. **Read PR #118** (draft) and DECISIONS.md. Rollback: close the PR.
2. **Make the secret** (any machine): `openssl rand -base64 48`. Keep it out of chat.
3. **Netlify, Site configuration, Environment variables** (scopes Functions and Runtime, contexts Production and Deploy Previews): `HRM_COOKIE_SECRET` = the value; `HRM_ACCESS` = `owner`. Changes: the gate starts to accept signed cookies and lets only owners in. Rollback: delete `HRM_COOKIE_SECRET` (the gate closes for everyone).
4. **Deploy preview of the PR branch.** Read its URL from the PR's Netlify status. Check the build log shows Node 20. Run the preview checklist in section 6 above (steps 4 to 6 there: the `curl -sI` redirects and 403s, `_session`, function health, then sign in as owner, manager and worker in a normal tab). Changes nothing in production.
5. **Rules, one set at a time** (the 18 Dec answers are in the proposals: user_accounts read is owners and Mustafa only; announcements post and edit is owners and Mustafa only; recruitment uses `issueDate` and requires `closeDate >= issueDate`), each as its own commit on a branch, then re-run the existing rules suites, then publish from the repo file: Firebase Console, Firestore Database, Rules, paste the COMPLETE `firestore.rules`, Publish. Proposals live in `hrm-portal/rules/`: `kiosk_requests.rules.txt`, `announcements.rules.txt`, `recruitment.rules.txt`, `user_accounts.rules.txt` (splice inside `match /databases/{database}/documents`). Emulator command: `cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-portal "node tests/rules-emulator-hrm-portal.js"` (needs Java 21; expect `272 passed, 0 failed` (266 before the 18 Dec answers) before any splice). Changes: new collections become writable by the named people. Rollback: Console, Rules, history, restore the previous version. Phase 7 needs NO rules.
6. **Flip write switches one at a time** (build-time variables: Netlify, Environment variables, set to `live`, then Deploys, Trigger deploy; test after each): `VITE_POLICY_WRITE`, `VITE_ADVANCES_WRITE`, `VITE_EMPLOYEES_WRITE`, `VITE_LOANS_WRITE`, `VITE_EXITS_WRITE`, `VITE_OVERTIME_WRITE`, `VITE_CORRECTIONS_WRITE`, `VITE_SHIFT_SETTINGS_WRITE`, `VITE_HOLIDAYS_WRITE`, `VITE_RECRUITMENT_WRITE`, `VITE_KIOSK_REQUESTS`, `VITE_ANNOUNCEMENTS`, and last `VITE_PAYROLL_WRITE`. Leave `VITE_SELF_SERVICE` and `VITE_SIGNUP_BACKEND` unset until their rules exist. For payroll: approve and pay ONE harmless slip and compare it with GRVY Ops (same net, balances, purchase billed, piece lock). Rollback for each: delete the variable and redeploy.
7. **Optional, managers**: `HRM_ACCESS=managers`, redeploy. Rollback: `owner`.
8. **Workers**: `HRM_ACCESS=all` ONLY after the sign-up rules lockdown is live (payslips are readable by every signed-in user until then). Rollback: `owner`, redeploy.
9. **M-OT1, overtime counts from minute 31 (staged by me, NOT run; a production write, yours to run, any time after step 5).** The decided rule (18 Dec 2026) needs one policy value:
   - Document: Firestore `hrm_policies/main`. Field: `otCountFrom` (string). Value: exactly `afterThreshold` (the only other accepted value is `shiftEnd`; anything else is ignored and named as invalid).
   - Preferred way (writes the change log and tells people): sign in to GRVY Ops as an owner (Afnan or Ammar), HRM, Policy Engine, card "Count Overtime From", choose `afterThreshold`, Save. Plain Console way: Firebase Console, Firestore Database, Data, collection `hrm_policies`, document `main`, Add field `otCountFrom`, type string, value `afterThreshold`, Update (no change log entry).
   - What it changes: only the overtime MINUTES, and only while `overtimeActive` is on with `overtimeFrom` set and Shift Templates on (off by default; the live state was not read). A last punch-out more than 30 minutes after the shift end counts only the time after those 30 minutes (7:45 pm on a 7:00 pm shift: 15 minutes, was 45), rounded down to 15. Sunday and holiday days, eligibility, rate, rounding and approval are untouched. Approvals only ever lower minutes (`min(approved, computed)` in the old code, ported), so a day already approved in an unpaid period can pay fewer minutes after the switch; check the Overtime screen first.
   - Check: the banner on the portal's Overtime and Shift Timings screens turns green ("counted from minute 31").
   - Rollback: Policy Engine, choose `shiftEnd`, Save (or in the Console delete the field; the built-in default is `shiftEnd`).
   - Why the portal engine was not changed: the portal engine is a byte-for-byte port of the main app's engine and its golden fixtures must keep passing; a stored value moves BOTH apps together.
10. **Merge PR #118 only when you say merge**: `gh pr ready 118`, then merge in GitHub. Before merging read `CACHE_VERSION` in `sw.js` on both sides and bump past both if main moved. Rollback: revert the merge commit.

## E. Known issues and limits
- No real past payroll run was compared; no live Firebase or Netlify run of anything.
- Payroll cannot save or recalculate a draft, handle piece-rate or overtime periods, settle an exit or print a PDF; those stay in GRVY Ops (P7-3).
- `pcoreComputeSlip` is only called by tests (groundwork).
- Rule versus code differences (W): shift-template gating of early leave and missing punch-outs, overtime off by default, `otCountFrom` (decided minute 31; staged step M-OT1, screens warn until it is stored). The cap that paid nothing is FIXED (section H below, DECISIONS.md AA-1).
- Payslip read is open to all signed-in users in the existing rules.
- The "Advances and loans outstanding" report is still a stub.
- Chunk size warning in the build.

## F. Next steps
- Decide the two open questions in C (P7-3, P4-6).
- Do manual step M-OT1 (store `otCountFrom`).
- Build the org chart once reporting data exists (deferred by Ammar).
- Save and recalculate in the portal (needs a read of attendance ranges), then piece-rate drafts and overtime periods, then Exit settlement and the PDF.
- Tighten the `payslips` read rule with the sign-up lockdown.

## G. After Ammar's answers (18 Dec 2026; DECISIONS.md section Y)

Decided: Mustafa approves and marks paid (no code change); overtime counts from minute 31 (policy value staged, step M-OT1 in D.9, banner on Overtime and Shift Timings until stored); Mustafa reads the Login column, only owners switch the fingerprint field; only owners approve loans; announcements are posted by the owners and Mustafa only; the opening date is the Issue date (stored as `issueDate`); hierarchy and the org chart are DEFERRED by Ammar (later). Still open: P7-3, P4-6.

Tests (Node 20.20.2): Vitest 2,864 passed in 43 files (2,850 baseline plus 14 new in `tests/ammar18dec.test.ts`), `vue-tsc` clean, `npm run build` ok, rules emulator 272 passed, 0 failed (266 baseline plus 6), Playwright on the built portal (`vite preview`, `?devrole=`): Employees, Overtime, Shift Timings, Announcements, Openings x owner, manager, worker x 1280 and 360 x light and dark = 60 combinations, 0 console errors, 0 page errors, 0 failed requests, 0 horizontal overflow; `tests/hrm-portal-wiring` 44, `invariants` 806, `netlify-node20` 52.
Not verified: the live `hrm_policies/main` (so whether `otCountFrom` is stored is unknown), the live Console rules, a real phone, and the simulated Arfat in Playwright (Arfat is covered in Vitest and the emulator; the dev simulation's manager is Mustafa).

## H. Payroll rule changes (Ammar, 18 Dec 2026; DECISIONS.md section AA) - AFNAN: HRM CODE CHANGED, PLEASE REVIEW
Unlike sections A to G, this changes the original engine (`js/hrm-shifts.js`, `js/hrm.js`, `js/hrm-leave.js`, `js/payslip-screen.js`) AND the portal port (`hrm-portal/src/logic`), identically. `sw.js` CACHE_VERSION bumped. No stored data migrated; saved slips do not change.
1. **3-hour daily overtime cap enforced** (was stored but never applied): a day never counts, and an approval never pays, more than `otDailyCapMinutes`.
2. **Sundays exempt from "late"** (a Sunday arrival after start + 30 is no longer late). Sunday work still counts as overtime as before.
3. **Overtime hourly rate unchanged** (basic / 26 / paid hours).
4. **Unpaid half-day leave docks half a day** (was a whole day). Full unpaid days unchanged.
Tests: the three former rule-vs-code items now match on the 500-person dummy test (portal vs original JS still 0 mismatches over all values compared); the November real-run comparison is unchanged (17 of 17 slips reproduce, 0 engine mismatches). Nothing here needs a Netlify variable or a rules publish. No production data was written.
Rule-vs-code list now: only the W items other than the cap remain open.

## I. QA test account in the portal (18 Dec 2026; DECISIONS.md section AB) - PERMISSIONS CHANGE
Ammar asked why the test account is shut off. It was: the gate only approved owner / manager / worker. Now `claude@groovy.op` (role `qa`) is let through in every `HRM_ACCESS` mode, and sees every portal page, **read-only**.
1. **Gate:** `qa` passes `roleAllowed` in all modes. It is never taken on a claim alone: the verified token must be email `claude@groovy.op` AND the uid pinned in `firestore.rules` `isQa()`. Every other role behaves exactly as before. Cookie role is `qa`.
2. **Portal:** QA cannot write anywhere. Three layers (read-only adapter wrapper, `ScopedStore` write methods, `*Write` switches forced off), plus password change, photo upload and the sign-up service writes. Write buttons are hidden or disabled and a notice says so in plain words. Tests iterate every store method and every `ScopedStore` write method and assert the in-memory database sees no write and no network call is made.
3. **Rules:** emulator test against the real `firestore.rules` with the proposals: QA reads 30 of the 31 portal collections, writes none; `ma_*` still refused. `firestore.rules` not edited.
4. **Netlify:** only `HRM_COOKIE_SECRET` must be set (32+ chars) for any of it to work; `HRM_ACCESS` can stay as is.
5. Not verified live (no deploy / secret known from here).

## J. Passkey sign-in and the HRM gate (18 Dec 2026; DECISIONS.md section AC) - PERMISSIONS: the gate now also accepts passkey sign-ins
- Cause of "The HR portal is not open to your role yet" for an owner who signed in by passkey / fingerprint: that sign-in is a Firebase custom token (no email claim), which the role lookup never matched. Verified in code; not observed live.
- `hrm-session` now resolves such a token through Firebase `accounts:lookup` (same ID token, public web key), accepting only a matching uid and a USER_DEFS owner / manager / worker row, or the pinned qa. Failures, timeouts and mismatches stay refused. `HRM_ACCESS` modes unchanged.
- Every refusal logs one reason-code line in the Netlify function log (no tokens, no emails).
- After the merge: sign out, sign in again, hard refresh. Live behaviour unverified.

## K. Switches default ON (18 Dec 2026, Ammar) - PERMISSIONS: nothing new is allowed; the server rules still decide
- Every portal switch (`VITE_*_WRITE`, `VITE_SELF_SERVICE`, `VITE_KIOSK_REQUESTS`, `VITE_ANNOUNCEMENTS`, `VITE_SIGNUP_BACKEND`) is ON unless set to `off`, `0`, `false`, `no` or `disabled`. No env variable needs setting any more.
- Why Shift Timings and Holidays stayed off: code accepted `live` (verified by a build); the likely cause is that the build did not see the variable (scope without Builds / stale deploy). Hypothesis, unverified. Unsetting is now harmless.
- Read-only QA stays read-only. Writes into collections with no published rules (kiosk_requests, announcements, announcement_reads, attendance_requests, job_openings, job_applicants, interviews, onboarding_tasks, user_accounts, worker leave_requests and advance_requests create) are refused by Firestore and shown as "needs rules published" until the combined rules file is published.
- To turn one off: Netlify, Environment variables, `VITE_X=off` (scope Builds), redeploy. Full list of what remains off: `/mnt/project-files/hrm/portal-phase0/still-off.md`.

## L. Ammar's review of the live Home (18 Dec 2026): active people, policy-start counting, 12-hour clock, holidays from today
- **People**: Home said 596 employees; the dedupe archived the duplicates (status `inactive`, nothing deleted). Every count and list now uses `isActiveEmployee` (`src/logic/active.ts`): Home, Reports, headcount, My Team, Employees (Archived stays behind the status filter), Leave, Loans, Advances, Exits, attendance, overtime, shifts, kiosk, announcements. About 39 expected (derived from the code, live data not read).
- **Late marks, early leaves, absences, attendance rate**: one helper `src/logic/policyStart.ts` reads the policy start dates the way payroll and js/hrm-shifts.js do (attendanceCountsFrom, earlyLeaveDeductFrom, shiftTemplatesFrom/Active, overtimeFrom, leaveFrom). Days before the start are not counted anywhere (daily view shows "Not counted"; monthly, reports, charts leave them out; screens say "counted from <date>"). Blank attendanceCountsFrom counts nothing, as the engine does.
- **Clock**: Home shows "1:39 PM" (12-hour). Other times were already 12-hour.
- **Holidays**: suggestions only from today (Karachi) to the end of the year; a past suggested row cannot be saved.
- Tests: `tests/policyStart.test.ts` (helper vs the original js), `tests/ammar18dec2.test.ts` (screens), holidays tests. Nothing deployed, no live sign-in, no rules change, sw.js not touched.
- Not verified: the live numbers (39 active, 0 late before 18 Dec); needs a look after deploy. The browser time pickers follow the device's setting.

## M. Full portal sweep (18 Dec 2026, Ammar: "what else have you missed?"; DECISIONS.md section AF)

- Every route opened as owner, QA, worker and manager at 1280 and 360 px, light and dark: 0 console errors, 0 dead links, 0 24-hour times, 0 raw `undefined`/`NaN`/`null`. Per-screen table: `/mnt/project-files/hrm/portal-phase0/sweep-18dec.md`. 20 issues found, 13 fixed in this PR, 7 left (each needs a decision, data or a feature).
- Fixed: Home "Staff IN today" now a real count; My Profile cards and tabs link to the real screens; "Advances and loans outstanding" report opens Loans (the `stub` report kind is deleted); the QA account no longer sees "switched off until the switch is turned on" (one `WriteOff.vue`); the overtime rule banner no longer prints a field name or a file name; ISO dates, sign-up dates, the Checkins ID column, the clipped Payslips empty state, the worker's Leave title, the Leave banner wording.
- Still off (details in the sweep file): Shift Requests has no collection (placeholder screen and sidebar entry); "Requested by" on Advances shows a username; overtime is counted from the shift end until an owner sets Count Overtime From to "Only after the threshold" in Policy Engine (Ammar decided minute 31; a data step, not code); no per-person advances-plus-loans report; date and time fields follow the browser locale; the correction form's validation text still says "(24-hour)" (pinned by a parity test, shown only when the time is empty); rules-missing notes print the VITE_ switch names. Payslip PDF, payroll draft save and recalculation, exit settlement, grade-band and loan-table editing go to the payroll thread; the org chart waits on data; collections that need rules keep showing "needs rules published".

# Shift Requests summary (18 Dec 2026)

## What was built
- Real Shift Requests screen (Inbox, All requests, Approve/Reject with note, New request on a person's behalf), replacing the placeholder. Collection `shift_requests`, store `stores/shiftRequests.ts`, logic `logic/shiftRequests.ts`.
- Owner decision: approval changes the shift for those dates only. New top-priority per-day step in BOTH engines (`hshiftResolve` / `resolveShift`) with the approved list as an optional input; threaded through late cutoff, early leave, missing punch-out, overtime, tallies and the payslip window. Empty or undefined list means unchanged results.
- Failed read: no override, unread-input safety kept (days failed, approve blocked in payroll-individual).

## Tests
- Main app: `hrm-shift-requests` 75 assertions; hrm, payroll and invariants suites pass. `hrm-payroll-surfaces` has 1 failing check that also fails on origin/main (not caused here).
- Portal: new logic (21) and screen (17) tests; parity (shifts, attendance) and the 500-person synthetic test show 0 mismatches. Rules emulator 329 passed.
- Playwright at 1280 and 360, light and dark, as owner, manager, worker, qa: 0 console errors, no overflow.

## Not verified here
- Real Firestore, a real phone, the live Netlify deploy, and the rules publish (proposed file only).

## What Ammar or Afnan runs
- Review and publish `hrm-portal/rules/shift_requests.rules.txt` in the Console (collection `shift_requests`). Until then the screen shows "needs rules published" and payroll behaves as before.

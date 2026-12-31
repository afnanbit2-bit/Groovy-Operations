# Role dashboard: scope and `dash-summary` (phase 1, Dec 2026)

Data only. No screen, no rules change, nothing switched on. Files: `netlify/functions/dash-summary.js`, `netlify/lib/dash-scope.js`,
`netlify/lib/dash-tiles.js`, tests `tests/dash-scope.test.js`, `tests/dash-summary.test.js`, `tests/dash-tiles.test.js`, emulator script `dev/emulator/dash-summary.js`. Plan: `/mnt/project-files/dashboard/BUILD-PLAN.md`.

## The function
`GET` or `POST /.netlify/functions/dash-summary` with `Authorization: Bearer <Firebase ID token>`.
- Identity comes only from the verified token. The caller's employee record is found in this order: the `empId` claim; the employee id
  `user_accounts/{uid}` names (the link `role-grant` uses); then the record whose `username` is the built-in login's name (the lookup the dashboard
  always made; an outside address never matches; `limit(2)`, the first is used). An id that names no record falls through to the next step. The third
  step only FINDS a record to read: it grants nothing. Access comes from the role codes, the owner list and the record's designation, so nobody gains
  or loses access while roles run beside names. Query and body fields that try to set scope, empId or department are never read. An act-as token is
  the employee being acted as (logged); an expired one is 401.
- **Final rule (31 Dec 2026).** (1) An owner (own code in the token, or the shared owner list, never through act-as or the look-only login) with NO
  employee record still gets the owner view: scope all, loans and payroll blocks. (2) A non-owner found by none of the three steps is 403 with no data.
  (3) A non-owner whose record is inactive (`status` or `active:false`) is 403. Tests: `tests/dash-summary.test.js` section "finding the caller's record".
- Errors: 401 no or bad token, 403 no active employee record (non-owners), 405, 500 with a generic message.
- Cache: in memory, 2 minutes, key = uid + acting + preview. Every call, cached or not, verifies the token with the revocation check
  (`verifyIdToken(token, true)`). A cache hit for a non-owner also re-reads that person's `employees` document: inactive or missing is
  403 and the entry is dropped; a changed designation, department, `reportsTo` or username drops the entry and the answer is rebuilt.

Response: `{scope:{kind,template,department,tier}, generatedAt, me, attendance, requests:{attendance,shift,leave}, announcements,
hiring, tiles, loans, payroll}`, each block present only if the template (or, for loans and payroll, the caller's role) allows it. A source that fails or is not built yet is `{unavailable:true}`.
Sources: RTDB `attendance/{PKT day}` (self scope reads only the caller's own k40 path); Firestore (HRM handle) `employees`,
`attendance_requests` and `shift_requests` (status `waiting`), `leave_requests`, `advance_requests` and `loan_requests` (`pending`), `job_openings`
(`Open`), `announcements`, `hrm_policies/main`, approved `shift_requests`, `attendance_corrections` of the day; default DB `order_holds`,
`settings/hrm_departments`, `pos`, `printing_jobs`, `fulfillment_reports`. Every query has a limit or is a single document or a `count()`.

## Tiles (owner and Operations Manager templates unless noted)
Each reuses the app's own calculation. `tests/dash-tiles.test.js` runs the original browser function (classic script in a node vm sandbox) and
the function the dashboard uses on the same fixtures and compares the numbers.
- **Late arrivals** (`attendance.late`, `people[].late`, every team template, counted over the caller's scope): `netlify/lib/dash-tiles.js`
  `lateArrivals`. It requires `js/hrm-shifts.js` (`hshiftPolicy`, `hshiftLateCutoff`) and `js/hrm-corrections.js` (`hcorrMap`,
  `hcorrApplyDay`) directly, so the shift, grace, holiday, day-off and correction rules are the app's. The counting loop is
  `_updateOwnerLiveKPIs` in `js/hrm.js`. Inputs: `hrm_policies/main`, `settings/hrm_departments`, approved `shift_requests` (limit 1,000),
  `attendance_corrections` where `date` is the day (limit 500). A failed read, or a full page, gives `lateUnavailable: true` and no `late`.
- **PO stages** (`tiles.poStages`): `poStages`, one `count()` per stage over `pos.currentStage` (cutting, bundling, stitching, washing, `qc` =
  Final QC) and over `printing_jobs.currentStage` for the two embellishment cards (cancelled jobs subtracted), the same lists as
  `renderDashboard` in `js/embellishments.js`.
- **Courier** (`tiles.courier`): `courier`, the Courier Performance card of `_fulfillDashboardInject` in `js/fulfillment.js`: newest
  `fulfillment_reports` day, shipments dispatched, return rate (only when returns were recorded that day), and whether yesterday (Saturday when
  yesterday is a Sunday) has no report. The day is the Karachi day.
- **Unavailable, with a `why` field:** `tiles.ordersLate` (the Late orders list reads the whole 45-day order and parcel window), `tiles.qc`
  (the app has no pass rate; the QC Live POs model scans `pos`, `po_qc_recon`, `po_qc_lots`), `payroll`.

## The look-only test login (1 Jan 2027)
The test login must open every page look-only (CLAUDE.md). Browser: THE shared check is `qaCanLook()` (js/shared.js); `js/dash-kit.js dashKitOn` admits it with the pilot list
empty (as `kitEnabled` admits it to every kit screen); its name is in no list. Server: `role-access.js isLookOnly(token, email)`, the pinned identity (address AND uid, the same
pin `tokenCodes` and the HRM gate use; never acting). The function serves it the owner view by default and honours `previewRole` for it like an owner (every template, money blocks
in the owner and ops previews), sets `scope.lookOnly: true`, and NEVER attaches `approve` (`approveOk` is false for it). The kit shows a "Look only" badge, draws Review only
(`approveOn(model, ...)` is false for `scope.lookOnly`, and `dashKitProps` hands it no approve props). It reads real data like every other QA read; the rules and the
write guard still refuse any save. Tests: dash-summary "the look-only test login", roles-access (`isLookOnly`), kit-dashboard section 10.

## Run against the emulators
`dev/emulator/dash-summary.js` runs the real handler and the real Admin SDK against the Auth, Firestore and Realtime Database emulators. It
seeds made-up employees, mints ID tokens through the Auth emulator, and checks each role. It refuses to start unless the emulator host
variables are set and the project id starts with `demo-`. Needs Java 11+ and firebase-tools 13 plus firebase-admin 13 in a scratch folder:
```
cd /tmp/emu && npm init -y && npm install firebase-tools@13 firebase-admin@13
cd <repo root> && NODE_PATH=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec \
  --only auth,firestore,database --project demo-dash-summary "node dev/emulator/dash-summary.js"
```
Exit code 0 means every check passed. It uses the same Realtime Database URL as the function.

## How scope is decided (`dash-scope.js`)
- Designation text maps to a tier (Co-founder, Operations Manager, Department Manager, Team Lead, Senior Staff, Staff, Helper) through ONE
  phrase table, `TIER_PHRASES` at the top of `dash-scope.js` (edit titles there). Unknown text and any unlisted "manager" is Staff. The CSR,
  CSR Lead, Support Lead and Account Manager titles are not in the table, so they are Staff (self scope).
- **Roles, not names (31 Dec 2026).** The codes come from the roles build (`js/roles-core.js`), read from the VERIFIED token only (`tokenCodes` in
  `netlify/lib/role-access.js`: the `r` claim; none for an act-as session, the look-only test login, an outside address or a label). No Firestore read of
  roles: a role change reaches the dashboard when the token refreshes, up to about an hour. The one list of addresses left is the repo's owner list
  (`OWNER_EMAILS`), "owner list OR the Owner role", as every step 3 check. No login, name or `@groovy.op` pattern is typed in the dashboard code.
- ONE table, `ROLE_ROWS` in `dash-scope.js` (names confirmed against the role table):

  | Row | Codes | What it opens |
  |---|---|---|
  | all | own (or the owner list) | all scope, hiring, tiles, the loans and payroll blocks, the owner's preview |
  | ops | opm | all operations scope (every department but Management, plus themself) |
  | payroll | own, ppr, pck, pcl | the payroll block |
  | loans | own, opm, hra | the loans block |

  **Money blocks are granted by role, whatever the template (1 Jan 2027).** `decideScope` sets `canSeePayroll` / `canSeeLoans` from the rows above on every scope, and
  `shape(template, raw, caps)` adds `loans` / `payroll` to ANY template exactly when the cap is the boolean `true` (a template alone never shows them; a cap adds only those two
  blocks). So an HR Approver alone on a staff scope sees the loans block (company-wide counts and loan rows; the rest of the page stays their own scope), a payroll role sees
  the payroll block. The kit draws them under the person's own view (`MoneyExtra`). Payroll amounts are not read.
- **Live check of money roles (1 Jan 2027).** The token keeps a role up to about an hour after it ended. For a caller who gets a money block by a ROLE code (not the owner
  list, not the look-only login) the function confirms the token's codes against the live assignment records first: `role-access.js liveCodes` (the same query
  `byRecords` uses; `byRecords` now calls it). Only the codes the records confirm open a money block (`moneyCodes` into `decideScope`); an unreadable record confirms
  nothing, so no money block and the rest of the dashboard still renders. The scope itself (owner / ops / tier) still comes from the token, so a stale `own` or `opm`
  token keeps its WIDE SCOPE until it refreshes; only money is live (open point). Verified: tests/dash-summary.test.js "a role that ended" fails against the previous
  head (token-only gave the block), and `dev/emulator/dash-summary.js` shows it over real emulators.
  **Cost:** one extra Firestore read per such caller per call, cached or not. The 2-minute cache is kept for the heavy reads, but every hit re-asks the money question
  (`callerMoney`) and compares it with the answer stored in the entry (`mk`); a role that ended, was given, or a refreshed token without the code drops the entry and the
  answer is rebuilt. Callers with no money code, and owner-list callers, cost no extra read.
- Everyone else: the tier from the designation (`TIER_PHRASES`, approved ladder) decides. A head or lead gets the `reportsTo` branch (self plus everyone below;
  same rules as the HRM portal's hierarchy: an employee id beats a username, per loop the lowest-id member's link is dropped, 8 levels with the top = 1,
  inactive people dropped) when anyone reports to them, else their own department. A caller whose own chain is broken (in or below a loop, or deeper than 8)
  gets no branch: department/self, never wider. Senior, staff, helper, and any missing or inconsistent input: self only. The CSR, CSR Lead, Support Lead and
  Account Manager titles are not in the table, so they are Staff (self scope).
- A title that claims more than the roles allow (an Operations Manager title without `opm`, Co-founder without Owner) is lowered to department head, never raised.
  The role decides, not the title: `opm` on a staff title is still ops scope (it needs an employee record; without one the person is self).
- **No role record: fail closed.** No codes and not on the owner list means the scope the tier gives and NO money block. Labels (`bnd`, `fac`), made-up codes
  and a claim that is not a list count as no codes.
- Approver lines on a request ("Approver: Owner or Operations Manager") name roles from the role table, never people.
- `shape(template, raw, caps)` builds the response from a per-template allow-list; a field not listed can never leave.

## Phase 2: the screen (flag off, made-up data only)
A kit screen, `Dashboard`, in `ui-kit/` (view only; the legacy page keeps every write; nothing is wired yet). Files:
- `ui-kit/src/screens/Dashboard.tsx` (shell: greeting, Review notes switch, scope strip) and `ui-kit/src/screens/dashboard/` (`parts.tsx` cards and
  empty state, `charts.tsx` recharts blocks, `hr.tsx` requests / late / hiring / announcements, `views.tsx` one component per view, `types.ts` the model).
- `ui-kit/src/logic/dashboard.js`: the plain rules, tested by `tests/kit-dashboard.test.js`: which view a scope gets (`viewFor`), scope text
  (`scopeLabel`), "Hidden from you" lists (`HIDDEN`), how a tile value is read (`tileState`, `countView`), request / department / late / roll rows,
  the Karachi greeting. The screen decides nothing about who sees what; the function's allow-list does.
- Views (12): owner, ops (Operations Manager), qc, cutting, fulfil, support, store, sales, design, staff, helper, plus `team` for any other head or lead.
  `viewFor` reads `scope.template` (owner / ops / head / lead / staff / helper / self); heads and leads pick the department view from `scope.department`;
  a self-scope designer or marketing person is picked by `me.designation`.
- A tile that is `{unavailable:true, why}`, or missing from the response, draws "Not available yet" with the reason and no number.
- `model.ext` holds the department tiles. Since phase 2b the function fills part of it (see "Phase 2b"); a key it does not send draws "Not available yet" with the reason from `ext.unavailable[key]`.
- Buttons (Review, Approve, Decline, Pass, Move on, tick) only call the `onAction` prop. In this phase the legacy page's `dashKitAction` does nothing.
- **Mount and flag:** `js/dash-kit.js` (`dashKitShow`), called from the `dashboard` branch of `renderPage` in `js/shared.js`. The flag is
  `DASHK_PILOT_USERS` (empty) AND the kit's own `KIT_PILOT_USERS` (empty). Flag off: returns false before any fetch, the old `renderDashboard()` is drawn
  unchanged. Flag on: GET `/.netlify/functions/dash-summary` with the ID token, then `kitMount(host, 'Dashboard', {model, onAction})`; any failure draws the old page.
- **Preview on made-up data:** `ui-kit/src/screens/dashboard/fixtures.ts` (invented people, all views; dev only). `cd ui-kit && npm run preview` builds the kit
  and the fixtures bundle (`ui-kit/dev/.out/`, git-ignored) and serves `http://localhost:5174/dev/preview.html?role=owner&theme=dark&notes=1`, which loads the
  PRODUCTION kit build and has a "Viewing as" select. Nothing in `src/` imports the fixtures, so `/kit/` does not contain them (a test and the browser run check).
- **Browser checks:** `node dev/emulator/dashboard-screen.js` (every view, 1280 and 360, light and dark, overflow, console, empty states, buttons; no emulator needed);
  `node dev/emulator/dashboard-flag.js` (legacy page flag off / on / function failing, against the Auth and Firestore emulators; the function's answer is stubbed locally).
- Dependency added: `recharts` (the stock shadcn `chart`, `tabs` parts are in `ui-kit/src/components/ui/`).

## Phase 2b: real `ext` (branch claude/project-thread-v26mw4)
- **Code:** `netlify/lib/dash-ext.js` (ports, no `js/*` edits), wired in `dash-summary.js` (`trendBlock`, `stockBlock`, `requestItemsOf`); allow-lists in `dash-scope.js` (`EXT_KEYS`, `EXT_SPEC`, `extKeys`).
- **Keys per template:** owner/ops: `attendance14`, `late14`, `requestItems`, `unavailable`. head/lead: `requestItems`, `unavailable` (+`stock` only for a Store department). staff/helper/self: `requestItems`.
- **attendance14 / late14:** per-day tally ported from `js/hrm.js _computeAttendanceRange` (about 2104-2160). Up to 14 RTDB days, one corrections range, one leave range. Past days cached 30 min in memory; a day whose read failed is omitted; failure marks the key unavailable.
  `tests/dash-ext.test.js` runs the original function in a node vm beside the port on the same fixtures.
- **stock:** `js/fabric.js` (`_fabAlertLevel`, `_dsAlertLevel`, `fabTrimAlertsCard`) and `js/store.js` (`getStatus/getBalance/_thresholdOf`); capped at 24 rows; a full read page makes it unavailable.
- **requestItems:** attendance, shift (waiting), leave, advance/loan (pending; loans only for loan-permitted callers), newest first, at most 25 per source. Fields `id, type, who, dept, text, when, approver, at`; no employee id, no free-text reason or note. Loan ids are hashed. Scoped like the counts (own / branch / all).
- **Unavailable with a reason:** QC pass rate, defects, QC lots (no such computation exists in `js/qc-*.js`), cutting plan, dispatch, courier performance, late orders (45-day window), holds by reason, and the rest listed in `UNAVAIL_BY_VIEW`.
- **Chart code is a separate script:** recharts lives in `kitcharts-[hash].js` (global `GRVYKitCharts`), listed as `charts` in `kit/manifest.json` and fetched by `chart-slot.tsx` only when a chart card is drawn. A failed load shows a message; the rest of the screen stays. `js/kit-mount.js` is unchanged.
  First-load kit JS (gzip -9): 307,118 before, 190,614 after (raw 1,057,372 to 641,915); chart script 127,147 gzip (444,764 raw), fetched on chart screens only.
- **Real-response screenshots:** `DASH_DUMP_DIR=/tmp/dash-real` with the emulator run of `dev/emulator/dash-summary.js`, then `node dev/emulator/dashboard-screen.js --real /tmp/dash-real --real-shots DIR`.

## Next
- Orders late, not built. Source idea: one small summary document per day, written by a scheduled function, holding late count, on-hold count and due-date buckets. The dashboard reads that one document instead of the 45-day window.
  It needs one read rule and a rules publish, so it waits for that.

## Loan Approve (switch off, Dec 2026)
- Server: for loan rows built from a pending `loans` document (the collection the command `loan.approve` in `netlify/functions/cmd-loan-approve.js` decides), `dash-ext.loanApprove` adds `approve: {loanId, amount, version}`: raw id, the requested principal (a whole number, as the command compares it) and `loanVersion(loan)` imported from `netlify/lib/cmd-loan-approve.js` (one function, no copy). Only when the caller has `canSeeLoans`, is not previewing ("Viewing as") and not acting as someone. `dash-scope.shape` passes `approve` only for owner/ops templates with `caps.canApproveLoans === true` (fail closed). Rows with no calculated figures, or already decided, get none.
- Two queues, counted and listed apart (Dec 2026, owner decision): `loans.loans` = pending `loans` documents, label "Loans waiting for approval", rows `type: 'loan'`, Approve when allowed; `loans.loanRequests` = workers' own `loan_requests` documents, label "Loan requests from workers", rows `type: 'loanRequest'`, Review only, never `approve`. The screen draws two labelled groups; the count rows carry the two labels. Both keys are in the owner/ops allow-list only (`LOANS` in `dash-scope.js`) and need `canSeeLoans`; head, lead, staff, helper never see either.
- **Dedupe (hypothesis, unverified).** `hrm-portal/src` has NO code that turns a `loan_requests` document into a `loans` document: the worker writes `loan_requests/{employeeId}` (`stores/loans.ts requestMine`, `logic/loanOffer.ts loanRequestDoc`, status `pending`, `id: 'req-<employeeId>'`), the portal's Loans page (`views/Loans.vue`) lists and decides only `loans`, and no `requestId` / `source` field exists on a loan. So the link field and the status a request gets after conversion could not be determined from code. Safest rule used (`dash-ext.loanRequestsLeft`): a request is listed only if its status is exactly `pending` AND no loan refers to it, where "refers" = a loan names it in `requestId`, `loanRequestId`, `sourceRequestId`, `fromRequest` or `source` (request doc id, its `id` field, or `loan_requests/<id>`; these field names are guesses, none is written today), or a pending loan has the same `employeeId`, `principal` and months. Not covered: a request already turned into an ACTIVE loan whose request document still says `pending` and carries no reference (only pending loans are read). Confirm with Afnan how requests are decided today.
- Approve safety: `approve` is attached only when the caller is not previewing or acting, `canSeeLoans`, AND `staff_roles/{uid}` (default database, the same lookup `cmd-loan-approve.js` does) passes the command's own `authorize()` (`mayApproveLoans`: owner or hr_approver, status active, not disabled). Missing, unreadable or refused document = no `approve`, the row keeps Review. The answer is cached per caller for the function's 2-minute cache.
- **Open decision for Ammar and Afnan.** The loan command still reads `staff_roles/{uid}` (`design/policy/policy.js`, seeded by hand, nothing writes it) while the dashboard reads the roles build. Approve shows only when BOTH agree (the loans row of `ROLE_ROWS` AND the command's own `authorize()`), so a person with the role but no `staff_roles` document sees Review, never Approve. Either the command moves to the roles build's helper, or `staff_roles` becomes something the grant function writes. Not done here; the dashboard never reads `staff_roles` itself, it only calls the command's `authorize`.
- Kit: `js/dash-kit.js` `DASHK_LOAN_APPROVE = false`; off means the screen is handed no approve props and every row shows Review (the old no-op Approve and Decline buttons on rows are gone). On: Approve, one confirm step, POST with the user's own ID token, one request id per attempt reused on retry, short messages per outcome (`src/logic/dashboard.js`, `loan-approve.tsx`). Outcome mapping: `NOT_ALLOWED` is treated like `OFF` ("Not switched on yet" plus the Review link, not an error: the command's role list is not seeded yet); `SELF_APPROVAL` stays "You can't approve this one" plus Review. Decline is the Review button.
- Tests: `tests/dash-ext`, `dash-scope`, `dash-summary`, `kit-dashboard`; `dev/emulator/dash-summary.js` (real command, emulators) and `dev/emulator/dashboard-screen.js`.

## What waits
- `reportsTo` on employee records (hierarchy thread). Until it is filled, heads and leads get their own department.
- Per-department templates on the server (QC, Fulfilment, Support, Cutting, Store, Sales and Marketing, Design) and the `ext` tiles still marked unavailable.
- Wiring the buttons (every write stays in the legacy page), the kit deploy step (netlify.toml, CI), and turning a flag on for a pilot.

## When PR 324 lands (loan command moves from `staff_roles` to the assignment table)
Read-only look at origin/claude/project-thread-m6qcb5 (base claude/roles-2-table-and-log), not merged. What changes for the command: `authorize` keeps its name and shape
(`loanApproveCommand(rules).authorize(user)`, `mayApproveLoans`), but `user` is no longer the `staff_roles` document: it is `fromAssignments(await roles.liveRolesOf(admin, admin.firestore(), uid, now))`
(new exports: `fromAssignments`, `CODE_TO_ROLE` in design/policy/policy.js; `liveRolesOf` in netlify/lib/roles-server.js). Codes map own -> owner, hra -> hr_approver (mgr, str, qcm, qcc too);
`opm` never approves. The self-approval test uses employee ids on the assignments.
Dashboard lines to change, in `netlify/functions/dash-summary.js` only:
1. the `require` of `loanApproveCommand` (line 24): add `const roles = require('../lib/roles-server.js'); const { fromAssignments } = require('../../design/policy/policy.js');`
2. `commandAllows` (lines 182 to 192, comment included): replace the `staff_roles/{uid}` read by `const live = await roles.liveRolesOf(admin, admin.firestore(), uid, Date.now()); return loanApproveCommand(null).authorize(fromAssignments(live)) === null;` (keep the try/catch: any error = false). `liveRolesOf` also reads Auth and `user_accounts`, so it is 2 more reads than today for a caller who may see loans, uncached; it can share the live-record read with `callerMoney` if both are done once (open choice).
3. the call at the end of the handler (`approveOk`, line 498) stays as it is.
No change in dash-ext.js or dash-scope.js (the `approve` attach in `requestItemsOf` and the `shape` rule only look at `approveOk` and `canSeeLoans`).
Tests to change: tests/dash-summary.test.js "loan queues" (the `staff_roles` seeds U-MU/QA become role_assignments records; an hr_approver record is `code: 'hra'`; "disabled"/"inactive" cases become a closing or ended record, a disabled Auth user, a `user_accounts` status other than active), and the `staff_roles` seeds in dev/emulator/dash-summary.js (lines near "loan Approve" and "role-only owner"). Effect on screens: the open decision above (the two lists disagree) goes away: an HR Approver sees Approve exactly when the loans block says they hold the role.

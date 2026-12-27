# Role dashboard: scope and `dash-summary` (phase 1, Dec 2026)

Data only. No screen, no rules change, nothing switched on. Files: `netlify/functions/dash-summary.js`, `netlify/lib/dash-scope.js`,
`netlify/lib/dash-tiles.js`, tests `tests/dash-scope.test.js`, `tests/dash-summary.test.js`, `tests/dash-tiles.test.js`, emulator script `dev/emulator/dash-summary.js`. Plan: `/mnt/project-files/dashboard/BUILD-PLAN.md`.

## The function
`GET` or `POST /.netlify/functions/dash-summary` with `Authorization: Bearer <Firebase ID token>`.
- Identity comes only from the verified token: `empId` claim, else the username part of the email in `employees` (read with
  `hrmFirestore(admin)`). Query and body fields that try to set scope, empId or department are never read. An act-as token is the
  employee being acted as (logged); an expired one is 401.
- `previewRole` (`owner|ops|head|lead|staff|helper`, plus `previewDepartment` for head and lead) is honoured only for a verified owner who is not
  acting, and each use is logged (uid, role).
- Errors: 401 no or bad token, 403 no active employee record (non-owners), 405, 500 with a generic message.
- Cache: in memory, 2 minutes, key = uid + acting + preview. Every call, cached or not, verifies the token with the revocation check
  (`verifyIdToken(token, true)`). A cache hit for a non-owner also re-reads that person's `employees` document: inactive or missing is
  403 and the entry is dropped; a changed designation, department, `reportsTo` or username drops the entry and the answer is rebuilt.

Response: `{scope:{kind,template,department,tier}, generatedAt, me, attendance, requests:{attendance,shift,leave}, announcements,
hiring, tiles, loans, payroll}`, each block present only if the template allows it. A source that fails or is not built yet is `{unavailable:true}`.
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
- Owner email: all. Operations Manager tier AND Mustafa's email: all departments except Management. Head or lead: the `reportsTo`
  branch (self plus everyone below, by employee id or username, cycle-safe, depth 8) when anyone reports to them, else their own
  department. Senior, staff, helper, and any missing or inconsistent input: self only.
- A designation that claims more than the email allows (an Operations Manager title on another email, Co-founder on a non-owner) is lowered to
  department head, never raised.
- Payroll and loan blocks need the email check (owners plus Mustafa, the same list as `isHrmExcuser()` in `firestore.rules`, held equal
  by a test) AND the owner or Operations Manager tier. Payroll amounts are not read in phase 1.
- `shape(template, raw, caps)` builds the response from a per-template allow-list; a field not listed can never leave.

## What waits
- `reportsTo` on employee records (hierarchy thread). Until it is filled, heads and leads get their own department.
- Per-department templates (QC, Fulfilment, Support, Cutting, Store, Sales and Marketing, Design).
- The screen and its flag (phase 2).

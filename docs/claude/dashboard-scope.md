# Role dashboard: scope and `dash-summary` (phase 1, Dec 2026)

Data only. No screen, no rules change, nothing switched on. Files: `netlify/functions/dash-summary.js`, `netlify/lib/dash-scope.js`,
tests `tests/dash-scope.test.js`, `tests/dash-summary.test.js`. Plan: `/mnt/project-files/dashboard/BUILD-PLAN.md`.

## The function
`GET` or `POST /.netlify/functions/dash-summary` with `Authorization: Bearer <Firebase ID token>`.
- Identity comes only from the verified token: `empId` claim, else the username part of the email in `employees` (read with
  `hrmFirestore(admin)`). Query and body fields that try to set scope, empId or department are never read. An act-as token is the
  employee being acted as (logged); an expired one is 401.
- `previewRole` (`owner|ops|head|lead|staff|helper`, plus `previewDepartment` for head and lead) is honoured only for a verified owner who is not
  acting, and each use is logged (uid, role).
- Errors: 401 no or bad token, 403 no active employee record (non-owners), 405, 500 with a generic message.
- Cache: in memory, 2 minutes, key = uid + acting + preview. A deactivation can take up to 2 minutes to show.

Response: `{scope:{kind,template,department,tier}, generatedAt, me, attendance, requests:{attendance,shift,leave}, announcements,
hiring, tiles, loans, payroll}`, each block present only if the template allows it. A source that fails or is not built yet is `{unavailable:true}`.
Sources: RTDB `attendance/{PKT day}` (self scope reads only the caller's own k40 path); Firestore (HRM handle) `employees`,
`attendance_requests` and `shift_requests` (status `waiting`), `leave_requests`, `advance_requests`, `loans` (`pending`), `job_openings`
(`Open`), `announcements`; default DB `order_holds`. Every query has a limit. Not built yet (`unavailable`): late arrivals, orders late, PO
stages, QC, courier, payroll amounts.

## How scope is decided (`dash-scope.js`)
- Designation text maps to a tier (Co-founder, Operations Manager, Department Manager, Team Lead, Senior Staff, Staff, Helper) through a
  hard-coded phrase table. Unknown text and any unlisted "manager" is Staff.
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
- Per-department templates (QC, Fulfilment, Support, Cutting, Store, Sales and Marketing, Design), and the tiles above.
- The screen and its flag (phase 2).

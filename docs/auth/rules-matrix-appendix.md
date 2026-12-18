## Where the sensitive fields live (read from the code, 17 Dec 2026)

Line numbers are for this branch; verify before relying on them after other edits. "Rules" = `firestore.rules`.

| Collection | Sensitive fields | Written by (code) | Rules (read / write) |
|---|---|---|---|
| `employees` | `basicSalary`, `paygrade*`, `payType`, `payCycle`, `onPayroll`, `bankAccount`, `cnic`, `phone`, `address`, `status`, `advanceBalance`, `loanBalance`, `loanMonthlyDeduction`, `purchasingDeduction`, `username` (the login link), `k40UserId`; owner-only piece keys `referenceIncome*`, `cutMasterAlias` | Form inputs `js/hrm.js:832-851` (salary 835, K40 id 837, phone 838, CNIC 841, bank 842, advance/loan shown read-only 846-848); the saved object `js/hrm.js:898-915`; advance/loan figures set by advances and loans code, never typed (`js/hrm.js:935-936`); piece keys `js/piece-rates.js:46-47` | `firestore.rules:846-856` (read: QA, owners, managers, or the person's own record via `username` or the `empId` claim, `:842`; write: owners and managers, a manager may not touch own pay keys `:821`) |
| `payslips` | `basicSalary`, `monthlyBasic`, `grossSalary`, `advanceDeduction`, `loanDeduction`, `purchasingDeduction`, `totalDeductions`, `netPayable`, `employeeId`, `employeeName`, `paidVia` | `js/payroll-core.js:914-930` (the slip object), `js/payroll-individual.js` (approve, pay), `js/payroll-history.js:413-430` (earlier payments) | `firestore.rules:931-` (read: QA, owners, managers, own slips via `empId` claim or linked username, `:925`; write: owners and Mustafa) |
| `loans` | `totalAmount`, `monthlyDeduction`, `remainingBalance`, `paymentHistory`, `employeeId` | `js/hrm.js:4956-4966`, `js/loans-policy.js:213` | read owners and managers; write owners, narrow Mustafa grant (`lnMustafaUpdateOk`) |
| `advance_requests` | `amount`, `reason`, `employeeId`, `status`, `paidVia` | `js/hrm.js:4585-4592` | read and write owners and managers (`isOM()`) |
| `payroll_runs` | whole-month payroll totals | `js/payroll-core.js` run builder | read owners and managers; write owners |
| `pay_rates` | piece-rate card | `js/piece-rates.js:215-278` | read owners and Mustafa; create owner; void narrow |
| `staff_directory` | name, department, designation, grade only (deliberately no pay, no CNIC) | `js/staff-directory.js:67-79` (`sdEntryFor`), written `:106` | read owners, Mustafa, fulfilment; write owners and managers with `sdMirrors` |
| `increment_logs`, `policy_change_log`, `employee_exits`, `leave_requests`, `attendance_*`, `overtime_approvals` | salary history, exit and leave records | `js/hrm*.js` | owners and managers (see the matrix rows) |
| `hrm_notifications` | free text that can carry amounts: advance approved or rejected with the PKR figure (`js/hrm.js:4609, 4644, 4663`), new loan with total (`js/hrm.js:4971`); addressed by `forUser` / `forRole` | `_hrmNotify` `js/hrm.js:4262-4284` and about ten other modules | read only by the person or role a row is addressed to (`hnMine`), plus the two owners; any signed-in account may still create a row for someone else; the addressee may change only `readBy`; owners delete (18 Dec 2026 lockdown, `firestore.rules` `match /hrm_notifications`). The bell asks with `where('forUser','==',me)` and `where('forRole','==',group)` (`_hrmLoadMyNotifs`, `js/hrm.js`) |
| `user_profiles` | photo, display name, job title, department (no CNIC, by design); `username` is free text the owner of the doc writes | `js/profile.js` | read any signed-in; write only the doc whose id equals your uid (`firestore.rules:1769-1785`) |
| `user_accounts` | `username`, `role`, `employeeId`, `k40Id`, `status`, `fingerprintAllowed`, `payBlockedUntil` | `netlify/functions/signup-activate.js:96-100` (Admin SDK only) | read own doc only; **no client write** (`firestore.rules:1800-1803`) |
| `signup_requests` | `cnicLast6`, `mobile`, `machineId`, `flags` (match result), hashed code, `username`, `role`, `employeeId` | `netlify/functions/signup-request.js`, `signup-admin.js` (Admin SDK only) | **nobody**: `allow write: if false`, no read rule (`firestore.rules:1797-1799`) |

Not found in the client: any field named `salary` outside `basicSalary` / `monthlyBasic`; no `bank`/`cnic` field on `payslips`, `staff_directory`, `user_profiles` or `hrm_notifications` (checked by reading the writers above, not by scanning production data).

## Where roles live and who can write them

| Place | What it holds | Who can write it |
|---|---|---|
| `USER_DEFS` in `js/auth.js:12` | the 16 original logins and their `role` (owner, manager, store, worker, viewer, packing, fulfillment, creator_content_ops_lead, csr_lead, designer, qa) | nobody at run time: it is source code, changed by a commit and a deploy |
| `ROLE_TEMPLATES` in `js/auth.js:61` and `netlify/lib/signup-core.js` | the five ordinary-staff roles a sign-up may be given (worker, viewer, store, packing, fulfillment); never owner or manager | source code (a test keeps the two lists equal) |
| `user_accounts/{uid}` (Firestore) | `role`, `employeeId`, `username`, `status` of a sign-up account; the session is built from it (`js/auth.js:94-103`, `:227`) | only `netlify/functions/signup-activate.js:96` (Admin SDK); rules say `allow write: if false`. The owner chooses the role at approval in `signup-admin.js` (stored on the request) |
| Firebase Auth custom claims `{role, empId, k40}` | what rules can see about a sign-up account; the rules read ONLY `empId` (`firestore.rules:844, 928`); the `role` claim is only cross-checked by the client (`js/auth.js:85`) | only the Admin SDK: `setCustomUserClaims` at `signup-activate.js:95`. A browser cannot set a claim. |
| Owner / manager / fulfilment / QA identity in the RULES | by EMAIL address (`isOwner`, `isManager`, `isMustafa`, `isFulfil`, `isQa`, `firestore.rules:34-60`) and, for QA, the fixed uid | the rules file itself; Ammar publishes |

Consequence worth stating plainly: a sign-up account can never be an owner, manager, Mustafa, fulfilment or QA in the rules, whatever role the owner picks, because the rules decide by email and the sign-up email is `<username>@groovy.op` with usernames limited by `RESERVED_USERNAMES` (`netlify/lib/signup-core.js`). The role chosen at approval only changes the client menu.

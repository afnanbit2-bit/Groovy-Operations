# Private employee record: split design and migration

Status: design plus migration scripts. Written 17 Dec 2026 against the working tree at `87b6090`. Line numbers below were read
from the files that day and will drift; grep the field name before editing.

**What this task did NOT do.** No client code was changed (`js/hrm.js` is Afnan's file, the payroll files are shared) and
`firestore.rules` and `netlify/*` were not touched. Phase B below is a separate, reviewed PR. Nothing was run against live
Firebase; the scripts were tested against an in-memory fake and the Firestore emulator only.

## 1. What is sensitive, and who reads it

Source of the list: the employee form and profile (`js/hrm.js:835-848` form, `:679-692` profile), the save payload
(`js/hrm.js:903-910`), the rule that already guards the "own record" (`firestore.rules:821-825`, `empSelfKeys`) and the
owner-only piece keys (`firestore.rules:810-812`, `pieceOwnerKeys`). Moved to `employee_private/{employeeId}`
(`tools/migrations/lib/private-fields.js`):

| field | written at | read at |
|---|---|---|
| `basicSalary` | `js/hrm.js:903` (form), `:1110` (increment) | `js/hrm.js` (49 lines, e.g. `:217-225`, `:324`, `:358`, `:567`, `:688`, `:943`, `:2330-2374`, `:2938`, `:4059`), `js/payroll-core.js:125,707,712,919`, `js/payroll-history.js:413,414,590`, `js/payroll-policy.js:337`, `js/payslip-screen.js:443`, `js/hrm-shifts.js:479,598`, `js/hrm-exit.js:798,962`, `js/piece-rates.js:593`, `js/policy-engine-c.js:100`, `js/print-engine.js:2045`, `js/hrm-cleanup.js:326` |
| `cnic` | `js/hrm.js:909` | `js/hrm.js:680,841,882-884,981`, `js/hrm-cleanup.js:167`; SERVER: `netlify/lib/signup-core.js:155` (sign-up matching, via `netlify/functions/signup-request.js:58-66`) |
| `bankAccount` | `js/hrm.js:910` | `js/hrm.js:682,842,980`, `js/hrm-cleanup.js:167` |
| `advanceBalance` | `js/hrm.js:3407` (slip paid, tx), `:4599`, `:4638` (tx), `:4759` (clear all, batch); `js/payroll-individual.js` and `js/payroll-history.js` transactions | `js/hrm.js` (31 lines, e.g. `:222,310,689,846,1250,1335`), `js/hrm-exit.js:251,531,568,668,721,799,962`, `js/payroll-core.js:778,801`, `js/payroll-individual.js:477,579`, `js/payroll-policy.js:468`, `js/payslip-screen.js:333` |
| `loanBalance` | `js/hrm.js:3407`, `:4967`; `js/loans-policy.js:294` | `js/hrm.js` (16 lines), `js/hrm-exit.js` (same lines as above), `js/loans-policy.js:28,294`, `js/payroll-core.js:780,802`, `js/payroll-individual.js:477,579`, `js/payroll-policy.js:450`, `js/payslip-screen.js:333` |
| `loanMonthlyDeduction` | `js/hrm.js:4967,5005,5020,5092`; `js/loans-policy.js:294,443` | `js/hrm.js:223,691,848,932,936,1336,1393,2344`, `js/payroll-core.js:573,576,579,781`, `js/loans-policy.js:29,124` |
| `purchasingDeduction` | `js/hrm.js:3818` (new slip) | `js/hrm.js` (23 lines), `js/payroll-core.js:464..926`, `js/payroll-history.js:427`, `js/payroll-individual.js:589`, `js/payslip-screen.js:322,634,641`, `js/policy-engine-c.js:175,176` |
| `referenceIncome`, `referenceIncomeBasis`, `referenceIncomeWeeks`, `referenceIncomeFromSlips`, `referenceIncomeSetAt`, `referenceIncomeSetBy`, `referenceIncomeNote` | `js/piece-rates.js:714-715` (tx) | `js/piece-rates.js:519-521,593,658` |

**Who reads them today (verified in code):**
- Owner and manager screens: the Employees list, profile and form (`js/hrm.js:526-692`, `:835-848`), Payroll, Advances, Loans, exit settlement (`js/hrm-exit.js`). `_hrmReadsAll()` is `session.role` owner or manager (`js/hrm.js:48`); the rules agree (`firestore.rules:846-848`: `isOM()` or the own record).
- **Own record (any role):** a worker, or a manager looking at themselves, sees their OWN `basicSalary` and `advanceBalance` on the home widget (`js/hrm.js:217-225` estimate, `:310` advance row, `:324` estimated salary, `:358` manager card) and in the payslip screen (`js/payslip-screen.js:333,443`). The record is loaded by `_hrmReadOwnEmployees()` (`js/hrm.js:51-57`) through the own-record rule, so `employee_private` needs the SAME own-read rule (it has one, see `split-proposed-rules.md`).
- Server, Admin SDK: sign-up matching reads `employees.cnic` (`netlify/lib/signup-core.js:155`).

**Deliberately NOT moved** (decision flagged for Ammar in section 7): `phone` and `address` (shown on the profile; sign-up matching also uses phone, `signup-core.js:156`), `paygrade*` (shown to the person, mirrored to `staff_directory`, `firestore.rules:983`), `payType` / `payCycle` / `onPayroll` (decide which screens apply, no amounts), `advanceClears` (a history list of clears with amounts, read at `js/hrm.js:3165`), `name`, `department`, `designation`, `status`, `k40UserId` (attendance key), `username`.

**Not covered by this split, but also holding salary figures:** `payslips` (every slip carries `basicSalary`, readable by its person, `firestore.rules:931`), `employee_exits` (settlement copies `advanceBalance` / `loanBalance`, `js/hrm-exit.js:799`), `loans` / `advance_requests` documents, `payroll_runs`, `increment_logs`. Those are already owner/manager-only or own-only; moving them is a different job.

## 2. Target shape

`employee_private/{employeeId}` (same id as `employees/{employeeId}`):
```
{ basicSalary, purchasingDeduction, referenceIncome*, cnic, bankAccount, advanceBalance, loanBalance, loanMonthlyDeduction,
  migration: { from:'employees', schema:1, copiedAt, copiedBy [, refreshedAt, refreshedBy] },   // script-written
  updatedAt, updatedBy }                                                                         // client-written
```
Only fields that exist on the employee doc are copied (a missing field stays missing; `0` and `''` are real values). Read: owners,
managers, and the person themself (empId claim, or username link). Write: owners; managers for anyone but themselves;
`referenceIncome*` owner-only. Exact rules: `docs/auth/split-proposed-rules.md` (tested in the emulator).

## 3. Phases

Every script: dry run by default, `--apply --confirm-project=<id>` to write, a report folder, a write log, idempotent.
`node tools/migrations/split-employee-private.js <copy|verify|remove-old|rollback> --project <id>`.

| phase | what | command | changes | stop and look at |
|---|---|---|---|---|
| A copy | create `employee_private/{id}` from `employees/{id}`, keep the originals | `copy` | adds docs only | `summary.md`: creates = docs with private fields; "differs-left-alone" must be 0 on a first run |
| (rules step 1) | publish the `employee_private` rule block | Console | adds a collection | nothing yet reads it |
| B dual-read, dual-write | client PR (section 4): read private first, fall back to `employees`; write BOTH | deploy | client only | a normal day of payroll; no permission errors in Monitor |
| C verify | compare every doc, every field, by salted hash | `verify` | nothing | exit code 0 and "every doc matches". Re-run `copy --refresh` first if dual-write was off for a while |
| D remove old | delete the 14 private fields from `employees/{id}`, only where the private doc matches | `remove-old` (needs `--confirm-remove-old` and `--backup-dir` of a fresh verified backup) | removes fields | only after Ammar's go AND the server change (section 5) AND the client no longer needs the fallback |
| (rules step 2) | refuse private keys on `employees` | Console | tightens | after D |
| E rollback | put fields back on `employees` | `rollback` (from `employee_private`) or `rollback --from-backup <dir>` | adds fields | restores only missing fields; `--overwrite-differing` and `--drop-private` are opt-in |

Safety properties (all covered by `tests/migrations-split.test.js`): `copy` never touches `employees`; `verify` writes nothing
and exits 2 on any mismatch; `remove-old` skips (and reports) any doc whose private copy differs, refuses without the
explicit flag and a same-project backup younger than 24 h that contains both collections; `copy -> remove-old -> rollback` gives
back every employee doc exactly; no report holds a value (verify prints 10-hex HMAC hashes with a random per-run salt, so a
salary cannot be looked up from the report).

**Rollback by phase.** A: delete the `employee_private` docs (nothing reads them). B: redeploy the previous client; the
fallback means nothing else is needed. C: nothing to roll back. D: `rollback` (restores from `employee_private`), or
`restore.js --collection employees --from <backup>` for the pre-D state (overwrites, never deletes). Before D, the pre-D backup
IS the rollback; take it, verify it (`backup.js` verifies sha256 itself), and keep it.

## 4. Client changes needed for phase B (separate reviewed PR, NOT done here)

One merge point keeps the 100-plus read sites unchanged: after the employees are loaded, merge the private doc into each
employee object, private first, then the old field.

1. `js/hrm.js:63-77` `loadHRMData`: after `allEmployees=...`, load private data and merge. Owner or manager (`_hrmReadsAll()`): `getDocs(collection(db,'employee_private'))` in the same `Promise.all`, caught on its own (a refusal must not blank `allEmployees`; keep the `hrmEmployeesLoadError` pattern). Worker or own-record: `getDoc(doc(db,'employee_private', id))` for the id found by `_hrmReadOwnEmployees` (`js/hrm.js:51-57`; `session.empId` or the username match at `:90`). Merge rule: for each of `PRIVATE_FIELDS`, `emp[f] = priv.hasOwnProperty(f) ? priv[f] : emp[f]`.
2. Every place that reads an employee INSIDE a transaction or by `getDoc` and then uses a private field must also read the private doc in the same transaction (a transaction cannot use the merged in-memory copy safely): `js/hrm.js:3320` (slip mark-paid), `:4627-4638` (approve advance), `js/loans-policy.js:225,261,419`, `js/payroll-individual.js:329,435`, `js/payroll-history.js:495-498`, `js/policy-engine-c.js:592-602` (regrade fingerprint reads `basicSalary`, `:100`), `js/piece-rates.js:627,696`, `js/hrm-exit.js:1037` (`alsoInTx` update), `js/hrm.js:1110-1114` (increment).
3. Every WRITE of a private field must write both docs in the same batch or transaction (phase B) and only `employee_private` afterwards (after D): `js/hrm.js:968` and `:991-993` (employee form save and create: split `data` into public and private halves; create uses one batch so the rules' `getAfter` check passes), `:1110-1114`, `:3407-3408`, `:4599`, `:4638`, `:4759`, `:4967-4968`, `:5005`, `:5020`, `:5092`; `js/loans-policy.js:294-307,443-444`; `js/piece-rates.js:714-717`; `js/payroll-individual.js` and `js/payroll-history.js` transactions that patch balances; `js/hrm-exit.js:1037` if its patch carries balances.
4. Deleting an employee (`js/hrm.js:1017`, `js/hrm-cleanup.js:394-400`) must also delete `employee_private/{id}` (owner only), or the private doc is orphaned (`verify` reports orphans).
5. `js/hrm.js:_hrmEmployeeFormError` duplicate-CNIC check (`:882-884`) compares against other employees' `cnic`; it works unchanged once the merge in step 1 fills `cnic` in.
6. Tests and fakes: `tests/hrm-fake-db.js` `hrmAllow` (add `employee_private`), the HRM test suites that seed `employees` with balances, `tools/qa-snapshot-lib.js:177` (mask or exclude `employee_private`), `sw.js` `CACHE_VERSION` bump.

Failure to watch: if the rules step 1 is NOT live when the client with dual-write ships, the extra write inside the transaction or
batch is refused and the WHOLE payment, advance or loan write fails. Publish the rules first.

## 5. Server changes needed before phase D (NOT done here; another agent owns these files)

- `netlify/lib/signup-core.js:155` matches a sign-up request to an employee by `digitsOnly(c.data.cnic).slice(-6)`; `signup-request.js:58-66` loads the candidates from `employees`. After D the `cnic` is gone from `employees`, so every sign-up CNIC match would silently fail ("no match" flags). Fix: read `employee_private/{id}` with the Admin SDK for each candidate and use `private.cnic ?? employee.cnic`. Phone matching (`:156`) is unaffected because `phone` stays.
- Anything else under `netlify/` was grepped for `basicSalary`, `bankAccount`, `.cnic`, `advanceBalance`, `loanBalance`, `referenceIncome`, `purchasingDeduction`: only the one hit above. `attendance-sync/` and `scripts/` have none (the K40 sync was not touched).

## 6. Gotchas found while reading the code

- The Realtime DB attendance tree is keyed by `k40UserId` (`js/hrm.js:100,132`), not by employee id, so neither the split nor the dedupe moves attendance. `k40UserId` stays public on `employees`.
- `employees` rules `empSelfOk` (`firestore.rules:826-830`) stop a manager editing their own pay keys. The same intent is carried to `employee_private` by `privMineAfter` in the proposed rules; test cases cover Mustafa on his own doc.
- `employees_archive` and `employee_id_map` (written by the dedupe) have no rules block, so clients are denied. `employees_archive` copies contain the private fields (it is a full copy). If the split removes the old fields from `employees`, the archive copies still hold them; run `copy` before the dedupe archive copies are made stale, or accept that the archive is an owner-only record. Decision below.
- Backups hold everything in clear text. `backups/` and `migration-reports/` are in `.gitignore`; `netlify.toml` publishes the repo root (`publish = "."`), so a backup folder committed by mistake would be served publicly. Keep them outside the repo or at least untracked.
- The `verify` hash is HMAC with a random salt per run, so two runs print different hashes for the same value. Compare within one report only.

## 7. Decisions for Ammar

1. Should `phone` and `address` move too? (Default: no.)
2. Should QA (the test harness) keep read access to private data? (Proposed rules: no.)
3. `employees_archive` copies contain full records including the private fields. Strip them (a one-line option in the dedupe is possible), or keep them as an owner-only vault? (Default: kept.)
4. Phase B ships dual-write inside payment transactions. Accept that risk window, or ship read-only dual-read first and keep writes on `employees` until D? (The second needs `copy --refresh` immediately before `verify` because writes keep landing on `employees` only.)

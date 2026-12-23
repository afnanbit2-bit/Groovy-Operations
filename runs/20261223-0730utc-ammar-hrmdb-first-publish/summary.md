## Firestore rules publish: OK

Published 8ffd81cf5a0fdd3ccd0ee2ffcbe9cc7f (50,668 B) at 2026-12-23T08:39:07.554971Z. Rollback file: ROLLBACK-live-20261223-0839utc-d41d8cd9.rules.

| | |
|---|---|
| request | `20261223-0730utc-ammar-hrmdb-first-publish` · Ammar's Claude (go-live thread, from his Mac) · First rules for the new empty HRM database hrm-db: firestore.hrm.rules snapshot, additive, no data yet, nothing reads it until cutover |
| live before | `d41d8cd98f00b204e9800998ecf8427e` · 0 B · released null by unknown (no ledger at hand) |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261223-0839utc-d41d8cd9.rules` |
| expected live | `d41d8cd98f00b204e9800998ecf8427e` |
| published text | `8ffd81cf5a0fdd3ccd0ee2ffcbe9cc7f` · 50,668 B · 7,178 nodes |
| lines | +1034 / -0 |
| match blocks | live 0, result 34, added 34, missing 0, waived 0 |
| previewed | `8ffd81cf5a0fdd3ccd0ee2ffcbe9cc7f` on live `d41d8cd98f00b204e9800998ecf8427e` at 2026-12-23T08:37:34.244Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (1412 min old) stale |
| live after | `8ffd81cf5a0fdd3ccd0ee2ffcbe9cc7f` · projects/groovy-gatepass/rulesets/a78e423f-f3f9-4b76-9562-2e5a5b50d1e4 · released 2026-12-23T08:39:07.554971Z |

Added blocks:
- `/databases/{*}/documents`
- `/databases/{*}/documents/hrm_policies/{*}`
- `/databases/{*}/documents/hrm_policy_public/{*}`
- `/databases/{*}/documents/hrm_discounts/{*}`
- `/databases/{*}/documents/increment_logs/{*}`
- `/databases/{*}/documents/employees/{*}`
- `/databases/{*}/documents/payroll_runs/{*}`
- `/databases/{*}/documents/payslips/{*}`
- `/databases/{*}/documents/staff_directory/{*}`
- `/databases/{*}/documents/employee_purchases/{*}`
- `/databases/{*}/documents/pay_rates/{*}`
- `/databases/{*}/documents/piece_paid/{*}`
- `/databases/{*}/documents/hrm_public/{*}`
- `/databases/{*}/documents/advance_requests/{*}`
- `/databases/{*}/documents/loans/{*}`
- `/databases/{*}/documents/policy_change_log/{*}`
- `/databases/{*}/documents/attendance_excuses/{*}`
- `/databases/{*}/documents/overtime_approvals/{*}`
- `/databases/{*}/documents/attendance_corrections/{*}`
- `/databases/{*}/documents/leave_adjustments/{*}`
- `/databases/{*}/documents/leave_requests/{*}`
- `/databases/{*}/documents/employee_exits/{*}`
- `/databases/{*}/documents/announcements/{*}`
- `/databases/{*}/documents/announcement_reads/{*}`
- `/databases/{*}/documents/kiosk_requests/{*}`
- `/databases/{*}/documents/job_openings/{*}`
- `/databases/{*}/documents/job_applicants/{*}`
- `/databases/{*}/documents/interviews/{*}`
- `/databases/{*}/documents/onboarding_tasks/{*}`
- `/databases/{*}/documents/shift_requests/{*}`
- `/databases/{*}/documents/attendance_requests/{*}`
- `/databases/{*}/documents/purchase_prices/{*}`
- `/databases/{*}/documents/loan_requests/{*}`
- `/databases/{*}/documents/loan_limits/{*}`

Warnings:
- node count not available (live not countable): compiled-size headroom unknown until the release is attempted

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-23 08:39:07 | Ammar's Claude (go-live thread, from his Mac) | 8ffd81cf5a0fdd3ccd0ee2ffcbe9cc7f | 50,668 | First rules for the new empty HRM database hrm-db: firestore.hrm.rules snapshot, additive, no data yet, nothing reads it until cutover | ROLLBACK-live-20261223-0839utc-d41d8cd9.rules |
```

## Firestore rules publish: OK

Published fe2e393aeebdf59b4bf81cce4387a39f (127,174 B) at 2026-12-29T06:35:42.131351Z. Rollback file: ROLLBACK-live-20261229-0635utc-86e04865.rules.

| | |
|---|---|
| request | `20261228-1405utc-ammar-hiring-qc-workreq-bridge` · Ammar's Claude · Hiring: both owners approve a request; Shahmeer gets Haris's QC rights; workers can send advance and loan requests (wish only); Bridge parcels read. Goes out with PRs 243, 210, 249 |
| live before | `86e04865d26b11e24a8a4e8e26fed361` · 124,494 B · 17,134 nodes · released 2026-12-28T08:53:37.948540Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261229-0635utc-86e04865.rules` |
| edits | #4 QC: Shahmeer worker at line 447 (-80 B, +104 B); #7 Bridge courier parcels read rule at line 754 (-47 B, +220 B); #6 worker requests advance and loan at line 758 (-106 B, +1765 B); #5 QC: Shahmeer floor at line 2004 (-87 B, +109 B); #1 hiring: joKeys at line 2971 (-438 B, +462 B); #2 hiring: joCreateOk joUpdateOk joOM joPend at line 3019 (-646 B, +1667 B); #3 hiring: job_openings create/update gate at line 3033 (-99 B, +93 B) |
| transform `shortnames` | 143,513 B -> 127,174 B · undefined lists -> sp() · helpers none |
| published text | `fe2e393aeebdf59b4bf81cce4387a39f` · 127,174 B · 17,541 nodes (+407, 2.38%; ceiling 19,300) |
| compiled size (calculated) | 235,459 B of 256,000 B (live now 230,295 B) · 20,541 B left |
| lines | +1120 / -1080 |
| match blocks | live 173, result 175, added 2, missing 0, waived 0 |
| previewed | `fe2e393aeebdf59b4bf81cce4387a39f` on live `86e04865d26b11e24a8a4e8e26fed361` at 2026-12-28T15:33:53.796Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (9929 min old) stale |
| live after | `fe2e393aeebdf59b4bf81cce4387a39f` · projects/groovy-gatepass/rulesets/ce885412-3b57-485e-802a-8cc0d41af60a · released 2026-12-29T06:35:42.131351Z |

Added blocks:
- `/databases/{*}/documents/bridge_parcels/{*}`
- `/databases/{*}/documents/loan_requests/{*}`

Warnings:
- [W] 2110:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-29 06:35:42 | Ammar's Claude | fe2e393aeebdf59b4bf81cce4387a39f | 127,174 | Hiring: both owners approve a request; Shahmeer gets Haris's QC rights; workers can send advance and loan requests (wish only); Bridge parcels read. Goes out with PRs 243, 210, 249 (patch on live 86e04865) | ROLLBACK-live-20261229-0635utc-86e04865.rules |
```

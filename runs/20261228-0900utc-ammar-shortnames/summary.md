## Firestore rules publish: OK

Published 86e04865d26b11e24a8a4e8e26fed361 (124,494 B) at 2026-12-28T08:53:37.948540Z. Rollback file: ROLLBACK-live-20261228-0853utc-bd7678c4.rules.

| | |
|---|---|
| request | `20261228-0900utc-ammar-shortnames` · Ammar's Claude · Rules diet step 2: long names shortened (behaviour identical, 246,624 B to about 230,295 B compiled) |
| live before | `bd7678c4d46e3d624af84309ba3b7907` · 140,596 B · 17,134 nodes · released 2026-12-27T14:20:07.303127Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261228-0853utc-bd7678c4.rules` |
| transform `shortnames` | 140,596 B -> 124,494 B · undefined lists -> sp() · helpers none |
| published text | `86e04865d26b11e24a8a4e8e26fed361` · 124,494 B · 17,134 nodes (+0, 0.00%; ceiling 19,300) |
| compiled size (calculated) | 230,295 B of 256,000 B (live now 246,624 B) · 25,705 B left |
| lines | +2170 / -2170 |
| match blocks | live 173, result 173, added 0, missing 0, waived 0 |
| previewed | `86e04865d26b11e24a8a4e8e26fed361` on live `bd7678c4d46e3d624af84309ba3b7907` at 2026-12-28T08:38:10.110Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (8626 min old) stale |
| live after | `86e04865d26b11e24a8a4e8e26fed361` · projects/groovy-gatepass/rulesets/df5ab52b-2acd-4403-a920-b56aa296b657 · released 2026-12-28T08:53:37.948540Z |

Warnings:
- [W] 2080:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-28 08:53:37 | Ammar's Claude | 86e04865d26b11e24a8a4e8e26fed361 | 124,494 | Rules diet step 2: long names shortened (behaviour identical, 246,624 B to about 230,295 B compiled) (patch on live bd7678c4) | ROLLBACK-live-20261228-0853utc-bd7678c4.rules |
```

## Firestore rules publish: OK

Published 98f435257326be831e545dd96415ea0e (129,588 B) at 2026-12-31T06:14:06.356336Z. Rollback file: ROLLBACK-live-20261231-0613utc-5f331437.rules.

| | |
|---|---|
| request | `20261231-0620utc-ammar-warehouse-receipts` · Ammar's Claude · Warehouse receipts: Umair and the owners save a count, only an owner corrects it, nobody deletes, test login looks (patch on live 5f331437) |
| live before | `5f3314377209081eac83a4de7fcba67a` · 128,029 B · 17,706 nodes · released 2026-12-30T12:20:03.629851Z by Afnan's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261231-0613utc-5f331437.rules` |
| edits | #1 warehouse receipts for Umair and owners at line 1389 (-41 B, +1660 B) |
| transform `shortnames` | 146,383 B -> 129,588 B · undefined lists -> sp() · helpers none |
| published text | `98f435257326be831e545dd96415ea0e` · 129,588 B · 17,953 nodes (+247, 1.40%; ceiling 19,300) |
| compiled size (calculated) | 240,606 B of 256,000 B (live now 237,347 B) · 15,394 B left |
| lines | +377 / -348 |
| match blocks | live 175, result 176, added 1, missing 0, waived 0 |
| previewed | `98f435257326be831e545dd96415ea0e` on live `5f3314377209081eac83a4de7fcba67a` at 2026-12-31T06:10:32.790Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (12787 min old) stale |
| live after | `98f435257326be831e545dd96415ea0e` · projects/groovy-gatepass/rulesets/43c371eb-e14c-45ee-aba8-e0504c8284ad · released 2026-12-31T06:14:06.356336Z |

Added blocks:
- `/databases/{*}/documents/warehouse_receipts/{*}`

Warnings:
- [W] 2156:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-31 06:14:06 | Ammar's Claude | 98f435257326be831e545dd96415ea0e | 129,588 | Warehouse receipts: Umair and the owners save a count, only an owner corrects it, nobody deletes, test login looks (patch on live 5f331437) (patch on live 5f331437) | ROLLBACK-live-20261231-0613utc-5f331437.rules |
```

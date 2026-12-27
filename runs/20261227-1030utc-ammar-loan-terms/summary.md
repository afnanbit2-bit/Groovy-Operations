## Firestore rules publish: OK

Published 8ff0cf2ba56cbf6ec0a7b0e60bde6d35 (143,096 B) at 2026-12-27T10:28:08.478338Z. Rollback file: ROLLBACK-live-20261227-1027utc-756be312.rules.

| | |
|---|---|
| request | `20261227-1030utc-ammar-loan-terms` · Ammar's Claude · Loans: Mustafa may correct installment, months and balance of an approved loan |
| live before | `756be312ff781392d56a98202db1b0c7` · 142,537 B · 18,167 nodes · released 2026-12-26T12:52:51.318878Z by Afnan's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261227-1027utc-756be312.rules` |
| edits | #1 loans: Mustafa corrects installment months balance at line 793 (-125 B, +684 B) |
| published text | `8ff0cf2ba56cbf6ec0a7b0e60bde6d35` · 143,096 B · 18,240 nodes (+73, 0.40%; ceiling 19,300) |
| compiled size (calculated) | 253,141 B of 256,000 B (live now 252,075 B) · 2,859 B left |
| lines | +1 / -0 |
| match blocks | live 173, result 173, added 0, missing 0, waived 0 |
| previewed | `8ff0cf2ba56cbf6ec0a7b0e60bde6d35` on live `756be312ff781392d56a98202db1b0c7` at 2026-12-27T10:24:51.835Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (7281 min old) stale |
| live after | `8ff0cf2ba56cbf6ec0a7b0e60bde6d35` · projects/groovy-gatepass/rulesets/2c82e62d-5db6-4483-836a-d0777e8cf739 · released 2026-12-27T10:28:08.478338Z |

Warnings:
- [W] 2065:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-27 10:28:08 | Ammar's Claude | 8ff0cf2ba56cbf6ec0a7b0e60bde6d35 | 143,096 | Loans: Mustafa may correct installment, months and balance of an approved loan (patch on live 756be312) | ROLLBACK-live-20261227-1027utc-756be312.rules |
```

## Firestore rules publish: OK

Published dc0c49a2d5e89701cbd95558e6e0085c (143,852 B) at 2026-12-23T12:33:21.424307Z. Rollback file: ROLLBACK-live-20261223-1233utc-841f8879.rules.

| | |
|---|---|
| request | `20261223-1200utc-ammar-orderholds` · Ammar's Claude · Support order holds rules (PR 209) |
| live before | `841f8879ecb3185d80d688782b6cebe1` · 143,727 B · 19,216 nodes · released 2026-12-23T10:54:58.830947Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261223-1233utc-841f8879.rules` |
| edits | #1 order_holds block - support order holds PR 209 at line 273 (-59 B, +184 B) |
| published text | `dc0c49a2d5e89701cbd95558e6e0085c` · 143,852 B · 19,224 nodes (+8, 0.04%; ceiling 19,500) |
| lines | +1 / -0 |
| match blocks | live 170, result 171, added 1, missing 0, waived 0 |
| previewed | `dc0c49a2d5e89701cbd95558e6e0085c` on live `841f8879ecb3185d80d688782b6cebe1` at 2026-12-23T12:25:28.301Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (1646 min old) stale |
| live after | `dc0c49a2d5e89701cbd95558e6e0085c` · projects/groovy-gatepass/rulesets/1fda95de-03c3-4c57-b679-1a50c4d350a4 · released 2026-12-23T12:33:21.424307Z |

Added blocks:
- `/databases/{*}/documents/order_holds/{*}`

Warnings:
- [W] 2068:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-23 12:33:21 | Ammar's Claude | dc0c49a2d5e89701cbd95558e6e0085c | 143,852 | Support order holds rules (PR 209) (patch on live 841f8879) | ROLLBACK-live-20261223-1233utc-841f8879.rules |
```

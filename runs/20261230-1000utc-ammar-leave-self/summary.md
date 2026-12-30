## Firestore rules publish: OK

Published cad25057338452588cfb6ba0402ce547 (127,611 B) at 2026-12-30T11:04:57.056345Z. Rollback file: ROLLBACK-live-20261230-1104utc-1129fa23.rules.

| | |
|---|---|
| request | `20261230-1000utc-ammar-leave-self` · Ammar's Claude · Workers can send their own leave request, pending only; HR decides as before |
| live before | `1129fa236be95724cd27d66ae613403a` · 127,440 B · 17,601 nodes · released 2026-12-30T04:44:37.043124Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261230-1104utc-1129fa23.rules` |
| edits | #1 worker sends own leave request - pending only at line 1030 (-57 B, +275 B) |
| transform `shortnames` | 144,271 B -> 127,611 B · undefined lists -> sp() · helpers none |
| published text | `cad25057338452588cfb6ba0402ce547` · 127,611 B · 17,629 nodes (+28, 0.16%; ceiling 19,300) |
| compiled size (calculated) | 236,440 B of 256,000 B (live now 236,093 B) · 19,560 B left |
| lines | +456 / -452 |
| match blocks | live 175, result 175, added 0, missing 0, waived 0 |
| previewed | `cad25057338452588cfb6ba0402ce547` on live `1129fa236be95724cd27d66ae613403a` at 2026-12-30T10:56:02.843Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (11638 min old) stale |
| live after | `cad25057338452588cfb6ba0402ce547` · projects/groovy-gatepass/rulesets/1cd80c13-8482-4cbd-9ca0-d37dbcc7de92 · released 2026-12-30T11:04:57.056345Z |

Warnings:
- [W] 2114:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-30 11:04:57 | Ammar's Claude | cad25057338452588cfb6ba0402ce547 | 127,611 | Workers can send their own leave request, pending only; HR decides as before (patch on live 1129fa23) | ROLLBACK-live-20261230-1104utc-1129fa23.rules |
```

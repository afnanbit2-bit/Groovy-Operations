## Firestore rules publish: OK

Published 756be312ff781392d56a98202db1b0c7 (142,537 B) at 2026-12-26T12:52:51.318878Z. Rollback file: ROLLBACK-live-20261226-1252utc-dc0c49a2.rules.

| | |
|---|---|
| request | `20261226-1248utc-afnan-stdcosts2` · Afnan's Claude · Money in Inventory Intel: costs collections ma_std_costs and ma_std_base, owners (afnan, ammar) only, fabric typed by afnan only; 93 long name lists written shorter, same access |
| live before | `dc0c49a2d5e89701cbd95558e6e0085c` · 143,852 B · 19,224 nodes · released 2026-12-23T12:33:21.424307Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261226-1252utc-dc0c49a2.rules` |
| edits | #1 ma_std_costs and ma_std_base: Money - owners only at line 2604 (-81 B, +963 B) |
| transform `lists` | 144,734 B -> 142,537 B · 95 lists -> sp() · helpers sp:95 |
| equivalence proof | 171 match paths / 423 allows identical after full inlining, 0 mismatches · scope lint: 2776 user-fn call sites checked, 0 violations |
| published text | `756be312ff781392d56a98202db1b0c7` · 142,537 B · 18,167 nodes (-1,057, -5.50%; ceiling 19,300) |
| compiled size (calculated) | 252,075 B of 256,000 B (live now 255,762 B) · 3,925 B left |
| lines | +117 / -106 |
| match blocks | live 171, result 173, added 2, missing 0, waived 0 |
| previewed | `756be312ff781392d56a98202db1b0c7` on live `dc0c49a2d5e89701cbd95558e6e0085c` at 2026-12-26T12:49:58.370Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (5986 min old) own |
| live after | `756be312ff781392d56a98202db1b0c7` · projects/groovy-gatepass/rulesets/a82e7fba-4337-45b3-9f99-b14cee8db0e7 · released 2026-12-26T12:52:51.318878Z |

Added blocks:
- `/databases/{*}/documents/ma_std_costs/{*}`
- `/databases/{*}/documents/ma_std_base/{*}`

Warnings:
- [W] 2064:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-26 12:52:51 | Afnan's Claude | 756be312ff781392d56a98202db1b0c7 | 142,537 | Money in Inventory Intel: costs collections ma_std_costs and ma_std_base, owners (afnan, ammar) only, fabric typed by afnan only; 93 long name lists written shorter, same access (patch on live dc0c49a2) | ROLLBACK-live-20261226-1252utc-dc0c49a2.rules |
```

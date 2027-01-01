## Firestore rules publish: OK

Published 6c7a330bc6d44c46761f5054f5f815b2 (135,099 B) at 2027-01-01T10:34:38.037229Z. Rollback file: ROLLBACK-live-20270101-1034utc-98f43525.rules.

| | |
|---|---|
| request | `20261231-1237utc-afnan-vendor-book` · Afnan's Claude · Vendor accounts: new vendor_book for Afnan, Ammar and Mustafa; only the two owners can mark a store vendor as moved |
| live before | `98f435257326be831e545dd96415ea0e` · 129,588 B · 17,953 nodes · released 2026-12-31T06:14:06.356336Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20270101-1034utc-98f43525.rules` |
| edits | #1 store vendor moved to vendor accounts: only an owner marks it - the mark stays at line 389 (-131 B, +298 B); #2 the vendor book at line 2779 (-24 B, +5895 B) |
| transform `shortnames` | 152,421 B -> 135,099 B · undefined lists -> sp() · helpers none |
| published text | `6c7a330bc6d44c46761f5054f5f815b2` · 135,099 B · 18,888 nodes (+935, 5.21%; ceiling 19,300) |
| compiled size (calculated) | 252,009 B of 256,000 B (live now 240,606 B) · 3,991 B left |
| lines | +2301 / -2218 |
| match blocks | live 176, result 177, added 1, missing 0, waived 0 |
| previewed | `6c7a330bc6d44c46761f5054f5f815b2` on live `98f435257326be831e545dd96415ea0e` at 2027-01-01T10:26:20.384Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (14487 min old) own |
| live after | `6c7a330bc6d44c46761f5054f5f815b2` · projects/groovy-gatepass/rulesets/c12e013d-e338-4829-bde5-9db310d95e38 · released 2027-01-01T10:34:38.037229Z |

Added blocks:
- `/databases/{*}/documents/vendor_book/{*}`

Warnings:
- [W] 2156:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2027-01-01 10:34:38 | Afnan's Claude | 6c7a330bc6d44c46761f5054f5f815b2 | 135,099 | Vendor accounts: new vendor_book for Afnan, Ammar and Mustafa; only the two owners can mark a store vendor as moved (patch on live 98f43525) | ROLLBACK-live-20270101-1034utc-98f43525.rules |
```

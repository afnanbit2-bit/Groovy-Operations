## Firestore rules publish: STOPPED (SIZE_CAP)

REFUSED on compiled size: Total size of compiled executables must be smaller than 256000 bytes (actual: 257904 bytes). (257,904 B, 1,904 over the 256,000 B cap). Every new rule must be paid for: shrink the candidate. Live re-fetched: still dc0c49a2d5e89701cbd95558e6e0085c. Nothing was released.

| | |
|---|---|
| request | `20261226-1013utc-afnan-stdcosts` · Afnan's Claude · Money in Inventory Intel: costs collections ma_std_costs and ma_std_base, owners (afnan, ammar) only, fabric typed by afnan only |
| live now | `dc0c49a2d5e89701cbd95558e6e0085c` · 143,852 B · 19,224 nodes · released 2026-12-23T12:33:21.424307Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261226-1042utc-dc0c49a2.rules` |
| edits | #1 ma_std_costs and ma_std_base: Money - owners only at line 2604 (-81 B, +1146 B) |
| result | `d99c2a8ac917c4e4a0f1432570b9c7a0` · 144,917 B · 19,389 nodes (+165, 0.86%; ceiling 19,500) |
| lines | +26 / -0 |
| match blocks | live 171, result 173, added 2, missing 0, waived 0 |
| previewed | `d99c2a8ac917c4e4a0f1432570b9c7a0` on live `dc0c49a2d5e89701cbd95558e6e0085c` at 2026-12-26T10:18:50.226Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (5855 min old) own |

Added blocks:
- `/databases/{*}/documents/ma_std_costs/{*}`
- `/databases/{*}/documents/ma_std_base/{*}`

Warnings:
- [W] 2068:27 Ternary operator result if condition is true has a different type than if condition is false.

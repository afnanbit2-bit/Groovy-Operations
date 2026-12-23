## Firestore rules publish: OK

Published 841f8879ecb3185d80d688782b6cebe1 (143,727 B) at 2026-12-23T10:54:58.830947Z. Rollback file: ROLLBACK-live-20261223-1054utc-cb0fd909.rules.

| | |
|---|---|
| request | `20261223-1100utc-ammar-qctighten` · Ammar's Claude · QC: B-Stock/transfer writes limited to QC ops and managers; close verdict recomputed on total basis |
| live before | `cb0fd9093cbf7c018d9f871821e5e337` · 143,380 B · 19,146 nodes · released 2026-12-23T10:54:42.242685Z by unknown (no ledger at hand) |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261223-1054utc-cb0fd909.rules` |
| edits | #1 at line 274 (-87 B, +101 B); #2 at line 275 (-87 B, +101 B); #3 at line 276 (-87 B, +101 B); #4 at line 2065 (-35 B, +261 B); #5 at line 2069 (-90 B, +169 B) |
| published text | `841f8879ecb3185d80d688782b6cebe1` · 143,727 B · 19,216 nodes (+70, 0.37%; ceiling 19,500) |
| lines | +9 / -4 |
| match blocks | live 170, result 170, added 0, missing 0, waived 0 |
| previewed | `587c661f123e8e38b953ac8622154c52` on live `6cd1f06b54fec280e486e66db336715d` at 2026-12-23T10:53:54.597Z · **live moved after the preview: the approved patch was applied to the newer live text** |
| soft lock lines | Afnan's Claude (1548 min old) stale |
| live after | `841f8879ecb3185d80d688782b6cebe1` · projects/groovy-gatepass/rulesets/703ac7d7-6974-40d2-a90a-6ccb74425257 · released 2026-12-23T10:54:58.830947Z |

Warnings:
- LIVE MOVED after the preview: it was 6cd1f06b54fec280e486e66db336715d, it is cb0fd9093cbf7c018d9f871821e5e337 (released 2026-12-23T10:54:42.242685Z, published by unknown (no ledger at hand)). The approved patch was applied to the newer text: every anchor matched exactly once and every check passed again. Result 841f8879ecb3185d80d688782b6cebe1 (the preview showed 587c661f123e8e38b953ac8622154c52).
- [W] 2067:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-23 10:54:58 | Ammar's Claude | 841f8879ecb3185d80d688782b6cebe1 | 143,727 | QC: B-Stock/transfer writes limited to QC ops and managers; close verdict recomputed on total basis (patch on live cb0fd909, live moved after the preview (was 6cd1f06b, previewed result 587c661f)) | ROLLBACK-live-20261223-1054utc-cb0fd909.rules |
```

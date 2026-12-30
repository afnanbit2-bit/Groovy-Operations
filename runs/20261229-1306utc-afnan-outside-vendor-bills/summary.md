## Firestore rules publish: OK

Published 5f3314377209081eac83a4de7fcba67a (128,029 B) at 2026-12-30T12:20:03.629851Z. Rollback file: ROLLBACK-live-20261230-1219utc-cad25057.rules.

| | |
|---|---|
| request | `20261229-1306utc-afnan-outside-vendor-bills` · Afnan's Claude · Mustafa may enter bills and payments of vendors marked outside work |
| live before | `cad25057338452588cfb6ba0402ce547` · 127,611 B · 17,629 nodes · released 2026-12-30T11:04:57.056345Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261230-1219utc-cad25057.rules` |
| edits | #1 who: Mustafa on his own bill or payment of a vendor marked outside work at line 316 (-39 B, +452 B); #2 void and stock stamps on his own at line 320 (-41 B, +84 B); #3 edit of his own at line 337 (-42 B, +61 B); #4 create at line 371 (-83 B, +101 B) |
| transform `shortnames` | 144,764 B -> 128,029 B · undefined lists -> sp() · helpers none |
| published text | `5f3314377209081eac83a4de7fcba67a` · 128,029 B · 17,706 nodes (+77, 0.44%; ceiling 19,300) |
| compiled size (calculated) | 237,347 B of 256,000 B (live now 236,440 B) · 18,653 B left |
| lines | +706 / -693 |
| match blocks | live 175, result 175, added 0, missing 0, waived 0 |
| previewed | `9a22f74acca20983ad3c0f81395ddaf4` on live `fe2e393aeebdf59b4bf81cce4387a39f` at 2026-12-29T13:09:50.724Z · **live moved after the preview: the approved patch was applied to the newer live text** |
| soft lock lines | Afnan's Claude (11713 min old) own |
| live after | `5f3314377209081eac83a4de7fcba67a` · projects/groovy-gatepass/rulesets/2514867d-44b4-4a2f-8129-b24e13fafaad · released 2026-12-30T12:20:03.629851Z |

Warnings:
- LIVE MOVED after the preview: it was fe2e393aeebdf59b4bf81cce4387a39f, it is cad25057338452588cfb6ba0402ce547 (released 2026-12-30T11:04:57.056345Z, published by Ammar's Claude). The approved patch was applied to the newer text: every anchor matched exactly once and every check passed again. Result 5f3314377209081eac83a4de7fcba67a (the preview showed 9a22f74acca20983ad3c0f81395ddaf4).
- [W] 2127:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-30 12:20:03 | Afnan's Claude | 5f3314377209081eac83a4de7fcba67a | 128,029 | Mustafa may enter bills and payments of vendors marked outside work (patch on live cad25057, live moved after the preview (was fe2e393a, previewed result 9a22f74a)) | ROLLBACK-live-20261230-1219utc-cad25057.rules |
```

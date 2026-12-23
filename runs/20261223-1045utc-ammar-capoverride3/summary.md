## Firestore rules publish: OK

Published cb0fd9093cbf7c018d9f871821e5e337 (143,380 B) at 2026-12-23T10:54:42.242685Z. Rollback file: ROLLBACK-live-20261223-1054utc-f56d9b68.rules.

| | |
|---|---|
| request | `20261223-1045utc-ammar-capoverride3` · Ammar's Claude · Payslips: capOverride owners only, reason required (requeue, 24h) |
| live before | `f56d9b680382dbce74ea24f47ebe4dc7` · 142,910 B · 19,068 nodes · released 2026-12-22T10:36:43.111129Z by unknown (no ledger at hand) |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261223-1054utc-f56d9b68.rules` |
| edits | #1 payslips: capOverride owners only and reason required at line 555 (-354 B, +824 B) |
| published text | `cb0fd9093cbf7c018d9f871821e5e337` · 143,380 B · 19,146 nodes (+78, 0.41%; ceiling 19,500) |
| lines | +11 / -2 |
| match blocks | live 170, result 170, added 0, missing 0, waived 0 |
| previewed | `beee9cf14a209044e547356d30c10088` on live `6cd1f06b54fec280e486e66db336715d` at 2026-12-23T10:54:03.020Z · **live moved after the preview: the approved patch was applied to the newer live text** |
| soft lock lines | Afnan's Claude (1548 min old) stale |
| live after | `cb0fd9093cbf7c018d9f871821e5e337` · projects/groovy-gatepass/rulesets/653e6c2b-9e02-431f-8926-99b748c900b1 · released 2026-12-23T10:54:42.242685Z |

Warnings:
- LIVE MOVED after the preview: it was 6cd1f06b54fec280e486e66db336715d, it is f56d9b680382dbce74ea24f47ebe4dc7 (released 2026-12-22T10:36:43.111129Z, published by unknown (no ledger at hand)). The approved patch was applied to the newer text: every anchor matched exactly once and every check passed again. Result cb0fd9093cbf7c018d9f871821e5e337 (the preview showed beee9cf14a209044e547356d30c10088).
- RACE SUSPECT: 1 ruleset(s) were created by someone else after the live text this run built on was released and were never seen live by this run: projects/groovy-gatepass/rulesets/a78e423f-f3f9-4b76-9562-2e5a5b50d1e4 (created 2026-12-23T08:39:06.046511Z). If one of them was a publish from a computer, this release has replaced it: ask the other session and send their change again as a patch.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-23 10:54:42 | Ammar's Claude | cb0fd9093cbf7c018d9f871821e5e337 | 143,380 | Payslips: capOverride owners only, reason required (requeue, 24h) (patch on live f56d9b68, live moved after the preview (was 6cd1f06b, previewed result beee9cf1)) | ROLLBACK-live-20261223-1054utc-f56d9b68.rules |
```

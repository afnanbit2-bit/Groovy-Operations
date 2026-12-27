## Firestore rules publish: OK

Published bd7678c4d46e3d624af84309ba3b7907 (140,596 B) at 2026-12-27T14:20:07.303127Z. Rollback file: ROLLBACK-live-20261227-1419utc-8ff0cf2b.rules.

| | |
|---|---|
| request | `20261227-1600utc-ammar-diet-step1` · Ammar's Claude · Rules diet step 1: string lists to sp() and 15 pure helpers, behaviour identical (live 8ff0cf2b, 253,141 B to 246,624 B compiled) |
| live before | `8ff0cf2ba56cbf6ec0a7b0e60bde6d35` · 143,096 B · 18,240 nodes · released 2026-12-27T10:28:08.478338Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261227-1419utc-8ff0cf2b.rules` |
| transform `diet` | 143,096 B -> 140,596 B · 250 lists -> sp() · helpers nul:22 rqNul:12 rqNum:11 gInt:11 gNum:10 szB:12 dkOnly:20 rqOnly:21 revInc:16 stIn:16 signedEmailIn:15 emUser:11 rqVoid:5 lsM:9 dateStr:7 |
| equivalence proof | 171 match paths / 423 allows identical after full inlining, 0 mismatches · scope lint: 3102 user-fn call sites checked, 0 violations |
| published text | `bd7678c4d46e3d624af84309ba3b7907` · 140,596 B · 17,134 nodes (-1,106, -6.06%; ceiling 19,300) |
| compiled size (calculated) | 246,624 B of 256,000 B (live now 253,141 B) · 9,376 B left |
| lines | +400 / -385 |
| match blocks | live 173, result 173, added 0, missing 0, waived 0 |
| previewed | `bd7678c4d46e3d624af84309ba3b7907` on live `8ff0cf2ba56cbf6ec0a7b0e60bde6d35` at 2026-12-27T14:16:41.150Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (7513 min old) stale |
| live after | `bd7678c4d46e3d624af84309ba3b7907` · projects/groovy-gatepass/rulesets/9cbb8df9-d3a8-49da-b26c-3f540f4e55ba · released 2026-12-27T14:20:07.303127Z |

Warnings:
- [W] 2080:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-27 14:20:07 | Ammar's Claude | bd7678c4d46e3d624af84309ba3b7907 | 140,596 | Rules diet step 1: string lists to sp() and 15 pure helpers, behaviour identical (live 8ff0cf2b, 253,141 B to 246,624 B compiled) (patch on live 8ff0cf2b) | ROLLBACK-live-20261227-1419utc-8ff0cf2b.rules |
```

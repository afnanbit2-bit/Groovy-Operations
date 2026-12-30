## Firestore rules publish: OK

Published 1129fa236be95724cd27d66ae613403a (127,440 B) at 2026-12-30T04:44:37.043124Z. Rollback file: ROLLBACK-live-20261230-0444utc-fe2e393a.rules.

| | |
|---|---|
| request | `20261230-0330utc-ammar-qa-reads` · Ammar's Claude · Test login may read (look only) the 21 Master Accounts collections and bridge_parcels; writes unchanged |
| live before | `fe2e393aeebdf59b4bf81cce4387a39f` · 127,174 B · 17,541 nodes · released 2026-12-29T06:35:42.131351Z by Ammar's Claude |
| live text read from | Google, fetched by this run |
| rollback file | `ROLLBACK-live-20261230-0444utc-fe2e393a.rules` |
| edits | #22 QA read bridge_parcels at line 754 (-117 B, +131 B); #1 QA read ma_accounts at line 2639 (-81 B, +124 B); #2 QA read ma_sv_accounts at line 2640 (-81 B, +124 B); #3 QA read ma_parties at line 2641 (-81 B, +124 B); #4 QA read ma_items at line 2642 (-81 B, +124 B); #5 QA read ma_settings at line 2643 (-81 B, +124 B); #6 QA read ma_commitments at line 2644 (-81 B, +124 B); #7 QA read ma_counters at line 2645 (-81 B, +124 B); #8 QA read ma_feedback at line 2646 (-81 B, +124 B); #9 QA read ma_std_costs at line 2660 (-61 B, +75 B); #10 QA read ma_std_base at line 2665 (-60 B, +74 B); #11 QA read ma_journal at line 2670 (-64 B, +78 B); #12 QA read ma_transfer at line 2676 (-65 B, +79 B); #13 QA read ma_counts at line 2682 (-63 B, +77 B); #14 QA read ma_cpr at line 2688 (-60 B, +74 B); #15 QA read ma_collection at line 2696 (-67 B, +81 B); #16 QA read ma_claims at line 2703 (-61 B, +75 B); #17 QA read ma_closes at line 2707 (-57 B, +71 B); #18 QA read ma_audit at line 2717 (-57 B, +71 B); #19 QA read ma_backups at line 2724 (-59 B, +73 B); #20 QA read ma_runs at line 2727 (-56 B, +70 B); #21 QA read ma_shares at line 2730 (-61 B, +75 B) |
| transform `shortnames` | 144,053 B -> 127,440 B · undefined lists -> sp() · helpers none |
| published text | `1129fa236be95724cd27d66ae613403a` · 127,440 B · 17,601 nodes (+60, 0.34%; ceiling 19,300) |
| compiled size (calculated) | 236,093 B of 256,000 B (live now 235,459 B) · 19,907 B left |
| lines | +261 / -261 |
| match blocks | live 175, result 175, added 0, missing 0, waived 0 |
| previewed | `1129fa236be95724cd27d66ae613403a` on live `fe2e393aeebdf59b4bf81cce4387a39f` at 2026-12-30T03:09:42.196Z · live unchanged since the preview |
| soft lock lines | Afnan's Claude (11257 min old) stale |
| live after | `1129fa236be95724cd27d66ae613403a` · projects/groovy-gatepass/rulesets/aca2aa54-0efd-4adf-a1d5-7bcc31cd980b · released 2026-12-30T04:44:37.043124Z |

Warnings:
- [W] 2110:27 Ternary operator result if condition is true has a different type than if condition is false.

LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):

```
| 2026-12-30 04:44:37 | Ammar's Claude | 1129fa236be95724cd27d66ae613403a | 127,440 | Test login may read (look only) the 21 Master Accounts collections and bridge_parcels; writes unchanged (patch on live fe2e393a) | ROLLBACK-live-20261230-0444utc-fe2e393a.rules |
```

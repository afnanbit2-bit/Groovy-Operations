# LIVE LEDGER: every release made by the publish workflow (newest last). Written by the workflow.

| UTC time | who | live md5 | bytes | what changed | rollback file |
|---|---|---|---|---|---|
| 2026-12-23 10:54:42 | Ammar's Claude | cb0fd9093cbf7c018d9f871821e5e337 | 143,380 | Payslips: capOverride owners only, reason required (requeue, 24h) (patch on live f56d9b68, live moved after the preview (was 6cd1f06b, previewed result beee9cf1)) | ROLLBACK-live-20261223-1054utc-f56d9b68.rules |
| 2026-12-23 10:54:58 | Ammar's Claude | 841f8879ecb3185d80d688782b6cebe1 | 143,727 | QC: B-Stock/transfer writes limited to QC ops and managers; close verdict recomputed on total basis (patch on live cb0fd909, live moved after the preview (was 6cd1f06b, previewed result 587c661f)) | ROLLBACK-live-20261223-1054utc-cb0fd909.rules |
| 2026-12-23 12:33:21 | Ammar's Claude | dc0c49a2d5e89701cbd95558e6e0085c | 143,852 | Support order holds rules (PR 209) (patch on live 841f8879) | ROLLBACK-live-20261223-1233utc-841f8879.rules |
| 2026-12-26 12:52:51 | Afnan's Claude | 756be312ff781392d56a98202db1b0c7 | 142,537 | Money in Inventory Intel: costs collections ma_std_costs and ma_std_base, owners (afnan, ammar) only, fabric typed by afnan only; 93 long name lists written shorter, same access (patch on live dc0c49a2) | ROLLBACK-live-20261226-1252utc-dc0c49a2.rules |
| 2026-12-27 10:28:08 | Ammar's Claude | 8ff0cf2ba56cbf6ec0a7b0e60bde6d35 | 143,096 | Loans: Mustafa may correct installment, months and balance of an approved loan (patch on live 756be312) | ROLLBACK-live-20261227-1027utc-756be312.rules |
| 2026-12-27 14:20:07 | Ammar's Claude | bd7678c4d46e3d624af84309ba3b7907 | 140,596 | Rules diet step 1: string lists to sp() and 15 pure helpers, behaviour identical (live 8ff0cf2b, 253,141 B to 246,624 B compiled) (patch on live 8ff0cf2b) | ROLLBACK-live-20261227-1419utc-8ff0cf2b.rules |
| 2026-12-28 08:53:37 | Ammar's Claude | 86e04865d26b11e24a8a4e8e26fed361 | 124,494 | Rules diet step 2: long names shortened (behaviour identical, 246,624 B to about 230,295 B compiled) (patch on live bd7678c4) | ROLLBACK-live-20261228-0853utc-bd7678c4.rules |

# Pending rules publish: Money's two owner-only places (26 Dec 2026)

Not published. Until it is, every read of `ma_std_costs` is refused and Inventory Intel > Money says
"Costs can't be saved yet: the database rule isn't published"; nothing else changes.

- First request `20261226-1013utc-afnan-stdcosts`: approved, refused by Google on size (257,904 B compiled, cap 256,000 B). Nothing was released.
- Second request: `ma_std_costs.request.json`, id `20261226-1200utc-afnan-stdcosts2`. Our rule (now shorter, same answers) plus the transform `lists`,
  which writes 95 long field-name lists shorter and is proven identical by the publisher. Result on live `dc0c49a2d5e89701cbd95558e6e0085c`:
  md5 `756be312ff781392d56a98202db1b0c7`, 252,075 B compiled (calculated), 3,925 B left, 2 match blocks added, none missing.
- `ma_std_costs.rules.txt`: the rule text as it goes in after the `ma_feedback` block.
- Tested in the Firestore emulator: `tests/rules-emulator-std-costs.js` (33 checks; recipe in its head).

To publish: the publisher with the `lists` transform and the size check must be on `main` first. Then put only the request file into
`rules-publish-requests/` on `main` (a new id if this one is stale), push, and have the owner approve the run. Additive: before the code needs it.
Afterwards add the block to the repo's `firestore.rules`, update `NOTES.md` and delete this folder's files.

What the rule holds: read and write only `isMasterAccounts()` (Afnan, Ammar); a cell's id is `<row>~<leg>`; its history `v` grows by exactly
one entry a write, the earlier entries unchanged, the new one signed `by` the writer; leg `fab` only by afnan; no other fields; nothing
allows a delete. `ma_std_base/shopify`: the same two people, signed `by`, a fixed list of fields.

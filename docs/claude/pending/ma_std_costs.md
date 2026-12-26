# Pending rules publish: Money's two owner-only places (26 Dec 2026)

Not published. Until it is, every read of `ma_std_costs` is refused and Inventory Intel > Money says
"Costs can't be saved yet: the database rule isn't published"; nothing else changes.

- `ma_std_costs.rules.txt`: the rule text as it goes into the live text (after the `ma_feedback` block).
- `ma_std_costs.request.json`: the PATCH request, written by `tools/rules/publish/propose.js` on 26 Dec 2026 against the live text
  md5 `dc0c49a2d5e89701cbd95558e6e0085c` (branch `rules-live-log`). Preview: 19,389 nodes of 19,500, 2 match blocks added, none missing.
- Tested in the Firestore emulator: `tests/rules-emulator-std-costs.js` (31 checks; recipe in its head).

To publish (docs/claude/rules-publish-protocol.md, every step): fetch live and compare with the ledger, take the lock line in `NOTES.md`,
run propose.js again under a NEW id with the edits of this request (a request id is acted on once, and the anchor must still stand once
in the live text), put only that file into `rules-publish-requests/` on `main`, push, and have the owner approve the run. Additive: it goes
out BEFORE the code needs it. Afterwards add the block to the repo's `firestore.rules`, the ledger row and `NOTES.md`, and delete this folder.

What the rule holds: read and write only `isMasterAccounts()` (Afnan, Ammar); a cell's id is `<row>~<leg>`; its history `v` grows by exactly
one entry a write, the earlier entries unchanged, the new one signed `by` the writer; leg `fab` only by afnan; no other fields; nothing
allows a delete. `ma_std_base/shopify`: the same two people, signed `by`, a fixed list of fields.

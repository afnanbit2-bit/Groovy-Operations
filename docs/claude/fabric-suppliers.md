# Fabric suppliers (31 Dec 2026) · built on the branch, not merged, rule not published

What is bought from each fabric supplier, sent back, paid and owed, and what the fabric in the house is worth. Afnan enters costs and prices; Ammar sees everything and may record a payment; nobody else sees a figure (the test login gets a plain sentence). Nothing goes to Master Accounts, and Inventory Intel is not touched.

- **`js/fabric-suppliers-core.js`** (prefix `fsc`, pure): its header is the reference for the rows. **`js/fabric-suppliers.js`** (prefix `fsp`): reads, saves and the screen, main menu "Accounts" > "Fabric suppliers". It is the second page in the frame of the vendor accounts (`_VNA_PG`, `_vnaPg`, `_vnaMount`, `_VNA_DO`, `_VNA_DLG`, `_VNA_SAVE` in `js/vendor-accounts.js`): dialogs, morphing, one save at a time and Excel are that file's. `vadCommit` / `vadPut` save, `vadProofUrl` opens a proof.
- **One collection, `fabric_book`**: `supplier` (opening day and balance, spellings), `purchase` (`P-<receipt>`), `back` (`R-<movement or pass>-<receipt>`, one per receipt because each has its own price), `payment`, `adjust`, `rate` (a typed price for fabric with no receipt). Nothing is deleted; voiding needs a reason; entered again after that, the id gets `-2`. In the nightly backup.
- **NEVER write a price on `fabricin`, `fabric_inventory` or `fabric_movements`**: every login reads those.
- **Two ways fabric goes back**: the Returns tab (`fabric_movements`, subtype `return_out`) and a gate pass with reason `return_vendor`. Both wait under "Prices to enter" until a credit is entered.
- **What counts**: from the supplier's opening day on; what is before it is inside the opening balance and stays out. Only kg with a kg price, metres with a metre price. A bill in the other unit is entered with its own quantity ("Billed in another way") and, for the worth, spread over the rolls received.
- **Worth** of a roll: its receipt's price, else the typed price, else an estimate from the last purchase of that fabric and unit (marked), else none, and then it is said how much is without a price.
- **Moving or dead** (`fscLastMove`, `fscWorth`): per fabric, dead after 60 full days without coming in, being issued or going back. A count, a correction or a new label is not a movement. No known day = "Date not known", never dead.
- **Reads per open**: `fabric_book` (its rows), the `return_out` movements and the `return_vendor` passes: 3 queries. Receipts and rolls are the ones the app holds. "Refresh", or data 12 hours old while the page is open: these 3 and `fabricin` and `fabric_inventory`, nothing else.
- **Changed receipts**: when a receipt's weight, fabric or supplier no longer is what was priced, the page flags it: "Use the new details" or "Keep the bill".
- **The rule** is a draft, `rules-candidates/fabric-book.edits.json`, tested on the live text with the vendor rule before it (`tests/rules-emulator-fabric-book.js`); it uses that rule's `vbFile` and `vbTrace`, so vendor accounts go out first. Until `firestore.rules` holds both, `tests/invariants.test.js` fails on the two collections, on purpose.
- **Proof of payment**: `vendor-proof.js` with `book: 'fabric_book'`, owners only.

## Fabric Inventory
- **Fabric In** asks kg or metres; one receipt has one unit, and a fabric already in stock in the other unit is refused (`_fabUnitClash`).
- **Count** (`js/fabric-count.js`, prefix `fct`): one physical count of all rolls. Scan or type the roll, "Same" or the weight on the scale; a different one is weighed twice. "Not here" twice, then Afnan, Ammar or Mustafa confirms and the roll gets `status:'missing'`; "Found" brings it back. The mark is `roll.count`; a changed weight asks for a new label. A reserved roll keeps its weight (its PO holds it) and can only be "Same". Sami and the test login look only.
- **`status:'missing'`** is not stock: it cannot be issued, reserved or cut, and is outside the totals. Whatever lists rolls must ask for `in_stock`, never "not issued".

Tests: `fabric-suppliers-core`, `fabric-suppliers-screen` (saves and reads too), `fabric-count` (rows: `fabric-suppliers-seed.js`), two pages in `smoke-layout.js`.

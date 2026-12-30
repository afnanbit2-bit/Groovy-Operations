# Vendor accounts (30 Dec 2026) · not merged, rule not published, screens not built

The accounts of the outside vendors (printing, embroidery, sublimation, garment dye) for Afnan, Ammar and Mustafa. It stands alone: nothing is read from or posted to Master Accounts (Afnan, 30 Dec: "not talking about master accounts yet").

- **`js/vendor-accounts-core.js`** (prefix `vac`, pure): its header is the reference for the rows. It uses the small helpers of `js/ma-core.js` (days, rupees, names).
- **`js/vendor-accounts-data.js`** (prefix `vad`): the only reader and saver. A save is one transaction, only where the stored document still is what the person saw. It uses `_maFn` and `_maCloudUpload` (js/master-accounts.js) to reach the function and to send a file, never `maLoad`.
- **One collection, `vendor_book`**, readable by the three and the look-only test login. Kinds: `vendor`, `bill` (id `PO-1404-printing`, one per PO and job), `adjust` (`VA-…`), `payment` (`VP-…`). Nothing is deleted; a change adds a row to `edits` with the values before it. In the nightly backup (`ma-backup.js`).
- **The vendor row** holds the name, other spellings on POs, its Store Accounts records, the first PO day that counts and what was owed then (0 or minus allowed). Only an owner makes or corrects it. A PO's vendor is matched by NAME.
- **Set up** (owners): `vadSetupRead` offers a row per process with the names on the POs and what the store owes; `vadSetup` saves the vendor row and `acct_vendors.moved` together, so a vendor is always in exactly one place (`docs/claude/store-accounts.md`, "Moved vendors"). A new spelling on later POs: run it again for that vendor.
- **Price memory**: read out of the book (`vacPrice`: product and process, whichever vendor), never in `articles`, which every login can read.
- **Cutting is final**: `vadAuto`, when one of the three opens the page, saves the traced change by itself, and the bills with a remembered price. `ask`: more is paid than the new amount, so a person says yes; what is over shows as paid ahead.
- **Adjustments**: plus or minus, always on a bill, with a reason. The bill never changes; `line.total` = bill + adjustments. A minus never goes above what is left. A bill with live adjustments is voided only after they are cancelled.
- **Payments** name no account. `method`: `cash` ("Paid in cash", proof possible) or `bank` / `other` (proof REQUIRED, in the core and in the rule). A picture or a PDF, 10 MB at most.
  - `vadPay`: the file goes up first, the payment is saved with it. A failed upload saves nothing; a file whose payment was not saved is private and on no payment, so nobody can open it. The same payment pressed again keeps its number and its file: never saved twice.
  - `vadProof`: proof later, or another in its place, on any payment that counts; the first stays in `edits`.
  - **`netlify/functions/vendor-proof.js`**: `sign` (upload) and `url` (a 5 minute link, only for a file on that payment, now or in its history). It needs `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` in Netlify; without them nothing goes up, and then only cash can be saved.
- **The rule** is a draft, `rules-candidates/vendor-book.edits.json`, tested on the live text by `tests/rules-emulator-vendor-book.js`. It goes out BEFORE this code; until `firestore.rules` holds it, `tests/invariants.test.js` fails on `vendor_book`, on purpose. It also guards `acct_vendors.moved`: only an owner sets it, and no old page can save it away.
- The rule does not check: a future day, that the pieces are the PO's, that payments or several adjustments stay within a bill, that a voided bill has no live adjustments. The core does.
- **Master Accounts link, parked**: posting, load, party page and Today are a patch with a README in the project files, `vendor-accounts/parked-master-accounts/`.
- Tests: `tests/vendor-accounts-core.test.js`, `vendor-accounts-data.test.js`, `vendor-proof.test.js`, `acct-outside.test.js`.

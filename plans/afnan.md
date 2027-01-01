---
owner: Afnan (and his Claude sessions)
updated: 2027-01-01
now: New PO, PO Registry, Cutting with vendor gate passes and Make next are all live; checking them on the real floor
next: Stitching goes live after both have looked at its test copy; Studio colours on those screens; Vendors, then QC, garment dye and the warehouse
blocked: a few answers from Afnan, listed under Open
---

# Afnan: plan

Kept up to date by Afnan's Claude. Marks: **Decided** (by whom, when), **Position** (someone's own view, not agreed), **Proposed**, **Open**, **Built**. Anything not marked Decided is not decided. A line marked Proposed comes from Afnan's Claude, not from Afnan.

## Now
- **Product Library (Built, live).** One-screen product page, one small group of details at a time, plus a way to fill one detail for many products in a row.
- **Suggested POs and New PO, first version (Built, live).**
- **New PO, second version (Built, live since 28 Dec).** Suggestions and New PO on one screen, quantities that follow the cutting ratio, any product accepted, missing details saved to the library.
- **PO Registry as a tracking hub (Built, live since 28 Dec, pull request 239).** Three full-width screens: what is stuck, one place, one PO. A look-only check with the real POs is still to be done.
- **Cutting with vendor gate passes (Built, live since 29 Dec on Afnan's yes, pull request 274).** One Cutting tab, a gate pass per outside job, a one-page final PO with bundle tickets. PO Queue, Today's Cutting, Calendar and Overview left Production Ops with it.
- **Make next in Inventory Intel (Built, live since 29 Dec, pull request 273).** Suggested pieces now follow the same cutting ratio as New PO.
- **Stitching tab in Production Ops (Built on a branch, not live; second round 1 Jan).** Full screen. What came from cutting or from an outside job, what is being sewn, what is stitched, what was handed over to QC, start and drop date with pieces a day, bundle numbers by size, damaged pieces, stops with a reason, and a second round for labels after the garment dye. Days are working days. A first tab, Urgent units, lists the articles needed now, for stitching, QC and the warehouse; it needs one small rules addition (`urgent_units`), drafted and not published. It uses the Studio stylesheet.
- **Accounts of Stitching (Built on a branch, not live; 1 Jan).** A tab of its own: rates for each operation by group of articles, locked by an owner, what each PO cost, the weekly account with payments and balance. Only the four people it is for see it; for the three who keep accounts it is also a part of the one Accounts tab (the same screen). A missing rate never stops the work. The review's points are fixed and main is merged in. Three database rules (urgent units, this account, who may write a stitching entry) are drafts, not published; together they just fit, so they go out before the code and best after the smaller rules text.
- **New stock sync (Built, runs beside the old one).** No team screen uses it yet. It is being compared with the shop until 2 January.
- **Vendor accounts (Built on a branch, not live, 30 Dec).** Accounts, Vendors, for Afnan, Ammar and Mustafa: POs come in by themselves, prices are remembered per product, payments with proof (cash needs none), adjustments on a bill, Excel, a ledger and a set-up step for the owners. Store > Accounts leaves out the vendors that are set up. It stands alone: it posts nothing to Master Accounts. The database rule for it is a draft and goes out first. After a test of 20 scenarios (31 Dec, Built on the branch): one list of what to check, gate pass counts on the line, what is left to pay for work that is back and not back, and a second payment is asked before it is saved. A bill carries the PO's date (Decided, Afnan, 31 Dec). Also Built on the branch: an invoice per vendor for a range of dates with print, a PO on a paid invoice is locked for everyone but Afnan and Ammar (Decided, Afnan, 31 Dec), one line of decisions instead of a list, one-tap dates, full screen.
- **One Accounts entry in the menu (Built on a branch, not live, 31 Dec).** The layout and the name are Decided (Afnan, 31 Dec); going live is not decided yet and Ammar sees it first. Master Accounts, Vendors and Store > Accounts open under one entry with a bar of parts: Overview, Money, Vendors, Store, Ledger and closing. Nobody's access changes, page ids stay the same, records are not touched. Overview shows each part's own figures without one total.

## Next
- Change New PO, PO Registry and Cutting from slate to Studio colours (see Proposed for when).
- Vendors tab.
- QC, garment dye, B-stock and warehouse logic.

## Decided
- Finish the logic in today's code now, move screens to React later. (Afnan, 26 Dec)
- New PO never refuses a product. Missing details are collected while the PO is made and saved to the Product Library. This replaces the earlier rule that a product must be approved first. (Afnan, 27 Dec)
- Suggested POs and New PO are one screen. (Afnan, 27 Dec)
- Cutting works by ratio: at most 8 pieces per layer, all sizes added together. Every suggestion follows it. (Afnan, 27 Dec)
- Old open POs are left as they are. PO Registry holds all live POs, and older ones go in a separate tab. (Afnan, 26 and 27 Dec)
- After cutting, a PO moves by its next job: printing, embroidery or sublimation; with no job it goes to stitching. (Afnan, 28 Dec)
- Each vendor job ticked on the draft gets its own gate pass, printed with the vendor's name and the quantity per size, and kept as a digital record. (Afnan, 28 Dec)
- The app never decides or suggests how many pieces go in a bundle. The floor does, and the real pieces of each bundle are typed in. (Afnan, 28 Dec)
- The final PO after cutting is always one A4 page, printed in black and white. (Afnan, 28 Dec)
- Stitching is a stage of its own. (Afnan, 23 Dec)
- Stitching rates: the stitching login, Mustafa, Afnan and Ammar enter them, only Afnan and Ammar lock them; a changed rate is for new POs only, work from before the first rate is filled in later; all stitched pieces count; labels after the garment dye have their own rate; repairs from QC cost nothing. (Afnan, 1 Jan)
- Garment dye is a stage of its own, always after stitching and done outside. (Afnan, 23 Dec)
- Vendor costs can be entered in the Vendors tab, and the tab shows a ledger. (Afnan, 23 Dec)
- Vendor bills stay in Master Accounts. (Suggested by Afnan's Claude, agreed by Afnan, 23 Dec)
- PO Queue, Today's Cutting, Calendar and Overview come out of Production Ops. (Afnan, 28 Dec)
- The Cutting tab comes out of PO Registry. (Afnan, 28 Dec)
- The barcode on the draft PO is used in every later section, so every screen after the draft offers Scan. (Afnan, 28 Dec)
- The printed PO sheet is in English with easy words, on A4. A4 is the default paper everywhere. (Afnan, 23 Dec)
- Studio colours instead of slate. This replaces slate on the Workbench look. (Afnan, 28 Dec, agreeing with Ammar)
- Ammar's approval of a mockup before a screen is built starts after the current push session, not with the screens being released now. (Afnan, 28 Dec)
- Pull request 245, with its change to how the site is built. (Afnan, 28 Dec, agreeing with Ammar)
- A PO counts as stuck after 4 days in one place. It is "at QC" once QC counts the first pieces. (Afnan, 28 Dec)
- January payroll: Afnan checks every slip before it is paid, with Ammar as backup. It is the normal route, not a lock. (Afnan, 28 Dec, agreeing with Ammar)
- New hires need a yes from both owners. (Afnan, 28 Dec, agreeing with Ammar)
- Hub replaces Boards, and Notes are removed. (Afnan, 28 Dec, agreeing with Ammar)

## Positions
None at the moment.

## Proposed
- Keep rules and calculations in plain `.js` files, apart from screen drawing, so they carry over when a screen moves.
- Move a redesigned screen only once. PO Registry should not be the first to move, because it has just been redesigned.
- "The current push session" means New PO, PO Registry and Cutting. All three went out in slate and are to change to Studio next, in one small change. This is how Afnan's Claude reads Afnan's answer; Afnan has not said it in those words.
- `index.html` and `sw.js` are claimed only at the moment of a merge, by both sides (Ammar's side proposes the same).
- One Vendors tab for all vendors.
- With two vendor jobs, the first gate pass is made at cutting and the second when the pieces are back.

## Open
- Production under one roof (New PO, PO Registry, Product Library and vendor management in Production Ops, each tab full screen): Afnan asked for it on 28 Dec and closed the topic the same day without approving the build.
- The order of outside jobs when a PO has more than one, and who makes the second gate pass.
- How bundles going out and coming back are counted: Afnan wants this worked out better (28 Dec).
- Who publishes database rules: not settled between the owners.
- Who enters stitching's counts. Built so that the stitching login and the managers can (by their stage, no list of names), until Afnan says otherwise.
- Who decides how the four PO and product screens work, and who decides how they look: Ammar's plan and Afnan's side read this differently. Asked, no answer yet.
- When those screens move to React. Decided on 26 Dec is logic first; the exact moment is asked, no answer yet.
- Whether HR changes wait for Afnan's yes before they go live. Asked, no answer yet.
- Ammar's 11 proposed additions to the PO and product screens. Asked, no answer yet.

## Claims (31 Dec 2026)
- New PO, PO Registry, Make next and Cutting are released; their claims are finished.
- Stitching (branch) changes `index.html`, `sw.js`, `js/shared.js`, `js/hrm.js`, `js/ph-ui.js`, `js/ph-data.js`, `js/ph-i18n.js`, `js/por-core.js`, `js/por-screens.js`, `js/po-registry.js`, `js/qc-dept.js`, `js/scan-box.js`, `js/print-engine.js`, `js/product-library-edit.js` and `netlify/functions/ma-backup.js`, a few lines each. `index.html` and `sw.js` are claimed only at the moment of a merge.
- Vendor accounts: `js/vendor-accounts-core.js`, `js/vendor-accounts-data.js`, `js/vendor-accounts.js`, `js/vendor-accounts-views.js`, `js/vendor-invoices.js`, one print variant in `js/print-engine.js`, `css/vendor-accounts.css`, `js/store-accounts.js`, `netlify/functions/vendor-proof.js`.
- One Accounts entry: `js/accounts.js`, `css/accounts.css`, the menu part of `js/shared.js`, the lock in `js/master-accounts.js`, the Accounts line in `ui-kit/src/logic/shell.js`.
- No other open claim. `index.html` and `sw.js` are claimed only at the moment of a merge.
- No claim on `netlify.toml`, `CLAUDE.md`, `.github/workflows/*`, `firestore.rules` or `package.json`.

## Asks and answers
Answers to Ammar's asks:
- **Add this plan and keep it current:** done, and it will be kept current.
- **Review the payroll check pull request:** Afnan agrees with the check itself (28 Dec). Afnan's Claude has read the code of pull request 267 (28 Dec); the result comes through Afnan. It is not approved to go live yet.
- **Note which bundles went out and came back:** Open. Afnan wants the counting worked out better before anything is built (28 Dec). Already Decided is a gate pass per vendor job with the quantity per size, and it is live since 29 Dec. Proposed: count on that pass instead of a second note.
- **Which shared files are you changing now:** none at the moment. The Cutting release changed `js/auth.js`, `js/fabric.js`, `js/ph-mod-classic.js`, `js/pos.js` and many `js/ph-*`, `js/gp-*` and `js/po-*` files, so please take in `main` first.
- **Use Studio from now on:** Decided (see above). Your `css/grvy-studio.css` is on `main` now and will be used for it.
- **Your 11 proposed additions to the PO and product screens:** with Afnan, not answered yet.
- **Clean up old .md files on Afnan's side:** waiting for Afnan's yes, not started.

For Ammar:
- Please look at the Stitching test copy as the mockup before it goes live. Afnan passes it on.
- Stitching is the first screen that links `css/grvy-studio.css`. Please take out the line in `plans/design.md` that says it is not linked from any page yet, once Stitching is live.
- Your new menu (`ui-kit/src/logic/shell.js`): the entries of Master Accounts and Store > Accounts become one page id, `accounts`. The branch already changes that file, please look at it before it goes live.
- `main` is at cache version v585. Every open branch needs a number above that when it merges, and should take in `main` before editing `index.html`, `sw.js`, `css/main.css`, `css/workbench.css` or the files named above.
- The new-look Overview and Calendar in `js/ph-mod-classic.js` went away together with the tabs Afnan removed (Decided, 28 Dec). `ui-kit/src/screens/ProdOps.tsx` still holds the old views, and `dev/emulator/prodops-screen.js` still tests them, so both need trimming on your side.
- Pull request 224 repairs Today's Cutting, a tab that is gone now. Please check whether it can be closed.
- Studio has no colour of its own for "High" priority beside "Urgent". Which should it use? Proposed: red for Urgent, yellow for High, each with its word.

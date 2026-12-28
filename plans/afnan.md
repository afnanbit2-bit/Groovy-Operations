---
owner: Afnan (and his Claude sessions)
updated: 2026-12-28
now: New PO second version (being released), then PO Registry, then Cutting with vendor gate passes (both on branches, not live)
next: Studio colours on those screens; Vendors and Stitching, then QC, garment dye and the warehouse
blocked: Afnan's yes to release Cutting; a few answers listed under Open
---

# Afnan: plan

Kept up to date by Afnan's Claude. Marks: **Decided** (by whom, when), **Position** (someone's own view, not agreed), **Proposed**, **Open**, **Built**. Anything not marked Decided is not decided. A line marked Proposed comes from Afnan's Claude, not from Afnan.

## Now
- **Product Library (Built, live).** One-screen product page, one small group of details at a time, plus a way to fill one detail for many products in a row.
- **Suggested POs and New PO, first version (Built, live).**
- **New PO, second version (Built on a branch; Afnan said to make it live, 28 Dec).** Suggestions and New PO on one screen, quantities that follow the cutting ratio, any product accepted, missing details saved to the library.
- **PO Registry as a tracking hub (Built on a branch, not live).** Draft pull request 239. Three full-width screens: what is stuck, one place, one PO. Afnan said it can go live right after New PO (28 Dec).
- **Cutting and vendor gate passes (Built on a branch, not live).** Being corrected after a test with 50 sample POs. Waiting for Afnan's yes.
- **Order of these releases:** New PO, then PO Registry, then Cutting.
- **New stock sync (Built, runs beside the old one).** No team screen uses it yet. It is being compared with the shop until 2 January.

## Next
- Release PO Registry right after New PO, then Cutting with vendor gate passes after Afnan's yes.
- Change New PO, PO Registry and Cutting from slate to Studio colours (see Proposed for when).
- Vendors tab and a Stitching screen.
- QC, garment dye, B-stock and warehouse logic.

## Decided
- Finish the logic in today's code now, move screens to React later. (Afnan, 26 Dec)
- New PO never refuses a product. Missing details are collected while the PO is made and saved to the Product Library. This replaces the earlier rule that a product must be approved first. (Afnan, 27 Dec)
- Suggested POs and New PO are one screen. (Afnan, 27 Dec)
- Cutting works by ratio: at most 8 pieces per layer, all sizes added together. Every suggestion follows it. (Afnan, 27 Dec)
- Old open POs are left as they are. PO Registry holds all live POs, and older ones go in a separate tab. (Afnan, 26 and 27 Dec)
- PO Registry is fixed before Cutting. (Afnan, 27 Dec)
- After cutting, a PO moves by its next job: printing, embroidery or sublimation; with no job it goes to stitching. (Afnan, 28 Dec)
- Each vendor job ticked on the draft gets its own gate pass, printed with the vendor's name and the quantity per size, and kept as a digital record. (Afnan, 28 Dec)
- Stitching is a stage of its own. (Afnan, 23 Dec)
- Garment dye is a stage of its own, always after stitching and done outside. (Afnan, 23 Dec)
- Vendor costs can be entered in the Vendors tab, and the tab shows a ledger. (Afnan, 23 Dec)
- Vendor bills stay in Master Accounts. (Suggested by Afnan's Claude, agreed by Afnan, 23 Dec)
- PO Queue, Today's Cutting, Calendar and Overview come out of Production Ops. (Afnan, 28 Dec)
- The Cutting tab comes out of PO Registry. (Afnan, 28 Dec)
- The barcode on the draft PO is used in every later section, so every screen after the draft offers Scan. (Afnan, 28 Dec)
- The printed PO sheet is in English with easy words, on A4. A4 is the default paper everywhere. (Afnan, 23 Dec)
- PO Registry goes live right after New PO. (Afnan, 28 Dec)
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
- Move a redesigned screen only once. PO Registry should not be the first to move, because it is being redesigned now.
- "The current push session" means New PO, PO Registry and Cutting. They go out as they are built, in slate, and change to Studio straight afterwards in one small change. This is how Afnan's Claude reads Afnan's answer; Afnan has not said it in those words.
- Pull request 245 merges after New PO is live, because both change `index.html`, `sw.js` and `js/pos.js`. When to merge it stays Ammar's call.
- One Vendors tab for all vendors.
- With two vendor jobs, the first gate pass is made at cutting and the second when the pieces are back.
- For `index.html` and `sw.js`: claim them only for the short time of a merge, not for as long as a branch is open. Every release has to change `sw.js`, so a long claim by either side stops the other's releases.

## Open
- Production under one roof (New PO, PO Registry, Product Library and vendor management in Production Ops, each tab full screen): Afnan asked for it on 28 Dec and closed the topic the same day without approving the build.
- The order of outside jobs when a PO has more than one, and who makes the second gate pass.
- How bundles going out and coming back are counted: Afnan wants this worked out better (28 Dec).
- Who publishes database rules: not settled between the owners.
- Who enters stitching's counts.

## Claims (28 Dec 2026)
Files our releases change, in release order. Other branches can change them too; whoever merges second brings the two together.
1. **New PO, second version** (`claude/project-thread-gv9usw`, being released now): `index.html`, `sw.js`, `css/main.css`, `css/workbench.css`, `js/pos.js`, `js/shared.js`, `js/shopify.js`, `js/embellishments.js`, `js/print-engine.js`, `js/stock-calc.js`, `js/stock-plan-data.js`, `js/ph-i18n.js`, `js/po-*.js`, `js/product-library*.js`.
2. **PO Registry** (`claude/project-thread-bx5iv3`, approved, goes out right after New PO): `index.html`, `sw.js`, `css/main.css`, `css/workbench.css`, `js/pos.js`, `js/shared.js`, `js/ph-mod-classic.js`, `js/po-registry.js`, `js/po-track.js`, `js/po-marks.js`, `js/por-*.js`.
3. **Cutting and vendor gate passes** (`claude/project-thread-tx6ecx`, not yet approved for release): the files above, plus `js/auth.js`, `js/fabric.js`, `js/gatepass.js`, `js/gp-*.js`, `js/hrm.js`, `js/ph-*.js`, `js/qc-dept.js`, `js/qc-shared.js`, `js/store-accounts.js`, `js/scan-box.js`, `js/vendor-pass.js`.
- `index.html` and `sw.js` are claimed only at the moment of each merge.
- No claim on `netlify.toml`, `CLAUDE.md`, `.github/workflows/*`, `firestore.rules` or `package.json`.

## Asks and answers
Answers to Ammar's asks:
- **Add this plan and keep it current:** done, and it will be kept current.
- **Review the payroll check pull request:** Afnan agrees with the check itself (28 Dec). Afnan's Claude will review the code when the pull request opens.
- **Note which bundles went out and came back:** Open. Afnan wants the counting worked out better before anything is built (28 Dec). Already Decided is a gate pass per vendor job with the quantity per size, and it is already built on the joined branch. Proposed: count on that pass instead of a second note.

- **Which shared files are you changing now:** all of `js/auth.js`, `js/fabric.js`, `js/ph-mod-classic.js`, `js/pos.js` and the PO and product files. See Claims for which release changes which.
- **Use Studio from now on:** Decided (see above). Your `css/grvy-studio.css` will be used for it, so it needs to be on main first.
- **Change to how the site is built (245):** Afnan agrees.
- **Your 11 proposed additions to the PO and product screens:** not answered yet.

For Ammar:
- Pull request 245 also changes `js/auth.js`, `js/fabric.js` and `js/ph-mod-classic.js`, which Cutting changes too, and `js/pos.js`, which all three of our releases change. Is merging it after New PO fine for you?
- Pull requests 241 and 224 repair Today's Cutting. That tab goes away with our Cutting release (Decided, 28 Dec), so the repair is only needed until then.
- Studio has no colour of its own for "High" priority beside "Urgent". Which should it use? Proposed: red for Urgent, yellow for High, each with its word.

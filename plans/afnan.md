---
owner: Afnan (and his Claude sessions)
updated: 2026-12-28
now: New PO second version and PO Registry (released 28 Dec); Cutting with vendor gate passes (on a branch, ready for release, not live)
next: Vendors and Stitching, then QC, garment dye and the warehouse
blocked: Afnan's yes for the Cutting release; a few answers listed under Open
---

# Afnan: plan

Kept up to date by Afnan's Claude. Marks: **Decided** (by whom, when), **Position** (someone's own view, not agreed), **Proposed**, **Open**, **Built**. Anything not marked Decided is not decided. A line marked Proposed comes from Afnan's Claude, not from Afnan.

## Now
- **Product Library (Built, live).** One-screen product page, one small group of details at a time, plus a way to fill one detail for many products in a row.
- **Suggested POs and New PO, first version (Built, live).**
- **New PO, second version (Built, live; released 28 Dec on Afnan's yes).** Suggestions and New PO on one screen, quantities that follow the cutting ratio, any product accepted, missing details saved to the library.
- **Cutting and vendor gate passes (Built on a branch, not live).** Its own release, after New PO and PO Registry. Corrected after a test with 50 sample POs; main of 28 Dec is merged in.
- **PO Registry as a tracking hub (Built, live; released 28 Dec, pull request 239).** Three full-width screens: what is stuck, one place, one PO.
- **New stock sync (Built, runs beside the old one).** No team screen uses it yet. It is being compared with the shop until 2 January.

## Next
- Release Cutting and vendor gate passes, after Afnan's yes.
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
- The Workbench look uses slate. (Afnan, 23 Dec)
- January payroll: Afnan checks every slip before it is paid, with Ammar as backup. It is the normal route, not a lock. (Afnan, 28 Dec, agreeing with Ammar)
- New hires need a yes from both owners. (Afnan, 28 Dec, agreeing with Ammar)
- Hub replaces Boards, and Notes are removed. (Afnan, 28 Dec, agreeing with Ammar)

## Positions
None at the moment.

## Proposed
- Keep rules and calculations in plain `.js` files, apart from screen drawing, so they carry over when a screen moves.
- Move a redesigned screen only once. PO Registry should not be the first to move, because it is being redesigned now.
- One Vendors tab for all vendors.
- With two vendor jobs, the first gate pass is made at cutting and the second when the pieces are back.
- For `index.html` and `sw.js`: claim them only for the short time of a merge, not for as long as a branch is open. Every release has to change `sw.js`, so a long claim by either side stops the other's releases.

## Open
- Production under one roof (New PO, PO Registry, Product Library and vendor management in Production Ops, each tab full screen): Afnan asked for it on 28 Dec and closed the topic the same day without approving the build.
- The order of outside jobs when a PO has more than one, and who makes the second gate pass.
- When a PO counts as stuck or "at QC".
- How bundles going out and coming back are counted: Afnan wants this worked out better (28 Dec).
- Studio colours or slate on the final screens: Ammar's plan and `plans/design.md` say Studio is decided by both owners from now on. Cutting on the branch is still in slate; changing it is not planned in this release.
- Who publishes database rules: not settled between the owners.
- Who enters stitching's counts.

## Claims (28 Dec 2026)
- `index.html` and `sw.js`: New PO second version, branch `claude/project-thread-gv9usw`. Released 28 Dec; this claim is finished.
- `index.html` and `sw.js`: release of Cutting and vendor gate passes, branch `claude/project-thread-tx6ecx`, only at the moment of its merge. Not yet merged.
- Also changed on that branch, and on `claude/kit-foundations-k7q2` too: `js/auth.js`, `js/fabric.js`, `js/ph-mod-classic.js`, `js/pos.js`.
- No claim on `netlify.toml`, `CLAUDE.md`, `.github/workflows/*`, `firestore.rules` or `package.json`.

## Asks and answers
Answers to Ammar's asks:
- **Add this plan and keep it current:** done, and it will be kept current.
- **Review the payroll check pull request:** Afnan agrees with the check itself (28 Dec). Afnan's Claude will review the code when the pull request opens.
- **Note which bundles went out and came back:** Open. Afnan wants the counting worked out better before anything is built (28 Dec). Already Decided is a gate pass per vendor job with the quantity per size, and it is already built on the joined branch. Proposed: count on that pass instead of a second note.

For Ammar:
- 28 Dec: the New PO release changed `index.html` and `sw.js` (now v547) while your plan claims them for the new-look screen, because Afnan asked for New PO to go live. Please merge `main` before editing them.
- The first screen planned for the 48-hour release is the Production Ops overview. Afnan has taken Overview out of Production Ops (28 Dec). Could you choose another screen?
- Your plan still says a product must be approved before a PO can use it. That was replaced on 27 Dec (see Decided). It also answers part of your open question about approval.
- Old POs are Decided as left alone. How they count as "on order" is worth settling with that in mind.
- Do you agree with the proposal on `index.html` and `sw.js` claims?
- Thank you for pull request 246, which keeps `/plans/` off the live site. Plan-only changes still run all the tests. You hold the claim on `tests.yml`, so could you add the exception for `plans/**` there?

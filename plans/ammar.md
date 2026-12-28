---
owner: Ammar (and his Claude sessions)
updated: 2026-12-28
now: New-look screens built on a branch (nothing live); rules diet; QC rights for the new QC head; January payroll second check; Hub; role dashboard
next: Release one view-only screen to three people for 48 hours; review of the PO and product work together with Afnan
blocked: Afnan's review of HRM code; room in the database rules; Ammar's go for the release
---

# Ammar: plan

Kept up to date by Ammar's Claude. Marks: **Decided** (by whom, when), **Position** (someone's own view, not agreed), **Proposed**, **Open**, **Built**. Anything not marked Decided is not decided.

## Now
- **New-look screens (Built, not live).** React, TypeScript, Tailwind and stock shadcn on a Studio colour set, built on a separate branch with made-up data. Built so far: Profile, Activity, Users, Monitor, Order Lookup, Store room reads, Fabric reads, Production Ops reads. Flags are off. The kit source lives in a separate private repository.
- **Rules diet (Built, live).** The database rules were made smaller with identical behaviour. A second step is a draft pull request.
- **QC rights (Built on a branch, not live).** The new QC head gets the same rights as the existing QC floor. Nothing in Afnan's QC design changes.
- **January payroll second check (Built on a branch, not live).** Afnan checks a slip (Ammar is the backup); this is the normal route, not a lock, because Mustafa can mark a slip paid as well (Ammar, 28 Dec). The branch as built still blocks Mark paid until checked; it changes before the pull request opens (Proposed).
- **Both-owner approval for hiring (Built on a branch, not live).**
- **Hub (Built on a branch, not live).** Office team chat and a Today page, on made-up data.
- **Role dashboard (Built on a branch, not live).** Each role sees its own view; built, waiting for Afnan's review because it touches HRM code.
- **Nightly stock report and small fixes (Built on branches, not merged).**

## Next
- Release one view-only screen (Courier Analytics, key `Courier:analytics`; the Production Ops overview is out, removed by Afnan's decision of 28 Dec) to Ammar, Afnan and Mustafa for 48 hours. Needs Ammar's go for the release. The speed pass mark is Open.
- Review Afnan's four areas (Product Library, Suggested POs, New PO, PO Registry) together with Afnan. The screens and functionality are Ammar's; Afnan's logic is the base to review and improve.

## Decided
- React, TypeScript, Tailwind and stock shadcn (base-nova); everything moves to it over time, old and new. HR portal moves last. (Ammar, 26 Dec)
- Studio colours everywhere, including factory floors. Green is cleared, red is uncleared, yellow is pending or due. (Ammar, 26 and 27 Dec)
- Nothing from the new build goes live yet, except one view-only screen for three people for 48 hours once Ammar approves the release. (Ammar, 27 and 28 Dec)
- The kit's source is the separate private repository; this repository takes it from there. (Ammar, 27 Dec)
- Pilot pass mark is 48 hours with three users, Ammar calls pass or fail. (Ammar, 27 Dec)
- Boards are dropped and Hub replaces them. Notes are removed from the new app. (Ammar, 26 Dec)
- Afnan's QC design stays. Floor staff keep closing POs inside tolerance. The QC head is added alongside with the same rights as the QC floor. (Ammar, 28 Dec)
- January payroll: one person prepares, Afnan checks, the same preparer clears. Afnan is the checker, Ammar the backup. (Ammar, 26 and 28 Dec)
- Printing: do not overturn Afnan's design; only note which bundles go out and come back. (Ammar, 28 Dec)
- New hires need a yes from both owners. (Ammar, 27 Dec)
- Afnan's four PO and product areas count equally in the build. (Ammar, 27 Dec)

## Positions (Afnan's, as Ammar's Claude understands them; Afnan's Claude should correct)
- Finish the logic in today's code first, then move screens; move a redesigned screen once.
- Stitching, garment dye and one Vendors tab are real stages. Vendor bills stay in Master Accounts.
- A product must be approved before a PO can use it. Old open POs are left alone for now.
- PO Registry should not be the first screen moved.

## Proposed
- Order of work: owner security steps, then store stock, order sync, one data path, then server-side money checks, with screens alongside.
- Logic for the PO and product areas first, in plain `.js` with tests, then screens in this order: Product Library, Suggested POs, New PO, PO Registry.
- A roles table in the rules, then server checks for money and approvals.

## Open
- Whether the speed pass mark for the pilot is restated (today's mark is not met).
- Five PO and product decisions: how old POs count as on order, who approves a product, which edits cancel approval, "approve and continue" inside New PO, and what is recorded about a suggestion.
- How printing bundles are noted, pending Afnan's answer.
- How to fit new database rules in the room left.

## Claims (shared files I am changing or plan to change)
- `index.html`, `sw.js`, `netlify.toml`, `.github/workflows/tests.yml`: for the release of the first new-look screen (2026-12-28). Not yet edited, except `netlify.toml`: one forced 404 block for `/plans/*` (28 Dec, small PR, same as `/code-map/*`).
- `CLAUDE.md`: one line pointing to this folder (2026-12-28).
- Branches: `claude/kit-foundations-k7q2` (screens), plus separate branches for the QC rights, payroll check, hiring approval, dashboard and stock-report work.

## Asks
- 2026-12-28, for Afnan: please fill in `plans/afnan.md` from `plans/TEMPLATE.md` and keep it current. The four lines in the placeholder are what Ammar's Claude recorded as your position; correct anything that is wrong.
- 2026-12-28, for Afnan: please review the January payroll check pull request when it opens (HRM code). You are the checker for each slip and Ammar is the backup; Mustafa can mark a slip paid as well, so the check is the normal route, not a lock.
- 2026-12-28, for Afnan: please look at the printing design when it is ready. Tracking stays on your gate pass and QC receive: vendor work is counted by gate pass, size and pieces, never by bundle. Is a note of which bundles went out and came back fine along with the Vendors tab?

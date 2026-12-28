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

## Role dashboard: what exists (branch `claude/project-thread-v26mw4`, no pull request)
- **Built, on that branch only, nothing live:** the `dash-summary` Netlify function (`netlify/functions/dash-summary.js`); three pure libraries it uses, `netlify/lib/dash-scope.js` (who sees what), `dash-tiles.js` (tile maths) and `dash-ext.js` (extra cards); the kit Dashboard screen (`ui-kit/src/screens/dashboard/`); and the flagged mount `js/dash-kit.js`. Rules in `docs/claude/dashboard-scope.md`. Tests: `dash-scope`, `dash-summary`, `dash-tiles`, `dash-ext`, `kit-dashboard`.
- **Flags:** off for everyone. Flag off means the old dashboard draws exactly as before.
- **Scope rule (Built, Proposed as policy until Afnan reviews):** the server decides scope from the verified sign-in, the role, the department and the reporting line (`reportsTo`); nothing the page sends can widen it, and any doubt gives the smaller view.
- **Loan Approve wiring (Built, switch OFF):** a loan row on the dashboard can show Approve, which posts to the `loan.approve` command from PR 258. The switch is `DASHK_LOAN_APPROVE = false` in `js/dash-kit.js`. Waits on: PR 258 merged, the owners setting `CMD_LOAN_APPROVE=live`, `staff_roles` docs existing. Finding: the dashboard counted `loan_requests`, the command decides `loans` documents, so the function now also lists pending `loans` rows (approve only on those) and the loans count includes them. With the switch off every row shows Review.
- **Status:** built and tested on the branch; not released, no pull request opened.
- **Waits on:**
  - the kit deploy step in the build command (`netlify.toml` on `main` has none yet; `ui-kit/` is not built there);
  - `reportsTo` data on employee records (branch views fall back to the department until it is filled in);
  - the approve command for advance and loan requests, which comes from the money thread (the dashboard only counts them);
  - Afnan's review, because the function reads HRM data.
- **Parity with the HR portal's hierarchy code (Built):** `tests/dash-scope-parity.test.js` compares my branch rule with the other thread's `hierarchy.ts` logic, on a hand copy of that logic (marked in the test). Differences are listed there and are Open: cycles, a depth cap, `active:false`, one alias spelling.

## Next
- Release one view-only screen (Production Ops overview) to Ammar, Afnan and Mustafa for 48 hours. Needs Ammar's go for the release. The speed pass mark is Open.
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
- `index.html`, `sw.js`, `netlify.toml`, `.github/workflows/tests.yml`: for the release of the first new-look screen (2026-12-28). Not yet edited.
- `CLAUDE.md`: one line pointing to this folder (2026-12-28).
- Role dashboard (2026-12-28), branch `claude/project-thread-v26mw4` only, none on `main`: `index.html` (one script tag for `js/dash-kit.js`), `sw.js` (one precache entry and the version bump), `js/shared.js` (the `renderPage` dashboard branch only), `js/dash-kit.js`, `netlify/functions/dash-summary.js`.
- Branches: `claude/kit-foundations-k7q2` (screens), plus separate branches for the QC rights, payroll check, hiring approval, dashboard and stock-report work.

## Asks
- Loan queues (Dec 2026): the dashboard now counts and lists `loans` (pending, Approve when allowed) and `loan_requests` (Review only) apart; `approve` only when the caller's `staff_roles` doc passes the command's own check. The request/loan link could not be found in code (hypothesis, rule in docs/claude/dashboard-scope.md): Afnan, please say how a worker's request becomes a loan today.
- For Afnan: please review the loan Approve wiring (`netlify/lib/dash-ext.js` `loanApprove`, `dash-summary.js`, `ui-kit/src/screens/dashboard/loan-approve.tsx`), especially that pending `loans` documents now count in the dashboard's loans number.
- For Afnan: please add your plan in `plans/afnan.md` and keep it current.
- For Afnan: review the payroll check pull request when it is open (HRM code).
- For Afnan: please review `netlify/functions/dash-summary.js` and `netlify/lib/dash-scope.js` on the branch above before anything is released.
- For Afnan: please confirm the function may read `employees` and the request collections (attendance, shift, leave, advance, loan) through `hrmFirestore`, read only, with limits and counts.
- For Afnan: are you happy for cutting and QC to note which bundles went out and came back, before or along with the Vendors tab?

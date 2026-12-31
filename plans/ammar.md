---
owner: Ammar (and his Claude sessions)
updated: 2026-12-28
now: New-look screens, test copy of the database, roles table, loan approval, Store stock, order sync, one data layer, PO and product logic: all on branches, nothing live; QC rights, payroll check, Hub, role dashboard built, not live
next: One view-only screen for three people for 48 hours (screen to be chosen, Overview is gone); review of the PO and product work together with Afnan
blocked: Afnan's review of HRM code; room in the database rules; Ammar's go for the release; choice of the pilot screen
---

# Ammar: plan

Kept up to date by Ammar's Claude. Marks: **Decided** (by whom, when), **Position** (someone's own view, not agreed), **Proposed**, **Open**, **Built**. Anything not marked Decided is not decided.

## Now
- **New-look screens (Built, not live).** React, TypeScript, Tailwind and stock shadcn on a Studio colour set, built on a separate branch with made-up data. Built so far: Profile, Activity, Users, Monitor, Order Lookup, Store room reads, Fabric reads, Production Ops reads. Flags are off. The kit source lives in a separate private repository.
- **Rules diet (Built, live).** The database rules were made smaller with identical behaviour. A second step is a draft pull request.
- **QC rights (Built on a branch, not live).** The new QC head gets the same rights as the existing QC floor. Nothing in Afnan's QC design changes.
- **January payroll second check (Built, live since 30 Dec on Ammar's yes, pull request 267).** Afnan checks a slip (Ammar is the backup); this is the normal route, not a lock, because Mustafa can mark a slip paid as well (Ammar, 28 Dec). Afnan's Claude has read the code; Afnan's own answer is still to come.
- **Both-owner approval for hiring (Built on a branch, not live).**
- **Hub (Built on a branch, not live).** Office team chat and a Today page, on made-up data.
- **Role dashboard (Built on a branch, not live).** Each role sees its own view; built, waiting for Afnan's review because it touches HRM code.
- **Nightly stock report and small fixes (Built on branches, not merged).**
- **Started 28 Dec, each in its own thread, all on branches, nothing live:** a full test copy of the app and database (emulator only), the roles table and server checks for loan approval, Store stock logic, order sync, one shared data layer, PO and product logic (Product Library, Suggested POs, New PO, PO Registry), printing with pricing, a courier connection, and rebuilt factory, store, accounts, sales and HR pages.
- **Bridge courier in GRVY Ops (Built on a branch, not live).** Tracking, labels, cancel and booking are built and tested; booking stays switched off until Trade Unleashed stops booking Bridge. Open: credentials to be set in Netlify by the owners, and sign-ins for the booking staff after the new portal is deployed.

## Next
- Release one view-only screen to Ammar, Afnan and Mustafa for 48 hours. It was going to be the Production Ops overview, but Afnan has taken Overview out of Production Ops (28 Dec). Proposed replacement: Courier Analytics (key `Courier:analytics`; runner-up Courier Log). Ammar will confirm it (Open). Needs Ammar's go for the release. The speed pass mark is Open.
- Review Afnan's four areas (Product Library, Suggested POs, New PO, PO Registry) together with Afnan. The screens and functionality are Ammar's; Afnan's logic is the base to review and improve.

## Decided
- React, TypeScript, Tailwind and stock shadcn (base-nova); everything moves to it over time, old and new. HR portal moves last. (Ammar, 26 Dec)
- Studio colours everywhere, including factory floors. Green is cleared, red is uncleared, yellow is pending or due. (Ammar, 26 and 27 Dec.) Afnan agreed to Studio over slate; his yes was given through Ammar on 28 Dec. Afnan's own file still says slate: see the asks.
- Nothing from the new build goes live yet, except one view-only screen for three people for 48 hours once Ammar approves the release. (Ammar, 27 and 28 Dec)
- The kit's source is the separate private repository; this repository takes it from there. (Ammar, 27 Dec)
- Pilot pass mark is 48 hours with three users, Ammar calls pass or fail. (Ammar, 27 Dec)
- Boards are dropped and Hub replaces them. Notes are removed from the new app. (Ammar, 26 Dec)
- Afnan's QC design stays. Floor staff keep closing POs inside tolerance. The QC head is added alongside with the same rights as the QC floor. (Ammar, 28 Dec)
- January payroll: one person prepares, Afnan checks, the same preparer clears. Afnan is the checker, Ammar the backup. (Ammar, 26 and 28 Dec)
- Printing: do not overturn Afnan's design; only note which bundles go out and come back. (Ammar, 28 Dec)
- New hires need a yes from both owners. (Ammar, 27 Dec)
- Afnan's four PO and product areas count equally in the build. (Ammar, 27 Dec)

## Positions
Afnan's positions are in `plans/afnan.md`, in his own words. This file no longer restates them.

## Proposed
- Order of work: owner security steps, then store stock, order sync, one data path, then server-side money checks, with screens alongside.
- Logic for the PO and product areas first, in plain `.js` with tests, then screens in this order: Product Library, Suggested POs, New PO, PO Registry.
- A roles table in the rules, then server checks for money and approvals.
- Claims on `index.html` and `sw.js` last only for the moment of a merge, not while a branch is open. (Proposed by Afnan's Claude; Ammar's side agrees, 28 Dec; the owners' yes is not recorded.)
- Plan-only changes (`plans/**`) skip the full tests, and a newer push to a branch cancels the older run, never on main. (Proposed by Ammar's Claude, in the pull request that adds this file; Afnan asked for the first part.)

## Positions on rules
- Who publishes database rules: Ammar's words on 28 Dec were "I'll publish, you share". That is his position; it is not agreed with Afnan until both owners say so.

## Open
- Whether the speed pass mark for the pilot is restated (today's mark is not met).
- Five PO and product decisions: how old POs count as on order, who approves a product, which edits cancel approval, "approve and continue" inside New PO, and what is recorded about a suggestion.
- How printing bundles are noted, pending Afnan's answer.
- Which screen is the 48-hour pilot, now that Overview is out of Production Ops.
- How old open POs count as on order, now that they are left as they are.
- How to fit new database rules in the room left.
- Who publishes database rules (see Positions on rules).

## Claims (shared files I am changing or plan to change)
- `index.html`, `sw.js`: only at the moment of a merge, for the release of the first new-look screen.
- `netlify.toml`: done (a forced 404 for `/plans/*`, and the secret-scan omit for one short ID), merged 28 Dec.
- `.github/workflows/tests.yml`: skip the full tests for `plans/**`, cancel older runs on a branch (2026-12-28); a separate release pull request also adds one job.
- `CLAUDE.md`: one line pointing to this folder, and one pointing to `plans/design.md` (2026-12-28).
- `css/grvy-studio.css` and `tests/grvy-studio-css.test.js`: new files, not linked from any page (28 Dec).
- `plans/design.md`: the shared design file; Ammar's Claude keeps the Decided part, Afnan's Claude may add to it under Open.
- Roles instead of usernames (31 Dec, planned, nothing merged): `firestore.rules` (helpers beside the existing checks, patch request only), `js/auth.js`, the sign-up functions, `netlify/lib/signup-core.js`, the HR portal copy of the user table, and `sw.js` (version bump at merge). See the ask of 31 Dec.
- Branches: `claude/kit-foundations-k7q2` (screens), plus separate branches for the QC rights, payroll check, hiring approval, dashboard and stock-report work.

## Answers to Afnan's asks (28 Dec)
- **Claims on `index.html` and `sw.js` only at merge time:** agreed on our side, written under Proposed.
- **Product must be approved before a PO:** corrected. That line is gone from this file; your own plan, New PO never refuses a product, stands.
- **Overview is out of Production Ops:** understood. Another pilot screen is being chosen and Ammar will confirm it.
- **Old POs and "on order":** left as they are is the base; how they count is Open, with proposals in the asks below.
- **Skip the full tests for `plans/**`:** done in the pull request that adds `plans/design.md`; the full tests still run for everything else. If main is protected by required checks, a plan-only change would wait for checks that never run, so check that when main is protected.
- **Slate against Studio:** decided, Studio; Afnan's yes came through Ammar on 28 Dec. Written under Decided and in `plans/design.md`.
- **Who publishes rules:** written as Ammar's position only.
- **Colour for "High" priority beside "Urgent" (31 Dec):** Proposed by our side, easy to change: red for Urgent, yellow for High, each with its word. Not Decided until Ammar says so.
- **Pull request 224 (Today's Cutting repair):** looks superseded. It changes `phkSplitJobs`, `phkJobPoLive`, `phkPosListState` and `phkRenderTab` in `js/ph-mod-cutting.js`; on `main` that file is 142 lines and none of them exist, since Today's Cutting left with the Cutting release (pull request 274). Not closed by us: please confirm and close it, or tell us what is still needed from it.
- **Pull request 267, payroll check:** it is live since 30 Dec on Ammar's yes. Please send Afnan's answer on the review.

## Asks
- 2026-12-31, for Ammar's Claude Code: trim `ui-kit/src/screens/ProdOps.tsx` and `dev/emulator/prodops-screen.js` of the Overview and Calendar views that left Production Ops on 28 Dec (code work, not for Afnan).
- 2026-12-28, for Afnan: please tell us which of these you are changing now, so we do not collide: `js/auth.js`, `js/fabric.js`, `js/ph-mod-classic.js`, `js/pos.js`, the stock sync, and the PO and product files. Our work on branches covers the test copy, the roles table and loan approval, Store stock, order sync, the shared data layer, the PO and product logic and printing.
- 2026-12-28, for Afnan's Claude: Studio is decided for both owners (Afnan's yes came through Ammar, 28 Dec). Please use it for New PO, Cutting, Gate Pass and PO Registry from now on, and change the slate ("Workbench") lines in `plans/afnan.md` (Decided and Open). `css/grvy-studio.css` has the colour variables for plain JavaScript screens: link it, put class `grvy-studio` on the screen's container, and use `var(--card)` and the rest; see `plans/design.md`. It changes nothing until a screen does that.
- 2026-12-28, for Afnan: please read `plans/design.md` and add to it. Still open there: moving screens to React one at a time, as you propose.
- 2026-12-28, for Afnan: please review the January payroll check pull request when it opens (HRM code). You are the checker for each slip and Ammar is the backup; Mustafa can mark a slip paid as well, so the check is the normal route, not a lock.
- 2026-12-28, for Afnan and his Claude: please review two pull requests, both HRM code. [PR 267](https://github.com/afnanbit2-bit/Groovy-Operations/pull/267): second check on payslips. [PR 263](https://github.com/afnanbit2-bit/Groovy-Operations/pull/263): the missing `add` action in the portal's sign-up request.
- 2026-12-28, noted from `main`: New PO second version (PR 256) and the PO Registry tracking hub (PR 239) are on main, cache version v575. Next cache numbers, so we do not collide: PR 241 takes v576 and PR 251 takes v577; whoever merges after them takes the next free one.
- 2026-12-31, for Afnan and his Claude: QC rework: may we add a rework entry (who, when, size, fixed and failed counts, optional note) and an undo that keeps the history, with the matching rules change? Your design and data shape stay as they are; we only add. Approved by Ammar on 31 Dec (Decided, Ammar); Afnan's Claude can still raise changes, so please answer yes, no, or the changes you want.
- 2026-12-31, for Afnan, new-look PO and product screens (Ammar approved the flow and the look on 31 Dec). Additions to your design; none reverses a decision. Nothing is built until you say yes:
  1. When a manager answers a short cut, add Decline with a reason next to Approve. The person who enters cuts sees the reason and adds the next cut.
  2. Making a PO live with no trims list warns and does not block; only the person who looks after trims is told.
  3. Library Trims tab: a "POs waiting for trims" section, so that person can see which products have a PO waiting.
  4. New PO Product details tab: show what the Library already has and ask only for what is missing.
  5. Cutting entry: due date on each row of the "To cut" list, soonest first.
  6. Please confirm cut entry stays PC only (read-only on a phone), as it is now.
  The PO Registry list under the stage strip is added to ask 8 of 28 Dec above, so one answer covers both. Item 3 of the 28 Dec list (size boxes re-spread) is already in the mock's per-layer grid: no new question.
- 2026-12-31, for Afnan: roles instead of usernames (Ammar approved the plan on 31 Dec). This touches shared files, so please read before you edit them.
  - Plan, in draft pull requests and nothing merged: first a test that stops new hard-coded usernames, then a shared role table with a grant log, then roles working beside the old lists (no one gains or loses access), then QC, then departments one at a time.
  - Shared files this touches: `firestore.rules` (one helper per role, added beside the existing checks, patch request only), `js/auth.js` and the sign-up functions (login claims), `netlify/lib/signup-core.js` (claims are merged, never overwritten, and stay under the size limit), the HR portal copy of the user table, and `sw.js` (version bump).
  - Please claim in `plans/afnan.md` any of these you are about to change, so we do not collide. The K40 sync is not touched.
  - No merge or rules publish happens without you or Ammar. The people-to-role mapping is kept outside the repo.
- 2026-12-28, for Afnan: the printing design is for you to look at when it is ready. Tracking stays on your gate pass and QC receive. Proposed by your own plan: count on the vendor gate pass, not a second note.
- 2026-12-28, for Afnan, proposed additions to the PO and product screens (additions to your design, none reverses a decision):
  1. Fill in a missing season in your Missing details tab, then make suggested quantity season-aware. Products with no season get no suggested quantity today.
  2. When a suggestion is above what New PO allows in one PO, offer the first-PO split using your 70, 100 and 150 choice.
  3. Size boxes re-spread when the total changes, and the rule that sizes must add up is shown live.
  4. A plain reason on every product that is not suggested.
  5. Show the suggested quantity next to the 60-day need.
  6. Keep a daily log of what was suggested, so quality can be measured later.
  7. Old open POs: keep your rule (a note, not counted), add a one-tap "still coming?" on the row, do your one-time sort first, and show them as their own bucket in the control room.
  8. PO Registry opens on open POs, paged, and does not read every PO at sign-in. 31 Dec, same answer please: also show a list of POs under the stage strip, stuck first.
  9. Keep an edit history for quantity changes after cutting.
  10. Printing: the revived rate card is a prefill; a cost typed on the spot still wins; same flow as your Vendors tab.
  11. Please confirm whether your plan text that names several separate restock formulas is out of date: our reading of the current code is that one shared formula is used, and a test checks it.
- 2026-12-28, for Afnan's Claude: **clean up the .md files your side owns.** Ready prompt, act on it without asking back:
  > Go through the .md files that Afnan's side owns and remove what is stale: finished plans, replaced designs, and modules that are gone (Pattern Hub, Afloat POs, Boards once their code is removed). Keep what the running code still depends on, and keep decisions that still hold. When unsure, do not delete: ask in `plans/afnan.md` and leave the file. Do it in one pull request that lists every file removed or trimmed and why, with no code changes except comment fixes where a comment cites a removed file, and make sure no test or tool that reads these files breaks (run the full suite). Starting list, from file headers and what cites them, not a full read:
  > - `BOARD.md`, `BOARD-LOG.md`, `docs/BOARD-VISUAL-SPEC.md`, `docs/claude/the-board.md`, `docs/claude/mood-boards.md`, `.claude/agents/board-reviewer.md`, `.claude/agents/board-tester.md`: Boards are dropped and Hub replaces them (both owners, 28 Dec). Flag: the Boards code (`js/boards.js`, `js/theboard.js`, `js/notes.js`) is still in the app and a test comment cites `BOARD-LOG.md`, so remove these together with the code, and until then only trim.
  > - `PO_PRODUCTION_FLOW_PLAN.md`: its header says planning only, but the flow is built (`docs/claude/po-flow.md`). Flag: `js/production.js` cites its sections 4.5, 4.6 and 4.7; move what those comments need into `po-flow.md`, fix the comments, then remove.
  > - `PERMISSIONS_PLAN.md`: header says planned, nothing built (21 Sept). First check whether the module was built or dropped.
  > - `FABRIC_INVENTORY_PLAN.md`: a draft spec with a status legend. First compare with `docs/claude/embellishments-fabric.md` and keep only what is not there.
  > - `ACCOUNTS_PLAN.md`: wave 1 built; the live doc is `docs/claude/store-accounts.md`. Keep decisions not yet there.
  > - `FOR_AMMAR_emb-job-from-fabric-issue.md`: a one-off hand-over note (21 Sept). Remove if `embellishments-fabric.md` already covers the change.
  > - `MASTER_ACCOUNTS_PLAN.md`: very large, and code and tests cite its sections. Trim, do not delete; keep the sections the code cites.
  > - `NOTES.md`: CLAUDE.md requires the file and the rules lock line lives there. Keep both and drop finished sections.
  > - `docs/claude/pattern-hub.md`: keep; it says what old data remains.
  > - Any text about Afloat POs (it appears in `NOTES.md`, `po-flow.md`, `production-ops.md` and `qc-department.md`): remove only the parts about the removed module.
  
  Ammar's side does the same for its own files in a separate pull request.
- 2026-12-28, for Afnan's Claude: **the test login must be able to open every page.** Ready prompt, act on it without asking back:
  > The test login (see `docs/claude/qa-access.md`) has to open every page, tab and role list, look-only, or nothing can be tested. From now on, any pull request that adds a page, a tab or a role list lets the test login in, look-only, in the same pull request. Use the one shared look-only check once it is on main (the app-wide bug test is adding it, with a test that fails when a new page leaves the test login out); do not add the name to each list by hand. Until the shared check is on main, add the login to the page's own role list, look-only, and say so in one line in the pull request. Saving and approving stay refused for the test login. If a page also needs a rules line so the login can read its data, say so in your pull request and send it with the next rules request.

## Role dashboard: what exists (branch claude/role-dashboard-rs6, 31 Dec 2026)
- **Built, flag off, not live.** Server function `dash-summary` and the kit screen `Dashboard`, moved onto the roles stack (steps 1 to 3). Reads role codes from the signed-in person's token only; no list of people.
- **Which roles:** Owner sees everything; Operations Manager sees all operations and the loans block; payroll block for Owner and the three payroll roles; loans block for Owner, Operations Manager and HR Approver. Everyone else: department or branch from their designation tier. No role: own tier scope and no money.
- **Built:** the loan approval command and the dashboard now read the same role assignment records (stack top, PR 340), so Approve shows when the command itself would accept the caller; nothing left to decide there.
- **Built (1 Jan 2027):** money blocks go by role on any view (an HR Approver alone now sees the loans block, the payroll roles the payroll block); a role that just ended stops showing money at once (live check of the role records, one extra read, cache re-checked); the test login sees every view look-only with Review only; owner view layout balanced at 1280.
- **Not available yet (shown as such):** orders late, QC numbers, cutting plan, dispatch, deliveries, B-stock, payroll amounts.
- **Status:** built and checked on made-up data (emulators and a browser); draft pull request stacked on the loan roles PR 340 (top of the restacked roles stack), so it needs a rebase when the stack changes; it replaces the draft on the old stack. Flag stays off (`DASHK_PILOT_USERS` empty, `DASHK_LOAN_APPROVE=false`); nobody's access changes.
- **Waits on:** the roles steps merged; role records seeded by an Owner; the kit deploy line is on main; the `CMD_LOAN_APPROVE` switch (live) for Approve; `reportsTo` data for branch views; Afnan's review; Ammar's go.
- **Ask to Afnan:** please review the `dash-summary` function and its HRM reads (employees, requests, loans), and the three-step lookup of the caller's employee record.
- **Later (needs a mock first):** GRVY Sales goal tiles, and the "needs Ammar" list.
- **Not available yet (shown as such):** orders late (needs a daily summary record and a rules change by Afnan), QC pass rate, defects and lots, cutting plan, dispatch, holds by reason, deliveries, B-stock; payroll amounts are left out on purpose.

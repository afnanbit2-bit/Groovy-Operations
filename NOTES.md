# NOTES.md — QC Department programme (persistent memory)

## Goal
- QC Department programme for flow:2 POs, milestones M0..M6.
- Hard constraint: no old-PO (legacy, no `flow` key) data lost or rewritten.
- Owner: Afnan.
- Work is delegated to subagents; main session plans, briefs, reviews.
- Merge to main when tests are clean.

## Decisions
- Tolerance: 2% of PO total; exact (no tolerance) under 40 units.
- Arfat excluded from the QC department.
- Access: afnan/ammar/mustafa all; faizan and haris EQUAL (M2: receive, disposition, all five tabs, Live POs write). Arfat excluded.
- Over-receiving allowed for flow:2 (warning, not block).
- D1-D19 defaults approved by owner.
- D1-D19 design docs were at /tmp/claude-0/s/603512507986/scratchpad/qcdesign2/ and qcsim/ — may be gone (scratchpad can be cleared).

- HRM for all workers (19 Dec 2026): `!isFulfil()` removed from empReadOwn/psReadOwn (umair reads only his OWN employee + payslip; employee_private privMine still refuses him); srqCreateOk accepts shift 'custom' (customStart/customEnd HH:MM, customLunch 45|60), optional scope person|department, empty dates only for department scope. Live release 2026-12-19 11:51 UTC.

## Files touched
- js/qc-live.js (M1 live sync; verified exists; M3 adds qclWantEntries/qclStopEntries/qclEntriesOf).
- M3: js/qc-write.js (new), firestore.rules (po_qc_entries block), js/production.js (qcRecord, _qcReworkGroups), js/ph-qc-write.js (phQcAddLot, phQcVoidLot), js/qc-dept.js (entry log card, voidEntry dialog), js/pos.js _PO_LINKS, js/prod-backup.js, firestore.indexes.json, sw.js, index.html, css/main.css, tests/qc-m3.test.js, tests/rules-emulator-qc-m3.js.
- CLAUDE.md (Session memory rules section added, 921961b).
- NOTES.md (this file).
- Earlier QC work (see git log): QC writers (M0), data check (M0.5), carton PDF (M0.7), QC Department phases 0-5.

- 19 Dec 2026: firestore.rules = header + live text byte-exact (crude-strip md5 49f2f7da...); rules-candidates/ deleted; tests/rules-expand.js (expands qin/ruid/kEq/dko/strM/intB/numB, reindents, restores dropped `if false` denies from tests/fixtures/rules-dropped-denies.json only where the block grants no such op, adds block marker comments, idempotent); tests/rules-emulator-employees.js (umair reads own record/slip, others refused), tests/rules-emulator-hrm-portal.js (5 srq custom-shift tests), tests/rules-emulator-employee-private.js + rules-emulator-qa.js (text anchors), tests/ph-mod-classic.test.js (md5 allow-list 0c8c6624...), anchors in hrm-holidays, patterns, ph-data, ph-marks, project-denim-returns, shopify-article-rollup/ignore/typeseason, store-accounts, warehouse-returns.

## Gotchas
- Rules publish order: Phases 0-1 rules (md5 771fdfa1253cac0e96b1a12a828d95df) BEFORE code; Phase 5 file (md5 ffb828633424bbd9a270a792f1badecd, 3653 lines) only after code is live a few days. Owner has NOT confirmed either published (SUPERSEDED 19 Dec 2026: M3 rules are live, see end of file).
- 15 known failing tests on main from other sessions:
  - master-accounts-couriers-screens x2
  - shopify-ignore
  - theboard
  - ph-integration
  - ph-jobcopy
  - ph-mod-admin / calendar / cutting / monitor / queue / reports (trailing-CSS checks)
  - piece-profile
  - qc-dept-retire (raees nav)
  - patterns (startApp wrap)
- Never modify legacy golden tests/fixtures.
- sw.js CACHE_VERSION collides on every merge; bump past both sides.
- Only .claude/worktrees is ever untracked; it is not committed.
- Integration worktree path: /tmp/claude-0/s/603512507986/scratchpad/integ.
- Nothing yet run on real Firestore or a phone.
- Merged origin/main (307a279, sw.js v457) into the M3 branch 18 Dec 2026; the old local `main` was just stale. sw.js CACHE_VERSION is v458.
- M3 design lives in /tmp/claude-0/s/603512507986/scratchpad/qcsim/plan-v2.md (sections 2, 4, 6) and qcdesign2/design.md + owner-decisions.md (may be gone).
- Existing void is lots only (phqcLotVoidOk, firestore.rules ~2960; phQcVoidLot in js/ph-qc-write.js).
- stock_transfers/bstock_items/bstock_cartons rules are `allow write: if signedIn()` (firestore.rules:455-457); tests/qc-m2.test.js:59 pins that and must change on tightening; counters rule must stay untouched.
- Publish order for M3: (1) additive rules, (2) code, (3) tightening later in a separate release after caches refresh.
- M3: qcEntryCount on the PO must move +1 in the same commit as each entry (rules getAfter); a non-QC-ops saver (Arfat) writes no entry (rules would refuse) so the log can be shorter than the PO arrays; device clock >5 min off refuses the save.
- M3: a voided disp appends NEGATIVE rows (voidOf, src) to qcDispositions; _qcReworkGroups subtracts them; do not delete them.
- M3: emulator runs locally: npm install firebase-tools@13 @firebase/rules-unit-testing firebase in a scratch dir, then EMU_DEPS=... firebase emulators:exec --only firestore --project demo-qc "node tests/rules-emulator-qc-m3.js"; kill the java emulator if a pipe closes early.
- (SUPERSEDED 19 Dec 2026) The 262,144-byte source limit and 'repo file is publishable as is' were WRONG: the real cap is 256,000 bytes of COMPILED executables, enforced at release creation; publish the crude-stripped text, never the commented file. See the 19 Dec 2026 deploy section below.
- RESOLVED 18 Dec 2026: the "17 lines missing" was a stale local main. Ammar's lockdown (empReadOwn, psReadOwn, psExtOk, signup_requests, user_accounts, paid payslip never deletable) is in the repo and in firestore.rules now.
- Console compiler is STRICTER than the emulator (the emulator passes both): ternary branches must have the same type. Fixed 18 Dec: leave days `d.halfDay ? 0.5 : float(d.dates.size())`; maDisputeOk `row` map-or-null ternary replaced by maDisputeRow(n, h) after a list/size guard. Unsure (not changed, published for months): maTrWho / maClWho `... ? h[to] : null` (string vs null), `was = resource == null ? null : ...`.

## Done
- QC Department phases 0-1: 756c65a; phase 2: 8a73790 (merge 7ebdcf9); phase 3: 8dba28e (merge 9af1fb9); phase 4: 5ee739c (merge 8235d43); phase 5: 207b9cb (merge 16a17ab).
- Over-receiving for flow:2: 444160b.
- M0 safe QC writers: a1a559f, merged 6c9fa25 (v431).
- M0.5 read-only data check: 1a95be7, merged a3836c9 (v434).
- M0.7 carton PDF: 29b911e, merged 656059d (v435).
- M1 live sync: 4bce980, merged 765b481 (v436), js/qc-live.js.
- CLAUDE.md session memory rules: 921961b.

- M2 equal rights Haris/Faizan: branch qc-m2 (v437). js/qc-dept.js QCD_FULL shared by all five; js/ph-data.js _PH_QC_USERS=['faizan','haris']; firestore.rules isQcFloor() gains haris@groovy.op (ONLY rule change; stock_transfers/bstock_* are signedIn()). tests/qc-m2.test.js. Rules publish BEFORE code.

- M3 first cut (branch ccr-04503767-u2ty4l, v438): po_qc_entries (receive + disp), qcEntryCount binding, voids, entry log card, listener. New js/qc-write.js; rules block po_qc_entries (additive). Tests qc-m3 (112) + rules-emulator-qc-m3 (64, real rules engine locally). See docs/claude/qc-department.md "QC M3".

- Rules comment trim + size guard (18 Dec 2026): firestore.rules 269,482 -> 229,695 B, comments only (stripped text byte-identical, token compare 0 diffs, emulator qc-m3 64/0); tests/rules-size.test.js; tests/ph-mod-classic.test.js md5 allow-list gained 2e04fe59... (its convention).

- HRM release 2026-12-19 11:51 UTC published live (md5 412df9cb0300e38d946f69bafbca87a4, 143,636 B); repo firestore.rules now carries the same behaviour edits.

## Next
- M3 DECIDED (Afnan, go with recommendations): A server-bound stamp (not a second person), B own 24h + managers, D legacy gets no entries, E client at +-5 min, F receive + disp only.
- M3 deferred: entry types transfer/box/rework/carton_out/close/start; separate LATER release tightening stock_transfers/bstock_items/bstock_cartons (+ change tests/qc-m2.test.js:59; confirm who else writes them; Arfat boxing); sat/server time; rules-emulator-qc.js has 8 stale Haris-refused failures since M2.
- M3 owner action: republish firestore.rules (additive) BEFORE the code goes live; deploy firestore.indexes.json (poId+at). Not verifiable from the repo.
- (old list, kept) M3 awaiting Afnan decisions A-H:
  - A: meaning of "verified stamp" (server-bound stamp vs second-person sign-off).
  - B: void window (own 24h + managers vs managers only).
  - C: tightening scope/timing (Arfat boxing removed).
  - D: legacy no-flow POs get no entries (recommended).
  - E: clock binding (serverTimestamp bridge vs client `at`, 5 min window).
  - F: entry types in first cut.
  - G: whether Phase 0-1, Phase 5 and M2 rules are published.
  - H: poId+at composite index deploy.
- M4: Rework tab + partial work UI + carton tools.
- M5: reports, bells, Excel.
- M6: health checks, cleanup.
- Size guard: done (tests/rules-size.test.js, budget 245,000 B).

---

# HRM portal, Phase 1 (separate programme; same branch claude/project-thread-jz73bd, PR #118)

## Goal
- Phase 1: data layer, My Profile v2, GradeBadge, My Team org chart, Sign-up Requests UI (flagged OFF).

## Decisions
- Registry shim + ScopedStore; worker never does broad reads.
- Grade from stored employees.paygrade; gradeFor is a tested port only.
- Sign-up API is an interface (fake + HttpSignupApi); endpoint path proposed; approval server-side only.
- See DECISIONS.md P1-1..P1-18.

## Files touched
- hrm-portal/src/{data,logic,api,config,stores,views,components,styles}, router.ts, nav.ts, session.ts, Shell.vue, ProfileChip.vue; tests/*.
- DECISIONS.md, PROJECT_SUMMARY.md, NOTES.md. Not touched: sw.js, js/*, firestore.rules.

## Gotchas
- js/profile.js:611 full-replace setDoc wipes banner/askMe.
- No reportsTo, user_accounts, signup_requests or staff_requests in repo/rules; sign-up function absent.
- Node 20 needed: npx -y -p node@20.

## Done
- All Phase 1 screens, 116 vitest tests, Playwright 44 combos, repo checks green.

## Next
- Phase 2+; additive reportsTo/empId in user_profiles; sign-up server + rules.


## Phase 2 (HRM portal, branch claude/project-thread-jz73bd, same draft PR #118)
### Goal
- Leave, attendance requests, payslips, advances, kiosk requests, announcements, Home, notifications in `hrm-portal/`. No main-app, rules or payroll edits; nothing published.
### Decisions
- Details: DECISIONS.md "Phase 2" (P2-1..17), write-path table F, gotchas G.
- New collections behind flags (default OFF): `VITE_KIOSK_REQUESTS`, `VITE_ANNOUNCEMENTS`, `VITE_SELF_SERVICE`. Proposed rules in `hrm-portal/rules/*.rules.txt`, emulator test `tests/rules-emulator-hrm-portal.js` (92 pass).
### Files touched
- `hrm-portal/src/{data,logic,stores,views,components,styles/phase2.css}`, `nav.ts`, `router.ts`, tests `phase2.*.test.ts`, `leave.parity.test.ts`.
### Gotchas
- Workers cannot create leave/advance/attendance requests or read `hrm_policies` under today's rules.
- `js/profile.js:611` full-replace setDoc (follow-up for Afnan).
- No DOB stored: birthdays empty. HR poster identity open question.
### Done
- 2,413 vitest, 92 emulator, 104 Playwright combos, typecheck/build Node 20, repo checks invariants/hrm-portal-wiring/netlify-node20.
### Next
- Ammar: steps in PROJECT_SUMMARY.md "6b". Then Phase 3 (Attendance, Reports hub, Leave calendar).


## Phase 3 (HRM portal, branch claude/project-thread-jz73bd, same draft PR #118)
### Goal
- Attendance (Daily, Monthly), Check-ins, Attendance Requests approval, Shift Timings, Overtime, Reports hub in `hrm-portal/`. No main-app, rules, payroll, sync edits; no attendance writes; nothing published.
### Decisions
- Details: DECISIONS.md "Phase 3" (P3-1..15), rule-vs-code table I, write paths J, gotchas K.
- Read-only RTDB adapter `data/attendanceSource.ts`. Maths ported from the CODE with parity tests (shifts, corrections, overtime, attendance range).
- Three new switches, OFF in a real build: `VITE_SHIFT_SETTINGS_WRITE`, `VITE_OVERTIME_WRITE`, `VITE_CORRECTIONS_WRITE`. Gate scope `'write'` (reads allowed).
- Main app has NO request flow: Approve = main-app correction when the switch is on, else mark-only.
- Reports: client-side, in-house SVG, CSV export, favourites in localStorage. Payroll register (Phase 7) and Advances (Phase 6) stubbed.
### Files touched
- `hrm-portal/src/{data/attendanceSource,devAttendance,gate,registry,scope,devFixtures,provider,types,fakeAdapter}.ts`, `logic/{shifts,corrections,overtime,attendance,reports,charts,csv,requests}.ts`, `stores/{attendance,shifts,overtime,reports,requests}.ts`, `views/{Attendance,Checkins,ShiftTimings,Overtime,Reports,AttRequests,Home}.vue`, `components/{ReportTile,DeltaLine}.vue`, `nav.ts`, `router.ts`, `config/flags.ts`, `styles/portal.css` (orphan comment line removed), tests `phase3.*`, `reports`, `*.parity`.
- Not touched: `firestore.rules`, `sw.js`, `js/*`, `attendance-sync/`, payroll.
### Gotchas
- sync.js lines 107-108 file punches under the UTC date (open bug, not fixed).
- `portal.css:84` orphan `=====*/` swallowed the light-theme `--v-*`/`--dng-*` variables (fixed; this was the build warning).
- Dev fixtures: `?devfloor=1` adds 15 floor people; the fake feed depends on the real clock.
- Months with no feed data show everyone absent (main-app rule); the report warns.
### Done
- Vitest, typecheck, build under Node 20; Playwright on the built portal; repo checks. Numbers in PROJECT_SUMMARY.md "Phase 3".
### Next
- Ammar: steps in PROJECT_SUMMARY.md Phase 3 "What Ammar runs". Then Phase 4 (Holidays and calendar).


## Phase 4 (HRM portal, branch claude/project-thread-jz73bd, same draft PR #118)
### Goal
- Holidays screen in `hrm-portal/`: suggest (date-holidays), moon-day confirm/shift, owner save behind a flag, read for all. No main-app, rules, payroll, sync edits; nothing published.
### Decisions
- Details: DECISIONS.md "Phase 4" (P4-1..15), write path M, gotchas N.
- Stored shape unchanged: `hrm_policies/main.holidays = [{date,name}]` (js/hrm-shifts.js). One list; leave + attendance read it already.
- New switch `VITE_HOLIDAYS_WRITE=live` (OFF in a real build). Gate accepts either shift or holidays switch for hrm_policies/policy_change_log (`also`).
- Owners only write (rules isOwner); managers read. Worker real read refused by rules (hrm_policies isOM): NeedsRules state; open question P4-6.
- `date-holidays` 4.0.1 pinned, lazy chunk, `languages:['en']`. Licences in `hrm-portal/THIRD_PARTY.md` + screen footer.
### Files touched
- `hrm-portal/src/{logic/holidays,stores/holidays,views/Holidays,data/{gate,registry,devFixtures,provider},config/flags,router,views/Home,styles/phase2}`, `package.json`/lock, `THIRD_PARTY.md`, `README.md`, tests `holidays.{parity,logic,stores,screens}`.
- Not touched: `firestore.rules`, `sw.js`, `js/*`, `attendance-sync/`, payroll.
### Gotchas
- Package gives Urdu names unless `languages:['en']`; `date` is a local string; 2027 Mawlid and Independence Day both 14 Aug (save check names the clash; HR shifts one).
- Screen tests use the real clock for year tabs.
### Done
- Vitest 2,636, typecheck, build Node 20; Playwright 24 runs; repo checks invariants/hrm-portal-wiring/netlify-node20.
### Next
- Ammar: steps in PROJECT_SUMMARY.md Phase 4 "What Ammar runs". Decide worker read (P4-6). Then Phase 5.

## Phase 5 (HRM portal Recruitment, branch claude/project-thread-jz73bd, same draft PR #118)
### Goal
- Openings, Post a Job (5 steps), Candidate book, Interviews, Onboarding checklist; owner/manager only; writes behind `VITE_RECRUITMENT_WRITE`.
### Decisions
- New collections job_openings, job_applicants, interviews, onboarding_tasks; proposed rules in `hrm-portal/rules/recruitment.rules.txt`, not published. Full list: DECISIONS.md P5-1..P5-18.
- Owners post; managers do candidates/interviews/onboarding; CNIC last 6 only; no uploads; `fullName` not `name`.
### Files touched
- `hrm-portal/src/{logic/recruitment,stores/recruitment,views/{Openings,Candidates,Interviews,Onboarding},components/{PostJob,PostJobPreview,RichText,ScheduleDialog},styles/phase5.css,data/{gate,registry,devFixtures},config/flags,nav,router,main}`, `hrm-portal/rules/recruitment.rules.txt`, `hrm-portal/tests/recruitment.*.test.ts`, `tests/rules-emulator-hrm-portal.js`.
- Not touched: `firestore.rules`, `sw.js`, `js/*`, `attendance-sync/`.
### Gotchas
- `fromStored` sets name = doc id. Mock seed breaks its own start/close rule. Refs are client max+1.
### Done
- Vitest 2,718 (31 files), typecheck, build, emulator 250/0, Playwright owner/manager/worker 1280/360 dark/light 0 errors, repo checks.
### Next
- Ammar: PROJECT_SUMMARY.md Phase 5 "What Ammar runs". Then Phase 6 (Employees, Exits, Convert to employee).

## Phase 6 (HRM portal Employees, Exits, Advances, Loans, Piece rates, Policy; branch claude/project-thread-jz73bd, same draft PR #118)
### Goal
- Port the old HRM screens with the logic intact: Employees, Exits (behind exitActive), Advances approvals, Loans, Piece rates, Policy Engine, Change Log. Writes behind five switches, all OFF.
### Decisions
- New DataAdapter.transact and ScopedStore.transactStaff (staffTx doctypes only). Logic ported as pure TS with vm parity tests. Pay rules (bands, loan table, deduction order, discount) read only. Full list: DECISIONS.md P6-1..P6-17.
- New collection needing rules: user_accounts (proposed `hrm-portal/rules/user_accounts.rules.txt`, not published).
### Files touched
- `hrm-portal/src/{logic/{ppol,exits,loans,pieceRates,employees,policy,advances},stores/{p6,employees,advances,loans,exits,policy,pieceRates},views/{Employees,Exits,Loans,PieceRates,Policy,PolicyLog,Advances,Onboarding},components/AdvancesStaff.vue,data/{types,firestoreAdapter,fakeAdapter,gate,registry,scope,devFixtures,provider},config/flags,nav,router}.ts|vue`, `hrm-portal/tests/*` (7 new files), `hrm-portal/rules/user_accounts.rules.txt`, `tests/rules-emulator-hrm-portal.js`, DECISIONS.md, PROJECT_SUMMARY.md, README.
- Not touched: `firestore.rules`, `sw.js`, `js/*`, `attendance-sync/`.
### Gotchas
- hrm.js has no module.exports (tests cut functions out and run in a vm). A transaction read carries `id`; strip it before a set. user_accounts has no rule today. Policy toggles are the strings 'true'/'false'.
### Done
- Vitest 2,799 (37 files), typecheck, build, emulator 258/0, Playwright 96 loads 0 errors, repo checks.
### Next
- Ammar: PROJECT_SUMMARY.md Phase 6 "What Ammar runs". Then Phase 7 (payroll calculation, exit settlement, pay rules editing).
## Phase 7 (HRM portal Payroll, branch claude/project-thread-jz73bd, same draft PR #118)
### Goal
- Port payroll with the logic intact: Due, All staff, Runs, History, Period sheet, slip dialog, approve, unapprove, mark paid, pay selected. Writes behind `VITE_PAYROLL_WRITE` (OFF).
### Decisions
- Engine copied mechanically from js/ (ts-nocheck, reached via `payAny.ts`), parity tested in a vm. Not built: save/recalculate, piece draft, OT-period approval, Exit settlement, PDF. No new rules (existing ones cover every write). Full list: DECISIONS.md P7-1..11, W (rule vs code), X (gotchas).
### Files touched
- `hrm-portal/src/{logic/{payPeriods,payrollCore,pieceCore,purchasesCore,payIndividual,pieceExt,payAny,payroll},stores/{payroll,payrollWriter},views/Payroll.vue,components/PayslipDialog.vue,config/flags.ts,data/{gate,registry}.ts,router.ts}`, `tests/payroll.*.test.ts`, `tests/payWorld.ts`, `tests/rules-emulator-hrm-portal.js` (+8).
- Not touched: `firestore.rules`, `sw.js`, `js/*`, `attendance-sync/`.
### Gotchas
- Date.now 1 ms drift in ext parity (masked). Emulator `as(w)` makes a new Firestore per call. Playwright ESM import needs createRequire('/opt/node-tools/node_modules/'). Emulator deps live in /tmp/emu.
### Done
- Vitest 2,850 (41 files), typecheck, build, emulator 266/0, Playwright 52 combos 0 problems, wiring 44, invariants 806, netlify-node20 52.
### Next
- Ammar: PROJECT_SUMMARY.md "WHAT AMMAR MUST RUN MANUALLY, IN ORDER". Then save/recalculate in the portal.

---

# HRM portal, Ammar's answers 18 Dec 2026 (same branch)

## Decisions
- Mustafa approves/pays: no change (DECIDED). Loans owners-only: no change (DECIDED). Org chart: deferred.
- OT from minute 31 = stored policy `hrm_policies/main.otCountFrom = 'afterThreshold'`; engine default stays 'shiftEnd' (parity); staged as manual step M-OT1 (PROJECT_SUMMARY D.9); banner `ot-countfrom` on Overtime + Shift Timings (`countFromNote`, `OT_COUNT_FROM_DECIDED`).
- user_accounts read: owners + Mustafa + own (Arfat no); Employees Login column for owners+Mustafa, fingerprint toggle owners only.
- Announcements post/edit: `anPoster()` = owners + Mustafa; store `canPost`.
- Openings: Start date -> Issue date, stored `startDate` -> `issueDate`, form `start` -> `issue`; rule closeDate >= issueDate.
- `useActor().u` in dev keeps a real login if the session names one (tests: boot({user:'arfat'})).

## Files touched
- rules/{user_accounts,announcements,recruitment}.rules.txt; src/stores/{announcements,employees,overtime,shifts,p6}.ts; src/logic/{overtime,announcements,recruitment}.ts; views Employees, Announcements, Overtime, ShiftTimings; PostJob(+Preview); registry, devFixtures; tests/ammar18dec.test.ts, helpers.ts, recruitment.logic.test.ts; tests/rules-emulator-hrm-portal.js.

## Done
- Vitest 2,864 (43 files), vue-tsc, build Node 20, emulator 272/0, Playwright 60 combos 0 problems, wiring 44, invariants 806, netlify-node20 52.

## Next
- Ammar: step M-OT1; publish rules; P7-3, P4-6 still open.

## Project Denim v2 Phase 1 (18 Dec 2026, branch denim-v2-phase1)

### Done
- New js/pdv2-ui.js (pdv2Nav, sheet, toast, skeleton); tabs in _pdBuild via pdv2Nav; PD_STAGES + strip + CSS deleted; .pdv2- CSS in the project-denim block; sw v438.
- New tests/project-denim-shell.test.js; denim tests load pdv2-ui.js first.
### Gotchas
- #main-content never scrolls (document does): sticky needs `#main-content:has(>.pd-wrap){overflow-y:visible}` + top:52px (after the END marker).
- Sheet/toast have no production caller until P2/P3.
### Next
- P2 Overview with charts (see /mnt/project-files/denim/implementation-plan.md).

## Project Denim v2 Phase 1c (18 Dec 2026, branch denim-v2-phase1b)
### Done
- Full-screen Denim + Home bar (pdv2Fs* in js/pdv2-ui.js, showPage wrap, CSS block `project-denim-shell`); icon+label sidebar from 1024px; About toggles; SVG status icons; dates `18 Dec 2026`; v447.
### Gotchas
- Bug FAB sets display inline: hiding it needs !important. Shell CSS selectors name app elements, so they sit OUTSIDE the `project-denim START/END` block (a test limits that block to .pd-/.pdv2-).
- `.pd-ptiles` needs `grid-template-columns:none` at <=700px or the 2-col `.pd-tiles` rule wins and tiles stack.
### Next
- P2 Overview + charts; P3 date-range sheet, export, detail sheet.

## Payroll rule changes (Ammar, 18 Dec 2026, branch claude/project-thread-jz73bd, draft PR)
### Decisions
- Cap enforced (min in hshiftComputeOt; clamp in hshiftOtSummary; cap 0 = nothing counts); Sunday not late (hshiftLateCutoff: holiday or !workDay -> null); OT rate unchanged; unpaid half day = 0.5 absent.
### Files touched
- js/hrm-shifts.js, js/hrm.js (2 absent sites, chip text, policy descs), js/hrm-leave.js (words), js/payslip-screen.js (note); portal: logic/shifts.ts, attendance.ts, policy.ts.
- Tests: hrm-overtime/shifts/leave/holidays .test.js, fixtures/hrm-corr-golden.json (1 case), hrm-portal/tests/rules18dec.test.ts, attendance.parity, synthetic.paytest.
- Docs: DECISIONS.md AA, PROJECT_SUMMARY.md H, docs/claude/payroll.md.
### Gotchas
- tests/run.js filters by substring: `node tests/run.js monitor` also runs ph-mod-monitor; judge failures per file.
- Real-run comparison reruns offline from /tmp/paytest raw_*.json (stageA.js, realrun test copied into hrm-portal/tests then removed, stageC.js); results byte-identical to the earlier run.
### Done
- Rebased the branch on origin/main, implemented both engines, tests, docs.
### Next
- Afnan reviews the PR (HRM code). Nothing to set on Netlify for this change.

## Project Denim v2 Phase 2 (18 Dec 2026, branch denim-v2-phase2)
### Done
- Overview tab (first, default) with KPIs + donut/funnel/weekly/cash charts: js/pdv2-overview.js (pure pdv2ovMetrics + SVG render), tests/project-denim-overview.test.js (60), CSS in project-denim block, sw.js precache + version bump.
### Gotchas
- `.pdv2-seg` (nav) and `.pdv2-bar` (Home bar) already exist: chart classes are `.pdv2-arc` / `.pdv2-col`. `--c` is the tone colour: never reuse it for a length (use `--len`).
- mkEnv in project-denim-parcels.test.js sets `_pdView='parcels'` by default (page default is now overview).
- Playwright CLOCK stub is 26 Sep 2026: seed dates must be earlier than that for week charts.
### Next
- P3 date-range sheet, filters, Excel export.


---

# NOTES: QA account in the HRM portal (18 Dec 2026, branch claude/project-thread-jz73bd)
## Goal
- Ammar asked "why is test shut off". Let role qa (claude@groovy.op) through the HRM gate in all modes, read-only everywhere in the portal.
## Decisions
- qa needs verified email AND uid (QA_UID, same as firestore.rules isQa); claim/table alone never enough. Stricter than isQa (either).
- Read-only = 3 layers (readOnlyAdapter, ScopedStore.refuseIfReadOnly, featureOn readOnly) + password/photo/signup guards.
- QA views as 'afnan' (useActor.u, actingAs) so owner-gated screens show; every write gate adds !isQa.
- firestore.rules NOT edited: emulator shows 30/31 portal collections readable by QA (attendance_requests has no rule for anyone), 0 writable.
## Files touched
- netlify/lib/hrm-gate.mjs; tests/hrm-gate.test.js, tests/deno/hrm-gate-edge.deno.js, tests/rules-emulator-hrm-portal.js.
- hrm-portal/src: data/readOnly.ts (new), data/scope.ts, provider.ts, types.ts, config/flags.ts, auth/session.ts, password.ts, api/cloudinary.ts, useSignupApi.ts, stores/*, views/*, components/{Shell,SecurityTab,ProfileChip}.vue.
- hrm-portal/tests: qa.readonly.test.ts, qa.screens.test.ts (new), helpers.ts (role qa).
- Docs: DECISIONS.md AB (+D6 note), PROJECT_SUMMARY.md I, hrm-portal/README.md.
## Gotchas
- A disabled Vue-bound button has attributes('disabled') === '' (falsy): compare to undefined.
- Dev server logs a favicon.ico 404 for every role (not from this change).
- sw.js untouched: no precached file changed (check-cache-version says nothing to bump).
## Done
- Gate + tests (node 199, deno 67), portal Vitest, emulator 308, vue-tsc, build, wiring, invariants, netlify-node20, Playwright 1280/360.
## Next
- Netlify: HRM_COOKIE_SECRET must be set (32+ chars). Then Ammar/Afnan open /hrm signed in as claude (not done here).

---

## Passkeys on ops.groovypakistan.com (Related Origin Requests)
### Goal
- Old passkeys (rpId groovyoperations.netlify.app) work from https://ops.groovypakistan.com; rpId fixed to old host for both.
### Decisions
- originInfo: SITE_HOST + RELATED_ORIGIN_HOSTS -> {origin: real origin, rpId: SITE_HOST}. Previews/localhost/Host-env hosts keep rpId = own host (no ROR there). Verification stays exact-string.
- .well-known/webauthn lists only the NEW origin (the rpId host's own origin needs no entry).
### Files touched
- netlify/functions/passkey.js, .well-known/webauthn (new), netlify.toml (headers only, no redirects), tests/passkey.test.js, sw.js (v450), docs/claude/login-and-phone.md.
### Gotchas
- Keep RELATED_ORIGIN_HOSTS and .well-known/webauthn identical. The old host must stay up (it IS the rpId).
- Netlify serves real files before the /* catch-all (not forced); dot-dir .well-known is published (publish = ".").
- js/auth.js app-lock get() (~l.1701) has no rpId -> defaults to page host; localStorage is per-origin so new host has no lock record anyway.
### Next
- After deploy: curl -i https://groovyoperations.netlify.app/.well-known/webauthn (expect application/json); test fingerprint sign-in on the new host (Chrome 128+/Safari 18+).
- Lock record now stores rpId (srv.rpId or location.hostname); lockUnlock passes rpId only when rec.rpId present (old records unchanged). js/auth.js, tests/login.test.js, sw.js v451.

---

# NOTES: passkey sign-in vs HRM gate (18 Dec 2026, branch claude/project-thread-jz73bd)
## Goal
- Owner signed in by passkey got 403 from hrm-session. Fix server-side, fail closed.
## Decisions
- Cause: passkey = custom-token sign-in (provider 'custom', no email claim) -> deriveRole 'unapproved'. Verified in code only.
- resolveRole + createIdentityLookup (accounts:lookup, public web key, 4 s timeout): need 200, localId === sub, USER_DEFS portal row, qa keeps email+uid pin. Custom-token email claim never trusted.
- Reason-code console.log on every refusal in hrm-session; no tokens/emails.
- Signed-out bare 403 on GET /hrm/ is by design; left.
## Files touched
- netlify/lib/hrm-gate.mjs (WEB_API_KEY, deriveRole reasons, resolveRole, createIdentityLookup), netlify/functions/hrm-session.js (resolve + refuse logging), tests/hrm-gate.test.js (G7b, 239 assertions).
- Docs: DECISIONS.md AC, PROJECT_SUMMARY.md J.
## Gotchas
- Merged origin/main (PR #120): NOTES.md conflict only (both sections kept). Deno not installed here: edge test not run (edge file untouched, shared module still import-free).
- Unverified: lookup against live Identity Toolkit; whether the web key is referrer-restricted (Referer header sent from request host).
## Next
- After merge: Ammar signs out/in, hard refresh; if still refused read the hrm-session function log reason code.

## HRM single nav link (18 Dec 2026)
- Goal: sidebar + phone bar HRM = one item to /hrm/ (owner/manager only).
- Files touched: js/shared.js (buildNav hrmNav, _renderMobNav HRM button, openHRMPortal; removed openHRMSheet/toggleHRMNav/hrmSubItems), sw.js v454, tests/hrm-nav-portal.test.js (new, replaces hrm-subnav-height), tests/hrm-leave.test.js, tests/hrm-exit.test.js, DECISIONS.md.
- Gotcha: old in-app hrm pages stay routable via showPage/hash; only nav entries removed.
- Revert: revert the merge commit.


---

# K40 sync: Karachi date fix (18 Dec 2026)

## Goal
- attendance-sync/sync.js filed 00:00-04:59 PKT punches under the previous day (UTC date).

## Decisions
- Added `karachiDate(d)` (Intl en-CA, Asia/Karachi) inside sync.js; used for `date` and `today`.
- Kept inside sync.js (no new file): install.bat/pull.js deploy only the existing files, a new module might not reach the PC.
- `fmtTs`, `time`, cursor, push paths left as is (local PC time, fine on a Karachi PC).

## Files touched
- attendance-sync/sync.js (helper + 2 call sites)
- tests/k40-sync-karachi-date.test.js (extracts helper from source; boundary instants)
- /mnt/project-files/hrm/k40-misfiled-punches-datafix-proposal.md (not in repo)

## Gotchas
- node-adodb returns CHECKTIME as JSON "...Z" (JScript toJSON), so `new Date()` is a true instant; fmtTs/toTimeString use PC-local time.
- iclock.js (pull.js path) takes date from the device local string: not affected.
- attendance-sync is not served: sw.js CACHE_VERSION not bumped.
- Sync PC must be updated by hand (copy new sync.js, restart node/task).

## Done
- Test passes under TZ=UTC, Asia/Karachi, America/Los_Angeles; node --check ok.

## Next
- Owner: update sync PC; decide on data-fix proposal (scan first, nothing run).

## Goal
- HRM portal: every VITE_* switch default ON (18 Dec 2026, Ammar).
## Decisions
- `envOn` in hrm-portal/src/config/flags.ts: unset/live/on/1/true = ON; off/0/false/no/disabled = OFF. qa never gets a write switch. DECISIONS.md AD.
## Files touched
- hrm-portal/src/config/flags.ts, NeedsRules.vue, comments in stores/views, README, DECISIONS.md, PROJECT_SUMMARY.md, tests (flags.defaults.test.ts new; 8 files set `off` deliberately).
## Gotchas
- Vite inlines VITE_* only if present at BUILD (Netlify scope must include Builds). Verified by building with live.
## Done
- Vitest all pass; see still-off.md in /mnt/project-files/hrm/portal-phase0/.

## Goal
- HRM portal fixes from Ammar's live Home review (18 Dec 2026): active-only counts, policy-start counting, 12-hour clock, holidays from today.
## Decisions
- `isActiveEmployee` (logic/active.ts) = status not inactive and active!==false; used everywhere. DECISIONS.md AE.
- `countsOn` (logic/policyStart.ts) is the single start-date helper; computeRange/dailyRows gate on it; blank attendanceCountsFrom = nothing counted.
- Holiday suggestions >= today (Karachi); planSave refuses past suggested rows.
## Files touched
- hrm-portal/src/logic/{active,policyStart,attendance,reports,directory,holidays,dates}.ts, stores/*, views/{Home,Attendance,Employees,Holidays,...}.vue, tests/{policyStart,ammar18dec2}.test.ts (new) + 4 adjusted.
## Gotchas
- Parity tests give the policy attendanceCountsFrom (original ignores it). Correction message "(24-hour)" kept for parity with js/hrm-corrections.js.
## Done
- vitest all, vue-tsc, build, hrm-portal-wiring, invariants, netlify-node20 pass.
## Next
- After deploy: check Home shows ~39 people, 0 late marks before 18 Dec, 12-hour clock.

---
# Portal sweep, 18 Dec 2026 (branch claude/project-thread-jz73bd)

## Goal
- Open up the whole HRM portal, find what was missed, fix the small safe things (Ammar's "what else have you missed?").
## Decisions
- DECISIONS.md AF. One `WriteOff.vue` for all write-off notes (hidden for QA). `stub` report kind deleted; "out" report is a link to /loans.
- Overtime banner text only reworded; engine and default `shiftEnd` untouched.
## Files touched
- hrm-portal/src: components/{WriteOff (new),ReportTile,Shell,AdvancesStaff,PayslipDialog}.vue, views/{Home,MyProfile,Payslips,Checkins,Reports,LeaveSelf,SignupRequest(s)+16 write-off screens}.vue, logic/{format,overtime,reports}.ts, stores/{overtime,reports}.ts; tests edited: screens, phase2.screens, reports, ammar18dec.
## Gotchas
- `shifts.parity.test.ts` pins the correction message "(24-hour)"; do not reword it without changing the parity.
- `O.statusText` is pinned by overtime.parity; format dates in the store, not the logic.
- Public profile pid is the username (e.g. dev-owner), not EMP-xxxx.
## Done
- Sweep file /mnt/project-files/hrm/portal-phase0/sweep-18dec.md; 20 found, 13 fixed.
## Next
- Decide Shift Requests (build or drop the nav entry); owner sets Count Overtime From; payroll thread items.


## Denim v2 Phase 3 (18 Dec 2026, branch denim-v2-phase3)
- Goal: Parcels date-range sheet, Excel export (owner columns, no Groovy share), detail sheet.
- Files: js/pdv2-parcels.js (new), js/project-denim.js (_pdPf rng/cf/ct, pdSetRange, _pdPcView), js/pdv2-ui.js (icons), css/main.css, index.html, sw.js, tests/project-denim-parcels-v2.test.js.
- Gotcha: harness shares host Date with the app ctx; a test that sets Date.now must restore it (a frozen clock hung qc-dept-receiving in the full run).
- Gotcha: parcels carry no PostEx statusHistory, so the timeline shows only dated fields.
- Done: build, tests, smoke (run5). Next: Phase 4.

## Shift Requests (18 Dec, branch claude/project-thread-jz73bd)
### Goal
- Build Shift Requests for real; approval changes the shift for those dates (Option 2).
### Decisions
- DECISIONS.md AG. Both engines, optional `requests` arg; rules proposed only.
### Files touched
- js/hrm-shifts.js, js/hrm.js, js/payroll-individual.js, sw.js (v456), tests/invariants.test.js, tests/rules-emulator-hrm-portal.js, tests/hrm-shift-requests.test.js; portal logic/stores/views/registry/flags/gate/fixtures/tests; rules/shift_requests.rules.txt.
### Gotchas
- hrm-payroll-surfaces 1 failing check is pre-existing on origin/main.
- invariants needs a match block OR a proposed rules file per collection.
### Done
- All suites and Playwright pass; draft PR opened.
### Next
- Owner publishes the proposed rules in the Console.

## Denim v2 Phase 8 (Restock tab) - done on branch denim-v2-phase8
- Goal: Restock + sales projection tab (js/pdv2-restock.js, pdv2rs*), no Firestore/rules change.
- Decisions: sold = pdStmtSold; pace = sold30/min(30,history days); low < 30d cover; default target 45d (localStorage only); not reusing js/shopify.js (different sold definition).
- Files: js/pdv2-restock.js, tests/project-denim-restock.test.js, css .pdv2-rs-*, js/pdv2-ui.js (icon), js/project-denim.js (nav + view), index.html, sw.js (v459).
- Gotchas: CSS test needs every selector line to start .pd-/.pdv2-; script-tag regexes in shell/overview/parcels-v2 tests now tolerate extra pdv2-*.js tags.
## Denim v2 Phase 4 (18 Dec 2026, branch denim-v2-phase4)
- Goal: Money tabs restyle + print by Day/Week/Month/Custom.
- Decisions: Payments/Statement stay separate tabs; print = print-engine variant `denim-report`; babar column sets carry no Groovy/pool/costs.
- Files: js/pdv2-money.js (new), js/print-engine.js (+denim-report), js/project-denim.js (Payments/Statement markup), js/pdv2-parcels.js (range button/sheet parametric), js/pdv2-ui.js (print icon), css/main.css, index.html, sw.js v459, tests/project-denim-money.test.js.
- Done: tests project-denim* green; smoke /tmp/denimsmoke/run6.js.
- Next: Phase 6 reuses the babar audience sets.


## Project Denim v2 Phase 5 (branch denim-v2-phase5)
- Goal: payments ledger, cost proposals + Babar approval, computed RTO, ROI. Files: js/pdv2-ledger.js, js/pdv2-costs.js, tests project-denim-ledger/costs, firestore.rules block after project_denim_settings, rules-emulator-denim.js cases.
- Decisions: versions = approved proposals (no versions collection); simpler month rule (no snapshots; applies from max(effective, month decided)); partner stub false until Phase 6; read rules use isQaRead() || isDenimReader() (qa-read-guard).
- Gotcha: a section must not reload on 'error' inside paint (infinite loop); retry by button only.
- Owner: republish firestore.rules from repo file. Emulator denim: 147 passed.
- Next: Phase 6 isDenimPartner/pdv2lgIsPartner; Phase 10 intake rows + create rule; month close snapshots if wanted.


## Denim v2 Phase 10 (units supplied import)
- Done: js/pdv2-intake.js (batch doc w/ embedded rows, top-level qty feeds Phase 5), Supplied tab (owner-only), rules block project_denim_intake (needs Console republish), tests project-denim-intake (64) + emulator (155), CSS block pdv2-intake, cache v462.
- Gotcha: Phase 6 roles: swap pdv2inCanImport() to pdv2rl* when js/pdv2-roles.js lands. Excel columns unknown: tolerant mapper + template.

## Denim v2 Phase 7 (comments + chat)
- Goal: per-line comment threads + one team chat room. Files: js/pdv2-chat.js (new), js/pdv2-ui.js (sheet onClose + icons), wiring in project-denim.js/pdv2-ledger.js/pdv2-costs.js, css/main.css tail, firestore.rules (new block before Shopify section), tests/project-denim-chat.test.js, rules-emulator-denim.js (THREAD/CHAT).
- Decisions: `at` ms + pdrAtOk (no serverTimestamp in bootstrap); count badges from one threads read; chat listener only while sheet open; role stub pdv2chRole until Phase 6.
- Gotcha: fake test DOM has no element.querySelector (badge em kept as b._pdv2chEm); overview/restock read-count tests need the fab to load counts too.
- Owner: republish firestore.rules. Next: replace pdv2chRole by pdv2rl* after Phase 6 (partner role 'partner' already derived in rules).

## HRM portal: Create new department (18 Dec 2026)
- Post a job, Department dropdown: last item "+ Create new department" (owners only, same gate as canPost); inline add box from approved mock.
- Shared list stored in settings/hrm_departments { names, updatedBy, updatedAt }: live rules settings write = isOwner, no shape check, so NO rules change.
- Files: hrm-portal/src/logic/departments.ts, src/stores/departments.ts, registry 'Department List', gate `settings`, PostJob.vue, phase5.css; merged into recruitment/reports/announcements stores and Employees.vue.
- Gotcha: portal build output /hrm/ is gitignored; no sw.js bump needed.

## Project Denim v2 Phase 6 (branch denim-v2-phase6)
- Goal: partner roles (babar/accounts/restock), partner-safe rules, server projection, customer-name capture.
- Decisions: one role table (js/pdv2-roles.js) mirrored in rules; signedIn() excludes externals; projection docs hold no Groovy share; function dry unless DENIM_LEDGER_WRITE=1.
- Files: js/pdv2-roles.js, js/pdv2-partner.js, netlify/lib/denim-ledger-core.js, netlify/functions/denim-ledger-*.js, firestore.rules, database.rules.json, auth.js, shared.js, project-denim.js + pdv2-* modules, tests/denim-ledger-core, project-denim-roles, rules-emulator-denim.
- Gotchas: rules + RTDB rules need Console republish BEFORE logins; names only for orders after flag on; share derivable by subtraction.
- Next: human checklist in docs/claude/project-denim.md (Phase 6).

## Project Denim v2 Phase 9 (cleanup + verification, branch denim-v2-phase9)
- Goal: remove leftovers, verify all roles/tabs/viewports, whole suite, docs.
- Decisions: only tests/CSS/display fixes; no data or rules change. Duplicate range/format helpers left as is (not trivially safe).
- Removed: _pdv2mnRangeLine (dead), .pdv2-later CSS, stale chat/role stub comments. Role stubs were already gone (only comment text remained).
- Fixed (Denim-caused suite regressions, tests/CSS only): theboard + qa-access (signedIn()/bug FAB regex now include externals), marketing (decision-rule regex anchored to paid_pr_requests; Denim cost-proposal rule matched first), gatepass-nav + qc-dept-retire (three external logins are deliberate exceptions), signup-core (RESERVED_USERNAMES + babar, denim_accounts, denim_restock in netlify/lib/signup-core.js), ph-mod-classic (rules md5 allow-list + Denim 5-10), css literal #fff in .pdv2-ch-cb em -> var(--pdv2-on-acc) (shopify-takeover / needs-attention / explorer-compare-flow), css tag clash (main.css and pdv2-chat.js both pdv2p7).
- Display fix: Babar/accounts no longer see Receive / Void / Remove / scan box (returnsWrite / registryWrite gates in project-denim.js); the rules always refused them.
- Not Denim-caused: invariants 'theme stamped before stylesheet' (index.html comment mentioning css/main.css added by 5bc7174, HRM polish), theboard HRM pages (d025cae, HRM link).
- Docs: docs/claude/project-denim.md has a BUILT REALITY section at the top of the v2 notes.
- smoke-layout aborts on 'QC fragment does not contain View only' at the pre-Denim base too (ef18fad): QC M2 35ae423 gave Haris receive rights, fixture stale; not Denim.

## Denim real logins (branch denim-v2-logins, 18 Dec 2026)
- Goal: replace placeholders with the owner's real Babar Enterprise emails; none of the four sees Groovy's 60% share.
- Decisions: baberb26@gmail.com (u babar) + takhlique@baberenterprises.biz (u takhlique) = role babar; accounts@baberenterprises.biz (u denim_accounts) = accounts; ahmed@baberenterprises.biz (u denim_restock) = restock (ASSUMED from the 3-login brief). accounts lost `groovyShare` => audience babar everywhere.
- Gotcha: rules `phBy` binds by = <u>@groovy.op, impossible for externals; added `denimBy()` (externals bound to exact email, staff still phBy) in the Denim blocks.
- Files: js/pdv2-roles.js, js/auth.js (USER_DEFS + doLogin accepts full email), firestore.rules, database.rules.json, netlify/lib/{signup-core.js,hrm-userdefs.mjs}, hrm-portal/src/auth/userDefs.ts (generated), tests (roles, chat, costs, ledger, intake, ph-mod-classic md5, emulator denim + rtdb), docs.
- Owner: republish firestore.rules + database.rules.json; create the 4 Auth users in Console (lower-case emails). Pre-existing failures: invariants theme stamp, theboard HRM pages/countdown, qc-dept-retire arfat/raees nav (fails at origin/main too).

## Payroll portal: open slip without save-first (Dec 2026)
- Decision (Ammar): opening any due employee goes straight to the computed slip, chip "Not saved yet"; no "No payslip yet" dialog.
- Files: hrm-portal/src/stores/payrollWriter.ts (previewDraft = saveDraft dry run, no write/log), stores/payroll.ts, components/PayslipDialog.vue (preview + Approve saves then approves), components/DraftBar.vue, views/Payroll.vue, logic/payroll.ts (attendanceWarning).
- Gotcha: zero Present/Late/Absent = full basic by design when attendanceCountsFrom is blank/after period (treatment 'ignored'), or no k40UserId; slip shows an amber warning now.

## HRM portal: instant Mark paid, Payslip History, attendance warning (19 Dec 2026)
- Slow pay cause (verified in code): after the write, stores/payroll.ts `wrap` awaited `refresh` = getRaw slip + `emps.load(true)` (whole Employee Record collection fresh + Policy + User Account collection); writer awaited the Activity log write; markPaidTx did 4 fresh server reads one after another + sequential per-doc tx.get loops. No browser timing taken.
- Fix: stores/payroll.ts `pay` flips the slip to Paid at once, runs W.markPaid in background (writer sees the pre-flip list), rolls back + returns `settled` error on refusal; `paidPreflight` (payrollWriter.ts) keeps cheap refusals from flashing Paid. Log not awaited (`logLater`), employees reload in background, reads parallel. Approve/Unapprove: not optimistic (stale-rev/attendance checks stay), but share the lighter refresh. Validation, write switch `live`, owner-only, paid-slip protections untouched.
- Payslip History empty: `resolveEmpId` was limit 1 / claim-first, so a duplicate employee record or stale empId hid slips. New `ScopedStore.resolveEmpIds` (owner/manager: claim + every record with the login name; worker unchanged), stores/payslips.ts queries each and merges. Cause on prod data NOT verified (hypothesis).
- attendanceWarning (logic/payroll.ts) silent for treatment 'ignored' (attendance deliberately off).
- Tests: payroll.instantPay, payroll.attWarning (new); screens, draftbar, qa.readonly updated.

## HRM portal: variable loan installment on the payslip (19 Dec 2026, Ammar: Sylvester)
- Cause (verified in code): engine (payrollCore.ts pcoreComputeSlip, port of js/payroll-core.js:775-790) treats a loan with employee.loanMonthlyDeduction<=0 and balance>0 as VARIABLE and takes only what the owner TYPES (`loanDeduction` input). Portal had the engine + writer input path (payrollWriter saveDraft `input`, payrollDraft inputOfDraft) but NO box and nothing passed it, so variable loans always took 0. Sylvester's record NOT read (no prod access): that he is variable = hypothesis.
- Legacy: typed box js/payslip-screen.js:833 (draft/preview, owners), blank = not entered (loanVariable flag kept), 0 = deliberate none, capped min(typed, loanBalance, pay-after-advance) payroll-core.js:790, mark paid allocates to loan records + employee balance js/hrm.js:3366-3385. Fixed installment = employee.loanMonthlyDeduction (set when loan issued) auto.
- Files: logic/payroll.ts (loanIsVariable/loanTypedText/loanTypedInput), stores/payroll.ts + payrollWriter.ts (input pass-through for previewDraft/saveDraft/recalculate), components/PayslipDialog.vue (Deduct this month box, live in-memory preview, pay-form warning), components/DraftBar.vue (`input` prop). Test: tests/payroll.variableLoan.test.ts.
- Not ported: policy "suggests X a month" hint (_pslipLegacyHint). No loan fields added.

## Rules reconciliation: atr-rules (rules-compact + attendance_requests) + main + QC M3 (19 Dec 2026, branch ccr-04503767-u2ty4l)
- Goal: one firestore.rules = live code (rules-compact + attendance_requests) + main's Denim 6/7 + M3; publish the STRIPPED text.
- Decisions: rules-compact code is the base; main's trimmed comments kept; M3 block re-added (rqd()/rsd() in the match only); my type fixes dropped (Ammar's are type-safe); PR #141 (388764e) has NO firestore.rules change (11 files, none rules), so nothing taken.
- Evidence: live release 10:24 pm 139,149 B / 2,965 lines == crude strip of rules-compact 5e3ddbe; owner's team says live also has attendance_requests (CLI deploy 19 Dec 07:54 UTC; unverified here).
- Result: commented 221,480 B / 3,774 lines md5 ced5f0d30f2df51b3dee484aaaa91a5a; stripped publish text 153,509 B / 3,196 lines md5 d202a683208a043a147d25418c7c6fee.
- Gotchas: three sessions edit rules (ask Ammar to merge rules-compact/atr-rules to main); unverified: Console compiled size (reported cap 256,000), whether Denim 6/7 rules were ever published; empReadOwn/psReadOwn still carry `!isFulfil()` (Umair locked out of own records).
- Next: owner diffs the stripped v5 against the Console, publishes; rules before code as before.

## Rules deploy 19 Dec 2026: QC M3 LIVE (09:38 UTC); Denim 6/7 LIVE since 12:39:42 UTC (branch ccr-04503767-u2ty4l; verified this session)
- Goal: get QC M3 rules and then Denim 6/7 rules live on Firestore project groovy-gatepass.
- Decisions: deploy by Firebase CLI from the owner's PC; deploy file = previous live text + ONLY the M3 block (not the full merge).
- Done: M3 rules LIVE, deployed 19 Dec 2026 09:38:34 UTC. Live text before = md5 4319cc50f8aa735f030e7848bc65cf2a, 140,493 B (= crude strip of origin/claude/atr-rules f761e32). Added only the 43-line M3 block (qcEntryAtOk, qcEntryCreateOk, qcEntryVoidOk, match /po_qc_entries) before the top-level QC `match /pos/{doc}/history/{row}`. Result 143,169 B, 3,024 lines, md5 26d154e6d9d8d7be77268be924bc47ee; live ruleset re-fetched via the Firebase Rules API matched that md5.
- Done: emulator before deploy on that exact file: qc-m3 64/0, ma 365/0, hrm-leave 97/0.
- Gotchas: full merge (live + Denim + M3, committed rules 225483f: 221,480 B; stripped 153,509 B md5 d202a683208a043a147d25418c7c6fee) REJECTED at release time: "Total size of compiled executables must be smaller than 256000 bytes (actual: 272411 bytes)".
- Gotchas: real limit = 256,000 B COMPILED executables, checked when the release is created. Console shows only "unknown error"; CLI prints it with --debug. CLI "409 release already exists" afterwards is only a side effect of its fallback (POST after failed PATCH). Emulator cannot measure compiled size.
- Gotchas: live ruleset is NOT the repo file: it is origin/claude/atr-rules stripped (+M3 now). Three sessions edit rules; ask Ammar to merge claude/rules-compact and claude/atr-rules into main so the repo is the single source. Ammar's note: Afnan's Claude now owns rules publishing.
- Gotchas: (SUPERSEDED) Denim 6/7 rules went live 12:39:42 UTC, md5 49f2f7da75aecee977c3f710668b76d4, 141,467 B, 3,095 lines (live + Denim, compacted). Repo firestore.rules = header + that text byte-exact (crude strip md5 equal). HRM 11:51 UTC md5 412df9cb0300e38d946f69bafbca87a4. Rollbacks: ROLLBACK-live-hrm-pre-edit-26d154e6.rules, ROLLBACK-live-1151utc-412df9cb.rules, ROLLBACK-live-1239utc-49f2f7da-denim.rules (grvy-rules-deploy, Afnan's PC). Cap tracks compiled size ~ AST nodes (live 18,536; rejected v5 19,963 = 272,411 B): moving helpers does not shrink it; dropping never-granting `if false` allows and helpers qin/ruid/kEq/dko/strM/intB/numB did.
- Procedure: see docs/claude/rules-and-credentials.md "Publish procedure (CLI, verified 19 Dec 2026)".
- Next (a): deploy firestore.indexes.json (composite index po_qc_entries poId + at) before/with the M3 client code.
- Next (b): M3 CLIENT code (js/qc-write.js etc.) is only on branch ccr-04503767-u2ty4l, not on main, so not on Netlify; needs merge to main (owner's decision).
- Next (c): DONE (Denim live 12:39:42 UTC). Live is at the compiled cap: new rules must be paid for by removing something.
- Next (d): the 25-collection write narrowing (bstock_items, bstock_cartons, stock_transfers etc.) is not live.
- Next (e): DONE 19 Dec 2026 (see Done): `!isFulfil()` removed from empReadOwn/psReadOwn live and in the repo.

## Rules diet (21 Dec 2026, branch ccr-04503767-u2ty4l): candidate AB built and proven, NOT DEPLOYED (SUPERSEDED by the REBASED section below: this one is on the old live 49f2f7da, do not deploy)
- Goal: free compiled-size headroom under the 256,000 B cap (live 49f2f7da = 18,536 AST nodes, at the cap) with behaviour-equivalent changes only. Owner approved the diet, NOT a publish.
- Decisions: tier A (`sp('a,b')` for 332 string lists; 5 lists written with `', '` stay literal for the text-matching unit tests) + tier B (15 pure helpers, `hexit*` untouched). NOT applied: block merging, thinning validation (owner decisions), dead blocks `store_cash_floats`/`store_cash_snapshots` (12 nodes; removes access, so not equivalent).
- Result: A 16,780 nodes (md5 22863c7f..., 138,636 B), AB 16,342 (md5 48cc8810..., 136,984 B; -2,194 = -11.84%), B-only 18,098 (md5 5e381f41..., 139,815 B). Repo `firestore.rules` = header + AB (file md5 581ff94a24d1e174849d2b3556387d22). Deploy files: `rules-candidates/diet-AB.rules`, `diet-A.rules`, `diet-B.rules`.
- Files touched: firestore.rules (header says "candidate AB, NOT DEPLOYED, live = 49f2f7da"), rules-candidates/diet-*.rules, tests/rules-expand.js (expands sp + 15 helpers), tests/rules-emulator-poflow.js and tests/rules-emulator-gatepass-b.js (text assertions read the expanded text), tests/ph-mod-classic.test.js (file md5 in allow-list), docs/claude/rules-and-credentials.md ("Rules diet" section: proofs, procedure, fallback AB -> A -> B-only).
- Gotchas: the production compiler is stricter than the emulator and the real compiled size is unmeasured (both hypotheses, see docs); main is NOT a superset of live (its leave-v2 rules are not in this file); a rules change that adds a list-reading test must read it through tests/rules-expand.js; hrm-excuse flaked once (5-minute `nearMs` clock window under load), 3 reruns on AB and 1 on live passed 54/0.
- Next: owner approves a deploy (AB first, fallback A, then B-only; rollback file ROLLBACK-live-1239utc-49f2f7da-denim.rules on the PC), smoke test, then record the measured compiled size and drop "NOT DEPLOYED" from the header.


## Rules diet REBASED on live 9c24dd5c (21 Dec 2026): AB / A / B, NOT DEPLOYED
- Goal: the diet on the live text Ammar published 20 Dec 14:43:51 UTC (md5 9c24dd5c6b95a706da7cd5ac7b405ef3, 143,733 B, 18,916 nodes). Old diet (48cc8810) is stale and would delete his rules.
- Live changes (verified by diff): hrm_policy_public, hrm_public, leave_adjustments blocks, qom()/qdn() helpers, anApproved() = signedIn(), joSal/joCh* reshaped, signup_requests write block removed.
- Result: AB 16,696 nodes (md5 426a09c0..., 139,201 B, -2,220 = -11.74%), A 17,130 (1a17f2e2..., 140,844 B), B-only 18,482 (f2ade2b9..., 142,090 B). Repo firestore.rules = header + AB. Files: rules-candidates/diet-AB/A/B.rules; live copy rules-candidates/live-1443utc-9c24dd5c.rules.
- Proofs: inlining checker EQUIVALENT (168 paths / 416 allows) live vs A, AB, B; scope lint 0; 333 lists round trip; emulator identity probe 1,501/1,501; emulator suites and failing sets equal to live; details in docs/claude/rules-and-credentials.md "Rules diet REBASED".
- Files touched: firestore.rules, rules-candidates/*, tests/rules-expand.js (+qom, +qdn), tests/ph-mod-classic.test.js (md5 allow-list), tools/rules/* (node counter, checker, scope lint, diet transforms, README), docs/claude/rules-publish-protocol.md (rule f points to tools/rules/), docs/claude/rules-and-credentials.md.
- Gotchas: live baseline fails 5 hrm-portal cases (anApproved = signedIn(), joSal), 1 ph, 8 qc cases: same on AB, not the diet's doing; branch tests predate Ammar's 20 Dec rules; the old linear size model is falsified (live at 18,916 nodes was accepted).
- Next: owner approves deploy: fetch live, md5 must be 9c24dd5c (else STOP), AB -> A -> B-only; rollback file LIVE-1443utc-20dec-9c24dd5c.rules on the PC; smoke test; record compiled size; drop "NOT DEPLOYED" from the header.


## LIVE LEDGER / lock (Firestore rules publishing, both sessions)
- Protocol and the ledger table: `docs/claude/rules-publish-protocol.md` (read before ANY rules publish).
- Soft lock: add one line below before publishing, remove it after (stale after 2 hours): `PUBLISHING: <who> since <UTC time>, base md5 <md5>`
- Current lock: none.

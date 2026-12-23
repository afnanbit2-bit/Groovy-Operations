# tools/sim: local simulation rig for the HRM portal

Runs the REAL HRM portal (`hrm-portal/`, Vue) in a browser against the **Firebase emulators** (Auth, Firestore with both the `(default)` and the `hrm-db` named database, and the Realtime Database for attendance), loaded with the repo's own rules files and ~2000 **synthetic** employees. Built to drive with Playwright (or by hand).

Safety: project `demo-grvy-sim`, fake API key, loopback hosts only. The seeder and rules loader refuse any non-loopback host. Nothing here reads, writes or deploys anything on `groovy-gatepass`. `attendance-sync/` (K40) is not touched. Every person, number and document is invented; `tools/sim/out/` is gitignored.

## Run it

```bash
tools/sim/run-rig.sh up --employees 2000      # first run installs deps (tools/sim and hrm-portal), ~2 min
#   sign-in page  http://127.0.0.1:5173/        portal  http://127.0.0.1:5173/hrm/
#   logins        tools/sim/out/logins.json
node tools/sim/smoke.cjs                      # Playwright: 4 roles x (360x800 touch, 1280x800); shots in tools/sim/out/shots/
node tools/sim/smoke.cjs --second-db          # same with HRM collections routed to hrm-db
tools/sim/run-rig.sh reseed --employees 500   # wipe emulator data, seed again (emulators + portal keep running)
tools/sim/run-rig.sh down                     # stop what `up` started (pid files in tools/sim/out/)
```
Needs: Node 22, Java 21 (`/usr/bin/java`), Playwright for `smoke.cjs` (global or local). Seed options: `--employees N --seed 20261223 --asof YYYY-MM-DD --days 92 --no-rtdb --no-auth`. Same options => same people and documents (seeded RNG); punches for "today" depend on the clock.

Ports (fixed, same as `firebase.json`): Auth 9099, Firestore 8080, Database 9000, portal 5173 (`SIM_PORT` to change the portal port).

## Worker sessions + performance (tools/sim/sessions/)

```bash
node tools/sim/sessions/workers.cjs --n 320 --conc 6                 # distinct worker sessions with writes, against the vite dev server
node tools/sim/sessions/workers.cjs --n 320 --conc 6 --portal http://127.0.0.1:4173 --skip --out workers-results-prod.jsonl   # same on a production build (sign-in on the dev origin, auth state moved); --skip leaves out workers already in other workers-results*.jsonl
node tools/sim/sessions/summarize.cjs                                # groups every issue by message with counts
node tools/sim/sessions/perf.cjs --users 8                           # worker Home / My Team, dev vs prod build (needs the two servers, nothing else running)
```
Production build for the comparison: `cd hrm-portal && VITE_USE_EMULATOR=1 ./node_modules/.bin/vite build --outDir /tmp/hrm-prod --emptyOutDir`, then `SIM_PROD_DIR=/tmp/hrm-prod ./node_modules/.bin/vite preview --config ../tools/sim/vite.sim.preview.mjs` (port 4173). Results land in `tools/sim/out/` (gitignored). Dev-server numbers are inflated by ~250 unbundled module requests per cold load; use the prod build for timings.

## What the pieces are

| File | Role |
|---|---|
| `run-rig.sh` | copies the repo rules, starts emulators, loads rules, seeds, starts vite with `VITE_USE_EMULATOR=1` |
| `firebase.sim.json` | emulator config (rules paths point at byte-for-byte copies in `out/rules/`, because firebase-tools needs them inside the config folder) |
| `load-rules.mjs` | loads `firestore.rules` into `(default)` and `firestore.hrm.rules` into `hrm-db` through the emulator REST endpoint (firebase-tools only wires one database from firebase.json) |
| `seed.mjs` | the synthetic company (below) |
| `vite.sim.config.mjs` | dev config mirroring `hrm-portal/vite.config.ts` + stand-ins for the Netlify gate (`/hrm/_session`, `hrm-session`) and a sign-in form at `/` (the main app is not served here) |
| `smoke.cjs` | Playwright smoke test |

Portal side: `hrm-portal/src/auth/emulator.ts` is a **build-time-only** switch (`VITE_USE_EMULATOR=1`). Off (undefined) in every normal build: the branches are dead-code-eliminated (verified: no `demo-grvy-sim` in a normal bundle), it reads no URL/storage flag, and it throws on any host but localhost. Test: `hrm-portal/tests/emulator.switch.test.ts`. In emulator mode Firestore uses an in-memory cache (no stale IndexedDB between runs).

**Firebase CLI version:** the rig uses `firebase-tools@15` (not 13): 13's Firestore emulator (1.19.8) does not support named databases; 15's (1.22.0) does. The repo's rules tests still use 13 and load `firestore.hrm.rules` into the default database; this rig keeps the two databases separate like production.

## Who is who (roles)

- **Portal role** = ID-token claim `role` (`owner|manager|worker`; unknown = worker), else the `USER_DEFS` table by email (`hrm-portal/src/auth/session.ts resolveIdentity`). The seeder sets claims `{role, empId}` on every user.
- **Firestore rules decide by email**, not claims: `afnan@`/`ammar@groovy.op` = owner; `mustafa@`/`arfat@` = manager (Mustafa also the HR excuser/approver with the owners); everyone else = signed-in worker, linked to their own records by email local part == `employees.username` or the `empId` claim. So owners/managers MUST keep those four emails.
- Department managers and team leaders are `worker` role in claims and rules (like Haris, QC Manager, in the real `USER_DEFS`); they see their team through `employees.reportsTo` (`My Team`).
- Passwords (emulator only): owners `SimOwner#2026`, managers `SimManager#2026`, everyone else `SimWorker#2026`.

## What is seeded (default 2000 people)

12 departments (Management + 11 floor/office departments), hierarchy owners -> Mustafa -> department managers (P4/P5) -> team leaders (P3, ~12 per team) -> workers P1-P5; ~4% inactive leavers; ~6% piece-rate (weekly) in Stitching/Cutting; synthetic names, placeholder CNIC (`00000-NNNNNNN-0`), phone (`0300-555xxxx`), bank (`SIM-...`); salaries random inside the grade bands (P1 25-35k ... P5 100-200k).

Written to **both** databases when the collection is an HRM one (`hrmDb.ts` list), to `(default)` only otherwise:
`employees, staff_directory, loan_limits, hrm_policies/main` (shift templates, OT rules, leave 10/8/6, OT after 60 min at 1x, 50% deduction cap, grace 30 min, grade bands, loan table, holidays), `hrm_policy_public/leave, hrm_public/{shifts,holidays,birthdays}, hrm_discounts/current, leave_requests, advance_requests, loans, attendance_requests, shift_requests, attendance_corrections, attendance_excuses, overtime_approvals, employee_exits, announcements, increment_logs, payslips + payroll_runs` (the previous calendar month, a finished cycle); default only: `user_profiles, user_accounts, settings/hrm_departments`. Auth: one user per active employee. RTDB: `attendance/{date}/{k40}/{pushId}` for 92 days (~290k punches: ~4.5% absent, ~12% late, ~7% early leave, ~2% no punch-out, some overtime), `attendance/live`, `attendance/_meta`.

## Known limits / gotchas

- **Rules in the repo are not necessarily what is live.** `firestore.rules` on `main` is known to be behind the live ruleset (see NOTES.md, Gotchas), and `firestore.hrm.rules` carries "CHANGED vs live" / unpublished blocks. The rig loads the repo files as they are; a result here says what the repo rules do, not what live does. Nothing is fetched from live.
- Some portal features are switched off by flags in `hrm-portal/src/config/flags.ts` / `data/gate.ts` because their rules are "not published yet" (e.g. a worker's Home shows "Your login cannot read loans yet. Rules need publishing", Announcements "not switched on on the server yet"). That is the portal's own gate, not a rig fault.
- No Netlify functions run (sign-up admin, passkeys, Cloudinary uploads): those calls 404 or fail by design.
- Worker names in the portal header come from the `USER_DEFS` table, else the email local part (so a synthetic worker greets as `jawad.iqbal2`, not their employee name).
- The admin SDK prints a harmless `MetadataLookupWarning` (no GCE metadata server) while seeding.

## Role sessions, payroll oracle, perf (23 Dec)

- `sessions/managers.cjs` (dept managers, team leaders, Mustafa, Arfat) and `sessions/owners.cjs` (owners): Playwright with writes, read-back from the emulator. `--n --conc --minutes --portal http://127.0.0.1:4173 --only <flows> --out <file>`. Summary: `node sessions/summarize-roles.cjs managers-results.jsonl owners-results.jsonl`. Shared harness: `sessions/lib.cjs`.
- `sessions/workers.cjs --hrmdb 0` uses the default database only (what the portal really uses); `SIM_RULES_DEFAULT=<file>` / `SIM_RULES_HRM=<file>` make `load-rules.mjs` load other rule files (e.g. a live-approx copy).
- `payroll-oracle.cjs` + `payroll-portal-run.mjs`: independent payroll oracle vs the portal engine (`cd hrm-portal && ./node_modules/.bin/vite-node --root .. --config vite.config.ts ../tools/sim/payroll-portal-run.mjs`, then `node tools/sim/payroll-oracle.cjs --sample 100 --probes --portal tools/sim/out/payroll-portal.json`).
- `sessions/perf-owner.cjs`: owner Home/Reports/Payroll/Employees on a prod build with sourcemaps, V8 CPU profile mapped to source lines.

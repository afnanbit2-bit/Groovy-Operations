# GRVY HRM portal (`hrm-portal/`)

Vue 3 + Vite + TypeScript + Pinia + vue-router, Tailwind **3**, frappe-ui **1.3.0** (visual components only).
Served at `/hrm/` on the same Netlify site as the main app. The main app has no build step (Netlify only shrinks its js/css after this build) and is not touched by
this folder. Plan: `hrm/vue-portal-plan.md` (project files). Phase 0 (this) is the shell only: nothing from HRM has
been ported, nothing reads employees or payslips.

## Run

Needs Node 20+ (Vitest and jsdom). Netlify builds the site on Node 20 (`NODE_VERSION = "20"`), see "Deploy" below.

```bash
cd hrm-portal
npm ci
npm run dev            # http://localhost:5173/hrm/?devrole=owner
npm test               # Vitest: shell, role nav filter, theme toggle, role resolution, USER_DEFS parity
npm run typecheck      # vue-tsc
npm run build          # typecheck + vite build, output goes to ../hrm/ (gitignored)
node scripts/serve.mjs # serves the REPO ROOT: / is the main app, /hrm/ is the built portal, with Netlify's /hrm/* fallback
```

`node ../tests/run.js hrm-portal-wiring` (repo root) checks the parts that live OUTSIDE this folder: the `sw.js`
guard, the `netlify.toml` redirect/header order, and that the Firebase config matches `index.html`.

## Role simulation (localhost only)

On `localhost`, `127.0.0.1` or the Vite dev server, add `?devrole=owner|manager|worker` to start a **simulated**
session with no Firebase account. The profile menu then shows "Simulate role" to switch live. It is refused on any
other host (`devSimulationAllowed`, covered by a test), reads no data, and the Firestore rules are still the only
real fence. Without `?devrole` the portal uses the real Firebase session; with none it redirects to `/` to sign in.

## Server-side gate (who is let in, enforced where)

**The role menu is cosmetic.** Hiding a nav item (or a screen) does not stop anyone. Two things are the fences:

1. **The edge gate** (`netlify/edge-functions/hrm-gate.js`, a Netlify Edge Function on `/hrm`, `/hrm/` and `/hrm/*`). It serves
   the portal's files only to a request carrying a valid signed, HttpOnly, Secure, SameSite=Lax cookie `hrm_gate` whose role
   the access switch allows. Page loads without one are redirected to `/hrm/enter.html` (the bootstrap, below); assets and
   other requests get 403. It fails CLOSED: a missing or short `HRM_COOKIE_SECRET`, an unreadable cookie or any thrown error
   means no access. The decision is a pure module, `netlify/lib/hrm-gate.mjs`, shared with the tests.
2. **Firestore rules** (owned by the sign-up / rules thread, not this folder). They are the only thing that protects DATA.

**What the gate does NOT do.** The bundle is not a secret: anyone the gate lets in can read all of it, and nothing in it is a
secret (the Firebase web config is public by design). The gate controls who can load the portal; it does not control what
data a signed-in person can read. A worker who opened the bundle some other way would still be stopped by Firestore rules,
and by nothing else. Do not read "gated" as "data is safe".

### The pieces

| Piece | Where | Job |
|---|---|---|
| Access switch | env `HRM_ACCESS` = `owner` (default when unset) / `managers` / `all` | owner = owners only; managers = owner + manager; all = also workers. Any other value counts as `owner`. |
| Cookie secret | env `HRM_COOKIE_SECRET` (32+ characters) | HMAC-SHA256 key. Unset or short = the gate stays closed and no cookie is issued. |
| `hrm-session` | `netlify/functions/hrm-session.js` | `POST` with `Authorization: Bearer <Firebase ID token>`: verifies the token itself (RS256, Google's public keys, `iss`, `aud` = `groovy-gatepass`, `exp`, `auth_time`, `sub`; no service account), derives the role, and sets the cookie (1 hour; uid, role, exp) only if the switch allows that role. `DELETE` clears it. |
| `/hrm/_session` | answered by the edge function | `GET` says whether the cookie is good (the cookie is HttpOnly, the page cannot read it). |
| `/hrm/enter.html` | `public/enter.html` | The one page served with no cookie. Finds the signed-in person's ID token, calls `hrm-session`, then goes on to where they were headed; a refused role sees "Not available yet"; not signed in goes to `/`. |

Role = custom claim `role` (`owner` / `manager` / `worker`), else, while claims do not exist, the generated USER_DEFS table
(`netlify/lib/hrm-userdefs.mjs`, from `js/auth.js`; password sign-ins only). The one extra role is `qa` (the test harness `claude@groovy.op`): it gets a cookie in every `HRM_ACCESS` mode, but only when the verified token is that exact email AND the uid pinned in `firestore.rules` `isQa()`, and the portal then refuses every write for it (DECISIONS.md AB). Every other table role (`store`, `viewer`, `packing`, `fulfillment`, `csr_lead`, `designer`, ...) is a portal `worker` (own records only; DECISIONS.md D6 superseded 19 Dec 2026, Ammar), except the external partner roles (`denim_partner`, Project Denim, people outside Groovy), which get no HRM link and are refused at the gate (`table_role_not_portal`). Anything else (an email not in the table, an unknown claim value,
no email) is `unapproved` and never gets a cookie. A role change takes up to an hour to reach a cookie already issued.

**Owner act-as (20 Dec 2026, DECISIONS D6b).** An owner who uses "Sign in as an employee" can open the portal as that employee. `hrm-session`
accepts the acting ID token only if `actAsExp` is a number in the future (and `actAs`, `actId` are present); the cookie it signs carries
`acting: true` + `actId` and expires no later than `actAsExp` (so the portal's silent 1-hour refresh can never extend it past the 30-minute
session). The role is the target's own, resolved the normal way, and `HRM_ACCESS` and the denim_partner refusal apply unchanged. There is no
"Viewing as" banner: the portal has no shared notice component to reuse (the QA read-only notice is per-page text), so none was added.

`hrm-session` limits requests to 30 a minute and bad tokens to 10 a minute per IP, **in memory**: it lives in one function
instance and resets when the instance recycles, so it slows hammering and is not a hard limit.

### The portal side

On load the portal asks `/hrm/_session`; with no good cookie it posts the current ID token to `hrm-session` and reloads. A
refused role gets a "Not available yet" page (no shell, no nav). It also renews the cookie every 20 minutes and clears it on
sign-out. `?devrole` still works on localhost, and the check is repeated where the gate runs: a dev flag on a real host
does not skip the server (`tests/gate.test.ts`).

### Switching it on, and off

Set both env vars in Netlify (scope Functions and Runtime; a deploy is needed for them to apply). Leave `HRM_ACCESS` unset
for owners only; `managers` for managers; `all` ONLY after the Firestore rules lockdown is live. Switch off for everyone:
unset `HRM_COOKIE_SECRET` (closed for all). Roll back the whole feature: revert the PR; the `[[edge_functions]]` blocks in
`netlify.toml` are the switch for the edge part.

### Local checks

`node tests/run.js hrm-gate` (token, cookie, switch matrix, `hrm-session`), `node tests/run.js netlify-node20`, and the real
edge file under Deno: `deno run --allow-env --allow-read tests/deno/hrm-gate-edge.deno.js`. `scripts/serve.mjs` does NOT
emulate the gate (it is Netlify's edge); use `?devrole` locally, or `netlify dev`.

## Auth bridge

- `src/auth/firebase.ts`: Firebase modular SDK **10.12.2** (same as `index.html`), same project config. **Auth only.**
  Firestore is not initialised in Phase 0; when it is, use `initializeFirestore` with `persistentLocalCache` +
  `persistentMultipleTabManager` exactly as `index.html` does.
- Sign-in sharing: same origin, `getAuth()` restores whichever persistence holds the user. Enter the portal by a
  **same-tab** link, never `target=_blank` (a "Remember me" off sign-in lives in sessionStorage, which a new tab
  does not share). Not yet tested with a real account.
- `useSession()` (`src/auth/session.ts`): `status`, `role` (owner | manager | worker), `rawRole`, `empId`, `name`,
  `isQa`, `source`. Role comes from the ID-token claims (`role`, `empId`, auth plan A1) and falls back to the
  USER_DEFS lookup by email. Unknown account = worker. `qa` (the harness) is owner-styled for viewing, as in the main app, and READ-ONLY: every write is refused before any network call (`src/data/readOnly.ts`, `ScopedStore`, `featureOn`).
- `src/auth/rolesTable.ts` is **generated** from `js/roles-core.js` (`npm run gen:roles`); `tests/roles.parity.test.ts` fails when it differs.
- `src/auth/userDefs.ts` is **generated** from `js/auth.js` (`npm run gen:userdefs`); `tests/userdefs.parity.test.ts`
  fails if they differ. Role is used to show or hide navigation only (the server gate above is separate).

## Layout

```
index.html            stamps data-theme from localStorage 'groovy-theme' before paint (same key as the main app)
src/styles/tokens.css the mock's design tokens, copied verbatim (dark + light). No new colours.
src/styles/shell.css  rail 50px, sidebar 240px, header, menus (from the mock's kit.css)
src/nav.ts            workspaces + nav items per role (from the mock; workers get the WORKER_OK whitelist)
src/components/       Shell, ProfileChip (menu: Back to GRVY Ops, theme, sign out), ExitFade, Icon
src/views/            Home (the one placeholder screen), Stub (every other nav entry: "Not built yet")
scripts/              gen-userdefs.mjs, serve.mjs
```

Back to GRVY Ops (profile menu and workspace switcher) fades the page to white (`#exitfade`, 0.55 s, instant with
reduced motion) and then navigates to `/` in the same tab.

## Adding a screen (later phases)

1. Mock first, Ammar approves. 2. Add a real route in `src/router.ts` (before the `/:id` stub) and keep its entry
in `src/nav.ts`. 3. frappe-ui: import the component, and add its folder to the `content` list in
`tailwind.config.js` (Tailwind 3 does not read a preset's content). 4. Reads for a worker view must be scoped to
their own documents (plan section 24): a rejected broad query fails outright.

## Deploy

`netlify.toml`: `command = "cd hrm-portal && npm ci && npm run build && rm -rf node_modules"`, `publish = "."`.
The build writes `../hrm/` (`/hrm/` is in `.gitignore`); `node_modules` is removed afterwards so the install is not
published. A `/hrm/*` rewrite to `/hrm/index.html` sits above the main app's `/*` catch-all. `/hrm/index.html` is
`must-revalidate`; `/hrm/assets/*` (hashed) is `immutable`. `sw.js` ignores `/hrm/` completely and does not precache
the portal. Node: the site builds on Node 20 (`NODE_VERSION = "20"` in `netlify.toml`, its own commit so it can be reverted
alone). It also sets the runtime of the Netlify functions; the functions were load-tested and bundled under Node 20
(`tests/netlify-node20.test.js`). frappe-ui declares `>=20.19`; Netlify resolves "20" to the newest 20.x.

**Revert:** revert the PR, or remove the `command` line from `[build]` and the `/hrm` redirect and headers in
`netlify.toml`. The main app does not depend on any of it.

## Third-party code

No GPL code is copied in Phase 0. The look follows the mock (recreated by hand from Frappe's MIT tokens). If a file
is ever taken from frappe/hrms (GPL-3.0), list it in `THIRD_PARTY_GPL.md` (file, source path, commit, change).

## Phase 1 notes

- Data access goes through `src/data/` (registry shim, `ScopedStore`, adapters). Screens never import Firebase directly.
- Dev simulation (localhost only): `?devrole=owner|manager|worker`, `?devhier=none`, `?devsignup=fake`, `?devcap=1` (owner Payroll: two November slips for the 50% deduction cap, a DRAFT cut to half of pay with the same balances on the owner's record, so the owner override can be tried and recalculated, and an approved one under it), `?devcards=1` (worker Home cards with a loan, an approved advance, an approved leave and birthdays). `?devservice=new` (the worker Sara Ahmed and two floor people joined under 12 months ago, so Annual leave has not started for them). These use in-memory fixtures and never touch Firestore.
- `?devmirror=off` (localhost simulation only) leaves out the worker copy of the leave rules (`hrm_policy_public/leave`): a worker then sees the "ask Mustafa" fallback on My leave, and an owner sees "Update worker copy" on the Policy Leave card. By default the fixtures include the copy.
- Sign-up Requests is ON by default (`VITE_SIGNUP_BACKEND=off` turns it off); it calls `/.netlify/functions/signup-admin`.
- Tests: `npx -y -p node@20 -- node ./node_modules/vitest/vitest.mjs run`.

## Phase 2 notes

- Screens: Leave (approver), Leave requests (worker self-service), Attendance Requests, Payslip History (own), Advances (own request), Kiosk Requests + station, Announcements, Notifications, Home per role. Shift Requests is an honest stub (shift changes go through the Kiosk; no collection exists).
- Three switches, all build-time and ON by default in a real build (set to `off` to turn one off): `VITE_KIOSK_REQUESTS`, `VITE_ANNOUNCEMENTS`, `VITE_SELF_SERVICE`. On a localhost dev simulation (`?devrole=...`) all three are on over the in-memory fixtures. With one on before its rules are published you only get the "needs rules published" state.
- `src/data/gate.ts` wraps the real adapter: with a flag off, the gated collections are refused before any request leaves the browser.
- Proposed rules (NOT in `firestore.rules`, NOT published): `rules/kiosk_requests.rules.txt`, `rules/announcements.rules.txt`. Emulator test: `tests/rules-emulator-hrm-portal.js` at the repo root (command in its header; needs Java 21).
- Leave maths is a TypeScript port of `js/hrm-leave.js` and `js/hrm-shifts.js`; `tests/leave.parity.test.ts` loads the ORIGINAL files and compares them on the same inputs.
- Full list of decisions, write-path rules assumptions and the manual steps: `DECISIONS.md`, "Phase 2".

## Phase 3 notes

- Screens: Attendance (Daily, Monthly), Employee Checkin, Shift Timings, Overtime, Reports (hub, report view, Headcount dashboard) and the approver side of Attendance Requests. Roster and Shift Assignments are cancelled and have no route.
- Attendance is read from the Realtime Database through `src/data/attendanceSource.ts`, which has no write method (a test asserts it). `?devfloor=1` (localhost simulation only) adds fifteen shop-floor people and a fake K40 feed so these screens have something to show.
- Three more build-time switches, all ON by default (`=off` turns one off): `VITE_SHIFT_SETTINGS_WRITE` (Shift Timings save), `VITE_OVERTIME_WRITE` (Approve / Reject overtime), `VITE_CORRECTIONS_WRITE` (correct a day, excuse a day, and approving an attendance request makes the correction). Reads are always on. See DECISIONS.md "Phase 3".
- Reports: the Search person filter is a type-ahead (`PersonCombobox.vue`, people already loaded by the report, no extra reads). Picking someone filters by employee id (`pid`, exact); typing without picking is still the old name / id text search. Names in Attendance link to `/reports?r=att&range=this&pid=<employee id>` (`PersonLink.vue`). `?devfloor=twins` (localhost simulation) adds four floor people, two sharing a first name with others, for testing this.
- Reports compute in the browser from what the login may read; favourites, recent reports and saved views live in this browser's localStorage only. Charts are in-house SVG (`src/logic/charts.ts`).

## Phase 4 notes

- Holidays screen (all roles read; owners edit). The list is `hrm_policies/main.holidays` (`[{date, name, status?}]`, the main app's own field; `status` is `expected` or `confirmed`, none means confirmed), so the leave and attendance maths already use it. "Suggest holidays for {year}" uses `date-holidays` 4.0.1 (Pakistan), loaded on demand; Eid, Ashura and Mawlid start as Expected and can be saved like that; an owner confirms them or moves them a day later on the saved list. Payroll for a period with an expected day cannot be approved, and owners and managers are reminded from 5 days before until it is confirmed. See `docs/claude/payroll.md`, "Expected holidays". Licences: `THIRD_PARTY.md`.
- One more build-time switch, ON by default (`=off` turns it off): `VITE_HOLIDAYS_WRITE` (Save holidays: policy patch, policy log, notification; owners Afnan and Ammar). Reads are always on. A worker's read is refused by today's rules (`hrm_policies` is owner/manager read), so a real worker session shows the "needs rules" state. `?devholidays=1` (localhost simulation) seeds a saved 2026 list. See DECISIONS.md "Phase 4".

## Phase 6 notes

- Screens: Employees, Exits, Loans, Piece Rates, Policy Engine, Change Log, the approver side of Advances, and the Exit clearance tab in Onboarding. Owners and managers only; a worker is sent Home and keeps their own Advances.
- Five more build-time switches, all ON by default (`=off` turns one off): `VITE_EMPLOYEES_WRITE`, `VITE_EXITS_WRITE`, `VITE_ADVANCES_WRITE`, `VITE_LOANS_WRITE`, `VITE_POLICY_WRITE` (also piece rates and the gratuity table). Set one to `off` in Netlify to turn it off.
- `src/logic/{ppol,exits,loans,pieceRates,employees,policy}.ts` are ports of the main app's own `js/` logic, with parity tests that run the original in a vm. Straight ports carry `// @ts-nocheck` so they stay comparable; do not tidy them without re-running those tests.
- `DataAdapter.transact` is new (Firestore `runTransaction`), used for advance approval, exit moves and loan approval.
- `?devp6=1` (localhost simulation only) adds an archived person, a duplicate username, a piece cutter, a closed exit and `user_accounts`.
- `user_accounts` has no rule yet: see `rules/user_accounts.rules.txt` (proposed, not published). Details: DECISIONS.md section R to U.

## Phase 7 notes

- Payroll (`/payroll`, owners and managers; a worker is sent Home): Due, All staff, Runs, History, Period sheet, and a payslip dialog with Approve, Unapprove and Mark paid. Pay selected is on Due.
- One more build-time switch, ON by default: `VITE_PAYROLL_WRITE` (set to `off`, then redeploy, to turn it off). Reads are always on. No new Firestore rules: the existing ones cover every Phase 7 write.
- `src/logic/{payPeriods,payrollCore,pieceCore,purchasesCore,payIndividual}.ts` are mechanical copies of the main app's pay code (`@ts-nocheck`, reached from typed code through `payAny.ts`), with parity tests that run the original in a vm (`tests/payroll.parity.test.ts`, `payroll.writer.parity.test.ts`). Do not "improve" them; change `js/` first and re-copy.
- Not in the portal: save or recalculate a draft, piece-rate drafts, approving when overtime counts for the period, Exit settlement, payslip PDF. Each is refused with a sentence pointing to GRVY Ops.
- `?devrole=owner` on localhost shows November 2026 slips (approved with a loan, approved with an advance, paid, draft). Details: DECISIONS.md section V to X.

## Switches default ON (18 Dec 2026)

Every `VITE_*` switch (14 of them, plus `VITE_SIGNUP_BACKEND`) is ON when unset. Any value except `off`, `0`, `false`, `no`, `disabled` (any case, spaces and quotes ignored) is ON, so `live`, `on`, `1`, `true` and unset all mean on. To turn ONE off: Netlify, Site configuration, Environment variables, add it (scope must include Builds), value `off`, then trigger a deploy (variables are read at BUILD time). The read-only QA account never has a write switch on. A write to a collection whose rules are not published is still refused by Firestore and shown as "needs rules published". Names: `VITE_SHIFT_SETTINGS_WRITE`, `VITE_HOLIDAYS_WRITE`, `VITE_OVERTIME_WRITE`, `VITE_CORRECTIONS_WRITE`, `VITE_RECRUITMENT_WRITE`, `VITE_EMPLOYEES_WRITE`, `VITE_EXITS_WRITE`, `VITE_ADVANCES_WRITE`, `VITE_LOANS_WRITE`, `VITE_POLICY_WRITE`, `VITE_PAYROLL_WRITE`, `VITE_KIOSK_REQUESTS`, `VITE_ANNOUNCEMENTS`, `VITE_SELF_SERVICE`, `VITE_SIGNUP_BACKEND`. Code: `src/config/flags.ts` (`envOn`).

# Architecture (moved verbatim from CLAUDE.md)

## File architecture (split from the old single `index.html`)

```
/index.html          shell only: <head>, CSS link, body DOM (login/setup/app),
                     CDN libs, ordered <script src> tags, and ONE inline
                     <script type="module"> that imports the Firebase modular
                     SDK, bridges db/auth/rtdb + all Firestore/RTDB fns onto
                     window, then calls window.__bootApp().
/manifest.json       PWA manifest (standalone, portrait, black theme).
                     Icons live in /assets/icons/.
/sw.js               service worker — precache + offline caching. See
                     "PWA / offline caching" below before editing.
/css/main.css        all styles (extracted verbatim).
/js/shared.js        constants, generic utils (showToast, _icon,
                     formatTime12hr, logActivity, uploadToCloudinary), nav
                     (buildNav, mob nav, sheets), router (showPage,
                     renderPage), bug tracker, and window.__bootApp (holds
                     the 5 load-order-sensitive blocks: showPage wrap,
                     toggleNotifPanel wrap, outside-click, Escape/swipe,
                     onAuthStateChanged).
/js/print-engine.js  shared print/PDF design system (foundational). Public
                     API window.printDocument(); internal _render* components;
                     PRINT_COLORS/FONTS/SIZES/LAYOUT constants. See "Print
                     design system" section below.
/js/auth.js          USER_DEFS, doLogin/doLogout, showSetup/showLogin,
                     runSetup, startApp, renderUsers, permission helpers.
/js/pos.js           loadData/loadBundles, PO create, "More" of a PO (screens: js/por-screens.js),
                     stage work (cutting/bundling/QC), generatePOPdf.
/js/embellishments.js Ammar's track: recipes, Observer Tower, embellishment
                     jobs, color library, QC reports, billing,
                     loadPrintingData, renderDashboard.
/js/hrm.js           Afnan's track: HRM seed/load, attendance, employees,
                     payroll, advances, loans, policy, HRM notifications.
/js/dash-kit.js      Role dashboard mount (flag off, `DASHK_PILOT_USERS` empty): fetches
                     /.netlify/functions/dash-summary and hands the answer to the kit
                     screen `Dashboard`; any failure draws the old dashboard. One
                     `renderPage` hook in js/shared.js (`dashKitShow`). See
                     docs/claude/dashboard-scope.md.
/js/store.js         store items/transactions/log/templates, fabric
                     inventory, REST helpers, store notifications.
/js/store-accounts.js Store Accounts (Sept 2026, replaces js/store-cash.js):
                     purchasing with rates → inventory, vendor accounts
                     (terms, FIFO aging, statement, rate card, Excel),
                     metered consumables (water/gas daily log → generated
                     bill), runner floats, Cash + MCB, month close, owner
                     review. Pages `acct-*`, one renderPage line. Loaded
                     right after store.js. See "Store Accounts" below and
                     ACCOUNTS_PLAN.md.
/js/warehouse-sales.js Accounts level 2 (Sept 2026): Umair's customer
                     purchases, each copied from its ERP bill with the bill
                     (photo or PDF) attached. A third SECTION on the
                     fulfillment page, not a page id. Firestore `wh_sales`,
                     id = the ERP order number. Loaded right after
                     fulfillment.js. See "Store Accounts — level 2".
/js/gatepass.js      gate passes, returns, fabric-in, GP edit/approval,
                     generateGPPdf, generateJobSheetPDF.
/js/fulfillment.js   Daily Performance track: per-day dispatch & returns
                     entry + analytics + date-wise Log (loadFulfillmentData,
                     renderFulfillmentPage). Firestore `fulfillment_reports`,
                     one doc per day (id = YYYY-MM-DD). Owners/managers +
                     the scoped `fulfillment` role (Umair). Per-day PDF via
                     the print engine `daily-performance` variant
                     (window.fulfillPdf). The PostEx tab's CPR list dates a
                     receipt by its OWN date (30 Sept 2026, Master Accounts
                     M2 — see "The PostEx enrichment").
/js/profile.js       Profile — one page per signed-in person (photo, chosen
                     display name, job title, department, about) plus a team
                     directory. Firestore `user_profiles/{uid}`. Reached from
                     the topbar avatar, not the nav. NOTHING SENSITIVE lives
                     here — see "Profiles" below. Loaded after boards.js.
/js/diagnostics.js   never-a-blank-screen safety net: records every uncaught
                     error, watches for a stalled render, and shows an
                     on-screen panel with a cache-reset button. Loaded FIRST,
                     before shared.js. See "Diagnostics" below.
/js/env.js           which Firebase the page talks to: live, or (localhost only,
                     ?env=emulator) the local emulator on a demo- project. Loaded
                     second, right after diagnostics.js. See QA_ACCESS.md.
/tools/              qa-snapshot.js (live -> emulator, read-only source, masked,
                     secrets skipped), qa-probe.js (prove what the QA account can
                     and cannot do), qa-snapshot-lib.js (the pure half, tested in CI).
/js/activity.js      activity log loader.
/js/marketing.js     The Sales Team ▸ Marketing (Sept 2026, replaces the
                     Content Tracker 2026 sheet). M1: Creator Database +
                     scoring engine. Loaded LAST, after activity.js. Owners +
                     the creator_content_ops_lead role. See "The Sales Team
                     ▸ Marketing" below.
/js/notes.js         Creative Hub / Notes — Phase 1 of the Notion+Milanote
                     module (see "Creative Hub / Notes module" below). Hub
                     landing page (shared infra, also renders Mood Boards'
                     tile) + block-based pages, TEAM or PRIVATE.
                     Shared/cross-track, like pos.js/gatepass.js.
/js/boards.js        Mood Boards — Phase 2 of the Notion+Milanote module,
                     reached through the Creative Hub grid in js/notes.js.
                     Freeform canvas: image/text/link/file/to-do/frame/
                     sub-board cards, connector lines, pan/zoom, find +
                     minimap, nesting + templates, TEAM or PRIVATE. Page
                     `boards` is HOME — itself a board, Milanote-style;
                     `boards-all` is the flat list (templates, trash,
                     search). Loaded after notes.js. Shared/cross-track.
/js/ma-core.js       Master Accounts' pure core (M1, Sept 2026): charts,
                     documents, validation, postings, balances, calendar,
                     PDF data; M2 (30 Sept) added the couriers' receipts,
                     statements, collections, claims and disputes. No DOM,
                     no Firestore; node-requireable. Loaded after
                     theboard.js, before master-accounts.js.
/js/master-accounts.js Master Accounts' pages (ma-*), Afnan and Ammar
                     only (M2 added Money in ▸ Couriers, `ma-in`). Loaded
                     LAST. See "Master Accounts" and "Master Accounts — M2".
/netlify/lib/ma-server.js  shared server code for ma-attach / ma-share /
                     ma-backup and the rollup (bundled, not an endpoint).
/netlify/functions/ma-rollup-background.js  Master Accounts' nightly courier
                     rollup (M2, `45 3 * * *` UTC): PostEx parcels → `ma_cpr`
                     documents. Decides nothing — every figure comes from
                     js/ma-core.js; writes `ma_cpr`, `ma_runs/rollup` and one
                     `ma_audit` row. Admin SDK.
/netlify/functions/ma-rollup-now-background.js  the owners' "run it now" for
                     it (ID token → `verifyOwner` → 202; the page polls
                     `ma_runs/rollup`).
/netlify/lib/postex-core.js  shared PostEx logic (bundled into
                     postex-sync-background, postex-payments-background and
                     postex-status, not an endpoint): the parcel sync into
                     `postex_orders` and `enrichPayments`, which since M2
                     (30 Sept 2026) asks a parcel until it is FINISHED — see
                     "Master Accounts — M2 built", "The PostEx enrichment".
```

Load order is fixed in `index.html`:
`diagnostics → shared → print-engine → auth → pos → embellishments → hrm →
store → store-accounts → gatepass → fabric → production → shopify →
fulfillment → warehouse-sales → notes → boards → profile → activity →
marketing → theboard → ma-core → master-accounts`, then the
bootstrap module (read from `index.html`, 29 Sept 2026 — this list had gone
stale, missing nine files). All
`/js/*.js` are **plain global classic
scripts — no `import`/`export`**. They share one global lexical scope, so
top-level `let/const` are visible across files (declared exactly once);
top-level `function`/`var` also become `window.*`. Firebase is the ONLY ES
module, isolated to the bootstrap in `index.html`; everything else uses the
`window`-bridged `db`, `auth`, `rtdb`, `setDoc`, `doc`, `collection`,
`query`, `where`, `orderBy`, `getDocs`, `updateDoc`, … globals.

Anything that ran at module load time and depended on cross-file order or
Firebase (the 5 hoisted blocks) lives in `window.__bootApp()` in
`shared.js`, invoked by the module **after** the Firebase→window bridge and
**after** all classic scripts have parsed.

## HRM portal (`hrm-portal/`, Dec 2026, Phase 0)

A separate Vue 3 + Vite + TypeScript app (Tailwind 3, frappe-ui 1.3.0, Pinia, vue-router) for the HRM screens, which move
over phase by phase. It is NOT part of the classic-script app: its own `package.json`, no files under `js/`, no entries in
`index.html` or `PRECACHE_URLS`. Phase 0 is the shell only (rail, sidebar, header, profile chip, theme, Home placeholder,
auth bridge); no HRM feature is ported and no employee or payslip read exists yet.

- **Served at `/hrm/`** on the same origin (same origin = shared Firebase sign-in). `netlify.toml` builds it with
  `cd hrm-portal && npm ci && npm run build && rm -rf node_modules` into `./hrm/` (gitignored; `publish` stays `.`).
  A `/hrm/*` rewrite sits ABOVE the `/*` catch-all; `/hrm/index.html` is must-revalidate, `/hrm/assets/*` immutable.
- **`sw.js` returns early for `/hrm/`** (`isHrmPortal`): the portal's index must never be cache-first stale. Portal files
  are never precached. Only root files changing bumps `CACHE_VERSION`.
- **Auth:** Firebase modular SDK 10.12.2, same config as `index.html`, Auth only. `useSession()` reads role/empId from
  ID-token claims, falling back to `src/auth/userDefs.ts`, GENERATED from `js/auth.js` `USER_DEFS` (a test fails on drift;
  `npm run gen:userdefs`). Role only shows or hides navigation; Firestore rules stay the real fence.
- **Server-side gate (Dec 2026):** a Netlify Edge Function (`netlify/edge-functions/hrm-gate.js`, logic in `netlify/lib/hrm-gate.mjs`)
  serves `/hrm*` only with a signed `hrm_gate` cookie issued by `netlify/functions/hrm-session.js` for a role the env switch
  `HRM_ACCESS` (owner default | managers | all) allows; secret `HRM_COOKIE_SECRET`. It protects the bundle, NOT data (rules do).
  See `hrm-portal/README.md`, "Server-side gate".
- **Theme:** the same `groovy-theme` localStorage key and `data-theme` attribute as the main app; tokens copied from the mock.
- **Checks:** `cd hrm-portal && npm test` (Vitest); `node tests/run.js hrm-portal-wiring` (sw.js guard, netlify.toml order and
  headers, Firebase config parity). Rules for new screens: mock first, Ammar approves; worker views query only their own docs.

## Netlify functions: one shape, current runtime (Dec 2026)

Every file in `netlify/functions` is CommonJS and looks like this (guard: `tests/netlify-modern.test.js`):

```js
const handler = async function (event) { /* event in, {statusCode, headers, body} out */ };

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
```

- **Why.** A function written `exports.handler = ...` runs in Netlify's "Lambda compatibility mode", where ALL environment variables
  together may not pass 4 KB. ONE such file fails the whole deploy ("Your environment variables exceed the 4KB limit imposed by AWS
  Lambda"): production stood still from 23 Dec 2026. The current runtime has no such limit, and Netlify will refuse the old mode in 2027.
- **How Netlify decides** (read in `@netlify/zip-it-and-ship-it` 16.9.2 and 9.43.1): it parses the file, never runs it. No
  `exports.handler = ` line AND a default export = current. `exports.default = f(...)` counts only when `f` is a plain name:
  `require("...").modern(...)` on one line stays in the old mode. Do not "simplify" the two lines.
- `modern` puts the untouched handler back as `require(file).handler`, for tests and functions that call each other.
- `netlify/lib/fn-modern.js` turns the Request into the event and the result into the Response. Body: exact text when it is valid UTF-8,
  else base64 with `isBase64Encoded`. Query `{}` when empty. Returning nothing = 204 (a success); a throw is still a failure, which
  Netlify retries for background jobs. `event` has only what the file builds; `context` has only `awsRequestId`.
- Unchanged: names and URLs, schedules in `netlify.toml`, the `-background` suffix (15 minutes), `process.env`.
  `node_bundler = "esbuild"` is ignored for this shape: Netlify bundles our code with esbuild and copies `node_modules` files (nft).
- The site limits: 60 s for a normal function, 30 s scheduled, 15 min background; 6 MB body, 256 KB for a background one.
- To prove a change: install `@netlify/zip-it-and-ship-it` OUTSIDE the repo, bundle, and read `runtimeAPIVersion` (must be 2 for all).

## Stack

- Frontend: vanilla JS (classic global scripts) — see File architecture above
- Auth: Firebase Auth (project `groovy-gatepass`)
- DB: Cloud Firestore + Realtime Database (RTDB used only for attendance)
- Images: Cloudinary, unsigned preset `groovy-ops`
- PDF: jsPDF · Excel: SheetJS · Barcodes: JsBarcode · QR: qrcode-generator
  — all **vendored** in `/assets/vendor`, not CDN-loaded (see below)
- Hosting: Netlify (auto-deploy on push to `main`)
- PWA: `manifest.json` + `sw.js` (installable, offline shell) — see below

### Every transaction goes through `gvSafeTx` (js/shared.js, 26 Dec 2026)
`window.runTransaction` is the SDK's own wrapped by `gvSafeTx(runTransaction,getDoc)` in index.html. The SDK runs a transaction again when the ANSWER to a save is lost, though the server may have saved it, so anything counted from what was read (stock, balances) was taken twice. The wrapper keeps the SDK's rules (five tries, the same retryable codes) but, after a lost answer, reads one of the records it wrote: there = done, not there = again, cannot read = an error that says it is not known. A `permission-denied` on saving is tried once more, so the second of two people gets the app's own message ("already paid"). Do not pass the raw SDK function anywhere. `fsAdd` (js/store.js, REST) does the same for one new record.

## Domain map — who owns what

### Afnan / HRM track (Claude) — owns `js/hrm.js`

All HRM track code lives in `js/hrm.js` (was previously in `index.html`):

- Employees, paygrades, increment logs (`employees`, `increment_logs`,
  `hrm_policies/main`)
- Attendance (RTDB `attendance/{date}/{k40}` + `attendance/live/{k40}`)
- Payroll engine (`payroll_runs`, `payslips`)
- Advances + loans (`advance_requests`, `loans`)
- Policy engine + change log (`policy_change_log`)
- HRM notification system (`hrm_notifications`) — bell on every page
- Bug tracker (`bug_reports`) — floating FAB on every page
- Worker dashboard ("Me" page, my-work HRM widget)
- Mobile nav redesign (5-button + bottom-sheet "More" pattern)
- Icon system (`_icon` SVG helper) + semantic accent palette
- ZKTeco sync script in `attendance-sync/`

### Ammar Shah / Embellishments track (Claude) — owns `js/embellishments.js`

All embellishments track code lives in `js/embellishments.js` (was
previously in `index.html`):

- Recipe directory + create + detail (`article_recipes`)
- Placement form (template-based, audience-specific worker views)
- Color library (`color_library`) + Pantone swatches
- Embellishment jobs + observer tower (`printing_jobs`)
- QC reports + billing (`qc_reports`, `printing_billing`)
- `PRINTING_RATE_MASTER` constant (~190 article codes) for tier auto-detect
- Monotone refactor of `STAGES`, `PRIORITY_COLORS`, badges → `#111`/`#f0f0f0`
- Mobile UI overhaul (commit 89994a0) — initial 44px touch targets,
  expanded media queries

### Shared / Operational (older code, neither owner exclusively)

- POs (`pos`, `bundles`) — carry `patternId`/`patternCode`/`patternHook`
  when Pattern Hub stamped them (removed 26 Dec 2026; see pattern-hub.md).
- Gate passes (`gatepasses`, `returns`, `fabricin`)
- Store (`store_items`, `store_transactions`, `store_notifications`,
  `trim_templates`)
- Activity log (`activity`)
- Counters (`counters`)
- Users (`USER_DEFS` array — owners/managers/workers)

## Shared touchpoints — coordinate before changing

These functions/blocks are edited by both tracks. Check the other branch
before pushing changes here. **`index.html` and `js/shared.js` are the
cross-track files — both tracks must coordinate on any change to these two
specifically**, since they hold the shell, the router, and the nav:

- `buildNav()` — lives in `js/shared.js` (the router/nav code); the nav DOM
  containers are wired in `index.html`. Both tracks add nav items here
- `renderPage(id)` switch — lives in `js/shared.js`; both tracks add page
  dispatch cases here
- `loadPrintingData()` (`js/embellishments.js`) / `loadHRMData()`,
  `loadHRMSession4Data()`, `loadPayrollData()` (`js/hrm.js`) /
  `loadBugReports()` (`js/shared.js`) — be careful with order
- `css/main.css`, especially the `@media (max-width: 600px)` block
- `_icon(name, size)` SVG set (`js/shared.js`) — add new icons not reuse
- `openMobSheet({title, items})` (`js/shared.js`) and the More-sheet list
- `:root` CSS variables in `css/main.css` — accents (`--accent-urgent`,
  `--accent-warning`, `--accent-success`) and radii (`--radius-card`,
  `--radius-bubble`)
- `window.__bootApp()` in `js/shared.js` — the 5 hoisted load-order blocks;
  do not move these back inline
- `sw.js` — the `PRECACHE_URLS` list must gain an entry whenever either
  track adds a `/js/*.js` or `/css/*.css` file, and `CACHE_VERSION` must be
  bumped on any shipped HTML/CSS/JS change. See "PWA / offline caching"

## Permission helpers

Username-gated (not just role-gated). The HRM-ops ones (`_canViewPayroll`
etc.) live in `js/hrm.js`; the printing/role helpers (`isObserver`,
`isPrintWorker`, `isQCWorker`, `canManageRecipes`, …) live in `js/auth.js`:

- `_canViewPayroll()` → afnan, ammar, mustafa
- `_canProcessPayroll()` → afnan, ammar — running/processing a WHOLE MONTH
  for every employee, or marking a whole month paid. Stays owner-only.
- `_canManagePayslips()` → afnan, ammar, mustafa (Sept 2026 grant) —
  individual payslips only: override one value, mark ONE person paid.
  Deliberately narrower than `_canProcessPayroll` — mirror in
  `firestore.rules` `payslips` write.
- `_canViewHRMOps()` → afnan, ammar, mustafa (advances/loans/policy)
- `_canApproveAdvances()` → afnan, ammar, **mustafa by username** (Dec 2026
  grant by Afnan, explicit) — advance approve / reject / mark paid only
  (`advApprove`, `advReject`, `advMarkPaid` and the card's buttons). Arfat
  shares Mustafa's `manager` role and does NOT get it. `firestore.rules`
  `advance_requests` write is `isOM()`, so no rules change; its comment still
  says "only owners" (stale, not edited). A pending request also notifies
  Mustafa by user (`forRole:'owner'` never reaches a manager). Auto-approve on
  CREATE stays owner-only (`_canApproveHRMOps`).
- `_canApproveHRMOps()` → afnan, ammar — now the owner-only gate for
  everything else that used to share it: auto-approve on request creation,
  Clear active advances, Remove Loan and the loan-policy owner check. Do not
  widen it for loans (use `_canManageLoans`) or advances (use
  `_canApproveAdvances`).
- `_canManageLoans()` → afnan, ammar, mustafa (Sept 2026 grant). Loans have
  no separate pending→approved step (`loanSubmit` creates one straight into
  `'active'`) — so this covers create/pause/resume, i.e. "approve a loan"
  in this app's actual design. Mirror in `firestore.rules` `loans` write.
- `_canEditPolicy()` → afnan, ammar
- `_fabCanDelete()` (`js/fabric.js`) → afnan, ammar, **mustafa by username**
  (Sept 2026 grant) — delete/edit/correct a fabric entry or roll. Mirror in
  `firestore.rules` `isMustafa()`, used on `fabricin`/`fabric_inventory`
  delete.
- `_profCanEditUser(username)` / `_profCanResetPassword(username)`
  (`js/profile.js`) → afnan, ammar, mustafa may edit other people's
  profiles; **mustafa may not edit afnan's or ammar's**. Mirrored in
  `firestore.rules` `user_profiles` update and in
  `netlify/functions/admin-reset-password.js` (`RESET_ADMIN_EMAILS` /
  `PROTECTED_EMAILS`) — three layers, see "Admin profile editing".
- `canAccessMarketing()` / `isContentOpsLead()` / `canApprovePaidPR()`
  (`js/auth.js`) → The Sales Team ▸ Marketing. Access is by ROLE (owners +
  `creator_content_ops_lead`); Paid PR approval is the per-account
  `canApprovePaidPR` flag on `USER_DEFS` (Ammar today), NOT a username and
  NOT a role — both owners share `owner`. Mirrored in `firestore.rules`
  (`isMarketing()` / `isContentOpsLead()` / `isPaidPRApprover()`, by
  email — moving the flag means moving the email too). See "The Sales Team ▸
  Marketing".
- **CSR Team Lead** (`csr_lead`, Sami — `sami@groovy.op`, added 17 Sept
  2026). `isCsrLead()` / `CSR_LEAD_PAGES` in `js/auth.js`. Scoped in
  `showPage` to Dashboard, QC Disposition, B-Stock, Fabric Inventory,
  Inventory Intel and Creative Hub (plus the hub's notes/boards pages and
  `_CHROME_PAGES`); anything else lands on the dashboard. **View only by
  design** — customer support reads these pages, it does not run them: the
  dashboard drops the PO list (it opens PO pages the role cannot reach),
  `_qcCanRecord()` hides and refuses both QC write actions, `_fabReadOnly()`
  hides the Fabric In / Issue / Drawstrings / Returns tabs, and B-Stock's
  existing `canAssign`/`canTransfer` already exclude the role. `canFabric`
  is true so the fabric low-stock card shows on his dashboard. **No
  `firestore.rules` change** — every collection those pages read is
  `signedIn()`, so like every other role scope here this is an app-layer
  limit. The login email was given as `sami@groovy.ops`; every account is
  `@groovy.op` (and `admin-seed-profiles.js` accepts only that domain), so
  `@groovy.op` was used — **the Firebase Auth account must match it
  exactly** or login fails. `tests/csr-lead.test.js`.
- `_acctCanView()` / `_acctCanEntry()` / `_acctCanAdmin()` (`js/store-accounts.js`)
  → view: owners + managers + `store`; entry: owners + `store` (Raees);
  admin: owners. `_canViewCash()` is kept as an alias so `js/shared.js`'s
  four nav sites did not change name. Mirror: `firestore.rules`
  `isStoreAccounts()`.
- `_acctIsSuper()` (`js/store-accounts.js`, `_ACCT_SUPER_USERS`) → **afnan
  + ammar by username** (Ammar added 25 Sept 2026) — edit an entry in place,
  delete one, delete a vendor with no entries, reopen the last closed
  month, reset the module. Mirror: `firestore.rules` `isAcctSuper()`. See
  "Afnan's correction tools" under Store Accounts.
- `_acctEditBlock(e)` (`js/store-accounts.js`) → who may edit which entry:
  Raees (`store`) his OWN posted, unreviewed entries in an open month;
  afnan + ammar (`_acctIsSuper`) anything in an open month; nobody else.
  Mirror: `firestore.rules` `acctOwnEdit()`. See "Raees can EDIT".
- `whsCanView()` / `whsCanEntry()` (`js/warehouse-sales.js`, `_WHS_USERS`) →
  **umair by username + the owners by role** — the Accounts section on the
  fulfillment page (warehouse customer sales). Managers see the page, not
  the section. Mirror: `firestore.rules` `isWhSales()`.
- `_storeIsSuper()` (`js/store.js`, `_STORE_SUPER_USERS`) → **afnan + ammar
  by username** (25 Sept 2026; was four hardcoded `session.u==='afnan'`
  checks) — the Store Dashboard's Danger Zone: full stock overwrite and
  reconstruct-from-log. App-layer only; `store_items` is `signedIn()`
  writable in the rules.
- **The Store sidebar section** (`buildNav()`, `js/shared.js`) → owners,
  managers and the `store` role — i.e. afnan, ammar, mustafa, arfat, raees.
  It used to test `!isWorker` alone, so Uzaib (a `viewer`) got the whole
  section on desktop; it is `!isWorker&&!isViewer` now (25 Sept 2026, at
  Afnan's ask). Every scoped role (packing, fulfilment, Marketing lead, CSR
  lead) returns early from `buildNav()` and never reaches it.
  `tests/store-access.test.js` drives the real `buildNav()` for EVERY
  `USER_DEFS` account, so a new account is checked by default.
- **Inventory Intel nav item** (`js/shared.js`, `buildNav()` +
  `openMoreSheet()`) → owners, **+ mustafa by username** (Sept 2026 grant,
  he's Ecom Manager). Nav-only, same shape as the Notes staged-rollout gate —
  no `firestore.rules` mirror needed since `shopify_*` collections are
  already `read: if signedIn()` for every role.
- `maCanSee()` (`js/master-accounts.js`, `_MA_USERS`) → **afnan + ammar by
  username** — every `ma-*` page, the nav section, the More-sheet entry and
  the dashboard card. Mirrored four ways (`MA_OWNERS` in `js/ma-core.js`,
  `isMasterAccounts()` in `firestore.rules` by email, `MA_OWNER_EMAILS` in
  `netlify/lib/ma-server.js`); `tests/ma-server.test.js` holds them equal.
  The rules make it a READ boundary too — the first in the app. See
  "Master Accounts".

**Sept 2026 grants share one pattern, worth knowing before touching any of
them:** each is scoped to Mustafa **by username**, not by `role==='manager'`
— Arfat holds that same role and gets none of these three. `firestore.rules`
mirrors this with its own `isMustafa()` function (not `isManager()`). If a
third person ever needs one of these, add their username explicitly on
both sides — do not switch the check to role-wide, that silently grants
Arfat everything too.

Plain role checks elsewhere:
- `session.role === 'owner' | 'manager' | 'store' | 'worker' | 'viewer'`
- Helpers: `isObserver()`, `isPrintWorker()`, `isStitchWorker()`,
  `isQCWorker()`, `isBundleWorker()`, `canManageRecipes()`, `canSeePrinting()`

### Bug Tracker, new look
`js/activity.js` (end of file) wraps `renderBugTrackerPage` / `loadBugReports` from shared.js: with the flag on, the Bugs tab mounts kit screen `BugTracker` (`ui-kit/src/logic/bugs.js`); Fix sessions stays today's. Every button calls today's `window.bug*` function. Test: `tests/kit-bugs.test.js`, `dev/emulator/bugs-screen.js`.

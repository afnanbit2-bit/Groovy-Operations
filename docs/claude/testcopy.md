# The local test copy (`tools/testcopy/`)

A complete, runnable copy of GRVY Ops that **cannot touch live**: Firebase emulators with made-up data, the app served
against them, the Netlify functions running locally. Project id `demo-groovy-ops` (the `demo-` prefix means the emulators
never contact Google). Built Dec 2026 on branch `claude/project-thread-u3oyus`.

## Start it

```
npm run testcopy          # same as: node tools/testcopy/start.mjs
```

Flags: `--no-seed` (empty emulators), `--no-web`, `--no-functions`, `--no-portal`, `--rules=repo` (load the repo's rules files instead of the live text), `--hrm-db` (turn the HRM second database ON in the app
and the functions, see below). First run installs `firebase-tools` and `firebase-admin` into `tools/testcopy/node_modules`
(gitignored, never part of the Netlify build) and downloads the emulator jars; needs Java and Node 22. Start takes about 20 s
once installed. Ctrl-C stops everything it started. Logs: `tools/testcopy/.run/emulators.log`.

It **refuses to start** (exit 2) when the environment holds anything that looks live: `GOOGLE_APPLICATION_CREDENTIALS`,
`FIREBASE_TOKEN`, `SHOPIFY*`, `POSTEX*`, `DESHI*`, `CLOUDINARY*`, `NETLIFY_AUTH_TOKEN`, `K40*`, or a project id env var that
is not `demo-*`. Child processes get a scrubbed environment (`childEnv` in `lib.mjs`), not yours.

## What runs

| Part | Where | Notes |
|---|---|---|
| Auth emulator | 127.0.0.1:9099 | one user per `@groovy.op` entry of `USER_DEFS` (read from `js/auth.js`), plus one signed-up-style employee |
| Firestore emulator | 127.0.0.1:8080 | databases `(default)` and `hrm-db`, **each under its own current rules**: `firestore.rules` and `firestore.hrm.rules` |
| Realtime Database emulator | 127.0.0.1:9000 | `database.rules.json`; seeded `attendance/<date>/<k40>`, `attendance/live`, `attendance/_meta` |
| App server `web.mjs` | http://localhost:8000/ | the repo root served as is; opens straight in emulator mode (red bar) |
| Functions `functions.mjs` | http://localhost:8888/.netlify/functions/NAME (also proxied through :8000) | the repo's own `netlify/functions/*.js`, run through their `exports.default` wrapper |

**Which rules (default = what is LIVE).** `start.mjs` loads the live rules text kept in `tools/testcopy/rules-live/`
(`default.rules`, `hrm-db.rules`, `MANIFEST.json` with the md5 of each, taken from the publish workflow's log branch
`rules-live-log`: `live/LATEST.rules` and `live/hrm-db/LATEST.rules`, md5-checked against `LATEST.json` and the ledger rows).
Loaded at the time of writing: `(default)` md5 `86e04865d26b11e24a8a4e8e26fed361` (released 2026-12-28 08:53 UTC, diet step 2),
`hrm-db` md5 `8ffd81cf5a0fdd3ccd0ee2ffcbe9cc7f` (2026-12-23). `--rules=repo` loads the repo files (`firestore.rules`, `firestore.hrm.rules`)
instead, to judge a branch. `smoke.mjs` asserts the md5 of what was loaded. **Refresh after every rules release:**
`node tools/testcopy/refresh-rules.mjs` (fetches `origin/rules-live-log`, re-checks the md5s, rewrites `rules-live/`), then commit it.
The files are public rules text, already public in the repo; no secret is in them.

The emulator keeps **one ruleset per database**: the default one is loaded at `/emulator/v1/projects/<p>:securityRules`, a
named one at `/emulator/v1/projects/<p>/databases/hrm-db:securityRules`. `firebase.json` is not used (the emulator cannot take
two rulesets from it); `tools/testcopy/firebase.testcopy.json` only sets ports and `start.mjs` loads the rules over HTTP
(`loadRules`, `loadRtdbRules` in `lib.mjs`). Rules are read from the files **at start**: edit a rules file, restart.

## Logins (test copy only)

Password for every account: `Walnut-Meadow-4821!` (invented; it passes the app's password policy so the weak-password gate
does not appear). Username is the first word, e.g. `afnan`. Roles are decided by **email in the rules**, so these are the
repo's own `USER_DEFS` names: owners `afnan`, `ammar`; managers `mustafa` (Operations Manager), `arfat`; store `raees`;
QC `haris`; workers `abbas`, `waqas`, `asghar`, `zohaib`; CSR lead `sami`; and so on (the full list is printed at start).
`imran.t` is a signed-up-style employee (claims `role`, `empId`, `k40`) for the HRM portal and act-as. The external Denim
logins (real addresses) are **not** created.

## The seed (`seed.mjs` plus `seed-ma|qc|mkt|hrm.mjs`)

Deterministic and invented, anchored to today (or `TESTCOPY_SEED_DATE=YYYY-MM-DD`). Base: 10 employees (round pay figures, fake phone/CNIC) with
`staff_directory`, payslips, a payroll run, loans, requests, 5 classic POs, 4 articles with Shopify-like products/orders/inventory snapshots, store
items, a fabric receipt, 3 gate passes, user profiles. Depth added Dec 2026 (each builder returns plain collections, `addDepth` in `seed.mjs` merges them):

* **Master Accounts** (`seed-ma.mjs`): 8 parties, 4 items, 3 commitments, 20 journals (opening balance, capital, drawing, money in/out), 2 transfers,
  1 count, a typed TCS statement and its collection, counters, 25 audit rows. The documents are built by the app's OWN `maBuildDoc`
  (`js/ma-core.js` loaded read-only in a `vm` sandbox), so the shape cannot drift. Dates are relative to the seed day, books go live 1 Oct 2026.
* **QC** (`seed-qc.mjs`): three flow:2 POs at QC (PO-130 to receive, PO-131 receiving with 2 lots, PO-132 closed) with `po_qc_recon` / `po_qc_lots`;
  classic Disposition data on PO-124 (`packingReceipts`, `qcDispositions`), `bstock_items`, `bstock_cartons`. Not seeded: `po_qc_entries`.
* **Marketing** (`seed-mkt.mjs`): 5 creators (+ handle locks), 4 dispatches, 3 Paid PR requests, 1 code. Not seeded: `scoring_config` (app defaults).
* **HRM portal** (`seed-hrm.mjs`): the portal's own invented dev fixtures (`hrm-portal/src/data/devFixtures.ts`, dumped by
  `node tools/testcopy/gen-hrm-fixtures.mjs` to `seed-data/hrm-fixtures.json`, anchored at 2026-12-28) are mapped onto the ten employees and moved to the
  seed day: leave, advances, attendance/kiosk/shift requests, announcements, overtime approvals, corrections, 7 job openings with candidates, interviews and
  onboarding, an open and a closed exit, pay rates, loan limits, unpaid November payslips (so Payroll has people due), sign-up requests, departments,
  policy log. **Every switch is on:** `hrm_policies/main` gets `leaveActive, leaveAutoDeduct, exitActive, overtimeActive, shiftTemplatesActive,
  lateCutoffActive, deductionCapOn` = true (plus leave days and exit notice days), the worker copies `hrm_policy_public/leave` and `hrm_public/*`;
  the portal is BUILT with every `VITE_*` switch `on` (`portal.mjs`; Piece Rates is the only one off by default). Server switches: `HRM_ACCESS=all`,
  `SIGNUP_ENABLED=1`; the write switches that default off on Netlify (`DENIM_LEDGER_WRITE`, `POSTEX_RECONCILE_WRITE`) stay off (Denim paused, couriers stubbed).

`node tools/testcopy/seed.mjs` clears and re-seeds a running emulator set. `node tools/testcopy/pages.mjs [--shots=DIR/] [--only=app|portal] [--routes=a,b]`
opens the app pages and every portal route as the owner in Chromium and prints chars rendered plus empty/error hints.

## Running rules tests against it

Start with `node tools/testcopy/start.mjs --no-seed --no-web --no-functions`, then the existing suites need no emulator of
their own: they use `@firebase/rules-unit-testing` against `127.0.0.1:8080`, e.g. from the repo root
`EMU_DEPS=$PWD/tools/testcopy/node_modules node tests/rules-emulator-poflow.js` (the suites bring their own project id and
rules, so run them against a **separate** emulator launch if you do not want them to touch the test copy's data). To judge a
CANDIDATE ruleset against the test copy, PUT it with `loadRules` from `tools/testcopy/lib.mjs`.

## How the app is pointed at the emulators (no repo file changed)

`js/env.js` already has an opt-in emulator mode (`?env=emulator`, local hostnames only, remembered in `sessionStorage`
`gv-env`). `web.mjs` injects the one line that sets that key at the top of `index.html` **in the response only**; on Netlify
the file is unchanged and the switch stays inert. Also in the served copy: `/sw.js` is a stub that removes service workers,
`/version.json` is a fixed answer, `tools/ tests/ docs/ plans/ .git/` are not served. `--hrm-db` also sets
`localStorage gv_hrm_db=1` (the app's own HRM second-database flag) and starts the functions with `HRM_DB=1`.

**Cloudinary stub (also injected into `index.html` by `web.mjs`, so a human's browser gets it).** A `fetch()` to
`https://api.cloudinary.com/v1_1/<cloud>/<image|auto|raw|video>/upload` is answered in the page with a Cloudinary-shaped JSON
(`secure_url` = `https://res.cloudinary.com/testcopy/...`, the host shape the app's own URL checks accept; `format` from the file).
Nothing leaves the machine; every other outbound call still fails. An `<img>` that cannot load from `res.cloudinary.com/testcopy/`
is swapped to a local 1x1 placeholder (`/__testcopy/placeholder.png`). The seeded `articles` carry such a URL in `images`
(New PO needs an `https://` picture, js/po-work-core.js ponHold).

**Fabric seed = what the app writes.** `fabric_inventory` doc id is `_fabInvKey(type, gsm, color)` = `french_terry__320gsm__coal_black`
(no unit), rolls carry `status:'in_stock'`, `gsm`, `unit`, `sourceFabId`, the bucket carries `key/reservedWeight/reservedCount`.
`fabricin` docs need `ts` (loadData orders by it).

**Store login (raees) and the PO Registry:** not a seed gap. `js/auth.js` runs `loadStoreData()` for role `store` and no PO loader, so
`allPOs` stays empty and a directly opened PO Registry reads "0 production orders" although the rules give the login all POs (smoke
checks both). An app behaviour of the live build, left as is.

## The HRM portal (`portal.mjs`, served at /hrm/)

The portal is a Vite build with the live Firebase config compiled in. `portal.mjs` copies `hrm-portal/` to
`tools/testcopy/.run/portal-src` (the real folder is untouched), applies three text patches to the COPY (demo config + Auth
emulator, Firestore emulator for both databases, RTDB emulator; also the cookie-less `public/enter.html`, which loads the SDK from
`/assets/vendor` instead of gstatic), runs `npm ci` there once and builds into `.run/portal-dist`. `start.mjs` does this on the
first run (about 30 s after the first install; `--no-portal` skips it). `web.mjs` puts Netlify's edge gate in front of `/hrm/*`
by calling the edge function's own `gateDecision` (`netlify/lib/hrm-gate.mjs`) with the same cookie that `hrm-session` signs.
Verified path: sign in at `/`, open `/hrm/` -> `enter.html` trades the token for the cookie -> `/hrm/home` shows 10 employees.
If a patch anchor moves (someone refactors `firebase.ts`), `portal.mjs` fails loudly with the anchor it could not find.

## Functions (`functions.mjs`, `functions-server.cjs`)

The function files run unmodified. Their environment is built from nothing: emulator hosts, a **throwaway fake service
account made fresh at each start** (valid shape, belongs to nobody, never written to disk), a random `HRM_COOKIE_SECRET`,
`HRM_ACCESS=all` (live default: owner), `SIGNUP_ENABLED=1`. Three layers keep them off live: stubbed names answer
`503 {"error":"disabled in test copy"}` without loading; every outbound `fetch`/`http(s)` request to a non-local host throws
`disabled in test copy`; no live credential exists in the process.

* **Runs (verified by calling it):** `signup-status`, `signup-request`, `signup-activate`, `signup-admin`, `act-as`, `hrm-session`,
  `admin-reset-password`/`admin-rename-display`/`admin-seed-profiles`/`board-seed`/`denim-ledger-redact`/`ma-attach`/`ma-share`/`passkey`/`vendor-proof`
  (they answer 400/401/403 without a token, as live does), `board-reminder`, `marketing-code-rollup`, `shopify-weekly-close`,
  `shopify-article-rollup-*`, `ma-rollup-*`, `denim-ledger-sync-*` (read the emulator; ledger writes need `DENIM_LEDGER_WRITE`, unset).
  Background functions answer 202 at once and run on.
* **Stubbed:** `shopify-catalog-*`, `shopify-inventory*`, `shopify-order-*`, `shopify-sync-*` (Shopify); `postex-*` (courier);
  `instagram-*`; `image-search` (Pexels); `link-preview` (fetches URLs); `marketing-discounts` (Shopify); `iclock` (the attendance
  device's push endpoint); `rtdb-attendance-backup` and `ma-backup` (Google storage / live REST). Pattern in `functions-server.cjs` `STUB`.
* **hrm-session needs an adapter, and says so:** the live function accepts only an RS256 token of project `groovy-gatepass`
  checked against Google's published keys (`netlify/lib/hrm-gate.mjs`, by design). The emulator issues unsigned `demo-groovy-ops`
  tokens, so the shim verifies the emulator token with the Admin SDK, re-signs the same claims with a throwaway key and serves that
  key at the Google certs URL. The function's role decision, rate limits and cookie signing run unchanged on top. Passkey /
  custom-token sign-ins (no email, needs Google's account lookup) are not covered.
* **Not scheduled:** Netlify's cron entries are not run; call a function by hand.

## The smoke check (`smoke.mjs`)

`npm run testcopy:smoke` (add `--browser` for a real-Chromium sign-in as owner and worker; needs Playwright). Boots everything,
then checks: it refuses to start next to a live-looking credential or a non-`demo-` project; seed counts in both databases, Auth and
RTDB; sign-in (and a wrong password refused); one rules deny per database plus the matching allow (an unauthenticated read of a PO
and of an employee, a worker's write to an employee record in both databases, RTDB read without sign-in); the app page is served in
emulator mode; functions `signup-status`, `act-as` (owner allowed, worker refused), `hrm-session`, `signup-request`, and a stubbed
Shopify function. About 20 s, exit 0 / 1 (a check failed) / 2 (could not start), always stops what it started. It needs only
Node 22, Java and the one-time `npm install` of `firebase-tools` (to the registry through the proxy), so a CI job can run it as
`node tools/testcopy/smoke.mjs` once someone adds the step (`.github/workflows` is not touched by this work).

## Honest limits (read these)

* The portal's policy-flag features are switched on in the seed (see above). A worker session may still show "Your login cannot read loans yet"
  where the LIVE rules (loaded by default) really say so. The owner's own "Payslips" page says "not linked to an employee" (the owner has no employee record).
* Still thin: Overtime shows an empty approval queue (the dev feed computes none from the seeded punches), Store Dashboard has no store transactions,
  the home Courier Performance card has no PostEx days, Denim is empty (paused), `po_qc_entries` and `scoring_config` are not seeded.
* Shopify, couriers, Instagram, Cloudinary (uploads are stubbed and pictures are placeholders, see above), the K40
  device, push notifications and email are not there. The seed has no Shopify-synced customer data beyond a few invented orders.
* Rules are loaded at start from `rules-live/` (a stored copy of live, md5 recorded). It is only as fresh as its last refresh:
  compare `MANIFEST.json` with the last row of the live ledger.
* One start at a time: ports are fixed (9099, 8080, 9000, 8000, 8888).

# The local test copy (`tools/testcopy/`)

A complete, runnable copy of GRVY Ops that **cannot touch live**: Firebase emulators with made-up data, the app served
against them, the Netlify functions running locally. Project id `demo-groovy-ops` (the `demo-` prefix means the emulators
never contact Google). Built Dec 2026 on branch `claude/project-thread-u3oyus`.

## Start it

```
npm run testcopy          # same as: node tools/testcopy/start.mjs
```

Flags: `--no-seed` (empty emulators), `--no-web`, `--no-functions`, `--hrm-db` (turn the HRM second database ON in the app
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
| App server | http://localhost:8000/?env=emulator | Phase 2 (see below) |
| Functions | http://localhost:8888/.netlify/functions/NAME | Phase 3 (see below) |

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

## The seed (`seed.mjs`)

Deterministic and invented, anchored to today (or `TESTCOPY_SEED_DATE=YYYY-MM-DD`): 10 employees (round pay figures, fake phone/CNIC) with
`staff_directory`, one draft and one paid payslip each, a payroll run, a loan, advance/loan/leave requests, HRM policy; 5 POs
(one complete, four in production, spread over stages), 4 articles with Shopify-like products/orders/line items/inventory
snapshots, store items, a fabric receipt with rolls, 3 gate passes, counters, user profiles, a bell notice. The HRM
collections are written to **both** databases, so the app works with the flag off (as live today) or on.
`node tools/testcopy/seed.mjs` clears and re-seeds a running emulator set.

## Running rules tests against it

Start with `node tools/testcopy/start.mjs --no-seed --no-web --no-functions`, then the existing suites need no emulator of
their own: they use `@firebase/rules-unit-testing` against `127.0.0.1:8080`, e.g. from the repo root
`EMU_DEPS=$PWD/tools/testcopy/node_modules node tests/rules-emulator-poflow.js` (the suites bring their own project id and
rules, so run them against a **separate** emulator launch if you do not want them to touch the test copy's data). To judge a
CANDIDATE ruleset against the test copy, PUT it with `loadRules` from `tools/testcopy/lib.mjs`.

## Honest limits

See "Stubbed and not covered" in the sections added per phase below.

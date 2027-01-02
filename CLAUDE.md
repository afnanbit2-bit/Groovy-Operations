# Groovy Operations — Claude session notes

Multi-file SPA, deployed to Netlify on every push to `main`.
Two contributors: Afnan (HRM/operations side, with Claude) and Ammar Shah
(printing/embellishments side, also with Claude on a separate session).

## Standing rule — delegate the work (Afnan, 28 Sept 2026)

1. **Never do the work yourself.**
2. **Always hand it over to a sub agent.**

The main session plans, briefs, reviews what comes back and reports to
Afnan; the reading, writing, testing and fixing is done by sub agents
(the Agent tool), each given a complete, standalone brief.

## Session memory rules

### Working notes (the source of truth)
- Maintain `NOTES.md` in the project root. It is the persistent memory for this task.
- Update it IMMEDIATELY after any of these: a decision is made, a bug root cause is found, a file/function is created or changed, a constraint or gotcha is discovered, a task is finished.
- Format: short bullets, no prose. Sections: Goal / Decisions / Files touched / Gotchas / Done / Next.
- At the start of a session or after a compact, read `NOTES.md` first before doing anything.
- Never rely on chat history for important facts. If it matters, write it to NOTES.md.

### Context hygiene
- Don't read whole large files. Use grep/search and read line ranges.
- Don't paste long tool output back. Summarize it in 1-3 lines.
- Use subagents for exploration or searching across many files, and return only conclusions.
- When context passes ~50%, tell the owner and suggest running /compact.
- When a task is finished and the next one is unrelated, tell the owner to run /clear.

### Compact Instructions
When compacting, preserve in this order:
1. The current goal and the exact next step
2. Decisions made and why (one line each)
3. File paths and function names changed, with a one-line description of each change
4. Open bugs, error messages, and failing test names (exact text)
5. Constraints and user preferences stated in this session
Drop: raw tool output, file dumps, abandoned approaches, exploration dead ends, and repeated discussion.


## Ground rule — verify, never guess (short; full text and sandbox limits in docs/claude/verify-and-sandbox.md)

Every factual claim must trace to a tool result, a file, or a command run in this session. Otherwise label it "hypothesis, unverified".
1. Never hand over a URL, ID, path or config value you constructed; read it from a tool result.
2. Never diagnose from a symptom you have not read (no log, no diagnosis).
3. Label confidence every time: "verified: <source>" or "hypothesis, unverified".
4. Verify before reporting something done, not after being challenged.
5. "I don't know" / "I can't check that from here" are correct answers.
A silently skipped Netlify deploy looks exactly like a stale cache; the deploy list is the human's to read.

## Hard constraints

- No data loss: never rewrite, migrate or delete existing production data (old POs, passes, payslips, etc.). Legacy documents (e.g. POs without `flow`) keep their old behaviour; golden tests guard this.
- No dead code: when a feature is replaced, delete the old code, its tests, script tag and precache entry (grep for remaining references first).

## Architecture in brief

Vanilla-JS multi-file SPA, no build step (repo and local run; at deploy only, `scripts/minify-site.mjs` shrinks whitespace in own js/css). `index.html` is the shell plus one Firebase ES-module bootstrap; everything in `/js/*.js` is a plain global classic script in ONE shared lexical scope (so every top-level name must be prefixed per module; load order is fixed in `index.html`). Firebase Auth + Firestore (+ RTDB for attendance only), Cloudinary images, jsPDF/SheetJS/JsBarcode vendored in `/assets/vendor`, Netlify hosting and functions, PWA via `manifest.json` + `sw.js`. Credentials never in client code. Tests are plain node suites: `node tests/run.js [name]`.

**First exception to "no framework": the HRM portal in `hrm-portal/`** (Vue 3, Vite, TypeScript, Pinia, Tailwind 3, frappe-ui 1.3.0 for visual components only), built into `/hrm/` on the same Netlify site. The old main-app pages stay plain JS with no build step, and no framework goes into `js/`. Any further framework or library in the portal needs Ammar's approval. `sw.js` ignores `/hrm/` and never precaches it; portal source never goes under `js/`. K40 sync (`attendance-sync/`) is never touched by portal work. Details: docs/claude/architecture.md, "HRM portal", and `hrm-portal/README.md`.

**Second exception (Ammar said yes, 28 Dec 2026; Afnan agrees to PR 245, plans/afnan.md): React with the UI kit in `ui-kit/`** (React, Vite, Tailwind 4, shadcn base-nova), built at deploy into `/kit/` and loaded as one script by `js/kit-mount.js`. New screens, and old screens as they are moved, may be built with it, each behind a per-user flag: flag off shows the old screen, and the old screen is deleted after its retire date (no dead code). Rules and calculations stay in plain `.js` modules that `node tests/run.js` runs; React files are view only. Kit changes: `ui-kit/README.md`. Plan (project library, not in this repo): master plan I1 to I3 and K1 to K2.

## Operational musts

- Bump `CACHE_VERSION` in `sw.js` on every change to a served file. On merge, read it on BOTH sides (a clean merge can hide identical numbers with different bytes), bump past both, and fetch `origin/main` again before pushing.
- New `/js/*.js` file = a `<script src>` in `index.html` + an entry in `PRECACHE_URLS` in `sw.js` + a version bump.
- New Netlify function: `const handler = async function (event) {...}` plus the two `../lib/fn-modern.js` lines at the end, never `exports.handler =` (one such file fails every deploy). See docs/claude/architecture.md, "Netlify functions".
- Classic scripts share one lexical scope: prefix all globals per module; never name a `window.X=` handler after a top-level function.
- Firestore rules: when asked for "the rules", paste the COMPLETE current `firestore.rules` (read the file fresh, never from memory). EVERY publish of `firestore.rules`, by either session, goes through the GitHub workflow `publish-firestore-rules` as a PATCH request (`node tools/rules/publish/propose.js ...`, then push the one request file); never `firebase deploy` from a computer, never the Console editor. Approving a run approves the patch: it is applied to whatever is live at release time. Protocol: docs/claude/rules-publish-protocol.md.
- **Rules publishing (both sessions).** Afnan's and Ammar's sessions may both publish `firestore.rules` to `groovy-gatepass`; follow docs/claude/rules-publish-protocol.md every time:
  1. Before publishing, fetch the LIVE ruleset and compare its md5 with the last row of the LIVE LEDGER in that doc; if it differs, STOP (someone else published).
  2. The base of a candidate is always the live text, never `main`'s or a branch's file; keep every live `match` block; save a rollback copy; stay under 256,000 B compiled.
  3. Take the soft lock line in `NOTES.md` (`PUBLISHING: <who> since <UTC>, base md5 <md5>`); a fresh lock by the other session means ask the owner.
  4. Additive rules go out BEFORE the code, tightening AFTER. Afterwards re-fetch, verify the md5, add a ledger row, update the repo `firestore.rules` and `NOTES.md`, and tell the owner.
- The Stop hook complains about untracked `.claude/worktrees`; leave that directory alone.
- Never create a pull request unless asked.
- **The test login opens every page, look-only.** The test login (see docs/claude/qa-access.md) must be able to open every page, tab and role list, because nothing can be tested otherwise. A PR that adds a page, a tab or a role list lets the test login in, look-only, in the same PR, through the one shared look-only check once it is on main, and never by adding the name to each list by hand. Saving and approving stay refused for it. A test that fails when a new page leaves the test login out is being added by the app-wide bug test.
- End commit messages with the attribution trailers given in the session system-reminder; do not add a model identifier elsewhere.
- Never use a bare `git stash` (shared worktrees); commit or use a named branch instead.

## Code map (graphify)

A slimmed code graph of this repo is committed at `code-map/graph.json` (code structure only: names, files, line numbers, call and import edges; about 18 MB, never served, see `code-map/README.md`). Query it instead of reading whole files. It can lag `main`: it records its commit in `graph.built_from_commit`, and for code changed since, read the file.
- Needs graphify 0.9.x (`pipx install graphifyy==0.9.133`; the command is `graphify`). Then, from the repo root: `graphify def NAME --graph code-map/graph.json`, also `callers NAME`, `callees NAME`, `outline FILE`, `explain "NAME()"`, `chain FROM TO`. Read raw files only for the lines these point to.
- If graphify is not installed or the map is missing, fall back to grep. For a fresh map of your own checkout run `graphify update .` (AST only, no API cost, about 15 seconds); its output `graphify-out/` is gitignored.
- Refresh `code-map/graph.json` by hand a few times a month, not on every merge: `graphify update . && node scripts/code-map-slim.mjs`, then commit only that file.
- Do not run `graphify claude install` or `graphify hook install` here: they write machine-specific absolute paths into shared files. Per-user hooks belong in your own `~/.claude/settings.json`. Never commit `graphify-out/` or anything from `~/.graphify`.

## GRVY's Operating Brain (the map of how this app is built)

When the owner says "open brain", "brain", "operating brain" or "graphify" (meaning the galaxy map, not a code lookup), open this one page and do nothing else: `https://groovyoperations.netlify.app/brain/`. Do not run graphify, rebuild, or open a local file. The page is rebuilt from `main` by `.github/workflows/brain.yml` and shows its build date and commit in the header; sign in to GRVY Ops first (only the two owners are let in). Code lookups still use `code-map/graph.json` (above). How it is built, hosted and kept current: `tools/brain/README.md`.

## Builders' plans (read first, update your own)

`plans/` holds one plan file per builder (`ammar.md`, `afnan.md`, and so on). At the start of a session, read every file in `plans/` (run `node plans/status.mjs` for a summary), then work. Update only your own file, and update it whenever a decision, a status or a claim on a shared file changes. Never edit another builder's plan; write an Ask in your own. Read the Asks addressed to you in the other plans and answer them in your own file. If your own plan is still a placeholder (its status card says "not yet written"), fill it in from `plans/TEMPLATE.md` in your first session, marking every line Decided, Position, Proposed, Open or Built; never record a proposal as decided. Before editing `index.html`, `sw.js`, `netlify.toml`, `CLAUDE.md`, `.github/workflows/*` or `firestore.rules`, check the others' Claims. This repository is public: no security findings, credentials, staff pay or personal data, customer data or business numbers in plan files. Details: `plans/README.md`. Screen design (colours, type, components, finish check): `plans/design.md`, which both builders follow.

## Index: topic -> file (plain paths, read only when working on that area)

| Topic | File | Read this when working on |
|---|---|---|
| Verify rule + sandbox limits | docs/claude/verify-and-sandbox.md | what a session can/cannot check (hosts, sign-in, Cloudinary) |
| File architecture, stack, domain map, permission helpers | docs/claude/architecture.md | adding files, nav, permission gates, shared touchpoints |
| PWA, caching, vendored libraries | docs/claude/pwa-and-vendored.md | sw.js, icons, offline, vendored libs |
| Print engine / PDFs | docs/claude/print-engine.md | any PDF or print variant, fonts, Urdu |
| Mood Boards / Creative Hub / Notes | docs/claude/mood-boards.md | js/boards.js, js/notes.js |
| Store Accounts + warehouse sales | docs/claude/store-accounts.md | js/store-accounts.js, js/warehouse-sales.js |
| Accounts: the one menu entry, its bar of parts, Overview | docs/claude/accounts.md | js/accounts.js, the money pages in the menu, adding a part |
| Vendor accounts (outside vendors: bills, payments, proof) | docs/claude/vendor-accounts.md | js/vendor-accounts*.js, vendor-proof.js, vendor_book |
| Master Accounts (M1, M2) | docs/claude/master-accounts.md | js/ma-core.js, js/master-accounts.js, ma_* rules |
| Project Denim + PostEx freshness | docs/claude/project-denim.md | js/project-denim.js, PostEx sync/reconcile |
| Marketing | docs/claude/marketing.md | js/marketing.js, creators, Paid PR, IG |
| The Board | docs/claude/the-board.md | js/theboard.js |
| Embellishments, fabric engine, cutting | docs/claude/embellishments-fabric.md | fabric issue, cutting integrity, number burn, embroidery codes |
| Production Ops | docs/claude/production-ops.md | js/ph-*.js modules, marks, instructions, Urdu-first |
| PO flow redesign (flow:2), New PO, Suggested POs, PO print | docs/claude/po-flow.md | js/po-new.js, js/po-suggest.js, js/po-work-core.js, PO creation, data entry, make-live, PO printing |
| QC Department | docs/claude/qc-department.md | QC phases/M0-M1 |
| Product Library, the daily Shopify copy (`shopify_articles`) | docs/claude/product-library.md | js/product-library.js, js/product-library-edit.js, js/product-library-fill.js, shopify-catalog-sync.js |
| Pattern Hub (removed): what data remains | docs/claude/pattern-hub.md | old patterns data, patternCode on old POs |
| Profiles, type scale, dark mode | docs/claude/ui-profiles-theme.md | profile page, themes, font sizes |
| Inventory Intelligence + restock | docs/claude/inventory-intel.md | js/shopify.js |
| Shopify live sync (hidden, switch `SX_RUN`) | docs/claude/shopify-live-sync.md | netlify/lib/sx-*.js, shopify-gql.js, shopify-sync-*-background |
| Payroll (cycles, phases A-E), shift timings | docs/claude/payroll.md | js/hrm.js, payroll-*.js, piece pay, purchases |
| Gate Pass (all phases) | docs/claude/gate-pass.md | js/gatepass.js, gp-*.js |
| Support order lookup (late list, holds, PKT due dates) | docs/claude/support-lookup.md | js/order-lookup.js, shopify-fulfil.js, order_holds |
| Warehouse returns, courier settings, WhatsApp share | docs/claude/warehouse-fulfilment.md | js/warehouse-returns.js, js/fulfillment.js |
| Couriers section (PostEx and Bridge side by side), nightly courier count, exchange pairs | docs/claude/courier-performance.md | js/courier-view.js, netlify/lib/courier-core.js, courier-count-background |
| Bridge courier (oyeah.pk): booking, cancel, label, sync | docs/claude/bridge-courier.md | netlify/lib/bridge-core.js, bridge-* functions, bridge_parcels |
| Login, fingerprint lock, phone sweep | docs/claude/login-and-phone.md | js/auth.js login, passkeys, phone UI |
| QA account / debug access | docs/claude/qa-access.md | claude@groovy.op, QA rules |
| Rules PUBLISH protocol + live ledger (both sessions) | docs/claude/rules-publish-protocol.md | before ANY `firestore.rules` publish |
| Rules publish from GitHub: owner setup (key, Environment) | docs/claude/rules-publish-setup.md | setting up or debugging the publish workflow |
| Credentials, RTDB rules, Firestore rules publish history | docs/claude/rules-and-credentials.md | publishing rules, secrets, password reset |
| Firestore rules publishing (patch requests, approval, ledger) | docs/claude/rules-publish-protocol.md, tools/rules/publish/README.md | any change to live Firestore rules |
| Monitor page, Diagnostics | docs/claude/monitor-and-diagnostics.md | js/activity.js, js/diagnostics.js |
| Tests, CI, branch workflow, running locally | docs/claude/testing-and-ci.md | writing/running tests, smoke suites |

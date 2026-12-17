# PROJECT_SUMMARY.md (HRM portal: server-side gate, Node 20)

Branch `claude/project-thread-jz73bd`, draft PR #118. Nothing was merged, deployed, published or written to production, and no secret was set.
Every number below comes from a command run in this session; what could not be checked is under "Not verified".

## 1. What was built

- **Node 20, own commit** (`bb4c94c`): `NODE_VERSION = "20"` in `netlify.toml` (CI already pinned 20 in both jobs; README text updated).
- **Edge gate** `netlify/edge-functions/hrm-gate.js` (thin, Deno) on `/hrm`, `/hrm/`, `/hrm/*`; all logic in `netlify/lib/hrm-gate.mjs`.
  Serves only with a valid signed HttpOnly+Secure+SameSite=Lax `hrm_gate` cookie whose role the `HRM_ACCESS` switch allows.
  Page loads are redirected to `/hrm/enter.html`; assets get 403; any error, missing or short `HRM_COOKIE_SECRET` fails closed.
- **`hrm-session` function**: POST with a Firebase ID token verifies it itself (RS256 against Google's x509 set; iss, aud=`groovy-gatepass`
  (read from index.html), exp, iat, auth_time, sub), derives the role (claim, else generated USER_DEFS), and sets the 1-hour cookie only when the
  switch allows the role. DELETE clears it. In-memory rate limits.
- **Switch** `HRM_ACCESS` = `owner` (default) | `managers` | `all`, enforced in the edge function and in `hrm-session` (no cookie issued for a refused role).
- **Portal front end**: bootstrap `public/enter.html`; `src/auth/gate.ts` (status check, token exchange, reload, renew, refusal); "Not available yet" page;
  sign-out clears the cookie; `?devrole` stays localhost-only and never skips the server on a real host. Nav stays display-only (README says so).
- **Generated server table** `netlify/lib/hrm-userdefs.mjs` from `js/auth.js` by the same generator as the portal's table (drift fails a test).
- **Tests**: `tests/hrm-gate.test.js` (168), `tests/netlify-node20.test.js` (52; 129 with `npm ci` done), `tests/deno/hrm-gate-edge.deno.js` (56, by hand),
  Vitest `gate.test.ts` (15 new; 31 total, was 16), wiring suite +9 checks (44).
- Docs: `hrm-portal/README.md` ("Server-side gate"), `docs/claude/architecture.md`, `DECISIONS.md`, this file.

## 2. What is enforced where (plainly)

| Layer | Enforces | Does NOT |
|---|---|---|
| Edge function | which roles may load the portal's files and routes (switch) | protect data; stop someone allowed from reading the bundle |
| `hrm-session` | token validity, role derivation, no cookie for a refused role | rate-limit across instances |
| Portal nav / route filter | what is shown | **nothing**: cosmetic |
| **Firestore rules** (sign-up/rules thread) | **the only fence around data** | not part of this change |

The bundle is not secret and contains no secret. A "gated" portal is not a "safe data" portal. Workers must stay on `owner`/`managers` until the rules lockdown is live.

## 3. Done criteria

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Opening /hrm while signed in lands in the portal without a second login | **NOT VERIFIED on a real deploy.** Logic passes. | Same origin + `getAuth()` was never run with a real account. Flow tested: `gate.test.ts` (no cookie -> token exchange -> reload), `hrm-gate` suite (token and role), Deno run of the real edge file. Needs the preview checklist, step 6. |
| 2 | Back to GRVY Ops fades to white and returns | **PASS (Phase 0 evidence, not re-run this round)** | Vitest exit-fade test passes (31/31); the PR's Phase 0 Chromium run measured the fade. Gate adds a plain Back button on the refusal page. |
| 3 | Main app unchanged and its cache not broken by /hrm | **PASS** | `git diff origin/main --stat -- index.html js css attendance-sync firestore.rules` is empty; `sw.js` is the only root file changed vs main (the Phase 0 guard; this round did not touch it); `node tests/check-cache-version.js origin/main`: "no precached file changed — nothing to bump"; wiring suite 44/44 incl. sw guard. |
| 4 | Builds on Node 20 and tests no worse than main | **PASS** | Portal `npm run build` (typecheck + vite) on Node 20.20.2 ok, `enter.html` in output. Suites: see section 4; same failing set as main on 18 and 20. |
| 5 | A worker sees only the worker menu AND is blocked server-side until the switch | **PASS in tests; NOT VERIFIED live** | Worker menu: shell test (`['home','my-team','my-profile']`). Server: matrix owner\|managers\|all x owner\|manager\|worker\|unapproved\|none, 15 cells in `hrm-gate` and 25 under real Deno (56/56): worker served only under `all`. `hrm-session` issues no cookie to a worker under owner/managers. No real Netlify edge run. |

## 4. Test counts: before and after Node 20

Method: `node tests/run.js <suite>` one suite at a time, 8 in parallel, each Node binary from `npm i node@18` / `node@20` (Node 22 not used).

| Run | Node | Suites | Failing | Sum of "N assertions passed" |
|---|---|---|---|---|
| `origin/main` | 18.20.8 | 263 | 18 | 35232 |
| `origin/main` | 20.20.2 | 263 | 18 (identical set) | 35232 |
| this branch | 20.20.2 | 266 (+hrm-portal-wiring, hrm-gate, netlify-node20) | 18 (identical set to main) | 35496 |

The 18 are the 16 known failures (master-accounts-couriers-screens, monitor, patterns, ph-integration, ph-jobcopy, ph-mod-admin, ph-mod-calendar,
ph-mod-cutting, ph-mod-monitor, ph-mod-queue, ph-mod-reports, piece-profile, profile, qc-dept-retire, shopify-ignore, theboard) plus `master-accounts`
and `master-accounts-couriers`, which only fail because the substring filter also runs `-couriers-screens` (DECISIONS D22). None is mine.
New suites on Node 18: `hrm-gate` needs Node 20 (global `crypto`; the site now runs 20), `netlify-node20` and the wiring suite pass.
Browser smoke suites (`smoke-*.js`) were not run this round.

## 5. Netlify functions under Node 20.20.2

Each file: `node --check`, `require()` load (nothing invoked; deps from the lockfile via `npm ci`), esbuild bundle (`bundle, platform node, target node20, cjs`).
Files that need `firebase-admin` were bundled WITH it included.

| File | check | load | bundle |
|---|---|---|---|
| `netlify/functions/admin-rename-display.js` | ok | ok | ok |
| `netlify/functions/admin-reset-password.js` | ok | ok | ok |
| `netlify/functions/admin-seed-profiles.js` | ok | ok | ok |
| `netlify/functions/board-reminder.js` | ok | ok | ok |
| `netlify/functions/board-seed.js` | ok | ok | ok |
| `netlify/functions/hrm-session.js` | ok | ok | ok |
| `netlify/functions/iclock.js` | ok | ok | ok |
| `netlify/functions/image-search.js` | ok | ok | ok |
| `netlify/functions/instagram-business-discovery.js` | ok | ok | ok |
| `netlify/functions/instagram-token-refresh.js` | ok | ok | ok |
| `netlify/functions/link-preview.js` | ok | ok | ok |
| `netlify/functions/ma-attach.js` | ok | ok | ok |
| `netlify/functions/ma-backup.js` | ok | ok | ok |
| `netlify/functions/ma-rollup-background.js` | ok | ok | ok |
| `netlify/functions/ma-rollup-now-background.js` | ok | ok | ok |
| `netlify/functions/ma-share.js` | ok | ok | ok |
| `netlify/functions/marketing-code-rollup.js` | ok | ok | ok |
| `netlify/functions/marketing-discounts.js` | ok | ok | ok |
| `netlify/functions/passkey.js` | ok | ok | ok |
| `netlify/functions/pattern-sync-now-background.js` | ok | ok | ok |
| `netlify/functions/postex-payments-background.js` | ok | ok | ok |
| `netlify/functions/postex-reconcile-background.js` | ok | ok | ok |
| `netlify/functions/postex-reconcile-now-background.js` | ok | ok | ok |
| `netlify/functions/postex-status.js` | ok | ok | ok |
| `netlify/functions/postex-sync-background.js` | ok | ok | ok |
| `netlify/functions/shopify-article-rollup-background.js` | ok | ok | ok |
| `netlify/functions/shopify-article-rollup-now-background.js` | ok | ok | ok |
| `netlify/functions/shopify-catalog-sync.js` | ok | ok | ok |
| `netlify/functions/shopify-inventory-snapshot.js` | ok | ok | ok |
| `netlify/functions/shopify-inventory.js` | ok | ok | ok |
| `netlify/functions/shopify-order-backfill.js` | ok | ok | ok |
| `netlify/functions/shopify-order-refresh-background.js` | ok | ok | ok |
| `netlify/functions/shopify-order-refresh-now-background.js` | ok | ok | ok |
| `netlify/functions/shopify-order-sync.js` | ok | ok | ok |
| `netlify/functions/shopify-sync-watchdog-background.js` | ok | ok | ok |
| `netlify/functions/shopify-weekly-close.js` | ok | ok | ok |
| `netlify/lib/hrm-gate.mjs` | ok | ok | ok |
| `netlify/lib/hrm-userdefs.mjs` | ok | ok | ok |
| `netlify/lib/ma-server.js` | ok | ok | ok |
| `netlify/lib/postex-core.js` | ok | ok | ok |
| `netlify/lib/postex-health.js` | ok | ok | ok |
| `netlify/lib/postex-reconcile.js` | ok | ok | ok |
| `netlify/lib/shopify-order-refresh.js` | ok | ok | ok |
| `netlify/lib/shopify-order-status.js` | ok | ok | ok |

41 of 41 pass all three. "Invoke the pure ones" was done through the repo's own suites (which call the pure parts of `postex-*`, `shopify-*`, `link-preview`, `ma-*`,
etc.) and they pass identically on 18 and 20 (section 4); the new `hrm-session` was also bundled and run as a bundle on Node 20 (a bad token answered 401).
Nothing was invoked against the network or Firebase. **A real deploy preview cannot be made from this sandbox.**

## 6. What Ammar must run, in order (nothing here was run by me)

1. **Read and approve** PR #118 (draft). Rollback: close it.
2. **Make a secret** (any machine): `openssl rand -base64 48`. Keep it out of chat.
3. **Set env vars in Netlify** (Site configuration, Environment variables; scopes **Functions and Runtime**; contexts Production **and Deploy Previews**):
   - `HRM_COOKIE_SECRET` = the value above.
   - `HRM_ACCESS` = `owner` (or leave it unset: same thing).
   CLI alternative (syntax unverified here): `netlify env:set HRM_COOKIE_SECRET "<value>"` and `netlify env:set HRM_ACCESS owner`.
   Rollback: delete `HRM_COOKIE_SECRET` (the gate closes for everyone, including owners).
4. **Deploy preview of the PR branch.** Read its real URL from the PR's Netlify status (do not construct it). Check the Netlify build log shows Node 20.
5. **Preview checklist** (replace `$P` by the real preview URL):
   - `curl -sI $P/hrm/` -> 302, `Location: /hrm/enter.html?...`; also `$P/hrm` and `$P/hrm/leave`.
   - `curl -sI $P/hrm/assets/` any hashed file (name from the page source after sign-in) -> 403.
   - `curl -s $P/hrm/_session` -> `{"ok":false}`.
   - `curl -s -X POST $P/.netlify/functions/hrm-session` -> 401 (secret set) or 503 (not set); never 200, never a Set-Cookie.
   - Netlify UI: Edge Functions tab lists `hrm-gate` on `/hrm`, `/hrm/`, `/hrm/*`; if only `/hrm/*` shows, check `curl -sI $P/hrm/` anyway.
   - Existing functions are not 5xx and show no "Cannot find module" in the function log: `$P/.netlify/functions/link-preview` (POST, no token: 401 expected),
     `$P/.netlify/functions/postex-status`, `$P/.netlify/functions/ma-share?t=x` (404/410 expected, not 500), `passkey`; in the Functions tab the
     scheduled ones still show their cron (e.g. `board-reminder`, `ma-backup`, `shopify-order-sync`).
6. **Sign-in checks on the preview, in a normal browser tab** (same tab, not a new one):
   - Sign in to the main app as an **owner**, then open `$P/hrm/`: you pass through `enter.html` for a moment and land in the portal with NO second login. DevTools > Application > Cookies: `hrm_gate`, HttpOnly, Secure, SameSite Lax, Path /hrm.
   - Back to GRVY Ops fades to white and returns to `/`.
   - Sign in as a **manager** and a **worker**: both see "Not available yet" and have no `hrm_gate` cookie; typing `/hrm/payroll` also goes back to it.
   - Sign out from the portal: cookie gone.
7. **Merge** (your decision): `gh pr ready 118` then merge in GitHub. Before merging re-read `CACHE_VERSION` on both sides (branch `v438`; `origin/main` was `v437` at last fetch); if main moved, bump past both. Rollback: revert the merge commit; or revert only `bb4c94c` to go back to Node 18.
8. **Open to managers** (optional): `HRM_ACCESS=managers`, redeploy (env changes need one). Rollback: set back to `owner`.
9. **Open to workers: ONLY after the Firestore rules lockdown from the sign-up thread is live**: `HRM_ACCESS=all`, redeploy. Rollback: `owner`, redeploy. Store, viewer, QA and similar accounts stay refused until their claim is `worker`.

## 7. Known issues and limits

- Never run on real Netlify: edge env access (`Netlify.env`), whether `/hrm/*` covers `/hrm/`, the deploy-time bundling of `../lib/hrm-gate.mjs` into the edge function, and the Google certificate fetch from the function are all unverified there. (Deno ran the real edge file locally; esbuild bundled the function; Google's real certs parsed.)
- Env changes need a new deploy; scope must include Runtime for the edge function.
- The cookie is trusted for up to 1 hour after a role change.
- Rate limiting is per function instance and in memory.
- `hrm-session` and the gate treat `store`/`viewer`/`qa`-type roles as unapproved even under `all` (D6).
- Portal data screens do not exist yet; the gate protects an empty shell today. Data safety rests on Firestore rules.
- `tests/hrm-gate.test.js` requires Node 20+. Real-ID-token verification was only exercised with locally generated keys.
- `scripts/serve.mjs` does not emulate the gate.

## 8. Next steps

1. Run section 6. 2. Decide how store/viewer/other scoped roles get portal access (a `role` claim of `worker`, or a mapping). 3. Ask the rules thread to confirm the lockdown before `all`.
4. Issue custom claims (auth plan A1) so USER_DEFS fallback can go. 5. If a hard rate limit is needed, move it to a shared store.

---

# Phase 1 summary

## What is wired
- Data layer (`hrm-portal/src/data/`): typed, registry shim, `ScopedStore`, Firestore and fake adapters, dev fixtures.
- My Profile v2 (`/my-profile`): hero (banner picker, photo, about, ask-me chips), facts, tabs Overview / Requests / Security implemented; edit drawer writes (merge) only to `user_profiles/{uid}`.
- Security tab: change password (Firebase reauth + updatePassword) and a read-only Sign-in devices card.
- `GradeBadge.vue` (locked shield, exact mock SVG/CSS), focal tooltip, chip in profile menu; `gradeFor` ported with parity test.
- My Team (`/my-team`): full-bleed org chart (panzoom + d3-hierarchy), node click opens `/public-profile/:pid` with public fields only.
- Sign-up Requests (`/signup-requests`, `/signup-request/:rid`): list, filters, add form, Approve / Reject / Regenerate dialogs, code dialog, WhatsApp to the number on file, username and role validation.
- Nav: those routes are real; everything else keeps "Not built yet".

## What is stubbed or not wired
- Attendance, Leave, Payslips tabs: "arrives in phase N". Overview stat cards show a dash.
- Requests tab: no submit (no backend or rules).
- Sign-up backend: NOT deployed. Feature flag OFF by default and the screen shows an honest "backend not deployed" state. Only the fake API (localhost `?devsignup=fake`) is exercised. Approval is never client-side.
- Add sign-in device: labelled "coming with sign-up".
- Org chart on real data: empty state until `reportsTo` exists.

## Tests
- Vitest under Node 20: 12 files, 116 tests, all pass (scope enforcement, registry, grade parity, password parity, username, whatsapp, org tree, sign-up API, components/screens). `vue-tsc --noEmit` clean; `npm run build` ok.
- Playwright against the built portal with the fake adapter: 44 combinations (worker/manager/owner, dark/light, 1280/360): no console errors, no failed requests, no horizontal overflow. Screenshots reviewed against the mock.
- Repo: `hrm-portal-wiring` 44/44, `invariants` 806/806, `netlify-node20` 52/52 (esbuild step skipped, as before).

## Next
- Phase 2 onward per plan. Before sign-up goes live: server function owner-checks, `user_accounts` and `signup_requests` rules, republish rules.

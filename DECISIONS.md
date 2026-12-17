# DECISIONS.md (HRM portal, Phase 0 follow-up: server-side gate and Node 20)

Every non-vital decision taken in this round, with the reason. Ammar can reverse any of them; the cost of reversing is in
the last column. Section B holds the ASSUMPTIONS (ambiguous points where the safer reading was taken).

## A. Decisions

| # | Decision | Why | To reverse |
|---|---|---|---|
| D1 | Node 20 is its own commit (`bb4c94c`), the first of this round | Revertable alone: `git revert bb4c94c`. CI already ran Node 20. | revert that commit |
| D2 | Gate decision logic is one pure ES module, `netlify/lib/hrm-gate.mjs`, with no imports | Runs unchanged on Deno (edge) and Node 20 (function, tests). Web Crypto only, no Node-only API. | none needed |
| D3 | `hrm-session` is CommonJS (like every other function) and loads the `.mjs` with dynamic `import()` | Repo convention; verified that esbuild bundles it and the bundle runs on Node 20 | convert to `.mjs` |
| D4 | The edge function is declared in `netlify.toml` three times (`/hrm`, `/hrm/`, `/hrm/*`) | I could not verify whether `/hrm/*` matches `/hrm/` and `/hrm`; naming them removes the doubt. Same function, same decision, so a double match is harmless. | delete two blocks once a preview shows `/hrm/*` alone is enough |
| D5 | Refused PAGE loads redirect to `/hrm/enter.html` (a bootstrap page served without a cookie), not straight to `/` | The cookie can only be minted from a page that can read the Firebase ID token (in the browser). If everything under `/hrm/` were closed, nobody could ever get the first cookie. Sending to `/` would give no way to start a session. `enter.html` itself sends a signed-out person to `/`. | change `enterLocation` |
| D6 | Server role mapping is stricter than the portal's nav mapping: only `owner`, `manager`, `worker` are approved. `store`, `viewer`, `qa`, `packing`, `fulfillment`, `csr_lead`, `designer`, `creator_content_ops_lead` and unknown = `unapproved` = no cookie | Brief: unknown or missing role = no access. The nav shows these as "worker" for display; the server must not. Consequence: with `HRM_ACCESS=all`, a Store Manager or QA account is still refused until a claim `role: worker` exists for them. | add rows to `ROLES` handling in `deriveRole` |
| D7 | USER_DEFS fallback needs the FULL email to match, and `firebase.sign_in_provider === 'password'` | Brief says "email local part"; full-email match implies the local part and also pins the domain (`@groovy.op`), so `afnan@evil.test` cannot borrow `afnan`. | loosen in `deriveRole` |
| D8 | A role claim that exists but is not owner/manager/worker is `unapproved`; it does NOT fall back to USER_DEFS | Once claims exist they are authoritative. | none |
| D9 | `HRM_ACCESS` unset, empty, misspelled or anything else = `owner` | Fail to the most restrictive mode. | none |
| D10 | Secret shorter than 32 characters is treated as unset | A weak secret is worse than a closed gate; 32 chars is easy to meet with `openssl rand -base64 48`. | `MIN_SECRET_LENGTH` |
| D11 | Cookie: `hrm_gate`, `Path=/hrm`, host-only (no Domain), 1 h, payload `{v,uid,role,iat,exp}` | Narrow path keeps it off the main app's requests. Brief: 1 h, uid, role, exp. | n/a |
| D12 | The cookie status check is answered by the edge itself at `/hrm/_session` | The cookie is HttpOnly and scoped to `/hrm`, so the page cannot read it and the function path (`/.netlify/functions/...`) never receives it. | n/a |
| D13 | ID-token clock skew: 60 s on `iat` and `auth_time`, none on `exp` | A device with a slightly fast clock must not be locked out; an expired token is never accepted. | `skew` option |
| D14 | Rate limits: 30 requests a minute per IP, 10 bad tokens a minute per IP, in memory | Brief: light, in-memory is fine. Limits stated in README: per instance, reset on recycle. | swap in a shared store |
| D15 | `hrm-session` rejects a cross-site `Origin` on POST and DELETE | Cheap CSRF guard for the DELETE (POST also needs the bearer token). | remove `sameSite` |
| D16 | Edge responses carry `Cache-Control: private, no-store` and `Vary: Cookie` when refusing or answering status; served files get `Vary: Cookie` added | A refusal must never be cached and replayed to an allowed person. | n/a |
| D17 | Portal renews the cookie every 20 minutes while open and sends `DELETE` on sign-out | Cookie lifetime is 1 h; an open portal should not die mid-use. | n/a |
| D18 | Reload-loop guards in both `enter.html` and `gate.ts` (a second exchange within 15-20 s shows an error) | If a browser blocks the cookie, the alternative is an endless redirect. | n/a |
| D19 | `?devrole` keeps working only on localhost, and `runGate` re-checks `devSimulationAllowed(location)` | A dev flag leaking onto a real host must still go through the server. Tested. | n/a |
| D20 | New suite `tests/netlify-node20.test.js` (parse, load, esbuild bundle of every function) | A regression net for the runtime change; skips what needs `firebase-admin`/`esbuild` when CI has not installed them, and says so. | delete the file |
| D21 | Deno matrix test is `tests/deno/hrm-gate-edge.deno.js`, run by hand, not by `tests/run.js` | CI has no Deno. Deno was available here (via the npm `deno` package) and the file passed 56 of 56. | add a CI step |
| D22 | Baseline test counts are from `node tests/run.js <name>` one suite at a time, 8 in parallel, as asked. That filter is a SUBSTRING match, so `master-accounts` and `master-accounts-couriers` also run `-couriers-screens`: I count 18 failing aliases on `origin/main`, which are the known 16 suites plus those two prefix aliases | Same method before and after, so the comparison is fair. | n/a |
| D23 | Did not touch `sw.js`, `index.html`, `js/*`, `css/*`, `firestore.rules`, `attendance-sync/` | Brief. `CACHE_VERSION` stays `v438`, `origin/main` is at `v437`, `check-cache-version` reports nothing to bump. | n/a |

## B. Assumptions (ambiguous, safer reading taken)

- **A1** "Redirect page navigations to `/`" and "if no cookie-backed access, call hrm-session from the portal on load" cannot both hold
  if the bundle is closed to cookie-less requests. Safer reading: only `/hrm/enter.html` is open without a cookie (D5).
- **A2** "Workers stay blocked until `HRM_ACCESS=all`": read as role `worker` in claims or USER_DEFS. People whose raw role is something
  else (store, viewer, qa, ...) are not workers for the gate (D6).
- **A3** The three env-var names are exactly `HRM_COOKIE_SECRET` and `HRM_ACCESS`. Netlify must expose them to Functions and to the
  edge runtime (UI scope: Functions and Runtime); I could not check this from here.
- **A4** Cookie role is trusted for up to an hour after a demotion. Accepted as the cost of a stateless cookie.
- **A5** A role claim or token can only be tested here with locally generated keys; Google's real certificate set was fetched once and every
  certificate parsed to the same public key as Node's own X.509 parser (verified in this session), but no real Firebase token was ever verified.
- **A6** `Netlify.env` is how an edge function reads variables; the code falls back to `Deno.env`. Unverified on a real deploy.

# Verify And Sandbox (moved verbatim from CLAUDE.md)

## Ground rule — verify, never guess

**Every factual claim must trace to a tool result, a file, or a command run
in this session. If it wasn't verified, it does not get stated as fact.**

This is a standing instruction from Afnan, not a style preference. It exists
because of two real failures during the PWA work, both avoidable:

- A Netlify preview URL was *constructed* from the branch name and handed
  over as though it were real. It 404'd and wasted the user's time. The
  correct URL was one API call away the entire time (see the table below).
- A failing Netlify build was diagnosed — and a fix pushed — without ever
  reading the actual error. It went green, but that was luck, not diagnosis.

### The rules

1. **Never hand over a URL, ID, path, or config value you constructed.**
   Read it from a tool result. If you genuinely must infer one, label it
   "inferred, unverified" in the same sentence, and verify before acting.
2. **Never diagnose from a symptom you have not read.** No log, no
   diagnosis. If the error text isn't in front of you, say "I can't see the
   error, send me the last 20 lines" — do not ship a fix for a hypothesis.
3. **Label confidence every time.** Either "verified: `<source>`" or
   "hypothesis, unverified". Never let the second wear the first's clothes.
4. **Verify before reporting something done**, not after being challenged.
5. **"I don't know" and "I can't check that from here" are correct
   answers** — always preferred over a confident guess.

### Verification paths that actually work here

| To check | Use |
|---|---|
| Deploy status + the **real** preview URL, **on a PR** | GitHub MCP `pull_request_read`, `method:"get_status"` — returns Netlify's own `target_url` and pass/fail |
| Whether a push to `main` actually SHIPPED | **Ask the human for the Netlify deploy list.** There are NO commit statuses on direct pushes to this repo — checked against a commit that *was* published, and it has none either, so a clean status API says nothing. *(29 Sept 2026: what is SERVED can now be read from a session — `curl` `https://groovyoperations.netlify.app/sw.js` and the changed `/js/*.js`, compare `CACHE_VERSION` and `md5sum` with `git show origin/main:<file>`. Verified 29 Sept: `sw.js`, `index.html`, `js/master-accounts.js` and `js/ma-core.js` came back byte-identical to `origin/main`'s. That shows a build with those bytes is live; it does not show the deploy list, a later skipped deploy, or which commit built it.)* |
| Whether CI passed on a push | `api.github.com/repos/.../commits/<sha>/check-runs` (unauthenticated works; this repo is public) |
| CI / check-run detail | `pull_request_read`, `method:"get_check_runs"` |
| Whether something is merged | `git fetch` then `git merge-base --is-ancestor`, or `pull_request_read` `method:"get"` (`merged` field) |
| Static files serve | `python3 -m http.server` at repo root + `curl -o /dev/null -w "%{http_code}"` |
| JS parses | `node --check <file>` |
| `netlify.toml` valid | `python3 -c "import tomllib;tomllib.load(open('netlify.toml','rb'))"` |
| `manifest.json` valid | `python3 -c "import json;json.load(open('manifest.json'))"` |

**A DEPLOY CAN BE SILENTLY SKIPPED, AND IT LOOKS EXACTLY LIKE A STALE
CACHE (21 Sept 2026).** Afnan reported four rounds of Mood Boards work
missing after a hard refresh. Measured from his screenshot in headless
Chromium rather than guessed: the rail was 74px, the top bar 44px and the
Unsorted tray 223px — all exactly 0.80x their CSS values, so the browser
was at 80% zoom, and at that scale the tray's 223px is 279 CSS px. The
shipped tray is 380; the PRE-change one was **280**. Three constants
agreeing on one scale factor is what made it a measurement instead of a
hunch, and the Hand tool being present pinned the build to exactly `v142`.

The cause was neither the cache nor the code: Netlify had **skipped every
deploy after `5ae868e` with "account credit usage exceeded"** — seven
commits, across BOTH tracks, queued as Skipped rather than failing. The
site served v142 because v143-v148 were never built. **Skipped deploys do
not retry themselves**; once credits are restored someone has to press
Trigger deploy on the newest commit.

- **The tell:** a hard refresh that changes nothing, while `git` says the
  work is on `origin/main`. A stale service worker and an unbuilt deploy
  produce the identical symptom from the browser's side.
- **The check is the Netlify deploy list, and only the human can see it** —
  ~~`*.netlify.app` is blocked here (re-verified, not inherited)~~
  **SUPERSEDED 29 Sept 2026: `groovyoperations.netlify.app` answers from a
  session** (HTTP 200, `server: Netlify` — see the re-check under "Sandbox
  limits"), so a served page can be read. The deploy LIST is a view in
  Netlify's dashboard/API, not a page on the site, and that route was not
  tried on 29 Sept, so it is still the human's to read. And this
  repo carries no Netlify commit statuses at all.
- **Do not diagnose this from the code.** Nothing in `js/boards.js` or
  `css/main.css` was ever wrong; both were verified against `origin/main`
  before the deploy list was asked for, which is the only reason the
  billing answer was recognisable when it arrived.

### Sandbox limits (verified, reproducible)

~~The Claude sandbox **cannot reach `*.netlify.app`** — the egress proxy
answers `403` to `CONNECT` (`connect_rejected`). The deployed site can
therefore never be opened from a session.~~ **SUPERSEDED 29 Sept 2026 — see
the re-check below.** Check deploys via the GitHub
status API above, and depend on the human for anything needing a real
browser: install prompts, offline behaviour, visual confirmation.

~~The sandbox **also cannot reach `*.firebaseio.com`** (same `connect_rejected`
403), so live Realtime Database rules can never be verified by curling the
REST endpoint from here — despite `firestore.googleapis.com` itself being
reachable.~~ **SUPERSEDED 29 Sept 2026: the app's RTDB host answers from a
session (re-check below).** To verify RTDB rules actually took effect, use Firebase Console
→ Realtime Database → Rules → **Rules playground** (simulate an
unauthenticated read) and have the human report the result.
`api.github.com` and `firestore.googleapis.com` **are** reachable.

~~**Blocked: `www.gstatic.com`, `cdnjs.cloudflare.com`, `cdn.jsdelivr.net`,
`unpkg.com`, and `cloudinary.com` ENTIRELY** — not just
`res.cloudinary.com`; `cloudinary.com/documentation` and
`support.cloudinary.com` answer `403` to `CONNECT` as well (verified Sept
2026 via `curl` and a headless Chromium launch). So nothing about a
Cloudinary account, its settings or its docs can be checked from a session —
that always needs the human.~~ **SUPERSEDED 29 Sept 2026 — every one of
those hosts answered; see the re-check below.** **Reachable: `api.github.com`,
`firestore.googleapis.com`, `registry.npmjs.org`, `raw.githubusercontent.com`.**

**RE-CHECKED 29 Sept 2026 — EVERY HOST NAMED ABOVE ANSWERS, and the "blocked"
wording above is SUPERSEDED.** Verified: `curl -sS -o /dev/null -m 20 -w
"%{http_code}" https://HOST/` run from a session through its own proxy
(`HTTPS_PROXY`, CA bundle `/root/.ccr/ca-bundle.crt`; no `-k`, the proxy not
bypassed). A status from the origin means the proxy let the request through.
`curl` exited 0 for every host, and the proxy's own status endpoint
(`/__agentproxy/status`) listed no host from this table among its
`recentRelayFailures`.

| Host | Result |
|---|---|
| `groovyoperations.netlify.app` | `/` 200, `server: Netlify` |
| `www.gstatic.com` | `/` 404 from the origin (`server: sffe`); the four Firebase SDK files `index.html` imports, `/firebasejs/10.12.2/firebase-{app,firestore,auth,database}.js`, each 200 (101,721 / 436,574 / 150,996 / 186,299 bytes); vendored on our own site since 26 Dec 2026 |
| `cdnjs.cloudflare.com` | `/` 200; `/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js` 200 (364,463 bytes) |
| `cdn.jsdelivr.net`, `unpkg.com` | `/` 301, 200 |
| `cloudinary.com` | `/` 200; `/documentation` 200; `support.cloudinary.com/` 302 |
| `res.cloudinary.com` | `/` 404 from the origin (`server: Cloudinary`) |
| `api.github.com`, `raw.githubusercontent.com`, `registry.npmjs.org` | 200, 301, 200 |
| `firestore.googleapis.com`, `identitytoolkit.googleapis.com`, `securetoken.googleapis.com` | `/` 404 from the origin, each |
| `groovy-gatepass-default-rtdb.firebaseio.com` (the `databaseURL` in `index.html`) | GET `/` 301; an unauthenticated GET of `/attendance.json?shallow=true` **401** (status read, body discarded) |
| `storage.googleapis.com` (named in the emulator paragraph below) | `/` 400 from the origin |

- **What the RTDB row does and does not show.** The host is reachable, and one
  unauthenticated read of one path was refused — consistent with `database.rules.json`'s
  `attendance` `.read: auth != null`. It shows nothing about the rules TEXT, about a
  signed-in read, or about writes; the Rules playground sentence above still stands for those.
- **Only one `*.netlify.app` host and one `*.firebaseio.com` host were tried**, the app's
  own; the wildcards in the old wording were not tested beyond those. A 404/400 on `/` from an
  API host is a reachability result, not a refusal.
- **A build id can be read from the live site now, which is not the deploy list.**
  `https://groovyoperations.netlify.app/sw.js` returned 200 and
  `CACHE_VERSION = 'v259'` on 29 Sept 2026, the same value as this checkout's `sw.js`. It does
  not by itself say which commit is live. **Re-read at 16:39 UTC (verified: this run's GETs
  and `md5sum` against `git show origin/main:<file>`):** `sw.js`, `index.html`,
  `js/master-accounts.js` and `js/ma-core.js` were byte-identical to `origin/main`'s, and the
  served `index.html` carries the two Master Accounts script tags.
- **Cloudinary:** its public docs pages answer (above). Reading an ACCOUNT's settings would
  still need a Cloudinary login; none was tried, so that stays the human's.
- **Node's built-in `fetch` does not read `HTTPS_PROXY`** — verified: `/root/.ccr/README.md`
  ("Tool ignores the proxy entirely") says so and says to run that command with
  `NODE_USE_ENV_PROXY=1` on Node >= 22.21; `node --version` here is v22.22.2. What was
  actually observed on 29 Sept: `fetch` from Node to `identitytoolkit.googleapis.com` and
  `firestore.googleapis.com` returned the origin's 404 both with and without the variable, so
  for those two hosts it was not needed; an unproxied `fetch` to `api.github.com` was answered
  by GitHub itself (403, its unauthenticated rate-limit message) while the proxied one got 200.
  Keep the variable in Node commands anyway, as the README says.

**What changed in Sept 2026:** jsPDF/SheetJS/JsBarcode are no longer loaded
from a CDN — they are vendored under `/assets/vendor` (see "Vendored
libraries" below), fetched from `registry.npmjs.org`, which IS reachable.
So **`node tests/smoke-browser.js` now loads the whole app in real headless
Chromium** (`/opt/pw-browsers/*/chrome-linux/chrome`) and verifies every
classic script executes, every expected global exists, and all three
libraries actually work. That was impossible before.

~~**Still not possible: signing in or rendering a page.** The Firebase modular
SDK loads from `gstatic.com`, which is still blocked, so `__bootApp()` never
runs and the app stops at the login screen's static HTML. **A "verify in a
browser" step for any UI change is therefore still NOT possible from this
sandbox** — say so explicitly rather than skip the caveat.~~ **SUPERSEDED 29
Sept 2026 — see the two paragraphs below; what is still not possible is
listed after them.** Real UI verification needs the human, a phone, or
Claude in Chrome.

**29 Sept 2026 — the premise of that paragraph no longer holds.** Verified: `curl`
fetched all four Firebase SDK files `index.html` imports from `www.gstatic.com` (see
the re-check above), so "gstatic.com, which is still blocked" is SUPERSEDED.
~~**Whether the app now boots (`__bootApp()` runs), signs in, or renders a page from this
sandbox has NOT been tested** — so "still NOT possible" is neither confirmed nor refuted
here; read it as untested until a later dated entry says otherwise.~~ **SUPERSEDED 29 Sept
2026 (later): it has been tested — next paragraph.** The same gstatic
premise is repeated, and now marked, in "Vendored libraries" (reason 3), the Mood Boards
Trash and Dark-mode notes, and the `tests/smoke-browser.js` entry; ~~the many other "the
sandbox cannot sign in" remarks in this file share the untested conclusion and are
left as written.~~ **SUPERSEDED 29 Sept 2026 (later): every present-tense "the sandbox
cannot sign in" clause now carries the tag `[29 Sept: a headless QA session can sign in and
render — see "Sandbox limits"]` right after it (41 tags, inserted by one script and checked:
removing them gives the previous file byte for byte). Five were rewritten by hand instead: this
paragraph, the Mood Boards Trash note, the Dark-mode note, the Master Accounts "Nobody has
opened" bullet and the `tests/smoke-browser.js` entry. The "Nobody has … on a real screen"
sentences they sit in stay TRUE — no human has looked — only the stated reason changed.**

**VERIFIED FROM A SESSION, 29 Sept 2026 (later) — a headless Chrome in a session signed in
to the LIVE app as the QA account and rendered the Board page.** Source: `tests/e2e/board.e2e.js`
run against `https://groovyoperations.netlify.app` (serving `v259`) at checkout `a436e8b`,
through the real login form — read from that run's own files, `docs/board-screens/a436e8b/
report.md` and `report.json` (gitignored, not in the repo) and its stdout. Exit 1, **6 of 7
checks passed**: signed in with the `qa` role; signed in WITHOUT Remember me; writes to `pos`
and `bug_reports` refused with `permission-denied` (the run's own check that `isQa()` is
deployed); the Board's sandbox list is private, QA-flagged and has exactly one member, the uid
pinned in the repo's `isQa()` (compared, not written here); the composer takes the caret.
**0 page errors, 0 console errors.** The 7th check failed on a permission refusal (analysed under
"QA debug access"), not on anything in the browser. The Firebase SDK the login needs is imported
from `www.gstatic.com` (verified: `index.html`), so that host was reached from the session, which
agrees with the table above.
- **What that run does NOT show.** It stopped before its screen matrix: `report.json` has
  `screens: []` and no screenshots were made, and it is the Board's harness, so it drove the
  Board and no other page. **A walk of the other pages was not part of it and is not recorded
  here — "the whole app renders cleanly from a session" is NOT claimed.** Nor does it show what a
  human sees.
- **It needs** `GROOVY_QA_URL`, `GROOVY_QA_EMAIL` and `GROOVY_QA_PASSWORD` in the environment
  (verified: set/not-set on 29 Sept; values never printed or written), a Chrome binary, and a
  Node with a global `WebSocket` (22+) — from the header of `tests/e2e/board.e2e.js`, which also
  says it exits 0 having done nothing when one is missing.
- **Environment prerequisite — reported by that run, not re-run here.** Its first attempt
  (0 of 1, "timed out waiting for the login form", from the session's saved stdout — the
  scratchpad, not the repo) failed because headless Chrome did not trust the session proxy's CA:
  the Chrome stderr saved then (same place) shows SSL handshake failures with `net_error -202`
  (Chrome's `ERR_CERT_AUTHORITY_INVALID` — from Chrome's error list, not from a tool result
  here). It was fixed by adding the proxy's public CA (`/root/.ccr/agent-proxy-ca.crt`) to
  Chrome's NSS store (`~/.pki/nssdb`); TLS verification stayed ON. `/root/.ccr/README.md` says the browser NSS store is "already set up",
  so this is a discrepancy to check first, not to assume: a session that meets
  `ERR_CERT_AUTHORITY_INVALID` in Chrome should look at that store before anything else.

**STILL not possible or unverified from a session (29 Sept 2026):**
- **A human's visual judgement** of any page, and every "Nobody has … on a real screen" note in
  this file — those stay true.
- **Real-phone behaviour:** the on-screen keyboard, install prompts and the installed PWA,
  offline use, Share-menu targets, WebAuthn/fingerprint dialogs. No session has driven a phone.
- **Cloudinary ACCOUNT settings** — plan, upload cap, PDF/ZIP and authenticated delivery,
  `overwrite=0`. The public hosts answer; an account view needs its login.
- **The Netlify deploy LIST** (built, skipped or failed, and for which commit). What is SERVED
  can be read and compared with git (row "Whether a push to `main` actually SHIPPED"); the
  list is a dashboard/API view that was not tried.
- **What the Firebase Console has published, as TEXT.** Behaviour can be probed as the QA
  account (sign-in works; REST lists and creates), which says how the live rules answer those
  requests, not whether the published file equals the repo's.
- **Owner-only pages with real data:** the QA account is refused on Master Accounts (`ma_*`)
  by design and is not on `_MA_USERS`, so a QA session cannot open those pages against live data.
- **Hosts other than those in the re-check table** — Milanote, Pexels, Openverse, Unsplash,
  Pinterest, Spotify, SoundCloud, Google Maps and the licensed Pantone books — were NOT
  re-checked; the remarks elsewhere that call them unreachable are unknown, not verified.
- **Comments in other files still carry the superseded premise** (a `grep -rn` on 29 Sept found
  "cannot reach `*.netlify.app` / Cloudinary / gstatic" or "the sandbox cannot sign in" in
  `BOARD.md`, `BOARD-LOG.md`, `PATTERN_HUB_PLAN.md`, `MASTER_ACCOUNTS_PLAN.md`, `tests/README.md`,
  `tests/harness.js`, `tests/smoke-layout.js`, `tests/ma-attach.test.js`, `tests/ma-server.test.js`,
  `tests/e2e/board.e2e.js` (header), `js/boards.js`, `netlify/lib/ma-server.js` and
  `netlify/functions/image-search.js`) — this change edited only `CLAUDE.md`, `QA_ACCESS.md` and the
  header comment of `tests/smoke-browser.js`. Read those remarks with this section's correction.

**THE FIRESTORE EMULATOR DOES RUN HERE (verified 25 Sept 2026)**, which
this file never said and which changes what "the rules are unverifiable"
means. Java 21 is installed, `firebase-tools` and
`@firebase/rules-unit-testing` install from `registry.npmjs.org`, and the
emulator jar downloads (from `storage.googleapis.com`, reachable). So a
rules FILE can be exercised for real, by the Firestore rules engine itself,
instead of only being read as text. **`tests/rules-emulator.js`** does this
for `wh_sales` (32 checks, every document built by the app's own
`whsBuildSale`); its header has the exact commands. It is not a
`*.test.js` — CI installs nothing, so `tests/run.js` must not pick it up —
and it runs under a `demo-` project id, so it cannot reach
`groovy-gatepass`. **What it cannot tell you is what the Console has
PUBLISHED** — that is still a question only the human can answer.

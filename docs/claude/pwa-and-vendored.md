# Pwa And Vendored (moved verbatim from CLAUDE.md)

## PWA / offline caching

The app is an installable PWA. No build step for the old pages (one deploy-only shrink step, below), no framework in `js/` — just
`manifest.json`, `sw.js`, and a registration snippet in each HTML page.

### Bump `CACHE_VERSION` on every deploy that changes HTML/CSS/JS

`sw.js` serves precached HTML/CSS/JS **cache-first**, so phones keep
serving the old files until the cache version changes. Edit the constant at
the top of `sw.js`:

```js
const CACHE_VERSION = 'v1';   // → 'v2', 'v3', … on each shipped change
```

Bumping it makes the new service worker delete every `groovy-ops-*` cache
from the previous version on `activate`, then re-precache. **Forget this
and your change silently will not reach anyone who already opened the app.**
It costs nothing to bump it unnecessarily, so bump it when unsure.

**Cross-track collision — this has already happened once (Sept 2026).** Both
tracks work from the same `main`, so both can bump to the *same* number for
*different* content. Afnan's vendoring branch and Ammar's PO-notes branch
each shipped a `v33`; whoever's service worker installed first would have
left the other track's files uncached under a version that claimed to be
current. **On merging, if both sides touched `CACHE_VERSION`, bump again
past both** — the merge is new bytes and needs its own version.
`tests/check-cache-version.js` catches it (it compares the merge against the
previous `main` tip and sees changed files with an unchanged version), which
is how this one was caught.

**Third collision, Sept 2026 — the EASY shape, recorded for contrast.**
Afnan's rail/Trash work sat at `v68` while Ammar's Marketing M1 shipped
`v69`. Because the two values DIFFERED, git raised a real conflict in
`sw.js` and the merge could not complete without someone looking at it —
resolved to **`v70`**, past both, since the merge is new bytes. That is the
benign case. The dangerous one is directly below, where both sides pick the
same number and git has nothing to resolve.

**It happened again in Sept 2026, and the second time is worth recording
because of HOW it hid.** Afnan's table-QA fix and Ammar's cutting-registry
work both bumped to **`v61`**. The merge produced **no conflict at all** —
both sides had written the *identical* line, so git had nothing to resolve —
while the two `v61` builds were entirely different bytes. A clean merge is
therefore NOT evidence that the version is safe. **Read `CACHE_VERSION` on
both sides before merging, not just the conflict list**, and bump past both
(v61 + v61 → v62).

**Third time, 16 Sept 2026, and CI caught it before merge:** Marketing M2
bumped to `v69` while Afnan's Store REST-read fix (`61affaa`) landed on
`main` at `v69` too. Merging `main` into the M2 branch was clean again; the
PR's `check-cache-version` run is what failed ("still v69"). Bumped to
`v70` — and within minutes Afnan's Boards rail change landed at `v70`
too, so it went round again to `v71` — which Afnan's Store read-quota fix
had also just taken, so M2 finally merged at **`v72`**. Three collisions in
one PR, all clean merges. M3 then collided once more (Afnan's Store dashboard fix at `v73`) and
merged at **`v74`**. While both tracks ship several times an hour, expect
this on every PR: fetch, merge, bump past both, re-run, merge promptly. **Before opening a PR, and again
before merging it, `git fetch` and compare against the CURRENT
`origin/main`**, not the commit the branch started from.

### Silent version swap (Dec 2026) — no bar, no banner, no button

Open tabs of the main app AND the HRM portal pick up a new Netlify build on their own. The old "A new version of Groovy Ops is available / Refresh now" bar (`_showUpdateBanner`) is gone, and so is any portal bar.

- **Marker:** `/version.json` = `{"build":"<epoch seconds>-<short sha>","min":"<0 | epoch seconds>"}`, written at deploy time by `scripts/write-version.mjs` (first step of the `netlify.toml` build command; gitignored, never committed). `min` comes from `min-version.txt` (0 = never force). `netlify.toml` serves it `no-store`; `sw.js` passes it straight to the network; it sits outside `/hrm/`, so the edge gate does not touch it.
- **Running build:** main app = the first `/version.json` it fetches; portal = `__APP_BUILD__`, embedded by `hrm-portal/vite.config.ts` from the same file ('dev' = watch off).
- **Polling:** every 30 s while visible, on visible, on focus, on page switch. Offline / non-ok / non-JSON / missing = no information, never an update. Compared by INEQUALITY, so a Netlify rollback (older `version.json`) swaps too; after the swap running = served, no loop.
- **Swap:** main app (`js/shared.js` `_gvUpd*`): `registration.update()`, wait for the new worker to be active (else the reload is answered from the old precache), then `location.reload()` at the first safe moment. Portal (`hrm-portal/src/versionWatch.ts`): prefetch `/hrm/index.html`, then reload. Safe = a page switch (`showPage` / `router.beforeEach`, the page is being left anyway), or idle: no field edited since the page loaded (capture-phase `input`/`change`), no `[role=dialog]`/modal, no save loader (`_gvBufCount`). A tab with half-typed data is never reloaded; it swaps on its next navigation. Running build below `min`: same rules, retried every 5 s.
- **Decision logic (pure):** `_gvUpdDecide` (sliced out of `shared.js` between the `gv-upd-pure` markers) tested by `tests/version-swap.test.js`; portal twin `hrm-portal/src/logic/versionCheck.ts` tested by `tests/versionCheck.test.ts`. Keep the two in step.
- **Not covered:** a deploy with no `version.json` (local static server) simply never swaps. Standalone tool pages (`color-backfill.html`, `pantone-importer.html`) do not load `shared.js` and still update on next visit.

**This does not, and cannot, force an already-installed home-screen/
desktop icon to refresh.** Once a PWA is installed, that icon is a
WebAPK-or-equivalent OS-level artifact (Android mints an actual APK;
Windows/Mac create their own shortcut record) — entirely outside any web
page's control. The browser checks periodically and may silently re-mint
it in the background over some unpredictable timeframe. The only
guaranteed-immediate fix for someone stuck on an old icon (e.g. everyone
who installed before the Sept 2026 real-logo swap) is to **uninstall and
reinstall** the app — that forces a fresh manifest fetch and icon capture.
There is no code fix for this; don't imply there is one.

### Adding a new `/js/*.js` file

Three places, or it breaks offline:

1. a `<script src>` tag in `index.html` (existing load order applies)
2. the `PRECACHE_URLS` array in `sw.js`
3. bump `CACHE_VERSION`

### How the worker fills its cache (26 Dec 2026)

`install` reads `/index.html`, takes the exact `?v=` addresses the page loads, and fetches each precached file from that
address with `cache:'no-cache'`, storing it under the plain path. The server is asked about every file (Netlify answers 304
to a matching ETag), so nothing stale can be stored, but only files that changed are downloaded: a first visit no longer
loads everything twice, and an update downloads only the changed files. Before: `cache:'reload'` on the plain addresses.
The `?v=` matters: `/js/hrm.js` and `/js/hrm.js?v=…` are two entries in the browser's HTTP cache. `index.html` unreadable
= plain addresses; one file failing never fails the install. `tests/sw-first-fill.test.js`.

### Deploy-only shrink step (26 Dec 2026)

The repo and a local run are unchanged: no build. On Netlify only, after the portal build, `scripts/minify-site.mjs` takes
comments and spaces out of the main app's `js/*.js` and `css/*.css` in the deploy checkout, using the esbuild
`hrm-portal` installs anyway. Not touched: `assets/vendor`, `hrm/`, `stock/`, `sw.js`, the HTML files.

- **Whitespace only** (no renaming, no syntax rewrite). gzip of own js + css: 2.86 MB -> 2.03 MB. Renaming local names
  would save another 4 % and make stack traces unreadable: left out.
- **Cannot break a deploy:** each result is parsed and its top-level names compared with the original's; anything unsure
  is served as it is, with a `!!! minify-site` line in the deploy log. It writes to a temporary file, then renames.
- **Finding an error line:** reports carry `file:line` of the SERVED file (lines of about 500 characters). The browser's
  developer tools show the original through `/js/<file>.js.map`; or `node scripts/minify-site.mjs --out /tmp/site` in the
  same commit (after `npm ci` in `hrm-portal/`) gives the same served file. Maps are not precached and nobody else
  downloads them.
- Refuses to run in place unless `NETLIFY=true`. To test a minified site: `--out <dir>`, then serve that folder.
- `netlify/lib/ma-server.js` requires `js/ma-core.js`, so the functions bundle the shrunk file: same exports (compared).
- `tests/site-minify.test.js`. `CACHE_VERSION` rules are unchanged: they follow the repo's files.

### How the fetch handler routes

- **Cache-first** — same-origin `/`, `*.html`, `/css/*`, `/js/*`,
  `/assets/*`, `/manifest.json`. Matched with `ignoreSearch: true`, so the
  `?v=…` cache-busting query strings in `index.html` do not need to stay in
  sync with `sw.js`.
- **Network-first** (falls back to cache) — everything else. This used to
  include the jsPDF / SheetJS / JsBarcode CDN scripts, which is exactly why
  PDF and Excel export silently failed offline; they are vendored now and
  precached like any other asset.
- **Never intercepted** — Firebase's data hosts and Cloudinary's API host, matched by
  hostname in `BYPASS_HOSTS` (`firestore.googleapis.com`, `firebaseio.com`,
  `firebaseapp.com`, `googleapis.com` — so every `*.googleapis.com` —
  `google.com`, `gstatic.com`, `api.cloudinary.com`) and passed straight to
  the network. **Do not add a Firebase or `api.cloudinary.com` URL to any
  cache** — stale auth tokens and half-cached writes are the result. Only a
  GET is ever intercepted, with ONE exception handled before that check: a
  POST to `/share-target` (the phone's Share menu, see "Mood Boards — phone
  share") is answered by `handleShare()`, which parks the shared files and
  text in the `groovy-share-inbox` cache — deliberately not named
  `groovy-ops-*`, which the activate handler deletes on every deploy — and
  303s to `/index.html#share=<id>`.
- **Cache-first, images** — a `res.cloudinary.com` delivery URL
  (`isCloudinaryAsset`) is served by `cacheFirstImage()` from
  `groovy-ops-images` (`IMAGE_CACHE`), **deliberately NOT version-scoped**:
  a delivery URL is immutable, so photos survive deploys. Trimmed to 300
  entries, oldest first; an opaque response is never stored. (This bullet
  used to say Cloudinary was never intercepted — stale since the Mood
  Boards "Making it feel instant" round.)
- **Never cached: a private Cloudinary file — a Master Accounts bill,
  receipt or shared PDF** (M1.5b, `4057303`). `isPrivateCloudinary(url)` in
  `sw.js` is true when the URL's path has a segment that is exactly
  `authenticated`, `private` or `ma`; such a `res.cloudinary.com` request is
  not intercepted at all (the fetch listener returns before `respondWith`),
  and `cacheFirstImage()` checks again and plain-`fetch`es one that reaches
  it. **Why:** `IMAGE_CACHE` survives deploys, so the books' files put there
  would stay on the device for good. The `ma` segment is what catches the
  public fallback: every Master Accounts file is named `ma/<64 hex>` by the
  `ma-attach` function, and in that mode the long random address is the
  file's only lock. A private file is normally fetched through a 5-minute
  signed link on `api.cloudinary.com` (`…/<resource type>/download?…`), which
  `BYPASS_HOSTS` already covers — this check is for the `res.cloudinary.com`
  addresses. The match is by path segment, so it applies to ANY
  `res.cloudinary.com` URL carrying such a segment, whoever uploaded it.
  Not covered, and not needing to be: the share link itself
  (`/.netlify/functions/ma-share?t=…`, same-origin, network-first) — a
  navigation is fetched with `redirect:'manual'`, so its 302 comes back as
  an opaque redirect that is not `ok`, and its 404/410/503 pages are not
  `ok` either, so `networkFirst()` stores none of them (read from the code,
  as the security review did; not run in a browser). Download the books is
  a blob and never touches the network.

### Firestore offline persistence

Every `getFirestore(app)` call site (`index.html`, `color-backfill.html`,
`pantone-importer.html`) now uses `initializeFirestore(app, { localCache:
persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })`,
wrapped in a `try/catch` that falls back to plain `getFirestore(app)` if
persistence can't start (private browsing, IndexedDB unavailable). Reads
are served from IndexedDB when offline; writes queue and sync on reconnect.

### Netlify

`netlify.toml` sets `Cache-Control: must-revalidate` on `/sw.js` so a stale
copy can't mask a version bump.

`NODE_VERSION` and `SECRETS_SCAN_SMART_DETECTION_ENABLED` now live in a
global `[build.environment]`, **not `[context.production.environment]`**.
Scoped to production, deploy previews inherited neither, and PR preview
builds failed while `main` deployed fine — most likely secret-scanning
tripping on the public Firebase web API key that `index.html` has to ship
in the clear. Moving them global fixed it. Keep them global, or PR
previews break again.

### Icons

`/assets/icons/icon-{192,512}.png` + `icon-maskable-v3-512.png` are the real
GROOVY wing/"G" mark (Sept 2026 — replaced the black/white "GO" placeholder).
Source: a 1920×1080 RGBA PNG the user supplied, transparent background,
mark itself ~880×484 after cropping to its alpha bounding box. Regenerated
with Pillow (`Image.alpha_composite`, `LANCZOS` resize) rather than by hand:
- `icon-192.png` / `icon-512.png` (`purpose: "any"`) — mark centered on a
  **transparent** canvas at 80% fill (by its longer dimension).
- **27 Sept, later: `icon-maskable-v3-512.png` — the logo on WARM WHITE
  (#FAF7F4), Afnan's pick "B" of three mock-ups** (white-on-gradient,
  gradient-on-white, graphite) after he called the black tile hideous. Same
  69.3% safe-circle fill. The same art at 180px is now the iPhone
  `apple-touch-icon` (`apple-touch-icon-180.png`, opaque — iOS fills
  transparency with black, which is the look he rejected). Precached.
  `manifest.json` `background_color` (the splash) is still black — not
  the icon, and the login is dark by default.
- **27 Sept: `icon-maskable-v2-512.png` replaced `icon-maskable-512.png`** (superseded by v3 above).
  Afnan asked for a transparent Android icon; that is not available to a
  web app (the launcher masks every icon to a shape and Chrome fills a
  non-maskable one onto a WHITE plate), so he chose "the mark fills the
  tile": 69.3% fill, the largest a 1.83:1 mark can take while its bounding
  box's corners stay inside Android's guaranteed 80% safe circle (2px
  margin; half-diagonal 202.3 ≤ 204.8). Built from `icon-512.png` cropped to
  its alpha bbox. A NEW filename, so Chrome's WebAPK update check sees a
  changed icon; an installed icon may still need uninstall/reinstall.
- (was) `icon-maskable-512.png` (`purpose: "maskable"`) — mark centered on an
  **opaque black** canvas (matches `manifest.json`'s `theme_color`/
  `background_color`, both `#000000`) at a conservative **60%** fill, so it
  stays inside Android's ~66%-diameter safe-zone circle after masking.

To regenerate from a new source file: crop to `img.split()[3].getbbox()`
(the alpha channel's bounding box) before scaling — do not skip this, the
source file had ~800px of transparent padding on every side that would
otherwise throw off every fill-ratio calculation above.

## Vendored libraries (Sept 2026)

*(26 Dec 2026)* The Firebase SDK (10.12.2: app, firestore, auth, database) is vendored too: `index.html` imports
`/assets/vendor/firebase-<name>-10.12.2.js`, precached and immutable like the rest, so a kept sign-in no longer waits
for gstatic and opens with no signal. The three service modules import the app file by a relative address: only ONE copy
of the app module may ever load. No CDN fallback on purpose (a fallback would be a second copy). `gstatic.com` stays in
`BYPASS_HOSTS` for `color-backfill.html` and `pantone-importer.html`. Provenance and hashes: `assets/vendor/README.md`.

jsPDF, SheetJS and JsBarcode live in **`/assets/vendor`** and are served from
this origin. They used to load from `cdnjs.cloudflare.com` and
`cdn.jsdelivr.net`, which cost three things:

1. **The PWA was not actually offline-capable.** `sw.js` routes cross-origin
   scripts network-first, so with no signal a gate-pass PDF or a payroll
   Excel export simply failed. They are in `PRECACHE_URLS` now.
2. **A third-party origin could change or vanish** under a business that
   prints gate passes and payroll from these files.
3. ~~**Neither CDN is reachable from this sandbox**, so no session could boot
   the app in a browser to check anything.~~ `tests/smoke-browser.js` can now.
   *(SUPERSEDED 29 Sept 2026: `cdnjs.cloudflare.com` and `cdn.jsdelivr.net`
   both answered from a session, and a headless Chrome in a session has since
   signed in to the live app and rendered the Board page — see "Sandbox limits".
   Reason 3 no longer holds; reasons 1 and 2 stand.)*

- **Fetched from `registry.npmjs.org`, not a CDN mirror**, and every
  tarball's sha512 was checked against the registry's own `dist.integrity`
  before extraction. The exact commands and the verified hashes are in
  `assets/vendor/README.md` — redo it from there, don't improvise.
- **The version is in the filename** (`jspdf-2.5.1.umd.min.js`), so the bytes
  at a URL never change: `netlify.toml` serves `/assets/vendor/*` with
  `immutable`, and they carry no `?v=` query string. **An upgrade is a new
  file plus a changed address (xlsx and jspdf: `_GV_LIBS` in `js/shared.js`;
  the others: `index.html`), never an edit in place.** Add the new
  path to `PRECACHE_URLS`, drop the old one, bump `CACHE_VERSION`.
- Each library ships its licence beside it (`*.LICENSE`) — jsPDF MIT,
  SheetJS Apache-2.0, JsBarcode MIT. `tests/invariants.test.js` fails if one
  is missing, if a vendored file is not referenced by `index.html` or `js/shared.js`, or if any
  HTML file grows a `<script src>` pointing at a CDN again.
- Each tag carries an **`onerror` CDN fallback**. Reaching it means offline
  export is already broken for that visit, so it logs loudly; it exists so a
  bad deploy degrades instead of removing the feature outright. A CDN URL
  inside `onerror` is allowed by the invariant test; a CDN `src` is not.

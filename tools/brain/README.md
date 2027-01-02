# GRVY's Operating Brain

A 3D map of how GRVY Ops is built: every file, function and Firestore collection as a point, grouped into departments, with the calls between them as lines. Open it at `/brain/` after signing in to GRVY Ops (the two owners, and the look-only test login).

## How it stays current and private

```
push to main ──► .github/workflows/brain.yml ──► tools/brain/make.mjs ──► brain-out/brain.html
                                                                              │ gzip, POST (shared secret)
                                                                              ▼
                              netlify/functions/brain-upload.js ──► Firestore  brain_pages  (Admin SDK only)
                                                                              │ GET (owner ID token)
/brain/  (public shell, no data) ──► netlify/functions/brain.js ──────────────┘
```

- The repo is public, so the built page is never committed. It sits in the private Firestore collection `brain_pages`. No rule in `firestore.rules` mentions it, so every browser read is denied; only the two functions (Admin SDK) touch it. No rules change is needed.
- `brain.js` checks the Firebase ID token and serves the page only to the owners (`MA_OWNER_EMAILS` in `netlify/lib/ma-server.js`).
- `brain-upload.js` takes only the shared secret `BRAIN_UPLOAD_TOKEN` and fails closed (503) without it. It re-runs the secrets scan before storing.
- The workflow rebuilds on every push to `main` and once a day. It is not a required check. A failed build or upload turns that run red; it never blocks a merge. The page also shows a "behind the live app" banner when `/version.json` shows a newer commit.

## One-time setup (owner)

1. Pick a long random value for `BRAIN_UPLOAD_TOKEN` (at least 24 characters).
2. Set it as a Netlify environment variable AND as a GitHub Actions repository secret with the same name.
3. Run the `operating-brain` workflow once by hand. Then open `/brain/`.

## Build it on your own machine

```
pip install -r tools/brain/requirements.txt
node tools/brain/make.mjs --repo . --out brain-out
```

Needs Python 3.12 with that install on the PATH (so `graphify` resolves). It reads only files git tracks. If it fails, nothing is written. `node tools/brain/smoke.mjs brain-out/brain.html` opens it in Chrome and checks title, build line, console errors and frame rate.

## What the build does

1. `graphify update` (AST only, no API cost) makes the raw graph.
2. `restructure.py` drops library internals and guessed calls, adds the Firestore collections, and groups files into departments. Files that fit no department fall into a catch-all group and are listed in `drift.json`; add a rule in `restructure.py` when that list grows.
3. `build.py` lays the points out in 3D (fixed seed, so the map looks the same each build) and fills `template.html`.
4. `scan.mjs` (shared with the upload function) stops the build if anything that looks like a key, token, ID number, phone number, home path or outside e-mail address is in the page.

## Checks and limits

- CI smoke runs on macOS and Windows runners, which have no real GPU (measured 9.7 to 26.1 fps in CI, so the CI floor is 5 fps: it only catches a frozen page). A pass there is a floor. Smoothness on a person's own PC still needs one look: open `chrome://gpu` and check hardware acceleration is on. The page shows a hint when it detects software rendering.
- Signing in protects the page from casual access. The content is derived from a public repo, so it holds nothing that is not already public.
- The QA test login is let in (look-only: the function only reads; email and uid must both match the pin used by bridge-core).

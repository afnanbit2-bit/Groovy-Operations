# ui-kit: the GRVY kit (React + shadcn base-nova + Tailwind v4 on the Studio tokens)

Screens so far: **Profile**, **Activity** and **Hub** (phase 0, a chat with made-up messages, flag `HUB_PILOT_USERS` in `js/hub.js` on top of `KIT_PILOT_USERS`) (the owner's Activity Log), both behind the per-user flag in `js/kit-mount.js` (`KIT_PILOT_USERS`, empty = nobody). Everything else is the old app.
Plan: master plan I1 to I4, N3, N4 step 0 (project library, not in this repo).

```bash
cd ui-kit && npm ci && npm run build   # -> ../kit/ : kit-<hash>.js, kit-<hash>.css, manifest.json
npm run typecheck && npm run lint
```

- **Output** goes to `./kit/` at the repo root (git-ignored like `/hrm/`), served at `/kit/`. `sw.js` never caches `/kit/`.
  `netlify.toml` is NOT changed in this PR, so the kit is not built at deploy yet (see "Follow-up" below).
- **One classic script** exposes the global `GRVYKit` (`mount(host, screen, props, onError)`, `unmount(host)`, `screens`, `version`).
  Only `js/kit-mount.js` (in the main app) calls it, and only for users in `KIT_PILOT_USERS` (empty = nobody).
- **CSS isolation.** The old app has global CSS. `scripts/scope-css.mjs` (a PostCSS step) prefixes every selector with `.grvy-kit`,
  flattens Tailwind's `@layer`s (an unlayered old rule beats any layered rule, so the kit wins on scoped specificity instead) and renames
  keyframes. `scripts/check-scope.mjs` fails the build if any selector escapes or a keyframe name clashes with `css/`.
  The full `layer(legacy)` approach is a separate test (plan A4) and is not done here.
- **Tokens** (`src/tokens.css`): Studio light and dark, copied from the design draft, on `.grvy-kit[data-pal=studio][data-theme=...]`.
  Status colours: green `--success*` = cleared, yellow `--warning*` = pending or due, red `--destructive*` = uncleared. Floor is not here yet.
- **Screens.** `src/screens/Profile.tsx` and `Activity.tsx` are views only. `js/profile.js` / `js/activity.js` build the model and keep every
  action and every write (Profile's save, photo upload and sign-out are the same `window.profile*` functions the old buttons call; Activity is
  read-only). The plain logic (filter, sort, per-day counts, form rules) is `src/logic/*.js`, tested by `tests/kit-profile.test.js` and
  `tests/kit-activity.test.js`. A page that is replaced by the old app's `innerHTML` is unmounted by `kit-mount.js` on the next mount (sweep).
- **Popups.** Select, menu, popover and tooltip popups are drawn inside the host (`src/lib/container.tsx`) and kept 64px clear of the old fixed top bar. Dialog and sheet are also portalled into the host and positioned `absolute` (not `fixed`), so they cover only the kit screen, never the old top bar or side menu.
- **Full-height screens (Hub).** `js/hub.js` mounts into `#hub-host`; the `hub-shell` block at the end of `css/main.css` (keyed on `#main-content:has(>#hub-host)`) pins `#main-content` under the top bar and makes the shell exactly window-tall, so only the screen's own message area scrolls. The top bar height is measured by `hubFit()` (`--hub-top`, `--hub-bottom`). The screen sets `data-thread="open"` on its host on a phone thread, which hides the old bottom bar. Pane layout follows the screen's own width (ResizeObserver), not the window's. Test: `node dev/emulator/hub-screen.js`.
- **Pinned dependency.** `@shadcn/react` is pinned to exactly `0.3.1` (no caret). Provenance (checked by the lead): npm shows 0.3.1, MIT, maintainer shadcn, repo github.com/shadcn-ui/ui, docs https://ui.shadcn.com/docs/react/message-scroller.
- **Browser test.** `node dev/emulator/first-screens.js` (emulator, fake data, every outside request blocked; see `dev/emulator/README.md`).
- **Adding a screen:** one file in `src/screens/`, one line in `SCREENS` in `src/entry.tsx`, its own flag. Rules and calculations stay in
  plain `.js` modules the node test runner can run; React files hold only the view.
- **Known gaps (for the pilot):** no Geist font file yet (lib builds inline fonts as base64; system stack until it is a separate hashed
  file); a dialog still needs `container` set to the host (select and menu already do);
  Urdu / right-to-left not tried; not tested on a real phone.
- **Node:** 20.19 or newer (Vite 8). Netlify and CI use `20`, which resolves to the latest 20.x.

## Follow-up: netlify.toml and CI (PR 220 is merged; apply as a separate change, not in this PR)

1. `netlify.toml`, `[build] command`: keep the current line (portal build, then the `minify-site` step) and append the kit build at the
   very end, after the final `rm -rf node_modules`. Against `origin/main` of 26 Dec 2026 (555923c2) the result is exactly:

```toml
command = "node scripts/write-version.mjs && cd hrm-portal && npm ci --no-audit --no-fund && npm run build && (node ../scripts/minify-site.mjs || echo 'minify-site stopped: files served as they are') && rm -rf node_modules && cd ../ui-kit && npm ci --no-audit --no-fund && npm run build && rm -rf node_modules"
```

   Re-read the line on `main` before applying; if it has changed again, append the same ` && cd ../ui-kit && ... && rm -rf node_modules` tail.
   The kit build is outside the `||`, so a failing kit build fails the deploy.

2. `netlify.toml`, add these two header blocks (next to the `/hrm/assets/*` ones). The manifest is revalidated, hashed files are immutable:

```toml
[[headers]]
  for = "/kit/manifest.json"
  [headers.values]
    Cache-Control = "public, max-age=0, must-revalidate"

[[headers]]
  for = "/kit/*"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"
```

3. `.github/workflows/tests.yml`: add a `ui-kit` job (node 20, `cd ui-kit && npm ci && npm run typecheck && npm run lint && npm run build`).
   Until then run those four commands locally.

## Hub accent token
The Hub's accent (rust/orange) lives in ONE place: `--hub-accent` (solid fills), `--hub-accent-soft` (gentle tint, own bubbles) and `--hub-accent-text` (accent text), defined once for light and once for dark in `src/screens/hub/hub.css`, as literals under `.grvy-kit`. Hub files use it only through the `.hub-a-*` classes (or `var(--hub-accent)`); never the kit's `brand` classes. To change the colour, edit those six lines. `tests/kit-hub-today.test.js` enforces this and also that Hub uses no red or destructive colour.

## Hub data (phase 1, emulator only)
Groups run on one store (`src/logic/hub-data.js`, plain JS, tested by `tests/kit-hub-data.test.js`); `Hub.tsx` owns it and keeps Groups mounted (hidden) on the Today tab. The Firebase calls live in `js/hub-data.js` (named database `hub-db`, refuses anything but the local emulator). Without a backend the screen shows the made-up sample conversation through the same store (`screens/hub/demo.ts`). Tests: `tests/hub-data-emulator.js` (two people, real rules), `dev/emulator/hub-live.js` (two browsers). See NOTES.md "Hub phase 1". Phase 2 (NOTES.md "Hub phase 2"): photos are private references (`hubmedia:...`) shown through `resolveMedia` (`screens/hub/Media.tsx`), and the quiet phone-alerts line (`screens/hub/Alerts.tsx`, props `alerts`) is fed by `js/hub-push.js`; both are handed in, the kit holds no Firebase.

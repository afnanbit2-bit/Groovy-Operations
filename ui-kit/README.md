# ui-kit: the GRVY kit (React + shadcn base-nova + Tailwind v4 on the Studio tokens)

Screens so far: **Profile**, **Activity** (the owner's Activity Log), **Users**, **Monitor**, **Order Lookup** the **Store Room** reads (Dashboard, Inventory, Log; `src/screens/StoreRoom.tsx`, logic `src/logic/store.js`, test `tests/kit-store.test.js`), all behind the per-user flag in `js/kit-mount.js` (`KIT_PILOT_USERS`, empty = nobody). Everything else is the old app. Also **Hub** (phase 0, a chat with made-up messages, flag `HUB_PILOT_USERS` in `js/hub.js` on top of `KIT_PILOT_USERS`).
Plan: master plan I1 to I4, N3, N4 step 0 (project library, not in this repo).

```bash
cd ui-kit && npm ci && npm run build   # -> ../kit/ : kit-<hash>.js, kit-<hash>.css, manifest.json
npm run typecheck && npm run lint
```

- **Output** goes to `./kit/` at the repo root (git-ignored like `/hrm/`), served at `/kit/`. `sw.js` never caches `/kit/`.
  `netlify.toml` builds it at deploy (last step of `[build] command`) and sets its headers; CI runs the `ui-kit` job (see "Follow-up" below, now applied).
- **One classic script** exposes the global `GRVYKit` (`mount(host, screen, props, onError)`, `unmount(host)`, `screens`, `version`).
  Only `js/kit-mount.js` (in the main app) calls it, and only for users in `KIT_PILOT_USERS` (every screen) or in `KIT_PILOT_SCREENS` (one screen, or one view as
  `'Courier:analytics'`; only a call site that passes its key to `kitEnabled(key)` reads it, today Courier Performance in js/fulfillment.js and Production Ops). Both empty = nobody.
  LIVE since the 28 Dec 2026 release (Ammar's yes): `KIT_PILOT_SCREENS = {'Courier:analytics': ['afnan','ammar','mustafa','claude']}` (claude = the look-only test login); every other kit screen stays off. Off switch: Firestore `settings/kit_pilot` with `off: true`, or `localStorage grvy_kit_off = '1'` on one device, or empty that list and deploy. Production Ops Overview was the first choice; Afnan took it out of Production Ops (28 Dec 2026).
  **QA look-only login** (`claude@groovy.op`, 28 Dec 2026): `kitEnabled()` and `kitListed()` also say yes when `qaCanLook()` (js/shared.js, branch `claude/qa-look-everywhere`) is true, guarded by `typeof qaCanLook === 'function'`, so it does nothing until that function is on `main`. It sees every kit screen, for itself only; `grvy_kit_off`, `settings/kit_pilot` `off:true` and the fallback still win; kit buttons call today's functions, so saves are refused as today. Tests: `tests/kit-mount.test.js` section 1b.
- **Off-switch without a deploy.** An owner creates the document `settings/kit_pilot` with `off: true` (Firebase Console; the `settings` collection is already
  readable by every signed-in user and writable by owners only, so there is no new rule and no new write path): every kit screen then draws the old screen on its
  next mount (an answer is reused for 20 s). An absent document, or `off` not true = on. If the document cannot be read within 4 s the old screen is drawn. One
  device can be switched off with `localStorage.grvy_kit_off = '1'`. Counters (`mounts`, `fallbacks` = load or render errors, `switchedOff`, `switchUnreadable`, `lastLoadMs`, `lastFallback`) are kept on the
  device in `localStorage.grvy_kit_stats` (read with `kitStats()` in the console) and are never sent anywhere.
- **Early boot (speed).** For people on a pilot list only, a few seconds after sign-in `kitWarm()` (js/kit-mount.js) fetches the two hashed files into the browser cache,
  reads the off-switch and, only if it says "on", adds the stylesheet and script to the page and calls `GRVYKit.warm()` once when the browser is idle: a made-up Analytics tab
  (`src/screens/courier-warm.ts`, typed as `CourierVm`) is drawn into an element that is never attached, then removed, so the browser has already compiled the components the
  real screen uses. The off-switch answer is re-read every 15 s while the page is visible (one small read each), so opening a screen never waits for the network.
  Nothing is mounted by this. If it fails, nothing changes: the screen loads the kit as before. Numbers and what each step bought: project notes `speed-round-2.md`.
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
- **Adding a screen:** see `ui-kit/SCREENS.md` (a new file in `src/screens/<group>/` plus one name in that group's `register.ts`; `entry.tsx` is not edited). Rules and calculations stay in
  plain `.js` modules the node test runner can run; React files hold only the view.
- **Known gaps (for the pilot):** no Geist font file yet (lib builds inline fonts as base64; system stack until it is a separate hashed
  file); no dialog or popover part exists yet: when one is added its Portal must take `container={useKitContainer()}` like select and menu (tests/kit-popups.test.js fails otherwise);
  Urdu / right-to-left not tried; not tested on a real phone.
- **Node:** 20.19 or newer (Vite 8). Netlify and CI use `20`, which resolves to the latest 20.x.

## Follow-up: netlify.toml and CI (applied in the kit release PR)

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
- **Speed on a slow phone (pilot rehearsal, 27 Dec 2026, measured on the Production Ops Overview that has since left Production Ops; the 28 Dec re-run on Courier Analytics is in project notes `speed-round-4-courier.md`; 360px touch, CPU 4x, Fast 3G or Slow 4G).** The single kit script is 610 KB (177 KB
  brotli). The off-switch read and the manifest are asked together; the script and stylesheet are added only after the switch says "on". For people on a pilot list,
  `kitWarm()` fetches the two hashed files at low priority a few seconds after sign-in, so the first open finds them in the browser cache (both lists empty = no timer).
  Measured (round 1): today's screen 1.47 s (Fast 3G) and 0.66 s (Slow 4G); kit with files cached 1.65 s and 0.96 s; kit with nothing cached 4.2 s and 2.9 s.
  Round 2 (early boot + dry run, see "Early boot" above; interleaved n = 7 medians): a repeat visit about 10 s after load is 0.04 s (Fast 3G) and 0.05 s (Slow 4G) slower
  than today's screen (was 0.14 s and 0.21 s); opened within seconds of load 0.18 s / 0.19 s; nothing cached 4.1 s and 2.9 s (unchanged). The per-screen split, a deferred
  below-the-fold render and scoping Tailwind's `@property` rules were measured and bought nothing; the kit's own JavaScript is about 40 ms of the open at 4x CPU.

## Hub accent token
The Hub's accent (rust/orange) lives in ONE place: `--hub-accent` (solid fills), `--hub-accent-soft` (gentle tint, own bubbles) and `--hub-accent-text` (accent text), defined once for light and once for dark in `src/hubui/hub.css`, as literals under `.grvy-kit`. Hub files use it only through the `.hub-a-*` classes (or `var(--hub-accent)`); never the kit's `brand` classes. To change the colour, edit those six lines. `tests/kit-hub-today.test.js` enforces this and also that Hub uses no red or destructive colour.

## Hub data (phase 1, emulator only)
Groups run on one store (`src/logic/hub-data.js`, plain JS, tested by `tests/kit-hub-data.test.js`); `Hub.tsx` owns it and keeps Groups mounted (hidden) on the Today tab. The Firebase calls live in `js/hub-data.js` (named database `hub-db`, refuses anything but the local emulator). Without a backend the screen shows the made-up sample conversation through the same store (`screens/hub/demo.ts`). Tests: `tests/hub-data-emulator.js` (two people, real rules), `dev/emulator/hub-live.js` (two browsers). See NOTES.md "Hub phase 1". Phase 2 (NOTES.md "Hub phase 2"): photos are private references (`hubmedia:...`) shown through `resolveMedia` (`screens/hub/Media.tsx`), and the quiet phone-alerts line (`screens/hub/Alerts.tsx`, props `alerts`) is fed by `js/hub-push.js`; both are handed in, the kit holds no Firebase.

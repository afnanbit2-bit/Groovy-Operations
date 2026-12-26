# ui-kit: the GRVY kit (React + shadcn base-nova + Tailwind v4 on the Studio tokens)

Foundations only (PR 1 of 2): no real screen, nothing user-visible, flag off for everyone.
Plan: master plan I1 to I4, N3, N4 step 0 (project library, not in this repo).

```bash
cd ui-kit && npm ci && npm run build   # -> ../kit/ : kit-<hash>.js, kit-<hash>.css, manifest.json
npm run typecheck && npm run lint
```

- **Output** goes to `./kit/` at the repo root (git-ignored like `/hrm/`), served at `/kit/`. `netlify.toml` builds it before the HRM
  portal; a failing kit build fails the deploy. `sw.js` never caches `/kit/`.
- **One classic script** exposes the global `GRVYKit` (`mount(host, screen, props, onError)`, `unmount(host)`, `screens`, `version`).
  Only `js/kit-mount.js` (in the main app) calls it, and only for users in `KIT_PILOT_USERS` (empty = nobody).
- **CSS isolation.** The old app has global CSS. `scripts/scope-css.mjs` (a PostCSS step) prefixes every selector with `.grvy-kit`,
  flattens Tailwind's `@layer`s (an unlayered old rule beats any layered rule, so the kit wins on scoped specificity instead) and renames
  keyframes. `scripts/check-scope.mjs` fails the build if any selector escapes or a keyframe name clashes with `css/`.
  The full `layer(legacy)` approach is a separate test (plan A4) and is not done here.
- **Tokens** (`src/tokens.css`): Studio light and dark, copied from the design draft, on `.grvy-kit[data-pal=studio][data-theme=...]`.
  Status colours: green `--success*` = cleared, yellow `--warning*` = pending or due, red `--destructive*` = uncleared. Floor is not here yet.
- **Adding a screen:** one file in `src/screens/`, one line in `SCREENS` in `src/entry.tsx`, its own flag. Rules and calculations stay in
  plain `.js` modules the node test runner can run; React files hold only the view.
- **Known gaps (for the pilot):** no Geist font file yet (lib builds inline fonts as base64; system stack until it is a separate hashed
  file); Base UI popups (dialog, select) portal to `<body>`, outside `.grvy-kit`, so they need `container` set to the host before first use;
  Urdu / right-to-left not tried; not tested on a real phone.
- **Node:** 20.19 or newer (Vite 8). Netlify and CI use `20`, which resolves to the latest 20.x.

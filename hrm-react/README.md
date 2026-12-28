# hrm-react: the HR portal rebuilt in React (foundation)

> **Status (28 Dec 2026): all 37 portal views are rebuilt here, but the look still waits for Ammar's approval of the mockup sets, and nothing goes live before the January payroll gates.** This app is not deployed, has no deploy wiring, runs only on made-up fixtures and never talks to live Firebase. It reads and writes through the live portal's own Pinia stores (imported from `hrm-portal/`, never copied). Upstream branches that change the money screens are listed in `/mnt/project-files/hrm-react/BUILD-STATUS.md`. HRM code: Afnan to review. Org chart set-up is wired to the hierarchy store (PR 250). A dev-only test-copy switch (`HRM_REACT_TESTCOPY=1`, localhost, `vite` serve only, build refuses it) runs this app against the emulators with the real rules.


Sibling of `hrm-portal/` (live Vue portal, **not modified**) and `ui-kit/` (React kit, **not modified**). This folder is the base the screens will move onto,
one at a time: shell, bridge, routes, one working demo screen (Holidays, read-only). Nothing is deployed from here; no deploy wiring exists.

```bash
cd hrm-react
npm ci
npm run dev          # http://localhost:5173/  (owner view; ?devrole=owner|manager|worker|qa switches the simulated role)
npm run typecheck    # tsc --noEmit
npm test             # vitest: bridge (re-render, unmount, no leaks, StrictMode), routes cover all 37 portal views
npm run build        # typecheck + vite build -> dist/ (git-ignored)
```
Node 20.19+ (Vite 8, same as ui-kit). Layout: `src/bridge` (the hooks), `src/shell` (sidebar, top bar), `src/screens`, `src/routes.ts`, `tests/`.

## Reuse, no copies
- `@hrm/*` is `../hrm-portal/src/*` (logic, auth, data adapters, config, stores, `nav.ts`). `@kit/*` is `../ui-kit/src/*` (components, tokens). `~/*` is this app's `src`.
- **The `'@'` alias.** Both code bases write `'@/...'` for their own `src`. In Vite a small plugin (`vite.config.ts`, `atAlias`) resolves `@/x` against the root of the
  *importing* file, so neither tree changes. `tsc` cannot do that per file, so `tsconfig.json` lists both roots as fallbacks for `@/*` (portal first, then kit);
  a name that exists in both trees would resolve to the portal's in the typechecker (none does today: the typecheck and build agree).
- Packages the portal/kit files import are resolved from this app's `node_modules` (`resolve.dedupe`), so there is one Vue reactivity instance, one React.
- Styles: `src/index.css` imports `ui-kit/src/index.css` as is (Tailwind v4 + Studio tokens). The app root is `.grvy-kit[data-pal=studio][data-theme]`; the theme comes from
  the portal's own theme store (same `groovy-theme` key). Green = cleared, yellow = pending, red = uncleared are the kit's `success` / `warning` / `destructive` tokens.

## The bridge (`src/bridge/index.ts`)
`useSyncExternalStore` + `@vue/reactivity` `watch` (callback runs synchronously inside the mutation; the snapshot is a version counter, so nested changes re-render too).
- `useVue(refOrComputedOrGetter, {deep?})` reads any Vue source. `useStore(useXStore)` gives the store (call actions directly). `useStoreState(useXStore, s => s.field)` reads one thing reactively.
- The watcher stops on unmount. Tested: ref, computed, deep/shallow, Pinia store + actions, unmount stops the getter and leaves no subscriber on the ref, 100 mount/unmount cycles under StrictMode leave none.
- `main.tsx` calls `setActivePinia(createPinia())` first, so portal stores work outside Vue components.

## Router: react-router
Needed for nested layout routes (the shell is a layout route with an `<Outlet/>`), path params (`/public-profile/:pid`) and `<NavLink>`; same paths as `hrm-portal/src/router.ts` so
links mean the same in both apps. Routes are generated from the portal's `NAV_ITEMS` plus three link-only views; every route is a "Not rebuilt yet" card except `/holidays`.
`tests/routes.test.ts` fails if a `.vue` file appears in `hrm-portal/src/views` that has no entry in `src/routes.ts`. The portal's role guard is copied in behaviour (`itemAllowed`, so a typed owner-only URL goes home).

## Safety: dev simulation only
`main.tsx` starts a session only when the portal's own `devSimulationAllowed()` is true (Vite dev server, or hostname localhost/127.0.0.1/[::1]) and then only the **simulated** session
(`initSession()` with `hrm-portal-devrole` set): fixtures, made-up people, the in-memory fake adapter. The real Firebase branch of `initSession` is never reached, so no Firebase call can be made;
on any other host a notice is shown. Verified in a browser: no request left localhost.
**Gap:** `data/provider.ts` imports `devFixtures` statically, so (as in `hrm-portal`) the made-up fixtures are *not* tree-shaken from the production bundle (made-up names only, no real data).
Fixing it means changing hrm-portal's provider, which this task may not do.

## Test copy (dev only): real sign-in against the local emulators
`HRM_REACT_TESTCOPY=1 VITE_*_WRITE=on ... npx vite --port 5174` (see `tools/testcopy-plugin.ts`) points the three portal Firebase entry points at the test copy's emulators (Auth 9099, Firestore 8080, RTDB 9000, project `demo-groovy-ops`) IN MEMORY, proxies `/.netlify/functions` to 127.0.0.1:8888 and shows a real sign-in (`username` + test password, `<username>@groovy.op`). Locks: the plugin exists only for `vite` serve with that variable (`vite build` with it THROWS and a normal build has `__TESTCOPY__` false); every rewritten file throws unless the host is localhost/127.0.0.1/[::1]; `main.tsx` shows the "not wired" notice on any other host; the config names only the demo project. Start the test copy from a worktree of `claude/project-thread-u3oyus` (`node tools/testcopy/start.mjs`), then `TC_PASSWORD=<printed> node e2e/testcopy.cjs` (every page, 3 roles, 360 + 1280), `e2e/testcopy-vue.cjs` (Vue portal text for comparison), `e2e/testcopy-orgsetup.cjs` (org chart save under the real rules).

## Dependencies
Same pins as ui-kit where they overlap (react, base-ui, tailwind, shadcn, vite, typescript, plugin-react ...). Same pins as hrm-portal for `vue`, `pinia`, `firebase`, `date-holidays`, `d3-hierarchy`, `@types/d3-hierarchy`, `jsdom`.
New: `@vue/reactivity` 3.5.47 (the bridge; equals vue's), `react-router` (above), `vitest` ^5.1.2 (the portal's 3.2.7 does not support Vite 8, which the kit uses; the portal itself still runs 3.2.7).
`firebase`, `date-holidays`, `d3-hierarchy` are installed only because hrm-portal's stores/auth import them.

## Not done
Production sign-in/gate, deploy wiring, every screen except Holidays, Urdu/RTL, a real phone test.

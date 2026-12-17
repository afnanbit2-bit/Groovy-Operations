# GRVY HRM portal (`hrm-portal/`)

Vue 3 + Vite + TypeScript + Pinia + vue-router, Tailwind **3**, frappe-ui **1.3.0** (visual components only).
Served at `/hrm/` on the same Netlify site as the main app. The main app has no build step and is not touched by
this folder. Plan: `hrm/vue-portal-plan.md` (project files). Phase 0 (this) is the shell only: nothing from HRM has
been ported, nothing reads employees or payslips.

## Run

Needs Node 20+ (Vitest and jsdom). Netlify builds the site on Node 20 (`NODE_VERSION = "20"`), see "Deploy" below.

```bash
cd hrm-portal
npm ci
npm run dev            # http://localhost:5173/hrm/?devrole=owner
npm test               # Vitest: shell, role nav filter, theme toggle, role resolution, USER_DEFS parity
npm run typecheck      # vue-tsc
npm run build          # typecheck + vite build, output goes to ../hrm/ (gitignored)
node scripts/serve.mjs # serves the REPO ROOT: / is the main app, /hrm/ is the built portal, with Netlify's /hrm/* fallback
```

`node ../tests/run.js hrm-portal-wiring` (repo root) checks the parts that live OUTSIDE this folder: the `sw.js`
guard, the `netlify.toml` redirect/header order, and that the Firebase config matches `index.html`.

## Role simulation (localhost only)

On `localhost`, `127.0.0.1` or the Vite dev server, add `?devrole=owner|manager|worker` to start a **simulated**
session with no Firebase account. The profile menu then shows "Simulate role" to switch live. It is refused on any
other host (`devSimulationAllowed`, covered by a test), reads no data, and the Firestore rules are still the only
real fence. Without `?devrole` the portal uses the real Firebase session; with none it redirects to `/` to sign in.

## Auth bridge

- `src/auth/firebase.ts`: Firebase modular SDK **10.12.2** (same as `index.html`), same project config. **Auth only.**
  Firestore is not initialised in Phase 0; when it is, use `initializeFirestore` with `persistentLocalCache` +
  `persistentMultipleTabManager` exactly as `index.html` does.
- Sign-in sharing: same origin, `getAuth()` restores whichever persistence holds the user. Enter the portal by a
  **same-tab** link, never `target=_blank` (a "Remember me" off sign-in lives in sessionStorage, which a new tab
  does not share). Not yet tested with a real account.
- `useSession()` (`src/auth/session.ts`): `status`, `role` (owner | manager | worker), `rawRole`, `empId`, `name`,
  `isQa`, `source`. Role comes from the ID-token claims (`role`, `empId`, auth plan A1) and falls back to the
  USER_DEFS lookup by email. Unknown account = worker. `qa` (the harness) is owner-styled, as in the main app.
- `src/auth/userDefs.ts` is **generated** from `js/auth.js` (`npm run gen:userdefs`); `tests/userdefs.parity.test.ts`
  fails if they differ. Role is used to show or hide navigation only.

## Layout

```
index.html            stamps data-theme from localStorage 'groovy-theme' before paint (same key as the main app)
src/styles/tokens.css the mock's design tokens, copied verbatim (dark + light). No new colours.
src/styles/shell.css  rail 50px, sidebar 240px, header, menus (from the mock's kit.css)
src/nav.ts            workspaces + nav items per role (from the mock; workers get the WORKER_OK whitelist)
src/components/       Shell, ProfileChip (menu: Back to GRVY Ops, theme, sign out), ExitFade, Icon
src/views/            Home (the one placeholder screen), Stub (every other nav entry: "Not built yet")
scripts/              gen-userdefs.mjs, serve.mjs
```

Back to GRVY Ops (profile menu and workspace switcher) fades the page to white (`#exitfade`, 0.55 s, instant with
reduced motion) and then navigates to `/` in the same tab.

## Adding a screen (later phases)

1. Mock first, Ammar approves. 2. Add a real route in `src/router.ts` (before the `/:id` stub) and keep its entry
in `src/nav.ts`. 3. frappe-ui: import the component, and add its folder to the `content` list in
`tailwind.config.js` (Tailwind 3 does not read a preset's content). 4. Reads for a worker view must be scoped to
their own documents (plan section 24): a rejected broad query fails outright.

## Deploy

`netlify.toml`: `command = "cd hrm-portal && npm ci && npm run build && rm -rf node_modules"`, `publish = "."`.
The build writes `../hrm/` (`/hrm/` is in `.gitignore`); `node_modules` is removed afterwards so the install is not
published. A `/hrm/*` rewrite to `/hrm/index.html` sits above the main app's `/*` catch-all. `/hrm/index.html` is
`must-revalidate`; `/hrm/assets/*` (hashed) is `immutable`. `sw.js` ignores `/hrm/` completely and does not precache
the portal. Node: the site builds on Node 20 (`NODE_VERSION = "20"` in `netlify.toml`, its own commit so it can be reverted
alone). It also sets the runtime of the Netlify functions; the functions were load-tested and bundled under Node 20
(`tests/netlify-node20.test.js`). frappe-ui declares `>=20.19`; Netlify resolves "20" to the newest 20.x.

**Revert:** revert the PR, or remove the `command` line from `[build]` and the `/hrm` redirect and headers in
`netlify.toml`. The main app does not depend on any of it.

## Third-party code

No GPL code is copied in Phase 0. The look follows the mock (recreated by hand from Frappe's MIT tokens). If a file
is ever taken from frappe/hrms (GPL-3.0), list it in `THIRD_PARTY_GPL.md` (file, source path, commit, change).

# ui-kit/SCREENS.md: how to add a screen (for a group thread)

Read this first. The shell (registry, flag, tokens, shared components, build, tests helpers, `sw.js`, `index.html`) belongs to the **shell thread**
(`claude/kit-foundations-k7q2`). Your group adds screens by creating **new files only**. Nothing you add edits a file another group edits.

## The registry (3 lines)
1. `ui-kit/src/entry.tsx` collects `import.meta.glob('./screens/*/register.ts')` at build time. It names no screen and is never edited to add one.
2. Each group owns one `ui-kit/src/screens/<group>/register.ts` that default-exports `{ screens: { Name: Component }, warm?: {...} }` (type `KitGroup`).
3. The old page calls `kitMount(host, 'Name', props, fallback)` (js/kit-mount.js); `Name` must be registered once across all groups (a duplicate fails the first load and `tests/kit-registry.test.js`).

The kit is ONE classic script, loaded on demand by `js/kit-mount.js`; registering a screen adds only that screen's code to it. Existing screens are registered
by group (`core`, `store`, `fabric`, `prodops`, `courier`, `support`); their files still sit in `src/screens/` (tests and docs name those paths): do not move them.

## Add a screen in 6 steps (new files only, except the one hook in step 5)
1. **Group folder.** Use your group's folder `ui-kit/src/screens/<group>/` (create it with a `register.ts` if your group has none; pick a name no one else uses). An **empty** group is allowed: `const group: KitGroup = { screens: {} }` can land before your first screen (the registry test and `check-registry.mjs` accept it); it must still export `{ screens }` and default-export `group`.
2. **View.** `ui-kit/src/screens/<group>/<Screen>.tsx`: view only, props `{ vm, actions }`. No Firestore, no `fetch`, no rules inside React.
3. **Logic.** Rules, sums, filters, form checks in plain `ui-kit/src/logic/<screen>.js` (no imports from React) so node can test them.
4. **Register.** Add `import <Screen> from '@/screens/<group>/<Screen>'` and the name inside `screens: { ... }` in YOUR `register.ts`. One name, one group.
5. **Hook in the old page (the only edit to an existing file).** In the old page's own `js/<domain>.js`: build the model (`vm`) and the actions, then
   `kitMount(host, '<Screen>', { vm, actions }, drawOld, '<FlagKey>')`; guard with `kitEnabled('<FlagKey>')`; call `kitUnmount(host)` from every path that leaves
   the screen; the old screen stays as the fallback. **One flag key per screen** (`'<Screen>'` or `'<Screen>:<view>'`). Three prefixes are not screen names: `'Courier:<tab>'` (js/fulfillment.js), `'Bridge:<screen>'` (js/bridge.js) and `'Roles:<part>'` (js/roles-page.js, js/roles-join-leave.js and the HR portal). Edit only a `js/` file your group owns;
   if two groups need the same file, ask the shell thread first.
6. **Tests.** `tests/kit-<screen>.test.js` (node: logic, model, source guards), `dev/emulator/<screen>-screen.js` (browser run, see below), screenshots
   and results under `/mnt/project-files/notes/<screen>-*`. Then run the registry test and the build (see "Test rules").

Flags: `KIT_PILOT_USERS` / `KIT_PILOT_SCREENS` in `js/kit-mount.js` are **owner-controlled** and shipped empty (= off for everyone). Groups never edit them and never add a
per-group list: your screen is gated by the key you pass in step 5 and nothing else. The owner lists names when they decide to roll out. Off-switch without a deploy:
`settings/kit_pilot {off:true}`. Do not change who sees what.

## Naming and prefixes
- Classic-script globals in `js/*.js` share ONE scope: prefix every top-level name per module (`_<mod>Kit...`); never name a `window.X =` handler after a top-level function.
- Kit files are `.ts` / `.tsx`; component names are PascalCase and equal the registered name. Plain logic is `.js` under `ui-kit/src/logic/`.
- Tests: `tests/kit-<screen>.test.js`. Emulator script: `dev/emulator/<screen>-screen.js`. Notes/screenshots/results: `/mnt/project-files/notes/<screen>-*`.
- A new `/js/*.js` file is NOT needed (and not allowed for a group): the model code goes into the existing page file you own. That is why a group never touches `index.html` or `sw.js`.

## SHARED files: group threads must NOT edit these
Ask the shell thread (message it with the file, the exact change and why; it makes the change on the shell branch, groups then merge that branch in).
- Registry and build: `ui-kit/src/entry.tsx`, `ui-kit/src/screens/registry-types.ts`, `ui-kit/package.json`, `ui-kit/package-lock.json`, `ui-kit/vite.config.ts`, `ui-kit/tsconfig*.json`, `ui-kit/components.json`, `ui-kit/scripts/**`, `ui-kit/SCREENS.md`, `ui-kit/README.md`.
- Look: `ui-kit/src/tokens.css`, `ui-kit/src/index.css`, `ui-kit/src/components/**` (incl. `ui/*`, `StatusChip`, `RateChip`, `ToggleButton`), `ui-kit/src/lib/**`.
- Existing screens and their logic: `ui-kit/src/screens/*.tsx` (not in a group folder), `ui-kit/src/logic/*` that is not yours, other groups' folders.
- Wiring: `js/kit-mount.js`, `js/shared.js`, `css/main.css`, `js/store-accounts.js`, `index.html`, `sw.js`, `netlify.toml`, `.github/**`, `manifest.json`.
- Test and emulator helpers: `tests/harness.js`, `tests/run.js`, `tests/ph-dom.js`, `tests/kit-registry.test.js`, `tests/kit-mount.test.js`, `tests/kit-popups.test.js`, `dev/emulator/{kit-lib,isolation,isolation-proof,rules-proof,seed,serve,start}.js`, `dev/emulator/README.md`, `firebase.json`.
- Rules and data: `firestore.rules` (own publish protocol), `database.rules.json`, `*.indexes.json`.
- Shared notes: `NOTES.md`, `CLAUDE.md`, `docs/claude/**`: write your handover into `ui-kit/notes/<group>.md` (a new file) and the PR description; the shell thread merges it into `NOTES.md` and docs.
A kit component or token you need that does not exist: use stock shadcn parts first, then ask for the shared one. Do not fork a copy into your folder.

## Studio rules
- Tokens only (`var(--...)` / the Tailwind names mapped to them). No raw hex, no new shadows or radii. Light and dark both.
- A chosen state (selected tab, filter, segmented choice) uses the shared `ToggleButton` (`@/components/ui/toggle-button`).
- Stock shadcn parts first (`src/components/ui/*`); popups (select, menu) draw inside the host (`useKitContainer()`), never `container={null}`.
- Status colours (plan N3): **green = cleared, yellow = pending / due, red = uncleared** (`--success*`, `--warning*`, `--destructive*`). Never use them for anything else.
- Contrast at least 4.5:1 for text, in light and dark. Touch targets 44px on phones. Bottom spacing so the last row clears the floating Report Bug button.
- Every number, name and rule keeps today's behaviour: the new view reads the same model the old page used.

## Isolation rules (every browser run)
- Emulator only: `node dev/emulator/start.js` (own ports: `EMU_FS_PORT`, `EMU_AUTH_PORT`; stop only what you started, by pid), made-up data marked `fake: true`.
- The emulator runs the real `firestore.rules`. Run `node dev/emulator/rules-proof.js` (PASS = enforced) before trusting a result.
- Every outside request is blocked and counted (`dev/emulator/isolation.js`): a run must report **0 live requests**. Run `node dev/emulator/isolation-proof.js` (PASS) and
  `--inject-live` (must FAIL) once per session. Never point a script at a real project, key, host or the live site.

## Test rules
- Run ONE suite at a time: `node tests/run.js kit-<screen>` (never the whole `tests/` folder in one go from a group thread). Before pushing also run `node tests/run.js kit-registry` and `node tests/run.js kit-`.
- Build: `cd ui-kit && npm ci && npm run typecheck && npm run lint && npm run build` (the build also runs `scripts/check-registry.mjs`: the built script must expose exactly the registered screens).
- Browser: your own `dev/emulator/<screen>-screen.js` through `kit-lib.js`; the first-screens suite runs ALONE (it wipes and reseeds the emulator).

## sw.js and the cache version
Only the integrator (shell thread) bumps `CACHE_VERSION` in `sw.js`, last, after fetching `origin/main` and reading it on both sides. Group threads never touch `sw.js` or
`index.html`. This holds without effort because a screen needs no new `<script>` tag or precache entry: the kit is one script served from `/kit/` (never cached by `sw.js`),
and the only existing-file edits a group makes are hooks inside `js/<domain>.js`; the integrator bumps once for all of them.

## Commits
End every commit message with the trailers the session reminder gives, today:
```
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: <your session url>
```
Never create a pull request unless asked. Never force-push. Never merge. Push only to your own group branch.

## How the groups' work is merged
1. Each group thread branches from the head of `claude/kit-foundations-k7q2` (the shell branch) and pushes only to its own branch (`claude/kit-<group>-...`).
2. Because every group adds files in its own folder (`screens/<group>/`, `logic/<screen>.js`, `tests/kit-<screen>.test.js`, `dev/emulator/<screen>-screen.js`, `ui-kit/notes/<group>.md`)
   and edits only `js/` files it owns, the branches touch **disjoint files**: nobody rebases, and merging them in any order has no conflicts.
3. The shell thread integrates: merges the group branches into the shell branch one by one, runs the registry test, the full kit suites and the build, fetches `origin/main`,
   bumps `sw.js` `CACHE_VERSION` last, and pushes. A group that needs a shared change asks (see above); the shell thread pushes it and the group merges the shell branch in.
4. A conflict in a SHARED file in a group branch means the group edited a file it must not: revert that edit and ask.

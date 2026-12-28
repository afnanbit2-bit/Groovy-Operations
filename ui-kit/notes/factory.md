# Factory group handover notes

## Goal
- Factory screens (QC, prodops work, store work, fabric work, PO entry, gate pass) in the UI kit, one screen at a time, each behind its own flag.

## Decisions
- Group folder is `ui-kit/src/screens/factory/` with an empty `register.ts` (`{ screens: {} }`) until a screen is built.
- No shared file is edited (see SCREENS.md list); notes live here, not in NOTES.md.

## Files touched
- `ui-kit/src/screens/factory/register.ts` (new, empty registry)
- `ui-kit/notes/factory.md` (new, this file)
- Earlier on this branch: `ui-kit/src/logic/{qc,qc-pack,prodops-work,store-work,fabric-work,po-entry,gatepass}.js`, `tests/kit-*.test.js`

## Gotchas
- Registered names must be unique across all groups (`tests/kit-registry.test.js`).
- Do not edit `KIT_PILOT_USERS` / `KIT_PILOT_SCREENS`, `sw.js`, `index.html`.

## Done
- Merged shell branch `claude/kit-foundations-k7q2` (e978cc59); group folder and notes created.

## Next
- Build screens as view-only React over the existing logic modules; register each name here; add `tests/kit-<screen>.test.js` and `dev/emulator/<screen>-screen.js`.

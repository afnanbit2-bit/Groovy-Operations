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
- B-Stock tab "Unassigned" looks dead because it is already the active tab and the click re-renders identical HTML (`js/production.js` ~791, 818-828, 962). In the new screen make the active tab clearly active and reset the tab when B-stock opens.
- `stock_transfers.status` is only ever `booked` (`js/production.js` ~408); the notification comment at ~430 is never wired. The new Packing screen must not show a "received" state.
- Fulfilment daily report dispatched/returns are hand typed and joined to nothing (`js/fulfillment.js` ~12-20): label them "hand typed" if ever drawn.
- Embellishment job and PO stage are separate truths; not in this group (printing thread).
- My Work stitching fix is in draft PR 262; do not redo.
- Tests: `kit-registry` "factory: lists at least one screen" fails for an empty group until the first screen lands (asked kit thread).

## Done
- Merged shell branch `claude/kit-foundations-k7q2` (e978cc59); group folder and notes created.

## Next
- Build screens as view-only React over the existing logic modules; register each name here; add `tests/kit-<screen>.test.js` and `dev/emulator/<screen>-screen.js`.

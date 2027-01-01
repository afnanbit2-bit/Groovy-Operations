# PO Registry in the new look (kit screen `PORegistry`), Part A

Part A of the approved design: the new look with today's behaviour. Nothing is added that today's registry does not have (no "All POs, stuck first" list, no Decline button, no trims chip: those are later proposals).
Flag key `PORegistry` (`kitEnabled('PORegistry')`), off for everyone; `KIT_PILOT_*` lists are not touched. Kit off, slow or failed: today's registry is drawn as now (and stays for the rest of the visit).

## Where things are
- Model and actions: `js/por-screens.js`, section "the new look" (`_prgKit...`). Today's state (`_prs`, `_porState`) and every action (`_PRS_DO`) stay; the screen only draws what they say. Hooks: `prsHTML`, `prsAfter`, `prsDraw`, `_prsDay`, the click and input listeners.
- Plain rules: `ui-kit/src/logic/po-registry.js` (headline, groups, strip, place, filters, pages, walk). Tested against today's `prsGroups`, `prsTabs`, `prsWalk`, `prsSpans` on the same data: `tests/kit-po-registry.test.js`.
- View: `ui-kit/src/screens/po/PORegistry.tsx` (registered in `screens/po/register.ts`). Browser run: `dev/emulator/po-registry-screen.js`.
- Small refactors in `js/po-registry.js` so both looks read one source: `_porBadgeList`, `_porNotes`, `_porImgChain`. `css/workbench.css`: one rule, `.prs-more-old` (see "More").

## Every function of today's registry
| Function | Kit |
|---|---|
| Menu button (opens the app menu; only when the registry is the page) | drawn |
| "PO Registry" title | drawn |
| Packing account: "not on your account" message | drawn |
| Loading the POs; the read failed (error card, Try again) | drawn |
| Date button and box: Made / Cut / Last moved, four ready spans, From, To, "Show N POs" | drawn |
| Range line (made, cut, came to QC counts; "N stuck outside these dates"; Show all dates) | drawn |
| Scan or type box (live matches, "Not on the screens" old ones, "N more"; Enter opens; the barcode scanner and the "/" key work on any screen, global listeners untouched) | drawn (same id `prs-q`) |
| Waiting words banner: Send now; "not saved": Look and say again, Forget mine | drawn |
| First screen: headline "N POs are stuck" / "No POs are stuck", sub line, "Go through them one by one" / "Start with the 10 worst" | drawn |
| "No POs yet" and the New PO button | drawn |
| Up to three groups (question, whom to ask, POs and pieces, up to 7 tiles, "+N more here / not stuck") | drawn |
| Strip of places: count, "N stuck / N waiting / None stuck / None reported / None in these dates", urgent count, Unknown only when something is there | drawn |
| Footer: notes (gate passes or marks not read), Read at, Refresh (Reading...), Excel (N), Old POs | drawn |
| One place: All places, title, "N POs, M pieces. Ask X: ...", "Go through these N" / "Start with the 10 longest" | drawn |
| Place with up to 24 POs: stuck / not stuck sections (Draft: waiting 7 days or more / new), tiles with picture, number, age, name, pieces, Urgent | drawn |
| Place with over 24: filters with counts, rows, previous/next page, "A to B of N, longest here first" (12 a page on a phone) | drawn |
| Old POs: views with counts, Sort, rows (picture, number, name, made by, tags, last note, place, steps, words, next, pieces, days, stuck tag), Show N more | drawn |
| One PO: picture (chain, "No photo of X yet"), previous/next, "N of M", scan box, Close | drawn |
| One PO: number, code, priority/hold tags, name, "Written on the PO as", "not in Shopify" | drawn |
| One PO: big age, where it is and since when, vendor line, Ask / Next / Pieces | drawn |
| One PO: "Where is it now?" (places, Today / Yesterday / another day, Save, error, stale warning, "kept on this device: Take it back", "cannot be moved" line) | drawn |
| One PO: Open data entry (PC) | drawn |
| One PO: "Before this: ..." and More | drawn |
| More: holds and priorities, notes, the track, Undo, Approve cut variance, Open in QC Department, sizes, old stage list with Go to stage / Force advance, History, Copy link, photos, every slot other modules hang there | drawn as today's own HTML (`poMoreHTML`), put in once and left alone, so every button is today's button |
| The message after a save, with Undo (`#prs-said`) | not redrawn: body-level element of the old page, shown as today in both looks |
| Browser Back / phone Back one screen up, `#po=PO-nnn` links, the Production Ops embedding, Escape, "/" | not visual: today's code, unchanged, works with either look |

## Gotchas found
- "More" uses `--muted` and `--border` for text and lines; the kit uses the same names for surfaces. `.prs-more-old` (css/workbench.css) gives them back their old meaning inside the island (otherwise dark text on a dark page).
- Today's input listener wrote into any element with id `prs-found`; the kit's match list therefore has another id (`prs-k-found`), and the listener now checks that the element exists.
- Red text uses `--destructive-soft-foreground`: `--destructive` alone is 3.6:1 on the dark page.
- Pictures: the real page's chain (`phqcImage`) is used; here pictures were blocked (no Cloudinary in the emulator), so only the stand-in was seen.
- This checkout's shared `node_modules` has no `cmdk`, so `npm run build` fails on the existing `command.tsx` (Shell, BridgeBooking). Build checked with a throwaway config that aliases a separately installed `cmdk`.

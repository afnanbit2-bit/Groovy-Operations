# Product Library, Trims tab in the new look (kit screen `LibraryTrims`), Part A

Part A = the new look with today's behaviour. Switched off for everyone: `kitEnabled('LibraryTrims')` (js/kit-mount.js lists are not edited). Flag off, kit slow or failing: today's tab, drawn as before.

Files: `ui-kit/src/screens/po/LibraryTrims.tsx` (list, filters, Trim items, sheet), `ui-kit/src/screens/po/trims/Editor.tsx` (the sheet's editor), `ui-kit/src/logic/library-trims.js` (filters, counts, order, boxes to draft),
model + actions: end of `js/product-library-trims.js` (`_pltKit...`), hooks: `_plibTrimsTab` (trims.js), `_plibPaint` (product-library.js), `_plibBar` (product-library-edit.js: the old Save bar is not drawn under the sheet).
Tests: `tests/kit-library-trims.test.js`; browser: `dev/emulator/library-trims-screen.js`.

How it hangs together: the page around it (title, search box, tab list, Refresh, load errors) stays today's. The Trims tab body is one box (`#plib-trk`) the screen moves into.
One product = the address `#library/p/CODE/trims` as today; for the trims-only person the sheet opens over the list (Esc or X goes back to the list's address). Editors keep the full product page from a row.
Typing changes the same draft (`_plibSet`), Save is `_plibSaveNow(false)`, the words of every refusal are `_plibTrimBad` / `_plibWrite`'s.

## Every function of today's tab and page

| Live function | Status |
|---|---|
| Search by name, code or barcode (and by trim item name), Enter on a scanned barcode | Drawn: today's search box in the page header drives the list; Enter opens that product's sheet (same address) |
| "All products / No trims yet / Trims by size" | Drawn: three toggle buttons (today a select) |
| "Any trim item" select with how many products use each | Drawn |
| Count line "N products. M products have no trims yet, shown first." / "Every product has its trims." | Drawn |
| Order: no trims first, best sellers first; retired products, old stock and caps without trims left out | Drawn (same rows, same order, tested against today's tab) |
| Row: picture, name, code, what the trims are, chip, Add / Change / Look | Drawn (chip "No trims yet", "N trims", "By size", "Saved for X"; buttons "Add trims", "Edit trims", "Look") |
| "Show N more" | Drawn |
| Trim items box: name, code, stock, count, press to filter, "None is used yet.", "not in the Store any more", items could not be loaded + Try again | Drawn |
| One product page for the trims person: picture, name, code, sizes | Drawn (sheet header) |
| Trims box: Store item, how many for one piece, price of one, Remove, Add a trim | Drawn |
| Same for all sizes / By size, per size item, count, price, "Not made now", "0 means that size does not use it" | Drawn (a switch "Trims by size" on each line; today a two-button choice. Hidden when only One size is made) |
| Stock of the item, "This item is not in the Store any more." | Drawn |
| Trims for one piece: Rs cost | Drawn |
| "A cap needs no trims." / "No trims yet." / needs a code first / trims not loaded | Drawn |
| "Several trim lists are saved under CODE" | Drawn |
| "These trims were saved for X ... They are right for this product" | Drawn (asks as today) |
| All colours / Only this colour, and which colour keeps its own | Drawn |
| Save, Undo (asks as today), "Not saved yet", saved/saving/failed + Retry | Drawn (shared SaveButton; the words of a refusal are today's) |
| Someone changed the trims meanwhile: Use mine / Keep the saved one | Drawn |
| "Not saved: trims" (a wrong line stays typed), "This device could not keep your changes" | Drawn |
| Changes to the trims (last 8) | Drawn |
| "A change applies from the next PO. Trims need no approval." | Drawn |
| Refresh button, "Checked ...", load errors with Try again, tab list | Not drawn here, and kept: they are the page around the screen (today's) |
| Draft kept on the device across reloads | Kept (it is today's draft) |
| Typing a free text into the Store item box | Drawn as a box with the Store's own list to choose from (a native list); a text that is no item is refused at Save in today's words |
| Full product page for editors (Afnan, Ammar, Mustafa) | Not drawn and not changed: a row still opens it (they have the other groups of the product) |
| Other Library tabs (Products, Missing details, Seasons, ...) | Not drawn: today's |

Not added (later proposals that wait for the owner's yes): "POs waiting for trims", a waiting-PO banner in the editor, telling anyone.

## One thing found in today's tab
A size that only changes the count (no item of its own) was counted as an item called "undefined" in the Trim items box, in today's tab too. `_plibTrimUse` and the name list now skip a size without an item. Nothing else in today's tab changed.

## Build note
`npm run typecheck` and the build in this sandbox stop on `cmdk` (listed in package.json, not installed in the shared node_modules, used by components/ui/command.tsx). The browser run used a temporary vite config outside the repo that maps `cmdk` to a copy in /tmp. In a normal `npm ci` checkout this does not arise.

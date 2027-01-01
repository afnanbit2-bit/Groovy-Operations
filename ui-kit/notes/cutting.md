# Cutting screens in the new look (CuttingList, CuttingSheet, CuttingEntry)

Flags: `CuttingList` and `CuttingEntry` (`kitEnabled(key)`), off for everyone. Flag off, kit slow, kit failed, or Urdu-first on: today's screens are drawn exactly as now.
Code: `js/ph-mod-cutting.js` (`_pcuList*`), `js/po-entry.js` (`_pcuKit*`), `js/po-sheet.js` (two hooks), screens in `ui-kit/src/screens/po/Cutting*.tsx`, rules in `ui-kit/src/logic/cutting.js` (plain, tested by `node tests/run.js kit-cutting`).
Every action calls the old function. No Firestore, fetch or rules in React.

## Live functions

| Function | Status |
|---|---|
| Cutting list: To cut / Cut sections, rows, status chips (waiting, started n of N, cut date), urgent, Continue / Open sheet / Open | drawn |
| Scan field (`phk-scan`), miss message, hit opens the PO, Refresh | drawn |
| Note area of the list (`#pcu-note`) | drawn: today's own DOM node moved into a placeholder |
| PO page: top bar, notices, printed-note line, printed cutting sheet (`#pov-paper`), Print sheet, See the sheet / Start entering the cut | drawn |
| Sheet that cannot be drawn | drawn as facts in words (`plain`), never `replaceWith` on React nodes |
| Outside-work button for older POs | drawn as a simple note and button; its logic is today's |
| Managers' marks and comment thread (`#pcu-marks`) | not drawn: today's DOM nodes are put into a placeholder, so rules are unchanged |
| Finished PO page (`povDone`) and its papers | not drawn: today's page stays, `_pcuKitTry` returns false |
| Entry: fabric rolls table, scan a roll, pick from stock, add ticked rolls, used weight, remove roll | drawn |
| Cutting master select | drawn |
| Per-day cut by size, Add today's cut, remove day, per-size inputs | drawn |
| Bundles: one text box per size, Enter adds a space, paste split, remove last, sum-check chip | drawn (the mock's chips for committed bundles are not drawn: today's single text box is kept) |
| Guide of six, totals, gate line, percent line | drawn |
| Save, Data complete: make PO live | drawn; the old two-click confirm is folded into the summary dialog |
| Summary dialog with hold-to-confirm ("Yes, make it live. This cannot be undone.") | drawn with the shared HoldToConfirm; calls `_poeDoLive()` |
| Ask to finish short (bell), manager approve cut quantity (`cutOverride`) | drawn |
| Phone: entry read-only ("Data entry is done on a PC. On a phone this PO is read-only.") | drawn |
| Urdu-first view | not drawn: kit is never used with Urdu-first on |
| Decline button, trims warning, due-date column, re-sorting of To cut | not drawn on purpose: not in today's screens |

## Not checked from here
Real scanner, real Cloudinary pictures, live data, Urdu-first, rules for live data entry.

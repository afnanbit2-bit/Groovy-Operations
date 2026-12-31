# Trims for each PO (Store, "Trims for POs")

Files: `js/po-trims-core.js` (rules, pure), `js/po-trims-save.js` (reads and saves), `js/po-trims.js` (screen), `css/po-trims.css`. Prefix `trp` (`ptr` is pull-to-refresh). Tests: `tests/po-trims.test.js`, `tests/trims.test.js` (400 random old cases still take the same stock), `tests/store-stock.test.js`, `tests/store-po-trim-sized.test.js`.
Pages `po-issue-list` and `po-issue-detail` (`trpRender`). Old bells `po-issue-detail:PIR-<PO>` open the PO here.

## The record
- `po_issue_requests/PIR-<PO>`, as before. No rules change. New optional fields: `trims` (the product's list when the PO was made: a running PO keeps it), `sig` (which pieces were counted), `bags:{sew|labels:{at,by,byName}|null}`, `recountedBy/At`; on a line `k` (its name from count to count), `bag`, `hand` ('qty','swap','add','remove': changed by hand and approved), `took` (from which boxes of a sized item).
- `issued` means "set aside": the pieces are off the shelf stock already. There is no second stock number.
- A request without the new fields works: its list is read back from its own lines (`trpOldTrims`).

## Counting
- `trpCount` counts from the PO's own list, from the ordered pieces, and from the CUT pieces once it is cut. What is set aside stays on its line; a line changed by hand stays as approved; an exchanged item follows the new count.
- `trpMake`: New PO (`ponTell`), a changed draft, or the first opening. `trpRecount`: after the cut, from the go-live save (`trpAfterLive`, called by `_poeAfterLive`) and when Raees opens the PO. Both are one transaction and compare `sig`, so the second one does nothing.
- `trpAfterLive` runs after the go-live save, never throws, waits 8 seconds at most for each step; a failed bell is a line on Kashif's result ("tell Raees").

## Stock
- `trpMove` is the only way: one `_storeStockTx` with a key, so the same press after a lost answer counts once. With no answer the screen says it is not known.
- Put back = a `store_transactions` row `type:'issued'` with a NEGATIVE quantity and `putBack:true`. So usage goes down, and it is no receipt, purchase, delivery without a bill or twin. The Stock Log says PUT BACK.
- A sized item goes back to the boxes it came from. An old request that does not know them asks for the sizes.
- A line that waits for an approval is not touched.

## Lists and urgent (worked out, never stored)
- To prepare, Ready, Given, To buy (the shelf is handed out in the order of the list, the rest is added up per item), Older POs (old-style POs, read only when pressed).
- Urgent: live and not all set aside or no list; the labels bag only once the lot went to the garment dye; a "Trims missing" stop in Stitching. The number is on the menu entry and on the Store dashboard.
- POs whose pieces are sewn already are not asked for trims (`trpPast`).
- Garment dye: two bags. A line is a label when the item's category or name says so; "Move to" keeps the choice on the PO and on the product.

## Who
- Change: raees, afnan, ammar, mustafa (`TRP_USERS`). Ammar, Arfat and Mustafa approve line changes as before. Everybody else, and the test login, looks. No costs on this screen.

## What it reads
- The menu number and the lists (`trpLoad`, at most once a minute, again with Refresh): open and cancelled new-style POs, the POs marked urgent or high, the requests of the open ones, the gate passes of live garment dye POs.
- Opening a PO: that PO, its request, the stock of its own items, its gate passes when it is garment dye.
- Stitching: the requests of its open POs, once. PO Registry: one request when a PO is opened.

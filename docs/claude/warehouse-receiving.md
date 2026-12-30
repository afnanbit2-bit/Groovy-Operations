# Warehouse receiving, "From QC"

Umair receives the finished pieces QC sends with a Stock Transfer paper (STN). One STN = one batch. Rules: `js/wh-core.js` (pure). Screen and saves: `js/wh-receive.js`, `css/wh-receive.css`. Prefix `whi`.

- **Two doors, one screen.** Section `receive` of the `fulfillment` page (`js/fulfillment.js`, `whiSectionHTML`), and the tab Warehouse of Production Ops. `whiRender(host, 'page' | 'ops')`.
- **Who.** Saves: `WHI_USERS` (umair, afnan, ammar, mustafa). Taking back after 24 hours or another person's receipt, and "Done in TU": `WHI_BOSS`. Looks only: the test login (`qaCanLook`). Nobody else.
- **Data.** Only `pos/{key}.whIn`, a list that only grows: `in` (counted), `undo` (taken back, with a reason), `tu` (corrected in Tradeunleashed). Field list in the head of `js/wh-core.js`. No total is stored. `stockTransfers`, `currentStage`, `poStatus`, `stages`, `moves`, stock figures and `stock_transfers` are never written, no history row (Umair may not write one), no rules change.
- **`WHI_FROM`** (`js/wh-core.js`) is the release day: set it to the day this goes live. A batch booked before it is never waited for, so finished POs stay finished.
- **Save.** One transaction on the PO as the server has it, through the one gate `whiAdd`. The entry id is made on the device before the first try, so a second send saves once. No internet: the entry waits in localStorage (`groovy-whi-wait:<user>`), goes by itself, and is never called saved before. Unsaved counts: `groovy-whi-count:<user>`, by PO and STN, 60 days.
- **Counting.** Starts empty. A count that is not as sent: only the sizes that differ are emptied and counted once more, the second count is saved and the first is kept in `first`.
- **Barcodes.** `shopify_articles/{CODE}` and `articles/{CODE}`, else `CODE-SIZE`. One barcode on two sizes: he is asked. The STN paper carries the PO number as Code 128 (`_renderStockTransfer`, `js/print-engine.js`).
- **Reads.** Umair's page: `stock_transfers` of 90 days, then only those POs. Production Ops: the POs in memory. Refresh reads this part only.
- **PO Registry.** Place `warehouse` between QC and Finished (`porEvents`): QC closed a new-style PO, nothing is open there, a batch since `WHI_FROM` is not received. Stuck after 4 days, ask Umair. It comes from the records, so it is not in `POR_MOVE_TO`; a person's later word still wins. Old-style POs can be received but keep their Registry words.
- **For TU.** `whiState(po).tu`. Not for overselling (`oversell:false`): what was received and not marked. For overselling: nothing until finished, then received less ordered; a part sent before `WHI_FROM` stands as sent. `oversell` missing: "Not known", no number. Samples: nothing.
- **Not here yet.** Shopify update, returns by scan, B-grade cartons, stock without a PO, the first full stock count.
- Tests: `tests/wh-core.test.js`, `tests/wh-receive.test.js`; layout: `SMOKE_LAYOUT_ONLY="from qc" node tests/smoke-layout.js`.

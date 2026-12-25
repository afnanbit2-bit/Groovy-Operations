# Product Library (js/product-library.js reads and shows; js/product-library-edit.js changes and approves)

One place that shows every product. Page id `library`, only afnan, ammar and mustafa (`plibCanSee`). js/product-library.js writes nothing; every write is a transaction in js/product-library-edit.js.

**Links** (Back, reload and a new tab work): `#library`, `#library/web[/Category[/Sub-category]]`, `#library/missing[/pic|code|fab|chart|trims|bars|vendor|season]`, `#library/approve`, `#library/seasons`, `#library/time`, `#library/changes`, `#library/p/CODE[/SIZE]`. A Shopify product with no code uses `shopify-<product_id>`. The file wraps `showPage` and `startApp`; js/pos.js and the others keep their own hashes.

**Where each detail comes from** (joined by article code in `_plibModel`)

| Detail | From |
|---|---|
| Code, name, retired | `articles/{CODE}` |
| Shopify state, picture, sizes, barcodes, prices | `shopify_articles/{CODE}`; `variants[SIZE]={variant_id,product_id,sku,barcode,price,also?}`, key `ONE` when there is no size; written daily by netlify/functions/shopify-catalog-sync.js |
| Products with no code | `shopify_sync_meta/articles_rollup.unkeyed_products` |
| Season | `articles.seasons`; until it is set, the old mark in `inventory_article_meta/{CODE}` is shown as "Old mark: Winter" (never written here) |
| Season names and dates | `settings/product_seasons`, else `_PLIB_SEASONS` in the code |
| Trims | `trim_templates`, by `productCode` |
| Pieces | `shopify_inventory_snapshots/{Pakistan day}`: what Shopify can sell, not shelf stock |
| Sold in 28 days, colour | `shopify_article_summary/all` |
| Fabric type, extra work, open POs | `allPOs`, already in memory |

**What is saved on `articles/{CODE}`** (besides the Pattern Hub fields)

```
name, colour, hex '#rrggbb', group 'Tops', kind 'Graphic tees', active true|false
seasons      ['winter','spring']            ids from the season list; all of them = all year
fabricTypes  ['Jersey 220']
work         {printing:{vendor}, embroidery:{vendor}, dye:{vendor}}   absent = never answered, {} = no extra work
images       ['https://...']                 the first is the picture, before Shopify's
sizeChart    {img:'' or url, rows:[{m:'Chest', v:{S:'20', M:'21'}}]} or null
leadDays     number or null                  null = worked out
approved     {by:'afnan', at:ISO} or null    plibApproved(record) reads it
log          [{at:ISO, by, f:field|'new'|'approved', from, to}]   short texts, never cut
updatedAt    ISO text, updatedBy 'afnan'
```

`settings/product_seasons` = `{list:[{id,name,start:'MM-DD'}], updatedAt, updatedBy}`, written by Afnan and Ammar only. A season ends the day before the next one starts, so a gap is not possible. `_plibSeasonAt(ms)` gives the season of a Pakistan day with its name and year ("Winter 2026/27") and `.next()`.

**Saving (`plibSave(code, approve)`)**
- One transaction for one product. It writes only the changed fields, `log`, `updatedAt` and `updatedBy`. Never `code`, `category`, a PO, or anything from Shopify.
- The draft keeps, for each field, the value saved when typing began. If the record now has another value, nothing is saved and both are shown ("Use mine" or "Keep the saved one").
- Drafts: localStorage `groovy-plib-draft:<user>`, kept until Save or Undo, also after a reload.
- A Shopify product with no record gets one on its first save, in the shape Pattern Hub makes, with `category` = the code letters. `tac_categories.nextNumber` moves past it if it was not already (Pattern Hub refuses to make a code that exists).
- A code used for two products asks before its first save, and cannot be ticked in "To approve".
- Approving needs a picture, a code, a fabric type and an answer on extra work with vendors. It saves the suggestions shown. Removing the fabric type takes the approval away. New PO does not check the approval yet.
- Making time: `leadDays`, else the average of the last 3 finished flow:2 POs of this product (`releasedAt` to `stages.qc.doneAt`, both written by the flow itself), else 10 days + 3 printing + 3 embroidery + 4 garment dye. Fewer than 3 finished: the rule. `_siAxLeadTime` in js/shopify.js is separate and unchanged.
- The product page is made of `data-p` parts; `_plibPut` redraws only a part that changed. Typing never redraws; `_plibEdit` marks the part so the next draw takes the typed text.

**Rules**
- A detail that did not load, or cannot be known, is "Not known". Never 0 and never "Missing" (`it.ok[x]===null`).
- `_plibSame` decides whether two names are one product. Different names under one code are shown, never corrected. It can be wrong when a product is renamed, so the note says so.
- Fabric type and extra work come from the newest PO that is not cancelled and whose name is this product. They are marked "not approved yet" and still count as missing. An old PO's washing copy is read as garment dye.
- Vendor: a PO with extra work and no saved vendor is missing; no extra work is "Not needed"; no PO is "Not known".
- A code that is only in the New PO list (not in `articles`, not on Shopify) is not shown.

**Reads.** The last copy is kept on the device (`siCache` key `plib1`, cleared at sign-out). Each part loads alone and a failed one is named with Try again.
- First open: `articles` + `shopify_articles` + `inventory_article_meta` + `trim_templates` once each, plus 4 single documents (one is the season list, read again every 12 hours or on Refresh).
- Later opens: 3 reads and whatever changed; none within 5 minutes. `shopify_articles` is read again only when its daily stamp moves.
- Everything again after 12 hours or on Refresh. That is also when a deleted article goes.
- `trim_templates` has no reliable change time, so it is always read whole.

Tests: `tests/product-library.test.js`, `tests/rules-emulator-product-library.js` (by hand: the real save code against `firestore.rules`), eight fragments in `tests/smoke-layout.js`, page `library` in the phone and axe smoke tests.

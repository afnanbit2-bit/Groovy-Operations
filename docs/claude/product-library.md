# Product Library (js/product-library.js reads and shows; js/product-library-edit.js changes and approves; js/product-library-new.js creates, colours, bulk, tags)

One place that shows every product. Page id `library`, only afnan, ammar and mustafa (`plibCanSee`). js/product-library.js writes nothing; every write goes through a transaction (`_plibWrite` and `_plibSetting` in js/product-library-edit.js).

**Links** (Back, reload and a new tab work): `#library[?filters]`, `#library/new`, `#library/web[/Category[/Sub-category]][?by=tag]`, `#library/tags[/list]`, `#library/missing[/pic|code|fab|chart|trims|bars|vendor|season|tags]`, `#library/approve`, `#library/seasons`, `#library/time`, `#library/changes`, `#library/p/CODE[/SIZE]`. A Shopify product with no code uses `shopify-<product_id>`. The file wraps `showPage` and `startApp`; js/pos.js and the others keep their own hashes.

**Where each detail comes from** (joined by article code in `_plibModel`)

| Detail | From |
|---|---|
| Code, name, retired | `articles/{CODE}` |
| Shopify state, picture, sizes, barcodes, prices | `shopify_articles/{CODE}`; `variants[SIZE]={variant_id,product_id,sku,barcode,price,also?}`, key `ONE` when there is no size; written daily by netlify/functions/shopify-catalog-sync.js |
| Products with no code | `shopify_sync_meta/articles_rollup.unkeyed_products` |
| Season | `articles.seasons`; until it is set, the old mark in `inventory_article_meta/{CODE}` is shown as "Old mark: Winter" (never written here) |
| Season names and dates | `settings/product_seasons`, else `_PLIB_SEASONS` in the code |
| Tag lists | `settings/product_tags` over `_PLIB_TREE` and `_PLIB_TAGS` in the code |
| Trims | `trim_templates`, by `productCode` |
| Pieces | `shopify_inventory_snapshots/{Pakistan day}`: what Shopify can sell, not shelf stock |
| Sold in 28 days, colour | `shopify_article_summary/all` |
| Fabric type, extra work, open POs | `allPOs`, already in memory |

**What is saved on `articles/{CODE}`** (besides the Pattern Hub fields)

```
name, colour, hex '#rrggbb', group 'Tops', kind 'T-shirts', style 'Round neck', active true|false
seasons      ['winter','spring']            ids from the season list; all of them = all year
fabricTypes  ['Jersey 220']
work         {printing:{vendor}, embroidery:{vendor}, dye:{vendor}}   absent = never answered, {} = no extra work
images       ['https://...']                 the first is the picture, before Shopify's
sizeChart    {img:'' or url, rows:[{m:'Chest', v:{S:'20', M:'21'}}]} or null
sizes        ['S','M']                       the sizes made now
bars         {S:'GS031-S'}                  our barcode, CODE-SIZE (one size: CODE-ONE); Shopify's own is shown first, both scan
family       'GP006.<base36 time>'          the same text on every colour of one product; '' = alone
tags         {color:[], fabric, gsm:n, design, washed, genre:[], method:[], place:[], sleeve, cut, fit, wearer, details:[],
              sure:{tag:'guess'|...}, why, missing}     each tag is saved alone, the others are kept
shopifyProductId  text                      only when a code was given to an uncoded Shopify product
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

**New product and codes**
- A draft with the id `new` until Create. It needs a name, a category and one size. Creating asks first if the same name and colour exists.
- One place gives codes for the library, New PO and Pattern Hub. `plibNextCode(letters)` shows the next one: the highest of `articles`, the Shopify copy with its barcodes, the New PO list, POs, Pattern Hub's lists, `tac_categories.nextNumber` and `_PLIB_FLOOR`. `miss` names a list that has not loaded; the library then refuses.
- `plibFreeCode(tx, letters)` decides inside the save: it reads the counter and steps past any code in `articles`, `products` or `shopify_articles`. Two people at once get two codes.
- `plibHeld(code, name)`: GS016 to GS030 and the seven codes in `_PLIB_HELD` are kept. Only the named product may take one of the seven.
- The letters come from `_PLIB_KINDS` (category, sub-category, sometimes style or design). A missing `tac_categories` record (GSW) is made in the same save.
- "Give it a code" for an uncoded Shopify product is off while `_PLIB_TU_OK` is false.
- Top and bottom pairs (-T, -B) are made in Pattern Hub, not here.

**Colours.** One record per colour, joined by `family`. The product page saves "All colours" (the shared fields `_plibShared`) or "Only this colour" in one transaction, all or none. Approval is per colour. Likely colours are suggested by name; a person joins them.

**Change several.** Up to 100 ticked products: set the seasons, add or remove one tag, or retire them. Each is its own transaction, ten at a time; those that fail stay ticked and are named.

**Tags and filters**
- `settings/product_tags` = `{lists:{fabric:{add:[],names:{Cotton:'shown name'},hide:[]}, 'Tops > Shirts':{...styles}}, updatedAt, updatedBy}`; Afnan and Ammar only. Products keep the first name (the id), so a new name changes no product. Hidden = cannot be picked, products keep it.
- The default lists match `tests/fixtures/product-tags-vocab.json` (checked by the test).
- Filters live in the link: `show, q, cat, sub, style, season` and one key per tag, repeated for several. Same tag = or, different tags = and. The number beside a choice counts with all other filters on.
- "Tags" is filled when style, colour, fabric, wash and design are set (`_PLIB_MUST`). "Not known" counts as filled.

**Rules**
- A detail that did not load, or cannot be known, is "Not known". Never 0 and never "Missing" (`it.ok[x]===null`).
- `_plibSame` decides whether two names are one product. Different names under one code are shown, never corrected. It can be wrong when a product is renamed, so the note says so.
- Fabric type and extra work come from the newest PO that is not cancelled and whose name is this product. They are marked "not approved yet" and still count as missing. An old PO's washing copy is read as garment dye.
- Vendor: a PO with extra work and no saved vendor is missing; no extra work is "Not needed"; no PO is "Not known".
- A code that is only in the New PO list (not in `articles`, not on Shopify) is not shown.

**Reads.** The last copy is kept on the device (`siCache` key `plib1`, cleared at sign-out). Each part loads alone and a failed one is named with Try again.
- First open: `articles` + `shopify_articles` + `inventory_article_meta` + `trim_templates` once each, plus 5 single documents (two are the season and tag lists, read again every 12 hours or on Refresh).
- Later opens: 3 small reads and whatever changed; none within 5 minutes. `shopify_articles` is read again only when its daily stamp moves.
- Everything again after 12 hours or on Refresh. That is also when a deleted article goes.
- `trim_templates` has no reliable change time, so it is always read whole.

Tests: `tests/product-library.test.js`, `tests/rules-emulator-product-library.js` (by hand: the real save code against `firestore.rules`), fragments in `tests/smoke-layout.js`, page `library` in the phone and axe smoke tests.

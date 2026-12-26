# Product Library (js/product-library.js reads and shows; js/product-library-edit.js changes and approves; js/product-library-new.js creates, colours, bulk, tags; js/product-library-trims.js trims; js/product-library-load.js tags from a file; js/trims.js is shared with the Store)

One place that shows every product. Page id `library`, only afnan, ammar and mustafa (`plibCanEdit`), plus raees for the trims (`plibCanSee`). js/product-library.js writes nothing; every write goes through a transaction (`_plibWrite` and `_plibSetting` in js/product-library-edit.js).

**Links** (Back, reload and a new tab work): `#library[?filters]`, `#library/new`, `#library/web[/Category[/Sub-category]][?by=tag]`, `#library/tags[/list or /load]`, `#library/missing[/pic|code|fab|chart|trims|bars|vendor|season|tags]`, `#library/approve`, `#library/seasons`, `#library/time`, `#library/changes`, `#library/trims[/ITEM][?q=&show=no|size]`, `#library/p/CODE[/SIZE]`, `#library/p/CODE/trims` (starts at the trims). A Shopify product with no code uses `shopify-<product_id>`. The file wraps `showPage` and `startApp`; js/pos.js and the others keep their own hashes.

**Where each detail comes from** (joined by article code in `_plibModel`)

| Detail | From |
|---|---|
| Code, name, retired | `articles/{CODE}` |
| Shopify state, picture, sizes, barcodes, prices | `shopify_articles/{CODE}`; `variants[SIZE]={variant_id,product_id,sku,barcode,price,also?}`, key `ONE` when there is no size; written daily by netlify/functions/shopify-catalog-sync.js |
| Products with no code | `shopify_sync_meta/articles_rollup.unkeyed_products` |
| Season | `articles.seasons`; until it is set, the old mark in `inventory_article_meta/{CODE}` is shown as "Old mark: Winter" (never written here) |
| Season names and dates | `settings/product_seasons`, else `_PLIB_SEASONS` in the code |
| Tag lists | `settings/product_tags` over `_PLIB_TREE` and `_PLIB_TAGS` in the code |
| Trims | `trim_templates`, by `productCode`; several under one code: the first by id, as the Store and New PO take it |
| Store items | `store_items`, only for choosing a trim and for how many there are |
| Pieces | `shopify_inventory_snapshots/{Pakistan day}`: what Shopify can sell, not shelf stock |
| Sold in 28 days, colour | `shopify_article_summary/all` |
| Fabric type, extra work, open POs | `allPOs`, already in memory |

**What is saved on `articles/{CODE}`**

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
log          [{at:ISO, by, f:field|'new'|'approved', from, to}]   short texts, never cut; a size chart names each number that changed (`_plibChartSay`)
updatedAt    ISO text, updatedBy 'afnan'
```

`settings/product_seasons` = `{list:[{id,name,start:'MM-DD'}], updatedAt, updatedBy}`, written by Afnan and Ammar only. A season ends the day before the next one starts, so a gap is not possible. `_plibSeasonAt(ms)` gives the season of a Pakistan day with its name and year ("Winter 2026/27") and `.next()`.

**Saving (`plibSave(code, approve)`)**
- One transaction for one product. It writes only the changed fields, `log`, `updatedAt` and `updatedBy`. Never `code`, `category`, a PO, or anything from Shopify.
- The draft keeps, for each field, the value saved when typing began. If the record now has another value, nothing is saved and both are shown ("Use mine" or "Keep the saved one").
- Drafts: localStorage `groovy-plib-draft:<user>`, kept until Save or Undo, also after a reload.
- A Shopify product with no record gets one on its first save with `category` = the code letters. `tac_categories.nextNumber` moves past it if it was not already.
- A code used for two products asks before its first save, and cannot be ticked in "To approve".
- Approving needs a picture, a code, a fabric type and an answer on extra work with vendors. It saves the suggestions shown. The approval goes when a save removes the fabric type, the answer on extra work or a vendor; no other save takes it away. An old tick in "To approve" does not count for a product with typed changes. New PO does not check the approval yet, and reads only the trims from the library; the library says so (a change of the name, picture, fabric type, extra work, sizes or status must be written there too). To use a library product in New PO: "Add new product", with the same name and the same code typed in.
- A making time outside 1 to 365 days, or a fabric weight outside 50 to 1500 gsm, is refused with a sentence, never changed.
- Making time: `leadDays`, else the average of the last 3 finished flow:2 POs of this product (`releasedAt` to `stages.qc.doneAt`, both written by the flow itself), else 10 days + 3 printing + 3 embroidery + 4 garment dye. Fewer than 3 finished: the rule. `_siAxLeadTime` in js/shopify.js is separate and unchanged.
- The product page is made of `data-p` parts; `_plibPut` redraws only a part that changed. Typing never redraws; `_plibEdit` marks the part so the next draw takes the typed text.

**New product and codes**
- A draft with the id `new` until Create. It needs a name, a category and one size. Creating asks first if the same name and colour exists.
- One place gives codes for the library and New PO. `plibNextCode(letters)` shows the next one: the highest of `articles`, the Shopify copy with its barcodes, the New PO list, POs, `tac_categories.nextNumber` and `_PLIB_FLOOR` (one after the highest number ever used or promised for each code letters; never lower one). `miss` names a list that has not loaded; the library then refuses. The New product page reads the counter itself when a category is chosen (`_plibCount`, one small read, again after a minute) and shows no code until it has it. New PO does not read it yet, so the code it shows can be too low; the save is right in both.
- `plibFreeCode(tx, letters)` decides inside the save: it reads the counter and steps past any code in `articles`, `products` or `shopify_articles`. Two people at once get two codes.
- The counter is read when code letters are chosen (`_plibCount`, at most once a minute), also in New PO's "Add new product" (`_npUpdateCode`): the code is shown again once it is known.
- When the answer to a save is lost, Firestore runs it again, or the person presses again: the record of the first try is recognised (`_plibTry`, in New PO `_npTry`), so there is never a second product.
- `plibFreeCode` gives no code when the POs could not be read. A typed code (New PO) is refused when another product has it.
- `plibHeld(code, name)`: GS016 to GS030 and the seven codes in `_PLIB_HELD` are kept, however they are typed (GS16, GS016-T). Only the named product may take one of the seven.
- The letters come from `_PLIB_KINDS` (category, sub-category, sometimes style or design). "Add a colour" takes the letters of the first colour (a CP product stays CP) when its category has those letters, and needs a colour. A missing `tac_categories` record (GSW) is made in the same save.
- "Give it a code" for an uncoded Shopify product is off while `_PLIB_TU_OK` is false.
- Top and bottom pairs (-T, -B) are not made here. In New PO, "Add new product", type each code (`GCO009-T`, then `GCO009-B`); it shows here once it is on Shopify.

**Colours.** One record per colour, joined by `family`. The product page saves "All colours" (the shared fields `_plibShared`) or "Only this colour" in one transaction, all or none. Approval is per colour. Likely colours are suggested by name; a person joins them.

**Change several.** Up to 100 ticked products: set the seasons, add or remove one tag, retire them, or set them to In use. The question names the ticked products that the present search hides, and, for retiring, the open POs. Retiring one product with an open PO asks too (`_plibRetireNote`); no PO is changed. Each is its own transaction, ten at a time; those that fail stay ticked and are named.

**Tags and filters**
- `settings/product_tags` = `{lists:{fabric:{add:[],names:{Cotton:'shown name'},hide:[]}, 'Tops > Shirts':{...styles}}, updatedAt, updatedBy}`; Afnan and Ammar only. Products keep the first name (the id), so a new name changes no product. Hidden = cannot be picked, products keep it.
- The default lists match `tests/fixtures/product-tags-vocab.json` (checked by the test).
- Filters live in the link: `show, q, cat, sub, style, season` and one key per tag, repeated for several. Same tag = or, different tags = and. The number beside a choice counts with all other filters on.
- A wash look brings "Garment dye" along, except "Gradient" and "Not known" (`_PLIB_LEAD`).
- "Tags" is filled when style, colour, fabric and design are set (`_PLIB_MUST`). An empty tag says what empty means (`_PLIB_TAGS[k][3]`), such as "Not washed". "Basic" stands alone, or in the design list also with "Embroidered" (`_PLIB_ALONE`, `_plibBeside`).

**Loading tags from a file** (`#library/tags/load`, Afnan and Ammar, js/product-library-load.js)

```
{type:'groovy-product-tags', v:1, products:[
  {id:'<Shopify product id>', code:'GP001', title,
   set:{seasons:['spring'], group, kind, style, colour, family:'GP001.design-name', tags:{color:[], fabric, gsm, ...}}}]}
```

- Every field of `set` may be absent; an absent one is not touched. Names, shapes and words are those of `articles`. A tag the product does not have is left out. One unknown word or field and nothing is taken from the file.
- The check writes nothing: will change, already the same, skipped (with the reason), saved differently here. What a person saved, or emptied (the log says so), stays unless its line is ticked. Category, sub-category and style go together.
- Skipped: code not in the library, Shopify id not among `shopify_articles.product_ids` (when the ids are not known, another name), two names under the code and never saved here, a code or id twice in the file.
- `family`: colours of the file that are joined already bring the others into their group.
- The load is `_plibWrite`, one product a transaction, ten at a time, so log, new records and counters are as after a save by hand. The first new record of each code letters goes first and moves the counter. It never approves, and does not touch drafts. When every try of a round finds no connection it stops. Loading again does what is left.
- Reads: none for the check beyond the usual; one for each product that changes, two when it has no record.
- The data and the script that makes it are not in the repo (it is public): project files, product-library/load/ (`make-load-file.js`). It takes products approved in both lists of the seasons page, leaves out products without exactly one code of our shape, and leaves out `sure`, `why` and `missing`: what Afnan approved is no guess. The page's design name becomes `family` (first code of the design, then the name), except when the design is in two categories.

**Excel, PDF, Read Shopify now** (`_plibExport`, `plibShopNow` in js/product-library-new.js). The file holds the list on screen: code, name, category, colour, status. "Read Shopify now" starts netlify/functions/shopify-catalog-now-background.js (only the three, checked there too), waits for a new run in `shopify_sync_meta/catalog_sync` (every 5 seconds, 4 minutes at most) and then reads the new copy.

**For other sections.** `plibArticlesLoad()` reads only `articles` (into the same device copy); `plibArticles()` gives `{state:'loading'|'failed'|'empty'|'ok', list, old}`. Production Ops, Standards uses it. A product that is only on Shopify has no record, so it is not in this list until its first save here.

**Trims**

One record in `trim_templates` for each product code, shared with the Store and New PO:

```
{productCode, productName, productType,
 items:[{itemCode, itemName, qtyPerPiece, pricePerUnit,
         bySize?:{XL:{itemCode, itemName, qtyPerPiece, pricePerUnit}}}],     only the sizes that differ; amount 0 = not used in that size
 log?:[{at:ISO, by, f:'trims', from, to}],  createdBy, createdAt, updatedBy, updatedAt (ms)}
```

- A line without `bySize` works as it always did. No old record is changed until a person edits it.
- A new record has the id `TT-CODE`, so two people cannot make two. An older record keeps its own id. Nothing here deletes one: removing the last line leaves an empty list.
- In the library, trims are a field of the draft (`trims`), with the same Save, conflict question and "All colours" or "Only this colour". Saved in the transaction of `_plibWrite`. Trims need no approval. "Add a colour" copies them; they are saved when the product is created.
- A list whose `productName` is another product (`it.trimsOther`) is shown with that name and changed only after a yes.
- A line needs a store item, an amount and a price. A size with another item needs its price too. The price comes filled in with the last one typed for that item.
- Raees changes trims and nothing else. The code refuses the rest (`_plibWrite`), and so do the rules: `articles`, `tac_categories` and `settings` are not his to write.

**What a PO needs (`trimNeed(items, po)` in js/trims.js, pure)**
- Lines without `bySize`: amount x quantity, rounded up, one answer for each line, as before. tests/trims.test.js runs the store functions from before (tests/fixtures/store-before-trim-sizes.js) beside the present ones.
- Lines with `bySize`: from the PO's pieces by size (`cutQty` once something is cut, else `sizes`; XXL is read as 2XL), added up per store item, rounded up once. The answer carries `bySize:{M:40, XL:12}`.
- The sizes do not add up to the quantity, or there are none: the pieces without a size are counted with the usual item, and `note` says so in words on the Store's screens and in the message to the Store. More sizes than the quantity: the sizes count, also said.
- `trimTake(item, line)` takes each size from its own box of a sized store item, never from another. What a box does not have is short.
- `po_issue_requests` keeps what was counted when the PO was made: by-size lines have `bySize`, after issuing `issuedBySize`; the request has `note` only when there is one. A request is never counted again. "Issue against PO" on the Store's Issue Stock page shows the request when the PO has one and sends the person there; without one it counts from today's list, and when that list changed after the PO was made it says what it was and ticks nothing.
- The Store's own form keeps by-size lines as they are and links to the library to change them. A new code for a store item, and an approved exchange, also reach inside the sizes. An approved new total for a by-size line changes that request only.

**Rules**
- A cap (`kind` Headwear, `_plibCap`) needs no trims and no size chart: its count is out of 7, and the Trims tab leaves it out until it has trims. Caps are not for New PO; New PO itself does not check this yet.
- When `articles` did not load, what is not seen is "Not known" for every detail.
- A detail that did not load, or cannot be known, is "Not known". Never 0 and never "Missing" (`it.ok[x]===null`).
- `_plibSame` decides whether two names are one product. The names a product had before it was renamed in the library (`log`, `f:'name'`) count as its own. Different names under one code are shown, never corrected. It can still be wrong when only Shopify was renamed, so the note says so.
- Fabric type and extra work come from the newest PO that is not cancelled and whose name is this product. They are marked "not approved yet" and still count as missing. An old PO's washing copy is read as garment dye.
- Vendor: a PO with extra work and no saved vendor is missing; no extra work is "Not needed"; no PO is "Not known".
- A code that is only in the New PO list (not in `articles`, not on Shopify) is not shown.

**Reads.** The last copy is kept on the device (`siCache` key `plib2`, cleared at sign-out). Each part loads alone and a failed one is named with Try again.
- First open: `articles` + `shopify_articles` + `inventory_article_meta` + `trim_templates` once each, plus 5 single documents (two are the season and tag lists, read again every 12 hours or on Refresh).
- Later opens: 4 small reads and whatever changed; none within 5 minutes. `shopify_articles` is read again only when its daily stamp moves.
- Everything again after 12 hours or on Refresh. That is also when a deleted article goes.
- Every save of a trim list sets `updatedAt`, so between two full reads only the changed ones are read. If the Store read them less than 12 hours ago (`_storeTplAt`), those are used, plus what changed since.
- `store_items`: the Store's copy when it is loaded, else one read an hour, only on the pages about trims.
- Raees reads `articles`, `shopify_articles` with its stamp, `trim_templates`, the sales totals and `store_items`. Nothing else.

Tests: `tests/product-library.test.js`, `tests/product-library-load.test.js`, `tests/rules-emulator-product-library.js` (by hand: the real save code against `firestore.rules`), `tests/trims.test.js` (the need, the Store), fragments in `tests/smoke-layout.js`, page `library` in the phone and axe smoke tests.

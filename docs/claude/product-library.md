# Product Library (js/product-library.js reads and shows; js/product-library-edit.js changes and approves; js/product-library-new.js creates, colours, bulk, tags; js/product-library-trims.js trims; js/product-library-load.js tags from a file; js/product-library-fill.js the choices and "Fill one by one"; js/trims.js is shared with the Store)

One place that shows every product. Page id `library`, only afnan, ammar and mustafa (`plibCanEdit`), plus raees for the trims (`plibCanSee`). js/product-library.js writes nothing; every write goes through a transaction (`_plibWrite` and `_plibSetting` in js/product-library-edit.js).

**Links** (Back, reload and a new tab work): `#library[?filters]`, `#library/new[/GROUP]`, `#library/web[/Category[/Sub-category]][?by=tag]`, `#library/tags[/list or /load]`, `#library/missing[/pic|code|fab|colour|sizes|work|chart|trims|season|tags|bars]` (an older `/vendor` opens `/work`), `#library/approve`, `#library/seasons`, `#library/time`, `#library/changes`, `#library/trims[/ITEM][?q=&show=no|size]`, `#library/fill/pic|fab|colour|sizes|work|chart|trims|season|tags`, `#library/p/CODE[/pic|name|fab|sizes|work|chart|trims|season|tags|bars|past|fam]` (a group of the product; none = the first one that is not finished), `#library/p/CODE/SIZE` (Pieces and barcodes, that size marked). A Shopify product with no code uses `shopify-<product_id>`. The file wraps `showPage` and `startApp`; js/pos.js and the others keep their own hashes.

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
work         {printing:{vendor}, embroidery:{vendor}, sublimation:{vendor}, dye:{vendor}}   absent = never answered, {} = no extra work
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

**What a product needs: one list, `_PLIB_CHECKS`**

- Each check has a key, a label, an importance, its group, its field and its words. Important: picture, code, fabric type, colour, sizes, extra work (or "No extra work"; ticked work needs its vendor). Less important: size chart, trims, season, tags, barcodes. The making time always has a value, so it is never missing.
- `plibGaps(it, v)` gives `[{k,label,imp,grp,f,ask}]`, important first. `v` defaults to `_plibView(it)`: typed and suggested values count as filled. The model calls it with `_plibView(it, true)`, only what is saved: `it.miss`, `it.need` (how many important). Cards, Missing details, the grid of colours and the product page all use it. `_plibHas` answers for one check: true, false, or null = not known, never called missing.
- `_plibNeed(it, v)` = the important ones in words. Only approving asks for them, also inside the save (`_plibNext`). Saving never does. What New PO asks for is its own check (docs/claude/po-flow.md).
- A retired product and old stock ask for nothing.

**The product page: one screen, one group at a time**

- `#plib` gets `data-v`: `one` (a product or New product) or `fill`. Then the window is filled and the page itself never scrolls; only a long table (trims, size chart, changes) scrolls inside `#plib-pan`. tests/smoke-layout.js measures every group (`data-fit`) at 1280x720, and more at 1366x768 and 1440x900: a new field has to fit.
- `_PLIB_GRP` is the list of groups: key, importance, name, question, fields. The list on the left (`_plibRail`, `_plibGrpSay`) is the menu, the marks and the summary: "Missing" (important), "Not filled", "Check it" (a suggestion), "Not saved" (typed), "Look at this" (it stopped at the last save), or a tick with the saved value. The headings say what is important; the word is nowhere else on the page. Each group is drawn by `_PLIB_PTS[key]`.
- Changing the group replaces the address, so Back leaves the product. What is typed is a draft and stays.
- "Next" (`_plibNextNow`): saves first when something is typed or suggested in the open group, then the next group that is not finished, then the next product with something missing from the list the person came from (`_plib.list`).
- On a phone the list is one line ("Fabric type, 3 of 12") that opens it.
- A field is a `data-g` element with `data-s`: `need`, `soft`, `bad` or nothing. `_plibMarks` decides, the page draws it, and `_plibMarkNow` keeps it right after each key press without drawing the field again. `_plibSpot(field)` opens its group and puts the cursor in it.

**Choices (js/product-library-fill.js)**

- `_plibPicks(field, it, v)` is the one place that makes the choices of fabric, extra work, sizes, seasons and colour, likely ones first: last PO, the other colours, most used in the category, the rest. Their order never depends on what is chosen now.
- Fabric search: `_plibNorm` ignores capitals, spaces and signs; `_plibNear` finds a name with one or two letters different and shows it first ("Do you mean this one?"). Different numbers (220 and 280) are different fabrics. "Add it as a new one" is only there when the name is not known.
- Suggestions (`v.sug = {field: 'PO-12' or 'the other colours'}`) are chosen on the screen and marked "Not saved yet". Save takes those of the open group only (`_plibTake`). They do not count for Approve on the page until they are saved.

**Fill one by one (`#library/fill/WHAT`, from Missing details)**

- One product and one detail fill the window. One press on a choice saves it and shows the next product at once; the save runs behind it, one after the other (`_plibFillPut`). Keys: 1 to 9 a choice, Enter save and next, S skip, arrows back and next.
- The order: selling now or on an open PO first, best sellers first. Colours of one product that miss the same detail are asked once ("All 5 colours", or only this one, then the others are asked next). A colour with its own value keeps it.
- An answer that could not be saved stays as a draft and is named with Try again (`_plibFS.bad`); when someone else changed it meanwhile, open it to choose.
- Left out: a code with two names, and trims that belong to another product.
- "Fill many at once" is "Change several" on Products, which sets seasons and tags only, so the button is there only for those two.

**Saving (`plibSave(code, approve, all, other, skip)`)**
- One wrong field holds nothing else back. `_plibWrong` names the fields that cannot be saved as typed (a number out of range, an empty name, no size, a barcode that is taken, an unfinished trim line). They stay typed, are marked and come back in `left`; the others are saved. "No" to a question (an odd size chart, retiring with an open PO, the trims of another product) leaves out only that field. A new product is created the same way: what was wrong goes along to its page, still typed.
- What still stops the whole save: no connection, someone else changed the same detail (both are shown), "No" to two names under one code.
- One transaction for one product. It writes only the changed fields, `log`, `updatedAt` and `updatedBy`. Never `code`, `category`, a PO, or anything from Shopify.
- The draft keeps, for each field, the value saved when typing began. If the record now has another value, nothing is saved and both are shown ("Use mine" or "Keep the saved one").
- Drafts: localStorage `groovy-plib-draft:<user>`, kept until Save or Undo, also after a reload.
- A Shopify product with no record gets one on its first save with `category` = the code letters. `tac_categories.nextNumber` moves past it if it was not already.
- A code used for two products asks before its first save, and cannot be ticked in "To approve".
- Approving needs every important detail. It saves the suggestions shown. The approval goes when a save removes the fabric type, the answer on extra work or a vendor; no other save takes it away. An old tick in "To approve" does not count for a product with typed changes. New PO takes its products from here (docs/claude/po-flow.md, "New PO").
- A making time outside 1 to 365 days, or a fabric weight outside 50 to 1500 gsm, is not saved and says why; it is never changed.
- Making time: `leadDays`, else the average of the last 3 finished flow:2 POs of this product (`releasedAt` to `stages.qc.doneAt`, both written by the flow itself), else 10 days + 3 printing + 3 embroidery + 3 sublimation + 4 garment dye (`_PLIB_WORK`). The tag "Sublimation" under "How it is decorated" counts as the sublimation job when extra work has no answer; with "Printed" and no other way of printing it is that one job, not two (`plibPrintTags`, also used by js/stock-plan-data.js). Fewer than 3 finished: the rule. With no answer on extra work the tags (Printed, Embroidered or Patches, Garment dye) say what to add, as New PO and Inventory Intel do. Inventory Intel uses the same number (v531).
- The product page is made of `data-p` parts; `_plibPut` redraws only a part that changed. Typing never redraws; `_plibEdit` marks the part so the next draw takes the typed text.

**New product and codes**
- A draft with the id `new` until Create. It needs a name, a category and one size. Creating asks first if the same name and colour exists.
- One place gives codes. `plibNextCode(letters)` shows the next one: the highest of `articles`, the Shopify copy with its barcodes, the old product list (`products` and `PRODUCT_CATALOG`), POs, `tac_categories.nextNumber` and `_PLIB_FLOOR` (one after the highest number ever used or promised for each code letters; never lower one). `miss` names a list that has not loaded; the library then refuses. The New product page reads the counter itself when a category is chosen (`_plibCount`, one small read, again after a minute) and shows no code until it has it.
- `plibFreeCode(tx, letters)` decides inside the save: it reads the counter and steps past any code in `articles`, `products` or `shopify_articles`. Two people at once get two codes. It gives no code when the POs could not be read.
- When the answer to a save is lost, Firestore runs it again, or the person presses again: the record of the first try is recognised (`_plibTry`), so there is never a second product.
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
- The Claude test login (`claude`, role qa) opens the Product Library to look, through the shared `qaCanLook()` check (`plibCanSee`); `plibCanEdit` and `plibCanTrim` stay false for it, so every write is refused in the code, and the rules refuse QA writes. No rules change was needed: `articles`, `shopify_articles`, `trim_templates`, `products` all carry `isQaRead()`.

**What a PO needs (`trimNeed(items, po)` in js/trims.js, pure)**
- Lines without `bySize`: amount x quantity, rounded up, one answer for each line, as before. tests/trims.test.js runs the store functions from before (tests/fixtures/store-before-trim-sizes.js) beside the present ones.
- Lines with `bySize`: from the PO's pieces by size (`cutQty` once something is cut, else `sizes`; XXL is read as 2XL), added up per store item, rounded up once. The answer carries `bySize:{M:40, XL:12}`.
- The sizes do not add up to the quantity, or there are none: the pieces without a size are counted with the usual item, and `note` says so in words on the Store's screens and in the message to the Store. More sizes than the quantity: the sizes count, also said.
- `trimTake(item, line)` takes each size from its own box of a sized store item, never from another. What a box does not have is short.
- `po_issue_requests` keeps what was counted when the PO was made: by-size lines have `bySize`, after issuing `issuedBySize`; the request has `note` only when there is one. The request keeps its own copy of the list and is counted again from that copy when the draft changes and after the cut (docs/claude/po-trims.md). "Issue against PO" on the Store's Issue Stock page shows the request when the PO has one and sends the person there; without one it counts from today's list, and when that list changed after the PO was made it says what it was and ticks nothing.
- The Store's own form keeps by-size lines as they are and links to the library to change them. A new code for a store item, and an approved exchange, also reach inside the sizes. An approved new total for a by-size line changes that request only.

**Rules**
- A cap (`kind` Headwear, `_plibCap`) needs no trims and no size chart: they are never missing, and the Trims tab leaves it out until it has trims. New PO does not list caps.
- When `articles` did not load, what is not seen is "Not known" for every detail.
- A detail that did not load, or cannot be known, is "Not known". Never 0 and never "Missing" (`it.ok[x]===null`).
- `_plibSame` decides whether two names are one product. The names a product had before it was renamed in the library (`log`, `f:'name'`) count as its own. Different names under one code are shown, never corrected. It can still be wrong when only Shopify was renamed, so the note says so.
- Fabric type and extra work come from the newest PO that is not cancelled and whose name is this product. They are marked "not approved yet" and still count as missing. An old PO's washing copy is read as garment dye.
- A code that is only in the old product list (not in `articles`, not on Shopify) is not shown.

**Reads.** The last copy is kept on the device (`siCache` key `plib2`, cleared at sign-out). Each part loads alone and a failed one is named with Try again.
- First open: `articles` + `shopify_articles` + `inventory_article_meta` + `trim_templates` once each, plus 5 single documents (two are the season and tag lists, read again every 12 hours or on Refresh).
- Later opens: 4 small reads and whatever changed; none within 5 minutes. `shopify_articles` is read again only when its daily stamp moves.
- Everything again after 12 hours or on Refresh. That is also when a deleted article goes.
- Every save of a trim list sets `updatedAt`, so between two full reads only the changed ones are read. If the Store read them less than 12 hours ago (`_storeTplAt`), those are used, plus what changed since.
- `store_items`: the Store's copy when it is loaded, else one read an hour, only on the pages about trims.
- Raees reads `articles`, `shopify_articles` with its stamp, `trim_templates`, the sales totals and `store_items`. Nothing else.

Tests: `tests/product-library.test.js`, `tests/product-library-load.test.js`, `tests/rules-emulator-product-library.js` (by hand: the real save code against `firestore.rules`), `tests/trims.test.js` (the need, the Store), fragments in `tests/smoke-layout.js`, page `library` in the phone and axe smoke tests.

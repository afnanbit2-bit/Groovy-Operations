# Product Library (js/product-library.js, part 1: look only)

One place that shows every product. Page id `library`, only afnan, ammar and mustafa (`plibCanSee`). It writes nothing and logs nothing.

**Links** (Back, reload and a new tab work): `#library`, `#library/web[/Category[/Sub-category]]`, `#library/missing[/pic|code|fab|chart|trims|bars|vendor]`, `#library/p/CODE[/SIZE]`. A Shopify product with no code uses `shopify-<product_id>`. The file wraps `showPage` and `startApp`; js/pos.js and the others keep their own hashes.

**Where each detail comes from** (joined by article code in `_plibModel`)

| Detail | From |
|---|---|
| Code, name, retired | `articles/{CODE}` |
| Shopify state, picture, sizes, barcodes, prices | `shopify_articles/{CODE}`; `variants[SIZE]={variant_id,product_id,sku,barcode,price,also?}`, key `ONE` when there is no size; written daily by netlify/functions/shopify-catalog-sync.js |
| Products with no code | `shopify_sync_meta/articles_rollup.unkeyed_products` |
| Season | `inventory_article_meta/{CODE}` |
| Trims | `trim_templates`, by `productCode` |
| Pieces | `shopify_inventory_snapshots/{Pakistan day}`: what Shopify can sell, not shelf stock |
| Sold in 28 days, colour | `shopify_article_summary/all` |
| Fabric type, extra work, open POs | `allPOs`, already in memory |

Not saved anywhere yet, so they show as missing until part 2: `articles.fabricTypes` (list of names), `articles.sizeChart`. The page also reads `articles.group` and `articles.kind`, which win over the code letters in `_PLIB_KINDS`.

**Rules**
- A detail that did not load, or cannot be known, is "Not known". Never 0 and never "Missing" (`it.ok[x]===null`).
- `_plibSame` decides whether two names are one product. Different names under one code are shown, never corrected. It can be wrong when a product is renamed, so the note says so.
- Fabric type and extra work come from the newest PO that is not cancelled and whose name is this product. They are marked "not approved yet" and still count as missing.
- Vendor: a PO with extra work and no saved vendor is missing; no extra work is "Not needed"; no PO is "Not known".
- A code that is only in the New PO list (not in `articles`, not on Shopify) is not shown.

**Reads.** The last copy is kept on the device (`siCache` key `plib1`, cleared at sign-out). Each part loads alone and a failed one is named with Try again.
- First open: `articles` + `shopify_articles` + `inventory_article_meta` + `trim_templates` once each, plus 3 single documents.
- Later opens: 3 reads and whatever changed; none within 5 minutes. `shopify_articles` is read again only when its daily stamp moves.
- Everything again after 12 hours or on Refresh. That is also when a deleted article goes.
- `trim_templates` has no reliable change time, so it is always read whole.

Tests: `tests/product-library.test.js`, four fragments in `tests/smoke-layout.js`, page `library` in the phone and axe smoke tests.

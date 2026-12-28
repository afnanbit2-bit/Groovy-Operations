# Pattern Hub (removed on 26 Dec 2026)

The section (js/patterns.js, 7 pages, the card on the Dashboard, the row on a PO, the sticker print) is gone. The Product Library took its place. The old text and code are in git: `git show ea53597:docs/claude/pattern-hub.md`, `:PATTERN_HUB_PLAN.md`, `:js/patterns.js`.

**What is still saved, and read by nobody except the backup** (`js/prod-backup.js`; subcollections are not in that file)

| Collection | What |
|---|---|
| `patterns` and `patterns/{id}/revisions` | the paper patterns, their measurements and the record of changes |
| `pattern_slots` | which hook and slot each one hangs on |
| `pom_templates` | the points of measure |
| `pattern_notices` | what cutting was told |
| `settings/pattern_hub` | the switch for POs |

Also left as they are: `patternId` and `needsPattern` on old `articles`, `patternId`, `patternCode` and `patternHook` on old POs, `counters/main.patterns`. Nothing writes them. The rules are unchanged; closing these collections for writing is a later step.
`articles` and `tac_categories` stay in use: they are the Product Library's.

**Where each thing went**

| Was | Now |
|---|---|
| The list of codes, new codes, names, retiring | Product Library. The highest used numbers of the 522 built-in codes are in `_PLIB_FLOOR` |
| Top and bottom pairs | New PO, "Add new product": type `GCO009-T`, then again `GCO009-B` |
| Export of the list | Product Library, Products, "Excel" and "PDF" |
| Run sync now | Product Library, "Read Shopify now" (netlify/functions/shopify-catalog-now-background.js) |
| Codes only on Shopify, not on Shopify, no code, two names | the "Show" list of the Product Library |
| Linking a Shopify product with no code by hand; suggested matches | gone |
| Product list for Production Ops, Standards | `plibArticles()` and `plibArticlesLoad()` in js/product-library.js |
| Pattern on a PO | what is typed, else the saved code and hook (`_poPattern` in js/pos.js) |
| Patterns, hook map, measurements, revisions, notices to cutting, stickers | gone. Old bell messages and `#pattern=` links say "Pattern Hub was removed." (js/shared.js) |

Tests: `tests/pattern-hub-gone.test.js`.

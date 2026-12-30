# The shared data layer (gvd)

One place where Store, fabric and POs are read and saved, so screens show the same figures. Two files, **no screen uses them yet** (later PRs switch screens one at a time, deleting the old code as they go).

- `js/gvd-core.js`: pure (no page, no Firebase). `node`: `require('./js/gvd-core.js')`.
- `js/gvd-io.js`: Firestore. Every function takes an optional last argument `env = {db, collection, doc, getDoc, getDocs, setDoc, query, where, orderBy, limit, runTransaction, now?, catalog?}`; omitted, the page globals are used. Tests pass fakes (`tests/gvd-io.test.js`).
- Tests: `node tests/run.js gvd`. Golden oracles are verbatim copies of `store.js getBalance/getStatus`, `fabric.js _fabAlertLevel` and the `gatepass.js` roll sums.

## Rules the layer settles
- Low-stock default is **200** everywhere (`GVD_STORE_DEFAULT_LOW`). `store.js _thresholdOf` said 500 on main; the sibling branch `origin/claude/fix-store-low-default` (174209a1) settles on 200, and the two must stay equal. An explicit `0` means "never flag".
- A read never turns "could not read" into "nothing there": failures and cache-only answers are `ok:false, rows:null`.
- A save never overwrites a change it did not see: the live doc is read and checked inside the transaction.
- PO stage is `phStageOf` (ph-core.js), never copied; `gvdPoStage` is `null` when ph-core is absent.

## Pure (`gvd-core.js`)
| Function | Example |
|---|---|
| `gvdThresholdOf(item)` | `{}` -> `200`; `{lowStockThreshold:0}` -> `0` |
| `gvdBalance(item)` | `{sizeSpecific:true,sizes:{S:'50',M:70.5}}` -> `120.5`; `null` -> `0` |
| `gvdStockStatus(item)` | `{balance:199}` -> `'amber'`; `{balance:0}` -> `'red'`; `{balance:200}` -> `'green'` |
| `gvdMergeProduct({article,shop,legacy,catalog})` | -> `{code:'GB001',name,image,active,custom,sources:['article','shop','legacy','catalog']}` or `null` |
| `gvdFabricTotals(rolls)` | `[{weight:5},{weight:7.25,status:'reserved'}]` -> `{totalWeight:5,reservedWeight:7.25,rollsCount:1,reservedCount:1}` |
| `gvdFabricLevel(total, levels?)` | `(12)` -> `{label:'Very low',color:'#ea580c',dot:'#ea580c'}`; levels `{t1,t2,t3}`, default 50/25/10 |
| `gvdPoStage(po)` | `{currentStage:'cutting'}` -> `'cutting'` (whatever `phStageOf` says) |
| `gvdCheckExpect(live, expect)` | `({rev:3},{rev:2})` -> `{ok:false,code:'stale',field:'rev'}`; `{ok:true}` otherwise |

**Product precedence** (fixed, per field; the file header says the same):
code `article.code > article.id > shop > legacy > catalog` (upper-cased); name `article.name > shop.title|titles[0] > legacy.name > catalog.name > code` (the `products` doc beats the static `PRODUCT_CATALOG`, as `pos.js getProductCatalog`); image `article.images[0] > shop.img|image`; `active` is false only when `article.active===false`; `sources` is the list of inputs present, in the order article, shop, legacy, catalog.

**`expect`** = `{rev?, updatedAt?, fields?}`. `rev`: live `rev` (none = 0) must equal. `updatedAt`: ms, ISO string or Timestamp. `fields`: `{name: valueSeen}`, deep-equal per field, so another person's change to a field you did not touch passes. A missing live doc fails any given part with `field:'_exists'`.

## Firestore (`gvd-io.js`)
| Function | Input -> output |
|---|---|
| `gvdRead(col, {id?, where?:[[f,op,v]], orderBy?:[f,dir]\|[[f,dir]], limit?, serverOnly?=true}, env?)` | `{ok:true, rows:[{id,...}], fromCache, truncated, err:null}` or `{ok:false, rows:null, fromCache, truncated:false, err:'no connection'}`. `truncated` = a limit was given and that many rows came back. An `id` that does not exist is `ok:true, rows:[]` (server-confirmed). |
| `gvdGetProducts({limit?}, env?)` | reads `articles` + `shopify_articles` (required) + `products` (optional) + `env.catalog`/`PRODUCT_CATALOG`; `{ok:true, products:[merged by code], truncated, missing:[]}` (`missing:['products']` when only that read failed) or `{ok:false, products:null, err, failed:['shopify_articles']}` |
| `gvdGetPos({limit?}, env?)` | `pos` by `ts` desc; `{ok:true, pos:[{...po, gvdStage}], truncated}` or `{ok:false, pos:null, err}` |
| `gvdGetStockSnapshot({limit?}, env?)` | `store_items`; `{ok:true, items:[{...item, gvdBalance, gvdThreshold, gvdStatus}], truncated}` or `{ok:false, items:null, err}` |
| `gvdGetFabric({limit?}, env?)` | `fabric_inventory`; `{ok:true, fabrics:[{...doc, gvdTotals, gvdLevel}], truncated}` (totals recomputed from `rolls`; a doc with no `rolls` keeps its own totals) or `{ok:false, fabrics:null, err}` |
| `gvdSave({col, id, patch, expect?, history?:{col, id?, row}}, env?)` | `{ok:true, rev}` or `{ok:false, code:'stale', field, current}` or `{ok:false, code:'blocked'\|'offline', err}` |

`gvdSave` inside ONE `runTransaction`: read the live doc, `gvdCheckExpect`, then write `patch + {rev: live.rev+1, updatedAt: now}` (merge) and the optional history row (`row + {docCol, docId, rev, at}`, a new doc, auto id unless `history.id`). All reads before writes; nothing is written when the check fails. The patch may not carry `rev` or `updatedAt` (`blocked`). `permission-denied` is `blocked`; `unavailable`/network errors are `offline`. No expect = last write wins (rev still steps).

## Not covered yet
Real Firestore contention/retry behaviour and real error codes (the fake commits once). Old screens still use `getBalance`, `fsSet` etc. until switched; delete them with their tests then.

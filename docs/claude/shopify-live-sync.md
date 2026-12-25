# Shopify live sync (steps 1 to 4 of the plan, 25 Dec 2026)

Hidden and **switched off**. No screen reads it yet. The old Shopify jobs run as before; catalogue job, screens, health check and full
order copies are later steps. Approved plan and simulator: project files `sync-plan/16-final-plan.md` and `sync-plan/sim-final/` (not in this repo).

## Switch
Netlify env var `SX_RUN`, then a redeploy (env changes reach functions only with a new deploy).

| Value | Effect |
|---|---|
| not set, or anything else | every function returns at once: Shopify and Firestore are not touched |
| `probe` | limits check, once in 24 h, about 9 minutes. Writes only `shopify_sync_meta/sx_probe` (and the log). Delete that document to run it again at once |
| `1` | the real run, every 15 minutes, and the night job |

**Turn off:** remove `SX_RUN`, redeploy. The records stay where they are and stop changing; nothing else reads them. Turned on again, it catches up by itself.

## Files
| File | What |
|---|---|
| `netlify/lib/shopify-gql.js` | the Shopify reader: GraphQL queries, waiting for points, repeats, paging. No mutation, no customer field |
| `netlify/lib/sx-count.js` | counting rules, pure functions |
| `netlify/lib/sx-sync.js` | the run, the night job, the repair, the guarded save, the list of allowed records (`WRITES`) |
| `netlify/lib/sx-probe.js` | the limits check |
| `netlify/functions/shopify-sync-background.js` | scheduled `*/15 * * * *` |
| `netlify/functions/shopify-sync-night-background.js` | scheduled 19:50 UTC = 00:50 PKT |
| `netlify/functions/shopify-sync-repair-background.js` | owners' repair, no schedule |
| `tests/shopify-live-sync.test.js`, `tests/sx-fake.js` | `node tests/run.js shopify-live-sync` |

## Records (server only; `z` = gzip JSON, times = seconds, days = PKT)
| Record | Holds |
|---|---|
| `shopify_sync_meta/sync` | the marker: `stock_at`, `orders_to`, `rev`, `v` (versions of stock and pace), `ready`, `day`, `cut`, `bad` (orders that do not add up: 500 kept, 20 asked for again each run), `gone`, `redo`, `redo_to`, `bell`, `note` |
| `shopify_sync_meta/sync_err` | last error and its time (old news when `err_at` is before `stock_at`) |
| `shopify_sync_meta/night` | `last`, `bal` (last balanced cut), `gaps` (days without a closing) |
| `shopify_article_summary/stock` | `z` = {variant: [available, committed, net sold today]} |
| `shopify_article_summary/pace` | `z` = {variant: [net 7, net 30, pace x100, in-stock days found, return rate x1000, first sale, last sale, dry days, too few days]} |
| `shopify_article_daily/day_{date}` | `o` {order: text}, `r` {order: refunds made that day}, `s` {time: stock moves}, `x` OTHER so far |
| `shopify_article_daily/close_{date}` | closing stock at the first good read after midnight |
| `shopify_article_daily/{productId}_{YYYY}` | `yr`, `z` = {variant: {s, c, r, n, b, o, k}} by day of the year; `none_{YYYY}` = deleted items |

- Order text: `[made, updated, flags, [[variant, qty, price, [[type, qty, time]]]]]`. Flags 1 cancelled, 2 exchange, 4 draft order, 8 edited. Types R return, C cancel, N not put back, U unknown.
- `s` sold, `c` cancelled or swapped out, `r` returned, `n` not put back: on the ORDER's day. `b` came back: on its own day. `o` OTHER = stock moves no order explains. `k` closing, empty when unchanged: read it with `closings()`.

## Rules
- Stock is copied, never added up. An order picture replaces the old one. Reading twice changes nothing.
- Every save moves `sync` too and lands only if nobody saved `sync` in between. No locks.
- **No record may have a top-level field `year`**: the old article rollup reads `where year >= ...` in the same collection. It also has arrays called `u`; the night job's number filter on `u` skips them.
- Old rollup ids are `{CODE}_{YYYY}` and `all`; ours are `day_`, `close_`, a product id, `none_`, `stock`, `pace`. `store().commit` refuses any other path.
- The tip item (`43783950991596`) is left out everywhere.

## Firestore indexes: no exemption needed
Firestore cuts an indexed value at 1,500 bytes and still saves the document ("Field values over 1500 bytes are truncated"), it does not
refuse it: https://firebase.google.com/docs/firestore/quotas . The hard limits are 40,000 index entries and 8 MiB of entries a document.
Every key of a map costs 2 entries, so the big lists are ONE gzip field, and a day record has about 2 x (orders + refunds + 96):
under 1,000 today, about 4,500 on a day 10 times as big. We never query the cut fields. The probe writes 2,000 map keys, 20 texts over
1,500 bytes and one packed field to prove it on the live database. If we ever want smaller indexes: `fieldOverrides` in `firestore.indexes.json` for
`shopify_article_daily` fields `o`, `r`, `s`, `x`, `z`, deployed by hand with `firebase deploy --only firestore:indexes`.

## Repair
The counting was wrong since a day: an owner, signed in to the app, runs in the browser console

```js
const idToken=await auth.currentUser.getIdToken();
await fetch('/.netlify/functions/shopify-sync-repair-background',{method:'POST',body:JSON.stringify({idToken,from:'2026-12-20'})})
```

It only sets the marker: the next run reads every order touched since 3 days before, the next night job counts and balances those days again.
`redo` in `shopify_sync_meta/sync` is set while it waits and empty when the night job is done. Not set after a minute = refused (see the function log). Safe to send twice.
The night job leaves a repair for the next night until the runs have read up to the last hour (asked at 00:46 = done a night later). A long one is saved every
2 minutes (`redo_to` = last order day read again) and goes on from there the next try or the next night.

## Not in it, not proven
- One return rate for the whole store (13.4%) and one table for how fast returns arrive, both from the plan. Not per article yet. Money (`rv`, store totals) is not counted yet; the price is kept in the order text.
- `bell` is only a flag: nobody is notified yet.
- An order deleted in Shopify (not cancelled) stays counted. When a size is deleted, its old sales move to `none` the next time the order is read.
- Real Shopify cost and speed, Netlify, and live Firestore are unmeasured until the probe has run.

# Shopify live sync (steps 1 to 4 of the plan, 25 Dec 2026; gaps closed 26 Dec 2026)

Hidden and **switched off**. No screen reads it yet. The old Shopify jobs run as before; catalogue job, screens, health check and full
order copies are later steps. Approved plan and simulator: project files `sync-plan/16-final-plan.md` and `sync-plan/sim-final/` (not in this repo).

## Switch
Netlify env var `SX_RUN`, then a redeploy (env changes reach functions only with a new deploy).

| Value | Effect |
|---|---|
| not set, or anything else | every function returns at once: Shopify and Firestore are not touched |
| `probe` | limits check, once in 24 h, about 9 minutes. Writes only `shopify_sync_meta/sx_probe` (and the log). Delete that document to run it again at once; a record of another version of the check (`v`, `PROBE_V`) does not block it |
| `1` | the real run, every 15 minutes, and the night job. **Only after a probe of the same version shows `order_v2` and `agree` with `out: "ok"`**: a field the job's token may not read stops every run |

**Turn off:** remove `SX_RUN`, redeploy. The records stay where they are and stop changing; nothing else reads them. Turned on again, it catches up by itself.

## Files
| File | What |
|---|---|
| `netlify/lib/shopify-gql.js` | the Shopify reader: GraphQL queries, waiting for points, repeats, paging. No mutation, no customer field |
| `netlify/lib/sx-count.js` | counting rules, pure functions |
| `netlify/lib/sx-sync.js` | the run, the night job, the repair, the guarded save, the list of allowed records (`WRITES`) |
| `netlify/lib/sx-probe.js` | the limits check |
| `netlify/functions/shopify-sync-background.js` | scheduled `*/15 * * * *` |
| `netlify/functions/shopify-sync-night-background.js` | scheduled every hour at :50, due at 00:50 PKT; then the names job (`sx-catalog.js`), tried again alone when only it failed |
| `netlify/functions/shopify-sync-repair-background.js` | owners' repair, no schedule |
| `tests/shopify-live-sync.test.js`, `tests/sx-fake.js` | `node tests/run.js shopify-live-sync` |

## Records (server only; `z` = gzip JSON, times = seconds, days = PKT)
| Record | Holds |
|---|---|
| `shopify_sync_meta/sync` | the marker: `fmt` (2 = format of the order text), `stock_at`, `orders_to`, `rev`, `v` (versions of stock and pace), `ready`, `day`, `cut`, `bad` (orders that do not add up: all kept, 20 asked for again each run), `gone`, `seen` (orders just read, 300 kept) and `seen_full`, `redo`, `redo_to`, `bell`, `note` |
| `shopify_sync_meta/sync_err` | last error and its time (old news when `err_at` is before `stock_at`) |
| `shopify_sync_meta/night` | `last`, `bal` (last balanced cut), `gaps` (days without a closing), `late` {`n`, `worst`, `seen`, `at`} |
| `shopify_sync_meta/names_err` | the names job: `err`, `err_at` (old news when before `ok_at`), `try_at` last try, `ok_at` last good end |
| `shopify_article_summary/names`, `first` | names of the sizes, written by `sx-catalog.js` |
| `shopify_article_summary/stock` | `z` = {variant: [available, committed, net sold today]} |
| `shopify_article_summary/pace` | `z` = {variant: [net 7, net 30, pace x100, in-stock days found, return rate x1000, first sale, last sale, dry days, too few days]} |
| `shopify_article_daily/day_{date}` | `o` {order: text}, `r` {order: refunds and edits made that day}, `s` {time: stock moves}, `x` OTHER so far |
| `shopify_article_daily/close_{date}` | closing stock at the first good read after midnight |
| `shopify_article_daily/{productId}_{YYYY}` | `yr`, `z` = {variant: {s, c, r, n, b, o, k}} by day of the year; `none_{YYYY}` = deleted items |

- Order text: `[made, updated, flags, [[variant, qty, price, [[type, qty, time]], paid, adds]]]`. Flags 1 cancelled, 2 replacement parcel, 4 draft order, 8 edited, 16 original order of an exchange (still format 2: nothing was saved live before bit 16 came). Types R return, C cancel, N not put back, U unknown.
  `paid` = price of one piece after all discounts. `adds` = `[[pieces, time]]` that an edit added later (they are inside `qty`). **Only ever append to a line**: readers take it by position. A line of 4 parts is the first format: same pieces, `paid` unknown (never 0, never the price).
- `r` text: `[[variant, qty, type, time, order day]]`, with type `A` = pieces added by an edit on that day.
- `s` sold, `c` cancelled or swapped out, `r` returned, `n` not put back: on the ORDER's day. `b` came back: on its own day. `o` OTHER = stock moves no order explains. `k` closing, empty when unchanged: read it with `closings()`.

## Rules
- Stock is copied, never added up. An order picture replaces the old one. Reading twice changes nothing.
- A piece added by an edit is **sold on the order's day** and **leaves the stock on the edit's day** (`A`), so OTHER stays empty. The edit time comes from Shopify's `agreements`, one question for each edited order.
  No answer, or a list cut also at 50 = that order waits in `bad` and is asked again; the run goes on. It is never saved without the time: an old `A` in another day would count twice.
- **`bad` is never cut**: the marker moves on past these orders, so an order that is neither saved nor in `bad` would be lost. Nothing stops for them: stock and all other orders are saved as always. Over 500 waiting, each run and the night also write it to `sync_err` with Shopify's last answer to the edit question; the log line has `bad`.
  Once Shopify answers it heals at 20 a run (600 orders = 30 runs, 7.5 hours) and the next night puts the old days right. Room: one id is about 14 bytes and one index entry, so the limit is 40,000 waiting orders (worked out, not tried).
- A `sync` without `fmt` was made by older code: the next run reads everything once more from `first_day`, and closed days are balanced again. Going back to older code and forward again is not seen: run the repair from the first day.
- Every save moves `sync` too and lands only if nobody saved `sync` in between. No locks.
- **No record may have a top-level field `year`**: the old article rollup reads `where year >= ...` in the same collection. It also has arrays called `u`; the night job's number filter on `u` skips them.
- Old rollup ids are `{CODE}_{YYYY}` and `all`; ours are `day_`, `close_`, a product id, `none_`, `stock`, `pace`. `store().commit` refuses any other path.
- The tip item (`43783950991596`) is left out everywhere.

## Exchanges (look at the real orders of 18 Nov to 25 Dec 2026)
| | Replacement parcel, flag 2 | Original order, flag 16 |
|---|---|---|
| Sign | name `EX...` or tag `Exchange_order`; made by the exchange app, price 0 (204 of 209); 5 were made again by staff as a draft order with a price | tag `Exchange`, name `#...`: a normal paid order whose customer later asked for another size |
| Stock | falls 2 to 10 s after the order as a TU **"correction" without an order number**: all 202 lines from 25 Nov on. Looking the stock history up by order id finds nothing; that does not mean the stock stayed | falls at once, reason "purchase" |
| `events()`, OTHER | like any order. Counting them as "takes no stock" would raise OTHER from 1,295 to 1,457 rows in 30 days. A parcel whose stock does not fall, or falls by more than ordered, shows in OTHER | like any order |
| Pace | sold for the new size (real demand, plan section 6) | sold |
| New orders (`ordersOfDay`), money | no; its sale is already in the original order | yes; yes |

**Known double count:** Shopify writes no refund for the old size, so it stays "sold" on the original order while the new size is sold too. At most 209 of 8,137 pieces kept (2.5%).
We leave it: without the new size its demand would be too low, and nothing we save says which piece came back. Do not "fix" it by dropping flag 2 from the pace.

## OTHER of days already closed
- Each night balances the new closings **and every old closing whose window holds a changed day record**, however old: an order that shows 3 h, 25 h or 8 days late, or leaves `bad`, puts the OTHER of its day right in the same night that reads it.
  The window of a closing runs from cut to cut, a few minutes after midnight, so a changed day looks at its own closing and the one before; a day in `gaps` at the last closing before it. Year records with the same numbers are not written.
- An early simulator tried "the last 3 days again each night" and got 66 false rows instead of 2. Cause: a piece added by an edit counted as gone at the ORDER's time, so balancing again after the edit made two false rows. Now type `A` in `r` carries the edit's time, and `events()` goes only by time. **Never count `adds` at the order's time**; the suite holds this break.
- A size deleted in Shopify vanishes from its orders. Its rows on days already balanced are kept, not made again (except in a repair). Before the night changes such a row it asks Shopify if the size still exists, after the orders were read: so a deletion minutes before the night, or during it, is seen too.
  Limit: a day balanced for the first time after the deletion has no old row to keep; when its order was read again without the size, its sold pieces show as OTHER.
- `again` in the log of the night = old closings balanced again, about 30 a night (one read each).

## Night job, late orders, log
- The night job is called every hour and works at the first call from 00:50 PKT on; the others end after a few reads and ask Shopify nothing. A call Netlify skipped, or a night that failed, is made good an hour later. The first one comes within an hour of `ready`.
- Names job: once after each night. When it failed or was stopped, each later hourly call tries **only the names** again (at least 50 minutes apart) until `ok_at` is newer than the night. Done = 4 reads an hour in all, no question to Shopify.
- It reads all changes of the last **50 hours**. With 26 hours, a change shown 2 to 26 h late could fall between two nights and wait until day 8.
- `late_n`, `late_worst` (log of a run): orders read now although their stamp is behind the reach of the run before, worst in seconds. A run looks back 600 s, so this can never show more: 540 or more means the overlap is too small.
  Not counted after a repair, or when `seen` was full (`seen_full`).
- `night.late`: orders the night read whose stamp was already out of the runs' reach while the saved picture was missing or older. `worst` = marker minus stamp in seconds: how far behind it was when found, not how late Shopify was. Must be `n` = 0.
- Log: `[name] start`, then `[name] end {secs, calls, points, waits, fs_secs, ...}`. Counts and seconds only. A start without an end = Netlify stopped the job.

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
- **Returns, measured on real orders (1 Apr to 18 Nov 2026):** the 30-day store total was between 2.3% too low and 6.3% too high; the 3% mark is missed. So the **stock page shows a pace with its range**. The page works it out itself from fields 3 and 4 of a `pace` line; the job neither uses nor saves it.
  Pieces kept in the window (pace x days): 40 and more ±11%, 16 to 39 ±13%, 8 to 15 ±18%, fewer = "too few pieces to say". It covers returns only, not a change in demand. The rate is looked at again by hand every 3 months.
- **Size swaps:** up to 2.5% counted double (see Exchanges).
- **Old stock served at midnight:** when Shopify answers the closing read with a number a few seconds old, that size gets one false OTHER row that day and its opposite the next day (2 rows in 31 simulated days). The sum is right, and balancing again does not change it.
- A change that shows more than 26 h late can miss both nights. Its counts and OTHER are wrong until day 8 (or 35), then right.
- One return rate for the whole store (13.4%) and one table for how fast returns arrive, both from the plan. Not per article yet. Money (`rv`, store totals) is not counted yet; price and paid are kept in the order text.
- Stock is read 250 sizes a page: 3.4 s and 640 points for 2,345 sizes, measured live on 26 Dec 2026 (100 a page: 8.0 s, 1,315 points). The page is halved after a server error.
- The tip item is one fixed number in `sx-count.js`; a new tip product would count as sales.
- `bell` is only a flag: nobody is notified yet.
- An order deleted in Shopify (not cancelled) stays counted. When a size is deleted, its old sales move to `none` the next time the order is read.
- Measured live by the first probe: stock read, one page of orders, token, Firestore guard. Not yet: a whole run, the night, how late orders show in a busy hour.

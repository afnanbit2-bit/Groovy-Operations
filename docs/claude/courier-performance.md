# Couriers section: PostEx and Bridge side by side (Jan 2027)

Courier Performance, section "Couriers": `js/courier-view.js` (prefix `crv`), `css/courier-view.css`. Switch `CRV_ON` in the file: false = the page as before. It reads ONE document when it opens, and by Refresh. It saves nothing. Seen by whoever sees Courier Performance, and by the look-only test login.

## The nightly count
- `netlify/functions/courier-count-background.js`, 05:40 UTC (10:40 in Pakistan), rules in `netlify/lib/courier-core.js` (pure, prefix `crc`).
- Reads `postex_orders` (by `transactionDate`) and `shopify_orders` (by `created_at`), the last 80 days, 140 the first time; live `bridge_parcels`; the originals of exchanges by `order_number`. Each read is checked against the database's own count: fewer = a failed run.
- Why 80: an order can be sent some days after it was placed, so the first 14 days read are not counted; the other 66 make a month's last parcels 35 days old when the month is counted for the last time. Returns settle in 35 days.
- Writes both or none: `postex_sync_meta/couriers` = `{v, at, data}` and `shopify_sync_meta/exchanges` = `{at, p:{exchange order id: original order id}}` (newest 15,000). A failed run writes only `error`, `errorAt`.
- `data` is ONE JSON text: `{start, from, days, cities, still, stillMore, noCourier, missing}`. As fields it would pass Firestore's 40,000 index entries. `days[day][courier]` = `[sent, delivered, refused, later, back, moving, no update, then parcels delivered after 0, 1 ... 20+ days]`; `cities[month][city]` = `[sent, delivered, refused]` (PostEx only). Days and months that left the window keep their last count, 400 days.

## What counts
- Day = pickup, else booking (Bridge: the Shopify fulfilment). Unbooked and cancelled are not parcels. PostEx stages come from `psStage`.
- Bridge parcels booked by TU are only in `shopify_orders.fulfillments`; Shopify never says "returned" for them. Refused = not delivered, order not cancelled, refunded after sending. Sent back later = delivered, refunded after the delivery.
- One order's refund explains ONE parcel: the one the courier says came back; else the undelivered one (on the way back first, then the newest); else the last delivered.
- `refunded_at` on the order is its LATEST refund and can also be money only. That is not told apart.
- No update = moving or on the way back, last status change 14 days ago or more. The first line of `statusHistory` is when we first looked, so it does not count. Shopify's `updated_at` does not count either.
- Return rate = refused / (delivered + sent back later + refused), only parcels sent 35 days ago or more. Under 20 with a result: too few to say.
- An order without the `fulfillments` field is "not known" and is said on the screen, as is a PostEx parcel that Shopify names and `postex_orders` does not have.

Print: `printDocument({type:'courier-list'})`, one courier on a paper. A row opens its order with `olkOpen` (`js/order-lookup.js`). Tests: `courier-count`, `courier-view`.

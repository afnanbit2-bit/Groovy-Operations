# Parcel stage (`js/parcel-stage.js`)

One pure module that says what a PostEx parcel stage is. **Wired (28 Dec 2026, step 1):** the PostEx tab in `js/fulfillment.js` and `js/order-lookup.js` call `psStage` / `PS_STAGES`; `js/parcel-stage.js` loads before both in `index.html`. Project Denim (paused) still has its own `pdPxBucket`; `psToPdBucket` is its faithful copy until that module moves.
Tests: `tests/parcel-stage.test.js` (the Project Denim mapping is copied verbatim into it as the oracle; also the two callers' labels on the live status pairs). The old `olkPostexStage` and `_POSTEX_PIPELINE` / `_postexStageFor` and their adapters (`psToOlkLabel`, `psToPipelineKey`) were deleted in step 1.
Source of the status strings: the regexes of the old functions, `docs/claude/project-denim.md`, `docs/claude/support-lookup.md`, the `tests/ma-*` fixtures, and now one live read (below).

## What it exports
- `psStage(parcel)`: the truth. One key of `PS_STAGES`: `unbooked, booked, picked_up, at_warehouse, in_transit, out_for_delivery, attempted, delivered, out_for_return, returned, cancelled, unknown` (each with a `label` and a `kind`: `pre | transit | delivered | rto | cancelled | unknown`).
- Rules, in order: (1) a terminal STATUS (delivered, return, out for return, cancelled, expired) wins; (2) else a terminal `statusCategory` (delivered, returned, cancelled) wins over a still-moving status; (3) else the in-flight status; (4) else the category (`pending` = unbooked, `in_transit`); (5) else `unknown`. **A delivered parcel never shows late.**
- `psToPdBucket(rawStatusText)` = `pdPxBucket` (js/project-denim.js). Delete with its test when Project Denim calls `psStage`.
- Callers keep their own look: the PostEx tab keeps its bar colours and the label "Unbooked" (`_POSTEX_COLORS`, `_postexLabel`); order-lookup names the stage in its eight labels through `OLK_FROM_PS` / `olkStageOfPostex` (warehouse scan and attempt = In transit, on its way back = Returned, a booking with a pickup date = Picked up).

## Real data read, 28 Dec 2026 (verified: read-only REST read of `postex_orders` as the QA account, fields status / statusCategory / pickup / transaction / delivery dates only, one week of parcels in late Dec 2026; counts are left out on purpose, this repo is public)
Distinct (status, statusCategory) pairs seen:

| status | statusCategory | old pipeline | old order-lookup | new stage |
|---|---|---|---|---|
| Delivered | delivered | delivered | Delivered | delivered |
| Transferred | in_transit | transit | In transit | in_transit |
| Unbooked | pending | unbooked | Not booked | unbooked |
| Delivery En-Route | in_transit | transit | In transit | out_for_delivery |
| In Stock | in_transit | transit | In transit | in_transit |
| Attempted | in_transit | attempted | In transit | attempted |
| Cancelled | cancelled | cancelled | Cancelled | cancelled |
| Return In-Transit | returned | **transit** | Returned | out_for_return |
| Picked | in_transit | warehouse | Picked up | picked_up |
| Return | returned | returned | Returned | returned |

What this settles:
- **Delivered vs not, return vs not, cancelled vs not: the only disagreement is `Return In-Transit` / `returned` (a handful): the old PostEx tab counted it as in flight (in transit); the new stage counts it as a return (kind rto).** Confirmed on real data.
- `Delivery En-Route` (category `in_transit`) is the live out-for-delivery status; no `Out For Delivery` string was seen. The old PostEx tab and order-lookup showed it as plain In transit; both now show Out for delivery (order-lookup test updated).
- `Picked`: the old PostEx tab lumped it into "At warehouse"; it is now its own "Picked up" row.
- **Not seen in that week (still hypothesis, unverified live): `Un-Assigned`, `Unassigned`, `Undelivered`, `Under Verification`, `Expired`, and a status/category contradiction (Delivered + in_transit etc.).** Their rules below stay as chosen; `psStage` was not changed.

## Where the three old mappings disagreed (historic: the olk and pipeline columns describe the deleted functions)
Columns: olk = `olkPostexStage`, pipe = `_postexStageFor`, pd = `pdPxBucket(status)`, canon = `psStage`. Every row below was produced by running the real functions (verified by the test run), not by reading the regexes.

| status | statusCategory | olk | pipe | pd | canon | chosen, and why |
|---|---|---|---|---|---|---|
| Delivery En-Route | in_transit | In transit | transit | out | out_for_delivery | pd's reading: project-denim.md says this is the live "out for delivery" string (no 'Out For Delivery' exists live). olk and pipe lose it as plain transit. |
| En-Route | in_transit | In transit | transit | unmapped | in_transit | plain en-route is just moving; pd has no entry (shows "Unmapped status"). |
| Return In-Transit | in_transit | In transit | transit | returned | out_for_return | on its way back is not "in transit" to the customer. pipe and olk show a returning parcel as in transit (it would count as in flight / late). |
| Return In-Transit | returned | Returned | transit | returned | out_for_return | same; the terminal STATUS wins and says it is still coming back. |
| Under Verification | in_transit | In transit | transit | dispatched | in_transit | no evidence it is an attempt; two of three agree. |
| Attempted / Delivery Under Review | in_transit | In transit | attempted | dispatched | attempted | pipe's finer stage kept; olk and pd fold it into transit / dispatched. |
| Warehouse | in_transit | In transit | warehouse | dispatched | at_warehouse | pipe's stage kept. |
| Picked | in_transit | Picked up | warehouse | dispatched | picked_up | olk is right: picked up is not "at a warehouse"; pipe lumps `picked` with warehouse. |
| Transferred / In Stock | in_transit | In transit | transit | dispatched | in_transit | agreement in substance. |
| Un-Assigned | pending | Not booked | cancelled | other | unbooked | HYPOTHESIS, unverified: nothing says un-assigned is a cancellation; pd calls it not dispatched, olk not booked. Only pipe says cancelled. |
| Unassigned | in_transit | Booked | cancelled | other | unbooked | same; olk's "Booked" comes from the category, not the status. |
| Expired | pending | Not booked | cancelled | other | cancelled | an expired order is cancelled (pipe, pd 'other'); olk reads the category and shows Not booked. |
| Cancelled | pending | Not booked | cancelled | other | cancelled | a cancelled STATUS beats a pending category (olk misses it unless the category is `cancelled`). |
| **Delivered** | **in_transit** (stale) | **Booked** | delivered | delivered | delivered | **olk shows a delivered parcel as "Booked" when the category lags.** Rule: a delivered parcel never shows late; the status wins. |
| Delivered | returned | Returned | delivered | delivered | delivered | status and category contradict; hypothesis, unverified that it occurs. Status wins (rule above). |
| Attempted | delivered | Delivered | attempted | dispatched | delivered | a delivered CATEGORY beats a still-moving status. pipe and pd would show it in flight (late). |
| Under Review | delivered | Delivered | attempted | unmapped | delivered | same. |
| Out For Delivery | delivered | Delivered | ofd | out | delivered | same. |
| Return | delivered | Delivered | returned | returned | returned | a return STATUS beats a delivered category (olk shows Delivered). |
| Return | in_transit | Booked | returned | returned | returned | olk's "Booked" is a category artefact; return is a return. |
| Undelivered | in_transit | Booked | **delivered** | unmapped | attempted | `includes('delivered')` in pipe matches "Undelivered". HYPOTHESIS, unverified that PostEx sends it; the guard is cheap. Same for "Not Delivered". |
| Booked | pending | Not booked | booked | dispatched | booked | status wins over the coarse category (olk lets `pending` win). |
| Unbooked | in_transit | Not booked | unbooked | other | unbooked | agreement. |
| (blank) | in_transit | Booked | transit | unmapped | in_transit | no status text: the category decides. olk calls it Booked only because it has no pickup date. |
| Mystery | in_transit | Booked | transit | unmapped | in_transit | an unknown status with a moving category is in transit. |
| Mystery | (none) | Not booked | transit | unmapped | unknown | pipe guesses "transit" for anything unknown; canon says `unknown` (kind `unknown`, not counted as final) rather than guess. |

Other differences, not in the table: pd matches the whole lower-cased text exactly (so `Delivered.` is unmapped); olk and pipe match substrings. The pipeline `booked` matcher excludes any status containing "un". olk is the only one that reads `orderPickupDate` and `transactionDate`; canon deliberately ignores both (a date is not a stage; PostEx also fills `orderDeliveryDate` on parcels that were never delivered).

## Not verified
Statuses beyond the ten pairs above (7 days only); whether `Un-Assigned`, `Undelivered`, `Under Verification`, `Expired`, or a contradictory status/category pair ever occurs live; the labels (`Not booked` vs `Unbooked`) are a choice. The cash KPIs elsewhere in `js/fulfillment.js` (daily table, COD totals, CPR) still read `statusCategory` directly and were not moved.

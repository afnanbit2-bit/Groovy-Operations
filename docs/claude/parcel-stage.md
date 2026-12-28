# Parcel stage (`js/parcel-stage.js`)

One pure module that says what a PostEx parcel stage is. **Built and tested; NOT wired in** (no script tag, no `sw.js` entry, no caller changed; wiring is a later step).
Tests: `tests/parcel-stage.test.js` (the three old functions are copied verbatim into it as the oracle; every adapter must equal its old function on a 60-row fixture table).
Source of the status strings: the regexes of the three old functions, `docs/claude/project-denim.md` (statuses seen live on 7 Dec 2026), `docs/claude/support-lookup.md`, and the `tests/ma-*` fixtures. **Not read from live PostEx or Firestore in this change.**

## What it exports
- `psStage(parcel)`: the new truth. One key of `PS_STAGES`: `unbooked, booked, picked_up, at_warehouse, in_transit, out_for_delivery, attempted, delivered, out_for_return, returned, cancelled, unknown` (each with a `label` and a `kind`: `pre | transit | delivered | rto | cancelled | unknown`).
- Rules, in order: (1) a terminal STATUS (delivered, return, out for return, cancelled, expired) wins; (2) else a terminal `statusCategory` (delivered, returned, cancelled) wins over a still-moving status; (3) else the in-flight status; (4) else the category (`pending` = unbooked, `in_transit`); (5) else `unknown`. **A delivered parcel never shows late**: no stale `in_transit` category or "Attempted" status can undo a delivery; only a return/cancel status can.
- Adapters, each equal to its old function for every input the old one handled: `psToOlkLabel(parcel)` = `olkPostexStage` (js/order-lookup.js), `psToPipelineKey(parcel)` = `_postexStageFor` (js/fulfillment.js), `psToPdBucket(rawStatusText)` = `pdPxBucket` (js/project-denim.js; takes the raw status text, like the old one). They are faithful PORTS, not derived from `psStage` (the three disagree, so one stage cannot reproduce all three). Delete them and their tests when the callers use `psStage`.

## Where the three old mappings disagree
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
Real PostEx statuses beyond those in the three old functions and project-denim.md; whether `Un-Assigned`, `Undelivered`, or a contradictory status/category pair ever occurs live; the labels (`Not booked` vs `Unbooked`) are a choice. Nothing here has been run against live data.

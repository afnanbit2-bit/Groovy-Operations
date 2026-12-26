/* parcelStage: ONE answer to "what stage is this parcel at?" (plan N4 step 0, fix 25).
   Today three files each answer it their own way and the answers are not the same:
     _POSTEX_PIPELINE / _postexStageFor   js/fulfillment.js   the PostEx tab: 10 keys (unbooked ... cancelled)
     olkPostexStage                       js/order-lookup.js   Support order lookup: 6 stage names
     pdPxBucket                           js/project-denim.js  Project Denim parcels: 7 buckets
   This module classifies a PostEx parcel into one canonical stage and projects it into each of those three vocabularies,
   so a screen asks once and the three old answers stay reproducible. It is NOT wired into any screen yet and the three
   old functions are untouched; tests/parcel-stage.test.js runs all four on a table of real status strings.
   Where the old three DISAGREE with each other, DISAGREEMENTS says which input, what each one answers and what this
   module answers; the test pins every entry (and fails on one that stopped being true). Changing a canonical choice is an
   owner decision, so the entries marked `decision` are listed for the owners in the PR.

   Input: a postex_orders document (or a bare status string): { status, statusCategory, orderPickupDate, transactionDate }.
   Pure: no DOM, no Firestore, no clock. Plain script (one shared global scope: every top-level name is prefixed) that also
   loads under node for the tests. */

const PST_STAGES = ['not_booked', 'booked', 'picked_up', 'at_warehouse', 'in_transit', 'out_for_delivery', 'attempted', 'delivered', 'returning', 'returned', 'cancelled', 'unknown'];

const _pstNorm = v => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');

/* Canonical stage from the PostEx status text alone (no category). Order matters: the specific phrases come first. */
function _pstFromText(s) {
  if (!s) return null;
  if (/unbooked/.test(s)) return 'not_booked';
  if (/cancel|expired|un-?assigned/.test(s)) return 'cancelled';
  if (/out for return|return in-?transit/.test(s)) return 'returning';
  if (/return/.test(s)) return 'returned';
  if (/out for delivery|en-?route/.test(s)) return 'out_for_delivery';      // "Delivery En-Route": see DISAGREEMENTS (decision)
  if (/^delivered$|^delivered /.test(s)) return 'delivered';
  if (/attempt|under review/.test(s)) return 'attempted';
  if (/warehouse/.test(s)) return 'at_warehouse';
  if (/^picked|picked up/.test(s)) return 'picked_up';
  if (/^booked$/.test(s)) return 'booked';
  if (/transit|route|arriv|on the way|dispatch|transfer|in stock|verif/.test(s)) return 'in_transit';
  return null;
}

/* The statusCategory PostEx data carries (pending / in_transit / delivered / returned / cancelled) decides only where the
   text cannot: a terminal category (delivered, returned, cancelled) is final, as order-lookup already treats it. */
function parcelStageOf(p) {
  const x = (p && typeof p === 'object') ? p : { status: p };
  const s = _pstNorm(x.status), cat = _pstNorm(x.statusCategory);
  if (cat === 'cancelled') return 'cancelled';
  if (cat === 'delivered') return 'delivered';
  if (cat === 'returned') return (/out for return|return in-?transit/.test(s)) ? 'returning' : 'returned';
  if (cat === 'pending' || /unbooked/.test(s)) return 'not_booked';
  const t = _pstFromText(s);
  if (t) return t;
  return cat === 'in_transit' ? 'in_transit' : 'unknown';
}

/* The three old vocabularies, derived from the canonical stage. */
const _PST_TO_FULFILLMENT = { not_booked: 'unbooked', booked: 'booked', picked_up: 'warehouse', at_warehouse: 'warehouse', in_transit: 'transit', out_for_delivery: 'ofd', attempted: 'attempted', delivered: 'delivered', returning: 'ofr', returned: 'returned', cancelled: 'cancelled', unknown: 'transit' };
const _PST_TO_ORDER_LOOKUP = { not_booked: 'Not booked', booked: 'Booked', picked_up: 'Picked up', at_warehouse: 'In transit', in_transit: 'In transit', out_for_delivery: 'Out for delivery', attempted: 'In transit', delivered: 'Delivered', returning: 'Returned', returned: 'Returned', cancelled: 'Cancelled', unknown: 'Not booked' };
const _PST_TO_DENIM = { not_booked: 'other', booked: 'dispatched', picked_up: 'dispatched', at_warehouse: 'dispatched', in_transit: 'dispatched', out_for_delivery: 'out', attempted: 'dispatched', delivered: 'delivered', returning: 'returned', returned: 'returned', cancelled: 'other', unknown: 'unmapped' };

/* Plan N3 colour for a delivery stage: cleared (green) = delivered, uncleared (red) = coming back or back, pending (yellow) =
   still moving. Cancelled and unknown have no status colour (null). "Late" needs a due date, which is not a stage: the caller adds it. */
const _PST_TONE = { not_booked: 'pending', booked: 'pending', picked_up: 'pending', at_warehouse: 'pending', in_transit: 'pending', out_for_delivery: 'pending', attempted: 'pending', delivered: 'cleared', returning: 'uncleared', returned: 'uncleared', cancelled: null, unknown: null };

/* Each place where the three old answers differ from each other or from this module, for the input given.
   old = what each old function answers (null = not applicable); stage = what this module answers; decision = an owner choice. */
const PST_DISAGREEMENTS = [
  { id: 'en-route', input: { status: 'Delivery En-Route', statusCategory: 'in_transit' }, old: { fulfillment: 'transit', orderLookup: 'In transit', denim: 'out' }, stage: 'out_for_delivery', decision: true,
    note: 'Denim reads En-Route as out for delivery (it records that no "Out For Delivery" string exists live); the PostEx tab and order lookup call it in transit. This module follows Denim, so two screens would change their answer.' },
  { id: 'return-in-transit', input: { status: 'Return In-Transit', statusCategory: 'returned' }, old: { fulfillment: 'transit', orderLookup: 'Returned', denim: 'returned' }, stage: 'returning', decision: false,
    note: 'The PostEx tab matches "transit" before "return", so a parcel on its way BACK shows as in transit (and not in its Returned or Out for return counts). A bug in that matcher; the other two agree.' },
  { id: 'status-without-category-unbooked-vs-booked', input: { status: 'Booked' }, old: { fulfillment: 'booked', orderLookup: 'Not booked', denim: 'dispatched' }, stage: 'booked', decision: false,
    note: 'Order lookup calls a "Booked" status Not booked when the record has no statusCategory and no transactionDate; the sync always writes a category, so this only shows with an incomplete record.' },
  { id: 'unknown-status', input: { status: 'Weird New Status' }, old: { fulfillment: 'transit', orderLookup: 'Not booked', denim: 'unmapped' }, stage: 'unknown', decision: true,
    note: 'A status nobody has seen: the PostEx tab files it as in transit, order lookup as Not booked, Denim as unmapped (shown, counted separately). This module says unknown and never guesses; its projections keep the PostEx tab and Denim answers and give order lookup Not booked.' },
  { id: 'dispatched-text', input: { status: 'Dispatched', statusCategory: 'in_transit' }, old: { fulfillment: 'transit', orderLookup: 'In transit', denim: 'unmapped' }, stage: 'in_transit', decision: false,
    note: 'Denim has no entry for "Dispatched" (its map is exact strings), so it shows an unmapped status where the other two show in transit.' },
  { id: 'arrived-at-warehouse', input: { status: 'Arrived at Warehouse', statusCategory: 'in_transit' }, old: { fulfillment: 'warehouse', orderLookup: 'In transit', denim: 'unmapped' }, stage: 'at_warehouse', decision: false,
    note: 'Same as above for a status that only contains "warehouse": Denim has the exact string "Warehouse" only.' },
  { id: 'stale-category', input: { status: 'Delivered', statusCategory: 'in_transit' }, old: { fulfillment: 'delivered', orderLookup: 'Booked', denim: 'delivered' }, stage: 'delivered', decision: false,
    note: 'Text and category contradict (synthetic input; the sync derives one from the other). Order lookup lets the category lead and does not recognise the text, so it says Booked. This module trusts a terminal text.' },
];

const parcelStage = {
  STAGES: PST_STAGES,
  stage: parcelStageOf,
  toFulfillment: st => _PST_TO_FULFILLMENT[st],
  toOrderLookup: st => _PST_TO_ORDER_LOOKUP[st],
  toDenimBucket: st => _PST_TO_DENIM[st],
  tone: st => (_PST_TONE[st] === undefined ? null : _PST_TONE[st]),
  DISAGREEMENTS: PST_DISAGREEMENTS,
};
if (typeof module !== 'undefined' && module.exports) module.exports = parcelStage;

/* parcelStage (js/parcel-stage.js): one answer to "what stage is this parcel", checked against the three answers in use today.
   Plain node. The three old functions are loaded from their own files, untouched:
     fulfillment  _postexStageFor + _POSTEX_PIPELINE  (js/fulfillment.js, cut out of the source and run in a vm)
     orderLookup  olkPostexStage                      (js/order-lookup.js, require)
     denim        pdPxBucket + PD_PX_MAP              (js/project-denim.js, cut out and run in a vm)
   1 TABLE      real PostEx status strings (the ones the repo's own comments and docs list as seen live) and the category the sync
                writes with each: every old function must equal its projection of the module, except where DISAGREEMENTS says so
   2 DISAGREE   every DISAGREEMENTS entry is still true today (each old answer and the module's), and nothing disagrees unlisted
   3 TONE       green / yellow / red for a stage (plan N3)
   4 SHAPE      the module's own invariants and the source guards */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ps = require(path.join(ROOT, 'js', 'parcel-stage.js'));
const olk = require(path.join(ROOT, 'js', 'order-lookup.js'));

function cut(file, startRe, endRe) {
  const s = read(file), a = s.search(startRe);
  if (a < 0) throw new Error('start not found in ' + file + ': ' + startRe);
  const m = s.slice(a).search(endRe);
  if (m < 0) throw new Error('end not found in ' + file + ': ' + endRe);
  return s.slice(a, a + m);
}
const ctx = {};
vm.createContext(ctx);
vm.runInContext(cut('js/fulfillment.js', /const _POSTEX_PIPELINE=\[/, /function _postexPipeline\(/) + ';this.ful=_postexStageFor;', ctx);
vm.runInContext(cut('js/project-denim.js', /const PD_PX_MAP=\{/, /\/\/ "#221384" -> /) + ';this.den=pdPxBucket;', ctx);

const old = x => ({ fulfillment: ctx.ful(x), orderLookup: olk.olkPostexStage(x), denim: ctx.den(x.status) });
const mine = x => { const st = ps.stage(x); return { stage: st, fulfillment: ps.toFulfillment(st), orderLookup: ps.toOrderLookup(st), denim: ps.toDenimBucket(st) }; };
const J = JSON.stringify;

/* [status, statusCategory]. Statuses: the ones named "seen" in js/project-denim.js (7 Dec 2026), docs/claude/project-denim.md and
   js/order-lookup.js comments, plus the other strings the three matchers know. The category is what the sync writes for them. */
const TABLE = [
  ['Unbooked', 'pending'], ['Booked', 'in_transit'], ['Picked', 'in_transit'], ['Transferred', 'in_transit'], ['In Stock', 'in_transit'],
  ['Attempted', 'in_transit'], ['Under Verification', 'in_transit'], ['Delivery En-Route', 'in_transit'], ['Out For Delivery', 'in_transit'],
  ['Delivered', 'delivered'], ['Return', 'returned'], ['Return In-Transit', 'returned'], ['Out For Return', 'returned'], ['Returned', 'returned'],
  ['Cancelled', 'cancelled'], ['Expired', 'cancelled'], ['Un-Assigned', 'cancelled'], ['Unassigned', 'cancelled'],
  ['Delivery Under Review', 'in_transit'], ['Warehouse', 'in_transit'],
  // not in Denim's exact map, so they exercise the disagreements
  ['Arrived at Warehouse', 'in_transit'], ['Dispatched', 'in_transit'],
  // partial documents and odd input
  ['Booked', undefined], ['Weird New Status', undefined], ['Delivered', 'in_transit'],
];

module.exports = async function () {
  const s = suite('parcel-stage');

  s.section('1 table: each old function equals the module projected into its words');
  const unexpected = [];
  TABLE.forEach(([status, statusCategory]) => {
    const x = statusCategory === undefined ? { status } : { status, statusCategory };
    const o = old(x), m = mine(x);
    const listed = ps.DISAGREEMENTS.find(d => J(d.input) === J(x));
    ['fulfillment', 'orderLookup', 'denim'].forEach(k => {
      const label = (status + ' / ' + (statusCategory || 'no category')).padEnd(34) + k.padEnd(12);
      if (o[k] === m[k]) { s.ok(label + o[k], true); return; }
      const ok = !!listed && listed.old[k] === o[k] && listed.stage === m.stage;
      if (!ok) unexpected.push(label + 'old ' + o[k] + ', module ' + m[k]);
      s.ok(label + 'old ' + o[k] + ' / module ' + m[k] + ' (listed)', ok);
    });
  });
  s.ok('no unlisted disagreement', unexpected.length === 0, unexpected.join('; '));

  s.section('2 every DISAGREEMENTS entry is still true, and is in the table');
  ps.DISAGREEMENTS.forEach(d => {
    const o = old(d.input), m = mine(d.input);
    s.ok(d.id + ': old answers are as listed', J(o) === J(d.old), J(o));
    s.ok(d.id + ': module answer is ' + d.stage, m.stage === d.stage, m.stage);
    s.ok(d.id + ': the table has this input', TABLE.some(([status, cat]) => J(cat === undefined ? { status } : { status, statusCategory: cat }) === J(d.input)));
    s.ok(d.id + ': the three old answers are not one answer', new Set(Object.values(d.old).map(v => String(v).toLowerCase().replace(/[^a-z]/g, ''))).size > 1);
    s.ok(d.id + ': has a note', typeof d.note === 'string' && d.note.length > 20);
  });
  s.ok('the owner decisions are the two that change what a screen shows', ps.DISAGREEMENTS.filter(d => d.decision).map(d => d.id).sort().join() === 'en-route,unknown-status');

  s.section('3 tone (plan N3: green cleared, yellow pending, red uncleared)');
  s.eq('delivered is cleared', ps.tone('delivered'), 'cleared');
  s.eq('returned is uncleared', ps.tone('returned'), 'uncleared');
  s.eq('on its way back is uncleared', ps.tone('returning'), 'uncleared');
  ['not_booked', 'booked', 'picked_up', 'at_warehouse', 'in_transit', 'out_for_delivery', 'attempted'].forEach(st => s.eq(st + ' is pending', ps.tone(st), 'pending'));
  s.eq('cancelled has no status colour', ps.tone('cancelled'), null);
  s.eq('unknown has no status colour', ps.tone('unknown'), null);

  s.section('4 shape');
  s.ok('every stage has a projection in all three words and a tone', ps.STAGES.every(st => ps.toFulfillment(st) && ps.toOrderLookup(st) && ps.toDenimBucket(st) && ps.tone(st) !== undefined));
  s.ok('every projection lands on a key the old code has', ps.STAGES.every(st =>
    /'(unbooked|booked|warehouse|transit|ofd|attempted|delivered|ofr|returned|cancelled)'/.test("'" + ps.toFulfillment(st) + "'") &&
    ['Not booked', 'Booked', 'Picked up', 'In transit', 'Out for delivery', 'Delivered', 'Returned', 'Cancelled'].indexOf(ps.toOrderLookup(st)) > -1 &&
    ['dispatched', 'out', 'delivered', 'returned', 'other', 'unmapped'].indexOf(ps.toDenimBucket(st)) > -1));
  s.eq('a bare status string works', ps.stage('Delivered'), 'delivered');
  s.eq('case and spacing are ignored', ps.stage('  out  for DELIVERY '), 'out_for_delivery');
  s.eq('null input is unknown', ps.stage(null), 'unknown');
  s.eq('empty object is unknown', ps.stage({}), 'unknown');
  s.eq('a terminal category beats the text', ps.stage({ status: 'Booked', statusCategory: 'delivered' }), 'delivered');
  s.eq('an unknown text with an in_transit category is in transit', ps.stage({ status: 'Mystery', statusCategory: 'in_transit' }), 'in_transit');
  s.eq('an unknown text with no category stays unknown (never guessed)', ps.stage({ status: 'Mystery' }), 'unknown');
  const src = read('js/parcel-stage.js');
  s.ok('no em dash in the module', src.indexOf('\u2014') < 0);
  s.ok('the module reads no DOM, Firestore, clock or network', !/document\.|window\.|getDoc|Date\.|fetch\(|localStorage/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
  s.ok('the three old files are not changed by this module (no reference to it from them)', ['js/fulfillment.js', 'js/order-lookup.js', 'js/project-denim.js'].every(f => !/parcelStage/.test(read(f))));
  s.ok('script tag in index.html', /<script src="\/js\/parcel-stage\.js\?v=/.test(read('index.html')));
  s.ok('precache entry in sw.js', /'\/js\/parcel-stage\.js'/.test(read('sw.js')));

  return s;
};

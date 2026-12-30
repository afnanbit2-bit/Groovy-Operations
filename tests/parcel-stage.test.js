/* js/parcel-stage.js: the one definition of a PostEx parcel stage (docs/claude/parcel-stage.md).
   Held: each adapter equals the OLD function it replaces, on a fixture table of real-looking PostEx statuses and categories (the old functions are copied VERBATIM below
   as the oracle: when a caller is swapped, nothing changes); the canonical psStage is fixed per fixture, always one key of PS_STAGES, and a delivered parcel never shows late.
   NOT proved: that the status strings are all the strings PostEx can send (they come from the three old regexes, the docs and the test fixtures, not from a live read). */
'use strict';
const path=require('path');
const {suite,ROOT}=require('./harness');
const PS=require(path.join(ROOT,'js/parcel-stage.js'));

/* ---- ORACLE: the three old mappings, copied verbatim. Do not edit; delete with the adapters once the callers use psStage. ---- */
// js/order-lookup.js
function olkPostexStage(x) {
  x = x || {};
  const cat = String(x.statusCategory || '').toLowerCase();
  const st = String(x.status || '').toLowerCase();
  if (cat === 'cancelled') return 'Cancelled';
  if (cat === 'delivered') return 'Delivered';
  if (cat === 'returned') return 'Returned';
  if (cat === 'pending' || /unbooked/.test(st)) return 'Not booked';
  if (/out for delivery/.test(st)) return 'Out for delivery';
  if (/en-?route|warehouse|attempt|under review|transit|arriv|dispatch|transfer|in stock|verif/.test(st)) return 'In transit';
  if (x.orderPickupDate || /pick/.test(st)) {
    // PostEx statuses seen live after pickup: Transferred, In Stock, Attempted, Under Verification, Delivery En-Route (all in_transit).
    // Only "Picked" itself means picked up and not yet moving; any other in_transit status after a pickup date is In transit.
    if (cat === 'in_transit' && st && !/pick|book/.test(st)) return 'In transit';
    return 'Picked up';
  }
  return x.transactionDate || cat === 'in_transit' ? 'Booked' : 'Not booked';
}
// js/fulfillment.js
const _POSTEX_PIPELINE=[
  {key:'unbooked', label:'Unbooked',         kind:'pre',      color:'#9CA3AF', match:s=>s.includes('unbooked')},
  {key:'booked',   label:'Booked',           kind:'transit',  color:'#94A3B8', match:s=>s.includes('booked')&&!s.includes('un')},
  {key:'warehouse',label:'At warehouse',     kind:'transit',  color:'#CA8A04', match:s=>s.includes('warehouse')||s.includes('picked')},
  {key:'transit',  label:'In transit',       kind:'transit',  color:'#B47512', match:s=>s.includes('transit')||s.includes('route')||s.includes('arrived')||s.includes('on the way')||s.includes('dispatch')},
  {key:'ofd',      label:'Out for delivery', kind:'transit',  color:'#D97706', match:s=>s.includes('out for delivery')},
  {key:'attempted',label:'Attempted',        kind:'transit',  color:'#EA580C', match:s=>s.includes('attempt')||s.includes('under review')},
  {key:'delivered',label:'Delivered',        kind:'delivered',color:'#14532D', match:s=>s.includes('delivered')},
  {key:'ofr',      label:'Out for return',   kind:'rto',      color:'#B91C1C', match:s=>s.includes('out for return')},
  {key:'returned', label:'Returned',         kind:'rto',      color:'#7B1F2A', match:s=>s.includes('return')&&!s.includes('out for')},
  {key:'cancelled',label:'Cancelled',        kind:'cancelled',color:'#4B5563', match:s=>s.includes('cancel')||s.includes('expired')||s.includes('un-assigned')||s.includes('unassigned')},
];
function _postexStageFor(o){
  const raw=String(o.status||'').toLowerCase();
  const hit=_POSTEX_PIPELINE.find(x=>x.match(raw));
  if(hit)return hit.key;
  const cat=o.statusCategory;                     // fallback by coarse category
  return cat==='pending'?'unbooked':cat==='in_transit'?'transit':cat==='delivered'?'delivered':cat==='returned'?'returned':cat==='cancelled'?'cancelled':'transit';
}
// js/project-denim.js
const PD_PX_MAP={ // lower-case raw PostEx transactionStatus -> bucket. Raw values seen in postex_orders on 7 Dec 2026 are marked (seen).
  'booked':'dispatched','picked':'dispatched','transferred':'dispatched','in stock':'dispatched','warehouse':'dispatched','attempted':'dispatched','under verification':'dispatched','delivery under review':'dispatched', // Picked/Transferred/In Stock/Attempted/Under Verification (seen): in the courier's hands, raw status shown as the sub-label
  'delivery en-route':'out','out for delivery':'out', // Delivery En-Route (seen; there is no 'Out For Delivery' string in the live data)
  'delivered':'delivered', // (seen)
  'return':'returned','return in-transit':'returned','out for return':'returned','returned':'returned', // Return, Return In-Transit (seen)
  'unbooked':'other','cancelled':'other','expired':'other','un-assigned':'other','unassigned':'other' // Unbooked, Cancelled (seen): not dispatched
};
function pdPxBucket(raw){
  const k=String(raw==null?'':raw).trim().toLowerCase().replace(/\s+/g,' ');
  if(!k)return'unmapped';
  return Object.prototype.hasOwnProperty.call(PD_PX_MAP,k)?PD_PX_MAP[k]:'unmapped';
}
/* ---- end of oracle ---- */

const PICK='2026-12-01T10:00:00+0500',BOOK='2026-11-30T09:00:00+0500';
// [status, statusCategory, extra fields, expected canonical stage]
const F=[
  ['Unbooked','pending',{},'unbooked'],
  ['Unbooked','in_transit',{},'unbooked'],
  ['Booked','in_transit',{transactionDate:BOOK},'booked'],
  ['Booked','pending',{transactionDate:BOOK},'booked'],
  ['Picked','in_transit',{orderPickupDate:PICK,transactionDate:BOOK},'picked_up'],
  ['Picked','in_transit',{},'picked_up'],
  ['Picked','pending',{},'picked_up'],
  ['Transferred','in_transit',{orderPickupDate:PICK},'in_transit'],
  ['In Stock','in_transit',{orderPickupDate:PICK},'in_transit'],
  ['Attempted','in_transit',{orderPickupDate:PICK},'attempted'],
  ['Under Verification','in_transit',{orderPickupDate:PICK},'in_transit'],
  ['Delivery En-Route','in_transit',{orderPickupDate:PICK},'out_for_delivery'],
  ['En-Route','in_transit',{orderPickupDate:PICK},'in_transit'],
  ['Out For Delivery','in_transit',{},'out_for_delivery'],
  ['Out for Delivery','delivered',{},'delivered'],
  ['Delivery Under Review','in_transit',{orderPickupDate:PICK},'attempted'],
  ['Under Review','delivered',{},'delivered'],
  ['Attempted','delivered',{},'delivered'],
  ['Warehouse','in_transit',{},'at_warehouse'],
  ['At Warehouse','in_transit',{orderPickupDate:PICK},'at_warehouse'],
  ['Arrived at Destination','in_transit',{},'in_transit'],
  ['Dispatched','in_transit',{},'in_transit'],
  ['On the way','in_transit',{},'in_transit'],
  ['In Transit','in_transit',{},'in_transit'],
  ['Delivered','delivered',{orderPickupDate:PICK},'delivered'],
  ['Delivered','in_transit',{},'delivered'],
  ['Delivered','pending',{},'delivered'],
  ['Delivered','',{},'delivered'],
  ['  DELIVERED ','delivered',{},'delivered'],
  ['Delivered','returned',{},'delivered'],
  ['Undelivered','in_transit',{},'attempted'],
  ['Not Delivered','in_transit',{},'attempted'],
  ['Return','returned',{},'returned'],
  ['Return','in_transit',{},'returned'],
  ['Return','delivered',{},'returned'],
  ['Return In-Transit','in_transit',{},'out_for_return'],
  ['Return In-Transit','returned',{},'out_for_return'],
  ['Out For Return','in_transit',{},'out_for_return'],
  ['Returned','returned',{},'returned'],
  ['Returned To Shipper','returned',{},'returned'],
  ['Cancelled','cancelled',{},'cancelled'],
  ['Cancelled','pending',{},'cancelled'],
  ['Expired','cancelled',{},'cancelled'],
  ['Expired','pending',{},'cancelled'],
  ['Un-Assigned','pending',{},'unbooked'],
  ['Unassigned','in_transit',{},'unbooked'],
  ['','pending',{},'unbooked'],
  ['','in_transit',{transactionDate:BOOK},'in_transit'],
  ['','in_transit',{},'in_transit'],
  ['','delivered',{},'delivered'],
  ['','returned',{},'returned'],
  ['','cancelled',{},'cancelled'],
  ['','',{},'unknown'],
  ['','',{transactionDate:BOOK},'unknown'],
  ['','',{orderPickupDate:PICK},'unknown'],
  ['Mystery Status','in_transit',{},'in_transit'],
  ['Mystery Status','',{},'unknown'],
  ['Mystery Status','lost',{},'unknown'],
  ['Mystery Status','pending',{},'unbooked'],
  ['Mystery Status','delivered',{},'delivered'],
  [null,null,{},'unknown'],
  [undefined,'delivered',{},'delivered'],
  ['Delivery   En-Route','in_transit',{},'out_for_delivery']
];
const mk=f=>{const o=Object.assign({},f[2]);if(f[0]!==undefined)o.status=f[0];if(f[1]!==undefined)o.statusCategory=f[1];return o;};
const label=f=>JSON.stringify(f[0])+' / '+JSON.stringify(f[1])+(Object.keys(f[2]).length?' +'+Object.keys(f[2]).join(','):'');

module.exports=async function(){
  const s=suite('parcel-stage');

  s.section('fixture table');
  s.ok('at least 40 fixtures',F.length>=40,F.length);

  s.section('adapters equal the old functions, fixture by fixture');
  F.forEach(f=>{
    const o=mk(f);
    s.eq('olk label   '+label(f),PS.psToOlkLabel(o),olkPostexStage(o));
    s.eq('pipeline key '+label(f),PS.psToPipelineKey(o),_postexStageFor(o));
    s.eq('pd bucket   '+label(f),PS.psToPdBucket(o.status),pdPxBucket(o.status));
  });
  s.section('adapters: inputs the old functions handled besides a normal document');
  s.eq('olk label of null',PS.psToOlkLabel(null),olkPostexStage(null));
  s.eq('olk label of undefined',PS.psToOlkLabel(undefined),olkPostexStage(undefined));
  s.eq('olk label of {}',PS.psToOlkLabel({}),olkPostexStage({}));
  s.eq('pipeline key of {}',PS.psToPipelineKey({}),_postexStageFor({}));
  s.eq('pd bucket of null',PS.psToPdBucket(null),pdPxBucket(null));
  s.eq('pd bucket of undefined',PS.psToPdBucket(undefined),pdPxBucket(undefined));
  s.eq('pd bucket of 0',PS.psToPdBucket(0),pdPxBucket(0));
  Object.keys(PD_PX_MAP).forEach(k=>{
    s.eq('pd bucket of map key '+k,PS.psToPdBucket(k),pdPxBucket(k));
    s.eq('pd bucket of map key upper-cased with spaces '+k,PS.psToPdBucket('  '+k.toUpperCase().replace(/ /g,'   ')+' '),pdPxBucket('  '+k.toUpperCase().replace(/ /g,'   ')+' '));
  });
  ['Ordered','Hold','Lost','Picked Up','Booked ','Delivered.'].forEach(k=>s.eq('pd bucket of '+JSON.stringify(k),PS.psToPdBucket(k),pdPxBucket(k)));
  _POSTEX_PIPELINE.forEach(st=>s.ok('pipeline keys equal the PS adapter output keys: '+st.key,['unbooked','booked','warehouse','transit','ofd','attempted','delivered','ofr','returned','cancelled'].indexOf(st.key)>-1));

  s.section('canonical psStage');
  F.forEach(f=>s.eq('stage '+label(f),PS.psStage(mk(f)),f[3]));
  s.eq('psStage(null)',PS.psStage(null),'unknown');
  s.eq('psStage()',PS.psStage(),'unknown');
  s.eq('psStage({})',PS.psStage({}),'unknown');
  s.ok('PS_STAGES keys are unique',new Set(PS.PS_STAGES.map(x=>x.key)).size===PS.PS_STAGES.length);
  s.ok('every stage has a label and a known kind',PS.PS_STAGES.every(x=>x.label&&PS.PS_KINDS.indexOf(x.kind)>-1));
  s.ok('psStage always returns a key of PS_STAGES',F.every(f=>PS.PS_STAGES.some(x=>x.key===PS.psStage(mk(f)))));
  s.eq('psStageInfo of an unknown key is the unknown stage',PS.psStageInfo('nope').key,'unknown');
  s.eq('psStageInfo delivered kind',PS.psStageInfo('delivered').kind,'delivered');
  s.ok('PS_STAGES is frozen',Object.isFrozen(PS.PS_STAGES)&&Object.isFrozen(PS.PS_STAGES[0]));

  s.section('a delivered parcel never shows late');
  const sayDelivered=f=>/delivered/i.test(f[1]||'')||/^\s*delivered\s*$/i.test(f[0]||'');
  const sayOther=f=>/return|cancel|expired/i.test(f[0]||'');
  F.filter(f=>sayDelivered(f)&&!sayOther(f)).forEach(f=>
    s.eq('terminal kind '+label(f),PS.psStageInfo(PS.psStage(mk(f))).kind,'delivered'));
  F.filter(f=>sayDelivered(f)&&!sayOther(f)).forEach(f=>
    s.ok('not in flight '+label(f),PS.PS_FLIGHT_KINDS.indexOf(PS.psStageInfo(PS.psStage(mk(f))).kind)<0));
  s.ok('a stale in_transit category cannot undo a Delivered status',PS.psStage({status:'Delivered',statusCategory:'in_transit'})==='delivered');
  s.ok('a still-moving status cannot undo a delivered category',PS.psStage({status:'Attempted',statusCategory:'delivered'})==='delivered');
  s.ok('a return status beats a delivered category',PS.psStage({status:'Return',statusCategory:'delivered'})==='returned');
  s.ok('Undelivered is not delivered',PS.psStage({status:'Undelivered',statusCategory:'in_transit'})==='attempted');

  s.section('psTone: cleared / uncleared / pending');
  const T=require(path.join(ROOT,'js/parcel-stage.js'));
  s.ok('delivered is cleared',T.psTone('delivered')==='cleared');
  s.ok('returned and out_for_return are uncleared',T.psTone('returned')==='uncleared'&&T.psTone('out_for_return')==='uncleared');
  s.ok('moving stages are pending',['unbooked','booked','picked_up','in_transit','out_for_delivery','attempted'].every(k=>T.psTone(k)==='pending'));
  s.ok('cancelled and unknown have no tone',T.psTone('cancelled')===null&&T.psTone('unknown')===null&&T.psTone(null)===null);

  s.section('the module is pure');
  const src=require('fs').readFileSync(path.join(ROOT,'js/parcel-stage.js'),'utf8');
  s.ok('no DOM, Firebase or window reference',!/\b(document|window|firebase|getDocs?|localStorage)\b/.test(src.replace(/\/\*[\s\S]*?\*\//g,'')));
  return s;
};

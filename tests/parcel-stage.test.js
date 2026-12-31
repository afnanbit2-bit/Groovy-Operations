/* js/parcel-stage.js: the one definition of a PostEx parcel stage (docs/claude/parcel-stage.md).
   Held: psToPdBucket equals the old Project Denim function (copied VERBATIM below as the oracle); the canonical psStage is fixed per fixture, always one key of PS_STAGES,
   a delivered parcel never shows late; and the two callers (js/fulfillment.js PostEx tab, js/order-lookup.js) name the stages through psStage with the labels they showed before.
   Fixtures marked (live) are statuses and categories read from postex_orders on 28 Dec 2026 (one week of documents). Others are hypotheses, unverified live. */
'use strict';
const path=require('path');
const {suite,ROOT}=require('./harness');
const PS=require(path.join(ROOT,'js/parcel-stage.js'));

/* ---- ORACLE: the old Project Denim mapping, copied verbatim. Do not edit; delete with psToPdBucket once project-denim.js calls psStage. (The order-lookup and fulfillment oracles went with their functions; the callers use psStage.) ---- */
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
  ['Delivered','delivered',{orderPickupDate:PICK},'delivered'],   // (live)
  ['Delivery En-Route','in_transit',{orderPickupDate:PICK},'out_for_delivery'],   // (live)
  ['Return In-Transit','returned',{orderPickupDate:PICK},'out_for_return'],   // (live)
  ['Return','returned',{orderPickupDate:PICK},'returned'],   // (live)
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

  s.section('psToPdBucket equals the old Project Denim function, fixture by fixture');
  F.forEach(f=>{
    const o=mk(f);
    s.eq('pd bucket   '+label(f),PS.psToPdBucket(o.status),pdPxBucket(o.status));
  });
  s.section('psToPdBucket: inputs the old function handled besides a normal document');
  s.eq('pd bucket of null',PS.psToPdBucket(null),pdPxBucket(null));
  s.eq('pd bucket of undefined',PS.psToPdBucket(undefined),pdPxBucket(undefined));
  s.eq('pd bucket of 0',PS.psToPdBucket(0),pdPxBucket(0));
  Object.keys(PD_PX_MAP).forEach(k=>{
    s.eq('pd bucket of map key '+k,PS.psToPdBucket(k),pdPxBucket(k));
    s.eq('pd bucket of map key upper-cased with spaces '+k,PS.psToPdBucket('  '+k.toUpperCase().replace(/ /g,'   ')+' '),pdPxBucket('  '+k.toUpperCase().replace(/ /g,'   ')+' '));
  });
  ['Ordered','Hold','Lost','Picked Up','Booked ','Delivered.'].forEach(k=>s.eq('pd bucket of '+JSON.stringify(k),PS.psToPdBucket(k),pdPxBucket(k)));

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

  s.section('callers: the PostEx tab and order-lookup name stages through psStage');
  const ful=require('fs').readFileSync(path.join(ROOT,'js/fulfillment.js'),'utf8');
  const olk=require(path.join(ROOT,'js/order-lookup.js'));
  s.ok('fulfillment.js has no private stage list or matcher left',!/_POSTEX_PIPELINE|_postexStageFor|_POSTEX_FLIGHT_KINDS/.test(ful));
  s.ok('fulfillment.js counts parcels with psStage',/const k=psStage\(o\)/.test(ful));
  s.ok('order-lookup.js has no olkPostexStage left',!/olkPostexStage/.test(require('fs').readFileSync(path.join(ROOT,'js/order-lookup.js'),'utf8')));
  const idx=require('fs').readFileSync(path.join(ROOT,'index.html'),'utf8');
  const at=f=>idx.indexOf('<script src="/js/'+f+'?');
  s.ok('index.html loads parcel-stage.js before fulfillment.js and order-lookup.js',at('parcel-stage.js')>-1&&at('parcel-stage.js')<at('fulfillment.js')&&at('parcel-stage.js')<at('order-lookup.js'));
  // order-lookup labels for every live pair, as the screen showed them before the swap
  [['Delivered','delivered','Delivered'],['Transferred','in_transit','In transit'],['In Stock','in_transit','In transit'],['Delivery En-Route','in_transit','Out for delivery'],
   ['Attempted','in_transit','In transit'],['Picked','in_transit','Picked up'],['Unbooked','pending','Not booked'],['Cancelled','cancelled','Cancelled'],
   ['Return In-Transit','returned','On the way back'],['Return','returned','Returned']].forEach(r=>
    s.eq('order-lookup label (live) '+r[0]+' / '+r[1],olk.olkStageOfPostex({status:r[0],statusCategory:r[1],orderPickupDate:PICK}),r[2]));
  s.eq('order-lookup: a delivered parcel with a stale in_transit category is Delivered, not Booked',olk.olkStageOfPostex({status:'Delivered',statusCategory:'in_transit',transactionDate:BOOK}),'Delivered');
  s.eq('order-lookup: Undelivered is not Delivered',olk.olkStageOfPostex({status:'Undelivered',statusCategory:'in_transit',orderPickupDate:PICK}),'In transit');
  s.eq('order-lookup: no status, no category, a booking date = Booked',olk.olkStageOfPostex({transactionDate:BOOK}),'Booked');
  s.eq('order-lookup: nothing = Not booked',olk.olkStageOfPostex({}),'Not booked');
  s.eq('order-lookup: null = Not booked',olk.olkStageOfPostex(null),'Not booked');
  s.ok('every PS stage has an order-lookup label',PS.PS_STAGES.every(x=>x.key==='unknown'||!!olk.OLK_FROM_PS[x.key]));

  s.section('the PostEx tab: every figure counts by STAGE and they agree with each other');
  {
    const {loadApp}=require('./harness');
    const a=loadApp({files:['js/parcel-stage.js','js/fulfillment.js'],currentPage:'fulfillment'});
    // [status, category, cod, extra] : 2 Delivered (one with a stale category), 1 Return, 2 Return In-Transit (category returned and in_transit), 3 moving, 1 Unbooked, 1 Cancelled
    const P=[['Delivered','delivered',1000],['Delivered','in_transit',200],['Return','returned',300],['Return In-Transit','returned',400],['Return In-Transit','in_transit',50],
      ['Delivery En-Route','in_transit',10],['In Stock','in_transit',20],['Attempted','in_transit',30],['Unbooked','pending',5],['Cancelled','cancelled',7]]
      .map((r,i)=>({trackingNumber:'T'+i,status:r[0],statusCategory:r[1],cod:r[2],dispatched:true,orderPickupDate:'2026-12-01T10:00:00+0500',cprNumber_1:'C'+i}));
    a.run('postexOrders='+JSON.stringify(P)+';_postexIdxCache=null;1');
    const ov=a.run('_postexOverview()');
    s.eq('overview: delivered counts the stale-category Delivered too',ov.delivered,2);
    s.eq('overview: Returned is stage returned only',ov.returned,1);
    s.eq('overview: on the way back is its own figure',ov.back,2);
    s.eq('overview: in flight = moving + unbooked',ov.in_transit+ov.pending,4);
    s.eq('overview: COD in flight excludes delivered and the parcels coming back',ov.codInTransit,10+20+30+5);
    s.eq('overview: COD collected counts the stale-category Delivered',ov.codDelivered,1200);
    const html=a.run('_renderPostexOverview()');
    s.ok('overview shows the On the way back tile',/On the way back/.test(html));
    a.run('_postexPipeMode="all";1');
    const pipe=a.run('_renderPostexPipeline()');
    const kpi=l=>{const m=pipe.replace(/\s+/g,' ').match(new RegExp(l+'</div> <div[^>]*>([^<]*)<'));return m&&m[1];};
    s.eq('pipeline: In flight now',kpi('In flight now'),'4');
    s.eq('pipeline: Returned is stage returned only',kpi('Returned'),'1');
    s.eq('pipeline: On the way back',kpi('On the way back'),'2');
    const cod=a.run('_postexCOD()');
    s.eq('COD tab: collected includes the stale-category Delivered',cod.collected,1200);
    s.eq('COD tab: still to collect = the pipeline COD in flight',cod.inflight,65);
    s.eq('COD tab: COD lost to returns keeps the parcels still coming back (money as before)',cod.lost,300+400+50);
    s.eq('COD tab: returned count names both',cod.returnedN,3);
    const cp=a.run('_postexCPRs()');
    s.eq('CPR tab: eligible = delivered + returns (incl. coming back)',cp.eligible,5);
    const day=a.run('_postexDayIndex()');const d=day['2026-12-01'];
    s.eq('daily table: delivered / returned / unresolved',[d.delivered,d.returned,d.inTransit].join('/'),'2/1/7');
    s.ok('fulfillment.js reads no statusCategory any more',!/statusCategory/.test(ful.replace(/\/\/.*$/gm,'')));
  }
  s.section('order lookup: an order with several parcels shows the least advanced open one; the label parcel is by stage');
  {
    const mk=(id,st,cat)=>({id,x:{orderRefNumber:'#1',trackingNumber:id,status:st,statusCategory:cat,orderPickupDate:PICK,transactionDate:BOOK}});
    const ps=olk.olkParcels({}, [mk('A','Delivered','delivered'),mk('B','Delivery En-Route','in_transit'),mk('C','In Stock','in_transit')]);
    s.eq('three parcels, three stages',ps.live.map(p=>p.stage).join(','),'Delivered,Out for delivery,In transit');
    s.eq('order stage = least advanced open parcel',olk.olkOrderStage({},ps.live),'In transit');
    const ps2=olk.olkParcels({}, [mk('A','Delivered','in_transit'),mk('B','Unbooked','pending')]);
    s.eq('a Delivered parcel with a stale category is live and Delivered; the Unbooked label is hidden',ps2.live.map(p=>p.stage).join(',')+' '+ps2.hidden.length,'Delivered 1');
    const ps3=olk.olkParcels({}, [mk('A','Un-Assigned','in_transit')]);
    s.eq('an un-assigned parcel is a label (hidden) whatever its category',ps3.live.length+' '+ps3.hidden.length,'0 1');
    const ps4=olk.olkParcels({}, [mk('A','Booked','pending')]);
    s.eq('a Booked parcel with category pending is live (the stage says booked)',ps4.live.length,1);
  }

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

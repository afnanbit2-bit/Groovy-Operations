/* parcel-stage.js: what a PostEx parcel STAGE is, in one place. Pure: no page, no Firebase, no session. Prefix ps / PS_.
   On the page it is a plain script; in node: require('./js/parcel-stage.js'). Details and the disagreement table: docs/claude/parcel-stage.md.
   Input is a postex_orders document (or anything with the same fields): { status, statusCategory, orderPickupDate, transactionDate }.

   psStage(parcel)  THE new truth: one key of PS_STAGES. Rules, in order:
     1. a terminal STATUS (delivered / return / out for return / cancelled / expired) wins;
     2. else a terminal statusCategory (delivered / returned / cancelled) wins over a still-moving status: a delivered parcel never shows late;
     3. else the in-flight status; 4. else the category (pending, in_transit); 5. else 'unknown'.
   The three adapters below are NOT derived from psStage. They reproduce the three older mappings exactly (the three disagree with each other),
   so callers can be swapped with zero behaviour change first and moved to psStage deliberately later. DELETE the adapters (and their tests) once
   js/fulfillment.js (_POSTEX_PIPELINE), js/order-lookup.js (olkPostexStage) and js/project-denim.js (pdPxBucket) call psStage. */

const PS_STAGES=Object.freeze([
  Object.freeze({key:'unbooked',        label:'Not booked',       kind:'pre'}),
  Object.freeze({key:'booked',          label:'Booked',           kind:'transit'}),
  Object.freeze({key:'picked_up',       label:'Picked up',        kind:'transit'}),
  Object.freeze({key:'at_warehouse',    label:'At warehouse',     kind:'transit'}),
  Object.freeze({key:'in_transit',      label:'In transit',       kind:'transit'}),
  Object.freeze({key:'out_for_delivery',label:'Out for delivery', kind:'transit'}),
  Object.freeze({key:'attempted',       label:'Attempted',        kind:'transit'}),
  Object.freeze({key:'delivered',       label:'Delivered',        kind:'delivered'}),
  Object.freeze({key:'out_for_return',  label:'Out for return',   kind:'rto'}),
  Object.freeze({key:'returned',        label:'Returned',         kind:'rto'}),
  Object.freeze({key:'cancelled',       label:'Cancelled',        kind:'cancelled'}),
  Object.freeze({key:'unknown',         label:'Unknown',          kind:'unknown'})
]);
const PS_KINDS=Object.freeze(['pre','transit','delivered','rto','cancelled','unknown']);
const PS_FLIGHT_KINDS=Object.freeze(['pre','transit']);   // not final: the parcel is still moving (or not yet booked)
function psStageInfo(key){return PS_STAGES.find(s=>s.key===key)||PS_STAGES[PS_STAGES.length-1];}
function psIsFinalKind(kind){return kind==='delivered'||kind==='rto'||kind==='cancelled';}

const _psLow=v=>String(v==null?'':v).trim().toLowerCase().replace(/\s+/g,' ');
// A raw PostEx status text -> a stage key, or '' when the text says nothing we know. First hit wins; the order is the rule.
function _psFromStatus(st){
  if(!st)return'';
  if(/cancel|expired/.test(st))return'cancelled';
  if(/un-?assigned/.test(st)||/unbooked/.test(st))return'unbooked';
  if(/out for return|return in-?transit/.test(st))return'out_for_return';
  if(/return/.test(st))return'returned';
  if(/undelivered|not delivered/.test(st))return'attempted';
  if(/delivered/.test(st))return'delivered';
  if(/out for delivery|delivery en-?route/.test(st))return'out_for_delivery';
  if(/attempt|under review/.test(st))return'attempted';
  if(/booked/.test(st))return'booked';
  if(/pick/.test(st))return'picked_up';
  if(/warehouse/.test(st))return'at_warehouse';
  if(/transit|route|arriv|dispatch|on the way|transfer|in stock|verif/.test(st))return'in_transit';
  return'';
}
function psStage(parcel){
  const x=parcel||{};
  const st=_psLow(x.status),cat=_psLow(x.statusCategory);
  const s=_psFromStatus(st);
  if(s&&psIsFinalKind(psStageInfo(s).kind))return s;                      // 1: a terminal status
  if(cat==='delivered'||cat==='returned'||cat==='cancelled')return cat;   // 2: a terminal category over a still-moving status
  if(s)return s;                                                          // 3: the in-flight status
  if(cat==='pending')return'unbooked';                                    // 4: the coarse category
  if(cat==='in_transit')return'in_transit';
  return'unknown';
}

/* ---- adapter 1: the old olkPostexStage (js/order-lookup.js): the label order-lookup shows. Same input (a postex_orders document), same output. ---- */
function psToOlkLabel(x){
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
    if (cat === 'in_transit' && st && !/pick|book/.test(st)) return 'In transit';
    return 'Picked up';
  }
  return x.transactionDate || cat === 'in_transit' ? 'Booked' : 'Not booked';
}

/* ---- adapter 2: the old _POSTEX_PIPELINE / _postexStageFor (js/fulfillment.js): the pipeline key. Keys: unbooked booked warehouse transit ofd attempted delivered ofr returned cancelled. ---- */
const _PS_PIPE=[
  ['unbooked', s=>s.includes('unbooked')],
  ['booked',   s=>s.includes('booked')&&!s.includes('un')],
  ['warehouse',s=>s.includes('warehouse')||s.includes('picked')],
  ['transit',  s=>s.includes('transit')||s.includes('route')||s.includes('arrived')||s.includes('on the way')||s.includes('dispatch')],
  ['ofd',      s=>s.includes('out for delivery')],
  ['attempted',s=>s.includes('attempt')||s.includes('under review')],
  ['delivered',s=>s.includes('delivered')],
  ['ofr',      s=>s.includes('out for return')],
  ['returned', s=>s.includes('return')&&!s.includes('out for')],
  ['cancelled',s=>s.includes('cancel')||s.includes('expired')||s.includes('un-assigned')||s.includes('unassigned')]
];
function psToPipelineKey(o){
  o=o||{};
  const raw=String(o.status||'').toLowerCase();
  const hit=_PS_PIPE.find(x=>x[1](raw));
  if(hit)return hit[0];
  const cat=o.statusCategory;
  return cat==='pending'?'unbooked':cat==='in_transit'?'transit':cat==='delivered'?'delivered':cat==='returned'?'returned':cat==='cancelled'?'cancelled':'transit';
}

/* ---- adapter 3: the old pdPxBucket + PD_PX_MAP (js/project-denim.js): the Project Denim bucket. Input is the RAW STATUS TEXT (not the document), as before.
   Buckets: dispatched out delivered returned other unmapped. ---- */
const _PS_PD_MAP={
  'booked':'dispatched','picked':'dispatched','transferred':'dispatched','in stock':'dispatched','warehouse':'dispatched','attempted':'dispatched','under verification':'dispatched','delivery under review':'dispatched',
  'delivery en-route':'out','out for delivery':'out',
  'delivered':'delivered',
  'return':'returned','return in-transit':'returned','out for return':'returned','returned':'returned',
  'unbooked':'other','cancelled':'other','expired':'other','un-assigned':'other','unassigned':'other'
};
function psToPdBucket(raw){
  const k=String(raw==null?'':raw).trim().toLowerCase().replace(/\s+/g,' ');
  if(!k)return'unmapped';
  return Object.prototype.hasOwnProperty.call(_PS_PD_MAP,k)?_PS_PD_MAP[k]:'unmapped';
}

/* Status colour for a stage (the kit's cleared / uncleared / pending): delivered is cleared (green), a parcel coming back or back is
   uncleared (red), anything still moving or not yet booked is pending (yellow); cancelled and unknown carry no status colour (null).
   Carried over from the earlier parcel-stage.js that PR 245 added to main; one module now answers both questions. */
function psTone(stage){
  const k=_psKey(stage);
  if(k==='delivered')return'cleared';
  if(k==='out_for_return'||k==='returned')return'uncleared';
  if(k==='cancelled'||k==='unknown'||!k)return null;
  return'pending';
}
function _psKey(v){return v&&typeof v==='object'?v.key:v;}

if(typeof module!=='undefined'&&module.exports)module.exports={PS_STAGES,PS_KINDS,PS_FLIGHT_KINDS,psStage,psStageInfo,psIsFinalKind,psToOlkLabel,psToPdBucket,psToPipelineKey,psTone};

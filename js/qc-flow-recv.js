/* QC flow: Fulfilment's receiving COUNT against a booked STN (Jan 2027). PURE LOGIC ONLY. Names qcfr / QCFR_. Classic script, loaded after js/qc-flow.js.
   Nothing here runs at load, reads the clock, touches the database or any screen; future code calls it. Not wired. Unaffected by the switch qcFlowV1.
   stock_transfers status stays 'booked' for ever: the state is DERIVED (qcfrState) from the count / close / void records, never written to the STN.
   Record shapes (plain objects, no nested arrays; lines is a flat list of flat objects):
     count {stn, lines:[{a:productCode, z:size, booked, counted}], reason, by, at}
     close {stn, of, by, role, reason, at}        void {stn, of, by, reason, at}        (of = qcfrKey of the count it refers to)
   Depends on qc-flow.js: QCF_REASON_MIN, qcfHasRole, qcfUserKey, qcfNextCloser. */
const QCFR_REASON_MIN=(typeof QCF_REASON_MIN==='number')?QCF_REASON_MIN:5;
const QCFR_RECEIVER='umair';   // the fulfilment login (as WHR_PILOT_USERS / isFulfil() in the rules); owners may count too

function qcfrReasonOk(reason){return typeof reason==='string'&&reason.trim().length>=QCFR_REASON_MIN;}
function qcfrCanCount(user){
  const k=(typeof user==='string')?user.trim().toLowerCase().replace(/@groovy\.op$/,''):'';
  return k===QCFR_RECEIVER||qcfHasRole(user,'owner');
}
// availableRoles (optional): roles of people reachable now; then only the first role of the chain that has someone may close (qcfNextCloser).
function qcfrCanClose(user,availableRoles){
  const mine=qcfRolesOf(user);
  if(Array.isArray(availableRoles)){const next=qcfNextCloser(availableRoles);return next!==null&&mine.indexOf(next)>-1;}
  return qcfNextCloser(mine)!==null;
}
function qcfrKey(rec){return rec&&typeof rec==='object'?String(rec.by)+'@'+String(rec.at):'';}
function _qcfrStnProblem(stn){
  if(!stn||typeof stn!=='object')return'No such transfer (STN).';
  if(stn.status!=='booked')return'This transfer is not booked, so it cannot be counted.';
  if(typeof stn.id!=='string'||!stn.id)return'The transfer has no id.';
  if(!Array.isArray(stn.items))return'The transfer has no sizes.';
  return'';
}
// Per size: booked (from the STN), counted (from counts {size:qty}; a booked size left out counts as 0), diff = counted - booked. A size only in counts is extra (booked 0).
function qcfrCount(stn,counts){
  const booked={},order=[],c=(counts&&typeof counts==='object')?counts:{};
  ((stn&&Array.isArray(stn.items))?stn.items:[]).forEach(function(it){
    const s=String(it.size);if(!(s in booked)){booked[s]=0;order.push(s);}
    booked[s]+=Number(it.qty)||0;
  });
  const extra=[];
  Object.keys(c).forEach(function(s){if(!(s in booked)){extra.push(s);order.push(s);booked[s]=0;}});
  let tb=0,tc=0,short=false,over=false;
  const lines=order.map(function(s){
    const b=booked[s],n=(s in c)?Number(c[s]):0,d=n-b;
    tb+=b;tc+=n;if(d<0)short=true;if(d>0)over=true;
    return{size:s,booked:b,counted:n,diff:d,flag:d<0?'short':d>0?'over':'exact',extra:extra.indexOf(s)>-1};
  });
  return{lines:lines,booked:tb,counted:tc,diff:tc-tb,short:short,over:over,exact:!short&&!over,extra:extra};
}
function qcfrBuildCount(stn,counts,reason,by,at){
  const bad=_qcfrStnProblem(stn);if(bad)return{ok:false,error:bad};
  if(!counts||typeof counts!=='object'||Array.isArray(counts))return{ok:false,error:'Enter the counted pieces per size.'};
  const ks=Object.keys(counts);
  for(let i=0;i<ks.length;i++){const n=counts[ks[i]];if(typeof n!=='number'||!Number.isInteger(n)||n<0)return{ok:false,error:'Size '+ks[i]+': the count must be a whole number, 0 or more.'};}
  if(!by||typeof by!=='string')return{ok:false,error:'Who counted is missing.'};
  if(typeof at!=='number'||!isFinite(at))return{ok:false,error:'The time is missing.'};
  const r=qcfrCount(stn,counts),why=(typeof reason==='string')?reason.trim():'';
  if(!r.exact&&!qcfrReasonOk(reason))return{ok:false,error:'The count differs from the booked pieces: a reason of at least '+QCFR_REASON_MIN+' characters is needed.'};
  return{ok:true,record:{stn:stn.id,lines:r.lines.map(function(l){return{a:String(stn.productCode||''),z:l.size,booked:l.booked,counted:l.counted};}),reason:r.exact?'':why,by:by,at:at},result:r};
}
function _qcfrDiffers(rec){return!!rec&&Array.isArray(rec.lines)&&rec.lines.some(function(l){return l.counted!==l.booked;});}
const QCFR_NONE='none';   // the key of the close of a note nothing arrived for
function qcfrBuildCloseNone(stnId,by,role,reason,at){
  if(typeof stnId!=='string'||!stnId)return{ok:false,error:'No transfer to close.'};
  if(!qcfrReasonOk(reason))return{ok:false,error:'A reason of at least '+QCFR_REASON_MIN+' characters is needed to close a transfer nothing arrived for.'};
  if(typeof role!=='string'||qcfNextCloser([role])!==role)return{ok:false,error:'Only the QC manager, Operations Manager or an owner may close a transfer nothing arrived for.'};
  if(!by||typeof by!=='string'||typeof at!=='number')return{ok:false,error:'Who closed and when are needed.'};
  return{ok:true,close:{stn:stnId,of:QCFR_NONE,by:by,role:role,reason:reason.trim(),at:at}};
}
function qcfrBuildClose(record,by,role,reason,at){
  if(!record||typeof record!=='object'||typeof record.stn!=='string')return{ok:false,error:'No count to close.'};
  if(!_qcfrDiffers(record))return{ok:false,error:'This count is exact: it is received already, nothing to close.'};
  if(!qcfrReasonOk(reason))return{ok:false,error:'A reason of at least '+QCFR_REASON_MIN+' characters is needed to close.'};
  if(typeof role!=='string'||qcfNextCloser([role])!==role)return{ok:false,error:'Only the QC manager, Operations Manager or an owner may close a short or over count.'};
  if(!by||typeof by!=='string'||typeof at!=='number')return{ok:false,error:'Who closed and when are needed.'};
  return{ok:true,close:{stn:record.stn,of:qcfrKey(record),by:by,role:role,reason:reason.trim(),at:at}};
}
function qcfrVoid(record,by,reason,at){
  if(!record||typeof record!=='object'||typeof record.stn!=='string')return{ok:false,error:'No count to void.'};
  if(!qcfrReasonOk(reason))return{ok:false,error:'A reason of at least '+QCFR_REASON_MIN+' characters is needed to void.'};
  if(!by||typeof by!=='string'||typeof at!=='number')return{ok:false,error:'Who voided and when are needed.'};
  return{ok:true,void:{stn:record.stn,of:qcfrKey(record),by:by,reason:reason.trim(),at:at}};
}
function _qcfrList(x){return Array.isArray(x)?x:(x&&typeof x==='object'?[x]:[]);}
// Full answer: {state, count (latest non-void count or null), conflict, counts (how many non-void), hides (see below)}.
function qcfrStateInfo(stn,counts,close,voidDoc){
  const id=stn&&stn.id,voids=_qcfrList(voidDoc).filter(function(v){return v.stn===id;}),voided={};
  voids.forEach(function(v){voided[v.of]=true;});
  const live=_qcfrList(counts).filter(function(c){return c&&c.stn===id&&!voided[qcfrKey(c)];}).sort(function(x,y){return x.at-y.at;});
  if(!live.length){
    // nothing arrived: the QC manager closed the note with no count (a close whose `of` is 'none')
    if(_qcfrList(close).some(function(k){return k.stn===id&&k.of===QCFR_NONE;}))return{state:'closed',count:null,conflict:false,counts:0,hides:false,none:true};
    return{state:voids.length?'void':'awaiting',count:null,conflict:false,counts:0,hides:false};
  }
  const last=live[live.length-1];
  const conflict=live.length>1&&live.some(function(c){return JSON.stringify(c.lines)!==JSON.stringify(last.lines);});
  let state;
  if(!_qcfrDiffers(last))state='received';
  else if(_qcfrList(close).some(function(k){return k.stn===id&&k.of===qcfrKey(last);}))state='closed';
  else{const o=last.lines.some(function(l){return l.counted>l.booked;});state=o&&!last.lines.some(function(l){return l.counted<l.booked;})?'received_over':'received_short';}
  // hides: the newest count matches the booking, but an earlier count that still stands was short or over, nobody closed it, and the newest count was not made looking at it (its `after` is the id of the newest count
  // its page had seen: a count made on a page that was opened before the other one names none, and a deliberate count again names the count it replaces).
  const ai=last.after?live.map(function(c){return c.id;}).indexOf(last.after):-1;
  const hides=state==='received'&&live.slice(0,-1).some(function(c,n){return _qcfrDiffers(c)&&n>ai&&!_qcfrList(close).some(function(k){return k.stn===id&&k.of===qcfrKey(c);});});
  return{state:state,count:last,conflict:conflict,counts:live.length,hides:hides};
}
function qcfrState(stn,counts,close,voidDoc){return qcfrStateInfo(stn,counts,close,voidDoc).state;}
// STNs still waiting: booked and not yet received or closed (awaiting, void, received_short, received_over).
function qcfrOpen(stns,counts,closes,voids){
  return _qcfrList(stns).filter(function(s){
    if(!s||s.status!=='booked')return false;
    const st=qcfrState(s,counts,closes,voids);return st!=='received'&&st!=='closed';
  }).map(function(s){return{id:s.id,state:qcfrState(s,counts,closes,voids)};});
}

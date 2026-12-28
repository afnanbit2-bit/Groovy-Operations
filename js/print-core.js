/* ─────────────────────────────────────────────────────────────────────────
   js/print-core.js — the PRINTING vertical's PURE core (design of 28 Dec 2026).

   No DOM, no Firestore, no clock. Plain objects in, plain objects out, inputs never mutated. Money is whole rupees,
   pieces are whole numbers. A guarded module.exports at the foot lets node require it.

   What lives here once: which rate applies to a print (article rate first, technique x tier grid as the fallback,
   NO rate means no rate — never 0), what we expect to pay, the per-size ledger (sent = good + rework + rejected +
   missing), the job status derived from dates and that ledger, claims against the printer (rejects at garment cost,
   missing pieces after a grace, rework free), the bill with claims netted only once accepted, and rate card checks.

   Globals are pjc / _pjc / PJC_ prefixed (classic scripts share one lexical scope).
   ───────────────────────────────────────────────────────────────────────── */

const PJC_TIERS=Object.freeze([1,2,3,4]);
const PJC_STATES=Object.freeze(['closed','rework','missing','unchecked']);
const PJC_STATUSES=Object.freeze(['sent','late','received','checked','rework','closed']);
// Claim states: only these two are netted off a bill. Everything else is shown, never netted.
const PJC_NETTED=Object.freeze(['accepted','settled']);
const PJC_VOID=Object.freeze(['withdrawn','void','rejected']);

function _pjcInt(v){return typeof v==='number'&&Number.isInteger(v)&&isFinite(v);}
function _pjcMoney(v){return _pjcInt(v)&&v>=0;}
function _pjcObj(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function _pjcCode(v){return String(v==null?'':v).trim().toUpperCase();}
function _pjcKey(v){return String(v==null?'':v).trim().toLowerCase();}
function _pjcDayOk(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00Z');
  return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
}
function _pjcDayAdd(s,n){
  const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);
}

/* ── 1. The rate for one print on one day ───────────────────────────────── */
function pjcRateFor(card,q,day){
  const none=function(reason){return{rate:null,source:'none',version:(card&&card.version!==undefined)?card.version:null,reason:reason};};
  if(!_pjcObj(card))return none('No rate card for this printer.');
  if(!_pjcObj(q))return none('Say which article, technique and tier to price.');
  const hasDay=_pjcDayOk(day);
  if(day!==undefined&&day!==null&&!hasDay)return none('The day must be YYYY-MM-DD.');
  if(hasDay&&card.validFrom&&day<card.validFrom)return none('The rate card starts on '+card.validFrom+', after '+day+'.');
  const ver=card.version!==undefined?card.version:null;
  const code=_pjcCode(q.article);
  let articleNote='';
  if(code&&_pjcObj(card.articles)){
    const k=Object.keys(card.articles).filter(function(x){return _pjcCode(x)===code;});
    if(k.length){
      const a=card.articles[k[0]];
      if(_pjcObj(a)){
        const early=hasDay&&a.validFrom&&day<a.validFrom,late=hasDay&&a.validTo&&day>a.validTo;
        if(early||late)articleNote='Article '+code+' has no rate on '+day+'. ';
        else if(_pjcMoney(a.rate)&&a.rate>0)return{rate:a.rate,source:'article',version:ver,reason:'Article rate for '+code+'.'};
        else articleNote='Article '+code+' has no usable rate on the card. ';
      }
    }
  }
  // Grid: a fallback for a NEW design with no article rate yet.
  const tier=q.tier,place=q.placements===undefined?1:q.placements;
  if(!_pjcObj(card.grid)||!q.technique)return none(articleNote+'No article rate'+(q.technique?' and no grid on the card.':' and no technique to use the grid.'));
  if(PJC_TIERS.indexOf(tier)<0)return none(articleNote+'Tier must be 1 to 4 to use the grid.');
  if(!_pjcInt(place)||place<1)return none(articleNote+'Placements must be a whole number, 1 or more.');
  const tk=Object.keys(card.grid).filter(function(x){return _pjcKey(x)===_pjcKey(q.technique);});
  if(!tk.length||!_pjcObj(card.grid[tk[0]]))return none(articleNote+'No grid rate for technique "'+q.technique+'".');
  const base=card.grid[tk[0]][tier];
  if(!_pjcMoney(base)||base<=0)return none(articleNote+'No grid rate for '+q.technique+' tier '+tier+'.');
  const add=card.addPlacement===undefined?0:card.addPlacement;
  if(!_pjcMoney(add))return none(articleNote+'The extra-placement charge on the card is not a whole rupee amount.');
  return{rate:base+add*(place-1),source:'grid',version:ver,
    reason:articleNote+'Grid rate: '+q.technique+' tier '+tier+(place>1?' plus '+(place-1)+' extra placement'+(place>2?'s':''):'')+'. No article rate yet.'};
}

/* ── 2. What we expect to pay ───────────────────────────────────────────── */
function pjcExpected(rate,pieces,minJob){
  if(!_pjcMoney(rate)||!_pjcMoney(pieces))return null;
  if(pieces===0)return 0;
  const m=_pjcMoney(minJob)?minJob:0;
  return Math.max(rate*pieces,m);
}

/* ── 3. The size ledger ─────────────────────────────────────────────────── */
const _PJC_FIELDS=['sent','back','good','rework','rejected'];
const _PJC_REWORK=['reworkPassed','reworkFailed'];   // both are subsets of rework, disjoint: passed + failed <= rework
function pjcLedger(job){
  const errors=[];
  if(!_pjcObj(job))return{ok:false,errors:['No job to read.']};
  const maps={};
  _PJC_FIELDS.concat(_PJC_REWORK).forEach(function(f){
    const m=job[f];
    if(m===undefined||m===null){maps[f]={};return;}
    if(!_pjcObj(m)){errors.push(f+' must be a count per size.');maps[f]={};return;}
    maps[f]=m;
    Object.keys(m).forEach(function(s){
      if(!_pjcInt(m[s]))errors.push(f+' '+s+': pieces must be a whole number.');
      else if(m[s]<0)errors.push(f+' '+s+': pieces cannot be negative.');
    });
  });
  if(errors.length)return{ok:false,errors:errors};
  const seen={};
  _PJC_FIELDS.concat(_PJC_REWORK).forEach(function(f){Object.keys(maps[f]).forEach(function(s){seen[s]=1;});});
  const sizes=Object.keys(seen);
  const closedShort=_pjcObj(job.closedShort)?job.closedShort:{};
  const rows={};
  const tot={sent:0,back:0,good:0,rework:0,rejected:0,missing:0,balance:0,reworkPassed:0,reworkFailed:0,reworkOpen:0,rejectedTotal:0,rejectedAfterRework:0};
  sizes.forEach(function(s){
    const g=function(f){return maps[f][s]||0;};
    const sent=g('sent'),back=g('back'),good=g('good'),rework=g('rework'),rejected=g('rejected'),rp=g('reworkPassed'),rf=g('reworkFailed');
    const checked=good+rework+rejected;
    if(back>sent)errors.push(s+': '+back+' back is more than the '+sent+' sent.');
    if(checked>back)errors.push(s+': '+checked+' checked is more than the '+back+' back.');
    if(rp>rework)errors.push(s+': '+rp+' rework passed is more than the '+rework+' sent for rework.');
    if(rp+rf>rework)errors.push(s+': '+rp+' passed + '+rf+' failed is more than the '+rework+' sent for rework.');
    const missing=Math.max(sent-back,0);
    const balance=sent-(good+rework+rejected+missing);
    const reason=closedShort[s];
    const shortClosed=typeof reason==='string'&&reason.trim().length>0;
    const reworkOpen=rework-rp-rf;   // failed pieces are answered: rejected, never re-sent
    let state;
    if(balance>0)state='unchecked';
    else if(reworkOpen>0)state='rework';
    else if(missing>0&&!shortClosed)state='missing';
    else state='closed';
    rows[s]={sent:sent,back:back,good:good,rework:rework,rejected:rejected,missing:missing,balance:balance,
      reworkPassed:rp,reworkFailed:rf,reworkOpen:reworkOpen,rejectedAfterRework:rf,rejectedTotal:rejected+rf,closedShort:missing>0&&shortClosed,state:state};
    tot.sent+=sent;tot.back+=back;tot.good+=good;tot.rework+=rework;tot.rejected+=rejected;tot.missing+=missing;
    tot.balance+=balance;tot.reworkPassed+=rp;tot.reworkFailed+=rf;tot.reworkOpen+=reworkOpen;tot.rejectedAfterRework+=rf;tot.rejectedTotal+=rejected+rf;
  });
  if(errors.length)return{ok:false,errors:errors};
  return{ok:true,errors:[],sizes:rows,totals:tot,
    canCloseFinal:sizes.length>0&&sizes.every(function(s){return rows[s].state==='closed';})};
}

/* ── 4. Job status from dates and the ledger ────────────────────────────── */
function pjcJobStatus(job,today){
  const L=pjcLedger(job);
  if(!L.ok)return null;
  const t=L.totals,checked=t.good+t.rework+t.rejected;
  if(L.canCloseFinal)return'closed';
  if(t.back>0&&checked>0&&t.balance===0){return t.reworkOpen>0?'rework':'checked';}
  if(t.back>0)return'received';
  if(_pjcDayOk(job.expectedBack)&&_pjcDayOk(today)&&today>job.expectedBack)return'late';
  return'sent';
}

/* ── 5. Claims raised by a QC check ─────────────────────────────────────── */
function pjcClaimsFromCheck(check,terms,costs){
  const errors=[],groups={},order=[];
  const lines=_pjcObj(check)&&Array.isArray(check.lines)?check.lines:null;
  if(!lines)return{claims:[],errors:['The check has no lines.']};
  const cost=costs&&_pjcMoney(costs.garmentCostPerPiece)?costs.garmentCostPerPiece:null;
  const basisOk=!!terms&&terms.rejectBasis==='garmentCost';
  lines.forEach(function(l,i){
    const at='line '+(i+1);
    if(!_pjcObj(l)){errors.push(at+': not a line.');return;}
    if(!_pjcInt(l.qty)||l.qty<=0){errors.push(at+': pieces must be a whole number above 0.');return;}
    if(l.result!=='rejected'&&l.result!=='rework'){errors.push(at+': result must be rejected or rework.');return;}
    if(['printer','us','garment'].indexOf(l.fault)<0){errors.push(at+': say whose fault it is (printer, us or garment).');return;}
    if(l.result==='rework'||l.fault!=='printer')return;       // rework is free; our own and garment faults raise no claim
    const reason=typeof l.reason==='string'?l.reason.trim():'';
    if(!reason){errors.push(at+': a printer-fault reject needs a reason.');return;}
    const photos=_pjcInt(l.photos)&&l.photos>0?l.photos:0;
    if(!groups[reason]){groups[reason]={kind:'reject',reason:reason,qty:0,sizes:{},photos:0,needsPhotos:false};order.push(reason);}
    const g=groups[reason];
    g.qty+=l.qty;g.photos+=photos;
    if(l.size!==undefined&&l.size!==null)g.sizes[l.size]=(g.sizes[l.size]||0)+l.qty;
    if(photos<l.qty)g.needsPhotos=true;
  });
  const claims=order.map(function(r){
    const g=groups[r],known=basisOk&&cost!==null;
    return{kind:g.kind,reason:g.reason,qty:g.qty,sizes:g.sizes,photos:g.photos,needsPhotos:g.needsPhotos,
      amount:known?g.qty*cost:null,amountPending:!known};
  });
  return{claims:claims,errors:errors};
}

// Rework is allowed once and is free. A piece that fails its rework is a printer reject (the printer already had a free
// second chance), is never re-sent, and is claimed at garment cost like any printer reject. returnLines:
// [{size,qty,result:'passed'|'failed',fault?:'printer'|'us'|'garment',photos?}]. fault defaults to 'printer'; 'us' or 'garment'
// (e.g. we tore the garment in rework) raises no claim. Same reason text on every line, so they group into one claim.
const PJC_REWORK_FAIL_REASON='Failed after rework';
function pjcReworkReturnClaims(returnLines,terms,costs){
  if(!Array.isArray(returnLines))return{claims:[],errors:['There are no returned lines.']};
  const errors=[],lines=[];
  returnLines.forEach(function(l,i){
    const at='line '+(i+1);
    if(!_pjcObj(l)){errors.push(at+': not a line.');return;}
    if(!_pjcInt(l.qty)||l.qty<=0){errors.push(at+': pieces must be a whole number above 0.');return;}
    if(l.result!=='passed'&&l.result!=='failed'){errors.push(at+': result must be passed or failed.');return;}
    const fault=l.fault===undefined||l.fault===null?'printer':l.fault;
    if(['printer','us','garment'].indexOf(fault)<0){errors.push(at+': fault must be printer, us or garment.');return;}
    if(l.result==='passed'||fault!=='printer')return;
    lines.push({size:l.size,qty:l.qty,result:'rejected',fault:'printer',reason:PJC_REWORK_FAIL_REASON,photos:l.photos});
  });
  if(errors.length)return{claims:[],errors:errors};
  if(!lines.length)return{claims:[],errors:[]};
  return pjcClaimsFromCheck({lines:lines},terms,costs);
}

/* ── 6. Missing pieces: a claim only once the grace has passed ──────────── */
// The grace runs from the day the short receipt was booked; the last day pieces may still arrive is graceEnds,
// and the claim is ready the day after.
function pjcMissingClaim(ledger,terms,receivedAt,today,costs){
  if(!ledger||!ledger.ok||!ledger.totals)return{pending:false,claim:null,errors:['No readable ledger.']};
  if(!_pjcDayOk(receivedAt)||!_pjcDayOk(today))return{pending:false,claim:null,errors:['Dates must be YYYY-MM-DD.']};
  const grace=terms&&_pjcInt(terms.graceDays)&&terms.graceDays>=0?terms.graceDays:null;
  if(grace===null)return{pending:false,claim:null,errors:['The terms have no grace period.']};
  const qty=ledger.totals.missing;
  if(qty===0)return{pending:false,claim:null,errors:[]};
  const graceEnds=_pjcDayAdd(receivedAt,grace);
  if(today<=graceEnds)return{pending:true,graceEnds:graceEnds,qty:qty,claim:null,errors:[]};
  const sizes={};
  Object.keys(ledger.sizes).forEach(function(s){if(ledger.sizes[s].missing>0)sizes[s]=ledger.sizes[s].missing;});
  const cost=costs&&_pjcMoney(costs.garmentCostPerPiece)?costs.garmentCostPerPiece:null;
  const known=cost!==null&&terms.rejectBasis==='garmentCost';
  return{pending:false,graceEnds:graceEnds,errors:[],
    claim:{kind:'missing',reason:'Missing pieces',qty:qty,sizes:sizes,amount:known?qty*cost:null,amountPending:!known}};
}

/* ── 7. Is the claim window still open? ─────────────────────────────────── */
function pjcClaimWindowOpen(receivedAt,terms,today){
  if(!_pjcDayOk(receivedAt)||!_pjcDayOk(today))return false;
  if(!terms||!_pjcInt(terms.windowDays)||terms.windowDays<0)return false;
  return today<=_pjcDayAdd(receivedAt,terms.windowDays);
}

/* ── 8. The bill ────────────────────────────────────────────────────────── */
function pjcBill(job,snapshot,claims,withhold){
  const L=pjcLedger(job);
  if(!L.ok)return{errors:L.errors,blockers:[]};
  const errors=[];
  const held=withhold===undefined||withhold===null?0:withhold;
  if(!_pjcMoney(held))errors.push('The SLA withhold must be whole rupees, 0 or more.');
  const cl=Array.isArray(claims)?claims:[];
  cl.forEach(function(c,i){
    if(!_pjcObj(c)){errors.push('claim '+(i+1)+': not a claim.');return;}
    if(c.amount!==null&&c.amount!==undefined&&!_pjcMoney(c.amount))errors.push('claim '+(i+1)+': amount must be whole rupees.');
  });
  if(errors.length)return{errors:errors,blockers:[]};
  const t=L.totals,blockers=[];
  const rate=snapshot&&_pjcMoney(snapshot.rate)&&snapshot.rate>0&&snapshot.source!=='none'?snapshot.rate:null;
  const money=function(n){return rate===null?null:n*rate;};
  const lines=[
    {kind:'good',label:'Good first pass',qty:t.good,rate:rate,amount:money(t.good),pending:false},
    {kind:'rework',label:'Rework passed',qty:t.reworkPassed,rate:rate,amount:money(t.reworkPassed),pending:false}
  ];
  if(t.reworkFailed>0)lines.push({kind:'rework_failed',label:'Failed after rework (not billed)',qty:t.reworkFailed,rate:rate,amount:0,pending:false});
  if(t.reworkOpen>0)lines.push({kind:'rework_pending',label:'Rework, not yet passed',qty:t.reworkOpen,rate:rate,amount:money(t.reworkOpen),pending:true});
  const live=cl.filter(function(c){return PJC_VOID.indexOf(c.status)<0;});
  let netted=0,all=0,pendingAmt=false;
  live.forEach(function(c){
    const amt=_pjcInt(c.amount)?c.amount:0;
    if(!_pjcInt(c.amount))pendingAmt=true;
    const counts=PJC_NETTED.indexOf(c.status)>=0;
    if(counts)netted+=amt;
    all+=amt;
    lines.push({kind:'claim',label:(c.reason||c.kind||'Claim'),qty:c.qty===undefined?null:c.qty,rate:null,
      amount:-amt,pending:!counts,claimId:c.id===undefined?null:c.id,status:c.status||'raised'});
  });
  const open=Object.keys(L.sizes).filter(function(s){return L.sizes[s].state!=='closed';});
  if(open.length)blockers.push({code:'sizes_open',message:'Sizes not closed: '+open.join(', ')+'.',sizes:open});
  if(rate===null)blockers.push({code:'rate_missing',message:'The rate is not on the card, so the job cannot be priced.'});
  if(t.reworkOpen>0)blockers.push({code:'rework_open',message:t.reworkOpen+' piece'+(t.reworkOpen>1?'s':'')+' still in rework.'});
  const unanswered=live.filter(function(c){return PJC_NETTED.indexOf(c.status)<0;});
  if(unanswered.length)blockers.push({code:'claims_unanswered',message:unanswered.length+' claim'+(unanswered.length>1?'s':'')+' not accepted or settled yet.'});
  if(pendingAmt)blockers.push({code:'claim_amount_pending',message:'A claim has no amount yet (garment cost unknown).'});
  const gross=money(t.good+t.reworkPassed);
  const grossAll=money(t.good+t.reworkPassed+t.reworkOpen);
  const netNow=gross===null?null:gross-netted-held;
  const netAll=grossAll===null?null:grossAll-all-held;
  return{errors:[],lines:lines,gross:gross,claimsNet:netted,withhold:held,netNow:netNow,netIfAllAccepted:netAll,
    owedByPrinter:netNow!==null&&netNow<0,owedByPrinterIfAllAccepted:netAll!==null&&netAll<0,blockers:blockers};
}

/* ── 9. Rate card checks ────────────────────────────────────────────────── */
function pjcRateCardIssues(card){
  const out=[];
  const add=function(rule,path,message){out.push({rule:rule,path:path,message:message});};
  if(!_pjcObj(card)){add('card.missing','card','There is no rate card.');return out;}
  if(card.validFrom!==undefined&&card.validFrom!==null&&!_pjcDayOk(card.validFrom))add('card.from','validFrom','The card starts on a real day (YYYY-MM-DD).');
  ['addPlacement','minJob'].forEach(function(f){
    if(card[f]!==undefined&&card[f]!==null&&!_pjcMoney(card[f]))add('card.'+f,f,f+' must be whole rupees, 0 or more.');
  });
  const techs=_pjcObj(card.grid)?Object.keys(card.grid):[];
  if(card.grid!==undefined&&card.grid!==null&&!_pjcObj(card.grid))add('grid.shape','grid','The grid is a technique with a rate per tier.');
  techs.forEach(function(t){
    if(!_pjcKey(t)){add('grid.technique','grid','A grid row has no technique name.');return;}
    const row=card.grid[t];
    if(!_pjcObj(row)||!Object.keys(row).length){add('grid.technique','grid.'+t,'Technique "'+t+'" has no tier rates.');return;}
    Object.keys(row).forEach(function(k){
      if(!/^[1-4]$/.test(k))add('grid.tier','grid.'+t+'.'+k,'Tier "'+k+'" is outside 1 to 4.');
      if(!_pjcMoney(row[k]))add('grid.rate','grid.'+t+'.'+k,'Rate for '+t+' tier '+k+' must be whole rupees, 0 or more.');
    });
  });
  const dup={};
  if(card.articles!==undefined&&card.articles!==null&&!_pjcObj(card.articles))add('articles.shape','articles','Articles are a code with a rate.');
  if(_pjcObj(card.articles))Object.keys(card.articles).forEach(function(k){
    const c=_pjcCode(k),a=card.articles[k];
    if(!c){add('article.code','articles','An article has no code.');return;}
    if(dup[c])add('article.dup','articles.'+k,'Article code '+c+' appears twice ('+dup[c]+' and '+k+').');
    else dup[c]=k;
    if(!_pjcObj(a)){add('article.shape','articles.'+k,'Article '+c+' has no rate entry.');return;}
    if(!_pjcMoney(a.rate))add('article.rate','articles.'+k,'Rate for '+c+' must be whole rupees, 0 or more.');
    if(a.validFrom!==undefined&&a.validFrom!==null&&!_pjcDayOk(a.validFrom))add('article.from','articles.'+k,'Article '+c+' starts on a real day.');
    if(a.validTo!==undefined&&a.validTo!==null&&!_pjcDayOk(a.validTo))add('article.to','articles.'+k,'Article '+c+' ends on a real day.');
    if(_pjcDayOk(a.validFrom)&&_pjcDayOk(a.validTo)&&a.validTo<a.validFrom)add('article.range','articles.'+k,'Article '+c+' ends before it starts.');
  });
  return out;
}

if(typeof module!=='undefined'&&module.exports)module.exports={pjcRateFor,pjcExpected,pjcLedger,pjcJobStatus,pjcClaimsFromCheck,pjcMissingClaim,
  pjcClaimWindowOpen,pjcBill,pjcRateCardIssues,PJC_TIERS,PJC_STATES,PJC_STATUSES,PJC_NETTED};

/* QC supplier claims, reading and saving (the rules are js/qc-claims-core.js, the vendor book rows are the shape of js/vendor-accounts-core.js vacAdjust). Globals: qclaimd / _qclaimd.
   Two collections: qc_claims/CL-<n> (QC can read it: pieces, faults, status, NO money) and qc_claim_money/CL-<n> (owners only: rate, amount, adjAmount, adjReason, pricedBy, pricedAt, deducted, rev).
   The QC manager saves a claim without any money key (qclaimdNoMoney throws if one is there). An owner's price, approval, rejection or reversal is ONE transaction: the claim, its money document and,
   on approve / reversal, the vendor_book adjust row together with the touch of the bill it is on (the rule wants the bill's rev + 1 in the same write). The row's id comes from the claim, so a
   second approval finds it and writes nothing. A read or save that fails throws with a text for the person; e.stale: somebody saved first. Needs vendor-accounts-data.js (vadLoad, vadLines) at call time.
   Fake store for tests: doc / collection / getDocs / getDoc / runTransaction / db are the app's own globals, tests/qc-claims-data.test.js gives others. */
const QCLAIMD_MONEY=['rate','amount','adjAmount','adjReason','pricedBy','pricedAt','deducted'];
const QCLAIMD_BILL_JOBS=['printing','embroidery','sublimation','dye'];   // the jobs that have a bill in the vendor book (its rule); a claim for another job stays unlinked
const _qclaimdServer=s=>{if(s.metadata&&s.metadata.fromCache)throw Object.assign(new Error('offline'),{code:'unavailable'});return s;};   // money is never read from the copy on the device
const qclaimdUser=()=>typeof session!=='undefined'&&session?session.u:'';
const qclaimdIsOwner=u=>typeof phIsOwner==='function'&&phIsOwner(u)===true;
const qclaimdIsQc=u=>typeof qcfHasRole==='function'&&qcfHasRole(u,'qc_manager')&&typeof qcv1On==='function'&&qcv1On(u)===true;
const _qclaimdN=c=>+String(c&&c.id).slice(3)||0;

/* ── pure: one claim <-> its two documents ── */
function qclaimdSplit(c){
  const pub={},money={};
  Object.keys(c).forEach(k=>{if(QCLAIMD_MONEY.indexOf(k)<0)pub[k]=c[k];else money[k]=c[k];});
  if(!Object.keys(money).length)return{pub,money:null};
  money.id=c.id;money.rev=c.rev;
  return{pub,money};
}
/* The claim as the screen holds it: the public document, and for an owner the money on top. The amount is pieces x rate again (QC may have cut the pieces of a draft meanwhile). */
function qclaimdMerge(pub,money){
  const c=Object.assign({},pub);
  if(money){QCLAIMD_MONEY.forEach(k=>{if(k in money)c[k]=money[k];});if(Number.isInteger(c.rate)&&c.rate>0)c.amount=(c.pieces||0)*c.rate;}
  return c;
}
function qclaimdNoMoney(c){
  const bad=QCLAIMD_MONEY.filter(k=>k in c);
  if(bad.length)throw new Error('A QC claim holds no money ('+bad.join(', ')+').');
  return c;
}
/* The bill of a claim in the lines of vacLines, for the core's approve: {bill:{id,total}|null, paid, line}. A claim whose bill is paid is taken off the oldest open bill of the vendor that can hold it (status next_bill). */
function qclaimdBill(lines,claim){
  const mine=l=>!!l.row&&l.row.status==='posted'&&l.vendor===claim.vendorId&&!!claim.vendorId,done=l=>l.state==='paid'||!!l.locked;
  if(claim.status==='next_bill'){
    const ask=qclaimAsk(claim),open=lines.filter(l=>mine(l)&&!done(l)&&!(l.po===claim.poId&&l.job===claim.job)&&l.total>=ask).sort((a,b)=>(a.day<b.day?-1:a.day>b.day?1:a.id<b.id?-1:1))[0];
    return open?{bill:{id:open.id,total:open.total},paid:false,line:open}:{bill:null,paid:true,line:null};
  }
  const l=lines.find(x=>mine(x)&&x.po===claim.poId&&x.job===claim.job);
  return l?{bill:{id:l.id,total:l.total},paid:done(l),line:l}:{bill:null,paid:false,line:null};
}

/* ── reading ── */
async function _qclaimdGet(id){   // one claim as the person may see it, fresh from the server
  const owner=qclaimdIsOwner(qclaimdUser()),[a,b]=await Promise.all([getDoc(doc(db,'qc_claims',id)),owner?getDoc(doc(db,'qc_claim_money',id)):null]);
  _qclaimdServer(a);if(b)_qclaimdServer(b);
  if(!a.exists())throw new Error('This claim is not there any more.');
  const pub=a.data(),money=b&&b.exists()?b.data():null;
  return{pub,money,claim:qclaimdMerge(pub,money),owner};
}
/* All claims, newest first. Owners get the money on them; everybody else reads none (the rules refuse that collection to them). */
async function qclaimdLoad(){
  const owner=qclaimdIsOwner(qclaimdUser()),[a,b]=await Promise.all([getDocs(collection(db,'qc_claims')),owner?getDocs(collection(db,'qc_claim_money')):null]);
  _qclaimdServer(a);if(b)_qclaimdServer(b);
  const money={};if(b)b.docs.forEach(d=>{money[d.id]=d.data();});
  return a.docs.map(d=>qclaimdMerge(d.data(),money[d.id]||null)).sort((x,y)=>_qclaimdN(y)-_qclaimdN(x));
}

/* ── saving. w: {writes:[{col,id,data,was,touch?}], once:[{col,id}]}. Each document is written only while the stored one is still the one that was read (same rev and status);
   a document named in once that is there already means this was saved before: nothing is written and {noop:true} is given. Everything or nothing. ── */
const _qclaimdMark=d=>d?JSON.stringify([d.rev,d.status]):'';
async function _qclaimdSave(w){
  const writes=[].concat(...w.writes.map(x=>[x].concat(x.touch?[Object.assign({col:'vendor_book'},x.touch)]:[]))).map(x=>Object.assign({},x,{ref:doc(db,x.col,x.id)})),once=(w.once||[]).map(o=>doc(db,o.col,o.id));
  const r=await runTransaction(db,async tx=>{
    for(const ref of once)if((await tx.get(ref)).exists())return{noop:true};
    for(const x of writes){
      const now=await tx.get(x.ref),d=now.exists()?now.data():null;
      if(_qclaimdMark(d)!==_qclaimdMark(x.was))throw Object.assign(new Error('Somebody else changed this claim a moment ago. Look at it again, then save.'),{stale:true});
    }
    writes.forEach(x=>tx.set(x.ref,JSON.parse(JSON.stringify(x.data))));
    return{noop:false};
  });
  return r||{noop:false};
}
/* Owner side: the claim (and its money) after a core answer, written with its rev + 1 even when the core left it (an own figure changes only the money). */
function _qclaimdPut(g,after,more){
  const c=Object.assign({},after);if(c.rev===g.pub.rev)c.rev=g.pub.rev+1;
  const s=qclaimdSplit(c),writes=[{col:'qc_claims',id:c.id,data:s.pub,was:g.pub}];
  if(s.money||g.money)writes.push({col:'qc_claim_money',id:c.id,data:s.money||Object.assign({},g.money,{rev:c.rev}),was:g.money});
  return _qclaimdSave({writes:writes.concat(more&&more.writes||[]),once:more&&more.once});
}
const _qclaimdOwner=()=>{const u=qclaimdUser();if(!qclaimdIsOwner(u))throw new Error('Only an owner can do this.');return u;};
const _qclaimdDone=(r,c)=>({ok:true,claim:c,noop:!!r.noop});

/* ── QC manager: open, send ── */
/* entries: failed rows of one PO, one vendor and one job (qclaimBuild says what it leaves out). Rows that are in a claim already are named on it and left out. -> {ok,claim,skipped}|{ok:false,error} */
async function qclaimdCreate(entries,opts){
  const u=qclaimdUser();
  if(!qclaimdIsQc(u))throw new Error('Only the QC manager opens a claim.');
  for(let i=0;;i++){
    const all=_qclaimdServer(await getDocs(collection(db,'qc_claims'))).docs.map(d=>d.data()),taken={};
    all.forEach(c=>(c.items||[]).forEach(it=>{taken[it.srcEntryId]=c.id;}));
    const n=all.reduce((m,c)=>Math.max(m,_qclaimdN(c)),0)+1,rows=(entries||[]).map(e=>e&&taken[e.id]?Object.assign({},e,{claimId:taken[e.id]}):e);
    const r=qclaimBuild(rows,{id:'CL-'+n,by:u,at:Date.now(),proofRef:opts&&opts.proofRef});
    if(!r.ok)return r;
    try{await _qclaimdSave({writes:[{col:'qc_claims',id:r.claim.id,data:qclaimdNoMoney(r.claim),was:null}]});return r;}
    catch(e){if(!e.stale||i>3)throw e;}   // somebody took the number: the next one
  }
}
/* A draft goes to the owner. The QC manager cannot read the vendor book, so "has a bill" is a guess from the vendor and the job; the owner side corrects it (qclaimdRelink). */
async function qclaimdSubmit(id){
  const u=qclaimdUser();if(!qclaimdIsQc(u))throw new Error('Only the QC manager sends a claim.');
  const g=await _qclaimdGet(id),r=qclaimSubmit(g.pub,{hasBill:QCLAIMD_BILL_JOBS.indexOf(g.pub.job)>-1});
  if(!r.ok)return r;
  return _qclaimdDone(await _qclaimdSave({writes:[{col:'qc_claims',id,data:qclaimdNoMoney(r.claim),was:g.pub}]}),r.claim);
}

/* ── owner side ── */
async function qclaimdPrice(id,rate){
  const u=_qclaimdOwner(),g=await _qclaimdGet(id),r=qclaimPrice(g.claim,{rate,user:u,isOwner:qclaimdIsOwner,at:Date.now()});
  return r.ok?_qclaimdDone(await _qclaimdPut(g,r.claim),r.claim):r;
}
async function qclaimdAdjust(id,amount,reason){
  _qclaimdOwner();const g=await _qclaimdGet(id),r=qclaimAdjust(g.claim,amount,reason);
  return r.ok?_qclaimdDone(await _qclaimdPut(g,r.claim),r.claim):r;
}
async function qclaimdReject(id,reason){
  const u=_qclaimdOwner(),g=await _qclaimdGet(id),r=qclaimReject(g.claim,{user:u,isOwner:qclaimdIsOwner,at:Date.now()},reason);
  return r.ok?_qclaimdDone(await _qclaimdPut(g,r.claim),r.claim):r;
}
/* Waiting <-> unlinked, from the vendor book as it is now (the QC side could only guess). */
async function qclaimdRelink(id){
  _qclaimdOwner();const g=await _qclaimdGet(id);await vadLoad();
  const st=qclaimStatusFor(g.claim,{hasBill:!!qclaimdBill(vadLines(),g.claim).bill});
  if(st===g.claim.status)return{ok:true,claim:g.claim,noop:true};
  const c=Object.assign({},g.claim,{status:st});
  return _qclaimdDone(await _qclaimdPut(g,c),c);
}
/* The QC manager cannot read the vendor book, so a claim starts with no vendor id: an owner picks the vendor (its id in the vendor book) and the status is worked out again. Only a claim that is not decided yet. */
async function qclaimdLink(id,vendorId){
  _qclaimdOwner();const g=await _qclaimdGet(id);await vadLoad();
  const v=vacVendors(vadData.book).find(x=>x.no===vendorId);
  if(!v)return{ok:false,error:'That vendor is not in Accounts.'};
  if(['draft','waiting','unlinked'].indexOf(g.claim.status)<0)return{ok:false,error:'A claim that is '+g.claim.status+' cannot be linked.'};
  const c=Object.assign({},g.claim,{vendorId:v.no,vendorName:v.name});
  c.status=g.claim.status==='draft'?'draft':qclaimStatusFor(c,{hasBill:!!qclaimdBill(vadLines(),c).bill});
  return _qclaimdDone(await _qclaimdPut(g,c),c);
}
/* Approve: the claim, its money and the vendor book row in one transaction; a second approval finds VA-<claim> and changes nothing. A paid bill: the claim waits for the next bill (no row);
   approve it again then. -> {ok,claim,row,noop?,owed?}|{ok:false,error} */
async function qclaimdApprove(id){
  const u=_qclaimdOwner(),at=Date.now(),g=await _qclaimdGet(id);await vadLoad();
  const pick=qclaimdBill(vadLines(),g.claim),r=qclaimApprove(g.claim,{user:u,isOwner:qclaimdIsOwner,at,date:vacToday(at),bill:pick.bill,billPaid:pick.paid});
  if(!r.ok||r.noop)return r;
  const more=r.row?{writes:[Object.assign({col:'vendor_book'},r.row,{touch:_vacTouch(pick.line.row)})],once:[{col:'vendor_book',id:r.row.id}]}:null;
  const s=await _qclaimdPut(g,r.claim,more);
  if(r.row&&!s.noop)await vadLoad();
  return Object.assign({},r,{noop:s.noop});
}
/* A rework result was undone (undoneIds: the srcEntryIds). The owner side does it all; the QC manager can only cut a claim that is still a draft (no money on it, no row). The reversing row is written once. */
async function qclaimdReverse(id,undoneIds){
  const u=qclaimdUser(),g=await _qclaimdGet(id),at=Date.now();
  if(!g.owner){
    if(!(qclaimdIsQc(u)&&g.pub.status==='draft'))throw new Error('Only an owner cuts back a claim that was sent.');
    const r=qclaimReverse(g.pub,undoneIds,{by:u,at,date:vacToday(at)});
    if(!r.ok||r.noop)return r;
    return _qclaimdDone(await _qclaimdSave({writes:[{col:'qc_claims',id,data:qclaimdNoMoney(r.claim),was:g.pub}]}),r.claim);
  }
  const r=qclaimReverse(g.claim,undoneIds,{by:u,at,date:vacToday(at)});
  if(!r.ok||r.noop)return r;
  if(!r.row)return _qclaimdDone(await _qclaimdPut(g,r.claim),r.claim);
  await vadLoad();
  const bill=vadData.book.find(b=>b.no===g.claim.billId&&b.kind==='bill'&&b.status==='posted');
  if(!bill)return{ok:false,error:'The bill this claim was taken off is not there or was voided; Accounts puts the money back by hand.'};
  const s=await _qclaimdPut(g,r.claim,{writes:[Object.assign({col:'vendor_book'},r.row,{touch:_vacTouch(bill)})],once:[{col:'vendor_book',id:r.row.id}]});
  if(!s.noop)await vadLoad();
  return Object.assign({},r,{noop:s.noop});
}

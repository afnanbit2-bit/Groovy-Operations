/* QC supplier claims: the pure rules (no DOM, no Firestore). A failed piece costs the supplier money: QC opens a claim by pieces and fault only, the owner side
   prices it and approves it, Accounts takes the amount off the bill (vendor_book 'adjust' row, the shape vacAdjust writes) or off the next bill when this one is paid.
   Collection qc_claims, id CL-<n>. QC-side claim (no money keys at all): {id, poId, vendorId|null, vendorName, job, items:[{size,pieces,fault,srcEntryId}] (20 at most),
   pieces, status, proofRef, openedBy, openedAt, decidedBy, decidedAt, rejectReason, adjustNo, billId, reversals, rev}.
   qclaimPrice adds the owner-side money: rate (whole rupees, >= 1, taken by the caller from the PO or bill, never read here), amount = pieces x rate, pricedBy, pricedAt;
   qclaimAdjust may then set adjAmount + adjReason; approving adds deducted. A claim with no rate is unpriced: it cannot be adjusted or approved and shows no money.
   status: draft | waiting | rejected | approved | deducted | next_bill | dispute | unlinked | closed. This module moves a claim to: draft, waiting, unlinked,
   rejected, deducted, next_bill, closed ('approved' and 'dispute' are set by the screens: an owner's decision not yet booked, and a vendor's objection).
   Every function returns a new claim; none writes. Failed rows it reads (po_qc_entries, no rate on them): {id, poId, size, total (or qty), outcome:'failed', fault,
   vendorId|null, vendorName, job, claimId?}. The Accounts side: ctx.bill = {id, total (what is left of the bill after its adjustments)}, ctx.billPaid. */
'use strict';
const qclaimJobs=['stitching','washing','printing','embroidery','sublimation','dye'];
const qclaimStatuses=['draft','waiting','rejected','approved','deducted','next_bill','dispute','unlinked','closed'];
const qclaimMaxItems=20;
const qclaimMoneyMax=1000000000;
const qclaimWhole=n=>Number.isInteger(n)&&n>0&&n<=qclaimMoneyMax;
const qclaimText=(s,n)=>String(s===undefined||s===null?'':s).trim().slice(0,n);
const qclaimBad=error=>({ok:false,error});
const qclaimPriced=c=>qclaimWhole(c.rate);
const qclaimCopy=c=>Object.assign({},c,{items:(c.items||[]).map(i=>Object.assign({},i))});

/* What a claim asks to take off: the owner side's own figure when there is one, else pieces x rate. null while unpriced. */
const qclaimAsk=c=>!qclaimPriced(c)?null:c.adjAmount===null||c.adjAmount===undefined?c.pieces*c.rate:c.adjAmount;

/* A draft from failed rows. entries: the rows above (all of one PO, one vendor and one job). opts: {id:'CL-12', by, at, proofRef}. No rate, no amount: the claim is unpriced.
   Rows already in a claim (claimId), rows that did not fail and rows with no whole pieces or fault are left out and named in skipped.
   -> {ok, claim, skipped:[{id,reason}]} | {ok:false,error}. Nothing is cut off silently: more than 20 rows, or rows of two vendors, two jobs or two POs, is an error. */
function qclaimBuild(entries,opts){
  const o=opts||{},skipped=[],ok=[];
  if(!/^CL-\d{1,7}$/.test(String(o.id||'')))return qclaimBad('The claim needs an id like CL-12 (7 digits at most).');
  (Array.isArray(entries)?entries:[]).forEach(e=>{
    const n=e&&e.total!==undefined?e.total:e&&e.qty,why=!e||!e.id?'no id':e.claimId?'already in claim '+e.claimId:e.outcome!=='failed'?'not failed':!Number.isInteger(n)||n<1?'no whole pieces':
      !qclaimText(e.fault,60)?'no fault':qclaimJobs.indexOf(e.job)<0?'no job':!e.poId?'no PO':!qclaimText(e.size,10)?'no size':'';
    if(why)skipped.push({id:e&&e.id||'',reason:why});else ok.push(e);
  });
  if(!ok.length)return Object.assign(qclaimBad('No failed piece here can go into a claim.'),{skipped});
  if(ok.length>qclaimMaxItems)return Object.assign(qclaimBad('A claim holds 20 rows at most; split it.'),{skipped});
  const f=ok[0],v=f.vendorId===undefined?null:f.vendorId;
  if(ok.some(e=>e.poId!==f.poId||(e.vendorId===undefined?null:e.vendorId)!==v||e.job!==f.job))return Object.assign(qclaimBad('One claim is for one PO, one vendor and one job.'),{skipped});
  const items=ok.map(e=>({size:qclaimText(e.size,10),pieces:e.total!==undefined?e.total:e.qty,fault:qclaimText(e.fault,60),srcEntryId:e.id})),pieces=items.reduce((a,i)=>a+i.pieces,0);
  const claim={id:o.id,poId:f.poId,vendorId:v,vendorName:qclaimText(f.vendorName,80),job:f.job,items,pieces,status:'draft',proofRef:qclaimText(o.proofRef,200),
    openedBy:qclaimText(o.by,60),openedAt:o.at||0,decidedBy:'',decidedAt:0,rejectReason:'',adjustNo:'',billId:'',reversals:0,rev:1};
  return{ok:true,claim,skipped};
}

/* The owner side prices a claim: ctx {rate, user, isOwner, at}. The rate (whole rupees, >= 1) is the one the owner confirmed, taken by the caller from the PO or bill;
   it is kept on the claim and amount = pieces x rate. Only before the decision; pricing again replaces the rate and clears any own figure. -> {ok,claim}|{ok:false,error} */
function qclaimPrice(claim,ctx){
  const x=ctx||{},who=qclaimCanApprove(claim,x.user,x.isOwner);
  if(!who.ok)return qclaimBad('Only an owner can price a claim.');
  if(['draft','waiting','unlinked'].indexOf(claim.status)<0)return qclaimBad('A claim that is '+claim.status+' cannot be priced.');
  if(!qclaimWhole(x.rate))return qclaimBad('Write the rate in whole rupees, 1 or more.');
  if(!qclaimWhole((claim.pieces||0)*x.rate))return qclaimBad('The claim is too large.');
  const c=qclaimCopy(claim);c.rate=x.rate;c.amount=claim.pieces*x.rate;c.adjAmount=null;c.adjReason='';c.pricedBy=qclaimText(x.user,60);c.pricedAt=x.at||0;c.rev=claim.rev+1;
  return{ok:true,claim:c};
}

/* The billing adjustment: the owner side asks for another figure than pieces x rate, with a reason. Only on a priced claim, only before the decision. null clears it. -> {ok,claim}|{ok:false,error} */
function qclaimAdjust(claim,adjAmount,reason){
  if(['draft','waiting','unlinked'].indexOf(claim.status)<0)return qclaimBad('A claim that is decided cannot be changed.');
  if(!qclaimPriced(claim))return qclaimBad('Price this claim first.');
  const c=qclaimCopy(claim);
  if(adjAmount===null||adjAmount===undefined){c.adjAmount=null;c.adjReason='';return{ok:true,claim:c};}
  if(!qclaimWhole(adjAmount))return qclaimBad('Write the amount in whole rupees, more than 0.');
  if(adjAmount!==claim.amount&&!qclaimText(reason,200))return qclaimBad('Say why the amount is not pieces x rate.');
  c.adjAmount=adjAmount;c.adjReason=qclaimText(reason,200);
  return{ok:true,claim:c};
}

/* {pieces, bySize, byFault} always; amount (pieces x rate) and ask (what is asked to take off) are null while the claim is unpriced. */
function qclaimTotals(claim){
  const by=(k)=>(claim.items||[]).reduce((m,i)=>{m[i[k]]=(m[i[k]]||0)+i.pieces;return m;},{}),pieces=(claim.items||[]).reduce((a,i)=>a+i.pieces,0),p=qclaimPriced(claim);
  return{pieces,amount:p?pieces*claim.rate:null,ask:p?(claim.adjAmount===null||claim.adjAmount===undefined?pieces*claim.rate:claim.adjAmount):null,bySize:by('size'),byFault:by('fault')};
}

/* Where a claim stands. ctx: {hasBill: a bill record exists for this PO and job}. No vendor, or no bill: 'unlinked', pending, cannot be approved.
   Once linked, an unlinked claim is 'waiting'. A decided claim (rejected, approved, deducted, next_bill, dispute, closed) keeps its status. */
function qclaimStatusFor(claim,ctx){
  const s=claim.status,linked=!!claim.vendorId&&!!(ctx&&ctx.hasBill);
  if(['draft','waiting','unlinked'].indexOf(s)<0)return s;
  return!linked?'unlinked':s==='unlinked'?'waiting':s;
}

/* A draft goes to the owner. -> {ok,claim}|{ok:false,error}. An unlinked one goes too, and stays 'unlinked' until it is linked. */
function qclaimSubmit(claim,ctx){
  if(claim.status!=='draft')return qclaimBad('Only a draft is sent for approval.');
  const c=qclaimCopy(claim);c.status=qclaimStatusFor(Object.assign({},claim,{status:'waiting'}),ctx);c.rev=claim.rev+1;
  return{ok:true,claim:c};
}

/* Owners only. isOwner(user) is given by the screen (the app's own owner test); no name is written here. */
function qclaimCanApprove(claim,user,isOwner){
  if(typeof isOwner!=='function'||isOwner(user)!==true)return{ok:false,error:'Only an owner can approve a claim.'};
  return{ok:true};
}

/* The row id is made from the claim so writing it twice is the same row, and it fits the vendor book rule (VA- and 13 of 0-9 A-Z -): CL-0000012-A0 (the deduction), CL-0000012-R1 .. R9 (reversals). */
const qclaimRowId=(claim,tail)=>'VA-CL-'+String(claim.id).slice(3).padStart(7,'0')+(tail||'-A0');
/* A bill id is <PO>-<job>: the row carries that bill's own po and job (the rule holds them equal to the bill's), which is not the claim's PO when the claim is taken off the next bill. */
const qclaimBillParts=id=>{const m=/^(.+)-([a-z]+)$/.exec(String(id||''));return m?{po:m[1],job:m[2]}:null;};
/* The vendor_book row, in the shape vacAdjust writes (exactly its keys: the rule takes no others) with an id made from the claim. The claim is named in the note. */
function qclaimRow(claim,amount,note,meta){
  const b=qclaimBillParts(meta.bill)||{po:claim.poId,job:claim.job};
  return{id:qclaimRowId(claim,meta.tail),data:{kind:'adjust',no:qclaimRowId(claim,meta.tail),vendor:claim.vendorId,date:meta.date,amount,note:qclaimText(note,200),status:'posted',by:meta.by,ts:meta.at,rev:1,edits:[],
    bill:meta.bill,po:b.po,job:b.job,pieces:amount<0?claim.pieces:0},was:null};
}

/* An owner approves. ctx: {user, isOwner, at, date:"YYYY-MM-DD", bill:{id,total}|null (id = <PO>-<job>), billPaid}.
   -> {ok, claim, row|null, adjustNo, noop?, owed?} | {ok:false,error}.
   Bill open: status 'deducted', row = minus the asked amount (reason = the claim), never more than bill.total.
   Bill paid: status 'next_bill', no row, owed = {vendorId, amount}; approve it again when the next bill is there and it is booked then.
   Already deducted, or still waiting for the next bill: a no-op with the same adjustNo, never a second row. Unlinked, rejected, closed: refused. */
function qclaimApprove(claim,ctx){
  const x=ctx||{},who=qclaimCanApprove(claim,x.user,x.isOwner);
  if(!who.ok)return who;
  if(claim.status==='deducted'||claim.status==='approved'&&claim.adjustNo)return{ok:true,noop:true,claim,row:null,adjustNo:claim.adjustNo};
  if(claim.status==='next_bill'&&x.billPaid)return{ok:true,noop:true,claim,row:null,adjustNo:'',owed:{vendorId:claim.vendorId,amount:qclaimAsk(claim)}};
  if(['waiting','approved','next_bill'].indexOf(claim.status)<0)return qclaimBad(claim.status==='unlinked'&&qclaimPriced(claim)?'Link this claim to the vendor and its bill first.':claim.status==='unlinked'?'Price this claim first.':'A claim that is '+claim.status+' cannot be approved.');
  if(!qclaimPriced(claim))return qclaimBad('Price this claim first.');
  if(qclaimStatusFor(claim,{hasBill:!!x.bill})==='unlinked')return qclaimBad('Link this claim to the vendor and its bill first.');
  const ask=qclaimAsk(claim),c=qclaimCopy(claim);
  c.decidedBy=qclaimText(x.user,60);c.decidedAt=x.at||0;c.rev=claim.rev+1;
  if(x.billPaid){c.status='next_bill';return{ok:true,claim:c,row:null,adjustNo:'',owed:{vendorId:claim.vendorId,amount:ask}};}
  if(!x.bill||!x.bill.id)return qclaimBad('Link this claim to the vendor and its bill first.');
  if(ask>x.bill.total)return qclaimBad('This bill is '+x.bill.total+' rupees, so no more than that can be taken off.');
  const row=qclaimRow(claim,-ask,'QC claim '+claim.id+': '+claim.pieces+' pieces failed QC'+(claim.adjReason?'. '+claim.adjReason:''),{date:x.date,by:qclaimText(x.user,60),at:x.at||0,bill:x.bill.id});
  c.status='deducted';c.adjustNo=row.id;c.billId=x.bill.id;c.deducted=ask;
  return{ok:true,claim:c,row,adjustNo:row.id};
}

/* An owner says no, with a reason. -> {ok,claim}|{ok:false,error} */
function qclaimReject(claim,ctx,reason){
  const x=ctx||{},who=qclaimCanApprove(claim,x.user,x.isOwner);
  if(!who.ok)return who;
  if(['draft','waiting','unlinked'].indexOf(claim.status)<0)return qclaimBad('A claim that is '+claim.status+' cannot be rejected.');
  if(!qclaimText(reason,200))return qclaimBad('Say why the claim is rejected.');
  const c=qclaimCopy(claim);c.status='rejected';c.rejectReason=qclaimText(reason,200);c.decidedBy=qclaimText(x.user,60);c.decidedAt=x.at||0;c.rev=claim.rev+1;
  return{ok:true,claim:c};
}

/* A rework result was undone: its rows leave the claim. undoneEntryIds: the undone srcEntryIds. ctx: {by, at, date}.
   -> {ok, claim, row|null, noop?} . No row of the claim undone: a no-op (so the same undo twice changes nothing).
   All rows gone: the claim is 'closed' (voided), and a claim already deducted gets a reversing row (+ what was deducted). Some rows gone: the claim shrinks
   (pieces x rate again; the owner side's own figure is cleared, so the owner sees the new amount), and a deducted claim gets a reversing row for the difference. */
function qclaimReverse(claim,undoneEntryIds,ctx){
  const x=ctx||{},gone=new Set(Array.isArray(undoneEntryIds)?undoneEntryIds:[]),hit=(claim.items||[]).filter(i=>gone.has(i.srcEntryId));
  if(!hit.length||claim.status==='closed'||claim.status==='rejected')return{ok:true,noop:true,claim,row:null};
  if((claim.reversals||0)>=9)return qclaimBad('This claim was cut back 9 times already; ask Accounts to adjust it by hand.');
  const c=qclaimCopy(claim),keep=c.items.filter(i=>!gone.has(i.srcEntryId)),t=qclaimTotals({items:keep,rate:claim.rate,adjAmount:null});
  c.items=keep;c.pieces=t.pieces;if(t.amount!==null)c.amount=t.amount;c.rev=claim.rev+1;c.reversals=(claim.reversals||0)+1;
  const had=claim.deducted||0;let back=0;
  if(had){back=keep.length?had-Math.min(had,t.amount):had;c.deducted=had-back;}
  if(!keep.length){c.status='closed';c.rejectReason='';}
  else if(claim.adjAmount!==null&&claim.adjAmount!==undefined&&!had){c.adjAmount=null;c.adjReason='';}
  const row=back>0?qclaimRow(claim,back,'QC claim '+claim.id+' reversed: a rework result was undone',{tail:'-R'+c.reversals,date:x.date,by:qclaimText(x.by,60),at:x.at||0,bill:claim.billId}):null;
  if(row)row.data.pieces=0;
  return{ok:true,claim:c,row};
}

/* Data for the printable claim sheet. Pieces, faults and proofs always; money (rate, amount, adjAmount, adjReason, ask and the money in the request) only when the claim
   is priced AND ctx.showMoney is true, else those fields are null. proofRefs: the photo references held for it (ctx.proofs), else the claim's proofRef. */
function qclaimPdfData(claim,ctx){
  const x=ctx||{},t=qclaimTotals(claim),money=qclaimPriced(claim)&&x.showMoney===true,adj=claim.adjAmount!==null&&claim.adjAmount!==undefined,
    proofs=(Array.isArray(x.proofs)&&x.proofs.length?x.proofs:claim.proofRef?[claim.proofRef]:[]).map(p=>String(p)),faults=Object.keys(t.byFault).map(k=>t.byFault[k]+' '+k).join(', '),
    who=(claim.vendorName||'the vendor')+' for '+claim.poId+': '+t.pieces+' pieces failed QC ('+faults+')';
  return{title:'Claim '+claim.id,claimId:claim.id,poId:claim.poId,vendorName:claim.vendorName||'Vendor not linked',linked:!!claim.vendorId,job:claim.job,status:claim.status,
    items:(claim.items||[]).map(i=>({size:i.size,pieces:i.pieces,fault:i.fault})),pieces:t.pieces,priced:qclaimPriced(claim),showMoney:money,
    rate:money?claim.rate:null,amount:money?t.amount:null,adjAmount:money&&adj?claim.adjAmount:null,adjReason:money?claim.adjReason||'':'',ask:money?t.ask:null,
    proofRefs:proofs,openedBy:claim.openedBy,openedAt:claim.openedAt,
    adjustRequest:money?'Please take '+t.ask+' rupees off the '+claim.job+' bill of '+who+', '+t.pieces+' x '+claim.rate+' = '+t.amount+' rupees.'+(adj&&claim.adjAmount!==t.amount?' Asked: '+t.ask+' rupees. Reason: '+claim.adjReason+'.':''):
      'Please review the '+claim.job+' bill of '+who+'.'};
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={qclaimBillParts,qclaimRowId,qclaimAsk,qclaimJobs,qclaimStatuses,qclaimMaxItems,qclaimBuild,qclaimPrice,qclaimAdjust,qclaimTotals,qclaimStatusFor,qclaimSubmit,qclaimCanApprove,qclaimApprove,qclaimReject,qclaimReverse,qclaimPdfData};
}

/* QC supplier claims, the pure rules (js/qc-claims-core.js): building a claim from failed rows, its status, the owner's approval into a Accounts adjust row (or the next bill),
   the reversal of an undone rework, the printable sheet. QC raises by pieces and fault only; the owner side prices. No prices or names are real: Vendor A, rate 10. */
'use strict';
const harness=require('./harness');
const C=require('../js/qc-claims-core.js');

module.exports=async function(){
  const s=harness.suite('qc-claims-core');
  const AT=Date.UTC(2027,0,3,8),owner=u=>u==='owner1',DAY='2027-01-03';
  const row=(n,x)=>Object.assign({id:'PO-017-W-'+n,poId:'PO-017',size:'M',total:4,outcome:'failed',fault:'stitching',vendorId:'v-a',vendorName:'Vendor A',job:'stitching'},x||{});
  const build=(rows,o)=>C.qclaimBuild(rows,Object.assign({id:'CL-1',by:'qc1',at:AT,proofRef:'ph/1'},o||{}));
  const make=(rows,o)=>{const r=build(rows,o||{});if(!r.ok)throw new Error(r.error);return r.claim;};
  const price=(c,rate)=>{const r=C.qclaimPrice(c,{rate:rate||10,user:'owner1',isOwner:owner,at:AT});if(!r.ok)throw new Error(r.error);return r.claim;};
  const wait=c=>C.qclaimSubmit(c,{hasBill:true}).claim;
  const pw=(c,rate)=>wait(price(c,rate));   // priced and waiting
  const ctx=x=>Object.assign({user:'owner1',isOwner:owner,at:AT,date:DAY,bill:{id:'PO-017-stitching',total:500},billPaid:false},x||{});

  s.section('building a claim');
  {
    const r=build([row(1),row(2,{size:'L',total:6,fault:'hole'})]);
    s.ok('built',r.ok&&r.claim.id==='CL-1'&&r.claim.status==='draft');
    s.eq('pieces add up',r.claim.pieces,10);
    s.ok('built with no rate at all',!('rate' in r.claim)&&!('amount' in r.claim)&&!('adjAmount' in r.claim)&&!('adjReason' in r.claim)&&!('deducted' in r.claim));
    s.eq('two items with their source rows',r.claim.items.map(i=>i.srcEntryId).join(),'PO-017-W-1,PO-017-W-2');
    const t=C.qclaimTotals(r.claim);
    s.eq('totals by fault',JSON.stringify(t.byFault),JSON.stringify({stitching:4,hole:6}));
    s.eq('totals by size',JSON.stringify(t.bySize),JSON.stringify({M:4,L:6}));
  }
  {
    const r=build([row(1,{claimId:'CL-9'}),row(2),row(3,{outcome:'fixed'}),row(4,{size:''}),row(5,{fault:''}),row(6,{total:0})]);
    s.ok('only the free failed row goes in',r.ok&&r.claim.items.length===1&&r.claim.items[0].srcEntryId==='PO-017-W-2');
    s.eq('five are named as skipped',r.skipped.length,5);
    s.ok('an entry already in a claim says which',r.skipped.some(k=>k.reason==='already in claim CL-9'));
  }
  s.ok('nothing to claim is an error',!build([row(1,{claimId:'CL-9'})]).ok);
  s.ok('two vendors are refused',!build([row(1),row(2,{vendorId:'v-b'})]).ok);
  s.ok('a row that carries a rate is not read: still unpriced',(()=>{const c=make([row(1,{rate:99})]);return!('rate' in c)&&!('amount' in c);})());
  s.ok('two jobs are refused',!build([row(1),row(2,{job:'washing'})]).ok);
  s.ok('a bad id is refused',!C.qclaimBuild([row(1)],{id:'X'}).ok);
  s.ok('20 rows are fine',build(Array.from({length:20},(_,i)=>row(i+10))).ok);
  s.ok('21 rows are refused, not cut',!build(Array.from({length:21},(_,i)=>row(i+10))).ok);
  s.ok('a claim with no rate in its rows builds',build([row(1)]).ok&&!JSON.stringify(make([row(1),row(2)])).match(/rate|amount|rupee/i));
  s.eq('totals show no money while unpriced',JSON.stringify([C.qclaimTotals(make([row(1)])).amount,C.qclaimTotals(make([row(1)])).ask]),'[null,null]');
  s.eq('pieces still show',C.qclaimTotals(make([row(1),row(2)])).pieces,8);

  s.section('pricing: the owner side only');
  {
    const c=make([row(1),row(2)]),pr=C.qclaimPrice(c,{rate:10,user:'owner1',isOwner:owner,at:AT});
    s.ok('an owner prices it',pr.ok&&pr.claim.rate===10&&pr.claim.amount===80&&pr.claim.pricedBy==='owner1'&&pr.claim.pricedAt===AT&&pr.claim.rev===c.rev+1);
    s.ok('the input claim is untouched',!('rate' in c));
    s.ok('a QC manager cannot price',!C.qclaimPrice(c,{rate:10,user:'qc1',isOwner:owner}).ok);
    s.ok('no predicate, nobody prices',!C.qclaimPrice(c,{rate:10,user:'owner1'}).ok);
    s.ok('a truthy non-true answer is not enough',!C.qclaimPrice(c,{rate:10,user:'x',isOwner:()=>1}).ok);
    s.ok('the rate is whole rupees, 1 or more',[0,-3,2.5,'10',null,undefined,1e12].every(r=>!C.qclaimPrice(c,{rate:r,user:'owner1',isOwner:owner}).ok));
    s.ok('a rate of 1 is fine',C.qclaimPrice(c,{rate:1,user:'owner1',isOwner:owner}).claim.amount===8);
    s.ok('a decided claim cannot be priced',!C.qclaimPrice(Object.assign({},pr.claim,{status:'rejected'}),{rate:12,user:'owner1',isOwner:owner}).ok);
    const re=C.qclaimPrice(C.qclaimAdjust(pr.claim,60,'x').claim,{rate:12,user:'owner1',isOwner:owner});
    s.ok('pricing again replaces the rate and clears an own figure',re.claim.amount===96&&re.claim.adjAmount===null&&re.claim.adjReason==='');
    s.ok('the totals show money once priced',C.qclaimTotals(pr.claim).amount===80&&C.qclaimTotals(pr.claim).ask===80);
    s.ok('an unpriced claim cannot be adjusted',!C.qclaimAdjust(c,60,'x').ok&&/price/i.test(C.qclaimAdjust(c,60,'x').error));
  }

  s.section('the billing adjustment request');
  {
    const c=price(make([row(1),row(2)]));
    s.ok('another figure needs a reason',!C.qclaimAdjust(c,60,'').ok);
    const a=C.qclaimAdjust(c,60,'half the fault is ours');
    s.ok('with a reason it is kept',a.ok&&a.claim.adjAmount===60&&a.claim.adjReason==='half the fault is ours'&&c.adjAmount===null);
    s.ok('0 and fractions are refused',!C.qclaimAdjust(c,0,'x').ok&&!C.qclaimAdjust(c,5.5,'x').ok);
    s.eq('null clears it',C.qclaimAdjust(a.claim,null).claim.adjAmount,null);
    s.ok('the build takes no figure',!('adjAmount' in build([row(1)],{adjAmount:30,adjReason:'agreed'}).claim));
    s.ok('a decided claim cannot be changed',!C.qclaimAdjust(Object.assign({},c,{status:'deducted'}),30,'x').ok);
    s.eq('the totals show the ask',C.qclaimTotals(a.claim).ask,60);
  }

  s.section('unlinked: no vendor or no bill');
  {
    const c=make([row(1)]);
    s.eq('linked draft stays a draft',C.qclaimStatusFor(c,{hasBill:true}),'draft');
    s.eq('no bill: unlinked',C.qclaimStatusFor(c,{hasBill:false}),'unlinked');
    const n=make([row(1,{vendorId:null})]);
    s.eq('no vendor: unlinked even with a bill',C.qclaimStatusFor(n,{hasBill:true}),'unlinked');
    const sub=price(C.qclaimSubmit(n,{hasBill:true}).claim);
    s.eq('a submitted unlinked claim is pending, not linked',sub.status,'unlinked');
    s.eq('linked later it is waiting',C.qclaimStatusFor(Object.assign({},sub,{vendorId:'v-a'}),{hasBill:true}),'waiting');
    const r=C.qclaimApprove(sub,ctx());
    s.ok('an unpriced unlinked claim says price first',/price/i.test(C.qclaimApprove(C.qclaimSubmit(n,{hasBill:true}).claim,ctx()).error));
    s.ok('an unlinked claim cannot be approved',!r.ok&&r.row===undefined);
    s.ok('nor with a bill given, while the vendor is missing',!C.qclaimApprove(sub,ctx()).ok);
    s.eq('a decided claim keeps its status',C.qclaimStatusFor(Object.assign({},c,{status:'deducted'}),{hasBill:false}),'deducted');
    s.ok('a draft is not approved before it is sent',!C.qclaimApprove(c,ctx()).ok);
  }
  s.eq('a washing claim: the external unit may be unknown, so unlinked',C.qclaimStatusFor(make([row(1,{job:'washing',vendorId:null,vendorName:'Washing unit'})]),{hasBill:true}),'unlinked');
  s.eq('a washing claim with its unit and bill is waiting',C.qclaimSubmit(make([row(1,{job:'washing',vendorId:'w-1',vendorName:'Washing unit'})]),{hasBill:true}).claim.status,'waiting');

  s.section('owner only');
  {
    const c=pw(make([row(1)]));
    s.ok('no one named as owner',!C.qclaimCanApprove(c,'qc1',owner).ok);
    s.ok('an owner',C.qclaimCanApprove(c,'owner1',owner).ok);
    s.ok('without a predicate nobody',!C.qclaimCanApprove(c,'owner1').ok);
    s.ok('a truthy non-true answer is not enough',!C.qclaimCanApprove(c,'x',()=>'yes').ok);
    const r=C.qclaimApprove(c,ctx({user:'qc1'}));
    s.ok('a manager cannot approve or get a row',!r.ok&&!r.row);
    s.ok('a manager cannot reject',!C.qclaimReject(c,{user:'qc1',isOwner:owner},'no').ok);
  }

  s.section('approving: the adjust row');
  {
    const c=pw(make([row(1),row(2)])),r=C.qclaimApprove(c,ctx());
    s.ok('approved into a deduction',r.ok&&r.claim.status==='deducted'&&r.claim.decidedBy==='owner1'&&r.claim.decidedAt===AT);
    s.eq('its row id comes from the claim',r.row.id,'VA-CL-0000001-A0');
    s.eq('same number on the claim',r.claim.adjustNo,'VA-CL-0000001-A0');
    s.eq('minus the amount',r.row.data.amount,-80);
    s.eq('kind adjust, posted',r.row.data.kind+'/'+r.row.data.status,'adjust/posted');
    s.eq('on the vendor and the bill',r.row.data.vendor+'/'+r.row.data.bill+'/'+r.row.data.po+'/'+r.row.data.job,'v-a/PO-017-stitching/PO-017/stitching');
    s.ok('a reason is written',/CL-1/.test(r.row.data.note)&&r.row.data.note.length>5);
    s.eq('pieces it is for',r.row.data.pieces,8);
    s.eq('was null: a new row',r.row.was,null);
    s.eq('the claim remembers what was taken',r.claim.deducted,80);
    s.eq('the input claim is untouched',c.status,'waiting');
    s.eq('the same claim gives the same row id again',C.qclaimApprove(c,ctx({at:AT+5})).row.id,r.row.id);
    const twice=C.qclaimApprove(r.claim,ctx());
    s.ok('approving twice is a no-op with the same number',twice.ok&&twice.noop&&twice.row===null&&twice.adjustNo==='VA-CL-0000001-A0'&&twice.claim===r.claim);
    const big=C.qclaimAdjust(c,90,'extra').claim,k=C.qclaimApprove(big,ctx());
    s.eq('the manager’s figure is what is taken',k.row.data.amount,-90);
    s.ok('the reason is in the row',/extra/.test(k.row.data.note));
  }
  {
    const c=pw(make([row(1)]));
    s.ok('the amount cannot exceed the bill',!C.qclaimApprove(c,ctx({bill:{id:'B',total:39}})).ok);
    s.ok('exactly the bill is allowed',C.qclaimApprove(c,ctx({bill:{id:'B',total:40}})).ok);
    s.ok('no bill given: refused, no row',!C.qclaimApprove(c,ctx({bill:null})).ok);
    const big=C.qclaimAdjust(c,41,'more').claim;
    s.ok('an asked figure above the bill is refused too',!C.qclaimApprove(big,ctx({bill:{id:'B',total:40}})).ok);
  }

  s.section('bill already paid: the next bill');
  {
    const c=pw(make([row(1),row(2)])),r=C.qclaimApprove(c,ctx({billPaid:true}));
    s.ok('waiting for the next bill',r.ok&&r.claim.status==='next_bill'&&r.row===null&&r.adjustNo==='');
    s.eq('what is owed',JSON.stringify(r.owed),JSON.stringify({vendorId:'v-a',amount:80}));
    const again=C.qclaimApprove(r.claim,ctx({billPaid:true}));
    s.ok('again while still paid: no-op, no row',again.ok&&again.noop&&again.row===null);
    const next=C.qclaimApprove(r.claim,ctx({bill:{id:'PO-018-stitching',total:300}}));
    s.ok('the next bill books it',next.ok&&next.claim.status==='deducted'&&next.row.data.amount===-80&&next.row.data.bill==='PO-018-stitching');
    s.eq('the row id is the same claim-made id',next.row.id,'VA-CL-0000001-A0');
    s.ok('once deducted it is not booked a second time',C.qclaimApprove(next.claim,ctx({bill:{id:'PO-019-stitching',total:300}})).noop===true);
  }

  s.section('approve is refused until priced');
  {
    const c=wait(make([row(1),row(2)])),r=C.qclaimApprove(c,ctx());
    s.ok('refused with a clear reason, no row, status unchanged',!r.ok&&/price/i.test(r.error)&&!r.row&&c.status==='waiting');
    s.ok('also when the bill is paid',!C.qclaimApprove(c,ctx({billPaid:true})).ok);
    const p=price(c);
    s.ok('priced, it goes through',C.qclaimApprove(p,ctx()).ok&&C.qclaimApprove(p,ctx()).row.data.amount===-80);
    s.ok('an unpriced claim can still be rejected by the owner',C.qclaimReject(c,ctx(),'not ours').ok);
    s.ok('and reversed without money',(()=>{const r=C.qclaimReverse(c,['PO-017-W-1'],{});return r.ok&&r.row===null&&r.claim.pieces===4&&!('amount' in r.claim);})());
  }

  s.section('rejecting');
  {
    const c=pw(make([row(1)]));
    s.ok('needs a reason',!C.qclaimReject(c,ctx(),'').ok&&!C.qclaimReject(c,ctx(),'   ').ok);
    const r=C.qclaimReject(c,ctx(),'Not the vendor’s fault');
    s.ok('rejected with a reason',r.ok&&r.claim.status==='rejected'&&r.claim.rejectReason==='Not the vendor’s fault');
    s.ok('a rejected claim cannot be approved',!C.qclaimApprove(r.claim,ctx()).ok);
    s.ok('a deducted claim cannot be rejected',!C.qclaimReject(C.qclaimApprove(c,ctx()).claim,ctx(),'x').ok);
  }

  s.section('undoing the rework reverses the claim');
  {
    const c=pw(make([row(1),row(2,{size:'L',total:6})]));
    const n=C.qclaimReverse(c,['PO-017-W-9'],{by:'qc1',at:AT,date:DAY});
    s.ok('an unrelated undo changes nothing',n.noop&&n.row===null&&n.claim===c);
    const part=C.qclaimReverse(c,['PO-017-W-1'],{by:'qc1',at:AT,date:DAY});
    s.ok('before a deduction the claim shrinks, no row',part.ok&&part.row===null&&part.claim.pieces===6&&part.claim.amount===60&&part.claim.items.length===1);
    s.ok('the same undo again is a no-op',C.qclaimReverse(part.claim,['PO-017-W-1'],{}).noop===true);
    const all=C.qclaimReverse(c,['PO-017-W-1','PO-017-W-2'],{by:'qc1',at:AT,date:DAY});
    s.ok('every row undone: the claim is closed, no row',all.claim.status==='closed'&&all.row===null&&all.claim.pieces===0);
    const adj=C.qclaimAdjust(c,50,'agreed').claim,sh=C.qclaimReverse(adj,['PO-017-W-1'],{});
    s.eq('a manager’s own figure is cleared when the claim shrinks',sh.claim.adjAmount,null);
    s.ok('a closed claim is not reversed again',C.qclaimReverse(all.claim,['PO-017-W-1'],{}).noop===true);
  }
  {
    const ded=C.qclaimApprove(pw(make([row(1),row(2,{size:'L',total:6})])),ctx()).claim;
    s.eq('deducted 100',ded.deducted,100);
    const all=C.qclaimReverse(ded,['PO-017-W-1','PO-017-W-2'],{by:'owner1',at:AT+9,date:DAY});
    s.ok('undo after deduct: a reversing row of the full amount',all.ok&&all.claim.status==='closed'&&all.row.data.amount===100&&all.row.data.kind==='adjust'&&all.row.data.pieces===0);
    s.eq('its id is made from the claim',all.row.id,'VA-CL-0000001-R1');
    s.eq('nothing is left deducted',all.claim.deducted,0);
    s.ok('once: the same undo again gives no second row',C.qclaimReverse(all.claim,['PO-017-W-1','PO-017-W-2'],{}).noop===true);
    s.eq('the same undo on the same state gives the same row id',C.qclaimReverse(ded,['PO-017-W-1','PO-017-W-2'],{date:DAY}).row.id,all.row.id);
    const part=C.qclaimReverse(ded,['PO-017-W-2'],{by:'owner1',at:AT+9,date:DAY});
    s.ok('one row undone: the difference goes back',part.row.data.amount===60&&part.claim.deducted===40&&part.claim.amount===40&&part.claim.status==='deducted');
    const rest=C.qclaimReverse(part.claim,['PO-017-W-1'],{date:DAY});
    s.ok('the second partial undo has its own row and the total returned is the whole',rest.row.id==='VA-CL-0000001-R2'&&rest.row.data.amount===40&&rest.claim.deducted===0);
    const nb=C.qclaimApprove(pw(make([row(1)])),ctx({billPaid:true})).claim,nr=C.qclaimReverse(nb,['PO-017-W-1'],{});
    s.ok('waiting for the next bill: closed, nothing to reverse',nr.claim.status==='closed'&&nr.row===null);
  }

  s.section('the printable sheet');
  {
    const c=C.qclaimAdjust(price(make([row(1),row(2,{size:'L',total:6,fault:'hole'})])),70,'partly ours').claim,p=C.qclaimPdfData(c,{proofs:['ph/1','ph/2'],showMoney:true});
    s.eq('title',p.title,'Claim CL-1');
    s.eq('figures are the claim’s own',[p.pieces,p.rate,p.amount,p.adjAmount,p.ask].join(),'10,10,100,70,70');
    s.eq('proofs',p.proofRefs.join(),'ph/1,ph/2');
    s.ok('the request says the vendor, the PO, the asked amount and why',/Vendor A/.test(p.adjustRequest)&&/PO-017/.test(p.adjustRequest)&&/70 rupees/.test(p.adjustRequest)&&/partly ours/.test(p.adjustRequest));
    s.eq('items',p.items.length,2);
    s.eq('the proof of the claim when none is given',C.qclaimPdfData(c).proofRefs.join(),'ph/1');
    s.eq('an unlinked vendor is said so',C.qclaimPdfData(make([row(1,{vendorId:null,vendorName:''})])).vendorName,'Vendor not linked');
    s.ok('no number beyond the claim’s',!/\b(?:Rs|PKR)\b/.test(p.adjustRequest));
    const hide=x=>{const q=C.qclaimPdfData(c,x),t=JSON.stringify(q);return q.rate===null&&q.amount===null&&q.adjAmount===null&&q.ask===null&&q.adjReason===''&&q.pieces===10&&q.items.length===2&&q.proofRefs.length===1&&!/rupee|partly ours|\b(?:100|70)\b/.test(t);};
    s.ok('no showMoney: no money anywhere, pieces and proofs stay',hide({}));
    s.ok('showMoney not exactly true: no money',hide({showMoney:1})&&hide({showMoney:'yes'}));
    s.ok('an unpriced claim shows no money even with showMoney',(()=>{const q=C.qclaimPdfData(make([row(1),row(2)]),{showMoney:true});return q.priced===false&&q.rate===null&&q.amount===null&&q.ask===null&&!/rupee/.test(q.adjustRequest)&&/stitching/.test(q.adjustRequest)&&q.pieces===8;})());
    s.ok('the QC-side sheet (no showMoney) names the faults in the request',/4 stitching/.test(C.qclaimPdfData(make([row(1)])).adjustRequest));
  }

  s.section('the row fits the vendor book rule');
  {
    const r=C.qclaimApprove(pw(make([row(1)])),ctx({bill:{id:'PO-018-printing',total:500}}));
    s.eq('exactly the keys vacAdjust writes, and no claimId',Object.keys(r.row.data).sort().join(),'amount,bill,by,date,edits,job,kind,no,note,pieces,po,rev,status,ts,vendor');
    s.ok('the id is VA- and 13 of 0-9 A-Z -',/^VA-[0-9A-Z-]{13}$/.test(r.row.id)&&r.row.id==='VA-CL-0000001-A0');
    s.eq('po and job are the bill\'s own (the next bill is not the claim\'s PO)',JSON.stringify([r.row.data.po,r.row.data.job]),JSON.stringify(['PO-018','printing']));
    s.ok('the note is 200 characters at most',r.row.data.note.length<=200);
    s.eq('bill parts',JSON.stringify(C.qclaimBillParts('PO-1404-embroidery')),JSON.stringify({po:'PO-1404',job:'embroidery'}));
    s.ok('a claim number of 8 digits is not built',!C.qclaimBuild([row(1)],{id:'CL-12345678'}).ok);
  }

  s.section('source rules');
  {
    const src=require('fs').readFileSync(require('path').join(__dirname,'..','js','qc-claims-core.js'),'utf8');
    s.ok('no Firestore, no DOM',!/\b(?:getDoc|setDoc|runTransaction|writeBatch|document\.|window\.|localStorage)\b/.test(src));
    s.ok('every top-level name is prefixed qclaim',(src.match(/^(?:const|function|let|var)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(m=>/\s(qclaim)/.test(m)));
  }
  return s;
};

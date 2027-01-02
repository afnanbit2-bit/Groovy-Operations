/* QC supplier claims, reading and saving (js/qc-claims-data.js) on a fake store: the QC side never writes or reads money, an owner's price / approval / reversal is one transaction
   with the vendor book row and the touch of its bill, a second approval writes nothing, a paid bill waits for the next one. No names or prices are real: Vendor A, rate 10. */
'use strict';
const harness=require('./harness');
const J=JSON.stringify,clone=v=>JSON.parse(J(v));

module.exports=async function(){
  const s=harness.suite('qc-claims-data');
  const today=new Date(Date.now()+5*3600000).toISOString().slice(0,10);
  const newDb=()=>({vendor_book:{'V-asghar':{kind:'vendor',no:'V-asghar',vendor:'V-asghar',date:'2026-01-01',amount:0,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],name:'Asghar Printing',names:[],stores:[]}},acct_vendors:{},qc_claims:{},qc_claim_money:{}});
  /* one app for each login over the same store; the store refuses what the rules would: money for anybody but an owner, a QC manager's write of more than a draft */
  const locks=new Map(),mk=(u,db,log)=>{
    const OWN=['afnan','ammar'],snap=(c,id)=>({id,exists:()=>!!(db[c]||{})[id],data:()=>clone(db[c][id])}),ctl={};
    const deny=(c,w)=>{if(c==='qc_claim_money'&&!OWN.includes(u))throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});log.push((w?'write ':'read ')+c+' '+u);};
    const app=harness.loadApp({files:['js/store-accounts.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js','js/vendor-accounts-data.js','js/qc-claims-core.js','js/qc-claims-data.js'],session:{u,name:u,role:'x'},globals:{allPasses:[],
      phIsOwner:x=>OWN.includes(x),qcfHasRole:(x,r)=>x==='shahmeer'&&r==='qc_manager',qcv1On:()=>true,
      doc:(_d,c,id)=>({col:c,id}),collection:(_d,c)=>({col:c}),where:(f,op,v)=>({f,op,v}),query:(c,w)=>({col:c.col,w}),
      getDocs:async q=>{deny(q.col);return{metadata:{fromCache:!!ctl.off},docs:Object.keys(db[q.col]||{}).filter(id=>!q.w||db[q.col][id][q.w.f]===q.w.v).map(id=>snap(q.col,id))};},
      getDoc:async r=>{deny(r.col);return Object.assign(snap(r.col,r.id),{metadata:{fromCache:false}});},
      runTransaction:(_d,fn)=>locks.set(db,(locks.get(db)||Promise.resolve()).catch(()=>{}).then(async()=>{   // one transaction at a time, like the server
        const ops=[];if(ctl.before){const f=ctl.before;ctl.before=null;f();}
        const out=await fn({get:async r=>{deny(r.col);return snap(r.col,r.id);},set:(r,d)=>{deny(r.col,true);ops.push([r,clone(d)]);}});
        ops.forEach(([r,d])=>{db[r.col]=db[r.col]||{};db[r.col][r.id]=d;});return out;})).get(db)}});
    app.setPos=l=>app.run('allPOs='+J(l));
    app.setPos([{id:'PO-1404',flow:2,code:'T',name:'Tee',createdAt:today,qty:120,jobs:[{kind:'printing',vendor:'Asghar Printing'}]},{id:'PO-1405',flow:2,code:'T',name:'Tee',createdAt:today,qty:10,jobs:[{kind:'printing',vendor:'Asghar Printing'}]}]);
    return{app,ctl};
  };
  const eq=(n,a,b)=>s.eq(n,J(a),J(b));
  const fails=async p=>{try{await p;return'saved';}catch(e){return e.message;}};
  const rows=(a,o)=>[1,2].map(n=>Object.assign({id:'PO-1404-W-'+a+n,poId:'PO-1404',size:n===1?'M':'L',total:n===1?4:6,outcome:'failed',fault:'smudge',vendorId:'V-asghar',vendorName:'Vendor A',job:'printing'},o||{}));
  const MONEY=['rate','amount','adjAmount','adjReason','pricedBy','pricedAt','deducted'],has=d=>MONEY.filter(k=>k in d);
  const db=newDb(),log=[],qc=mk('shahmeer',db,log),own=mk('afnan',db,log),acc=mk('mustafa',db,log),other=mk('raees',db,log);
  const Q=(a,code)=>a.app.run(code);

  s.section('the QC manager: open and send, no money');
  {
    const r=await Q(qc,`qclaimdCreate(${J(rows('a'))},{proofRef:'ph/1'})`);
    s.ok('a draft CL-1 from the failed rows',r.ok&&r.claim.id==='CL-1'&&r.claim.status==='draft'&&r.claim.pieces===10);
    eq('saved with no money key',[has(db.qc_claims['CL-1']).length,Object.keys(db.qc_claim_money).length],[0,0]);
    s.ok('the same rows again are in a claim already',!(await Q(qc,`qclaimdCreate(${J(rows('a'))},{})`)).ok);
    eq('a second claim takes the next number',(await Q(qc,`qclaimdCreate(${J(rows('b'))},{})`)).claim.id,'CL-2');
    s.ok('an owner does not open one',/Only the QC manager/.test(await fails(Q(own,`qclaimdCreate(${J(rows('c'))},{})`))));
    s.ok('Accounts does not either',/Only the QC manager/.test(await fails(Q(acc,`qclaimdCreate(${J(rows('c'))},{})`))));
    const sub=await Q(qc,"qclaimdSubmit('CL-1')");
    eq('sent: waiting, rev 2, still no money',[sub.claim.status,db.qc_claims['CL-1'].rev,has(db.qc_claims['CL-1']).length],['waiting',2,0]);
    s.ok('a claim that is not a draft is not sent again',!(await Q(qc,"qclaimdSubmit('CL-1')")).ok);
    s.ok('the QC side refuses a document with a rate',/holds no money/.test(await fails(Q(qc,"(async()=>qclaimdNoMoney({id:'CL-1',rate:10}))()"))));
    s.ok('QC never touched qc_claim_money',!log.some(l=>/qc_claim_money shahmeer/.test(l)));
  }

  s.section('the owner side: price, adjust');
  {
    s.ok('QC cannot price',/Only an owner/.test(await fails(Q(qc,"qclaimdPrice('CL-1',10)"))));
    s.ok('Accounts cannot price',/Only an owner/.test(await fails(Q(acc,"qclaimdPrice('CL-1',10)"))));
    s.ok('a rate of 0 is refused',!(await Q(own,"qclaimdPrice('CL-1',0)")).ok);
    const p=await Q(own,"qclaimdPrice('CL-1',10)");
    eq('priced: the money is in its own document, the claim has none',[p.claim.amount,db.qc_claim_money['CL-1'].rate,has(db.qc_claims['CL-1']).length,db.qc_claims['CL-1'].rev,db.qc_claim_money['CL-1'].rev],[100,10,0,3,3]);
    eq('the owner reads it with its money',(await Q(own,'qclaimdLoad()')).map(c=>[c.id,c.amount||null]),[['CL-2',null],['CL-1',100]]);
    const before=log.length,list=await Q(qc,'qclaimdLoad()');
    s.ok('the QC manager reads claims with no money and never asks for the money',list.every(c=>has(c).length===0)&&!log.slice(before).some(l=>/qc_claim_money/.test(l)));
    s.ok('somebody who reads nothing gets the same list without money',(await Q(acc,'qclaimdLoad()')).every(c=>has(c).length===0));
    const a=await Q(own,"qclaimdAdjust('CL-1',80,'Half the pieces are fine')");
    eq('an own figure with its reason, rev + 1',[a.claim.adjAmount,db.qc_claim_money['CL-1'].adjAmount,db.qc_claims['CL-1'].rev],[80,80,4]);
    s.ok('an own figure needs a reason',!(await Q(own,"qclaimdAdjust('CL-1',70,'')")).ok);
    const re=await Q(own,"qclaimdPrice('CL-1',10)");
    eq('priced again: the own figure is cleared',[re.claim.adjAmount,db.qc_claim_money['CL-1'].adjAmount],[null,null]);
  }

  s.section('approve: one transaction, one row, once');
  {
    await Q(own,'vadLoad()');
    await Q(own,"vadSave(vacSetPrice(vadLines().find(l=>l.po==='PO-1404'),50,vadMeta(),{reason:'New rate'}))");
    eq('the bill is 6000',db.vendor_book['PO-1404-printing'].amount,6000);
    const rev0=db.vendor_book['PO-1404-printing'].rev,a=await Q(own,"qclaimdApprove('CL-1')");
    s.ok('approved',a.ok&&!a.noop&&a.adjustNo==='VA-CL-0000001-A0');
    const row=db.vendor_book['VA-CL-0000001-A0'];
    eq('the row is a plain adjust row of the vendor book',[row.kind,row.amount,row.bill,row.po,row.job,row.status,row.by,row.vendor,row.pieces],['adjust',-100,'PO-1404-printing','PO-1404','printing','posted','afnan','V-asghar',10]);
    eq('its keys are exactly the ones the vendor book rule wants',Object.keys(row).sort().join(),'amount,bill,by,date,edits,job,kind,no,note,pieces,po,rev,status,ts,vendor');
    s.ok('its id fits the rule (VA- and 13 of 0-9 A-Z -)',/^VA-[0-9A-Z-]{13}$/.test(row.no)&&row.note.length<=200);
    eq('the bill is touched, rev + 1, and is 5900 now',[db.vendor_book['PO-1404-printing'].rev,Q(own,"vadLines().find(l=>l.po==='PO-1404').total")],[rev0+1,5900]);
    eq('the claim is deducted with its money',[db.qc_claims['CL-1'].status,db.qc_claims['CL-1'].adjustNo,db.qc_claims['CL-1'].billId,db.qc_claim_money['CL-1'].deducted,has(db.qc_claims['CL-1']).length],['deducted','VA-CL-0000001-A0','PO-1404-printing',100,0]);
    const n=Object.keys(db.vendor_book).length,rev1=db.vendor_book['PO-1404-printing'].rev,cr=db.qc_claims['CL-1'].rev,again=await Q(own,"qclaimdApprove('CL-1')");
    s.ok('approving again: a no-op',again.ok&&again.noop);
    eq('… nothing written: no second row, bill and claim unchanged',[Object.keys(db.vendor_book).length,db.vendor_book['PO-1404-printing'].rev,db.qc_claims['CL-1'].rev],[n,rev1,cr]);
    /* a claim whose row is there already (the claim doc is behind): the row is found, nothing is written */
    db.qc_claims['CL-2']=Object.assign({},db.qc_claims['CL-2'],{status:'waiting',rev:2});db.qc_claim_money['CL-2']={id:'CL-2',rate:10,amount:100,adjAmount:null,adjReason:'',pricedBy:'afnan',pricedAt:1,rev:2};
    db.vendor_book['VA-CL-0000002-A0']={kind:'adjust',no:'VA-CL-0000002-A0',rev:1,status:'posted'};
    const found=await Q(own,"qclaimdApprove('CL-2')");
    s.ok('a row with its id is there: nothing written',found.ok&&found.noop&&db.qc_claims['CL-2'].status==='waiting');
    delete db.vendor_book['VA-CL-0000002-A0'];
  }

  s.section('two approvals at once');
  {
    const d2=newDb(),l2=[],o1=mk('afnan',d2,l2),o2=mk('ammar',d2,l2),q=mk('shahmeer',d2,l2);
    await o1.app.run('vadLoad()');await o1.app.run("vadSave(vacSetPrice(vadLines().find(l=>l.po==='PO-1404'),50,vadMeta(),{reason:'New rate'}))");
    await q.app.run(`qclaimdCreate(${J(rows('z'))},{})`);await q.app.run("qclaimdSubmit('CL-1')");await o1.app.run("qclaimdPrice('CL-1',10)");
    const [a,b]=await Promise.all([o1.app.run("qclaimdApprove('CL-1')"),o2.app.run("qclaimdApprove('CL-1')")].map(p=>p.then(x=>x,e=>({ok:false,error:e.message,stale:e.stale}))));
    eq('one row, one deduction, whoever was second',[Object.keys(d2.vendor_book).filter(k=>k.startsWith('VA-')).length,d2.vendor_book['PO-1404-printing'].rev,d2.qc_claim_money['CL-1'].deducted],[1,2,100]);
    s.ok('the second one is a no-op or a "look again"',[a,b].filter(x=>x.ok&&!x.noop).length===1&&[a,b].every(x=>x.ok||x.stale||/changed/.test(x.error)));
  }

  s.section('reject, unlinked, too much');
  {
    s.ok('a reason is needed',!(await Q(own,"qclaimdReject('CL-2','')")).ok);
    const r=await Q(own,"qclaimdReject('CL-2','Not our fault')");
    eq('rejected, no row',[r.claim.status,db.qc_claims['CL-2'].rejectReason,Object.keys(db.vendor_book).filter(k=>k.startsWith('VA-')).length],['rejected','Not our fault',1]);
    s.ok('a rejected claim is not approved',!(await Q(own,"qclaimdApprove('CL-2')")).ok);
    await Q(qc,`qclaimdCreate(${J(rows('u',{vendorId:null}))},{})`);await Q(qc,"qclaimdSubmit('CL-3')");
    eq('no vendor: unlinked after sending',db.qc_claims['CL-3'].status,'unlinked');
    s.ok('… and cannot be approved before it is priced and linked',!(await Q(own,"qclaimdApprove('CL-3')")).ok);
    await Q(qc,`qclaimdCreate(${J(rows('v',{job:'washing'}))},{})`);await Q(qc,"qclaimdSubmit('CL-4')");
    eq('a job with no bill in the book: sent as unlinked',db.qc_claims['CL-4'].status,'unlinked');
  }

  s.section('the bill is paid: the claim waits for the next one');
  {
    const d3=newDb(),l3=[],o=mk('afnan',d3,l3),q=mk('shahmeer',d3,l3);
    await o.app.run('vadLoad()');
    for(const po of['PO-1404','PO-1405'])await o.app.run(`vadSave(vacSetPrice(vadLines().find(l=>l.po==='${po}'),50,vadMeta(),{reason:'New rate'}))`);
    const total=d3.vendor_book['PO-1404-printing'].amount;
    await o.app.run(`vadPay({vendor:'V-asghar',bill:'PO-1404-printing',amount:${total},date:'${today}',method:'cash',sure:true},null)`);
    eq('the first bill is paid',o.app.run("vadLines().find(l=>l.po==='PO-1404').state"),'paid');
    await q.app.run(`qclaimdCreate(${J(rows('p'))},{})`);await q.app.run("qclaimdSubmit('CL-1')");await o.app.run("qclaimdPrice('CL-1',10)");
    const n=Object.keys(d3.vendor_book).length,r=await o.app.run("qclaimdApprove('CL-1')");
    eq('next_bill: no row, the claim says so, the amount owed is kept',[r.claim.status,r.owed&&r.owed.amount,Object.keys(d3.vendor_book).length,d3.qc_claims['CL-1'].status,d3.qc_claim_money['CL-1'].amount],['next_bill',100,n,'next_bill',100]);
    const again=await o.app.run("qclaimdApprove('CL-1')");
    s.ok('asked again while the next bill is there: taken off it (PO-1405 is 500)',again.ok&&!again.noop&&again.row.data.bill==='PO-1405-printing');
    const row=d3.vendor_book['VA-CL-0000001-A0'];
    eq('the row is on the next bill, with its po and job',[row&&row.bill,row&&row.po,row&&row.job,row&&row.amount,d3.qc_claims['CL-1'].status,d3.qc_claims['CL-1'].billId],['PO-1405-printing','PO-1405','printing',-100,'deducted','PO-1405-printing']);
    eq('the next bill is touched',d3.vendor_book['PO-1405-printing'].rev>=2,true);
  }

  s.section('a rework result undone');
  {
    const d4=newDb(),l4=[],o=mk('afnan',d4,l4),q=mk('shahmeer',d4,l4);
    await o.app.run('vadLoad()');await o.app.run("vadSave(vacSetPrice(vadLines().find(l=>l.po==='PO-1404'),50,vadMeta(),{reason:'New rate'}))");
    await q.app.run(`qclaimdCreate(${J(rows('r'))},{})`);
    const cut=await q.app.run("qclaimdReverse('CL-1',['PO-1404-W-r1'])");
    eq('QC cuts its own draft: 6 pieces left, no money key',[cut.claim.pieces,d4.qc_claims['CL-1'].pieces,has(d4.qc_claims['CL-1']).length],[6,6,0]);
    await q.app.run("qclaimdSubmit('CL-1')");
    s.ok('QC cannot cut a claim that was sent',/Only an owner cuts back/.test(await fails(q.app.run("qclaimdReverse('CL-1',['PO-1404-W-r2'])"))));
    await o.app.run("qclaimdPrice('CL-1',10)");await o.app.run("qclaimdApprove('CL-1')");
    eq('deducted 60',[d4.qc_claim_money['CL-1'].deducted,d4.vendor_book['VA-CL-0000001-A0'].amount],[60,-60]);
    const rows0=Object.keys(d4.vendor_book).length,r=await o.app.run("qclaimdReverse('CL-1',['PO-1404-W-r2'])");
    eq('all rows gone: closed, a reversing row of +60 on the same bill, once',[r.claim.status,d4.vendor_book['VA-CL-0000001-R2']&&d4.vendor_book['VA-CL-0000001-R2'].amount,d4.vendor_book['VA-CL-0000001-R2']&&d4.vendor_book['VA-CL-0000001-R2'].bill,Object.keys(d4.vendor_book).length],['closed',60,'PO-1404-printing',rows0+1]);
    eq('the keys of the reversing row (R2: the draft was cut once before) are the rule\'s keys too',Object.keys(d4.vendor_book['VA-CL-0000001-R2']).sort().join(),'amount,bill,by,date,edits,job,kind,no,note,pieces,po,rev,status,ts,vendor');
    const rev=d4.vendor_book['PO-1404-printing'].rev,again=await o.app.run("qclaimdReverse('CL-1',['PO-1404-W-r2'])");
    s.ok('the same undo twice: a no-op, nothing written',again.ok&&again.noop&&Object.keys(d4.vendor_book).length===rows0+1&&d4.vendor_book['PO-1404-printing'].rev===rev);
    eq('the bill is whole again',o.app.run("vadLines().find(l=>l.po==='PO-1404').total"),6000);
    d4.vendor_book['PO-1404-printing']=Object.assign({},d4.vendor_book['PO-1404-printing'],{status:'void'});
    await q.app.run(`qclaimdCreate(${J(rows('s'))},{})`);await q.app.run("qclaimdSubmit('CL-2')");
    s.ok('an outsider reads no claim money',!/qc_claim_money/.test(J(await other.app.run('qclaimdLoad()').then(x=>x,e=>[e.message]))));
  }

  s.section('stale and offline');
  {
    const d5=newDb(),l5=[],o=mk('afnan',d5,l5),q=mk('shahmeer',d5,l5);
    await q.app.run(`qclaimdCreate(${J(rows('t'))},{})`);await q.app.run("qclaimdSubmit('CL-1')");
    o.ctl.before=()=>{Object.assign(d5.qc_claims['CL-1'],{rev:9});};
    s.ok('changed between the read and the save: refused, nothing written',/Somebody else changed/.test(await fails(o.app.run("qclaimdPrice('CL-1',10)")))&&!d5.qc_claim_money['CL-1']);
    o.ctl.off=true;
    s.ok('offline: the list is not read from the device copy',/offline/.test(await fails(o.app.run('qclaimdLoad()'))));
  }
  return s;
};

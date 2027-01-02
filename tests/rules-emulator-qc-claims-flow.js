/* tests/rules-emulator-qc-claims-flow.js: the whole QC supplier claim flow, run by the app's OWN data layer (js/qc-claims-data.js, js/vendor-accounts-data.js) against the real Firestore emulator,
   each person on their own login, with the v2 candidate rules plus rules-candidates/qc-claims.rules.txt. Not a *.test.js: it needs firebase-tools, Java and @firebase/rules-unit-testing. From a scratch directory with its own firebase.json:
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-qcl "node <repo>/tests/rules-emulator-qc-claims-flow.js"
   Rules text: RULES_BASE = candidate-final-v2.readable.rules (default; the stripped file has the same rules with short function names, so the claims block, written with the readable names, cannot be put into it
   by hand: the test checks that shortnames.mangle(readable) gives the stripped file, so the two are one ruleset). Made-up data: Vendor "Nisa Embroidery", rate 50.
   The data layer's globals (doc, getDoc, getDocs, runTransaction, db) are the emulator's own, per login. A step that a person may not do is replayed: the writes the data layer made for an allowed step are captured (dry run, nothing saved) and sent
   again as each other login in one batch. */
'use strict';
const fs=require('fs'),path=require('path');
const REPO=path.join(__dirname,'..'),DIR='/mnt/project-files/qc-rules/release-package/v2/',BASE=process.env.RULES_BASE||DIR+'candidate-final-v2.readable.rules';
const blk=fs.readFileSync(path.join(REPO,'rules-candidates/qc-claims.rules.txt'),'utf8').split('\n').filter(l=>!l.startsWith('//')).join('\n');
const readable=fs.readFileSync(BASE,'utf8'),cand=readable.replace('function isGpManager() {',blk+'function isGpManager() {');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),FS=dep('firebase/firestore'),{doc,setDoc,getDoc,getDocs,collection,writeBatch,runTransaction,query,where}=FS;
const harness=require('./harness.js'),J=JSON.stringify,clone=v=>JSON.parse(J(v));

(async()=>{
  let bad=0,n=0;
  const t=async(name,want,f)=>{let ok=true;try{await f();}catch(e){ok=false;if(!/permission|denied/i.test(e.code+' '+e.message)){console.log('  ERR',e.message);ok=null;}}n++;if(ok!==want)bad++;console.log((ok===want?'  ok   ':'  FAIL ')+name+(ok===want?'':' -> '+(ok?'allowed':'refused')));};
  const check=(name,ok,why)=>{n++;if(!ok)bad++;console.log((ok?'  ok   ':'  FAIL ')+name+(ok||!why?'':' -> '+why));};
  if(!process.env.RULES_BASE){   // the readable candidate and the stripped one are one ruleset
    const {mangle}=require(path.join(REPO,'tools/rules/publish/shortnames.js')),crude=x=>x.split('\n').map(l=>l.replace(/^[ \t]+/,'')).filter(l=>l&&!/^\/\//.test(l)).join('\n').trim();
    let same=false;try{same=crude(mangle(readable).text)===crude(fs.readFileSync(DIR+'candidate-final-v2.stripped.rules','utf8'));}catch(e){console.log('  (stripped check:',e.message+')');}
    check('the readable candidate, shortnamed, is the stripped v2 candidate',same);
  }
  const env=await initializeTestEnvironment({projectId:'demo-qcl',firestore:{rules:cand}});
  const F={};['afnan','ammar','mustafa','shahmeer','faizan','raees','claude'].forEach(u=>{F[u]=env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore();});
  const day=new Date(Date.now()+5*3600000).toISOString().slice(0,10),OWN=['afnan','ammar'];
  const admin=async f=>{let r;await env.withSecurityRulesDisabled(async x=>{r=await f(x.firestore());});return r;};
  const stored=(c,id)=>admin(async d=>{const s=await getDoc(doc(d,c,id));return s.exists()?s.data():null;});
  const vendor={kind:'vendor',no:'V-nisa01',vendor:'V-nisa01',date:'2026-01-01',amount:0,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],name:'Nisa Embroidery',names:[],stores:[]};
  await admin(d=>setDoc(doc(d,'vendor_book','V-nisa01'),vendor));
  const POS=['PO-1404','PO-1405'].map(id=>({id,flow:2,code:'T1',name:'Tee',qty:120,createdAt:day,jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]}));
  const Rec={cap:null};   // dry run: the writes a transaction would make
  const mk=u=>{
    const db=F[u],app=harness.loadApp({files:['js/store-accounts.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js','js/vendor-accounts-data.js','js/qc-claims-core.js','js/qc-claims-data.js'],session:{u,name:u,role:'x'},
      globals:{allPasses:[],console:{log(){},info(){},warn(){},error(){}},db,phIsOwner:x=>OWN.includes(x),qcfHasRole:(x,r)=>x==='shahmeer'&&r==='qc_manager',qcv1On:()=>true,doc,collection,getDocs,getDoc,where,query,
        runTransaction:(d,fn)=>!Rec.cap?runTransaction(d,fn):runTransaction(d,async tx=>fn({get:r=>tx.get(r),set:(r,data)=>{Rec.cap.push({col:r.parent.id,id:r.id,data:clone(data)});}}))}});
    app.run('allPOs='+J(POS));return app;
  };
  const A={};['afnan','shahmeer','mustafa'].forEach(u=>{A[u]=mk(u);});
  const run=(u,code)=>A[u].run(code),fails=async p=>{try{await p;return'saved';}catch(e){return e.message;}};
  const capture=async f=>{Rec.cap=[];try{await f();return Rec.cap;}finally{Rec.cap=null;}};
  const replay=(u,ops)=>()=>{const b=writeBatch(F[u]);ops.forEach(o=>b.set(doc(F[u],o.col,o.id),o.data));return b.commit();};
  const rows=(a,o)=>[1,2].map(k=>Object.assign({id:'PO-1404-W-'+a+k,poId:'PO-1404',size:k===1?'M':'L',total:k===1?4:6,outcome:'failed',fault:'stitch',vendorId:null,vendorName:'Nisa Embroidery',job:'embroidery'},o||{}));
  const MONEY=['rate','amount','adjAmount','adjReason','pricedBy','pricedAt','deducted'];

  console.log('setup: the bills come from the app (vendor accounts), saved by Afnan');
  await run('afnan','vadLoad()');
  for(const po of['PO-1404','PO-1405'])await run('afnan',`vadSave(vacSetPrice(vadLines().find(l=>l.po==='${po}'),50,vadMeta(),{reason:'New rate'}))`);
  check('both bills are in the vendor book, 6000 each',(await stored('vendor_book','PO-1404-embroidery')||{}).amount===6000&&(await stored('vendor_book','PO-1405-embroidery')||{}).amount===6000);

  console.log('1. QC manager raises a claim (no money)');
  const c1=await run('shahmeer',`qclaimdCreate(${J(rows('a'))},{proofRef:'ph/1'})`);
  check('qclaimdCreate: a draft CL-1 saved under the rules',c1.ok&&c1.claim.id==='CL-1'&&!!(await stored('qc_claims','CL-1')),c1.error);
  const s1=await run('shahmeer',"qclaimdSubmit('CL-1')");
  check('qclaimdSubmit: draft -> unlinked (QC cannot know the vendor id), rev 2, accepted by the rules',s1.ok&&(await stored('qc_claims','CL-1')).status==='unlinked'&&(await stored('qc_claims','CL-1')).rev===2,s1.error||(await stored('qc_claims','CL-1')).status);
  check('the stored claim has no money key',MONEY.every(k=>!(k in (clone(c1.claim)))));
  check('the data layer refuses money keys itself',/holds no money/.test(await fails(run('shahmeer',"(async()=>qclaimdNoMoney({id:'CL-1',rate:10}))()"))));
  const raw=await stored('qc_claims','CL-1');
  await t('raw write as QC with a rate key (new claim) is refused by the rules',false,()=>setDoc(doc(F.shahmeer,'qc_claims','CL-77'),Object.assign({},raw,{id:'CL-77',status:'draft',rev:1,rate:50})));
  await t('raw write as QC with an amount key on the draft update is refused',false,()=>setDoc(doc(F.shahmeer,'qc_claims','CL-1'),Object.assign({},raw,{amount:200,rev:3})));
  await t('raw write as QC to qc_claim_money is refused',false,()=>setDoc(doc(F.shahmeer,'qc_claim_money','CL-1'),{id:'CL-1',rate:50,rev:3}));

  console.log('2. owner links the vendor and prices it; QC cannot read the money');
  const l1=await run('afnan',"qclaimdLink('CL-1','V-nisa01')");
  check('qclaimdLink: vendor set, waiting, rev + 1',l1.ok&&(await stored('qc_claims','CL-1')).vendorId==='V-nisa01'&&(await stored('qc_claims','CL-1')).rev===3,l1.error||l1.claim&&l1.claim.status);
  const p1=await run('afnan',"qclaimdPrice('CL-1',50)");
  const m1=await stored('qc_claim_money','CL-1'),k1=await stored('qc_claims','CL-1');
  check('qclaimdPrice: money document written (rate 50, amount 500), claim rev + 1, no money on the claim',p1.ok&&m1&&m1.rate===50&&m1.amount===500&&k1.rev===4&&MONEY.every(k=>!(k in k1)),p1.error);
  await t('QC manager reads the money document: refused',false,()=>getDoc(doc(F.shahmeer,'qc_claim_money','CL-1')));
  await t('QC manager lists the money collection: refused',false,()=>getDocs(collection(F.shahmeer,'qc_claim_money')));
  await t('QC manager still reads the claims (pieces, no money)',true,()=>getDocs(collection(F.shahmeer,'qc_claims')));
  const ql=await run('shahmeer','qclaimdLoad()');
  check('qclaimdLoad as QC: claims with no money key',ql.length===1&&MONEY.every(k=>!(k in ql[0])));

  console.log('3. owner approves on the open bill: one transaction; a second approval writes nothing');
  const bill0=await stored('vendor_book','PO-1404-embroidery');
  const a1=await run('afnan',"qclaimdApprove('CL-1')");
  const k2=await stored('qc_claims','CL-1'),m2=await stored('qc_claim_money','CL-1'),row=await stored('vendor_book','VA-CL-0000001-A0'),bill1=await stored('vendor_book','PO-1404-embroidery');
  check('qclaimdApprove accepted by the rules (claim deducted, money deducted 500, row A0 -500, bill touched rev + 1)',a1.ok&&k2.status==='deducted'&&k2.adjustNo==='VA-CL-0000001-A0'&&m2.deducted===500&&row&&row.amount===-500&&row.bill==='PO-1404-embroidery'&&bill1.rev===bill0.rev+1,a1.error||J([k2.status,m2&&m2.deducted,row&&row.amount,bill1.rev,bill0.rev]));
  const again=await run('afnan',"qclaimdApprove('CL-1')"),k3=await stored('qc_claims','CL-1'),bill2=await stored('vendor_book','PO-1404-embroidery');
  check('a second approval writes nothing (noop, claim rev and bill rev unchanged)',again.ok&&again.noop===true&&k3.rev===k2.rev&&bill2.rev===bill1.rev,J(again).slice(0,160));
  // the captured approval of a fresh claim, replayed as every other login
  await run('shahmeer',`qclaimdCreate(${J(rows('b'))},{proofRef:'ph/2'})`);await run('shahmeer',"qclaimdSubmit('CL-2')");await run('afnan',"qclaimdLink('CL-2','V-nisa01')");await run('afnan',"qclaimdPrice('CL-2',50)");
  const ops=await capture(()=>run('afnan',"qclaimdApprove('CL-2')"));
  check('the captured approval is 4 writes: claim, money, bill touch, row A0',ops.length===4&&['qc_claims','qc_claim_money','vendor_book'].every(c=>ops.some(o=>o.col===c))&&ops.some(o=>o.id==='VA-CL-0000002-A0'),ops.map(o=>o.col+'/'+o.id).join());
  check('nothing was saved by the dry run',(await stored('qc_claims','CL-2')).status==='waiting'&&!(await stored('vendor_book','VA-CL-0000002-A0')));
  for(const u of['mustafa','shahmeer','faizan','raees','claude'])await t(u+' replays the owner\'s approval: refused',false,replay(u,ops));
  check('…and nothing of it was kept',(await stored('qc_claims','CL-2')).status==='waiting'&&!(await stored('vendor_book','VA-CL-0000002-A0')));
  await t('Afnan replays it (control): allowed',true,replay('afnan',ops));
  await t('Afnan replays it a second time: refused (claim rev is not + 1 any more)',false,replay('afnan',ops));
  check('CL-2 is deducted once',(await stored('qc_claims','CL-2')).status==='deducted');

  console.log('5. rework undone after a deduction: the reversing row R1, once (on CL-1, taken off PO-1404)');
  const r0=await stored('vendor_book','PO-1404-embroidery'),rev1=await run('afnan',"qclaimdReverse('CL-1',['PO-1404-W-a1','PO-1404-W-a2'])");
  const rr=await stored('vendor_book','VA-CL-0000001-R1'),k4=await stored('qc_claims','CL-1'),m4=await stored('qc_claim_money','CL-1'),b4=await stored('vendor_book','PO-1404-embroidery');
  check('qclaimdReverse accepted: row R1 +500 on the same bill, claim closed, bill touched',rev1.ok&&!rev1.noop&&rr&&rr.amount===500&&rr.bill==='PO-1404-embroidery'&&k4.status==='closed'&&b4.rev===r0.rev+1,rev1.error||J([rr&&rr.amount,k4.status,b4.rev,r0.rev]));
  check('the claim money shows nothing deducted any more',m4&&m4.deducted===0,J(m4&&m4.deducted));
  const rev2=await run('afnan',"qclaimdReverse('CL-1',['PO-1404-W-a1','PO-1404-W-a2'])"),b5=await stored('vendor_book','PO-1404-embroidery');
  check('the same undo again: noop, no second row, bill untouched',rev2.ok&&rev2.noop===true&&!(await stored('vendor_book','VA-CL-0000001-R2'))&&b5.rev===b4.rev,J(rev2).slice(0,120));
  await t('a second reversing row R2 written by hand is refused (the claim is closed, bill rev not moved)',false,()=>{const b=writeBatch(F.afnan);b.set(doc(F.afnan,'vendor_book','VA-CL-0000001-R2'),Object.assign({},rr,{no:'VA-CL-0000001-R2'}));return b.commit();});

  console.log('4. the bill is paid: next_bill (no row), then approved again against the next unpaid bill');
  await run('afnan','vadLoad()');const total=await run('afnan',"vadLines().find(l=>l.po==='PO-1404').left");
  const pay=await run('afnan',`vadPay({vendor:'V-nisa01',bill:'PO-1404-embroidery',amount:${total},date:'${day}',method:'cash',sure:true},null)`).catch(e=>({error:e.message}));
  await run('afnan','vadLoad()');const st=await run('afnan',"vadLines().find(l=>l.po==='PO-1404').state");check('Afnan pays PO-1404 in full (the vendor accounts\' own payment, accepted by the rules): the bill is paid',st==='paid',J(pay).slice(0,200)+' state '+st);
  await run('shahmeer',`qclaimdCreate(${J(rows('c'))},{proofRef:'ph/3'})`);await run('shahmeer',"qclaimdSubmit('CL-3')");await run('afnan',"qclaimdLink('CL-3','V-nisa01')");await run('afnan',"qclaimdPrice('CL-3',50)");
  const rowsBefore=(await admin(async d=>(await getDocs(collection(d,'vendor_book'))).size)),n1=await run('afnan',"qclaimdApprove('CL-3')"),k5=await stored('qc_claims','CL-3');
  check('paid bill: status next_bill, owed 500, no row written',n1.ok&&k5.status==='next_bill'&&n1.owed&&n1.owed.amount===500&&(await admin(async d=>(await getDocs(collection(d,'vendor_book'))).size))===rowsBefore&&!(await stored('vendor_book','VA-CL-0000003-A0')),n1.error||J([k5.status,n1.owed]));
  const b6was=(await stored('vendor_book','PO-1405-embroidery')).rev,n2=await run('afnan',"qclaimdApprove('CL-3')"),row3=await stored('vendor_book','VA-CL-0000003-A0'),k6=await stored('qc_claims','CL-3'),b6=await stored('vendor_book','PO-1405-embroidery');
  check('approved again: row A0 -500 on the next bill PO-1405 (its po and job), claim deducted, that bill touched',n2.ok&&!n2.noop&&row3&&row3.amount===-500&&row3.bill==='PO-1405-embroidery'&&row3.po==='PO-1405'&&row3.job==='embroidery'&&k6.status==='deducted'&&k6.billId==='PO-1405-embroidery'&&b6.rev===b6was+1,n2.error||J([row3&&row3.bill,k6.status]));

  console.log('6. Accounts-only (Mustafa), QC, faizan, raees and the QA login cannot write money');
  const pops=await capture(()=>run('afnan',"qclaimdPrice('CL-3',60)").catch(()=>null));
  for(const u of['mustafa','shahmeer','faizan','raees','claude']){
    await t(u+' writes a money document',false,()=>setDoc(doc(F[u],'qc_claim_money','CL-9'),{id:'CL-9',rate:50,amount:500,rev:1}));
    await t(u+' changes the money of CL-3',false,()=>setDoc(doc(F[u],'qc_claim_money','CL-3'),Object.assign({},m1,{id:'CL-3',rate:1,rev:9})));
    await t(u+' reads the money of CL-3',false,()=>getDoc(doc(F[u],'qc_claim_money','CL-3')));
  }
  check('data layer: Mustafa cannot price, approve or reject (an owner does)',/Only an owner/.test(await fails(run('mustafa',"qclaimdPrice('CL-3',1)")))&&/Only an owner/.test(await fails(run('mustafa',"qclaimdApprove('CL-3')")))&&/Only an owner/.test(await fails(run('mustafa',"qclaimdReject('CL-3','x')"))));
  check('data layer: QC cannot price or approve',/Only an owner/.test(await fails(run('shahmeer',"qclaimdPrice('CL-3',1)")))&&/Only an owner/.test(await fails(run('shahmeer',"qclaimdApprove('CL-3')"))));
  await t('Mustafa decides a claim document directly: refused',false,()=>setDoc(doc(F.mustafa,'qc_claims','CL-3'),Object.assign({},k6,{status:'rejected',rev:k6.rev+1})));
  await t('Mustafa reads the claims (he sees them, not the money)',true,()=>getDocs(collection(F.mustafa,'qc_claims')));
  await t('the QA login reads the claims',true,()=>getDocs(collection(F.claude,'qc_claims')));
  await t('Ammar (owner) reads the money',true,()=>getDoc(doc(F.ammar,'qc_claim_money','CL-3')));

  console.log(bad?`${bad} of ${n} NOT as expected`:`all ${n} as expected`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.log(e);process.exit(1);});

/* ─────────────────────────────────────────────────────────────────────────
   PostEx status freshness — syncRange failure detection, the one status guard
   (applyStatusUpdate), finality, the daily reconciler (dry run, lease, time
   budget, tiers, chunks), health + bell alerts, and the owner-only gate.

   Driven with the real code over the in-memory Firestore of
   tests/ma-fake-admin.js (firebase-admin replaced through Module._load; this
   file adds the two calls the PostEx code uses and the fake lacks: bulkWriter
   and getAll) and a scripted list endpoint handed in through the `fetchWin`
   seam. No network. Cannot prove: what the live PostEx API returns, what its
   date window filters on, or real Firestore behaviour.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const Module=require('module');
const {suite}=require('./harness');
const {makeAdmin,FAKE_SA,withEnv,clone,ROOT}=require('./ma-fake-admin');
const J=v=>JSON.stringify(v);
const T=Date.UTC(2026,11,10,4,0,0);           // 10 Dec 2026 04:00 UTC
const DAY=86400000;
const RU=['afnan','ammar','mustafa','umair'];
const at=ms=>new Date(ms).toISOString().slice(0,19);

function load(state){
  const admin=makeAdmin(state);
  const db=admin.firestore();
  db.bulkWriter=()=>{const q=[];return{set(r,d,o){q.push([r,d,o]);},async close(){for(const [r,d,o] of q)await r.set(d,o);}};};
  db.getAll=async(...refs)=>Promise.all(refs.map(r=>r.get()));
  const orig=Module._load;
  Module._load=function(req,...rest){if(req==='firebase-admin')return admin;return orig.call(this,req,...rest);};
  const files=['netlify/lib/postex-core.js','netlify/lib/postex-health.js','netlify/lib/postex-reconcile.js','netlify/functions/postex-reconcile-background.js','netlify/functions/postex-reconcile-now-background.js'].map(f=>path.join(ROOT,f));
  files.forEach(f=>{delete require.cache[f];});
  try{
    return {core:require(files[0]),health:require(files[1]),rec:require(files[2]),sched:require(files[3]),now:require(files[4]),db,admin};
  }finally{Module._load=orig;}
}
function world(docs){
  const st={docs:{}};
  Object.keys(docs||{}).forEach(k=>{st.docs[k]=clone(docs[k]);});
  return Object.assign({st},load(st));
}
const ord=(cn,status,o)=>Object.assign({trackingNumber:cn,orderRefNumber:'#'+cn,transactionStatus:status,transactionDate:'2026-12-01T10:00:00',invoicePayment:2500,transactionFee:100,transactionTax:16,cityName:'Lahore',items:1,orderDetail:'X',merchantName:'GROOVY'},o||{});
const ok=rows=>({httpStatus:200,data:{statusCode:'200',statusMessage:'OK',dist:rows}});
const sets=(w,pre)=>(w.st.sets||[]).filter(x=>x.path.indexOf(pre)===0);
const P=(w,id)=>w.st.docs['postex_orders/'+id]||{};
const notifs=w=>Object.keys(w.st.docs).filter(k=>k.indexOf('hrm_notifications/')===0);
// the stored parcel as the sync would have written it
const stored=(cn,status,cat,o)=>Object.assign({trackingNumber:cn,orderRefNumber:'#'+cn,status,statusCategory:cat,transactionDate:'2026-12-01T10:00:00',cod:2500,syncedAt:T-DAY},o||{});
async function sync(w,fetchWin,range){
  return withEnv({FIREBASE_SERVICE_ACCOUNT:FAKE_SA},()=>w.core.syncRange(Object.assign({token:'tok',fromDate:'2026-12-04',toDate:'2026-12-10',fetchWin,now:()=>T},range||{})));
}
// scripted list endpoint: answers[key] by from-date, a function, or default
function api(by,def){const calls=[];const fn=async(tok,s,e)=>{calls.push([s,e]);const a=by&&by[s]!==undefined?by[s]:def;return typeof a==='function'?a(s,e):clone(a);};fn.calls=calls;return fn;}

module.exports=async function(){
  const s=suite('postex-reconcile');
  const w0=world();
  const C=w0.core;

  s.section('classifyWindow — a window answer is a success or a NAMED failure');
  s.eq('200 with rows',C.classifyWindow(ok([ord('A','Delivered')])),null);
  s.eq('200 with an empty dist is a valid empty window',C.classifyWindow(ok([])),null);
  s.eq('401',C.classifyWindow({httpStatus:401,data:{statusCode:'401'}}),'http_401');
  s.eq('429',C.classifyWindow({httpStatus:429,data:{}}),'http_429');
  s.eq('503',C.classifyWindow({httpStatus:503,data:{dist:[]}}),'http_503');
  s.eq('non-JSON body',C.classifyWindow({httpStatus:200,data:{_nonJson:true}}),'non_json');
  s.eq('an array body is malformed',C.classifyWindow({httpStatus:200,data:[]}),'malformed');
  s.eq('a null body is malformed',C.classifyWindow({httpStatus:200,data:null}),'malformed');
  s.eq('no dist and no success code is malformed',C.classifyWindow({httpStatus:200,data:{foo:1}}),'malformed');
  s.eq('dist not a list is malformed',C.classifyWindow({httpStatus:200,data:{dist:'x'}}),'malformed');
  s.eq('no dist but statusCode 200 = empty window',C.classifyWindow({httpStatus:200,data:{statusCode:'200'}}),null);

  s.section('a healthy run — the same writes as before, plus the additive fields');
  {
    const w=world();
    const rows=[ord('A1','Delivered',{orderDeliveryDate:'2026-12-05'}),ord('A2','Unbooked'),{trackingResponse:ord('A3','Return')}];
    const sum=await sync(w,api({'2026-12-04':ok(rows)},ok([])));
    s.eq('recorded as success',sum.ok,true);
    s.eq('outcome ok',sum.outcome,'ok');
    s.eq('three parcels',sum.fetched,3);
    s.eq('lastSuccessAt on the summary',sum.lastSuccessAt,sum.lastRun);
    ['A1','A2','A3'].forEach((cn,i)=>{
      const exp=C.normalize(i===2?rows[2].trackingResponse:rows[i]);exp.syncedAt=T;
      const got=clone(P(w,cn));delete got.statusCheckedAt;delete got.finality;
      s.eq(cn+' written exactly as normalize() builds it (golden)',J(got),J(exp));
    });
    s.eq('statusCheckedAt stamped on a parcel PostEx returned',P(w,'A1').statusCheckedAt,T);
    s.eq('finality stamped',P(w,'A1').finality,'open');
    s.eq('byStatus as before',J(sum.byStatus),J({delivered:1,pending:1,returned:1}));
    s.eq('last_run holds the old fields (lastRun, fetched, written, chunks, fetchErrors)',['lastRun','fetched','written','chunks','fetchErrors','durationMs'].every(k=>k in w.st.docs['postex_sync_meta/last_run']),true);
    s.eq('health: last run ok',w.st.docs['postex_sync_meta/health'].lastRunOk,true);
    s.eq('no alert raised',notifs(w).length,0);
  }

  s.section('every failure class is a recorded failure, never a success');
  const classes=[
    ['401',()=>({httpStatus:401,data:{statusCode:'401',statusMessage:'Unauthorized'}}),'http_401'],
    ['429',()=>({httpStatus:429,data:{}}),'http_429'],
    ['500',()=>({httpStatus:500,data:{}}),'http_500'],
    ['non-JSON',()=>({httpStatus:200,data:{_nonJson:true}}),'non_json'],
    ['malformed',()=>({httpStatus:200,data:{foo:1}}),'malformed'],
    ['timeout',()=>{const e=new Error('aborted');e.name='AbortError';throw e;},'timeout'],
    ['network',()=>{throw new Error('ECONNRESET');},'network']
  ];
  for(const [name,mk,reason] of classes){
    const w=world();
    const sum=await sync(w,api(null,mk));
    s.eq(name+': run not a success',sum.ok,false);
    s.eq(name+': outcome failed',sum.outcome,'failed');
    s.eq(name+': reason recorded',sum.fetchErrors[0]&&sum.fetchErrors[0].reason,reason);
    s.eq(name+': no lastSuccessAt',sum.lastSuccessAt,undefined);
    s.eq(name+': health says failed',w.st.docs['postex_sync_meta/health'].lastRunOk,false);
    s.eq(name+': nothing written to postex_orders',sets(w,'postex_orders/').length,0);
    s.eq(name+': the four people are told, once each',J(notifs(w).filter(k=>/px_failed_/.test(k)).map(k=>k.split('_').pop()).sort()),J(RU.slice().sort()));
  }
  {
    const w=world();
    const sum=await sync(w,api({'2026-12-04':ok([ord('B1','Picked')])},{httpStatus:500,data:{}}));
    s.eq('one chunk ok, one 500: failed overall',sum.ok,false);
    s.eq('the good chunk is still written',P(w,'B1').status,'Picked');
    s.eq('chunk summary shows 1 ok, 1 failed',J([sum.chunksOk,sum.chunksFailed]),J([1,1]));
  }
  {
    const w=world();
    const sum=await sync(w,api(null,ok([])));
    s.eq('7 days, every window empty: suspicious, not a success',sum.ok,false);
    s.eq('flagged zeroSuspicious',sum.zeroSuspicious,true);
    s.ok('zero-rows alert raised',notifs(w).some(k=>/px_zero_/.test(k)));
    const w2=world();
    const sum2=await sync(w2,api(null,ok([])),{fromDate:'2026-12-10',toDate:'2026-12-10'});
    s.eq('a 1-day empty window is plausible: success',sum2.ok,true);
  }

  s.section('pxFinality — every status / category / receipt combination');
  {
    const F=(d,r)=>C.pxFinality(d,{receipts:new Set(r||[])});
    s.eq('cancelled is final',F({statusCategory:'cancelled'}),'final');
    s.eq('pending open',F({statusCategory:'pending'}),'open');
    s.eq('in transit open',F({statusCategory:'in_transit',cprNumber_1:'C',settle:true}),'open');
    s.eq('delivered, CPR + settle: final',F({statusCategory:'delivered',cprNumber_1:'C',settle:true,cod:2500}),'final');
    s.eq('delivered, reserve receipt only + settle: final',F({statusCategory:'delivered',cprNumber_2:'C',settle:true,cod:2500}),'final');
    s.eq('delivered, CPR but not settled: open',F({statusCategory:'delivered',cprNumber_1:'C',settle:false,cod:2500}),'open');
    s.eq('delivered, settle but no CPR: open',F({statusCategory:'delivered',settle:true,cod:2500}),'open');
    s.eq('delivered, COD 0 with a receipt: final',F({statusCategory:'delivered',cprNumber_1:'C',cod:0}),'final');
    s.eq('delivered, COD 0 with no receipt: open',F({statusCategory:'delivered',cod:0}),'open');
    s.eq('returned with a warehouse receipt: final',F({statusCategory:'returned',trackingNumber:'R1'},['R1']),'final');
    s.eq('returned without one: open',F({statusCategory:'returned',trackingNumber:'R1'},['R2']),'open');
    s.eq('returned, receipt set absent: open',C.pxFinality({statusCategory:'returned',trackingNumber:'R1'},{}),'open');
    s.eq('no document: open',C.pxFinality(null,{}),'open');
  }

  s.section('applyStatusUpdate — the downgrade guard and null protection');
  {
    const inc=(st,o)=>Object.assign(C.normalize(ord('Z',st)),o||{});
    const A=(ex,i,ctx)=>C.applyStatusUpdate(ex,i,Object.assign({now:T,receipts:new Set(),id:'Z'},ctx||{}));
    let r=A(stored('Z','Delivered','delivered',{cprNumber_1:'C',settle:true}),inc('Attempted'));
    s.ok('final delivered: a change is refused',r.refused&&r.reason==='final');
    s.ok('and its status fields are not in the write',!('status' in r.fields)&&!('statusCategory' in r.fields));
    r=A(stored('Z','Cancelled','cancelled'),inc('Picked'));
    s.ok('cancelled stays cancelled',r.refused&&r.reason==='final'&&!('status' in r.fields));
    r=A(stored('Z','Delivered','delivered'),inc('Delivery En-Route'));
    s.ok('delivered (not yet final) never goes back to in transit',r.refused&&r.reason==='terminal_downgrade'&&!r.changed);
    r=A(stored('Z','Delivered','delivered'),inc('Unbooked'));
    s.ok('nor back to pending',r.refused);
    r=A(stored('Z','Return','returned'),inc('Picked'));
    s.ok('returned never goes back to in transit',r.refused);
    r=A(stored('Z','Return','returned',{}),inc('Delivered'),{receipts:new Set(['Z'])});
    s.ok('returned + warehouse receipt is final: no change',r.refused&&r.reason==='final');
    r=A(stored('Z','Return','returned'),inc('Delivered'));
    s.ok('returned without receipt, same rank: allowed',r.changed&&!r.refused);
    r=A(stored('Z','Picked','in_transit'),inc('Delivered'));
    s.ok('in transit -> delivered is a change',r.changed&&r.fields.status==='Delivered'&&r.fields.statusCategory==='delivered');
    s.eq('history seeded with the old status then the new',J(r.fields.statusHistory.map(h=>h.status)),J(['Picked','Delivered']));
    s.eq('statusCheckedAt stamped',r.fields.statusCheckedAt,T);
    r=A(stored('Z','Picked','in_transit'),inc('Picked'));
    s.ok('an unchanged status writes no history',!r.changed&&!('statusHistory' in r.fields));
    let hist=[];for(let i=0;i<12;i++)hist.push({status:'S'+i,category:'in_transit',at:i});
    r=A(stored('Z','S11','in_transit',{statusHistory:hist}),inc('Delivered'));
    s.eq('history capped at 10',r.fields.statusHistory.length,10);
    s.eq('the cap keeps the newest',r.fields.statusHistory[9].status,'Delivered');
    r=A(stored('Z','Picked','in_transit',{orderDeliveryDate:'2026-12-05',orderPickupDate:'2026-12-02'}),inc('Picked'));
    s.ok('null never overwrites a stored date',!('orderDeliveryDate' in r.fields)&&!('orderPickupDate' in r.fields));
    r=A(stored('Z','Picked','in_transit',{reversalFee:50}),inc('Picked'));
    s.ok('an amount PostEx did not send keeps ours',!('reversalFee' in r.fields)&&!('cod' in r.fields)||!('reversalFee' in r.fields));
    r=A(stored('Z','Picked','in_transit',{cod:2500}),Object.assign(C.normalize(ord('Z','Picked',{invoicePayment:undefined})),{}),{raw:ord('Z','Picked',{invoicePayment:undefined})});
    s.ok('cod not sent: stored cod is not zeroed',!('cod' in r.fields));
    r=A(stored('Z','Picked','in_transit',{cod:2500}),C.normalize(ord('Z','Picked',{invoicePayment:0})),{raw:ord('Z','Picked',{invoicePayment:0})});
    s.eq('cod sent as 0: written',r.fields.cod,0);
    r=A(stored('Z','Picked','in_transit'),Object.assign(C.normalize(ord('Z',null)),{status:null,statusCategory:'in_transit'}));
    s.ok('no status in the answer: no change, no refusal',!r.changed&&!r.refused&&!('status' in r.fields));
    r=A(undefined,inc('Unbooked'));
    s.ok('a new parcel is written whole, stamped and typed',r.fields.status==='Unbooked'&&r.fields.finality==='open'&&r.fields.statusCheckedAt===T&&!r.changed);
  }

  s.section('the sync never downgrades a final status');
  {
    const w=world({'postex_orders/F1':stored('F1','Delivered','delivered',{cprNumber_1:'C',settle:true,orderDeliveryDate:'2026-12-03'}),
      'postex_orders/F2':stored('F2','Cancelled','cancelled'),'postex_orders/F3':stored('F3','Picked','in_transit',{orderDeliveryDate:'2026-12-03'})});
    const sum=await sync(w,api({'2026-12-04':ok([ord('F1','Delivery En-Route'),ord('F2','Booked'),ord('F3','Delivered')])},ok([])));
    s.eq('final delivered kept',P(w,'F1').status,'Delivered');
    s.eq('cancelled kept',P(w,'F2').status,'Cancelled');
    s.eq('open parcel advances',P(w,'F3').status,'Delivered');
    s.eq('stored date survives a null',P(w,'F3').orderDeliveryDate,'2026-12-03');
    s.eq('two refusals counted and reported',sum.refusedDowngrades,2);
    s.eq('one change counted',sum.statusChanged,1);
    s.eq('refusal samples carry CN and reason',J(sum.refusedSample.map(x=>[x.cn,x.reason]).sort()),J([['F1','final'],['F2','final']]));
  }

  s.section('tiers — how often a parcel is asked about');
  {
    const R=w0.rec;
    const t=(d)=>R.pxTier(Object.assign({transactionDate:at(T-2*DAY),statusCategory:'in_transit',status:'Picked'},d),T).tier;
    s.eq('picked, 2 days old: inflight',t({}),'inflight');
    s.eq('transferred: inflight',t({status:'Transferred'}),'inflight');
    s.eq('delivery en-route: inflight',t({status:'Delivery En-Route'}),'inflight');
    s.eq('in stock: inflight',t({status:'In Stock'}),'inflight');
    s.eq('unbooked, 2 days: early',t({statusCategory:'pending',status:'Unbooked'}),'early');
    s.eq('attempted, 10 days: early',t({status:'Attempted',transactionDate:at(T-10*DAY)}),'early');
    s.eq('attempted, 20 days: every 3 days',t({status:'Attempted',transactionDate:at(T-20*DAY)}),'mid');
    s.eq('open 70 days: stuck',t({transactionDate:at(T-70*DAY)}),'stuck');
    s.eq('delivered open: weekly',t({statusCategory:'delivered'}),'terminal');
    s.eq('no usable date: nodate',t({transactionDate:'garbage'}),'nodate');
    const due=(d,at_)=>R.pxIsDue(Object.assign({transactionDate:at(T-2*DAY),statusCategory:'in_transit',status:'Picked'},d,at_===undefined?{}:{statusCheckedAt:at_}),T,false).due;
    s.eq('never checked: due',due({}),true);
    s.eq('inflight checked 2h ago: not due',due({},T-2*3600000),false);
    s.eq('inflight checked 25h ago: due',due({},T-25*3600000),true);
    s.eq('mid checked 2 days ago: not due',due({status:'Attempted',transactionDate:at(T-20*DAY)},T-2*DAY),false);
    s.eq('mid checked 3 days ago: due',due({status:'Attempted',transactionDate:at(T-20*DAY)},T-3*DAY),true);
    const old={transactionDate:at(T-70*DAY)};
    s.eq('stuck checked 6 days ago: not due',due(old,T-6*DAY),false);
    s.eq('stuck checked 7 days ago: due',due(old,T-7*DAY),true);
    s.eq('stuck backoff: after 1 unchanged check 7 days is not enough',due(Object.assign({statusStuckChecks:1},old),T-7*DAY),false);
    s.eq('stuck backoff: 14 days is',due(Object.assign({statusStuckChecks:1},old),T-14*DAY),true);
    s.eq('backoff caps at 28 days',due(Object.assign({statusStuckChecks:9},old),T-27*DAY),false);
    s.eq('chunks: same 5-day bucket',R.pxChunkOf(Date.UTC(2026,11,3)).key===R.pxChunkOf(Date.UTC(2026,11,5)).key,true);
    const a=R.pxChunkOf(Date.UTC(2026,11,1)),b=R.pxChunkOf(Date.UTC(2026,11,30));
    s.ok('a chunk is 5 days inclusive',Date.parse(a.to)-Date.parse(a.from)===4*DAY&&a.from<=a.to);
    s.ok('far-apart days are different chunks',a.key!==b.key);
  }

  s.section('the reconciler — dry run writes NOTHING to postex_orders');
  const seed=()=>({
    'postex_orders/D1':stored('D1','Picked','in_transit',{statusCheckedAt:T-3*DAY}),
    'postex_orders/D2':stored('D2','Unbooked','pending',{transactionDate:'2026-12-02T09:00:00'}),   // same chunk as D1 (1-5 Dec)
    'postex_orders/D3':stored('D3','Attempted','in_transit',{transactionDate:'2026-11-20T09:00:00',statusCheckedAt:T-20*DAY}),
    'postex_orders/D4':stored('D4','Picked','in_transit',{statusCheckedAt:T-3600000}),                // fresh: not due
    'postex_orders/D5':stored('D5','Delivered','delivered',{cprNumber_1:'C',settle:true,finality:'final'}),
    'postex_orders/D6':stored('D6','Picked','in_transit',{transactionDate:'nope'})
  });
  const rows1=[ord('D1','Delivered'),ord('D2','Unbooked'),ord('D4','Delivered')];
  const rows3=[ord('D3','Delivered',{transactionDate:'2026-11-20T09:00:00'})];
  const run=(w,o,f)=>w.rec.runReconcile(Object.assign({db:w.db,token:'tok',now:()=>T,sleep:async()=>{},fetchWin:f,writeEnabled:true,dry:true},o||{}));
  {
    const w=world(seed());
    const f=api({'2026-11-18':ok(rows3),'2026-11-28':ok(rows1)},ok([]));
    const rep=await run(w,{dry:true},f);
    s.eq('state done',rep.state,'done');
    s.eq('dry',rep.dry,true);
    s.eq('zero writes to postex_orders',sets(w,'postex_orders/').length,0);
    s.eq('and the stored status is untouched',P(w,'D1').status,'Picked');
    s.eq('open set = 5 (D5 final delivered is not in it)',rep.openSet,5);
    s.eq('due = D1, D2, D3 (D4 fresh, D6 no date)',rep.due,3);
    s.eq('no-date parcel counted',rep.noDate,1);
    s.eq('two chunks fetched (D1 and D2 share one)',f.calls.length,2);
    s.eq('transitions counted',J(rep.transitions),J({'Picked -> Delivered':1,'Attempted -> Delivered':1}));
    s.eq('changed',rep.changed,2);
    s.eq('D2 unchanged but checked',rep.unchangedChecked,1);
    s.eq('samples carry CN and old/new',J(rep.samples.map(x=>[x.cn,x.from,x.to]).sort()),J([['D1','Picked','Delivered'],['D3','Attempted','Delivered']]));
    s.eq('report document written',w.st.docs['postex_sync_meta/reconcile_report'].state,'done');
    s.eq('health: open by category',J(w.st.docs['postex_sync_meta/health'].openByCategory),J({in_transit:4,pending:1}));
    s.eq('health: stuckOver14d counts unchecked / 14d-old (D2, D3, D6)',w.st.docs['postex_sync_meta/health'].stuckOver14d,3);
    s.eq('lease released',w.st.docs['postex_sync_meta/lock'].expiresAt,0);
    s.eq('no stuck alert in a dry run',notifs(w).filter(k=>/px_stuck/.test(k)).length,0);
  }
  {
    const w=world(seed());
    const rep=await run(w,{dry:false,writeEnabled:false},api({'2026-11-28':ok(rows1),'2026-11-18':ok(rows3)},ok([])));
    s.eq('write flag off: still dry even when dry:false is asked',[rep.dry,sets(w,'postex_orders/').length].join(),'true,0');
  }
  {
    const w=world(seed());
    const rep=await run(w,{dry:undefined,writeEnabled:true},api({'2026-11-28':ok(rows1)},ok([])));
    s.eq('dry omitted by the caller: still dry, nothing written',[rep.dry,sets(w,'postex_orders/').length].join(),'true,0');
  }
  s.section('the reconciler — write mode');
  {
    const w=world(seed());
    const rep=await run(w,{dry:false,writeEnabled:true},api({'2026-11-28':ok(rows1),'2026-11-18':ok(rows3)},ok([])));
    s.eq('written',rep.written,3);
    s.eq('D1 advanced',P(w,'D1').status,'Delivered');
    s.eq('D1 category',P(w,'D1').statusCategory,'delivered');
    s.eq('D1 history',J(P(w,'D1').statusHistory.map(h=>h.status)),J(['Picked','Delivered']));
    s.eq('D2 stamped, status kept',[P(w,'D2').status,P(w,'D2').statusCheckedAt].join(),'Unbooked,'+T);
    s.eq('D4 (fresh) not touched',P(w,'D4').statusCheckedAt,T-3600000);
    s.eq('D5 never touched',sets(w,'postex_orders/D5').length,0);
    s.eq('only status-group fields are written (no money)',Object.keys(P(w,'D1')).includes('cod')&&P(w,'D1').cod===2500,true);
    const written=sets(w,'postex_orders/D1')[0].data;
    s.ok('the reconciler write carries no money field',!('transactionFee' in written)&&!('cod' in written)&&!('syncedAt' in written));
    const rep2=await run(w,{dry:false,writeEnabled:true},api(null,ok([])));
    s.eq('second run: everything just checked, nothing due',rep2.due,0);
  }
  {
    // PostEx does not return a due parcel: counted, not stamped
    const w=world(seed());
    const rep=await run(w,{dry:false},api(null,ok([])));
    s.eq('not returned counted',rep.notReturned,3);
    s.eq('not stamped',P(w,'D1').statusCheckedAt,T-3*DAY);
  }
  {
    // the guard through the reconciler, with a warehouse receipt
    const w=world({'postex_orders/R1':stored('R1','Return','returned',{finality:'open'}),'courier_returns/R1':{trackingNumber:'R1',status:'received'},
      'postex_orders/R2':stored('R2','Return','returned',{finality:'open'}),'project_denim_returns/R3':{trackingNumber:'R3',status:'void'}});
    const rep=await run(w,{dry:false},api({'2026-11-28':ok([ord('R1','Delivered'),ord('R2','Delivered')])},ok([])));
    s.eq('received return stays returned (final)',P(w,'R1').status,'Return');
    s.eq('un-received return may be corrected',P(w,'R2').status,'Delivered');
    s.eq('refusal reported with reason',J(rep.refusedSamples.map(x=>[x.cn,x.reason])),J([['R1','final']]));
    s.eq('one refusal counted',rep.refusedByGuard,1);
  }
  {
    const w=world({'postex_orders/S1':stored('S1','Attempted','in_transit',{transactionDate:at(T-70*DAY)}),
      'postex_orders/S2':stored('S2','Attempted','in_transit',{transactionDate:at(T-70*DAY),statusStuckChecks:1,statusCheckedAt:T-8*DAY})});
    const d=at(T-70*DAY).slice(0,10);
    const rep=await run(w,{dry:false},api(null,ok([ord('S1','Attempted',{transactionDate:at(T-70*DAY)}),ord('S2','Attempted',{transactionDate:at(T-70*DAY)})])));
    s.eq('stuck parcels counted',rep.stuckParcels,2);
    s.eq('S1 flagged stuck, backoff counter 1',[P(w,'S1').statusStuck,P(w,'S1').statusStuckChecks].join(),'true,1');
    s.eq('S2 (checked 8d ago, 1 unchanged) is not yet due (14d)',sets(w,'postex_orders/S2').length,0);
  }

  s.section('lease, retry, abort and time budget');
  {
    const w=world(seed());
    w.st.docs['postex_sync_meta/lock']={holder:'other',acquiredAt:T-60000,expiresAt:T+600000};
    const f=api(null,ok([]));
    const rep=await run(w,{dry:false},f);
    s.eq('a live lease held by another run: this run stands down',rep.state,'locked');
    s.eq('and fetched nothing',f.calls.length,0);
    s.eq('and wrote nothing',sets(w,'postex_orders/').length,0);
    s.eq('the other holder\'s lease is untouched',w.st.docs['postex_sync_meta/lock'].holder,'other');
    w.st.docs['postex_sync_meta/lock']={holder:'other',acquiredAt:T-20*60000,expiresAt:T-6*60000};
    const rep2=await run(w,{dry:true},f);
    s.ok('an expired lease is taken over',rep2.state==='done'&&f.calls.length>0);
    s.eq('and released after',w.st.docs['postex_sync_meta/lock'].expiresAt,0);
    s.ok('the lease length is under the 15-minute limit',w.rec.LEASE_MS===14*60000);
  }
  {
    const w=world(seed());
    let n=0;const sleeps=[];
    const f=async()=>{n++;return n<3?{httpStatus:429,data:{}}:ok(rows1);};
    const rep=await run(w,{dry:true,sleep:async(ms)=>{sleeps.push(ms);}},f);
    s.ok('429 is retried with backoff and then succeeds',rep.chunksFetched>=1&&sleeps.length===2&&sleeps[1]>sleeps[0]);
  }
  {
    const w=world(seed());
    const f=api(null,{httpStatus:401,data:{}});
    const rep=await run(w,{dry:false},f);
    s.eq('401 is not retried (one call per chunk)',f.calls.length,2);
    s.eq('chunk failures reported',rep.chunksFailed,2);
    s.eq('state failed',rep.state,'failed');
    s.eq('nothing written',sets(w,'postex_orders/').length,0);
    const many={};for(let i=0;i<5;i++)many['postex_orders/M'+i]=stored('M'+i,'Picked','in_transit',{transactionDate:at(T-(2+i*6)*DAY)});
    const w2=world(many);const f2=api(null,{httpStatus:500,data:{}});
    const rep2=await run(w2,{dry:false},f2);
    s.eq('after two failed chunks in a row the run aborts',rep2.state,'aborted');
    s.ok('and says what is left',rep2.chunksLeft>0&&rep2.chunksFailed===2);
  }
  {
    const many={};for(let i=0;i<5;i++)many['postex_orders/B'+i]=stored('B'+i,'Picked','in_transit',{transactionDate:at(T-(2+i*6)*DAY)});
    const w=world(many);
    let clock=T;
    const f=async()=>{clock+=5*60000;return ok([]);};
    const rep=await w.rec.runReconcile({db:w.db,token:'t',now:()=>clock,sleep:async()=>{},fetchWin:f,writeEnabled:true,dry:false,budgetMs:8*60000});
    s.eq('over budget: stops cleanly as partial',rep.state,'partial');
    s.ok('and reports the chunks left for the next run',rep.chunksLeft>0&&rep.chunksFetched>=1&&rep.chunksFetched<rep.chunksPlanned);
    s.eq('report still written',w.st.docs['postex_sync_meta/reconcile_report'].state,'partial');
    s.eq('lease released even when partial',w.st.docs['postex_sync_meta/lock'].expiresAt>0,false);
  }

  s.section('alerts — recipients, one per day, escaped');
  {
    const H=w0.health;
    s.eq('exactly the four people',J(H.ALERT_USERS),J(RU));
    const w=world();
    const h={lastRunAt:T,lastRunOk:false,lastSuccessAt:T-9*3600000,lastErrors:[{reason:'<img src=x onerror=alert(1)>'}],stuckOver14d:80,lastZeroSuspicious:true};
    const r1=await H.raiseAlerts(w.db,h,T,{stuckEnabled:true});
    s.eq('four kinds x four people',r1.length,16);
    const r2=await H.raiseAlerts(w.db,h,T+3600000,{stuckEnabled:true});
    s.eq('a second run the same day raises nothing',r2.length,0);
    s.eq('a dismissed row is not raised again',notifs(w).length,16);
    const r3=await H.raiseAlerts(w.db,h,T+DAY,{stuckEnabled:true});
    s.eq('the next day raises again',r3.length,16);
    const row=w.st.docs[notifs(w).filter(k=>/px_failed_20261210_afnan/.test(k))[0]];
    s.ok('title and message are escaped (the bell prints them raw)',!/[<>]/.test(row.message+row.title)&&/&lt;img/.test(row.message));
    s.eq('forUser is the username, forRole empty',[row.forUser,row.forRole].join('|'),'afnan|');
    s.eq('deterministic id',row.id,'px_failed_20261210_afnan');
    s.eq('stuck alert off unless writes are enabled',H.alertsFor({stuckOver14d:500,lastRunOk:true,lastRunAt:T,lastSuccessAt:T},T,{}).length,0);
    s.eq('stuck threshold is 50: 50 is quiet',H.alertsFor({stuckOver14d:50},T,{stuckEnabled:true}).length,0);
    s.eq('51 alerts',H.alertsFor({stuckOver14d:51},T,{stuckEnabled:true}).length,1);
    s.eq('stale: success 9h ago',H.alertsFor({lastRunAt:T,lastRunOk:true,lastSuccessAt:T-9*3600000},T,{})[0].kind,'stale');
    s.eq('not stale at 7h',H.alertsFor({lastRunAt:T,lastRunOk:true,lastSuccessAt:T-7*3600000},T,{}).length,0);
    s.eq('no health yet: no alert',H.alertsFor({},T,{}).length,0);
  }

  s.section('owner-only on-demand function, dry by default');
  {
    const tokens={t_afnan:{uid:'1',email:'afnan@groovy.op'},t_ammar:{uid:'2',email:'ammar@groovy.op'},t_must:{uid:'3',email:'mustafa@groovy.op'},t_umair:{uid:'4',email:'umair@groovy.op'},t_caps:{uid:'5',email:'AFNAN@groovy.op'},t_none:{uid:'6'}};
    const call=async(w,body,method,env)=>withEnv(Object.assign({FIREBASE_SERVICE_ACCOUNT:FAKE_SA,POSTEX_API_TOKEN:'tok',POSTEX_RECONCILE_WRITE:undefined},env||{}),()=>w.now.handler({httpMethod:method||'POST',body:J(body),headers:{}}));
    const w=world(seed());w.st.tokens=tokens;
    const oldFetch=global.fetch;global.fetch=async()=>({status:200,json:async()=>({statusCode:'200',dist:[]})});
    try{
      s.eq('GET refused',(await call(w,{},'GET')).statusCode,405);
      s.eq('no token: 401',(await call(w,{})).statusCode,401);
      s.eq('unknown token: 401',(await call(w,{idToken:'bogus'})).statusCode,401);
      s.eq('a manager (mustafa): 403',(await call(w,{idToken:'t_must'})).statusCode,403);
      s.eq('umair: 403',(await call(w,{idToken:'t_umair'})).statusCode,403);
      s.eq('an upper-case owner email is refused (exact compare)',(await call(w,{idToken:'t_caps'})).statusCode,403);
      s.eq('a token with no email: 403',(await call(w,{idToken:'t_none'})).statusCode,403);
      s.eq('refused callers started no run',w.st.docs['postex_sync_meta/reconcile_report'],undefined);
      s.eq('backfill without dates: 400',(await call(w,{idToken:'t_afnan',mode:'backfill'})).statusCode,400);
      s.eq('backfill with reversed dates: 400',(await call(w,{idToken:'t_afnan',mode:'backfill',fromDate:'2026-12-09',toDate:'2026-12-01'})).statusCode,400);
      const r=await call(w,{idToken:'t_afnan',mode:'backfill',fromDate:'2026-11-01',toDate:'2026-12-31'},'POST',{POSTEX_RECONCILE_WRITE:'1'});
      const b=JSON.parse(r.body);
      s.eq('owner backfill with no dry flag: DRY even with writes enabled',[r.statusCode,b.dry].join(),'200,true');
      s.eq('nothing written to postex_orders',sets(w,'postex_orders/').length,0);
      s.eq('report records who asked',w.st.docs['postex_sync_meta/reconcile_report'].triggeredBy,'afnan@groovy.op');
      const r2=await call(w,{idToken:'t_ammar',mode:'backfill',fromDate:'2026-11-01',toDate:'2026-12-31',dry:false},'POST',{});
      s.eq('dry:false but the env flag is off: still dry',JSON.parse(r2.body).dry,true);
      s.eq('Bearer header works too',(await withEnv({FIREBASE_SERVICE_ACCOUNT:FAKE_SA},()=>w.now.handler({httpMethod:'POST',body:'{}',headers:{authorization:'Bearer t_must'}}))).statusCode,403);
    }finally{global.fetch=oldFetch;}
    const w2=world(seed());w2.st.tokens=tokens;
    const old2=global.fetch;
    global.fetch=async()=>({status:200,json:async()=>({statusCode:'200',dist:[ord('D1','Delivered'),ord('D2','Unbooked')]})});
    try{
      const r=await withEnv({FIREBASE_SERVICE_ACCOUNT:FAKE_SA,POSTEX_API_TOKEN:'tok',POSTEX_RECONCILE_WRITE:'1'},()=>w2.now.handler({httpMethod:'POST',body:J({idToken:'t_afnan',mode:'backfill',fromDate:'2026-11-01',toDate:'2026-12-31',dry:false}),headers:{}}));
      s.eq('backfill, dry:false AND the env flag: writes through the guarded path',[JSON.parse(r.body).dry,P(w2,'D1').status].join(),'false,Delivered');
    }finally{global.fetch=old2;}
  }
  s.section('scheduled function: dry unless POSTEX_RECONCILE_WRITE is exactly 1');
  {
    const old=global.fetch;
    global.fetch=async()=>({status:200,json:async()=>({statusCode:'200',dist:[ord('D1','Delivered')]})});
    try{
      for(const [flag,expectWrite] of [[undefined,false],['true',false],['0',false],['1',true]]){
        const w=world(seed());
        await withEnv({FIREBASE_SERVICE_ACCOUNT:FAKE_SA,POSTEX_API_TOKEN:'tok',POSTEX_RECONCILE_WRITE:flag},()=>w.sched.handler());
        s.eq('flag '+J(flag)+': writes '+expectWrite,sets(w,'postex_orders/').length>0,expectWrite);
        s.eq('flag '+J(flag)+': report dry='+!expectWrite,w.st.docs['postex_sync_meta/reconcile_report'].dry,!expectWrite);
      }
    }finally{global.fetch=old;}
    const t=fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8');
    s.ok('scheduled daily at 04:00 UTC, offset from the 03:00 payments job',/\[functions\."postex-reconcile-background"\]\s*\n\s*schedule = "0 4 \* \* \*"/.test(t));
    s.ok('no composite index is needed (single-field in / == queries only)',!/orderBy\s*\(/.test(fs.readFileSync(path.join(ROOT,'netlify/lib/postex-reconcile.js'),'utf8')));
  }
  return s;
};

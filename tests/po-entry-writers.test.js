/* ─────────────────────────────────────────────────────────────────────────
   tests/po-entry-writers.test.js — js/po-entry.js, the writers (PO flow redesign, Phase 3).

   poeSaveEntry (Kashif types the data: rolls held, entry saved, 48h clock started) and poeMakeLive ('Data complete': ONE transaction
   that mints the gate pass, takes the held rolls, records the cut and the bundles and moves the PO to bundling), over an in-memory
   Firestore with OPTIMISTIC transactions and dotted-path updates (tests/po-entry-fs.js). The REAL js/gatepass.js engine, js/fabric.js
   fabIssueCommit and js/pos.js poCutTxPlan run; only the database is a stand-in. Proves logic, never a real Firestore, SDK, phone.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');
const {makeFs,clone}=require('./po-entry-fs');

const NOW=Date.UTC(2026,11,14,9,0,0);   // Mon 14 Dec 2026 14:00 PKT
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const KASHIF={uid:'u9',u:'uzaib',name:'Kashif',role:'viewer',email:'uzaib@groovy.op',stages:null};
const MANAGER={uid:'u1',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op',stages:null};
const K1='jersey__220gsm__black',K2='twill__300gsm__navy';
const roll=(c,w,x)=>Object.assign({rollCode:c,weight:w,gsm:220,unit:'kg',status:'in_stock',sourceFabId:'FAB-001'},x||{});
const ST=['cutting','bundling','stitching','printing','washing','qc'];
function po2(o){
  const stages={};ST.forEach(k=>stages[k]={done:false,doneAt:null,doneBy:null,dueDate:'',notes:''});
  return Object.assign({id:'PO-120',name:'Black Hoodie',code:'GHD012',qty:100,sizes:{S:50,M:50},fabric:'Fleece',poStatus:'reserved',currentStage:null,stages,flow:2,createdBy:'Afnan',ts:NOW-86400000},o||{});
}
const GOOD={sizes:{S:'50',M:'50'},split:{S:[25,25],M:[30,20]},master:'Alam',rolls:[{rollCode:'A1',invKey:K1,weight:20,useWeight:20,unit:'kg'},{rollCode:'A2',invKey:K1,weight:30,useWeight:25.5,unit:'kg'},{rollCode:'B1',invKey:K2,weight:40,useWeight:40,unit:'kg'}]};

function boot(o){
  o=o||{};
  const f=makeFs();
  const files=['js/ph-core.js','js/po-flow.js','js/ph-write.js','js/gatepass.js','js/gp-edit.js','js/vendor-pass.js','js/scan-box.js','js/fabric.js','js/pos.js','js/po-entry.js'];
  const calls={emb:[],act:[],toasts:[]};
  const a=loadApp({files:files,session:o.session||KASHIF,globals:Object.assign({},f.api,{Date:FixedDate,
    _gpEsc:s=>String(s==null?'':s),allPasses:[],allFabricInventory:[],allFabricMovements:[],allReturns:[],allGPEditRequests:[],allFabricIn:[],allPOs:[],
    currentPage:'',viewingPO:null,_fabInvDrillKey:null,_fabInvFilter:'all',_fabInvCatFilter:'',_fabInvSearchQ:'',loadData:async()=>{},
    console:{log(){},error(){},warn(){},info(){}},
    logActivity:async(act,detail)=>{calls.act.push({act:act,detail:detail});},
    embOnFabricIssued:async(p,g)=>{calls.emb.push('issued:'+g.id);},embOnCuttingDone:async(p,s)=>{calls.emb.push('cut');},
    confirm:()=>true})});
  installMint(a);
  const sh=fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8');
  a.run(/const STAGES=\[[\s\S]*?\n\];/.exec(sh)[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
  const seedInv=(rolls,key,b)=>{const d=Object.assign({key:key,rolls:clone(rolls),totalWeight:0,lastMovementAt:1},b);f.put('fabric_inventory/'+key,d);a.ctx.allFabricInventory.push(Object.assign(clone(d),{_id:key}));};
  seedInv([roll('A1',20),roll('A2',30),roll('A3',10)],K1,{fabType:'Jersey',gsm:220,color:'Black',unit:'kg'});
  seedInv([roll('B1',40),roll('B2',12)],K2,{fabType:'Twill',gsm:300,color:'Navy',unit:'kg'});
  const poDoc=o.po===undefined?po2():o.po;
  if(poDoc){f.put('pos/'+poDoc.id,poDoc);a.ctx.allPOs.push(Object.assign(clone(poDoc),{fbKey:poDoc.id}));}
  f.put('counters/main',{pos:120,gatepasses:300,bundles:40});
  return{a:a,f:f,calls:calls};
}
const call=(d,fn,id,arg)=>{d.a.ctx.__id=id;d.a.ctx.__arg=arg;return d.a.run(fn+'(__id,__arg)');};
const save=(d,input,rev,id)=>call(d,'poeSaveEntry',id||'PO-120',{input:input,expectedRev:rev===undefined?0:rev});
const live=(d,rev,id)=>call(d,'poeMakeLive',id||'PO-120',{expectedRev:rev});
const inv=(d,k)=>d.f.store.get('fabric_inventory/'+k).rolls;
const rollOf=(d,k,c)=>inv(d,k).find(r=>r.rollCode===c);
const snapshot=d=>JSON.stringify(d.f.dump());
const snapshotOf=snapshot;
const histRows=d=>d.f.keys('pos/PO-120/history/').map(k=>d.f.store.get(k));

module.exports=async function(){
  const s=suite('po-entry-writers');

  s.section('save: a partial entry starts the clock and holds nothing it was not given');
  {
    const d=boot();
    const r=await save(d,{master:'Alam'},0);
    s.ok('a master alone is saved',r.ok&&r.rev===1&&r.startedNow===true,JSON.stringify(r));
    const p=d.f.store.get('pos/PO-120');
    s.ok('the PO moved to in progress: in_production, cutting, a numeric releasedAt',p.poStatus==='in_production'&&p.currentStage==='cutting'&&typeof p.releasedAt==='number'&&p.releasedAt===NOW);
    s.ok('entryStartedAt / By are stamped, flow stays 2',p.entryStartedAt===NOW&&p.entryStartedBy==='uzaib'&&p.flow===2);
    s.eq('the entry is stored with rev 1',JSON.stringify(p.cutEntry),JSON.stringify({sizes:{},split:{},master:'Alam',rolls:[],unit:'kg',rev:1,updatedAt:NOW,updatedBy:'uzaib'}));
    const h=histRows(d);
    s.ok('one entry_started history row, from draft to in_progress',h.length===1&&h[0].type==='entry_started'&&h[0].from==='draft'&&h[0].to==='in_progress'&&h[0].by==='uzaib',JSON.stringify(h));
    s.ok('no stock write at all',d.f.keys('fabric_movements/').length===0&&inv(d,K1).every(x=>x.status==='in_stock'));
    s.ok('no gate pass, no counter move',!d.f.store.has('gatepasses/GP-301')&&d.f.store.get('counters/main').gatepasses===300);
    const r2=await save(d,{master:'Alam',sizes:{S:'10'}},1);
    s.ok('a second save: rev 2, entryStartedAt unchanged, no second history row',r2.ok&&r2.rev===2&&r2.startedNow===false&&d.f.store.get('pos/PO-120').entryStartedAt===NOW&&histRows(d).length===1);
    const st=await call(d,'poeSaveEntry','PO-120',{input:{master:'Alam'},expectedRev:1});
    s.ok('a stale revision is refused and nothing changes',!st.ok&&st.code==='stale'&&d.f.store.get('pos/PO-120').cutEntry.rev===2);
    const e=await save(d,{},2);
    s.ok('saved data can be cleared: an empty entry is saved over it',e.ok&&e.rev===3&&!d.f.store.get('pos/PO-120').cutEntry.master);
    const e2=await save(d,{},3);
    s.ok('an empty entry is refused when nothing is saved either',!e2.ok&&e2.code==='invalid'&&/nothing to save/.test(e2.error));
  }

  s.section('save: rolls are held for the PO (strict), released when taken off');
  {
    const d=boot();
    const r=await save(d,GOOD,0);
    s.ok('saved',r.ok,JSON.stringify(r));
    s.ok('every listed roll is held for PO-120 in BOTH fabrics',[['A1',K1],['A2',K1],['B1',K2]].every(x=>{const y=rollOf(d,x[1],x[0]);return y.status==='reserved'&&y.reservedPO==='PO-120';}));
    s.ok('an unlisted roll is untouched',rollOf(d,K1,'A3').status==='in_stock');
    s.eq('one reserve movement per fabric',d.f.keys('fabric_movements/').map(k=>d.f.store.get(k).type).join(','),'reserve,reserve');
    s.eq('the rolls, the PO write and the history row are ONE commit (the hold carries the pos write)',d.f.st.commits.length,1);
    s.ok('and that commit holds both buckets, both movements, the PO and the row',d.f.st.commits[0].some(x=>x==='set:fabric_inventory/'+K1)&&d.f.st.commits[0].some(x=>x==='set:fabric_inventory/'+K2)&&d.f.st.commits[0].some(x=>x==='update:pos/PO-120')&&d.f.st.commits[0].some(x=>/^set:pos\/PO-120\/history\//.test(x)),d.f.st.commits[0].join());
    // remove A2, add A3: release first, then hold + save
    const next=clone(GOOD);next.rolls=[GOOD.rolls[0],{rollCode:'A3',invKey:K1,weight:10,useWeight:10,unit:'kg'},GOOD.rolls[2]];
    const r2=await save(d,next,1);
    s.ok('a swap saves',r2.ok&&r2.rev===2,JSON.stringify(r2));
    s.ok('the removed roll is free again, the added one is held',rollOf(d,K1,'A2').status==='in_stock'&&rollOf(d,K1,'A2').reservedPO===undefined&&rollOf(d,K1,'A3').status==='reserved'&&rollOf(d,K1,'A3').reservedPO==='PO-120');
    s.eq('the PO lists the new rolls',d.f.store.get('pos/PO-120').cutEntry.rolls.map(x=>x.rollCode).join(','),'A1,A3,B1');
    const r3=await save(d,{master:'Alam',sizes:{S:'50',M:'50'}},2);
    s.ok('while pieces or rolls are saved the PO counts as cut; a row of zeros does not',d.a.run('_poCutBegun')(d.f.store.get('pos/PO-120'))&&d.a.run('_poCutBegun')({cutEntry:{sizes:{},rolls:[{rollCode:'A1'}]}})&&!d.a.run('_poCutBegun')({flow:2,cutEntry:{sizes:{S:0},rolls:[],master:'Alam'}}));
    s.ok('taking every roll off releases them all, with the PO write',r3.ok&&['A1','B1','A3'].every(c=>rollOf(d,c==='B1'?K2:K1,c).status==='in_stock')&&d.f.store.get('pos/PO-120').cutEntry.rolls.length===0);
  }

  s.section('save: releasing is strict about WHOSE hold it is, and tolerant of a hold that is already gone');
  {
    let d=boot();await save(d,GOOD,0);
    const without=clone(GOOD);without.rolls=[GOOD.rolls[1],GOOD.rolls[2]];   // A1 comes off the list
    // a roll an owner freed by hand: taking it off the list must still work
    const k=rollOf(d,K1,'A1');k.status='in_stock';delete k.reservedPO;
    const mem=d.a.ctx.allFabricInventory.find(x=>x._id===K1).rolls.find(x=>x.rollCode==='A1');mem.status='in_stock';delete mem.reservedPO;
    const r=await save(d,without,1);
    s.ok('a roll that is no longer held (freed by hand) can still be taken off the list',r.ok&&d.f.store.get('pos/PO-120').cutEntry.rolls.length===2,JSON.stringify(r));
    // a roll that was handed to ANOTHER PO between the screen and the commit must NOT be released by us
    d=boot();await save(d,GOOD,0);
    d.f.st.beforeCommit=()=>{const x=clone(d.f.store.get('fabric_inventory/'+K1));x.rolls.find(q=>q.rollCode==='A1').reservedPO='PO-999';d.f.put('fabric_inventory/'+K1,x);};
    const before=snapshotOf(d);
    const r2=await save(d,without,1);
    s.ok('a roll that became another PO\'s hold in that window is not released: refused, A1 still PO-999\'s',!r2.ok&&r2.code==='rolls'&&rollOf(d,K1,'A1').reservedPO==='PO-999'&&rollOf(d,K1,'A1').status==='reserved'&&d.f.store.get('pos/PO-120').cutEntry.rev===1,JSON.stringify(r2));
    void before;
  }

  s.section('save: a roll that cannot be held refuses the whole save');
  {
    const d=boot();
    d.f.store.get('fabric_inventory/'+K1).rolls.find(r=>r.rollCode==='A2').status='issued';
    const before=snapshot(d);
    const r=await save(d,GOOD,0);
    s.ok('refused naming the roll, code rolls',!r.ok&&r.code==='rolls'&&/A2/.test(r.error)&&r.rollCodes.indexOf('A2')>-1,JSON.stringify(r));
    s.ok('NOTHING changed: no hold, no PO write, no history',snapshot(d)===before);
    const e=boot();
    e.f.store.get('fabric_inventory/'+K2).rolls.find(r=>r.rollCode==='B1').reservedPO='PO-999';e.f.store.get('fabric_inventory/'+K2).rolls.find(r=>r.rollCode==='B1').status='reserved';
    const b2=snapshot(e);
    const r2=await save(e,GOOD,0);
    s.ok('a roll held for another PO is refused, the first fabric is not held either',!r2.ok&&r2.code==='rolls'&&/B1/.test(r2.error)&&snapshot(e)===b2);
  }

  s.section('save: invalid values are never stored');
  {
    const d=boot();const before=snapshot(d);
    const cases=[
      ['a split that does not add up',{sizes:{M:'57'},split:{M:[30,26]}}],
      ['a bundle of 0',{sizes:{M:'30'},split:{M:[30,0]}}],
      ['a fractional piece count',{sizes:{M:'2.5'}}],
      ['a negative piece count',{sizes:{M:'-3'}}],
      ['an unknown size',{sizes:{XXL:'3'}}],
      ['bundles with no pieces typed',{split:{M:[10]}}],
      ['used weight above the roll weight',{rolls:[{rollCode:'A1',invKey:K1,weight:20,useWeight:21}]}],
      ['used weight 0',{rolls:[{rollCode:'A1',invKey:K1,weight:20,useWeight:0}]}],
      ['a roll listed twice',{rolls:[{rollCode:'A1',invKey:K1,weight:20,useWeight:5},{rollCode:'A1',invKey:K1,weight:20,useWeight:5}]}],
      ['a master of 81 characters',{master:'x'.repeat(81)}]
    ];
    for(const c of cases){const r=await save(d,c[1],0);s.ok(c[0]+': refused as invalid, nothing written',!r.ok&&r.code==='invalid'&&snapshot(d)===before,JSON.stringify(r));}
    const t=await save(d,{master:'<img src=x onerror=alert(1)>'},0);
    s.ok('a hostile master name is saved as the plain text it is (display escapes it)',t.ok&&d.f.store.get('pos/PO-120').cutEntry.master==='<img src=x onerror=alert(1)>');
  }

  s.section('who and where: only Kashif, never a legacy PO, never offline');
  {
    const m=boot({session:MANAGER});const before=snapshot(m);
    const r=await save(m,GOOD,0);
    s.ok('a manager cannot type the data',!r.ok&&r.code==='forbidden'&&snapshot(m)===before);
    const r2=await live(m,1);
    s.ok('a manager cannot make a PO live',!r2.ok&&r2.code==='forbidden');
    const L=boot({po:po2({flow:undefined,poStatus:'in_production',currentStage:'cutting'})});delete L.f.store.get('pos/PO-120').flow;
    const lb=snapshot(L);
    const r3=await save(L,{master:'A'},0);
    s.ok('a legacy PO (no flow key): refused, not one byte changed',!r3.ok&&r3.code==='notflow2'&&snapshot(L)===lb,JSON.stringify(r3));
    const r4=await live(L,0);
    s.ok('make-live on a legacy PO: refused, not one byte changed',!r4.ok&&r4.code==='notflow2'&&snapshot(L)===lb);
    const o=boot();o.a.ctx.navigator={onLine:false};const ob=snapshot(o);
    const r5=await save(o,GOOD,0);
    s.ok('offline: refused out loud, nothing written',!r5.ok&&r5.code==='offline'&&snapshot(o)===ob);
    const bad=await call(o,'poeSaveEntry','garbage',{input:GOOD,expectedRev:0});
    s.ok('a bad PO number is refused',!bad.ok);
    const miss=boot();const mr=await save(miss,GOOD,0,'PO-777');
    s.ok('a PO that does not exist: refused (missing)',!mr.ok&&mr.code==='missing');
    const dead=boot({po:po2({poStatus:'cancelled'})});
    const dr=await save(dead,GOOD,0);
    s.ok('a cancelled PO takes no data',!dr.ok&&dr.code==='cancelled');
    const oc=boot();oc.f.st.cacheOnly=true;
    const cr=await save(oc,GOOD,0);
    s.ok('a read that is only the device copy is refused as unread',!cr.ok&&cr.code==='unread');
  }

  s.section('make live: ONE transaction');
  {
    const d=boot();
    const sv=await save(d,GOOD,0);
    s.ok('entry saved first',sv.ok);
    d.f.st.commits.length=0;
    const r=await live(d,1);
    s.ok('made live',r.ok&&r.gpId==='GP-301'&&r.pieces===100&&r.bundles===4,JSON.stringify(r));
    s.eq('EXACTLY ONE commit for everything',d.f.st.commits.length,1);
    const c=d.f.st.commits[0].join('|');
    s.ok('it holds the gate pass, the counter, both inventory buckets, the movements, four bundles and the PO with its history row',
      /set:gatepasses\/GP-301/.test(c)&&/counters\/main/.test(c)&&c.indexOf('fabric_inventory/'+K1)>-1&&c.indexOf('fabric_inventory/'+K2)>-1&&(c.match(/set:bundles\//g)||[]).length===4&&/update:pos\/PO-120/.test(c)&&/pos\/PO-120\/history\//.test(c)&&(c.match(/set:fabric_movements\//g)||[]).length===2,c);
    const gp=d.f.store.get('gatepasses/GP-301');
    s.ok('the pass is the fabric-issue shape for PO-120 with Kashif\'s master, the cut and the bundles',gp.gpType==='fabric'&&gp.poId==='PO-120'&&gp.cutMaster==='Alam'&&gp.dest==='Factory'&&gp.cutQty===100&&gp.totalBundles===4&&gp.rollCodes.join()==='A1,A2,B1'&&gp.articleCode==='GHD012'&&gp.fabricCount===2,JSON.stringify(gp).slice(0,260));
    s.eq('fabric used is the sum of the weights used (partial roll counted at its used weight)',gp.fabricQty,85.5);
    s.ok('A1 and B1 left stock whole, A2 stays in stock lighter (partial draw) and A3 was never touched',rollOf(d,K1,'A1').status==='issued'&&rollOf(d,K2,'B1').status==='issued'&&rollOf(d,K1,'A2').status==='in_stock'&&rollOf(d,K1,'A2').weight===4.5&&rollOf(d,K1,'A3').status==='in_stock');
    const p=d.f.store.get('pos/PO-120');
    s.ok('the PO is at qc (QC Department Phase 1) with cutting done, the cut by size, the bundle ids, the total weight',p.currentStage==='qc'&&p.stages.cutting.done===true&&p.cutQty.S===50&&p.cutQty.M===50&&p.cutQty.XS===0&&p.bundleIds.join()==='B-0041,B-0042,B-0043,B-0044'&&p.totalWeight===85.5&&typeof p.cutAt==='string',JSON.stringify(p).slice(0,300));
    s.ok('the entry is marked committed with the pass id; the PO stays flow 2; fabricConsumed is recorded, NOT deducted twice',p.cutEntry.committedAt===NOW&&p.cutEntry.passId==='GP-301'&&p.cutEntry.committedBy==='uzaib'&&p.flow===2&&p.fabricConsumed&&p.fabricConsumed.rollCodes.length===3&&p.fabricConsumed.qty===85.5&&p.cutMaster==='Alam'&&p.liveAt===NOW);
    s.ok('the bundles are the typed split, in size order',['B-0041','B-0042','B-0043','B-0044'].map(b=>d.f.store.get('bundles/'+b).size+':'+d.f.store.get('bundles/'+b).units).join()==='S:25,S:25,M:30,M:20');
    s.eq('the gate-pass counter and the bundle counter both moved once',JSON.stringify([d.f.store.get('counters/main').gatepasses,d.f.store.get('counters/main').bundles]),JSON.stringify([301,44]));
    const h=histRows(d).filter(x=>x.type==='po_live');
    s.ok('a po_live history row names the pass',h.length===1&&h[0].data.gpId==='GP-301'&&h[0].from==='in_progress'&&h[0].to==='live');
    s.eq('the engine took the rolls ONCE (two issue movements, no extra deduction from the cut step)',d.f.keys('fabric_movements/').map(k=>d.f.store.get(k).type+':'+d.f.store.get(k).subtype).filter(x=>x==='out:issue').length,2);
    s.ok('the embellishment chain is topped up after the commit and an activity row written',d.calls.emb.join()==='issued:GP-301,cut'&&d.calls.act.some(a=>a.act==='PO made live'));
    s.ok('the PO is live to every reader (poFlowState)',d.a.run("poFlowState(allPOs.find(p=>p.id==='PO-120'),{passes:[],now:Date.now(),settings:null,onHold:false}).state")==='live');
    const again=await live(d,1);
    s.ok('pressing it again after a lost answer: told it is live, with the same pass; no second pass is made',again.ok===true&&again.gpId==='GP-301'&&!d.f.store.has('gatepasses/GP-302'));
    const other=await live(d,2);
    s.ok('from another revision it is refused: already live',!other.ok&&other.code==='live');
    const sv2=await save(d,{master:'X'},1);
    s.ok('and a live PO takes no more data',!sv2.ok&&sv2.code==='live');
  }

  s.section('make live: refusals leave NOTHING behind and spend no number');
  {
    const mk=async()=>{const d=boot();const r=await save(d,GOOD,0);if(!r.ok)throw new Error('setup '+JSON.stringify(r));return d;};
    const refused=async(name,prep,code,rx)=>{
      const d=await mk();prep&&prep(d);const before=snapshot(d);const n=d.f.st.commits.length;
      const r=await live(d,1);
      s.ok(name+': refused ('+code+')',!r.ok&&r.code===code&&(!rx||rx.test(r.error)),JSON.stringify(r));
      s.ok(name+': not one byte changed, no commit, counter untouched',snapshot(d)===before&&d.f.st.commits.length===n&&d.f.store.get('counters/main').gatepasses===300);
    };
    {
      const d=boot();await save(d,{master:'Alam',sizes:{S:'50'}},0);const b=snapshot(d);const r=await live(d,1);
      s.ok('incomplete: refused naming what is missing, nothing written',!r.ok&&r.code==='incomplete'&&r.missing.indexOf('fabric')>-1&&r.missing.indexOf('bundles')>-1&&snapshot(d)===b,JSON.stringify(r));
    }
    await refused('a manager hold',d=>{d.f.put('po_marks/PO-120',{marks:{hold:{reason:'waiting for trims'}}});},'hold',/waiting for trims/);
    await refused('a roll that lost its hold (issued elsewhere)',d=>{const r=rollOf(d,K1,'A1');r.status='issued';},'rolls',/A1/);
    await refused('a roll whose hold was released by hand',d=>{const r=rollOf(d,K2,'B1');r.status='in_stock';delete r.reservedPO;},'rolls',/B1/);
    await refused('a roll now held for another PO',d=>{rollOf(d,K1,'A2').reservedPO='PO-555';},'rolls',/A2/);
    await refused('a roll whose weight changed after the entry',d=>{rollOf(d,K1,'A1').weight=18;},'weight',/A1/);
    await refused('a stale revision (someone saved since)',d=>{d.f.store.get('pos/PO-120').cutEntry.rev=2;},'stale');
    {
      const d=await mk();d.a.ctx.__x=1;
      // the second fabric's roll is gone: the FIRST fabric is not taken either
      rollOf(d,K2,'B1').status='issued';const b=snapshot(d);
      const r=await live(d,1);
      s.ok('a gone roll in the SECOND fabric leaves the first fabric untouched too',!r.ok&&r.code==='rolls'&&snapshot(d)===b&&rollOf(d,K1,'A1').status==='reserved');
    }
    {
      const d=await mk();d.f.st.failCommit='boom';const b=snapshot(d);
      const r=await live(d,1);
      s.ok('a commit that fails: nothing written, no number spent',!r.ok&&snapshot(d)===b&&d.f.store.get('counters/main').gatepasses===300,JSON.stringify(r));
    }
    {
      const d=await mk();d.a.ctx.navigator={onLine:false};const b=snapshot(d);
      const r=await live(d,1);
      s.ok('offline',!r.ok&&r.code==='offline'&&snapshot(d)===b);
    }
  }

  s.section('make live: a change that lands BETWEEN the read and the commit (the transaction re-reads)');
  {
    let d=boot();await save(d,GOOD,0);let b;
    d.f.st.beforeCommit=()=>{d.f.put('po_marks/PO-120',{marks:{hold:{reason:'late hold'}}});b=snapshot(d);};
    let r=await live(d,1);
    s.ok('a hold put on a moment before the commit is seen on the retry: refused, nothing written',!r.ok&&r.code==='hold'&&snapshot(d)===b&&!d.f.store.has('gatepasses/GP-301'),JSON.stringify(r));
    d=boot();await save(d,GOOD,0);
    d.f.st.beforeCommit=()=>{const p=clone(d.f.store.get('pos/PO-120'));p.cutEntry.rev=2;d.f.put('pos/PO-120',p);b=snapshot(d);};
    r=await live(d,1);
    s.ok('an entry saved by someone else in that window: refused stale, nothing written, no number spent',!r.ok&&r.code==='stale'&&snapshot(d)===b&&d.f.store.get('counters/main').gatepasses===300,JSON.stringify(r));
    d=boot();await save(d,GOOD,0);
    d.f.st.beforeCommit=()=>{const k=d.f.store.get('fabric_inventory/'+K1);const x=clone(k);x.rolls.find(q=>q.rollCode==='A1').status='issued';d.f.put('fabric_inventory/'+K1,x);b=snapshot(d);};
    r=await live(d,1);
    s.ok('a roll issued elsewhere in that window: refused naming it, nothing written',!r.ok&&r.code==='rolls'&&/A1/.test(r.error)&&snapshot(d)===b,JSON.stringify(r));
  }

  s.section('make live: the 70-130% gate and the manager\'s override');
  {
    const d=boot();
    const r0=await save(d,{sizes:{S:'20',M:'30'},split:{S:[20],M:[30]},master:'Alam',rolls:[GOOD.rolls[0],GOOD.rolls[2]]},0);
    s.ok('50 pcs against 100 ordered is saved (typing is never blocked)',r0.ok);
    const b=snapshot(d);
    const r=await live(d,1);
    s.ok('make live is refused outside the gate, asking for a manager',!r.ok&&r.code==='gate'&&/manager/i.test(r.error)&&/50/.test(r.error)&&snapshot(d)===b,JSON.stringify(r));
    // a manager approves the variance on the PO page (the existing override record)
    d.f.store.get('pos/PO-120').cutOverride={by:'mustafa',byName:'Mustafa',at:'2026-12-14T08:00:00.000Z',reason:'fabric short'};
    d.a.ctx.allPOs[0].cutOverride=d.f.store.get('pos/PO-120').cutOverride;
    const r2=await live(d,1);
    s.ok('with the recorded override it goes live, and the cut is marked as using it',r2.ok&&d.f.store.get('pos/PO-120').cutOverride.actualTotal===50,JSON.stringify(r2));
    const v=boot();
    const vr=await call(v,'poeRequestVariance','PO-120',{pieces:50,ordered:100});
    s.ok('Kashif can ask: one bell row per manager, escaped, never for himself',vr.ok&&v.f.keys('hrm_notifications/').length===3&&v.f.keys('hrm_notifications/').every(k=>{const n=v.f.store.get(k);return POE_MGR.indexOf(n.forUser)>-1&&n.forRole===''&&n.priority==='high';}));
    const vm=boot({session:MANAGER});const vm2=await call(vm,'poeRequestVariance','PO-120',{pieces:50,ordered:100});
    s.ok('a manager cannot send that request',!vm2.ok&&vm2.code==='forbidden'&&vm.f.keys('hrm_notifications/').length===0);
  }

  s.section('two presses at once, and a repeated save');
  {
    const d=boot();await save(d,GOOD,0);
    const [a,b]=await Promise.all([live(d,1),live(d,1)]);
    const oks=[a,b].filter(x=>x.ok).length;
    s.ok('two simultaneous presses: both hear about the same one pass',oks===2&&a.gpId===b.gpId);
    s.ok('one gate pass, one set of bundles, one counter move',d.f.keys('gatepasses/').length===1&&d.f.keys('bundles/').length===4&&d.f.store.get('counters/main').gatepasses===301);
    const e=boot();
    const [x,y]=await Promise.all([save(e,GOOD,0),save(e,GOOD,0)]);
    s.eq('two identical saves of one revision: one wins, the other is stale',[x,y].filter(r=>r.ok).length,1);
    s.ok('and the loser says stale',[x,y].some(r=>!r.ok&&r.code==='stale'));
  }

  s.section('Phase 4: an empty or malformed PO id is refused before any write (the engine would otherwise get no PO to check the hold against)');
  {
    for(const bad of ['','  ',null,undefined,'125','po-120','PO-12']){
      const d=boot();const before=snapshot(d);
      const r1=await call(d,'poeSaveEntry',bad,{input:GOOD,expectedRev:0});
      const r2=await call(d,'poeMakeLive',bad,{expectedRev:1});
      s.ok('poeSaveEntry / poeMakeLive with id '+JSON.stringify(bad)+': refused invalid, nothing written',!r1.ok&&r1.code==='invalid'&&!r2.ok&&r2.code==='invalid'&&snapshot(d)===before,JSON.stringify([r1.code,r2.code]));
    }
  }

  s.section('the first save starts cutting only from the version on the screen');
  {
    const at=(d,v)=>call(d,'poeSaveEntry','PO-120',{input:{master:'Alam'},expectedRev:0,sheetVersion:v});
    let d=boot({po:po2({sheetVersion:2,qty:80,editedBy:'Ammar'})}),was=snapshot(d),r=await at(d,1);
    s.ok('opened at version 1, saved as version 2 by somebody else: refused, nothing written',!r.ok&&r.code==='changed'&&snapshot(d)===was,JSON.stringify(r));
    s.ok('and the new version comes back with it',r.po&&r.po.sheetVersion===2&&r.po.qty===80);
    r=await at(d,2);s.ok('from version 2 it saves',r.ok&&r.startedNow===true,JSON.stringify(r));
    d.f.put('pos/PO-120',Object.assign(d.f.store.get('pos/PO-120'),{sheetVersion:3}));
    r=await call(d,'poeSaveEntry','PO-120',{input:{master:'Alam B'},expectedRev:1,sheetVersion:2});s.ok('once cutting has started the version is not asked again',r.ok,JSON.stringify(r));
    d=boot({po:po2({sheetVersion:1})});d.f.st.beforeCommit=()=>{d.f.put('pos/PO-120',Object.assign(clone(d.f.store.get('pos/PO-120')),{sheetVersion:2}));};
    r=await at(d,1);s.ok('a change in the same moment: refused in the transaction, with the new version',!r.ok&&r.code==='changed'&&r.po.sheetVersion===2&&!d.f.store.get('pos/PO-120').entryStartedAt,JSON.stringify(r));
    d=boot();r=await at(d,0);s.ok('a PO of the old form has no version and saves as before',r.ok,JSON.stringify(r));
  }

  s.section('source: guards in the right places');
  {
    const src=fs.readFileSync(path.join(ROOT,'js/po-entry.js'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"\\])\/\/.*$/gm,'$1');
    s.ok('every writer checks the user first',/async function poeSaveEntry[\s\S]{0,400}poeCanEnter\(who\.u\)/.test(src)&&/async function poeMakeLive[\s\S]{0,400}poeCanEnter\(who\.u\)/.test(src));
    s.ok('make-live is the engine call with requireReservedFor and the cut plan inside it',/requireReservedFor:poId/.test(src)&&/poCutTxPlan\(tx/.test(src)&&/fabIssueCommit\(/.test(src));
    s.ok('the reads inside the transaction include the hold and the live PO',/tx\.get\(doc\(db,'po_marks',poId\)\)/.test(src)&&/tx\.get\(poRef\)/.test(src));
    s.ok('no browser dialogs and no HTML parsing',!/\b(alert|confirm|prompt)\(/.test(src)&&!/innerHTML|insertAdjacentHTML|outerHTML|DOMParser/.test(src));
    s.ok('no write to any other collection than pos (+history), fabric, gatepasses, bundles, counters via the shared code, and the bell',!/setDoc\(doc\(db,'(?!hrm_notifications)/.test(src));
  }
  return s;
};
const POE_MGR=['afnan','ammar','mustafa'];

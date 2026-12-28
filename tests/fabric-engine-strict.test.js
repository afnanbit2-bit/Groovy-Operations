/* ─────────────────────────────────────────────────────────────────────────
   tests/fabric-engine-strict.test.js — PO flow Phase 3.0: the engine's opt-in strict options.

   js/gatepass.js _fabInvUpsert gained four options a legacy caller never passes:
     strictReserve / strictRelease   a roll in the wrong state refuses the whole call by name
     requireReservedFor:poId          removeRollCodes (and strict release): the roll must be held for exactly that PO
     moreBuckets with reserveRollCodes / releaseRollCodes   the other fabrics of ONE hold, same transaction
   Without them every call is byte-identical: section 1 runs a battery of existing-caller shapes through the
   engine at the base commit (ef5460f, read with `git show`) and through the working tree and compares the whole
   store, the result and the in-memory caches. It skips with a message when git history is not available.
   Section 2 holds the new behaviour over an in-memory Firestore (tests/gp-fs.js). Proves logic only: never a
   real Firestore, SDK or browser.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');
const {loadApp,suite,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');
const {makeFs,clone}=require('./gp-fs');

const NOW=Date.UTC(2026,9,20,12,0,0);
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const OWNER={uid:'u1',u:'afnan',name:'Afnan',role:'owner'};
const K1='jersey__220gsm__black',K2='twill__300gsm__navy';
const B1={fabType:'Jersey',gsm:220,color:'Black',unit:'kg'},B2={fabType:'Twill',gsm:300,color:'Navy',unit:'kg'};
const roll=(c,w,x)=>Object.assign({rollCode:c,weight:w,gsm:220,unit:'kg',status:'in_stock',sourceFabId:'FAB-001'},x||{});

function boot(file){
  const f=makeFs();
  const a=loadApp({files:[file||'js/gatepass.js'],session:OWNER,globals:Object.assign({},f.api,{Date:FixedDate,
    allFabricInventory:[],allFabricMovements:[],allPasses:[],console:{log(){},error(){},warn(){},info(){}}})});
  installMint(a);
  const seed=(rolls,key,b)=>{const d=Object.assign({key,rolls:clone(rolls),totalWeight:0,lastMovementAt:1},b);f.put('fabric_inventory/'+key,d);a.ctx.allFabricInventory.push(Object.assign(clone(d),{_id:key}));};
  seed([roll('A1',10),roll('A2',20),roll('A3',5,{status:'reserved',reservedPO:'PO-7'}),roll('A4',8,{status:'issued',issuedTo:'GP-001'}),roll('A5',9,{status:'reserved',reservedPO:'PO-8'})],K1,B1);
  seed([roll('B1',30),roll('B2',12,{status:'reserved',reservedPO:'PO-7'})],K2,B2);
  return{a,f};
}
async function call(d,args){
  d.a.ctx.__args=args;
  let res=null,err=null;
  try{res=await d.a.run('_fabInvUpsert(__args)');}catch(e){err={code:e.code||null,msg:e.message,rollCodes:e.rollCodes||null};}
  return{res:res&&clone(res),err};
}
const MINT={field:'gatepasses',collection:'gatepasses',floor:0,idFor:n=>'GP-'+String(n).padStart(3,'0'),build:(n,id)=>({id})};
// existing-caller shapes: every one must behave identically with or without the new engine code
const LEGACY=[
  ['issue one roll',()=>Object.assign({},B1,{removeRollCodes:['A1'],sourceCol:'gatepasses',sourceId:'GP-9'})],
  ['issue a roll held for this PO',()=>Object.assign({},B1,{removeRollCodes:['A3'],reservePO:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9'})],
  ['issue a roll held for ANOTHER PO (legacy: allowed)',()=>Object.assign({},B1,{removeRollCodes:['A5'],reservePO:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9'})],
  ['issue partial use',()=>Object.assign({},B1,{removeRollCodes:['A2'],partialUse:{A2:12.5},sourceCol:'gatepasses',sourceId:'GP-9'})],
  ['issue a gone roll (refused)',()=>Object.assign({},B1,{removeRollCodes:['A4'],sourceCol:'gatepasses',sourceId:'GP-9'})],
  ['issue a gone roll, tolerateMissing',()=>Object.assign({},B1,{removeRollCodes:['A1','A4'],tolerateMissing:true,sourceCol:'gatepasses',sourceId:'GP-9'})],
  ['issue two fabrics (moreBuckets) + mint',()=>Object.assign({},B1,{removeRollCodes:['A1'],moreBuckets:[Object.assign({},B2,{removeRollCodes:['B1']})],mintDoc:MINT,sourceCol:'gatepasses'})],
  ['issue two fabrics, second gone (refused)',()=>Object.assign({},B1,{removeRollCodes:['A1'],moreBuckets:[Object.assign({},B2,{removeRollCodes:['B9']})],mintDoc:MINT,sourceCol:'gatepasses'})],
  ['reserve (legacy: wrong-state rolls skipped silently)',()=>Object.assign({},B1,{reserveRollCodes:['A1','A3','A4','A9'],reservePO:'PO-7'})],
  ['reserve a duplicate code',()=>Object.assign({},B1,{reserveRollCodes:['A1','A1'],reservePO:'PO-7'})],
  ['reserve ignoring a second bucket (legacy)',()=>Object.assign({},B1,{reserveRollCodes:['A1'],reservePO:'PO-7',moreBuckets:[Object.assign({},B2,{removeRollCodes:['B1']})]})],
  ['release (legacy: wrong-state rolls skipped silently)',()=>Object.assign({},B1,{releaseRollCodes:['A3','A1','A9']})],
  ['release a roll held for another PO (legacy: allowed)',()=>Object.assign({},B1,{releaseRollCodes:['A5']})],
  ['add rolls',()=>Object.assign({},B1,{addRolls:[{rollCode:'N1',weight:7}],sourceCol:'fabricin',sourceId:'FAB-5'})],
  ['edit rolls',()=>Object.assign({},B1,{editRolls:[{rollCode:'A1',weight:11}]})],
  ['delete rolls',()=>Object.assign({},B1,{deleteRollCodes:['A1']})],
  ['restock',()=>Object.assign({},B1,{restockRollCodes:['A4'],sourceId:'GP-001',sourceCol:'gatepasses'})],
  ['extraWrites + extraDeletes',()=>Object.assign({},B1,{removeRollCodes:['A1'],sourceCol:'gatepasses',sourceId:'GP-9',extraWrites:[{ref:{path:'gatepasses/GP-9',id:'GP-9'},data:{id:'GP-9'}}]})]
];
async function snapshot(file){
  const out={};
  for(const [name,mk] of LEGACY){
    const d=boot(file);
    const r=await call(d,mk());
    out[name]={r,store:d.f.dump(),mem:clone(d.a.ctx.allFabricInventory),mov:clone(d.a.ctx.allFabricMovements).map(m=>{delete m._id;delete m.id;return m;})};
    // movement ids come from the stand-in's counter: strip them above, and from the stored documents too
    Object.keys(out[name].store).forEach(k=>{if(/^fabric_movements\//.test(k)){const v=out[name].store[k];delete v.id;}});
    out[name].store=Object.keys(out[name].store).reduce((o,k)=>{o[k.replace(/^fabric_movements\/auto\d+$/,'fabric_movements/auto')]=out[name].store[k];return o;},{});
  }
  return out;
}

module.exports=async function(){
  const s=suite('fabric-engine-strict');

  s.section('1. byte-identical without the new options (base ef5460f vs the working tree)');
  {
    let basePath=null;
    try{
      const src=cp.execFileSync('git',['show','ef5460f:js/gatepass.js'],{cwd:ROOT,stdio:['ignore','pipe','ignore'],maxBuffer:1<<26}).toString();
      basePath=path.join(os.tmpdir(),'gatepass-base-'+process.pid+'.js');fs.writeFileSync(basePath,src);
    }catch(e){/* no history */}
    if(!basePath){s.ok('SKIPPED: git history for ef5460f is not available here (shallow clone)',true);}
    else{
      const rel=path.relative(ROOT,basePath);
      const oldS=await snapshot(rel),newS=await snapshot('js/gatepass.js');
      fs.unlinkSync(basePath);
      Object.keys(oldS).forEach(k=>{s.eq('legacy shape "'+k+'": result, store, caches and movements are the same',JSON.stringify(newS[k]),JSON.stringify(oldS[k]));});
      s.ok('the battery really exercised refusals and successes (not all one kind)',Object.values(newS).some(x=>x.r.err)&&Object.values(newS).some(x=>x.r.res));
    }
  }

  s.section('2. strictReserve');
  {
    let d=boot();let r=await call(d,Object.assign({},B1,{reserveRollCodes:['A1','A2'],reservePO:'PO-9',strictReserve:true}));
    const inv=()=>d.f.store.get('fabric_inventory/'+K1).rolls;
    s.ok('good rolls are held for the PO',!r.err&&['A1','A2'].every(c=>inv().find(x=>x.rollCode===c).status==='reserved'&&inv().find(x=>x.rollCode===c).reservedPO==='PO-9'),JSON.stringify(r.err));
    s.eq('one reserve movement',d.f.keys('fabric_movements/').length,1);
    d=boot();r=await call(d,Object.assign({},B1,{reserveRollCodes:['A1','A4','A5','A9'],reservePO:'PO-9',strictReserve:true}));
    s.ok('a roll issued, held for another PO and one not in inventory: refused with the engine error code',r.err&&r.err.code==='fabric/rolls-unavailable',JSON.stringify(r.err));
    s.eq('the error names every bad roll and not the good one',JSON.stringify((r.err.rollCodes||[]).slice().sort()),JSON.stringify(['A4','A5','A9']));
    s.ok('the reasons are in the message',/A4 \(issued\)/.test(r.err.msg)&&/A5 \(held for another PO\)/.test(r.err.msg)&&/A9 \(not in inventory\)/.test(r.err.msg),r.err.msg);
    s.ok('NOTHING was written (A1 still in stock, no movement)',d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A1').status==='in_stock'&&d.f.keys('fabric_movements/').length===0);
    d=boot();r=await call(d,Object.assign({},B1,{reserveRollCodes:['A3'],reservePO:'PO-7',strictReserve:true}));
    s.ok('a roll already held for the SAME PO is fine (idempotent), nothing moves',!r.err&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A3').reservedPO==='PO-7');
    d=boot();r=await call(d,Object.assign({},B1,{reserveRollCodes:['A1','A1'],reservePO:'PO-9',strictReserve:true}));
    s.ok('a code named twice is one roll',!r.err);
    d=boot();r=await call(d,Object.assign({},B1,{reserveRollCodes:['A1','A4'],reservePO:'PO-9'}));
    s.ok('without strictReserve the old silent skip still holds',!r.err&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A1').status==='reserved'&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A4').status==='issued');
  }

  s.section('3. multi-bucket reserve and release (one transaction)');
  {
    let d=boot();
    let r=await call(d,Object.assign({},B1,{reserveRollCodes:['A1'],reservePO:'PO-9',strictReserve:true,moreBuckets:[Object.assign({},B2,{reserveRollCodes:['B1']})]}));
    s.ok('both fabrics are held',!r.err&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A1').status==='reserved'&&d.f.store.get('fabric_inventory/'+K2).rolls.find(x=>x.rollCode==='B1').reservedPO==='PO-9',JSON.stringify(r.err));
    s.eq('one transaction',d.f.st.tx,1);
    s.eq('two reserve movements',d.f.keys('fabric_movements/').map(k=>d.f.store.get(k)).filter(m=>m.type==='reserve').length,2);
    s.eq('the result lists the extra bucket',r.res.more&&r.res.more.length,1);
    s.ok('the bucket totals follow (reservedCount)',d.f.store.get('fabric_inventory/'+K2).reservedCount===2);
    d=boot();
    r=await call(d,Object.assign({},B1,{reserveRollCodes:['A1'],reservePO:'PO-9',strictReserve:true,moreBuckets:[Object.assign({},B2,{reserveRollCodes:['B1','B9'],})]}));
    s.ok('a bad roll in the SECOND fabric aborts the whole hold, naming it',r.err&&/B9/.test(r.err.msg)&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A1').status==='in_stock'&&d.f.keys('fabric_movements/').length===0,JSON.stringify(r.err));
    d=boot();
    r=await call(d,Object.assign({},B1,{releaseRollCodes:['A3'],strictRelease:true,requireReservedFor:'PO-7',moreBuckets:[Object.assign({},B2,{releaseRollCodes:['B2']})]}));
    s.ok('both fabrics are released',!r.err&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A3').status==='in_stock'&&d.f.store.get('fabric_inventory/'+K2).rolls.find(x=>x.rollCode==='B2').status==='in_stock'&&d.f.store.get('fabric_inventory/'+K2).rolls.find(x=>x.rollCode==='B2').reservedPO===undefined,JSON.stringify(r.err));
    d=boot();
    r=await call(d,Object.assign({},B1,{reserveRollCodes:['A1'],reservePO:'PO-9',moreBuckets:[Object.assign({},B2,{reserveRollCodes:['B1']})]}));
    s.ok('the SAME two-bucket hold also works non-strict (the second bucket is no longer ignored)',!r.err&&d.f.store.get('fabric_inventory/'+K2).rolls.find(x=>x.rollCode==='B1').status==='reserved');
    d=boot();
    r=await call(d,Object.assign({},B1,{reserveRollCodes:['A1'],moreBuckets:[Object.assign({},B1,{reserveRollCodes:['A2']})]}));
    s.ok('two entries for one inventory doc are refused (as for an issue)',r.err&&/same fabric twice/.test(r.err.msg));
  }

  s.section('4. strictRelease');
  {
    let d=boot();
    let r=await call(d,Object.assign({},B1,{releaseRollCodes:['A3','A1','A9'],strictRelease:true}));
    s.ok('a roll in stock and one missing: refused by name, nothing released',r.err&&r.err.code==='fabric/rolls-unavailable'&&JSON.stringify(r.err.rollCodes.slice().sort())===JSON.stringify(['A1','A9'])&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A3').status==='reserved',JSON.stringify(r.err));
    d=boot();r=await call(d,Object.assign({},B1,{releaseRollCodes:['A3','A5'],strictRelease:true,requireReservedFor:'PO-7'}));
    s.ok('a roll held for ANOTHER PO is refused when a PO is required',r.err&&/A5 \(held for another PO\)/.test(r.err.msg)&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A3').status==='reserved');
    d=boot();r=await call(d,Object.assign({},B1,{releaseRollCodes:['A3'],strictRelease:true,requireReservedFor:'PO-7'}));
    s.ok('the right roll for the right PO releases',!r.err&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A3').status==='in_stock');
    d=boot();r=await call(d,Object.assign({},B1,{releaseRollCodes:['A3','A1']}));
    s.ok('without strictRelease: the old silent skip',!r.err&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A3').status==='in_stock');
  }

  s.section('5. requireReservedFor on an issue');
  {
    let d=boot();
    let r=await call(d,Object.assign({},B1,{removeRollCodes:['A3'],requireReservedFor:'PO-7',reservePO:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9'}));
    s.ok('a roll held for exactly this PO is issued',!r.err&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A3').status==='issued');
    d=boot();r=await call(d,Object.assign({},B1,{removeRollCodes:['A1'],requireReservedFor:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9'}));
    s.ok('an in-stock roll (the hold was lost) is refused: "not held for this PO"',r.err&&r.err.code==='fabric/rolls-unavailable'&&/A1 \(not held for this PO\)/.test(r.err.msg)&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A1').status==='in_stock',JSON.stringify(r.err));
    d=boot();r=await call(d,Object.assign({},B1,{removeRollCodes:['A5'],requireReservedFor:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9'}));
    s.ok('a roll held for ANOTHER PO is refused: "held for another PO"',r.err&&/A5 \(held for another PO\)/.test(r.err.msg));
    d=boot();r=await call(d,Object.assign({},B1,{removeRollCodes:['A1'],requireReservedFor:'PO-7',tolerateMissing:true,sourceCol:'gatepasses',sourceId:'GP-9'}));
    s.ok('tolerateMissing together with requireReservedFor is refused before any read (Phase 4 hardening: a roll not held for the PO must be refused, never skipped)',r.err&&/tolerateMissing cannot be combined/.test(r.err.msg||String(r.err))&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A1').status==='in_stock',JSON.stringify(r.err));
    d=boot();r=await call(d,Object.assign({},B1,{removeRollCodes:['A3'],requireReservedFor:'PO-7',reservePO:'PO-7',mintDoc:MINT,sourceCol:'gatepasses',moreBuckets:[Object.assign({},B2,{removeRollCodes:['B1']})]}));
    s.ok('the PO is also required in the other buckets: B1 is in stock, so the issue is refused and no number is spent',r.err&&/B1/.test(r.err.msg)&&!d.f.store.has('counters/main')&&!d.f.store.has('gatepasses/GP-001'),JSON.stringify(r.err));
    d=boot();r=await call(d,Object.assign({},B1,{removeRollCodes:['A3'],requireReservedFor:'PO-7',reservePO:'PO-7',mintDoc:MINT,sourceCol:'gatepasses',moreBuckets:[Object.assign({},B2,{removeRollCodes:['B2']})]}));
    s.ok('both held rolls issued, number minted in the same commit',!r.err&&d.f.store.has('gatepasses/GP-001')&&d.f.store.get('fabric_inventory/'+K2).rolls.find(x=>x.rollCode==='B2').status==='issued');
  }

  s.section('5b. Phase 4 hardening: nothing is silently dropped or switched off in a strict / flow call');
  {
    const bad=async(label,args,re)=>{const d=boot();const before=JSON.stringify([...d.f.store.entries()]);const r=await call(d,args);
      s.ok(label,r.err&&re.test(r.err.msg||String(r.err))&&JSON.stringify([...d.f.store.entries()])===before,JSON.stringify(r.err));};
    await bad('strict reserve: a moreBuckets entry without reserveRollCodes is refused (it would be ignored)',Object.assign({},B1,{reserveRollCodes:['A1'],strictReserve:true,reservePO:'PO-7',moreBuckets:[Object.assign({},B2,{removeRollCodes:['B1']})]}),/no reserveRollCodes list/);
    await bad('strict release: an entry that is not an object is refused',Object.assign({},B1,{releaseRollCodes:['A3'],strictRelease:true,requireReservedFor:'PO-7',moreBuckets:[null]}),/no releaseRollCodes list/);
    await bad('strict reserve: a non-array codes list on an entry is refused',Object.assign({},B1,{reserveRollCodes:['A1'],strictReserve:true,reservePO:'PO-7',moreBuckets:[Object.assign({},B2,{reserveRollCodes:'B1'})]}),/no reserveRollCodes list/);
    await bad('moreBuckets that is not a list is refused in a strict call',Object.assign({},B1,{reserveRollCodes:['A1'],strictReserve:true,reservePO:'PO-7',moreBuckets:{}}),/must be a list/);
    for(const v of ['',null,undefined,'   ',7]){
      await bad('requireReservedFor provided as '+JSON.stringify(v)+' (the key is present) is refused: needs a PO id',Object.assign({},B1,{removeRollCodes:['A3'],requireReservedFor:v,reservePO:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9'}),/requireReservedFor needs a PO id/);
    }
    await bad('an empty requireReservedFor on an entry of moreBuckets is refused too',Object.assign({},B1,{removeRollCodes:['A3'],requireReservedFor:'PO-7',reservePO:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9',moreBuckets:[Object.assign({},B2,{removeRollCodes:['B2'],requireReservedFor:''})]}),/requireReservedFor needs a PO id \(moreBuckets entry 1\)/);
    let d=boot();let r=await call(d,Object.assign({},B1,{removeRollCodes:['A3'],reservePO:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9'}));
    s.ok('the key ABSENT keeps the old behaviour (a held roll is issued, no PO check)',!r.err&&d.f.store.get('fabric_inventory/'+K1).rolls.find(x=>x.rollCode==='A3').status==='issued',JSON.stringify(r.err));
    d=boot();r=await call(d,Object.assign({},B1,{removeRollCodes:['A3'],reservePO:'PO-7',sourceCol:'gatepasses',sourceId:'GP-9',moreBuckets:[Object.assign({},B2,{removeRollCodes:['B2']}),{notABucket:1}]}));
    s.ok('a NON-strict legacy call still ignores an unusable entry exactly as before (no new refusal)',!r.err,JSON.stringify(r.err));
  }

  s.section('6. source');
  {
    const src=fs.readFileSync(path.join(ROOT,'js/gatepass.js'),'utf8');
    const callers=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f!=='gatepass.js'&&/\.js$/.test(f)).filter(f=>/strictReserve|strictRelease|requireReservedFor/.test(fs.readFileSync(path.join(ROOT,'js',f),'utf8')));
    s.ok('only fabric.js (the passthrough) and the Phase 3 data-entry screen (js/po-entry.js) name the new options: no legacy caller was switched',callers.slice().sort().join(',')==='fabric.js,po-entry.js',callers.join(','));
    const fab=fs.readFileSync(path.join(ROOT,'js/fabric.js'),'utf8'),rel=fab.slice(fab.indexOf('window.fabReleaseForPO='),fab.indexOf('\n};',fab.indexOf('window.fabReleaseForPO=')));
    s.ok('fabric.js passes requireReservedFor through fabIssueCommit, and names it itself only in fabReleaseForPO (held rolls of a cancelled / deleted PO, strict)',callers.every(f=>f==='po-entry.js'||f==='fabric.js')&&(fab.replace(rel,'').match(/requireReservedFor/g)||[]).length===4&&/strictRelease:true,requireReservedFor:poId/.test(rel));
    s.ok('the engine header documents all four',/strictReserve\s+reserveRollCodes/.test(src)&&/strictRelease\s+releaseRollCodes/.test(src)&&/requireReservedFor\s+a PO id/.test(src)&&/moreBuckets\s+also honoured with reserveRollCodes/.test(src));
  }
  return s;
};

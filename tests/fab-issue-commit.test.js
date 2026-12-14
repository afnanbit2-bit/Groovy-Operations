/* ─────────────────────────────────────────────────────────────────────────
   tests/fab-issue-commit.test.js — fabIssueCommit (js/fabric.js), extracted from submitFabricIssue.

   PO flow redesign, Phase 1: the part of "Issue fabric" that builds the gate pass and takes
   every fabric's rolls plus the rib and the minted GP number in ONE engine transaction became
   fabIssueCommit, with an optional {txReads, txWrites} passthrough to _fabInvUpsert, so a later
   flow:2 caller can put a pos write in the same commit.

   For the existing screen it must be a pure move. Evidence: tests/po-legacy-golden.test.js
   (Phase 0, captured from the code before) and tests/fabric.test.js / fabric-wave2.test.js /
   gatepass-engine.test.js pass UNMODIFIED. This suite adds the gate pass document written out
   for a 2-fabric + rib issue, the passthrough (a pos write in the SAME commit as the rolls and
   the minted number; nothing lands if a roll is gone), and a source check. module.exports.snapshot
   runs the scenarios against any copy of js/fabric.js (used to compare the two side by side).

   Not covered: a real Firestore or SDK, a browser, a phone.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');

const NOW=Date.UTC(2026,9,20,12,0,0);
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
const OWNER={uid:'u1',u:'afnan',name:'Afnan',role:'owner',canPO:true,stages:null};
const K1='jersey__220gsm__black',K2='twill__300gsm__navy',K3='rib__250gsm__black';

function fs_(){
  const store=new Map();let auto=0;const commits=[];
  const ref=p=>({path:p,id:p.split('/').pop()});
  const apply=b=>{const p=b.ref.path;if(b.op==='delete'){store.delete(p);return;}if(b.op==='update'||(b.op==='set'&&b.merge))store.set(p,Object.assign({},store.get(p)||{},b.data));else store.set(p,b.data);};
  const api={
    db:{__db:1},collection:(_d,n)=>({__coll:n}),
    doc:(a,...segs)=>(a&&a.__coll)?ref(a.__coll+'/auto'+(++auto)):ref(segs.join('/')),
    runTransaction:async(_d,fn)=>{
      const buf=[];let wrote=false;
      const tx={get:async r=>{if(wrote)throw new Error('read after write');return{exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))};},
        set(r,data,o){wrote=true;buf.push({op:'set',ref:r,data:clone(data),merge:!!(o&&o.merge)});return tx;},
        update(r,data){wrote=true;buf.push({op:'update',ref:r,data:clone(data)});return tx;},
        delete(r){wrote=true;buf.push({op:'delete',ref:r});return tx;}};
      await fn(tx);
      commits.push(buf.map(b=>b.op+':'+b.ref.path));
      buf.forEach(apply);
    },
    setDoc:async(r,data)=>{store.set(r.path,clone(data));},
    updateDoc:async(r,data)=>{store.set(r.path,Object.assign({},store.get(r.path)||{},clone(data)));},
    deleteDoc:async r=>{store.delete(r.path);},
    getDocs:async c=>({metadata:{fromCache:false},docs:[...store.keys()].filter(k=>k.startsWith(c.__coll+'/')).map(k=>({id:k.split('/').pop(),data:()=>clone(store.get(k))}))})
  };
  return{store,api,commits};
}
const roll=(c,w)=>({rollCode:c,weight:w,gsm:220,unit:'kg',status:'in_stock',sourceFabId:'FAB-001'});
function boot(fabricFile){
  const f=fs_();
  const a=loadApp({files:['js/gatepass.js','js/gp-edit.js',fabricFile||'js/fabric.js'],session:OWNER,globals:Object.assign({},f.api,{
    Date:FixedDate,_gpEsc:s=>String(s==null?'':s),allPasses:[],allFabricInventory:[],allFabricMovements:[],allReturns:[],allGPEditRequests:[],allFabricIn:[],allPOs:[],
    currentPage:'',_fabInvDrillKey:null,_fabInvFilter:'all',_fabInvCatFilter:'',_fabInvSearchQ:'',loadData:async()=>{},
    console:{log(){},error(){},warn(){},info(){}},
    logActivity:async(act,detail)=>{a.state.activity.push({action:act,detail});},
    confirm:()=>true})});
  installMint(a);
  const seed=(rolls,key,type,gsm,color)=>{const d={key,fabType:type,gsm,color,unit:'kg',rolls:clone(rolls),totalWeight:rolls.reduce((n,r)=>n+r.weight,0),lastMovementAt:1};f.store.set('fabric_inventory/'+key,d);a.ctx.allFabricInventory.push(Object.assign(clone(d),{_id:key}));};
  seed([roll('A1',10),roll('A2',20)],K1,'Jersey',220,'Black');
  seed([roll('B1',30)],K2,'Twill',300,'Navy');
  seed([roll('RB1',4)],K3,'Rib',250,'Black');
  return{a,f};
}
const SCEN={
  single:{picks:[[K1,'Jersey',220,'Black','A1',10]],rib:null},
  two_and_rib:{picks:[[K1,'Jersey',220,'Black','A1',10],[K2,'Twill',300,'Navy','B1',30]],rib:['RB1',4]},
  partial_use:{picks:[[K1,'Jersey',220,'Black','A2',20]],rib:null,use:{A2:12.5}},
  missing_roll:{picks:[[K1,'Jersey',220,'Black','A9',10]],rib:null}
};
function pick(d,sc){
  d.a.ctx.__picks=sc.picks.map(p=>({rollCode:p[4],weight:p[5],useWeight:(sc.use&&sc.use[p[4]])!=null?sc.use[p[4]]:p[5],status:'in_stock',key:p[0],fabType:p[1],gsm:p[2],color:p[3],unit:'kg'}));
  d.a.run('_fabIssueRolls=__picks;_fabIssueKey=__picks[0]&&__picks[0].key;_fabRibRolls=[];_fabRibKey=null');
  if(sc.rib){d.a.ctx.__rib=[{rollCode:sc.rib[0],weight:sc.rib[1],useWeight:sc.rib[1],status:'in_stock'}];d.a.run('_fabRibRolls=__rib;_fabRibKey='+JSON.stringify(K3));}
  d.a.el('fab-iss-po').value='PO-7';d.a.el('fab-iss-article').value='Two-tone tee';d.a.el('fab-iss-code').value='GST100';d.a.el('fab-iss-cutmaster').value='Hassan';
}
async function snapshot(fabricFile){
  const out={};
  for(const name of Object.keys(SCEN)){
    const d=boot(fabricFile);pick(d,SCEN[name]);
    await d.a.run('window.submitFabricIssue()');
    const st={};[...d.f.store.keys()].sort().forEach(k=>{st[k]=clone(d.f.store.get(k));});
    out[name]={store:st,commits:d.f.commits,toasts:d.a.state.toasts.slice(),activity:d.a.state.activity.slice(),mem:clone(d.a.ctx.allFabricInventory),mov:clone(d.a.ctx.allFabricMovements)};
  }
  return out;
}
// The inputs submitFabricIssue hands fabIssueCommit, built by hand for a direct call.
function input(d,over){
  const inv=k=>d.a.ctx.allFabricInventory.find(s=>s._id===k);
  const g1={key:K1,stock:inv(K1),rolls:[roll('A1',10)],weight:10};
  const fabrics=[{inventoryKey:K1,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rollCodes:['A1'],rollsCount:1,weight:10,avgConsumption:0.1}];
  return Object.assign({po:'PO-7',articleName:'Tee',articleCode:'GST100',dest:'Factory',date:'2026-10-20',groups:[g1],primary:g1.stock,rollCodes:['A1'],fabUnit:'kg',fabQty:10,
    partialUse:{},partialRolls:[],fabrics,ribStock:null,ribCodes:[],ribData:{},sizeBreakdown:[{size:'S',bundles:[100],bundleCount:1,qty:100}],cutQty:100,totalBundles:1,avgConsumption:0.1,consumptionUnit:'kg',cutMaster:'Hassan'},over||{});
}
// Functions cannot cross the vm boundary as JSON, so a direct call with hooks goes through globals.
function call(d,inp,hooks){
  d.a.ctx.__inp=inp;Object.assign(d.a.ctx,hooks||{});
  return d.a.run('fabIssueCommit(Object.assign({},__inp,{txReads:typeof __txr==="function"?__txr:undefined,txWrites:typeof __txw==="function"?__txw:undefined}))');
}

module.exports=async function(){
  const s=suite('fab-issue-commit');

  s.section('submitFabricIssue still writes what it wrote (two fabrics and a rib, by hand)');
  {
    const d=boot();pick(d,SCEN.two_and_rib);
    await d.a.run('window.submitFabricIssue()');
    const gp=d.f.store.get('gatepasses/GP-001');
    s.ok('a gate pass GP-001 was minted and written',!!gp&&gp.id==='GP-001');
    s.eq('ONE commit: fabric 1, fabric 2, the rib, three movements, the counter and the pass',d.f.commits.length,1);
    s.eq('the commit has 8 writes',d.f.commits[0].length,8);
    s.ok('the pass is the fabric-issue shape',gp.gpType==='fabric'&&gp.dest==='Factory'&&gp.poId==='PO-7'&&gp.cutMaster==='Hassan'&&gp.articleCode==='GST100'&&gp.fabricCount===2&&gp.rollsCount===2&&gp.fabricQty===40&&gp.date==='2026-10-20'&&gp.issuer==='Afnan',JSON.stringify(gp).slice(0,300));
    s.ok('the rib is recorded on the pass',gp.ribType==='Rib'&&gp.ribRollCodes[0]==='RB1'&&gp.ribWeight===4);
    s.eq('the pass key list (order is the document the registry reads)',Object.keys(gp).join(','),'id,ts,name,issuer,article,articleName,articleCode,spec,dest,date,gpType,poId,fabricUnit,fabricQty,fabricUsed,rollsCount,rollCodes,fabricType,fabricGsm,fabricColor,inventoryKey,fabrics,fabricCount,sizeBreakdown,cutQty,plannedQty,totalBundles,avgConsumption,consumptionUnit,cutMaster,partialRolls,partialCount,ribType,ribGsm,ribColor,ribRollCodes,ribRolls,ribWeight,ribPct,boras,items,totalUnits,totalWeight,totalLength');
    s.ok('the rolls left stock',['A1'].every(c=>d.f.store.get('fabric_inventory/'+K1).rolls.find(r=>r.rollCode===c).status==='issued')&&d.f.store.get('fabric_inventory/'+K2).rolls[0].status==='issued'&&d.f.store.get('fabric_inventory/'+K3).rolls[0].status==='issued');
    s.ok('the activity row is written',d.a.state.activity.some(x=>x.action==='Fabric issued'&&/GP-001 — 2 rolls of Jersey 220gsm Black \+ Twill 300gsm Navy to factory for PO-7/.test(x.detail)),JSON.stringify(d.a.state.activity));
  }
  {
    const d=boot();pick(d,SCEN.missing_roll);
    await d.a.run('window.submitFabricIssue()');
    s.ok('a roll that is not there: nothing written, no number spent, the error shown',d.f.commits.length===0&&!d.f.store.has('gatepasses/GP-001')&&!d.f.store.has('counters/main')&&d.a.state.toasts.some(t=>/A9/.test(t)),JSON.stringify(d.a.state.toasts));
  }

  s.section('fabIssueCommit directly');
  {
    const d=boot();
    const r=await call(d,input(d));
    s.ok('returns {gpId, payload, article}',r.gpId==='GP-001'&&r.payload.id==='GP-001'&&r.article==='Jersey 220gsm Black',JSON.stringify(r).slice(0,200));
    s.eq('the pass is stored exactly as returned',JSON.stringify(d.f.store.get('gatepasses/GP-001')),JSON.stringify(r.payload));
    s.eq('the counter moved once',d.f.store.get('counters/main').gatepasses,1);
    s.ok('it has no screen in it: no toast, no activity row, no reload',d.a.state.toasts.length===0&&d.a.state.activity.length===0);
  }

  s.section('the {txReads, txWrites} passthrough: a second document in the SAME commit');
  {
    const d=boot();
    d.f.store.set('pos/PO-7',{id:'PO-7',poStatus:'in_production',currentStage:'cutting',flow:2});
    const seen={};
    const r=await call(d,input(d),{
      __txr:async(tx,mint)=>{const ps=await tx.get({path:'pos/PO-7',id:'PO-7'});seen.mint=mint&&mint.id;seen.live=ps.exists()&&ps.data().currentStage;return{live:ps.data()};},
      __txw:(tx,ctx)=>{seen.ctx=!!(ctx&&ctx.mint&&ctx.pre&&ctx.sourceId);tx.update({path:'pos/PO-7',id:'PO-7'},{cutEntry:{passId:ctx.mint.id,rev:1}});}
    });
    s.eq('txReads ran live, after the number was minted',JSON.stringify([seen.mint,seen.live]),JSON.stringify(['GP-001','cutting']));
    s.ok('txWrites got {mint, pre, sourceId}',seen.ctx===true);
    s.eq('ONE commit holds the roll take, the number, the pass AND the pos write',d.f.commits.length,1);
    s.ok('the pos write is in it',d.f.commits[0].indexOf('update:pos/PO-7')>-1&&d.f.commits[0].indexOf('set:gatepasses/GP-001')>-1&&d.f.commits[0].indexOf('set:counters/main')>-1,d.f.commits[0].join());
    s.eq('and landed',JSON.stringify(d.f.store.get('pos/PO-7').cutEntry),JSON.stringify({passId:'GP-001',rev:1}));
    s.eq('mintDoc.build still received the txReads answer (pre) in the engine: result unchanged',r.gpId,'GP-001');
    // a roll that is gone: nothing at all lands, including the passthrough write
    const e=boot();
    e.f.store.set('pos/PO-7',{id:'PO-7',flow:2});
    const inp=input(e);inp.groups[0].rolls=[roll('A9',10)];inp.rollCodes=['A9'];
    let err=null;
    try{await call(e,inp,{__txr:async(tx)=>{await tx.get({path:'pos/PO-7',id:'PO-7'});return 1;},__txw:(tx)=>{tx.update({path:'pos/PO-7',id:'PO-7'},{cutEntry:{x:1}});}});}catch(x){err=x;}
    s.ok('a roll that is not in stock aborts with the engine error naming it',err&&err.code==='fabric/rolls-unavailable'&&/A9/.test(err.message),err&&err.message);
    s.ok('and NOTHING landed: no commit, no pos write, no number, no pass',e.f.commits.length===0&&e.f.store.get('pos/PO-7').cutEntry===undefined&&!e.f.store.has('counters/main')&&!e.f.store.has('gatepasses/GP-001'));
    // without hooks: exactly the old writes
    const g=boot();await call(g,input(g));
    s.ok('no hooks: the commit has no extra write',g.f.commits[0].every(w=>!/pos\//.test(w)));
  }

  s.section('source: the move, not a rewrite');
  {
    const src=fs.readFileSync(path.join(ROOT,'js/fabric.js'),'utf8');
    const sub=src.slice(src.indexOf('window.submitFabricIssue=async function'),src.indexOf('// ═══',src.indexOf('window.submitFabricIssue=async function')));
    s.ok('submitFabricIssue no longer builds the pass or calls the engine',!/_fabInvUpsert\(|buildPass|mintDoc/.test(sub));
    s.ok('it calls fabIssueCommit once and still logs, tops up the embellishment job, toasts and reloads',(sub.match(/fabIssueCommit\(/g)||[]).length===1&&/logActivity\('Fabric issued'/.test(sub)&&/embOnFabricIssued/.test(sub)&&/loadData\(\)/.test(sub));
    const fn=src.slice(src.indexOf('async function fabIssueCommit'),src.indexOf('window.submitFabricIssue=async function'));
    s.ok('fabIssueCommit has no DOM, toast, activity or reload in it',!/document\.|showToast|logActivity|loadData|_fabBusy/.test(fn));
    s.ok('it passes txReads and txWrites through to the engine',/mintDoc:\{[^}]*\},txReads,txWrites\}\)/.test(fn));
    s.ok('and tolerateMissing is still never used on an issue (comments aside)',!/tolerateMissing/.test(fn.replace(/\/\/.*$/gm,'')));
  }
  return s;
};
module.exports.snapshot=snapshot;

/* phSaveCutJob 'complete' refuses a flow:2 PO that is not live (16 Dec 2026). Legacy POs (no flow key) and live flow:2 POs are unchanged.
   Real js/ph-core.js + ph-data.js + js/ph-write.js over tests/ph-data.test.js's in-memory Firestore. The break reverts the guard. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const H=require('./ph-data.test.js').helpers;
const SRC=fs.readFileSync(path.join(__dirname,'..','js/ph-write.js'),'utf8');
const UZ={actor:{u:'uzaib',name:'Uzaib'}};
let tick=0;const nx=()=>H.T0+(++tick)*1000;
const JOB={poId:'PO-001',status:'open',rev:2,plannedCutDate:'2026-10-20',masterId:null,masterName:'',rollsChecklist:null,note:'',createdAt:1,createdBy:'afnan',createdByName:'Afnan',updatedAt:1,updatedBy:'afnan'};
function mk(src,po){
  const fk=H.makeFake({});
  fk.store['pos/PO-001']=JSON.parse(JSON.stringify(po));
  fk.store['po_cut_jobs/PO-001']=JSON.parse(JSON.stringify(JOB));
  const app=harness.loadApp({files:['js/ph-core.js','js/ph-data.js'],globals:Object.assign({},fk.api,{auth:{currentUser:{getIdToken:async()=>{}}},setTimeout:(f,ms)=>setTimeout(f,ms>=20000?20:ms),navigator:{onLine:true}})});
  vm.runInContext(src,app.ctx,{filename:'ph-write.js'});
  return{fk,call:c=>app.run('(async()=>{return await '+c+';})()')};
}
async function checks(src){
  const o={};
  const run=async po=>{const m=mk(src,po);const r=await m.call('phSaveCutJob("PO-001",{status:"complete"},'+JSON.stringify(Object.assign({now:nx()},UZ))+')');return{r,job:m.fk.store['po_cut_jobs/PO-001'],writes:m.fk.log.writes.length};};
  let x=await run({id:'PO-001',flow:2,poStatus:'in_production',currentStage:'cutting'});
  o['flow:2 not live: refused, job unchanged, nothing written']=x.r.ok===false&&x.r.code==='refused'&&/not live/.test(x.r.error)&&x.job.status==='open'&&x.writes===0;
  x=await run({id:'PO-001',flow:2,cutEntry:{rev:1}});
  o['flow:2 with an entry but no committedAt: still refused']=x.r.ok===false&&x.job.status==='open';
  x=await run({id:'PO-001',flow:2,stages:{cutting:{done:true}}});
  o['flow:2 live (stages.cutting.done): complete allowed']=x.r.ok===true&&x.job.status==='complete';
  x=await run({id:'PO-001',flow:2,cutEntry:{committedAt:5}});
  o['flow:2 live (cutEntry.committedAt): complete allowed']=x.r.ok===true;
  x=await run({id:'PO-001',flow:2,cutAt:9});
  o['flow:2 live (cutAt): complete allowed']=x.r.ok===true;
  x=await run({id:'PO-001',poStatus:'in_production',currentStage:'cutting'});
  o['legacy PO (no flow key): complete allowed as before']=x.r.ok===true&&x.job.status==='complete';
  const m=mk(src,{id:'PO-001',flow:2});
  const r2=await m.call('phSaveCutJob("PO-001",{note:"n"},'+JSON.stringify(Object.assign({now:nx()},UZ))+')');
  o['flow:2 not live: a note-only save (no complete) is still allowed']=r2.ok===true;
  return o;
}
module.exports=async function(){
  const s=suite('ph-flow2-complete');
  const base=await checks(SRC);
  Object.keys(base).forEach(k=>s.ok(k,base[k]===true));
  const a=SRC.indexOf("if(pd.flow===2&&"),b=SRC.indexOf("patch.completedAt=now;patch.completedBy=a.u;",a);
  if(a<0||b<0){s.ok('revert target exists',false);return s;}
  const broken=SRC.slice(0,a)+SRC.slice(b);
  let res=null;try{res=await checks(broken);}catch(e){}
  s.ok('revert: guard removed => "flow:2 not live: refused" fails',res===null||res['flow:2 not live: refused, job unchanged, nothing written']!==true);
  return s;
};

/* Test helper (not a suite): a garment dye PO over the shared in-memory Firestore of tests/qc-m0-fs.js, and devices (tests/qc-m0-kit.js) that also load the gate pass files, the QC department and
   js/qc-steps.js. Used by tests/qc-steps.test.js, tests/qc-dye-screen.test.js and tests/rules-emulator-qc-dye.js. */
'use strict';
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,CLOCK,USERS}=require('./qc-m0-kit');
const domkit=require('./ph-dom'),fs=require('fs'),path=require('path');
const CAN=/^function qcdCan\([\s\S]*?(?=^(?:async )?function |^const |^let |^\/)/m.exec(fs.readFileSync(path.join(__dirname,'../js/qc-dept.js'),'utf8'))[0];   // the kit of the QC suites has a stand-in for it
USERS.claude={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',u:'claude',name:'Claude',role:'viewer',email:'claude@groovy.op'};
USERS.ammar={uid:'u7',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'};
let bn=100;
const J=JSON.stringify,DAY=864e5,PO='PO-501';
const GP=['js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/gp-edit.js'],QC=['js/ph-i18n.js','js/qc-shared.js','js/qc-confirms.js','js/qc-dept.js','js/qc-dye.js','js/por-core.js','js/po-registry.js','js/po-track.js','js/stitch-core.js','js/stitch-save.js'];
// 200 cut: S 80, M 80, L 40. Three batches from stitching; the last good piece now.
function dyePo(o){
  const t=CLOCK.t,cut={S:80,M:80,L:40};
  return Object.assign({id:PO,fbKey:PO,flow:2,name:'Washed Hoodie',code:'GWH501',qty:200,sizes:cut,poStatus:'in_production',currentStage:'qc',cutQty:cut,cutBySize:cut,cutAt:new Date(t-5*DAY).toISOString(),cutDate:new Date(t-5*DAY).toISOString().slice(0,10),cutMaster:'Alam',
    cutEntry:{committedAt:t-5*DAY,passId:'GP-900',master:'Alam'},stages:{cutting:{done:true,doneAt:new Date(t-5*DAY).toISOString(),doneBy:'uzaib'}},ts:t-9*DAY,packingReceipts:[],work:{dye:{vendor:'Febknit'}},
    stitch:[{id:'ST-1',what:'out',lot:'sew',sizes:{S:80,M:20},at:t-2*DAY,by:'raees',byName:'Raees',day:'2026-12-15'},{id:'ST-2',what:'out',lot:'sew',sizes:{M:58,L:40},bad:{M:2},at:t-DAY,by:'raees',byName:'Raees',day:'2026-12-16'}]},o||{});
}
function world(o){
  const S=makeStore();S.put('counters/main',{pos:600,gatepasses:950,returns:70,bundles:900});
  S.put('gatepass_parties/febknit',{name:'Febknit',defaultDays:10,active:true});S.put('pos/'+PO,dyePo(o));return S;
}
/* QC flow v1 (js/qc-flow.js, js/qc-v1-write.js) is loaded for everybody with its switch off. o.v1 turns it on, for that device. Its PIN belongs to the two shared QC logins, which are in no list of ours
   until they exist: they are put in here, as tests/qc-v1-writers.test.js does. The stamp is made up: nothing in the browser can check its signature. */
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]],
  'js/qc-dept.js':[['shahmeer:QCD_FULL,','shahmeer:QCD_FULL,qcteam:QCD_FULL,packing:QCD_FULL,']]};
const WHO={qcteam:['EMP-PLACEHOLDER-haris','Haris','qc_checker'],packing:['EMP-PLACEHOLDER-faizan','Faizan','packing']};
function stamp(u,o){const w=WHO[u],t=CLOCK.t;return{employeeId:w[0],stamp:Buffer.from(J(Object.assign({employeeId:w[0],name:w[1],role:w[2],station:u,iat:t,exp:t+864e5},o||{}))).toString('base64url')+'.sig'};}
const words=m=>Object.fromEntries(Object.entries(m).map(([k,v])=>[k,v==='other'?{type:'other',text:'Not named'}:v]));   // 'other' needs the words of the person who sorts
async function person(S,u,o){
  o=o||{};const mut=Object.assign({},o.v1?ON:{});Object.entries(o.mut||{}).forEach(([f,l])=>{mut[f]=(mut[f]||[]).concat(l);});
  const d=makeDevice(S,u,u,{page:'qc-dept',extraFiles:GP.concat(QC,o.files||[],['js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js']),mut}),c=d.app.ctx;
  const doc0=c.doc;let n=0;c.doc=(a,...s)=>s.length||!a||!a.isCol?doc0(a,...s):doc0({},a.path,'auto-'+u+'-'+(++n));   // a new document with a name of its own
  d.app.run(CAN);
  d.app.run('var allPasses=[],allReturns=[],allGPEditRequests=[],allFabricIn=[],allFabricInventory=[],allFabricMovements=[],gpActiveTab="outward",gpPage=1,gpRowIdx=0;_posLoadFailed=[];gplAfterIssue=p=>{if(!allPasses.some(x=>x.id===p.id))allPasses.unshift(p);};gplReload=async()=>{await __seen();return{ok:true};};gppLoad=async()=>{_gpp.parties=[{id:"febknit",name:"Febknit",defaultDays:10}];return true;};');
  c.__seen=async()=>{c.__gp=S.colKeys('gatepasses').map(k=>S.get(k));c.__rt=S.colKeys('returns').map(k=>S.get(k));d.app.run('allPasses.length=0;__gp.forEach(x=>allPasses.push(x));allReturns.length=0;__rt.forEach(x=>allReturns.push(x));');};
  const go=e=>d.app.run('(async()=>('+e+'))()');
  Object.assign(d,{go,id:()=>d.app.run('qcsNewId()'),save:e=>go('qcsSave('+J(PO)+','+J(Object.assign({id:d.id()},e))+')'),
    back:(e,x)=>go('qcsSaveBack('+J(PO)+','+J(Object.assign({id:d.id(),what:'dyeback'},e))+','+J(x||{})+')'),
    lot:(sizes,ids,o2)=>go('phQcAddLot('+J(PO)+','+J(o.v1?{sizes,bundles:Object.keys(sizes).map((k,i)=>({id:String(++bn),size:k,qty:sizes[k]}))}:{sizes})+','+J(Object.assign({expectedRev:(S.get('po_qc_recon/'+PO)||{}).rev||0},ids?{batch:{id:d.id(),stitchIds:ids}}:{},o2||{}))+')'),
    makePass:async q=>{await d.sync();return go('vgpMake('+J(PO)+',vgpJobs(allPOs.find(p=>p.id==='+J(PO)+')).find(j=>j.kind==="dye"),'+J(q)+')');},
    sync:async()=>{await d.refresh();await c.__seen();},dye:()=>d.app.run('JSON.parse(JSON.stringify(qcsDye(allPOs.find(p=>p.id==='+J(PO)+'),allPasses,Date.now())))')});
  if(o.v1&&WHO[u]){
    d.pin=()=>stamp(u);d.hold=()=>d.app.run('_qcsHeld='+J({u,name:WHO[u][1],pin:stamp(u),until:CLOCK.t+864e5}));d.hold();
    const dispose=d.dispose,lot=d.lot,transfer=d.transfer;d.transfer=(po,z,q)=>transfer(po,z,Object.assign({pin:d.pin()},q||{}));
    d.dispose=(po,z,b,q)=>dispose(po,z,b,Object.assign({pin:d.pin(),fault:words(JSON.parse(d.app.run('JSON.stringify(qcbSortTypes('+J(po)+','+J(z)+'))')))},q||{}));   // the fault types our sort screen sends
    d.lot=(z,ids,q)=>lot(z,ids,Object.assign({pin:d.pin()},q||{}));
  }
  await d.sync();return d;
}
module.exports={world,person,stamp,ON,dyePo,PO,DAY,CLOCK,domkit,J};

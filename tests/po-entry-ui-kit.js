/* Test helper (not a suite): boots the PO data-entry screen (js/po-entry.js) over tests/ph-dom.js and an in-memory Firestore, as one
   person on one kind of device, and returns the mounted tree. Shared by tests/po-entry-ui.test.js and the smoke-layout fragments. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {loadApp,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');
const {makeFs,clone}=require('./po-entry-fs');
const domkit=require('./ph-dom');

const NOW=Date.UTC(2026,11,14,9,0,0);
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const USERS={
  kashif:{uid:'u9',u:'uzaib',name:'Kashif',role:'viewer',email:'uzaib@groovy.op',stages:null},
  mustafa:{uid:'u1',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op',stages:null},
  waqas:{uid:'u12',u:'waqas',name:'Waqas',role:'worker',email:'waqas@groovy.op',stages:['stitching']},
  faizan:{uid:'u7',u:'faizan',name:'Faizan',role:'viewer',email:'faizan@groovy.op',stages:null},
  arfat:{uid:'u3',u:'arfat',name:'Arfat',role:'manager',email:'arfat@groovy.op',stages:null}
};
const DESKTOP='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const PHONE='Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const K1='jersey__220gsm__black',K2='twill__300gsm__navy';
const roll=(c,w,x)=>Object.assign({rollCode:c,weight:w,gsm:220,unit:'kg',status:'in_stock',sourceFabId:'FAB-001'},x||{});
const ST=['cutting','bundling','stitching','printing','washing','qc'];
function po2(o){
  const stages={};ST.forEach(k=>stages[k]={done:false,doneAt:null,doneBy:null,dueDate:'',notes:''});
  return Object.assign({id:'PO-120',name:'Black Hoodie',code:'GHD012',pattern:'PTN-0118 Hoodie block',fabric:'Fleece 320gsm Black',qty:100,ratio:'1:1',sizes:{S:50,M:50},poStatus:'reserved',currentStage:null,stages:stages,flow:2,createdBy:'Afnan',ts:NOW-86400000},o||{});
}
const GOOD={sizes:{S:'50',M:'50'},split:{S:[25,25],M:[30,20]},master:'Alam',rolls:[{rollCode:'A1',invKey:K1,weight:20,useWeight:20,unit:'kg'},{rollCode:'A2',invKey:K1,weight:30,useWeight:25.5,unit:'kg'},{rollCode:'B1',invKey:K2,weight:40,useWeight:40,unit:'kg'}]};

/** o: {who:'kashif'|'mustafa'|..., ua, width, po (document overrides, or null), entry (input to pre-save through the REAL writer), marks, live:true (make it live first)} */
async function boot(o){
  o=o||{};
  const f=makeFs(),store=o.store||{};
  const files=['js/ph-core.js','js/po-flow.js','js/ph-data.js','js/ph-write.js','js/gatepass.js','js/gp-edit.js','js/vendor-pass.js','js/scan-box.js','js/fabric.js','js/pos.js','js/po-print.js','js/ph-i18n.js','js/ph-ui.js','js/ph-mod-marks.js','js/po-work-core.js','js/po-new.js','js/po-entry.js','js/po-sheet.js'].concat(o.extra||[]);
  const who=USERS[o.who||'kashif'];
  const a=loadApp({files:files,session:who,currentPage:'dashboard',globals:Object.assign({},f.api,{Date:FixedDate,
    _gpEsc:s=>String(s==null?'':s),allPasses:[],allFabricInventory:[],allFabricMovements:[],allReturns:[],allGPEditRequests:[],allFabricIn:[],allPOs:[],
    viewingPO:null,_fabInvDrillKey:null,_fabInvFilter:'all',_fabInvCatFilter:'',_fabInvSearchQ:'',loadData:async()=>{},
    localStorage:{getItem:k=>k in store?store[k]:null,setItem(k,v){store[k]=String(v);},removeItem(k){delete store[k];}},history:{replaceState(){},pushState(){},back(){}},
    navigator:{onLine:true,userAgent:o.ua||DESKTOP},
    console:{log(){},error(){},warn(){},info(){}},logActivity:async()=>{},embOnFabricIssued:async()=>{},embOnCuttingDone:async()=>{},confirm:()=>true})});
  a.ctx.window.innerWidth=o.width||1400;
  installMint(a);
  a.run("window.printDocument=async()=>({svg:''});if(typeof _bscBars==='undefined')_bscBars=()=>null;if(typeof _plibDoc==='undefined')_plibDoc=async()=>null;");   // the drawing of the sheet has its own suites
  const sh=fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8');
  a.run(/const STAGES=\[[\s\S]*?\n\];/.exec(sh)[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
  a.run(/const USER_DEFS=\[[\s\S]*?\n\];/.exec(fs.readFileSync(path.join(ROOT,'js/auth.js'),'utf8'))[0]);
  const dom=domkit.install(a.ctx);
  try{a.run("phI18nSetLang('en')");}catch(e){}
  const seedInv=(rolls,key,b)=>{const d=Object.assign({key:key,rolls:clone(rolls),totalWeight:0,lastMovementAt:1},b);f.put('fabric_inventory/'+key,d);a.ctx.allFabricInventory.push(Object.assign(clone(d),{_id:key}));};
  seedInv([roll('A1',20),roll('A2',30),roll('A3',10)],K1,{fabType:'Jersey',gsm:220,color:'Black',unit:'kg'});
  seedInv([roll('B1',40),roll('B2',12)],K2,{fabType:'Twill',gsm:300,color:'Navy',unit:'kg'});
  const poDoc=o.po===undefined?po2():o.po;
  f.put('counters/main',{pos:120,gatepasses:300,bundles:40});
  const pushPo=()=>{a.ctx.allPOs.length=0;if(poDoc){const cur=clone(f.store.get('pos/'+poDoc.id));a.ctx.allPOs.push(Object.assign(cur,{fbKey:poDoc.id}));}};
  if(poDoc){f.put('pos/'+poDoc.id,poDoc);pushPo();}
  if(o.marks)f.put('po_marks/PO-120',o.marks);
  if(o.entry){
    // the real writer, as Kashif, then back to the person under test
    const k=a.ctx.session;a.ctx.session=USERS.kashif;
    a.ctx.__in=o.entry;const r=await a.run("poeSaveEntry('PO-120',{input:__in,expectedRev:0})");
    if(!r.ok)throw new Error('kit: pre-save failed '+JSON.stringify(r));
    if(o.live){const l=await a.run("poeMakeLive('PO-120',{expectedRev:1})");if(!l.ok)throw new Error('kit: make-live failed '+JSON.stringify(l));}
    a.ctx.session=k;pushPo();
  }
  return{a:a,f:f,dom:dom,store:store,open:view=>a.run("poeOpen('PO-120',"+JSON.stringify({view:view||'entry'})+")"),host:()=>dom.find('main-content'),pushPo:pushPo};
}
function inputs(dom,root){return dom.all(root,n=>n.tagName==='INPUT'||n.tagName==='SELECT');}
module.exports={boot,po2,GOOD,K1,K2,USERS,DESKTOP,PHONE,NOW,inputs};

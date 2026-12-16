/* ─────────────────────────────────────────────────────────────────────
   tests/po-fabric-refuse.test.js — PO flow redesign, Phase 2: the Fabric Issue tab refuses a flow:2 PO.

   A flow:2 PO's fabric is typed on the PO document itself and its ONE gate pass is made when the PO goes live (fabIssueCommit, called
   from the data-entry screen of a later phase). So the Fabric Issue tab must never issue to one: "This PO is entered on the PO document,
   not here." The refusal is the first thing submitFabricIssue does after the empty-PO check (no commit, no counter spent, no roll taken, fabIssueCommit never called), for
   every spelling of the PO number ('PO-7', '7', 'po-0007'), and the PO picker does not offer flow:2 POs. A legacy PO is untouched:
   it issues as before, and a PO whose number merely starts like a flow:2 one is not caught.
   Each "break" mutates the source and requires the named check to FAIL. Logic only; not Firestore, not a screen. */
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
  const a=loadApp({files:['js/ph-core.js','js/gatepass.js','js/gp-edit.js',fabricFile||'js/fabric.js'],session:OWNER,globals:Object.assign({},f.api,{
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

const MSG='This PO is entered on the PO document, not here.';
const POS=[
  {id:'PO-7',fbKey:'PO-7',flow:2,poStatus:'reserved',name:'Draft Tee',code:'GST100'},
  {id:'PO-8',fbKey:'PO-8',flow:2,poStatus:'in_production',currentStage:'cutting',name:'Prog Tee',code:'GST101'},
  {id:'PO-009',fbKey:'PO-009',flow:2,poStatus:'in_production',currentStage:'bundling',name:'Live Tee',code:'GST102',cutAt:'2026-12-14T00:00:00Z'},
  {id:'PO-6',fbKey:'PO-6',poStatus:'in_production',currentStage:'cutting',name:'Legacy Tee',code:'GST099'},
  {id:'PO-77',fbKey:'PO-77',poStatus:'reserved',name:'Legacy 77',code:'GST098'}
];
function bootR(fabricFile){
  const d=boot(fabricFile);
  d.a.run('allPOs='+JSON.stringify(POS)+';');
  d.reads=0;
  const orig=d.f.api.getDocs;
  return d;
}
async function attempt(src,po){
  const d=bootR(src);
  pick(d,SCEN.single);
  d.a.el('fab-iss-po').value=po;
  d.a.run('globalThis.__commitCalls=0;(function(){const o=fabIssueCommit;fabIssueCommit=async function(){__commitCalls++;return o.apply(this,arguments);};})();');
  const before=JSON.stringify([...d.f.store.keys()].sort().map(k=>[k,d.f.store.get(k)]));
  await d.a.run('window.submitFabricIssue()');
  const after=JSON.stringify([...d.f.store.keys()].sort().map(k=>[k,d.f.store.get(k)]));
  return{commits:d.f.commits.length,changed:before!==after,toasts:d.a.state.toasts.map(t=>String(t.msg!==undefined?t.msg:(Array.isArray(t)?t[0]:t))),called:d.a.run('__commitCalls'),d};
}
async function checks(srcFile){
  const o={};
  for(const po of ['PO-7','7','po-0007','PO-8','PO-009','9']){
    const r=await attempt(srcFile,po);
    o['flow:2 "'+po+'": refused with the message, NO commit, NO write (store byte-identical), fabIssueCommit never called']=r.commits===0&&!r.changed&&r.called===0&&r.toasts.some(m=>m===MSG);
  }
  const lg=await attempt(srcFile,'PO-6');
  o['legacy PO-6: issues as before (one commit, a gate pass written, fabIssueCommit called once)']=lg.commits===1&&lg.changed&&lg.called===1&&lg.toasts.every(m=>m!==MSG);
  const l77=await attempt(srcFile,'PO-77');
  o['a legacy PO whose number starts like a flow:2 one (PO-77 vs PO-7) is NOT refused']=l77.commits===1&&l77.toasts.every(m=>m!==MSG);
  const unk=await attempt(srcFile,'PO-555');
  o['an unknown PO number is not refused by this rule (the old path decides)']=unk.toasts.every(m=>m!==MSG);
  /* the picker and the field */
  const d=bootR(srcFile);
  const html=d.a.run('renderFabricIssueTab()');
  o['picker: the datalist offers the legacy POs and NOT a flow:2 PO (draft, in progress or live)']=/value="PO-6"/.test(html)&&/value="PO-77"/.test(html)&&!/value="PO-7"/.test(html)&&!/value="PO-8"/.test(html)&&!/value="PO-009"/.test(html);
  d.a.el('fab-iss-po').value='PO-7';d.a.el('fab-iss-article').value='';d.a.el('fab-iss-code').value='';
  d.a.state.toasts.length=0;
  d.a.run('window.fabIssuePoChange()');
  o['typing a flow:2 PO number says so at once and does not prefill the article']=d.a.state.toasts.length===1&&d.a.el('fab-iss-article').value===''&&d.a.el('fab-iss-code').value==='';
  d.a.el('fab-iss-po').value='PO-6';d.a.state.toasts.length=0;
  d.a.run('window.fabIssuePoChange()');
  o['typing a legacy PO number still prefills the article and code']=d.a.el('fab-iss-article').value==='Legacy Tee'&&d.a.el('fab-iss-code').value==='GST099'&&d.a.state.toasts.length===0;
  return o;
}
const BREAKS=[
  // Phase 6 added a second, server-side guard on the next line (js/fabric.js _fabPoIsFlow2Fresh); the break removes BOTH, or the second would cover the first.
  ['flow:2 "PO-7": refused with the message, NO commit, NO write (store byte-identical), fabIssueCommit never called',"if(_fabPoIsFlow2(po)){showToast(_FAB_FLOW2_MSG,true);return;}   // flow:2: refused before any read or write; fabIssueCommit never runs from here\n  {const fr=await _fabPoIsFlow2Fresh(po);if(fr!==false){","if(false){showToast(_FAB_FLOW2_MSG,true);return;}\n  {const fr=false;if(fr!==false){"],
  ['flow:2 "7": refused with the message, NO commit, NO write (store byte-identical), fabIssueCommit never called',"(String(p.id)===t||(k!==null&&phPoKey(p.id)===k))","(String(p.id)===t)"],
  ['picker: the datalist offers the legacy POs and NOT a flow:2 PO (draft, in progress or live)',"p.poStatus!=='cancelled'&&p.flow!==2);","p.poStatus!=='cancelled');"],
  ['typing a flow:2 PO number says so at once and does not prefill the article',"if(_fabPoIsFlow2(po)){showToast(_FAB_FLOW2_MSG,true);return;}\n  const p=","const p="],
  ['a legacy PO whose number starts like a flow:2 one (PO-77 vs PO-7) is NOT refused',"p&&p.flow===2&&(String","p&&(String"]
];
module.exports=async function(){
  const s=suite('po-fabric-refuse');
  s.section('a flow:2 PO is refused on the Fabric Issue tab before any commit or write; legacy untouched');
  const r=await checks(null);
  Object.keys(r).forEach(k=>s.ok(k,r[k]===true));
  s.section('deliberate breaks: each guard, undone once, fails by name');
  const text=fs.readFileSync(path.join(ROOT,'js/fabric.js'),'utf8');
  const fabricAt=i=>'js/fabric.js';
  for(const b of BREAKS){
    const from=b[1].replace(/\\n/g,'\n');
    if(text.indexOf(from)<0){s.ok('break "'+b[0].slice(0,70)+'" landed',false,'source text not found');continue;}
    const tmp=path.join(ROOT,'js/.fab-break-tmp.js');
    fs.writeFileSync(tmp,text.split(from).join(b[2]));
    let rr;try{rr=await checks('js/.fab-break-tmp.js');}catch(e){rr={};rr[b[0]]=false;}finally{try{fs.unlinkSync(tmp);}catch(e){}}
    s.ok('break "'+b[0].slice(0,90)+'" fails its check',rr[b[0]]!==true);
  }
  return s;
};

/* tests/qc-m0-kit.js (test helper, not a suite; adapted from the QC simulation's devices.js) - a simulated DEVICE: one vm context holding the REAL app files (read from the repo worktree, never copied),
   one signed-in person, its OWN page copy (allPOs, bstock lists, the reconciliation revision its screen shows) over the SHARED store.
   Everything a device does goes through the app's real handlers/writers:
     receive  -> phQcAddLot          void lot -> phQcVoidLot      close -> phQcClose      reopen -> phQcReopen   (js/ph-qc-write.js)
     dispose  -> window.qcRecord     rework   -> window.qcResolveRework                                          (js/production.js)
     transfer -> window.bookTransfer box      -> window.bstockAssign   carton out -> window.bstockTransferCarton (js/production.js)
     legacy receive -> window.packRecord
   loadData is replaced by a stub that re-reads `pos` from the shared store (the real one reads seven collections; only the PO list
   matters here). `refresh()` = the person reloads the page. A device that does NOT refresh acts on a STALE copy, exactly like a
   tab left open. */
'use strict';
const path=require('path'),vm=require('vm'),fs=require('fs');
const REPO=path.join(__dirname,'..');
const harness=require('./harness');
const {installMint}=require('./mint-helper');
const {deviceApi,clone}=require('./qc-m0-fs');
const J=JSON.stringify;
const USERS={
  afnan:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
  mustafa:{uid:'u2',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'},
  faizan:{uid:'u4',u:'faizan',name:'Faizan',role:'packing',email:'faizan@groovy.op'},
  haris:{uid:'u5',u:'haris',name:'Haris',role:'worker',stages:['qc'],email:'haris@groovy.op'},
  shahmeer:{uid:'u6',u:'shahmeer',name:'Shahmeer',role:'worker',stages:['qc'],email:'shahmeer@groovy.op'},
  arfat:{uid:'u3',u:'arfat',name:'Arfat',role:'manager',email:'arfat@groovy.op'},
  qcteam:{uid:'u7',u:'qcteam',name:'QC Team',role:'worker',stages:['qc'],email:'qcteam@groovy.op'},          // the two shared department logins (QC flow v1; only used with the switch mutation)
  packing:{uid:'u8',u:'packing',name:'Packing Team',role:'packing',email:'packing@groovy.op'},
  umair:{uid:'u9',u:'umair',name:'Umair',role:'fulfillment',email:'umair@groovy.op'}   // Fulfilment: counts received STNs (js/qc-recv-write.js)
};
const FILES=['js/pos.js','js/production.js','js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js','js/qc-write.js','js/vendor-pass.js'];
/* one clock for the whole simulated factory: Date.now() moves 1 s per call unless frozen (the same-millisecond scenarios) */
const CLOCK={t:Date.UTC(2026,11,17,4,0,0),frozen:false};
class SimDate extends Date{constructor(...a){if(a.length===0)super(CLOCK.t);else super(...a);}static now(){if(!CLOCK.frozen)CLOCK.t+=1000;return CLOCK.t;}}

function makeDevice(S,user,label,opts){
  opts=opts||{};
  const d=opts.realApi?{api:opts.realApi,st:{name:label||user,reads:0,readLog:{}}}:deviceApi(S,label||user);   // opts.realApi: the real Firestore SDK against the emulator (tests/rules-emulator-qc-v1-stress.js); default: the fake
  const nav={onLine:true};
  const app=harness.loadApp({files:[],session:USERS[user],currentPage:opts.page||'qc-disposition',globals:Object.assign({},d.api,{
    Date:SimDate,navigator:nav,confirm:opts.confirm||(()=>false),_gpEsc:s=>String(s==null?'':s),allPOs:[],
    console:{log(){},warn(){},error(){},info(){}},isPacking:()=>USERS[user].role==='packing',
    auth:{currentUser:{getIdToken:async()=>{}}}
  })});
  FILES.concat(opts.extraFiles||[]).filter(f=>(opts.skip||[]).indexOf(f)<0).forEach(f=>{let src=(opts.srcOf&&opts.srcOf(f))||fs.readFileSync(path.join(REPO,f),'utf8');
    ((opts.mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('mutation target missing in '+f+': '+x);src=src.split(x).join(y);});
    vm.runInContext(src,app.ctx,{filename:f});});
  installMint(app);
  // production.js asks qcdCan('disposition-record') for who may write Packing / B-Stock (24 Dec 2026). The kit does not load js/qc-dept.js (suites that need the
  // department load it themselves, which replaces this stand-in: a function declaration); this one answers like QCD_USERS for the five department people.
  app.run("function qcdCan(a,u){const w=String(u||(typeof session!=='undefined'&&session&&session.u)||'').toLowerCase();return a==='disposition-record'&&['afnan','ammar','mustafa','faizan','haris','shahmeer','qcteam','packing'].indexOf(w)>-1;}");
  // the classic carton-out asks through poAsk (an inline dialog); the kit answers 'yes' unless a test passes opts.ask
  app.ctx.__ask=opts.ask||(async()=>({ok:true}));
  app.run('poAsk=function(){return __ask.apply(null,arguments);};');
  const st=app.state;
  app.run('logActivity=async function(a,d){__act.push({a:a,d:d,by:session.u});};globalThis.__act=[];');
  const dev={S,user,name:USERS[user].name,label:label||user,app,api:d.api,fsst:d.st,nav,view:{rev:{}},acks:[],
    async refresh(){   // the person reloads / the app's own loadData after a save
      const keys=S.colKeys('pos');d.st.reads+=keys.length;
      app.ctx.__pos=keys.map(k=>Object.assign(clone(S.docs.get(k)),{fbKey:k.split('/').pop()}));
      app.run('allPOs=__pos;');
      S.colKeys('po_qc_recon').forEach(k=>{dev.view.rev[k.split('/').pop()]=(S.docs.get(k)||{}).rev||0;});
      try{await app.run('loadBstockData()');}catch(e){}
    },
    offline(on){d.st.offline=!!on;nav.onLine=!on;if(!on)d.st.goOnline();},
    toast(){return st.toasts[st.toasts.length-1]||'';},
    el(id,v){app.el(id).value=String(v);},
    async _classic(kind,expr,detail){
      const n0=st.toasts.length;
      let err=null;
      let hung=false;
      /* "NO ANSWER" = a write was parked by the offline fake (st.parked rises: it returns a promise that never settles, like the real SDK's
         queued write). That is detected from the fake's own signal, not from a wall-clock timeout: a 60 ms timer fired on a loaded machine while
         a healthy save was still working through its event-loop ticks (60 concurrent saves in the stress scenario), losing acknowledged saves.
         The long timer is only a safety net for a save that never settles for any other reason. */
      const parked0=d.st.parked||0;let over=false,safety=null;
      try{await Promise.race([app.run(expr),new Promise(r=>{
        const poll=()=>{if(over)return;if((d.st.parked||0)>parked0){hung=true;r();}else setImmediate(poll);};poll();
        safety=setTimeout(()=>{hung=true;r();},30000);
      })]);}catch(e){err=e;}
      over=true;clearTimeout(safety);
      const t=st.toasts.slice(n0).join(' | ');
      const already=!err&&!hung&&/^Already saved|Already saved:/.test(t);
      const ok=!err&&!hung&&(/✓/.test(t)||already);
      const r={ok,already,kind,by:dev.user,byName:USERS[dev.user].name,dev:dev.label,msg:err?('THREW '+err.message):hung?('NO ANSWER (the write is queued on the device; the button stays on "Saving…")'+(t?' | '+t:'')):(t||'(no message)'),hung,detail};
      if(ok&&!already)dev.acks.push(r);
      return r;
    },
    /* ---- flow:2 receiving (js/ph-qc-write.js) ---- */
    async receive(poId,sizes,o){
      o=o||{};
      const rev=o.rev!==undefined?o.rev:(dev.view.rev[poId]||0);
      const r=await app.run('phQcAddLot('+J(poId)+','+J({sizes,bundles:o.bundles,note:o.note})+','+J(Object.assign({expectedRev:rev},o.pin?{pin:o.pin}:{},o.checks?{checks:o.checks}:{},o.now?{now:o.now}:{},o.rand?{rand:o.rand}:{},o.override?{override:true}:{}))+')');
      const out={ok:!!r.ok,kind:'receive',by:dev.user,dev:dev.label,msg:r.ok?('lot #'+r.seq+' '+r.total+' pcs'):(r.code+': '+r.error),detail:{poId,sizes,lotId:r.lotId},code:r.code};
      if(r.ok){dev.acks.push(out);dev.view.rev[poId]=r.rev;}
      return out;
    },
    async voidLot(lotId,reason,o){
      const r=await app.run('phQcVoidLot('+J(lotId)+','+J(reason||'counted twice')+','+J(o||{})+')');
      const poId=lotId.replace(/-[0-9]{13}-[A-Za-z0-9]{4}$/,'');
      const out={ok:!!r.ok,kind:'voidLot',by:dev.user,dev:dev.label,msg:r.ok?'voided':(r.code+': '+r.error),detail:{poId,lotId},code:r.code};
      if(r.ok){dev.acks.push(out);dev.view.rev[poId]=r.rev;}
      return out;
    },
    async close(poId,o){
      o=Object.assign({expectedRev:dev.view.rev[poId]||0},o||{});
      const r=await app.run('phQcClose('+J(poId)+','+J(o)+')');
      const out={ok:!!r.ok,kind:'close',by:dev.user,dev:dev.label,msg:r.ok?'closed':(r.code+': '+r.error),detail:{poId},code:r.code};
      if(r.ok){dev.acks.push(out);dev.view.rev[poId]=r.rev;}
      return out;
    },
    async reopen(poId,reason){
      const r=await app.run('phQcReopen('+J(poId)+','+J({expectedRev:dev.view.rev[poId]||0,reason:reason||'more pieces arrived'})+')');
      const out={ok:!!r.ok,kind:'reopen',by:dev.user,dev:dev.label,msg:r.ok?'reopened':(r.code+': '+r.error),detail:{poId},code:r.code};
      if(r.ok){dev.acks.push(out);dev.view.rev[poId]=r.rev;}
      return out;
    },
    /* ---- classic chain (js/production.js) ---- */
    async dispose(fbKey,size,buckets,o){
      app.run('_qcSel='+J(fbKey)+';_qcSize='+J(size)+';');
      ['passed','rafu','washing','alteration','bstock'].forEach(k=>dev.el('qc-in-'+k,buckets[k]||''));
      const r=await dev._classic('dispose','window.qcRecord('+J(fbKey)+(o&&(o.pin||o.fault)?','+J(Object.assign({},o.pin?{pin:o.pin}:{},o.fault?{fault:o.fault}:{})):'')+')',{poId:fbKey,size,buckets});
      return r;
    },
    async rework(fbKey,size,qty,dest){
      app.run('_qcSel='+J(fbKey)+';_qcRwSize='+J(size)+';');dev.el('qc-rw-qty',qty);
      return dev._classic('rework','window.qcResolveRework('+J(fbKey)+','+J(dest)+')',{poId:fbKey,size,qty,dest});
    },
    async reworkFrom(fbKey,size,from,parts,o){   // QC R0: resolve rework FROM one bucket, fixed and failed in ONE entry
      o=o||{};app.run('_qcSel='+J(fbKey)+';');
      return dev._classic('reworkFrom','window.qcResolveRework('+J(fbKey)+',null,'+J({size,from,fixed:parts.fixed||0,failed:parts.failed||0,opId:o.opId})+')',{poId:fbKey,size,from,parts});
    },
    async transfer(fbKey,sizes,o){
      ['XS','S','M','L','XL','2XL'].forEach(k=>dev.el('bc-in-'+k,sizes[k]||''));
      return dev._classic('transfer','window.bookTransfer('+J(fbKey)+(o&&o.pin?','+J({pin:o.pin}):'')+')',{poId:fbKey,sizes});
    },
    async box(fbKey,size,qty,carton,o){
      dev.el('bs-qty-'+fbKey+'-'+size,qty);dev.el('bs-carton-'+fbKey+'-'+size,carton||'__new__');
      return dev._classic('box','window.bstockAssign('+J(fbKey)+','+J(size)+(o&&o.pin?','+J({pin:o.pin}):'')+')',{poId:fbKey,size,qty,carton:carton||'__new__'});
    },
    async cartonOut(cartonId,o){return dev._classic('cartonOut','window.bstockTransferCarton('+J(cartonId)+(o&&o.pin?','+J({pin:o.pin}):'')+')',{cartonId});},   // o.pin: the PIN stamp (switch on)
    async legacyReceive(fbKey,sizes,o){
      ['XS','S','M','L','XL','2XL'].forEach(k=>dev.el('pack-in-'+k,sizes[k]||''));
      return dev._classic('legacyReceive','window.packRecord('+J(fbKey)+(o&&o.pin?','+J({pin:o.pin}):'')+')',{poId:fbKey,sizes});
    }
  };
  if(opts.refreshFn)dev.refresh=()=>opts.refreshFn(dev);   // a real-SDK device re-reads through its own connection
  // the app's own loadData after each save = this device re-reads (as the real page does)
  app.ctx.__reload=()=>dev.refresh();
  app.run('loadData=async function(){await __reload();};');
  return dev;
}
/* ---- dummy data ---- */
const iso=ms=>new Date(ms).toISOString();
function mkPO(id,cut,o){
  o=o||{};const total=Object.values(cut).reduce((a,b)=>a+b,0);const t0=CLOCK.t-2*86400000;
  const base={id,name:o.name||('Article '+id),code:o.code||('G'+id.slice(-3)),qty:total,sizes:clone(cut),poStatus:'in_production',currentStage:'qc',
    cutQty:clone(cut),cutBySize:clone(cut),cutAt:iso(t0),cutDate:iso(t0).slice(0,10),stages:{cutting:{done:true,doneAt:iso(t0),doneBy:'uzaib'}},ts:t0-5*86400000,packingReceipts:[]};
  if(o.master!==null)base.cutMaster=o.master||'Alam';
  if(!o.legacy){base.flow=2;base.cutEntry={committedAt:t0,passId:'GP-9'+id.slice(-2),master:base.cutMaster||''};}
  return base;
}
function seed(S){
  S.put('counters/main',{pos:400,bundles:900,stock_transfer:20,bstock_carton:5});
  const POS=[
    mkPO('PO-401',{XS:5,S:8,M:9,L:5,XL:3},{name:'Ink Crew Tee (30 pc)',code:'GST401'}),                 // 30 pcs: under 40, exact match
    mkPO('PO-402',{XS:20,S:40,M:60,L:50,XL:20,'2XL':10},{name:'Black Copper Hoodie (200 pc)',code:'GBH402',master:'Hassan'}),
    mkPO('PO-403',{S:20,M:30,L:20},{name:'Desert Cargo Pant',code:'GCP403',master:null}),              // no cutting master recorded
    mkPO('PO-404',{S:40,M:40,L:40},{name:'Sand Linen Shirt',code:'GLS404'}),
    mkPO('PO-300',{S:30,M:40,L:30},{name:'Legacy Hoodie',code:'GLH300',legacy:true})                   // a LEGACY PO (no flow key)
  ];
  let bn=500;
  POS.forEach(p=>{S.put('pos/'+p.id,p);
    Object.keys(p.cutQty).forEach(sz=>{let left=p.cutQty[sz];while(left>0){const u=Math.min(20,left);bn++;S.put('bundles/B'+bn,{bundleId:'B'+bn,bundleNumber:bn,poId:p.id,size:sz,units:u,stage:'qc',qcStatus:null});left-=u;}});});
  return POS.map(p=>p.id);
}
/* Review 2, finding 2: with the switch on, a PO that HAS bundle tickets refuses a bundle number that is on none of them. Suites that count made-up bundle numbers (B1, BS, 501...) drop the
   seeded tickets of the POs they use (a PO with no tickets keeps accepting typed numbers); the suites that test the tickets keep them. poIds omitted = every PO. */
function dropTickets(S,poIds){S.colKeys('bundles').filter(k=>!poIds||poIds.indexOf(S.get(k).poId)>-1).forEach(k=>S.docs.delete(k));}
module.exports={makeDevice,seed,mkPO,USERS,CLOCK,REPO,dropTickets};

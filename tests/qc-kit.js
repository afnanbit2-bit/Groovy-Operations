/* The shared fixtures of the QC suites (26 Dec 2026): the harness the Afloat POs page's suites (tests/ph-mod-afloat*.test.js, removed with the page) exported as
   `kit`, kept for the code that outlived it (js/qc-shared.js, js/qc-confirms.js) and for tests/smoke-layout.js. Two scenarios, two in-memory Firestores:
     K  the 120-piece 20/40/40/20 PO at every state (fixture(), PO-101 .. PO-117), a read-recording store, a fixed clock: K.load(...) boots ph-core / ph-data /
        ph-write / ph-i18n / ph-ui and js/qc-shared.js + js/qc-confirms.js into a vm context over tests/ph-dom.js
     W  the same example with transaction semantics (all-or-nothing, dotted update paths) and a clock the test moves: W.mk(user, opts)
   Nothing here is a test; tests/qc-shared.test.js drives it. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/qc-shared.js')+'\n'+read('js/qc-confirms.js');
const UI=read('js/ph-ui.js');
const J=JSON.stringify;
const K=(function(){
const NOW=Date.UTC(2026,9,15,7,0,0);          // 15 Oct 2026, 12:00 PKT
const DAY=86400000;
class FixedDate extends Date{
  constructor(...a){if(a.length===0)super(NOW);else super(...a);}
  static now(){return NOW;}
}
const USERS={
  afnan:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
  ammar:{uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'},
  mustafa:{uid:'u-mustafa',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'},
  uzaib:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer',email:'uzaib@groovy.op'},
  faizan:{uid:'u-faizan',u:'faizan',name:'Faizan',role:'packing',email:'faizan@groovy.op'},
  arfat:{uid:'u-arfat',u:'arfat',name:'Arfat',role:'manager',email:'arfat@groovy.op'},
  raees:{uid:'u-raees',u:'raees',name:'Raees',role:'store',email:'raees@groovy.op'}
};
const HOSTILE='<img src=x onerror=alert(1)>';
const STAGES=['cutting','bundling','stitching','printing','washing','qc'];
const CUT={S:20,M:40,L:40,XL:20};          // the owner's example: 120 pieces
const CLD='https://res.cloudinary.com/groovy/image/upload/v1/po/';
function po(id,o){
  const stages={};STAGES.forEach(k=>{stages[k]={done:false,doneAt:null,doneBy:null};});
  return Object.assign({id:id,name:'Athletic Tee · Black',code:'GAT012',qty:120,sizes:{S:20,M:40,L:40,XL:20},poStatus:'in_production',currentStage:'cutting',
    stages:stages,ts:NOW-30*DAY,createdAt:'2026-09-15'},o||{});
}
function cutPo(id,stage,o){
  const p=po(id,Object.assign({currentStage:stage,cutQty:Object.assign({},CUT),cutAt:new Date(NOW-6*DAY).toISOString(),cutBy:'Uzaib'},o||{}));
  p.stages.cutting={done:true,doneAt:new Date(NOW-6*DAY).toISOString(),doneBy:'Uzaib'};
  return p;
}
const lock=(src,by,o)=>Object.assign({sizes:Object.assign({},CUT),total:120,cutAt:new Date(NOW-6*DAY).toISOString(),cutBy:'Uzaib',lockedAt:NOW-3*DAY,lockedBy:by||'faizan',source:src||'first_lot'},o||{});
const recon=(id,o)=>Object.assign({poId:id,status:'locked',rev:2,cutLock:lock(),lotCount:1,voidCount:0,lastLotAt:NOW-DAY,overrides:[],createdAt:NOW-3*DAY,createdBy:'faizan',updatedAt:NOW-DAY,updatedBy:'faizan'},o||{});
let seqN=0;
function lot(id,seq,sizes,o){
  const t=Object.keys(sizes).reduce((a,k)=>a+sizes[k],0);
  seqN++;
  return Object.assign({poId:id,seq:seq,sizes:sizes,total:t,day:'2026-10-14',note:'',at:NOW-DAY-seqN*60000,by:'faizan',byName:'Faizan',status:'live',src:'qc'},o||{});
}
function fixture(){
  seqN=0;
  return{
    // Cutting: no cut yet (awaiting cut), a Cloudinary front photo
    'pos/PO-101':po('PO-101',{imgFront:CLD+'front101.jpg',ts:NOW-2*DAY}),
    // In the line: cut recorded, no reconciliation yet (awaiting QC, lock not taken) -- only a BACK photo
    'pos/PO-102':cutPo('PO-102','stitching',{imgBack:CLD+'back102.jpg'}),
    // Finishing: QC, partially received 20/40/40/0 (receiving) -- no photo on the PO, a Shopify one for its code
    'pos/PO-103':cutPo('PO-103','qc',{code:'GHZ004',name:'Hoodie · Grey'}),
    'po_qc_recon/PO-103':recon('PO-103',{lotCount:2}),
    'po_qc_lots/PO-103-1792000000001-aaaa':lot('PO-103',1,{S:20,M:20,L:20}),
    'po_qc_lots/PO-103-1792000000002-bbbb':lot('PO-103',2,{M:20,L:20}),
    // Ready: within (20/39/40/20)
    'pos/PO-104':cutPo('PO-104','qc'),
    'po_qc_recon/PO-104':recon('PO-104'),
    'po_qc_lots/PO-104-1792000000003-cccc':lot('PO-104',1,{S:20,M:39,L:40,XL:20}),
    // Ready: exact
    'pos/PO-105':cutPo('PO-105','qc'),
    'po_qc_recon/PO-105':recon('PO-105'),
    'po_qc_lots/PO-105-1792000000004-dddd':lot('PO-105',1,{S:20,M:40,L:40,XL:20}),
    // Ready: over (+1 in M, inside the allowance)
    'pos/PO-106':cutPo('PO-106','qc'),
    'po_qc_recon/PO-106':recon('PO-106'),
    'po_qc_lots/PO-106-1792000000005-eeee':lot('PO-106',1,{S:20,M:41,L:40,XL:20}),
    // Ready group, SHORT (M 38/40, allowance 1)
    'pos/PO-107':cutPo('PO-107','qc'),
    'po_qc_recon/PO-107':recon('PO-107'),
    'po_qc_lots/PO-107-1792000000006-ffff':lot('PO-107',1,{S:20,M:38,L:40,XL:20}),
    // Closed yesterday (listed in Closed), and closed long ago (not listed, counted)
    'pos/PO-108':cutPo('PO-108','completed'),
    'po_qc_recon/PO-108':recon('PO-108',{status:'closed',closedAt:NOW-DAY,closedBy:'faizan',closedByName:'Faizan'}),
    'po_qc_lots/PO-108-1792000000007-gggg':lot('PO-108',1,{S:20,M:40,L:40,XL:20}),
    'pos/PO-109':cutPo('PO-109','completed'),
    'po_qc_recon/PO-109':recon('PO-109',{status:'closed',closedAt:NOW-20*DAY,closedBy:'faizan',closedByName:'Faizan'}),
    'po_qc_lots/PO-109-1792000000008-hhhh':lot('PO-109',1,{S:20,M:40,L:40,XL:20}),
    // A classic-completed PO with NO reconciliation: history, not afloat
    'pos/PO-110':cutPo('PO-110','completed'),
    // cancelled and reserved: not listed, counted
    'pos/PO-111':po('PO-111',{poStatus:'cancelled',currentStage:null}),
    'pos/PO-112':po('PO-112',{poStatus:'reserved',currentStage:null}),
    // hostile strings and a LOOKALIKE host (must draw the tile, not a picture)
    'pos/PO-113':po('PO-113',{code:'GX<b>1',name:HOSTILE,currentStage:'bundling',imgFront:'https://res.cloudinary.com.evil.test/x.jpg'}),
    // drift: the lock says M 40, the PO now says 42
    'pos/PO-114':cutPo('PO-114','qc',{cutQty:{S:20,M:42,L:40,XL:20}}),
    'po_qc_recon/PO-114':recon('PO-114'),
    'po_qc_lots/PO-114-1792000000009-iiii':lot('PO-114',1,{S:20,M:40,L:40,XL:20}),
    // a void lot and a note, legacy receipts on the PO
    'pos/PO-115':cutPo('PO-115','qc',{packingReceipts:[{id:'RCV-1-S',size:'S',qty:5,by:'Faizan'}]}),
    'po_qc_recon/PO-115':recon('PO-115',{lotCount:2,voidCount:1}),
    'po_qc_lots/PO-115-1792000000010-jjjj':lot('PO-115',1,{S:20,M:40},{note:HOSTILE}),
    'po_qc_lots/PO-115-1792000000011-kkkk':lot('PO-115',2,{L:40},{status:'void',voidReason:'typed the wrong size',voidedAt:NOW-DAY,voidedBy:'faizan'}),
    // locked by a manager before any lot: awaiting QC, cut final
    'pos/PO-116':cutPo('PO-116','washing'),
    'po_qc_recon/PO-116':recon('PO-116',{cutLock:lock('manual','mustafa'),lotCount:0,lastLotAt:0}),
    // reopened by an owner
    'pos/PO-117':cutPo('PO-117','completed'),
    'po_qc_recon/PO-117':recon('PO-117',{status:'reopened',overrides:[{kind:'reopen',at:NOW-DAY,by:'afnan',byName:'Afnan',reason:'one carton found'}]}),
    'po_qc_lots/PO-117-1792000000012-llll':lot('PO-117',1,{S:20,M:40,L:40,XL:19}),
    'shopify_articles/GHZ004':{image_url:'https://cdn.shopify.com/s/files/1/hoodie.jpg'},
    'shopify_articles/GAT012':{image_url:'https://cdn.shopify.com.evil.test/a.jpg'},
    'po_cut_jobs/PO-101':{poId:'PO-101',status:'open',rev:1,plannedCutDate:'2026-10-16',masterName:'Alam'},
    'bundles/B-1':{poId:'PO-104',size:'S',units:20,stitchingDone:true},
    'bundles/B-2':{poId:'PO-104',size:'M',units:40,stitchingDone:true},
    'bundles/B-3':{poId:'PO-104',size:'L',units:40,stitchingDone:false}
  };
}

/* ── an in-memory Firestore recording every read and write ── */
function makeStore(seed,o){
  o=o||{};
  const docs=new Map(),clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
  Object.keys(seed).forEach(p=>{if(seed[p]!==undefined)docs.set(p,clone(seed[p]));});
  const log={reads:{},writes:[]};
  const snap=p=>({id:p.split('/').pop(),exists:()=>docs.has(p),data:()=>clone(docs.get(p)),metadata:{fromCache:false}});
  const colOf=p=>p.split('/').slice(0,-1).join('/');
  const api={
    db:{},
    doc:(db,...s)=>({path:s.join('/'),id:s[s.length-1]}),
    collection:(db,...s)=>({path:s.join('/')}),
    query:(c,...parts)=>({path:c.path,where:parts.filter(x=>x&&x.__w)}),orderBy:()=>({}),limit:()=>({}),where:(f,op,v)=>({__w:1,f,op,v}),
    getDoc:async r=>{log.reads[r.path]=(log.reads[r.path]||0)+1;return snap(r.path);},
    getDocs:async q=>{
      log.reads[q.path]=(log.reads[q.path]||0)+1;
      if(log.reads[q.path]>40)return new Promise(()=>{});
      if(o.gate&&o.gate[q.path])await o.gate[q.path].p;
      if(o.fail&&o.fail[q.path]){const f=o.fail[q.path];if(f.times===undefined||f.times>0){if(f.times!==undefined)f.times--;throw f.err();}}
      if(o.cache&&o.cache[q.path])return{docs:[],metadata:{fromCache:true}};
      let rows=[...docs.keys()].filter(p=>colOf(p)===q.path).sort();
      (q.where||[]).forEach(w=>{rows=rows.filter(p=>{const d=docs.get(p);return w.op==='=='?d&&d[w.f]===w.v:true;});});
      return{docs:rows.map(snap),metadata:{fromCache:false}};
    },
    setDoc:async(r,d)=>{log.writes.push({op:'set',path:r.path});},
    updateDoc:async(r,d)=>{log.writes.push({op:'update',path:r.path});},
    addDoc:async(c,d)=>{log.writes.push({op:'add',path:c.path});return{id:'x'};},
    deleteDoc:async r=>{log.writes.push({op:'delete',path:r.path});},
    writeBatch:()=>({set(r){log.writes.push({op:'set',path:r.path});return this;},update(r){log.writes.push({op:'update',path:r.path});return this;},delete(r){log.writes.push({op:'delete',path:r.path});return this;},async commit(){}}),
    runTransaction:async()=>{log.writes.push({op:'tx'});}
  };
  return{docs,log,api};
}
const settle=(ms)=>new Promise(r=>setTimeout(r,ms||25));
const PERM=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
// The three validators / sizers the picture chain reuses, taken VERBATIM from their own files (loaded before ph-* in index.html).
function grab(file,re){const m=re.exec(read(file));if(!m)throw new Error('could not find the helper in '+file);return m[0];}
const HELPERS=[
  grab('js/profile.js',/function _profPhotoUrl\(u\)\{[\s\S]*?\n\}/),
  grab('js/shopify.js',/const _SI_AX_IMG_RE=[^\n]*\n/),
  grab('js/shopify.js',/function _siAxImgOk\(u\)\{[^\n]*\}/),
  grab('js/boards.js',/function _boardsDisplayUrl\(url,cardW,card\)\{[\s\S]*?\n\}/)
].join('\n');

function load(opts){
  opts=opts||{};
  const st=makeStore(opts.seed||fixture(),{fail:opts.fail,gate:opts.gate,cache:opts.cache});
  const globals=Object.assign({},st.api,{
    Date:FixedDate,currentPage:'dashboard',allPOs:[],allPasses:[],
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    history:{replaceState(){},pushState(){}},
    auth:{currentUser:{getIdToken:async()=>{}}},
    USER_DEFS:[{u:'mustafa',name:'Mustafa'},{u:'faizan',name:'Faizan'},{u:'afnan',name:'Afnan'}],
    qcDoneBySize:function(){return{S:10,M:5};}
  },opts.globals||{});
  const files=['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js','js/vendor-pass.js'];
  const a=require('./ph-monitor-all.js').loadApp(harness,{files:files,session:opts.session===undefined?USERS.afnan:opts.session,globals:globals});
  const ctx=a.ctx;
  if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  const dom=domkit.install(ctx);
  ctx.window.showPage=function(id){ctx.currentPage=id;if(id==='prod-ops')ctx.phRenderPage(id);return Promise.resolve();};
  ctx.window.startApp=async function(){};
  ctx.console={warn(){},log(){},error(){}};
  if(opts.helpers!==false)vm.runInContext(HELPERS,ctx,{filename:'helpers.js'});
  vm.runInContext(opts.ui||UI,ctx,{filename:'ph-ui.js'});
  vm.runInContext(opts.src||SRC,ctx,{filename:'qc-shared.js'});
  if(opts.session!==undefined)a.run('session='+J(opts.session));
  const T={a,ctx,dom,st,log:st.log,
    R:c=>a.run(c),
    text:n=>n?n.textContent:'',
    html:n=>n?domkit.toHtml(n):'',
    all:pred=>dom.all(dom.body,pred),
    cls:(c,root)=>dom.byClass(root||dom.body,c),
    panel:()=>dom.find('ph-panel')
  };
  return T;
}
function hasC(n,c){return String(n.className||'').split(/\s+/).indexOf(c)>-1;}

  return{load,fixture,po,cutPo,recon,lot,lock,settle,makeStore,PERM,USERS,CLD,HOSTILE,NOW,DAY};
})();
const W=(function(){
const DAY=86400000;
// Fixed moments (PKT = UTC+5): hand-computed
const MON_4PM=Date.UTC(2026,9,12,11,0,0);       // Mon 12 Oct 2026, 4:00 PM PKT
const WED_905=Date.UTC(2026,9,14,4,5,0);        // Wed 14 Oct 2026, 9:05 AM PKT
const THU_0005=Date.UTC(2026,9,14,19,5,0);      // Thu 15 Oct 2026, 12:05 AM PKT (still 14 Oct in UTC)
const WED_2359=Date.UTC(2026,9,14,18,59,0);     // Wed 14 Oct 2026, 11:59 PM PKT
const THU_NOON=Date.UTC(2026,9,15,7,0,0);       // Thu 15 Oct 2026, 12:00 PM PKT
const CLK={now:MON_4PM};
class FixedDate extends Date{
  constructor(...a){if(a.length===0)super(CLK.now);else super(...a);}
  static now(){return CLK.now;}
}
const USERS={
  afnan:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
  ammar:{uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'},
  mustafa:{uid:'u-mustafa',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'},
  uzaib:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer',email:'uzaib@groovy.op'},
  faizan:{uid:'u-faizan',u:'faizan',name:'Faizan',role:'packing',email:'faizan@groovy.op'},
  raees:{uid:'u-raees',u:'raees',name:'Raees',role:'store',email:'raees@groovy.op'}
};
const CUT={S:20,M:40,L:40,XL:20};
const STAGES=['cutting','bundling','stitching','printing','washing','qc'];
function cutPo(id,stage,o){
  const stages={};STAGES.forEach(k=>{stages[k]={done:false,doneAt:null,doneBy:null};});
  stages.cutting={done:true,doneAt:'2026-10-10T05:00:00.000Z',doneBy:'Uzaib'};
  return Object.assign({id:id,name:'Athletic Tee · Black',code:'GAT012',qty:120,sizes:Object.assign({},CUT),poStatus:'in_production',currentStage:stage,stages:stages,
    cutQty:Object.assign({},CUT),cutAt:'2026-10-10T05:00:00.000Z',cutBy:'Uzaib',cutDate:'2026-10-10',ts:Date.UTC(2026,8,30),createdAt:'2026-09-30',packingReceipts:[]},o||{});
}
const lock=(by,src)=>({sizes:Object.assign({},CUT),total:120,cutAt:'2026-10-10T05:00:00.000Z',cutBy:'Uzaib',lockedAt:MON_4PM-DAY,lockedBy:by||'faizan',source:src||'first_lot'});
const recon=(id,o)=>Object.assign({poId:id,status:'locked',rev:1,cutLock:lock(),lotCount:0,voidCount:0,lastLotAt:0,overrides:[],legacyIds:[],closedAt:0,closedBy:'',closedByName:'',closeVerdict:null,
  createdAt:MON_4PM-DAY,createdBy:'faizan',updatedAt:MON_4PM-DAY,updatedBy:'faizan',updatedByName:'Faizan'},o||{});
const lotRow=(id,seq,sizes,o)=>Object.assign({poId:id,seq:seq,sizes:sizes,total:Object.values(sizes).reduce((a,b)=>a+b,0),day:'2026-10-12',note:'',at:MON_4PM-3600000*seq,by:'faizan',byName:'Faizan',status:'live',src:'qc'},o||{});

/* ── an in-memory Firestore: transactions buffer their writes and commit all-or-nothing; dotted update keys set nested fields ── */
function makeFake(seed,o){
  o=o||{};
  const store={};const log={reads:[],writes:[],queries:[],tx:0};
  const clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
  Object.keys(seed||{}).forEach(k=>{store[k]=clone(seed[k]);});
  const has=p=>Object.prototype.hasOwnProperty.call(store,p);
  const snapDoc=p=>({id:p.split('/').pop(),exists:()=>has(p),data:()=>clone(store[p]),metadata:{fromCache:false}});
  const applyUpd=(cur,d)=>{const out=clone(cur)||{};Object.keys(d).forEach(k=>{const parts=k.split('.');let t=out;for(let i=0;i<parts.length-1;i++){if(!t[parts[i]]||typeof t[parts[i]]!=='object')t[parts[i]]={};t=t[parts[i]];}t[parts[parts.length-1]]=clone(d[k]);});return out;};
  const api={
    db:{},
    doc:(db,...s)=>({path:s.join('/'),id:s[s.length-1]}),
    collection:(db,...s)=>({path:s.join('/'),isCol:true}),
    where:(f,op,v)=>({where:[f,op,v]}),limit:n=>({limit:n}),orderBy:(f,d)=>({orderBy:[f,d]}),
    query:(c,...cons)=>({path:c.path,wheres:cons.filter(x=>x&&x.where).map(x=>x.where),limit:(cons.filter(x=>x&&x.limit!==undefined)[0]||{}).limit}),
    getDoc:async r=>{log.reads.push(r.path);if(o.getDocErr&&o.getDocErr[r.path])throw o.getDocErr[r.path]();return snapDoc(r.path);},
    getDocs:async q=>{
      log.queries.push({path:q.path,wheres:q.wheres});
      let docs=Object.keys(store).filter(k=>k.indexOf(q.path+'/')===0&&k.slice(q.path.length+1).indexOf('/')===-1).sort();
      (q.wheres||[]).forEach(w=>{docs=docs.filter(k=>w[1]==='=='&&store[k][w[0]]===w[2]);});
      if(q.limit!==undefined)docs=docs.slice(0,q.limit);
      return{docs:docs.map(snapDoc),metadata:{fromCache:false}};
    },
    setDoc:async(r,d)=>{log.writes.push({op:'set',path:r.path,tx:0});store[r.path]=clone(d);},
    updateDoc:async(r,d)=>{log.writes.push({op:'update',path:r.path,tx:0,data:clone(d)});store[r.path]=applyUpd(store[r.path],d);},
    addDoc:async(c,d)=>{log.writes.push({op:'add',path:c.path,tx:0});return{id:'x'};},
    deleteDoc:async r=>{log.writes.push({op:'delete',path:r.path,tx:0});delete store[r.path];},
    writeBatch:()=>({set(r){log.writes.push({op:'batch',path:r.path});return this;},update(r){log.writes.push({op:'batch',path:r.path});return this;},delete(){return this;},async commit(){}}),
    runTransaction:async(db,fn)=>{
      const id=++log.tx;const buf=[];
      const tx={
        get:async r=>{log.reads.push(r.path);return snapDoc(r.path);},
        set:(r,d)=>{buf.push({op:'set',path:r.path,data:clone(d)});return tx;},
        update:(r,d)=>{if(!has(r.path)&&!buf.some(b=>b.path===r.path))throw new Error('not-found');buf.push({op:'update',path:r.path,data:clone(d)});return tx;},
        delete:r=>{buf.push({op:'delete',path:r.path});return tx;}
      };
      if(o.beforeTx)await o.beforeTx(store,log);
      const res=await fn(tx);
      buf.forEach(b=>{log.writes.push({op:b.op,path:b.path,tx:id,data:b.data});
        if(b.op==='set')store[b.path]=b.data;else if(b.op==='update')store[b.path]=applyUpd(store[b.path],b.data);else delete store[b.path];});
      return res;
    }
  };
  return{store,log,api};
}
function grab(file,re){const m=re.exec(read(file));if(!m)throw new Error('could not find the helper in '+file);return m[0];}
const FMT12=grab('js/hrm.js',/function formatTime12hr\(timeString\)\{[\s\S]*?\n\}/);
const HELPERS=[
  grab('js/profile.js',/function _profPhotoUrl\(u\)\{[\s\S]*?\n\}/),
  grab('js/shopify.js',/const _SI_AX_IMG_RE=[^\n]*\n/),
  grab('js/shopify.js',/function _siAxImgOk\(u\)\{[^\n]*\}/),
  grab('js/boards.js',/function _boardsDisplayUrl\(url,cardW,card\)\{[\s\S]*?\n\}/)
].join('\n');
const settle=ms=>new Promise(r=>setTimeout(r,ms||30));
function hasC(n,c){return String(n.className||'').split(/\s+/).indexOf(c)>-1;}

// One phone / one session. fk: a shared fake (two phones on one database). opts.src / opts.qcw mutate the module / the writer file.
function mk(user,o){
  o=o||{};
  const fk=o.fk||makeFake(o.seed||{},o);
  const toasts=[];
  const globals=Object.assign({},fk.api,{
    Date:FixedDate,currentPage:'dashboard',allPOs:[],allPasses:[],
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    history:{replaceState(){},pushState(){}},
    auth:{currentUser:{getIdToken:async()=>{}}},
    USER_DEFS:[{u:'mustafa',name:'Mustafa'},{u:'faizan',name:'Faizan'},{u:'afnan',name:'Afnan'},{u:'ammar',name:'Ammar'},{u:'uzaib',name:'Uzaib'}],
    qcDoneBySize:function(){return{};}
  },o.globals||{});
  const files=o.noWriters?['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js','js/vendor-pass.js']:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js','js/ph-i18n.js','js/vendor-pass.js'];
  const a=require('./ph-monitor-all.js').loadApp(harness,{files:files.filter(f=>f!=='js/ph-qc-write.js'||!o.qcw),session:USERS[user]||null,globals:globals});
  const ctx=a.ctx;
  if(o.qcw)vm.runInContext(o.qcw,ctx,{filename:'ph-qc-write.js'});
  ctx.phI18nSetLang('en');
  const dom=domkit.install(ctx);
  ctx.window.showPage=function(id){ctx.currentPage=id;if(id==='prod-ops')ctx.phRenderPage(id);return Promise.resolve();};
  ctx.window.startApp=async function(){};
  ctx.console={warn(){},log(){},error(){}};
  ctx.showToast=function(m){toasts.push(String(m));};
  vm.runInContext(HELPERS,ctx,{filename:'helpers.js'});
  if(o.fmt!==false)vm.runInContext(FMT12,ctx,{filename:'hrm-fmt.js'});
  vm.runInContext(UI,ctx,{filename:'ph-ui.js'});
  vm.runInContext(o.src||SRC,ctx,{filename:'qc-shared.js'});
  a.run('session='+J(USERS[user]||null));
  const T={a,ctx,dom,fk,store:fk.store,log:fk.log,toasts,R:c=>a.run(c),
    text:n=>n?n.textContent:'',
    all:pred=>dom.all(dom.body,pred),
    cls:(c,root)=>dom.byClass(root||dom.body,c),
    id:i=>dom.find(i),
    id:i=>dom.find(i),
    lots:()=>Object.keys(fk.store).filter(k=>k.indexOf('po_qc_lots/')===0).sort().map(k=>fk.store[k]),
    lotDocs:()=>{const o2={};Object.keys(fk.store).filter(k=>k.indexOf('po_qc_lots/')===0).forEach(k=>{o2[k]=J(fk.store[k]);});return o2;}
  };
  return T;
}

  return{mk,makeFake,cutPo,recon,lotRow,lock,settle,USERS,CLK,MON_4PM,WED_905,THU_0005,THU_NOON,CUT};
})();
module.exports={K,W,SRC,UI};

/* QC Department phase 3 (16 Dec 2026): the RECEIVING screen (#qc/PO-nnn) and the CLOSE flow in js/qc-dept.js.
   Drives the REAL screen and the REAL Phase 1 writers (js/ph-qc-write.js) over an in-memory Firestore with real transaction semantics
   (writes buffered and applied on commit, every read and write recorded), with ph-dom.js as the document.
   Held: Start receiving (idempotent stamp); Receive with and without a bundle (lot, recon, pos mirror, stamp); the per-bundle table;
   Void (reason, stays on file); the three close dialogs (ready within tolerance, short by an owner/Mustafa only, exact match under 40);
   Faizan asks the managers with one press; Haris / view-only / Arfat / Kashif get nothing that writes; Reopen owners only;
   offline refused; double press = one write; failed reads named; a legacy PO is never shown or written.
   Each important guard is reverted once in a scratch copy of the source and a named check must FAIL (the break must land).
   NOT proved here: the rules (tests/rules-emulator-qc.js runs the same commits through the real emulator), geometry (smoke-layout), real Firestore. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const NOW=Date.UTC(2026,11,16,7,0,0);
const FILES=['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js','js/ph-i18n.js','js/qc-shared.js','js/qc-confirms.js','js/vendor-pass.js','js/qc-dept.js'];
const U={
  afnan:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
  ammar:{uid:'u7',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'},
  mustafa:{uid:'u2',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'},
  arfat:{uid:'u3',u:'arfat',name:'Arfat',role:'manager',email:'arfat@groovy.op'},
  faizan:{uid:'u4',u:'faizan',name:'Faizan',role:'packing',email:'faizan@groovy.op'},
  haris:{uid:'u5',u:'haris',name:'Haris',role:'worker',email:'haris@groovy.op'},
  shahmeer:{uid:'u9',u:'shahmeer',name:'Shahmeer',role:'worker',email:'shahmeer@groovy.op'},
  uzaib:{uid:'u8',u:'uzaib',name:'Kashif',role:'viewer',email:'uzaib@groovy.op'}
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const settle=async(pred,ms)=>{const t0=Date.now();while(Date.now()-t0<(ms||2000)){if(pred())return true;await sleep(10);}return pred();};

function mkFake(o){
  const store={},log={writes:[],reads:[],tx:0,queries:[]};
  const clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
  const has=p=>Object.prototype.hasOwnProperty.call(store,p);
  const upd=(p,d)=>{const cur=clone(store[p])||{};Object.keys(d).forEach(k=>{const parts=k.split('.');let x=cur;for(let i=0;i<parts.length-1;i++){if(!x[parts[i]]||typeof x[parts[i]]!=='object')x[parts[i]]={};x=x[parts[i]];}x[parts[parts.length-1]]=clone(d[k]);});store[p]=cur;};
  const snap=p=>({id:p.split('/').pop(),exists:()=>has(p),data:()=>clone(store[p]),metadata:{fromCache:false}});
  const fail=()=>{if(o&&o.failRead)throw Object.assign(new Error('simulated read failure'),{code:'unavailable'});};
  const api={db:{},
    doc:(db,...s)=>({path:s.join('/'),id:s[s.length-1]}),collection:(db,...s)=>({path:s.join('/'),isCol:true}),
    where:(f,op,v)=>({where:[f,op,v]}),limit:n=>({limit:n}),orderBy:(f,d)=>({orderBy:[f,d]}),
    query:(c,...cons)=>({path:c.path,wheres:cons.filter(x=>x&&x.where).map(x=>x.where)}),
    getDoc:async r=>{log.reads.push(r.path);return snap(r.path);},
    getDocs:async q=>{
      log.queries.push(q.path);
      if(o&&o.failPath&&o.failPath===q.path)fail2(q.path);
      let docs=Object.keys(store).filter(k=>k.indexOf(q.path+'/')===0&&k.slice(q.path.length+1).indexOf('/')===-1).sort();
      (q.wheres||[]).forEach(w=>{docs=docs.filter(k=>w[1]==='=='&&store[k][w[0]]===w[2]);});
      return{docs:docs.map(p=>snap(p)),metadata:{fromCache:false}};
    },
    setDoc:async(r,d)=>{log.writes.push({op:'set',path:r.path,tx:0});store[r.path]=clone(d);},
    updateDoc:async(r,d)=>{log.writes.push({op:'update',path:r.path,tx:0});upd(r.path,d);},
    runTransaction:async(db,fn)=>{
      const id=++log.tx,buf=[];
      const tx={get:async r=>snap(r.path),
        set:(r,d)=>{buf.push({op:'set',path:r.path,data:clone(d)});return tx;},
        update:(r,d)=>{if(!has(r.path)&&!buf.some(b=>b.path===r.path))throw new Error('not-found');buf.push({op:'update',path:r.path,data:clone(d)});return tx;}};
      const res=await fn(tx);
      buf.forEach(b=>{log.writes.push({op:b.op,path:b.path,tx:id,data:b.data});if(b.op==='set')store[b.path]=b.data;else upd(b.path,b.data);});
      return res;}};
  function fail2(p){throw Object.assign(new Error('simulated read failure of '+p),{code:'unavailable'});}
  return{store,log,api};
}
const PO='PO-366';
function seed(fk,over){
  const iso=ms=>new Date(ms).toISOString();
  fk.store['pos/'+PO]=Object.assign({id:PO,fbKey:PO,flow:2,poStatus:'in_production',currentStage:'qc',name:'Black Copper Hoodie',code:'GBH366',qty:70,sizes:{M:34,L:36},
    cutQty:{M:34,L:36},cutBySize:{M:34,L:36},cutAt:iso(NOW-DAY),cutDate:'2026-12-15',cutMaster:'Alam',cutEntry:{committedAt:NOW-DAY,passId:'GP-412',master:'Alam'},
    stages:{cutting:{done:true,doneAt:iso(NOW-DAY),doneBy:'uzaib'}},ts:NOW-9*DAY,packingReceipts:[]},over||{});
  [['329','M',15],['330','M',19],['331','L',18],['332','L',18]].forEach(b=>{fk.store['bundles/B'+b[0]]={bundleId:'B'+b[0],bundleNumber:+b[0],poId:PO,size:b[1],units:b[2],stage:'qc',qcStatus:null};});
}
const DAY=86400000;
function seedLegacy(fk){
  fk.store['pos/PO-300']={id:'PO-300',fbKey:'PO-300',poStatus:'in_production',currentStage:'qc',name:'Legacy',code:'GL300',qty:50,sizes:{M:50},cutQty:{M:50},stages:{cutting:{done:true}},ts:NOW-9*DAY};
}

class FixedDate extends Date{constructor(...a){if(a.length===0)super(FixedDate.t);else super(...a);}static now(){FixedDate.t+=1000;return FixedDate.t;}}
FixedDate.t=NOW;

function boot(o){
  o=o||{};
  const fk=mkFake(o);
  seed(fk,o.po);if(o.legacy)seedLegacy(fk);
  (o.seed||[]).forEach(f=>f(fk));
  const toasts=[];
  const globals=Object.assign({},fk.api,{Date:FixedDate,currentPage:'qc-dept',allPOs:[],navigator:{onLine:!o.offline},
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},history:{replaceState(){}},location:{hash:'',pathname:'/',search:''},
    auth:{currentUser:{getIdToken:async()=>{}}},USER_DEFS:[{u:'faizan',name:'Faizan'},{u:'afnan',name:'Afnan'}],
    showToast:(m,e)=>{toasts.push({m:String(m),e:!!e});}},o.globals||{});
  const a=harness.loadApp({files:[],session:U[o.user||'faizan'],globals:globals});
  const ctx=a.ctx;
  ctx.phI18nSetLang&&0;
  const dom=domkit.install(ctx);
  ctx.console={warn(){},log(){},error(){}};
  FILES.forEach(f=>{
    let src=read(f);
    ((o.mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('break target missing in '+f+': '+x.slice(0,60));src=src.split(x).join(y);});
    vm.runInContext(src,ctx,{filename:f});
  });
  if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  ctx.window.showPage=function(id){ctx.currentPage=id;return Promise.resolve();};
  const who=u=>{a.run('session='+J(U[u]));};
  who(o.user||'faizan');
  const m={a,ctx,dom,fk,toasts,who,
    R:c=>a.run(c),
    txt:()=>dom.body.textContent,
    btn:label=>dom.all(dom.body,n=>n.tagName==='BUTTON'&&n.textContent===label)[0]||null,
    btns:()=>dom.all(dom.body,n=>n.tagName==='BUTTON').map(n=>n.textContent),
    click:n=>{dom.click(n);},
    writes:()=>fk.log.writes.filter(w=>w.tx>0||w.op!=='x'),
    async open(po){
      po=po||PO;
      ctx.location.hash='#qc/'+po;
      ctx.document.getElementById('main-content').textContent='';
      ctx.qcdRenderPage(ctx.document.getElementById('main-content'));
      await settle(()=>!!dom.all(dom.body,n=>n.getAttribute&&n.getAttribute('data-qcd-detail')).length||/not found|not a new-style|Could not/.test(dom.body.textContent),3000);
      await sleep(20);
    },
    async press(label){const b=m.btn(label);if(!b)throw new Error('no button '+label);dom.click(b);await sleep(40);await settle(()=>true,50);await sleep(30);},
    byId:id=>ctx.document.getElementById(id),
    setIn(id,v){const n=ctx.document.getElementById(id);n.value=v;dom.dispatch(n,'input');dom.dispatch(n,'change');},
    lots:()=>Object.keys(fk.store).filter(k=>/^po_qc_lots\//.test(k)).map(k=>Object.assign({_k:k},fk.store[k])),
    recon:()=>fk.store['po_qc_recon/'+PO]||null,
    pos:()=>fk.store['pos/'+PO]
  };
  return m;
}
async function receive(m,bundle,pcs,note){
  await m.press('Receive pieces');
  m.setIn('qcd-rs-bundle',bundle);
  m.setIn('qcd-rs-pcs',String(pcs));
  if(note)m.setIn('qcd-rs-note',note);
  await m.press('Save receipt');
  await sleep(60);
}

async function suiteBody(mut){
  const R={};const K=(k,v)=>{R[k]=!!v;};
  const SEC=async(name,fn)=>{try{await fn();}catch(e){R[name+' - section threw: '+String(e&&e.message||e).slice(0,80)]=false;}};
  /* 1. pure helpers */
  await SEC('section 1 (line 141)',async()=>{ const m=boot({mut});
    const t=m.R('qcdBundleTable('+J([{bundleNumber:329,size:'M',units:15},{bundleNumber:331,size:'L',units:18},{bundleNumber:330,size:'M',units:19}])+','+J([
      {status:'live',total:15,sizes:{M:15},bundles:[{id:'329',qty:15}]},{status:'live',total:17,sizes:{L:17},bundles:[{id:'331',qty:17}]},{status:'void',total:19,bundles:[{id:'330',qty:19}]},{status:'live',total:4,sizes:{M:4}}])+')');
    K('bundle table: sorted by bundle number; received per bundle from LIVE lots only (a void lot counts nothing)',t.rows.map(r=>r.id).join()==='329,330,331'&&t.rows[0].recv===15&&t.rows[1].recv===0&&t.rows[2].recv===17);
    K('bundle table: status words (Received / 1 short), a lot with no bundle list is "loose" and its size says how much is in',t.rows[0].status.text==='Received'&&t.rows[1].status.text==='Size M: 19 of 34 in'&&t.rows[2].status.text==='1 short'&&t.loose===4);
    const mm=(total,recv)=>m.R('(function(){const rc={ok:true,tolBasis:"total",phase:"receiving",verdict:{tolPct:2,total:{cut:'+total+',recv:'+recv+',allow:phQcTolerance('+total+').pieces,state:"short"}}};return qcdCloseMath(rc);})()');
    K('close math: 70 pcs -> tolerance 1, ready from 69; 30 pcs -> exact match, tolerance 0; 100 pcs -> 2',mm(70,69).allow===1&&mm(70,69).readyFrom===69&&mm(30,29).tol.exact===true&&mm(30,29).allow===0&&mm(100,94).allow===2);
    const pl=(phase,u)=>m.R('qcdClosePlan({ok:true,phase:"'+phase+'"},"'+u+'").kind');
    K('close plan: ready -> faizan and owners close; short/receiving -> only afnan/ammar/mustafa, faizan is blocked; M2: haris and shahmeer are the same as faizan; arfat/uzaib none',
      pl('ready','faizan')==='ready'&&pl('short','mustafa')==='short'&&pl('receiving','afnan')==='short'&&pl('short','faizan')==='blocked'&&pl('receiving','faizan')==='blocked'&&pl('ready','haris')==='ready'&&pl('short','haris')==='blocked'&&pl('ready','shahmeer')==='ready'&&pl('short','shahmeer')==='blocked'&&pl('receiving','shahmeer')==='blocked'&&pl('ready','arfat')==='none'&&pl('ready','uzaib')==='none'&&pl('awaiting_qc','afnan')==='none'&&pl('closed','afnan')==='none'); });
  /* 2. start receiving, idempotent */
  await SEC('section 2 (line 152)',async()=>{ const m=boot({mut,po:{qcStartedAt:undefined}});delete m.fk.store['pos/'+PO].qcStartedAt;
    await m.open();
    K('detail: printed cut data (sizes, master, date, gate pass) and the "Start receiving" button for Faizan',/M 34 · L 36 = 70/.test(m.txt())&&/Alam/.test(m.txt())&&/15 Dec/.test(m.txt())&&/GP-412/.test(m.txt())&&!!m.btn('Start receiving'));
    const b=m.btn('Start receiving');m.click(b);m.click(b);await sleep(120);
    const stamps=m.fk.log.writes.filter(w=>w.path==='pos/'+PO&&w.data&&w.data.qcStartedAt);
    K('Start receiving stamps qcStartedAt/By once (two quick presses = one write) and the screen shows the stamp',stamps.length===1&&typeof m.pos().qcStartedAt==='number'&&m.pos().qcStartedBy==='faizan'&&/Start receiving \(done/.test(m.txt()));
    const r2=await m.R('phQcStartReceiving("'+PO+'")');
    K('a second start is a no-op answered already:true',r2.ok===true&&r2.already===true&&m.fk.log.writes.filter(w=>w.path==='pos/'+PO&&w.data&&w.data.qcStartedAt).length===1); });
  /* 2b. pieces at an outside vendor (js/vendor-pass.js) */
  await SEC('section 2b',async()=>{ const m=boot({mut,user:'mustafa'}),P=x=>{m.fk.store['gatepasses/GP-1286']=Object.assign({id:'GP-1286',poId:PO,gpType:'garments',gpReason:'process',purpose:'Sublimation',dest:'Aqib Sublimation',expectReturn:true,totalUnits:70},x||{});};
    P();await m.open();
    await receive(m,'329',15);
    K('receiving pieces that are all at the vendor is refused with the pass, the count and the vendor; nothing is saved',m.lots().length===0&&/GP-1286: 70 pieces are still at Aqib Sublimation\. No more pieces can be received now/.test(m.txt()));
    P({returnedQty:15});await m.press('Save receipt');await sleep(60);
    K('the pieces that came back can be received',m.lots().length===1&&m.lots()[0].total===15);
    await m.press('Close PO short');m.setIn('qcd-dlg-reason','the vendor lost them');m.setIn('qcd-dlg-cause','other');
    m.click(m.byId('qcd-dlg-go'));await sleep(120);
    K('closing is refused while the pass is open',/GP-1286: 55 pieces are still at Aqib Sublimation\. Record their return, or close the gate pass short, first/.test(m.txt())&&m.recon().phase!=='closed');
    P({returnedQty:67,expectReturn:false,closedShort:true});m.ctx.allPasses=[m.fk.store['gatepasses/GP-1286']];await m.open();
    K('pieces lost at the vendor: cut, lost and expected each have a row, and the count is out of what is expected',/Cut\s*70 pcs\s*Lost at a vendor\s*3 pcs\s*Expected\s*67 pcs/.test(m.txt())&&/15 of 67 received/.test(m.txt())); });
  /* 2c. an outside job without its gate pass, the list, the question to the managers */
  await SEC('section 2c',async()=>{
    const GP=(id,purpose,dest,o)=>Object.assign({id:id,ts:NOW-DAY,poId:PO,gpType:'garments',gpReason:'process',purpose:purpose,dest:dest,expectReturn:true,totalUnits:70,returnedQty:0,items:[{size:'M',units:34},{size:'L',units:36}]},o||{});
    const jobs=[{kind:'printing',vendor:'Asghar Printing'},{kind:'embroidery',vendor:'Nisa Embroidery'}];
    const go=async(user,po,passes,rec)=>{const m=boot({mut,user:user,po:Object.assign({jobs:jobs},po||{}),globals:{_gppPassState:()=>({ok:true}),povPapers:()=>[],gpnStatus:()=>({label:''})},seed:[fk=>{passes.forEach(p=>{fk.store['gatepasses/'+p.id]=p;});}]});m.ctx.allPasses=passes;
      if(rec){await m.open();for(const[z,n]of rec){await m.press('Receive pieces');m.setIn('qcd-rs-bundle','');m.setIn('qcd-rs-size',z);m.setIn('qcd-rs-pcs',String(n));await m.press('Save receipt');await sleep(60);}}return m;};
    const back=GP('GP-1','Printing','Asghar Printing',{expectReturn:false,returnedQty:70});
    const list=async m=>{m.ctx.location.hash='';m.R('_qcd.detail="";');m.ctx.document.getElementById('main-content').textContent='';m.ctx.qcdRenderPage(m.ctx.document.getElementById('main-content'));await settle(()=>/PO-366/.test(m.txt()),2000);await sleep(30);return m.txt();};
    let m=await go('faizan',null,[back],[['M',34],['L',36]]);
    K('embroidery never sent: QC sees the job, the next step and the button for the gate pass; Close is off',/Embroidery is not done\. Make the gate pass for Nisa Embroidery/.test(m.txt())&&!!m.btn('Make gate pass for Nisa Embroidery')&&m.btn('Close PO').disabled===true&&!/can close as Ready/.test(m.txt()));
    K('bundle rows after receiving by size say so, never "Not received yet"',!/Not received yet/.test(m.txt())&&(m.txt().match(/Size M is all in/g)||[]).length===2&&(m.txt().match(/Size L is all in/g)||[]).length===2);
    let l=await list(m);
    K('the list says where the pieces are: embroidery due, no Close button on the row',/Outside work first/.test(l)&&/Embroidery at Nisa Embroidery: make the gate pass/.test(l)&&!m.btn('Close PO')&&!/Ready to close/.test(l));
    m=await go('mustafa',null,[back],[['M',34],['L',36]]);
    await m.press('Close without Embroidery');m.click(m.byId('qcd-dlg-go'));await sleep(60);
    const asked=/at least 5 characters/.test(m.txt())&&m.recon().status!=='closed';
    m.setIn('qcd-dlg-reason','Customer took it plain');m.click(m.byId('qcd-dlg-go'));await sleep(150);
    K('a manager closes without the job only with a reason, and the closed PO shows it and how to come back',asked&&m.recon().status==='closed'&&/Closed without Embroidery: Customer took it plain \(Mustafa\)/.test(m.txt())&&/reopens the PO/.test(m.txt()));
    m=await go('faizan',null,[GP('GP-1','Printing','Asghar Printing',{returnedQty:10})]);l=await list(m);
    K('the list says where the pieces are: 60 at the printer, 10 back can be received',/At Asghar Printing: 60\. Not started/.test(l)&&!!m.btn('Start receiving'));
    K('the search finds a PO by the vendor that has it',m.R('qcdMatches(_qcd.rows[0],"asghar")')===true&&m.R('qcdMatches(_qcd.rows[0],"febknit")')===false);
    m=await go('faizan',null,[GP('GP-1','Printing','Asghar Printing')]);l=await list(m);
    K('the list says where the pieces are: all out, so nothing to start',/At Asghar Printing: 70/.test(l)&&!/Not started/.test(l)&&!m.btn('Start receiving')&&!!m.btn('Open'));
    m=await go('faizan',{jobs:[],work:{dye:{vendor:'Febknit'}}},[GP('GP-2','Garment dye','Febknit')]);
    m.fk.store['pos/'+PO].packingReceipts=[];delete m.fk.store['gatepasses/GP-2'];m.ctx.allPasses=[];await m.open();for(const[z,n]of[['M',34],['L',36]]){await m.press('Receive pieces');m.setIn('qcd-rs-bundle','');m.setIn('qcd-rs-size',z);m.setIn('qcd-rs-pcs',String(n));await m.press('Save receipt');await sleep(60);}
    m.ctx.allPasses=[GP('GP-2','Garment dye','Febknit')];l=await list(m);
    K('the list says where the pieces are: at the dye after QC counted them, not ready to close',/At Febknit: 70/.test(l)&&!/Exact match/.test(l)&&!m.btn('Close PO'));
    m=await go('faizan',{jobs:[]},[],[['M',30]]);
    K('half a size typed by size: the row says how much of the size is in',/Size M: 30 of 34 in/.test(m.txt()));
    await m.press('Close PO');const b=m.btn('Ask Afnan, Ammar and Mustafa to close it short');m.click(b);m.click(b);await sleep(120);
    K('the question to the managers is written once and the screen says it was sent, by whom',m.pos().qcAsk&&m.pos().qcAsk.recv===30&&m.fk.log.writes.filter(w=>w.data&&w.data.qcAsk).length===1&&/were asked on 16 Dec .* by Faizan/.test(m.txt()));
    await m.press('Close PO');K('asked again: no button, only that it was sent',!m.btn('Ask Afnan, Ammar and Mustafa to close it short')&&/were asked on/.test(m.txt())); });
  /* 3. receiving */
  await SEC('section 3 (line 161)',async()=>{ const m=boot({mut});
    await m.open();
    K('table lists the four bundles with size, expected and Not received yet',/#329/.test(m.txt())&&/#332/.test(m.txt())&&(m.txt().match(/Not received yet/g)||[]).length>=4);
    await receive(m,'329',15);
    const L=m.lots();
    K('receive with a bundle: one lot (size M 15, bundles [{329,M,15}]), recon created with tolBasis total and the cut locked, pos mirror and qcStartedAt written',
      L.length===1&&L[0].total===15&&L[0].sizes.M===15&&L[0].bundles&&L[0].bundles[0].id==='329'&&!!m.recon()&&m.recon().tolBasis==='total'&&m.recon().cutLock.total===70&&m.pos().packingReceipts.length===1&&typeof m.pos().qcStartedAt==='number');
    K('after saving: the sheet closed, a toast, the bundle shows Received, running total 15 of 70',!m.byId('qcd-sheet')&&m.toasts.some(t=>/Received 15 pcs/.test(t.m)&&!t.e)&&/15 of 70 received/.test(m.txt()));
    await m.press('Receive pieces');m.setIn('qcd-rs-bundle','');m.setIn('qcd-rs-size','M');m.setIn('qcd-rs-pcs','3');m.setIn('qcd-rs-note','loose');await m.press('Save receipt');await sleep(60);
    // a size lot without a bundle number needs a size: the sheet picks the first cut size (M)
    const L2=m.lots();
    K('receive by size (no bundle): a plain size+qty lot with the note, no bundles key',L2.length===2&&L2.some(l=>l.total===3&&!l.bundles&&l.note==='loose'));
    await m.press('Receive pieces');m.setIn('qcd-rs-bundle','331');m.setIn('qcd-rs-pcs','0');await m.press('Save receipt');
    K('0 pieces refused on the sheet itself, before any writer call (message, nothing written)',/whole number of at least 1/.test(m.byId('qcd-rs-msg').textContent)&&!/Not saved/.test(m.byId('qcd-rs-msg').textContent)&&m.lots().length===2);
    m.setIn('qcd-rs-pcs','500');
    // CHANGED 16 Dec 2026 (owner: "if you receive more it should not be hard"): a receipt beyond cut + tolerance is a WARNING, not a refusal.
    const w=m.byId('qcd-rs-warn').textContent;
    K('typing 500 pcs on bundle #331 shows the warnings (bundle row, size, PO total) with glyph + words, and says it can still be saved',/Over by \d+ pcs on bundle #331/.test(w)&&/Over by \d+ pcs on size L/.test(w)&&/Over by \d+ pcs on the PO total/.test(w)&&/beyond the tolerance/.test(w)&&/▲/.test(w)&&/can still be saved/.test(w));
    await m.press('Save receipt');
    K('and the receipt IS saved (500 pcs on a 70 pc PO): three lots, running total shows Over by',m.lots().length===3&&m.lots().some(l=>l.total===500)&&/Over by 448 pcs/.test(m.txt())); });
  /* 4. void */
  await SEC('section 4 (line 178)',async()=>{ const m=boot({mut});await m.open();await receive(m,'329',15);
    const vb=m.btn('Void');K('a Void button on the lot (Faizan, own lot, within 24 h)',!!vb);
    m.click(vb);await sleep(30);
    m.setIn('qcd-dlg-reason','ab');await m.press('Void receipt');
    K('void needs 3+ characters (message, nothing written)',/at least 3/.test(m.byId('qcd-dlg-msg').textContent)&&m.lots()[0].status==='live');
    m.setIn('qcd-dlg-reason','wrong bundle');await m.press('Void receipt');
    const l=m.lots()[0];
    K('void keeps the lot on file with who and why; recon voidCount 1; a counter entry is mirrored on the PO; screen shows it struck/void',l.status==='void'&&l.voidReason==='wrong bundle'&&l.voidedBy==='faizan'&&m.recon().voidCount===1&&m.pos().packingReceipts.length===2&&/Void: wrong bundle/.test(m.txt())&&/0 of 70 received/.test(m.txt())); });
  await SEC('section 5 (line 186)',async()=>{ const m=boot({mut,user:'afnan'});await m.open();await receive(m,'329',15);
    m.who('faizan');await m.open();await receive(m,'330',19);
    const mine=n=>m.btns().filter(t=>t==='Void').length;
    K('void ownership: Faizan sees Void only on his OWN lot (1 of 2), a manager sees it on both',mine()===1);
    m.who('afnan');await m.open();
    K('void ownership: a manager sees Void on every live lot',m.btns().filter(t=>t==='Void').length===2);
    const r=await m.R('phQcVoidLot("'+m.lots().filter(l=>l.by==='afnan')[0]._k.split('/')[1]+'","trying it",{actor:{u:"faizan",name:"Faizan"}})');
    K('void ownership: and the writer refuses Faizan on someone else\'s lot',r.ok===false&&r.code==='forbidden'); });
  /* 5. close ready within tolerance */
  await SEC('section 6 (line 195)',async()=>{ const m=boot({mut});await m.open();
    await receive(m,'329',15);await receive(m,'330',19);await receive(m,'331',17);await receive(m,'332',18);
    K('69 of 70: chips say within tolerance, per-size gap L flagged "does not block"',/69 of 70 received/.test(m.txt())&&/Within tolerance: can close as Ready/.test(m.txt())&&/Size L: 35 of 36 \(flagged, does not block\)/.test(m.txt()));
    await m.press('Close PO as Ready');
    K('close dialog A shows the math (70 pcs, 2% of 70 = 1.4, tolerance 1 pc, received 69, missing 1) and Close as Ready',/Close PO-366 as Ready/.test(m.txt())&&/1\.4/.test(m.txt())&&/Allowed difference/.test(m.txt())&&!!m.btn('Close as Ready'));
    const b=m.btn('Close as Ready');m.click(b);m.click(b);await sleep(150);
    const closes=m.fk.log.writes.filter(w=>w.path==='po_qc_recon/'+PO&&w.data&&w.data.status==='closed');
    K('Faizan closes as Ready: ONE write (double press = one), recon closed, PO completed',closes.length===1&&m.recon().status==='closed'&&m.pos().currentStage==='completed'&&m.toasts.some(t=>/closed as Ready/.test(t.m)));
    K('after closing: no Receive / Close buttons for Faizan, no Reopen for him',!m.btn('Receive pieces')&&!m.btn('Close PO as Ready')&&!m.btn('Reopen')); });
  /* 6b. Shahmeer (27 Dec 2026): the QC floor like Faizan and Haris. Receives, closes a ready PO as Ready end to end; close short stays a manager's. Ammar closes too. */
  await SEC('section 6b (Shahmeer and Ammar plain close)',async()=>{ const m=boot({mut,user:'shahmeer'});await m.open();
    K('Shahmeer sees the receive button on a started PO',!!m.btn('Receive pieces'));
    await receive(m,'329',15);await receive(m,'330',19);await receive(m,'331',17);await receive(m,'332',18);
    K('Shahmeer: the close plan is ready and the Close PO as Ready button is enabled',m.R('qcdClosePlan({ok:true,phase:"ready"},"shahmeer").kind')==='ready'&&!!m.btn('Close PO as Ready')&&m.btn('Close PO as Ready').disabled!==true);
    await m.press('Close PO as Ready');
    const b=m.btn('Close as Ready');m.click(b);await sleep(150);
    K('Shahmeer closes as Ready: recon closed by shahmeer, PO completed',m.recon().status==='closed'&&m.recon().closedBy==='shahmeer'&&m.pos().currentStage==='completed'&&m.toasts.some(t=>/closed as Ready/.test(t.m)));
    K('after closing: no Reopen for Shahmeer (an owner reopens)',!m.btn('Reopen'));
    const a=boot({mut});await a.open();
    await receive(a,'329',15);await receive(a,'330',19);await receive(a,'331',17);await receive(a,'332',18);
    a.who('ammar');await a.open();
    K('Ammar: the close plan is ready and the Close PO as Ready button is enabled',a.R('qcdClosePlan({ok:true,phase:"ready"},"ammar").kind')==='ready'&&!!a.btn('Close PO as Ready')&&a.btn('Close PO as Ready').disabled!==true);
    await a.press('Close PO as Ready');
    a.click(a.btn('Close as Ready'));await sleep(150);
    K('Ammar closes as Ready: recon closed by ammar, PO completed',a.recon().status==='closed'&&a.recon().closedBy==='ammar'&&a.pos().currentStage==='completed'); });
  /* 6. close short: faizan blocked, manager reasons */
  await SEC('Faizan sees the disabled close-short button (close short)',async()=>{ const m=boot({mut,po:{qty:100,sizes:{M:50,L:50},cutQty:{M:50,L:50}}});
    m.fk.store['bundles/B329'].units=50;m.fk.store['bundles/B330'].units=50;m.fk.store['bundles/B330'].size='L';delete m.fk.store['bundles/B331'];delete m.fk.store['bundles/B332'];
    await m.open();await receive(m,'329',50);await receive(m,'330',44);
    K('94 of 100 is below tolerance (limit 2): the chip says so',/Below tolerance: short by 6 \(limit 2\)/.test(m.txt()));
    await m.press('Close PO');
    K('Faizan sees "Ask the managers to close it short" and no reason box',!!m.btn('Ask Afnan, Ammar and Mustafa to close it short')&&!m.byId('qcd-dlg-reason'));
    const r=await m.R('phQcClose("'+PO+'",{expectedRev:'+m.recon().rev+'})');
    K('and the writer refuses Faizan too (forbidden, nothing written)',r.ok===false&&r.code==='forbidden'&&m.recon().status!=='closed');
    m.who('mustafa');await m.open();await m.press('Close PO short');
    K('Mustafa sees the short dialog: reason box, cause, "Only owners (Afnan, Ammar) and Mustafa can close short"',!!m.byId('qcd-dlg-reason')&&!!m.byId('qcd-dlg-cause')&&/Only owners \(Afnan, Ammar\) and Mustafa can close short/.test(m.txt()));
    await m.press('Close short');
    K('empty reason refused on the dialog, nothing written',/at least 5/.test(m.byId('qcd-dlg-msg').textContent)&&m.recon().status!=='closed');
    m.setIn('qcd-dlg-reason','rest of the lot will never arrive');await m.press('Close short');
    K('cause required too',/Choose a cause/.test(m.byId('qcd-dlg-msg').textContent));
    m.setIn('qcd-dlg-cause','lost_in_line');await m.press('Close short');
    K('Mustafa closes short: recon closed with a close_short override (reason + cause), PO completed',m.recon().status==='closed'&&m.recon().overrides.some(x=>x.kind==='close_short'&&x.cause==='lost_in_line')&&m.pos().currentStage==='completed'); });
  /* 7. under 40: exact */
  await SEC('section 8 (line 222)',async()=>{ const m=boot({mut,po:{qty:30,sizes:{M:15,L:15},cutQty:{M:15,L:15}}});
    m.fk.store['bundles/B329'].units=15;m.fk.store['bundles/B330'].units=15;m.fk.store['bundles/B330'].size='L';delete m.fk.store['bundles/B331'];delete m.fk.store['bundles/B332'];
    await m.open();await receive(m,'329',15);await receive(m,'330',14);
    K('under 40: the screen says exact match needed, 1 piece missing, no tolerance',/Exact match needed: 1 piece missing/.test(m.txt())&&/under 40 units: exact match/.test(m.txt()));
    await m.press('Close PO');
    K('Faizan: dialog C has no way to close it, only to ask the managers',!!m.btn('Ask Afnan, Ammar and Mustafa to close it short')&&!m.btn('Close as Ready'));
    await m.press('Back');
    await receive(m,'330',1);
    K('after the last piece (30 of 30) the PO is exact and Close as Ready is offered',/30 of 30 received/.test(m.txt())&&/Exact match: can close as Ready/.test(m.txt()));
    await m.press('Close PO as Ready');await m.press('Close as Ready');
    K('exact close works for Faizan',m.recon().status==='closed'); });
  /* 8. reopen: owners only */
  await SEC('section 9 (line 234)',async()=>{ const m=boot({mut,user:'afnan'});await m.open();
    await receive(m,'329',15);await receive(m,'330',19);await receive(m,'331',18);await receive(m,'332',18);
    await m.press('Close PO as Ready');await m.press('Close as Ready');
    K('closed 70 of 70 (exact)',m.recon().status==='closed');
    K('owner sees Reopen on a closed PO',!!m.btn('Reopen'));
    await m.press('Reopen');m.setIn('qcd-dlg-reason','abc');await m.press('Reopen PO');
    K('reopen needs 5+ characters',/at least 5/.test(m.byId('qcd-dlg-msg').textContent)&&m.recon().status==='closed');
    m.setIn('qcd-dlg-reason','counted wrong');await m.press('Reopen PO');
    K('owner reopens: recon reopened, PO back at QC',m.recon().status==='reopened'&&m.pos().currentStage==='qc'&&m.toasts.some(t=>/reopened/.test(t.m)));
    m.who('mustafa');await m.open();
    // closing again, then Mustafa: no Reopen
    await m.press('Close PO as Ready');await m.press('Close as Ready');
    await m.open();
    K('Mustafa never sees Reopen (owners only) and the writer refuses him',m.recon().status==='closed'&&!m.btn('Reopen')&&(await m.R('phQcReopen("'+PO+'",{expectedRev:'+m.recon().rev+',reason:"because"})')).ok===false); });
  /* 9. who sees what */
  await SEC('section 10 (line 249)',async()=>{ for(const u of ['uzaib','arfat']){
      const m=boot({mut,user:u});await m.open();await sleep(30);
      const writers=m.btns().filter(t=>/Start receiving|Receive|Close|Void|Reopen/.test(t)&&!/Back/.test(t));
      {
        K(u+': nothing is drawn and nothing is read for this PO (no access)',/not for your account/.test(m.txt())&&m.fk.log.queries.indexOf('pos')<0&&m.fk.log.writes.length===0);
      }
    }
    const m=boot({mut,user:'arfat'});
    const r=await m.R('phQcAddLot("'+PO+'",{sizes:{M:1}},{expectedRev:0})');
    K('the writer refuses Arfat and Kashif (phQcAddLot forbidden); Haris is allowed since M2 (qc-m2 test)',r.code==='forbidden'&&!m.recon());
    const m3=boot({mut,user:'arfat'});K('Arfat refused by the writer',(await m3.R('phQcClose("'+PO+'",{expectedRev:1})')).code==='forbidden');
    const m4=boot({mut,user:'uzaib'});K('Kashif refused by the writer',(await m4.R('phQcAddLot("'+PO+'",{sizes:{M:1}},{expectedRev:0})')).code==='forbidden'); });
  /* 10. offline, failed reads, legacy */
  await SEC('section 11 (line 264)',async()=>{ const m=boot({mut,offline:true});await m.open();await m.press('Receive pieces');m.setIn('qcd-rs-bundle','329');m.setIn('qcd-rs-pcs','15');await m.press('Save receipt');
    K('offline: refused out loud on the sheet, nothing written',/No connection/.test(m.byId('qcd-rs-msg').textContent)&&m.lots().length===0&&!m.recon()); });
  await SEC('a failed bundle read is named',async()=>{ const m=boot({mut,failPath:'bundles'});await m.open();
    K('a failed bundle read is named (bundles) and never shown as an empty table; receiving by size is still offered',/bundles/.test(m.txt())&&/Could not read the bundles/.test(m.txt())&&!!m.btn('Receive pieces')); });
  await SEC('section 13 (line 268)',async()=>{ const m=boot({mut,failPath:'po_qc_lots'});await m.open();
    K('a failed lots read is named (po_qc_lots) and the screen shows no zero and no Receive button',/po_qc_lots/.test(m.txt())&&!m.btn('Receive pieces')); });
  await SEC('a legacy PO is never shown',async()=>{ const m=boot({mut,legacy:true});await m.open('PO-300');
    K('a legacy PO is never shown on this screen and nothing is written',/not a new-style PO/.test(m.txt())&&m.fk.log.writes.length===0);
    const r=await m.R('phQcStartReceiving("PO-300")');
    K('and the writer refuses it',r.ok===false&&m.fk.log.writes.length===0); });
  /* 11. the list rows enter the screen */
  await SEC('section 15 (line 275)',async()=>{ const m=boot({mut,user:'faizan'});
    m.ctx.document.getElementById('main-content').textContent='';m.ctx.location.hash='';
    m.ctx.qcdRenderPage(m.ctx.document.getElementById('main-content'));
    await settle(()=>/Not started|Open|Start receiving/.test(m.txt()),3000);await sleep(30);
    K('Live POs row for a not-started PO: "Start receiving"',!!m.btn('Start receiving'));
    // M2: Haris has equal rights: his rows read Start receiving, like Faizan's
    const h=boot({mut,user:'haris'});h.ctx.location.hash='';h.ctx.document.getElementById('main-content').textContent='';h.ctx.qcdRenderPage(h.ctx.document.getElementById('main-content'));h.ctx.qcdSetTab('live');
    await settle(()=>/Not started|Open|Start receiving/.test(h.txt()),3000);await sleep(30);
    K('M2: Haris rows read Start receiving (equal rights with Faizan)',!!h.btn('Start receiving'));
    const sh=boot({mut,user:'shahmeer'});sh.ctx.location.hash='';sh.ctx.document.getElementById('main-content').textContent='';sh.ctx.qcdRenderPage(sh.ctx.document.getElementById('main-content'));sh.ctx.qcdSetTab('live');
    await settle(()=>/Not started|Open|Start receiving/.test(sh.txt()),3000);await sleep(30);
    K('Shahmeer rows read Start receiving (equal rights with Faizan and Haris)',!!sh.btn('Start receiving')); });
  await SEC('section 16 (line 284)',async()=>{ const fx=(m)=>{};
    const m=boot({mut,user:'faizan',seed:[fk=>{
      fk.store['po_qc_recon/'+PO]={fbKey:PO,poId:PO,status:'locked',rev:2,tolPct:2,tolBasis:'total',lotCount:1,voidCount:0,overrides:[],
        cutLock:{sizes:{M:34,L:36},total:70,lockedAt:NOW,lockedBy:'faizan',source:'first_lot'}};
      fk.store['po_qc_lots/'+PO+'-1765868400000-aaaa']={fbKey:PO+'-1765868400000-aaaa',poId:PO,seq:1,sizes:{M:34,L:35},total:69,day:'2026-12-15',at:NOW-DAY/2,by:'faizan',byName:'Faizan',status:'live',src:'qc'};
    }]});
    m.ctx.document.getElementById('main-content').textContent='';m.ctx.location.hash='';
    m.ctx.qcdRenderPage(m.ctx.document.getElementById('main-content'));
    await settle(()=>/Within tolerance/.test(m.txt()),3000);await sleep(30);
    K('Live POs: a PO within tolerance (Ready group) offers "Close PO" to Faizan, and pressing it opens the close dialog',!!m.btn('Close PO'));
    if(m.btn('Close PO')){m.click(m.btn('Close PO'));await sleep(80);await settle(()=>/Close PO-366 as Ready/.test(m.txt()),2000);}
    K('...directly on the detail with the dialog A open',/Close PO-366 as Ready/.test(m.txt())&&!!m.btn('Close as Ready')); });
  return R;
}
const DAY2=86400000;
const MUTS=[
  ['void button hidden/allowed for anyone (no ownership/window check)','js/qc-dept.js',[["l.status!=='live')return false;\n  if(_qcdIsManager())return true;","l.status!=='live')return false;\n  if(true)return true;"]],'void ownership'],
  ['Faizan may close short (plan always short)','js/qc-dept.js',[["return mgr?{kind:'short',why:'',drop:drop}:{kind:'blocked',","return true?{kind:'short',why:'',drop:drop}:{kind:'blocked',"]],'close plan: ready'],
  ['the list ignores the passes','js/qc-dept.js',[["const w=isClosed||!r.ok?null:_qcdOutside(po,recv);","const w=null;"]],'the list says where the pieces are'],
  ['reopen shown to managers, not only owners','js/qc-dept.js',[["if(_qcdIsOwner()&&closed){","if(_qcdIsManager()&&closed){"]],'Mustafa never sees Reopen'],
  ['double press not guarded on the close dialog','js/qc-dept.js',[["if(_qcd.busy[key])return{ok:false,code:'busy'};\n  const setMsg=function(t){if(D)","const setMsg0=0;\n  const setMsg=function(t){if(D)"]],'ONE write'],
  ['receive without validating pieces','js/qc-dept.js',[["if(!/^\\d+$/.test(String(S.pcs).trim())||!(n>=1)||n>100000){","if(false){"]],'0 pieces refused on the sheet itself'],
  ['short close without asking a reason','js/qc-dept.js',[["if(reason.length<min){","if(false){"]],'empty reason refused'],
  ['bundle read failure hidden as empty table','js/qc-dept.js',[["if(b.state==='error'){card.appendChild(_qcdBanner('err','Could not read the bundles","if(false){card.appendChild(_qcdBanner('err','Could not read the bundles"]],'failed bundle read is named'],
  ['legacy PO drawn','js/qc-dept.js',[["if(po.flow!==2)return{err:","if(false)return{err:"]],'legacy PO is never shown'],
  ['row Close PO button removed','js/qc-dept.js',[["const closeIt=a.receive&&r.readable&&","const closeIt=false&&"]],'offers "Close PO"'],
  ['void lot not passed the revision','js/qc-dept.js',[["phQcVoidLot(D.lotId,reason,{expectedRev:d.recon.rev})","phQcVoidLot(D.lotId,'x',{expectedRev:d.recon.rev})"]],'void keeps the lot'],
  ['started stamp not shown','js/qc-dept.js',[["'Start receiving (done '+_qcdClock(po.qcStartedAt)+')'","'Start receiving'"]],'Start receiving stamps']
];
module.exports=async function(){
  const s=suite('qc-dept-receiving');
  s.section('the receiving screen, the writers and the close flow (real js over an in-memory Firestore)');
  const base=await suiteBody(null);
  Object.keys(base).forEach(k=>s.ok(k,base[k]));
  s.section('what Stitching sent (js/stitch-core.js): one line, it blocks nothing');
  {
    const out=(x)=>Object.assign({id:'a',what:'out',lot:'sew',sizes:{M:30},bad:{M:3},day:'2026-12-16',at:NOW,by:'waqas'},x);
    const m=boot({po:{stitch:[out()]}});for(const f of ['js/por-core.js','js/stitch-core.js'])vm.runInContext(read(f),m.ctx,{filename:f});
    await m.open();
    s.ok('it is said, with the damaged ones',/Stitchingsent 33 pieces, 3 of them damaged/.test(m.txt()),m.txt().slice(0,400));
    let to='';m.ctx.phsGo=id=>{to=id;};await m.press('See in Stitching');s.eq('and leads to the PO in Stitching',to,PO);
    s.ok('receiving is as open as before',!!m.btn('Receive pieces')&&!!m.btn('Start receiving'));
    const n=boot({});await n.open();s.ok('nothing written there: no line and no button',!/Stitching/.test(n.txt()));
  }
  if(process.env.QCR_BASE_ONLY)return s;
  s.section('every important guard reverted once: a named check must fail');
  for(const mu of MUTS){
    let r;
    try{r=await suiteBody({[mu[1]]:mu[2]});}catch(e){s.ok('break "'+mu[0]+'" landed: '+String(e.message).slice(0,80),false);continue;}
    const failed=Object.keys(r).filter(k=>!r[k]);
    s.ok('break "'+mu[0]+'" fails a named check ('+(failed[0]||'none').slice(0,70)+')',failed.length>0&&failed.some(k=>k.indexOf(mu[3])>-1));
  }
  return s;
};
module.exports.boot=boot;module.exports.suiteBody=suiteBody;module.exports.receive=receive;

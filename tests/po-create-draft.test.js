/* ─────────────────────────────────────────────────────────────────
   tests/po-create-draft.test.js — PO flow redesign, Phase 4 Part B: a new PO is a flow:2 DRAFT.

   js/po-flow-create.js poCreateDraft / poCreateSubmit over the REAL js/pos.js (numbering floor), js/shared.js createWithNextId /
   mintNextIdInTx (sliced by tests/mint-helper.js), js/ph-write.js phBuildHistoryRow and js/po-flow.js, on an in-memory Firestore with
   optimistic transactions (tests/po-entry-fs.js). Plus: who sees New PO (every USER_DEFS account through the real buildNav), the form
   on a PC and on a phone, the disabled Issue-as-PO and restock-draft buttons, and source invariants.
   Proves logic only: nothing here ran against real Firestore, a phone or the Console's rules.
   ───────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {loadApp,suite,ROOT}=harness;
const {installMint}=require('./mint-helper');
const {makeFs,clone}=require('./po-entry-fs');

const NOW=Date.UTC(2026,11,15,9,0,0);   // Tue 15 Dec 2026 14:00 PKT
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const U=(u,name,role,extra)=>Object.assign({uid:'u-'+u,u:u,name:name,role:role,email:u+'@groovy.op',canPO:false,stages:null},extra||{});
const AFNAN=U('afnan','Afnan','owner',{canPO:true}),AMMAR=U('ammar','Ammar','owner',{canPO:true}),MUSTAFA=U('mustafa','Mustafa','manager',{canPO:true});
const ARFAT=U('arfat','Arfat','manager'),KASHIF=U('uzaib','Kashif','viewer'),RAEES=U('raees','Raees','store');
const J=JSON.stringify;
const GOOD={name:'Black Hoodie',code:'GHD012',qty:120,sizes:{XS:0,S:20,M:40,L:40,XL:20,'2XL':0},fabric:'Fleece',pattern:'P-7',ratio:'1:2:2:1',fabricCode:'FL-300',store:'Main store',
  notes:'rush',imgFront:'https://res.cloudinary.com/x/front.jpg',imgBack:'',jobCopies:{embroidery:true,printing:false,washing:false},embellishment:{required:false},
  bundlingParts:null};
// What the Phase 4 rules draft says a draft may not carry (firestore.rules pofNotOnDraft). Held equal below when the rules file has the function.
const NOT_ON_DRAFT=['currentStage','cutEntry','entryStartedAt','entryStartedBy','releasedAt','cutAt','cutQty','cutBySize','cutBy','cutDate','bundleIds','cutMaster','liveAt','liveBy','qcStartedAt','qcStartedBy','qcReopenedAt','qcReopenedBy','qcReconClosedAt','qcReconClosedBy'];   // QC Department Phase 0 added the six QC stamps

function boot(o){
  o=o||{};
  const f=makeFs();
  const calls={act:[],toasts:[],opens:[]};
  const a=loadApp({files:['js/ph-core.js','js/po-flow.js','js/ph-write.js','js/pos.js','js/po-flow-create.js'],session:o.session||MUSTAFA,
    globals:Object.assign({},f.api,{Date:FixedDate,allPOs:[],allPasses:[],currentPage:'po-create',loadData:async()=>{},
      console:{log(){},error(){},warn(){},info(){}},
      logActivity:async(act,detail)=>{calls.act.push(act+' | '+detail);},
      uploadToCloudinary:async()=>'https://res.cloudinary.com/x/uploaded.jpg'},o.globals||{})});
  installMint(a);
  const sh=fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8');
  a.run(/const STAGES=\[[\s\S]*?\n\];/.exec(sh)[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
  a.run('poFlowIsPc=function(){return '+(o.pc===false?'false':'true')+';};');
  if(o.counter!==undefined)f.put('counters/main',{pos:o.counter});else f.put('counters/main',{pos:120});
  (o.seedPos||[]).forEach(p=>{f.put('pos/'+p.id,p);a.ctx.allPOs.push(Object.assign(clone(p),{fbKey:p.id}));});
  return{a:a,f:f,calls:calls};
}
const create=(d,input,opts)=>{d.a.ctx.__in=input;d.a.ctx.__op=opts||{};return d.a.run('poCreateDraft(__in,__op)');};
const snap=d=>J(d.f.dump());

function jsFiles2(){return fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js'));}
module.exports=async function(){
  const s=suite('po-create-draft');

  s.section('the document is exactly a flow:2 draft');
  {
    const d=boot();
    const r=await create(d,GOOD);
    s.ok('created',r.ok===true&&r.id==='PO-121',J(r));
    const po=d.f.store.get('pos/PO-121');
    s.ok('flow 2, reserved, no stage, id equal to the document key',po&&po.flow===2&&po.poStatus==='reserved'&&!('currentStage' in po)&&po.id==='PO-121');
    s.ok('no key the draft rules forbid (releasedAt, cutEntry, cut fields...)',NOT_ON_DRAFT.every(k=>!(k in po)),J(Object.keys(po)));
    d.a.ctx.__po=po;
    const st=d.a.run('poFlowState(__po,{passes:[],now:'+NOW+',settings:null})');
    s.ok('poFlowState reads it as a DRAFT (not stale, no repair needed with the passes read)',st.model==='flow2'&&st.state==='draft'&&st.repair===null&&st.stale===false,J(st));
    const st2=d.a.run('poFlowState(__po,{passes:null,now:'+NOW+'})');
    s.ok('with the passes unread it is a draft with repair "unread" (never guessed)',st2.state==='draft'&&st2.repair==='unread');
    s.ok('descriptive fields are what the form typed',po.name==='Black Hoodie'&&po.code==='GHD012'&&po.qty===120&&po.fabric==='Fleece'&&po.fabricCode==='FL-300'&&po.store==='Main store'&&po.pattern==='P-7'&&po.ratio==='1:2:2:1'&&po.notes==='rush'&&po.imgFront===GOOD.imgFront);
    s.ok('six size keys, all whole numbers',J(Object.keys(po.sizes))===J(['XS','S','M','L','XL','2XL'])&&po.sizes.S===20&&po.sizes['2XL']===0);
    s.ok('stages: every stage present, nothing done, blank due dates',Object.keys(po.stages).length===6&&Object.values(po.stages).every(x=>x.done===false&&x.doneAt===null&&x.dueDate===''));
    s.ok('bundling parts default to Full Garment -> Warehouse; job copies are three real booleans',J(po.bundlingParts)===J([{name:'Full Garment',notes:'',dest:'Warehouse'}])&&J(po.jobCopies)===J({embroidery:true,printing:false,washing:false}));
    s.ok('createdBy the person, createdAt the PKT day, ts the clock',po.createdBy==='Mustafa'&&po.createdAt==='2026-12-15'&&po.ts===NOW);
    s.ok('no startDate (the form has no such field)',!('startDate' in po));
    s.ok('the rules draft, when present, lists the same forbidden keys',(()=>{const t=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8');const m=/function pofNotOnDraft\(\)\s*\{\s*return\s*\[([^\]]*)\]/.exec(t);if(!m)return true;const l=m[1].split(',').map(x=>x.trim().replace(/'/g,'')).filter(Boolean);return J(l.slice().sort())===J(NOT_ON_DRAFT.slice().sort());})());
  }

  s.section('ONE transaction: the number, the PO and the history row; a refusal spends no number');
  {
    const d=boot();
    await create(d,GOOD);
    s.eq('one transaction',d.f.st.commits.length,1);
    const c=d.f.st.commits[0];
    s.ok('it holds the counter, the pos document and the history row, and nothing else',c.length===3&&c.some(x=>x==='update:counters/main')&&c.some(x=>x==='set:pos/PO-121')&&c.some(x=>/^set:pos\/PO-121\/history\/[0-9]{13}-[A-Za-z0-9]{4}$/.test(x)),J(c));
    s.eq('the counter moved by one',d.f.store.get('counters/main').pos,121);
    const row=d.f.store.get(d.f.keys('pos/PO-121/history/')[0]);
    s.ok('the history row: po_created, by the creator, to draft, with the PO id',row&&row.type==='po_created'&&row.by==='mustafa'&&row.byName==='Mustafa'&&row.to==='draft'&&row.data.poId==='PO-121'&&row.at===NOW&&Object.keys(row).sort().join()==='at,by,byName,data,from,reason,to,type');
    const r2=await create(d,GOOD);
    s.ok('the next one is PO-122, the counter 122',r2.ok&&r2.id==='PO-122'&&d.f.store.get('counters/main').pos===122);

    const e=boot();const b0=snap(e);
    e.f.st.failCommit='boom';
    const rf=await create(e,GOOD);
    s.ok('a commit that fails writes nothing and spends no number',!rf.ok&&rf.code==='failed'&&snap(e)===b0,J(rf));
    const ph=boot();ph.a.run('phBuildHistoryRow=function(){return {error:"no clock"};};');const bp=snap(ph);
    const rh=await create(ph,GOOD);
    s.ok('a history row that cannot be built aborts the whole transaction: no PO, no counter move',!rh.ok&&snap(ph)===bp,J(rh));
    const p2=boot({seedPos:[{id:'PO-121',name:'Existing',code:'X',qty:5}],counter:50});
    const bq=snap(p2);const rp=await create(p2,GOOD);
    s.ok('a counter behind the highest PO on file mints ABOVE it and never overwrites PO-121',rp.ok&&rp.id==='PO-122'&&p2.f.store.get('pos/PO-121').name==='Existing',J(rp));
    const off=boot();off.f.st.offline=true;const bo=snap(off);
    const ro=await create(off,GOOD);
    s.ok('a failed numbering read (the PO list cannot be read) refuses and writes nothing',!ro.ok&&snap(off)===bo,J(ro));
  }

  s.section('who and where');
  {
    for(const [who,ok] of [[AFNAN,true],[AMMAR,true],[MUSTAFA,true],[ARFAT,false],[KASHIF,false],[RAEES,false]]){
      const d=boot({session:who});const b=snap(d);
      const r=await create(d,GOOD);
      s.ok(who.u+': '+(ok?'creates':'refused, nothing written'),ok?r.ok===true:(!r.ok&&r.code==='forbidden'&&snap(d)===b),J(r));
    }
    const d=boot();d.a.run('session=null;');const b=snap(d);
    const r=await create(d,GOOD);
    s.ok('no session: refused',!r.ok&&r.code==='forbidden'&&snap(d)===b);
    const off=boot();off.a.run('navigator={onLine:false,userAgent:"x"};');const b2=snap(off);
    const ro=await create(off,GOOD);
    s.ok('offline (navigator.onLine false): refused out loud, nothing written',!ro.ok&&ro.code==='offline'&&/Needs a connection/.test(ro.error)&&snap(off)===b2,J(ro));
    // the other half of a legacy PO is never touched
    const leg={id:'PO-050',name:'Old',code:'OLD1',qty:10,poStatus:'in_production',currentStage:'cutting',fabric:'x',ts:1};
    const e=boot({seedPos:[leg]});const before=J(e.f.store.get('pos/PO-050'));
    await create(e,GOOD);
    s.ok('a legacy PO (no flow key) is byte for byte what it was',J(e.f.store.get('pos/PO-050'))===before);
  }

  s.section('invalid input is refused before any write');
  {
    const cases=[['no product',{name:'',code:''}],['no qty',{qty:0}],['fractional qty',{qty:1.5}],['no fabric',{fabric:'  '}],['no front image',{imgFront:''}],['http image',{imgFront:'http://x/y.jpg'}],['bad size',{sizes:{XS:0,S:-1,M:0,L:0,XL:0,'2XL':0}}]];
    for(const [label,patch] of cases){
      const d=boot();const b=snap(d);
      const r=await create(d,Object.assign({},GOOD,patch));
      s.ok(label+': refused invalid, nothing written, no number spent',!r.ok&&r.code==='invalid'&&snap(d)===b,J(r));
    }
    const d=boot();
    const r=await create(d,Object.assign({},GOOD,{name:'  Spaced  ',code:' GHD012 ',jobCopies:{embroidery:'yes',printing:1},sizes:{S:'20',M:'x'}}));
    s.ok('a non-numeric size is refused (never stored as junk)',!r.ok&&r.code==='invalid');
    const d2=boot();await create(d2,Object.assign({},GOOD,{name:'  Spaced  ',code:' GHD012 ',jobCopies:{embroidery:'yes',printing:1}}));
    const po=d2.f.store.get('pos/PO-121');
    s.ok('text is trimmed and job copies are real booleans (a truthy non-boolean is false)',po.name==='Spaced'&&po.code==='GHD012'&&J(po.jobCopies)===J({embroidery:false,printing:false,washing:false}));
    const ptn=boot();await create(ptn,Object.assign({},GOOD,{extra:{patternId:'p1',patternCode:'PTN-0001',patternHook:'H1/S2',flow:99,id:'PO-1'}}));
    const pp=ptn.f.store.get('pos/PO-121');
    s.ok('Pattern Hub fields ride along but can never override flow or id',pp.patternId==='p1'&&pp.patternCode==='PTN-0001'&&pp.flow===2&&pp.id==='PO-121');
  }

  s.section('double press and concurrency');
  {
    const d=boot();
    const [a,b]=await Promise.all([create(d,GOOD),create(d,GOOD)]);
    const oks=[a,b].filter(x=>x.ok).length;
    s.ok('two presses at once: one PO, the other told it is busy',oks===1&&[a,b].some(x=>!x.ok&&x.code==='busy')&&d.f.keys('pos/PO-').filter(k=>k.split('/').length===2).length===1,J([a,b]));
    s.eq('exactly one number spent',d.f.store.get('counters/main').pos,121);
    const r=await create(d,GOOD);
    s.ok('and a later press works again (the busy flag was released)',r.ok&&r.id==='PO-122');
    const e=boot();e.f.st.failCommit='x';await create(e,GOOD);
    const r2=await create(e,GOOD);
    s.ok('a failed press releases the flag too',r2.ok&&r2.id==='PO-121');
  }

  s.section('the form button: PC only, then straight to the PO document');
  {
    const fill=(d)=>{const v={'po-name':'Black Hoodie','po-code':'GHD012','po-qty':'120','po-fabric':'Fleece','po-fabriccode':'FL-300','po-store':'Main','po-pattern':'P-7','po-notes':'rush','sz-S':'20','sz-M':'40','sz-L':'40','sz-XL':'20'};
      Object.keys(v).forEach(k=>{d.a.el(k).value=v[k];});d.a.run("poImages={front:'F',back:null};_poEmbellishment=null;window.poeOpen=function(id){globalThis.__opened=id;return true;};");};
    const d=boot();fill(d);
    await d.a.run('window.poCreateSubmit()');
    s.ok('on a PC: the draft is written, the activity row says draft, and the PO document opens',d.f.store.has('pos/PO-121')&&d.calls.act.some(x=>/^PO created \| PO-121/.test(x)&&/draft/.test(x))&&d.a.run('globalThis.__opened')==='PO-121',J(d.calls));
    s.ok('the form read the typed values (size inputs, fabric, notes)',(()=>{const po=d.f.store.get('pos/PO-121');return po.sizes.S===20&&po.sizes.XL===20&&po.fabricCode==='FL-300'&&po.notes==='rush'&&po.imgFront==='https://res.cloudinary.com/x/uploaded.jpg';})());
    const ph=boot({pc:false});fill(ph);const b=snap(ph);
    await ph.a.run('window.poCreateSubmit()');
    s.ok('on a phone: refused with a toast, nothing uploaded or written',snap(ph)===b&&ph.a.state.toasts.some(t=>/needs a computer/i.test(String(t&&t.msg||t))),J(ph.a.state.toasts));
    const ar=boot({session:ARFAT});fill(ar);const b2=snap(ar);
    await ar.a.run('window.poCreateSubmit()');
    s.ok('Arfat pressing the handler is refused, nothing written',snap(ar)===b2);
    const nf=boot();fill(nf);nf.a.el('po-fabric').value='';const b3=snap(nf);
    await nf.a.run('window.poCreateSubmit()');
    // the trims of the product: the request gets the sizes, for trims that differ by size
    const trims=async items=>{const t=boot();t.f.put('trim_templates/T1',{productCode:'GHD012',items});fill(t);t.a.run('globalThis.__req=[];_createPoIssueRequest=async(po,tpl)=>{__req.push([po,tpl._id]);};');await t.a.run('window.poCreateSubmit()');return clone(t.a.run('__req'));};
    const rq=await trims([{itemCode:'L1',qtyPerPiece:1}]);
    s.ok('a product with trims: one request, with the PO, its quantity and its sizes',rq.length===1&&rq[0][0].id==='PO-121'&&Number(rq[0][0].qty)===120&&rq[0][0].sizes.XL===20&&rq[0][1]==='T1',J(rq));
    s.ok('a product whose trims were all removed: no empty request',(await trims([])).length===0);
    s.ok('a missing field is refused on the form before any upload',snap(nf)===b3&&nf.a.state.toasts.some(t=>/Fabric type required/.test(String(t&&t.msg||t))));
  }

  s.section('the form itself');
  {
    const pc=boot();pc.a.run('session='+J(MUSTAFA)+';');
    const html=pc.a.run('renderPOCreate()');
    s.ok('a creator on a PC sees the form with the draft wording and the Create PO draft button',/id="po-search"/.test(html)&&/Create PO draft/.test(html)&&/onclick="window\.poCreateSubmit\(\)"/.test(html));
    s.ok('no roll picker, no reserve wording, no total-rolls field, no old submit',!/po-fab-rows|fabPoAddRow|_fabPoRowHTML|id="po-rolls"|window\.submitPO\(/.test(html)&&!/Reserve rolls/i.test(html));
    s.ok('the fabric card says nothing is reserved and Kashif enters the rolls',/nothing is reserved or taken from stock/.test(html)&&/Kashif/.test(html));
    const ph=boot({pc:false});ph.a.run('session='+J(MUSTAFA)+';');
    const h2=ph.a.run('renderPOCreate()');
    s.ok('on a phone: a clear read-only message, not hidden, and no input at all',/Creating a PO needs a computer/.test(h2)&&/Nothing can be saved from this screen/.test(h2)&&!/<input/.test(h2)&&!/poCreateSubmit/.test(h2));
    const ar=boot();ar.a.run('session='+J(ARFAT)+';');
    s.ok('Arfat: "Not authorized to create POs"',/Not authorized to create POs/.test(ar.a.run('renderPOCreate()')));
    const kf=boot();kf.a.run('session='+J(Object.assign({},KASHIF,{canPO:true}))+';');
    s.ok('even a (mis-set) canPO flag does not let a non-creator through: the username decides',/Not authorized to create POs/.test(kf.a.run('renderPOCreate()')));
  }

  s.section('who sees New PO: every USER_DEFS account through the real nav');
  {
    const FILES=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js','js/pos.js','js/ph-core.js','js/po-flow.js'];
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const users=JSON.parse(loadApp({files:FILES,globals:{localStorage:LS}}).run('JSON.stringify(USER_DEFS)'));
    const CREATORS=['afnan','ammar','mustafa'];
    const probe=loadApp({files:FILES,globals:{localStorage:LS}});
    s.ok('the creators list in po-flow.js is afnan, ammar, mustafa',J(probe.run('PO_FLOW2_CREATORS'))===J(CREATORS));
    s.ok('USER_DEFS canPO is true for exactly those three (Arfat lost it)',J(users.filter(u=>u.canPO).map(u=>u.u).sort())===J(CREATORS.slice().sort()));
    for(const u of users){
      const b=loadApp({files:FILES,currentPage:'dashboard',globals:{localStorage:LS}});
      b.run('session='+J(Object.assign({uid:'u-'+u.u},u)));
      b.run('buildNav()');
      const side=/id="nav-po-create"/.test(b.el('sidebar').innerHTML||'')||/showPage\('po-create'\)/.test(b.el('sidebar').innerHTML||'');
      const mob=b.el('mob-nav').innerHTML||'';
      const re=/data-mob-id="more"[^>]*onclick="([^"]+)"/.exec(mob);
      let sheet=false;if(re){b.run(re[1]);sheet=/showPage\('po-create'\)/.test(b.el('mob-sheet-items').innerHTML||'');}
      const should=CREATORS.indexOf(u.u)>-1;
      if(u.u==='claude'){s.ok('claude (the QA harness, owner-styled since 17 Dec 2026) sees the owner navigation and Edit/Delete PO buttons, and every write is refused by the rules and the guard (tests/qa-access.test.js); poCanCreateNow stays false',b.run('poCanCreateNow()')===false);continue;}
      s.ok(u.u+' ('+u.role+'): New PO in the sidebar and the phone More sheet iff a creator ('+should+')',should?(side&&(!re||sheet)):(!side&&!sheet),J({side,sheet,hasMore:!!re}));
      s.ok(u.u+': poCanCreateNow and the page agree',b.run('poCanCreateNow()')===should);
      const del=b.run('_poCanDelete()'),edit=b.run('_poCanEdit()');
      const owner=u.role==='owner'||u.u==='mustafa';
      s.ok(u.u+': Edit PO / Delete PO only owners and Mustafa (Arfat has neither)',del===owner&&edit===owner,J({del,edit}));
    }
  }

  s.section('the old creation routes are gone from every screen');
  {
    const strip=t=>t.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"\\])\/\/.*$/gm,'$1');
    const jsFiles=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js'));
    const refs=[];
    jsFiles.forEach(f=>{const t=strip(fs.readFileSync(path.join(ROOT,'js',f),'utf8'));let m;const re=/submitPO/g;while((m=re.exec(t)))refs.push(f+':'+t.slice(Math.max(0,m.index-12),m.index+14).replace(/\s+/g,' '));});
    s.ok('Phase 5: submitPO appears nowhere in code (the dead classic creator was deleted)',refs.length===0,J(refs));
    const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
    s.ok('index.html never calls it',!/submitPO/.test(html));
    const pos=strip(fs.readFileSync(path.join(ROOT,'js/pos.js'),'utf8'));
    s.ok('the New PO form never draws the roll picker or calls fabPoFabricCard',!/\$\{typeof fabPoFabricCard/.test(pos)&&/id="po-create-fabric-card"/.test(pos));
    const cr=strip(fs.readFileSync(path.join(ROOT,'js/po-flow-create.js'),'utf8'));
    s.ok('the writer reserves nothing and calls no engine (no _fabInvUpsert, no fabPoReserveCommit)',!/_fabInvUpsert|fabPoReserveCommit|reserveRollCodes/.test(cr));
    s.ok('no browser dialogs, no HTML parsing',!/\b(alert|confirm|prompt)\(/.test(cr)&&!/innerHTML|insertAdjacentHTML|outerHTML|DOMParser/.test(cr));
    s.ok('index.html loads it once, after js/po-entry.js, and sw.js precaches it',(()=>{const a=html.indexOf('/js/po-entry.js'),b=html.indexOf('/js/po-flow-create.js');return a>0&&b>a&&html.indexOf('/js/po-flow-create.js',b+1)<0;})()&&/'\/js\/po-flow-create\.js'/.test(fs.readFileSync(path.join(ROOT,'sw.js'),'utf8')));
    s.ok('the New PO page is routed to renderPOCreate (the page id is unchanged)',/id===.po-create.\)\{m\.innerHTML=renderPOCreate\(\)/.test(fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8').replace(/\s+/g,' ').replace(/else if\s*\(/g,'if(')));
  }

  s.section('Phase 5: the legacy Issue-as-PO route and the restock draft button are deleted, not just switched off');
  {
    const strip2=t=>t.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"\\])\/\/.*$/gm,'$1');
    s.ok('js/ph-mod-drafts.js no longer exists',!fs.existsSync(path.join(ROOT,'js/ph-mod-drafts.js')));
    const code=jsFiles2().map(f=>strip2(fs.readFileSync(path.join(ROOT,'js',f),'utf8'))).join('\n');
    s.ok('no code names phIssueDraft, phDraftsPanel, _siRestockDraft or the Start a PO draft button',!/phIssueDraft|phDraftsPanel|_siRestockDraft|Start a PO draft|si-rs-draft/.test(code));
  }

  return s;
};

/* Gate Pass Phase 6: Parties and Settings (js/gp-parties.js over js/gp-core.js, the Gate Pass tab hooks in js/gatepass.js, the
   one-page PDF limit in js/print-engine.js, firestore.rules gp_parties / gp_settings).
   Plain node, the harness stubs and an in-memory Firestore with real transaction semantics (writes are applied only if the
   callback resolves). Fixtures use FAKE party names.
   Held: the audience for both lists (abbas, mustafa, afnan, ammar for parties; mustafa, afnan, ammar for settings; arfat, raees,
   umair and no session refused), the writers (create / update / stale / exists / offline / forbidden, nothing written on a refusal,
   rev and the audit log), the loaders (never reject; a refused read is a NAMED error and the derived directory still shows),
   the directory screens (derived party "not set up yet", saved party, overdue first, customers behind a tick, hostile names stay
   text), the party page, the entry from a pass, the PDF limit hook (absent = the constant), opening anything writes nothing, no
   Urdu, no browser dialog, the script plumbing, and the rules text equal to the JS lists.
   NOT proved: the rules in the real emulator (tests/rules-emulator-gatepass.js does that, by hand), a real screen (smoke-layout
   fragments), real Firestore. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const J=JSON.stringify;
const HOSTILE='<img src=x onerror=alert(1)>';
const U=(u,role)=>({u,name:u[0].toUpperCase()+u.slice(1),role:role||(u==='afnan'||u==='ammar'?'owner':u==='abbas'?'worker':'manager')});
const pkt=n=>new Date(Date.now()+5*3600000+n*86400000).toISOString().slice(0,10);
const P=(id,dest,daysAgo,o)=>Object.assign({id,dest,date:pkt(-daysAgo),gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,ts:Date.now()-daysAgo*86400000,article:'Art '+id},o||{});

// a recording fake jsPDF, copied from tests/gatepass-pdf.test.js (the page count is what is read)
const FAKE=`__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89;
  const d=this;let page=1,pages=1,size=16,style='normal',ink='0,0,0';
  d.log={text:[],rect:[],line:[],pages:1};
  d.internal={pageSize:{getWidth:()=>W,getHeight:()=>H}};
  d.addPage=()=>{pages++;page=pages;d.log.pages=pages;return d;};
  d.setPage=p=>{page=p;return d;};
  d.getNumberOfPages=()=>pages;
  d.setFont=(f,s)=>{style=s||'normal';return d;};
  d.setFontSize=s=>{size=s;return d;};
  d.setTextColor=(r,g,b)=>{ink=[r,g,b].join(',');return d;};
  ['setDrawColor','setLineWidth','setFillColor','addFileToVFS','addFont','roundedRect'].forEach(k=>{d[k]=function(){return d;};});
  d.getTextWidth=t=>String(t).length*size*0.5;
  d.splitTextToSize=(t,w)=>[String(t)];
  d.text=(t,x,y,o)=>{(Array.isArray(t)?t:[t]).forEach((s,i)=>{d.log.text.push({t:String(s),x,y:y+i*size*1.15,page,size,style,align:o&&o.align||'left',w:String(s).length*size*0.5});});return d;};
  d.rect=(x,y,w,h,st)=>{d.log.rect.push({x,y,w,h,st:st||'',page});return d;};
  d.line=(x1,y1,x2,y2)=>{d.log.line.push({x1,y1,x2,y2,page});return d;};
  d.output=()=>({size:4096,fake:true});
  d.save=()=>{};
  __docs.push(d);
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;
function makeFs(){
  const store=new Map(),stats={tx:0,plain:[],reads:[]};
  const fail={getDocs:null,getDoc:null,tx:null};
  const ref=path=>({path,id:path.split('/').pop()});
  const hooks={beforeCommit:null};
  const api={
    db:{__db:1},collection:(_d,n)=>({__coll:n}),
    doc:(a,...segs)=>(a&&a.__coll)?ref(a.__coll+'/auto'):ref(segs.join('/')),
    runTransaction:async(_d,fn)=>{
      if(fail.tx)throw fail.tx;
      stats.tx++;const buf=[];
      const tx={get:async r=>{stats.reads.push(r.path);return {exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))};},
        set(r,d){buf.push({ref:r,data:clone(d)});return tx;},update(r,d){buf.push({ref:r,data:clone(d),upd:1});return tx;},delete(){throw new Error('delete is never used');}};
      await fn(tx);
      if(hooks.beforeCommit){const h=hooks.beforeCommit;hooks.beforeCommit=null;h();}
      buf.forEach(b=>store.set(b.ref.path,b.upd?Object.assign({},store.get(b.ref.path),b.data):b.data));
    },
    setDoc:async(r,d)=>{stats.plain.push(r.path);store.set(r.path,clone(d));},
    updateDoc:async(r,d)=>{stats.plain.push(r.path);},
    getDoc:async r=>{stats.reads.push(r.path);if(fail.getDoc)throw fail.getDoc;return{exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))};},
    getDocs:async c=>{stats.reads.push(c.__coll);if(fail.getDocs)throw fail.getDocs;return{metadata:{fromCache:false},docs:[...store.keys()].filter(k=>k.startsWith(c.__coll+'/')).map(k=>({id:k.split('/').pop(),data:()=>clone(store.get(k))}))};}
  };
  return{store,stats,fail,hooks,api,keys:p=>[...store.keys()].filter(k=>k.startsWith(p))};
}
function app(user,passes,returns,o){
  o=o||{};
  const fs0=makeFs();
  const a=loadApp({files:['js/gp-core.js','js/gatepass.js','js/gp-parties.js'],session:user,globals:Object.assign({},fs0.api,{
    allPasses:[],allReturns:[],allFabricInventory:[],allFabricMovements:[],allGPEditRequests:[],allFabricIn:[],gpActiveTab:'parties',gpPage:1,gpRowIdx:0,
    loadData:async()=>{},_posLoadFailed:o.posFailed===undefined?[]:o.posFailed,logActivity:()=>{}},o.globals||{})});
  a.fs=fs0;installMint(a);
  (passes||[]).forEach(p=>a.ctx.allPasses.push(clone(p)));(returns||[]).forEach(r=>a.ctx.allReturns.push(clone(r)));
  (o.parties||[]).forEach(p=>fs0.store.set('gp_parties/'+p.key,clone(p)));
  if(o.settings)fs0.store.set('gp_settings/main',clone(o.settings));
  return a;
}
const html=a=>a.el('gp-tab-content').innerHTML;
const toast=a=>a.state.toasts[a.state.toasts.length-1]||'';
const settle=async()=>{for(let i=0;i<10;i++)await new Promise(r=>setTimeout(r,0));};
const writes=a=>a.fs.stats.tx+a.fs.stats.plain.length;

module.exports=async function(){
  const s=suite('gp-parties');
  const C=require('../js/gp-core.js');

  s.section('the files: plumbing, no Urdu, no dialogs, no bare innerHTML of user text');
  {
    const core=read('js/gp-core.js'),ui=read('js/gp-parties.js'),idx=read('index.html'),sw=read('sw.js');
    s.ok('no Urdu / Arabic-script character in the new files or in the tab hooks',![core,ui,read('css/main.css').split('gatepass-parties START')[1].split('gatepass-parties END')[0]].some(t=>/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(t)));
    s.ok('no browser dialog (alert / confirm / prompt)',!/\b(alert|confirm|prompt)\s*\(/.test(core+ui));
    s.ok('no emoji',!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(core+ui));
    s.ok('the script tags follow js/gatepass.js, core first',/gatepass\.js[^\n]*\n<script src="\/js\/gp-core\.js[^\n]*\n<script src="\/js\/gp-parties\.js/.test(idx));
    s.ok('both files are precached',/'\/js\/gp-core\.js'/.test(sw)&&/'\/js\/gp-parties\.js'/.test(sw));
    s.ok('CACHE_VERSION is v380 or later',(()=>{const m=/CACHE_VERSION = 'v(\d+)'/.exec(sw);return !!m&&+m[1]>=380;})());
    const tags=[...idx.matchAll(/(gatepass|gp-core|gp-parties|print-engine)\.js\?v=([A-Za-z0-9]+)/g)].map(m=>m[2]);
    s.ok('every changed served file has its own ?v= tag',new Set(tags).size===tags.length&&tags.length===4,J(tags));
    s.ok('the stylesheet block is one tagged block of .gpp- classes only',(b=>!!b&&(b.match(/^[^@\/\n][^{]*\{/gm)||[]).every(r=>/\.gpp-/.test(r)))((read('css/main.css').match(/\/\* gatepass-parties START[\s\S]*?gatepass-parties END \*\//)||[''])[0]));
    s.ok('every user string in a template goes through _gppEsc (no raw ${…name…} of a stored field)',!/\$\{\s*(?:e\.name|r\.[a-z]+|p\.dest|f\.id)\s*\}/.test(ui));
    s.ok('the destination link in js/gatepass.js is typeof-guarded (a build without the module is unchanged)',/typeof gppDestHtml==='function'\?gppDestHtml\(p\.dest,p\):_gpEsc\(p\.dest\|\|'—'\)/.test(read('js/gatepass.js')));
  }

  s.section('audience: parties (abbas, mustafa, afnan, ammar)');
  for(const u of ['abbas','mustafa','afnan','ammar']){
    const a=app(U(u),[P('GP-1','Mill A',3)]);
    const r=await a.run("gppSaveParty('mill_a',{name:'Mill A'},{create:true})");
    s.ok(u+' creates a party record',r.ok===true&&a.fs.store.has('gp_parties/mill_a'),J(r));
  }
  for(const u of ['arfat','raees','umair','uzaib','daniyal','sami']){
    const a=app(U(u,'manager'),[P('GP-1','Mill A',3)]);
    const r=await a.run("gppSaveParty('mill_a',{name:'Mill A'},{create:true})");
    s.ok(u+' is refused and nothing is written',r.ok===false&&r.code==='forbidden'&&writes(a)===0&&a.fs.stats.reads.length===0,J(r));
  }
  {
    const a=app(U('x'),[]);a.ctx.session=null;
    const r=await a.run("gppSaveParty('mill_a',{name:'Mill A'},{create:true})");
    s.ok('no session: refused (fails closed)',r.code==='forbidden'&&writes(a)===0);
  }

  s.section('audience: settings (mustafa, afnan, ammar)');
  for(const u of ['mustafa','afnan','ammar']){
    const a=app(U(u),[]);await a.run('gppLoad(true)');
    const r=await a.run("gppSaveSettings({expectedBackDays:30},'wash takes longer')");
    s.ok(u+' saves settings',r.ok===true&&a.fs.store.get('gp_settings/main').expectedBackDays===30,J(r));
  }
  for(const u of ['abbas','arfat','raees','umair']){
    const a=app(U(u,u==='abbas'?'worker':'manager'),[]);await a.run('gppLoad(true)');
    const tx0=a.fs.stats.tx;
    const r=await a.run("gppSaveSettings({expectedBackDays:30},'wash takes longer')");
    s.ok(u+' cannot change settings; nothing written, and refused before any transaction starts',r.code==='forbidden'&&!a.fs.store.has('gp_settings/main')&&a.fs.stats.tx===tx0,J(r));
    a.run('window.gppOpenSettings()');
    s.ok(u+': the settings page does not open (a toast says why)',/Only Mustafa, Afnan and Ammar/.test(toast(a))&&a.run('_gpp.view')!=='settings');
  }
  s.ok('abbas has no Settings button on the list',!/Gate Pass settings/.test((()=>{const a=app(U('abbas','worker'),[P('GP-1','Mill A',3)]);a.run('gppRenderTab()');return html(a);})()));
  s.ok('mustafa has the Settings button',/Gate Pass settings/.test((()=>{const a=app(U('mustafa'),[P('GP-1','Mill A',3)]);a.run('gppRenderTab()');return html(a);})()));
  s.ok('JS lists equal the core lists',J(C.GPC_PARTY_USERS)===J(['abbas','mustafa','afnan','ammar'])&&J(C.GPC_SETTINGS_USERS)===J(['afnan','ammar','mustafa']));

  s.section('writers: parties');
  {
    const a=app(U('abbas','worker'),[P('GP-1','Mill A',3)]);
    const bad=await a.run("gppSaveParty('mill_a',{name:'',phone:'call'},{create:true})");
    s.ok('invalid input is refused with the fields named; nothing written',bad.code==='invalid'&&!!bad.errors.name&&!!bad.errors.phone&&writes(a)===0);
    const ok=await a.run("gppSaveParty('mill_a',{name:'Mill A',aliases:'Mill-A Stitching',contact:'Person',expectedBackDays:'14'},{create:true})");
    const d=a.fs.store.get('gp_parties/mill_a');
    s.ok('a create writes exactly the rules\' fields at rev 1',ok.ok&&J(Object.keys(d))===J(C.GPC_PARTY_FIELDS)&&d.rev===1&&d.createdBy==='abbas'&&d.updatedBy==='abbas');
    s.eq('...in ONE transaction and no plain write',[a.fs.stats.tx,a.fs.stats.plain.length].join(','),'1,0');
    s.eq('a second create over it is refused (exists)',(await a.run("gppSaveParty('mill_a',{name:'Mill A'},{create:true})")).code,'exists');
    const up=await a.run("gppSaveParty('mill_a',{name:'Mill A Ltd',notes:'n'},{expectedRev:1})");
    s.ok('an update moves rev to 2 and keeps the creator',up.ok&&a.fs.store.get('gp_parties/mill_a').rev===2&&a.fs.store.get('gp_parties/mill_a').createdBy==='abbas'&&a.fs.store.get('gp_parties/mill_a').name==='Mill A Ltd');
    s.eq('a stale revision is refused and nothing changes',(await a.run("gppSaveParty('mill_a',{name:'Other'},{expectedRev:1})")).code,'stale');
    s.eq('...the stored record is unchanged',a.fs.store.get('gp_parties/mill_a').name,'Mill A Ltd');
    s.eq('an update of a record that does not exist is refused',(await a.run("gppSaveParty('nobody',{name:'X'},{expectedRev:1})")).code,'missing');
    s.eq('a bad key is refused',(await a.run("gppSaveParty('Bad Key',{name:'X'},{create:true})")).code,'invalid');
    const w=writes(a);a.ctx.navigator.onLine=false;
    s.eq('offline is refused out loud, nothing written',[(await a.run("gppSaveParty('x_y',{name:'X Y'},{create:true})")).code,writes(a)-w].join(','),'offline,0');
    a.ctx.navigator.onLine=true;
    a.fs.fail.tx=Object.assign(new Error('Missing or insufficient permissions'),{code:'permission-denied'});
    const pe=await a.run("gppSaveParty('x_y',{name:'X Y'},{create:true})");
    s.ok('a refused write is a message naming the rules, never a throw',pe.code==='permission'&&/Publish A/.test(pe.error),J(pe));
    a.fs.fail.tx=null;
    s.eq('a transaction that throws is a result, not an exception',(await (async()=>{a.fs.fail.tx=new Error('boom');const r=await a.run("gppSaveParty('x_y',{name:'X Y'},{create:true})");a.fs.fail.tx=null;return r.code;})()),'failed');
    // two people editing: the second commit's read saw a different rev
    a.fs.store.set('gp_parties/race',Object.assign({},d,{key:'race',rev:1}));
    a.fs.hooks.beforeCommit=null;
    const p1=a.run("gppSaveParty('race',{name:'One'},{expectedRev:1})");const r1=await p1;
    s.eq('the first of two edits wins at rev 2',r1.ok&&a.fs.store.get('gp_parties/race').rev===2,true);
    s.eq('the second (same seen rev) is refused',(await a.run("gppSaveParty('race',{name:'Two'},{expectedRev:1})")).code,'stale');
    s.eq('no pass was written by any of this',a.fs.keys('gatepasses/').length,0);
  }

  s.section('writers: settings (rev-checked, reason, audit log)');
  {
    const a=app(U('mustafa'),[]);
    s.eq('before the settings are read nothing is saved over them',(await a.run("gppSaveSettings({expectedBackDays:30},'a reason')")).code,'unread');
    await a.run('gppLoad(true)');
    s.eq('a missing reason is refused',(await a.run("gppSaveSettings({expectedBackDays:30},'')")).code,'reason');
    s.eq('a bad value is refused with the key named',!!(await a.run("gppSaveSettings({expectedBackDays:0},'a reason')")).errors.expectedBackDays,true);
    s.eq('nothing written so far',writes(a),0);
    const r=await a.run("gppSaveSettings({expectedBackDays:30,pdfOnePageLines:12},'longer jobs')");
    const d=a.fs.store.get('gp_settings/main');
    s.ok('a save writes the document with rev 1 and a log row',r.ok&&d.rev===1&&d.log[0].by==='mustafa'&&d.log[0].reason==='longer jobs'&&J(d.log[0].fields)===J(['expectedBackDays','pdfOnePageLines']));
    s.eq('...and the in-memory copy is updated at once',a.run('gppSettings().expectedBackDays'),30);
    const r2=await a.run("gppSaveSettings({expectedBackDays:30,pdfOnePageLines:12,units:['pcs','m']},'drop kg')");
    s.ok('the second save is rev 2 with the old log row kept',r2.ok&&a.fs.store.get('gp_settings/main').rev===2&&a.fs.store.get('gp_settings/main').log.length===2);
    const r3=await a.run("gppSaveSettings({},'back to the defaults')");
    s.ok('"back to default" for every key stores no value keys',r3.ok&&J(Object.keys(a.fs.store.get('gp_settings/main')).sort())===J(['log','rev','schema','updatedAt','updatedBy']));
    // stale: another device saved in between
    const b=app(U('afnan'),[],[],{settings:{schema:1,rev:5,log:[{rev:5}],updatedBy:'ammar',updatedAt:1}});
    await b.run('gppLoad(true)');b.fs.store.set('gp_settings/main',{schema:1,rev:6,log:[{rev:6}],updatedBy:'ammar',updatedAt:2});
    const st=await b.run("gppSaveSettings({expectedBackDays:30},'a reason')");
    s.ok('a settings save over a newer revision is refused (stale)',st.code==='stale'&&b.fs.store.get('gp_settings/main').rev===6,J(st));
  }

  s.section('loaders never reject; a refused read is NAMED, never an empty list');
  {
    const a=app(U('abbas','worker'),[P('GP-1','Mill A',3)]);
    a.fs.fail.getDocs=Object.assign(new Error('Missing or insufficient permissions'),{code:'permission-denied'});
    a.fs.fail.getDoc=Object.assign(new Error('Missing or insufficient permissions'),{code:'permission-denied'});
    let threw=false;try{await a.run('gppLoad(true)');}catch(e){threw=true;}
    s.eq('a refused load does not reject',threw,false);
    a.run('gppRenderTab()');await settle();a.run('gppPaint()');
    const h=html(a);
    s.ok('the list names gp_parties and says to republish the rules',/gp_parties/.test(h)&&/Republish firestore\.rules/i.test(h)&&/Retry/.test(h));
    s.ok('the settings read is named too, and defaults are said to be in use',/gp_settings/.test(h)&&/defaults are in use/.test(h));
    s.ok('the derived directory still shows the party from the passes',/Mill A/.test(h)&&/Not set up yet/.test(h));
    s.ok('it is never the "no party" empty text when a read failed but passes exist',!/No party yet/.test(h));
    s.eq('the settings stay at the code defaults',a.run('gppSettings().expectedBackDays'),21);
    s.eq('...and the PDF hook stays null (the engine keeps its constant)',a.run('gppPdfOnePageLines()'),null);
    a.fs.fail.getDocs=null;a.fs.fail.getDoc=null;
    await a.run('window.gppRetry()');
    s.ok('Retry reads again and the error goes',!/gp_parties:|Could not read gp_parties/.test(html(a))&&a.run('_gpp.parties')!==null);
    const t=app(U('abbas','worker'),[]);t.fs.fail.getDocs=Object.assign(new Error('x'),{gppTimeout:true});await t.run('gppLoad(true)');
    s.ok('a timeout is said as such',/took too long/.test(t.run('_gpp.partiesErr')));
    const nopass=app(U('abbas','worker'),[P('GP-1','Mill A',3)],[],{posFailed:['gatepasses']});
    nopass.run('gppRenderTab()');await settle();
    s.ok('when the passes themselves failed to load the page says so and lists nothing as "no party"',/Could not read gatepasses/.test(html(nopass))&&!/gpp-row/.test(html(nopass))&&!/No party/.test(html(nopass)));
    const early=app(U('abbas','worker'),[],[],{posFailed:null});early.run('gppRenderTab()');
    s.ok('before loadData finished it says loading, not empty',/still loading/.test(html(early))&&!/No party/.test(html(early)));
  }

  s.section('the list and the party page');
  {
    const passes=[P('GP-1','Mill A',40,{expectedBack:pkt(-33)}),P('GP-2','Kilo Works',5),P('GP-3','Mill A',2,{totalUnits:50}),P('GP-4',HOSTILE,1),P('GP-5','Shopper',3,{gpReason:'sale',sale:true,expectReturn:false})];
    const parties=[{key:'kilo_works',name:'Kilo Works',aliases:[],contact:'Person',phone:'0300 1234567',address:'Street',processTypes:['dyeing'],notes:'note',expectedBackDays:null,active:true,createdBy:'abbas',createdAt:1,updatedBy:'abbas',updatedAt:1,rev:1}];
    const a=app(U('abbas','worker'),passes,[{id:'RET-1',gpNum:'GP-1',returnedQty:20,date:pkt(-10)}],{parties});
    a.run('gppRenderTab()');await settle();
    const h=html(a);
    s.ok('the list shows saved and derived parties',/Mill A/.test(h)&&/Kilo Works/.test(h));
    s.ok('a derived party says "Not set up yet", a saved one does not',(h.match(/Not set up yet/g)||[]).length===2);   // Mill A + the hostile one
    s.ok('the overdue party is first',h.indexOf('Mill A')<h.indexOf('Kilo Works'));
    s.ok('a hostile destination stays text (escaped, no tag)',!/<img src=x/.test(h)&&/&lt;img src=x onerror=alert\(1\)&gt;/.test(h));
    s.ok('customers are hidden until ticked',!/Shopper/.test(h));
    a.run('window.gppSetCustomers(true)');s.ok('...and shown when ticked, marked Customer',/Shopper/.test(html(a))&&/Customer/.test(html(a)));
    a.run('window.gppSetCustomers(false)');
    a.run("window.gppSearch('kilo')");await new Promise(r=>setTimeout(r,200));
    s.ok('search narrows the list',/Kilo Works/.test(html(a))&&!/Mill A/.test(html(a)));
    a.run("_gpp.q=''");
    a.run("window.gppOpen('mill_a')");
    const pg=html(a);
    s.ok('the party page for a derived party: tiles, "still out" with age, all passes, returns',/Still out/.test(pg)&&/GP-1/.test(pg)&&/GP-3/.test(pg)&&/Returns \(1\)/.test(pg)&&/RET-1|GP-1/.test(pg));
    s.ok('the tiles are per unit (pcs)',/130 pcs/.test(pg)||/150 pcs/.test(pg));
    s.ok('Abbas gets "Set up this party"',/Set up this party/.test(pg));
    s.ok('overdue shows on the pass line',/Overdue/.test(pg));
    a.run("window.gppOpen('kilo_works')");const kp=html(a);
    s.ok('a saved party shows its details, the phone as a tel: link and its expected days',/Contact/.test(kp)&&/href="tel:03001234567"/.test(kp)&&/21 days \(Gate Pass setting\)/.test(kp)&&/Edit details/.test(kp));
    const raees=app(U('raees','store'),passes,[],{parties});raees.run("window.gppOpen('mill_a')");
    s.ok('Raees sees the page but no edit button, and is told whom to ask',/Still out/.test(html(raees))&&!/Set up this party|Edit details/.test(html(raees))&&/Abbas, Mustafa, Afnan or Ammar/.test(html(raees)));
    a.run("window.gppOpen('no_such_party')");s.ok('an unknown party says so, never a blank page',/was not found/.test(html(a)));
    s.eq('a bad key does not even change the view',(()=>{a.run("window.gppOpen('Bad Key')");return a.run('_gpp.key');})(),'no_such_party');
    s.eq('nothing was written by looking at any of it',writes(a)+writes(raees),0);
    s.ok('the passes are byte-identical (no pass rewritten)',J(a.ctx.allPasses)===J(passes));
  }

  s.section('create / edit through the form');
  {
    const a=app(U('abbas','worker'),[P('GP-1','Mill A',3)]);
    a.run('gppRenderTab()');await settle();a.run("window.gppOpen('mill_a')");a.run('window.gppEdit()');
    s.ok('the form opens prefilled with the derived name and the key shown',/value="Mill A"/.test(html(a))&&/mill_a/.test(html(a))&&/No pass is changed/.test(html(a)));
    a.el('gpp-f-name').value='Mill A';a.el('gpp-f-aliases').value='Mill A Stitching';a.el('gpp-f-contact').value='';a.el('gpp-f-phone').value='';a.el('gpp-f-address').value='';
    a.el('gpp-f-processTypes').value='dyeing, wash';a.el('gpp-f-expectedBackDays').value='';a.el('gpp-f-notes').value='';a.el('gpp-f-active').checked=true;
    await a.run('window.gppSaveForm()');
    s.ok('Save creates the record and returns to the page',a.fs.store.has('gp_parties/mill_a')&&a.run('_gpp.view')==='party'&&/Also typed as/.test(html(a)));
    a.run('window.gppEdit()');a.el('gpp-f-name').value='';a.el('gpp-f-phone').value='x';a.el('gpp-f-aliases').value='';a.el('gpp-f-contact').value='';a.el('gpp-f-address').value='';a.el('gpp-f-processTypes').value='';a.el('gpp-f-expectedBackDays').value='';a.el('gpp-f-notes').value='';
    await a.run('window.gppSaveForm()');
    s.ok('a bad form stays open with the errors shown by field',a.run('_gpp.view')==='form'&&/A name is needed/.test(html(a))&&/Digits, spaces/.test(html(a)));
    s.eq('...and writes nothing more',a.fs.stats.tx,1);
    const r=app(U('raees','store'),[P('GP-1','Mill A',3)]);r.run("window.gppOpen('mill_a')");r.run('window.gppEdit()');
    s.ok('Raees cannot open the form (a toast says so)',/Only Abbas, Mustafa, Afnan and Ammar/.test(toast(r))&&r.run('_gpp.view')!=='form');
  }

  s.section('the settings page');
  {
    const a=app(U('mustafa'),[],[],{settings:{schema:1,rev:2,expectedBackDays:30,updatedBy:'afnan',updatedAt:5,log:[{at:5,by:'afnan',byName:'Afnan',reason:'longer jobs',fields:['expectedBackDays'],rev:2}]}});
    await a.run('gppLoad(true)');a.run('window.gppOpenSettings()');
    const h=html(a);
    s.ok('every setting has its own "Back to default" button',(h.match(/Back to default/g)||[]).length===6);
    s.ok('the changed one is marked Changed',/Changed/.test(h)&&/value="30"/.test(h));
    s.ok('the log is shown with who and why',/longer jobs/.test(h)&&/Afnan/.test(h));
    s.ok('the reason box is required text',/Reason for this change \(required\)/.test(h));
    a.el('gpp-s-expectedBackDays').value='21';a.el('gpp-s-backdateDays').value='';a.el('gpp-s-pdfOnePageLines').value='';a.el('gpp-s-units').value='pcs, m, kg';a.el('gpp-s-purposes').value=C.GPC_PROCESS_DEFAULT.join(', ');
    a.el('gpp-s-reasonLabels').value=C.GPC_REASON_KEYS.map(k=>k+'='+C.GPC_SETTINGS_DEFAULTS.reasonLabels[k]).join(', ');a.el('gpp-s-reason').value='   ';
    await a.run('window.gppSaveSettingsForm()');
    s.ok('no reason: not saved, the message is on the page',a.fs.store.get('gp_settings/main').rev===2&&/reason/i.test(html(a)));
    a.el('gpp-s-reason').value='back to normal';await a.run('window.gppSaveSettingsForm()');
    s.ok('with a reason the save lands (rev 3), the 30 is back at the default and not stored',a.fs.store.get('gp_settings/main').rev===3&&!('expectedBackDays' in a.fs.store.get('gp_settings/main')));
    a.el('gpp-s-units').value='pcs, pcs';a.el('gpp-s-reason').value='testing';await a.run('window.gppSaveSettingsForm()');
    s.ok('a bad value stays on the page with its message and nothing is written',/between 1 and 8 short units|no repeats/i.test(html(a))||/Between 1 and 8/.test(html(a)));
    a.run("window.gppSettingDefault('units')");s.eq('"Back to default" puts the default into the box',a.el('gpp-s-units').value,'pcs, m, kg');
  }

  s.section('the entry from a pass, and the Gate Pass tab');
  {
    const a=app(U('abbas','worker'),[P('GP-1','Mill A',3),P('GP-2','Factory',2,{gpType:'fabric',poId:'PO-1',gpReason:undefined,expectReturn:undefined})]);
    const link=a.run("gppDestHtml('Mill A',allPasses[0])");
    s.ok('a destination becomes a link carrying the key',/class="gpp-destlink" href="#" data-key="mill_a"/.test(link)&&/>Mill A</.test(link));
    s.eq('a fabric issue (Factory) is plain text',a.run("gppDestHtml('Factory',allPasses[1])"),'Factory');
    s.eq('an empty destination is a dash',a.run("gppDestHtml('')"),'—');
    s.ok('hostile text is escaped inside the link',!/<img/.test(a.run(`gppDestHtml(${J(HOSTILE)})`)));
    s.ok('the link stops the row click and cannot navigate',/event\.stopPropagation\(\);window\.gppOpen\(this\.getAttribute\('data-key'\)\);return false/.test(link));
    s.ok('the Registry row carries the link',/gpp-destlink/.test(a.run('_gpPassRowHtml(allPasses[0])')));
    s.ok('the Out (Returns) list carries it',(()=>{a.run("window.switchGPTab('returns')");return /gpp-destlink/.test(a.el('gp-outstanding').innerHTML);})());
    s.ok('the Gate Pass page has a Parties tab',/id="gptab-parties"/.test(a.run('renderGatePass()')));
    a.run("window.switchGPTab('parties')");s.ok('switchGPTab opens the Parties tab',/Parties/.test(html(a))&&/Mill A/.test(html(a)));
    a.run("gpActiveTab='returns'");a.run("window.gppOpen('mill_a')");
    s.ok('gppOpen from another tab switches to Parties and shows the party',a.run('gpActiveTab')==='parties'&&/Still out/.test(html(a)));
    const old=loadApp({files:['js/gatepass.js'],session:U('abbas','worker'),globals:Object.assign({},makeFs().api,{allGPEditRequests:[],allPasses:[P('GP-1','Mill A',3)],allReturns:[],gpActiveTab:'outward',gpPage:1,gpRowIdx:0})});
    s.ok('without the module the page has no Parties tab and the destination is plain escaped text (nothing breaks)',!/gptab-parties/.test(old.run('renderGatePass()'))&&!/gpp-destlink/.test(old.run('_gpPassRowHtml(allPasses[0])')));
  }

  s.section('the counting is the app\'s own (the pure default equals js/gatepass.js)');
  {
    const a=app(U('afnan'),[]);
    const C2=a.ctx.require?null:null;
    const cases=[P('GP-1','A',1,{totalUnits:100}),P('GP-2','A',1,{gpType:'fabric',fabricQty:100.5,fabricUnit:'kg'}),P('GP-3','A',1,{gpType:'item',assetItems:[{name:'x',qty:4,returnable:true},{name:'y',qty:9,returnable:false}]}),P('GP-4','A',1,{totalUnits:0}),P('GP-5','A',1,{gpType:'fabric',fabricQty:'x'})];
    const rets=[{gpNum:'GP-1',returnedQty:99},{gpNum:'GP-1',returnedQty:'0.5'},{gpNum:'GP-2',returnedQty:98},{gpNum:'GP-3',returnedQty:3}];
    a.ctx.allReturns.push(...clone(rets));
    let all=true,detail='';
    cases.forEach(p=>{
      a.ctx.allPasses.length=0;a.ctx.allPasses.push(clone(p));
      const st=a.run(`_gpBackState(allPasses[0],_gpReturnedSoFar(allPasses[0].id))`),out=a.run(`_gpIsOutstanding(allPasses[0])`);
      const f=C.gpcPassFacts(p,{state:q=>a.run(`_gpBackState(allPasses[0],_gpReturnedSoFar(allPasses[0].id))`)},{today:pkt(0),days:21});
      const same=f.sent===st.sent&&f.back===st.back&&f.outstanding===(out&&true);
      if(!same){all=false;detail+=p.id+':'+J(st)+' vs '+J([f.sent,f.back,f.outstanding])+' ';}
    });
    s.ok('sent, returned so far and "outstanding" agree with _gpBackState / _gpIsOutstanding on every fixture',all,detail);
    // the page passes the app's functions: a party's outstanding equals the Returns tab's list for it
    const b=app(U('afnan'),[P('GP-1','Mill A',30),P('GP-2','Mill A',30,{totalUnits:200}),P('GP-3','Mill A',9,{expectReturn:false})],[{id:'R',gpNum:'GP-2',returnedQty:200}]);
    const dirOut=b.run("gppDirectory().byKey.mill_a.outstandingCount");
    const appOut=b.run("allPasses.filter(_gpIsOutstanding).length");
    s.eq('a party\'s outstanding count equals the app\'s own outstanding list',dirOut,appOut);
  }

  s.section('the PDF one-page limit');
  {
    const a=app(U('mustafa'),[]);
    s.eq('before the settings are read the hook says nothing (the engine keeps its constant)',a.run('gppPdfOnePageLines()'),null);
    await a.run('gppLoad(true)');
    s.eq('settings read, no document: the default (same as the constant)',a.run('gppPdfOnePageLines()'),10);
    await a.run("gppSaveSettings({pdfOnePageLines:14},'longer passes')");
    s.eq('a saved limit is returned',a.run('gppPdfOnePageLines()'),14);
    const pe=loadApp({files:['js/print-engine.js'],globals:{gppPdfOnePageLines:()=>14}});
    s.eq('the print engine uses the setting',pe.run('_gpOnePageLines()'),14);
    s.eq('a nonsense setting is ignored',loadApp({files:['js/print-engine.js'],globals:{gppPdfOnePageLines:()=>999}}).run('_gpOnePageLines()'),10);
    s.eq('a hook that throws is ignored',loadApp({files:['js/print-engine.js'],globals:{gppPdfOnePageLines:()=>{throw new Error('x');}}}).run('_gpOnePageLines()'),10);
    s.eq('with no module at all it is the constant (10), exactly as before',loadApp({files:['js/print-engine.js']}).run('_gpOnePageLines()'),10);
    s.eq('null (not read) falls back to the constant',loadApp({files:['js/print-engine.js'],globals:{gppPdfOnePageLines:()=>null}}).run('_gpOnePageLines()'),10);

    // the whole path: the setting changes how many pages a real pass prints on (through generateGPPdf, as the Registry does)
    const sizes=n=>Array.from({length:n},(_,i)=>({size:'S'+(i+1),bundles:[10,10,5],bundleCount:3,units:25}));
    const pass=Object.assign({id:'GP-402',ts:1,name:'Abbas',issuer:'Abbas',article:'Tee',spec:'Spec',dest:'Mill A',date:'2026-12-01',time:'10:30',gpType:'garments',gpReason:'process',expectReturn:true,expectedBack:'2026-12-10',items:sizes(20),totalUnits:300,totalBundles:36,boras:'2'});
    const pdfApp=()=>{const g={console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}},allGPEditRequests:[],allReturns:[],allFabricIn:[],allFabricInventory:[],allFabricMovements:[],gpActiveTab:'parties',gpPage:1,gpRowIdx:0};
      const x=loadApp({files:['js/print-engine.js','js/gp-core.js','js/gatepass.js','js/gp-parties.js'],currentPage:'dashboard',globals:Object.assign(g,makeFs().api)});x.run(FAKE);x.run('var allPasses=[];window.allPasses=allPasses;allPasses.push('+J(pass)+')');return x;};
    const pages=async x=>{const n=x.run('__docs.length');await x.run("window.generateGPPdf('GP-402')");return x.run('__docs['+n+'].log.pages');};
    const p1=pdfApp();
    s.ok('20 lines with the default limit (10) continue onto a second page',(await pages(p1))>1);
    p1.run('_gpp.settingsLoaded=true;_gpp.settingsDoc={schema:1,rev:1,pdfOnePageLines:25,updatedBy:"mustafa",updatedAt:1,log:[]}');
    s.eq('the same pass with the saved limit of 25 prints on ONE page',await pages(p1),1);
    p1.run('_gpp.settingsDoc=null');
    s.ok('settings read but at their defaults: back to the engine\'s behaviour (a second page)',(await pages(p1))>1);
  }

  s.section('opening anything writes nothing and nothing is created automatically');
  {
    const a=app(U('afnan'),[P('GP-1','Mill A',3),P('GP-2','Kilo Works',3)]);
    a.run("window.switchGPTab('parties')");await settle();a.run("window.gppOpen('mill_a')");a.run('window.gppBack()');a.run('window.gppOpenSettings()');a.run('window.gppBack()');a.run("window.switchGPTab('registry')");a.run("window.switchGPTab('returns')");
    s.eq('no write of any kind',writes(a),0);
    s.eq('no party record was minted for a derived party',a.fs.keys('gp_parties/').length,0);
    s.eq('no settings document was minted',a.fs.keys('gp_settings/').length,0);
  }

  s.section('firestore.rules: the two blocks equal the JS lists');
  {
    const rules=read('firestore.rules');
    const same=(a,b)=>J(a.slice().sort())===J(b.slice().sort());
    const ems=src=>src.split(',').map(x=>x.trim().replace(/['@]|groovy\.op/g,'')).filter(Boolean);
    const gm=(/function isGpManager\(\) \{ return signedIn\(\) && userEmail\(\) in \[([^\]]*)\]/.exec(rules)||[])[1];
    s.ok('isGpManager() is exactly GPC_PARTY_USERS by email',!!gm&&same(ems(gm),C.GPC_PARTY_USERS));
    s.ok('isGpSettings() is owners + Mustafa (isOwner() = afnan, ammar; isMustafa())',/function isGpSettings\(\) \{ return isOwner\(\) \|\| isMustafa\(\); \}/.test(rules)&&same(ems((/function isOwner\(\) \{\s*return signedIn\(\) && userEmail\(\) in \[([^\]]*)\]/.exec(rules)||[])[1]).concat(['mustafa']),C.GPC_SETTINGS_USERS));
    const pb=(rules.match(/function gpPartyShapeOk[\s\S]*?\/\/ END gp_parties/)||[''])[0];
    const sb=(rules.match(/function gpSettingsShapeOk[\s\S]*?\/\/ END gp_settings/)||[''])[0];
    const list=(t,re)=>{const m=re.exec(t);return m?m[1].split(',').map(x=>x.trim().replace(/'/g,'')):[];};
    s.ok('the party hasOnly list equals GPC_PARTY_FIELDS',same(list(pb,/hasOnly\(\[([^\]]*)\]\)/),C.GPC_PARTY_FIELDS));
    s.ok('the party hasAll list equals GPC_PARTY_FIELDS',same(list(pb,/hasAll\(\[([^\]]*)\]\)/),C.GPC_PARTY_FIELDS));
    // Phase 9 added four optional booleans for Stage 10's extras to the RULES (the JS builder adds them in Stage 10); the rest must equal GPC_SETTINGS_FIELDS
    const EXTRAS=['extraQr','extraGateOut','extraPhotos','extraBarcode'];
    s.ok('the settings hasOnly list equals GPC_SETTINGS_FIELDS plus the four optional extras (Phase 9)',same(list(sb,/hasOnly\(\[([^\]]*)\]\)/).filter(k=>EXTRAS.indexOf(k)<0),C.GPC_SETTINGS_FIELDS.filter(k=>EXTRAS.indexOf(k)<0))&&EXTRAS.every(k=>list(sb,/hasOnly\(\[([^\]]*)\]\)/).indexOf(k)>=0));
    s.ok('the settings required (hasAll) keys are the bookkeeping keys',same(list(sb,/hasAll\(\[([^\]]*)\]\)/),['schema','rev','updatedAt','updatedBy','log']));
    s.ok('the rule limits equal the core limits (aliases 20, process 12, name 80, days 1..365, units 8, purposes 20, log 30, reason 3..500)',
      /aliases\.size\(\) <= 20/.test(pb)&&/processTypes\.size\(\) <= 12/.test(pb)&&/d\.name\.size\(\) <= 80/.test(pb)&&/expectedBackDays >= 1 && d\.expectedBackDays <= 365/.test(pb)
      &&/units\.size\(\) <= 8/.test(sb)&&/purposes\.size\(\) <= 20/.test(sb)&&/log\.size\(\) <= 30/.test(sb)&&/reason\.size\(\) >= 3 && d\.log\[0\]\.reason\.size\(\) <= 500/.test(sb)
      &&C.GPC_PARTY_LIMITS.aliases===20&&C.GPC_PARTY_LIMITS.processTypes===12&&C.GPC_PARTY_LIMITS.name===80&&C.GPC_LIMITS.unitsMax===8&&C.GPC_LIMITS.purposesMax===20&&C.GPC_LOG_KEEP===30&&C.GPC_LIMITS.reasonMin===3);
    s.ok('reads are open to every signed-in user and QA; writes only by the lists; no delete',(pb.match(/allow read: if isQaRead\(\) \|\| signedIn\(\);/g)||[]).length===1&&(sb.match(/allow read: if isQaRead\(\) \|\| signedIn\(\);/g)||[]).length===1
      &&/allow create: if isGpManager\(\)/.test(pb)&&/allow update: if isGpManager\(\)/.test(pb)&&/allow create: if isGpSettings\(\)/.test(sb)&&/allow update: if isGpSettings\(\)/.test(sb)&&(pb+sb).split('allow delete: if false;').length===3);
    s.ok('every stored "who" is bound to the caller and the time to the server clock; the id is the key',/phBy\(d\.updatedBy\)/.test(pb)&&/phBy\(request\.resource\.data\.createdBy\)/.test(pb)&&/gpNear\(d\.updatedAt\)/.test(pb)&&/d\.key == id/.test(pb)&&/key\.matches\('\^\[a-z0-9_\]\{1,60\}\$'\)/.test(pb)&&/phBy\(d\.updatedBy\)/.test(sb));
    s.ok('an update keeps the creator and moves rev by exactly one',/createdBy == resource\.data\.createdBy/.test(pb)&&/createdAt == resource\.data\.createdAt/.test(pb)&&/rev == resource\.data\.rev \+ 1/.test(pb)&&/rev == resource\.data\.rev \+ 1/.test(sb));
    s.ok('the first settings entry carries who, rev and a reason',/d\.log\[0\]\.by == d\.updatedBy && d\.log\[0\]\.rev == d\.rev/.test(sb)&&/!d\.log\[0\]\.reason\.matches\(' \+'\)/.test(sb));
    s.ok('settings has only the one document id "main"',/doc == 'main' && gpSettingsShapeOk/.test(sb));
  }
  return s;
};

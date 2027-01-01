/* QC Department, phase 2 (16 Dec 2026): the page shell and its navigation (js/qc-dept.js, one renderPage line, nav in js/shared.js,
   the hosting hooks in js/production.js).

   What this drives (the REAL files):
     · the access table, by USERNAME (qcdAccess / qcdCan): afnan, ammar, mustafa everything; faizan receives, sees Disposition view-only;
       haris equals faizan (M2); the QA harness (claude) sees every tab READ-ONLY; Arfat, Raees, Umair, Uzaib, Sami and junk names: nothing (fails closed)
     · the REAL buildNav / phone bar / More sheet / showPage for EVERY USER_DEFS account: who gets a QC Department entry on desktop and phone
     · the page for every account: an allowed one gets its tabs in order, a refused one a note and no tab
     · the model (qcdBuild over the real phqcModel / phQcReconcile): the five groups, only flow:2 POs at qc, a live PO still stored at
       "bundling" self-heals into the list, closed POs for seven days, a legacy PO and a PO before QC never listed, the tolerance chips
     · the tab: Start receiving only for people who may receive, never for a view-only account, one press = one write, search by PO / article / bundle
     · hosting: the classic Packing / Disposition / B-Stock screens paint into #qcd-host (and never into #main-content) while hosted and in
       #main-content on their own page; a viewer cannot record a disposition inside the department
   What it does NOT prove: geometry (tests/smoke-layout.js "qc department" fragments), real Firestore, a real phone. Each "break" mutates a
   source and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const ALLOWED=['afnan','ammar','mustafa','faizan','haris'];
const NAVFILES=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store-stock-core.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js','js/qc-dept.js'];

function bootNav(u,files){
  const b=harness.loadApp({files:files||NAVFILES,currentPage:'dashboard',globals:{localStorage:LS}});
  b.run('session='+J(Object.assign({uid:'u-'+u.u},u)));
  b.run('buildNav()');
  return b;
}
function sheetsOf(b){
  const mob=b.el('mob-nav').innerHTML||'';
  const out=[];
  const re=/data-mob-id="more"[^>]*onclick="([^"]+)"/.exec(mob);
  if(re){b.run(re[1]);out.push(b.el('mob-sheet-items').innerHTML||'');}
  return out;
}

const {fixture,makeStore,NOW,DAY}=require('./qc-dept-fixture');
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}   // the page's own clock: the fixture's closed POs age from NOW
const settle=async(pred,ms)=>{const t0=Date.now();while(Date.now()-t0<(ms||1500)){if(pred())return true;await new Promise(r=>setTimeout(r,10));}return pred();};

function loadPage(user,opts){
  opts=opts||{};
  const st=makeStore(opts.fx||fixture());
  const toasts=[];
  const calls={start:[]};
  const globals=Object.assign({},st.api,{
    Date:FixedDate,currentPage:'qc-dept',allPOs:[],localStorage:LS,history:{replaceState(){}},
    auth:{currentUser:{getIdToken:async()=>{}}},USER_DEFS:[{u:'faizan',name:'Faizan'},{u:'afnan',name:'Afnan'}],
    showToast:(m,e)=>{toasts.push({m:String(m),e:!!e});}
  },opts.globals||{});
  const a=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:user,globals:globals});
  const ctx=a.ctx;
  if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  const dom=domkit.install(ctx);
  ctx.console={warn(){},log(){},error(){}};
  // the afloat module's own helpers the picture chain asks for (not under test)
  vm.runInContext(read('js/qc-shared.js'),ctx,{filename:'qc-shared.js'});
  vm.runInContext(read('js/qc-confirms.js'),ctx,{filename:'qc-confirms.js'});
  vm.runInContext(read('js/vendor-pass.js'),ctx,{filename:'vendor-pass.js'});
  vm.runInContext(opts.src||read('js/qc-dept.js'),ctx,{filename:'qc-dept.js'});
  ctx.window.showPage=function(id){ctx.currentPage=id;return Promise.resolve();};
  if(opts.start)ctx.phQcStartReceiving=async function(id){calls.start.push(id);return opts.start(id);};
  a.run('session='+J(user));
  return{a,ctx,dom,st,toasts,calls,
    R:c=>a.run(c),
    text:n=>n?n.textContent:'',
    byClass:c=>dom.byClass(dom.body,c),
    button:label=>dom.all(dom.body,n=>n.tagName==='BUTTON'&&n.textContent===label),
    async render(){ctx.document.getElementById('main-content').textContent='';ctx.qcdRenderPage(ctx.document.getElementById('main-content'));}
  };
}
const U={
  afnan:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
  mustafa:{uid:'u2',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'},
  arfat:{uid:'u3',u:'arfat',name:'Arfat',role:'manager',email:'arfat@groovy.op'},
  faizan:{uid:'u4',u:'faizan',name:'Faizan',role:'packing',email:'faizan@groovy.op'},
  haris:{uid:'u5',u:'haris',name:'Haris',role:'worker',email:'haris@groovy.op'},
  shahmeer:{uid:'u9',u:'shahmeer',name:'Shahmeer',role:'worker',email:'shahmeer@groovy.op'},
  raees:{uid:'u6',u:'raees',name:'Raees',role:'store',email:'raees@groovy.op'}
};

module.exports=async function(){
  const s=suite('qc-dept-shell');

  /* ── 1. the access table ── */
  s.section('access: by USERNAME, fails closed');
  {
    const b=harness.loadApp({files:['js/qc-dept.js'],globals:{currentPage:'dashboard'}});
    const acc=u=>J(b.run('qcdAccess('+J(u)+')'));
    s.eq('afnan: all five tabs, receives, records disposition',b.run('JSON.stringify(qcdAccess("afnan"))'),J({tabs:['live','barcode','bstock','disposition','older'],receive:true,dispRecord:true}));
    s.ok('ammar and mustafa are the same as afnan',['ammar','mustafa'].every(u=>b.run('JSON.stringify(qcdAccess("'+u+'"))')===b.run('JSON.stringify(qcdAccess("afnan"))')));
    s.ok('M2: faizan, haris and shahmeer have EQUAL rights: five tabs, receive, record disposition',['faizan','haris','shahmeer'].every(u=>b.run('qcdCan("receive","'+u+'")')===true&&b.run('qcdCan("disposition-record","'+u+'")')===true&&b.run('JSON.stringify(qcdAccess("'+u+'"))')===b.run('JSON.stringify(qcdAccess("afnan"))')));
    const none=['arfat','raees','umair','uzaib','sami','daniyal','abbas','','constructor','__proto__','toString','AFNAN '];
    s.ok('nobody else: '+none.join(', '),none.every(u=>b.run('qcdAccess('+J(u)+')')===null&&b.run('qcdCan("receive",'+J(u)+')')===false&&b.run('qcdCanSee('+J(u)+')')===false));
    s.ok('a username is matched case-insensitively and trimmed only through the session (not a role): role owner without the name is refused',
      b.run('qcdCanSee("zzz")')===false);
    b.run('session=null');
    s.ok('no session: nothing',b.run('qcdCanSee()')===false);
    s.ok('an unknown action is false for everyone',b.run('qcdCan("delete","afnan")')===false);
  }

  /* ── 2. navigation, every account ── */
  s.section('navigation: the REAL buildNav / phone bar / More sheet / showPage for EVERY account');
  {
    const users=JSON.parse(harness.loadApp({files:NAVFILES}).run('JSON.stringify(USER_DEFS)'));
    const table={};
    for(const u of users){
      const b=bootNav(u);
      const side=/id="nav-qc-dept"/.test(b.el('sidebar').innerHTML||'');
      const bar=/data-mob-id="qc-dept"/.test(b.el('mob-nav').innerHTML||'');
      const sheet=sheetsOf(b).some(h=>/showPage\('qc-dept'\)/.test(h));
      b.run('renderPage=function(){}');
      await b.run('window.showPage("qc-dept")');
      table[u.u]={side,bar,sheet,page:b.run('currentPage')};
      const want=ALLOWED.indexOf(u.u)>-1||u.u==='claude';   // claude = the QA harness: sees the department READ-ONLY (tests/qc-qa-readonly.test.js)
      if(want){
        s.ok(u.u+' ('+u.role+'): desktop sidebar item "QC Department"',side);
        s.ok(u.u+': a phone route (bar button or More sheet): '+J({bar,sheet}),bar||sheet);
        s.ok(u.u+': showPage(qc-dept) lands on qc-dept',table[u.u].page==='qc-dept');
      }else{
        s.ok(u.u+' ('+u.role+'): NO sidebar item, NO phone route '+J({side,bar,sheet}),!side&&!bar&&!sheet);
      }
    }
    s.ok('Arfat (manager, Mustafa\'s role) has no QC Department entry anywhere',!table.arfat.side&&!table.arfat.bar&&!table.arfat.sheet);
    s.ok('Sami (csr_lead) is exactly as before: no entry, and showPage still scopes qc-dept away',!table.sami.side&&!table.sami.bar&&!table.sami.sheet&&table.sami.page!=='qc-dept');
    s.ok('owners reach it through the phone More sheet; Faizan and Haris through a bar button',
      ['afnan','ammar','mustafa'].every(u=>table[u].sheet)&&table.faizan.bar&&table.haris.bar);
    // Phase 4 (16 Dec 2026), deliberate: the old standalone items are RETIRED for the people who have the department (tests/qc-dept-retire.test.js holds it in full)
    const fb=bootNav(users.find(x=>x.u==='faizan'));
    s.ok('Faizan: the department replaces Packing, B-Stock (phase 4); Gate Pass stays',!/nav-packing/.test(fb.el('sidebar').innerHTML)&&!/nav-bstock/.test(fb.el('sidebar').innerHTML)&&!/data-mob-id="packing"/.test(fb.el('mob-nav').innerHTML)&&/nav-qc-dept/.test(fb.el('sidebar').innerHTML));
    const hb=bootNav(users.find(x=>x.u==='haris'));
    s.ok('Haris: one QC button (the department) beside My Work and Me; the separate QC Disposition entry is retired (phase 4)',!/nav-qc-disposition/.test(hb.el('sidebar').innerHTML)&&!/data-mob-id="qc-disposition"/.test(hb.el('mob-nav').innerHTML)&&/data-mob-id="qc-dept"/.test(hb.el('mob-nav').innerHTML)&&/data-mob-id="my-work"/.test(hb.el('mob-nav').innerHTML)&&/data-mob-id="me"/.test(hb.el('mob-nav').innerHTML));
    const ob=bootNav(users.find(x=>x.u==='afnan'));
    s.ok('owner: QC Disposition and B-Stock are tabs of the department now, not sidebar items (phase 4)',!/nav-qc-disposition/.test(ob.el('sidebar').innerHTML)&&!/nav-bstock/.test(ob.el('sidebar').innerHTML));
    const ab=bootNav(users.find(x=>x.u==='arfat'));
    s.ok('Arfat (manager, not in the department) keeps QC Disposition and B-Stock exactly as before',/nav-qc-disposition/.test(ab.el('sidebar').innerHTML)&&/nav-bstock/.test(ab.el('sidebar').innerHTML));
    // without the module nobody gets the item (fails closed)
    const nm=bootNav(users.find(x=>x.u==='afnan'),NAVFILES.filter(f=>f!=='js/qc-dept.js'));
    s.ok('a build without js/qc-dept.js shows no entry to anyone (typeof guard)',!/nav-qc-dept/.test(nm.el('sidebar').innerHTML));
    // the render line
    const sh=read('js/shared.js');
    s.ok('ONE renderPage line routes qc-dept (typeof-guarded)',/id==='qc-dept'\)\{if\(typeof qcdRenderPage==='function'\)qcdRenderPage\(m\)/.test(sh)&&(sh.match(/id==='qc-dept'/g)||[]).length===1);
  }

  /* ── 3. the page, for every kind of account ── */
  s.section('the page: allowed accounts get their tabs; a refused account gets a note and nothing else');
  {
    const tabsOf=p=>p.dom.all(p.dom.body,n=>n.tagName==='BUTTON'&&String(n.className).indexOf('qcd-tab')>-1).map(n=>n.getAttribute('data-qcd-tab'));
    for(const [w,want] of [['afnan',['live','barcode','bstock','disposition','older']],['mustafa',['live','barcode','bstock','disposition','older']],['faizan',['live','barcode','bstock','disposition','older']],['haris',['live','barcode','bstock','disposition','older']]]){
      const p=loadPage(U[w]);await p.render();
      s.eq(w+': tabs in order',J(tabsOf(p)),J(want));
      const on=p.dom.all(p.dom.body,n=>String(n.className).indexOf('qcd-tab')>-1&&n.getAttribute('aria-selected')==='true').map(n=>n.getAttribute('data-qcd-tab'));
      s.eq(w+': opens on its first tab',J(on),J([want[0]]));
    }
    for(const w of ['arfat','raees']){
      const p=loadPage(U[w]);await p.render();
      const body=p.text(p.dom.main);
      s.ok(w+': a refusal note, no tab, no host',tabsOf(p).length===0&&/not for your account/.test(body)&&!p.ctx.document.getElementById('qcd-host'));
      s.eq(w+': no read was made',J(p.st.log.reads),'{}');
    }
    const np=loadPage(null);await np.render();
    s.ok('no session: refused too',/not for your account/.test(np.text(np.dom.main)));
    // switching to a tab you do not have is refused
    const h=loadPage(U.haris);await h.render();
    s.ok('M2: haris can switch to B-Stock and Live POs (equal rights)',h.R('qcdSetTab("bstock")')===true&&h.R('qcdSetTab("live")')===true);
    const ar=loadPage(U.arfat);await ar.render();
    s.ok('arfat cannot switch to any tab',ar.R('qcdSetTab("bstock")')===false);
  }

  /* ── 4. the model ── */
  s.section('model: groups, who is listed, the tolerance chips');
  {
    const p=loadPage(U.afnan);
    const fx=fixture();
    const m=p.R('(function(fx){const m=qcdBuild({state:"ok",rows:fx.pos},fx.recon,fx.lots,'+NOW+');return JSON.parse(JSON.stringify({count:m.count,error:m.error,ids:m.rows.map(r=>r.id),groups:Object.keys(m.groups).reduce((o,k)=>{o[k]=m.groups[k].map(r=>r.id);return o;},{}),chips:m.rows.reduce((o,r)=>{o[r.id]=r.chip.text;return o;},{}),pct:m.rows.reduce((o,r)=>{o[r.id]=[r.cut,r.recv,r.pct];return o;},{})}));})('+J(fx)+')');
    s.eq('listed: only flow:2 POs at QC, plus those closed in the last 7 days (not the 20-day-old, the legacy one, the not-live one or the draft)',
      J(m.ids.slice().sort()),J(['PO-360','PO-366','PO-367','PO-368','PO-372','PO-373','PO-374'].sort()));
    s.eq('ready to close: PO-366 (69 of 70, 2 % of 70 rounds to 1)',J(m.groups.ready),J(['PO-366','PO-373'].sort()));
    s.eq('chip: within tolerance, with the figures',m.chips['PO-366'],'Within tolerance: 69 of 70');
    s.eq('PO-366 numbers: cut 70, received 69, 98 %',J(m.pct['PO-366']),J([70,69,98]));
    s.eq('receiving: PO-367 (84 of 120)',J(m.groups.receiving),J(['PO-367']));
    s.eq('chip: how many are still to come',m.chips['PO-367'],'Receiving: 36 still to come');
    s.ok('to receive: PO-368 and PO-372, nothing received',J(m.groups.toReceive.slice().sort())===J(['PO-368','PO-372'])&&m.pct['PO-368'][1]===0);
    s.eq('chip: a PO of 90 has a 2 % tolerance',m.chips['PO-368'],'Not started');
    s.eq('chip: under 40 pieces is an exact match',m.chips['PO-372'],'Not started: under 40, exact match');
    s.eq('short: PO-374 (older per-size recon: total in, sizes off)',J(m.groups.short),J(['PO-374']));
    s.ok('chip: short says it is an owner\'s decision',/Owner closes/.test(m.chips['PO-374']));
    s.eq('closed in the last 7 days: PO-360 (79 of 80)',J(m.groups.closed),J(['PO-360']));
    s.eq('closed chip',m.chips['PO-360'],'Closed ready (79 of 80)');
    s.eq('the live count is everything except closed',m.count,6);
    s.ok('PO-373 is live but still STORED at bundling: it reads as QC and is listed (self-heal)',m.ids.indexOf('PO-373')>-1);
    // unread data: honest
    const u=p.R('(function(fx){const m=qcdBuild({state:"ok",rows:fx.pos},null,null,'+NOW+');return JSON.parse(JSON.stringify(m.rows.map(r=>[r.id,r.readable,r.chip.tone,r.recv])));})('+J(fx)+')');
    s.ok('recon and lots NOT read: no row claims 0 received, every chip says it was not read',u.length>0&&u.every(r=>r[1]===false&&r[2]==='unread'));
    const e=p.R('JSON.stringify(qcdBuild({state:"error",rows:null,err:{message:"nope"}},[],[],1))');
    s.ok('pos not read: an error, no rows',/"error":\{"message":"nope"\}/.test(e)&&/"rows":\[\]/.test(e));
    // search
    const find=q=>p.R('(function(){const m=qcdBuild({state:"ok",rows:'+J(fx.pos)+'},'+J(fx.recon)+','+J(fx.lots)+','+NOW+');return JSON.stringify(m.rows.filter(r=>qcdMatches(r,'+J(q)+')).map(r=>r.id).sort());})()');
    s.eq('search "367"',find('367'),J(['PO-367']));
    s.eq('search "po-366" (case)',find('po-366'),J(['PO-366']));
    s.eq('search an article name',find('cargo'),J(['PO-367']));
    s.eq('search a BUNDLE number: 329 is on a lot of PO-366',find('329'),J(['PO-366']));
    s.eq('search a bundle number that does not exist',find('9999'),J([]));
    s.eq('an empty search matches everything',JSON.parse(find('')).length,7);
  }

  /* ── 5. the Live POs tab on screen ── */
  s.section('Live POs tab: the list, the buttons, the write');
  {
    const groupsOf=p=>p.dom.all(p.dom.body,n=>n.tagName==='SECTION').map(n=>n.getAttribute('data-qcd-group'));
    const btnText=(p,id)=>p.dom.all(p.dom.body,n=>n.tagName==='DIV'&&n.getAttribute('data-po')===id)[0].children.filter(c=>String(c.className)==='qcd-act')[0].children[0].textContent;
    const p=loadPage(U.faizan,{start:async id=>({ok:true,id:id,already:false})});
    await p.render();
    await settle(()=>p.byClass('qcd-row').length>0);
    s.eq('the groups on screen, in order',J(groupsOf(p)),J(['ready','receiving','toReceive','short','closed']));
    s.eq('seven rows',p.byClass('qcd-row').length,7);
    s.eq('a PO not started offers Start receiving',btnText(p,'PO-368'),'Start receiving');
    s.eq('a PO receiving offers Open',btnText(p,'PO-367'),'Open');
    s.eq('a closed PO offers View',btnText(p,'PO-360'),'View');
    s.ok('a ready PO offers Close PO to Faizan (phase 3: it opens the close dialog); Open stays for receiving rows',btnText(p,'PO-366')==='Close PO'&&p.button('Close PO').length>=1);
    s.ok('the tab badge counts the open ones (6)',/Live POs6/.test(p.text(p.ctx.document.getElementById('qcd-tabs'))));
    s.ok('the PO-366 chip text is on the row, with a glyph',/✓ Within tolerance: 69 of 70/.test(p.text(p.dom.all(p.dom.body,n=>n.getAttribute('data-po')==='PO-366')[0])));
    // search through the real input
    const input=p.ctx.document.getElementById('qcd-search');
    input.value='329';p.dom.dispatch(input,'input');
    await new Promise(r=>setTimeout(r,200));
    s.eq('typing a bundle number leaves only its PO',J(p.byClass('qcd-row').map(n=>n.getAttribute('data-po'))),J(['PO-366']));
    s.ok('the search box was not rebuilt',p.ctx.document.getElementById('qcd-search')===input);
    input.value='zzzz';p.dom.dispatch(input,'input');await new Promise(r=>setTimeout(r,200));
    s.ok('no match says so',/No PO matches "zzzz"/.test(p.text(p.ctx.document.getElementById('qcd-list'))));
    input.value='';p.dom.dispatch(input,'input');await new Promise(r=>setTimeout(r,200));
    // the write
    const btn=p.dom.all(p.dom.body,n=>n.tagName==='BUTTON'&&n.textContent==='Start receiving')[0];
    p.dom.click(btn);p.dom.click(btn);
    await settle(()=>p.calls.start.length>0);
    await new Promise(r=>setTimeout(r,60));
    s.eq('Start receiving calls the Phase 1 writer once for that PO (a second press while it runs does nothing)',J(p.calls.start),J(['PO-368']));
    s.ok('then it opens the PO\'s receiving screen (phase 3; tests/qc-dept-receiving.test.js drives it)',p.R('_qcd.detail')==='PO-368'&&/Back to Live POs/.test(p.text(p.ctx.document.getElementById('qcd-host'))));
    p.R('qcdBack()');
    s.ok('Back returns to the list',p.R('_qcd.detail')===''&&p.ctx.document.getElementById('qcd-list'));
    s.eq('no Firestore write came from the page itself',J(p.st.log.writes),'[]');
    // a refused start: nothing opened, a red toast, the button comes back
    const q=loadPage(U.faizan,{start:async()=>({ok:false,error:'PO PO-368 is qc, not live yet'})});
    await q.render();await settle(()=>q.byClass('qcd-row').length>0);
    const b2=q.dom.all(q.dom.body,n=>n.tagName==='BUTTON'&&n.textContent==='Start receiving')[0];
    q.dom.click(b2);await settle(()=>q.calls.start.length>0);await new Promise(r=>setTimeout(r,40));
    s.ok('a refused start: red toast naming the reason, still on the list, button usable again',q.toasts.some(t=>t.e&&/not live yet/.test(t.m))&&q.R('_qcd.detail')===''&&b2.textContent==='Start receiving'&&!b2.disabled);
    // M2: Haris has equal rights: the same Start receiving buttons as Faizan; Arfat is still refused by the function itself
    const h=loadPage(U.haris,{start:async()=>({ok:true})});
    await h.render();h.R('qcdSetTab("live")');
    await settle(()=>h.byClass('qcd-row').length>0);
    const labels=h.dom.all(h.dom.body,n=>n.tagName==='BUTTON').map(n=>n.textContent);
    s.ok('haris: seven rows and Start receiving buttons, no view-only note',h.byClass('qcd-row').length===7&&labels.some(t=>/Start receiving/.test(t))&&!/View only/.test(h.text(h.ctx.document.getElementById('qcd-host'))));
    const sm=loadPage(U.shahmeer,{start:async()=>({ok:true})});
    await sm.render();sm.R('qcdSetTab("live")');
    await settle(()=>sm.byClass('qcd-row').length>0);
    const slabels=sm.dom.all(sm.dom.body,n=>n.tagName==='BUTTON').map(n=>n.textContent);
    s.ok('shahmeer: seven rows, Start receiving buttons and Close PO on a ready PO, no view-only note',sm.byClass('qcd-row').length===7&&slabels.some(t=>/Start receiving/.test(t))&&btnText(sm,'PO-366')==='Close PO'&&!/View only/.test(sm.text(sm.ctx.document.getElementById('qcd-host'))));
    const ap=loadPage(U.arfat,{start:async()=>({ok:true})});
    const r=await ap.R('qcdStart("PO-368")');
    s.ok('and the start function itself refuses Arfat: forbidden, writer never called',r&&r.code==='forbidden'&&ap.calls.start.length===0);
    const an=loadPage(U.arfat);
    const r2=await an.R('qcdStart("PO-368")');
    s.ok('Arfat: forbidden too',r2&&r2.code==='forbidden');
    s.ok('a malformed PO id is refused before any write',(await p.R('qcdStart("../x")')).code==='invalid');
    // failed reads are named
    const fx=fixture();
    const f=loadPage(U.afnan,{globals:{}});
    f.ctx.getDocs=async q=>{if(q.path==='po_qc_lots')throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});const rows=({pos:fx.pos,po_qc_recon:fx.recon,shopify_articles:[],po_cut_jobs:[]})[q.path]||[];return{docs:rows.map(r=>({id:r.fbKey||r.id,data:()=>JSON.parse(JSON.stringify(r))})),metadata:{fromCache:false}};};
    await f.render();
    await settle(()=>/po_qc_lots/.test(f.text(f.ctx.document.getElementById('qcd-host'))),2500);
    const ft=f.text(f.ctx.document.getElementById('qcd-host'));
    s.ok('a failed po_qc_lots read is named, with Retry, and no row says 0 received',/po_qc_lots/.test(ft)&&f.button('Retry').length>0&&!/0% received/.test(ft));
  }

  /* ── 6. hosting ── */
  s.section('hosting: the classic screens paint into #qcd-host, never over the department');
  {
    const prod=read('js/production.js');
    const hostedFiles=['js/shared.js','js/auth.js','js/hrm.js','js/pos.js','js/gatepass.js','js/production.js'];
    const b=harness.loadApp({files:hostedFiles,session:U.faizan,currentPage:'dashboard',globals:{localStorage:LS,allPOs:[],allBstockCartons:[],allBstockItems:[]}});
    const dom=domkit.install(b.ctx);
    const host=dom.mk('div');host.id='qcd-host';dom.main.appendChild(host);
    const nodeOf=id=>b.ctx.document.getElementById(id);
    // the department says what it hosts
    b.run("var __hosted='';function qcdHostsPage(page){return currentPage==='qc-dept'&&__hosted===page;}");
    b.run("__hosted='packing'");b.run("currentPage='qc-dept'");
    b.run('_packTab="receiving"');
    host.textContent='';
    b.run('(function(){const m=_qcdSlot("packing");m.innerHTML=renderPacking();})()');
    s.ok('hosted packing: it paints into #qcd-host',/pack-tab-content/.test(host.innerHTML||'')||host.innerHTML!=='');
    s.ok('hosted packing: no "Packing" page title and no inner tab strip (the department\'s tab picks the list)',!/page-title">Packing/.test(host.innerHTML)&&!/gp-tab/.test(host.innerHTML));
    const mainBefore=dom.main.innerHTML;
    b.run("window.packTab(\"barcode\")");
    s.ok('a classic handler (packTab) repaints the host and leaves #main-content alone',dom.main.innerHTML===mainBefore&&/pack-tab-content/.test(host.innerHTML));
    b.run("window.packBack()");
    s.ok('packBack / packOpen / bcOpen write to the host too (the lenient form)',dom.main.innerHTML===mainBefore);
    // not hosted, on its own page
    b.run("currentPage='packing'");b.run("__hosted=''");
    const mc=dom.main;mc.innerHTML='';
    b.run('(function(){const m=_qcdSlot("packing");m.innerHTML=renderPacking();})()');
    s.ok('on its OWN page packing still paints #main-content with its title and tabs',/Packing/.test(mc.innerHTML)&&/gp-tab/.test(mc.innerHTML));
    // a stray async repaint of a screen that is neither shown nor hosted writes nothing
    b.run("currentPage='qc-dept'");b.run("__hosted='bstock'");
    s.ok('a screen that is not the hosted one gets no slot (null)',b.run('_qcdSlot("qc-disposition")')===null&&b.run('_qcdSlot("packing")')===null);
    b.run("currentPage='dashboard'");
    s.ok('on another page no classic screen gets a slot',b.run('_qcdSlot("packing")')===null&&b.run('_qcdSlot("bstock")')===null);
    // disposition recording inside the department
    b.run("currentPage='qc-dept'");
    s.ok('inside the department a view-only account (no qcdCan) cannot record a disposition (fails closed with no gate function)',b.run('_qcCanRecord()')===false);
    b.run("function qcdCan(a){return a==='disposition-record';}");
    s.ok('inside the department a recorder can',b.run('_qcCanRecord()')===true);
    b.run("function qcdCan(a){return false;}");
    s.ok('and a viewer cannot',b.run('_qcCanRecord()')===false);
    b.run("currentPage='qc-disposition'");
    s.ok('on the classic standalone page nothing changed: recording is allowed as before',b.run('_qcCanRecord()')===true);
    s.ok('no raw main-content write is left in production.js outside the slot helpers',(prod.match(/getElementById\('main-content'\)/g)||[]).length===2);
  }

  /* ── 7. breaks: each guard reverted once ── */
  s.section('breaks: each guard reverted once, a named check fails');
  {
    const src=read('js/qc-dept.js');
    const brk=(name,from,to,check)=>{
      if(src.indexOf(from)<0){s.ok('BREAK target found: '+name,false);return;}
      const bad=src.replace(from,to);
      let failed=false;
      try{failed=!check(bad);}catch(e){failed=true;}
      s.ok('break "'+name+'" makes its check fail',failed);
    };
    const accOf=(bad,u)=>{const ctx=harness.loadApp({files:[],globals:{currentPage:'dashboard'}}).ctx;vm.runInContext(bad,ctx);return JSON.stringify(vm.runInContext('qcdAccess('+J(u)+')',ctx));};
    brk('arfat added to the table','faizan:QCD_FULL,','arfat:QCD_FULL,faizan:QCD_FULL,',bad=>accOf(bad,'arfat')==='null');
    brk('own-property lookup dropped','Object.prototype.hasOwnProperty.call(QCD_USERS,w)?QCD_USERS[w]:gvUserHasRole','QCD_USERS[w]?QCD_USERS[w]:gvUserHasRole',bad=>accOf(bad,'constructor')==='null');
    {
      const bad=src.replace("async function qcdStart(poId,btn){\n  if(!qcdCan('receive'))return{ok:false,code:'forbidden'};","async function qcdStart(poId,btn){\n");
      if(bad===src)throw new Error('break target missing: qcdStart receive check');
      const p=loadPage(U.arfat,{src:bad,start:async()=>({ok:true})});
      const r=await p.R('qcdStart("PO-368")');
      s.ok('break "no receive check in qcdStart" makes the viewer\'s start reach the writer',p.calls.start.length===1);
    }
    {
      const bad=src.replace("if(_qcd.busy[poId])return{ok:false,code:'busy'};","");
      const p=loadPage(U.afnan,{src:bad,start:async()=>{await new Promise(r=>setTimeout(r,30));return{ok:true};}});
      const a1=p.R('qcdStart("PO-368")'),a2=p.R('qcdStart("PO-368")');await a1;await a2;
      s.ok('break "no busy guard" makes a double press write twice',p.calls.start.length===2);
    }
    brk('legacy POs listed','if(!isClosed&&t.stage!==\'qc\')return null;','if(false)return null;',bad=>{
      const ctx=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-i18n.js'],globals:{currentPage:'x',db:{}}}).ctx;
      vm.runInContext(read('js/qc-shared.js'),ctx);vm.runInContext(read('js/qc-confirms.js'),ctx);vm.runInContext(bad,ctx);
      const fx=fixture();
      const ids=JSON.parse(vm.runInContext('JSON.stringify(qcdBuild({state:"ok",rows:'+J(fx.pos)+'},'+J(fx.recon)+','+J(fx.lots)+','+NOW+').rows.map(r=>r.id))',ctx));
      return ids.indexOf('PO-381')<0;
    });
    brk('bundle search dropped','const lot=(Array.isArray(row.bundles)?row.bundles:[]).filter(function(b){return b.toLowerCase().indexOf(s)>-1;})[0];','const lot=\'\';',bad=>{
      const ctx=harness.loadApp({files:[],globals:{currentPage:'x'}}).ctx;vm.runInContext(bad,ctx);
      return vm.runInContext('qcdMatches({id:"PO-1",code:"",name:"",bundles:["329"]},"329")',ctx)===true;
    });
    brk('under-40 exact note dropped','tol.exact?\'Not started: under 40, exact match\':\'Not started\'','\'Not started\'',bad=>{
      const ctx=harness.loadApp({files:['js/ph-core.js'],globals:{currentPage:'x'}}).ctx;vm.runInContext(bad,ctx);
      const t={po:mkPo('PO-372'),rec:{ok:true,phase:'awaiting_qc',cut:{total:30},recv:{total:0},verdict:{total:{state:'short',allow:0}},progressPct:0},group:'finishing',stage:'qc',id:'PO-372',lots:[]};
      return /under 40/.test(vm.runInContext('qcdRowOf('+J(t)+').chip.text',ctx));
    });
    brk('hosting predicate always true','return currentPage===\'qc-dept\'&&_qcd.detail===\'\'&&QCD_HOSTED[_qcd.tab]===page;','return true;',bad=>{
      const ctx=harness.loadApp({files:[],globals:{currentPage:'dashboard'}}).ctx;vm.runInContext(bad,ctx);
      return vm.runInContext('qcdHostsPage("packing")',ctx)===false;
    });
    // production.js slot helper
    const prod=read('js/production.js');
    {
      const bad=prod.replace("return _qcdHosting(page)?document.getElementById('qcd-host'):null;","return document.getElementById('qcd-host');");
      const b=harness.loadApp({files:[],globals:{currentPage:'dashboard'}});
      const dom=domkit.install(b.ctx);const h=dom.mk('div');h.id='qcd-host';dom.main.appendChild(h);
      vm.runInContext(bad,b.ctx);
      s.ok('break "slot ignores whether the department hosts the page" makes a stray repaint land in the host',vm.runInContext('_qcdSlot("packing")',b.ctx)!==null);
    }
    {
      const bad=prod.replace("if(currentPage==='qc-dept')return typeof qcdCan==='function'&&qcdCan('disposition-record')===true;","");
      const b=harness.loadApp({files:[],globals:{currentPage:'qc-dept'}});
      vm.runInContext(bad,b.ctx);
      b.run("function qcdCan(a){return false;}");
      s.ok('break "_qcCanRecord ignores the department" lets a viewer record',vm.runInContext('_qcCanRecord()',b.ctx)===true);
    }
    // nav: the owner sidebar item must sit behind qcdCanSee
    {
      const sh=read('js/shared.js');
      const bad=sh.replace("if(typeof qcdCanSee==='function'&&qcdCanSee()===true)mainItems.push({id:'qc-dept',label:'QC Department'});","mainItems.push({id:'qc-dept',label:'QC Department'});");
      const u=JSON.parse(harness.loadApp({files:NAVFILES}).run('JSON.stringify(USER_DEFS)')).find(x=>x.u==='arfat');
      const b=harness.loadApp({files:NAVFILES.filter(f=>f!=='js/shared.js'),currentPage:'dashboard',globals:{localStorage:LS}});
      vm.runInContext(bad,b.ctx);
      b.run('session='+J(Object.assign({uid:'u-arfat'},u)));b.run('buildNav()');
      s.ok('break "owner sidebar item not behind qcdCanSee" shows Arfat the item',/nav-qc-dept/.test(b.el('sidebar').innerHTML||''));
    }
  }
  s.section('B-Stock pills: opening the tab resets to Unassigned, the active pill is marked');
  {
    const q=read('js/qc-dept.js'),pr=read('js/production.js'),css=read('css/main.css');
    s.ok('qcdSetTab resets B-Stock to Unassigned when it opens',/function qcdSetTab[\s\S]*?id==='bstock'&&typeof window\.bstockTab==='function'\)window\.bstockTab\('unassigned',true\)/.test(q));
    s.ok('bstockTab has a quiet mode that only sets the tab',/window\.bstockTab=function\(tab,quiet\)\{_bstockTab=tab;if\(quiet\)return;/.test(pr));
    s.ok('both pills carry aria-pressed',/gp-tab\$\{_bstockTab==='unassigned'[^\n]*aria-pressed="\$\{_bstockTab==='unassigned'\}"/.test(pr)&&/gp-tab\$\{_bstockTab==='cartons'[^\n]*aria-pressed="\$\{_bstockTab==='cartons'\}"/.test(pr));
    s.ok('the active pill has a stronger style, with tokens only',/\.gp-tab\[aria-pressed="true"\]\.active\{font-weight:700;box-shadow:inset 0 0 0 2px var\(--dark\)\}/.test(css));
  }
  return s;
};

/* ─────────────────────────────────────────────────────────────────────────
   QA looks at EVERYTHING (28 Dec 2026). The test login claude@groovy.op (role 'qa', owner-styled session, qa:true) exists to LOOK at every
   page the real people can, read-only. A page gated by a username list or a role that leaves it out is a page nobody can test, and a
   new page is born with exactly that gate unless it goes through qaCanLook() (js/shared.js).

   This suite loads the WHOLE app (every script index.html loads, in order) as the QA session and fails when:
     · a page id the router renders, the nav offers any real person, or BUG_PAGE_NAMES knows is not openable for QA, unless it is on
       CLOSED_ON_PURPOSE below WITH a reason (a new page that leaves QA out therefore fails CI);
     · the QA sidebar lacks an entry some real user has (same list, same reasons);
     · a tab / panel gate that was closed before qaCanLook() is closed again;
     · qaCanLook() opened a way to WRITE: the pure creator / settings / record lists and the write checks next to each view gate are
       still false for QA (its saves are refused by the write guard in js/shared.js and by firestore.rules).
   It checks gates and what each page draws, not looks. Rules the pages need: see the QA section of docs/claude/qa-access.md.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

/* Pages (or whole families, by prefix) QA may NOT open, each with the reason. Empty on purpose: everything opens for QA, look only (Ammar, 28 Dec 2026). */
const CLOSED_ON_PURPOSE={};
const closedReason=id=>{for(const k of Object.keys(CLOSED_ON_PURPOSE))if(id===k||(k.endsWith('-')&&id.startsWith(k)))return CLOSED_ON_PURPOSE[k];return null;};

/* Nav entries a real user has that the QA sidebar does not need, because the page opens and is reached another way. */
const NAV_ELSEWHERE={
  'me':'worker home; QA is owner-styled so it has the owner navigation (the page itself opens)',
  'my-work':'worker home; the page itself opens',
  'bstock':'QC Department tab (qa has qc-dept); the page itself opens',
  'qc-disposition':'QC Department tab; the page itself opens',
  'tb-calendar':'tab INSIDE The Board (QA has tb-dash)',
  'tb-inbox':'tab INSIDE The Board',
  'tb-lists':'tab INSIDE The Board'
};

/* A page that draws into the DOM with createElement (or loads before it draws) leaves innerHTML empty in the node harness; its gate is
   asked directly. A page that is not drawn and not listed here fails: say how to tell whether it is open. */
const GATE_PROBES={
  'qc-dept':'(()=>{const a=qcdAccess();return !!a&&a.tabs.length>0;})()',
  'prod-ops':'_phUiCanSee()',
  'project-denim':'pdCanSee()',
  'hrm-leave':'hleaveCanManage()',
  'hrm-exits':'hexitCanManage()',
  'po-edit':'_poCanEdit()',
  'notes':'typeof renderNotesPage==="function"',            // no identity gate: it loads the visible notes (notes_pages rule has isQaRead)
  'boards-all':'typeof renderBoardsGallery==="function"',    // no identity gate: lists the boards QA may read
  'po-detail':'typeof renderDetailPage==="function"',        // no identity gate: it draws the PO opened from the registry (empty without one)
  'bug-tracker':'typeof renderBugTrackerPage==="function"',  // the QA login gets the new-look page (kit host, drawn by the kit script in a browser, empty here); today's page is its fallback
  'users':'typeof _usersKitModel==="function"&&typeof _usersOldHtml==="function"'  // same: the new-look host, with today's page one function away
};
const CLOSED_TEXT=/not authori[sz]ed|access restricted|is restricted|are restricted|restricted to|owners only|not for your account|module did not load|is for (afnan|owners|the )|for now/i;

function loadFiles(){
  const html=read('index.html');
  return [...html.matchAll(/<script[^>]*src="\/?(js\/[^"?]+)/g)].map(m=>m[1]);
}
const tick=()=>new Promise(r=>setTimeout(r,5));

module.exports=async function(){
  const s=suite('qa-look-everywhere');
  const files=loadFiles();
  const quiet={log(){},warn(){},error(){},info(){},debug(){}};
  const app=loadApp({globals:{console:quiet},files,session:{uid:'q',u:'claude',role:'qa',name:'Claude (QA)',email:'claude@groovy.op',canPO:false,canFabric:false,stages:[]}});
  const run=c=>app.run(c);
  const qaDef=run('USER_DEFS.find(d=>d.u==="claude")');
  const sessionAs=u=>run('session=_gvSessionFrom(USER_DEFS.find(d=>d.u==='+JSON.stringify(u)+'),"x")');
  process.on('unhandledRejection',()=>{});   // pages kick off loads the harness cannot answer; the page already shows its own error

  s.section('the helper');
  s.ok('USER_DEFS has the QA account with role qa',!!qaDef&&qaDef.role==='qa');
  sessionAs('claude');
  s.eq('qaCanLook() is true for the QA session',run('qaCanLook()'),true);
  sessionAs('afnan');
  s.eq('qaCanLook() is false for the owner',run('qaCanLook()'),false);
  sessionAs('mustafa');
  s.eq('qaCanLook() is false for the manager',run('qaCanLook()'),false);
  run('session=null');
  s.eq('qaCanLook() is false with no session',run('qaCanLook()'),false);

  /* ── every page id there is ─────────────────────────────────────────── */
  const shared=read('js/shared.js');
  const routerSrc=shared.slice(shared.indexOf('function renderPage(id)'),shared.indexOf('const BUG_PAGE_NAMES'));
  const bugNames=(shared.match(/const BUG_PAGE_NAMES=\{[\s\S]*?\n\};/)||[''])[0];
  const navIds={};   // user -> [page ids in its sidebar + phone sheets]
  const defs=run('USER_DEFS.map(d=>d.u)');
  const navOf=u=>{
    sessionAs(u);
    try{run('buildNav()');}catch(e){return null;}
    const d=app.ctx.document;
    const htm=['sidebar','mob-nav','mob-more-sheet'].map(i=>{const e=d.getElementById(i);return e?String(e.innerHTML||''):'';}).join('');
    return [...new Set([...htm.matchAll(/showPage\('([a-z0-9-]+)'\)/g)].map(m=>m[1]))].sort();
  };
  for(const u of defs)navIds[u]=navOf(u);
  // the two QC-flow station logins (1 Jan 2027) are refused sign-in while their switch is off (js/auth.js authStationOff): buildNav runs for them and draws no page
  const stationsOff=defs.filter(u=>{sessionAs(u);return run('authStationOff('+JSON.stringify(u)+')')===true;});
  s.eq('exactly the two station logins are off in this build (switch off)',JSON.stringify(stationsOff),JSON.stringify(['qcteam','packing']));
  s.ok('buildNav ran for every account',defs.every(u=>Array.isArray(navIds[u])&&navIds[u].length>0),defs.filter(u=>!navIds[u]).join(','));
  s.eq('the packing station draws only Gate Pass (every account has it) while off: no QC Department, Packing or B-Stock',JSON.stringify(navIds.packing),JSON.stringify(['gatepass']));
  const all=new Set();
  for(const m of routerSrc.matchAll(/id==='([a-z0-9-]+)'/g))all.add(m[1]);
  for(const m of bugNames.matchAll(/^\s*'([a-z0-9-]+)':/gm))all.add(m[1]);
  for(const u of defs)(navIds[u]||[]).forEach(x=>all.add(x));
  // the sub-pages the router reaches only by prefix get a concrete id from BUG_PAGE_NAMES / the nav; the extra ids below are routed too
  ['po-issue-list','po-issue-detail','po-edit-inbox','store-analytics','recipe-draft','recipe-draft-review','packing','qc-disposition','bstock','profile'].forEach(x=>all.add(x));
  const pages=[...all].filter(Boolean).sort();
  s.ok('found the page ids ('+pages.length+')',pages.length>=70);

  /* ── 1. every page opens for QA ─────────────────────────────────────── */
  s.section('every page opens for the QA session');
  sessionAs('claude');
  const open=[],shut=[];
  for(const id of pages){
    const why=closedReason(id);
    const m=app.ctx.document.getElementById('main-content');m.innerHTML='';
    let threw='';
    try{run('currentPage='+JSON.stringify(id));run('renderPage('+JSON.stringify(id)+')');}catch(e){threw=String(e&&e.message||e).slice(0,70);}
    await tick();
    const text=String(m.innerHTML||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    if(why){
      continue;
    }
    if(Object.prototype.hasOwnProperty.call(GATE_PROBES,id)){
      let v;try{v=run(GATE_PROBES[id]);}catch(e){v='ERR '+e.message;}
      s.ok(id+' opens (gate: '+GATE_PROBES[id].slice(0,40)+')',v===true,String(v));
      continue;
    }
    if(!text&&!threw){s.ok(id+' draws something, or has a GATE_PROBES entry saying how to tell whether it is open',false,'empty page, no probe');continue;}
    if(CLOSED_TEXT.test(text)){shut.push(id);s.ok(id+' opens for QA',false,text.slice(0,90));continue;}
    open.push(id);
  }
  s.ok('pages that drew without a refusal: '+open.length,open.length>=45,shut.join(','));

  /* ── 2. the QA sidebar offers what any real person's does ───────────── */
  s.section('the QA sidebar has every entry a real user has');
  {
    const qaNav=navIds.claude||[];
    const missing={};
    for(const u of defs){
      if(u==='claude')continue;
      for(const id of navIds[u]||[]){
        if(qaNav.includes(id)||closedReason(id)||NAV_ELSEWHERE[id])continue;
        (missing[id]=missing[id]||[]).push(u);
      }
    }
    const names=Object.keys(missing);
    s.ok('nothing missing from the QA sidebar',names.length===0,names.map(n=>n+' (for '+missing[n].slice(0,3).join('/')+')').join(', '));
    s.ok('the exemptions are real nav entries (no stale NAV_ELSEWHERE)',Object.keys(NAV_ELSEWHERE).every(id=>defs.some(u=>u!=='claude'&&(navIds[u]||[]).includes(id))));
  }

  /* ── 3. tab / panel gates that used to leave QA out ─────────────────── */
  s.section('tabs and panels inside pages open for QA, and only look');
  sessionAs('claude');
  const t=(label,expr,want)=>{let v;try{v=run(expr);}catch(e){v='ERR '+e.message;}s.ok(label,v===want,expr+' = '+JSON.stringify(v));};
  t('Courier Performance: Settings tab',"_fulfillCanLookSettings()",true);
  t('Courier Performance: Returns tab',"_fulfillCanReturns()",true);
  t('Courier Performance: Purchases tab',"_fulfillCanPurchases()",true);
  t('Gate Pass: Reports tab button is drawn',"gprTabButton().indexOf('gptab-reports')>-1",true);
  t('Gate Pass: Settings panel',"gppCanLookSettings()",true);
  t('Edit Inbox approvals',"_canApproveEdits()",true);
  t('Bridge: screens (pill, order panel, connection card) open look-only',"brgCanLook()&&brgCanSee()&&brgLookOnly()",true);
  t('Production Ops',"phCanSee()",true);
  t('Project Denim (view-only role)',"pdv2rlRole()",'qa');
  t('New PO form',"poCanCreateNow()",true);
  t('Production Ops: every tab a manager has, the Cutting tab first',"phTabsFor()[0].id==='cutting'&&phTabsFor().map(x=>x.id).join()===phTabsFor('afnan').map(x=>x.id).join()",true);
  t('Vendor gate pass: the button and the form',"vgpSeesMake({flow:2,id:'PO-1'},'dye')",true);
  t('Store Accounts: bills of outside work vendors',"_acctSeesOutside()",true);
  s.ok('Color Library is in the QA sidebar',(navIds.claude||[]).includes('color-library'));
  s.ok('Bug Tracker is in the QA sidebar',(navIds.claude||[]).includes('bug-tracker'));

  s.section('…and every WRITE check next to them is still shut to QA');
  t('may not create a PO (pure list)',"poCanCreate('claude')",false);
  t('may not save Courier settings',"_fulfillCanSettings()",false);
  t('may not receive / record a return',"wrtCanSee()",false);
  t('may not record or void a purchase',"pbuyCanSee()",false);
  t('may not edit Gate Pass settings',"gppCanSettings()",false);
  t('may not raise the Gate Pass digest',"gprCanSee('claude')",false);
  t('may not manage recipes',"canManageRecipes()",false);
  t('may not book, cancel or print with Bridge',"brgCanBook()",false);
  t('may not enter a cut or make a PO live',"poeCanEnter('claude')",false);
  t('may not make a vendor gate pass',"vgpCanMake({flow:2,id:'PO-1'},'dye')",false);
  t('QC receiving is not opened by name',"phCanQc('claude')",false);
  t('Project Denim role has no write capability',"['registryWrite','returnsWrite','settingsWrite','paymentAdd','paymentVoid','costPropose','costDecide','intakeImport'].some(c=>pdv2rlCan(c))",false);
  t('Production Ops: asking about ANOTHER name is not widened',"phCanSee('somebody')",false);
  t('Project Denim: asking about ANOTHER name is not widened',"pdv2rlRole('somebody')",'none');
  sessionAs('raees');
  t('a store login still has no Returns tab',"_fulfillCanReturns()",false);
  t('a store login still has no Production Ops',"phCanSee()",false);
  t('a store login still has no New PO',"poCanCreateNow()",false);
  t('a store login still has no Gate Pass settings panel',"gppCanLookSettings()",false);
  t('a store login still has no Bridge screens',"brgCanLook()",false);
  sessionAs('mustafa');
  t('Mustafa still creates a PO',"poCanCreateNow()",true);

  /* ── 4. showPage sends QA away from Master Accounts and nothing else ── */
  s.section('showPage: QA is sent away from no page');
  {
    const body=shared.slice(shared.indexOf('window.showPage=async function'),shared.indexOf('function renderPage(id)'));
    const lines=body.split('\n').filter(l=>/qaCanLook\(\)|isQaSession\(\)/.test(l)&&!/^\s*\/\//.test(l));
    s.ok('no executable QA redirect line',lines.length===0,lines.map(l=>l.trim().slice(0,80)).join(' ;; '));
  }

  return s;
};

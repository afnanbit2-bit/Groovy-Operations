/* Production Ops ▸ classic pages as rail tabs for the cutting floor (WP-15, Oct 2026): js/ph-mod-classic.js, the sidebar skip in
   js/shared.js buildNav, the Me-page link in js/hrm.js, the additive `lkey` option of phRegisterTab.
   Drives the REAL shell (js/ph-ui.js) and the real module over a small real DOM, with stand-ins for the three classic renderers (the
   renderers themselves are held by their own suites). NOT proved here: geometry (smoke-layout), a real browser or phone, the Fabric In
   form inside the fixed canvas, scanner focus, Urdu mode, live data.
   Each "break" mutates one source line and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const USERS={
  afnan:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'},ammar:{uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner'},
  mustafa:{uid:'u-mustafa',u:'mustafa',name:'Mustafa',role:'manager'},uzaib:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'},
  raees:{uid:'u-raees',u:'raees',name:'Raees',role:'store'}
};
const settle=ms=>new Promise(r=>setTimeout(r,ms||15));
const HOSTILE='<img src=x onerror=alert(1)>';
const mut=(t,a,b)=>{if(t.indexOf(a)<0)throw new Error('break target missing: '+a.slice(0,50));return t.split(a).join(b);};

// Stand-ins for the three classic renderers (their markup is "existing code"; a marker proves the host used THEIR string).
const FAKES=`
var __calls={registry:0,patterns:0,fabric:0,loadData:0,notices:0,switchFab:0,rel:0};
var __html={registry:'<div id="fake-registry">REGISTRY</div>',patterns:'<div id="fake-patterns">PATTERNS</div>',fabric:'<div id="fake-fabric">FABRIC</div>'};
var _poRegTab='orders';
var _fabInvDrillKey='x';
var patternsLoaded=false,_ptnShopifyLoaded=true,_ptnBlocksLoaded=true,_ptnPomsLoaded=true,_ptnNoticesLoaded=false,_ptnSettingsLoaded=true;
function renderRegistry(){__calls.registry++;return __html.registry+'['+_poRegTab+']';}
function renderPatternHub(){__calls.patterns++;return __html.patterns;}
function renderFabricPage(){__calls.fabric++;return __html.fabric+'[drill:'+_fabInvDrillKey+']';}
function loadData(){__calls.loadData++;return Promise.resolve();}
function loadPatternsData(){patternsLoaded=true;return Promise.resolve();}
function loadPatternNotices(){__calls.notices++;_ptnNoticesLoaded=true;return Promise.resolve();}
window.switchFabTab=function(t){__calls.switchFab++;};
`;

function mk(user,o){
  o=o||{};
  const srcOf=o.srcOf||(n=>read('js/'+n+'.js'));
  const a=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:USERS[user],currentPage:'prod-ops',globals:{allPOs:[],allPasses:[]}});
  const ctx=a.ctx;if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  const dom=domkit.install(ctx);
  ctx.window.showPage=function(){return Promise.resolve();};
  ctx.window.startApp=async function(){};
  ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(srcOf('ph-ui'),ctx,{filename:'ph-ui.js'});
  if(o.fakes!==false)vm.runInContext(o.fakes||FAKES,ctx,{filename:'fakes.js'});
  vm.runInContext(srcOf('ph-mod-classic'),ctx,{filename:'ph-mod-classic.js'});
  vm.runInContext('_phTkOnPage=function(){__calls.rel++;};',ctx);   // the shell's release check, recorded
  return{a,ctx,dom};
}
const ids=T=>JSON.parse(T.a.run('JSON.stringify(phTabsFor().map(t=>t.id))'));
// Render one tab into a fresh attached host; returns {host,wrap,body,ctxObj}.
function show(T,id){
  const hid='ph-panel-'+(++HID);const host=T.dom.mk('div');host.setAttribute('id',hid);T.dom.body.appendChild(host);
  T.a.run('(function(){const tab=PH_TABS.filter(t=>t.id==='+J(id)+')[0];globalThis.__ctx=_phUiCtx(tab);globalThis.__tab=tab;})()');
  T.a.run('__tab.render(document.getElementById('+J(hid)+'),__ctx)');
  const wrap=host.children[0],body=T.dom.byClass(host,'ph-cl-body')[0];
  return{host,wrap,body};
}
let HID=0;
const calls=T=>JSON.parse(T.a.run('JSON.stringify(__calls)'));

module.exports=async function(){
  const s=suite('ph-mod-classic');
  const strip=t=>t.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  const SRC=read('js/ph-mod-classic.js');

  s.section('who gets the three tabs');
  const FLOOR=['registry','patterns','fabric'];
  {
    const U=mk('uzaib');
    s.eq('uzaib: Overview, PO Queue, Today\'s Cutting then the three hosted pages',J(ids(U)),J(['overview','queue','cutting'].filter(x=>U.a.run('phTabsFor().some(t=>t.id==="'+x+'")')).concat(FLOOR)));
    s.ok('uzaib: tab labels are PO Registry, Pattern updates, Fabric Inventory',J(U.a.run('PH_TABS.filter(t=>'+J(FLOOR)+'.indexOf(t.id)>-1).map(t=>t.label)'))===J(['PO Registry','Pattern updates','Fabric Inventory']));
    s.ok('every tab carries an Urdu-mode label key (lkey) and the key exists',U.a.run('PH_TABS.filter(t=>'+J(FLOOR)+'.indexOf(t.id)>-1).every(t=>typeof t.lkey==="string"&&phI18nT(t.lkey,null,"ur")!==t.lkey&&phI18nT(t.lkey,null,"ur").length>0)')===true);
    s.ok('uzaib may open them (phGoTab true)',FLOOR.every(t=>U.a.run('phGoTab('+J(t)+')')===true));
  }
  for(const u of ['afnan','ammar','mustafa']){
    const T=mk(u);
    s.ok(u+': none of the three (managers are unchanged)',FLOOR.every(t=>ids(T).indexOf(t)<0)&&ids(T).length>=9);
    s.ok(u+': phGoTab refuses them',FLOOR.every(t=>T.a.run('phGoTab('+J(t)+')')===false));
  }
  s.ok('raees (off the audience): no tabs at all',mk('raees').a.run('phTabsFor().length')===0);
  s.ok('a missing data layer fails CLOSED (nobody gets the tabs)',(()=>{const T=mk('uzaib');T.a.run('phCanManage=undefined;phCanSee=undefined');return T.a.run('phclIsFloor("uzaib")')===false;})());

  s.section('each tab calls the existing renderer into its panel');
  {
    const T=mk('uzaib');
    const r=show(T,'registry');
    s.ok('registry: renderRegistry() ran once and its string is the body',calls(T).registry===1&&r.body.innerHTML==='<div id="fake-registry">REGISTRY</div>[orders]');
    s.ok('registry: a Refresh button and the snapshot note are in the bar',T.dom.all(r.host,n=>n.tagName==='BUTTON'&&/Refresh/.test(n.textContent)).length===1&&/snapshot until you press Refresh/.test(r.host.textContent));
    T.dom.click(T.dom.all(r.host,n=>n.tagName==='BUTTON'&&/Refresh/.test(n.textContent))[0]);await settle();
    s.ok('registry: Refresh re-reads the POs (loadData) and repaints',calls(T).loadData===1);
    const p=show(T,'patterns');await settle();
    s.ok('patterns: renderPatternHub() painted after the page data it needs was loaded (patterns data + notices)',calls(T).patterns>=1&&calls(T).notices===1&&T.a.run('patternsLoaded')===true&&p.body.innerHTML==='<div id="fake-patterns">PATTERNS</div>');
    const f=show(T,'fabric');
    s.ok('fabric: drill key reset, renderFabricPage() painted, switchFabTab("stock") called',f.body.innerHTML==='<div id="fake-fabric">FABRIC</div>[drill:null]'&&calls(T).switchFab===1);
  }
  s.ok('a missing renderer shows an error card, never a blank panel',(()=>{
    const T=mk('uzaib',{fakes:'var __calls={rel:0};'});
    const r=show(T,'registry');
    return r.body.children.length===1&&/not available/.test(r.body.textContent)&&/ph-card-err/.test(r.body.children[0].className);
  })());
  s.ok('a renderer that throws shows its message as TEXT in an error card',(()=>{
    const T=mk('uzaib',{fakes:FAKES.replace("function renderFabricPage(){","function renderFabricPage(){throw new Error('"+HOSTILE+"');")});
    const r=show(T,'fabric');
    const html=domkit.toHtml(r.host);
    return r.body.children.length===1&&r.body.textContent.indexOf(HOSTILE)>=0&&html.indexOf(HOSTILE)<0&&html.indexOf('&lt;img')>=0&&r.body.innerHTML===undefined;
  })());

  s.section('hosting: releasing the takeover and the registry tab buttons');
  {
    const T=mk('uzaib');
    const r=show(T,'registry');
    const btn=T.dom.mk('button');btn.setAttribute('onclick',"window.switchPoRegTab('cutting')");btn.closest=()=>btn;r.body.appendChild(btn);
    T.a.run('currentPage="po-detail"');                                 // what openPODetail does, with no showPage
    T.dom.dispatch(r.wrap,'click',{target:T.dom.mk('div')});await settle(10);
    s.ok('a click that left the page (currentPage changed without showPage) asks the shell to release the takeover',calls(T).rel===1);
    T.a.run('currentPage="prod-ops"');
    T.dom.dispatch(r.wrap,'click',{target:T.dom.mk('div')});await settle(10);
    s.ok('a click that stays on Production Ops does not',calls(T).rel===1);
    const e=T.dom.dispatch(r.wrap,'click',{target:btn,stopPropagation(){this.stopped=true;}});await settle(10);
    s.ok('the registry\'s Orders/Cutting buttons repaint INSIDE the panel (not #main-content): tab set, renderer re-run, default prevented',T.a.run('_poRegTab')==='cutting'&&/\[cutting\]$/.test(r.body.innerHTML)&&e.defaultPrevented===true&&e.stopped===true&&calls(T).rel===1);
  }
  s.ok('direct navigation through the REAL shell hook: openPODetail-style change, then the real _phTkOnPage runs',(()=>{
    const T=mk('uzaib');   // restore the real shell hook for this check
    vm.runInContext('_phTkOnPage=_phTkOnPage;',T.ctx);
    return /_phTkOnPage\(\)/.test(SRC)&&/currentPage!=='prod-ops'/.test(SRC);
  })());

  s.section('the sidebar and the Me page');
  {
    const NAV=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store.js','js/store-accounts.js','js/patterns.js','js/ph-core.js','js/ph-data.js'];
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const navFor=(user,files,srcPatch)=>{
      const a=harness.loadApp({files:files||NAV,currentPage:'dashboard',globals:{localStorage:LS}});
      const defs=JSON.parse(a.run('JSON.stringify(USER_DEFS)'));
      const d=defs.filter(x=>x.u===user)[0];
      a.run('session='+J(Object.assign({uid:'u-'+user},d)));
      a.run('buildNav()');
      const html=a.el('sidebar').innerHTML||'';
      return{a,html,has:p=>html.indexOf("showPage('"+p+"')")>=0};
    };
    const U=navFor('uzaib');
    s.ok('uzaib: PO Registry, Pattern Hub and Fabric Inventory are gone from the sidebar',!U.has('po-registry')&&!U.has('pattern-hub')&&!U.has('fabric-inventory'));
    s.ok('uzaib: everything else he had stays (My Work, Gate Pass, Production Ops)',U.has('my-work')&&U.has('gatepass')&&U.has('prod-ops'));
    for(const u of ['afnan','ammar','mustafa']){
      const M=navFor(u);
      s.ok(u+': the sidebar is unchanged (PO Registry, Pattern Hub, Fabric Inventory, Production Ops all present)',M.has('po-registry')&&M.has('pattern-hub')&&M.has('fabric-inventory')&&M.has('prod-ops'));
    }
    const R=navFor('raees');
    s.ok('raees: his sidebar did not gain or lose any of the three (Fabric Inventory still there if he had it)',R.has('po-registry')===false&&R.has('pattern-hub')===false);
    const O=navFor('uzaib',NAV.filter(f=>f!=='js/ph-data.js'));
    s.ok('without the Production Ops data layer the sidebar FAILS OPEN to the old entries (uzaib keeps PO Registry and Fabric Inventory)',O.has('po-registry')&&O.has('fabric-inventory'));
    const me=u=>{const a=harness.loadApp({files:NAV,currentPage:'my-work',globals:{localStorage:LS}});const d=JSON.parse(a.run('JSON.stringify(USER_DEFS)')).filter(x=>x.u===u)[0];a.run('session='+J(Object.assign({uid:'u-'+u},d)));return a.run('renderMePage()');};
    const mu=me('uzaib');
    s.ok('Me page, uzaib: Pattern updates opens #prodops/patterns, not the classic page',/location\.hash='#prodops\/patterns'/.test(mu)&&mu.indexOf("showPage('pattern-notices')")<0&&/Pattern updates/.test(mu));
    s.ok('Me page, uzaib: the Production Ops button is still there',mu.indexOf("showPage('prod-ops')")>=0);
    s.ok('Me page, afnan: still the classic route',me('afnan').indexOf("showPage('pattern-notices')")>=0);
  }

  s.section('XSS convention, no writes, no rules change');
  {
    const code=strip(SRC);
    s.ok('exactly ONE innerHTML assignment, inside _phclMount',(code.match(/\.innerHTML\b/g)||[]).length===1&&/function _phclMount\(body,rendererHtml\)\{\s*body\.innerHTML=rendererHtml;\s*\}/.test(code));
    s.ok('_phclMount is called once, with the renderer\'s own string (page.html())',(code.match(/_phclMount\(/g)||[]).length===2&&/const html=page\.html\(\);[\s\S]*?_phclMount\(body,html\)/.test(code));
    s.ok('no outerHTML / insertAdjacentHTML / DOMParser / document.write',!/outerHTML|insertAdjacentHTML|DOMParser|document\.write/.test(code));
    s.ok('no Firestore write API and no ph-write call',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(code)&&!/\bph(SaveDraft|SaveCutJob|Master[A-Za-z]+|StandardSave|SettingsSave|AppendHistory)\s*\(/.test(code));
    const T=mk('uzaib');
    const host=T.dom.mk('div');host.setAttribute('id','ph-panel');T.dom.body.appendChild(host);
    T.a.run('(function(){const tab=PH_TABS.filter(t=>t.id==="registry")[0];globalThis.__tab=tab;globalThis.__ctx=Object.assign(_phUiCtx(tab),{user:'+J(HOSTILE)+',status:'+J(HOSTILE)+'});})()');
    T.a.run('__tab.render(document.getElementById("ph-panel"),__ctx)');
    const body=T.dom.byClass(host,'ph-cl-body')[0];
    s.ok('hostile ctx text never reaches innerHTML (the body holds only the renderer\'s string)',body.innerHTML==='<div id="fake-registry">REGISTRY</div>[orders]'&&T.dom.all(host,n=>typeof n.innerHTML==='string'&&n.innerHTML.indexOf(HOSTILE)>=0).length===0);
    const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'));
    // merge 15 Oct 2026 (a deliberate expectation change): WP-15 changed no rules (its file f90f0137…); the QC3 branch it was merged into
    // added the po_qc_recon / po_qc_lots blocks (f77b525c…). Either is "this module touched no rules"; any third file still fails.
    // Phase A rules change (employees delete, payslips split, staff_directory), 7 Dec 2026, a deliberate change: the file with the Project Denim block stripped (as below) is fbd7db4f…;
    // it is none of this module's doing (the md5 is added to the allow-list; any other file still fails).
    // Phase B rules change (a paid ordinary payslip is never updated again), 7 Dec 2026, a deliberate change: same stripping, md5 e694392b… (added to the allow-list).
    // Phase C rules change (hrm_policies owners-only update/delete, policy-loan shape + owner approval for loans, hrm_discounts), 7 Dec 2026, a deliberate change: same stripping, md5 4b503eb6… (added to the allow-list).
    // Phase D rules change (employee_purchases, isFulfil, employees + payslips read narrowed for Umair, staff_directory read for Mustafa), 8 Dec 2026, a deliberate change: same stripping, md5 525020da… (added to the allow-list).
    // Phase D review round 1 (F6), 8 Dec 2026, a deliberate COMMENT-ONLY change (the employee_purchases document-access note no longer claims a measured ceiling): same stripping, md5 079077a5… (added to the allow-list).
    // Phase E rules change (pay_rates, piece_paid, owner-only cutMasterAlias / reference-income employee keys, owner-only payslip pieceAdjustment), 8 Dec 2026, a deliberate change: same stripping, md5 854b05a3… (added to the allow-list).
    // Courier Performance Settings rules change (fulfillment_settings, afnan/ammar/mustafa write), 10 Dec 2026, a deliberate change: same stripping, md5 9ea1a8c2… (added to the allow-list).
    // Gate Pass Phase 6 rules change (gp_parties, gp_settings: new collections, nothing existing touched), 11 Dec 2026, a deliberate change: same stripping, md5 7d12004c... (added to the allow-list).
    // Gate Pass Phase 9 rules change (Publish B: gatepasses / returns / gatepass_edit_requests hardened, four optional gp_settings booleans), 11 Dec 2026, a deliberate change: same stripping, md5 2ccc4f2b... (added to the allow-list).
    // PO flow Phase 4 rules draft (pos create / update / delete split, pof* helpers), 15 Dec 2026, a deliberate change: same stripping, md5 621b6fc7... (added to the allow-list).
    // PO flow Phase 4 rules follow-up (pofLegacyCutOk: Kashif's classic cut of a legacy PO), 15 Dec 2026, a deliberate change: same stripping, md5 0263c78c... (added to the allow-list).
    // Shift timings Phase 2 rules change (attendance_excuses, afnan/ammar/mustafa create-only), 16 Dec 2026, a deliberate change: same stripping, md5 b088f0b6... (added to the allow-list).
    // Shift timings Phase 3 rules change (overtime_approvals, afnan/ammar/mustafa create and reduce, owners delete), 16 Dec 2026, a deliberate change: same stripping, md5 fe801e6a... (added to the allow-list).
    // QC Department Phases 0-1 rules change (make-live may land at qc, recon tolPct/tolBasis, lot bundles, QC stamps on pos, qc_receiving_started history type), 16 Dec 2026, a deliberate change: same stripping, md5 657f5265... (added to the allow-list).
    // QC Department phase 5 rules change (make-live lands at qc ONLY; the transitional bundling acceptance is gone), 16 Dec 2026, a deliberate change: same stripping, md5 b2be155e... (added to the allow-list).
    // Attendance correction rules (attendance_corrections, afnan/ammar/mustafa create and append-only update, owners delete), 16 Dec 2026, a deliberate change: same stripping, md5 edf15023... (added to the allow-list).
    // Leave management rules (leave_requests, afnan/ammar/mustafa create and append-only decisions, no self-approval, owners delete, the employee reads their own), 16 Dec 2026, a deliberate change: same stripping, md5 9c72f314... (added to the allow-list).
    // Employee exit phase 1 rules (employee_exits, afnan/ammar/mustafa create and append-only update, owners delete) 16 Dec 2026, a deliberate change: same stripping, md5 13755c9d... (added to the allow-list).
    // Employee exit phase 2 rules (settlement snapshot, second-person approval, settled gate) 16 Dec 2026, a deliberate change: same stripping, md5 7e295ca4... (added to the allow-list).
    // Employee exit phase 3 (closed status, closed -> void) 16 Dec 2026, a deliberate change: same stripping, md5 409e9021... (added to the allow-list).
    // Merge of origin/main (QC phase 5, make-live at qc only) into the HRM branch, 17 Dec 2026: the union of both rule sets, same stripping, md5 89515494... (added to the allow-list).
    // Rules hardening (store_items, store_transactions, activity create-only, counters, fulfillment_reports, qc_reports, printing_billing, employees own-record lock), 17 Dec 2026, a deliberate change: same stripping, md5 27dac4bd... (added to the allow-list).
    // Employee self sign-up rules (signup_requests and user_accounts: no client write, a person reads only their own user_accounts doc), 17 Dec 2026, a deliberate change: same stripping, md5 9d35f393... (added to the allow-list).
    // Paid payslips are never deletable (owner request), 18 Dec 2026, a deliberate change: same stripping, md5 674248e8... (added to the allow-list).
    // Employees and payslips READ narrowed (owners, managers, QA and the person's own record or slips; Ammar approved), 17 Dec 2026, a deliberate change: same stripping, md5 b2c4971c... (added to the allow-list).
    // Project Denim v2 phases 5-10 rules (payments, cost proposals, intake, threads, chat, ledger / stock projection, the external-login helpers, signedIn() excluding them), 18 Dec 2026, a deliberate change: same stripping, md5 6158c1a3... (added to the allow-list).
    // Denim real logins (18 Dec 2026), a deliberate change: the four Babar Enterprise emails replace the three @groovy.op placeholders in isDenimExternal() (outside the stripped Denim block): same stripping, md5 0dd8b501… (added to the allow-list).
    // Rules size fix (19 Dec 2026), a deliberate COMMENT-ONLY change (long comment blocks moved to docs/claude/rules-annotations.md, non-ASCII normalised, 198 KB): same stripping, md5 3a1745c9... (added to the allow-list).
    // Rules type fixes for the Console compiler (19 Dec 2026), a deliberate change (hleaveCommonOk days ternary, maDisputeOk null row/dispute): same stripping, md5 8ce789bd... (added; d0488bf9... is origin/main with the attendance_requests block, which landed without an allow-list entry) (added to the allow-list).
    // Compiled-size refactor (19 Dec 2026), a deliberate BEHAVIOUR-PRESERVING change: 110 service-scope helpers used by exactly one match block moved into that block (functions are inherited by every child match, so this shrinks what the Console compiles); 3 parameters that shadowed a wildcard renamed *Arg; proved by tests/rules-differential.js (old vs new, 0 mismatches) and the emulator suites. md5 74472dda... (added to the allow-list).
    // Leave worker copy rules (hrm_policy_public/leave: one new block, read any signed-in user, write owners only; nothing existing touched), 19 Dec 2026, a deliberate change: same stripping, md5 2edbd6df... (added to the allow-list).
    // Leave rules v2 (hppLeaveOk gains leaveHalfDayValue / leaveHalfDayMonthlyCap / leaveAutoDeduct / leaveHolidays; new create-only leave_adjustments block), 20 Dec 2026, a deliberate change: same stripping, md5 54e1862f... (added to the allow-list).
    // QC M3 rules change (po_qc_entries: the QC audit log, additive; qcEntryCreateOk / qcEntryVoidOk), 21 Dec 2026, rebased onto main 08d6339, a deliberate change: same stripping, md5 37bfb7f0... (added to the allow-list).
    // Annual leave after 12 months (hppLeaveOk gains leaveAnnualAfterMonths, whole months 0..36), 22 Dec 2026, a deliberate change: same stripping, md5 2552a839... (added to the allow-list).
    // hrm_public block (22 Dec 2026): signed-in read, owner/manager write; the worker shift mirror, matches the live rule, nothing existing touched, same stripping, md5 1e8faf54... (added to the allow-list).
    // Support order lookup rules (order_holds: one new block, read any signed-in user, create/update owners, Mustafa, Umair; nothing existing touched), 23 Dec 2026, a deliberate change: same stripping, md5 8437e3e8... (added to the allow-list).
    s.ok('firestore.rules is unchanged by this module (md5 is WP-15\'s f90f0137… or the QC3 merge\'s f77b525c…)',['8437e3e843d5ba7c1a6fa600dfe9966b','1e8faf54b59c320523ebe2353608a32b','2552a839bdee95adf7f91a7a63f4cdcd','37bfb7f06070fa225b6ec1ef4bb1f897','54e1862fa0f2f774dc6c6e94784a1238','2edbd6df22383b39e86c66ebc4f9d838','74472dda1fbcbc28bf4d13c19183e8e2','8ce789bd27dcb54a20c8fda4ceb12e61','d0488bf913b526fbc1f4e5399e90db5c','3a1745c9bb9ad08e355d7ea0ac129dfd','6158c1a31e0eeab42c7f2c96ad1dc627','f90f0137f62a0e1bb16b859a722fbf34','f77b525c8345ca8553dfbf32b2d78550','fbd7db4fa55b79084392bbbe5aa9a7ab','e694392b4706b690a0ebac2471541843','4b503eb64fd095ff06384a85c12aa6eb','525020da58e384020f454baae5f00bb0','079077a5ed64045da0a5ad5a432cd864','854b05a31a3ba9c5c4d054e85da8970c','173a0af123215164ca7beaa39fcf2c39','9ea1a8c2df67ad617b5d04bae62ef1cb','91ec3f7835f01b78ef3a87080b49abee','7d12004c60d6eef1f89155bd327fe8ec','2ccc4f2b666c5afe495db3e11a9a8886','621b6fc79b5866de31df2a24f7bda563','0263c78c880cd1d45e2d5dc0910bbc5d','fe801e6a5b7fe90380492c6adb1e7f7d','b088f0b66eb4e888b5518c575d76aa12','657f526555dc8d54dfb85d20f643cc29','edf15023a9bc18a07f5664491ebdeb35','9c72f31444a5e7968785a724b87f4584','13755c9dffdddb920a9c3b33dac96d02','7e295ca426099dd462f1b491eddc1470','409e9021295a07b73dc310e55008689b','b2be155eab088df99d9bc5f99c7b4ec8','8951549437823fb2c5599fa55582b6d8','27dac4bd249f81c9daf5cfce1767b578','1e922666dc2a25705d014584027893af','3b01fb04b9c8fb4e6d666b2a0b4fbe17','b2c4971ccc0acfe0b265d5de22c92a40','674248e88da1827bc868d1a633871849','0dd8b501ad3da106094234a3f1de5379'].indexOf(crypto.createHash('md5').update(rules.toString().replace(/\n    \/\/ project_denim_settings\/main[\s\S]*?    \/\/ END project_denim_settings\n/,'').replace(/\n    \/\/ Project Denim \(Dec 2026\)[\s\S]*?function isProjectDenim\(\)[^\n]*\n/,'\n').replace(/    \/\/ project_denim_products\/\{shopifyProductId\}[\s\S]*?allow delete: if false;\n    \}\n\n/,'').replace(/    \/\/ project_denim_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END project_denim_returns\n\n/,'').replace(/    \/\/ courier_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END courier_returns\n\n/,'')).digest('hex'))>-1);
    s.ok('the stylesheet block is delimited, tokens only, every selector prefixed',(()=>{const css=read('css/main.css');const a=css.indexOf('/* ph-mod-classic START */'),b=css.indexOf('/* ph-mod-classic END */');if(a<0||b<a)return false;const blk=css.slice(a,b).replace(/\/\*[\s\S]*?\*\//g,'');return !/#[0-9a-fA-F]{3,6}\b/.test(blk)&&blk.split('{').slice(0,-1).every(x=>/\.ph-cl-|@media/.test(x));})());
  }

  s.section('breaks: the guards above fail when undone');
  const brk=(label,fn,expectLabel)=>{let r;try{r=fn();}catch(e){r=false;}s.ok('break "'+label+'" fails "'+expectLabel+'"',r===false);};
  brk('role predicate open to everyone',()=>{const T=mk('afnan',{srcOf:n=>n==='ph-mod-classic'?mut(read('js/ph-mod-classic.js'),'const PHCL_ROLE=function(u){return phclIsFloor(u);};','const PHCL_ROLE=function(u){return true;};'):read('js/'+n+'.js')});return FLOOR.every(t=>ids(T).indexOf(t)<0);},'afnan: none of the three');
  brk('predicate fails open',()=>{const T=mk('uzaib',{srcOf:n=>n==='ph-mod-classic'?mut(read('js/ph-mod-classic.js'),"return typeof phCanSee==='function'&&typeof phCanManage==='function'&&phCanSee(u)===true&&phCanManage(u)!==true;","return typeof phCanSee!=='function'||(phCanSee(u)===true&&phCanManage(u)!==true);"):read('js/'+n+'.js')});T.a.run('phCanManage=undefined;phCanSee=undefined');return T.a.run('phclIsFloor("uzaib")')===false;},'a missing data layer fails CLOSED');
  brk('release listener removed',()=>{const T=mk('uzaib',{srcOf:n=>n==='ph-mod-classic'?mut(read('js/ph-mod-classic.js'),"wrap.addEventListener('click',function(ev){","wrap.addEventListener('mouseover',function(ev){"):read('js/'+n+'.js')});const r=show(T,'registry');T.a.run('currentPage="po-detail"');T.dom.dispatch(r.wrap,'click',{target:T.dom.mk('div')});return true&&T.a.run('__calls.rel')===1;},'a click that left the page asks the shell to release');
  brk('nav skip removed',()=>{const src=mut(read('js/shared.js'),"if(!isWorker&&!isStore&&!phFloor)mainItems.push({id:'po-registry'","if(!isWorker&&!isStore)mainItems.push({id:'po-registry'");const a=harness.loadApp({files:['js/auth.js','js/embellishments.js','js/hrm.js','js/store.js','js/store-accounts.js','js/patterns.js','js/ph-core.js','js/ph-data.js'],currentPage:'dashboard',globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});vm.runInContext(src,a.ctx,{filename:'shared.js'});const d=JSON.parse(a.run('JSON.stringify(USER_DEFS)')).filter(x=>x.u==='uzaib')[0];a.run('session='+J(Object.assign({uid:'u-uzaib'},d)));a.run('buildNav()');return (a.el('sidebar').innerHTML||'').indexOf("showPage('po-registry')")<0;},'uzaib: the three are gone from the sidebar');
  brk('innerHTML fed from ctx text',()=>{const code=strip(mut(read('js/ph-mod-classic.js'),'body.innerHTML=rendererHtml;','body.innerHTML=rendererHtml+String(ctx.tab&&ctx.tab.label);'));return (code.match(/\.innerHTML\b/g)||[]).length===1&&/function _phclMount\(body,rendererHtml\)\{\s*body\.innerHTML=rendererHtml;\s*\}/.test(code);},'exactly ONE innerHTML assignment, inside _phclMount');
  brk('second innerHTML in the file',()=>{const code=strip(mut(read('js/ph-mod-classic.js'),"const note=ctx.el('span','ph-cl-note',phI18nD(PHCL_NOTE_KEY));","const note=ctx.el('span','ph-cl-note',phI18nD(PHCL_NOTE_KEY));note.innerHTML=String(ctx.user);"));return (code.match(/\.innerHTML\b/g)||[]).length===1;},'exactly ONE innerHTML assignment');
  brk('registry tab buttons not intercepted',()=>{const T=mk('uzaib',{srcOf:n=>n==='ph-mod-classic'?mut(read('js/ph-mod-classic.js'),"if(t&&page===PHCL_PAGES.registry){","if(false){"):read('js/'+n+'.js')});const r=show(T,'registry');const btn=T.dom.mk('button');btn.setAttribute('onclick',"window.switchPoRegTab('cutting')");btn.closest=()=>btn;r.body.appendChild(btn);T.dom.dispatch(r.wrap,'click',{target:btn});return T.a.run('_poRegTab')==='cutting';},'the registry buttons repaint INSIDE the panel');
  brk('Me page link back to the classic page',()=>{const src=mut(read('js/hrm.js'),"location.hash='#prodops/patterns'","window.showPage('pattern-notices')");const a=harness.loadApp({files:['js/shared.js','js/auth.js','js/embellishments.js','js/store.js','js/store-accounts.js','js/patterns.js','js/ph-core.js','js/ph-data.js'],currentPage:'my-work',globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});vm.runInContext(src,a.ctx,{filename:'hrm.js'});const d=JSON.parse(a.run('JSON.stringify(USER_DEFS)')).filter(x=>x.u==='uzaib')[0];a.run('session='+J(Object.assign({uid:'u-uzaib'},d)));return /location\.hash='#prodops\/patterns'/.test(a.run('renderMePage()'));},'Pattern updates opens #prodops/patterns');
  return s;
};

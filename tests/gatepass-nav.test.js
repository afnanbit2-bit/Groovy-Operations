/* Gate Pass in the navigation (12 Dec 2026).
   Owner: Gate Pass must be reachable on DESKTOP and PHONE for every profile (the owner's phone More sheet had none). Every USER_DEFS account is driven
   through the REAL buildNav / phone bar / More sheets / Me page / showPage, so a new account is checked by default.
   The one named exception is the QA harness (role 'qa'): not a person, refused every write by the rules, scoped to the Board and Mood Boards. */
'use strict';
const harness=require('./harness');
const {suite}=harness;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const loadApp=o=>harness.loadApp(Object.assign({},o,{globals:Object.assign({localStorage:LS},(o&&o.globals)||{})}));
const J=v=>JSON.stringify(v);
const FILES=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store-stock-core.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js'];   // the last three decide Umair's phone bar (Purchases + More)
const EXCEPT=[];   // 17 Dec 2026: the QA harness sees every page now, Gate Pass included

function boot(u){
  const b=loadApp({files:FILES,currentPage:'dashboard'});
  b.run('session=_gvSessionFrom('+J(u)+',"u-'+u.u+'")');
  b.run('buildNav()');
  return b;
}
// The sheet a phone "More"/"Store" button opens, as HTML (the real opener writes it into #mob-sheet-items).
function sheetsOf(b){
  const mob=b.el('mob-nav').innerHTML||'';
  const out=[];
  const re=/data-mob-id="more"[^>]*onclick="([^"]+)"/.exec(mob);
  if(re){b.run(re[1]);out.push(b.el('mob-sheet-items').innerHTML||'');
    // "Store ›" opens a second sheet from the owner/manager More sheet.
    if(/openStoreSubSheet/.test(out[0])){b.run('window.openStoreSubSheet()');out.push(b.el('mob-sheet-items').innerHTML||'');}}
  return out;
}

module.exports=async function(){
  const s=suite('gatepass-nav');
  const users=JSON.parse(loadApp({files:FILES}).run('JSON.stringify(USER_DEFS)'));
  const table={};

  s.section('every account: desktop sidebar AND a phone route AND showPage lands on gatepass');
  for(const u of users){
    const b=boot(u);
    const side=/id="nav-gatepass"/.test(b.el('sidebar').innerHTML||'');
    const bar=/data-mob-id="gatepass"/.test(b.el('mob-nav').innerHTML||'');
    const sheet=sheetsOf(b).some(h=>/showPage\('gatepass'\)/.test(h));
    b.run('renderMePage=typeof renderMePage==="function"?renderMePage:null');
    const me=/showPage\('gatepass'\)/.test(b.run('renderMePage()')||'');
    // the Me page is a route only where the phone bar carries a Me button
    const meRoute=me&&/data-mob-id="me"/.test(b.el('mob-nav').innerHTML||'');
    b.run('renderPage=function(){}');
    await b.run('window.showPage("gatepass")');
    const lands=b.run('currentPage')==='gatepass';
    table[u.u]={role:u.role,side,bar,sheet,meRoute,lands};
    if(EXCEPT.indexOf(u.u)>-1){
      s.ok(u.u+' (QA harness, deliberate exception): no Gate Pass item, nothing widened',!side&&!bar&&!sheet&&!meRoute);
      s.ok(u.u+': showPage still rewrites gatepass away from the QA scope',!lands);
      continue;
    }
    if(u.role==='denim_partner'){   // Dec 2026 (Denim phase 6): the three external Denim logins are confined to the Denim page
      s.ok(u.u+' (Denim external login, deliberate exception): no Gate Pass item, nothing widened',!side&&!bar&&!sheet&&!meRoute);
      s.ok(u.u+': showPage does not land on gatepass',!lands);
      continue;
    }
    s.ok(u.u+' ('+u.role+'): desktop sidebar has Gate Pass',side);
    s.ok(u.u+' ('+u.role+'): a phone route (bar button, More sheet, or Me page): '+J({bar,sheet,meRoute}),bar||sheet||meRoute);
    s.ok(u.u+' ('+u.role+'): showPage(\'gatepass\') lands on gatepass',lands);
  }

  s.section('the phone More sheet itself (the owner\'s report) lists Gate Pass for the accounts that have a More sheet');
  for(const u of ['afnan','ammar','mustafa','arfat','raees','umair','daniyal','sami']){
    s.ok(u+': More sheet lists Gate Pass',table[u]&&table[u].sheet);
  }
  s.ok('a worker or viewer has no More sheet: the bar button (or, for haris, the Me page) is the route',
    ['abbas','waqas','asghar','zohaib','uzaib'].every(w=>table[w].bar)&&table.haris.meRoute);

  s.section('Umair on a build without the Purchases module: the four-button bar carries Gate Pass itself');
  {
    const a=loadApp({files:FILES.slice(0,6),currentPage:'dashboard'});
    a.run('session='+J(Object.assign({uid:'u-umair'},users.find(x=>x.u==='umair'))));
    a.run('buildNav()');
    s.ok('bar button present',/data-mob-id="gatepass"/.test(a.el('mob-nav').innerHTML||''));
  }

  s.section('the table, for the record');
  s.eq('every non-QA account has a desktop item',J(Object.keys(table).filter(k=>!table[k].side&&EXCEPT.indexOf(k)<0&&table[k].role!=='denim_partner')),'[]');

  s.section('one predicate, no per-surface copies: every surface reads _canSeeGatePass');
  const fs=require('fs');
  const src=fs.readFileSync('js/shared.js','utf8');
  s.ok('the old store-excluding desktop rule is gone',!/if\(!isStore\)mainItems\.push\(\{id:'gatepass'/.test(src));
  s.ok('the main sidebar reads _canSeeGatePass',/if\(_canSeeGatePass\(\)\)mainItems\.push\(\{id:'gatepass'/.test(src));
  s.eq('the predicate is called at 14 or more sites',(src.match(/_canSeeGatePass\(\)/g)||[]).length>=14,true);
  s.eq('CSR scope list carries gatepass',loadApp({files:FILES}).run('CSR_LEAD_PAGES.indexOf("gatepass")>-1'),true);

  s.section('roles whose showPage scope used to rewrite gatepass away now let it through, and nothing else changed');
  for(const [u,other] of [['umair','dashboard'],['daniyal','dashboard'],['saim','dashboard'],['sami','po-registry']]){
    const d=users.find(x=>x.u===u);
    const b=boot(d);
    b.run('renderPage=function(){}');
    await b.run('window.showPage("'+other+'")');
    const was=b.run('currentPage');
    s.ok(u+': an unrelated page is still rewritten (scope intact): '+other+' -> '+was,was!==other);
  }
  return s;
};

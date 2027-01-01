/* Accounts, the one menu entry (js/accounts.js): who gets which part, the old page ids, the lock and the failures of Overview. The screens inside have suites of their own. */
'use strict';
const harness=require('./harness'),J=JSON.stringify;
const FILES=['js/shared.js','js/pos.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store-stock-core.js','js/store.js','js/store-accounts.js','js/ma-core.js','js/vendor-accounts-core.js','js/vendor-accounts-data.js','js/vendor-accounts.js','js/fabric-suppliers-core.js','js/fabric-suppliers.js','js/master-accounts.js','js/accounts.js'];
const OWNER=['over','money','vendors','fabric','store','ledger'];

module.exports=async function(){
  const s=harness.suite('accounts'),eq=(n,a,b)=>s.eq(n,J(a),J(b)),ls={};
  const mk=(u,files,globals)=>{
    const a=harness.loadApp({files:files||FILES,currentPage:'dashboard',globals:Object.assign({localStorage:{getItem:k=>k in ls?ls[k]:null,setItem:(k,v)=>{ls[k]=v;},removeItem:k=>{delete ls[k];}}},globals)});
    a.run(`session=_gvSessionFrom(USER_DEFS.find(x=>x.u==='${u}'),'u-${u}')`);return a;
  };
  const parts=a=>JSON.parse(a.run('JSON.stringify(acnParts().map(p=>p.k))'));

  s.section('one entry, and the parts of each person');
  for(const [u,want] of [['afnan',OWNER],['ammar',OWNER],['claude',OWNER],['mustafa',['vendors','store']],['arfat',['store']],['raees',['store']],['umair',[]],['uzaib',[]],['haris',[]],['sami',[]],['saim',[]]]){
    const a=mk(u);eq(u+': the parts',parts(a),want);
    a.run('buildNav()');const h=a.el('sidebar').innerHTML||'';
    eq(u+': Accounts in the menu',(h.match(/id="nav-accounts"/g)||[]).length,want.length?1:0);
    s.ok(u+': none of the old entries',!/Master Accounts|nav-ma-|nav-acct-|nav-vendor-accounts|nav-fabric-suppliers/.test(h));
    /* the bar shows what the pages themselves would let the person open, nothing more and nothing less */
    eq(u+': as the pages decide',[a.run('maCanSee()===true'),a.run('vnaCanSee()===true'),a.run('fspCanSee()===true'),a.run('_canViewCash()===true')],['over','vendors','fabric','store'].map(k=>want.includes(k)));
  }
  s.ok("Umair's own Accounts is as it was",(a=>{a.run('buildNav()');return/nav-fulfillment-accounts/.test(a.el('sidebar').innerHTML);})(mk('umair',FILES.concat('js/warehouse-sales.js'))));
  eq('a module that did not load is closed',parts(mk('afnan',FILES.filter(f=>!/master-accounts|fabric-suppliers\.js/.test(f)))),['vendors','store']);

  s.section('every page has its place');
  {
    const a=mk('afnan'),P=JSON.parse(a.run('JSON.stringify(ACN_PARTS)')),ids=P.flatMap(p=>p.tabs.flatMap(t=>[t[0]].concat(t[2]||[])));
    eq('no page twice',new Set(ids).size,ids.length);
    const known=JSON.parse(a.run('JSON.stringify(Object.keys(BUG_PAGE_NAMES))')).filter(k=>/^(ma-|acct-)/.test(k)||['accounts','vendor-accounts','fabric-suppliers'].includes(k));
    eq('all pages of the modules are in it',known.filter(k=>!ids.includes(k)),[]);s.ok('... and that is not an empty list',known.length>12,known);
    const go=a=>{a.run('_acnBar=()=>{};const GO=[];window.showPage=id=>GO.push(id)');};
    const m=mk('mustafa');go(m);delete ls['groovy-acn-mustafa'];m.run("window.acnOpen()");m.run("acnShow('acct-vendors')");m.run("window.acnOpen()");m.run("acnShow('ma-ledger')");m.run("window.acnOpen()");
    eq('it opens the first part, then the last one used, never one that is not his',JSON.parse(m.run('JSON.stringify(GO)')),['vendor-accounts','acct-ledger','acct-ledger']);
    const bar=(u,id)=>mk(u).run(`_acnBarHTML(acnParts(),_acnPart('${id}'),'${id}')`);
    s.ok('one part: a title, no tab',!/data-acn|<select/.test(bar('raees','acct-ledger'))&&/Accounts/.test(bar('raees','acct-ledger')));
    s.ok('owner on a holder: Cash and bank is lit, and the way to Overview is there',/data-acn="ma-money" aria-current="page">Cash and bank/.test(bar('afnan','ma-holder'))&&/class="acn-home" data-acn="accounts"/.test(bar('afnan','ma-holder')));
  }

  s.section('Overview');
  {
    const m=mk('mustafa');m.run("const M1={innerHTML:''};acnRenderPage(M1)");s.ok('refuses Mustafa in words',/for Afnan and Ammar/.test(m.run('M1.innerHTML')));
    const a=mk('afnan');a.run("const M1={innerHTML:'x'};maGate=()=>false;acnRenderPage(M1)");eq('locked: nothing is written',a.run('M1.innerHTML'),'x');
    const block=(a,k)=>a.run(`_acnBlockHTML(_ACN_BLOCKS.find(b=>b.k==='${k}'))`);
    for(const k of ['money','vendors','fabric','store'])s.ok(k+': not read yet is no figure',!/Rs/.test(block(a,k))&&/Reading/.test(block(a,k)));
    a.run("_acn.fail.store='No internet.'");s.ok('a failed read says so, with Try again and no figure',/No internet/.test(block(a,'store'))&&/data-acn-again="store"/.test(block(a,'store'))&&!/Rs/.test(block(a,'store')));
    s.ok('no total of all parts, and one line says why',/no total of all parts/.test(a.run('_ACN_WHY')));
  }
  return s;
};

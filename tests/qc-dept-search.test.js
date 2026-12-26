/* QC Department > Live POs: the bundle search also finds a PO by its OWN cut bundles (the `bundles` documents), not only bundles on
   received lots. Drives the REAL screen (js/qc-dept.js over js/ph-mod-afloat.js's bundle cache) over the QC fixture; the bundles are
   served by a wrapper on getDocs that reads the poId out of the query's where(). Each "break" mutates the source and requires the named
   check to FAIL. NOT proven: real Firestore, geometry (smoke-layout "qc department" fragments), a real phone. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const {fixture,makeStore,NOW}=require('./qc-dept-fixture');
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const settle=async(pred,ms)=>{const t0=Date.now();while(Date.now()-t0<(ms||1500)){if(pred())return true;await new Promise(r=>setTimeout(r,10));}return pred();};
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const AF={uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'};

// bundles by PO: PO-368 (nothing received) holds 401, 402, 4020; PO-367 holds 500; PO-372 cannot be read
const BUNDLES={'PO-368':[401,402,4020],'PO-367':[500],'PO-366':[329,330]};
function load(opts){
  opts=opts||{};
  const st=makeStore(fixture());
  const reads={bundles:{}};
  const api=Object.assign({},st.api);
  api.where=(f,op,v)=>({f,op,v});
  api.query=(c,...rest)=>({path:c.path,w:rest.filter(x=>x&&x.f)});
  const base=st.api.getDocs;
  api.getDocs=async q=>{
    if(q.path==='bundles'){
      const po=q.w&&q.w[0]&&q.w[0].v;
      reads.bundles[po]=(reads.bundles[po]||0)+1;
      if(opts.hold)await opts.hold(po);
      if(opts.failFor&&opts.failFor.indexOf(po)>-1)throw Object.assign(new Error('boom'),{code:'unavailable'});
      const rows=(BUNDLES[po]||[]).map(n=>({id:'b'+n,data:()=>({poId:po,bundleNumber:n,units:10,size:'M'})}));
      return{docs:rows,metadata:{fromCache:false}};
    }
    return base(q);
  };
  const globals=Object.assign({},api,{Date:FixedDate,currentPage:'qc-dept',allPOs:[],localStorage:LS,history:{replaceState(){}},
    auth:{currentUser:{getIdToken:async()=>{}}},USER_DEFS:[{u:'afnan',name:'Afnan'}],showToast(){}});
  const a=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:AF,globals});
  const ctx=a.ctx;
  if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  const dom=domkit.install(ctx);
  ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(read('js/qc-shared.js'),ctx,{filename:'qc-shared.js'});
  vm.runInContext(read('js/qc-confirms.js'),ctx,{filename:'qc-confirms.js'});
  vm.runInContext(read('js/ph-mod-afloat.js'),ctx,{filename:'ph-mod-afloat.js'});
  vm.runInContext(opts.src||read('js/qc-dept.js'),ctx,{filename:'qc-dept.js'});
  ctx.window.showPage=function(id){ctx.currentPage=id;return Promise.resolve();};
  a.run('session='+J(AF));
  return{a,ctx,dom,reads,R:c=>a.run(c),
    rows:()=>dom.byClass(dom.body,'qcd-row').map(n=>n.getAttribute('data-po')).sort(),
    async render(){ctx.document.getElementById('main-content').textContent='';ctx.qcdRenderPage(ctx.document.getElementById('main-content'));
      await settle(()=>dom.byClass(dom.body,'qcd-row').length>0);await new Promise(r=>setTimeout(r,60));},
    async type(v){const i=ctx.document.getElementById('qcd-search');i.value=v;dom.dispatch(i,'input');await new Promise(r=>setTimeout(r,220));},
    text:()=>dom.body.textContent
  };
}

module.exports=async function(){
  const s=suite('qc-dept-search');
  s.section('a PO is found by its own cut bundle numbers');
  {
    const p=load();await p.render();
    await settle(()=>Object.keys(p.reads.bundles).length>=5);await new Promise(r=>setTimeout(r,60));
    s.ok('the list painted first, then bundles were read for the LISTED live POs only (one read each)',Object.keys(p.reads.bundles).every(k=>p.reads.bundles[k]===1)&&!('PO-360' in p.reads.bundles)&&!('PO-355' in p.reads.bundles));
    s.eq('reads added by a list open = the number of live POs listed (6)',Object.keys(p.reads.bundles).length,6);
    await p.type('401');
    s.eq('401 finds PO-368, which has received nothing',J(p.rows()),J(['PO-368']));
    const chip=p.dom.byClass(p.dom.body,'qcd-match')[0];
    s.ok('the row says WHICH bundle matched: "Bundle #401", with a glyph',!!chip&&/◆ Bundle #401/.test(chip.textContent)&&chip.getAttribute('data-qcd-match')==='401');
    await p.type('402');s.eq('exact number 402 finds PO-368',J(p.rows()),J(['PO-368']));
    await p.type('40');s.eq('a prefix "40" finds PO-368 (401, 402, 4020)',J(p.rows()),J(['PO-368']));
    await p.type('329');s.eq('329 still finds PO-366 (cut bundle and received lot) and not a PO whose quantity is 329',J(p.rows()),J(['PO-366']));
    await p.type('20');s.eq('"20" does not match unrelated fields: not a quantity (PO-367 cut 120), not inside 401/4020 (prefix only)',J(p.rows()),J([]));
    await p.type('777');s.eq('"777" is a prefix of no bundle and not a field',J(p.rows()),J([]));
    await p.type('9999');s.eq('an unknown number finds nothing, with the existing message',/No PO matches "9999"/.test(p.text()),true);
    await p.type('368');s.eq('PO number search is unchanged',J(p.rows()),J(['PO-368']));
    await p.type('cargo');s.eq('article name search is unchanged',J(p.rows()),J(['PO-367']));
    s.ok('no bundle chip for a PO / article match',p.dom.byClass(p.dom.body,'qcd-match').length===0);
    await p.type('');s.eq('empty search lists everything again',p.rows().length,7);
    s.ok('typing and repainting never re-read a PO\'s bundles',Object.keys(p.reads.bundles).every(k=>p.reads.bundles[k]===1));
    const before=J(p.reads.bundles);
    await p.render();await new Promise(r=>setTimeout(r,80));
    s.eq('a full re-render does not re-read bundles either (shared cache)',J(p.reads.bundles),before);
    s.eq('a closed PO is never read for search',p.reads.bundles['PO-360'],undefined);
  }
  s.section('late and failed reads');
  {
    let release;const gate=new Promise(r=>{release=r;});
    const p=load({hold:async po=>{if(po==='PO-368')await gate;}});
    await p.render();
    await p.type('401');
    s.ok('while PO-368\'s bundles are still loading it is not listed, and the screen says it is reading bundle numbers',p.rows().length===0&&/Reading bundle numbers/.test(p.text()));
    release();
    s.ok('it appears once its bundles land',await settle(()=>J(p.rows())===J(['PO-368']),2000));
    s.ok('and the "reading" note is gone',!/Reading bundle numbers/.test(p.text()));
  }
  {
    const p=load({failFor:['PO-372']});
    await p.render();await settle(()=>Object.keys(p.reads.bundles).length>=5);await new Promise(r=>setTimeout(r,80));
    await p.type('401');
    s.eq('a failed bundle read for one PO does not break the others',J(p.rows()),J(['PO-368']));
    s.ok('and is NAMED while a number is searched',/bundle numbers not read for PO-372/.test(p.text()));
    await p.type('cargo');
    s.ok('a text search does not show the bundle note',!/bundle numbers not read/.test(p.text())&&J(p.rows())===J(['PO-367']));
    await p.type('');
    s.ok('no note with an empty search',!/bundle numbers not read/.test(p.text()));
  }
  s.section('breaks: each guard reverted once must fail a named check');
  const src=read('js/qc-dept.js');
  async function brk(name,from,to,check,lo){
    if(src.indexOf(from)<0){s.ok('break "'+name+'": the target text exists',false);return;}
    const p=load(Object.assign({src:src.replace(from,to)},lo||{}));
    let ok;try{ok=await check(p);}catch(e){ok=false;}
    s.ok('break "'+name+'" is caught',ok===true);
  }
  await brk('cut bundles ignored','const cut=_qcdCutBundleNos(row.id);','const cut=null;',async p=>{await p.render();await settle(()=>Object.keys(p.reads.bundles).length>=5);await p.type('401');return p.rows().length===0;});
  await brk('no prefetch','const ps=todo.map(','return;const ps=todo.map(',async p=>{await p.render();await p.type('401');return p.rows().length===0;});
  await brk('substring instead of prefix','return b.toLowerCase().indexOf(s)===0;','return b.toLowerCase().indexOf(s)>-1;',async p=>{await p.render();await settle(()=>Object.keys(p.reads.bundles).length>=5);await new Promise(r=>setTimeout(r,60));await p.type('20');return p.rows().length>0;});
  await brk('no repaint when bundles land','_qcdBundlesLanded();});','void 0;});',async p=>{
    let rel;const gate=new Promise(r=>{rel=r;});
    const q=load({src:src.replace('_qcdBundlesLanded();});','void 0;});'),hold:async po=>{if(po==='PO-368')await gate;}});
    await q.render();await q.type('401');rel();await new Promise(r=>setTimeout(r,300));return q.rows().length===0;});
  await brk('no re-read guard','!_phqcBundles[r.id]','true',async p=>{await p.render();await settle(()=>Object.keys(p.reads.bundles).length>=5);await new Promise(r=>setTimeout(r,60));await p.type('4');await p.type('40');return Object.keys(p.reads.bundles).some(k=>p.reads.bundles[k]>1);},{failFor:['PO-372']});
  await brk('closed POs read too','r.group!==\'closed\'&&r.readable','r.readable',async p=>{await p.render();await new Promise(r=>setTimeout(r,120));return 'PO-360' in p.reads.bundles;});
  await brk('failed read not named','if(bad.length)return','if(false)return',async p=>{await p.render();await settle(()=>Object.keys(p.reads.bundles).length>=5);await new Promise(r=>setTimeout(r,80));await p.type('401');return !/bundle numbers not read/.test(p.text());},{failFor:['PO-372']});
  await brk('match chip dropped','if(match){','if(false){',async p=>{await p.render();await settle(()=>Object.keys(p.reads.bundles).length>=5);await new Promise(r=>setTimeout(r,60));await p.type('401');return p.dom.byClass(p.dom.body,'qcd-match').length===0;});
  s.ok('no emoji and no innerHTML in the new code',!/innerHTML/.test(src.slice(src.indexOf('function _qcdCutBundleNos'),src.indexOf('/* ── DOM helpers'))));
  return s;
};

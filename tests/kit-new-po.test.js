/* New PO in the new look (kit screens 'NewPO' and 'NewPOList', task 14): the end of js/po-new.js (_ponKit...) without a page. Off by default; the model the screen draws from says the same as the
   checks of today's form; what is typed and pressed on the screen changes the same form; every press the screen sends is one that _ponPress knows; the screen itself only draws.
   The drawing, the focus, the dialogs and the same save from both forms: tests/e2e/po-new-kit.e2e.js. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT}=require('./harness');
const old=require('./po-new.test.js');
const J=JSON.stringify,read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

module.exports=async function(){
  const s=suite('kit-new-po'),eq=(a,b,n)=>s.eq(n,J(a),J(b)),ok=(v,n,d)=>s.ok(n,!!v,d);
  const src=read('js/po-new.js'),tsx=read('ui-kit/src/screens/po/NewPO.tsx'),list=read('ui-kit/src/screens/po/NewPOList.tsx'),sug=read('js/po-suggest.js'),mount=read('js/kit-mount.js');

  s.section('off by default');
  ok(!/NewPO/.test(mount),'nobody is on the list in js/kit-mount.js');
  {const a=old._boot();eq(a.run('_ponKitWant()'),false,'no kit on the page: today\'s form');
   a.ctx.kitEnabled=()=>false;eq(a.run('_ponKitWant()'),false,'switched off: today\'s form');
   a.ctx.kitEnabled=k=>k==='NewPO';eq(a.run('_ponKitWant()'),true,'switched on: the kit form');
   a.run('_ponKitFell=true');eq(a.run('_ponKitWant()'),false,'the kit did not load: today\'s form for the rest of the visit');}

  s.section('the model');
  const a=old._boot(),pon={dataset:{},classList:{contains:()=>false,toggle(){}}};
  a.ctx.document.getElementById=k=>k==='pon'?pon:null;
  await a.mine();a.ctx.__art=Object.assign({},old._ART,{work:{printing:{vendor:'V1'}}});
  a.run('_plibD={P:{},art:{GP001:__art},shop:{},season:{},sea:{list:null},tg:{lists:{}},trims:{},sold:{}};_plibM=null;getProductCatalog=()=>[];_ponDraw=()=>{};_ponKit={errs:{},draw(){},go(){}};_ponS=ponBlank("t")');
  const K={waits:{},errs:{},round:{pics:0,chart:0},msg:null,ask:null,toast:null},vm=()=>{a.ctx.__K=K;return a.run('_ponKitVm(__K)');};
  {const v=vm();eq([v.view,Object.keys(v).includes('qty')],['list',false],'before a product is picked it draws no form');}
  a.run('_ponS.on=true;_ponS.code="GP001";ponPick(_ponS,_ponF())');
  {const v=vm(),no=a.run('ponCheck(_ponS,_ponF(),_poPktDay()).map(x=>x[0])');
   ok(no.length>0,'(something is missing)');eq(v.need.map(x=>x.k),no,'"Still needed" is exactly what stops a save');
   eq(v.errs,{},'nothing is red before the button is pressed');
   eq(v.qty.sizes.map(x=>x.z),['S','M','L'],'the sizes of the product');eq(v.qty.max,8,'8 pieces in one layer at most');
   eq([v.save,v.fab.fab.v,v.type,v.reason],['Create draft','Jersey 220','production','restock'],'what the product brought');}
  K.errs={over:'x',fab:'gone'};
  {const v=vm();eq([v.errs.over,'fab' in v.errs],[a.run('ponCheck(_ponS,_ponF(),_poPktDay()).find(x=>x[0]==="over")[1]'),false],'a message has today\'s words, and goes when the field is right');}

  s.section('typing and pressing change the same form');
  {const type=(d,v)=>{a.ctx.__d=d;a.ctx.__v=v;a.run('_ponType(__d,__v)');},press=d=>{a.ctx.__d=d;a.run('_ponPress(__d,__d.do)');};
   type({q:'total'},'60');{const v=vm();eq([v.qty.sizes.reduce((n,x)=>n+x.n,0)>=60,v.qty.lay<=8],[true,true],'a total is laid in layers of 8 at most');}
   type({r:'S'},'9');ok(vm().qty.lay>8,'9 in one layer can be typed ...');ok(vm().need.some(x=>x.k==='qty'),'... and stops the save');
   type({k:'notes'},'Soft rib');eq([a.run('_ponS.notes'),vm().notes],['Soft rib','Soft rib'],'a note');
   press({tabs:'over',v:'yes'});eq([vm().over,vm().prio,vm().lock],['yes','urgent',true],'overselling: always Urgent, and locked');
   press({tabs:'type',v:'sample'});eq([vm().sample,vm().why],[true,'Samples are always Urgent'],'a sample');}

  s.section('the screen only draws');
  {const known=new Set([...src.matchAll(/^  (\w+)(?::|\()/gm)].map(m=>m[1])),sent=[...new Set([...tsx.matchAll(/press\(\{ do: '(\w+)' \}\)/g)].map(m=>m[1]))],lost=sent.filter(k=>!known.has(k));
   ok(sent.length>15,'the presses were found ('+sent.length+')');eq(lost,[],'every press is one that js/po-new.js knows');}
  {const sent=[...new Set([...list.matchAll(/a\.press\(\{ do: '(\w+)' \}\)/g)].map(m=>m[1]))],page=[...new Set([...list.matchAll(/a\.page\(\{ do: '(\w+)' \}\)/g)].map(m=>m[1]))];
   ok(sent.length>7&&page.length===4,'the presses of the list were found');eq(sent.filter(k=>!sug.includes("d.do==='"+k+"'")),[],'js/po-suggest.js knows every one');eq(page.filter(k=>!new RegExp('^  '+k+':','m').test(src)),[],'and js/po-new.js the ones about what was typed');}
  ok(![tsx,list].some(t=>/\b(fetch|localStorage|window|firebase|runTransaction|setDoc)\b/.test(t)),'no reading, writing or globals in the screens');
  ok(!/#[0-9a-f]{3,8}\b|\b(?:alert|confirm|prompt)\(/i.test((tsx+list).replace(/^\s*\/\/.*$/gm,'')),'no colour of its own and no browser dialog');
  {const css=read('css/workbench.css').replace(/\/\*[\s\S]*?\*\//g,''),sel=[...css.matchAll(/([^{};]+)\{/g)].flatMap(m=>m[1].split(/,(?![^(]*\))/)).map(x=>x.trim()),bare=sel.map(x=>x.replace(/#(pon|spo)(-[a-z]+)?:where\(\.wb \*\)/g,'')).filter(x=>(/#pon-(?!form)/.test(x)||/#spo/.test(x)&&!/\.pon-kit/.test(x))&&!/^(:where\(\.wb\)|\.wb|\.pon-main|\.pon-col|\[data-view="form"\]) /.test(x)&&!/^\.pon-col/.test(x));
   ok(sel.filter(x=>/#pon-/.test(x)).length>30,'(the styles were found)');eq(bare,[],'no style of today\'s form or list reaches the kit (the ids are the same)');}
  return s;
};

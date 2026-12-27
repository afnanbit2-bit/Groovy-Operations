/* The PO Registry page (js/po-registry.js: the Live and Old tabs), driven through the REAL js/pos.js renderRegistry() hand-over, with the real
   js/shared.js, js/ph-core.js, js/po-flow.js, js/por-core.js, js/po-track.js loaded. Hand fixture (today = the clock: ages are not asserted here, the core's
   test holds them). Each guard is reverted once in a copy of its source file and a named assertion must fail.
   Logic and markup only: not Firestore, not a screen (smoke-layout / smoke-app-phone look at the screen). */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const J=v=>JSON.stringify(v);
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC={shared:read('js/shared.js'),pos:read('js/pos.js'),ph:read('js/ph-core.js'),core:read('js/por-core.js'),reg:read('js/po-registry.js'),flow:read('js/po-flow.js'),write:read('js/ph-write.js'),track:read('js/po-track.js')};
const ESC_SRC=read('js/gatepass.js').match(/function _gpEsc\(s\)\{[^\n]*\}/)[0];
const DAY=86400000,NOW=Date.now();
const OWNER={uid:'u1',name:'Afnan',u:'afnan',role:'owner',canPO:true};

function po(n,over){
  const id='PO-'+String(n).padStart(3,'0');
  return Object.assign({fbKey:id,id:id,name:'Tee '+n,code:'GST'+String(n).padStart(3,'0'),fabric:'Jersey',createdBy:'Afnan',ts:NOW-n*DAY,
    createdAt:new Date(NOW-n*DAY+5*3600000).toISOString().slice(0,10),poStatus:'in_production',currentStage:'cutting',
    releasedAt:new Date(NOW-n*DAY).toISOString(),qty:10,sizes:{M:10},imgFront:'https://res.cloudinary.com/x/'+n+'.jpg'},over||{});
}
const FIX=[
  po(1),
  po(20,{name:'<img src=x onerror=alert(1)>'}),
  po(30,{poStatus:'reserved',currentStage:null,releasedAt:null}),
  po(40,{poStatus:'cancelled',currentStage:null,cancelledReason:'wrong fabric'}),
  po(50,{name:'Raw City Polo',code:'GP098'}),
  po(60,{autoCreatedFrom:'fabric-issue-GP-1'})
];
// new-style POs: a draft of 9 days, an urgent draft of today, two cut (5 and 1 day ago), one at QC on hold, one told "stitching"
const F2=o=>Object.assign({flow:2,currentStage:null,releasedAt:null,poStatus:'reserved'},o),cutAgo=d=>F2({poStatus:'in_production',currentStage:'qc',cutAt:new Date(NOW-d*DAY).toISOString(),cutQty:{M:12},stages:{cutting:{done:true}},liveAt:NOW-d*DAY});
const LIVE=[
  po(9,F2({name:'Polo draft'})),po(0,F2({priority:'urgent',sheetVersion:1})),
  po(70,cutAgo(5)),po(71,cutAgo(1)),
  po(72,Object.assign(cutAgo(3),{qcStartedAt:NOW-2*DAY,packingReceipts:[{size:'M',qty:5,ts:new Date(NOW-DAY).toISOString()}]})),
  po(73,Object.assign(cutAgo(8),{name:'<svg onload=alert(2)>',moves:[{to:'stitching',day:new Date(NOW-6*DAY+5*3600000).toISOString().slice(0,10),at:NOW-6*DAY,by:'ammar',byName:'Ammar'}]}))
];
const PASSES=[{id:'GP-1',gpType:'fabric',poId:'1',date:new Date(NOW-DAY).toISOString().slice(0,10),cutMaster:'Alam'}];

function app(o){
  const opt=o||{};
  const a=loadApp({files:[],currentPage:'po-registry',globals:Object.assign({deleteDoc:async()=>{(a.__del=a.__del||[]).push(1);}},opt.globals||{})});
  const src=Object.assign({},SRC,opt.src||{});
  a.run(src.shared);a.run(src.pos);a.run(src.ph);a.run(src.flow);a.run(src.core);
  if(opt.noReg!==true){a.run(src.reg);a.run(src.write);a.run(src.track);}
  a.run('session='+J(opt.session||OWNER));
  a.run(ESC_SRC);
  a.run('loadData=async function(){};logActivity=async function(){};showToast=function(){};');
  a.run('allPOs='+J(opt.pos||FIX)+';allPasses='+J(opt.passes||PASSES)+';');
  a.run('_posLoadFailed='+J(opt.failed||[])+';_posLoadAt='+(opt.loadAt===undefined?NOW:opt.loadAt)+';');
  if(opt.state)a.run('_porState=Object.assign(_porState,'+J(opt.state)+');');
  return a;
}
const rowsOf=h=>(h.match(/class="por-open" id="[^"]+" data-por="([^"]+)"/g)||[]).map(x=>/data-por="([^"]+)"/.exec(x)[1]);
const rowOf=(h,id)=>h.split('<div class="por-row').find(x=>x.indexOf('data-por="'+id+'"')>0)||'';
const tile=(h,id)=>(new RegExp('id="por-m-'+id+'"[\\s\\S]*?</button>').exec(h)||[''])[0].replace(/<[^>]+>/g,' ').replace(/ +/g,' ');
const wait=ms=>new Promise(r=>setTimeout(r,ms));

async function checks(o){
  const O=o||{};
  const out={};
  {const a=app(O);const h=a.run('_poRegTab="old";renderRegistry()');
    out['the new body is drawn (por-body, each PO opens by a button)']=/id="por-body"/.test(h)&&rowsOf(h).length===5&&!/class="po-row"/.test(h);
    out['a hostile name reaches the page as text']=h.indexOf('<img src=x onerror')<0&&h.indexOf('&lt;img src=x onerror=alert(1)&gt;')>=0;
    out['every picture has alt text']=(h.match(/<img /g)||[]).length>0&&(h.match(/<img /g)||[]).length===(h.match(/<img [^>]*alt="[^"]+"/g)||[]).length;
    out['the registry never deletes on open']=!(a.__del&&a.__del.length);
    out['Old POs: the newest first, a cancelled one last']=J(rowsOf(h))===J(['PO-020','PO-030','PO-050','PO-060','PO-040']);
  }
  {const a=app(Object.assign({},O,{pos:FIX.concat(LIVE)}));const h=a.run('renderRegistry()');
    out['Live opens first: "Stuck now", then the rest in the order of the chain, no PO twice, no old PO']=J(rowsOf(h))===J(['PO-073','PO-070','PO-009','PO-000','PO-001','PO-071','PO-072'])&&h.indexOf('<h2>Stuck now</h2>')>0&&h.indexOf('<h2>Stuck now</h2>')<h.indexOf('<h2>Draft</h2>');
    out['Excel and PDF take the same order']=J(a.run('_porCurrentRows().map(f=>f.id)'))===J(rowsOf(h));
    out['a hostile name on a live row is text']=h.indexOf('<svg onload')<0&&h.indexOf('&lt;svg onload=alert(2)&gt;')>=0;
    a.run('window.porShow("cut")');
    out['a press on a mile leaves only that mile']=J(rowsOf(a.el('por-list').innerHTML))===J(['PO-070','PO-071'])&&!/Stuck now/.test(a.el('por-list').innerHTML);
    a.run('window.porShow("cut")');
    out['a second press shows all again']=rowsOf(a.el('por-list').innerHTML).length===7;
    a.run('window.porShow("stuck")');
    out['Stuck shows the two stuck ones']=J(rowsOf(a.el('por-list').innerHTML))===J(['PO-070','PO-073']);
    a.run('window.porSearch("polo")');await wait(200);const f=a.el('por-list').innerHTML;
    out['a search looks in Live and Old, under two headings']=J(rowsOf(f))===J(['PO-009','PO-050'])&&/Live POs/.test(f)&&/Old POs/.test(f)&&!/Stuck now/.test(f);
  }
  {const a=app(Object.assign({},O,{failed:['pos']}));const h=a.run('renderRegistry()');
    out['no rows and no counts on a failed pos read']=/PO list could not be read/.test(h)&&rowsOf(h).length===0&&!/in the chain|por-mile/.test(h);
  }
  {const a=app(Object.assign({},O,{failed:['gatepasses']}));const h=a.run('renderRegistry()'),old=a.run('_poRegTab="old";renderRegistry()');
    out['gate passes not read: said above the list, and never "No fabric given"']=/gate passes could not be read/.test(h)&&/Fabric: the gate passes could not be read/.test(old)&&!/No fabric given/.test(old);
  }
  {const a=app(Object.assign({},O,{pos:Array.from({length:50},(x,i)=>po(i+1)),passes:[]}));const h=a.run('_poRegTab="old";renderRegistry()');
    out['never more than 40 old rows at once']=rowsOf(h).length===40&&/Show 10 more/.test(h);
  }
  {const a=app(Object.assign({},O,{src:Object.assign({},O.src||{},{reg:'function porRegistryHTML(){throw new Error("boom");}'})}));const h=a.run('renderRegistry()');
    out['the old list is drawn when the module throws']=/id="po-list-wrap"/.test(h)&&!/por-body/.test(h);   // RG5: its rows are now the shared row
  }
  return out;
}

module.exports=async function(){
  const s=suite('po-registry');

  s.section('the hand-over and the list');
  const ck=await checks();
  Object.keys(ck).forEach(k=>s.ok(k,ck[k]===true));
  {
    const a=app();const h=a.run('renderRegistry()');
    s.ok('the header and the three tabs (js/pos.js)',/PO Registry/.test(h)&&['live','old','cutting'].every(t=>h.indexOf("switchPoRegTab('"+t+"')")>0));
    s.ok('Live says an old-style PO that is being cut now is live, with its fabric and master',J(rowsOf(h))===J(['PO-001'])&&/Fabric given [^<]* to Alam, cut not entered/.test(h));
    const o=a.run('_poRegTab="old";renderRegistry()');
    s.ok('the old views count: Not finished 4, Cancelled 1, All 5',/data-v="active"[^>]*>Not finished <b>4<\/b>/.test(o)&&/data-v="cancelled"[^>]*>Cancelled <b>1<\/b>/.test(o)&&/data-v="all"[^>]*>All <b>5<\/b>/.test(o));
    s.ok('the article code is on the row',/<small class="por-code">GP098 · /.test(o));
    s.ok('a reserved row says not released',/not released/i.test(rowOf(o,'PO-030')),rowOf(o,'PO-030'));
    s.ok('a row with no pass at cutting says no fabric given',/No fabric given yet/.test(rowOf(o,'PO-050')));
    s.ok('the search box has a label',/<label class="por-search"><span class="por-sr">[^<]+<\/span><input id="por-q"/.test(h));
    s.ok('what needs a look, with counts',/id="por-c-no_fabric" class="por-chip"/.test(o));
  }
  s.section('the chain: numbers, stuck, one press to say where');
  {
    const a=app({pos:FIX.concat(LIVE)}),h=a.run('renderRegistry()');
    s.ok('the headline: 7 POs, 2 stuck',/7 POs in the chain, 78 pieces/.test(h.replace(/<[^>]+>/g,''))&&/<em>2 stuck<\/em>/.test(h),(/<p class="por-big">[\s\S]*?<\/p>/.exec(h)||[''])[0]);
    s.eq('the draft tile: 2 POs, 1 waiting long',tile(h,'draft').replace(/^.*?>/,'').trim(),'Draft 2 20 pieces 1 waiting long longest 9 days');
    s.ok('cut and nobody said where: 2, 1 stuck, "Say where"',/not told 2 24 pieces 1 stuck longest 5 days Say where/.test(tile(h,'cut')),tile(h,'cut'));
    s.ok('an empty mile stays on the strip',/Printing 0/.test(tile(h,'printing'))&&/Garment dye 0/.test(tile(h,'dye')));
    s.ok('QC says how many it has',/QC has 5 of 12/.test(rowOf(h,'PO-072')));
    s.ok('a told place says who and when',/Stitching/.test(rowOf(h,'PO-073'))&&/Ammar/.test(rowOf(h,'PO-073'))&&/6 days/.test(rowOf(h,'PO-073'))&&/>Stuck</.test(rowOf(h,'PO-073')),rowOf(h,'PO-073'));
    s.ok('Urgent is on the row',/Urgent/.test(rowOf(h,'PO-000')));
    s.ok('a draft has no "Where is it now?", a cut PO has',!/por-move/.test(rowOf(h,'PO-009'))&&/Where is it now\?/.test(rowOf(h,'PO-070')));
    s.ok('a stuck row names its mile, and its mile says how many are above',/<b>Stitching<\/b>/.test(rowOf(h,'PO-073'))&&/<h2>Cut, place not told<\/h2><span class="wb-mute">1 PO, 12 pieces<\/span><span class="wb-mute">and 1 stuck, above/.test(h));
    s.ok('Urgent comes before a longer wait',J(rowsOf(app({pos:[po(80,cutAgo(20)),po(81,Object.assign(cutAgo(5),{priority:'urgent',sheetVersion:1}))]}).run('renderRegistry()')))===J(['PO-081','PO-080']));
    s.ok('nothing stuck: no such group',!/Stuck now/.test(app({pos:[LIVE[0],LIVE[3]]}).run('renderRegistry()')));
    a.run('window.porShow("cut");window.porTickAll("cut")');
    s.ok('Tick all offers one word for all of them',/2 POs picked/.test(a.el('por-pick').innerHTML)&&/Where are they now\?/.test(a.el('por-pick').innerHTML));
    a.run('window.switchPoRegTab("old")');
    s.eq('another tab forgets the ticks',J(a.run('_porState.ticks')),'{}');
    s.ok('no em dash on the screen',h.replace(/<[^>]+>/g,' ').indexOf('\u2014')<0);
    const z=app({pos:[]}).run('renderRegistry()');
    s.ok('no PO at all: said, with New PO',/No POs yet/.test(z)&&/po-create/.test(z));
  }
  s.section('search, view, sort, group of the old ones');
  {
    const a=app();a.run('_poRegTab="old";renderRegistry()');
    a.run('window.porSetView("cancelled")');
    s.ok('a view repaints the list with only the cancelled PO',J(rowsOf(a.el('por-list').innerHTML))===J(['PO-040']));
    a.run('window.porSetView("all")');a.el('por-list').innerHTML='untouched';a.run('window.porSearch("polo")');
    s.ok('a keystroke is debounced (the list is not repainted at once)',a.el('por-list').innerHTML==='untouched');
    await wait(200);
    s.ok('search "polo" finds PO-050 only',J(rowsOf(a.el('por-list').innerHTML))===J(['PO-050']),J(rowsOf(a.el('por-list').innerHTML)));
    s.ok('the count line follows the search',/Old POs<\/h2><span class="wb-mute">1 PO, 10 pieces/.test(a.el('por-list').innerHTML));
    a.run('window.porSearch("nothing like it")');await wait(200);
    s.ok('nothing found is said, with a way back',/No PO matches/.test(a.el('por-list').innerHTML)&&/porClear/.test(a.el('por-list').innerHTML));
    a.run('window.porSearch("")');await wait(200);
    a.run('window.porSetGroup("stage")');
    const g=a.el('por-list').innerHTML;
    s.ok('group by stage: the reserved group is collapsed (its row not drawn)',/aria-expanded="false" data-g="reserved"/.test(g)&&rowsOf(g).indexOf('PO-030')<0);
    a.run('window.porGroupToggle("reserved")');
    s.ok('opening it draws its row',rowsOf(a.el('por-list').innerHTML).indexOf('PO-030')>=0);
    a.run('window.porSetGroup("none")');a.run('window.porSetSort("number")');
    s.ok('sort by PO number (All keeps the cancelled PO last)',J(rowsOf(a.el('por-list').innerHTML))===J(['PO-020','PO-030','PO-050','PO-060','PO-040']),J(rowsOf(a.el('por-list').innerHTML)));
    a.run('window.porSetView("active");window.porNeed("no_fabric")');
    s.ok('a needs chip filters the list',rowsOf(a.el('por-list').innerHTML).indexOf('PO-030')<0&&rowsOf(a.el('por-list').innerHTML).indexOf('PO-050')>=0);
    a.run('window.porOpen("PO-050\\"><x")');
    s.ok('porOpen ignores a key that is not a PO key',a.run('typeof viewingPO==="undefined"||viewingPO!==\'PO-050"><x\''));
  }
  s.section('who sees what');
  {
    const f=app({session:{u:'faizan',role:'packing',name:'Faizan'}});
    const h=f.run('renderRegistry()');
    s.ok('Faizan (packing) is pointed at the QC Department, no rows',/data-por-restricted="1"/.test(h)&&/QC Department/.test(h)&&rowsOf(h).length===0);
    const ar=app({pos:FIX.concat(LIVE),session:{u:'arfat',role:'manager',name:'Arfat'}});
    const h2=ar.run('renderRegistry()');
    s.ok('Arfat sees the chain but cannot say where a PO is: no such button, no tick box, no hint',rowsOf(h2).length===7&&!/por-move|type="checkbox"|Say where/.test(h2));
    s.ok('Arfat: no hold badge is invented',!/On hold/.test(h2));
    ['afnan','ammar','mustafa'].forEach(u=>s.ok(u+' may say it',/por-move/.test(app({pos:LIVE,session:{u:u,role:u==='mustafa'?'manager':'owner',name:u}}).run('renderRegistry()'))));
  }
  s.section('the module missing: the old list');
  {
    const a=app({noReg:true});const h=a.run('renderRegistry()');
    s.ok('without js/po-registry.js the old list is drawn',/class="po-row"/.test(h)&&!/por-body/.test(h));
  }
  s.section('css: tokens only, every selector .por-');
  {
    const css=read('css/main.css');const a=css.indexOf('/* po-registry START */'),b=css.indexOf('/* po-registry END */');
    const blk=a>0&&b>a?css.slice(a,b).replace(/\/\*[\s\S]*?\*\//g,''):'';
    s.ok('one delimited block',a>0&&b>a&&css.split('/* po-registry START */').length===2);
    s.ok('no literal colour in it',!!blk&&!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(blk));
    const sels=blk.replace(/@media[^{]*\{/g,'').split('}').map(x=>x.split('{')[0].trim()).filter(Boolean);
    s.ok('every selector is .por- prefixed ('+sels.length+')',sels.length>15&&sels.every(x=>x.split(',').every(p=>/\.por-/.test(p))),J(sels.filter(x=>!x.split(',').every(p=>/\.por-/.test(p)))));
  }
  s.section('wiring');
  {
    const IX=read('index.html'),SW=read('sw.js');
    s.ok('js/po-registry.js is loaded once, right after js/por-core.js',/\/js\/por-core\.js\?v=[^"]+"><\/script>\n<script src="\/js\/po-registry\.js\?v=[^"]+"><\/script>/.test(IX)&&IX.split('/js/po-registry.js?v=').length===2);
    s.ok('sw.js precaches it',SW.split("'/js/po-registry.js'").length===2);
    const names=[];SRC.reg.replace(/^(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/gm,(x,n)=>names.push(n));
    s.ok('every top-level name is por/_por/POR_ prefixed',names.length>10&&names.every(n=>/^(por|_por|POR_)/.test(n)),J(names.filter(n=>!/^(por|_por|POR_)/.test(n))));
    s.ok('no window.X= reassigns a top-level function of the file',!names.some(n=>new RegExp('window\\.'+n+'\\s*=').test(SRC.reg)));
  }

  s.ok('Phase 5: the silent junk-PO deleter is gone from js/pos.js (no _cleanupAutoFabricPOs, no deleteDoc on pos from the registry)',!/_cleanupAutoFabricPOs|_poJunkCleanupDone/.test(read('js/pos.js')));
  s.section('deliberate reverts');
  const REV=[
    ['the typeof/try fallback removed','the old list is drawn when the module throws','pos',"  if(typeof porRegistryHTML==='function'){try{return porRegistryHTML(_poRegTab);}catch(e){console.warn('[pos] the PO Registry body failed, drawing the old list:',e);}}","  if(typeof porRegistryHTML==='function'){return porRegistryHTML(_poRegTab);}"],
    ['a failed pos read draws rows','no rows and no counts on a failed pos read','reg',"  if(failed&&failed.indexOf('pos')>=0)return'error';",""],
    ['unread fabric drawn as not given','gate passes not read: said above the list, and never "No fabric given"','reg',"    if(f.fabric.state==='unread')return'Fabric: the gate passes could not be read';\n",""],
    ['the page size removed','never more than 40 old rows at once','reg',"g.rows.forEach(f=>{if(left>0){html+=porRowHTML(f);left--;}});","g.rows.forEach(f=>{html+=porRowHTML(f);});"],
    ['the name not escaped','a hostile name reaches the page as text','reg',"_porEsc(f.name||'No name')","(f.name||'No name')"],
    ['the name not escaped (Live)','a hostile name on a live row is text','reg',"_porEsc(f.name||'No name')","(f.name||'No name')"],
    ['the alt text dropped','every picture has alt text','reg',"alt=\"'+_porEsc(alt)+'\" ",""],
    ['the search looks in one tab only','a search looks in Live and Old, under two headings','reg',"):q?porSelect(","):q&&onOld?porSelect("],
    ['the stuck ones left in their miles too','Live opens first: "Stuck now", then the rest in the order of the chain, no PO twice, no old PO','reg',"rest=live.filter(f=>stuck.indexOf(f)<0)","rest=live"],
    ['the mile filter does nothing','a press on a mile leaves only that mile','core',"f.mile.id===show","true"],
    ['a stuck PO not marked','Stuck shows the two stuck ones','core',"POR_STUCK=Object.freeze({mile:4,","POR_STUCK=Object.freeze({mile:400,"]
  ];
  for(const r of REV){
    const file=r[2],from=r[3],to=r[4];
    if(SRC[file].indexOf(from)<0){s.ok('revert "'+r[0]+'" landed',false);continue;}
    let c;try{c=await checks({src:{[file]:SRC[file].split(from).join(to)}});}catch(e){c={};}
    s.ok('revert "'+r[0]+'" fails "'+r[1]+'"',c[r[1]]!==true);
  }
  return s;
};

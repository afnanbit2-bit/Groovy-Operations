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
  a.run('document.scrollingElement={scrollTop:0};getComputedStyle=function(){return{overflowY:""};};history={state:null,n:0,pushState(s){this.state=s;this.n++;}};location.hash=location.hash||"";');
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
    out['Live opens first: "Stuck now", then the rest in the order of the chain, no PO twice, no old PO']=J(rowsOf(h))===J(['PO-073','PO-070','PO-009','PO-000','PO-001','PO-072','PO-071'])&&h.indexOf('<h2>Stuck now</h2>')>0&&h.indexOf('<h2>Stuck now</h2>')<h.indexOf('<h2>Draft</h2>');
    out['Excel and PDF take the same order']=J(a.run('_porCurrentRows().map(f=>f.id)'))===J(rowsOf(h));
    out['a hostile name on a live row is text']=h.indexOf('<svg onload')<0&&h.indexOf('&lt;svg onload=alert(2)&gt;')>=0;
    a.run('window.porShow("cut")');
    out['a press on a mile leaves only that mile']=J(rowsOf(a.el('por-list').innerHTML))===J(['PO-070','PO-072','PO-071'])&&!/Stuck now/.test(a.el('por-list').innerHTML);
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
    s.ok('the header and the two tabs (js/pos.js), no cutting tab',/PO Registry/.test(h)&&['live','old'].every(t=>h.indexOf("switchPoRegTab('"+t+"')")>0)&&!/Cutting \/ Issue|cutting'\)/.test(h)&&!/renderFabricIssueRegistry/.test(SRC.pos));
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
    s.ok('cut and nobody said where: 3, 1 stuck, "Say where"; the 5 pieces QC has count at QC',/QC 0 5 pieces/.test(tile(h,'qc'))&&/not told 3 31 pieces 1 stuck longest 5 days Say where/.test(tile(h,'cut')),tile(h,'cut'));
    s.ok('an empty mile stays on the strip',/Printing 0/.test(tile(h,'printing'))&&/Garment dye 0/.test(tile(h,'dye')));
    s.ok('QC says how many it has',/Nobody has said where it went\. QC received 5 of 12/.test(rowOf(h,'PO-072')));
    s.ok('a told place says who and when',/Stitching/.test(rowOf(h,'PO-073'))&&/Ammar/.test(rowOf(h,'PO-073'))&&/6 days/.test(rowOf(h,'PO-073'))&&/>Stuck</.test(rowOf(h,'PO-073')),rowOf(h,'PO-073'));
    s.ok('the next job, with its reason',/Next: <b>not known<\/b> <span>\(the Product Library is not open/.test(rowOf(h,'PO-070'))&&/Next: <b>Printing\?<\/b> <span>\(from the product&#39;s tags\)/.test(rowOf(app({pos:LIVE,globals:{_plibD:{art:{GST070:{code:'GST070',name:'Tee 70',tags:{method:['Puff print']}}}}}}).run('renderRegistry()'),'PO-070')),rowOf(h,'PO-070'));
    s.ok('a press on QC shows the PO that has pieces there',(a.run('window.porShow("qc")'),J(rowsOf(a.el('por-list').innerHTML))===J(['PO-072'])));a.run('window.porShow("")');
    s.ok('Urgent is on the row',/Urgent/.test(rowOf(h,'PO-000')));
    s.ok('a draft has no "Where is it now?", a cut PO has',!/por-move/.test(rowOf(h,'PO-009'))&&/Where is it now\?/.test(rowOf(h,'PO-070')));
    s.ok('a stuck row names its mile, and its mile says how many are above',/<b>Stitching<\/b>/.test(rowOf(h,'PO-073'))&&/<h2>Cut, place not told<\/h2><span class="wb-mute">2 POs, 24 pieces<\/span><span class="wb-mute">and 1 stuck, above/.test(h));
    s.ok('Urgent comes before a longer wait',J(rowsOf(app({pos:[po(80,cutAgo(20)),po(81,Object.assign(cutAgo(5),{priority:'urgent',sheetVersion:1}))]}).run('renderRegistry()')))===J(['PO-081','PO-080']));
    s.ok('nothing stuck: no such group',!/Stuck now/.test(app({pos:[LIVE[0],LIVE[3]]}).run('renderRegistry()')));
    a.run('window.porShow("cut");window.porTickAll("cut")');
    s.ok('Tick all offers one word for all of them',/3 POs picked/.test(a.el('por-pick').innerHTML)&&/Where are they now\?/.test(a.el('por-pick').innerHTML));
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
  s.section('the PO page after a move, the next job, Undo');
  {
    const day=n=>new Date(NOW-n*DAY+5*3600000).toISOString().slice(0,10),old=po(75,{moves:[{to:'stitching',day:day(1),at:NOW-DAY,by:'afnan',byName:'Afnan'}]}),h=app({pos:[old]}).run('porDetailBodyHTML(allPOs[0])'),h0=app({pos:[po(75)]}).run('porDetailBodyHTML(allPOs[0])');
    const det=(/<details class="card por-card"><summary class="card-title">Old records, from before somebody said where it is<\/summary>[\s\S]*?<\/details>/.exec(h)||[''])[0];
    s.ok('an old PO that was moved: its old stages are closed away and mark no "now"',!!det&&!/ cur"|>now</i.test(det)&&!/Old stage list/.test(h)&&/At Stitching since/.test(h)&&/cut pieces not entered/.test(h)&&!/not cut yet/.test(h)&&/not cut yet/.test(h0),det.slice(0,500));
    s.ok('an old PO nobody moved keeps its list',/Old stage list/.test(h0));
    s.ok('the last word can be taken back on the PO page',/id="por-u-PO-075"[^>]*>Undo: Stitching, told by Afnan</.test(h)&&!/id="por-u-/.test(h0));
    s.ok('not by a person who cannot say where it is',!/id="por-u-/.test(app({pos:[old],session:{uid:'u2',name:'U',u:'uzaib',role:'manager',canPO:true}}).run('porDetailBodyHTML(allPOs[0])')));
    const shut=Object.assign(cutAgo(9),{currentStage:'completed',qcReconClosedAt:NOW-DAY,packingReceipts:[{size:'M',qty:11,ts:new Date(NOW-2*DAY).toISOString()}],qcDispositions:[{size:'M',kind:'passed',qty:6,ts:1},{size:'M',kind:'rafu',qty:2,ts:1}],stockTransfers:[{size:'M',qty:5,ts:new Date(NOW-DAY).toISOString()}]});
    const c=app({pos:[po(76,shut)]}).run('renderRegistry()');
    s.ok('closed by QC with pieces open: Live, with one plain line',/QC closed it [^<]*\. Still open: 3 to sort, 2 in repair, 1 ready, not sent\. 1 not received/.test(rowOf(c,'PO-076')),rowOf(c,'PO-076').replace(/<[^>]+>/g,' ').slice(0,600));
    s.ok('no dash that is an em dash on these screens',!/\u2014/.test(h+c));
  }
  s.section('Scan');
  {
    const a=app({pos:FIX.concat(LIVE)}),E=[];a.ctx.__open=E;a.ctx.__said=[];
    s.ok('Scan is on the list and on the PO page',/id="por-scan-b"[^>]*>Scan</.test(a.run('renderRegistry()'))&&/id="por-scan"/.test(a.run('porDetailBodyHTML(allPOs[0])')));
    a.run('window.openPODetail=fb=>{__open.push(fb);};showToast=m=>{__said.push(m);};');
    let T=1000;const keys=(txt,gap,target,o)=>{const e={target:target||{tagName:'BODY'},stopped:0,preventDefault(){this.stopped++;},stopPropagation(){}};for(const k of [...txt,'Enter']){T+=gap;a.ctx.__e=Object.assign(e,{key:k,timeStamp:T},o);a.run('_porScanKey(__e)');}T+=5000;return e;};
    const opened=(...x)=>{E.length=0;const e=keys(...x);return E.join()+(e.stopped?'!':'');};
    s.ok('two in a row, with the cursor nowhere: both open',opened('PO-070',8)==='PO-070!'&&opened('071',8)==='PO-071!');
    s.ok('the cursor on a button: the PO opens, the button is not pressed',opened('PO-070',8,{tagName:'BUTTON'})==='PO-070!');
    s.ok('typing slowly is no scan; a scan into another field is left alone',opened('PO-070',250)===''&&opened('PO-070',8,{tagName:'INPUT',type:'text',id:'x'})===''&&opened('PO-070',8,{tagName:'TEXTAREA'})==='');
    s.ok('into the search box and the scan box: opens',opened('PO-070',8,{tagName:'INPUT',type:'search',id:'por-q',select(){}})==='PO-070!'&&opened('PO-070',8,{tagName:'INPUT',type:'text',id:'por-scan',select(){}})==='PO-070!');
    s.ok('a number that is not on file is said',opened('PO-999',8)==='!'&&/PO-999 is not on file/.test(a.ctx.__said.join()));
    s.ok('letters that are no PO number do nothing',opened('hello',8)==='');
  }
  s.section('a vendor\'s gate pass: the words, and Refresh');
  {
    const G=o=>Object.assign({id:'GP-7',poId:'PO-070',gpType:'garments',gpReason:'process',purpose:'Printing',dest:'Vendor <A>',ts:NOW-2*DAY,date:new Date(NOW-2*DAY+5*3600000).toISOString().slice(0,10),totalUnits:12,returnedQty:0,expectReturn:true,expectedBack:'2027-01-20'},o),r=g=>rowOf(app({pos:LIVE,passes:[g]}).run('renderRegistry()'),'PO-070');
    const open=r(G()),part=r(G({returnedQty:8})),back=r(G({returnedQty:12,expectReturn:false,closedAt:NOW-DAY,returnStatus:'Complete'})),short=r(G({returnedQty:10,expectReturn:false,closedAt:NOW,closedShort:true,closeReason:'burnt'}));
    s.ok('at the vendor since the pass day, with the pass and the day it is due',/<b>Printing<\/b>/.test(open)&&/At Vendor &lt;A&gt; since [^,]+, gate pass GP-7, due back 20 Jan/.test(open)&&!/ back,|not counted/.test(open),open.slice(-900));
    s.ok('partly back: it stays, 8 of 12 back',/data-mile="printing"/.test(part)&&/8 of 12 back/.test(part));
    s.ok('all back: from whom, place not told, damage never written as 0',/data-mile="cut"/.test(back)&&/<b>Back from Vendor &lt;A&gt;, place not told<\/b>/.test(back)&&/12 of 12 back, damage not counted/.test(back)&&!/missing/.test(back));
    s.ok('closed short: 2 missing with the reason',/10 of 12 back, 2 missing \(burnt\)/.test(short));
    const F=require('./po-entry-fs').makeFs(),a=app({pos:LIVE,passes:[G(),{id:'GP-9',poId:'PO-500',gpType:'garments',ts:5},{id:'GP-8',poId:'PO-071',gpType:'garments',ts:6}]});a.ctx.__f=F.api;
    LIVE.forEach(p=>F.put('pos/'+p.id,p));F.put('gatepasses/GP-7',G({returnedQty:5}));F.put('gatepasses/GP-10',G({id:'GP-10',poId:'PO-073',ts:NOW}));F.put('gatepasses/GP-9',{id:'GP-9',poId:'PO-500',ts:5});
    a.run('for(const k of ["db","collection","query","where","getDocs","getDoc","doc"])globalThis[k]=__f[k];');await a.run('_porReadAgain()');
    s.eq('Refresh reads the passes of the live POs only: new ones come, changed ones change, deleted ones go, the others stay',J(a.run('allPasses.map(g=>g.id+":"+(g.returnedQty||0))')),J(['GP-10:0','GP-7:5','GP-9:0']));
    s.ok('in one query for up to 30 POs',F.st.reads.filter(x=>/gatepasses/.test(x)).length===1);
  }
  s.section('the phone\'s own Back button');
  {
    const a=app({pos:LIVE}),L={};a.ctx.__L=L;a.ctx.__p=[];
    const src=SRC.reg.slice(SRC.reg.indexOf("window.addEventListener('popstate'"));a.run('window.addEventListener=(k,f)=>{__L[k]=f;};window.showPage=p=>{__p.push(p);currentPage=p;};document.querySelector=()=>null;'+src.slice(0,src.indexOf('\n  });')+6));
    a.run('window.openPODetail=()=>{currentPage="po-detail";};history.state=null;history.n=0;window.porOpen("PO-070")');
    s.ok('opening from the list adds one step to go back',a.run('history.n')===1);
    L.popstate();s.eq('Back on the PO goes to the list',J(a.ctx.__p),J(['po-registry']));
    L.popstate();s.ok('Back anywhere else is left alone',a.ctx.__p.length===1);
    a.run('currentPage="po-detail";location.hash="#library"');L.popstate();s.ok('a link to another page is not a step back',a.ctx.__p.length===1);
  }
  s.section('a PO opens at its top');
  {const a=app({pos:FIX});a.run('document.getElementById("main-content").scrollTop=900;renderDetailPage=function(){};window.openPODetail("PO-001")');s.ok('the page scrolls back to the top',a.el('main-content').scrollTop===0);}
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

/* Production Ops integration 5 (19 Oct 2026): the owner-approved defaults applied on top of wp2-marks + wp3b-snapshot.
     a  a HOLD mark takes a PO out of stuck / delay attention (Monitor) and shows "On hold"; planning and issuing stay open
     b  the FULL comment thread is readable (read-only) where a PO is opened (js/po-entry.js); nothing there writes
     d  Kashif's chip says what his account does; the Urdu pair is marked for review
     e  PB_COLLECTIONS carries ph_article_instructions and po_marks (held in tests/prod-backup.test.js too)
     f  the stale comment in ph-mod-instructions.js
     g  the manager-only "Refresh instructions" control on the PO detail page (two-step, current instructionsRev, expectedRev 0 when none)
   Drives the REAL js files over tests/ph-dom.js; marks and notes are stubbed at phMarkOf / phMarkNotesOf (the loader and writers are
   tests/ph-marks.test.js's). Each break mutates one source and requires the named check to FAIL. Not proved: geometry, real Firestore, a screen. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const USERS={
  afnan:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'},
  uzaib:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'},
  arfat:{uid:'u-arfat',u:'arfat',name:'Arfat',role:'manager'}
};
const settle=ms=>new Promise(r=>setTimeout(r,ms||15));
const NOW=Date.UTC(2026,9,12,7,0,0);
function load(o){
  o=o||{};
  const a=require('./ph-monitor-all.js').loadApp(harness,{files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js','js/po-flow.js'],session:o.session===undefined?USERS.afnan:o.session,currentPage:'dashboard',
    globals:{auth:{currentUser:{getIdToken:async()=>{}}},navigator:{onLine:true},localStorage:{getItem(){return null;},setItem(){},removeItem(){}},history:{replaceState(){},pushState(){}}}});
  const ctx=a.ctx;
  const dom=domkit.install(ctx);
  ctx.console={warn(){},log(){},error(){}};
  try{vm.runInContext("phI18nSetLang('en')",ctx);}catch(e){}
  const src=Object.assign({ui:read('js/ph-ui.js'),marks:read('js/ph-mod-marks.js'),monitor:read('js/ph-mod-monitor.js'),issue:read('js/ph-issue.js')},o.src||{});
  ['ui','marks','monitor','issue'].forEach(k=>vm.runInContext(src[k],ctx,{filename:k+'.js'}));
  ctx.__marks=o.marks||{};ctx.__notes=o.notes||{};ctx.__noteCalls=0;ctx.__refresh=[];
  vm.runInContext("phMarkOf=function(id){return __marks[id]||null;};phMarkNotesOf=async function(id){__noteCalls++;return{ok:true,rows:__notes[id]||[]};};phPoInstructionsRefresh=async function(id,o){__refresh.push([id,o]);return{ok:false,code:'refused',error:'stub'};};",ctx);
  return{a,ctx,dom,R:c=>a.run(c)};
}
const mkPo=(id,rel)=>({id:id,currentStage:'cutting',poStatus:'in_production',code:'GST073',name:'Tee '+id,qty:100,sizes:{S:100},releasedAt:rel,ts:Date.UTC(2026,8,1)});
const POS=[mkPo('PO-701','2026-10-01T09:00:00.000Z'),mkPo('PO-702','2026-10-01T09:00:00.000Z'),mkPo('PO-703','2026-10-01T09:00:00.000Z')];
const HOLD={'PO-701':{marks:{hold:{reason:'waiting for rib'}},noteCount:2}};

module.exports=async function(){
  const s=suite('ph-integ5');
  const model=T=>JSON.parse(J(T.R('(function(){const M=phmBuildModel('+J({now:NOW,range:{},pos:POS,jobs:[],settingsRaw:null})+');return {stuck:M.attention.counts.stuck,ids:M.attention.rows.map(r=>r.id).sort().join(),held:M.heldSkipped||0,tile:M.tiles.stuck.count};})()')));

  s.section('a: a hold takes the PO out of stuck / delay attention');
  {
    s.ok('phMarkOnHold: true only for a row with a hold object',CORE().phMarkOnHold({marks:{hold:{reason:'x'}}})===true&&!CORE().phMarkOnHold({marks:{priority:'urgent'}})&&!CORE().phMarkOnHold(null)&&!CORE().phMarkOnHold({}));
    const plain=load(),held=load({marks:HOLD});
    const m0=model(plain),m1=model(held);
    s.ok('no marks: all three POs at cutting are stuck (release 11 days ago)',m0.stuck===3&&m0.ids==='PO-701,PO-702,PO-703'&&m0.held===0);
    s.ok('PO-701 on hold: 2 stuck, PO-701 not in the attention list, the Stuck tile count agrees, one hold skipped',m1.stuck===2&&m1.ids==='PO-702,PO-703'&&m1.tile===2&&m1.held===1);
    s.ok('hold is a note only: ph-write.js and ph-issue.js never look at it (planning and issuing are not blocked)',!/phPoOnHold|phMarkOnHold|\.hold\b/.test(read('js/ph-write.js'))&&!/phPoOnHold|phMarkOnHold/.test(read('js/ph-issue.js')));
    const bm=async(label,file,from,to,check)=>{const src=read(file);if(src.split(from).length<2){s.ok('break target exists: '+label,false);return;}let f=false;try{f=check(load({marks:HOLD,src:{monitor:src.split(from).join(to)}}));}catch(e){f=true;}s.ok('break "'+label+'" fails its check',f);};
    await bm('monitor ignores the hold','js/ph-mod-monitor.js',"if(kind&&typeof phPoOnHold==='function'&&phPoOnHold(ep.id))","if(false)",T=>model(T).stuck===3);
  }

  s.section('b: the full thread is read-only on the floor');
  {
    const rows=[{by:'afnan',byName:'Afnan',at:NOW,text:'first <b>x</b>'},{by:'afnan',byName:'Afnan',at:NOW+1,text:'second'}];
    const M={'PO-101':{marks:{priority:'urgent'},noteCount:2,lastNote:'second',lastNoteBy:'Afnan'},'PO-102':{marks:{label:'x'},noteCount:0}};
    const T=load({session:USERS.uzaib,marks:M,notes:{'PO-101':rows}});
    s.ok('no comments: nothing is drawn and nothing is read',T.R('phmkThreadNode("PO-102")')===null&&T.R('phmkThreadNode("PO-999")')===null&&T.ctx.__noteCalls===0);
    const node=T.R('phmkThreadNode("PO-101")');T.dom.body.appendChild(node);await settle();
    const cm=T.dom.byClass(node,'phmk-cmt');
    s.ok('both comments are listed without a click, as text (markup stays text), with one read',cm.length===2&&/first <b>x<\/b>/.test(cm[0].textContent)&&T.ctx.__noteCalls===1);
    s.ok('read-only: no textarea, input or button',T.dom.all(node,n=>/^(TEXTAREA|INPUT|BUTTON)$/.test(n.tagName)).length===0);
    s.ok('Kashif cannot write: phmkAddComment is refused for him',(await T.R('phmkAddComment({repaint(){}})')).code==='forbidden');
    const src=read('js/ph-mod-marks.js'),a=src.indexOf('function phmkThreadNode');
    s.ok('the thread builder uses no innerHTML and no write API',a>0&&!/innerHTML|phMarkComment|phMarksSave|setDoc|updateDoc/.test(src.slice(a,src.indexOf('\n}',a))));
  }

  s.section('d: Kashif chip title');
  {
    const T=load({session:USERS.uzaib});
    const c=T.R('phChipFor("uzaib")');
    s.ok('the title says he enters the cut and makes the PO live',/enters the cut and makes the PO live/.test(c.title));
    s.ok('the Urdu pair is marked review:true and carries the same English',T.R('PH_I18N_STR["shell.chip_floor_tip"].review===true')&&T.R('PH_I18N_STR["shell.chip_floor_tip"].en')===c.title);
  }

  s.section('e, f: backup list and the stale comment');
  {
    const bk=read('js/prod-backup.js');
    s.ok('PB_COLLECTIONS names ph_article_instructions and po_marks and says the notes subcollections are not in the file',/'ph_article_instructions','po_marks'[,\]]/.test(bk)&&/SUBCOLLECTIONS and are NOT in the file/.test(bk));
    s.ok('every added collection has a firestore.rules block',['ph_article_instructions','po_marks'].every(c=>new RegExp('match /'+c+'/').test(read('firestore.rules'))));
    s.ok('the instructions tab comment no longer says it lands after Standards',!/after Standards in the rail/.test(read('js/ph-mod-instructions.js'))&&/lands LAST/.test(read('js/ph-mod-instructions.js')));
  }

  s.section('g: Refresh instructions on the PO detail page');
  {
    const po={fbKey:'PO-101',id:'PO-101',instructionsRev:3};
    const card=(u,p,src)=>{const T=load({session:USERS[u],src});const h=T.dom.mk('div');h.id='ph-detail-instr';T.dom.body.appendChild(h);T.ctx.__po=p;T.R('window.phPoDetailCardFill(__po)');return{T,h,has:!!T.dom.find('ph-instr-slot-btn')};};
    const m=card('afnan',po),T=m.T;
    s.ok('a manager gets the Refresh button inside the one instruction card',m.has&&/Refresh instructions/.test(m.h.textContent)&&T.dom.byClass(m.h,'phi-ins').length===1);
    s.ok('a bad id draws no button',card('afnan',{fbKey:"x');alert(1);//"}).has===false);
    ['uzaib','arfat'].forEach(u=>s.ok(u+' sees no button',card(u,po).has===false));
    const src=read('js/ph-issue.js');
    s.ok('two steps: the first press only asks (Yes, refresh / No) and the question names the revision held now',/Yes, refresh/.test(src)&&/This PO holds '\+\(rev\?'revision '\+rev:'no snapshot'\)/.test(src));
    await T.R('window.phPoInstructionsDo("PO-101",3)');
    s.ok('Yes calls phPoInstructionsRefresh with the revision on screen',J(T.ctx.__refresh[0])===J(['PO-101',{expectedRev:3}]));
    await T.R('window.phPoInstructionsDo("PO-102",0)');
    s.ok('no snapshot: expectedRev is 0',T.ctx.__refresh[1][1].expectedRev===0);
    s.ok('break "manager gate dropped" fails its check',card('arfat',po,{issue:src.replace('||phCanManage()!==true)return null','){return null}')}).has===true);
  }
  return s;
};
function CORE(){return require('../js/ph-core.js');}

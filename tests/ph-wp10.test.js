/* WP10: the UI fixes from Fable's study (14 Oct 2026). Drives the REAL js/ph-core.js, ph-data.js, ph-write.js, ph-i18n.js, ph-ui.js and the module files over
   tests/ph-dom.js's small DOM. Held here, each with a revert check (the named source is mutated and its check must FAIL):
     1  everybody lands on Cutting, also with an old or forbidden tab id
     2  the phone title floor (stylesheet contract; the 390px measurement is tests/smoke-layout.js)
     3  Urdu-first shows Urdu only (the English line is hidden by CSS and is the pair's title)
     4  bidi isolates around Latin / numeric values inside Urdu lines (the exact strings from the study)
     5  a held PO (and an urgent / high one) is listed in Needs attention with reason and age; a hold still leaves the stuck counts
     6  no per-page "View only" chip for the cutting floor
     7  the unreviewed-Urdu notice: once per device, dismissible, safe with blocked storage
     11 Add comment is disabled while empty; the answer is shown beside the comment box
   NOT proved: anything on a real screen or phone; the 390px title width (smoke-layout holds it in real Chromium); that the Urdu is correct. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness'),domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC={
  i18n:read('js/ph-i18n.js'),ui:read('js/ph-ui.js'),monitor:read('js/ph-mod-monitor.js'),marks:read('js/ph-mod-marks.js'),css:read('css/main.css')
};
const USERS={
  afnan:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'},
  uzaib:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'}
};
function load(S,user,o){
  o=o||{};
  const store=o.store||{};let blocked=!!o.blocked;
  const ls={getItem(k){if(blocked)throw new Error('blocked');return Object.prototype.hasOwnProperty.call(store,k)?store[k]:null;},setItem(k,v){if(blocked)throw new Error('blocked');store[k]=String(v);},removeItem(k){delete store[k];}};
  const a=require('./ph-monitor-all.js').loadApp(harness,{files:['js/ph-core.js','js/ph-data.js','js/ph-write.js'],session:USERS[user||'afnan'],currentPage:'dashboard',globals:{localStorage:ls,allPOs:[],allPasses:[]}});
  const dom=domkit.install(a.ctx);a.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(S.i18n,a.ctx,{filename:'ph-i18n.js'});
  if(o.lang)a.ctx.phI18nSetLang(o.lang);
  (o.mods||['ui']).forEach(m=>vm.runInContext(S[m],a.ctx,{filename:m+'.js'}));
  return{a,ctx:a.ctx,dom,store,R:e=>vm.runInContext(e,a.ctx)};
}
const txt=n=>String(n.textContent||'');

function checks(S){
  const o={};
  /* ── 1. default tab ── */
  {
    const U=load(S,'uzaib',{mods:['ui']}),M=load(S,'afnan',{mods:['ui']});
    o['1 default: Kashif (uzaib) lands on Cutting']=U.R("phDefaultTab('uzaib').id")==='cutting';
    o['1 default: a manager lands on Cutting']=M.R("phDefaultTab('afnan').id")==='cutting';
    o['1 default: an old link (overview, queue, calendar) or a tab that is not his lands on Cutting']=['overview','queue','calendar','masters',''].every(t=>U.R("phResolveTab('"+t+"','uzaib').id")==='cutting')&&['overview','queue','calendar'].every(t=>M.R("phResolveTab('"+t+"','afnan').id")==='cutting');
  }
  /* ── 3 + 4 + 7: i18n ── */
  {
    const U=load(S,'uzaib',{mods:[],lang:'ur-first'});
    const ur=(k,p)=>U.R('phI18nT('+JSON.stringify(k)+','+JSON.stringify(p)+",'ur')");
    const LRI='⁦',PDI='⁩';
    o['4 bidi: "Sep 2026" is isolated inside an Urdu line']=ur('cutting.st_cancelled',{po:'Sep 2026'}).indexOf(LRI+'Sep 2026'+PDI)>-1;
    o['4 bidi: "PO-105" is isolated']=ur('cutting.st_cancelled',{po:'PO-105'}).indexOf(LRI+'PO-105'+PDI)>-1;
    o['4 bidi: "Alam22" is isolated']=ur('cutting.st_cancelled',{po:'Alam22'}).indexOf(LRI+'Alam22'+PDI)>-1;
    o['4 bidi: a number parameter is isolated too']=ur('ov.hold_age_days',{n:12}).indexOf(LRI+'12'+PDI)>-1;
    o['4 bidi: a value with no Latin letter or digit (pure Urdu) is left alone']=ur('cutting.st_cancelled',{po:'پی او'}).indexOf(LRI)<0;
    o['4 bidi: the English view is byte-for-byte what it was (no isolate characters)']=U.R("phI18nT('cutting.st_cancelled',{po:'PO-105'},'en')")==='PO-105 is cancelled.';
    o['4 bidi: an English fallback line (no Urdu in the table) gets no isolates']=U.R("(function(){PH_I18N_STR['t.x']={en:'Hello {n}'};return phI18nT('t.x',{n:2},'ur');})()")==='Hello 2';
    o['4 bidi: a nested descriptor is resolved in Urdu and its own value isolated once, not twice']=(()=>{const t=U.R("phI18nT('ov.r_hold',{why:'Awaiting trim',age:phI18nD('ov.hold_age_days',{n:3})},'ur')");return t.split(LRI+'3'+PDI).length===2&&t.indexOf(LRI+'Awaiting trim'+PDI)>-1;})();
    o['4 bidi: the isolates reach the node text (Urdu-first span)']=(()=>{const n=U.R("phI18nNode(document,'cutting.st_cancelled',{po:'PO-105'},{lang:'ur-first'})");return txt(n.children[0]).indexOf(LRI+'PO-105'+PDI)>-1;})();
    const nd=U.R("phI18nNode(document,'shell.exit',null,{lang:'ur-first'})");
    o['3 urdu-only: a pair carries the English as its title (the hover hint)']=nd.getAttribute('title')==='Exit'||nd.getAttribute('title')===U.R("phI18nT('shell.exit',null,'en')");
    o['3 urdu-only: the Urdu span is first, then the English span the CSS hides']=nd.children[0].getAttribute('lang')==='ur'&&nd.children[1].getAttribute('lang')==='en';
    o['3 urdu-only: the stylesheet hides a pair\'s English line (and only a pair\'s)']=/\.phi-pair>\.phi-en\{display:none\}/.test(S.css);
    o['3 urdu-only: the English switch view is a single English span (unchanged)']=(()=>{const E=load(S,'afnan',{mods:[],lang:'en'});const n=E.R("phI18nNode(document,'shell.exit')");return n.className==='phi-en-only'&&n.children.length===0;})();
    // 7 notice
    const store={};
    const A=load(S,'uzaib',{mods:[],lang:'ur-first',store}),n1=A.R('phI18nReviewNotice(document)');
    o['7 notice: the first time on a device it is drawn, with a dismiss button']=!!n1&&n1.children.length===3&&n1.children[2].tagName==='BUTTON'&&n1.children[2].getAttribute('aria-label');
    o['7 notice: it stays for the rest of that page load until dismissed']=!!A.R('phI18nReviewNotice(document)');
    const par=A.dom.mk('div');par.appendChild(n1);A.dom.click(n1.children[2]);
    o['7 notice: dismissing removes it and it does not come back']=n1.parentNode===null&&A.R('phI18nReviewNotice(document)')===null;
    const B=load(S,'uzaib',{mods:[],lang:'ur-first',store});
    o['7 notice: a later page load on the same device (flag stored) draws nothing']=B.R('phI18nReviewNotice(document)')===null;
    const C=load(S,'uzaib',{mods:[],lang:'ur-first',blocked:true});
    o['7 notice: blocked storage never throws (shown once per page load)']=(()=>{let r;try{r=C.R('phI18nReviewNotice(document)');}catch(e){return false;}return!!r;})();
  }
  /* ── 5 + 6 + floor overview: monitor ── */
  {
    const NOW=Date.UTC(2026,9,12,5,0,0),DAY=86400000;
    const stg={};['cutting','bundling','stitching','printing','washing','qc'].forEach(k=>{stg[k]={done:false,doneAt:null,doneBy:null};});
    const po=(id,x)=>Object.assign({id:id,fbKey:id,name:'Tee '+id,code:'GST0',qty:100,sizes:{S:100},poStatus:'in_production',currentStage:'cutting',stages:JSON.parse(JSON.stringify(stg)),ts:NOW-3*DAY,releasedAt:NOW-30*DAY,createdAt:'2026-10-09'},x||{});
    const T=load(S,'afnan',{mods:['ui','marks','monitor']});
    T.ctx.__pos=[po('PO-1'),po('PO-2'),po('PO-3'),po('PO-4',{currentStage:'bundling',stages:Object.assign(JSON.parse(JSON.stringify(stg)),{cutting:{done:true,doneAt:new Date(NOW-DAY).toISOString(),doneBy:'x'}})})];
    // marks: PO-1 held (urgent), PO-2 urgent only, PO-3 nothing, PO-4 held
    T.R("phMarksState=function(){return{ok:true,failed:false,state:'ok',text:null,truncated:false};}");
    T.R("phMarkOf=function(id){return({'PO-1':{fbKey:'PO-1',marks:{hold:{reason:'Waiting for the trim'},priority:'urgent'},updatedAt:"+(NOW-4*DAY)+"},'PO-2':{fbKey:'PO-2',marks:{priority:'high'},updatedAt:"+(NOW-DAY)+"},'PO-4':{fbKey:'PO-4',marks:{hold:{reason:'Customer asked'}},updatedAt:"+NOW+"}})[id]||null;}");
    T.R("phPoOnHold=function(id){return id==='PO-1'||id==='PO-4';}");
    const M=T.R("phmBuildModel({now:"+NOW+",range:{},pos:__pos,jobs:[],settingsRaw:null,errors:{}})");
    const held=M.attention.held||[],marked=M.attention.marked||[];
    o['5 hold: a held PO has a line in Needs attention (PO-1 and PO-4, oldest mark first)']=held.map(r=>r.id).join()==='PO-1,PO-4';
    o['5 hold: the line carries the reason and the age']=(()=>{const t=String(held[0]&&held[0].detail||'');return/Waiting for the trim/.test(t)&&/4 days/.test(t);})();
    o['5 hold: a hold made today reads "today", not 0 days']=/today/.test(String(held[1]&&held[1].detail||''));
    o['5 hold: an urgent / high PO that is NOT held is listed apart (PO-2)']=marked.map(r=>r.id).join()==='PO-2';
    o['5 hold: a held PO is still out of the stuck / delayed counts (attention items unchanged)']=!M.attention.items.some(i=>i.ep.id==='PO-1'||i.ep.id==='PO-4');
    const host=T.dom.mk('div');T.ctx.__M=M;T.ctx.__host=host;
    T.R('__host.appendChild(_phmAttentionCard(__M,__host,{limit:5}))');
    const gh=T.dom.all(host,n=>n.tagName==='H4');
    o['5 hold: the card prints "On hold (2)" as a heading']=gh.some(h=>/On hold \(2\)/.test(txt(h)));
    o['5 hold: the rows of the group are drawn under it']=T.dom.all(host,n=>/phm-att-group-hold/.test(n.className)).length===1&&/Waiting for the trim/.test(txt(host));
    o['5 hold: marks unreadable = no hold line and no guess']=(()=>{T.R("phMarksState=function(){return{ok:false,failed:true,state:'error',text:'x',truncated:false};}");const M2=T.R("phmBuildModel({now:"+NOW+",range:{},pos:__pos,jobs:[],settingsRaw:null,errors:{}})");return(M2.attention.held||[]).length===0;})();
    // 6 view only
    o['6 chip: no per-page View only chip for the cutting floor']=(()=>{const F=load(S,'uzaib',{mods:['ui']});F.ctx.__x={readOnly:true,user:'uzaib'};return F.R('phViewChipOn(__x)')===false&&F.R("phViewChipOn({readOnly:true,user:'raees'})")===true&&F.R("phViewChipOn({readOnly:false,user:'afnan'})")===false;})();
  }
  /* ── 11: marks ── */
  {
    const T=load(S,'afnan',{mods:['ui','marks']});
    T.R("phMarksState=function(){return{ok:true};}");
    T.R("phMarkOf=function(id){return{fbKey:id,marks:{hold:{reason:'No trim'},priority:'urgent',label:'Rush order'},noteCount:3};}");
    // 11 comment box
    T.R("phCanManage=function(){return true;}");
    T.R("_phmkDraft={po:'PO-1',priority:'normal',holdOn:false,holdReason:'',highlight:'',label:'',note:''}");
    let panel=T.R("phmkPanelNode('PO-1',{repaint(){}})");
    let add=T.dom.byClass(panel,'phmk-add')[0];
    o['11 comment: Add comment is disabled while the box is empty']=!!add&&add.getAttribute('disabled')!==null;
    const ta=T.dom.all(panel,n=>n.tagName==='TEXTAREA')[0];ta.value='  ';T.dom.dispatch(ta,'input');
    o['11 comment: spaces only keep it disabled']=add.getAttribute('disabled')!==null;
    ta.value='Check the trim';T.dom.dispatch(ta,'input');
    o['11 comment: text enables it']=add.getAttribute('disabled')===null;
    T.R("_phmkMsg={po:'PO-1',ok:false,where:'comment',text:'Could not save: offline'}");
    panel=T.R("phmkPanelNode('PO-1',{repaint(){}})");
    const cm=T.dom.byClass(panel,'phmk-comments')[0],act=T.dom.byClass(panel,'phmk-act')[0];
    o['11 comment: the refusal is shown inside the comments section (beside the box)']=!!cm&&T.dom.byClass(cm,'phmk-msg-cmt').length===1&&/offline/.test(txt(cm));
    o['11 comment: and not up with Save / Clear']=T.dom.all(panel,n=>/phmk-msg/.test(n.className)&&!/phmk-msg-cmt/.test(n.className)).length===0;
  }
  /* ── 2: stylesheet contract for the phone bar ── */
  {
    o['2 phone bar: the role chip leaves a phone under 481px']=/@media \(max-width:480px\)\{\.ph-tk-chip\{display:none!important\}\}/.test(S.css);
    o['2 phone bar: the title keeps a readable floor (min-width 96px) after its flex rule']=(()=>{const a=S.css.indexOf('.ph-tk-title{flex:1;min-width:0'),b=S.css.indexOf('.ph-tk-title{min-width:96px}');return a>0&&b>a;})();
  }
  return o;
}

const NAMES=[];
module.exports=async function(){
  const s=suite('ph-wp10');
  const res=checks(SRC);
  Object.keys(res).forEach(k=>{NAMES.push(k);s.ok(k,!!res[k]);});
  s.section('wiring');
  const html=read('index.html'),sw=read('sw.js');
  s.ok('CACHE_VERSION is v328 or later',+(/CACHE_VERSION = 'v(\d+)'/.exec(sw)||[0,0])[1]>=328);   // QC5: a number compare (v340 broke the old 32x/33x pattern)
  const tag=f=>(new RegExp('/'+f.replace(/\./g,'\\.')+'\\?v=([0-9a-zA-Z]+)').exec(html)||[])[1];
  const files=['css/main.css','js/ph-i18n.js','js/ph-ui.js','js/ph-mod-monitor.js','js/ph-mod-marks.js'];
  const tags=files.map(tag);
  s.ok('the five files carry distinct ?v tags',tags.every(Boolean)&&new Set(tags).size===files.length);
  s.ok('no new top-level name is declared twice across the Production Ops files',(()=>{const seen={};let dup=false;['ph-core','ph-i18n','ph-ui','ph-mod-cutting','po-entry','po-sheet','ph-mod-monitor','ph-mod-marks'].forEach(f=>{for(const m of read('js/'+f+'.js').matchAll(/^(?:function|const|let)\s+([A-Za-z_$][\w$]*)/gm)){if(seen[m[1]]&&seen[m[1]]!==f)dup=true;seen[m[1]]=f;}});return!dup;})());
  s.ok('the new CSS is tokens only (no literal colour in the WP10 rules)',!/#[0-9a-fA-F]{3,8}\b/.test((SRC.css.match(/\.phm-att-g[^\n]*|\.phm-floor[^\n]*|\.phmk-b-compact[^\n]*|\.phi-review-x[^\n]*|\.phk-ins-refresh[^\n]*/g)||[]).join('\n')));
  s.section('each guard reverted once');
  const brk=(label,file,from,to,names)=>{
    const src=SRC[file];
    if(src.split(from).length-1<1){s.ok('break target exists: '+label,false);return;}
    const S2=Object.assign({},SRC);S2[file]=src.split(from).join(to);
    let r;try{r=checks(S2);}catch(e){r={};}
    names.forEach(n=>{const k=NAMES.filter(x=>x.indexOf(n)===0)[0]||n;s.ok('revert '+label+' -> fails: '+k.slice(0,80),r[k]!==true);});
  };
  brk('the last tab is the default','ui',"return phTabsFor(u)[0]||null;","return phTabsFor(u).slice(-1)[0]||null;",['1 default: a manager lands']);
  brk('bidi isolates dropped','i18n',"return(iso===undefined?lang==='ur':iso)?_phI18nIsolate(_phI18nStr(v)):_phI18nStr(v);","return _phI18nStr(v);",['4 bidi: "Sep 2026"','4 bidi: "PO-105"','4 bidi: "Alam22"','4 bidi: a number parameter']);
  brk('English fallback gets isolates','i18n',"return _phI18nFill(raw,params,want,want==='ur'&&!!e.ur);","return _phI18nFill(raw,params,want);",['4 bidi: an English fallback']);
  brk('English line shown again','css','.phi-pair>.phi-en{display:none}','.phi-pair>.phi-en{display:block}',['3 urdu-only: the stylesheet']);
  brk('pair loses its title','i18n',"wrap.setAttribute('title',pair.en);","",['3 urdu-only: a pair carries']);
  brk('notice shown every time','i18n',"if(seen)return null;","",['7 notice: a later page load']);
  brk('notice not dismissible','i18n',"_phI18nNoticeState='dismissed';\n    if(d.parentNode)d.parentNode.removeChild(d);","",['7 notice: dismissing']);
  brk('hold lines dropped','monitor',"M.attention={held:heldRows,marked:markedRows,","M.attention={held:[],marked:[],",['5 hold: a held PO has a line','5 hold: the line carries','5 hold: an urgent / high']);
  brk('hold lines not drawn','monitor',"[['held','ov.t_on_hold','hold'],['marked','ov.t_marked','marked']].forEach(","[].forEach(",['5 hold: the card prints']);
  brk('a hold re-enters the stuck counts','monitor',"if(kind&&typeof phPoOnHold==='function'&&phPoOnHold(ep.id)){M.heldSkipped=(M.heldSkipped||0)+1;kind=null;}","",['5 hold: a held PO is still out']);
  brk('view-only chip back for him','ui',"return!(typeof phCanRecordFloor==='function'&&phCanRecordFloor(ctx.user)===true);","return true;",['6 chip: no per-page']);
  brk('Add comment never disabled','marks',"sync();\n  cm.appendChild(ta)","cm.appendChild(ta)",['11 comment: Add comment is disabled']);
  brk('comment answer back up with Save','marks',"_phmkMsg.where!=='comment'){const m=","true){const m=",['11 comment: and not up with Save']);
  brk('chip stays on a phone','css','@media (max-width:480px){.ph-tk-chip{display:none!important}}','',['2 phone bar: the role chip']);
  return s;
};

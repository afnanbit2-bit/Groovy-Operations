/* WP11 (16 Dec 2026): the flow:2 POs waiting for DATA ENTRY are visible to Kashif (uzaib) on Overview and Today's Cutting, as a lane and a chip on the
   PO Queue, and as a compact read-only line on a manager's Overview. Drives the REAL js/po-flow.js, ph-core.js, ph-data.js, ph-write.js, ph-i18n.js,
   ph-ui.js and the module files over tests/ph-dom.js's small DOM; the PO read is the Queue's own state (_phqPos), set directly (no Firestore here).
   Held, each with a revert check (the named source is mutated and its check must FAIL):
     1  poFlowEntryList (pure): draft and in-progress in; live / cancelled / legacy out; overdue first then oldest; hold + reason; passes unread
     2  Kashif's Overview: "N POs waiting for data entry (M overdue)", the first rows, an Open button per row; "0 jobs planned today" still there
     3  a phone: the row stays visible, the button is disabled and the reason is on the page as text
     4  Today's Cutting: the section is ABOVE the planned jobs, held rows show the reason and keep the button enabled, the stale badge wording is gone
     5  a manager's Overview: one read-only line + a link, no per-row buttons, no second read of pos
     6  PO Queue: a "Data entry" lane, a "Data entry N" chip, and the Reserved chip no longer counts flow:2 drafts (legacy reserved stays)
     7  states: loading / error (Retry) / unavailable are said, never "none waiting"
     8  the Open button puts a PO the app's list does not hold yet into allPOs before poeOpen; poeOpen not loaded is said
   NOT proved: anything on a real screen or phone (the layout fragments in tests/smoke-layout.js measure it in Chromium); the Urdu wording. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness'),domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC={
  flow:read('js/po-flow.js'),i18n:read('js/ph-i18n.js'),ui:read('js/ph-ui.js'),cutting:read('js/ph-mod-cutting.js'),monitor:read('js/ph-mod-monitor.js'),
  marks:read('js/ph-mod-marks.js'),queue:read('js/ph-mod-queue.js'),css:read('css/main.css')
};
const USERS={afnan:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'},uzaib:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'},raees:{uid:'u-raees',u:'raees',name:'Raees',role:'store'}};
const HOUR=3600000,DAY=86400000;
const txt=n=>String(n.textContent||'');
function load(S,user,o){
  o=o||{};
  const a=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js'],session:USERS[user||'uzaib'],currentPage:'dashboard',globals:{localStorage:{getItem(){return null;},setItem(){}},allPOs:o.allPOs||[],allPasses:[]}});
  const dom=domkit.install(a.ctx);a.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(S.flow,a.ctx,{filename:'po-flow.js'});
  vm.runInContext(S.i18n,a.ctx,{filename:'ph-i18n.js'});
  a.ctx.phI18nSetLang(o.lang||'en');
  ['ui','queue','marks','cutting','monitor'].forEach(m=>vm.runInContext(S[m],a.ctx,{filename:m+'.js'}));
  return{a,ctx:a.ctx,dom,R:e=>vm.runInContext(e,a.ctx)};
}
const stg=()=>{const s={};['cutting','bundling','stitching','printing','washing','qc'].forEach(k=>{s[k]={done:false,doneAt:null,doneBy:null};});return s;};
function fixtures(NOW){
  const base=(id,x)=>Object.assign({id:id,fbKey:id,name:'Tee '+id,code:'GST0'+id.slice(-2),qty:120,sizes:{S:120},stages:stg(),ts:NOW-2*DAY,createdAt:'2026-12-14'},x||{});
  return[
    base('PO-201',{flow:2,poStatus:'reserved',ts:NOW-12*DAY}),                                                                  // draft, over a week old (older than the overdue PO)
    base('PO-202',{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-10*DAY,releasedAt:NOW-10*DAY}),    // in progress, overdue
    base('PO-203',{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-HOUR,releasedAt:NOW-HOUR}),         // in progress, fresh
    base('PO-204',{flow:2,poStatus:'reserved',ts:NOW-DAY}),                                                                    // draft, held
    base('PO-205',{flow:2,poStatus:'in_production',currentStage:'bundling',stages:Object.assign(stg(),{cutting:{done:true,doneAt:'x',doneBy:'u'}}),cutAt:NOW-DAY}), // live
    base('PO-206',{flow:2,poStatus:'cancelled'}),
    base('PO-101',{poStatus:'reserved'}),                                                                                      // LEGACY reserved
    base('PO-102',{poStatus:'in_production',currentStage:'cutting',releasedAt:NOW-3*DAY})                                       // LEGACY at cutting
  ];
}
function ctxOf(T,user,canManage){return{canManage:!!canManage,readOnly:!canManage,user:user,get:s=>s==='jobs'?{ok:true,rows:[],truncated:false}:{ok:true,rows:[]},el:T.ctx.phEl,clear:T.ctx.phClear,status:{stages:[],failed:[]},tab:{id:'overview'},repaint(){},reload(){return Promise.resolve();}};}
function setPos(T,list){T.ctx.__pos=list;T.R("_phqPos={state:'ok',rows:__pos,at:Date.now(),err:null,truncated:false,stale:false}");}
function holdPO204(T){
  T.R("phMarksState=function(){return{ok:true,failed:false,state:'ok',text:null,truncated:false};}");
  T.R("phMarkOf=function(id){return id==='PO-204'?{fbKey:id,marks:{hold:{reason:'Waiting for the trim'}},updatedAt:Date.now()}:null;}");
  T.R("phPoOnHold=function(id){return id==='PO-204';}");
}

function checks(S){
  const o={};
  const NOW=Date.now(),FX=fixtures(NOW);
  /* ── 1. the pure helper ── */
  {
    const Fm={exports:{}};vm.runInNewContext(S.flow,{module:Fm,require:()=>require('../js/ph-core.js'),console:console},{filename:'po-flow.js'});
    const F=Fm.exports;
    const hold=id=>id==='PO-204'?{reason:'Waiting for the trim'}:null;
    const m=F.poFlowEntryList(FX,{now:NOW,settings:null,passes:null,holdOf:hold,marksRead:true});
    o['1 helper: only flow:2 drafts and in-progress POs are listed (live, cancelled, legacy are not)']=m.rows.map(r=>r.id).sort().join()==='PO-201,PO-202,PO-203,PO-204';
    o['1 helper: overdue first, then the oldest']=m.rows[0].id==='PO-202'&&m.rows[0].overdue===true&&m.rows.slice(1).map(r=>r.id).join()==='PO-201,PO-204,PO-203';
    o['1 helper: counts (2 drafts, 2 in progress, 1 overdue, 1 held)']=m.draft===2&&m.inProgress===2&&m.overdue===1&&m.held===1;
    const N=[FX[0],FX[1],Object.assign({},FX[2],{sheetVersion:1,priority:'urgent',poType:'sample'}),Object.assign({},FX[3],{sheetVersion:1,priority:'high'})],nm=F.poFlowEntryList(N,{now:NOW}).rows;
    o['1 helper: an Urgent PO of the New PO form is first, before the overdue one; High and Sample are on the row']=nm.map(r=>r.id).join()==='PO-203,PO-202,PO-201,PO-204'&&nm[0].priority==='urgent'&&nm[0].sample===true&&nm[3].priority==='high';
    o['1 helper: a row of an older PO has nothing new on it, also when that PO says Urgent']=!('priority' in nm[1])&&!('sample' in nm[1])&&F.poFlowEntryList([Object.assign({},FX[0],{priority:'urgent'})],{now:NOW}).rows.every(r=>!('priority' in r));
    const h=m.rows.filter(r=>r.id==='PO-204')[0];
    o['1 helper: a held row carries the reason']=h.onHold===true&&h.holdReason==='Waiting for the trim';
    o['1 helper: an in-progress row carries its due time (a number); a draft has none']=typeof m.rows[0].due==='number'&&m.rows.filter(r=>r.id==='PO-201')[0].due===null;
    o['1 helper: passes not read are flagged, never read as "no fabric issue" (the draft says so)']=m.passesUnread===true&&m.rows.filter(r=>r.id==='PO-201')[0].passesUnread===true;
    const withPasses=F.poFlowEntryList(FX,{now:NOW,settings:null,passes:[{poId:'201',gpType:'fabric',ts:NOW-DAY}],holdOf:hold});
    o['1 helper: passes read and one names the PO: it is in progress (repair start), not a draft']=(()=>{const r=withPasses.rows.filter(x=>x.id==='PO-201')[0];return r.state==='in_progress'&&r.repair==='start'&&withPasses.passesUnread===false;})();
    o['1 helper: marks not read are flagged (a hold would not show)']=F.poFlowEntryList(FX,{now:NOW,marksRead:false}).marksRead===false;
    o['1 helper: no list, junk or nothing gives an empty result (no throw)']=F.poFlowEntryList(null,{}).rows.length===0&&F.poFlowEntryList([null,5,'x',{flow:2}],{now:NOW}).rows.length===0;
    o['1 helper: a throwing holdOf means "not held", not a crash']=F.poFlowEntryList(FX,{now:NOW,holdOf(){throw new Error('x');}}).rows.length===4;
    o['1 helper: the due text is PKT, zone-independent']=F.poFlowDueText(Date.UTC(2026,11,18,9,30))==='Fri 18 Dec, 14:30'&&F.poFlowDueText(NaN)==='';
  }
  /* ── 2 + 3. Kashif's Overview ── */
  {
    const T=load(S,'uzaib');setPos(T,FX);holdPO204(T);
    T.R("poFlowIsPc=function(){return true;}");
    const c=ctxOf(T,'uzaib',false);T.ctx.__c=c;
    const host=T.dom.mk('div');T.ctx.__h=host;T.R('_phmRenderOverview(__h,__c)');
    const line=T.dom.all(host,n=>n.getAttribute&&n.getAttribute('data-entry-line')==='1')[0];
    o['2 overview: he is told "4 POs waiting for data entry · 1 overdue"']=!!line&&/4 POs waiting for data entry · 1 overdue/.test(txt(line));
    o['2 overview: the rows are drawn, overdue first, with the PO numbers']=T.dom.all(host,n=>/phk-entry-row/.test(n.className)).map(n=>n.getAttribute('data-po')).join()==='PO-202,PO-201,PO-204,PO-203';
    o['2 overview: every row has an "Open data entry (PC)" button (enabled on a PC)']=(()=>{const b=T.dom.all(host,n=>/phk-entry-open/.test(n.className));return b.length===4&&b.every(x=>!x.getAttribute('disabled')&&/Open data entry \(PC\)/.test(txt(x)));})();
    o['2 overview: the overdue row says Overdue in words and shows its due time']=(()=>{const r=T.dom.all(host,n=>n.getAttribute&&n.getAttribute('data-po')==='PO-202'&&/phk-entry-row/.test(n.className))[0];return/Overdue/.test(txt(r))&&/Due /.test(txt(r));})();
    o['2 overview: a draft says Draft, an in-progress PO says In progress (words, not colour)']=(()=>{const g=id=>txt(T.dom.all(host,n=>n.getAttribute&&n.getAttribute('data-po')===id&&/phk-entry-row/.test(n.className))[0]);return/Draft/.test(g('PO-201'))&&/In progress/.test(g('PO-203'));})();
    o['2 overview: "0 jobs planned today" is still on the page']=/0 jobs planned today/.test(txt(host));
    o['2 overview: a legacy PO (reserved or at cutting) is not in the list']=T.dom.all(host,n=>/phk-entry-row/.test(n.className)).every(n=>!/PO-10[12]/.test(n.getAttribute('data-po')));
    o['2 overview: the entry section comes BEFORE the jobs line']=(()=>{const kids=host.children;let iE=-1,iJ=-1;kids.forEach((k,i)=>{if(k.getAttribute&&k.getAttribute('data-entry-section')==='1')iE=i;if(/phm-floor\b/.test(k.className||''))iJ=i;});return iE>-1&&iJ>-1&&iE<iJ;})();
    o['2 overview: more than five POs: five rows and "+N more" with a button to the queue']=(()=>{const many=[];for(let i=0;i<8;i++)many.push(Object.assign({},FX[0],{id:'PO-3'+i+'0',fbKey:'PO-3'+i+'0'}));setPos(T,many);const h2=T.dom.mk('div');T.ctx.__h2=h2;T.R('_phmRenderOverview(__h2,__c)');const rows=T.dom.all(h2,n=>/phk-entry-row/.test(n.className)).length;const more=T.dom.all(h2,n=>/phk-entry-more/.test(n.className))[0];setPos(T,FX);return rows===5&&!!more&&/\+3 more/.test(txt(more));})();
    {const N=load(S,'uzaib');setPos(N,[FX[0],Object.assign({},FX[2],{sheetVersion:1,priority:'urgent',poType:'sample'})]);N.R("poFlowIsPc=function(){return true;}");N.ctx.__c=ctxOf(N,'uzaib',false);const h=N.dom.mk('div');N.ctx.__h=h;N.R('_phmRenderOverview(__h,__c)');
     const g=id=>txt(N.dom.all(h,n=>n.getAttribute&&n.getAttribute('data-po')===id&&/phk-entry-row/.test(n.className))[0]);o['2 overview: Urgent and Sample are written on the row, and not on an older one']=/Urgent/.test(g('PO-203'))&&/Sample/.test(g('PO-203'))&&!/Urgent|Sample/.test(g('PO-201'));}
    // 3. a phone
    T.R("poFlowIsPc=function(){return false;}");
    const ph=T.dom.mk('div');T.ctx.__ph=ph;T.R('_phmRenderOverview(__ph,__c)');
    o['3 phone: the rows are still listed']=T.dom.all(ph,n=>/phk-entry-row/.test(n.className)).length===4;
    o['3 phone: the button is disabled and the reason is visible text on the row']=(()=>{const b=T.dom.all(ph,n=>/phk-entry-open/.test(n.className));return b.length===4&&b.every(x=>x.getAttribute('disabled')!==null)&&T.dom.all(ph,n=>/phk-entry-pc/.test(n.className)).length===4&&/needs a computer/i.test(txt(ph));})();
    // Urdu-first
    const U=load(S,'uzaib',{lang:'ur-first'});setPos(U,FX);holdPO204(U);U.R("poFlowIsPc=function(){return true;}");U.ctx.__c=ctxOf(U,'uzaib',false);
    const uh=U.dom.mk('div');U.ctx.__uh=uh;U.R('_phmRenderOverview(__uh,__c)');
    o['2 overview: Urdu-first draws the section (Urdu node with lang="ur")']=U.dom.all(uh,n=>n.getAttribute&&n.getAttribute('lang')==='ur'&&/ڈیٹا انٹری/.test(txt(n))).length>0;
  }
  /* ── 4. Today's Cutting ── */
  {
    const T=load(S,'uzaib');setPos(T,FX);holdPO204(T);T.R("poFlowIsPc=function(){return true;}");
    T.ctx.__c=ctxOf(T,'uzaib',false);
    const host=T.dom.mk('div');T.ctx.__h=host;T.R('phkRenderTab(__h,__c)');
    const kids=host.children;let iE=-1,iT=-1;kids.forEach((k,i)=>{if(k.getAttribute&&k.getAttribute('data-entry-section')==='1')iE=i;if(/phk-sec/.test(k.className||'')&&/planned|Today/i.test(txt(k))&&iT<0&&k.getAttribute('data-entry-section')!=='1')iT=i;});
    o["4 cutting: the 'Waiting for data entry' section is above the planned jobs"]=iE>-1&&iT>-1&&iE<iT;
    o['4 cutting: the four waiting POs are listed with their buttons']=T.dom.all(host,n=>/phk-entry-open/.test(n.className)).length===4;
    const h=T.dom.all(host,n=>n.getAttribute&&n.getAttribute('data-po')==='PO-204'&&/phk-entry-row/.test(n.className))[0];
    o['4 cutting: a held row says "On hold: <reason>" and that data entry may continue']=/On hold: Waiting for the trim/.test(txt(h))&&/keep entering data/.test(txt(h));
    o['4 cutting: a held row KEEPS an enabled button (po-entry: a hold blocks make-live, never typing)']=T.dom.all(h,n=>/phk-entry-open/.test(n.className)).every(b=>b.getAttribute('disabled')===null);
    o['4 cutting: the old badge wording is gone (the key now says data entry too)']=!/Roll check and Mark complete only/.test(S.i18n)&&/Data entry \(PC\), roll check and Mark complete/.test(S.i18n);
    o['4 cutting: the section is drawn even when the jobs read failed']=(()=>{T.ctx.__c.get=()=>({ok:false,rows:null,text:'po_cut_jobs: read failed (x).'});const h2=T.dom.mk('div');T.ctx.__h2=h2;T.R('phkRenderTab(__h2,__c)');return T.dom.all(h2,n=>n.getAttribute&&n.getAttribute('data-entry-section')==='1').length===1;})();
    // a manager sees it read-only
    const M=load(S,'afnan');setPos(M,FX);holdPO204(M);M.R("poFlowIsPc=function(){return true;}");M.ctx.__c=ctxOf(M,'afnan',true);
    const mh=M.dom.mk('div');M.ctx.__mh=mh;M.R('phkRenderTab(__mh,__c)');
    o['4 cutting: a manager reads the same section and the button says "View data entry"']=M.dom.all(mh,n=>/phk-entry-open/.test(n.className)).length===4&&M.dom.all(mh,n=>/phk-entry-open/.test(n.className)).every(b=>/View data entry/.test(txt(b)));
    // a worker account in the audience (not Kashif): the rows are shown, the button is the plain one
    const W=load(S,'raees');setPos(W,FX);W.R("poFlowIsPc=function(){return true;}");W.ctx.__c=ctxOf(W,'raees',false);
    const wh=W.dom.mk('div');W.ctx.__wh=wh;W.R('phkRenderTab(__wh,__c)');
    o['4 cutting: a worker account sees the rows (the data-entry screen itself decides who may type)']=W.dom.all(wh,n=>/phk-entry-row/.test(n.className)).length===4;
  }
  /* ── 5. manager Overview ── */
  {
    const M=load(S,'afnan');setPos(M,FX);holdPO204(M);M.R("poFlowIsPc=function(){return true;}");
    M.ctx.__c=ctxOf(M,'afnan',true);
    M.R("_phmPos={state:'ok',rows:__pos,at:Date.now(),err:null,errText:'',truncated:false,p:null,refreshing:false}");
    M.R("_phqPos={state:'idle',rows:null,at:0,err:null,truncated:false,stale:false}");   // the Queue's own read is NOT used: no second read of pos
    const host=M.dom.mk('div');M.ctx.__h=host;
    let reads=0;M.ctx.phqLoadPos=function(){reads++;return Promise.resolve();};
    M.R('_phmRenderOverview(__h,__c)');
    const box=M.dom.all(host,n=>n.getAttribute&&n.getAttribute('data-entry-compact')==='1')[0];
    o['5 manager overview: one compact line "4 POs waiting for data entry · 1 overdue"']=!!box&&/4 POs waiting for data entry · 1 overdue/.test(txt(box));
    o['5 manager overview: it is read-only (no Open data entry button, one link to the PO Queue)']=!!box&&M.dom.all(box,n=>/phk-entry-open/.test(n.className)).length===0&&M.dom.all(box,n=>n.tagName==='BUTTON').length===1&&/PO Queue/.test(txt(box));
    o['5 manager overview: the link goes to the queue tab']=(()=>{let to='';M.ctx.phGoTab=function(id){to=id;return true;};M.dom.click(M.dom.all(box,n=>n.tagName==='BUTTON')[0]);return to==='queue';})();
    o['5 manager overview: it used the Overview\'s own rows (no read of pos from the entry code)']=reads===0;
    o['5 manager overview: nothing waiting = no line at all']=(()=>{M.R("_phmPos={state:'ok',rows:[],at:Date.now(),err:null,errText:'',truncated:false,p:null,refreshing:false}");const h2=M.dom.mk('div');M.ctx.__h2=h2;M.R('_phmRenderOverview(__h2,__c)');return M.dom.all(h2,n=>n.getAttribute&&n.getAttribute('data-entry-compact')==='1').length===0;})();
  }
  /* ── 6. PO Queue ── */
  {
    const T=load(S,'afnan');holdPO204(T);T.ctx.__pos=FX;
    const m=T.R("phqModel(__pos,[],{now:Date.now(),settings:{},jobsLoaded:true})");
    o['6 queue: the two drafts are in the Draft column, the two in-progress POs in In progress (4 waiting for data entry), nowhere else']=m.lanes.draft.map(t=>t.id).sort().join()==='PO-201,PO-204'&&m.lanes.inprogress.map(t=>t.id).sort().join()==='PO-202,PO-203'&&m.lanes.qc.length===0&&m.lanes.done.length===0;
    o['6 queue: legacy POs are NOT monitored (16 Dec 2026, new-style only): no column holds one of them (and the old Reserved / Cutting lanes no longer exist), and they are counted for the "older POs" line']=m.tiles.every(t=>t.flow===true)&&m.lanes.reserved===undefined&&m.lanes.cutting===undefined&&m.legacy===FX.filter(p=>p.flow!==2&&p.poStatus!=='cancelled').length&&m.legacy>=2;
    o['6 queue: a live flow:2 PO still stored at bundling reads as QC stage (QC Department Phase 1 self-heal): with QC receiving not started it is in the Live column, never in a legacy stage lane']=m.lanes.live.map(t=>t.id).join()==='PO-205'&&m.lanes.bundling===undefined;
    o['6 queue: the In progress column sorts overdue data entry first']=m.lanes.inprogress[0].id==='PO-202'&&m.lanes.inprogress[0].entry.overdue===true;
    const strip=T.R("_phqPipelineStrip(phqModel(__pos,[],{now:Date.now(),settings:{},jobsLoaded:true}),false)");
    const chips=T.dom.all(strip,n=>/ph-chip/.test(n.className)).map(txt);
    o['6 queue: the header chip says "Data entry 4"']=chips.indexOf('Data entry 4')>-1;
    o['6 queue: the Reserved chip counts neither the flow:2 drafts nor the (unmonitored) legacy reserved PO']=chips.indexOf('Reserved 1')===-1;
    o['6 queue: with no flow:2 PO the strip says "No new-style POs yet" (older POs are not monitored)']=(()=>{T.ctx.__leg=FX.filter(p=>p.flow!==2);const s2=T.R("_phqPipelineStrip(phqModel(__leg,[],{now:Date.now(),settings:{},jobsLoaded:true}),false)");const c=T.dom.all(s2,n=>/ph-chip/.test(n.className)).map(txt);return c.indexOf('No new-style POs yet')>-1&&c.indexOf('Reserved 1')===-1;})();
    // the board
    setPos(T,FX);T.ctx.__c=ctxOf(T,'afnan',true);T.R("poFlowIsPc=function(){return true;}");
    T.R("phqCanPlan=function(){return true;}");
    const host=T.dom.mk('div');T.ctx.__bh=host;T.R("_phqBoardEl=__bh;_phqCountEl=null;_phqPaintBoard(phqModel(__pos,[],{now:Date.now(),settings:{},jobsLoaded:true}),__c,true,true)");
    const lane=T.dom.all(host,n=>n.getAttribute&&n.getAttribute('data-lane')==='inprogress'&&/phq-lane/.test(n.className))[0];
    const dlane=T.dom.all(host,n=>n.getAttribute&&n.getAttribute('data-lane')==='draft'&&/phq-lane/.test(n.className))[0];
    o['6 queue: the board draws Draft first and In progress second, each headed with its count']=!!lane&&!!dlane&&/Data entry under way/.test(txt(lane))&&host.children[0].children[0]===dlane&&host.children[0].children[1]===lane;
    const tile=T.dom.all(lane,n=>n.getAttribute&&n.getAttribute('data-po')==='PO-202'&&/phq-tile/.test(n.className))[0];
    o['6 queue: an overdue tile says Overdue and In progress in words']=!!tile&&/Overdue/.test(txt(tile))&&/In progress/.test(txt(tile));
    const dt=T.dom.all(dlane,n=>n.getAttribute&&n.getAttribute('data-po')==='PO-201'&&/phq-tile/.test(n.className))[0];
    o['6 queue: a draft tile says Draft and, over a week old, "Waiting over a week"']=!!dt&&/Draft/.test(txt(dt))&&/Waiting over a week/.test(txt(dt));
    o['6 queue: an entry tile has a data-entry button; a Draft tile has no Plan button (Plan is for In progress)']=T.dom.all(tile,n=>/phq-entry-open/.test(n.className)).length===1&&T.dom.all(dt,n=>/phq-plan-btn/.test(n.className)).length===0;
  }
  /* ── 7. states ── */
  {
    const T=load(S,'uzaib');T.R("poFlowIsPc=function(){return true;}");T.ctx.__c=ctxOf(T,'uzaib',false);
    T.R("_phqPos={state:'loading',rows:null,at:0,err:null,truncated:false,stale:false}");
    T.ctx.phqLoadPos=function(){return new Promise(function(){});};
    const a=T.dom.mk('div');T.ctx.__a=a;T.R('phkRenderTab(__a,__c)');
    o['7 states: while the POs load it says so (never "none waiting")']=/Loading the POs waiting for data entry/.test(txt(a))&&!/No POs are waiting/.test(txt(a));
    T.R("_phqPos={state:'error',rows:null,at:0,err:{code:'permission-denied',message:'denied',permission:true,quota:false},truncated:false,stale:true}");
    const b=T.dom.mk('div');T.ctx.__b=b;T.R('phkRenderTab(__b,__c)');
    o['7 states: a failed read is an alert with a Retry button, not an empty list']=(()=>{const al=T.dom.all(b,n=>n.getAttribute&&n.getAttribute('role')==='alert'&&/Could not read the POs/.test(txt(n)));return al.length>0&&T.dom.all(b,n=>n.tagName==='BUTTON'&&/Retry/.test(txt(n))).length>0&&!/No POs are waiting/.test(txt(b));})();
    o['7 states: a failed read does not start a read by itself (no loop); Retry does']=(()=>{T.R('_phkEntryP=null');let n=0;T.ctx.phqLoadPos=function(){n++;return Promise.resolve();};const h=T.dom.mk('div');T.ctx.__h=h;T.R('phkRenderTab(__h,__c)');const before=n;T.dom.click(T.dom.all(h,x=>x.tagName==='BUTTON'&&/Retry/.test(txt(x)))[0]);return before===0&&n===1;})();
    T.R("_phqPos={state:'ok',rows:[],at:Date.now(),err:null,truncated:false,stale:false}");
    const c=T.dom.mk('div');T.ctx.__c2=c;T.R('phkRenderTab(__c2,__c)');
    o['7 states: read and empty says "No POs are waiting for data entry."']=/No POs are waiting for data entry\./.test(txt(c));
    o['7 states: manager holds not read: a note says a hold would not show']=(()=>{T.ctx.__pos=FX;T.R("_phqPos={state:'ok',rows:__pos,at:Date.now(),err:null,truncated:false,stale:false}");T.R("phMarksState=function(){return{ok:false,failed:true,state:'error',text:'x',truncated:false};}");const d=T.dom.mk('div');T.ctx.__d=d;T.R('phkRenderTab(__d,__c)');return/Manager holds could not be read/.test(txt(d));})();
    const N=load(S,'uzaib');N.R("phqPosSnapshot=undefined");N.ctx.__c=ctxOf(N,'uzaib',false);
    const e=N.dom.mk('div');N.ctx.__e=e;N.R('phkRenderTab(__e,__c)');
    o['7 states: without the queue module (no read) the section is absent, never "none waiting"']=!/Waiting for data entry/.test(txt(e))&&!/No POs are waiting/.test(txt(e));
  }
  /* ── 8. Open ── */
  {
    const T=load(S,'uzaib');T.R("poFlowIsPc=function(){return true;}");
    let opened=null;T.ctx.window=T.ctx.window||T.ctx;T.ctx.poeOpen=function(id){opened=id;return true;};T.R("window.poeOpen=poeOpen");
    let left=0;T.ctx._phTkLeave=function(){left++;};
    o['8 open: a PO the app\'s list does not hold yet is put into allPOs, then poeOpen is called, after the takeover is left']=(()=>{const r=T.R("phkEntryOpen({id:'PO-201',src:{id:'PO-201',flow:2,poStatus:'reserved'}})");return r===true&&opened==='PO-201'&&left===1&&T.R("allPOs.some(function(p){return p.fbKey==='PO-201';})");})();
    o['8 open: a PO already in the list is not added twice']=(()=>{T.R("phkEntryOpen({id:'PO-201',src:{id:'PO-201',flow:2}})");return T.R("allPOs.filter(function(p){return p.fbKey==='PO-201';}).length")===1;})();
    o['8 open: a row with no document and not in the list is refused with a message (poeOpen not called)']=(()=>{opened=null;const toasts=[];T.ctx.showToast=function(m){toasts.push(m);};const r=T.R("phkEntryOpen({id:'PO-999',src:null})");return r===false&&opened===null&&toasts.length===1;})();
    const U=load(S,'uzaib');const toasts=[];U.ctx.showToast=function(m){toasts.push(m);};U.R("window.poeOpen=undefined");
    o['8 open: poeOpen not loaded is said']=U.R("phkEntryOpen({id:'PO-201',src:{id:'PO-201'}})")===false&&toasts.length===1;
  }
  return o;
}

const NAMES=[];
module.exports=async function(){
  const s=suite('ph-kashif-entry');
  const res=checks(SRC);
  Object.keys(res).forEach(k=>{NAMES.push(k);s.ok(k,!!res[k]);});
  s.section('wiring');
  const html=read('index.html'),sw=read('sw.js');
  s.ok('CACHE_VERSION is v398 or later',+(/CACHE_VERSION = 'v(\d+)'/.exec(sw)||[0,0])[1]>=398);
  const tag=f=>(new RegExp('/'+f.replace(/\./g,'\\.')+'\\?v=([0-9a-zA-Z]+)').exec(html)||[])[1];
  const files=['css/main.css','js/po-flow.js','js/ph-i18n.js','js/ph-mod-queue.js','js/ph-mod-cutting.js','js/ph-mod-monitor.js'];
  const tags=files.map(tag);
  s.ok('the six changed files carry distinct ?v tags',tags.every(Boolean)&&new Set(tags).size===files.length);
  s.ok('every new string has an Urdu line and is flagged review:true',(()=>{const m=SRC.i18n.match(/A\('(entry\.[a-z_]+|queue\.lane_entry|queue\.entry_n)'/g)||[];const ctx=vm.createContext({});vm.runInContext(SRC.i18n,ctx);const T=vm.runInContext('PH_I18N_STR',ctx);const keys=Object.keys(T).filter(k=>/^entry\./.test(k)||k==='queue.lane_entry'||k==='queue.entry_n');return keys.length>=20&&keys.every(k=>T[k].ur&&T[k].review===true)&&m.length===keys.length;})());
  s.ok('the new CSS is tokens only (no literal colour)',!/#[0-9a-fA-F]{3,8}\b/.test((SRC.css.match(/\.phk-entry[^\n]*|\.phq-entry-open[^\n]*/g)||[]).join('\n')));
  s.ok('the new entry code never writes (no Firestore write API in the entry block)',!/(setDoc|updateDoc|addDoc|deleteDoc|runTransaction|writeBatch)\s*\(/.test(SRC.cutting.slice(SRC.cutting.indexOf('WP11: flow:2 POs waiting'),SRC.cutting.indexOf('function phkRenderTab'))));
  s.ok('buttons are at least 44px (48px on a phone)',/\.phq-entry-open\{min-height:44px\}/.test(SRC.css)&&/\.phk-entry-open\{min-height:48px\}/.test(SRC.css)&&/\.phq-entry-open\{min-height:48px\}/.test(SRC.css)&&/\.ph-btn\.phk-btn,\.phk-btn\{min-height:48px/.test(SRC.css));
  s.section('each guard reverted once');
  const brk=(label,file,from,to,names)=>{
    const src=SRC[file];
    if(src.split(from).length-1<1){s.ok('break target exists: '+label,false);return;}
    const S2=Object.assign({},SRC);S2[file]=src.split(from).join(to);
    let r;try{r=checks(S2);}catch(e){r={};}
    names.forEach(n=>{const k=NAMES.filter(x=>x.indexOf(n)===0)[0]||n;s.ok('revert '+label+' -> fails: '+k.slice(0,80),r[k]!==true);});
  };
  // (the flow !== 2 test in poFlowEntryList is redundant behind poFlowState, which answers 'legacy' with no state: not claimed as a guard)
  brk('live POs listed too','flow',"if (st.state !== 'draft' && st.state !== 'in_progress') return;\n    let qty","let qty",['1 helper: only flow:2']);
  brk('sort not overdue first','flow',"if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;","",['1 helper: overdue first']);
  brk('hold lost','flow',"onHold: !!hold, holdReason:","onHold: false, holdReason:",['1 helper: a held row carries']);
  brk('passes unread not flagged','flow',"passesUnread: st.repair === 'unread',","passesUnread: false,",['1 helper: passes not read']);
  brk('Kashif Overview without the section','monitor',"if(typeof phkEntrySection==='function'){const es=phkEntrySection(ctx,{limit:5});if(es)host.appendChild(es);}","",['2 overview: he is told','2 overview: the rows are drawn','2 overview: every row has']);
  brk('entry section after the jobs line','monitor',"if(typeof phkEntrySection==='function'){const es=phkEntrySection(ctx,{limit:5});if(es)host.appendChild(es);}\n  const jobs=ctx.get('jobs');\n  const card=E('section','ph-card phm-floor');","const jobs=ctx.get('jobs');\n  const card=E('section','ph-card phm-floor');",['2 overview: the entry section comes BEFORE']);
  brk('no row limit','cutting',"const lim=typeof opt.limit==='number'?opt.limit:n;","const lim=n;",['2 overview: more than five']);
  brk('phone button stays enabled','cutting',"if(!pc){b.setAttribute('disabled','');b.setAttribute('aria-disabled','true');}","",['3 phone: the button is disabled']);
  brk('phone note missing','cutting',"if(!pc)act.appendChild(E('p','phk-muted phk-entry-pc',phI18nD('entry.pc_only')));","",['3 phone: the button is disabled']);
  brk('a hold disables the button','cutting',"if(!pc){b.setAttribute('disabled','');","if(!pc||r.onHold){b.setAttribute('disabled','');",['4 cutting: a held row KEEPS']);
  brk('hold reason not shown','cutting',"li.appendChild(E('p','phk-entry-holdline',r.holdReason?phI18nD('entry.hold',{why:r.holdReason}):phI18nD('entry.hold_nowhy')));","",['4 cutting: a held row says']);
  brk('section below the jobs','cutting',"host.appendChild(head);\n  const _es=phkEntrySection(ctx,{});if(_es)host.appendChild(_es);","host.appendChild(head);",["4 cutting: the 'Waiting for data entry' section is above",'4 cutting: the four waiting POs','4 cutting: a manager reads','4 cutting: a worker account','4 cutting: the section is drawn even']);
  brk('old badge wording back','i18n',"A('cut.blurb_floor','Data entry (PC), roll check and Mark complete'","A('cut.blurb_floor','Roll check and Mark complete only'",['4 cutting: the old badge wording']);
  brk('manager gets a second read','monitor',"const ec=phkEntryCompact(ctx,_phmPos.rows);","const ec=phkEntryCompact(ctx);",['5 manager overview: it used the Overview','5 manager overview: one compact line']);
  brk('manager line has Open buttons','cutting',"  box.appendChild(_phkBtn('ph-btn phk-btn',phI18nD('entry.open_queue')","  box.appendChild(_phkBtn('ph-btn phk-btn phk-entry-open',phI18nD('entry.open_queue')",['5 manager overview: it is read-only']);
  brk('lifecycle columns dropped','queue',"lane:step,step:step","lane:'unknown',step:step",['6 queue: draft and in-progress','6 queue: the board draws','6 queue: an overdue tile']);
  brk('reserved chip still counts drafts','queue',"Math.max(0,p.counts.reserved-entryDrafts)","p.counts.reserved",['6 queue: the Reserved chip no longer']);
  brk('data entry chip missing','queue',"strip.appendChild(chip('ph-chip-wait',phI18nD('queue.entry_n',{n:entryN})));","",['6 queue: the header chip']);
  brk('columns drawn in the wrong order','queue',"PHQ_STEPS.forEach(function(l){board.appendChild(_phqLane(","PHQ_STEPS.slice().reverse().forEach(function(l){board.appendChild(_phqLane(",['6 queue: the board draws Draft first']);
  brk('entry tiles sort by plan only','queue',"if(a.entry&&b.entry&&a.entry.overdue!==b.entry.overdue)return a.entry.overdue?-1:1;","",['6 queue: the entry lane sorts overdue first']);
  brk('loading shown as none','cutting',"if(st.state==='loading'){const p=E('p','phk-muted',phI18nD('entry.loading'));p.setAttribute('role','status');sec.appendChild(p);return sec;}","",['7 states: while the POs load']);
  brk('error shown as empty','cutting',"if(st.state==='error'&&!st.model){\n    sec.classList.add","if(false){\n    sec.classList.add",['7 states: a failed read is an alert']);
  brk('failed read retried by repaint','cutting',"if(!_phkEntryP&&(force||s.state==='idle'||s.state==='loading'||old)){","if(!_phkEntryP&&(force||s.state!=='ok'||old)){",['7 states: a failed read does not start']);
  brk('marks-unread note dropped','cutting',"if(!m.marksRead)sec.appendChild(","if(false)sec.appendChild(",['7 states: manager holds not read']);
  brk('allPOs not filled before poeOpen','cutting',"if(row.src)allPOs.push(Object.assign({},row.src,{fbKey:row.id}));","",['8 open: a PO the app']);
  brk('takeover not left','cutting',"try{if(typeof _phTkLeave==='function')_phTkLeave();}catch(e){}\n  try{return window.poeOpen(row.id)!==false;}","try{return window.poeOpen(row.id)!==false;}",['8 open: a PO the app']);
  return s;
};

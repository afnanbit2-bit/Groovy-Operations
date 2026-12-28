/* ─────────────────────────────────────────────────────────────────────────
   js/po-registry.js — the PO Registry page (classic page `po-registry`): the hub that says where every PO is.

   js/pos.js renderRegistry() draws the title and the tabs (Live | Old POs) and hands the body
   to porRegistryHTML(tab) behind `typeof` (try/catch): if this file is missing or throws, a plain list is drawn instead.
   Every decision (the mile, stuck, live or old, the order) comes from the pure core, js/por-core.js. This file only arranges it.

   LIVE: how many POs are in the chain, a strip with one tile for each mile (press = show that mile), then the list, by mile, stuck first.
   OLD POs: older ones nobody follows any more, with views, group and sort, 40 at a time (choices kept on this device).
   ONE search box for both: it always looks in both tabs, so a PO is always found. A scanned number + Enter opens the PO.
   PO page: the track of the PO first (porDetailBodyHTML). "Where is it now?" is js/po-track.js.

   Honest states: the pos read FAILED -> an error card naming pos, no rows, no counts. Gate passes or marks not read -> said, never "none".
   It writes NOTHING and never deletes.

   XSS: the body is an HTML string (Kashif's Production Ops tab mounts the same string, js/ph-mod-classic.js). Every stored
   value goes through _porEsc; a PO key in an attribute is read back with getAttribute, never spliced into script.
   Look: css/workbench.css (.wb and .por-). Globals are por / _por / POR_ prefixed (classic scripts share one lexical scope).
   ───────────────────────────────────────────────────────────────────────── */

const POR_PAGE=40;
const POR_STORE_KEY='groovy-por-view';
let _porState={tab:'live',q:'',show:'',ticks:{},view:'all',sort:'newest',group:'none',need:'',shown:POR_PAGE,open:{}};   // show: a mile or a filter of the Live tab (porShows)
let _porLoaded=false;          // the per-device choices were read once
let _porSide={state:'idle'};   // marks + cut jobs (Production Ops audience only)
let _porQTimer=null;
let _porFresh={run:false,say:''};
let _porBack=null;             // {top, fb}: where the list stood when a PO was opened from it

function _porEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function _porNum(n){return typeof n==='number'&&isFinite(n)?n.toLocaleString('en-US'):'-';}
function _porCount(n,one){return _porNum(n)+' '+one+(n===1?'':'s');}
function _porRestore(){
  if(_porLoaded)return;_porLoaded=true;
  try{
    const raw=typeof localStorage!=='undefined'&&localStorage?localStorage.getItem(POR_STORE_KEY):null;
    const o=raw?JSON.parse(raw):null;
    if(o&&typeof o==='object'){
      if(POR_VIEWS.some(function(v){return v.id===o.view;}))_porState.view=o.view;
      if(POR_SORTS.some(function(v){return v.id===o.sort;}))_porState.sort=o.sort;
      if(POR_GROUPS.some(function(v){return v.id===o.group;}))_porState.group=o.group;
    }
  }catch(e){}
}
function _porSave(){
  try{if(typeof localStorage!=='undefined'&&localStorage)localStorage.setItem(POR_STORE_KEY,JSON.stringify({view:_porState.view,sort:_porState.sort,group:_porState.group}));}catch(e){}
}
function _porUser(){return typeof session!=='undefined'&&session&&typeof session.u==='string'?session.u:'';}
function _porRole(){return typeof session!=='undefined'&&session?session.role:'';}
// Faizan (packing, QC Ops) reaches QC through the QC Department, not this registry (owner, Oct 2026: yes to the default).
function porRestricted(){return _porRole()==='packing';}
function _porCanSide(){try{return typeof phCanSee==='function'&&phCanSee()===true;}catch(e){return false;}}

/* ── data ─────────────────────────────────────────────────────────────── */
function _porPosState(){
  const failed=typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed)?_posLoadFailed:null;
  if(failed&&failed.indexOf('pos')>=0)return'error';
  const list=typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[];
  if(!list.length&&(typeof _posLoadAt==='undefined'||_posLoadAt===null))return'loading';
  return'ok';
}
function _porSideRows(stage){
  if(!_porCanSide()||typeof phGet!=='function')return null;
  const g=phGet(stage);
  return g&&g.ok&&Array.isArray(g.rows)?g.rows:null;
}
function _porSideEnsure(){
  if(!_porCanSide()||typeof phLoadStage!=='function'){_porSide={state:'skipped'};return;}
  if(_porSide.state!=='idle')return;
  _porSide={state:'loading'};
  Promise.all(['marks','jobs'].map(function(s){return phLoadStage(s);})).then(function(){_porSide={state:'done'};_porRepaint();_porDetailRepaint();},function(){_porSide={state:'done'};_porRepaint();_porDetailRepaint();});
}
function _porSettings(){
  let stuck=POR_DEFAULTS.stuckDays;
  try{if(typeof phSettingsNow==='function'){const st=phSettingsNow();if(st&&typeof st.stuckDays==='number')stuck=st.stuckDays;}}catch(e){}
  return{stuckDays:stuck,noFabricDays:POR_DEFAULTS.noFabricDays};
}
// flow:2 only: the Production Ops calendar (off weekdays, skip days) the 48 hour entry clock runs on. null = not read (Sunday only).
function _porFlowSettings(){
  try{if(typeof phSettingsInfo==='function'){const i=phSettingsInfo();return i&&i.known?i.settings:null;}}catch(e){}
  return null;
}
// The model for the current data (pure core). now: ms (default the clock).
function porBuild(now){
  return porModel(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[],_porIdxNow(),Object.assign({now:typeof now==='number'?now:Date.now(),flowSettings:_porFlowSettings(),lib:_porLib()},_porSettings()));
}

/* ── the picture (same order as the QC screens' chain, never a copy) ───────────── */
function _porImgSafe(u){const s=String(u==null?'':u).trim();return/^https:\/\/[^\s"'<>]+$/.test(s)?s:'';}
function porImageHTML(po,size){
  const P=po||{};
  let chain=[];
  if(typeof phqcImage==='function'){try{chain=(phqcImage(P).chain||[]).map(function(c){return c.src;});}catch(e){chain=[];}}
  else chain=[_porImgSafe(P.imgFront),_porImgSafe(P.imgBack)].filter(Boolean);
  chain=chain.map(_porImgSafe).filter(Boolean);
  const code=String(P.code||'').trim(),name=String(P.name||'').trim(),id=String(P.id||P.fbKey||'');
  const alt=code&&name?code+', '+name:(code||name||id);
  const cls='wb-pic por-img-'+(size==='head'?'head':'tile');
  const tile='<span class="por-tile"><b class="por-tile-code">'+_porEsc(code||id)+'</b><span class="por-tile-none">No photo</span></span>';
  if(!chain.length)return'<span class="'+cls+'" data-img-from="none">'+tile+'</span>';
  return'<span class="'+cls+'"><img class="por-pic" src="'+_porEsc(chain[0])+'" alt="'+_porEsc(alt)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-at="0" data-chain="'+_porEsc(JSON.stringify(chain))+'" data-code="'+_porEsc(code||id)+'" onerror="window.porImgNext&&window.porImgNext(this)"></span>';
}
// The next picture of the chain when one fails, then the code tile (built with textContent).
function porImgNext(img){
  try{
    const chain=JSON.parse(img.getAttribute('data-chain')||'[]');
    const at=(parseInt(img.getAttribute('data-at'),10)||0)+1;
    if(at<chain.length&&_porImgSafe(chain[at])){img.setAttribute('data-at',String(at));img.src=chain[at];return;}
    const box=img.parentNode;if(!box)return;
    const t=document.createElement('span');t.className='por-tile';
    const b=document.createElement('b');b.className='por-tile-code';b.textContent=img.getAttribute('data-code')||'';
    const n=document.createElement('span');n.className='por-tile-none';n.textContent='No photo';
    t.appendChild(b);t.appendChild(n);
    box.removeChild(img);box.appendChild(t);box.setAttribute('data-img-from','none');
  }catch(e){}
}

/* ── words ────────────────────────────────────────────────────────────── */
function _porDayShort(day){
  if(!day||!/^\d{4}-\d{2}-\d{2}$/.test(day))return'';
  return(+day.slice(8,10))+' '+_POR_MONTHS[+day.slice(5,7)-1];
}
function _porMsDay(ms){return ms==null?'':_porDayShort(porDay(ms));}
function _porMsTime(ms){return typeof ms==='number'?_porMsDay(ms)+' '+new Date(ms+5*3600000).toISOString().slice(11,16):'';}   // the clock of Pakistan
// QC's numbers, in words: what it counted, what is still open there, what never came.
function _porQcText(f){const Q=f.qc;return Q.rec>0?'QC received '+_porNum(Q.rec)+(Q.cut!==null?' of '+_porNum(Q.cut):'')+(Q.sent>0?', sent '+_porNum(Q.sent):''):'';}
function _porOpenText(f){const Q=f.qc;return Q.odd?"QC's numbers do not add up":[[Q.sort,'to sort'],[Q.repair,'in repair'],[Q.ready,'ready, not sent'],[Q.box,'B-stock not boxed']].filter(x=>x[0]>0).map(x=>_porNum(x[0])+' '+x[1]).join(', ');}
function _porShortText(f){const Q=f.qc,n=Q.cut!==null?Q.cut-Math.max(0,Q.rec):0;return n>0&&(f.flow||Q.rec>0)?_porNum(n)+' not received':'';}
// The gate pass to the vendor, in words: how much came back, what never will. Damage has no field on a pass, so it is said as not counted, never as 0.
function _porVendorText(f){
  const v=f.vendor,left=v.sent-v.back;
  return['gate pass '+v.ids.join(', '),v.back>0||v.over?_porNum(v.back)+' of '+_porNum(v.sent)+' back':'',v.short?_porNum(v.short)+' missing'+(v.why?' ('+v.why+')':''):v.over&&left>0?_porNum(left)+' not counted':'',v.over?'damage not counted':'',v.due?'due back '+_porDayShort(v.due):''].filter(Boolean).join(', ');
}
// What the PO waits for, or what is known, in one plain line.
function _porSay(f){
  const m=f.mile,d=_porMsDay(m.sinceMs),told=(m.how==='move'&&m.by?', told by '+m.by:'')+(m.seen&&porDay(m.seen.ms)!==porDay(m.sinceMs)?'. Still there '+_porMsDay(m.seen.ms)+', '+m.seen.by:''),tail=l=>l.filter(Boolean).map(x=>'. '+x).join('');
  if(m.id==='cancelled')return'Cancelled'+(d?' '+d:'')+(f.cancelled&&f.cancelled.reason?': '+f.cancelled.reason:'');
  if(m.id==='done')return'Finished'+(d?' '+d:'')+told+tail([_porShortText(f)]);
  if(m.id==='draft')return f.flow&&f.flow.repair==='unread'?'Waiting for cutting. The gate passes could not be read, so it may have started.':f.flow?'Waiting for cutting':'Not released';
  if(m.id==='cutting'){
    if(f.flow)return f.flow.overdue?'Kashif has not finished the entry. It was due '+_porMsTime(f.flow.due):'Kashif is entering the cut'+(f.flow.due?'. Due '+_porMsTime(f.flow.due):'');
    if(f.fabric.state==='unread')return'Fabric: the gate passes could not be read';
    return f.fabric.state==='none'?'No fabric given yet':'Fabric given '+d+(f.fabric.master?' to '+f.fabric.master:'')+', cut not entered';
  }
  if(m.how==='back')return m.label+(d?' '+d:'')+', '+_porVendorText(f)+tail([m.id==='cut'?'Nobody has said where it went':'At QC, to be counted again',_porQcText(f)]);
  if(m.id==='cut')return'Cut'+(d?' on '+d:'')+'. Nobody has said where it went'+tail([_porQcText(f)]);
  if(m.id==='qc'){
    const Q=f.qc,open=Q.rec>0?_porOpenText(f):'';
    return'At QC'+(d?' since '+d:'')+told+tail([_porQcText(f)||'Nothing counted yet',Q.closed?'QC closed it'+(Q.closedMs?' '+_porMsDay(Q.closedMs):''):'',open&&'Still open: '+open,Q.closed?_porShortText(f):'']);
  }
  if(m.id==='unknown')return'The record does not say where it is';
  return'At '+(f.vendor&&f.vendor.dest||m.label)+(d?' since '+d:'')+told+(f.vendor?', '+_porVendorText(f):'')+tail([m.id==='dye'||f.qc.whole?(f.at.qc?_porNum(f.at.qc)+' more at QC':''):_porQcText(f)]);
}
// "Next: Printing?" and why. A tick on the PO is a fact, everything else is only worked out.
function _porNextHTML(f){const n=f.next;return n?'<small class="por-next">Next: <b>'+_porEsc(n.label)+(n.sure||!n.id?'':'?')+'</b> <span>('+_porEsc(n.why)+')</span></small>':'';}
function _porBadges(f){
  const b=(cls,t,title)=>'<span class="por-tag '+cls+'"'+(title?' title="'+_porEsc(title)+'"':'')+'>'+_porEsc(t)+'</span>',out=[],due=porDay(f.po.dueDate),late=due&&f.live?porDaysBetween(due,porDay(Date.now())):null;
  if(f.priority==='urgent')out.push(b('urg','Urgent'));
  if(f.priority==='high')out.push(b('amb','High'));
  if(f.held)out.push(b('amb','On hold'+(f.mark.hold.reason?': '+f.mark.hold.reason:'')));
  const own=f.mark.row&&f.mark.row.marks&&f.mark.row.marks.label;if(own)out.push(b('',own));      // a text mark from the old PO Queue
  if(f.po.oversell===true)out.push(b('bad','Overselling'));
  if(typeof poFlowFloor==='function'&&poFlowFloor(f.po).sample)out.push(b('','Sample'));
  if(due)out.push(b(late>0?'bad':'','Due '+_porDayShort(due)+(late>0?', '+_porCount(late,'day')+' late':'')));
  if(f.flow&&f.flow.overdue)out.push(b('bad','Entry late'));
  if(f.qtyMismatch)out.push(b('amb','Ordered '+f.ordered+', sizes add to '+f.sizesSum));
  if(f.damageFlagged)out.push(b('bad','Damage'));
  return out.join('');
}
function _porStuckTag(f){return f.stuck?'<span class="por-tag '+(f.stuck==='stuck'?'stuck':'amb')+'">'+(f.stuck==='stuck'?'Stuck':'Waiting long')+'</span>':'';}

/* ── the row: ONE component ───────────────────────────────────────────── */
function _porDots(f){
  const s=porSteps(f,Date.now()),said={done:'done',now:'now',missed:'not told',todo:'to come'};
  return'<span class="por-dots" role="img" aria-label="'+_porEsc(s.map(x=>x.label+(x.sure?'':'?')+': '+said[x.state]).join(', '))+'">'+s.map(x=>'<i class="'+x.state+(x.id==='cut'?' ask':'')+'"></i>').join('')+'</span>';
}
// o.solo: a row on another page (Dashboard, All Active Orders): it only opens the PO.
function porRowHTML(f,o){
  const solo=o&&o.solo,k=_porEsc(f.fb),move=!solo&&typeof potCan==='function'&&potCan(f.po),acts=!solo&&porActionsFor(f).length>0,open=_porActOpen===f.fb&&!solo;
  const by=[f.code,f.creator,f.createdDay?'made '+_porDayShort(f.createdDay):''].filter(Boolean).join(' · ');
  return'<div class="por-row'+(solo?' solo':'')+'" data-mile="'+f.mile.id+'">'
    +(solo||!f.live?'':move?'<label class="por-tick"><input type="checkbox" id="por-t-'+k+'" data-por="'+k+'"'+(_porState.ticks[f.fb]?' checked':'')+' aria-label="'+_porEsc('Pick '+f.id)+'" onchange="window.porTick(this.getAttribute(\'data-por\'),this.checked)"></label>':'<span class="por-tick"></span>')
    +porImageHTML(f.po,'tile')
    +'<div class="por-nm"><button type="button" class="por-open" id="por-o-'+k+'" data-por="'+k+'" onclick="window.porOpen(this.getAttribute(\'data-por\'))"><b class="por-num">'+_porEsc(f.id)+'</b> <span class="por-name">'+_porEsc(f.name||'No name')+'</span></button><small class="por-code">'+_porEsc(by)+'</small><span class="por-tags">'+_porBadges(f)+'</span>'+(typeof pomLastHTML==='function'?pomLastHTML(f):'')+'</div>'
    +'<div class="por-pl"><b>'+_porEsc(f.place)+'</b>'+_porDots(f)+'<small>'+_porEsc(_porSay(f))+'</small>'+_porNextHTML(f)+'</div>'
    +'<div class="por-pcs"><b>'+(f.cut!==null?_porNum(f.cut)+' cut':_porNum(f.ordered)+' ordered')+'</b>'+(f.cut!==null&&f.ordered!==null?'<small>of '+_porNum(f.ordered)+' ordered</small>':'')+(f.qc.rec>0?'<small>QC received '+_porNum(f.qc.rec)+'</small>':'')+'</div>'
    +'<div class="por-days">'+(f.live&&f.days!==null?(f.days?'<b>'+_porCount(f.days,'day')+'</b><small>here</small>':'<b>Today</b>'):'')+(f.live?_porStuckTag(f):'')+'</div>'
    +(solo?'':'<div class="por-do">'+(move?'<button type="button" class="wb-btn wb-press por-move" id="por-w-'+k+'" data-por="'+k+'" onclick="window.porMove(this.getAttribute(\'data-por\'))">'+(f.live?'Where is it now?':'Bring to Live')+'</button>':'')
      +(acts?'<button type="button" class="wb-btn wb-press por-kebab" id="por-k-'+k+'" data-por="'+k+'" aria-expanded="'+open+'" aria-label="'+_porEsc('More for '+f.id)+'" onclick="window.porActs(this.getAttribute(\'data-por\'))">⋯</button>':'')+'</div>')
    +(open?porActionsHTML(f):'')+'</div>';
}
/* ── RG7: quick actions. Only EXISTING functions, only under their EXISTING gates (the button is never the boundary: each
   function checks its own gate again). Nothing here writes on its own. ── */
let _porActOpen=null;
function porActionsFor(f){
  const role=_porRole(),out=[];
  if(typeof window!=='undefined'&&typeof window.generatePOPdf==='function')out.push('print');
  if(f.flow&&(f.flow.state==='draft'||f.flow.state==='in_progress'))out.push('entry');    // flow:2: data entry replaces Release (Phase 3 builds the screen)
  else if(f.stage==='reserved'&&(role==='owner'||role==='manager'))out.push('release');
  if(typeof _poCanCancel==='function'&&_poCanCancel()&&f.stage!=='cancelled'&&f.stage!=='completed'&&!_poCutDone(f.po))out.push('cancel');
  let mgr=false;try{mgr=typeof phCanManage==='function'&&phCanManage()===true;}catch(e){}
  if(mgr&&/^PO-\d{3,}$/.test(f.id||''))out.push('marks');
  return out;
}
const POR_ACT_LABELS=Object.freeze({print:'Print PO',release:'Release to production',entry:'Open data entry (PC)',cancel:'Cancel PO…',marks:'Urgent, hold, notes'});
// An action that cannot run yet is drawn disabled WITH its reason as text (never a tooltip only).
function _porActGate(f,a){
  if(a==='print'&&f&&f.po&&f.po.flow===2&&typeof window!=='undefined'&&typeof window.poPrintGate==='function'){const g=window.poPrintGate(f.po);if(g&&g.ok===false)return g.reason;}
  if(a==='entry'&&(typeof window==='undefined'||typeof window.poeOpen!=='function'))return'Data entry screen not available yet';
  return'';
}
function porActionsHTML(f){
  return'<div class="por-acts" role="group" aria-label="'+_porEsc('Actions for '+f.id)+'">'+porActionsFor(f).map(function(a){
    const why=_porActGate(f,a);
    if(why)return'<span class="pofl-gated"><button type="button" class="wb-btn por-act" disabled aria-disabled="true" data-act="'+a+'">'+POR_ACT_LABELS[a]+'</button><span class="pofl-why">'+_porEsc(why)+'</span></span>';
    return'<button type="button" class="wb-btn por-act'+(a==='cancel'?' por-act-danger':'')+'" data-por="'+_porEsc(f.fb)+'" data-act="'+a+'" onclick="window.porDo(this.getAttribute(\'data-act\'),this.getAttribute(\'data-por\'))">'+POR_ACT_LABELS[a]+'</button>';
  }).join('')+'</div>';
}

// RG5: the same row for ONE PO document, for the lists outside the registry (Dashboard "Recent production orders", All Active
// Orders). js/pos.js poRowHTML() hands over to it behind `typeof` (try/catch), so those lists change with no edit of their own.
function _porIdxNow(){
  const failed=typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed)?_posLoadFailed:[];
  const passes=typeof allPasses!=='undefined'&&Array.isArray(allPasses)&&failed.indexOf('gatepasses')<0?allPasses:null;
  return porIndexCached({passes:passes,marks:_porSideRows('marks'),jobs:_porSideRows('jobs')});
}
// The products, only if the Product Library is in memory already: this page never reads them.
function _porLib(){return typeof _plibD!=='undefined'&&_plibD&&_plibD.art||null;}
function _porOf(po){return porFull(po,_porIdxNow(),Object.assign({now:Date.now(),flowSettings:_porFlowSettings(),lib:_porLib()},_porSettings()));}
function porRowForPO(po){return'<div class="por-solo"><div class="wb">'+porRowHTML(_porOf(po),{solo:true})+'</div></div>';}

/* ── the page ─────────────────────────────────────────────────────────── */
// What is on the screen: {live, old}. A search looks in both tabs and drops the mile filter, so a PO is always found.
function _porRows(model){
  const S=_porState,q=S.q.trim(),onOld=S.tab==='old';
  const old=onOld?porSelect(model,S).filter(f=>!S.need||f.needs.indexOf(S.need)>=0):q?porSelect(model,{view:'all',sort:'newest',q:q}):[];
  return{live:q?model.live.filter(f=>porMatches(f,q)):onOld?[]:model.live.filter(f=>porShows(f,S.show)),old:old};
}
function _porNotesHTML(){
  const failed=typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed)?_posLoadFailed:[],out=[];
  if(_porFresh.say)out.push(['bad',_porFresh.say]);
  if(failed.indexOf('gatepasses')>=0)out.push(['warn','The gate passes could not be read. An old PO that is being cut now may be missing under Live. Reload the app to try again.']);
  if(_porCanSide()&&_porSide.state==='done'){
    const bad=[['marks','the holds and priorities (po_marks)'],['jobs','the planned cut days (po_cut_jobs)']].filter(x=>typeof phGet==='function'&&!phGet(x[0]).ok).map(x=>x[1]);
    if(bad.length)out.push(['warn','Not read: '+bad.join(' and ')+'. They are not shown.']);
  }
  return out.map(n=>'<p class="wb-note '+n[0]+'">'+_porEsc(n[1])+'</p>').join('');
}
function _porTileHTML(m,on){
  const ask=m.id==='cut'&&m.n,ms=m.id==='draft';
  return'<li'+(m.n||m.pieces?'':' class="nil"')+'><button type="button" class="por-mile wb-press'+(ask?' ask':'')+'" id="por-m-'+m.id+'" data-show="'+m.id+'" aria-pressed="'+on+'" onclick="window.porShow(this.getAttribute(\'data-show\'))"><span class="t">'+_porEsc(m.label)+'</span><b>'+_porNum(m.n)+'</b>'
    +(m.n||m.pieces?'<small>'+_porCount(m.pieces,'piece')+'</small>':'')+(m.stuck?'<em>'+_porNum(m.stuck)+' stuck</em>':ms&&m.waiting?'<small class="long">'+_porNum(m.waiting)+' waiting long</small>':'')
    +(m.longest?'<small>longest '+_porCount(m.longest,'day')+'</small>':'')+(ask&&typeof poCanCreateNow==='function'&&poCanCreateNow()?'<small class="say">Say where</small>':'')+'</button></li>';
}
function _porChip(id,label,n,on,fn){return'<button type="button" id="por-c-'+id+'" class="por-chip" aria-pressed="'+on+'" data-v="'+_porEsc(id)+'" onclick="window.'+fn+'(this.getAttribute(\'data-v\'))">'+_porEsc(label)+' <b>'+_porNum(n)+'</b></button>';}
// Above the list. Live: the numbers, the strip, the filters. Old: what it is, the views, group and sort, what needs a look.
function _porTopHTML(model){
  const S=_porState,L=model.live,n=show=>L.filter(f=>porShows(f,show)).length;
  if(S.tab==='old'){
    const sel=(id,list,val,fn,label)=>'<label class="por-sel"><span>'+label+'</span><select class="wb-in" id="'+id+'" onchange="window.'+fn+'(this.value)">'+list.map(o=>'<option value="'+o.id+'"'+(o.id===val?' selected':'')+'>'+_porEsc(o.label)+'</option>').join('')+'</select></label>';
    const needs=POR_NEEDS.map(x=>[x.id,porSelect(model,Object.assign({},S,{q:''})).filter(f=>f.needs.indexOf(x.id)>=0).length]).filter(x=>x[1]);
    return'<p class="por-big">'+_porCount(model.old.length,'old PO')+'</p><p class="wb-mute">Old POs, not followed any more. To follow one again, say where it is now: it comes back to Live.</p>'
      +'<div class="por-chips" role="group" aria-label="Views">'+POR_VIEWS.map(v=>_porChip(v.id,v.label,model.counts[v.id],S.view===v.id,'porSetView')).join('')+'</div>'
      +'<div class="por-old">'+sel('por-sort',POR_SORTS,S.sort,'porSetSort','Sort')+sel('por-group',POR_GROUPS,S.group,'porSetGroup','Group')+'</div>'
      +(needs.length?'<details class="por-needs"'+(S.need?' open':'')+'><summary>What needs a look</summary><div class="por-chips" role="group" aria-label="Filter by what needs a look">'+needs.map(x=>_porChip(x[0],porNeedLabel(x[0]),x[1],S.need===x[0],'porNeed')).join('')+'</div></details>':'');
  }
  const stuck=n('stuck'),wait=n('waiting');
  return'<p class="por-big">'+_porCount(L.length,'PO')+' in the chain, '+_porCount(L.reduce((t,f)=>t+porPieces(f),0),'piece')+(stuck?' <em>'+_porNum(stuck)+' stuck</em>':L.length?' <span class="ok">Nothing is stuck</span>':'')+'</p>'
    +'<ol class="por-strip" aria-label="The chain">'+porStrip(L).map(m=>_porTileHTML(m,S.show===m.id)).join('')+'</ol>'
    +'<div class="por-chips" role="group" aria-label="Show">'+[['','All',L.length],['stuck','Stuck',stuck],['waiting','Drafts waiting long',wait],['urgent','Urgent',n('urgent')],['hold','On hold',n('hold')]].filter(x=>!x[0]||x[0]==='stuck'||x[2]||S.show===x[0]).map(x=>_porChip(x[0],x[1],x[2],S.show===x[0],'porShow')).join('')+'</div>';
}
function _porHead(label,rows,extra){
  const st=rows.filter(f=>f.live&&f.stuck==='stuck').length;
  return'<div class="por-gh"><h2>'+_porEsc(label)+'</h2><span class="wb-mute">'+_porCount(rows.length,'PO')+', '+_porCount(rows.reduce((t,f)=>t+porPieces(f),0),'piece')+'</span>'+(st?'<em>'+st+' stuck</em>':'')+(extra||'')+'</div>';
}
// The Live list in groups. With no filter the stuck ones come first, whatever their mile; then the rest, mile by mile. No PO twice.
function _porGroups(live){
  const stuck=_porState.show?[]:live.filter(f=>f.stuck==='stuck'),rest=live.filter(f=>stuck.indexOf(f)<0);
  return[{id:'stuck',label:'Stuck now',rows:stuck}].concat(POR_MILES.map(m=>m.id).concat('unknown').map(id=>({id:id,label:porMileLabel(id),rows:rest.filter(f=>f.mile.id===id),above:stuck.filter(f=>f.mile.id===id).length}))).filter(g=>g.rows.length);
}
function _porListHTML(model){
  const S=_porState,R=_porRows(model),q=S.q.trim();let html='';
  if(!R.live.length&&!R.old.length){
    if(!model.total)return'<div class="por-empty">No POs yet.'+(typeof session!=='undefined'&&session&&session.canPO?' <button type="button" class="wb-btn" onclick="window.showPage(\'po-create\')">New PO</button>':'')+'</div>';
    return'<div class="por-empty">'+(q?'No PO matches "'+_porEsc(q)+'".':S.tab==='live'&&!model.live.length?'No PO is in the chain now.':'No PO here.')+' <button type="button" class="wb-btn" onclick="window.porClear()">Show all</button></div>';
  }
  if(q&&R.live.length)html+=_porHead('Live POs',R.live)+R.live.map(f=>porRowHTML(f)).join('');
  else _porGroups(R.live).forEach(g=>{
    const can=g.id==='stuck'?[]:g.rows.filter(f=>typeof potCan==='function'&&potCan(f.po));   // stuck in different miles: no "Tick all" there
    html+=_porHead(g.label,g.rows,(g.above?'<span class="wb-mute">and '+g.above+' stuck, above</span>':'')+(g.id==='cut'&&can.length?'<span class="say">Say where these are</span>':'')+(can.length>1?'<button type="button" class="wb-link" id="por-a-'+g.id+'" data-show="'+g.id+'" onclick="window.porTickAll(this.getAttribute(\'data-show\'))">'+(can.every(f=>S.ticks[f.fb])?'Untick all':'Tick all '+can.length)+'</button>':''))+g.rows.map(f=>porRowHTML(f)).join('');
  });
  if(R.old.length){
    let left=S.shown;
    if(q)html+=_porHead('Old POs',R.old);
    porGroup(R.old,S.tab==='old'?S.group:'none').forEach(g=>{
      const open=S.open[g.key]!==undefined?S.open[g.key]:!g.collapsed;
      if(g.key||g.label)html+='<button type="button" class="por-ghead" id="por-g-'+_porEsc(g.key)+'" aria-expanded="'+open+'" data-g="'+_porEsc(g.key)+'" onclick="window.porGroupToggle(this.getAttribute(\'data-g\'))"><b>'+_porEsc(g.label)+'</b><span class="wb-mute">'+_porCount(g.rows.length,'PO')+', '+_porCount(g.ordered,'piece')+' ordered</span><span aria-hidden="true">'+(open?'▾':'▸')+'</span></button>';
      if(open)g.rows.forEach(f=>{if(left>0){html+=porRowHTML(f);left--;}});
    });
    const more=R.old.length-S.shown;
    if(more>0)html+='<div class="por-more"><button type="button" class="wb-btn wb-press" onclick="window.porMore()">Show '+Math.min(POR_PAGE,more)+' more</button> <span class="wb-mute">'+_porNum(more)+' not shown</span></div>';
  }
  const all=R.live.length+R.old.length;
  return html+'<div class="por-export"><button type="button" class="wb-btn wb-press" onclick="window.porExportXlsx()">Excel ('+all+')</button><button type="button" class="wb-btn wb-press" onclick="window.porExportPdf()">PDF list</button></div>';
}
function _porPickedHTML(model){
  const n=model.live.filter(f=>_porState.ticks[f.fb]).length;
  return n?'<div class="por-pick"><b>'+_porCount(n,'PO')+' picked</b><button type="button" id="por-pick-go" class="wb-btn key wb-press" onclick="window.porMoveTicked()">Where are they now?</button><button type="button" class="wb-btn wb-press" onclick="window.porTickNone()">Untick</button></div>':'';
}
function _porErrorHTML(){
  return'<div class="por-error" role="alert"><b>The PO list could not be read</b><span>pos: the read failed. Check the firestore.rules block for pos and that the published rules match the repo.</span>'
    +'<button type="button" class="wb-btn" onclick="window.porRetry()">Try again</button></div>';
}
// The body of the Live and Old tabs (js/pos.js renderRegistry hands it over). Never deletes, never writes.
function porRegistryHTML(tab){
  if(porRestricted())return'<div class="por-empty" data-por-restricted="1">The PO Registry is not on your account. Your POs are in the <b>QC Department</b>.</div>';
  _porRestore();
  const S=_porState,st=_porPosState();if(tab&&tab!==S.tab){S.tab=tab==='old'?'old':'live';S.shown=POR_PAGE;S.ticks={};}
  if(st==='error')return'<div id="por-body">'+_porErrorHTML()+'</div>';
  if(st==='loading')return'<div id="por-body"><p class="por-empty">Loading the POs…</p>'+(typeof gvSkeleton==='function'?gvSkeleton():'')+'</div>';
  setTimeout(_porSideEnsure,0);
  if(_porBack)setTimeout(_porToBack,0);
  const m=porBuild();
  return'<div id="por-body"><div id="por-notes" class="wb-notes">'+_porNotesHTML()+'</div><div id="por-top">'+_porTopHTML(m)+'</div>'
    +'<div class="por-find"><label class="por-search"><span class="por-sr">Search all POs</span><input id="por-q" class="wb-in" type="search" placeholder="Find any PO: number, code, name, colour, fabric or person" value="'+_porEsc(S.q)+'" oninput="window.porSearch(this.value)" onfocus="this.select()" onkeydown="window.porKeyIn(event)" autocomplete="off" enterkeyhint="search"></label><button type="button" id="por-scan-b" class="wb-btn wb-press" onclick="window.porScan()">Scan</button>'
    +'<span class="wb-fresh"><span id="por-at" class="wb-mute">'+_porAtText()+'</span><button type="button" id="por-re" class="wb-btn wb-press wb-busy" aria-busy="false" onclick="window.porRefresh()"><span>Refresh</span></button></span></div>'
    +'<div id="por-list" onkeydown="window.porKeyIn(event)">'+_porListHTML(m)+'</div><div id="por-pick">'+_porPickedHTML(m)+'</div></div>';
}
function _porAtText(){return typeof _posLoadAt==='number'?'Read at '+_porMsTime(Math.max(_porFresh.at||0,_posLoadAt)).slice(-5):'';}
// Repaint in place (the classic page or Kashif's hosted tab); the search box is never rebuilt and the focus stays where it was.
function _porRepaint(listOnly){
  if(typeof document==='undefined')return;
  const l=document.getElementById('por-list');if(!l)return;
  const m=porBuild(),id=document.activeElement&&document.activeElement.id,put=(k,h)=>{const e=document.getElementById(k);if(e)e.innerHTML=h;};
  if(!listOnly){put('por-notes',_porNotesHTML());put('por-top',_porTopHTML(m));}
  put('por-list',_porListHTML(m));put('por-pick',_porPickedHTML(m));
  const f=id&&id!=='por-q'&&document.getElementById(id);if(f&&f.focus)f.focus({preventScroll:true});
}
// js/po-track.js calls it after a save (or a refused one): the newer word is in memory.
function porAfterMove(){_porState.ticks={};_porRepaint();_porDetailRepaint();}

/* The Refresh button: only this part. Read again: the new-style POs, every PO somebody moved, and the few old ones that are Live by their dates; the marks; and the gate
   passes of the live POs (30 POs to a query, one or two passes to a PO), so a vendor's pass made or returned on another computer is seen. */
async function _porReadAgain(){
  const get=async q=>{const s=await getDocs(q);if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');return s.docs;},c=collection(db,'pos');
  const one=porBuild().live.filter(f=>!f.flow&&!porEvents(f.po).some(e=>e.how==='move')).map(f=>getDoc(doc(db,'pos',f.fb)));
  const r=await Promise.all([get(query(c,where('flow','==',2))),get(query(c,where('moves','!=',null))),Promise.all(one),_porCanSide()&&typeof phLoadStage==='function'?phLoadStage('marks',{force:true}):null]);
  const now=new Map();r[0].concat(r[1],r[2]).forEach(d=>{if(!d.exists||d.exists())now.set(d.id,Object.assign({},d.data(),{fbKey:d.id}));});
  allPOs=allPOs.filter(p=>now.has(p.fbKey)||p.flow!==2).map(p=>now.get(p.fbKey)||p);
  const held=new Set(allPOs.map(p=>p.fbKey));allPOs=[...now.values()].filter(p=>!held.has(p.fbKey)).concat(allPOs);
  if((typeof _posLoadFailed!=='undefined'?_posLoadFailed:[]).indexOf('gatepasses')>=0)return;     // never read: a part of them would look like all of them
  const ids=porBuild().live.map(f=>f.id),part=[];while(ids.length)part.push(ids.splice(0,30));
  const G=(await Promise.all(part.map(l=>get(query(collection(db,'gatepasses'),where('poId','in',l)))))).flat().map(d=>d.data()),asked=new Set(part.flat());
  const got=new Set(G.map(g=>g.id));allPasses=G.concat(allPasses.filter(g=>g&&!asked.has(g.poId)&&!got.has(g.id))).sort((a,b)=>(b.ts||0)-(a.ts||0));
}

/* ── the scanner and the way back ─────────────────────────────────────────
   The barcode of a PO (its number, printed on the draft) works from every place on the list and on the PO page: a scanner types the number and Enter faster than a hand.
   Typing in any other field is left alone. After a scan the box is empty again, so the next one works. ── */
const POR_SCAN_MS=100;
let _porKeys={s:'',t:0};
function _porScroller(){for(let e=document.getElementById('por-list')||document.getElementById('por-detail');e;e=e.parentElement)if(/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight)return e;return document.scrollingElement;}
function _porToBack(){
  const b=_porBack,s=document.getElementById('por-list');_porBack=null;if(!b||!s)return;
  _porScroller().scrollTop=b.top;const o=document.getElementById('por-o-'+b.fb);if(o)o.focus({preventScroll:true});
}
// A whole PO number, typed or scanned: opens that PO. False when it is no PO number or not on file (said in words when it is one).
function porGo(v,quiet){
  const k=porKey(v),po=k&&allPOs.find(p=>p&&porKey(p.id)===k);
  if(!po){if(!quiet)showToast(k?k+' is not on file.':'That is not a PO number.',true);return false;}
  clearTimeout(_porQTimer);_porQTimer=null;_porState.q='';const q=document.getElementById('por-q');if(q){q.value='';_porRepaint();}
  window.porOpen(po.fbKey);return true;
}
function _porScanKey(e){
  if(e.ctrlKey||e.altKey||e.metaKey||e.key==='Shift'||!(document.getElementById('por-body')||document.getElementById('por-detail')))return;
  const K=_porKeys,fast=e.timeStamp-K.t<=POR_SCAN_MS,t=e.target;K.t=e.timeStamp;
  if(String(e.key).length===1){K.s=fast?K.s+e.key:e.key;return;}
  const s=fast&&e.key==='Enter'?K.s.trim():'';K.s='';
  if(!/^(PO-?)?\d{3,}$/i.test(s))return;
  const field=t&&(t.isContentEditable||t.tagName==='TEXTAREA'||t.tagName==='INPUT'&&!/^(checkbox|radio|button)$/.test(t.type));
  if(field&&t.id!=='por-q'&&t.id!=='por-scan')return;
  e.preventDefault();e.stopPropagation();                               // or Enter would press the button the cursor stands on
  if(document.querySelector('dialog[open]')){showToast('Save or close this first, then scan again.',true);return;}
  if(t&&t.id==='por-scan')t.value='';
  if(!porGo(s)&&t&&t.select)t.select();
}

/* ── handlers ─────────────────────────────────────────────────────────── */
function _porKeyOk(fb){return typeof fb==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(fb);}
if(typeof window!=='undefined'){
  // porRegistryHTML, porRowHTML and porImgNext are top-level functions, so the browser already has them on window; they are
  // deliberately NOT reassigned here (a window.X= handler named after a top-level function replaced it once: The Board's freeze).
  window.porOpen=function(fb){if(!_porKeyOk(fb))return;if(typeof document!=='undefined'&&document.getElementById('por-list')){_porBack={top:_porScroller().scrollTop,fb:fb,hash:location.hash};if(!(history.state&&history.state.por))history.pushState({por:1},'');}if(typeof window.openPODetail==='function')window.openPODetail(fb);};
  window.porShow=function(v){clearTimeout(_porQTimer);_porState.show=v===_porState.show?'':v;_porState.q='';_porState.ticks={};const i=document.getElementById('por-q');if(i)i.value='';_porRepaint();};
  window.porMove=function(fb){if(_porKeyOk(fb)&&typeof potOpen==='function')potOpen(fb);};
  window.porTick=function(fb,on){if(!_porKeyOk(fb))return;if(on)_porState.ticks[fb]=1;else delete _porState.ticks[fb];_porRepaint(true);};
  window.porTickAll=function(mile){
    const g=_porGroups(_porRows(porBuild()).live).find(x=>x.id===mile),r=g?g.rows.filter(f=>potCan(f.po)):[],all=r.every(f=>_porState.ticks[f.fb]);
    r.forEach(f=>{if(all)delete _porState.ticks[f.fb];else _porState.ticks[f.fb]=1;});_porRepaint(true);
  };
  window.porTickNone=function(){_porState.ticks={};_porRepaint(true);};
  window.porMoveTicked=function(){if(typeof potOpen==='function')potOpen(porBuild().live.filter(f=>_porState.ticks[f.fb]).map(f=>f.fb));};
  window.porSetView=function(v){if(!POR_VIEWS.some(function(x){return x.id===v;}))return;_porState.view=v;_porState.need='';_porState.shown=POR_PAGE;_porSave();_porRepaint();};
  window.porSetSort=function(v){if(!POR_SORTS.some(function(x){return x.id===v;}))return;_porState.sort=v;_porState.shown=POR_PAGE;_porSave();_porRepaint(true);};
  window.porSetGroup=function(v){if(!POR_GROUPS.some(function(x){return x.id===v;}))return;_porState.group=v;_porState.shown=POR_PAGE;_porState.open={};_porSave();_porRepaint(true);};
  window.porNeed=function(id){_porState.need=_porState.need===id?'':(POR_NEEDS.some(function(n){return n.id===id;})?id:'');_porState.shown=POR_PAGE;_porRepaint();};
  window.porSearch=function(q){
    _porState.q=String(q==null?'':q).slice(0,80);_porState.shown=POR_PAGE;
    if(_porQTimer)clearTimeout(_porQTimer);
    _porQTimer=setTimeout(function(){_porQTimer=null;if(_porState.q)_porState.show='';_porRepaint();},140);
  };
  // Enter in the search box: a whole PO number (typed or scanned) opens that PO; one result opens; else the first result gets the focus. Arrows walk the results.
  window.porKeyIn=function(e){
    const inQ=e.target.id==='por-q',rows=[...document.querySelectorAll('#por-list .por-open')],at=rows.indexOf(document.activeElement);
    if(inQ&&e.key==='Enter'){
      e.preventDefault();
      if(porGo(e.target.value,true))return;
      if(_porQTimer){clearTimeout(_porQTimer);_porQTimer=null;if(_porState.q)_porState.show='';_porRepaint();}
      const now=document.querySelectorAll('#por-list .por-open');
      if(now.length===1&&_porState.q.trim())now[0].click();else if(now.length)now[0].focus();
    }else if((e.key==='ArrowDown'||e.key==='ArrowUp')&&(inQ||at>=0)){
      const to=inQ?0:at+(e.key==='ArrowDown'?1:-1);
      if(inQ&&e.key==='ArrowUp')return;
      e.preventDefault();const t=to<0?document.getElementById('por-q'):rows[Math.min(to,rows.length-1)];if(t)t.focus();
    }
  };
  // The Scan button: an empty box, ready for the scanner.
  window.porScan=function(){const q=document.getElementById('por-q');if(!q)return;q.value='';q.placeholder='Scan the barcode now, or type the PO number';if(_porState.q){_porState.q='';_porRepaint();}q.focus();};
  window.porScanIn=function(e){if(e.key!=='Enter')return;e.preventDefault();if(porGo(e.target.value))return;e.target.select();};
  window.porMore=function(){_porState.shown+=POR_PAGE;_porRepaint(true);};
  window.porGroupToggle=function(k){
    const model=porBuild(),g=porGroup(_porRows(model).old,_porState.group).filter(function(x){return x.key===k;})[0];
    const cur=_porState.open[k]!==undefined?_porState.open[k]:!(g&&g.collapsed);
    _porState.open[k]=!cur;_porRepaint(true);
  };
  window.porActs=function(fb){if(!_porKeyOk(fb))return;_porActOpen=_porActOpen===fb?null:fb;_porRepaint(true);};
  window.porDo=function(act,fb){
    if(!_porKeyOk(fb))return false;
    const po=(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).filter(function(p){return p&&(p.fbKey===fb||p.id===fb);})[0];
    if(!po)return false;
    if(porActionsFor(_porOf(po)).indexOf(act)<0)return false;          // the gate again: an action the row did not offer is refused
    _porActOpen=null;
    if(act==='print'){
      if(po.flow===2&&typeof window.poPrintGate==='function'){const g=window.poPrintGate(po);if(g&&g.ok===false){if(typeof showToast==='function')showToast(g.reason,true);return false;}}   // the gate again, before the print function
      return window.generatePOPdf(po.fbKey);
    }
    if(act==='entry'){
      if(typeof window.poeOpen!=='function'){if(typeof showToast==='function')showToast('Data entry screen not available yet.',true);return false;}
      return window.poeOpen(po.id);
    }
    if(act==='release')return window.releaseToProduction(po.fbKey);
    if(act==='cancel')return window.cancelPO(po.fbKey,po.id);
    if(act==='marks'){window.porOpen(po.fbKey);const e=document.getElementById('pom-normal');if(e)e.focus();return true;}
    return false;
  };
  window.porClear=function(){_porState.need='';_porState.view='all';_porState.shown=POR_PAGE;_porState.show='x';window.porShow('');};
  window.porRetry=function(){if(typeof loadData==='function')loadData();};
  window.porRefresh=async function(){
    if(_porFresh.run)return;const b=on=>{const e=document.getElementById('por-re');if(e){e.setAttribute('aria-busy',String(on));e.disabled=on;}};
    _porFresh.run=true;b(true);
    try{await _porReadAgain();_porFresh.say='';_porFresh.at=Date.now();}catch(e){console.warn('[po-registry] refresh failed:',e);_porFresh.say='Could not read the POs again. You see the last copy. Check the internet and press Refresh.';}
    _porFresh.run=false;b(false);_porRepaint();const t=document.getElementById('por-at');if(t)t.textContent=_porAtText();
  };
  if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('keydown',_porScanKey,true);
  // The phone's own Back button on a PO opened from the list: back to the list, at the same place. An open panel is closed first.
  if(typeof window.addEventListener==='function')window.addEventListener('popstate',function(){
    if(currentPage!=='po-detail'||!_porBack||location.hash!==_porBack.hash)return;
    if(document.querySelector('#pot dialog[open]')){history.pushState({por:1},'');_potClose();return;}
    window.showPage('po-registry');
  });
  if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('keyup',function(e){   // "/" goes to the search
    const q=e.key==='/'&&document.getElementById('por-q');if(q&&!/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName||'')&&!e.target.isContentEditable)q.focus();
  });
}

/* ══ The PO page's BODY: the track (every mile, js/por-core.js porSteps), then sizes, then the rest ════════════════════
   js/pos.js renderDetailPage() keeps its header, actions, banners and every slot other modules hang on it, and hands the BODY
   below them to porDetailBodyHTML(po) behind `typeof` (try/catch: the old body is drawn if this throws). After the page is in
   the document it calls porDetailAfter(po), which reads the PO's bundles once (one where('poId','==',id) query, bounded) and
   repaints the body. An old-style PO also keeps its old stage list, in the real flow (cutting → bundling → stitching → printing →
   washing → qc), with its Go to stage and Force advance buttons. Photos are collapsed at the foot (owner, Oct 2026). */
const POR_BUNDLES_LIMIT=500;
const POR_READ_MS=20000;
let _porDet={id:null,bundles:{state:'idle',rows:null,text:''},hist:{state:'idle',rows:null,text:''}};

function _porDayOf(x){const d=porDay(x);return d?_porDayShort(d)+' '+d.slice(0,4):'';}
function _porTlItem(state,label,lines,actions){
  return'<li class="por-tl-i por-tl-'+state+'"><span class="por-tl-dot" aria-hidden="true"></span><span class="por-tl-b"><span class="por-tl-h"><b>'+_porEsc(label)+'</b>'
    +'<span class="por-sr">'+(state==='done'?' (done)':state==='cur'?' (now)':state==='bad'?' (needs a look)':' (not yet)')+'</span></span>'
    +(lines||[]).filter(Boolean).map(function(l){return'<span class="por-tl-l">'+_porEsc(l)+'</span>';}).join('')
    +(actions?'<span class="por-tl-a">'+actions+'</span>':'')+'</span></li>';
}
function _porStageActions(po,key){
  if(po.currentStage!==key)return'';
  const fb=String(po.fbKey||'').replace(/[^A-Za-z0-9_-]/g,'');
  const st=typeof session!=='undefined'&&session&&Array.isArray(session.stages)?session.stages:[];
  const canUpdate=st.indexOf(key)>=0;
  const mgr=['owner','manager'].indexOf(_porRole())>=0;
  let a='';
  if(canUpdate)a+='<button type="button" class="mark-done-btn por-act" onclick="window.openStageWork(\''+fb+'\',\''+key+'\')">Go to stage</button>';
  if(mgr&&!canUpdate)a+='<button type="button" class="btn-sm por-act" onclick="window.ownerAdvance(\''+fb+'\',\''+key+'\')">Force advance</button>';
  if(key==='cutting'&&typeof _poCutCanOverride==='function'&&_poCutCanOverride()&&!(po.stages&&po.stages.cutting&&po.stages.cutting.done))
    a+='<button type="button" class="btn-sm por-act" onclick="window.poCutOverride(\''+fb+'\')">'+(po.cutOverride&&po.cutOverride.by?'Cut variance approved ✓':'Approve cut variance')+'</button>';
  return a;
}
function _porStageDone(po,key){return!!(po.stages&&po.stages[key]&&po.stages[key].done);}
function _porStageBy(po,key){const s=po.stages&&po.stages[key];return s?[s.doneAt?_porDayOf(s.doneAt):'',s.doneBy?'by '+s.doneBy:''].filter(Boolean).join(' '):'';}
/* The track: when it came to each mile, how long it stayed, who said so, and what nobody told. */
function _porTrackHTML(f){
  const po=f.po,fb=_porEsc(f.fb),S=porSteps(f,Date.now()),next=S.find(x=>x.state==='todo'),stages=typeof session!=='undefined'&&session&&Array.isArray(session.stages)?session.stages:[],fl=f.flow&&f.flow.state;
  const li=S.map(x=>{
    const L=[],now=x.state==='now';
    if(x.state==='missed')L.push('Nobody told');
    else if(x.state==='todo')L.push(x.part?_porCount(x.part,'piece')+' there already':x===next&&!f.next?'Next':f.next&&f.next.id===x.id?'Next':'To come');
    else{
      L.push(x.sinceMs===null?'Day not known':_porMsDay(x.sinceMs));
      if(x.how==='created'&&x.by)L.push('made by '+x.by);
      if(x.how==='move'&&x.by)L.push('told by '+x.by);
      if(x.how==='fabric'&&f.fabric.master)L.push('fabric to '+f.fabric.master);
      if(x.how==='cut'&&f.cut!==null)L.push(_porNum(f.cut)+' pieces'+(po.cutMaster?', '+po.cutMaster:''));
      if(x.out)L.push(x.out.length?porVendor(x.out).dest:'',..._porVendorText({vendor:porVendor(x.out)}).split(', '));
      if(x.id==='qc'&&now)L.push(...[_porQcText(f)||'Nothing counted yet',f.qc.rec>0?_porOpenText(f):''].filter(Boolean));
      if(x.days!==null&&x.days!==undefined)L.push(now?(x.days?_porCount(x.days,'day')+' here':'Came today'):!x.days?'left the same day':x.id==='cut'?_porCount(x.days,'day')+' with no word':'stayed '+_porCount(x.days,'day'));
    }
    return'<li class="'+x.state+(x.id==='cut'?' ask':'')+(now&&f.stuck==='stuck'?' late':'')+'"'+(now?' aria-current="step"':'')+'><b>'+_porEsc(x.label)+(x.sure?'':'?')+'</b>'+L.map(l=>'<small>'+_porEsc(l)+'</small>').join('')+(now?_porStuckTag(f):'')+'</li>';
  }).join('');
  let a='';
  if(typeof potCan==='function'&&potCan(po))a+='<button type="button" class="wb-btn key wb-press" id="por-w-'+fb+'" data-por="'+fb+'" onclick="window.porMove(this.getAttribute(\'data-por\'))">Where is it now?</button>';
  const w=typeof potUndoable==='function'?potUndoable(po):null;
  if(w)a+='<button type="button" class="wb-btn wb-press" id="por-u-'+fb+'" data-por="'+fb+'" onclick="window.potUndoLast(this.getAttribute(\'data-por\'))">Undo: '+_porEsc(porMileLabel(w.to)+', told by '+(w.byName||w.by))+'</button>';
  if((fl==='draft'||fl==='in_progress')&&stages.indexOf('cutting')>=0&&typeof window.poeOpen==='function')a+='<button type="button" class="wb-btn key wb-press" data-por="'+fb+'" onclick="window.poeOpen(this.getAttribute(\'data-por\'))">Open data entry (PC)</button>';
  if(fl==='in_progress'&&typeof _poCutCanOverride==='function'&&_poCutCanOverride())a+='<button type="button" class="wb-btn wb-press" data-por="'+fb+'" onclick="window.poCutOverride(this.getAttribute(\'data-por\'))">'+(po.cutOverride&&po.cutOverride.by?'Cut variance approved ✓':'Approve cut variance')+'</button>';
  if(fl==='live'&&f.stage!=='completed'&&typeof qcdCanSee==='function'&&qcdCanSee()===true&&typeof qcdGoPO==='function')a+='<button type="button" class="wb-btn wb-press" data-por="'+fb+'" onclick="window.qcdGoPO(this.getAttribute(\'data-por\'))">Open in QC Department</button>';
  return(a?'<div class="por-trk-a">'+a+'</div>':'')+(typeof pomHTML==='function'?pomHTML(f):'')+'<ol class="por-trk" aria-label="Where it was, where it is, what comes">'+li+'</ol>';
}
function _porTimelineHTML(po,f){
  const items=[],moved=f.visits.some(v=>v.how==='move'||v.how==='pass');            // somebody said where it is: the old list no longer marks a "now"
  const order=POR_REAL_STAGES;
  const si=order.indexOf(f.stage),done=f.stage==='completed';
  const past=function(k){const i=order.indexOf(k);return done||(si>i&&i>=0);};
  const stateOf=function(k){return past(k)||_porStageDone(po,k)?'done':f.stage===k&&!moved?'cur':'todo';};
  items.push(_porTlItem('done','Created',[[f.createdDay?_porDayOf(f.createdDay):'',f.creator?'by '+f.creator:''].filter(Boolean).join(' ')]));
  if(f.stage==='reserved')items.push(_porTlItem('cur','Released',['not released, a legacy reserve order']));
  else items.push(_porTlItem(f.releaseMs!==null||si>=0||done?'done':'todo','Released',[f.releaseMs!==null?_porDayOf(f.releaseMs)+(po.releasedBy?' by '+po.releasedBy:''):(si>=0||done?'date not recorded':'')]));
  if(f.fabric.state==='unread')items.push(_porTlItem('todo','Fabric issued',['gatepasses: not read']));
  else if(f.fabric.state==='none')items.push(_porTlItem(f.stage==='cutting'||past('cutting')?'bad':'todo','Fabric issued',[past('cutting')?'no fabric issue matched to this PO':'not issued yet']));
  else items.push(_porTlItem('done','Fabric issued',f.fabric.passes.map(function(g){
    const w=Number(g.totalWeight!=null?g.totalWeight:g.fabricQty);
    return[String(g.id||''),g.date?_porDayShort(String(g.date)):'',String(g.cutMaster||'').trim(),isFinite(w)&&w>0?w+' '+(g.fabricUnit||'kg'):''].filter(Boolean).join(' · ');
  })));
  const cutLines=[];
  if(f.cut!==null){
    cutLines.push(_porDayOf(f.cutMs)+(po.cutBy?' by '+po.cutBy:'')+' · '+f.cut+' pcs'+(Array.isArray(po.bundleIds)?' · '+po.bundleIds.length+' bundles':''));
    if(f.cutOverride)cutLines.push('outside the gate, approved'+(po.cutOverride.by?' by '+po.cutOverride.by:''));
    else if(f.ordered){const r=f.cut/f.ordered;cutLines.push(r<POR_DEFAULTS.gateMin||r>POR_DEFAULTS.gateMax?'outside the gate ('+Math.round(r*100)+'% of ordered)':'inside the gate');}
  }else cutLines.push(f.stage==='cutting'?'cut not recorded yet':past('cutting')?'no cut recorded on the PO':'');
  items.push(_porTlItem(f.cut!==null||past('cutting')?'done':stateOf('cutting'),'Cut',cutLines,_porStageActions(po,'cutting')));
  // Embellishment job: only when the PO needs one AND a printing job exists for it.
  if(f.embRequired&&typeof allPrintingJobs!=='undefined'&&Array.isArray(allPrintingJobs)){
    const jobs=allPrintingJobs.filter(function(j){return j&&(j.poNumber===po.id||j.poId===po.id);});
    if(jobs.length)items.push(_porTlItem('done','Embellishment job',jobs.map(function(j){return'stage: '+String(j.currentStage||'unknown').replace(/_/g,' ');})));
  }
  const dmg=po.damageSummary&&typeof po.damageSummary==='object'?po.damageSummary:null;
  items.push(_porTlItem(stateOf('bundling'),'Bundling',[_porStageBy(po,'bundling'),dmg?dmg.total+' damaged'+(dmg.bySize?' ('+Object.keys(dmg.bySize).filter(function(k){return dmg.bySize[k]>0;}).map(function(k){return k+' '+dmg.bySize[k];}).join(', ')+')':'')+(typeof po.damagePercent==='number'?' · '+po.damagePercent.toFixed(1)+'%':''):''],_porStageActions(po,'bundling')));
  const B=_porDet.id===po.id?_porDet.bundles:{state:'idle'};
  const bl=B.state==='ok'?B.rows.length+' bundles, '+B.rows.filter(function(b){return b&&b.stitchingDone===true;}).length+' stitched':B.state==='error'?'bundles: could not be read':B.state==='loading'?'reading bundles…':'';
  items.push(_porTlItem(stateOf('stitching'),'Stitching',[_porStageBy(po,'stitching'),f.stage==='stitching'||past('stitching')?bl:''],_porStageActions(po,'stitching')));
  items.push(_porTlItem(stateOf('printing'),'Printing',[_porStageBy(po,'printing')],_porStageActions(po,'printing')));
  items.push(_porTlItem(stateOf('washing'),'Washing',[_porStageBy(po,'washing')],_porStageActions(po,'washing')));
  items.push(_porTlItem(stateOf('qc'),'Final QC',[_porStageBy(po,'qc'),f.received!==null?'received '+f.received+(f.cut!==null?' of '+f.cut:''):''],_porStageActions(po,'qc')));
  if(f.stage==='cancelled')items.push(_porTlItem('bad','Cancelled',[f.age.words,f.cancelled&&f.cancelled.by?'by '+f.cancelled.by:'',f.cancelled&&f.cancelled.reason?'reason: '+f.cancelled.reason:'']));
  else items.push(_porTlItem(done?'done':'todo','Completed',[done?f.age.words:'']));
  return'<ol class="por-tl" aria-label="Production timeline, in the real order">'+items.join('')+'</ol>';
}
function _porSizesHTML(po){
  const B=_porDet.id===po.id?_porDet.bundles:{state:'idle'};
  const t=porSizeTable(po,B.state==='ok'?B.rows:null);
  const row=function(label,r){
    if(!r)return'';
    return'<tr><th scope="row">'+_porEsc(label)+'</th>'+t.sizes.map(function(sz){return'<td>'+_porNum(r[sz])+'</td>';}).join('')+'<td class="por-tot">'+_porNum(r.total)+'</td></tr>';
  };
  const note=B.state==='loading'?'reading bundles…':B.state==='error'?B.text:'';
  return'<div class="por-sizes-wrap"><table class="por-sizes"><thead><tr><th scope="col">Sizes</th>'+t.sizes.map(function(sz){return'<th scope="col">'+_porEsc(sz)+'</th>';}).join('')+'<th scope="col">Total</th></tr></thead><tbody>'
    +row('Ordered',t.ordered)+row('Cut',t.cut)+row('Bundles',t.bundles)+row('Stitched',t.stitched)+row('QC received',t.received)+row('Sent to warehouse',t.sent)+'</tbody></table></div>'
    +(t.ordered.total!==null&&typeof po.qty==='number'&&po.qty!==t.ordered.total?'<div class="por-note por-warn">The PO quantity is '+_porEsc(po.qty)+' but the sizes add to '+t.ordered.total+'.</div>':'')
    +(note?'<div class="por-note">'+_porEsc(note)+'</div>':'');
}
function _porMoreHTML(po,f){
  const parts=[];
  const pl=Array.isArray(po.printLog)?po.printLog:[];
  if(pl.length){const l=pl[pl.length-1];parts.push('<li><b>Prints</b> '+pl.length+' · last '+_porEsc(l&&l.stage||'')+' by '+_porEsc(l&&(l.byName||l.by)||'—')+(l&&l.at?' on '+_porEsc(_porDayOf(l.at)):'')+'</li>');}
  const jobs=typeof allPrintingJobs!=='undefined'&&Array.isArray(allPrintingJobs)?allPrintingJobs.filter(function(j){return j&&(j.poNumber===po.id||j.poId===po.id);}).length:null;
  const linked=[jobs===null?'':jobs+(jobs===1?' embellishment job':' embellishment jobs'),(Array.isArray(po.stockTransfers)?po.stockTransfers.length:0)+' stock transfers',(Array.isArray(po.packingReceipts)?po.packingReceipts.length:0)+' receipts'].filter(Boolean);
  parts.push('<li><b>Linked</b> '+_porEsc(linked.join(' · '))+'</li>');
  if(/^PO-\d{3,}$/.test(String(po.id||'')))parts.push('<li><button type="button" class="btn-outline por-act" data-po="'+_porEsc(po.id)+'" onclick="window.porCopyLink(this.getAttribute(\'data-po\'))">Copy link to this PO</button></li>');
  if(po.notes)parts.push('<li class="por-notes"><b>Notes</b> <span>'+_porEsc(po.notes)+'</span></li>');
  let hist='';
  if(_porCanSide()&&/^PO-\d{3,}$/.test(String(po.id||''))){
    const H=_porDet.id===po.id?_porDet.hist:{state:'idle'};
    hist='<div class="por-hist"><button type="button" class="btn-outline por-act" onclick="window.porHistory()">'+(H.state==='ok'?'History ('+H.rows.length+(H.truncated?'+':'')+')':'History ▸')+'</button>'
      +(H.state==='loading'?'<span class="por-note">reading…</span>':H.state==='error'?'<span class="por-note por-warn">'+_porEsc(H.text)+'</span>':'')
      +(H.state==='ok'?(H.rows.length?'<ul class="por-hist-l">'+H.rows.map(function(r){return'<li>'+_porEsc([r.at?_porDayOf(r.at):'',r.type==='po_moved'?(r.data&&r.data.undo?'last word taken back, ':'')+'now at '+porMileLabel(r.to):r.type||'',r.byName||r.by||'',r.reason||''].filter(Boolean).join(' · '))+'</li>';}).join('')+'</ul>':'<span class="por-note">no history rows</span>'):'')+'</div>';
  }
  return'<ul class="por-more-l">'+parts.join('')+'</ul>'+hist;
}
function _porPhotosHTML(po){
  const imgs=[['Front',po.imgFront],['Back',po.imgBack]].filter(function(x){return _porImgSafe(x[1]);});
  if(!imgs.length)return'<div class="por-note">No photos on this PO.</div>';
  const alt=[po.code,po.name].filter(Boolean).join(', ')||po.id;
  return'<details class="por-photos"><summary>Photos ('+imgs.length+')</summary><div class="por-photo-g">'+imgs.map(function(x){
    return'<figure class="por-fig"><figcaption>'+x[0]+'</figcaption><img class="por-photo" src="'+_porEsc(_porImgSafe(x[1]))+'" alt="'+_porEsc(alt+' ('+x[0].toLowerCase()+')')+'" loading="lazy" referrerpolicy="no-referrer"></figure>';
  }).join('')+'</div></details>';
}
function _porDetailInner(po){
  const f=_porOf(po),live=f.live||f.flow;
  const fab=[po.fabric,po.fabricCode,po.totalRoll?po.totalRoll+(String(po.totalRoll)==='1'?' roll':' rolls'):'',f.fabric.weight!==null?f.fabric.weight+' kg issued':''].filter(Boolean).join(' · ');
  const meta=[live?'':f.age.words,f.delay.words,f.season.key?(f.season.guess?'~':'')+f.season.label:'',_poPattern(po)&&'pattern '+_poPattern(po)].filter(Boolean).join(' · ');
  const needs=f.needs.filter(n=>['stuck','hold','urgent','high','qty_mismatch','entry_overdue'].indexOf(n)<0);   // the tags say those already
  return'<div class="wb por-hub"><div class="por-sum">'+porImageHTML(po,'head')+'<div class="por-sum-b">'
    +'<h2>'+_porEsc(f.name||'No name')+'</h2>'
    +'<p class="por-now"><b>'+_porEsc(f.place)+'</b>'+(f.live&&f.days!==null?' for '+_porCount(f.days,'day'):'')+' '+(f.live?_porStuckTag(f):'')+'</p>'
    +'<p>'+_porEsc(_porSay(f))+'</p>'+_porNextHTML(f)
    +'<p class="wb-mute">'+_porEsc([f.code,_porNum(f.ordered)+' ordered',f.cut!==null?_porNum(f.cut)+' cut':/^(draft|cutting)$/.test(f.mile.id)?'not cut yet':'cut pieces not entered',_porQcText(f)].filter(Boolean).join(' · '))+'</p>'
    +(fab?'<p class="wb-mute">'+_porEsc(fab)+'</p>':'')+(meta?'<p class="wb-mute">'+_porEsc(meta)+'</p>':'')
    +'<div class="por-tags">'+_porBadges(f)+needs.map(n=>'<span class="por-tag amb">'+_porEsc(porNeedLabel(n))+'</span>').join('')+'</div>'
    +'</div></div>'+_porTrackHTML(f)+'</div>'
    +'<div class="card por-card"><div class="card-title">Sizes</div>'+_porSizesHTML(po)+'</div>'
    +(f.flow?'':f.visits.some(v=>v.how==='move'||v.how==='pass')?'<details class="card por-card"><summary class="card-title">Old records, from before somebody said where it is</summary>'+_porTimelineHTML(po,f)+'</details>':'<div class="card por-card"><div class="card-title">Old stage list</div>'+_porTimelineHTML(po,f)+'</div>')
    +'<div class="card por-card"><div class="card-title">More</div>'+_porMoreHTML(po,f)+_porPhotosHTML(po)+'</div>';
}
function porDetailBodyHTML(po){
  if(!po||typeof po!=='object')return null;
  if(_porDet.id!==po.id)_porDet={id:po.id,bundles:{state:'idle',rows:null,text:''},hist:{state:'idle',rows:null,text:''}};
  // .wb not as a direct child of #main-content: css/workbench.css takes the page's padding away there
  return'<div><div class="wb por-scanbar"><label for="por-scan">Scan the next PO</label><input id="por-scan" class="wb-in" type="text" placeholder="Barcode or number, then Enter" onfocus="this.select()" onkeydown="window.porScanIn(event)" autocomplete="off" enterkeyhint="go"></div></div><div class="por-det" id="por-detail">'+_porDetailInner(po)+'</div>';
}
function _porDetailRepaint(){
  if(typeof document==='undefined')return;
  const el=document.getElementById('por-detail');if(!el)return;
  const po=(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).filter(function(p){return p&&p.id===_porDet.id;})[0];
  if(!po)return;
  const o=document.activeElement,at=o&&el.contains(o)?o.id:'',from=at&&typeof o.selectionStart==='number'?[o.selectionStart,o.selectionEnd]:null;     // somebody may be writing a note
  el.innerHTML=_porDetailInner(po);
  const n=at&&document.getElementById(at);if(n){n.focus({preventScroll:true});if(from)n.setSelectionRange(from[0],from[1]);}
}
async function _porReadBundles(id){
  if(typeof getDocs!=='function'||typeof query!=='function'||typeof collection!=='function'||typeof db==='undefined')throw new Error('Firestore is not available');
  let t;
  const to=new Promise(function(_,rej){t=setTimeout(function(){const e=new Error('read timed out');e.code='timeout';rej(e);},POR_READ_MS);});
  try{
    const snap=await Promise.race([getDocs(query(collection(db,'bundles'),where('poId','==',id),limit(POR_BUNDLES_LIMIT))),to]);
    if(snap&&snap.metadata&&snap.metadata.fromCache===true){const e=new Error('answered from this device\'s offline copy');e.code='from-cache';throw e;}
    return((snap&&snap.docs)||[]).map(function(d){return d.data();});
  }finally{clearTimeout(t);}
}
// After the detail is in the document: read this PO's bundles once (never rejects) and repaint the body.
function porDetailAfter(po){
  _porSideEnsure();   // the marks (a hold) are read here too: the registry may not have been opened
  if(!po||_porDet.id!==po.id||_porDet.bundles.state!=='idle')return Promise.resolve(false);
  _porDet.bundles={state:'loading',rows:null,text:''};
  _porDetailRepaint();
  const id=po.id;
  return _porReadBundles(id).then(function(rows){
    if(_porDet.id!==id)return false;
    _porDet.bundles={state:'ok',rows:rows,text:''};_porDetailRepaint();return true;
  },function(e){
    if(_porDet.id!==id)return false;
    const perm=e&&(e.code==='permission-denied'||/permission/i.test(String(e.message)));
    _porDet.bundles={state:'error',rows:null,text:'bundles: could not be read'+(perm?' (permission denied)':e&&e.code==='from-cache'?' (only the offline copy answered)':e&&e.code==='timeout'?' (timed out)':'')};
    _porDetailRepaint();return false;
  });
}
if(typeof window!=='undefined'){
  window.porHistory=function(){
    if(!_porCanSide()||typeof phHistoryOf!=='function'||!_porDet.id)return;
    if(_porDet.hist.state==='loading')return;
    const id=_porDet.id;
    _porDet.hist={state:'loading',rows:null,text:''};_porDetailRepaint();
    phHistoryOf(id).then(function(r){
      if(_porDet.id!==id)return;
      _porDet.hist=r&&r.ok?{state:'ok',rows:r.rows||[],truncated:!!r.truncated,text:''}:{state:'error',rows:null,text:(r&&r.text)||'pos history: could not be read'};
      _porDetailRepaint();
    });
  };
}

/* ══ RG6: export the FILTERED list (Excel through the vendored SheetJS, PDF through the print engine's generic variant — no
   jsPDF call here), and a deep link #po=PO-nnn that opens a PO's detail. ══════════════════════════════════════════════ */
const POR_EXPORT_HEAD=Object.freeze(['PO','Code','Name','Mile','Days in mile','Stuck','What we know','Priority','Due','On hold','Ordered','Cut','QC received','Fabric issued','Cutting master','Needs attention','Season','Created by','Created']);
// The rows, as plain values: "not recorded" stays empty, never 0.
function porExportRows(rows){
  return(Array.isArray(rows)?rows:[]).map(function(f){
    const v=function(x){return typeof x==='number'&&isFinite(x)?x:'';};
    return[f.id,f.code,f.name,f.place,v(f.days),f.live&&f.stuck?(f.stuck==='stuck'?'yes':'waiting'):'',_porSay(f),f.priority,f.po.dueDate||'',
      f.mark.state==='unread'?'not read':f.mark.hold?('yes'+(f.mark.hold.reason?': '+f.mark.hold.reason:'')):'',v(f.ordered),v(f.cut),v(f.received),
      f.fabric.state==='unread'?'not read':f.fabric.state==='issued'?(f.fabric.day||'yes'):'no',f.fabric.master||'',(f.needs||[]).map(porNeedLabel).join(', '),
      f.season&&f.season.key?(f.season.guess?'~':'')+f.season.label:'',f.creator,f.createdDay||''];
  });
}
// What the list shows, in words: for the file name and the PDF title.
function _porShown(){
  const S=_porState,q=S.q.trim();if(q)return'search '+q;
  if(S.tab==='old')return'Old POs, '+POR_VIEWS.find(v=>v.id===S.view).label+(S.need?', '+porNeedLabel(S.need):'');
  return S.show?({stuck:'Stuck',waiting:'Drafts waiting long',urgent:'Urgent',hold:'On hold'}[S.show]||porMileLabel(S.show)):'Live';
}
function _porExportName(){return'PO-registry-'+_porShown().toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+(porDay(Date.now())||'');}
// The rows as the list shows them.
function _porCurrentRows(){
  const r=_porRows(porBuild());
  return(_porState.q.trim()?r.live:_porGroups(r.live).flatMap(g=>g.rows)).concat(r.old);
}
function _porPdfBody(rows){
  return rows.map(f=>[f.id,f.code,f.name,f.place,f.live&&f.days!==null?_porCount(f.days,'day')+' here':'',f.live&&f.stuck==='stuck'?'STUCK':'',_porNum(f.ordered)+' ordered',f.cut!==null?_porNum(f.cut)+' cut':'',_porQcText(f),f.held?'on hold':''].filter(Boolean).join('  ·  ')).join('\n');
}
// #po=PO-nnn -> the PO id, or null.
function porParseHash(h){const m=/^#po=([A-Za-z0-9_-]{1,40})$/.exec(String(h||''));return m?porKey(m[1]):null;}
let _porLinkTries=0;
function _porConsumeLink(){
  if(typeof location==='undefined')return false;
  const id=porParseHash(location.hash);if(!id)return false;
  if(porRestricted()||typeof session==='undefined'||!session)return false;
  const list=typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[];
  if(!list.length&&(typeof _posLoadAt==='undefined'||_posLoadAt===null)&&_porLinkTries<40){_porLinkTries++;setTimeout(_porConsumeLink,500);return false;}
  _porLinkTries=0;
  try{if(typeof history!=='undefined'&&history.replaceState)history.replaceState(null,'',location.pathname+location.search);}catch(e){}
  const po=list.filter(function(p){return p&&porKey(p.id)===id;})[0];
  if(!po){if(typeof showToast==='function')showToast(id+' is not in the PO list.',true);if(typeof window!=='undefined'&&typeof window.showPage==='function')window.showPage('po-registry');return false;}
  if(typeof window!=='undefined'&&typeof window.openPODetail==='function')window.openPODetail(po.fbKey||po.id);
  return true;
}
if(typeof window!=='undefined'){
  window.porExportXlsx=async function(){
    const rows=_porCurrentRows();
    if(!rows.length){if(typeof showToast==='function')showToast('Nothing to export.',true);return false;}
    const aoa=[POR_EXPORT_HEAD.slice()].concat(porExportRows(rows)),name=_porExportName()+'.xlsx';
    if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){if(typeof showToast==='function')showToast('The spreadsheet library did not load. Refresh and try again.',true);return false;}
    const ws=XLSX.utils.aoa_to_sheet(aoa);
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'PO Registry');
    XLSX.writeFile(wb,name);
    return true;
  };
  window.porExportPdf=function(){
    const rows=_porCurrentRows();
    if(!rows.length){if(typeof showToast==='function')showToast('Nothing to export.',true);return false;}
    if(typeof window.printDocument!=='function'){if(typeof showToast==='function')showToast('The print engine did not load. Refresh and try again.',true);return false;}
    window.printDocument({type:'generic',filename:_porExportName()+'.pdf',data:{documentNumber:'POR-'+(porDay(Date.now())||''),title:'PO Registry: '+_porShown(),
      subtitle:rows.length+' POs',bodyHtml:_porPdfBody(rows),urduLevel:'none'}});
    return true;
  };
  window.porCopyLink=function(id){
    const k=porKey(id);if(!k)return;
    const url=(typeof location!=='undefined'?location.origin+location.pathname:'')+'#po='+k;
    try{navigator.clipboard.writeText(url).then(function(){if(typeof showToast==='function')showToast('Link copied: '+url);},function(){if(typeof showToast==='function')showToast(url);});}catch(e){if(typeof showToast==='function')showToast(url);}
  };
  if(typeof window.addEventListener==='function')window.addEventListener('hashchange',function(){try{_porConsumeLink();}catch(e){console.warn('[po-registry] deep link failed:',e);}});
  const _porOrigStart=window.startApp;
  if(typeof _porOrigStart==='function'){
    window.startApp=async function(){
      const out=await _porOrigStart.apply(this,arguments);
      try{_porConsumeLink();}catch(e){console.warn('[po-registry] deep link failed:',e);}
      return out;
    };
  }
}

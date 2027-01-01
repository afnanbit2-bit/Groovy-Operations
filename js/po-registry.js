/* ─────────────────────────────────────────────────────────────────────────
   js/po-registry.js — what the PO Registry shows: the data behind it, its words, the row, the "More" part of a PO, Excel, the scanner.

   The three screens themselves are js/por-screens.js. Every decision (the mile, stuck, live or old, the order) comes from the pure core, js/por-core.js.

   Honest states: the pos read FAILED -> an error card naming pos, no rows, no counts. Gate passes or marks not read -> said, never "none".
   It writes NOTHING and never deletes.

   XSS: everything here is an HTML string. Every stored
   value goes through _porEsc; a PO key in an attribute is read back with getAttribute, never spliced into script.
   Look: css/workbench.css (.wb and .por-), css/main.css. Globals are por / _por / POR_ prefixed (classic scripts share one lexical scope).
   ───────────────────────────────────────────────────────────────────────── */

const POR_PAGE=40;
const POR_STORE_KEY='groovy-por-view';
let _porState={view:'all',sort:'newest',shown:POR_PAGE};   // the list of old POs
let _porLoaded=false;          // the per-device choices were read once
let _porSide={state:'idle'};   // marks + cut jobs (Production Ops audience only)
let _porFresh={run:false,say:''};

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
    }
  }catch(e){}
}
function _porSave(){
  try{if(typeof localStorage!=='undefined'&&localStorage)localStorage.setItem(POR_STORE_KEY,JSON.stringify({view:_porState.view,sort:_porState.sort}));}catch(e){}
}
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
  Promise.all(['marks','jobs'].map(function(s){return phLoadStage(s);})).then(function(){_porSide={state:'done'};prsDraw();},function(){_porSide={state:'done'};prsDraw();});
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
  return porModel(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[],_porIdxNow(),Object.assign({now:typeof now==='number'?now:Date.now(),flowSettings:_porFlowSettings()},_porLibs(),_porSettings()));
}

/* ── the picture (same order as the QC screens' chain, never a copy) ───────────── */
function _porImgSafe(u){const s=String(u==null?'':u).trim();return/^https:\/\/[^\s"'<>]+$/.test(s)?s:'';}
function porImageHTML(po,size){
  const P=po||{};
  let chain=[];
  if(typeof phqcImage==='function'){try{chain=(phqcImage(P).chain||[]).map(function(c){return c.src;});}catch(e){chain=[];}}
  else chain=[_porImgSafe(P.imgFront),_porImgSafe(P.imgBack)].filter(Boolean);
  chain=chain.map(_porImgSafe).filter(Boolean);
  if(size==='head')chain=chain.map(u=>/^https:\/\/res\.cloudinary\.com\//.test(u)?u.replace('/f_auto,q_auto,w_400/','/f_auto,q_auto,w_1200/'):u);   // half a screen wide
  const code=String(P.code||'').trim(),name=String(P.name||'').trim(),id=String(P.id||P.fbKey||'');
  const alt=code&&name?code+', '+name:(code||name||id);
  const cls='wb-pic por-img-'+(size==='head'?'head':'tile');
  const tile='<span class="por-tile"><b class="por-tile-code">'+_porEsc(code||id)+'</b><span class="por-tile-none">'+(size==='head'?'No photo of '+_porEsc(code||id)+' yet':'No photo')+'</span></span>';
  if(!chain.length)return'<span class="'+cls+'" data-img-from="none">'+tile+'</span>';
  return'<span class="'+cls+'"><img class="por-pic" src="'+_porEsc(chain[0])+'" alt="'+_porEsc(alt)+'" loading="'+(size==='head'?'eager':'lazy')+'" decoding="async" referrerpolicy="no-referrer" data-at="0" data-chain="'+_porEsc(JSON.stringify(chain))+'" data-code="'+_porEsc(code||id)+'" onerror="window.porImgNext&&window.porImgNext(this)"></span>';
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
// What Stitching wrote: "Stitched 90 of 120, 2 short, 3 damaged", and the labels of a garment dye PO.
function _porStitchText(f){return f.stitch.map(s=>(s.lot==='sew'?s.fin||s.dam?'Stitched ':'Stitching received ':'Labels on ')+_porNum(s.lot==='sew'&&!s.fin&&!s.dam?s.rec:s.fin)+' of '+_porNum(Math.max(s.come.n,s.rec))+(s.short?', '+_porNum(s.short)+' short':'')+(s.dam?', '+_porNum(s.dam)+' damaged':'')+(s.stop?', work stopped: '+phI18nStr(stcWhyText(s.stop.why),'en'):'')).join('. ');}
function _porQcText(f){const Q=f.qc;return Q.rec>0?'QC received '+_porNum(Q.rec)+(Q.cut!==null?' of '+_porNum(Q.cut):'')+(Q.sent>0?', sent '+_porNum(Q.sent):'')+(Q.lost>0?', '+_porNum(Q.lost)+' lost at the vendor':''):'';}
// "QC has 5 of 146": said wherever the pieces are said, so the missing ones are never hidden.
const _porQcOf=f=>{const n=typeof qcsShort==='function'?qcsShort(f.po,f.out,Date.now()):0;return'QC has '+_porNum(Math.max(0,f.qc.rec))+(f.qc.cut!==null?' of '+_porNum(f.qc.cut):'')+(n?', '+_porNum(n)+' short':'');};
// A garment dye PO between QC and the barcode (js/qc-steps.js): where its lot is, in the words of the QC tab, or ''.
function _porDyeText(f){const d=typeof qcsDye==='function'&&f.live&&f.flow&&f.fabric.state!=='unread'&&qcsIsDye(f.po)?qcsDye(f.po,f.out,Date.now()):null;return d&&d.step>2?`Garment dye, step ${d.step} of 10: ${d.say}`:'';}
function _porOpenText(f){const Q=f.qc;return Q.odd?"QC's numbers do not add up":[[Q.sort,'to sort'],[Q.repair,'in repair'],[Q.ready,'ready, not sent'],[Q.box,'B-stock not boxed']].filter(x=>x[0]>0).map(x=>_porNum(x[0])+' '+x[1]).join(', ');}
function _porShortText(f){const Q=f.qc,n=Q.cut!==null?Q.cut-Math.max(0,Q.rec):0;return n>0&&(f.flow||Q.rec>0)?_porNum(n)+' not received':'';}
// The gate pass to the vendor, in words: how much came back, what never will. Damage has no field on a pass, so it is said as not counted, never as 0.
function _porVendorText(f){
  const v=f.vendor,left=v.sent-v.back;
  return['gate pass '+v.ids.join(', '),v.back>0||v.over?_porNum(v.back)+' of '+_porNum(v.sent)+' back':'',v.short?_porNum(v.short)+' missing'+(v.why?' ('+v.why+')':''):v.over&&left>0?_porNum(left)+' not counted':'',v.over?'damage not counted':'',v.due?'due back '+_porDayShort(v.due):''].filter(Boolean).join(', ');
}
// What the PO waits for, or what is known, in one plain line.
function _porSay(f){
  const m=f.mile,d=_porMsDay(m.sinceMs),told=m.how==='move'&&m.by?', told by '+m.by:'',tail=l=>l.filter(Boolean).map(x=>'. '+x).join('');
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
    return'At QC'+(d?' since '+d:'')+told+tail([_porStitchText(f),_porQcText(f)||'Nothing counted yet',Q.closed?'QC closed it'+(Q.closedMs?' '+_porMsDay(Q.closedMs):''):'',open&&'Still open: '+open,Q.closed?_porShortText(f):'']);
  }
  if(m.id==='unknown')return'The record does not say where it is';
  return'At '+(f.vendor&&f.vendor.dest||m.label)+(d?' since '+d:'')+told+(f.vendor?', '+_porVendorText(f):'')+tail([_porStitchText(f),_porQcText(f)]);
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
  const few=typeof qcsFewer==='function'&&typeof poCanCreateNow==='function'&&poCanCreateNow()?qcsFewer(f.po,f.out):null;if(few)out.push(b('bad','Fewer passed than on Shopify: '+few.passed+' of '+few.ordered));
  if(typeof poFlowFloor==='function'&&poFlowFloor(f.po).sample)out.push(b('','Sample'));
  if(due)out.push(b(late>0?'bad':'','Due '+_porDayShort(due)+(late>0?', '+_porCount(late,'day')+' late':'')));
  if(f.flow&&f.flow.overdue)out.push(b('bad','Entry late'));
  if(f.qtyMismatch)out.push(b('amb','Ordered '+f.ordered+', sizes add to '+f.sizesSum));
  if(f.damageFlagged)out.push(b('bad','Damage'));
  return out.join('');
}
function _porStuckTag(f){return f.stuck?'<span class="por-tag '+(f.stuck==='stuck'?'stuck':'amb')+'">'+(f.stuck==='stuck'?'Stuck':'Waiting long')+'</span>':'';}

/* ── the row: one component, for the old POs, the Dashboard and All Active Orders. It only opens the PO. ── */
function _porDots(f){
  const s=porSteps(f,Date.now()),said={done:'done',now:'now',missed:'not told',todo:'to come'};
  return'<span class="por-dots" role="img" aria-label="'+_porEsc(s.map(x=>x.label+(x.sure?'':'?')+': '+said[x.state]).join(', '))+'">'+s.map(x=>'<i class="'+x.state+(x.id==='cut'?' ask':'')+'"></i>').join('')+'</span>';
}
function porRowHTML(f){
  const dye=_porDyeText(f),short=/ short$/.test(_porQcOf(f)),k=_porEsc(f.fb),by=[f.code,f.creator,f.createdDay?'made '+_porDayShort(f.createdDay):''].filter(Boolean).join(' · ');
  return'<div class="por-row" data-mile="'+f.mile.id+'">'+porImageHTML(f.po,'tile')
    +'<div class="por-nm"><button type="button" class="por-open" id="prs-o-'+k+'" data-por="'+k+'" onclick="window.porOpen(this.getAttribute(\'data-por\'))"><b class="por-num">'+_porEsc(f.id)+'</b> <span class="por-name">'+_porEsc(f.name||'No name')+'</span></button><small class="por-code">'+_porEsc(by)+'</small><span class="por-tags">'+_porBadges(f)+'</span>'+(typeof pomLastHTML==='function'?pomLastHTML(f):'')+'</div>'
    +'<div class="por-pl"><b>'+_porEsc(f.place)+'</b>'+_porDots(f)+'<small>'+_porEsc(_porSay(f))+'</small>'+(dye?'<small class="por-dye">'+_porEsc(dye)+'</small>':'')+_porNextHTML(f)+'</div>'
    +'<div class="por-pcs"><b>'+(f.cut!==null?_porNum(f.cut)+' cut':_porNum(f.ordered)+' ordered')+'</b>'+(f.cut!==null&&f.ordered!==null?'<small>of '+_porNum(f.ordered)+' ordered</small>':'')+(f.qc.rec>0?'<small>'+_porEsc(short?_porQcOf(f):'QC received '+_porNum(f.qc.rec))+'</small>':'')+'</div>'
    +'<div class="por-days">'+(f.live&&f.days!==null?(f.days?'<b>'+_porCount(f.days,'day')+'</b><small>here</small>':'<b>Today</b>'):'')+(f.live?_porStuckTag(f):'')+'</div></div>';
}

// RG5: the same row for ONE PO document, for the lists outside the registry (Dashboard "Recent production orders", All Active
// Orders). js/pos.js poRowHTML() hands over to it behind `typeof` (try/catch), so those lists change with no edit of their own.
function _porIdxNow(){
  const failed=typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed)?_posLoadFailed:[];
  const passes=typeof allPasses!=='undefined'&&Array.isArray(allPasses)&&failed.indexOf('gatepasses')<0?allPasses:null;
  return porIndexCached({passes:passes,marks:_porSideRows('marks'),jobs:_porSideRows('jobs')});
}
// The products, only if the Product Library is in memory already: this page never reads them.
function _porLibs(){const D=typeof _plibD!=='undefined'&&_plibD||{};return{lib:D.art||null,shop:D.shop||null};}
function _porOf(po){return porFull(po,_porIdxNow(),Object.assign({now:Date.now(),flowSettings:_porFlowSettings()},_porLibs(),_porSettings()));}
function porRowForPO(po){return'<div class="por-solo"><div class="wb">'+porRowHTML(_porOf(po))+'</div></div>';}

/* ── the page ─────────────────────────────────────────────────────────── */
function _porNotesHTML(){
  const failed=typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed)?_posLoadFailed:[],out=[];
  if(_porFresh.say)out.push(['bad',_porFresh.say]);
  if(failed.indexOf('gatepasses')>=0)out.push(['warn','The gate passes could not be read. An old PO that is being cut now may be missing here. Reload the app to try again.']);
  if(_porCanSide()&&_porSide.state==='done'){
    const bad=[['marks','the holds and priorities (po_marks)'],['jobs','the planned cut days (po_cut_jobs)']].filter(x=>typeof phGet==='function'&&!phGet(x[0]).ok).map(x=>x[1]);
    if(bad.length)out.push(['warn','Not read: '+bad.join(' and ')+'. They are not shown.']);
  }
  return out.map(n=>'<p class="wb-note '+n[0]+'">'+_porEsc(n[1])+'</p>').join('');
}
function _porErrorHTML(){
  return'<div class="por-error" role="alert"><b>The PO list could not be read</b><span>pos: the read failed. Check the firestore.rules block for pos and that the published rules match the repo.</span>'
    +'<button type="button" class="wb-btn" onclick="window.porRetry()">Try again</button></div>';
}
function _porAtText(){return typeof _posLoadAt==='number'?'Read at '+_porMsTime(Math.max(_porFresh.at||0,_posLoadAt)).slice(-5):'';}
/* The Refresh button: only this part. Read again: the new-style POs, every PO somebody moved, and the few old ones that are Live by their dates; the marks; and the gate
   passes of the live POs (30 POs to a query, one or two passes to a PO), so a vendor's pass made or returned on another computer is seen. */
async function _porReadAgain(){
  const get=async q=>{const s=await getDocs(q);if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');return s.docs;},c=collection(db,'pos');
  const one=porBuild().live.filter(f=>!f.flow&&!porEvents(f.po).some(e=>e.how==='move')).map(f=>getDoc(doc(db,'pos',f.fb)));
  const r=await Promise.all([get(query(c,where('flow','==',2))),get(query(c,where('moves','!=',null))),Promise.all(one),_porCanSide()&&typeof phLoadStage==='function'?phLoadStage('marks',{force:true}):null]);
  const now=new Map();r[0].concat(r[1],r[2]).forEach(d=>{if(!d.exists||d.exists())now.set(d.id,Object.assign({},d.data(),{fbKey:d.id}));});
  allPOs=allPOs.filter(p=>now.has(p.fbKey)||p.flow!==2).map(p=>now.get(p.fbKey)||p);
  const held=new Set(allPOs.map(p=>p.fbKey));allPOs=[...now.values()].filter(p=>!held.has(p.fbKey)).concat(allPOs);
  return porPassesAgain(porBuild().live.map(f=>f.id));
}
/* The gate passes of these POs again. */
async function porPassesAgain(ids){
  const get=async q=>{const s=await getDocs(q);if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');return s.docs;};
  if((typeof _posLoadFailed!=='undefined'?_posLoadFailed:[]).indexOf('gatepasses')>=0)return;     // never read: a part of them would look like all of them
  const part=[];while(ids.length)part.push(ids.splice(0,30));
  const G=(await Promise.all(part.map(l=>get(query(collection(db,'gatepasses'),where('poId','in',l)))))).flat().map(d=>d.data()),asked=new Set(part.flat());
  const got=new Set(G.map(g=>g.id));allPasses=G.concat(allPasses.filter(g=>g&&!asked.has(g.poId)&&!got.has(g.id))).sort((a,b)=>(b.ts||0)-(a.ts||0));
}

/* ── the scanner ──────────────────────────────────────────────────────────
   The barcode of a PO (its number, printed on the draft) works on every screen of the registry, wherever the cursor is: a scanner types the number and Enter faster than
   a hand. Typing in any other field is left alone. The next scan works at once. ── */
const POR_SCAN_MS=100;
let _porKeys={s:'',t:0};
function _porScroller(){for(let e=document.getElementById('prs');e;e=e.parentElement)if(/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight)return e;return document.scrollingElement;}
// A whole PO number, typed or scanned: opens that PO. False when it is no PO number or not on file (said in words when it is one).
function porGo(v,quiet){
  const k=porKey(v),po=k&&allPOs.find(p=>p&&porKey(p.id)===k);
  if(!po){if(!quiet)showToast(k?k+' is not on file.':'That is not a PO number.',true);return false;}
  prsGoTo(po.fbKey);return true;
}
function _porScanKey(e){
  const r=e.ctrlKey||e.altKey||e.metaKey||e.key==='Shift'?null:document.getElementById('prs');if(!r||!r.getClientRects().length)return;
  const K=_porKeys,fast=e.timeStamp-K.t<=POR_SCAN_MS,t=e.target;K.t=e.timeStamp;
  if(String(e.key).length===1){K.s=fast?K.s+e.key:e.key;return;}
  const s=fast&&e.key==='Enter'?K.s.trim():'';K.s='';
  if(!/^(PO-?)?\d{3,}$/i.test(s))return;
  const field=t&&(t.isContentEditable||t.tagName==='TEXTAREA'||t.tagName==='INPUT'&&!/^(checkbox|radio|button)$/.test(t.type));
  if(field&&t.id!=='prs-q')return;
  e.preventDefault();e.stopPropagation();                               // or Enter would press the button the cursor stands on
  if(document.querySelector('dialog[open],#po-dlg')){showToast('Close this first, then scan again.',true);return;}
  if(!porGo(s)&&field)t.select();
}

/* ── handlers ─────────────────────────────────────────────────────────── */
function _porKeyOk(fb){return typeof fb==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(fb);}
if(typeof window!=='undefined'){
  // porRowHTML and porImgNext are top-level functions, so the browser already has them on window; they are
  // deliberately NOT reassigned here (a window.X= handler named after a top-level function replaced it once: The Board's freeze).
  window.porOpen=function(fb){if(_porKeyOk(fb))prsGoTo(fb);};
  window.porRetry=function(){if(typeof loadData==='function')loadData();};
  window.porRefresh=async function(){
    if(_porFresh.run)return;
    _porFresh.run=true;prsDraw();
    try{await _porReadAgain();_porFresh.say='';_porFresh.at=Date.now();}catch(e){console.warn('[po-registry] refresh failed:',e);_porFresh.say='Could not read the POs again. You see the last copy. Check the internet and press Refresh.';}
    _porFresh.run=false;prsDraw();
  };
  if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('keydown',_porScanKey,true);
  if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('keyup',function(e){   // "/" goes to the search
    const q=e.key==='/'&&document.getElementById('prs-q');if(q&&!/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName||'')&&!e.target.isContentEditable)q.focus();
  });
}

/* ══ "More" on the PO screen: the track (every mile, js/por-core.js porSteps), then sizes, then the rest ════════════════════
   js/pos.js poMoreHTML() gives the buttons, banners and every slot other modules hang on a PO, then this body. Once it is in the
   document porDetailAfter(po) reads the PO's bundles once (one where('poId','==',id) query, bounded) and
   repaints the body: nothing is read before More is opened. An old-style PO also keeps its old stage list, in the real flow (cutting → bundling → stitching → printing →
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
  const canUpdate=posMyStages().indexOf(key)>=0;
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
    else if(x.state==='todo')L.push(x===next&&!f.next?'Next':f.next&&f.next.id===x.id?'Next':'To come');
    else{
      L.push(x.sinceMs===null?'Day not known':_porMsDay(x.sinceMs));
      if(x.how==='created'&&x.by)L.push('made by '+x.by);
      if(x.how==='move'&&x.by)L.push('told by '+x.by);
      if(x.how==='fabric'&&f.fabric.master)L.push('fabric to '+f.fabric.master);
      if(x.how==='cut'&&f.cut!==null)L.push(_porNum(f.cut)+' pieces'+(po.cutMaster?', '+po.cutMaster:''));
      if(x.out)L.push(x.out.length?porVendor(x.out).dest:'',..._porVendorText({vendor:porVendor(x.out)}).split(', '));
      if(x.id==='stitching'&&f.stitch.length)L.push(_porStitchText(f));
      if(x.id==='qc'&&now)L.push(...[_porQcText(f)||'Nothing counted yet',f.qc.rec>0?_porOpenText(f):''].filter(Boolean));
      if(x.days!==null&&x.days!==undefined)L.push(now?(x.days?_porCount(x.days,'day')+' here':'Came today'):!x.days?'left the same day':x.id==='cut'?_porCount(x.days,'day')+' with no word':'stayed '+_porCount(x.days,'day'));
    }
    return'<li class="'+x.state+(x.id==='cut'?' ask':'')+(now&&f.stuck==='stuck'?' late':'')+'"'+(now?' aria-current="step"':'')+'><b>'+_porEsc(x.label)+(x.sure?'':'?')+'</b>'+L.map(l=>'<small>'+_porEsc(l)+'</small>').join('')+(now?_porStuckTag(f):'')+'</li>';
  }).join('');
  let a='';
  const w=typeof potUndoable==='function'?potUndoable(po):null;
  if(w)a+='<button type="button" class="wb-btn wb-press" id="por-u-'+fb+'" data-por="'+fb+'" onclick="window.porUndoLast(this.getAttribute(\'data-por\'))">Undo: '+_porEsc(porMileLabel(w.to)+', told by '+(w.byName||w.by))+'</button>';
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
  const stitched=po.stitch?(s=>Object.assign(Object.fromEntries(t.sizes.map(z=>[z,0])),s.made,{total:s.fin}))(stcState(po,'sew',allPasses)):null;
  const note=B.state==='loading'?'reading bundles…':B.state==='error'?B.text:'';
  return'<div class="por-sizes-wrap"><table class="por-sizes"><thead><tr><th scope="col">Sizes</th>'+t.sizes.map(function(sz){return'<th scope="col">'+_porEsc(sz)+'</th>';}).join('')+'<th scope="col">Total</th></tr></thead><tbody>'
    +row('Ordered',t.ordered)+row('Cut',t.cut)+row('Bundles',t.bundles)+row('Stitched',stitched||t.stitched)+row('QC received',t.received)+row('Sent to warehouse',t.sent)+'</tbody></table></div>'
    +(t.ordered.total!==null&&typeof po.qty==='number'&&po.qty!==t.ordered.total?'<div class="por-note por-warn">The PO quantity is '+_porEsc(po.qty)+' but the sizes add to '+t.ordered.total+'.</div>':'')
    +(note?'<div class="por-note">'+_porEsc(note)+'</div>':'');
}
/* Every entry of Stitching, the newest first. The words are those of js/ph-i18n.js. */
function _porStitchHTML(po){
  if(!po.stitch)return'';
  const l=stcLog(po),stands=new Set(stcStands(po).map(e=>e.id)),two=stcHasDye(po);
  return'<div class="card por-card"><div class="card-title">Stitching</div><ul class="por-more-l">'+l.slice().reverse().map(e=>{
    const x=stcSay(e),t=phI18nT(x.key,x.p,'en');
    return'<li>'+(e.what!=='undo'&&!stands.has(e.id)?'<s>'+_porEsc(t)+'</s> (taken back)':_porEsc(t))+' <small>'+_porEsc([_porMsTime(e.at),e.byName||e.by,two?(e.lot==='sew'?'sewing':'labels'):''].filter(Boolean).join(' · '))+'</small></li>';
  }).join('')+'</ul></div>';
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
  return'<div class="wb por-hub"><p>'+_porEsc(_porSay(f))+'</p>'+_porNextHTML(f)
    +(fab?'<p class="wb-mute">'+_porEsc(fab)+'</p>':'')+(meta?'<p class="wb-mute">'+_porEsc(meta)+'</p>':'')
    +'<div class="por-tags">'+_porBadges(f)+needs.map(n=>'<span class="por-tag amb">'+_porEsc(porNeedLabel(n))+'</span>').join('')+'</div>'
    +_porTrackHTML(f)+'</div>'
    +'<div class="card por-card"><div class="card-title">Sizes</div>'+_porSizesHTML(po)+'</div>'+_porStitchHTML(po)
    +(f.flow?'':f.visits.some(v=>v.how==='move'||v.how==='pass')?'<details class="card por-card"><summary class="card-title">Old records, from before somebody said where it is</summary>'+_porTimelineHTML(po,f)+'</details>':'<div class="card por-card"><div class="card-title">Old stage list</div>'+_porTimelineHTML(po,f)+'</div>')
    +'<div class="card por-card"><div class="card-title">More</div>'+_porMoreHTML(po,f)+_porPhotosHTML(po)+'</div>';
}
function porDetailBodyHTML(po){
  if(!po||typeof po!=='object')return null;
  if(_porDet.id!==po.id)_porDet={id:po.id,bundles:{state:'idle',rows:null,text:''},hist:{state:'idle',rows:null,text:''}};
  return'<div class="por-det" id="por-detail">'+_porDetailInner(po)+'</div>';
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
  window.porUndoLast=function(fb){const w=potUndoable(_potPo(fb));if(w)_prsUndo({id:fb,at:w.at});};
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

/* ══ RG6: the POs on the screen as Excel (the vendored SheetJS), and a deep link #po=PO-nnn that opens a PO's detail. ══════════════════════════════════════════════ */
const POR_EXPORT_HEAD=Object.freeze(['PO','Code','Name','Place','Days in place','Stuck','What we know','Priority','Due','On hold','Ordered','Cut','QC received','Fabric issued','Cutting master','Needs attention','Season','Created by','Created']);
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
// The POs of the screen that is open, and what they are, in words: the file name.
function _porCurrentRows(){
  const D=_prsLive();if(_prs.view==='old')return{rows:porSelect(D.m,_porState),name:'old '+_porState.view};
  const l=_prs.view==='place'?_prsAt(D):D.L;return{rows:l,name:(_prs.view==='place'?porMileLabel(_prs.place):'live')+(_prs.range?' '+_prs.range.by+' '+_prs.range.from+' '+_prs.range.to:'')};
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
    const R=_porCurrentRows(),rows=R.rows;
    if(!rows.length){if(typeof showToast==='function')showToast('Nothing to export.',true);return false;}
    const aoa=[POR_EXPORT_HEAD.slice()].concat(porExportRows(rows)),name=('PO registry '+R.name+' '+porDay(Date.now())).replace(/[^A-Za-z0-9]+/g,'-')+'.xlsx';
    if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){if(typeof showToast==='function')showToast('The spreadsheet library did not load. Refresh and try again.',true);return false;}
    const ws=XLSX.utils.aoa_to_sheet(aoa);
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'PO Registry');
    XLSX.writeFile(wb,name);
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

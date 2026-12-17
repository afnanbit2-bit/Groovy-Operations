/* ─────────────────────────────────────────────────────────────────────────
   Cutting / Issue Registry ▸ "Weekly by master" (Phase E, piece rate for cutting masters; 8 Dec 2026).
   Plain classic script (no import/export), loaded AFTER js/fabric.js (it reads fabric.js's world) and AFTER js/piece-core.js.
   Every top-level name is pwk / _pwk / PWK_ prefixed (classic scripts share ONE lexical scope); every window handler is a
   different name from every top-level function (the Board's frozen-calendar lesson).

   WHAT THIS IS: a view, NO MONEY. Per cutting master and Monday-Sunday week (PKT): pieces, issues, a Mon..Sun strip, and on tap
   the PO / article list with the gate-pass ids. Entries that cannot be counted (no master, no date, bad quantity, cancelled PO)
   are listed under "Needs attention" with the pass id and an Edit button; nothing is dropped. It writes NOTHING.

   WHERE THE COUNTING IS DECIDED: js/piece-core.js (ppieceWeekly / ppieceAliasMap). This file arranges what they return and
   reimplements none of it, so the screen and payroll can never count differently. The only things worked out here are the ones
   the core is handed: which POs are cancelled, and a PO's recorded ACTUAL cut (see below).

   THE LOUD BASIS LINE (plan decision E1): the piece count is the cut quantity typed on the FABRIC ISSUE, a plan made when the
   fabric was issued, and it is the figure piece pay would be based on. The PO's recorded actual cut (what cutting reported when it
   was done) is shown BESIDE it, for comparison only, and only where it can be matched honestly: the PO has EXACTLY ONE fabric
   issue and a recorded cut. Otherwise the line says why it is not compared. It is never shown as 0.

   HONEST STATES (CLAUDE.md "Loading must never hang", the Store lesson): a failed gatepasses read is an error card naming it, never
   an empty week; a failed pos read is named and the weekly table still draws (cancelled POs are then not flagged and no actual cut
   is shown, and the screen says so). The page lists (allPasses / allPOs) are what the registry itself reads; a refused read is the
   one js/pos.js names in _posLoadFailed. An offline device is told its figures are the last copy it holds.

   AUDIENCE: whoever sees the registry (it holds no money). Linked employee NAMES are shown only to payroll viewers
   (_canViewPayroll); everyone else sees only "Linked". No session = no entry button (fails closed).

   STORED-XSS BOUNDARY: every string from data (a master's name, a PO id, a gate-pass id, an article code) goes through _pwkEsc.
   No handler is built from a stored string: buttons carry INDEXES into the last rendered view, never a name or an id (an escaped
   quote is decoded by the HTML parser before the JS string is read, so an id inside an onclick is an injection).
   ───────────────────────────────────────────────────────────────────────── */

const PWK_LISTED_WEEKS=12;
const PWK_PKT_OFFSET_MS=5*3600000;             // PKT is UTC+5, no daylight saving: explicit arithmetic, never the browser's zone
const PWK_DOW=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const PWK_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const PWK_REASONS={
  'no-master':{t:'No cutting master named on the issue',fix:'Edit the issue and pick the cutting master.'},
  'no-date':{t:'No date on the issue',fix:'Edit the issue and set its date.'},
  'bad-qty':{t:'Quantity missing or not a whole number',fix:'Edit the issue and correct the quantity.'},
  'zero-qty':{t:'Quantity is 0 (counted as 0 pieces)',fix:'Check the quantity on the issue.'},
  'po-cancelled':{t:'PO is cancelled - not counted',fix:'Nothing to fix unless the PO should not be cancelled.'},
  'unlinked':{t:'Master name is not linked to an employee',fix:'An owner links the name on the employee profile.'}
};

// What is open on screen. Per browser tab; nothing is stored anywhere.
let _pwk={open:false,week:'',openMasters:Object.create(null),view:null};

/* ── tiny helpers ─────────────────────────────────────────────────────── */
function _pwkEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function _pwkNum(x){return typeof x==='number'&&isFinite(x)?x:0;}
function _pwkN(x){const n=_pwkNum(x);const neg=n<0;const s=String(Math.round(Math.abs(n)));return(neg?'-':'')+s.replace(/\B(?=(\d{3})+(?!\d))/g,',');}
// A day-strip cell is about 40px wide on a phone: 10,000 and over reads as 12.5k there (the exact figure is in the cell's aria-label).
function _pwkDayN(x){const n=_pwkNum(x);return n>=10000?(Math.round(n/100)/10)+'k':_pwkN(n);}
function _pwkPlural(n,one,many){return n===1?one:many;}
function _pwkCmp(a,b){return a<b?-1:a>b?1:0;}
function _pwkObj(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}

/* ── days and weeks: PKT, Monday start, explicit UTC arithmetic ─────────── */
// 'YYYY-MM-DD' -> whole days since 1970-01-01, or null when it is not a real calendar day.
function _pwkDayNum(day){
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
  const y=+day.slice(0,4),m=+day.slice(5,7),d=+day.slice(8,10);
  const t=Date.UTC(y,m-1,d);
  const c=new Date(t);
  if(c.getUTCFullYear()!==y||c.getUTCMonth()!==m-1||c.getUTCDate()!==d)return null;
  return Math.round(t/86400000);
}
function _pwkDayFromNum(n){
  const d=new Date(n*86400000),p=x=>String(x).padStart(2,'0');
  return String(d.getUTCFullYear()).padStart(4,'0')+'-'+p(d.getUTCMonth()+1)+'-'+p(d.getUTCDate());
}
function _pwkDayAdd(day,k){const n=_pwkDayNum(day);return n===null?null:_pwkDayFromNum(n+k);}
// The Monday of the week a day is in. 1970-01-01 was a Thursday, so (n+3) mod 7 counts days since Monday.
function _pwkWeekStart(day){
  const n=_pwkDayNum(day);if(n===null)return null;
  return _pwkDayFromNum(n-((((n+3)%7)+7)%7));
}
// Today as the PKT calendar day.
function _pwkTodayPkt(){
  const d=new Date(Date.now()+PWK_PKT_OFFSET_MS),p=x=>String(x).padStart(2,'0');
  return String(d.getUTCFullYear()).padStart(4,'0')+'-'+p(d.getUTCMonth()+1)+'-'+p(d.getUTCDate());
}
function _pwkDayLabel(day){
  const n=_pwkDayNum(day);if(n===null)return String(day||'');
  const d=new Date(n*86400000);
  return PWK_DOW[((n+3)%7+7)%7]+' '+d.getUTCDate()+' '+PWK_MON[d.getUTCMonth()];
}
function _pwkShortDay(day){const n=_pwkDayNum(day);if(n===null)return'';const d=new Date(n*86400000);return d.getUTCDate()+' '+PWK_MON[d.getUTCMonth()];}
function _pwkWeekLabel(ws){
  const we=_pwkDayAdd(ws,6);
  if(we===null)return String(ws||'');
  return _pwkShortDay(ws)+' to '+_pwkShortDay(we)+' '+we.slice(0,4);
}

/* ── PO keys (one spelling per PO: 'PO-125', '125', 'po-0125' are one) ───── */
function _pwkPoKey(x){
  if(typeof phPoKey==='function'){try{const k=phPoKey(x);return typeof k==='string'&&k?k:null;}catch(e){return null;}}
  if(x===null||x===undefined)return null;
  const s=String(x).replace(/\s+/g,'').toUpperCase();
  const m=/^(?:PO[-_]?)?0*([0-9]{1,9})$/.exec(s);
  if(!m)return null;
  const n=parseInt(m[1],10);
  if(!(n>0))return null;
  const d=String(n);
  return'PO-'+(d.length<3?('000'+d).slice(-3):d);
}
// A cancelled-PO list in the one shape every reasonable reader accepts: an Array (includes / indexOf), with .has(key) and
// [key]===true as well. The plan names the option `cancelledPoKeys` but not its type; this answers all of them.
function _pwkKeySet(keys){
  const a=keys.slice();
  a.has=function(k){return keys.indexOf(k)>=0;};
  keys.forEach(k=>{a[k]=true;});
  return a;
}

/* ── a PO's recorded ACTUAL cut ────────────────────────────────────────── */
// ph-core's own rule when it is loaded (phPoUnits: basis 'cut' = cutAt recorded AND a cutQty map; never the ordered sizes standing in
// for it); else the same idea locally. null = no actual cut recorded.
function _pwkActualCut(po){
  if(!_pwkObj(po))return null;
  if(typeof phPoUnits==='function'){
    try{
      const r=phPoUnits(po);
      if(r&&r.basis==='cut'&&typeof r.units==='number'&&isFinite(r.units)&&r.units>=0&&Math.floor(r.units)===r.units)return r.units;
      return null;
    }catch(e){return null;}
  }
  if(!po.cutAt||!_pwkObj(po.cutQty))return null;
  let total=0,any=false;
  Object.keys(po.cutQty).forEach(k=>{const v=po.cutQty[k];if(typeof v==='number'&&isFinite(v)&&v>=0&&Math.floor(v)===v){total+=v;any=true;}});
  return any?total:null;
}
function _pwkAliasEligible(e){
  if(typeof ppieceAliasEligible==='function'){try{return!!ppieceAliasEligible(e);}catch(x){return false;}}
  return _pwkObj(e)&&e.status!=='inactive'&&e.payType==='piece';
}
function _pwkIsCancelledPo(po){
  if(!_pwkObj(po))return false;
  if(typeof phStageOf==='function'){try{return phStageOf(po)==='cancelled';}catch(e){}}
  return String(po.poStatus||'').trim()==='cancelled';
}

/* ── what the page has loaded, and whether it can be trusted ─────────────── */
function _pwkSources(){
  const failed=typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed)?_posLoadFailed:null;
  const passes=typeof allPasses!=='undefined'&&Array.isArray(allPasses)?allPasses:[];
  const pos=typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[];
  let passState='ok',posState='ok';
  if(failed&&failed.indexOf('gatepasses')>=0)passState='failed';
  else if(failed===null&&!passes.length)passState='notloaded';
  if(failed&&failed.indexOf('pos')>=0)posState='failed';
  else if(failed===null&&!pos.length)posState='notloaded';
  // Only owners and managers load the whole employee list (firestore.rules, 17 Dec 2026); for anyone else allEmployees is just their own record, which would link almost no master and wrongly say so.
  const empsLoaded=typeof hrmDataLoaded!=='undefined'&&!!hrmDataLoaded&&typeof allEmployees!=='undefined'&&Array.isArray(allEmployees)&&_pwkCanEditPass();
  return{passes,pos,passState,posState,emps:empsLoaded?allEmployees:null};
}
function _pwkCanView(){return typeof session!=='undefined'&&!!session&&typeof session.u==='string'&&session.u!=='';}
function _pwkCanNames(){try{return typeof _canViewPayroll==='function'&&!!_canViewPayroll();}catch(e){return false;}}
function _pwkCanEditPass(){return typeof session!=='undefined'&&!!session&&(session.role==='owner'||session.role==='manager');}
function _pwkEmpName(id,emps){
  if(!Array.isArray(emps)||id==null)return'';
  for(let i=0;i<emps.length;i++){const e=emps[i];if(e&&(e._id===id||e.id===id)){const n=String(e.name==null?'':e.name).trim();return n;}}
  return'';
}

/* ── the model: everything the panel shows, built once per paint ─────────── */
function _pwkBuildModel(){
  const src=_pwkSources();
  const offline=typeof navigator!=='undefined'&&navigator&&navigator.onLine===false;
  if(src.passState==='failed')return{state:'failed',offline};
  if(src.passState==='notloaded')return{state:'notloaded',offline};
  if(typeof ppieceWeekly!=='function')return{state:'nocore',offline};

  const fabric=src.passes.filter(g=>g&&typeof g==='object'&&g.gpType==='fabric');
  // how many fabric issues each PO has (all weeks), so "exactly one" is a fact about the PO, not about the week
  const passCount={};
  fabric.forEach(g=>{const k=_pwkPoKey(g.poId);if(k)passCount[k]=(passCount[k]||0)+1;});
  // cancelled POs and actual cuts, from the PO list: only when that read is good
  const cancelled=[],poActual={};
  if(src.posState==='ok'){
    src.pos.forEach(po=>{
      if(!_pwkObj(po))return;
      const k=_pwkPoKey(po.id!=null?po.id:po.fbKey);
      if(!k)return;
      if(_pwkIsCancelledPo(po)){if(cancelled.indexOf(k)<0)cancelled.push(k);return;}
      if(passCount[k]===1){const a=_pwkActualCut(po);if(a!==null)poActual[k]={qty:a};}
    });
  }
  let aliasMap=null;
  // Only active people on piece pay can own a master name. The core's alias map takes the list it is given (js/piece-core.js says the CALLER
  // filters, with ppieceAliasEligible); the plan's wording has the map filter. Filtering here is the same rule either way, so a fixed-pay
  // or inactive employee can never show a master as linked.
  if(src.emps&&typeof ppieceAliasMap==='function'){
    try{aliasMap=ppieceAliasMap(src.emps.filter(_pwkAliasEligible));}catch(e){aliasMap=null;}
  }

  let res=null;
  try{res=ppieceWeekly(fabric,{aliasMap:aliasMap||undefined,cancelledPoKeys:_pwkKeySet(cancelled),poActual});}catch(e){res=null;}
  if(!_pwkObj(res)||!Array.isArray(res.weeks))return{state:'coreerror',offline};

  // weeks by start day
  const byWs={};
  res.weeks.forEach(w=>{if(w&&_pwkDayNum(w.weekStart)!==null)byWs[w.weekStart]=w;});
  const today=_pwkTodayPkt(),curWs=_pwkWeekStart(today);
  // picker: the last 12 weeks (newest first); any week dated AFTER today (a typing error worth seeing) is added on top
  const list=[];
  Object.keys(byWs).filter(ws=>ws>curWs).sort().reverse().forEach(ws=>list.push({ws,future:true}));
  for(let i=0;i<PWK_LISTED_WEEKS;i++)list.push({ws:_pwkDayAdd(curWs,-7*i),future:false});
  const oldest=list[list.length-1].ws;
  let olderIssues=0,olderPieces=0;
  Object.keys(byWs).filter(ws=>ws<oldest).forEach(ws=>{(byWs[ws].masters||[]).forEach(m=>{olderIssues+=_pwkNum(m.issues);olderPieces+=_pwkNum(m.pieces);});});
  list.forEach(o=>{
    const w=byWs[o.ws];let pcs=0,iss=0;
    if(w)(w.masters||[]).forEach(m=>{pcs+=_pwkNum(m.pieces);iss+=_pwkNum(m.issues);});
    o.pieces=pcs;o.issues=iss;o.current=o.ws===curWs;o.label=_pwkWeekLabel(o.ws);
  });
  let sel=_pwk.week;
  if(!list.some(o=>o.ws===sel))sel=curWs;
  const selIdx=list.findIndex(o=>o.ws===sel);
  const week=byWs[sel]||null;

  const masters=(week&&Array.isArray(week.masters)?week.masters:[]).filter(_pwkObj).slice().sort((a,b)=>_pwkNum(b.pieces)-_pwkNum(a.pieces)||_pwkCmp(String(a.name||''),String(b.name||'')));
  let wPieces=0,wIssues=0;masters.forEach(m=>{wPieces+=_pwkNum(m.pieces);wIssues+=_pwkNum(m.issues);});
  // attention: this week's, plus anything with no usable day (it can belong to no week, so it is shown in every one)
  const wsOf=a=>{const d=a&&a.day;return _pwkDayNum(d)===null?null:_pwkWeekStart(d);};
  // js/piece-core.js keeps what is NOT counted in `attention` and what is counted but worth a look in `marked`; the plan puts a zero
  // quantity in `attention`. Either way a quantity of 0 is listed here, once per pass.
  const allAtt=(Array.isArray(res.attention)?res.attention:[]).filter(_pwkObj).slice();
  (Array.isArray(res.marked)?res.marked:[]).filter(_pwkObj).forEach(x=>{
    const rs=Array.isArray(x.reasons)?x.reasons:[x.why];
    if(rs.indexOf('zero-qty')<0)return;
    if(allAtt.some(a=>a.gpId===x.gpId))return;
    allAtt.push(Object.assign({},x,{why:'zero-qty',reasons:['zero-qty']}));
  });
  const attention=allAtt.filter(a=>{const w=wsOf(a);return w===null||w===sel;});
  return{
    state:'ok',offline,list,selIdx,sel,curWs,week,masters,wPieces,wIssues,
    attention,attentionElsewhere:allAtt.length-attention.length,olderIssues,olderPieces,
    passCount,poActual,
    posNote:src.posState==='ok'?'':(src.posState==='failed'?'pos':'pos-unloaded'),
    aliasKnown:!!aliasMap,empNote:aliasMap?'':(src.emps?(typeof ppieceAliasMap==='function'?'':'nocore'):'noemps'),
    emps:src.emps,canNames:_pwkCanNames(),canEdit:_pwkCanEditPass()
  };
}

/* ── HTML ──────────────────────────────────────────────────────────────── */
function _pwkBadge(m,model){
  if(!model.aliasKnown)return'';
  if(m.conflict)return'<span class="pwk-badge pwk-badge-bad">Two people share this name - nobody is linked</span>';
  if(m.linked){
    const nm=model.canNames?_pwkEmpName(m.linked,model.emps):'';
    return'<span class="pwk-badge pwk-badge-ok">'+(nm?'Linked to '+_pwkEsc(nm):'Linked')+'</span>';
  }
  return'<span class="pwk-badge pwk-badge-warn">Unlinked - no employee has this name</span>';
}
function _pwkDiffText(issued,actual){
  const d=actual-issued;
  if(d===0)return'same as the issue quantity';
  return _pwkN(Math.abs(d))+(d<0?' fewer':' more')+' than the issue quantity';
}
function _pwkPoRow(po,model){
  const key=_pwkPoKey(po.poId);
  const pcs=_pwkNum(po.pieces);
  const gps=(Array.isArray(po.gpIds)?po.gpIds:[]).map(id=>'<span class="pwk-gp">'+_pwkEsc(id)+'</span>').join(' ');
  let act;
  const a=key&&Object.prototype.hasOwnProperty.call(model.poActual,key)?model.poActual[key]:null;
  if(a&&typeof a.qty==='number'){
    act='<span class="pwk-act">Actual cut recorded on the PO: <b>'+_pwkN(a.qty)+'</b> <span class="pwk-sub">('+_pwkEsc(_pwkDiffText(pcs,a.qty))+')</span></span>';
  }else if(key&&_pwkNum(model.passCount[key])>1){
    act='<span class="pwk-act pwk-sub">Actual cut: not compared (this PO has '+_pwkN(model.passCount[key])+' fabric issues)</span>';
  }else{
    act='<span class="pwk-act pwk-sub">Actual cut: not recorded</span>';
  }
  return'<div class="pwk-po">'
    +'<div class="pwk-po-id"><b>'+_pwkEsc(po.poId==null||po.poId===''?'No PO':po.poId)+'</b>'+(po.articleCode?' <span class="pwk-sub">'+_pwkEsc(po.articleCode)+'</span>':'')+'</div>'
    +'<div class="pwk-po-nums"><span>Issue quantity (the count above): <b>'+_pwkN(pcs)+'</b></span>'+act+'</div>'
    +(gps?'<div class="pwk-po-gp"><span class="pwk-sub">Gate passes:</span> '+gps+'</div>':'')
    +'</div>';
}
function _pwkMasterCard(m,i,model){
  const key=String(m.key==null?'':m.key);
  const open=!!_pwk.openMasters[key];
  const days=_pwkObj(m.days)?m.days:{};
  let strip='';
  for(let d=0;d<7;d++){
    const day=_pwkDayAdd(model.sel,d),v=_pwkNum(days[day]);
    strip+='<div class="pwk-day'+(v?' pwk-day-on':'')+'" aria-label="'+_pwkEsc(_pwkDayLabel(day)+': '+_pwkN(v)+' pieces')+'"><span class="pwk-day-l">'+PWK_DOW[d]+'</span><span class="pwk-day-d">'+(_pwkShortDay(day).split(' ')[0])+'</span><span class="pwk-day-n">'+(v?_pwkDayN(v):'-')+'</span></div>';
  }
  const pos=(Array.isArray(m.byPo)?m.byPo:[]).filter(_pwkObj).slice().sort((a,b)=>_pwkNum(b.pieces)-_pwkNum(a.pieces)||_pwkCmp(String(a.poId||''),String(b.poId||'')));
  return'<div class="pwk-master">'
    +'<div class="pwk-mhead"><span class="pwk-mname">'+_pwkEsc(m.name==null||m.name===''?'(no name)':m.name)+'</span>'+_pwkBadge(m,model)+'</div>'
    +'<div class="pwk-mnums"><span><b>'+_pwkN(m.pieces)+'</b> '+_pwkPlural(_pwkNum(m.pieces),'piece','pieces')+'</span><span><b>'+_pwkN(m.issues)+'</b> '+_pwkPlural(_pwkNum(m.issues),'issue','issues')+'</span></div>'
    +'<div class="pwk-days">'+strip+'</div>'
    +'<button type="button" class="btn-outline pwk-more" aria-expanded="'+(open?'true':'false')+'" onclick="window.pwkMaster('+i+')">'+(open?'Hide POs and articles':'Show POs and articles')+'</button>'
    +(open?'<div class="pwk-pos">'+(pos.length?pos.map(p=>_pwkPoRow(p,model)).join(''):'<div class="pwk-sub">No PO detail for this master.</div>')+'</div>':'')
    +'</div>';
}
function _pwkAttentionRow(a,i,model){
  const codes=Array.isArray(a.reasons)&&a.reasons.length?a.reasons:[a.why];
  const rs=codes.map(c=>PWK_REASONS[c]||{t:String(c==null?'Needs a look':c),fix:''});
  const r={t:rs.map(x=>x.t).join('; '),fix:rs.map(x=>x.fix).filter(Boolean).filter((x,i,arr)=>arr.indexOf(x)===i).join(' ')};
  const dayTxt=_pwkDayNum(a.day)===null?'No date':_pwkDayLabel(a.day);
  return'<div class="pwk-att">'
    +'<div class="pwk-att-top"><span class="pwk-gp">'+_pwkEsc(a.gpId==null||a.gpId===''?'(no pass id)':a.gpId)+'</span> <b>'+_pwkEsc(r.t)+'</b></div>'
    +'<div class="pwk-att-sub pwk-sub">'+_pwkEsc(dayTxt)+' · Master: '+_pwkEsc(a.master==null||a.master===''?'none':a.master)+' · PO: '+_pwkEsc(a.poId==null||a.poId===''?'none':a.poId)+(r.fix?' · '+_pwkEsc(r.fix):'')+'</div>'
    +(model.canEdit&&a.gpId?'<button type="button" class="btn-outline pwk-edit" onclick="window.pwkEditPass('+i+')">Edit this issue</button>':'')
    +'</div>';
}
function _pwkBasisHTML(){
  return'<div class="pwk-basis" role="note">'
    +'<div class="pwk-basis-h">What these numbers are</div>'
    +'<p>Pieces = the cut quantity typed on the <b>FABRIC ISSUE</b>. That is a plan made when the fabric was issued, not a count of finished cutting. It is also the figure piece pay would be based on.</p>'
    +'<p>Where the PO has exactly one fabric issue and a recorded cut, the <b>actual cut</b> is shown beside the issue quantity for comparison only. Otherwise it says why it is not shown.</p>'
    +'<p class="pwk-sub">This view counts every fabric issue; the date and search filters below do not change it. No money is shown here.</p>'
    +'</div>';
}
function _pwkCardMsg(cls,title,body){return'<div class="pwk-msg '+cls+'" role="alert"><b>'+_pwkEsc(title)+'</b> '+_pwkEsc(body)+'</div>';}

function pwkPanelHTML(){
  const m=_pwkBuildModel();
  _pwk.view=null;
  let out='<div class="pwk-panel" role="region" aria-label="Weekly cutting by master">'+_pwkBasisHTML();
  if(m.state==='failed')return out+_pwkCardMsg('pwk-msg-bad','Fabric issues could not be read (gatepasses).','Nothing is shown for any week because an empty week here would look like no cutting. Reload the page; if it keeps failing, check the firestore.rules block for gatepasses.')+'</div>';
  if(m.state==='notloaded')return out+_pwkCardMsg('pwk-msg-warn','Fabric issues have not finished loading.','Wait a moment and open this again, or reload the page.')+'</div>';
  if(m.state==='nocore')return out+_pwkCardMsg('pwk-msg-bad','The weekly counting code did not load (js/piece-core.js).','Nothing is shown rather than a number worked out another way. Reload the page.')+'</div>';
  if(m.state==='coreerror')return out+_pwkCardMsg('pwk-msg-bad','The weekly counting failed.','Nothing is shown rather than a wrong number. Reload the page and tell Afnan if it happens again.')+'</div>';

  _pwk.view={masters:m.masters,attention:m.attention,sel:m.sel,list:m.list};
  let notes='';
  if(m.offline)notes+=_pwkCardMsg('pwk-msg-warn','You are offline.','These figures are the last copy this device holds and may be out of date.');
  if(m.posNote==='pos')notes+=_pwkCardMsg('pwk-msg-warn','Purchase orders could not be read (pos).','Cancelled POs are not flagged and no actual cut is shown until they load.');
  else if(m.posNote==='pos-unloaded')notes+=_pwkCardMsg('pwk-msg-warn','Purchase orders have not loaded.','Cancelled POs are not flagged and no actual cut is shown yet.');
  if(!m.aliasKnown)notes+='<div class="pwk-sub pwk-note">'+(m.empNote==='nocore'?'Linking to employees was not checked (the counting code for names did not load).':'Linking to employees was not checked (the employee list has not loaded). Names are counted either way.')+'</div>';
  out+=notes;

  // week picker
  const opts=m.list.map(o=>'<option value="'+_pwkEsc(o.ws)+'"'+(o.ws===m.sel?' selected':'')+'>'+_pwkEsc(o.label+(o.current?' (this week)':'')+(o.future?' (dated in the future)':'')+(o.pieces?' · '+_pwkN(o.pieces)+' pcs':''))+'</option>').join('');
  out+='<div class="pwk-weekbar">'
    +'<button type="button" class="btn-outline pwk-step" aria-label="Older week" onclick="window.pwkStep(1)"'+(m.selIdx>=m.list.length-1?' disabled':'')+'>&lt; Older</button>'
    +'<select class="pwk-select" aria-label="Week" onchange="window.pwkWeek(this.value)">'+opts+'</select>'
    +'<button type="button" class="btn-outline pwk-step" aria-label="Newer week" onclick="window.pwkStep(-1)"'+(m.selIdx<=0?' disabled':'')+'>Newer &gt;</button>'
    +'</div>';
  out+='<div class="pwk-weeksum"><b>'+_pwkEsc(_pwkWeekLabel(m.sel))+'</b> · '+_pwkN(m.wPieces)+' pieces · '+_pwkN(m.wIssues)+' '+_pwkPlural(m.wIssues,'issue','issues')+' · '+_pwkN(m.masters.length)+' '+_pwkPlural(m.masters.length,'master','masters')+'</div>';
  if(m.olderIssues)out+='<div class="pwk-sub pwk-note">'+_pwkN(m.olderIssues)+' '+_pwkPlural(m.olderIssues,'issue','issues')+' ('+_pwkN(m.olderPieces)+' pieces) are dated before '+_pwkEsc(_pwkShortDay(m.list[m.list.length-1].ws))+' and are not in the picker.</div>';

  // masters
  if(!m.masters.length)out+='<div class="pwk-empty">No fabric issues counted for this week.</div>';
  else out+='<div class="pwk-masters">'+m.masters.map((x,i)=>_pwkMasterCard(x,i,m)).join('')+'</div>';

  // needs attention
  out+='<div class="pwk-atth">Needs attention ('+_pwkN(m.attention.length)+')</div>';
  if(!m.attention.length)out+='<div class="pwk-sub pwk-note">Nothing in this week needs a fix.</div>';
  else out+='<div class="pwk-attlist">'+m.attention.map((a,i)=>_pwkAttentionRow(a,i,m)).join('')+'</div>';
  if(m.attentionElsewhere)out+='<div class="pwk-sub pwk-note">'+_pwkN(m.attentionElsewhere)+' more '+_pwkPlural(m.attentionElsewhere,'item needs','items need')+' attention in other weeks. Entries with no date are listed in every week.</div>';
  return out+'</div>';
}

function _pwkPaint(){
  const host=document.getElementById('pwk-host');
  if(!host)return;
  let html='';
  if(_pwk.open){
    try{html=pwkPanelHTML();}
    catch(e){html='<div class="pwk-panel">'+_pwkCardMsg('pwk-msg-bad','The weekly view could not be drawn.',String(e&&e.message||e))+'</div>';}
  }
  host.innerHTML=html;
  const b=document.getElementById('pwk-open-btn');
  if(b&&b.setAttribute)b.setAttribute('aria-expanded',_pwk.open?'true':'false');
}

// The one hook fabric.js calls (typeof-guarded) from renderFabricIssueRegistry. Returns the button and the (empty) host. Each render of
// the registry builds a fresh DOM, so the view starts closed.
function pwkEntryHTML(){
  _pwk={open:false,week:'',openMasters:Object.create(null),view:null};
  if(!_pwkCanView())return'';
  return'<div class="pwk-entry"><button type="button" id="pwk-open-btn" class="btn-outline pwk-open" aria-expanded="false" aria-controls="pwk-host" onclick="window.pwkToggle()">Weekly by master</button><div id="pwk-host" class="pwk-host"></div></div>';
}

/* ── handlers (window names differ from every top-level function above) ── */
window.pwkToggle=function(){_pwk.open=!_pwk.open;_pwkPaint();};
window.pwkWeek=function(v){
  if(typeof v==='string'&&_pwkDayNum(v)!==null&&_pwkWeekStart(v)===v)_pwk.week=v;
  _pwkPaint();
};
window.pwkStep=function(dir){
  const v=_pwk.view;if(!v||!Array.isArray(v.list))return;
  const i=v.list.findIndex(o=>o.ws===v.sel),j=i+(dir>0?1:-1);
  if(i<0||j<0||j>=v.list.length)return;
  _pwk.week=v.list[j].ws;_pwkPaint();
};
window.pwkMaster=function(i){
  const v=_pwk.view;if(!v||!Array.isArray(v.masters))return;
  const m=v.masters[i];if(!m)return;
  const k=String(m.key==null?'':m.key);
  _pwk.openMasters[k]=!_pwk.openMasters[k];_pwkPaint();
};
window.pwkEditPass=function(i){
  const v=_pwk.view;if(!v||!Array.isArray(v.attention))return;
  const a=v.attention[i];if(!a||!a.gpId)return;
  if(!_pwkCanEditPass()){if(typeof showToast==='function')showToast('Only an owner or manager can edit a fabric issue.',true);return;}
  if(typeof window.fabRegEdit==='function')window.fabRegEdit(String(a.gpId));
  else if(typeof showToast==='function')showToast('The edit screen is not available here.',true);
};

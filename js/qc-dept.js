/* QC Department, phase 2 (16 Dec 2026): the page shell and its tabs. Page id `qc-dept`, ONE renderPage line in js/shared.js.
   Names: qcd / _qcd / QCD_, CSS .qcd- (one block in css/main.css). Classic script, loaded after js/qc-shared.js (it reuses its loaders
   and its pure model: phqcLoadPos, phqcModel, phqcImage; and js/ph-core.js phQcTolerance) -- every cross-file call is typeof-guarded and fails closed.

   WHO (by USERNAME, never by role; fails closed):
     afnan, ammar, mustafa   every tab, may receive / record dispositions
     faizan (QC Ops), haris (QC Manager)   EQUAL RIGHTS (M2, owner: 'haris and faizan have equal rights'): every tab, receive, record dispositions
     claude (the QA harness, claude@groovy.op): every tab, READ-ONLY (QCD_VIEW: receive and dispRecord false; no write control is drawn, every writer refuses)
     anyone else (Arfat, Raees, Umair, Sami ...)   nothing: no nav entry, the page says so
   WHAT: the Live POs tab is the list of NEW-STYLE (flow:2) POs at QC and those closed in the last 7 days. It decides nothing itself: stage,
   received total and tolerance come from js/ph-core.js through phqcModel (js/qc-shared.js). The Live POs tab and the PO detail also
   write, behind qcdCan: receiving (phQcStartReceiving, phQcAddLot), closing / reopening a PO (phQcClose, phQcReopen), and voiding a lot or an entry (phQcVoidLot, qcwVoidEntry). The other
   tabs HOST the classic screens (js/production.js paints into #qcd-host while the department hosts them), except Garment dye, which is js/qc-dye.js, with the scan box above every tab. */

const QCD_ALL_TABS=Object.freeze(['live','urgent','dye','barcode','bstock','disposition','older']);
const QCD_FULL=Object.freeze({tabs:QCD_ALL_TABS,receive:true,dispRecord:true});   // the ONE access shape: managers and the QC floor share it
const QCD_VIEW=Object.freeze({tabs:QCD_ALL_TABS,receive:false,dispRecord:false});   // the QA harness: sees every tab, writes nothing
const QCD_USERS=Object.freeze({afnan:QCD_FULL,ammar:QCD_FULL,mustafa:QCD_FULL,faizan:QCD_FULL,haris:QCD_FULL,shahmeer:QCD_FULL,claude:QCD_VIEW});
const QCD_TAB_LABELS=Object.freeze({live:'Live POs',urgent:'Urgent units',dye:'Garment dye',barcode:'Ready to Barcode',bstock:'B-Stock',disposition:'Disposition',older:'Older POs'});
// the classic page each hosted tab paints (js/production.js _qcdSlot asks qcdHostsPage)
const QCD_HOSTED=Object.freeze({barcode:'packing',older:'packing',bstock:'bstock',disposition:'qc-disposition'});
const QCD_GROUPS=Object.freeze([
  {id:'ready',    label:'Ready to close'},
  {id:'receiving',label:'Receiving'},
  {id:'toReceive',label:'To receive'},
  {id:'out',      label:'Outside work first'},
  {id:'short',    label:'Short or over'},
  {id:'closed',   label:'Closed last 7 days'}
]);
const QCD_PO_RE=/^PO-\d{3,}$/;

let _qcd={tab:'',detail:'',q:'',busy:{},rows:null,liveCount:null,pos:null,qT:0,bT:0};

function _qcdWho(u){
  if(typeof u==='string')return u;
  return(typeof session!=='undefined'&&session&&typeof session.u==='string')?session.u.trim().toLowerCase():'';
}
// {tabs, receive, dispRecord} for a username, or null (own-property lookup: a name like "constructor" is nobody).
function qcdAccess(u){
  const w=_qcdWho(u);
  return w&&Object.prototype.hasOwnProperty.call(QCD_USERS,w)?QCD_USERS[w]:null;
}
function qcdCanSee(u){return qcdAccess(u)!==null;}
// 'tab:<id>' | 'receive' | 'disposition-record'
function qcdCan(action,u){
  const a=qcdAccess(u);
  if(!a)return false;
  const s=String(action);
  if(s==='receive')return a.receive===true;
  if(s==='disposition-record')return a.dispRecord===true;
  if(s.indexOf('tab:')===0)return a.tabs.indexOf(s.slice(4))>-1;
  return false;
}
// production.js asks: does the department host this classic page right now?
function qcdHostsPage(page){
  return currentPage==='qc-dept'&&_qcd.detail===''&&QCD_HOSTED[_qcd.tab]===page;
}

/* ── the model of the Live POs tab: pure ─────────────────────────────── */
/* Phase 4: the old standalone pages are ALIASES of department tabs for the people who have the department. showPage (js/shared.js) asks
   qcdAliasTab(id) first: a tab id when this user has the department AND that tab, else null (Sami, Arfat and everyone without the
   department keep the standalone page exactly as before). qcdAliasPrepare(tab) points the department at that tab before it is drawn. */
const QCD_ALIASES=Object.freeze({'qc-disposition':'disposition',bstock:'bstock',packing:'barcode'});
function qcdAliasTab(id){
  if(typeof id!=='string'||!Object.prototype.hasOwnProperty.call(QCD_ALIASES,id))return null;
  const t=QCD_ALIASES[id];
  return qcdCan('tab:'+t)?t:null;
}
function qcdAliasPrepare(tab){
  if(!qcdCan('tab:'+tab))return false;
  _qcd.tab=tab;_qcd.detail='';_qcdSetHash('');
  return true;
}
// the PO page and the registry send people to a PO's receiving screen
async function qcdGoPO(id){
  if(!qcdCan('tab:live'))return false;
  await showPage('qc-dept');
  return qcdOpenPO(id);
}

function _qcdNum(v){return typeof v==='number'&&isFinite(v)?v:0;}
function _qcdBundleIds(lots){
  const out=[];
  (Array.isArray(lots)?lots:[]).forEach(function(l){
    if(!l||l.status==='void'||!Array.isArray(l.bundles))return;
    l.bundles.forEach(function(b){if(b&&b.id!==undefined&&b.id!==null)out.push(String(b.id));});
  });
  return out;
}
/* Where the pieces of a PO are, from the gate passes in memory (no read of its own): {open, job, free, text}, or null when no outside work is waiting, or the passes are not loaded.
   open: pieces are at a vendor. job: a job without a gate pass is due before QC can go on. free: pieces QC can receive now. */
function _qcdOutside(po,recv){
  if(typeof _gppPassState!=='function'||!_gppPassState().ok)return null;
  const o=vgpOutside(po,allPasses),left=_vgpCutSum(po)-o.lost-recv;
  if(o.open.length){
    const by={},away=o.open.reduce(function(n,x){by[x.dest]=(by[x.dest]||0)+x.left;return n+(x.late?0:x.left);},0);
    return{open:true,job:null,free:Math.max(0,left-away),text:'At '+Object.keys(by).map(function(d){return d+': '+by[d];}).join(', ')};
  }
  const gone=vgpJobs(po).find(x=>(vgpBefore(po,x.kind,allPasses)||{}).was==='out');
  if(gone)return{open:true,job:null,free:Math.max(0,left),text:'At '+gone.vendor+', sent before'};
  const j=vgpUndone(po,allPasses)[0];
  if(!j||j.at!=='cut'&&left>0)return null;   // garment dye and what follows wait until QC has the pieces
  return{open:false,job:j,free:left,text:j.label+' at '+j.vendor+(vgpDue(po,j.kind,allPasses)?': make the gate pass':': not sent yet')};
}
// "99 of 100, 1 short"
function _qcdDiffText(recv,want){const d=want-recv;return recv+' of '+want+(d?', '+Math.abs(d)+(d>0?' short':' over'):'');}
// One tile of phqcModel -> a plain row, or null when it is not for this list (not at QC, not closed lately).
function qcdRowOf(t){
  if(!t||!t.po||!t.rec)return null;
  const isClosed=t.group==='closed';
  if(!isClosed&&t.stage!=='qc')return null;
  const r=t.rec,po=t.po;
  const cut=r.ok&&r.cut?_qcdNum(r.cut.total):0,recv=r.ok&&r.recv?_qcdNum(r.recv.total):0;
  const v=r.ok?r.verdict:null,tot=v&&v.total?v.total:null;
  const exact=_qcdV1()&&po.flow===2,who=exact?'A manager closes.':'Owner closes.';   // QC flow v1: a checker asks for every new-style PO, and no row speaks of a tolerance
  const lost=tot&&tot.lost||0,want=lost?tot.expected:cut;   // what QC waits for: the cut less what a vendor lost
  let group,chip;
  const started=typeof po.qcStartedAt==='number';
  if(!r.ok){
    group='toReceive';
    chip={tone:'unread',glyph:'?',text:'Could not be read: '+(r.why||'unknown')};
  }else if(isClosed){
    group='closed';
    if(lost)chip={tone:tot.state==='short'?'short':'ok',glyph:tot.state==='short'?'✕':'✓',text:(tot.state==='short'?'Closed short (':'Closed (')+recv+' of '+want+', '+lost+' lost at a vendor)'};
    else if(tot&&tot.state==='short')chip={tone:'short',glyph:'✕',text:'Closed short ('+recv+' of '+cut+')'};
    else if(tot&&tot.diff>0&&tot.state!=='over')chip={tone:'warn',glyph:'▲',text:'Closed over: over by '+tot.diff+' pcs ('+recv+' of '+cut+')'};
    else if(tot&&tot.state==='over')chip={tone:'warn',glyph:'▲',text:'Closed ready, over by '+tot.diff+' pcs ('+recv+' of '+cut+')'};
    else chip={tone:'ok',glyph:'✓',text:'Closed ready ('+(tot&&tot.state==='exact'?'exact':recv+' of '+cut)+')'};
  }else if(r.phase==='ready'){
    group='ready';
    if(lost)chip={tone:'ok',glyph:'✓',text:recv+' of '+want+' in, '+lost+' lost at a vendor'+(r.lossClose?'. A manager closes.':'')};
    else if(tot&&tot.state==='exact')chip={tone:'ok',glyph:'✓',text:'Exact match: '+recv+' of '+cut};
    else if(exact)chip={tone:'warn',glyph:'▲',text:_qcdDiffText(recv,cut)};
    else if(tot&&tot.state==='over')chip={tone:'warn',glyph:'▲',text:'Over by '+Math.max(0,recv-cut)+' pcs: '+recv+' of '+cut+' (inside the tolerance)'};
    else chip={tone:'ok',glyph:'✓',text:'Within tolerance: '+recv+' of '+cut};
  }else if(r.phase==='short'){
    group='short';
    const gap=Math.max(0,cut-recv),ov=Math.max(0,recv-cut);
    if(ov>0)chip={tone:'warn',glyph:'▲',text:'Over by '+ov+' pcs (limit '+(tot?_qcdNum(tot.allow):0)+'). '+who};
    else chip={tone:'short',glyph:'✕',text:gap>0?'Short by '+gap+(exact?'':' (limit '+(tot?_qcdNum(tot.allow):0)+')')+'. '+who:'Sizes are off, the total is in. '+who};
  }else if(r.phase==='receiving'||(r.phase==='awaiting_qc'&&started)){
    group='receiving';
    chip={tone:'recv',glyph:'●',text:'Receiving: '+Math.max(0,want-recv)+' still to come'};
  }else{
    group='toReceive';
    const tol=typeof phQcTolerance==='function'?phQcTolerance(cut):{exact:false};
    chip={tone:'wait',glyph:'○',text:tol.exact?'Not started: under 40, exact match':'Not started'};
  }
  const w=isClosed||!r.ok?null:_qcdOutside(po,recv);
  if(w&&(w.free<=0||(w.open?group==='ready'||group==='short':group!=='receiving'))){group='out';chip={tone:'wait',glyph:'→',text:w.text};}   // nothing can be received or closed now
  else if(w)chip=Object.assign({},chip,{text:w.text+'. '+chip.text});
  // a garment dye PO is ready to close only after the count that follows the dye; until then its row says where the lot is, in the words of the Garment dye tab
  const dye=isClosed||!r.ok||group==='receiving'||group==='toReceive'||w&&w.open||typeof qcsDye!=='function'||typeof _gppPassState!=='function'||!_gppPassState().ok?null:qcsDye(po,allPasses,Date.now());
  if(dye&&(dye.step<=5||qcsUndone(po,allPasses).length)){group='out';chip={tone:'wait',glyph:'→',text:'Garment dye: '+dye.say.charAt(0).toLowerCase()+dye.say.slice(1)};}
  let src='';
  try{src=typeof phqcImage==='function'?(phqcImage(po).src||''):'';}catch(e){src='';}
  return{id:t.id,key:t.key,code:t.code,name:t.name,cut:cut,recv:recv,pct:typeof r.progressPct==='number'?r.progressPct:(cut>0?Math.min(100,Math.floor(recv*100/cut)):0),
    phase:r.ok?r.phase:null,group:group,chip:chip,exact:exact,asked:exact&&!isClosed&&!!phQcAsked(po),where:w?w.text:'',started:started,img:src,bundles:_qcdBundleIds(t.lots),readable:r.ok===true};
}
// posState = phqcLoadPos() result; recon / lots = phGet rows or null. -> {rows, groups, count, error}
function qcdBuild(posState,recon,lots,now){
  const out={rows:[],groups:{},count:0,error:null};
  QCD_GROUPS.forEach(function(g){out.groups[g.id]=[];});
  if(!posState||!Array.isArray(posState.rows)){out.error=posState&&posState.err?posState.err:{message:'the POs have not been read'};return out;}
  if(typeof phqcModel!=='function'){out.error={message:'the QC reconciliation module is not loaded'};return out;}
  const m=phqcModel(posState.rows,Array.isArray(recon)?recon:null,Array.isArray(lots)?lots:null,{now:now});
  m.tiles.forEach(function(t){
    const row=qcdRowOf(t);
    if(!row)return;
    out.rows.push(row);out.groups[row.group].push(row);
  });
  out.count=out.rows.length-out.groups.closed.length;
  return out;
}
// the PO's OWN cut bundles (the `bundles` documents), from the receiving screen's cache (_phqcBundles): number strings, or null when not read.
function _qcdCutBundleNos(poId){
  if(typeof _phqcBundles==='undefined')return null;
  const rec=_phqcBundles[poId];
  if(!rec||rec.state!=='ok'||!Array.isArray(rec.rows))return null;
  return rec.rows.filter(Boolean).map(function(b){
    return String(b.bundleNumber!==undefined&&b.bundleNumber!==null?b.bundleNumber:(b.bundleId!==undefined?b.bundleId:b.fbKey||''));
  }).filter(Boolean);
}
// Which bundle number made this PO match the search ('' = none). A cut bundle matches by exact number or prefix (32 finds 329);
// a bundle already on a received lot keeps its old substring match. Never matches a quantity or any other field.
function qcdBundleMatch(row,q){
  const s=String(q==null?'':q).trim().toLowerCase();
  if(!s||!row)return '';
  const cut=_qcdCutBundleNos(row.id);   // closed POs: only if the receiving screen already cached them
  if(cut){
    const exact=cut.filter(function(b){return b.toLowerCase()===s;})[0];
    if(exact)return exact;
  }
  const lot=(Array.isArray(row.bundles)?row.bundles:[]).filter(function(b){return b.toLowerCase().indexOf(s)>-1;})[0];
  if(lot)return lot;
  if(cut){
    const pre=cut.filter(function(b){return b.toLowerCase().indexOf(s)===0;})[0];
    if(pre)return pre;
  }
  return '';
}
// the search: PO number (with or without "PO-"), article code or name, the vendor that has the pieces, a bundle number. Case-insensitive.
function qcdMatches(row,q){
  const s=String(q==null?'':q).trim().toLowerCase();
  if(!s)return true;
  const hay=[row.id,row.code,row.name,row.where].map(function(x){return String(x||'').toLowerCase();});
  if(hay.some(function(h){return h.indexOf(s)>-1;}))return true;
  return qcdBundleMatch(row,q)!=='';
}
// one read per LISTED live PO, started after the list is painted; the receiving screen shares the same cache. Closed POs are not read for search.
function _qcdPrefetchBundles(rows){
  if(typeof phqcLoadBundles!=='function'||typeof _phqcBundles==='undefined')return;
  const todo=(rows||[]).filter(function(r){return r&&r.group!=='closed'&&r.readable&&!_phqcBundles[r.id];});
  if(!todo.length)return;
  const ps=todo.map(function(r){return phqcLoadBundles(r.id).then(function(){_qcdBundlesLanded();});});
  void ps;
}
function _qcdBundlesLanded(){
  if(!_qcd.q.trim()||!_qcdStillHere('live')||!document.getElementById('qcd-list'))return;
  clearTimeout(_qcd.bT);
  _qcd.bT=setTimeout(function(){if(_qcd.q.trim()&&_qcdStillHere('live'))_qcdPaintList();},40);
}
// a note for a number search: bundle numbers that could not be read / are still being read, for POs that did not match otherwise
function _qcdBundleNote(rows,q){
  const s=String(q||'').trim();
  if(!s||!/^\d+$/.test(s)||typeof _phqcBundles==='undefined')return null;
  const bad=[],busy=[];
  (rows||[]).forEach(function(r){
    if(!r||r.group==='closed'||!r.readable)return;
    const rec=_phqcBundles[r.id];
    if(rec&&rec.state==='error')bad.push(r.id);else if(rec&&rec.state==='loading')busy.push(r.id);
  });
  if(bad.length)return{tone:'err',text:'○ bundle numbers not read for '+bad.join(', ')+' (the search cannot see their bundles).'};
  if(busy.length)return{tone:'wait',text:'○ Reading bundle numbers…'};
  return null;
}

/* ── DOM helpers (text only: nothing here parses a string as HTML) ───── */
function _qcdEl(tag,cls,text){
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(text!==undefined&&text!==null)e.textContent=String(text);
  return e;
}
function _qcdHostEl(){return document.getElementById('qcd-host');}
function _qcdStillHere(tab){return currentPage==='qc-dept'&&_qcd.tab===tab&&_qcd.detail==='';}

/* ── the page ─────────────────────────────────────────────────────────── */
function qcdRenderPage(m){
  if(!m)return;
  const a=qcdAccess();
  while(m.firstChild)m.removeChild(m.firstChild);
  if(!a){
    const box=_qcdEl('div','qcd-denied');
    box.appendChild(_qcdEl('div','qcd-title','QC Department'));
    box.appendChild(_qcdEl('p','qcd-note','✕ This page is not for your account. Nothing was loaded.'));
    m.appendChild(box);
    return;
  }
  const h=String(typeof location!=='undefined'&&location.hash||'');
  const hm=/^#qc\/(PO-\d{3,})$/.exec(h);
  _qcd.detail=hm&&a.tabs.indexOf('live')>-1?hm[1]:'';
  if(a.tabs.indexOf(_qcd.tab)<0)_qcd.tab=a.tabs[0];
  const wrap=_qcdEl('div','qcd-wrap');
  const head=_qcdEl('div','qcd-head');
  head.appendChild(_qcdEl('div','qcd-title','QC Department'));
  head.appendChild(_qcdEl('span','qcd-who',typeof session!=='undefined'&&session&&session.name?session.name:''));
  if(typeof qclStatusEl==='function')head.appendChild(qclStatusEl());   // QC M1: Live / Offline / Reconnecting (js/qc-live.js)
  if(typeof qcdcHeaderButton==='function'){const qb=qcdcHeaderButton();if(qb)head.appendChild(qb);}
  wrap.appendChild(head);
  {const as=_qcdV1()?qcsPinEl():null;if(as)wrap.appendChild(as);}
  if(typeof qdyScanEl==='function')wrap.appendChild(qdyScanEl());   // hidden on B-Stock, which has its own scan box (js/qc-bstock.js)
  const tabs=_qcdEl('div','qcd-tabs');
  tabs.setAttribute('role','tablist');tabs.id='qcd-tabs';
  wrap.appendChild(tabs);
  if(typeof qclBannerEl==='function')wrap.appendChild(qclBannerEl());
  if(typeof qclConflictEl==='function')wrap.appendChild(qclConflictEl());
  const host=_qcdEl('div','qcd-host');host.id='qcd-host';
  wrap.appendChild(host);
  m.appendChild(wrap);
  if(typeof qclStart==='function')qclStart();   // the listeners live exactly while this page is open (stopped by the showPage wrap below)
  if(typeof qclPaintStatus==='function')qclPaintStatus();
  qcdPaintTabs();
  qcdPaintBody();
  if(typeof qcuLoad==='function'&&_qcd.tab!=='urgent')qcuLoad(false);   // its tab shows how many there are
}
function _qcdTabCount(id){
  try{
    if(id==='live')return typeof _qcd.liveCount==='number'?_qcd.liveCount:null;
    if(id==='urgent'&&typeof qcuCount==='function')return qcuCount();
    if(id==='dye'&&typeof qdyCount==='function')return qdyCount();
    if(id==='barcode'&&typeof _bcOpenPOs==='function')return _bcOpenPOs().length;
    if(id==='bstock'&&typeof qcbTabCount==='function')return qcbTabCount();
    if(id==='disposition'&&typeof _qcOpenPOs==='function')return _qcOpenPOs().length;
  }catch(e){}
  return null;
}
function qcdPaintTabs(){
  const box=document.getElementById('qcd-tabs'),a=qcdAccess();
  if(!box||!a)return;
  const at=box.scrollLeft||0,same=box.getAttribute('data-on')===_qcd.tab;
  while(box.firstChild)box.removeChild(box.firstChild);
  box.setAttribute('data-on',_qcd.tab);
  a.tabs.forEach(function(id){
    const on=id===_qcd.tab;
    const b=_qcdEl('button','qcd-tab'+(on?' on':''));
    b.type='button';b.setAttribute('role','tab');b.setAttribute('aria-selected',on?'true':'false');b.setAttribute('data-qcd-tab',id);
    b.appendChild(document.createTextNode(QCD_TAB_LABELS[id]));
    const n=_qcdTabCount(id);
    if(n!==null&&n>0)b.appendChild(_qcdEl('span','qcd-count',n));
    b.addEventListener('click',function(){qcdSetTab(id);});
    box.appendChild(b);
  });
  // a phone shows only some of the tabs: the open one is brought into view; a repaint in between leaves the row where the person moved it
  const on=box.querySelector?box.querySelector('.qcd-tab.on'):null;
  if(same)box.scrollLeft=at;
  else if(on&&box.scrollWidth>box.clientWidth)box.scrollLeft=on.offsetLeft-box.offsetLeft-(box.clientWidth-on.offsetWidth)/2;
}
function qcdSetTab(id){
  if(!qcdCan('tab:'+id))return false;
  _qcd.tab=id;_qcd.detail='';
  if(id==='bstock'&&typeof window.bstockTab==='function')window.bstockTab('unassigned',true);  // opening B-Stock always starts on Unassigned, never on the sub-tab left last time
  _qcdSetHash('');
  if(typeof qclConflictClear==='function')qclConflictClear();
  qcdPaintTabs();qcdPaintBody();
  return true;
}
function _qcdSetHash(h){
  try{
    const cur=String(location.hash||'');
    if(h===''&&!/^#qc\//.test(cur))return;
    history.replaceState(null,'',(location.pathname||'/')+(location.search||'')+h);
  }catch(e){}
}
function qcdPaintBody(){
  const host=_qcdHostEl();
  if(!host)return;
  const sc=document.querySelector?document.querySelector('.qdy-scan'):null;if(sc)sc.hidden=_qcd.tab==='bstock'&&!_qcd.detail;
  const a=qcdAccess();
  if(!a||a.tabs.indexOf(_qcd.tab)<0){while(host.firstChild)host.removeChild(host.firstChild);return;}
  if(_qcd.detail){if(typeof qclWant==='function')qclWant('qc');_qcdKickDetail(_qcd.detail);_qcdPaintDetail(host);return;}
  const tab=_qcd.tab;
  if(tab==='live'){if(typeof qclWant==='function')qclWant('qc');_qcdPaintLive(host);return;}
  if(tab==='urgent'){while(host.firstChild)host.removeChild(host.firstChild);if(typeof qcuRender==='function')qcuRender(host);return;}
  if(tab==='dye'){while(host.firstChild)host.removeChild(host.firstChild);if(typeof qdyRender==='function')qdyRender(host);return;}
  // hosted classic screens
  while(host.firstChild)host.removeChild(host.firstChild);
  if(tab==='barcode'||tab==='older'){
    if(typeof window._packSetTab==='function')window._packSetTab(tab==='barcode'?'barcode':'receiving');
  }
  if(QCD_HOSTED[tab]==='bstock'){
    // QC M1: B-Stock is read live (js/qc-live.js); the one-off read below is only the fallback when listening is not available
    const w=typeof qclWant==='function'?qclWant('bstock'):null;
    if(w){
      if(typeof _bstockLoaded!=='undefined'&&!_bstockLoaded){host.appendChild(_qcdEl('div','qcd-note','Reading B-stock…'));w.then(function(){_qcdPaintHosted(tab);});}
      else _qcdPaintHosted(tab);
      return;
    }
    if(typeof _bstockLoaded!=='undefined'&&!_bstockLoaded&&typeof loadBstockData==='function'){
      host.appendChild(_qcdEl('div','qcd-note','Reading B-stock…'));
      Promise.resolve(loadBstockData()).then(function(){_qcdPaintHosted(tab);},function(){_qcdPaintHosted(tab);});
      return;
    }
  }
  _qcdPaintHosted(tab);
}
// the hosted classic screen of a tab, drawn into #qcd-host (also the live repaint of a hosted tab: the screens keep their own selection)
function _qcdPaintHosted(tab){
  if(!_qcdStillHere(tab)||!_qcdHostEl())return;
  const page=QCD_HOSTED[tab];
  let html='';
  try{
    const fn=page==='packing'?(typeof renderPacking==='function'?renderPacking:null)
      :page==='bstock'?(typeof renderBstock==='function'?renderBstock:null)
      :(typeof renderQCDisposition==='function'?renderQCDisposition:null);
    html=fn?fn():'';
  }catch(e){html='';_qcdHostEl().appendChild(_qcdEl('div','qcd-note','\u2715 Could not draw this screen: '+String(e&&e.message||e)));return;}
  _qcdHostEl().innerHTML=html;
}

/* ── QC M1: a live update repaints only what is safe to repaint ─────────────────────────────────────────────────────────────────
   Called by js/qc-live.js (coalesced) when listener data changed. Returns false = PARKED: something in the page is being typed into
   (a focused field, or a field holding a value that is not its default), so nothing that contains a field is rebuilt; the caller retries when
   focus leaves. The read-only zones (the tab strip's counts, the Live POs list outside the search box, the receive sheet's warning line)
   are repainted either way: they hold no input. */
function _qcdFieldSel(){return'input,textarea,select';}
function _qcdFocused(root){
  const ae=typeof document!=='undefined'?document.activeElement:null;
  return!!(ae&&ae!==document.body&&root&&root.contains&&root.contains(ae)&&/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName||''));
}
function _qcdDirty(root){
  if(!root||!root.querySelectorAll)return false;
  if(_qcdFocused(root))return true;
  const all=root.querySelectorAll(_qcdFieldSel());
  for(let i=0;i<all.length;i++){
    const f=all[i];
    if(f.type==='search'||f.type==='hidden'||f.type==='button'||f.type==='checkbox'||f.type==='radio')continue;
    if(f.tagName==='SELECT'){if(f.selectedIndex>0)return true;continue;}
    if(typeof f.defaultValue==='string'&&String(f.value||'')!==f.defaultValue)return true;
  }
  return false;
}
function qcdLiveRepaint(){
  if(currentPage!=='qc-dept')return true;
  const host=_qcdHostEl();
  if(typeof qclReapply==='function')qclReapply();
  if(typeof phqcPosNow==='function')_qcd.pos=phqcPosNow();
  qcdPaintTabs();
  if(!host)return true;
  if(_qcd.detail){
    // an open sheet / dialog rebuilds from its own state (_qcdUi), so only a FOCUSED field blocks the rebuild there
    if(_qcdUi.sheet||_qcdUi.dlg||_qcdCutDlgOpen()){
      if(_qcdFocused(host)){_qcdWarnZone();return false;}
    }else if(_qcdDirty(host))return false;
    _qcdRepaintDetail();return true;
  }
  if(_qcd.tab==='live'){
    // the list sits beside (not around) the search box: it is rebuilt, the box and its caret are not
    _qcdRepaintLive();return true;
  }
  if(_qcd.tab==='urgent'){if(typeof qcuPaint==='function')qcuPaint();return true;}
  if(_qcd.tab==='dye')return typeof qdyLive==='function'?qdyLive():true;
  if(_qcdDirty(host))return false;
  _qcdPaintHosted(_qcd.tab);
  return true;
}
// the receive sheet's warning line is a read-only zone: it follows the live limit while the pieces box is being typed in
function _qcdWarnZone(){
  const w=document.getElementById('qcd-rs-warn');
  if(!w||!_qcdUi.sheet)return;
  const d=_qcdDetailData(_qcd.detail);
  if(!d||!d.po)return;
  const bt=d.bundles&&d.bundles.state==='ok'?qcdBundleTable(d.bundles.rows,d.lots).rows:[];
  const S=_qcdUi.sheet;
  while(w.firstChild)w.removeChild(w.firstChild);
  qcdOverWarn(d.rc,bt,{bundle:S.bundle,size:S.bundle?'':S.size,pcs:S.pcs}).forEach(function(t){
    const c=_qcdEl('span','qcd-chip qcd-t-warn');c.appendChild(_qcdEl('span','qcd-g','\u25B2'));c.appendChild(document.createTextNode(' '+t));w.appendChild(c);
  });
}

/* ── opening and leaving the detail ──────────────────────────────────── */
function qcdOpenPO(id,opts){
  if(!QCD_PO_RE.test(String(id))||!qcdCan('tab:live'))return false;
  _qcd.tab='live';_qcd.detail=id;_qcdUi.sheet=null;_phqcDlg=null;_phqcFlash=null;_qcdUi.dlg=opts&&opts.close&&qcdCan('receive')?{kind:'close',reason:'',cause:'',msg:''}:null;
  _qcdSetHash('#qc/'+id);
  if(typeof qclConflictClear==='function')qclConflictClear();
  if(typeof qclWantEntries==='function')qclWantEntries(id);   // QC M3: the entry log of this PO (one listener, torn down on Back / leaving)
  qcdPaintTabs();qcdPaintBody();
  return true;
}
function qcdBack(){
  _qcd.detail='';_qcdUi.sheet=null;_qcdUi.dlg=null;_phqcDlg=null;_phqcFlash=null;_qcdSetHash('');
  if(typeof qclConflictClear==='function')qclConflictClear();
  if(typeof qclStopEntries==='function')qclStopEntries();
  qcdPaintTabs();qcdPaintBody();
}
/* ── Phase 3 (16 Dec 2026): the RECEIVING screen and the CLOSE flow (#qc/PO-nnn) ──────────────────────────────────────────────────
   Every write is a Phase 1 writer (js/ph-qc-write.js): phQcStartReceiving, phQcAddLot (lots may carry bundles), phQcVoidLot, phQcClose,
   phQcReopen. This file decides nothing the core decides: the tolerance is phQcTolerance, the verdict and the phase come from
   phQcReconcile; here they are only shown. WHO: receive / void / close-ready = qcdCan('receive') (owners, Mustafa, Faizan, Haris, Shahmeer); close SHORT
   = a manager (phCanManage: afnan, ammar, mustafa); reopen = an owner (phIsOwner: afnan, ammar). Haris and any view-only account get a
   read-only screen with no button that writes. */
const QCD_CLOSE_CAUSE_LABELS=Object.freeze({cutting_miscount:'Cutting miscount',lost_in_line:'Lost in the line',damaged_before_qc:'Damaged before QC',other:'Other'});
let _qcdUi={sheet:null,dlg:null};

function _qcdUser(){return _qcdWho();}
function _qcdV1(){return typeof qcsV1==='function'&&qcsV1();}   // QC flow v1 is on for this login (js/qc-steps.js)
function _qcdIsManager(){return typeof phCanManage==='function'&&phCanManage(_qcdUser())===true;}
function _qcdMayClose(){return _qcdV1()?qcfCanCloseFull(_qcdUser()):_qcdIsManager();}
function _qcdIsOwner(){return typeof phIsOwner==='function'&&phIsOwner(_qcdUser())===true;}
function _qcdSizeOrder(keys){
  try{if(typeof phQcSizeOrder==='function')return phQcSizeOrder(null,keys);}catch(e){}
  return keys.slice().sort();
}
function _qcdDay(s){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||''));
  if(!m)return'';
  const mon=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m[2]-1];
  return mon?(+m[3])+' '+mon:'';
}
// PKT clock text of a millisecond stamp: "16 Dec 10:42"
function _qcdStamp(ms){
  if(typeof ms!=='number'||!isFinite(ms))return'';
  const d=new Date(ms+5*3600000),p=function(n){return(n<10?'0':'')+n;};
  return d.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}
function _qcdClock(ms){
  if(typeof ms!=='number'||!isFinite(ms))return'';
  const d=new Date(ms+5*3600000),p=function(n){return(n<10?'0':'')+n;};
  return p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}

/* the pure model of the per-bundle table. bundles = the PO's bundle documents (units, size, bundleNumber), lots = po_qc_lots rows
   (live and void). -> {rows:[{id,size,exp,recv,gap,status}], loose, looseLots, unknown} */
function qcdBundleTable(bundles,lots){
  const got=Object.create(null),size=Object.create(null);let loose=0,looseLots=0;   // size: pieces received of it, with and without a bundle number
  const cutOf=Object.create(null),bySize=Object.create(null);
  (Array.isArray(bundles)?bundles:[]).forEach(function(b){if(b)cutOf[b.size]=(cutOf[b.size]||0)+_qcdNum(b.units);});
  (Array.isArray(lots)?lots:[]).forEach(function(l){
    if(!l||l.status!=='live')return;
    const named=Array.isArray(l.bundles)&&l.bundles.length;
    Object.keys(l.sizes||{}).forEach(function(k){size[k]=(size[k]||0)+_qcdNum(l.sizes[k]);if(!named)bySize[k]=(bySize[k]||0)+_qcdNum(l.sizes[k]);});
    if(named){
      l.bundles.forEach(function(b){if(b&&b.id!==undefined&&b.id!==null){const k=String(b.id);got[k]=(got[k]||0)+_qcdNum(b.qty);}});
    }else{loose+=_qcdNum(l.total);looseLots++;}
  });
  const seen=Object.create(null);
  const rows=(Array.isArray(bundles)?bundles:[]).map(function(b){
    if(!b)return null;
    const id=String(b.bundleNumber!==undefined&&b.bundleNumber!==null?b.bundleNumber:(b.bundleId!==undefined?b.bundleId:b.fbKey||''));
    const exp=_qcdNum(b.units),recv=got[id]||0;
    seen[id]=true;
    let status;
    // pieces typed by size are not tied to a bundle, so the row says what is known of its size
    const z=String(b.size||''),byS=bySize[z]>0&&recv<exp;
    if(byS&&size[z]>=cutOf[z])status={tone:'ok',glyph:'✓',text:'Size '+z+' is all in',done:true};
    else if(byS)status={tone:'recv',glyph:'●',text:'Size '+z+': '+size[z]+' of '+cutOf[z]+' in'};
    else if(recv===0)status={tone:'wait',glyph:'○',text:'Not received yet'};
    else if(recv===exp)status={tone:'ok',glyph:'✓',text:'Received'};
    else if(recv<exp)status={tone:'warn',glyph:'▲',text:(exp-recv)+' short'};
    else status={tone:'warn',glyph:'▲',text:'Over by '+(recv-exp)+' pcs'};
    return{id:id,size:String(b.size||''),exp:exp,recv:recv,gap:recv-exp,status:status,bySize:byS};
  }).filter(Boolean).sort(function(a,b){const x=+a.id,y=+b.id;return isFinite(x)&&isFinite(y)&&x!==y?x-y:(a.id<b.id?-1:a.id>b.id?1:0);});
  const unknown=Object.keys(got).filter(function(k){return!seen[k];});
  return{rows:rows,loose:loose,looseLots:looseLots,unknown:unknown};
}
/* The over-receiving warnings for a receipt being typed (pure; never blocks). rc = the phQcReconcile result, bundleRows = qcdBundleTable rows,
   pick = {bundle, size, pcs}. -> a list of sentences, each starting "Over by N pcs": the bundle row, the size and the PO total. */
function qcdOverWarn(rc,bundleRows,pick){
  const out=[];
  const raw=pick&&pick.pcs!==undefined&&pick.pcs!==null?String(pick.pcs).trim():'';
  if(!/^\d+$/.test(raw))return out;
  const n=Number(raw);if(!(n>=1)||!rc||!rc.ok||!rc.verdict||!rc.verdict.total)return out;
  let size=pick.size||'';
  if(pick.bundle){
    const r=(bundleRows||[]).filter(function(x){return x.id===String(pick.bundle);})[0];
    if(r){size=r.size;const o=r.recv+n-r.exp;if(o>0)out.push('Over by '+o+' pcs on bundle #'+r.id+' (expected '+r.exp+', '+r.recv+' received so far)');}
  }
  if(size&&rc.verdict.sizes&&Object.prototype.hasOwnProperty.call(rc.verdict.sizes,size)){
    const s=rc.verdict.sizes[size],o=s.recv+n-s.cut;if(o>0)out.push('Over by '+o+' pcs on size '+size+' ('+s.cut+' cut)');
  }else if(size){out.push('Over by '+n+' pcs on size '+size+': nothing was cut in this size');}
  const t=rc.verdict.total,o=t.recv+n-t.cut;
  if(o>0)out.push('Over by '+o+' pcs on the PO total ('+t.cut+' cut)'+(o>t.allow?', beyond the tolerance: an owner or Mustafa will have to close it with a reason':', inside the tolerance'));
  return out;
}
// the numbers of the close dialogs: {total, tol:{pieces,exact}, recv, missing, over, readyFrom}
function qcdCloseMath(rc){
  if(!rc||!rc.ok||!rc.verdict||!rc.verdict.total)return null;
  const t=rc.verdict.total,want=t.lost?t.expected:t.cut,tol=typeof phQcTolerance==='function'?phQcTolerance(want,rc.tolBasis==='total'&&typeof rc.verdict.tolPct==='number'?rc.verdict.tolPct:undefined):{pieces:t.allow,exact:t.allow===0};
  return{total:want,recv:t.recv,tol:tol,allow:t.lost?tol.pieces:t.allow,missing:Math.max(0,want-t.recv),over:Math.max(0,t.recv-t.cut),readyFrom:t.lost?t.from:t.cut-t.allow,state:t.state,phase:rc.phase,
    zero:rc.tolBasis==='total'&&(rc.verdict.tolPct===0||rc.phase==='awaiting_qc'&&_qcdV1()),pct:rc.tolBasis==='total'&&typeof rc.verdict.tolPct==='number'?rc.verdict.tolPct:2,totalBasis:rc.tolBasis==='total'};
}
/* What the gate passes say about closing a PO: {away, undone, why, due, lost}. away: pieces are at a vendor. undone: outside jobs without a gate pass; why: the sentence for them, due: the job
   whose pass can be made now. lost: "3 lost at Asghar Printing, GP-1274". Nothing is said while the passes are not loaded: the save judges them on the server. */
function qcdGate(po){
  if(typeof _gppPassState!=='function'||!_gppPassState().ok)return{};
  const l=vgpNotDone(po,allPasses);
  return{away:vgpQcWhy(po,allPasses,null),undone:l,why:vgpUndoneWhy(po,allPasses),due:l[0]&&vgpDue(po,l[0].kind,allPasses)?l[0]:null,lost:vgpLostText(po,allPasses)};
}
// What the close button does for this person on this PO: {kind:'none'|'ready'|'lost'|'short'|'blocked', why, drop}. drop: the names of outside jobs that are not done; a manager closes with a reason. g: qcdGate
function _qcdCloseV1(rc,u){return typeof qcv1CloseOn==='function'&&!!rc&&rc.ok===true&&!!rc.verdict&&qcv1CloseOn({flow:2},{tolBasis:rc.tolBasis,tolPct:rc.verdict.tolPct},_qcdWho(u));}   // a count that was open before the switch keeps its 2 % and closes the old way
function qcdClosePlan(rc,u,g){
  g=g||{};
  const a=qcdAccess(u);
  if(!a||!a.receive)return{kind:'none',why:'View only.'};
  if(!rc||!rc.ok)return{kind:'none',why:'The reconciliation could not be read.'};
  if(rc.phase==='closed')return{kind:'none',why:'Already closed.'};
  if(rc.phase==='awaiting_qc'||rc.phase==='awaiting_cut')return{kind:'none',why:'Nothing has been received yet.'};
  const v1=_qcdV1(),mgr=v1?qcfCanCloseFull(_qcdWho(u)):typeof phCanManage==='function'&&phCanManage(_qcdWho(u))===true;
  if(g.away)return{kind:'none',why:g.away};
  const drop=g.undone&&g.undone.length?vgpNames(g.undone):'';
  if(drop&&!mgr)return{kind:'none',why:g.why+(v1?' If it is not needed, a manager closes the PO with a reason.':' If it is not needed, Afnan, Ammar or Mustafa closes the PO with a reason.')};
  if(v1&&!mgr)return{kind:'blocked',why:'A manager closes this PO. Ask for it.',v1:true};   // QC flow v1: a checker asks, whatever the count, also one that was open before the switch
  if(rc.lossClose)return mgr?{kind:'lost',why:'',drop:drop}:{kind:'none',why:(g.lost||rc.verdict.total.lost+' lost at a vendor')+'. The rest is in. Afnan, Ammar or Mustafa closes this PO.'};
  if(rc.phase==='ready')return{kind:'ready',why:'',drop:drop};
  const ov=rc.verdict&&rc.verdict.total&&rc.verdict.total.diff>0;
  return mgr?{kind:'short',why:'',drop:drop}:{kind:'blocked',why:ov?'Close over: ask an owner or Mustafa':'Close short: ask an owner or Mustafa'};
}

/* ── Lock cut now / Replace the cut snapshot / Adopt old receipts (26 Dec 2026) ───────────────────────────────────────────────────────
   The three PO actions the Production Ops Afloat POs page (removed 26 Dec 2026) had and this screen did not. NOTHING here is new logic: the rules are
   phqcCutActions (who sees which, and why one is drawn disabled), the confirm dialogs and their wording are js/qc-confirms.js
   (phqcLockAsk / phqcRelockAsk / phqcAdoptAsk, the same two-step overrides, the same Urdu pairs), the writers are phQcLockCut, phQcRelock
   and phQcAdoptLegacy with the revision the person confirmed. This file only (1) says where a button sits, (2) is the HOST the dialogs
   paint through (QCD_HOST: repaint this detail, find a PO's model row from this screen's own reads, close the receive sheet when one
   opens), and (3) shows the two facts that explain the buttons (the cut drifted from the lock; old Packing receipts not adopted yet). */
const QCD_HOST=Object.freeze({
  paint:function(){if(typeof phqcPosNow==='function')_qcd.pos=phqcPosNow();_qcdRepaintDetail();if(typeof _phqcFocusPending==='function')_phqcFocusPending();},
  find:function(id){return _qcdTile(id);},
  opened:function(){_qcdUi.sheet=null;_qcdUi.dlg=null;}
});
// The model row (phqcModel's tile: po, recon, rec, exp, lots ...) of one PO from THIS screen's reads; null until the POs are read.
function _qcdTile(id){
  const p=_qcd.pos;
  if(!p||!Array.isArray(p.rows)||typeof phqcModel!=='function')return null;
  const rc=_qcdStage('recon'),lt=_qcdStage('lots');
  const jobs=typeof phGet==='function'?phGet('jobs'):{ok:false};
  const m=phqcModel(p.rows,rc.ok?rc.rows:null,lt.ok?lt.rows:null,{jobs:jobs&&jobs.ok?jobs.rows:null});
  return m.tiles.filter(function(t){return t.id===id;})[0]||null;
}
function _qcdCutDlgOpen(){return!!_qcd.detail&&typeof _phqcDlg!=='undefined'&&!!_phqcDlg&&_phqcDlg.poId===_qcd.detail;}
// The three buttons, in the action bar after Reopen. A refused one is drawn disabled with its reason beside it (as the Afloat page did).
function _qcdCutBar(bar,id,t){
  if(!t||typeof phqcCutActions!=='function')return;
  const a=phqcCutActions(t,_qcdUser());
  const one=function(act,label,ask,st){
    const b=_qcdEl('button','qcd-btn');b.type='button';phI18nSet(b,label);b.setAttribute('data-qcd-act',act);b.id='qcd-act-'+act;
    if(st.on)b.addEventListener('click',function(){ask(id,b.id);});
    else{b.disabled=true;b.setAttribute('aria-disabled','true');b.setAttribute('aria-describedby','qcd-act-'+act+'-why');}
    bar.appendChild(b);
    if(!st.on){const w=_qcdEl('span','qcd-note');phI18nSet(w,phI18nD(st.why));w.id='qcd-act-'+act+'-why';bar.appendChild(w);}
  };
  if(a.lock)one('lock',phI18nD('afloat.a_lock'),phqcLockAsk,a.lock);
  if(a.relock)one('relock',phI18nD('afloat.a_relock'),phqcRelockAsk,a.relock);
  if(a.adopt)one('adopt',phI18nD('afloat.a_adopt',{n:a.adopt.seq}),phqcAdoptAsk,a.adopt);
}
// Under the header: the line a write left behind (the Afloat page's "flash"), the cut-drift band, and the old-receipts note: what the buttons act on.
function _qcdCutNotes(id,t){
  if(!t)return null;
  const box=_qcdEl('div','qcd-cutnotes');box.setAttribute('data-qcd-cutnotes',id);
  const line=function(cls,x){const p=_qcdEl('p','qcd-note '+cls);phI18nSet(p,x);box.appendChild(p);return p;};
  if(typeof _phqcFlash!=='undefined'&&_phqcFlash&&_phqcFlash.poId===id){const f=line('qcd-cut-flash',_phqcFlash.text);f.id='qcd-cut-flash';f.setAttribute('role','status');}
  if(t.exp&&t.exp.drift)line('qcd-cut-drift',phI18nD('afloat.band_drift',{list:t.exp.drift.sizes.map(function(x){return x.size+' '+x.lock+' → '+x.live;}).join(', ')}));
  const lg=typeof phqcLegacyPlan==='function'?phqcLegacyPlan(t.po,t.recon):null;
  if(lg&&lg.total>0)line('qcd-cut-legacy',phI18nD('afloat.legacy',{n:lg.total}));
  if(lg&&lg.adopted>0)line('qcd-cut-legacy-done',phI18nD('afloat.legacy_adopted',{n:lg.adopted}));
  return box.firstChild?box:null;
}

/* ── loading the detail's data ── */
function _qcdPoOf(id){
  const rows=_qcd.pos&&Array.isArray(_qcd.pos.rows)?_qcd.pos.rows:null;
  if(!rows)return null;
  return rows.filter(function(p){return p&&(p.fbKey===id||p.id===id);})[0]||null;
}
function _qcdBundlesState(id){
  if(typeof _phqcBundles==='undefined'||typeof phqcLoadBundles!=='function')return{state:'error',rows:null,err:{message:'the bundle reader did not load'}};
  return _phqcBundles[id]||null;
}
function _qcdKickDetail(id){
  _qcdKick(false);
  if(typeof phqcLoadBundles==='function'){
    const cur=_qcdBundlesState(id);
    if(!cur)phqcLoadBundles(id).then(function(){_qcdRepaintDetail();});
  }
}
function _qcdRepaintDetail(){
  if(currentPage!=='qc-dept'||!_qcd.detail||!_qcdHostEl())return;
  _qcdPaintDetail(_qcdHostEl());
}
// everything the screen shows, or {err}. pure over the loaded state.
function _qcdDetailData(id){
  const p=_qcd.pos;
  if(!p||(p.state==='error'&&!Array.isArray(p.rows)))return{err:'Could not read pos: '+((p&&p.err&&p.err.message)||'unknown')+'. This PO is not shown.'};
  if(!Array.isArray(p.rows))return{loading:true};
  const rc=_qcdStage('recon'),lt=_qcdStage('lots');
  if(rc.state==='error'||lt.state==='error')return{err:(rc.state==='error'?(rc.text||'po_qc_recon could not be read'):(lt.text||'po_qc_lots could not be read'))+'. Received figures are not shown as zero: they are unread.'};
  if(!rc.ok||!lt.ok)return{loading:true};
  const po=_qcdPoOf(id);
  if(!po)return{err:'PO '+id+' was not found among the POs read.'};
  if(po.flow!==2)return{err:'PO '+id+' is not a new-style PO; the QC Department handles new-style POs only.'};
  const recon=typeof phQcReconOf==='function'?phQcReconOf(id):null;
  const lots=typeof phQcLotsOf==='function'?phQcLotsOf(id):null;
  if(!Array.isArray(lots))return{loading:true};
  const rec=typeof phQcReconcile==='function'?phQcReconcile(po,recon,lots,{lost:vgpLost(po)}):{ok:false,why:'the QC core did not load'};
  return{po:po,recon:recon,lots:lots,rc:rec,gate:qcdGate(po),bundles:_qcdBundlesState(id)};
}

/* ── the screen ── */
function _qcdPaintDetail(host){
  while(host.firstChild)host.removeChild(host.firstChild);
  if(typeof phqcSetHost==='function')phqcSetHost(QCD_HOST);   // the shared confirm dialogs (js/qc-confirms.js) paint through this screen
  const id=_qcd.detail,a=qcdAccess();
  const back=_qcdEl('button','qcd-btn','← Back to Live POs');back.type='button';
  back.addEventListener('click',qcdBack);
  host.appendChild(back);
  const d=_qcdDetailData(id);
  if(d.err){host.appendChild(_qcdBanner('err',d.err,true));return;}
  if(d.loading){host.appendChild(_qcdEl('div','qcd-note','Reading '+id+', its QC lots and bundles…'));return;}
  const po=d.po,rc=d.rc,canRecv=!!(a&&a.receive);
  const wrap=_qcdEl('div','qcd-rcv');wrap.setAttribute('data-qcd-detail',id);
  const left=_qcdEl('div','qcd-rcv-l'),right=_qcdEl('div','qcd-rcv-r');
  // header card: printed cut data, start receiving
  const head=_qcdEl('div','qcd-card qcd-detail');
  const top=_qcdEl('div','qcd-d-top');
  const tl=_qcdEl('div');
  tl.appendChild(_qcdEl('div','qcd-d-title',id+' · '+(po.name||po.code||'')));
  tl.appendChild(_qcdEl('div','qcd-d-sub','Printed cut data (read only, from the PO)'));
  top.appendChild(tl);
  const started=typeof po.qcStartedAt==='number';
  const closed=rc.ok&&rc.phase==='closed';
  const chip=_qcdEl('span','qcd-chip '+(closed?'qcd-t-ok':started?'qcd-t-recv':'qcd-t-wait'));
  chip.appendChild(_qcdEl('span','qcd-g',closed?'✓':started?'●':'○'));
  chip.appendChild(document.createTextNode(' '+(closed?'Closed':started?'In QC since '+_qcdStamp(po.qcStartedAt):'Not started')));
  top.appendChild(chip);
  head.appendChild(top);
  const facts=_qcdEl('div','qcd-facts');
  const cutMap=po.cutQty&&typeof po.cutQty==='object'?po.cutQty:{};
  const ks=_qcdSizeOrder(Object.keys(cutMap).filter(function(k){return _qcdNum(cutMap[k])>0;}));
  const cutTotal=ks.reduce(function(s,k){return s+_qcdNum(cutMap[k]);},0);
  const fact=function(l,v){const f=_qcdEl('div','qcd-fact');f.appendChild(_qcdEl('span','qcd-lab',l));f.appendChild(_qcdEl('b','',v));facts.appendChild(f);};
  fact('Cut by size',ks.length?ks.map(function(k){return k+' '+_qcdNum(cutMap[k]);}).join(' · ')+' = '+cutTotal:'not recorded');
  fact('Cutting master / date',[po.cutMaster||(po.cutEntry&&po.cutEntry.master)||'',_qcdDay(po.cutDate)].filter(Boolean).join(' · ')||'not recorded');
  fact('Gate pass',(po.cutEntry&&po.cutEntry.passId)||'not recorded');
  const out=vgpOutside(po,typeof allPasses!=='undefined'&&Array.isArray(allPasses)?allPasses:[]);
  const sent=po.stitch?stcSentWords(po):'';if(sent)fact('Stitching',sent);
  if(out.open.length)fact('At a vendor',vgpOutText(out));
  const few=typeof qcsFewer==='function'&&_qcdIsManager()?qcsFewer(po,typeof allPasses!=='undefined'&&Array.isArray(allPasses)?allPasses:[]):null;
  if(few)fact('⚠ Fewer passed than on Shopify',few.passed+' of '+few.ordered+', '+few.fewer+' too few');
  if(out.lostLate)fact('Lost after QC counted',typeof qcsLost==='function'?qcsLostText(qcsLost(po,allPasses)).join('; '):out.lostLate+(out.lostLate===1?' piece':' pieces'));
  head.appendChild(facts);
  const bar=_qcdEl('div','qcd-d-actions');
  if(canRecv&&!closed){
    if(started){const s=_qcdEl('span','qcd-stamp','Start receiving (done '+_qcdClock(po.qcStartedAt)+')');bar.appendChild(s);}
    else{
      const sb=_qcdEl('button','qcd-btn qcd-primary','Start receiving');sb.type='button';
      sb.addEventListener('click',function(){qcdStart(id,sb);});bar.appendChild(sb);
    }
    const rb=_qcdEl('button','qcd-btn'+(started?' qcd-primary':''),'Receive pieces');rb.type='button';rb.setAttribute('data-qcd-act','receive');
    rb.addEventListener('click',function(){qcdSheetOpen('');});bar.appendChild(rb);
  }else if(!canRecv)bar.appendChild(_qcdEl('span','qcd-note','○ View only: you cannot receive, void or close.'));
  if(_qcdIsOwner()&&closed){
    const ro=_qcdEl('button','qcd-btn','Reopen');ro.type='button';ro.setAttribute('data-qcd-act','reopen');
    ro.addEventListener('click',function(){qcdDlgOpen({kind:'reopen'});});bar.appendChild(ro);
  }
  if(sent&&phSeesStitch()){const st=_qcdEl('button','qcd-btn','See in Stitching');st.type='button';st.addEventListener('click',function(){phsGo(id);});bar.appendChild(st);}
  const ct=_qcdTile(id);   // read once per paint: the model row the three cut actions and their notes judge
  _qcdCutBar(bar,id,ct);
  head.appendChild(bar);
  const cn=_qcdCutNotes(id,ct);if(cn)head.appendChild(cn);
  left.appendChild(head);
  const vc=_qcdVendorCard(po);if(vc)left.appendChild(vc);
  // receive sheet (inline on a desktop, bottom sheet on a phone)
  if(_qcdUi.sheet&&canRecv&&!closed)left.appendChild(_qcdSheetEl(d));
  const card=typeof qdyBatchesEl==='function'?qdyBatchesEl(po,canRecv&&!closed?function(b){qdyCountBatch(b.id);}:null):null;if(card){card.classList.add('grvy-studio');left.appendChild(card);}   // what stitching sent (js/qc-dye.js)
  // the bundle table
  left.appendChild(_qcdBundleCard(d));
  // right: running total + receipts
  right.appendChild(_qcdTotalCard(d));
  right.appendChild(_qcdLotsCard(d));
  right.appendChild(_qcdEntriesCard(d));
  wrap.appendChild(left);wrap.appendChild(right);
  host.appendChild(wrap);
  if(_qcdUi.dlg)host.appendChild(_qcdDlgEl(d));
  if(_qcdCutDlgOpen()&&ct)host.appendChild(_phqcDlgNode(ct,{}));   // a cut action's confirm (js/qc-confirms.js)
  if(typeof _phqcFocusPending==='function')_phqcFocusPending();
}
/* The outside work of the PO in the order it travels: every gate pass with its state, and the button for the pass that is due. */
function _qcdVendorCard(po){
  const u=_qcdUser(),jobs=vgpJobs(po);if(!jobs.length)return null;
  const known=typeof _gppPassState==='function'&&_gppPassState().ok,l=povPapers(po,allPasses,jobs.map(function(j){return j.kind;}).filter(function(k){return vgpSeesMake(po,k);})).slice(1);
  const card=_qcdEl('div','qcd-card qcd-vendors');card.appendChild(_qcdEl('div','qcd-lab qcd-lh','Work outside, in order'));
  if(!known){card.appendChild(_qcdEl('div','qcd-note',_gppPassState().why));return card;}
  l.forEach(function(x){
    const r=_qcdEl('div','qcd-vrow'),t=_qcdEl('div'),p=x.pass;
    t.appendChild(_qcdEl('b','',x.job.label+', '+(p?p.dest:x.job.vendor)));
    t.appendChild(_qcdEl('span','qcd-note',p?[p.id,p.totalUnits+' pcs',gpnStatus(p).label].join(' · '):x.before?vgpBeforeText(x.before):po.currentStage==='completed'?'Not done':x.due?(x.job.kind==='dye'?'QC received '+x.due.max+' pieces':x.due.max+' pieces can go'):x.after?'After '+x.after.label.toLowerCase()+' is back':x.job.kind==='dye'?'After QC received the pieces':'Not made yet'));
    r.appendChild(t);
    if(x.due&&x.mine&&(p===undefined)){const b=_qcdEl('button','qcd-btn qcd-primary','Make gate pass for '+x.job.vendor);b.type='button';b.setAttribute('data-qcd-act','pass-'+x.job.kind);
      b.addEventListener('click',function(){window.vgpOpenMake(po.id||po.fbKey,{onDone:function(){_qcdRepaintDetail();}});});r.appendChild(b);}
    else if(x.job.kind==='dye'&&typeof qdyShow==='function'){const b=_qcdEl('button','qcd-btn','Open in Garment dye');b.type='button';b.setAttribute('data-qcd-act','to-dye');b.addEventListener('click',function(){qdyShow(po.id||po.fbKey);});r.appendChild(b);}   // the lot is counted, marked complete and sent there
    card.appendChild(r);
  });
  return u?card:null;
}
function _qcdBundleCard(d){
  const card=_qcdEl('div','qcd-card qcd-btable');
  const b=d.bundles,closed=d.rc.ok&&d.rc.phase==='closed',canRecv=!!(qcdAccess()||{}).receive;
  if(!b||b.state==='loading'){card.appendChild(_qcdEl('div','qcd-note','Reading the bundles of this PO…'));return card;}
  if(b.state==='error'){card.appendChild(_qcdBanner('err','Could not read the bundles of '+_qcd.detail+' (bundles): '+((b.err&&(b.err.message||b.err.code))||'unknown')+'. Receipts can still be entered by size.',true));return card;}
  const t=qcdBundleTable(b.rows,d.lots);
  if(!t.rows.length){card.appendChild(_qcdEl('div','qcd-note','No bundles are on file for this PO. '+(_qcdV1()?'Write the number that is on the bundle.':'Receive by size.')));}
  else{
    const tb=_qcdEl('table','qcd-tbl qcd-btbl');
    const hd=_qcdEl('tr');['Bundle','Size','Expected','Received','Status',''].forEach(function(h){hd.appendChild(_qcdEl('th','',h));});
    const th=_qcdEl('thead');th.appendChild(hd);tb.appendChild(th);
    const tbody=_qcdEl('tbody');
    t.rows.forEach(function(r){
      const tr=_qcdEl('tr');tr.setAttribute('data-bundle',r.id);
      const cell=function(cls,txt,l){const c=_qcdEl('td',cls,txt);if(l)c.setAttribute('data-l',l);return c;};   // data-l: the phone layout prints it as a small label
      tr.appendChild(cell('qcd-bid','#'+r.id));tr.appendChild(cell('qcd-bsz',r.size));
      tr.appendChild(cell('qcd-bnum',r.exp,'Expected'));tr.appendChild(cell('qcd-bnum',r.bySize&&!r.recv?'by size':r.recv,'Received'));
      const st=_qcdEl('td','qcd-bst');const c=_qcdEl('span','qcd-chip qcd-t-'+r.status.tone);c.appendChild(_qcdEl('span','qcd-g',r.status.glyph));c.appendChild(document.createTextNode(' '+r.status.text));st.appendChild(c);tr.appendChild(st);
      const ac=_qcdEl('td','qcd-tdact');
      if(canRecv&&!closed&&!r.status.done){const rb=_qcdEl('button','qcd-btn qcd-sm','Receive');rb.type='button';rb.addEventListener('click',function(){qcdSheetOpen(r.id);});ac.appendChild(rb);}
      tr.appendChild(ac);tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    const sc=_qcdEl('div','qcd-tscroll');sc.appendChild(tb);card.appendChild(sc);
  }
  if(t.loose>0)card.appendChild(_qcdEl('div','qcd-note',t.loose+' pcs in '+t.looseLots+' receipt'+(t.looseLots===1?'':'s')+' were entered by size, without a bundle number.'));
  if(t.unknown.length&&!t.rows.length&&_qcdV1())card.appendChild(_qcdEl('div','qcd-note','Counted so far: '+t.unknown.map(function(x){return'#'+x;}).join(', ')+'.'));
  else if(t.unknown.length)card.appendChild(_qcdEl('div','qcd-note','Receipts name bundle'+(t.unknown.length===1?'':'s')+' not on this PO: '+t.unknown.map(function(x){return'#'+x;}).join(', ')+'.'));
  return card;
}
// What QC expects: the PO total, or the cut less the pieces lost at a vendor (js/vendor-pass.js).
function _qcdTotalRows(rc,m){
  const lost=rc.verdict&&rc.verdict.total.lost||0;
  return lost?[['Cut',rc.verdict.total.cut+' pcs'],['Lost at a vendor',lost+(lost===1?' pc':' pcs')],['Expected',m.total+' pcs']]:[['PO total',m.total+' pcs']];
}
function _qcdTotalCard(d){
  const card=_qcdEl('div','qcd-card qcd-tot');
  const rc=d.rc,a=qcdAccess(),u=_qcdUser();
  card.appendChild(_qcdEl('div','qcd-lab','Running total'));
  if(!rc.ok){card.appendChild(_qcdBanner('err','The reconciliation cannot be judged: '+(rc.why||'unknown'),false));return card;}
  const m=qcdCloseMath(rc);
  card.appendChild(_qcdEl('div','qcd-big',m.recv+' of '+m.total+' received'));
  const bar=_qcdEl('div','qcd-bar');const fill=_qcdEl('i');fill.style.width=Math.min(100,m.total>0?Math.floor(m.recv*100/m.total):0)+'%';bar.appendChild(fill);card.appendChild(bar);
  const box=_qcdEl('div','qcd-mathbox');
  const row=function(l,v){const r=_qcdEl('div','qcd-mrow');r.appendChild(_qcdEl('span','',l));r.appendChild(_qcdEl('b','',v));box.appendChild(r);};
  _qcdTotalRows(rc,m).forEach(function(r){row(r[0],r[1]);});
  if(!m.zero){
    row(m.tol.exact?'Tolerance (under 40 units: exact match)':'Tolerance ('+m.pct+'%)',m.tol.exact?'none':m.allow+(m.allow===1?' pc':' pcs'));
    row('Ready from',m.readyFrom+' pcs');
  }
  card.appendChild(box);
  const chips=_qcdEl('div','qcd-chips');
  const ch=function(tone,glyph,text){const c=_qcdEl('span','qcd-chip qcd-t-'+tone);c.appendChild(_qcdEl('span','qcd-g',glyph));c.appendChild(document.createTextNode(' '+text));chips.appendChild(c);};
  const v1=_qcdCloseV1(rc,u),on=_qcdV1(),can=d.gate&&(d.gate.away||d.gate.why)||on?'':': can close as Ready';   // the count is right, but pieces are out or an outside job is not done
  if(rc.phase==='closed')ch('ok','✓','Closed');
  else if(rc.phase==='awaiting_qc')ch('wait','○','Nothing received yet');
  else if(rc.lossClose)ch('ok','✓',m.recv===m.total?'Everything that came back is in':'Within tolerance of what came back');
  else if(v1&&m.over+m.missing>0)ch(m.over?'warn':'short',m.over?'▲':'✕',(m.over?'Over by '+m.over:'Short by '+m.missing)+(m.over+m.missing===1?' piece':' pieces')+': a manager closes it with a reason');
  else if(on&&rc.phase==='ready'&&m.state!=='exact')ch('warn','▲',_qcdDiffText(m.recv,m.total));   // an older count, inside its 2 %
  else if(rc.phase==='ready')ch(m.state==='over'?'warn':'ok',m.state==='over'?'▲':'✓',m.state==='exact'?'Exact match'+can:m.state==='over'?'Over by '+m.over+' pcs (inside the tolerance)'+can:'Within tolerance'+can);
  else if(m.over>0)ch('warn','▲','Over by '+m.over+' pcs, beyond the tolerance'+(m.tol.exact?' (exact match needed)':' (limit '+m.allow+')')+': an owner or Mustafa closes it with a reason');
  else ch('short','✕',m.tol.exact?'Exact match needed: '+m.missing+(m.missing===1?' piece':' pieces')+' missing':'Below tolerance: short by '+m.missing+' (limit '+m.allow+')');
  const v=rc.verdict;
  (v.order||[]).forEach(function(k){const s=v.sizes[k];if(s&&s.diff!==0&&m.totalBasis&&rc.phase!=='awaiting_qc')ch('warn','▲','Size '+k+': '+(s.diff>0?'over by '+s.diff+' pcs, ':'')+s.recv+' of '+s.cut+' (flagged, does not block)');});
  card.appendChild(chips);
  const plan=qcdClosePlan(rc,u,d.gate);
  if(plan.kind!=='none'||(a&&a.receive&&rc.phase!=='closed')){
    const b=_qcdEl('button','qcd-btn qcd-primary qcd-closebtn',plan.v1?'Ask to close':on&&!plan.drop?'Close PO':plan.drop?'Close without '+plan.drop:plan.kind==='ready'?'Close PO as Ready':plan.kind==='short'?(rc.verdict.total.diff>0?'Close PO over':'Close PO short'):plan.kind==='blocked'?'Close PO':'Close PO');
    b.type='button';b.setAttribute('data-qcd-act','close');
    const mk=rc.phase!=='awaiting_qc'?_qcdMakeBtn(d.po,d.gate.due):null;if(mk)card.appendChild(mk);   // the next step, above the close button
    if(plan.kind==='none'){b.disabled=true;b.title=plan.why;card.appendChild(b);card.appendChild(_qcdEl('div','qcd-note',plan.why));}
    else{
      if(plan.drop)card.appendChild(_qcdEl('div','qcd-note',d.gate.why));
      b.addEventListener('click',function(){qcdDlgOpen({kind:'close'});});card.appendChild(b);
      if(plan.drop)b.classList.remove('qcd-primary');
      if(plan.kind==='blocked'){const n=_qcdAskedEl(d.po);if(n)card.appendChild(n);}
    }
  }
  const dropped=rc.phase==='closed'&&d.recon&&d.recon.closeVerdict&&d.recon.closeVerdict.dropped;
  if(Array.isArray(dropped)&&dropped.length)card.appendChild(_qcdEl('div','qcd-note','Closed without '+vgpNames(dropped)+': '+(d.recon.closeVerdict.dropReason||'')+' ('+(d.recon.closedByName||d.recon.closedBy)+'). To do it after all, Afnan or Ammar reopens the PO.'));
  return card;
}
// The button for the gate pass that is due (j: a job of vgpJobs), for a person who may make it; else null.
function _qcdMakeBtn(po,j){
  if(!j||!vgpSeesMake(po,j.kind))return null;
  const b=_qcdEl('button','qcd-btn qcd-primary qcd-makepass','Make gate pass for '+j.vendor);b.type='button';b.setAttribute('data-qcd-act','makepass');
  b.addEventListener('click',function(){_qcdUi.dlg=null;window.vgpOpenMake(po.id||po.fbKey,{onDone:function(){_qcdRepaintDetail();}});});return b;
}
function _qcdCanVoid(l,now){
  const a=qcdAccess();
  if(!a||!a.receive||l.status!=='live')return false;
  if(_qcdIsManager())return true;
  const win=typeof PHQC_VOID_WINDOW_MS==='number'?PHQC_VOID_WINDOW_MS:86400000;
  return l.by===_qcdUser()&&now-(typeof l.at==='number'?l.at:0)<=win;
}
function _qcdLotsCard(d){
  const card=_qcdEl('div','qcd-card qcd-lots');
  card.appendChild(_qcdEl('div','qcd-lab qcd-lh','Receipts (lots)'));
  const closed=d.rc.ok&&d.rc.phase==='closed';
  if(!d.lots.length){card.appendChild(_qcdEl('div','qcd-note','Nothing has been received yet.'));return card;}
  const tb=_qcdEl('table','qcd-tbl');
  const hd=_qcdEl('tr');['Time','Bundle','Pcs','By',''].forEach(function(h){hd.appendChild(_qcdEl('th','',h));});
  const th=_qcdEl('thead');th.appendChild(hd);tb.appendChild(th);
  const tbody=_qcdEl('tbody');const now=Date.now();
  d.lots.slice().sort(function(a,b){return(a.at||0)-(b.at||0);}).forEach(function(l){
    const tr=_qcdEl('tr','qcd-lot'+(l.status==='void'?' qcd-void':''));tr.setAttribute('data-lot',l.id||l.fbKey||'');
    tr.appendChild(_qcdEl('td','',_qcdClock(l.at)));
    const bl=Array.isArray(l.bundles)&&l.bundles.length?l.bundles.map(function(b){return'#'+b.id;}).join(', '):Object.keys(l.sizes||{}).map(function(k){return k+' '+l.sizes[k];}).join(' · ');
    tr.appendChild(_qcdEl('td','',bl||'—'));tr.appendChild(_qcdEl('td','',_qcdNum(l.total)));
    tr.appendChild(_qcdEl('td','',l.byName||l.by||''));
    const ac=_qcdEl('td','qcd-tdact');
    if(l.status==='void'){const v=_qcdEl('span','qcd-note','Void: '+(l.voidReason||''));ac.appendChild(v);}
    else if(!closed&&_qcdCanVoid(l,now)){const vb=_qcdEl('button','qcd-btn qcd-sm qcd-danger','Void');vb.type='button';vb.addEventListener('click',function(){qcdDlgOpen({kind:'void',lotId:l.id||l.fbKey});});ac.appendChild(vb);}
    tr.appendChild(ac);tbody.appendChild(tr);
  });
  tb.appendChild(tbody);
  const sc=_qcdEl('div','qcd-tscroll');sc.appendChild(tb);card.appendChild(sc);
  card.appendChild(_qcdEl('div','qcd-note','A void keeps the lot on file struck through, with who and why.'));
  return card;
}

/* ── QC M3: the entry log of the PO (po_qc_entries: who did what and when; a "verified stamp" = bound by / uid / time, not a second person) ── */
function _qcdEntryWhat(e){
  if(e.type==='receive'){
    const sz=Object.keys(e.sizes||{}).map(function(k){return k+' '+e.sizes[k];}).join(' · ');
    return'Received '+_qcdNum(e.total)+' pcs'+(sz?' ('+sz+')':'');
  }
  const bk=Object.keys(e.buckets||{}).map(function(k){return k+' '+e.buckets[k];}).join(', ');
  return'Sorted '+_qcdNum(e.total)+' pcs of '+(e.size||'?')+(bk?' ('+bk+')':'');
}
function _qcdCanVoidEntry(e,closed,now){
  const a=qcdAccess();
  if(!a||!a.receive||e.status!=='live')return false;
  if(e.type==='receive'&&closed)return false;   // the lot behind it is void-able only on an open reconciliation
  if(_qcdIsManager())return true;
  const win=typeof QCW_VOID_WINDOW_MS==='number'?QCW_VOID_WINDOW_MS:86400000;
  return e.by===_qcdUser()&&now-(typeof e.at==='number'?e.at:0)<=win;
}
function _qcdEntriesCard(d){
  const card=_qcdEl('div','qcd-card qcd-entries');card.setAttribute('data-qcd-entries',d.po.fbKey||d.po.id||'');
  card.appendChild(_qcdEl('div','qcd-lab qcd-lh','Entry log (who did what)'));
  const rows=typeof qclEntriesOf==='function'?qclEntriesOf(d.po.fbKey||d.po.id):null;
  if(typeof qclEntriesOf!=='function'||!_qcdEntriesListening()){card.appendChild(_qcdEl('div','qcd-note','The entry log needs live updates, which this device does not have right now.'));return card;}
  if(!rows){card.appendChild(_qcdEl('div','qcd-note','Reading the entry log…'));return card;}
  if(!rows.length){card.appendChild(_qcdEl('div','qcd-note','No entries yet. Only receipts and dispositions saved after the entry log started appear here.'));return card;}
  const closed=d.rc.ok&&d.rc.phase==='closed',now=Date.now();
  const ul=_qcdEl('div','qcd-elist');
  rows.slice().sort(function(a,b){return(a.at||0)-(b.at||0);}).forEach(function(e){
    const row=_qcdEl('div','qcd-erow'+(e.status==='void'?' qcd-void':''));row.setAttribute('data-entry',e.id||'');
    row.appendChild(_qcdEl('span','qcd-etime',_qcdClock(e.at)));
    row.appendChild(_qcdEl('span','qcd-ewho',e.byName||e.by||''));
    row.appendChild(_qcdEl('span','qcd-ewhat',_qcdEntryWhat(e)));
    if(e.status==='void'){
      row.appendChild(_qcdEl('span','qcd-note','Void by '+(e.voidedBy||'?')+' at '+_qcdClock(e.voidedAt)+': '+(e.voidReason||'')));
    }else if(_qcdCanVoidEntry(e,closed,now)){
      const vb=_qcdEl('button','qcd-btn qcd-sm qcd-danger','Void');vb.type='button';
      vb.addEventListener('click',function(){qcdDlgOpen({kind:'voidEntry',entryId:e.id});});row.appendChild(vb);
    }
    ul.appendChild(row);
  });
  card.appendChild(ul);
  card.appendChild(_qcdEl('div','qcd-note','A void keeps the entry on file, struck through, with who and why. Stamp = the signed-in person, their user id and the time; it is not a second person\'s sign-off.'));
  return card;
}
function _qcdEntriesListening(){return typeof qclListenerCount==='function'&&qclListenerCount()>0;}

/* ── the Receive sheet ── */
function qcdSheetOpen(bundleId){
  if(!qcdCan('receive'))return false;
  const d=_qcdDetailData(_qcd.detail);
  if(!d||!d.po)return false;
  const b=d.bundles&&d.bundles.state==='ok'?qcdBundleTable(d.bundles.rows,d.lots).rows:[];
  const row=bundleId?b.filter(function(r){return r.id===String(bundleId);})[0]:null;
  _qcdUi.dlg=null;_phqcDlg=null;
  _qcdUi.sheet={bundle:row?row.id:'',size:row?row.size:'',pcs:row&&row.exp-row.recv>0?String(row.exp-row.recv):'',note:'',msg:''};
  _qcdRepaintDetail();
  return true;
}
function qcdSheetClose(){_qcdUi.sheet=null;_qcdRepaintDetail();}
function _qcdSheetEl(d){
  const S=_qcdUi.sheet;if(S.batch)return qdySheetEl(d);
  const back=_qcdEl('div','qcd-sheetwrap');
  const sh=_qcdEl('div','qcd-sheet');sh.setAttribute('role','dialog');sh.setAttribute('aria-label','Receive pieces');sh.id='qcd-sheet';
  sh.appendChild(_qcdEl('div','qcd-sh-title','Receive pieces'));
  const bt=d.bundles&&d.bundles.state==='ok'?qcdBundleTable(d.bundles.rows,d.lots).rows:[];
  const f1=_qcdEl('label','qcd-fld');f1.appendChild(_qcdEl('span','qcd-lab','Bundle'));
  const sel=_qcdEl('select','qcd-in');sel.id='qcd-rs-bundle';
  const o0=_qcdEl('option','',bt.length?'No bundle number (by size)':'By size');o0.value='';sel.appendChild(o0);
  bt.forEach(function(r){const o=_qcdEl('option','','#'+r.id+' · '+r.size+' · expected '+r.exp+(r.recv?' (received '+r.recv+')':''));o.value=r.id;if(r.id===S.bundle)o.selected=true;sel.appendChild(o);});
  f1.appendChild(sel);sh.appendChild(f1);
  const fs=_qcdEl('label','qcd-fld');fs.id='qcd-rs-sizefld';fs.appendChild(_qcdEl('span','qcd-lab','Size'));
  const ssel=_qcdEl('select','qcd-in');ssel.id='qcd-rs-size';
  const cm=d.po.cutQty&&typeof d.po.cutQty==='object'?d.po.cutQty:{};
  _qcdSizeOrder(Object.keys(cm).filter(function(k){return _qcdNum(cm[k])>0;})).forEach(function(k){const o=_qcdEl('option','',k);o.value=k;if(k===S.size)o.selected=true;ssel.appendChild(o);});
  fs.appendChild(ssel);sh.appendChild(fs);
  const fb=_qcdEl('label','qcd-fld'),bno=_qcdEl('input','qcd-in');fb.appendChild(_qcdEl('span','qcd-lab','Bundle number'));bno.id='qcd-rs-bno';bno.type='text';bno.value=S.bno||'';bno.setAttribute('autocomplete','off');fb.appendChild(bno);
  const byNo=_qcdV1()&&!!d.po&&d.po.flow===2;if(byNo)sh.appendChild(fb);
  const f2=_qcdEl('label','qcd-fld');f2.appendChild(_qcdEl('span','qcd-lab','Pieces received'));
  const pcs=_qcdEl('input','qcd-in');pcs.id='qcd-rs-pcs';pcs.type='text';pcs.inputMode='numeric';pcs.value=S.pcs;pcs.setAttribute('autocomplete','off');f2.appendChild(pcs);sh.appendChild(f2);
  const f3=_qcdEl('label','qcd-fld');f3.appendChild(_qcdEl('span','qcd-lab','Note (optional)'));
  const note=_qcdEl('input','qcd-in');note.id='qcd-rs-note';note.type='text';note.value=S.note;note.placeholder='e.g. 1 piece with open seam';f3.appendChild(note);sh.appendChild(f3);
  const sync=function(){
    S.bundle=sel.value;S.size=ssel.value;S.pcs=pcs.value;S.note=note.value;S.bno=bno.value;fb.style.display=S.bundle?'none':'';
    const r=bt.filter(function(x){return x.id===S.bundle;})[0];
    fs.style.display=S.bundle?'none':'';
    if(r&&ssel.value!==r.size){ssel.value=r.size;S.size=r.size;}
    paintWarn();
  };
  sel.addEventListener('change',function(){
    sync();
    const r=bt.filter(function(x){return x.id===S.bundle;})[0];
    if(r&&!pcs.value&&r.exp-r.recv>0){pcs.value=String(r.exp-r.recv);S.pcs=pcs.value;}
  });
  [ssel,pcs,note,bno].forEach(function(e){e.addEventListener('input',sync);e.addEventListener('change',sync);});
  fs.style.display=S.bundle?'none':'';
  const warn=_qcdEl('div','qcd-overwarn');warn.id='qcd-rs-warn';warn.setAttribute('aria-live','polite');
  const paintWarn=function(){
    while(warn.firstChild)warn.removeChild(warn.firstChild);
    qcdOverWarn(d.rc,bt,{bundle:S.bundle,size:S.bundle?'':S.size,pcs:S.pcs}).forEach(function(w){
      const c=_qcdEl('span','qcd-chip qcd-t-warn');c.appendChild(_qcdEl('span','qcd-g','▲'));c.appendChild(document.createTextNode(' '+w));warn.appendChild(c);
    });
    if(warn.firstChild)warn.appendChild(_qcdEl('div','qcd-note','This is a warning: the receipt can still be saved.'));
  };
  sh.appendChild(warn);
  const msg=_qcdEl('div','qcd-msg'+(S.msg?' qcd-msg-err':''),S.msg||'');msg.id='qcd-rs-msg';msg.setAttribute('role','alert');sh.appendChild(msg);
  const act=_qcdEl('div','qcd-sh-act');
  const cn=_qcdEl('button','qcd-btn','Cancel');cn.type='button';cn.addEventListener('click',qcdSheetClose);
  const sv=_qcdEl('button','qcd-btn qcd-primary','Save receipt');sv.type='button';sv.id='qcd-rs-save';sv.disabled=!!_qcd.busy['lot:'+_qcd.detail];
  sv.addEventListener('click',function(){sync();qcdReceiveSave(sv);});
  act.appendChild(cn);act.appendChild(sv);sh.appendChild(act);
  paintWarn();
  back.appendChild(sh);
  return back;
}
// Save the receipt through phQcAddLot. A second press while one runs does nothing.
async function qcdReceiveSave(btn){
  const id=_qcd.detail;
  if(!qcdCan('receive'))return{ok:false,code:'forbidden'};
  const S=_qcdUi.sheet;if(!S)return{ok:false,code:'closed'};
  const key='lot:'+id;
  if(_qcd.busy[key])return{ok:false,code:'busy'};
  const setMsg=function(t){S.msg=t;const m=document.getElementById('qcd-rs-msg');if(m){m.textContent=t;m.className='qcd-msg qcd-msg-err';}};
  const n=Number(String(S.pcs).trim());
  if(!/^\d+$/.test(String(S.pcs).trim())||!(n>=1)||n>100000){setMsg('Enter the pieces received as a whole number of at least 1.');return{ok:false,code:'invalid'};}
  if(typeof phQcAddLot!=='function'){setMsg('The receiving writer did not load.');return{ok:false,code:'missing'};}
  const d=_qcdDetailData(id);
  if(!d||!d.po){setMsg('This PO is not loaded.');return{ok:false,code:'unread'};}
  let size=S.size,bundles;
  if(S.bundle){
    const rows=d.bundles&&d.bundles.state==='ok'?qcdBundleTable(d.bundles.rows,d.lots).rows:[];
    const r=rows.filter(function(x){return x.id===S.bundle;})[0];
    if(!r){setMsg('Bundle #'+S.bundle+' is not on this PO.');return{ok:false,code:'invalid'};}
    size=r.size;bundles=[{id:r.id,size:r.size,qty:n}];
  }else if(_qcdV1()&&String(S.bno||'').trim())bundles=[{id:String(S.bno).trim().slice(0,40),size:size,qty:n}];   // QC flow v1: a count names its bundle, and a new-style PO has no list to choose from
  if(!size){setMsg('Choose a size.');return{ok:false,code:'invalid'};}
  const sizes={};sizes[size]=n;
  const input={sizes:sizes};
  if(bundles)input.bundles=bundles;
  if(String(S.note||'').trim())input.note=String(S.note).trim().slice(0,200);
  _qcd.busy[key]=true;if(btn){btn.disabled=true;btn.textContent='Saving…';}
  let res;
  // QC M0: the lot id is fixed ONCE per open sheet (now + rand), so a double press or a retry after a dropped answer finds the same lot
  // ("already saved") instead of counting the pieces twice; the writer itself merges with a lot someone else saved meanwhile.
  const pin=_qcdV1()?await qcsPin():undefined;if(pin===null){delete _qcd.busy[key];if(btn){btn.disabled=false;btn.textContent='Save receipt';}setMsg('Not saved: '+_QCS_NOPIN);return{ok:false,code:'pin'};}
  if(!S.opNow){S.opNow=Date.now();S.opRand=Math.random().toString(36).slice(2,6).padEnd(4,'0');}
  try{res=await phQcAddLot(id,input,{expectedRev:d.recon&&typeof d.recon.rev==='number'?d.recon.rev:0,now:S.opNow,rand:S.opRand,pin:pin});}catch(e){res={ok:false,error:String(e&&e.message||e)};}
  delete _qcd.busy[key];
  if(res&&res.ok){
    _qcdUi.sheet=null;
    if(typeof showToast==='function')showToast(res.already?'Already saved: those '+n+' pcs were counted on '+id+' a moment ago. Nothing was added twice.':'Received '+n+' pcs on '+id+'.');
    await _qcdAfterSave();
    _qcdRepaintDetail();
  }else{
    if(btn){btn.disabled=false;btn.textContent='Save receipt';}
    setMsg('Not saved: '+((res&&res.error)||'unknown reason')+' Nothing was saved.');
    if(res&&res.code==='stale')_qcdReloadQc();
    if(res&&res.code==='pin'){qcsPinForget();S.opNow=0;}   // the writer looks for this receipt first, so it is certain that nothing was saved
  }
  return res;
}

/* ── the three dialogs: close (ready / short / blocked), void, reopen ── */
function qcdDlgOpen(x){
  if(!qcdCan('receive')&&x.kind!=='reopen')return false;
  _qcdUi.sheet=null;_phqcDlg=null;
  _qcdUi.dlg=Object.assign({reason:'',cause:'',msg:''},x);
  _qcdRepaintDetail();
  return true;
}
function qcdDlgClose(){_qcdUi.dlg=null;_qcdRepaintDetail();}
function _qcdDlgEl(d){
  const D=_qcdUi.dlg,u=_qcdUser();
  const back=_qcdEl('div','qcd-dlg-back');
  const dl=_qcdEl('div','qcd-dlg');dl.setAttribute('role','dialog');dl.setAttribute('aria-modal','true');dl.id='qcd-dlg';
  back.addEventListener('click',function(e){if(e.target===back)qcdDlgClose();});
  const id=_qcd.detail;
  const msg=_qcdEl('div','qcd-msg'+(D.msg?' qcd-msg-err':''),D.msg||'');msg.id='qcd-dlg-msg';msg.setAttribute('role','alert');
  const field=function(label,ph,key,tall){
    const f=_qcdEl('label','qcd-fld');f.appendChild(_qcdEl('span','qcd-lab',label));
    const t=_qcdEl(tall?'textarea':'input','qcd-in');if(!tall)t.type='text';t.placeholder=ph;t.value=D[key]||'';t.id='qcd-dlg-'+key;
    t.addEventListener('input',function(){D[key]=t.value;});f.appendChild(t);return f;
  };
  const acts=_qcdEl('div','qcd-sh-act');
  const cancel=function(label){const b=_qcdEl('button','qcd-btn',label||'Cancel');b.type='button';b.addEventListener('click',qcdDlgClose);return b;};
  const go=function(label,fn,disabled){const b=_qcdEl('button','qcd-btn qcd-primary',label);b.type='button';b.id='qcd-dlg-go';if(disabled||_qcd.busy['dlg:'+id])b.disabled=true;b.addEventListener('click',function(){fn(b);});return b;};
  const math=function(rows){const box=_qcdEl('div','qcd-mathbox');rows.forEach(function(r){const x=_qcdEl('div','qcd-mrow');x.appendChild(_qcdEl('span','',r[0]));x.appendChild(_qcdEl('b','',r[1]));box.appendChild(x);});return box;};
  const chip=function(tone,glyph,text){const c=_qcdEl('span','qcd-chip qcd-t-'+tone);c.appendChild(_qcdEl('span','qcd-g',glyph));c.appendChild(document.createTextNode(' '+text));return c;};
  const name=d.po.name||d.po.code||'';
  if(D.kind==='close'){
    const m=qcdCloseMath(d.rc),plan=qcdClosePlan(d.rc,u,d.gate),gate=d.gate||{};
    const rule=function(){return m.zero?['Rule','every piece counts']:m.tol.exact?['Rule','under 40 units: exact match']:['Tolerance ('+m.pct+'%)',m.allow+(m.allow===1?' pc':' pcs')];};
    // an outside job that is not done, and the reason a manager gives for dropping it
    const gateLines=function(){
      if(!plan.drop)return;
      dl.appendChild(_qcdEl('p','qcd-note',gate.why+(gate.undone[0].kind==='after'?' Close it now only if this count will not be made.':' Close it now only if this work is not needed, or was done without a gate pass.')));
      if(plan.kind==='ready')dl.appendChild(field('Why is '+plan.drop+' not needed? (required)','For example: the customer took it plain','reason',true));
      const mk=_qcdMakeBtn(d.po,gate.due);if(mk)acts.appendChild(mk);
    };
    if(plan.kind==='lost'&&!D.reason)D.reason=gate.lost||'';
    if(!m||plan.kind==='none'){dl.appendChild(_qcdEl('div','qcd-sh-title','Close '+id));dl.appendChild(_qcdEl('p','qcd-note',plan.why||'This PO cannot be closed now.'));acts.appendChild(cancel('Back'));{const mk=_qcdMakeBtn(d.po,gate.due);if(mk)acts.appendChild(mk);}dl.appendChild(acts);back.appendChild(dl);return back;}
    if(plan.kind==='ready'){
      dl.appendChild(_qcdEl('div','qcd-sh-title','Close '+id+(plan.drop?' without '+plan.drop:_qcdV1()?'':' as Ready')));dl.appendChild(_qcdEl('div','qcd-d-sub',name));
      const rows=_qcdTotalRows(d.rc,m);
      if(m.zero)rows.push(rule());
      else if(m.tol.exact)rows.push(['Rule','under 40 units: exact match'],['Tolerance','0 pcs']);
      else rows.push([m.pct+'% of '+m.total,String(Math.round(m.total*m.pct)/100)],['Allowed difference',m.allow+(m.allow===1?' pc':' pcs')]);
      rows.push(['Received',m.recv+' pcs'],[m.over>0?'Over':'Missing',(m.over>0?m.over:m.missing)+(Math.max(m.over,m.missing)===1?' pc':' pcs')]);
      dl.appendChild(math(rows));
      dl.appendChild(chip(m.over>0||_qcdV1()&&m.missing>0?'warn':'ok',m.over>0||_qcdV1()&&m.missing>0?'▲':'✓',m.state==='exact'?'Exact match':_qcdV1()?_qcdDiffText(m.recv,m.total):m.over>0?'Over by '+m.over+' pcs, inside the tolerance':'Within tolerance'));
      const fl=(d.rc.verdict.order||[]).filter(function(k){return d.rc.verdict.sizes[k].diff!==0;});
      if(fl.length&&m.totalBasis)dl.appendChild(_qcdEl('p','qcd-note','Per-size gap on '+fl.map(function(k){return k+' ('+Math.abs(d.rc.verdict.sizes[k].diff)+(Math.abs(d.rc.verdict.sizes[k].diff)===1?' piece':' pieces')+')';}).join(', ')+' is flagged but does not block.'));
      gateLines();dl.appendChild(msg);
      acts.appendChild(cancel());acts.appendChild(go(plan.drop?'Close without '+plan.drop:_qcdV1()?'Close PO':'Close as Ready',function(b){qcdCloseSave(b);}));dl.appendChild(acts);
    }else if(plan.kind==='lost'){
      dl.appendChild(_qcdEl('div','qcd-sh-title','Close '+id));dl.appendChild(_qcdEl('div','qcd-d-sub',name));
      dl.appendChild(math(_qcdTotalRows(d.rc,m).concat([['Received',m.recv+' pcs']])));
      dl.appendChild(_qcdEl('p','qcd-note','The rest is in. The PO closes with the loss as the reason.'));
      dl.appendChild(field('Reason','','reason',true));
      gateLines();dl.appendChild(msg);
      acts.appendChild(cancel());acts.appendChild(go('Close PO',function(b){qcdCloseSave(b);}));dl.appendChild(acts);
    }else if(plan.kind==='short'){
      const over=m.over>0;
      dl.appendChild(_qcdEl('div','qcd-sh-title','Close '+id+(over?' over':' short')));dl.appendChild(_qcdEl('div','qcd-d-sub',name));
      const rows=_qcdTotalRows(d.rc,m);
      rows.push(rule());
      rows.push(['Received',m.recv+' pcs'],over?['Over by',m.over+' pcs'+(m.tol.exact||m.zero?'':' (limit '+m.allow+')')]:['Short by',m.missing+' pcs'+(m.tol.exact||m.zero?'':' (limit '+m.allow+')')]);
      dl.appendChild(math(rows));
      if(!m.zero)dl.appendChild(over?chip('warn','▲','Over by '+m.over+' pcs, beyond the tolerance'):chip('short','✕',m.tol.exact?'Exact match needed: '+m.missing+(m.missing===1?' piece':' pieces')+' missing':'Below tolerance'));
      dl.appendChild(field('Reason (required)',over?'Why were more pieces received than were cut?':'Why will the rest never arrive?','reason',true));
      const cf=_qcdEl('label','qcd-fld');cf.appendChild(_qcdEl('span','qcd-lab','Cause'));
      const cs=_qcdEl('select','qcd-in');cs.id='qcd-dlg-cause';
      const c0=_qcdEl('option','','Choose a cause…');c0.value='';cs.appendChild(c0);
      (typeof PHQC_CLOSE_CAUSES!=='undefined'?PHQC_CLOSE_CAUSES:['other']).forEach(function(c){const o=_qcdEl('option','',QCD_CLOSE_CAUSE_LABELS[c]||c);o.value=c;if(D.cause===c)o.selected=true;cs.appendChild(o);});
      cs.addEventListener('change',function(){D.cause=cs.value;});cf.appendChild(cs);dl.appendChild(cf);
      dl.appendChild(_qcdEl('p','qcd-note',_qcdV1()?'The reason and the cause stay with the PO. The other managers get a notice.':over?'Only owners (Afnan, Ammar) and Mustafa can close a PO that is over beyond the tolerance.':'Only owners (Afnan, Ammar) and Mustafa can close short.'));
      gateLines();dl.appendChild(msg);
      acts.appendChild(cancel());acts.appendChild(go(over?'Close over':'Close short',function(b){qcdCloseSave(b);}));dl.appendChild(acts);
    }else if(plan.v1){
      const sent=_qcdAskedEl(d.po);
      dl.appendChild(_qcdEl('div','qcd-sh-title','Ask to close '+id));dl.appendChild(_qcdEl('div','qcd-d-sub',name));
      dl.appendChild(math(_qcdTotalRows(d.rc,m).concat([['Received',m.recv+' pcs'],[m.over>0?'Over':'Missing',(m.over>0?m.over:m.missing)+(Math.max(m.over,m.missing)===1?' pc':' pcs')]])));
      dl.appendChild(_qcdEl('p','qcd-note','A manager looks at it and closes the PO.'+(d.gate&&d.gate.lost?' '+d.gate.lost+'.':'')));
      if(sent)dl.appendChild(sent);
      dl.appendChild(msg);acts.appendChild(cancel(sent?'Back':''));if(!sent)acts.appendChild(go('Ask to close',function(b){qcdAskSave(b);}));dl.appendChild(acts);
    }else{
      dl.appendChild(_qcdEl('div','qcd-sh-title','Close '+id));dl.appendChild(_qcdEl('div','qcd-d-sub',name+' · '+m.total+' pcs'));
      const rows=_qcdTotalRows(d.rc,m);
      rows.push(m.tol.exact?['Rule','under 40 units: exact match']:['Tolerance ('+m.pct+'%)',m.allow+(m.allow===1?' pc':' pcs')]);
      const ov=m.over>0;
      rows.push(['Tolerance',(m.tol.exact?0:m.allow)+' pcs'],['Received',m.recv+' pcs'],ov?['Over by',m.over+(m.over===1?' pc':' pcs')]:['Missing',m.missing+(m.missing===1?' pc':' pcs')]);
      dl.appendChild(math(rows));
      dl.appendChild(ov?chip('warn','▲','Over by '+m.over+' pcs, beyond the tolerance'):chip('short','✕',m.tol.exact?'Exact match needed: '+m.missing+(m.missing===1?' piece':' pieces')+' missing':'Below tolerance: short by '+m.missing));
      dl.appendChild(_qcdEl('p','qcd-note',ov?'This PO is over beyond the tolerance. An owner or Mustafa closes it with a reason.':m.tol.exact?'Receive the last piece, or an owner / Mustafa closes it short with a reason.':'Receive the rest, or an owner / Mustafa closes it short with a reason.'));
      acts.appendChild(cancel('Back'));
      const sent=_qcdAskedEl(d.po);
      if(sent)dl.appendChild(sent);
      else acts.appendChild(go('Ask Afnan, Ammar and Mustafa to close it '+(ov?'over':'short'),function(b){qcdAskSave(b);}));
      dl.appendChild(msg);dl.appendChild(acts);
    }
  }else if(D.kind==='void'){
    const lot=d.lots.filter(function(l){return(l.id||l.fbKey)===D.lotId;})[0];
    dl.appendChild(_qcdEl('div','qcd-sh-title','Void this receipt'));
    dl.appendChild(_qcdEl('div','qcd-d-sub',lot?_qcdNum(lot.total)+' pcs · '+_qcdClock(lot.at)+' · '+(lot.byName||lot.by||''):D.lotId));
    dl.appendChild(field('Reason (at least 3 characters)','Why is this receipt wrong?','reason',true));
    dl.appendChild(_qcdEl('p','qcd-note','The lot stays on file, struck through, with who and why.'));
    dl.appendChild(msg);
    acts.appendChild(cancel());acts.appendChild(go('Void receipt',function(b){qcdVoidSave(b);}));dl.appendChild(acts);
  }else if(D.kind==='voidEntry'){
    const en=(typeof qclEntriesOf==='function'?qclEntriesOf(id):null)||[],ent=en.filter(function(x){return x.id===D.entryId;})[0];
    dl.appendChild(_qcdEl('div','qcd-sh-title','Void this entry'));
    dl.appendChild(_qcdEl('div','qcd-d-sub',ent?_qcdEntryWhat(ent)+' · '+_qcdClock(ent.at)+' · '+(ent.byName||ent.by||''):D.entryId));
    dl.appendChild(field('Reason (at least 3 characters)','Why is this entry wrong?','reason',true));
    dl.appendChild(_qcdEl('p','qcd-note',ent&&ent.type==='disp'?'The pieces go back to "waiting for QC". Refused if they were already transferred, boxed or resolved in rework.':'The lot stays on file, struck through, with who and why.'));
    dl.appendChild(msg);
    acts.appendChild(cancel());acts.appendChild(go('Void entry',function(b){qcdVoidEntrySave(b);}));dl.appendChild(acts);
  }else{
    dl.appendChild(_qcdEl('div','qcd-sh-title','Reopen '+id));
    dl.appendChild(_qcdEl('p','qcd-note','Only owners can reopen. The PO returns to QC and can be closed again.'));
    dl.appendChild(field('Reason (at least 5 characters)','Why is it being reopened?','reason',true));
    dl.appendChild(msg);
    acts.appendChild(cancel());acts.appendChild(go('Reopen PO',function(b){qcdReopenSave(b);}));dl.appendChild(acts);
  }
  back.appendChild(dl);
  return back;
}
/* QC M1: after a save the listeners deliver the committed state, so nothing is re-read; the one-off reads are the fallback when listening
   is not live (an old cached index.html without onSnapshot, a listener that errored). */
async function _qcdAfterSave(){
  if(typeof qclIsLive==='function'&&qclIsLive()){if(typeof phqcPosNow==='function')_qcd.pos=phqcPosNow();return;}
  if(typeof phqcLoadPos==='function')_qcd.pos=await phqcLoadPos(true);
}
function _qcdReloadQc(){
  if(typeof qclIsLive==='function'&&qclIsLive('qc'))return;   // the recon / lots listeners already hold the newer revision
  if(typeof phLoadStage==='function'){phLoadStage('recon',{force:true});phLoadStage('lots',{force:true});}
}
async function _qcdDlgRun(btn,call){
  const id=_qcd.detail,D=_qcdUi.dlg,key='dlg:'+id;
  if(_qcd.busy[key])return{ok:false,code:'busy'};
  const setMsg=function(t){if(D)D.msg=t;const m=document.getElementById('qcd-dlg-msg');if(m){m.textContent=t;m.className='qcd-msg qcd-msg-err';}};
  _qcd.busy[key]=true;if(btn)btn.disabled=true;
  let res;
  try{res=await call();}catch(e){res={ok:false,error:String(e&&e.message||e)};}
  delete _qcd.busy[key];
  if(res&&res.ok){
    _qcdUi.dlg=null;
    await _qcdAfterSave();
    _qcdRepaintDetail();
  }else{
    if(btn)btn.disabled=false;
    setMsg('Not saved: '+((res&&res.error)||'unknown reason')+' Nothing was saved.');
    if(res&&res.code==='stale')_qcdReloadQc();
  }
  return res;
}
// A save that carries the PIN stamp of QC flow v1 (js/qc-steps.js qcsPin; nothing is asked and {} is passed while that switch is off).
function _qcdPinned(call){
  return async function(){
    const pin=_qcdV1()?await qcsPin():undefined;if(pin===null)return{ok:false,code:'pin',error:_QCS_NOPIN};
    const r=await call(pin?{pin:pin}:{});if(r&&r.code==='pin')qcsPinForget();return r;
  };
}
async function qcdCloseSave(btn){
  const id=_qcd.detail;
  if(!qcdCan('receive'))return{ok:false,code:'forbidden'};
  const d=_qcdDetailData(id);
  if(!d||!d.po||!d.recon)return{ok:false,code:'unread'};
  const plan=qcdClosePlan(d.rc,_qcdUser(),d.gate);
  if(plan.kind==='none'||plan.kind==='blocked')return{ok:false,code:'forbidden',error:plan.why};
  const D=_qcdUi.dlg||{};
  const o={expectedRev:d.recon.rev};
  if(plan.drop)o.drop=d.gate.undone.map(function(j){return j.kind;});
  if(plan.kind==='short'||plan.kind==='lost'||plan.drop){
    const reason=String(D.reason||'').trim(),min=typeof PHQC_REASON_MIN==='number'?PHQC_REASON_MIN:5;
    if(reason.length<min){const m=document.getElementById('qcd-dlg-msg');if(D)D.msg='Enter a reason of at least '+min+' characters.';if(m){m.textContent=D.msg;m.className='qcd-msg qcd-msg-err';}return{ok:false,code:'invalid'};}
    if(plan.kind==='short'&&!D.cause){const m=document.getElementById('qcd-dlg-msg');if(D)D.msg='Choose a cause.';if(m){m.textContent=D.msg;m.className='qcd-msg qcd-msg-err';}return{ok:false,code:'invalid'};}
    o.reason=reason;if(plan.kind==='short')o.cause=D.cause;
  }
  if(typeof phQcClose!=='function')return{ok:false,code:'missing',error:'The close writer did not load.'};
  const res=await _qcdDlgRun(btn,_qcdPinned(function(pin){return phQcClose(id,Object.assign(o,pin));}));
  if(res&&(res.code==='job_undone'||res.code==='at_vendor')&&typeof gplReload==='function')gplReload({}).then(_qcdRepaintDetail,function(){});   // the server knows more than this page does
  if(res&&res.ok&&typeof showToast==='function')showToast(id+(plan.drop?' closed without '+plan.drop+'.':res.action==='close'&&_qcdV1()?' closed.':res.action==='close'?' closed as Ready.':plan.kind==='lost'?' closed.':' closed short.'));
  return res;
}
/* QC asks the three managers to close a PO that is short or over (js/ph-qc-write.js phQcAsk). The question stands on the PO, so every device shows that it was sent, and it is sent once per count. */
async function qcdAskSave(btn){
  const id=_qcd.detail,d=_qcdDetailData(id);
  if(!qcdCan('receive'))return{ok:false,code:'forbidden'};
  if(!d||!d.recon||qcdClosePlan(d.rc,_qcdUser(),d.gate).kind!=='blocked')return{ok:false,code:'unread'};
  const res=await _qcdDlgRun(btn,_qcdPinned(function(pin){return phQcAsk(id,{recv:d.rc.recv.total,want:qcdCloseMath(d.rc).total},pin);}));
  if(res&&res.ok&&typeof showToast==='function')showToast(res.already?'It was asked already.':_qcdV1()?'Asked. The managers see it in their notices.':'Sent to Afnan, Ammar and Mustafa.');
  return res;
}
// "Afnan, Ammar and Mustafa were asked at 14:20 by Faizan", or null when nobody asked about this count yet.
function _qcdAskedEl(po){
  const q=phQcAsked(po);if(!q)return null;
  const n=_qcdEl('p','qcd-note qcd-asked',(_qcdV1()?'✓ The managers were asked on ':'✓ Afnan, Ammar and Mustafa were asked on ')+_qcdStamp(q.at)+' by '+(q.byName||q.by)+'.');n.setAttribute('role','status');return n;
}
async function qcdVoidSave(btn){
  const id=_qcd.detail,D=_qcdUi.dlg||{};
  if(!qcdCan('receive'))return{ok:false,code:'forbidden'};
  const d=_qcdDetailData(id);
  if(!d||!d.recon)return{ok:false,code:'unread'};
  const reason=String(D.reason||'').trim();
  if(reason.length<3){const m=document.getElementById('qcd-dlg-msg');D.msg='Enter a reason of at least 3 characters.';if(m){m.textContent=D.msg;m.className='qcd-msg qcd-msg-err';}return{ok:false,code:'invalid'};}
  if(typeof phQcVoidLot!=='function')return{ok:false,code:'missing',error:'The void writer did not load.'};
  const res=await _qcdDlgRun(btn,function(){return phQcVoidLot(D.lotId,reason,{expectedRev:d.recon.rev});});
  if(res&&res.ok&&typeof showToast==='function')showToast('Receipt voided.');
  return res;
}
async function qcdVoidEntrySave(btn){
  const id=_qcd.detail,D=_qcdUi.dlg||{};
  if(!qcdCan('receive'))return{ok:false,code:'forbidden'};
  const d=_qcdDetailData(id);
  if(!d||!d.recon)return{ok:false,code:'unread'};
  const reason=String(D.reason||'').trim();
  if(reason.length<3){const m=document.getElementById('qcd-dlg-msg');D.msg='Enter a reason of at least 3 characters.';if(m){m.textContent=D.msg;m.className='qcd-msg qcd-msg-err';}return{ok:false,code:'invalid'};}
  if(typeof qcwVoidEntry!=='function')return{ok:false,code:'missing',error:'The entry void writer did not load.'};
  const res=await _qcdDlgRun(btn,function(){return qcwVoidEntry(D.entryId,reason,{expectedRev:d.recon.rev});});
  if(res&&res.ok&&typeof showToast==='function')showToast('Entry voided.');
  return res;
}
async function qcdReopenSave(btn){
  const id=_qcd.detail,D=_qcdUi.dlg||{};
  if(!_qcdIsOwner())return{ok:false,code:'forbidden',error:'Only an owner can reopen.'};
  const d=_qcdDetailData(id);
  if(!d||!d.recon)return{ok:false,code:'unread'};
  const reason=String(D.reason||'').trim();
  if(reason.length<5){const m=document.getElementById('qcd-dlg-msg');D.msg='Enter a reason of at least 5 characters.';if(m){m.textContent=D.msg;m.className='qcd-msg qcd-msg-err';}return{ok:false,code:'invalid'};}
  if(typeof phQcReopen!=='function')return{ok:false,code:'missing',error:'The reopen writer did not load.'};
  const res=await _qcdDlgRun(btn,function(){return phQcReopen(id,{expectedRev:d.recon.rev,reason:reason});});
  if(res&&res.ok&&typeof showToast==='function')showToast(id+' reopened.');
  return res;
}

/* ── Live POs ─────────────────────────────────────────────────────────── */
function _qcdStage(s){
  const st=typeof phLoadState==='function'?phLoadState(s):null;
  const g=typeof phGet==='function'?phGet(s):{ok:false,rows:null};
  return{state:st?st.state:'idle',ok:!!g.ok&&Array.isArray(g.rows),rows:g.ok?g.rows:null,text:g.text||null,truncated:!!(st&&st.truncated)};
}
function _qcdKick(force){
  if(typeof phqcLoadPos==='function')phqcLoadPos(force===true).then(function(s){_qcd.pos=s;if(typeof qclReapply==='function')qclReapply();_qcdRepaintLive();});
  ['recon','lots','shopimg'].forEach(function(s){
    if(typeof phLoadStage!=='function')return;
    const st=_qcdStage(s).state;
    if(st==='idle'||(force===true&&st==='error'))phLoadStage(s,{force:force===true}).then(function(){_qcdRepaintLive();});
  });
}
function qcdRetry(){_qcdKick(true);_qcdRepaintLive();}
// async data landed: repaint the LIST only when it is on screen (the search box keeps its caret), else the whole tab
function _qcdRepaintLive(){
  if(_qcd.detail&&currentPage==='qc-dept'){_qcdRepaintDetail();return;}
  if(_qcdStillHere('dye')&&typeof qdyLive==='function'){qdyLive();return;}
  if(!_qcdStillHere('live')||!_qcdHostEl())return;
  if(document.getElementById('qcd-list'))_qcdPaintList();else _qcdPaintLive(_qcdHostEl());
}
function _qcdBanner(kind,text,retry){
  const b=_qcdEl('div','qcd-banner qcd-b-'+kind);
  b.setAttribute('role',kind==='err'?'alert':'status');
  b.appendChild(_qcdEl('span','qcd-b-t',(kind==='err'?'✕ ':'○ ')+text));
  if(retry){const r=_qcdEl('button','qcd-btn','Retry');r.type='button';r.addEventListener('click',qcdRetry);b.appendChild(r);}
  return b;
}
function _qcdPaintLive(host){
  const a=qcdAccess();
  if(!a){return;}
  const q=_qcd.q;
  while(host.firstChild)host.removeChild(host.firstChild);
  if(typeof phqcLoadPos!=='function'&&!_qcd.pos)_qcd.pos={state:'error',rows:null,err:{message:'the QC reconciliation module is not loaded'}};
  _qcdKick(false);
  const box=_qcdEl('div','qcd-searchrow');
  const inp=_qcdEl('input','qcd-search');inp.type='search';inp.id='qcd-search';
  inp.placeholder='Search PO, article or bundle number (e.g. 329)';
  inp.setAttribute('aria-label','Search POs, articles or bundle numbers');
  inp.value=q;
  inp.addEventListener('input',function(){
    _qcd.q=inp.value;
    clearTimeout(_qcd.qT);
    _qcd.qT=setTimeout(function(){_qcdPaintList();},120);
  });
  box.appendChild(inp);
  if(!a.receive)box.appendChild(_qcdEl('span','qcd-note','○ View only: you cannot start receiving or close a PO.'));
  host.appendChild(box);
  const list=_qcdEl('div','qcd-list');list.id='qcd-list';
  host.appendChild(list);
  _qcdPaintList();
}
function _qcdPaintList(){
  const list=document.getElementById('qcd-list');
  if(!list)return;
  const a=qcdAccess();
  const p=_qcd.pos;
  const rc=_qcdStage('recon'),lt=_qcdStage('lots');
  while(list.firstChild)list.removeChild(list.firstChild);
  const loading=!p||p.state==='idle'||p.state==='loading'&&!Array.isArray(p.rows)||rc.state==='idle'||rc.state==='loading'||lt.state==='idle'||lt.state==='loading';
  if(p&&p.state==='error'&&!Array.isArray(p.rows)){
    list.appendChild(_qcdBanner('err','Could not read pos: '+((p.err&&p.err.message)||'unknown')+'. No PO is shown.',true));
    return;
  }
  if(loading){list.appendChild(_qcdEl('div','qcd-note','Reading POs, QC lots and reconciliations…'));return;}
  if(p.state==='error')list.appendChild(_qcdBanner('err','Could not refresh pos: '+((p.err&&p.err.message)||'unknown')+'. Showing the earlier copy.',true));
  if(rc.state==='error')list.appendChild(_qcdBanner('err',(rc.text||'po_qc_recon could not be read')+'. Received figures are not shown as zero: they are unread.',true));
  if(lt.state==='error')list.appendChild(_qcdBanner('err',(lt.text||'po_qc_lots could not be read')+'. Received figures are not shown as zero: they are unread.',true));
  // the listeners read only the newest 1500 reconciliations / 3000 lots (qc-live.js qclWant): past that an old open PO can show LESS received than it has
  if(rc.ok&&rc.truncated)list.appendChild(_qcdBanner('warn','Only the newest '+PH_COLLECTIONS.recon.limit+' QC reconciliations are loaded. An older PO can show less received than it really has. Do not close from this list; tell Afnan.',false));
  if(lt.ok&&lt.truncated)list.appendChild(_qcdBanner('warn','Only the newest '+PH_COLLECTIONS.lots.limit+' QC lots are loaded. An older PO can show less received than it really has. Do not close from this list; tell Afnan.',false));
  const model=qcdBuild(p,rc.ok?rc.rows:null,lt.ok?lt.rows:null,Date.now());
  _qcd.rows=model.rows;
  if(_qcd.liveCount!==model.count){_qcd.liveCount=model.count;qcdPaintTabs();}
  if(model.error){list.appendChild(_qcdBanner('err','Could not build the list: '+(model.error.message||'unknown'),true));return;}
  _qcdPrefetchBundles(model.rows);
  const bnote=_qcdBundleNote(model.rows,_qcd.q);
  if(bnote)list.appendChild(_qcdEl('div',bnote.tone==='err'?'qcd-note qcd-b-err':'qcd-note',bnote.text));
  let shown=0;
  QCD_GROUPS.forEach(function(g){
    const rows=model.groups[g.id].filter(function(r){return qcdMatches(r,_qcd.q);});
    if(!rows.length)return;
    shown+=rows.length;
    const sec=_qcdEl('section','qcd-grp');sec.setAttribute('data-qcd-group',g.id);
    const gh=_qcdEl('h3','qcd-gh',g.id==='ready'&&_qcdV1()&&!_qcdMayClose()?'Ready':g.label);gh.appendChild(_qcdEl('span','qcd-n',rows.length));
    sec.appendChild(gh);
    const card=_qcdEl('div','qcd-card');
    rows.forEach(function(r){card.appendChild(_qcdRowEl(r,a,qcdBundleMatch(r,_qcd.q)));});
    sec.appendChild(card);
    list.appendChild(sec);
  });
  if(!shown){
    list.appendChild(_qcdEl('div','qcd-note',_qcd.q.trim()?'No PO matches "'+_qcd.q.trim()+'".':'No new-style PO is at QC right now.'));
  }
}
function _qcdRowEl(r,a,match){
  const row=_qcdEl('div','qcd-row');row.setAttribute('data-po',r.id);
  const pic=_qcdEl('div','qcd-pic');
  if(r.img){
    const im=document.createElement('img');im.src=r.img;im.alt=[r.code,r.name].filter(Boolean).join(' — ')||r.id;im.loading='lazy';
    im.addEventListener('error',function(){if(im.parentNode){im.parentNode.removeChild(im);pic.textContent='img';}});
    pic.appendChild(im);
  }else pic.textContent='img';
  row.appendChild(pic);
  const who=_qcdEl('div','qcd-who2');
  who.appendChild(_qcdEl('div','qcd-poid',r.id));
  who.appendChild(_qcdEl('div','qcd-art',r.name||r.code));
  if(match){
    const mc=_qcdEl('span','qcd-chip qcd-t-recv qcd-match');mc.setAttribute('data-qcd-match',match);
    mc.appendChild(_qcdEl('span','qcd-g','◆'));mc.appendChild(document.createTextNode(' Bundle #'+match));
    who.appendChild(mc);
  }
  row.appendChild(who);
  const cut=_qcdEl('div','qcd-num');cut.appendChild(_qcdEl('span','qcd-lab','Cut'));cut.appendChild(_qcdEl('b','',r.readable?r.cut:'—'));row.appendChild(cut);
  const rc=_qcdEl('div','qcd-num');rc.appendChild(_qcdEl('span','qcd-lab','Received'));rc.appendChild(_qcdEl('b','',r.readable?r.recv:'—'));row.appendChild(rc);
  const pr=_qcdEl('div','qcd-prog');
  const bar=_qcdEl('div','qcd-bar');const fill=_qcdEl('i');fill.style.width=(r.readable?Math.max(0,Math.min(100,r.pct)):0)+'%';bar.appendChild(fill);
  pr.appendChild(bar);pr.appendChild(_qcdEl('span','qcd-pct',r.readable?r.pct+'% received':'not read'));
  row.appendChild(pr);
  const chip=_qcdEl('span','qcd-chip qcd-t-'+r.chip.tone);
  chip.appendChild(_qcdEl('span','qcd-g',r.chip.glyph));chip.appendChild(document.createTextNode(' '+r.chip.text));
  row.appendChild(chip);
  const act=_qcdEl('div','qcd-act');
  const start=a.receive&&r.group==='toReceive'&&r.readable&&!r.started;
  const mgr=_qcdMayClose();
  const closeIt=a.receive&&r.readable&&(r.group==='ready'||(r.group==='short'&&(mgr||r.exact))),ask=closeIt&&r.exact&&!mgr;
  const btn=_qcdEl('button','qcd-btn'+(start||closeIt?' qcd-primary':''),start?'Start receiving':ask?(r.asked?'Asked to close':'Ask to close'):closeIt?'Close PO':(r.group==='closed'||!a.receive?'View':'Open'));
  btn.type='button';
  btn.addEventListener('click',function(){if(start)qcdStart(r.id,btn);else qcdOpenPO(r.id,closeIt?{close:true}:null);});
  act.appendChild(btn);row.appendChild(act);
  return row;
}
// Start receiving: the Phase 1 writer, behind the same user check. A second press while one runs does nothing.
async function qcdStart(poId,btn){
  if(!qcdCan('receive'))return{ok:false,code:'forbidden'};
  if(!QCD_PO_RE.test(String(poId)))return{ok:false,code:'invalid'};
  if(_qcd.busy[poId])return{ok:false,code:'busy'};
  if(typeof phQcStartReceiving!=='function'){if(typeof showToast==='function')showToast('QC receiving is not available (the writer did not load).',true);return{ok:false,code:'missing'};}
  _qcd.busy[poId]=true;
  if(btn){btn.disabled=true;btn.textContent='Starting…';}
  let res;
  try{res=await phQcStartReceiving(poId);}catch(e){res={ok:false,error:String(e&&e.message||e)};}
  delete _qcd.busy[poId];
  if(res&&res.ok){
    if(typeof showToast==='function')showToast(res.already?poId+' was already started.':'QC receiving started for '+poId+'.');
    await _qcdAfterSave();
    qcdOpenPO(poId);
  }else{
    if(typeof showToast==='function')showToast('Not started: '+((res&&res.error)||'unknown reason')+' Nothing was saved.',true);
    if(btn){btn.disabled=false;btn.textContent='Start receiving';}
  }
  return res;
}

// leaving the page drops its deep link (a stale #qc/PO-nnn would reopen the detail on the next visit)
(function(){
  const prev=window.showPage;
  if(typeof prev!=='function'||prev.__qcd)return;
  const w=function(id){
    if(id!=='qc-dept'){_qcdSetHash('');
      // QC M1: the listeners live while the department is open; an old standalone id that is an alias of a tab (packing, bstock, qc-disposition) opens the department
      if(typeof qclStop==='function'&&!(typeof qcdAliasTab==='function'&&qcdAliasTab(id)))qclStop();
    }
    return prev.apply(this,arguments);};
  w.__qcd=true;
  window.showPage=w;
})();

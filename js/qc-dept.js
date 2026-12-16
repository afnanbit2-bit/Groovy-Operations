/* QC Department, phase 2 (16 Dec 2026): the page shell and its tabs. Page id `qc-dept`, ONE renderPage line in js/shared.js.
   Names: qcd / _qcd / QCD_, CSS .qcd- (one block in css/main.css). Classic script, loaded after js/ph-mod-afloat.js (it reuses that file's loaders
   and its pure model: phqcLoadPos, phqcModel, phqcImage; and js/ph-core.js phQcTolerance) -- every cross-file call is typeof-guarded and fails closed.

   WHO (by USERNAME, never by role; fails closed):
     afnan, ammar, mustafa   every tab, may receive / record dispositions
     faizan (QC Ops)         Live POs (receives), Ready to Barcode, B-Stock, Disposition (VIEW only), Older POs
     haris (QC Manager)      Disposition (records) and Live POs (VIEW only: no Start / Receive / Close button)
     anyone else (Arfat, Raees, Umair, Sami ...)   nothing: no nav entry, the page says so
   WHAT: the Live POs tab is the list of NEW-STYLE (flow:2) POs at QC and those closed in the last 7 days. It decides nothing itself: stage,
   received total and tolerance come from js/ph-core.js through phqcModel (js/ph-mod-afloat.js). The one write is the Phase 1 writer
   phQcStartReceiving, behind the same check. The other four tabs HOST the classic screens (js/production.js paints into #qcd-host while
   the department hosts them); receiving and closing a PO is the next phase. */

const QCD_USERS=Object.freeze({
  afnan:  Object.freeze({tabs:Object.freeze(['live','barcode','bstock','disposition','older']),receive:true, dispRecord:true}),
  ammar:  Object.freeze({tabs:Object.freeze(['live','barcode','bstock','disposition','older']),receive:true, dispRecord:true}),
  mustafa:Object.freeze({tabs:Object.freeze(['live','barcode','bstock','disposition','older']),receive:true, dispRecord:true}),
  faizan: Object.freeze({tabs:Object.freeze(['live','barcode','bstock','disposition','older']),receive:true, dispRecord:false}),
  haris:  Object.freeze({tabs:Object.freeze(['disposition','live']),                            receive:false,dispRecord:true})
});
const QCD_TAB_LABELS=Object.freeze({live:'Live POs',barcode:'Ready to Barcode',bstock:'B-Stock',disposition:'Disposition',older:'Older POs'});
// the classic page each hosted tab paints (js/production.js _qcdSlot asks qcdHostsPage)
const QCD_HOSTED=Object.freeze({barcode:'packing',older:'packing',bstock:'bstock',disposition:'qc-disposition'});
const QCD_GROUPS=Object.freeze([
  {id:'ready',    label:'Ready to close'},
  {id:'receiving',label:'Receiving'},
  {id:'toReceive',label:'To receive'},
  {id:'short',    label:'Short'},
  {id:'closed',   label:'Closed last 7 days'}
]);
const QCD_PO_RE=/^PO-\d{3,}$/;

let _qcd={tab:'',detail:'',q:'',busy:{},rows:null,liveCount:null,pos:null,qT:0};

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
function _qcdNum(v){return typeof v==='number'&&isFinite(v)?v:0;}
function _qcdBundleIds(lots){
  const out=[];
  (Array.isArray(lots)?lots:[]).forEach(function(l){
    if(!l||l.status==='void'||!Array.isArray(l.bundles))return;
    l.bundles.forEach(function(b){if(b&&b.id!==undefined&&b.id!==null)out.push(String(b.id));});
  });
  return out;
}
// One tile of phqcModel -> a plain row, or null when it is not for this list (not at QC, not closed lately).
function qcdRowOf(t){
  if(!t||!t.po||!t.rec)return null;
  const isClosed=t.group==='closed';
  if(!isClosed&&t.stage!=='qc')return null;
  const r=t.rec,po=t.po;
  const cut=r.ok&&r.cut?_qcdNum(r.cut.total):0,recv=r.ok&&r.recv?_qcdNum(r.recv.total):0;
  const v=r.ok?r.verdict:null,tot=v&&v.total?v.total:null;
  let group,chip;
  const started=typeof po.qcStartedAt==='number';
  if(!r.ok){
    group='toReceive';
    chip={tone:'unread',glyph:'?',text:'Could not be read: '+(r.why||'unknown')};
  }else if(isClosed){
    group='closed';
    if(tot&&tot.state==='short')chip={tone:'short',glyph:'✕',text:'Closed short ('+recv+' of '+cut+')'};
    else chip={tone:'ok',glyph:'✓',text:'Closed ready ('+(tot&&tot.state==='exact'?'exact':recv+' of '+cut)+')'};
  }else if(r.phase==='ready'){
    group='ready';
    if(tot&&tot.state==='exact')chip={tone:'ok',glyph:'✓',text:'Exact match: '+recv+' of '+cut};
    else if(tot&&tot.state==='over')chip={tone:'warn',glyph:'▲',text:'Over by '+Math.max(0,recv-cut)+': '+recv+' of '+cut};
    else chip={tone:'ok',glyph:'✓',text:'Within tolerance: '+recv+' of '+cut};
  }else if(r.phase==='short'){
    group='short';
    const gap=Math.max(0,cut-recv);
    chip={tone:'short',glyph:'✕',text:gap>0?'Short by '+gap+' (limit '+(tot?_qcdNum(tot.allow):0)+'). Owner closes.':'Sizes are off, the total is in. Owner closes.'};
  }else if(r.phase==='receiving'||(r.phase==='awaiting_qc'&&started)){
    group='receiving';
    chip={tone:'recv',glyph:'●',text:'Receiving: '+Math.max(0,cut-recv)+' still to come'};
  }else{
    group='toReceive';
    const tol=typeof phQcTolerance==='function'?phQcTolerance(cut):{exact:false};
    chip={tone:'wait',glyph:'○',text:tol.exact?'Not started: under 40, exact match':'Not started'};
  }
  let src='';
  try{src=typeof phqcImage==='function'?(phqcImage(po).src||''):'';}catch(e){src='';}
  return{id:t.id,key:t.key,code:t.code,name:t.name,cut:cut,recv:recv,pct:typeof r.progressPct==='number'?r.progressPct:(cut>0?Math.min(100,Math.floor(recv*100/cut)):0),
    phase:r.ok?r.phase:null,group:group,chip:chip,started:started,img:src,bundles:_qcdBundleIds(t.lots),readable:r.ok===true};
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
// the search: PO number (with or without "PO-"), article code or name, a bundle number. Case-insensitive.
function qcdMatches(row,q){
  const s=String(q==null?'':q).trim().toLowerCase();
  if(!s)return true;
  const hay=[row.id,row.code,row.name].map(function(x){return String(x||'').toLowerCase();});
  if(hay.some(function(h){return h.indexOf(s)>-1;}))return true;
  return row.bundles.some(function(b){return b.toLowerCase().indexOf(s)>-1;});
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
  wrap.appendChild(head);
  const tabs=_qcdEl('div','qcd-tabs');
  tabs.setAttribute('role','tablist');tabs.id='qcd-tabs';
  wrap.appendChild(tabs);
  const host=_qcdEl('div','qcd-host');host.id='qcd-host';
  wrap.appendChild(host);
  m.appendChild(wrap);
  qcdPaintTabs();
  qcdPaintBody();
}
function _qcdTabCount(id){
  try{
    if(id==='live')return typeof _qcd.liveCount==='number'?_qcd.liveCount:null;
    if(id==='barcode'&&typeof _bcOpenPOs==='function')return _bcOpenPOs().length;
    if(id==='disposition'&&typeof _qcOpenPOs==='function')return _qcOpenPOs().length;
  }catch(e){}
  return null;
}
function qcdPaintTabs(){
  const box=document.getElementById('qcd-tabs'),a=qcdAccess();
  if(!box||!a)return;
  while(box.firstChild)box.removeChild(box.firstChild);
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
}
function qcdSetTab(id){
  if(!qcdCan('tab:'+id))return false;
  _qcd.tab=id;_qcd.detail='';
  _qcdSetHash('');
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
  const a=qcdAccess();
  if(!a||a.tabs.indexOf(_qcd.tab)<0){while(host.firstChild)host.removeChild(host.firstChild);return;}
  if(_qcd.detail){_qcdPaintDetail(host);return;}
  const tab=_qcd.tab;
  if(tab==='live'){_qcdPaintLive(host);return;}
  // hosted classic screens
  while(host.firstChild)host.removeChild(host.firstChild);
  const page=QCD_HOSTED[tab];
  if(tab==='barcode'||tab==='older'){
    if(typeof window._packSetTab==='function')window._packSetTab(tab==='barcode'?'barcode':'receiving');
  }
  const paint=function(){
    if(!_qcdStillHere(tab)||!_qcdHostEl())return;
    let html='';
    try{
      const fn=page==='packing'?(typeof renderPacking==='function'?renderPacking:null)
        :page==='bstock'?(typeof renderBstock==='function'?renderBstock:null)
        :(typeof renderQCDisposition==='function'?renderQCDisposition:null);
      html=fn?fn():'';
    }catch(e){html='';_qcdHostEl().appendChild(_qcdEl('div','qcd-note','\u2715 Could not draw this screen: '+String(e&&e.message||e)));return;}
    _qcdHostEl().innerHTML=html;
  };
  if(page==='bstock'&&typeof _bstockLoaded!=='undefined'&&!_bstockLoaded&&typeof loadBstockData==='function'){
    host.appendChild(_qcdEl('div','qcd-note','Reading B-stock…'));
    Promise.resolve(loadBstockData()).then(paint,paint);
  }else paint();
}

/* ── detail placeholder (Phase 3 fills it) ───────────────────────────── */
function qcdOpenPO(id){
  if(!QCD_PO_RE.test(String(id))||!qcdCan('tab:live'))return false;
  _qcd.tab='live';_qcd.detail=id;
  _qcdSetHash('#qc/'+id);
  qcdPaintTabs();qcdPaintBody();
  return true;
}
function qcdBack(){
  _qcd.detail='';_qcdSetHash('');
  qcdPaintTabs();qcdPaintBody();
}
function _qcdPaintDetail(host){
  while(host.firstChild)host.removeChild(host.firstChild);
  const back=_qcdEl('button','qcd-btn','← Back to Live POs');back.type='button';
  back.addEventListener('click',qcdBack);
  host.appendChild(back);
  const card=_qcdEl('div','qcd-card qcd-detail');
  card.appendChild(_qcdEl('div','qcd-d-title',_qcd.detail));
  const row=(_qcd.rows||[]).filter(function(r){return r.id===_qcd.detail;})[0];
  if(row)card.appendChild(_qcdEl('div','qcd-d-sub',[row.code,row.name].filter(Boolean).join(' — ')+' · cut '+row.cut+' · received '+row.recv));
  card.appendChild(_qcdEl('p','qcd-note','Receiving screen arrives in the next phase.'));
  host.appendChild(card);
}

/* ── Live POs ─────────────────────────────────────────────────────────── */
function _qcdStage(s){
  const st=typeof phLoadState==='function'?phLoadState(s):null;
  const g=typeof phGet==='function'?phGet(s):{ok:false,rows:null};
  return{state:st?st.state:'idle',ok:!!g.ok&&Array.isArray(g.rows),rows:g.ok?g.rows:null,text:g.text||null};
}
function _qcdKick(force){
  if(typeof phqcLoadPos==='function')phqcLoadPos(force===true).then(function(s){_qcd.pos=s;_qcdRepaintLive();});
  ['recon','lots','shopimg'].forEach(function(s){
    if(typeof phLoadStage!=='function')return;
    const st=_qcdStage(s).state;
    if(st==='idle'||(force===true&&st==='error'))phLoadStage(s,{force:force===true}).then(function(){_qcdRepaintLive();});
  });
}
function qcdRetry(){_qcdKick(true);_qcdRepaintLive();}
// async data landed: repaint the LIST only when it is on screen (the search box keeps its caret), else the whole tab
function _qcdRepaintLive(){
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
  const model=qcdBuild(p,rc.ok?rc.rows:null,lt.ok?lt.rows:null,Date.now());
  _qcd.rows=model.rows;
  if(_qcd.liveCount!==model.count){_qcd.liveCount=model.count;qcdPaintTabs();}
  if(model.error){list.appendChild(_qcdBanner('err','Could not build the list: '+(model.error.message||'unknown'),true));return;}
  let shown=0;
  QCD_GROUPS.forEach(function(g){
    const rows=model.groups[g.id].filter(function(r){return qcdMatches(r,_qcd.q);});
    if(!rows.length)return;
    shown+=rows.length;
    const sec=_qcdEl('section','qcd-grp');sec.setAttribute('data-qcd-group',g.id);
    const gh=_qcdEl('h3','qcd-gh',g.label);gh.appendChild(_qcdEl('span','qcd-n',rows.length));
    sec.appendChild(gh);
    const card=_qcdEl('div','qcd-card');
    rows.forEach(function(r){card.appendChild(_qcdRowEl(r,a));});
    sec.appendChild(card);
    list.appendChild(sec);
  });
  if(!shown){
    list.appendChild(_qcdEl('div','qcd-note',_qcd.q.trim()?'No PO matches "'+_qcd.q.trim()+'".':'No new-style PO is at QC right now.'));
  }
}
function _qcdRowEl(r,a){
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
  const btn=_qcdEl('button','qcd-btn'+(start?' qcd-primary':''),start?'Start receiving':(r.group==='closed'||!a.receive?'View':'Open'));
  btn.type='button';
  btn.addEventListener('click',function(){if(start)qcdStart(r.id,btn);else qcdOpenPO(r.id);});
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
    if(typeof phqcLoadPos==='function')_qcd.pos=await phqcLoadPos(true);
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
  const w=function(id){if(id!=='qc-dept')_qcdSetHash('');return prev.apply(this,arguments);};
  w.__qcd=true;
  window.showPage=w;
})();

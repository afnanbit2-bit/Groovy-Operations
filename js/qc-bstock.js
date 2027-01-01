/* qc-bstock.js: fault labels, repair rounds, the B-stock dashboard and the "Old stock check". Names: qcb / _qcb / QCB_. Classic script, loaded after js/production.js.
   The writers of a PO's own pieces stay in js/production.js (qcRecord, qcResolveRework, bstockAssign, bstockTransferCarton); this file gives them the faults and the rounds,
   draws their screens for new-style POs (flow:2), and writes the old-stock records.

   FAULTS   faults:[{f:'Hole',n:3}] on the qcDispositions rows of flow:2 POs and on bstock_items. A piece can have two faults, so the numbers need not add up to the pieces;
            one fault may not be on more pieces than there are. A new fault is typed once and offered again because earlier rows hold it: there is no list to keep.
   ROUNDS   a piece is repaired at most twice; js/qc-steps.js qcsRepairs works out who is in which repair. The first time is the disposition row itself; "repair again" is an entry {what:'again',src,size,qty} in the grow-only list
            pos.qcLog, so no sum of qcDispositions changes. An entry {what:'undo',undo:<id>} takes another one back. A resolution row carries round 1 or 2.
   OLD STOCK bstock_items documents with src:'old' and NO poId, one per check (see qcbOldSave). Nothing is deleted: a taken-back record gets voided:true. */

/* ── fault labels ─────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
// h = the hue of the label's colour (css .qcb-f), i = its drawing (24 x 24, strokes)
const QCB_FAULTS=Object.freeze([
  {f:'Hole',            h:25, i:'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M9 12h.01M12 10h.01M15 13h.01'},
  {f:'Stain',           h:60, i:'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11'},
  {f:'Oil mark',        h:60, i:'M8 4s4 4.500 4 7.500a4 4 0 0 1-8 0C4 8.500 8 4 8 4M17 11s3 3.500 3 5.800a3 3 0 0 1-6 0c0-2.300 3-5.800 3-5.800'},
  {f:'Open seam',       h:250,i:'M12 3v5M12 16v5M9 8l-3 4 3 4M15 8l3 4-3 4'},
  {f:'Skipped stitch',  h:250,i:'M3 12h4M10 12h1M17 12h4M13 7l3 3M16 7l-3 3'},
  {f:'Loose thread',    h:250,i:'M4 6c6 0 2 6 8 6s2 6 8 6'},
  {f:'Crooked stitching',h:250,i:'M3 16l4-6 4 5 4-8 3 5 3-3'},
  {f:'Fabric line',     h:25, i:'M5 4v16M10 4v16M15 4v16M20 4v16'},
  {f:'Wrong size',      h:300,i:'M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4'},
  {f:'Twisted',         h:300,i:'M8 3c0 6 8 6 8 12v6M16 3c0 6-8 6-8 12v6'},
  {f:'Wrong shade',     h:330,i:'M12 4a8 8 0 1 0 0 16zM12 4a8 8 0 0 1 0 16'},
  {f:'Print fault',     h:170,i:'M5 4h14v6H5zM12 10v4M10 14h4v6h-4z'},
  {f:'Embroidery fault',h:170,i:'M4 20L18 6M15 4a3 3 0 1 1 5 5M4 20l1-4'},
  {f:'Neck or rib',     h:130,i:'M5 4c0 8 14 8 14 0M3 6c1 11 17 11 18 0'},
  {f:'Zip or button',   h:130,i:'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M10 10h.01M14 10h.01M10 14h.01M14 14h.01'},
  {f:'Label',           h:130,i:'M4 5h9l7 7-7 7H4zM8 12h.01'}
].map(Object.freeze));
const QCB_FAULT_MAX=30,QCB_ROW_FAULTS=12;
const _QCB_ICON_NEW='M5 4h8l6 8-6 8H5zM9 12h.01';

function _qcbNum(v){const n=Number(v);return Number.isFinite(n)?n:0;}
function _qcbWhole(v){const s=String(v==null?'':v).trim();return /^\d{1,6}$/.test(s)?Number(s):0;}
function _qcbList(v){return(Array.isArray(v)?v:[]).filter(e=>e&&typeof e==='object');}
// The word a person typed, tidied: 'oil   MARK' -> 'Oil mark'.
function qcbFaultWord(s){
  const t=String(s==null?'':s).replace(/[\u0000-\u001f<>]/g,' ').replace(/\s+/g,' ').trim().toLowerCase().slice(0,QCB_FAULT_MAX).trim();
  return t?t.charAt(0).toUpperCase()+t.slice(1):'';
}
// Two spellings of one label have one key: case, marks and a plural s do not count.
function qcbFaultKey(s){return String(s==null?'':s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w=>w.length>3?w.replace(/s$/,''):w).join(' ');}
function _qcbDist(a,b){   // letters to change, add, drop or swap
  const d=[];
  for(let i=0;i<=a.length;i++){d[i]=[i];for(let j=1;j<=b.length;j++)d[i][j]=i?Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1),i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1]?d[i-2][j-2]+1:99):j;}
  return d[a.length][b.length];
}
// What is offered for a typed label -> {same:'Hole'|'' , near:['Hole',...]}: the same word in another spelling, or the labels it may have been meant for.
function qcbFaultNear(typed,labels){
  const k=qcbFaultKey(typed),out=[];
  if(!k)return{same:'',near:[]};
  for(const l of labels){
    const x=qcbFaultKey(l);
    if(x===k||x.replace(/ /g,'')===k.replace(/ /g,''))return{same:l,near:[]};
    const d=_qcbDist(k,x),lim=k.length<=4?1:k.length<=8?2:3,words=x.split(' ');
    if(d<=lim)out.push([d,l]);
    else if(k.split(' ').slice().sort().join(' ')===words.slice().sort().join(' '))out.push([1,l]);
    else if(k.length>=3&&k.split(' ').every(w=>words.some(y=>y===w||(w.length>4&&_qcbDist(w,y)<=1))))out.push([4,l]);
  }
  return{same:'',near:out.sort((a,b)=>a[0]-b[0]).slice(0,3).map(x=>x[1])};
}
// Every label there is: the starting list, then the ones typed on earlier rows, most used first.
function qcbFaultLabels(pos,items){
  const seen={},own=[];
  QCB_FAULTS.forEach(x=>{seen[qcbFaultKey(x.f)]=true;});
  const add=e=>_qcbList(e&&e.faults).forEach(x=>{const k=qcbFaultKey(x.f);if(!k||seen[k]===true)return;if(!seen[k]){seen[k]={f:String(x.f),n:0};own.push(seen[k]);}seen[k].n++;});
  _qcbList(pos).forEach(p=>_qcbList(p.qcDispositions).concat(_qcbList(p.qcLog)).forEach(add));
  _qcbList(items).forEach(add);
  return QCB_FAULTS.map(x=>x.f).concat(own.sort((a,b)=>b.n-a.n||(a.f<b.f?-1:1)).map(x=>x.f));
}
// The n labels to print on a check sheet: the ones written most, then the starting list.
function qcbFaultTop(pos,items,n){
  const by={};_qcbList(pos).forEach(p=>_qcbList(p.qcDispositions).concat(_qcbList(p.qcLog)).forEach(e=>_qcbList(e.faults).forEach(x=>{const k=qcbFaultKey(x.f);by[k]=(by[k]||0)+Math.max(1,_qcbNum(x.n));})));
  return qcbFaultLabels(pos,items).map((f,i)=>[f,by[qcbFaultKey(f)]||0,i]).sort((a,b)=>b[1]-a[1]||a[2]-b[2]).slice(0,n).map(x=>x[0]);
}
// The faults of `qty` pieces, ready to be stored -> {faults:[{f,n}]} or {error}. Two spellings of one label become one.
function qcbFaultsClean(list,qty){
  const out=[];
  for(const x of _qcbList(list)){
    const f=qcbFaultWord(x.f),n=_qcbNum(x.n);
    if(!f)continue;
    if(!(n>=1)||Math.floor(n)!==n)return{error:'How many pieces have "'+f+'"? Type a number, or take the fault off.'};
    const had=out.find(y=>qcbFaultKey(y.f)===qcbFaultKey(f));
    if(had)had.n+=n;else out.push({f,n});
  }
  const over=out.find(x=>x.n>qty);
  if(over)return{error:'"'+over.f+'" is on '+over.n+' pieces, but there '+(qty===1?'is only 1 piece':'are only '+qty+' pieces')+' here.'};
  if(out.length>QCB_ROW_FAULTS)return{error:'At most '+QCB_ROW_FAULTS+' different faults on one line.'};
  return{faults:out};
}
function qcbFaultsText(list){return _qcbList(list).map(x=>x.f+' '+x.n).join(', ');}
function _qcbFaultSum(lists,sign){   // [[list, +1|-1]...] -> one list, nothing below 1
  const by={},out=[];
  lists.forEach(([l,s])=>_qcbList(l).forEach(x=>{const k=qcbFaultKey(x.f);if(!by[k]){by[k]={f:String(x.f),n:0};out.push(by[k]);}by[k].n+=s*_qcbNum(x.n);}));
  return out.filter(x=>x.n>0);
}
function _qcbFaultCap(list,qty){return _qcbList(list).map(x=>({f:String(x.f),n:Math.min(_qcbNum(x.n),qty)})).filter(x=>x.n>0);}

/* ── time ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
function _qcbDay(ms){return new Date(ms+5*3600000).toISOString().slice(0,10);}   // Pakistan, UTC+5, no summer time
function _qcbAt(e){
  if(!e)return 0;
  if(typeof e.at==='number')return e.at;
  const t=Date.parse(e.ts||e.assignedAt||'');if(Number.isFinite(t))return t;
  return typeof e.ts==='number'?e.ts:0;
}
function qcbDays(from,now){return from?Math.max(0,Math.round((Date.parse(_qcbDay(now))-Date.parse(_qcbDay(from)))/86400000)):0;}
function _qcbDaysText(n){return n===0?'today':n===1?'1 day':n+' days';}
const QCB_LATE_DAYS=7;
const QCB_AGES=Object.freeze([['0','Today',0,0],['1','1 to 3 days',1,3],['4','4 to 7 days',4,7],['8','8 to 30 days',8,30],['31','Over 30 days',31,1e9]].map(Object.freeze));
function _qcbAgeKey(days){return QCB_AGES.find(a=>days>=a[2]&&days<=a[3])[0];}

/* ── repairs: rounds ──────────────────────────────────────────────────────────────────────────────────────────────────────────── */
/* What came back from one group, judged on the LIVE PO (called inside the transaction of qcResolveRework).
   o {src, round, size, fixed, failed, again, faults, entryId, ts, by, stamp, u, now} -> {rows, log} (log = the qcLog entry or null) or {error} */
function qcbBackBuild(live,o){
  if(live.flow!==2)return{error:'Only a new-style PO has repair groups. Nothing was saved.'};
  const g=qcsRepairs(live).find(x=>x.id===o.src&&x.size===o.size),two=o.round===2,left=g?(two?g.second:g.more):0,all=o.fixed+o.failed+o.again;
  if(two&&o.again)return{error:'These pieces were already repaired twice. Now they are fixed or B-stock.'};
  if(all>left){
    const moved=g&&!two&&g.second>0?' '+g.second+' are out for their second repair.':'';
    return{error:'Only '+left+' pcs of size '+o.size+' are still out for this repair (you entered '+all+').'+moved+_qcLastBy(live.qcDispositions)+' Your numbers are kept.'};
  }
  const F=qcbFaultsClean(o.failed?o.faults:[],o.failed);if(F.error)return F;
  const rows=[],row=(kind,qty,more)=>{if(qty)rows.push(Object.assign({id:rows.length?o.entryId+'-2':o.entryId,dispId:o.entryId,size:o.size,kind,qty,from:g.kind,src:g.id,ts:o.ts,by:o.by},o.stamp,{round:two?2:1},more));};
  row('rework_to_barcode',o.fixed);
  row('rework_to_bstock',o.failed,F.faults.length?{faults:F.faults}:{});
  return{rows,log:o.again?{id:o.entryId,what:'again',src:g.id,size:o.size,qty:o.again,at:o.now,by:o.u,byName:o.by,day:_qcbDay(o.now)}:null};
}
/* QC flow v1 (js/qc-flow.js) asks one of its nine fault types for a piece that failed its repair. Our labels keep their own words on the row; this is the type the entry carries. A label that is not here
   has none: the screen shows the choice, which stands on 'other'. */
const QCB_V1_TYPE=Object.freeze({hole:'fabric',stain:'fabric','oil mark':'fabric','fabric line':'fabric','open seam':'stitching','skipped stitch':'stitching','loose thread':'stitching','crooked stitching':'stitching',
  'wrong size':'size_article',twisted:'shape','neck or rib':'shape','wrong shade':'shade','print fault':'print','embroidery fault':'print'});
const QCB_V1_WORDS=Object.freeze({other:'Other',stitching:'Stitching',fabric:'Fabric',shape:'Shape',shade:'Shade',print:'Print or embroidery',size_article:'Size or article',measured_pieces:'Measurements',count:'Count'});
// The type of a list of faults: the fault on the most pieces that has one; '' = none of them has.
function qcbV1Type(faults){return _qcbList(faults).filter(x=>QCB_V1_TYPE[qcbFaultKey(x.f)]).sort((a,b)=>_qcbNum(b.n)-_qcbNum(a.n)).map(x=>QCB_V1_TYPE[qcbFaultKey(x.f)])[0]||'';}
/* The fault as QC flow v1 wants it: the type of our label, else the chosen one. 'Other' goes with what it was: our own labels, as many as fit (all of them stay on the row). Without a label it
   stays a bare 'other', and his rules ask for the words. */
function qcbV1Fault(faults,chosen){
  const t=qcbV1Type(faults)||chosen||'other';if(t!=='other')return t;
  const text=_qcbList(faults).map(x=>String(x.f).trim()).reduce((a,f)=>{const n=a?a+', '+f:f;return n.length>QCF_FAULT_TEXT_MAX?a:n;},'');return text?{type:'other',text}:'other';
}
// The id of the second entry of one save: always the same for the same first id, so a second press finds both.
function _qcbV1Second(opId){const A='0123456789abcdefghijklmnopqrstuvwxyz';return String(opId).replace(/[A-Za-z0-9]$/,c=>A[(A.indexOf(c.toLowerCase())+1)%36]);}
// With QC flow v1 on, what came back from a repair is for the QC side, not for the Packing Team: neither its login nor a packer's PIN (js/qc-flow.js qcfCanReworkOutcome). '' = may.
function qcbFixNo(u,role){return qcsV1()&&!qcfCanReworkOutcome(u,role)?'What came back from a repair is for the QC checker and the QC manager, not the Packing Team. Nothing was saved.':'';}
/* One save of a repair with QC flow v1 on: null (switch off) | {error} | {who, list:[{outcome, qty, opId, v1}]}. One entry for each outcome; "repair again" has none, it stays a line of the qcLog. */
function qcbV1Parts(po,u,o,entryId){
  if(typeof qcv1On!=='function'||!po||po.flow!==2||!qcv1On(u)||!qcwLogs(po,u))return null;
  if(qcbFixNo(u))return{error:qcbFixNo(u)};
  const who=qcv1Who(u,o.pin,qcv1Now(u)),no=who.error||qcbFixNo(u,who.role);if(no)return{error:no};
  const fixed=_qcbWhole(o.fixed),failed=_qcbWhole(o.failed),list=[];
  for(const[outcome,qty]of[['fixed',fixed],['failed',failed]]){
    if(!qty)continue;
    const opId=list.length?_qcbV1Second(entryId):entryId,bad=outcome==='failed';
    const v1=qcv1Rework(po,u,{fixed:bad?0:qty,failed:bad?qty:0,fault:bad?qcbV1Fault(o.faults,o.type):undefined,pin:o.pin,note:bad?qcbFaultsText(o.faults):'',opId});
    if(!v1||v1.error)return{error:v1&&v1.error||'This save could not be prepared. Reload the page.'};
    list.push({outcome,qty,opId,v1});
  }
  return{who,list};
}
/* Inside the transaction: the rows and the entries of such a save. Both entries and the PO are one transaction; qcEntryCount goes up by one, which is what the rules compare for each entry.
   -> {rows, log, docs:[{id,data}]} or {error} */
function qcbV1Build(live,poId,parts,o){
  const by=parts.who.byName||o.by,rows=[],docs=[];
  for(const x of parts.list){
    const b=qcbBackBuild(Object.assign({},live,{qcDispositions:_qcbList(live.qcDispositions).concat(rows)}),Object.assign({},o,{by,entryId:x.opId,fixed:x.outcome==='fixed'?x.qty:0,failed:x.outcome==='failed'?x.qty:0,again:0}));
    if(b.error)return b;
    const d=qcv1ReworkDoc(poId,live,x.opId,x.v1,o.now,o.size,x.qty);if(d.error)return d;
    b.rows.forEach(r=>rows.push(Object.assign(r,qcv1RowExtra(x.v1),{entry:d.id})));docs.push(d);   // entry: this result can be taken back (qcUndoRework)
  }
  return{rows,docs};
}
// The repair results that can be taken back: [{entry, size, qty, kind, at, by, u}], the newest first.
function qcbV1Results(po){
  const rows=_qcbList(po&&po.qcDispositions);
  return rows.filter(e=>e.entry&&_qcbNum(e.qty)>0&&!rows.some(x=>x.voidOf&&x.id==='QCV-'+e.id)).map(e=>({entry:e.entry,size:e.size,qty:e.qty,kind:e.kind,at:_qcbAt(e),by:e.by,u:e.u,round:e.round})).sort((a,b)=>b.at-a.at);
}
window.qcbFixUndo=async function(fbKey,entry){
  const po=_qcLocalPo(fbKey),e=po&&qcbV1Results(po).find(x=>x.entry===entry),bkey='fixundo:'+entry;
  if(!e){showToast('Already taken back.');return;}
  const no=qcwVoidWho({by:e.u,at:e.at},session.u,Date.now());if(no){showToast(no.replace('void','take back'),true);return;}
  if(_qcOfflineRefused()||!_qcBusyStart(bkey))return;
  try{
    const a=await poAsk('Take back '+e.qty+' '+(e.kind==='rework_to_barcode'?'fixed':'to B-stock')+', size '+e.size+'? They go back to "In repair".',{field:'text',label:'Why? (5 letters or more)',required:true,ok:'Take back',no:'Cancel'});
    if(!a||!a.ok)return;
    if(String(a.value).trim().length<QCF_REASON_MIN){showToast('Write why, '+QCF_REASON_MIN+' letters or more. Nothing was changed.',true);return;}
    const pin=await qcsPin();if(pin===null)return;
    const r=await window.qcUndoRework(entry,a.value,pin?{pin}:{});
    if(!r.ok&&r.code==='pin')qcsPinForget();
    showToast(r.ok?'Taken back ✓':r.error,!r.ok);if(r.ok)_qcbPaintSort();
  }finally{_qcBusyEnd(bkey);}
};
// Taking an own record back: the same person on the same day, the three at any time.
function qcbMayUndo(e,u,now){return!!e&&(phCanManage(u)||(((e.u||e.by)===u)&&e.day===_qcbDay(now)));}
window.qcbAgainUndo=async function(fbKey,id){   // the save itself: js/qc-steps.js qcsSave, which judges it on the live PO
  const po=_qcLocalPo(fbKey),e=po&&qcsEntries(po,'again').find(x=>x.id===id),bkey='againundo:'+id;
  if(!e){showToast('Already taken back.');return;}
  if(!qcbMayUndo(e,session.u,Date.now())){showToast('Only '+(e.byName||'the person who saved it')+' on the same day, or Afnan, Ammar or Mustafa, can take this back.',true);return;}
  if(!_qcBusyStart(bkey))return;
  try{
    const r=await qcsSave(fbKey,{id:'QCU-'+id,what:'undo',undo:id});   // one id for every press
    showToast(r.ok?'Taken back ✓':r.error,!r.ok);_qcbPaintSort();
  }finally{_qcBusyEnd(bkey);}
};

/* ── the B-stock lists, worked out ────────────────────────────────────────────────────────────────────────────────────────────── */
function qcbIsOld(it){return!!it&&it.src==='old';}
// B-stock of one PO that is not in a carton yet: [{size,qty,faults,at}]. boxed = the PO's bstock_items.
function qcbWaiting(po,boxed){
  const rows=_qcbList(po.qcDispositions),gone=rows.filter(e=>_qcbNum(e.qty)<0&&e.voidOf).map(e=>String(e.id).replace(/^QCV-/,'')),made=qcBstockBySize(po),out=[];
  PO_FLOW_SIZES.forEach(sz=>{
    const mine=_qcbList(boxed).filter(it=>it.size===sz&&!it.voided),n=mine.reduce((a,it)=>a+_qcbNum(it.qty),0),qty=(made[sz]||0)-n;
    if(qty<=0)return;
    const b=rows.filter(e=>e.size===sz&&(e.kind==='bstock'||e.kind==='rework_to_bstock')&&_qcbNum(e.qty)>0&&gone.indexOf(e.id)<0);
    let left=n,at=0;for(const e of b){left-=_qcbNum(e.qty);if(left<0){at=_qcbAt(e);break;}}   // the oldest pieces are boxed first
    out.push({size:sz,qty,at,faults:_qcbFaultCap(_qcbFaultSum(b.map(e=>[e.faults,1]).concat(mine.map(it=>[it.faults,-1]))),qty)});
  });
  return out;
}
/* One line per thing on the dashboard: {where:'wait'|'open'|'sent', fbKey, po, code, name, size, qty, faults, at, days, carton, old, by, img} */
function qcbLines(pos,items,cartons,now){
  const byPo={},state={},out=[],add=l=>{l.days=qcbDays(l.at,now);out.push(l);};
  _qcbList(cartons).forEach(c=>{state[c._id]=c.status==='transferred'?'sent':'open';});
  _qcbList(items).forEach(it=>{
    if(it.poId&&!qcbIsOld(it))(byPo[it.poId]=byPo[it.poId]||[]).push(it);
    if(it.voided||!it.cartonId||!(_qcbNum(it.qty)>0))return;
    add({where:state[it.cartonId]||(it.transferred?'sent':'open'),po:it.poId||'',code:String(it.productCode||it.article||''),name:String(it.poName||''),size:String(it.size||''),qty:_qcbNum(it.qty),faults:_qcbList(it.faults),at:_qcbAt(it),carton:it.cartonId,old:qcbIsOld(it),by:it.assignedBy||''});
  });
  _qcbList(pos).forEach(p=>{
    if(!Array.isArray(p.qcDispositions)||!p.qcDispositions.length)return;
    qcbWaiting(p,byPo[p.id]).forEach(w=>add({where:'wait',fbKey:p.fbKey,flow:p.flow,po:p.id,code:String(p.code||''),name:String(p.name||''),size:w.size,qty:w.qty,faults:w.faults,at:w.at,carton:'',old:false,by:'',img:p.imgFront||''}));
  });
  return out;
}
/* The number on the tab: POs with B-stock that is not in a box. Before the boxes are read (js/qc-live.js reads them when the tab opens) a new-style PO's own counter says it; the older ones join then. */
function qcbTabCount(){
  const P=_qcbList(typeof allPOs!=='undefined'?allPOs:[]).filter(p=>_qcbList(p.qcDispositions).length);
  if(_bstockLoaded)return qcbLines(P,allBstockItems,allBstockCartons,Date.now()).filter(l=>l.where==='wait').map(l=>l.fbKey).filter((x,i,a)=>a.indexOf(x)===i).length;
  return P.filter(p=>p.flow===2&&_mapTotal(qcBstockBySize(p))>_mapTotal(p.bsBoxed)).length;
}
function qcbMatch(l,F){
  if(F.size&&l.size!==F.size)return false;
  if(F.age&&_qcbAgeKey(l.days)!==F.age)return false;
  if(F.fault&&!(F.fault==='-'?!l.faults.length:l.faults.some(x=>qcbFaultKey(x.f)===qcbFaultKey(F.fault))))return false;
  const q=String(F.q||'').trim().toLowerCase();if(!q)return true;
  const m=/^(.+)-(\w+)$/.exec(q),hay=[l.po,l.code,l.name,l.carton,l.old?'old stock':''].concat(l.faults.map(x=>x.f)).join(' ').toLowerCase();
  if(m&&l.code.toLowerCase()===m[1]&&l.size.toLowerCase()===qcbSize(m[2]).toLowerCase())return true;   // a piece's own barcode
  return q.split(/\s+/).every(w=>hay.indexOf(w)>-1||l.size.toLowerCase()===w);
}
// Pieces by article | size | fault | age -> [{key,name,wait,open,sent}], most first (sizes and ages in their own order)
function qcbTotals(lines,by){
  const m={},rows=[],put=(key,name,l,n)=>{if(!m[key]){m[key]={key,name,wait:0,open:0,sent:0};rows.push(m[key]);}m[key][l.where]+=n;};
  lines.forEach(l=>{
    if(by==='size')put(l.size,l.size||'No size',l,l.qty);
    else if(by==='age'){const a=QCB_AGES.find(x=>x[0]===_qcbAgeKey(l.days));put(a[0],a[1],l,l.qty);}
    else if(by==='fault'){if(!l.faults.length)put('-','No fault written',l,l.qty);l.faults.forEach(x=>put(qcbFaultKey(x.f),x.f,l,_qcbNum(x.n)));}
    else put(l.code||l.name,l.code||l.name||'No article',l,l.qty);
  });
  if(by==='size')return rows.sort((a,b)=>_bscCmpSize(a.key,b.key));
  if(by==='age')return rows.sort((a,b)=>a.key-b.key);
  const t=r=>r.wait+r.open+r.sent;
  return rows.sort((a,b)=>t(b)-t(a)||(a.name<b.name?-1:1));
}

/* ── old stock: what was scanned, and the sums ────────────────────────────────────────────────────────────────────────────────── */
const QCB_OLD_DAY=100,QCB_OLD_ALL=2000;
const QCB_SIZES=Object.freeze(['XXXS','XXS','XS','S','M','L','XL','2XL','3XL']);
// 'xxl' -> '2XL' (the PO's own spelling); '' when it is no size
function qcbSize(s){
  const t=String(s==null?'':s).trim().toUpperCase(),a={XXL:'2XL',XXXL:'3XL'}[t]||t;
  return QCB_SIZES.indexOf(a)>-1||(/^\d{2}$/.test(a)&&a>=20&&a<=50)?a:'';
}
// Every article the page knows: {CODE:name}, from the POs and the daily Shopify copy that the department has already read.
function qcbArticles(pos,shop){
  const out={};
  _qcbList(shop).forEach(r=>{const c=String(r.fbKey||r.id||'').toUpperCase();if(c)out[c]=String((r.product_titles||[])[0]||'');});
  _qcbList(pos).forEach(p=>{const c=String(p.code||'').trim().toUpperCase();if(c&&p.name)out[c]=String(p.name);});
  return out;
}
/* A scan or typed text -> {code,name,size,known} | {choices:[{code,name}],size} | {error}.
   'GST088-M', 'GST088 M', 'GST088' (size still to pick), or words of the article's name with or without a size at the end. */
function qcbOldParse(text,arts){
  const t=(typeof scbNormalise==='function'?scbNormalise(text):String(text||'')).trim(),up=t.toUpperCase();
  if(!t)return{error:'Scan the barcode, or type the article.'};
  if(arts[up]!==undefined)return{code:up,name:arts[up],size:'',known:true};
  const m=/^(.*\S)(?:\s*-\s*|\s+)([A-Za-z0-9]+)$/.exec(t),sz=m?qcbSize(m[2]):'',head=sz?m[1].replace(/[\s-]+$/,''):t,H=head.toUpperCase();
  if(arts[H]!==undefined)return{code:H,name:arts[H],size:sz,known:true};
  if(/^[A-Z]{2,6}-?\d{2,6}[A-Z0-9]{0,4}$/.test(H))return{code:H,name:'',size:sz,known:false};
  const words=head.toLowerCase().split(/\s+/),hit=Object.keys(arts).filter(c=>{const n=(c+' '+arts[c]).toLowerCase();return words.every(w=>n.indexOf(w)>-1);}).sort();
  if(hit.length===1)return{code:hit[0],name:arts[hit[0]],size:sz,known:true};
  if(hit.length)return{choices:hit.slice(0,8).map(c=>({code:c,name:arts[c]})),more:Math.max(0,hit.length-8),size:sz};
  return{error:'No article "'+t.slice(0,40)+'". Check the label, or type the code, like GST088-M.'};
}
function _qcbRep(it){const r=it.rep||{},again=_qcbNum(r.again),d1=_qcbNum(r.done1),d2=_qcbNum(r.done2);return{again,done1:d1,done2:d2,first:Math.max(0,_qcbNum(it.qty)-again-d1),second:Math.max(0,again-d2)};}
/* The sums of the old stock. A piece is COUNTED once, on the day it was first checked (records without `of`).
   -> {checked, good, bgrade, repair, today:{checked,good,bgrade,repair}, days:[[day,checked]]} */
function qcbOldSums(items,day){
  const z=()=>({checked:0,good:0,bgrade:0,repair:0}),A=z(),T=z(),days={};
  _qcbList(items).filter(it=>qcbIsOld(it)&&!it.voided).forEach(it=>{
    const n=_qcbNum(it.qty),today=it.day===day;
    if(!it.of){A.checked+=n;days[it.day]=(days[it.day]||0)+n;if(today)T.checked+=n;}
    if(it.result==='good'||it.result==='bgrade'){A[it.result]+=n;if(today)T[it.result]+=n;}
    if(it.result==='repair'){const r=_qcbRep(it);A.repair+=r.first+r.second;if(today)T.repair+=n;}
  });
  return Object.assign(A,{today:T,days:Object.keys(days).sort().reverse().map(d=>[d,days[d]])});
}
// The list for the warehouse: good pieces by article and size, one day or all -> [{code,name,sizes:{S:n},qty,last}]
function qcbOldGood(items,day){
  const m={},out=[];
  _qcbList(items).filter(it=>qcbIsOld(it)&&!it.voided&&it.result==='good'&&(!day||it.day===day)).forEach(it=>{
    const c=String(it.article||'');if(!m[c]){m[c]={code:c,name:String(it.poName||''),sizes:{},qty:0,last:0};out.push(m[c]);}
    m[c].sizes[it.size]=(m[c].sizes[it.size]||0)+_qcbNum(it.qty);m[c].qty+=_qcbNum(it.qty);m[c].last=Math.max(m[c].last,_qcbAt(it));
  });
  return out.sort((a,b)=>b.last-a.last);
}

/* ── old stock: writers ───────────────────────────────────────────────────────────────────────────────────────────────────────────
   One check = one bstock_items document:
     {id:'BSO-<ms>-<4>', src:'old', result:'good'|'repair'|'bgrade', article, productCode, poName (the article's name), size, qty, faults, day, at, u, assignedBy, assignedAt, ts, transferred:false}
     bgrade adds cartonId, cartonNo; repair adds rep:{again,done1,done2}, the pieces that went again and that came back from the first and second repair.
   A return from repair is a document of its own with of:<the repair's id>, round 1|2 and result 'good' | 'bgrade' | 'again'; the repair's rep moves in the same transaction, so two people cannot
   bring one piece back twice. There is never a poId. Shopify is not touched. */
function _qcbOldRec(id,b,now){
  return Object.assign({id,src:'old',result:b.result,article:b.code,productCode:b.code,poName:b.name||'',size:b.size,qty:b.qty},b.faults&&b.faults.length?{faults:b.faults}:{},
    {day:_qcbDay(now),at:now,u:session.u,assignedBy:session.name,assignedAt:new Date(now).toISOString(),ts:now,transferred:false},b.more||{});
}
/* Saves recs [{id,result,code,name,size,qty,faults,more}] at once. At most one of them is 'bgrade' and goes into carton ('__new__' or an open one).
   parent {id, step(rep)->rep | throws}: the repair they came back from. -> {already, carton} */
async function _qcbOldWrite(recs,carton,parent,now){
  const bg=recs.find(r=>r.result==='bgrade'),first=doc(db,'bstock_items',recs[0].id),pref=parent?doc(db,'bstock_items',parent.id):null;
  let out=null;
  const pre=async tx=>{
    const ex=await tx.get(first);if(ex&&ex.exists())return{already:true,carton:(ex.data()||{}).cartonId||''};
    if(!pref)return{};
    const ps=await tx.get(pref);if(!ps||!ps.exists())throw _qcRefusal('That repair is not there any more. Reload the page.');
    const p=ps.data()||{};if(p.voided)throw _qcRefusal('That repair was taken back. Nothing was saved.');
    return{rep:parent.step(_qcbRep(p))};
  };
  const put=(tx,m,cid)=>{
    const docs=recs.map(r=>{const d=_qcbOldRec(r.id,r,now);if(r===bg){d.cartonId=cid;d.cartonNo=cid;}return d;});
    docs.forEach(d=>tx.set(doc(db,'bstock_items',d.id),d));
    if(pref)tx.update(pref,{rep:m.rep});
    out={docs,rep:m.rep,carton:cid||''};
  };
  let cartonDoc=null;
  if(bg&&carton==='__new__'){
    const floor=await _ctnFloorNow(),iso=new Date(now).toISOString();
    try{
      const made=await _qcMint(()=>createWithNextId({field:'bstock_carton',collection:'bstock_cartons',floor,idFor:_ctnIdFor,
        build:(n,cid)=>({id:cid,no:n,status:'open',createdBy:session.name,createdAt:iso,ts:now,itemCount:1}),
        reads:async tx=>{const m=await pre(tx);if(m.already)throw Object.assign(_qcRefusal(''),{qcbAlready:m});return m;},
        writes:(tx,m)=>put(tx,m.pre,m.id)}));
      cartonDoc=Object.assign({},made.record,{_id:made.id});
    }catch(e){if(e&&e.qcbAlready)return e.qcbAlready;throw e;}
  }else{
    const inIt=bg?await _bstockFreshItems('cartonId',carton):[];
    if(inIt===null)throw _qcRefusal('Could not check carton '+carton+'. Nothing was saved. Check your connection and try again.');
    let was=null;
    await _qcTx(async tx=>{
      out=null;was=null;
      const cref=bg?doc(db,'bstock_cartons',carton):null,cs=cref?await tx.get(cref):null,m=await pre(tx);
      if(m.already){was=m;return;}
      if(cref){
        if(!cs||!cs.exists())throw _qcRefusal('Carton '+carton+' does not exist. Nothing was saved.');
        const c=cs.data()||{};
        if(c.status&&c.status!=='open')throw _qcRefusal('Carton '+carton+' was already sent out. Pick another carton or start a new one.');
        tx.update(cref,{itemCount:(typeof c.itemCount==='number'?c.itemCount:inIt.length)+1});
        cartonDoc={_id:carton,itemCount:(typeof c.itemCount==='number'?c.itemCount:inIt.length)+1};
      }
      put(tx,m,carton);
    });
    if(was)return was;
  }
  // the page's own copy; a live listener may have brought the documents already
  out.docs.forEach(d=>{if(!allBstockItems.some(x=>x._id===d.id))allBstockItems.push(Object.assign({},d,{_id:d.id}));});
  if(parent)_qcbLocalItem(parent.id,{rep:out.rep});
  if(cartonDoc){const c=allBstockCartons.find(x=>x._id===cartonDoc._id);if(c)c.itemCount=cartonDoc.itemCount;else allBstockCartons.push(cartonDoc);}
  return out;
}
function _qcbLocalItem(id,patch){const it=allBstockItems.find(x=>x&&x._id===id);if(it)Object.assign(it,patch);}
function _qcbMayBox(){return!_qcQaView()&&_qcStockWriter();}
window.qcbOldSave=async function(){
  if(_qcQaRefused()||_qcRoleRefused())return;
  const D=_qcbDr(),o=D.old,qty=_qcbWhole(o.qty);
  if(!o.code){showToast('Scan or type the article first.',true);return;}
  if(!o.size){showToast('Pick the size.',true);return;}
  if(!qty){showToast('How many pieces? Type a number.',true);return;}
  if(['good','repair','bgrade'].indexOf(o.result)<0){showToast('Pick what it is: good, repair or B grade.',true);return;}
  const F=qcbFaultsClean(o.result==='good'?[]:_qcbFaultsOf('o'),qty);if(F.error){showToast(F.error,true);return;}
  if(_qcOfflineRefused())return;
  if(!_qcBusyStart('oldsave'))return;
  try{
    const now=Date.now();if(!o.op){o.op='BSO-'+now+'-'+_qcRand4();_qcbKeep();}   // kept until it is saved: a second press finds the first
    const rec={id:o.op,result:o.result,code:o.code,name:o.name,size:o.size,qty,faults:F.faults,more:o.result==='repair'?{rep:{again:0,done1:0,done2:0}}:{}};
    const r=await _qcbOldWrite([rec],_qcbCartonPick(o.carton),null,now);
    const words={good:'back to stock',repair:'to repair',bgrade:'B grade, box '+r.carton}[o.result];
    D.old={qty:'1',carton:r.carton||o.carton};delete D.f.o;_qcbKeep();
    if(!r.already)await logActivity('Old stock checked',rec.code+' '+rec.size+'×'+qty+' '+words+' by '+session.name).catch(()=>{});
    showToast(r.already?'Already saved.':qty+' × '+rec.code+' '+rec.size+' saved: '+words+' ✓');
    _qcbPaintB();_qcbFocus('qcb-scan');
  }catch(e){_qcFailToast(e);}
  finally{_qcBusyEnd('oldsave');}
};
// Pieces of an old-stock repair that came back. round 1 | 2
window.qcbOldBack=async function(id,round){
  if(_qcQaRefused()||_qcRoleRefused())return;
  const it=allBstockItems.find(x=>x&&x._id===id);if(!it){showToast('That repair is not on this page. Reload and try again.',true);return;}
  const D=_qcbDr(),k=id+'|'+round,b=D.oback[k]||{},good=_qcbWhole(b.good),bad=_qcbWhole(b.bgrade),again=_qcbWhole(b.again),all=good+bad+again;
  if(!all){showToast('Type how many came back.',true);return;}
  const F=qcbFaultsClean(bad?_qcbFaultsOf('r|'+k):[],bad);if(F.error){showToast(F.error,true);return;}
  if(_qcOfflineRefused())return;
  if(!_qcBusyStart('oldback:'+k))return;
  try{
    const now=Date.now();if(!b.op){b.op='BSO-'+now+'-'+_qcRand4();_qcbKeep();}
    const base={code:it.article,name:it.poName,size:it.size},recs=[];
    [['good',good],['bgrade',bad],['again',again]].forEach(([result,qty])=>{if(qty)recs.push(Object.assign({id:recs.length?b.op+'-'+(recs.length+1):b.op,result,qty,faults:result==='bgrade'?F.faults:[],more:{of:id,round}},base));});
    const step=r=>{
      const left=round===2?r.second:r.first;
      if(round===2&&again)throw _qcRefusal('These pieces were already repaired twice. Now they are good or B grade.');
      if(all>left)throw _qcRefusal('Only '+left+' pieces are still out for this repair (you entered '+all+'). Someone may have just saved some.');
      return{again:r.again+again,done1:r.done1+(round===2?0:good+bad),done2:r.done2+(round===2?good+bad:0)};
    };
    const r=await _qcbOldWrite(recs,_qcbCartonPick(b.carton),{id,step},now);
    delete D.oback[k];delete D.f['r|'+k];_qcbKeep();
    if(!r.already)await logActivity('Old stock back from repair',it.article+' '+it.size+' good '+good+', B grade '+bad+', again '+again+' by '+session.name).catch(()=>{});
    showToast(r.already?'Already saved.':'Saved ✓'+(bad?' B grade in box '+r.carton+'.':''));
    _qcbPaintB();
  }catch(e){_qcFailToast(e);}
  finally{_qcBusyEnd('oldback:'+k);}
};
window.qcbOldUndo=async function(id){
  if(_qcQaRefused()||_qcRoleRefused())return;
  if(_qcOfflineRefused())return;
  if(!_qcBusyStart('oldundo:'+id))return;
  try{
    const now=Date.now(),ref=doc(db,'bstock_items',id);let done=null;
    await _qcTx(async tx=>{
      done=null;
      const s=await tx.get(ref);if(!s||!s.exists())throw _qcRefusal('That record is not there. Reload the page.');
      const e=s.data()||{};
      if(e.src!=='old')throw _qcRefusal('Only an old stock record can be taken back here.');
      if(e.voided)return;
      if(!qcbMayUndo(e,session.u,now))throw _qcRefusal('Only '+(e.assignedBy||'the person who saved it')+' on the same day, or Afnan, Ammar or Mustafa, can take this back.');
      if(e.cartonId){
        const c=await tx.get(doc(db,'bstock_cartons',e.cartonId));
        if(c&&c.exists()&&(c.data()||{}).status==='transferred')throw _qcRefusal('Box '+e.cartonId+' was already sent out, so this cannot be taken back.');
      }
      let rep=null;const pref=e.of?doc(db,'bstock_items',e.of):null;
      if(pref){
        const p=await tx.get(pref),r=_qcbRep(p&&p.exists()?p.data()||{}:{});
        rep={again:r.again,done1:r.done1,done2:r.done2};
        rep[e.result==='again'?'again':e.round===2?'done2':'done1']-=_qcbNum(e.qty);
        if(rep.again<rep.done2)throw _qcRefusal('Some of these pieces already came back from the second repair. Take that back first.');
      }else if(e.result==='repair'){
        const r=_qcbRep(e);if(r.again||r.done1||r.done2)throw _qcRefusal('Pieces of this repair already came back. Take those records back first.');
      }
      const patch={voided:true,voidedAt:now,voidedBy:session.u};
      tx.update(ref,patch);if(pref)tx.update(pref,{rep});
      done={e,patch,rep};
    });
    if(!done){showToast('Already taken back.');}
    else{
      _qcbLocalItem(id,done.patch);if(done.rep)_qcbLocalItem(done.e.of,{rep:done.rep});
      await logActivity('Old stock record taken back',done.e.article+' '+done.e.size+'×'+done.e.qty+' '+done.e.result+' by '+session.name).catch(()=>{});
      showToast('Taken back ✓');
    }
    _qcbPaintB();
  }catch(e){_qcFailToast(e);}
  finally{_qcBusyEnd('oldundo:'+id);}
};

/* ── what is typed and not saved ──────────────────────────────────────────────────────────────────────────────────────────────────
   Kept here and on the device (localStorage, per person, two days), so a repaint, another tab or a reload loses nothing. The fields are drawn from it.
   sort['PO|M']={rafu:'4',...}  back['<group>|1']={fixed,failed,again,op}  box['PO|M']={qty,carton}  old={...}  oback['<record>|1']={good,bgrade,again,carton,op}
   f[<editor key>]=[{f,n}]      Editor keys: s|PO|size|bucket, b|group|round, x|PO|size, o, r|record|round */
let _qcbD=null;
let _qcbDef={};         // the faults an editor starts from (what the group or the waiting pieces have)
let _qcbS={q:'',oq:'',size:'',fault:'',age:'',by:'article',n:{},list:'today',filters:false,pal:'',near:null,word:'',pick:null,carton:''};
function _qcbDr(){
  const u=(typeof session!=='undefined'&&session&&session.u)||'';
  if(_qcbD&&_qcbD.u===u)return _qcbD;
  let d=null;try{d=JSON.parse(localStorage.getItem('qcb_draft_'+u)||'null');}catch(e){}
  if(!d||!(Date.now()-d.at<2*86400000))d={};
  _qcbD={u,sort:d.sort||{},back:d.back||{},box:d.box||{},old:d.old||{qty:'1'},oback:d.oback||{},f:d.f||{},ty:d.ty||{}};
  return _qcbD;
}
function _qcbKeep(){try{localStorage.setItem('qcb_draft_'+_qcbD.u,JSON.stringify(Object.assign({at:Date.now()},_qcbD)));}catch(e){}}
function _qcbQtyOf(key){
  const p=key.split('|'),D=_qcbDr();
  if(p[0]==='s')return _qcbWhole((D.sort[p[1]+'|'+p[2]]||{})[p[3]]);
  if(p[0]==='b')return _qcbWhole((D.back[p[1]+'|'+p[2]]||{}).failed);
  if(p[0]==='x')return _qcbWhole((D.box[p[1]+'|'+p[2]]||{}).qty);
  if(p[0]==='r')return _qcbWhole((D.oback[p[1]+'|'+p[2]]||{}).bgrade);
  return _qcbWhole(D.old.qty);
}
// The faults of an editor as they stand now. An untouched number follows the pieces typed.
function _qcbFaultsOf(key){
  const q=_qcbQtyOf(key),d=_qcbDr().f[key];
  if(!d)return _qcbFaultCap(_qcbDef[key],q);
  return d.map(x=>x.auto?{f:x.f,n:q||1,auto:true}:x);
}
// For qcRecord (js/production.js): the faults of each bucket of one save -> {rafu:[...]} or {error}
function qcbSortTake(fbKey,size,entries){
  const out={};
  for(const e of entries){
    const d=_qcbDr().f['s|'+fbKey+'|'+size+'|'+e.kind];
    if(e.kind==='passed'||!d)continue;
    const F=qcbFaultsClean(d.map(x=>x.auto?{f:x.f,n:e.qty}:x),e.qty);if(F.error)return F;
    if(F.faults.length)out[e.kind]=F.faults;
  }
  return out;
}
function qcbSortDone(fbKey,size){const D=_qcbDr();delete D.sort[fbKey+'|'+size];QC_BUCKETS.forEach(b=>{const k='s|'+fbKey+'|'+size+'|'+b.key;delete D.f[k];delete D.ty[k];});_qcbKeep();}
// QC flow v1 asks one fault type for each group that did not pass: that of our labels, else the chosen one.
function qcbSortTypes(fbKey,size){const o={};QC_BUCKETS.forEach(b=>{const k='s|'+fbKey+'|'+size+'|'+b.key;if(b.key!=='passed')o[b.key]=qcbV1Fault(_qcbFaultsOf(k),_qcbDr().ty[k]);});return o;}
window.qcbWithPin=async(fn,fbKey)=>{const pin=await qcsPin();if(pin!==null)return window[fn](fbKey,pin?{pin}:{});};
// For bstockAssign: the faults of the pieces that go into the carton -> {faults} or {error}
function qcbBoxTake(po,size,qty){
  const key='x|'+po.fbKey+'|'+size,d=_qcbDr().f[key];
  if(d)return qcbFaultsClean(d.map(x=>x.auto?{f:x.f,n:qty}:x),qty);
  const w=qcbWaiting(po,allBstockItems.filter(it=>it&&it.poId===po.id)).find(x=>x.size===size);
  return{faults:_qcbFaultCap(w&&w.faults,qty)};
}
function qcbBoxDone(fbKey,size,carton){const D=_qcbDr();delete D.box[fbKey+'|'+size];delete D.f['x|'+fbKey+'|'+size];_qcbS.carton=carton;_qcbKeep();}

/* ── drawing: small parts ─────────────────────────────────────────────────────────────────────────────────────────────────────────
   Every field and button says what it does with data-qcb; one listener (at the end) runs it. */
const _qcbE=s=>_gpEsc(s);
function _qcbIcon(d){return'<svg class="qcb-i" viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';}
const _QCB_I=Object.freeze({ok:'M5 12l5 5L20 7',clock:'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4l3 2',warn:'M12 4L3 19h18zM12 10v4M12 16.500h.01',box:'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',out:'M4 12h15M13 6l6 6-6 6',repair:'M14 6a4 4 0 0 0-5 5l-5 5 3 3 5-5a4 4 0 0 0 5-5l-3 2-2-2z',scan:'M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9v6M12 9v6M16 9v6',plus:'M12 5v14M5 12h14',x:'M6 6l12 12M18 6L6 18',print:'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z',filter:'M4 6h16M7 12h10M10 18h4'});
function _qcbChip(tone,icon,text){return'<span class="qcb-chip qcb-'+tone+'">'+_qcbIcon(_QCB_I[icon])+'<span>'+_qcbE(text)+'</span></span>';}
function _qcbAge(days){return days>=QCB_LATE_DAYS?_qcbChip('warn','clock',_qcbDaysText(days)):'<span class="qcb-dim">'+_qcbDaysText(days)+'</span>';}
function _qcbFaultLook(f){
  const k=qcbFaultKey(f),x=QCB_FAULTS.find(y=>qcbFaultKey(y.f)===k);if(x)return x;
  let h=0;for(const c of k)h=(h*31+c.charCodeAt(0))%360;return{h,i:_QCB_ICON_NEW};
}
function _qcbFault(f,inner,tag){const L=_qcbFaultLook(f);return'<'+(tag||'span')+' class="qcb-f" style="--h:'+L.h+'"'+(tag==='button'?' type="button" '+inner:'')+'>'+_qcbIcon(L.i)+'<span class="qcb-fw">'+_qcbE(f)+'</span>'+(tag==='button'?'':inner||'')+'</'+(tag||'span')+'>';}
function _qcbFaultRow(list,none){return'<span class="qcb-fs">'+(_qcbList(list).map(x=>_qcbFault(x.f,'<b>'+_qcbNum(x.n)+'</b>')).join('')||'<span class="qcb-dim">'+(none||'No fault written')+'</span>')+'</span>';}
function _qcbBtn(act,args,text,o){o=o||{};return'<button type="button" class="qcb-btn'+(o.cls?' '+o.cls:'')+'" data-qcb="'+act+'"'+Object.keys(args||{}).map(k=>' data-'+k+'="'+_qcbE(args[k])+'"').join('')+(o.id?' id="'+o.id+'"':'')+(o.pressed!==undefined?' aria-pressed="'+!!o.pressed+'"':'')+(o.label?' aria-label="'+_qcbE(o.label)+'"':'')+(o.off?' disabled':'')+'>'+(o.icon?_qcbIcon(_QCB_I[o.icon]):'')+'<span>'+_qcbE(text)+'</span></button>';}
function _qcbToggle(act,args,text,on){return _qcbBtn(act,args,text,{cls:'qcb-tog',pressed:on,icon:on?'ok':''});}
function _qcbNumber(id,label,args,value,max){return'<label class="qcb-num" for="'+id+'"><span>'+label+'</span><input id="'+id+'" type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="0" value="'+_qcbE(value||'')+'" data-qcb="num"'+Object.keys(args).map(k=>' data-'+k+'="'+_qcbE(args[k])+'"').join('')+(max?' aria-describedby="'+id+'-m"':'')+'></label>';}
const _qcbId=s=>String(s).replace(/[^A-Za-z0-9]+/g,'-');

/* The fault editor: the chosen faults with their numbers, "Add fault", and the open list of labels with a box for a new one. */
function _qcbEditor(key){return'<div class="qcb-ed" id="qcb-ed-'+_qcbId(key)+'">'+_qcbEditorIn(key)+'</div>';}
function _qcbEditorIn(key){
  const fs=_qcbFaultsOf(key),open=_qcbS.pal===key,q=_qcbQtyOf(key);
  let h='<div class="qcb-fs">'+fs.map((x,i)=>_qcbFault(x.f,'<input class="qcb-fn" type="text" inputmode="numeric" maxlength="5" value="'+_qcbE(x.n)+'" data-qcb="fnum" data-k="'+_qcbE(key)+'" data-i="'+i+'" aria-label="Pieces with '+_qcbE(x.f)+'"><button type="button" class="qcb-fx" data-qcb="fdrop" data-k="'+_qcbE(key)+'" data-i="'+i+'" aria-label="Take '+_qcbE(x.f)+' off">'+_qcbIcon(_QCB_I.x)+'</button>')).join('');
  h+=_qcbBtn('fopen',{k:key},open?'Close the list':fs.length?'Another fault':'Add fault',{icon:open?'x':'plus',cls:'qcb-small',pressed:open,id:'qcb-fo-'+_qcbId(key)})+'</div>';
  const over=fs.find(x=>_qcbNum(x.n)>q);
  if(q&&over)h+='<p class="qcb-warnline" role="alert">'+_qcbIcon(_QCB_I.warn)+'<span>"'+_qcbE(over.f)+'" is on more pieces than there are ('+q+').</span></p>';
  else if(q&&!fs.length)h+='<p class="qcb-warnline">'+_qcbIcon(_QCB_I.warn)+'<span>No fault chosen yet.</span></p>';
  if(q&&/^[bs]\|/.test(key)&&qcsV1())h+=_qcbTypeHTML(key,fs);
  if(open){
    const chosen=fs.map(x=>qcbFaultKey(x.f));
    h+='<div class="qcb-pal"><div class="qcb-fs">'+qcbFaultLabels(allPOs,allBstockItems).filter(f=>chosen.indexOf(qcbFaultKey(f))<0).map(f=>_qcbFault(f,'data-qcb="fadd" data-k="'+_qcbE(key)+'" data-v="'+_qcbE(f)+'"','button')).join('')+'</div>'
      +'<div class="qcb-new"><input id="qcb-fnew" type="search" maxlength="'+QCB_FAULT_MAX+'" placeholder="Another word for it" aria-label="Type a new fault" value="'+_qcbE(_qcbS.word)+'" data-qcb="fword" data-k="'+_qcbE(key)+'">'+_qcbBtn('fnew',{k:key},'Add',{cls:'qcb-small'})+'</div>';
    const N=_qcbS.near;
    if(N)h+='<div class="qcb-near" role="status"><span>Did you mean</span>'+N.near.map(f=>_qcbFault(f,'data-qcb="fadd" data-k="'+_qcbE(key)+'" data-v="'+_qcbE(f)+'"','button')).join('')+'<span>?</span>'+_qcbBtn('fadd',{k:key,v:N.word},'No, add "'+N.word+'"',{cls:'qcb-small'})+'</div>';
    h+='</div>';
  }
  return h;
}
// The fault type of QC flow v1 under the faults of a failed repair: said when our label has one, asked when not. The chosen one is the first option, as in _qcbCarton.
function _qcbTypeHTML(key,fs){
  const t=qcbV1Type(fs);if(t)return'<p class="qcb-dim">Counts as: '+QCB_V1_WORDS[t]+'</p>';
  const v=_qcbDr().ty[key]||'other',all=[v].concat(QCF_FAULT_TYPES.filter(x=>x!==v)),id='qcb-ty-'+_qcbId(key);
  return'<label class="qcb-num qcb-sel" for="'+id+'"><span>What kind of fault is it?</span><select id="'+id+'" data-qcb="ftype" data-k="'+_qcbE(key)+'">'+all.map(x=>'<option value="'+x+'">'+_qcbE(QCB_V1_WORDS[x]||x)+'</option>').join('')+'</select></label>'+(fs.length?'':'<p class="qcb-dim">If it is Other, add the fault in words above.</p>');
}
// An open carton for the pieces. The chosen one is always the FIRST option: js/qc-dept.js holds back live updates while a select stands on a later one.
function _qcbCartonPick(v){
  const open=allBstockCartons.filter(c=>c&&c.status!=='transferred').sort((a,b)=>(b.no||0)-(a.no||0)).map(c=>c._id);
  return[v,_qcbS.carton].find(x=>x==='__new__'||open.indexOf(x)>-1)||open[0]||'__new__';   // nothing chosen: the newest open box
}
function _qcbCarton(id,args,value){
  const v=_qcbCartonPick(value),all=allBstockCartons.filter(c=>c&&c.status!=='transferred').sort((a,b)=>(b.no||0)-(a.no||0)).map(c=>[c._id,'Box '+c.id]).concat([['__new__','New box']]);
  all.sort((a,b)=>(b[0]===v)-(a[0]===v));
  return'<label class="qcb-num qcb-sel" for="'+id+'"><span>Box</span><select id="'+id+'" data-qcb="carton"'+Object.keys(args).map(k=>' data-'+k+'="'+_qcbE(args[k])+'"').join('')+'>'+all.map(o=>'<option value="'+_qcbE(o[0])+'">'+_qcbE(o[1])+'</option>').join('')+'</select></label>';
}
function _qcbMore(list,n,key,one){const cap=_qcbS.n[key]||25;return list.length>cap?'<p class="qcb-more"><span class="qcb-dim">Showing '+cap+' of '+list.length+'</span>'+_qcbBtn('more',{k:key},'Show 25 more',{cls:'qcb-small'})+'</p>':'';}
const _qcbCap=key=>_qcbS.n[key]||25;
function _qcbImg(src){return src?'<img class="qcb-img" src="'+_qcbE(typeof phqcSized==='function'?phqcSized(src)||src:src)+'" alt="" loading="lazy">':'';}
const _qcbKind=k=>(QC_BUCKETS.find(b=>b.key===k)||{label:k}).label;

/* ── drawing: sorting and repairs of a new-style PO (called by _renderQCDetail, js/production.js) ─────────────────────────────── */
function qcbLostNote(po){const l=qcsLostText(_qcLost(po));return l.length?'<section class="qcb-card"><h2>Lost</h2>'+l.map(t=>'<p class="qcb-warnline">'+_qcbIcon(_QCB_I.warn)+'<span>'+_qcbE(t)+'. Nobody waits for them.</span></p>').join('')+'</section>':'';}
function qcbSortCard(po,pend){
  const may=_qcCanRecord(),sizes=PO_FLOW_SIZES.filter(s=>pend[s]>0);
  if(!qcPendingTotal(po))sizes.length=0;
  if(_qcSize&&sizes.indexOf(_qcSize)<0)_qcSize='';
  if(!_qcSize&&sizes.length)_qcSize=sizes[0];
  const open=_qcLost(po).open;let h='<section class="qcb-card"><h2>Sort the pieces</h2>'+(open&&sizes.length?'<p class="qcb-dim">'+qcPendingTotal(po)+' to sort in all. The sizes below still hold '+open+' that are lost, because nobody wrote their size.</p>':'');
  if(sizes.length&&qcsIsDye(po)&&!sizes.some(s=>qcsPassRoom(po,s)))h+='<p class="qcb-warnline">'+_qcbIcon(_QCB_I.clock)+'<span>Garment dye PO: pieces can pass only after they are counted again after the dye. Repair and B-stock can be saved now.</span></p>';
  if(!sizes.length)h+='<p class="qcb-dim">Every piece that came is sorted.</p>';
  else if(!may)h+='<p class="qcb-dim">Waiting: '+sizes.map(s=>s+' '+pend[s]).join(', ')+'. You can look, but not save here.</p>';
  else{
    const sz=_qcSize,d=_qcbDr().sort[po.fbKey+'|'+sz]||{};
    h+='<div class="qcb-row">'+sizes.map(s=>'<button type="button" class="qcb-btn qcb-tog" aria-pressed="'+(s===sz)+'" data-qcb="size" data-v="'+s+'">'+(s===sz?_qcbIcon(_QCB_I.ok):'')+'<span><b>'+s+'</b> '+pend[s]+' to sort</span></button>').join('')+'</div><div class="qcb-buckets">';
    QC_BUCKETS.forEach(b=>{
      const q=_qcbWhole(d[b.key]);
      h+='<div class="qcb-bucket'+(q?' on':'')+'" id="qcb-bk-'+b.key+'">'+_qcbNumber('qc-in-'+b.key,_qcbE(b.label),{s:'sort',k:po.fbKey+'|'+sz,v:b.key,p:pend[sz]},d[b.key])+(b.key==='passed'?'':'<div class="qcb-bf">'+_qcbEditor('s|'+po.fbKey+'|'+sz+'|'+b.key)+'</div>')+'</div>';
    });
    const L=_qcbSortLeft(pend[sz],d);
    h+='</div><div class="qcb-foot"><span id="qcb-left" class="'+L.cls+'" role="status">'+L.text+'</span><button type="button" class="qcb-btn qcb-main" id="qc-record-btn" data-qcb="sortsave" data-k="'+_qcbE(po.fbKey)+'"'+(L.ok?'':' disabled')+'>Save size '+sz+'</button></div>';
  }
  return h+'</section>';
}
function _qcbSortLeft(pend,d){
  const sum=QC_BUCKETS.reduce((a,b)=>a+_qcbWhole(d[b.key]),0),rem=pend-sum;
  return{ok:sum>0&&rem>=0,cls:rem<0?'qcb-badline':'',text:rem<0?(-rem)+' too many: only '+pend+' to sort':rem===0?'All '+pend+' sorted':rem+' still to sort'};
}
function qcbRepairCard(po){
  const may=_qcCanRecord()&&!qcbFixNo(session.u),now=Date.now(),D=_qcbDr(),G=qcsRepairs(po).filter(g=>g.open>0),n=G.reduce((a,g)=>a+g.open,0);
  let h='<section class="qcb-card"><h2>In repair <span class="qcb-dim">'+n+' piece'+(n===1?'':'s')+'</span></h2>';
  if(!G.length)h+='<p class="qcb-dim">Nothing is out for repair.</p>';
  G.forEach(g=>[1,2].forEach(round=>{
    const left=round===2?g.second:g.more;if(!left)return;
    const k=g.id+'|'+round,d=D.back[k]||{},id=_qcbId(k),days=qcbDays(round===2?g.againAt:g.at,now),fkey='b|'+k;
    _qcbDef[fkey]=g.faults;
    h+='<div class="qcb-group"><div class="qcb-gh"><b class="qcb-size">'+_qcbE(g.size)+'</b><b>'+left+' pcs</b><span>'+_qcbE(_qcbKind(g.kind))+'</span>'+_qcbChip(round===2?'warn':'plain','repair',round===2?'Second repair, the last one':'First repair')+_qcbAge(days)+(g.mended?_qcbChip('ok','ok',g.mended+' repaired, in the dye lot'):'')+'</div>'+_qcbFaultRow(_qcbFaultCap(g.faults,left));
    if(may){
      const a={s:'back',k};
      h+='<div class="qcb-form">'+_qcbNumber('qcb-fx-'+id,'Fixed',Object.assign({v:'fixed'},a),d.fixed)+_qcbNumber('qcb-bs-'+id,'B-stock',Object.assign({v:'failed'},a),d.failed)+(round===1?_qcbNumber('qcb-ag-'+id,'Repair again',Object.assign({v:'again'},a),d.again):'')
        +_qcbBtn('backsave',{po:po.fbKey,k,size:g.size},'Save',{cls:'qcb-main'})+'</div><div id="qcb-bf-'+id+'"'+(_qcbWhole(d.failed)?'':' hidden')+'><p class="qcb-lab">Faults of the B-stock pieces</p>'+_qcbEditor(fkey)+'</div>';
    }
    if(round===2)g.again.forEach(e=>{h+='<p class="qcb-note"><span class="qcb-dim">'+_qcbNum(e.qty)+' sent again '+_qcbE(_bscStampText(e.at))+' by '+_qcbE(e.byName||e.by)+'</span>'+(may&&qcbMayUndo(e,session.u,now)&&g.second>=_qcbNum(e.qty)?_qcbBtn('againundo',{po:po.fbKey,id:e.id},'Take back',{cls:'qcb-small'}):'')+'</p>';});
    h+='</div>';
  }));
  const R=qcsV1()?qcbV1Results(po):[];
  if(R.length)h+='<h3 class="qcb-lab">Came back from repair</h3>'+R.slice(0,_qcbCap('fixed')).map(e=>'<p class="qcb-note"><b class="qcb-size">'+_qcbE(e.size)+'</b> <b>'+e.qty+'</b> '+(e.kind==='rework_to_barcode'?'fixed':'to B-stock')+' <span class="qcb-dim">'+_qcbE(_bscStampText(e.at))+' by '+_qcbE(e.by)+'</span>'
    +(may&&!qcwVoidWho({by:e.u,at:e.at},session.u,now)?_qcbBtn('fixundo',{po:po.fbKey,id:e.entry},'Take back',{cls:'qcb-small',label:'Take back '+e.qty+' '+e.size}):'')+'</p>').join('')+_qcbMore(R,0,'fixed');
  return h+'</section>';
}

/* ── drawing: the B-stock tab ─────────────────────────────────────────────────────────────────────────────────────────────────── */
const _QCB_VIEWS=Object.freeze([['unassigned','To box','wait'],['cartons','Open boxes','open'],['sent','Sent out','sent'],['old','Old stock check','']].map(Object.freeze));
function _qcbFilter(){return{q:_bstockTab==='old'?'':_qcbS.q,size:_qcbS.size,fault:_qcbS.fault,age:_qcbS.age};}
function qcbRender(){
  const now=Date.now(),all=qcbLines(typeof allPOs!=='undefined'?allPOs:[],allBstockItems,allBstockCartons,now),n=w=>all.reduce((a,l)=>a+(l.where===w?l.qty:0),0),S=qcbOldSums(allBstockItems,_qcbDay(now)),old=_bstockTab==='old';
  const sub={unassigned:n('wait')+' pcs',cartons:n('open')+' pcs',sent:n('sent')+' pcs',old:S.today.checked+' of '+QCB_OLD_DAY+' today'};
  return'<div class="grvy-studio qcb"><h1 class="qcb-title">B-stock</h1>'
    +'<div class="qcb-scan"><label for="qcb-scan">'+_qcbIcon(_QCB_I.scan)+'<span class="qcb-sr">'+(old?'Scan or type the article and size':'Search or scan')+'</span></label><input id="qcb-scan" type="search" autocomplete="off" spellcheck="false" data-qcb="scan" placeholder="'+(old?'Scan a piece, or type GST088-M or a name':'Search or scan: article, PO, box, fault')+'" value="'+_qcbE(old?_qcbS.oq:_qcbS.q)+'"></div>'
    +'<div class="qcb-views" role="group" aria-label="What to show">'+_QCB_VIEWS.map(v=>'<button type="button" class="qcb-view" aria-pressed="'+(v[0]===_bstockTab)+'" data-qcb="view" data-v="'+v[0]+'"><span>'+v[1]+'</span><b>'+sub[v[0]]+'</b></button>').join('')+'</div>'
    +'<div id="bstock-tab-content">'+_qcbViewHTML(all,now)+'</div></div>';
}
function _qcbViewHTML(all,now){
  if(_bstockTab==='old')return _qcbOldHTML(now);
  const v=_QCB_VIEWS.find(x=>x[0]===_bstockTab)||_QCB_VIEWS[0],F=_qcbFilter(),hit=all.filter(l=>qcbMatch(l,F)),mine=hit.filter(l=>l.where===v[2]);
  return _qcbFilterHTML(all)+'<div class="qcb-two"><div class="qcb-list">'+(v[2]==='wait'?_qcbWaitHTML(mine):qcbCartonsHTML(v[2],mine))+'</div><aside class="qcb-side">'+_qcbTotalsHTML(hit)+'</aside></div>';
}
function _qcbFilterHTML(all){
  const on=[_qcbS.size,_qcbS.fault,_qcbS.age].filter(Boolean).length,open=_qcbS.filters||on>0;
  let h='<div class="qcb-row qcb-fbar">'+_qcbBtn('filters',{},'Filter'+(on?' ('+on+')':''),{icon:'filter',pressed:open,cls:'qcb-small'})+(on||_qcbS.q?_qcbBtn('clear',{},'Show all',{icon:'x',cls:'qcb-small'}):'')+'</div>';
  if(!open)return h;
  const uniq=a=>a.filter((x,i)=>x&&a.indexOf(x)===i),row=(name,kind,list)=>'<div class="qcb-frow"><span class="qcb-lab">'+name+'</span><div class="qcb-row">'+list.map(o=>_qcbToggle('filter',{f:kind,v:o[0]},o[1],_qcbS[kind]===o[0])).join('')+'</div></div>';
  const faults=qcbTotals(all,'fault').map(r=>[r.key==='-'?'-':r.name,r.name]);
  return h+'<div class="qcb-card qcb-filters">'+row('Size','size',uniq(all.map(l=>l.size)).sort(_bscCmpSize).map(s=>[s,s]))+row('Waiting','age',QCB_AGES.map(a=>[a[0],a[1]]))+row('Fault','fault',faults.slice(0,24))+'</div>';
}
function _qcbTotalsHTML(hit){
  const by=_qcbS.by,rows=qcbTotals(hit,by),key='tot'+by,c=n=>'<td>'+(n||'<span class="qcb-dim">0</span>')+'</td>';
  return'<section class="qcb-card"><h2>Totals</h2><div class="qcb-row">'+[['article','Article'],['size','Size'],['fault','Fault'],['age','Age']].map(x=>_qcbToggle('by',{v:x[0]},x[1],by===x[0])).join('')+'</div>'
    +(rows.length?'<table class="qcb-table"><thead><tr><th scope="col">'+{article:'Article',size:'Size',fault:'Fault',age:'Age'}[by]+'</th><th scope="col">To box</th><th scope="col">In boxes</th><th scope="col">Sent</th></tr></thead><tbody>'+rows.slice(0,_qcbCap(key)).map(r=>'<tr><th scope="row">'+(by==='fault'&&r.key!=='-'?_qcbFault(r.name):_qcbE(r.name))+'</th>'+c(r.wait)+c(r.open)+c(r.sent)+'</tr>').join('')+'</tbody></table>'+_qcbMore(rows,0,key):'<p class="qcb-dim">Nothing here.</p>')
    +(by==='fault'?'<p class="qcb-dim">A piece with two faults is in two lines.</p>':'')+'</section>';
}
function _qcbNone(all,text){return'<p class="qcb-empty">'+(_qcbS.q||_qcbS.size||_qcbS.fault||_qcbS.age?'Nothing found. '+_qcbBtn('clear',{},'Show all',{cls:'qcb-small'}):text)+'</p>';}
function _qcbWaitHTML(lines){
  if(!lines.length)return _qcbNone(lines,'No B-stock is waiting. Pieces that QC marks as B-stock come here to be boxed.');
  const may=_qcbMayBox(),D=_qcbDr(),by={},pos=[];
  lines.slice().sort((a,b)=>a.at-b.at).forEach(l=>{if(!by[l.fbKey]){by[l.fbKey]=[];pos.push(l.fbKey);}by[l.fbKey].push(l);});
  return pos.slice(0,_qcbCap('wait')).map(fb=>{
    const L=by[fb].sort((a,b)=>_bscCmpSize(a.size,b.size)),p=L[0];
    return'<section class="qcb-card"><div class="qcb-ph">'+_qcbImg(p.img)+'<div><h2>'+_qcbE(p.name||p.code||p.po)+'</h2><p class="qcb-dim">'+_qcbE(p.po)+' · '+_qcbE(p.code)+'</p></div></div>'+L.map(l=>{
      const k=fb+'|'+l.size,d=D.box[k]=D.box[k]||{},fkey='x|'+k,two=l.flow===2;
      if(d.qty===undefined||d.auto){d.qty=String(l.qty);d.auto=true;}   // filled with all that wait, until a person types a number
      _qcbDef[fkey]=l.faults;
      const ed=_qcbS.edit===fkey||!!D.f[fkey];
      return'<div class="qcb-line"><div class="qcb-gh"><b class="qcb-size">'+_qcbE(l.size)+'</b><b>'+l.qty+' pcs</b>'+_qcbAge(l.days)+(ed?'':_qcbFaultRow(l.faults))+'</div>'
        +(may?'<div class="qcb-form">'+_qcbNumber('bs-qty-'+fb+'-'+l.size,'Pieces',{s:'box',k,v:'qty'},d.qty)+_qcbCarton('bs-carton-'+fb+'-'+l.size,{s:'box',k},d.carton)+_qcbBtn('box',{po:fb,size:l.size},'Put in box',{cls:'qcb-main',icon:'box'})+(two&&!ed?_qcbBtn('boxedit',{k:fkey},'Change faults',{cls:'qcb-small'}):'')+'</div>'+(two&&ed?_qcbEditor(fkey):''):'')+'</div>';
    }).join('')+'</section>';
  }).join('')+_qcbMore(pos,0,'wait');
}
// The boxes of one state ('open' | 'sent'); lines = the lines that match the search (all of them when left out)
function qcbCartonsHTML(where,lines){
  const F=_qcbFilter(),plain=!F.size&&!F.fault&&!F.age&&!F.q,all=qcbLines([],allBstockItems,allBstockCartons,Date.now()),hit=lines||all.filter(l=>l.where===where),q=String(F.q||'').trim().toLowerCase();
  const list=allBstockCartons.filter(c=>c&&(c.status==='transferred'?'sent':'open')===where&&(plain||hit.some(l=>l.carton===c._id)||(q&&String(c.id).toLowerCase()===q))).sort((a,b)=>(b.no||0)-(a.no||0));
  if(!list.length)return _qcbNone(list,where==='open'?'No open box. Put B-stock in a box first.':'No box was sent out yet.');
  const may=_qcbMayBox(),now=Date.now();
  return list.slice(0,_qcbCap(where)).map(c=>{
    const items=all.filter(l=>l.carton===c._id),tot=items.reduce((a,l)=>a+l.qty,0),sent=where==='sent',id=_qcbE(c._id);
    return'<section class="qcb-card qcb-carton"><div class="qcb-gh"><h2 class="bsc-box"><span class="bsc-boxlabel">Box</span> <span class="bsc-boxno">'+_qcbE(c.id)+'</span></h2>'+(sent?_qcbChip('ok','ok','Sent out'+(c.transferredAt?' '+_bscStampText(Date.parse(c.transferredAt)).split(' ').slice(0,2).join(' '):'')):_qcbChip('warn','clock','Open, '+(c.createdAt?_qcbDaysText(qcbDays(Date.parse(c.createdAt),now)):'not sent')))+'<b>'+tot+' pcs</b></div>'
      +(items.length?'<ul class="qcb-items">'+items.map(l=>'<li><b class="qcb-size">'+_qcbE(l.size)+'</b><b>'+l.qty+'</b><span class="qcb-art"><b>'+_qcbE(l.code)+'</b> '+_qcbE(l.name)+'<span class="qcb-dim">'+(l.old?'Old stock':_qcbE(l.po))+(l.by?' · '+_qcbE(l.by):'')+'</span></span>'+_qcbFaultRow(l.faults)+'</li>').join('')+'</ul>':'<p class="qcb-dim">This box is empty.</p>')
      +'<div class="qcb-row"><button type="button" class="qcb-btn" onclick="window.bstockPrintCarton(\''+id+'\')">'+_qcbIcon(_QCB_I.print)+'<span>Print PDF (box '+_qcbE(c.id)+')</span></button>'+(!sent&&may&&items.length?'<button type="button" class="qcb-btn qcb-main" onclick="window.bstockTransferCarton(\''+id+'\')">'+_qcbIcon(_QCB_I.out)+'<span>Send the box out</span></button>':'')+'</div></section>';
  }).join('')+_qcbMore(list,0,where);
}

/* ── drawing: old stock ───────────────────────────────────────────────────────────────────────────────────────────────────────── */
function _qcbArts(){let shop=[];try{const g=typeof phGet==='function'?phGet('shopimg'):null;shop=g&&g.ok?g.rows:[];}catch(e){}return qcbArticles(typeof allPOs!=='undefined'?allPOs:[],shop);}
const _QCB_RESULTS=Object.freeze([['good','Good','Back to stock','ok'],['repair','Repair','Stays open until it comes back','repair'],['bgrade','B grade','Goes into a box','box']].map(Object.freeze));
function _qcbOldFormHTML(){
  const o=_qcbDr().old,P=_qcbS.pick;
  let h='<section class="qcb-card" id="qcb-oldform"><h2>Check a piece</h2>';
  if(P)h+='<p class="qcb-lab">Which one?</p><div class="qcb-row">'+P.choices.map(c=>_qcbBtn('oldart',{v:c.code,n:c.name,size:P.size},c.code+(c.name?' '+c.name:''),{})).join('')+'</div>'+(P.more?'<p class="qcb-dim">'+P.more+' more. Type more of the name.</p>':'');
  if(!o.code)return h+(P?'':'<p class="qcb-empty">Scan the barcode on the piece, or type the article and size in the box above.</p>')+'</section>';
  h+='<div class="qcb-gh"><b class="qcb-bigcode">'+_qcbE(o.code)+'</b><span>'+_qcbE(o.name||'')+'</span>'+(o.known===false?_qcbChip('warn','warn','Not in the article list: check the label'):'')+'</div>';
  const waist=/^\d\d$/.test(o.size||''),sizes=waist?[o.size]:QCB_SIZES;
  h+='<p class="qcb-lab">Size</p><div class="qcb-row">'+sizes.map(s=>_qcbToggle('oldset',{f:'size',v:s},s,o.size===s)).join('')+'</div>'
    +'<div class="qcb-form">'+_qcbNumber('qcb-oldqty','Pieces',{s:'old',k:'',v:'qty'},o.qty)+'</div>'
    +'<p class="qcb-lab">What is it?</p><div class="qcb-res">'+_QCB_RESULTS.map(r=>'<button type="button" class="qcb-btn qcb-tog" aria-pressed="'+(o.result===r[0])+'" data-qcb="oldset" data-f="result" data-v="'+r[0]+'">'+_qcbIcon(_QCB_I[r[3]])+'<span><b>'+r[1]+'</b><small>'+r[2]+'</small></span></button>').join('')+'</div>';
  if(o.result&&o.result!=='good')h+='<p class="qcb-lab">What is wrong?</p>'+_qcbEditor('o');
  if(o.result==='bgrade')h+='<div class="qcb-form">'+_qcbCarton('qcb-oldcarton',{s:'old',k:''},o.carton)+'</div>';
  return h+'<div class="qcb-foot">'+_qcbBtn('oldclear',{},'Clear',{})+_qcbBtn('oldsave',{},'Save',{cls:'qcb-main'})+'</div></section>';
}
function _qcbOldHTML(now){
  const S=qcbOldSums(allBstockItems,_qcbDay(now)),T=S.today,pct=Math.min(100,Math.round(T.checked/QCB_OLD_DAY*100)),may=_qcbMayBox(),list=_qcbS.list,rows=_qcbList(allBstockItems).filter(it=>qcbIsOld(it));
  const three=x=>'<dl class="qcb-dl">'+[['Good, back to stock',x.good],['Repair',x.repair],['B grade',x.bgrade]].map(r=>'<div><dt>'+r[0]+'</dt><dd>'+r[1]+'</dd></div>').join('')+'</dl>';
  let h='<div class="qcb-two"><div class="qcb-list">'+(may?_qcbOldFormHTML():'<p class="qcb-empty">You can look, but not save here.</p>')
    +'<section class="qcb-card"><div class="qcb-row">'+[['today','Today'],['repair','In repair'],['good','Back to stock'],['all','All records']].map(x=>_qcbToggle('oldlist',{v:x[0]},x[1]+(x[0]==='repair'&&S.repair?' ('+S.repair+')':''),list===x[0])).join('')+'</div>'+(list==='repair'?_qcbOldRepairs(rows,may,now):list==='good'?_qcbOldGoodHTML():_qcbOldLog(rows.filter(it=>list==='all'||it.day===_qcbDay(now)),may,now))+'</section></div>';
  return h+'<aside class="qcb-side"><section class="qcb-card"><h2>Today</h2><p class="qcb-big">'+T.checked+' <span class="qcb-dim">of '+QCB_OLD_DAY+' pieces</span></p><div class="qcb-bar" role="progressbar" aria-label="Pieces checked today" aria-valuemin="0" aria-valuemax="'+QCB_OLD_DAY+'" aria-valuenow="'+Math.min(QCB_OLD_DAY,T.checked)+'"><i style="width:'+pct+'%"></i></div>'
    +(T.checked>=QCB_OLD_DAY?_qcbChip('ok','ok','Done for today'):'')+three(T)+'</section><section class="qcb-card"><h2>All together</h2><p class="qcb-big">'+S.checked+' <span class="qcb-dim">of about '+QCB_OLD_ALL.toLocaleString('en-US')+' pieces</span></p>'+three(S)
    +(S.days.length?'<table class="qcb-table"><thead><tr><th scope="col">Day</th><th scope="col">Checked</th></tr></thead><tbody>'+S.days.slice(0,7).map(d=>'<tr><th scope="row">'+_qcbE(_bscStampText(Date.parse(d[0])).split(' ').slice(0,2).join(' '))+'</th><td>'+d[1]+'</td></tr>').join('')+'</tbody></table>':'')+'</section></aside></div>';
}
function _qcbOldRepairs(rows,may,now){
  const D=_qcbDr(),open=[];
  rows.filter(it=>it.result==='repair'&&!it.voided).forEach(it=>{const r=_qcbRep(it);if(r.first)open.push([it,1,r.first]);if(r.second)open.push([it,2,r.second]);});
  if(!open.length)return'<p class="qcb-empty">No old stock is out for repair.</p>';
  open.sort((a,b)=>_qcbAt(a[0])-_qcbAt(b[0]));
  return open.slice(0,_qcbCap('orep')).map(([it,round,left])=>{
    const k=it._id+'|'+round,d=D.oback[k]||{},id=_qcbId(k),fkey='r|'+k,a={s:'oback',k},bad=_qcbWhole(d.bgrade);
    const from=round===2?rows.filter(x=>x.of===it._id&&x.result==='again'&&!x.voided).reduce((m,x)=>Math.max(m,_qcbAt(x)),0):_qcbAt(it);
    _qcbDef[fkey]=it.faults;
    return'<div class="qcb-group"><div class="qcb-gh"><b class="qcb-size">'+_qcbE(it.size)+'</b><b>'+left+' pcs</b><span><b>'+_qcbE(it.article)+'</b> '+_qcbE(it.poName)+'</span>'+_qcbChip(round===2?'warn':'plain','repair',round===2?'Second repair, the last one':'First repair')+_qcbAge(qcbDays(from,now))+'</div>'+_qcbFaultRow(_qcbFaultCap(it.faults,left))
      +(may?'<div class="qcb-form">'+_qcbNumber('qcb-og-'+id,'Good',Object.assign({v:'good'},a),d.good)+_qcbNumber('qcb-ob-'+id,'B grade',Object.assign({v:'bgrade'},a),d.bgrade)+(round===1?_qcbNumber('qcb-oa-'+id,'Repair again',Object.assign({v:'again'},a),d.again):'')+_qcbBtn('oldback',{id:it._id,round},'Save',{cls:'qcb-main'})+'</div><div id="qcb-bf-'+id+'"'+(bad?'':' hidden')+'><div class="qcb-form">'+_qcbCarton('qcb-oc-'+id,a,d.carton)+'</div><p class="qcb-lab">Faults of the B grade pieces</p>'+_qcbEditor(fkey)+'</div>':'')+'</div>';
  }).join('')+_qcbMore(open,0,'orep');
}
function _qcbOldGoodHTML(){
  const L=qcbOldGood(allBstockItems);
  if(!L.length)return'<p class="qcb-empty">No good pieces yet.</p>';
  return'<p class="qcb-dim">For the warehouse. This list changes nothing in Shopify.</p><ul class="qcb-items">'+L.slice(0,_qcbCap('ogood')).map(r=>'<li><b>'+r.qty+'</b><span class="qcb-art"><b>'+_qcbE(r.code)+'</b> '+_qcbE(r.name)+'</span><span class="qcb-szs">'+Object.keys(r.sizes).sort(_bscCmpSize).map(s=>'<span><b>'+_qcbE(s)+'</b> '+r.sizes[s]+'</span>').join('')+'</span></li>').join('')+'</ul>'+_qcbMore(L,0,'ogood');
}
function _qcbOldLog(rows,may,now){
  if(!rows.length)return'<p class="qcb-empty">Nothing checked yet.</p>';
  const word={good:['ok','ok','Good'],repair:['warn','repair','Repair'],bgrade:['bad','box','B grade'],again:['warn','repair','Repair again']};
  const L=rows.slice().sort((a,b)=>_qcbAt(b)-_qcbAt(a));
  return'<ul class="qcb-items">'+L.slice(0,_qcbCap('olog')).map(it=>{
    const w=word[it.result]||word.repair;
    return'<li'+(it.voided?' class="qcb-void"':'')+'><b class="qcb-size">'+_qcbE(it.size)+'</b><b>'+_qcbNum(it.qty)+'</b><span class="qcb-art"><b>'+_qcbE(it.article)+'</b> '+_qcbE(it.poName)+'<span class="qcb-dim">'+_qcbE(_bscStampText(_qcbAt(it)))+' · '+_qcbE(it.assignedBy)+(it.of?' · came back from repair':'')+'</span></span>'+(it.voided?_qcbChip('plain','x','Taken back'):_qcbChip(w[0],w[1],w[2]+(it.cartonId?', box '+it.cartonId:'')))+(_qcbList(it.faults).length?_qcbFaultRow(it.faults):'')
      +(!it.voided&&may&&qcbMayUndo(it,session.u,now)?_qcbBtn('oldundo',{id:it._id},'Take back',{cls:'qcb-small',label:'Take back '+it.article+' '+it.size}):'')+'</li>';
  }).join('')+'</ul>'+_qcbMore(L,0,'olog');
}

/* ── repainting and the one listener ──────────────────────────────────────────────────────────────────────────────────────────── */
function _qcbFocus(id){const e=document.getElementById(id);if(e&&e.focus)e.focus();}
// Draw again with the caret where it was.
function _qcbHold(fn){
  const a=document.activeElement,id=a&&a.id,at=a&&typeof a.selectionStart==='number'?a.selectionStart:null;
  fn();
  const b=id&&document.activeElement!==a?document.getElementById(id):null;
  if(b&&b!==a&&b.focus){b.focus();if(at!==null&&b.setSelectionRange)try{b.setSelectionRange(at,at);}catch(e){}}
}
function _qcbPaintB(){_qcbHold(()=>{const m=_qcdSlot('bstock');if(m)m.innerHTML=renderBstock();});}
function _qcbPaintSort(){_qcbHold(()=>{const m=_qcdSlot('qc-disposition');if(m)m.innerHTML=renderQCDisposition();});}
function _qcbPaintView(){const e=document.getElementById('bstock-tab-content'),now=Date.now();if(e)e.innerHTML=_qcbViewHTML(qcbLines(typeof allPOs!=='undefined'?allPOs:[],allBstockItems,allBstockCartons,now),now);}
function _qcbPaintEd(key){_qcbHold(()=>{const e=document.getElementById('qcb-ed-'+_qcbId(key));if(e)e.innerHTML=_qcbEditorIn(key);});}
function _qcbSetFaults(key,list){_qcbDr().f[key]=list;_qcbKeep();}
function qcbFaultAdd(key,word){
  const f=qcbFaultWord(word),cur=_qcbFaultsOf(key);if(!f)return;
  if(!cur.some(x=>qcbFaultKey(x.f)===qcbFaultKey(f))){
    const q=_qcbQtyOf(key),used=cur.reduce((a,x)=>a+_qcbNum(x.n),0);
    cur.push(cur.length?{f,n:Math.max(1,q-used)}:{f,n:q||1,auto:true});   // the first fault is on all the pieces until somebody says otherwise
  }
  _qcbSetFaults(key,cur);_qcbS.near=null;_qcbS.word='';_qcbS.pal='';_qcbPaintEd(key);_qcbFocus('qcb-fo-'+_qcbId(key));
}
// A typed label: the same word in another spelling is used as it is; a near one is offered; a really new one is added.
function qcbFaultNew(key){
  const w=qcbFaultWord(_qcbS.word),all=qcbFaultLabels(allPOs,allBstockItems);
  if(!w)return;
  if(!/^[\x20-\x7e]+$/.test(w)||!/[a-z0-9]/i.test(w)){showToast('Type the fault in English letters: it is printed on the box.',true);return;}
  const N=qcbFaultNear(w,all);
  if(N.same||!N.near.length)return qcbFaultAdd(key,N.same||w);
  _qcbS.near={word:w,near:N.near};_qcbPaintEd(key);
}
function qcbOldTake(text){
  const o=_qcbDr().old,r=qcbOldParse(text,_qcbArts());
  _qcbS.pick=null;
  if(r.error){showToast(r.error,true);return;}
  if(r.choices){_qcbS.pick=r;_qcbPaintB();return;}
  if(o.code===r.code&&o.size&&r.size===o.size){o.qty=String(_qcbWhole(o.qty)+1);o.op='';}   // the next piece of the same kind
  else if(o.code&&o.result){showToast('Save '+o.code+' '+(o.size||'')+' first, or press Clear.',true);return;}
  else Object.assign(o,{code:r.code,name:r.name,known:r.known,size:r.size||'',qty:'1'});
  _qcbKeep();_qcbPaintB();
}
function _qcbScanGo(){
  const el=document.getElementById('qcb-scan'),t=typeof scbNormalise==='function'?scbNormalise(el&&el.value):String(el&&el.value||'').trim(),up=t.toUpperCase();
  if(!t)return;
  if(/^PO-\d+$/.test(up)){
    if(typeof qcdOpenPO==='function'&&currentPage==='qc-dept'&&qcdOpenPO(up))return;
    if(typeof window.openPODetail==='function')window.openPODetail(up);
    return;
  }
  const c=/^CTN-0*\d+$/.test(up)?allBstockCartons.find(x=>x&&_ctnNumberOf(x.id)===_ctnNumberOf(up)):null;
  if(c){_bstockTab=c.status==='transferred'?'sent':'cartons';_qcbS.q=c.id;_qcbPaintB();return;}
  if(_bstockTab==='old'){if(el)el.value='';_qcbS.oq='';qcbOldTake(t);return;}
  _qcbS.q=t;_qcbPaintView();
}
let _qcbScanBox=null;
function _qcbScanner(){return _qcbScanBox||(_qcbScanBox=scbBox({id:'qcb-scan',get:()=>{const e=document.getElementById('qcb-scan');return e?e.value:'';},set:()=>{},on:()=>true,go:_qcbScanGo}));}
function _qcbNumTyped(el){
  const D=_qcbDr(),s=el.dataset.s,k=el.dataset.k,v=el.dataset.v,val=el.value.replace(/[^0-9]/g,'');
  if(val!==el.value)el.value=val;
  el.defaultValue=val;   // kept in the draft: the live update may draw this field again (js/qc-dept.js, _qcdDirty)
  const slot=s==='old'?D.old:(D[s][k]=D[s][k]||{});slot[v]=val;delete slot.auto;
  if(s!=='box'&&s!=='sort')slot.op='';   // other numbers are another save
  _qcbKeep();
  if(s==='sort'){
    const L=_qcbSortLeft(_qcbNum(el.dataset.p),slot),t=document.getElementById('qcb-left'),b=document.getElementById('qc-record-btn'),box=document.getElementById('qcb-bk-'+v);
    if(t){t.textContent=L.text;t.className=L.cls;}if(b)b.disabled=!L.ok;if(box)box.classList.toggle('on',_qcbWhole(val)>0);
    if(v!=='passed')_qcbPaintEd('s|'+k+'|'+v);
  }
  if(s==='back'&&v==='failed'||s==='oback'&&v==='bgrade'){const e=document.getElementById('qcb-bf-'+_qcbId(k));if(e)e.hidden=!_qcbWhole(val);_qcbPaintEd((s==='back'?'b|':'r|')+k);}
  if(s==='box')_qcbPaintEd('x|'+k);
  if(s==='old')_qcbPaintEd('o');
}
async function _qcbBackSave(d){
  const b=_qcbDr().back[d.k]||{},i=d.k.lastIndexOf('|'),fixed=_qcbWhole(b.fixed),failed=_qcbWhole(b.failed),again=_qcbWhole(b.again);
  if(!(fixed+failed+again)){showToast('Type how many came back.',true);return;}
  const F=qcbFaultsClean(failed?_qcbFaultsOf('b|'+d.k):[],failed);if(F.error){showToast(F.error,true);return;}
  if(!b.op){b.op='RWR-'+Date.now()+'-'+_qcRand4();_qcbKeep();}   // kept until it is saved: a second press finds the first
  const pin=await qcsPin();if(pin===null)return;
  const ok=await window.qcResolveRework(d.po,null,Object.assign({size:d.size,src:d.k.slice(0,i),round:Number(d.k.slice(i+1)),fixed,failed,again,faults:F.faults,opId:b.op},qcsV1()?{pin,type:_qcbDr().ty['b|'+d.k]}:{}));
  if(ok!==true)return;
  const D=_qcbDr();delete D.back[d.k];delete D.f['b|'+d.k];delete D.ty['b|'+d.k];_qcbKeep();_qcbPaintSort();
}
const _QCB_DO={
  view:d=>window.bstockTab(d.v),filters:()=>{_qcbS.filters=!_qcbS.filters;_qcbPaintB();},
  clear:()=>{Object.assign(_qcbS,{q:'',size:'',fault:'',age:'',filters:false});_qcbPaintB();},
  filter:d=>{_qcbS[d.f]=_qcbS[d.f]===d.v?'':d.v;_qcbS.filters=true;_qcbPaintB();},by:d=>{_qcbS.by=d.v;_qcbPaintB();},
  more:d=>{_qcbS.n[d.k]=_qcbCap(d.k)+25;_qcbPaintB();},
  fopen:d=>{_qcbS.pal=_qcbS.pal===d.k?'':d.k;_qcbS.near=null;_qcbS.word='';_qcbPaintEd(d.k);},fadd:d=>qcbFaultAdd(d.k,d.v),fnew:d=>qcbFaultNew(d.k),
  fdrop:d=>{const l=_qcbFaultsOf(d.k);l.splice(Number(d.i),1);_qcbSetFaults(d.k,l);_qcbPaintEd(d.k);_qcbFocus('qcb-fo-'+_qcbId(d.k));},
  size:d=>window.qcPickSize(d.v),sortsave:async d=>{const pin=await qcsPin();if(pin!==null)window.qcRecord(d.k,Object.assign(pin?{pin}:{},qcsV1()?{fault:qcbSortTypes(d.k,_qcSize)}:{}));},backsave:d=>_qcbBackSave(d),againundo:d=>window.qcbAgainUndo(d.po,d.id),fixundo:d=>window.qcbFixUndo(d.po,d.id),
  box:d=>window.bstockAssign(d.po,d.size),boxedit:d=>{_qcbS.edit=d.k;_qcbPaintB();},
  oldset:d=>{const o=_qcbDr().old;o[d.f]=d.v;o.op='';_qcbKeep();_qcbPaintB();},
  oldart:d=>{_qcbS.pick=null;Object.assign(_qcbDr().old,{code:d.v,name:d.n,known:true,size:d.size||'',qty:'1',result:'',op:''});_qcbKeep();_qcbPaintB();},
  oldclear:()=>{const D=_qcbDr();D.old={qty:'1',carton:D.old.carton};delete D.f.o;_qcbS.pick=null;_qcbKeep();_qcbPaintB();_qcbFocus('qcb-scan');},
  oldsave:()=>window.qcbOldSave(),oldlist:d=>{_qcbS.list=d.v;_qcbPaintB();},oldback:d=>window.qcbOldBack(d.id,Number(d.round)),oldundo:d=>window.qcbOldUndo(d.id)
};
function _qcbEvent(ev){
  const el=ev.target&&ev.target.closest?ev.target.closest('[data-qcb]'):null;if(!el)return;
  const d=el.dataset,act=d.qcb,field=/^(INPUT|SELECT)$/.test(el.tagName);
  if(ev.type==='click'){if(!field&&_QCB_DO[act]){ev.preventDefault();_QCB_DO[act](d);}return;}
  if(ev.type==='keydown'){
    if(act==='scan')_qcbScanner().key(ev,el);
    else if(act==='fword'&&ev.key==='Enter'){ev.preventDefault();qcbFaultNew(d.k);}
    return;
  }
  if(act==='ftype'&&ev.type==='change'){_qcbDr().ty[d.k]=el.value;_qcbKeep();el.insertBefore(el.options[el.selectedIndex],el.firstChild);el.selectedIndex=0;return;}
  if(act==='carton'&&ev.type==='change'){
    const D=_qcbDr();if(d.s==='old')D.old.carton=el.value;else (D[d.s][d.k]=D[d.s][d.k]||{}).carton=el.value;_qcbS.carton='';_qcbKeep();
    [...el.options].forEach(o=>{if(o.value===el.value)el.insertBefore(o,el.firstChild);});el.selectedIndex=0;
    return;
  }
  if(ev.type!=='input')return;
  if(act==='num')_qcbNumTyped(el);
  else if(act==='fword')_qcbS.word=el.value;
  else if(act==='fnum'){const l=_qcbFaultsOf(d.k),x=l[Number(d.i)];if(x){el.value=el.value.replace(/[^0-9]/g,'');el.defaultValue=el.value;l[Number(d.i)]={f:x.f,n:_qcbWhole(el.value)};_qcbSetFaults(d.k,l);}}
  else if(act==='scan'){_qcbScanner().input(el);if(_bstockTab==='old')_qcbS.oq=el.value;else{_qcbS.q=el.value;clearTimeout(_qcbS.timer);_qcbS.timer=setTimeout(_qcbPaintView,160);}}
}
if(typeof document!=='undefined'&&typeof document.addEventListener==='function')['click','input','change','keydown'].forEach(t=>document.addEventListener(t,_qcbEvent));

/* qc-urgent.js: the QC Department's "Urgent units" tab. Prefix qcu / _qcu, CSS .qcu- (css/main.css, Studio colours). Loaded after js/qc-dye.js.
   It only shows. The lines, who may add or close one, and how pieces are shared out come from Stitching's js/urgent-core.js and js/urgent-save.js (their header is the manual); lines are added and closed in
   Stitching's own tab. Nothing here saves, and no button here leads to a save. QC's own two counts, passed and sent to the warehouse, are worked out here from what is on the PO.
   Text goes in as text, never as HTML. No cost anywhere. */
const _qcu={pics:new Set()};

/* ── QC's own counts: pure ── */
/* The rows of a list on the PO as [{size, n, at}], less what was taken back: a row that takes one back names it ('QCV-' and its id), one that names none is taken off the newest of its size. */
function _qcuRows(l,kinds){
  const all=_qcsList(l).filter(e=>e.size&&!e.voided&&(!kinds||kinds.includes(e.kind))),rows=all.filter(e=>_qcsN(e.qty)>0).map(e=>({id:e.id,kind:e.kind,size:e.size,n:_qcsN(e.qty),at:_qcsMs(e.at||e.ts)||0}));
  rows.sort((a,b)=>a.at-b.at);
  all.filter(e=>_qcsN(e.qty)<0).forEach(e=>{
    let n=-_qcsN(e.qty);const own=rows.find(r=>r.id&&'QCV-'+r.id===e.id);
    [own].concat(rows.filter(r=>r!==own&&r.size===e.size&&r.kind===e.kind).reverse()).forEach(r=>{if(r){const k=Math.min(n,r.n);r.n-=k;n-=k;}});
  });
  return rows.filter(r=>r.n>0);
}
/* Passed: sorted as passed, or repaired and then passed. Pieces in repair and B-stock are neither. At a garment dye PO never more than QC counted again after the dye (qcsPassStop has the same rule). */
function qcuPassed(po){
  const rows=_qcuRows(po&&po.qcDispositions,['passed','rework_to_barcode']);if(!qcsIsDye(po))return rows;
  const room={};qcsEntries(po,'after').forEach(e=>_qcsAdd(room,e.sizes));
  return rows.map(r=>{const n=Math.min(r.n,Math.max(0,room[r.size]||0));room[r.size]=(room[r.size]||0)-n;return Object.assign({},r,{n});}).filter(r=>r.n>0);
}
const qcuSent=po=>_qcuRows(po&&po.stockTransfers);
/* The open lines with QC's counts. pos: null when the POs are not read: then n is {}, "not known". A piece that passed before the line and was sent after it did pass. */
function qcuPlan(lines,pos){
  return urgPlan(lines,pos&&pos.filter(p=>p&&p.flow===2),{counts:{passed:qcuPassed,sent:qcuSent}}).map(r=>{
    if(!pos)return r;
    Object.keys(r.by.sent).forEach(z=>{r.by.passed[z]=Math.max(r.by.passed[z],r.by.sent[z]);});r.n.passed=_qcsSum(r.by.passed);return r;
  });
}
/* Where a PO is now, in one line. The place is the one Stitching's tab shows; what QC has of it is added up by js/por-core.js. */
function qcuWhere(po,passes,now){
  const Q=porQc(po),d=qcsDye(po,passes,now),at=d&&d.step>2&&d.step<10?d.say:d&&d.step===10?'At QC':phI18nT('urg.pl_'+_phuPlace(po),{},'en'),wait=qcsHandover(po).open.reduce((n,b)=>n+b.total,0);
  const has=Q.odd||porStageOf(po)==='completed'||d&&d.step<10?[]:[[wait,'from stitching not counted'],[Q.sort,'to sort'],[Q.repair,'in repair'],[Q.ready,'passed and not sent']].filter(x=>x[0]>0).map(x=>x[0]+' '+x[1]);
  return at+(has.length?'. QC has '+has.join(', '):'');
}

/* ── the data ── */
const _qcuPos=()=>_qcd.pos&&Array.isArray(_qcd.pos.rows)?_qcd.pos.rows.map(p=>Object.assign({},p,{id:p.id||p.fbKey})):null;
// The open lines are read when the department opens, so the tab can show how many there are. Nothing waits for it.
function qcuLoad(force){return Promise.resolve().then(()=>urgLoad(force)).catch(e=>console.warn('[QC urgent units]',e)).then(()=>{qcdPaintTabs();qcuPaint();});}
function qcuCount(){const l=typeof urgState==='function'?urgState().lines:null;return l?l.length:null;}

/* ── drawing ── */
function qcuRender(host){
  const box=_qdyE('div','qcu grvy-studio');box.id='qcu';host.appendChild(box);
  if(typeof phqcLoadPos==='function'&&!_qcuPos())phqcLoadPos(false).then(s=>{_qcd.pos=s;qcuPaint();});
  if(!_qdyPassOk()&&typeof gplEnsureLoaded==='function'){const w=gplEnsureLoaded();if(w)w.then(qcuPaint);}
  qcuPaint();qcuLoad(false);
}
function qcuPaint(){
  const box=typeof document!=='undefined'?document.getElementById('qcu'):null;if(!box||!_qcdStillHere('urgent'))return;
  while(box.firstChild)box.removeChild(box.firstChild);
  try{_qcuDraw(box);}
  catch(e){console.warn('[QC urgent units]',e);while(box.firstChild)box.removeChild(box.firstChild);box.appendChild(_qcuNote('bad','The urgent units could not be shown. The other tabs work as usual.'));}
}
const _qcuNote=(tone,text)=>{const n=_qdyE('div','qcu-note','',[_qdyChip(tone,text)]);n.setAttribute('role',tone==='bad'?'alert':'status');return n;};
function _qcuAgain(){
  const jobs=[qcuLoad(true)];if(typeof phqcLoadPos==='function'&&(!_qcd.pos||_qcd.pos.state==='error'))jobs.push(phqcLoadPos(true).then(s=>{_qcd.pos=s;}));
  if(!_qdyPassOk()&&typeof gplReload==='function')jobs.push(gplReload({}));
  Promise.all(jobs).catch(()=>{}).then(qcuPaint);qcuPaint();
}
function _qcuDraw(box){
  const S=urgState(),pos=_qcuPos(),top=_qdyE('div','qcu-top','',[_qdyE('p','qdy-mute','QC only looks here. Lines are added and closed in Production Ops, Stitching.'),_qdyBtn(S.busy?'Reading':S.err?'Try again':'Refresh',_qcuAgain,{small:true,off:S.busy,act:'urgent-refresh'})]);
  box.appendChild(top);
  if(S.err)box.appendChild(_qcuNote('bad',S.lines?'The urgent units could not be read again. This list may be old.':/permission/i.test(S.err)?'The urgent units cannot be read: the database does not allow it yet. The other tabs work as usual.':'The urgent units could not be read. Check the internet and try again. The other tabs work as usual.'));
  if(!S.lines){if(!S.err)box.appendChild(_qdyE('p','qdy-mute','Reading the urgent units'));return;}
  if(S.more)box.appendChild(_qcuNote('wait',`Only the ${URG_MAX} oldest open lines are shown.`));
  if(!pos)box.appendChild(_qcuNote(_qcd.pos&&_qcd.pos.state==='error'?'bad':'info',_qcd.pos&&_qcd.pos.state==='error'?'The POs could not be read, so the counts are not known.':'Reading the POs. The counts come with them.'));
  else if(_qcd.pos.state==='error')box.appendChild(_qcuNote('wait','The POs could not be read again. The counts may be old.'));
  const plan=qcuPlan(S.lines,pos);
  if(!plan.length){box.appendChild(_qdyE('p','qdy-none','Nothing is urgent now.'));return;}
  const now=Date.now(),L=_qdyE('ul','qcu-list','',plan.map(r=>_qcuRow(r,now)));box.appendChild(L);
}
function _qcuPic(l,pos){
  const po=pos.find(p=>p.imgFront),src=po?po.imgFront:urgPic(l.code);
  if(!src&&!_qcu.pics.has(l.code)){_qcu.pics.add(l.code);urgPics([l.code]).then(()=>{if(urgPic(l.code))qcuPaint();}).catch(()=>{});}
  return _qdyPic({imgFront:src,name:l.name,id:l.code});
}
function _qcuRow(r,now){
  const l=r.line,today=porDay(now),chips=[],known=r.n.sent!==undefined,day=d=>_qcdStamp(Date.parse(d+'T07:00:00Z')).split(' ').slice(0,2).join(' ');
  if(l.due)chips.push(_qdyChip(l.due<today?'bad':l.due===today?'wait':'info',(l.due<today?'Late, needed by ':'Needed by ')+day(l.due)));
  if(known&&r.n.sent>=l.units)chips.push(_qdyChip('ok','All sent to the warehouse'));
  else if(known&&r.n.passed>=l.units)chips.push(_qdyChip('ok','All passed, '+(l.units-r.n.sent)+' to send'));
  else if(known&&!r.pos.length)chips.push(_qdyChip('bad',l.poId?l.poId+' is closed or not found':'No open PO of this article'));
  const num=(label,n,by)=>_qdyE('div','qcu-num','',[_qdyE('b','',n===undefined?'?':String(n)),_qdyE('span','',label),n===undefined?_qdyE('span','qdy-mute','Not known'):by&&l.sizes&&n?_qdyE('span','qdy-mute',_qdyMap(_qcsPos(by))):null]);
  const where=r.pos.map(po=>{
    let t='The gate passes are not read, so the place is not known';
    if(_qdyPassOk())try{t=qcuWhere(po,_qdyPasses(),now);}catch(e){t='Not known';}
    return _qdyE('li','','',[_qdyE('b','',po.id),_qdyE('span','',t)]);
  });
  return _qdyE('li','qdy-card qcu-row','',[
    _qcuPic(l,r.pos),
    _qdyE('div','qcu-main','',[_qdyE('b','qcu-name',l.name||l.code),_qdyE('span','qdy-mute',[l.code,l.sizes?_qdyMap(l.sizes):'any size',l.poId?'for '+l.poId:'any PO'].join(' · ')),_qdyE('div','qdy-chips','',chips),l.note?_qdyE('p','qcu-say',l.note):null,
      _qdyE('span','qdy-mute','Added by '+(l.byName||l.by)+', '+_qdyDay(l.at))]),
    _qdyE('div','qcu-nums','',[num('Wanted',l.units),num('Passed by QC',r.n.passed,r.by.passed),num('Sent to warehouse',r.n.sent,r.by.sent)]),
    _qdyE('div','qcu-where','',[_qdyE('span','qdy-mute','Where the pieces are'),where.length?_qdyE('ul','','',where):_qdyE('span','',known?'No PO to show':'Not known')])]);
}

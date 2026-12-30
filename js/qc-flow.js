/* qc-flow.js: QC of a new-style PO between stitching and the warehouse, worked out from what is on file. Prefix qcf / _qcf / QCF_.
   Read from the PO: cutQty, packingReceipts (what QC counted), qcDispositions (how it was sorted), stitch (what stitching sent, written by the stitching page), and qcLog.
   pos/{id}.qcLog is a list that only grows. One entry: {id, what, ..., at, by, byName, day}. The id is made on the device before the first try, so a second send saves once.
   Nothing is ever dropped (an 'undo' entry takes one back) and no total is stored: everything here is worked out again each time.
     batch    {lotId, stitchIds}                 this QC receipt counts these stitching batches (lotId '' = it was counted before without the link)
     lotdone  {have, want, why}                  the garment dye lot goes with what is there
     dyeback  {passId, good, bad, shade, faults, back} pieces QC counted back from the garment dye, by size. good + bad are back on the gate pass (back: how many this entry wrote on it);
                                                 shade (wrong shade) went back to the dyer
     route    {to:'labels'|'printing'|...}       where the pieces go after the dye
     after    {sizes, stitchIds}                 the count after that work. Only these may be sorted as passed
     late     {passId, from, to, asked}          a late piece was added to the gate pass (asked: who asked for it, when a manager said yes to a request)
     miss     {passId, qty}                      QC says these did not come back
     mended   {src, size, qty}                   repaired before the dye: they join the lot, their repair group stays open until they are counted after the dye
     again    {src, size, qty}                   sent for a second repair (src: the id of the repair row in qcDispositions)
     undo     {undo:<id>, why}
   The part above "the writer" is pure and runs in node. No cost anywhere. */
const QCF_STEPS=Object.freeze(['Draft','Cut','Counting','Lot full','Gate pass','At the dyer','Back, count it','Next work','Count again','Ready to barcode']);
const QCF_WAIT_DAYS=3;                  // a lot waits so long for damaged pieces, from the day the last good piece was stitched
const QCF_DYE_DAYS=4,QCF_DYE_LATE=10;   // normal at the dyer, and late
const QCF_ROUNDS=2;                     // a piece is repaired at most twice
const QCF_LOG_MAX=400;
const QCF_REPAIR=Object.freeze(['rafu','washing','alteration']);
const QCF_WHATS=Object.freeze(['batch','lotdone','dyeback','route','after','late','miss','mended','again','undo']);
const _qcfV=()=>typeof vgpPassesOf==='function'?{vgpPassesOf,vgpOutside,vgpBefore,vgpJobs}:require('./vendor-pass.js');

const _qcfObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const _qcfList=x=>(Array.isArray(x)?x:[]).filter(_qcfObj);
const _qcfN=v=>{const n=Number(v);return isFinite(n)?n:0;};
const _qcfSum=m=>Object.values(m||{}).reduce((a,v)=>a+_qcfN(v),0);
function _qcfAdd(to,m,sign){Object.keys(m||{}).forEach(k=>{const n=(to[k]||0)+(sign||1)*_qcfN(m[k]);if(n)to[k]=n;else delete to[k];});return to;}
const _qcfPos=m=>Object.fromEntries(Object.entries(m).filter(e=>e[1]>0));
const _qcfDayNo=ms=>Math.floor((ms+5*3600000)/864e5);   // the day in Pakistan, as a number
const _qcfMs=v=>{const n=typeof v==='number'?v:Date.parse(v);return isFinite(n)?n:null;};
const _qcfPcs=n=>n+(n===1?' piece':' pieces');
const _QCF_ORDER=['XXS','XS','S','M','L','XL','XXL','2XL','XXXL','3XL','4XL','5XL'];
function qcfSizes(){   // every size named in some maps, in the usual order
  const s=new Set();[].forEach.call(arguments,m=>Object.keys(m||{}).forEach(k=>s.add(k)));
  const at=k=>{const i=_QCF_ORDER.indexOf(k.toUpperCase());return i<0?99:i;};
  return[...s].sort((a,b)=>at(a)-at(b)||a.localeCompare(b,'en',{numeric:true}));
}

/* ── the log and what stitching sent ── */
// Entries that stand: no undo entry, and none that was taken back.
function _qcfStand(l){l=_qcfList(l);const gone=new Set(l.filter(e=>e.what==='undo').map(e=>e.undo));return l.filter(e=>e.what!=='undo'&&!gone.has(e.id));}
function qcfEntries(po,what){const l=_qcfStand(po&&po.qcLog);return what?l.filter(e=>e.what===what):l;}
// Stitching's own rule says which of its entries stand (js/stitch-core.js); sizes are the good pieces, bad the damaged ones, and both come to QC.
const _qcfStitch=po=>(typeof stcStands==='function'?stcStands:require('./stitch-core.js').stcStands)(po);
// The batches stitching sent: lot 'sew' (before QC counts the first time) or 'labels' (after the garment dye).
function qcfSent(po,lot){
  return _qcfStitch(po).filter(e=>e.what==='out'&&(e.lot||'sew')===(lot||'sew')).map(e=>{
    const all=_qcfPos(_qcfAdd(_qcfAdd({},e.sizes),e.bad));return{id:e.id,at:_qcfMs(e.at),by:e.byName||e.by||'',good:_qcfPos(_qcfAdd({},e.sizes)),bad:_qcfPos(_qcfAdd({},e.bad)),all,sent:_qcfSum(e.sizes),damaged:_qcfSum(e.bad),total:_qcfSum(all)};
  }).filter(b=>b.total>0);
}
function qcfReceived(po){const o={};_qcfList(po&&po.packingReceipts).forEach(e=>{if(e.size)_qcfAdd(o,{[e.size]:e.qty});});return _qcfPos(o);}
// What one receipt of QC holds, or null when it is cancelled or not on the PO.
function _qcfLot(po,lotId){
  const l=_qcfList(po&&po.packingReceipts);if(!lotId||l.some(e=>e.voidOf===lotId))return null;
  const o={};l.filter(e=>e.receiptId===lotId).forEach(e=>_qcfAdd(o,{[e.size]:e.qty}));return Object.keys(o).length?o:null;
}
/* The stitching batches with QC's count: each has {linked, lotId, counted, diff, sizes:{S:diff}}. linked: QC said it counted this one, and that receipt was not cancelled. diff: counted less sent,
   null when it is not known. One receipt for several batches: the difference is of all of them together (with: their ids). */
function qcfBatches(po){
  const l=qcfSent(po,'sew'),links=qcfEntries(po,'batch').filter(e=>!e.lotId||_qcfLot(po,e.lotId));
  return l.map(b=>{
    const k=links.find(e=>_qcfIds(e).includes(b.id)),got=k&&_qcfLot(po,k.lotId);
    if(!k)return Object.assign({linked:false,lotId:'',counted:null,diff:null,sizes:{},with:[]},b);
    const mates=l.filter(x=>_qcfIds(k).includes(x.id)),sizes=got?mates.reduce((o,x)=>_qcfAdd(o,x.all,-1),Object.assign({},got)):{};
    return Object.assign({linked:true,lotId:k.lotId||'',counted:got,diff:got?_qcfSum(got)-mates.reduce((a,x)=>a+x.total,0):null,sizes,with:mates.map(x=>x.id)},b);
  });
}
const _qcfIds=e=>Array.isArray(e.stitchIds)?e.stitchIds:[];
/* {sent, damaged, counted, open:[batches not counted], short}. short: pieces of the batches QC counted that it did not find, and has not found since. */
function qcfHandover(po){
  const l=qcfBatches(po),done=l.filter(b=>b.linked),got=_qcfSum(qcfReceived(po)),sum=(a,k)=>a.reduce((n,b)=>n+b[k],0);
  return{sent:sum(l,'sent'),damaged:sum(l,'damaged'),total:sum(l,'total'),counted:got,open:l.filter(b=>!b.linked),short:Math.max(0,sum(done,'total')-got)};
}

/* ── how it was sorted, and repairs ── */
function _qcfSorted(po){   // {kind:{S:n}}
  const o={};_qcfList(po&&po.qcDispositions).forEach(e=>{if(e.size&&e.kind)_qcfAdd(o[e.kind]=o[e.kind]||{},{[e.size]:e.qty});});return o;
}
/* Every repair group of a PO, the oldest first: {id, size, kind, faults, at, by, qty, done, open, mended, more, second, round, again, againAt}. A group is one repair row of qcDispositions, less what
   was cancelled. open = more + second: out for (or just back from) the first repair, and those in their second, the last one. Only `more` pieces may be sent once more. mended: repaired before the
   garment dye, they are in the lot. A result row carries the repair it came back from (round 1 or 2); one without it is taken off the first, so a third repair can never slip in. The one place for this rule. */
function qcfRepairs(po){
  const rows=_qcfList(po&&po.qcDispositions),isRes=e=>e.kind==='rework_to_barcode'||e.kind==='rework_to_bstock',sum=(l,f)=>l.filter(f).reduce((n,e)=>n+_qcfN(e.qty),0);
  const L=qcfEntries(po),gs=rows.filter(e=>QCF_REPAIR.includes(e.kind)&&_qcfN(e.qty)>=0).map(e=>{
    const mine=x=>x.src===e.id&&x.size===e.size;
    return{row:e,qty:_qcfN(e.qty)+sum(rows,x=>mine(x)&&QCF_REPAIR.includes(x.kind)&&_qcfN(x.qty)<0),again:L.filter(x=>x.what==='again'&&mine(x)),
      done:sum(rows,x=>mine(x)&&isRes(x)),done2:sum(rows,x=>mine(x)&&isRes(x)&&x.round===2),mendQ:sum(L,x=>x.what==='mended'&&mine(x))};
  }).filter(g=>g.qty>0);
  const loose={};rows.filter(e=>isRes(e)&&!gs.some(g=>g.row.id===e.src&&g.row.size===e.size)).forEach(e=>_qcfAdd(loose,{[e.size]:e.qty}));   // old results name no group: they are taken off the oldest
  gs.forEach(g=>{const z=g.row.size,t=Math.min(Math.max(0,g.qty-g.done),Math.max(0,loose[z]||0));g.done+=t;loose[z]=(loose[z]||0)-t;});
  return gs.map(g=>{
    const e=g.row,open=Math.max(0,g.qty-g.done),more=Math.min(open,Math.max(0,g.qty-sum(g.again,()=>true)-(g.done-g.done2)));
    return{id:e.id,size:e.size,kind:e.kind,faults:_qcfList(e.faults).map(f=>({f:String(f.f),n:Math.min(_qcfN(f.n),g.qty)})).filter(f=>f.n>0),at:_qcfMs(e.at||e.ts),by:e.by||'',qty:g.qty,done:g.done,open,
      mended:Math.min(g.mendQ,open),more,second:open-more,round:open&&!more?QCF_ROUNDS:1,again:g.again,againAt:g.again.reduce((m,x)=>Math.max(m,_qcfN(x.at)),0)};
  }).sort((a,b)=>(a.at||0)-(b.at||0));
}
/* Pieces QC had counted that a vendor lost afterwards (a pass of the garment dye, or of a job behind it, that was closed short): {n, sizes, open, list:[{id, dest, n, sizes}]}. New-style POs only.
   sizes: worked out where they are certain (QC counted by size what came back from the dye; nothing came back; the pass has one size). open: the pieces whose size nobody knows; never guessed. */
function qcfLost(po,passes){
  const out={n:0,sizes:{},open:0,list:[]};if(!po||po.flow!==2)return out;
  const V=_qcfV(),L=qcfEntries(po,'dyeback');
  V.vgpJobs(po).filter(j=>j.at!=='cut').forEach(j=>V.vgpPassesOf(po,j.kind,passes||[]).filter(p=>p.closedShort&&!p.expectReturn).forEach(p=>{
    const n=Math.max(0,_qcfN(p.totalUnits)-_qcfN(p.returnedQty));if(!n)return;
    const left=_qcfList(p.items).reduce((o,i)=>_qcfAdd(o,{[i.size]:i.units}),{});
    L.filter(e=>e.passId===p.id).forEach(e=>_qcfAdd(_qcfAdd(left,e.good,-1),e.bad,-1));
    const k=Object.keys(left),sizes=k.length===1?{[k[0]]:n}:Object.values(left).every(v=>v>0)&&_qcfSum(left)===n?left:null;
    out.n+=n;if(sizes)_qcfAdd(out.sizes,sizes);else out.open+=n;out.list.push({id:p.id,dest:p.dest||j.vendor,n,sizes});
  }));
  return out;
}
// "3 lost at Febknit (GP-951): M 2 · L 1", one line for each pass.
const qcfLostText=l=>l.list.map(x=>`${x.n} lost at ${x.dest} (${x.id})${x.sizes?': '+_qcfMapText(x.sizes):', the sizes were not written'}`);

/* ── garment dye ── */
const qcfIsDye=po=>!!(po&&po.flow===2&&po.work&&po.work.dye);
/* How many pieces of a size may still become ready (passed, or repaired and passed): only those counted after the garment dye. Infinity for every other PO. */
function qcfPassRoom(po,size){
  if(!qcfIsDye(po))return Infinity;
  const s=_qcfSorted(po),n=k=>(s[k]&&s[k][size])||0;let after=0;qcfEntries(po,'after').forEach(e=>{after+=_qcfN((e.sizes||{})[size]);});
  return Math.max(0,after-n('passed')-n('rework_to_barcode'));
}
/* Why qty more pieces of a size cannot be sorted as passed now ('' = they can). Asked inside the save, on the live PO (window.qcRecord, js/production.js). */
function qcfPassStop(po,size,qty){
  if(!(_qcfN(qty)>0))return'';
  const room=qcfPassRoom(po,size);if(qty<=room)return'';
  return`This is a garment dye PO. ${room?`Only ${_qcfPcs(room)} of size ${size} can pass now`:`No piece of size ${size} can pass yet`}: pieces pass only after they are counted again after the garment dye (QC Department, Garment dye). Repair and B-stock can be saved now.`;
}
/* Why the one gate pass to the dyer cannot be made now ('' = it can): the lot is full, or QC marked it complete, and only pieces that are ready go. Asked by every button for that pass and again inside the
   save (js/vendor-pass.js vgpMake). sizes: {S:n} of the pass, when they are typed. */
function qcfLotStop(po,passes,sizes){
  const d=qcfDye(po,passes,0);if(!d||d.pass||d.before)return'';
  if(d.step!==5)return`QC has ${d.haveN} of ${d.want}. The garment dye has one gate pass for the whole PO, so the lot must be full, or QC marks it complete first (QC Department, Garment dye).`;
  const k=Object.keys(sizes||{}).find(z=>sizes[z]>(d.have[z]||0));
  return k?`Size ${k}: only ${d.have[k]||0} can go. The rest is in repair or B-stock.`:'';
}
/* Everything about one garment dye PO: null for any other. passes: the gate passes in memory (or the server's). now: ms.
   step 1 to 10 (QCF_STEPS) is what the PO waits for. need: QC has something to do now. */
function qcfDye(po,passes,now){
  if(!qcfIsDye(po))return null;
  const V=_qcfV(),all=passes||[],cut=_qcfPos(_qcfAdd({},po.cutQty)),cutN=_qcfSum(cut),got=qcfReceived(po),sorted=_qcfSorted(po),reps=qcfRepairs(po),H=qcfHandover(po),L=qcfEntries(po);
  const before=V.vgpBefore(po,'dye',all),pass=V.vgpPassesOf(po,'dye',all)[0]||null,vendor=(V.vgpJobs(po).find(j=>j.kind==='dye')||{}).vendor||'Febknit';
  const D={po,vendor:pass&&pass.dest||vendor,before,pass,cut,cutN,got,gotN:_qcfSum(got),hand:H,want:Math.max(0,cutN-V.vgpOutside(po,all).lost)};
  // before the dye: what can go on the pass now = counted, less what is in repair and what is B-stock
  const away={};_qcfList(po.qcDispositions).forEach(e=>{if((e.kind==='bstock'||e.kind==='rework_to_bstock')&&!(pass&&(_qcfMs(e.at||e.ts)||0)>=(pass.ts||0)))_qcfAdd(away,{[e.size]:e.qty});});
  D.boxN=_qcfSum(away);   // B-stock found before the dye: those pieces are settled, nobody waits for them
  D.repair={};reps.forEach(g=>{if(g.open-g.mended>0)_qcfAdd(D.repair,{[g.size]:g.open-g.mended});});_qcfAdd(away,D.repair);
  D.have=_qcfPos(_qcfAdd(Object.assign({},got),away,-1));D.haveN=Math.min(_qcfSum(D.have),D.want||Infinity);
  D.short=Math.max(0,D.want-D.haveN-D.boxN);D.lotdone=qcfEntries(po,'lotdone').pop()||null;D.full=cutN>0&&D.short===0;D.reps=reps;
  // the wait: from the last good piece stitched. Without the stitching page's list: from QC's last count
  const outs=qcfSent(po,'sew').filter(b=>b.sent>0),lastR=_qcfList(po.packingReceipts).filter(e=>_qcfN(e.qty)>0).reduce((m,e)=>Math.max(m,_qcfMs(e.ts)||0),0);
  const from=outs.length?Math.max.apply(null,outs.map(b=>b.at||0)):lastR,sewing=outs.length?Math.max(0,D.want-H.total):0;
  D.wait={from:from||null,days:from?Math.max(0,_qcfDayNo(now)-_qcfDayNo(from)):0,sewing};D.wait.over=!pass&&!before&&!D.full&&!D.lotdone&&!sewing&&D.gotN>0&&D.wait.days>=QCF_WAIT_DAYS;
  // at the dyer and back
  D.on=pass?(Array.isArray(pass.items)?pass.items:[]).reduce((o,i)=>_qcfAdd(o,{[i.size]:i.units}),{}):{};D.sent=pass?_qcfN(pass.totalUnits):0;D.back=pass?Math.min(D.sent,_qcfN(pass.returnedQty)):0;
  D.over=!!pass&&pass.expectReturn!==true&&!!(pass.closedAt||pass.closedShort||pass.returnStatus==='Complete');D.left=pass?D.sent-D.back:0;D.out=D.over?0:D.left;D.lost=D.over?D.left:0;
  D.outDays=pass&&!D.over&&pass.ts?Math.max(0,_qcfDayNo(now)-_qcfDayNo(pass.ts)):0;D.late=D.outDays>QCF_DYE_LATE?'late':D.outDays>QCF_DYE_DAYS?'due':'';
  const mine=pass?L.filter(e=>e.what==='dyeback'&&e.passId===pass.id):[],sum=k=>mine.reduce((o,e)=>_qcfAdd(o,e[k]),{});
  D.good=sum('good');D.bad=sum('bad');D.shade=sum('shade');D.goodN=_qcfSum(D.good);D.badN=_qcfSum(D.bad);D.shadeN=_qcfSum(D.shade);D.seen=D.goodN+D.badN;D.unseen=D.back-D.seen;   // unseen > 0: back on the pass, not counted by size here
  D.miss=pass?L.filter(e=>e.what==='miss'&&e.passId===pass.id).pop()||null:null;if(D.miss&&!D.out)D.miss=null;
  // after the dye
  D.routes=qcfEntries(po,'route');D.jobs=V.vgpJobs(po).filter(j=>j.at==='dye').map(j=>({kind:j.kind,label:j.label,vendor:j.vendor,passes:V.vgpPassesOf(po,j.kind,all),before:V.vgpBefore(po,j.kind,all)}));
  D.after=L.filter(e=>e.what==='after').reduce((o,e)=>_qcfAdd(o,e.sizes),{});D.afterN=_qcfSum(D.after);
  D.home=before&&before.was==='back'?Object.assign({},got):_qcfAdd(Object.assign({},D.good),D.bad);D.homeN=_qcfSum(D.home);   // what is back in the factory, by size
  D.next=D.jobs.reduce((l,j)=>l.concat(j.passes.filter(p=>p.expectReturn===true).map(p=>({dest:p.dest||j.vendor,n:Math.max(0,_qcfN(p.totalUnits)-_qcfN(p.returnedQty))}))),[]).filter(x=>x.n>0);D.nextN=D.next.reduce((a,x)=>a+x.n,0);   // out with a later job
  D.here=Math.max(0,D.homeN-Math.max(D.afterN,D.nextN));   // in the factory and not counted again yet
  D.afterMax=_qcfPos(_qcfAdd(Object.assign({},D.home),D.after,-1));D.expect=before&&before.was==='back'?D.gotN:D.goodN;D.afterLeft=Math.max(0,D.expect-D.afterN);
  const used=new Set(qcfEntries(po,'after').reduce((a,e)=>a.concat(_qcfIds(e)),[]));D.labels=qcfSent(po,'labels').map(b=>Object.assign({linked:used.has(b.id)},b));
  D.ready={};['passed','rework_to_barcode'].forEach(k=>_qcfAdd(D.ready,sorted[k]));D.readyN=_qcfSum(D.ready);
  D.sizes=qcfSizes(cut,got,D.on,D.good,D.bad,D.after);
  const gone=before&&before.was==='out',home=before&&before.was==='back';
  D.step=!cutN?1:gone?6:pass&&!D.back&&!D.seen&&!D.over?6:pass&&(D.out>0||D.unseen>0)?7:pass||home?(D.expect>0&&D.afterLeft===0?10:D.routes.length||D.afterN?9:pass&&!D.expect?7:8):D.full||D.lotdone?5:D.wait.over?4:D.gotN||H.total?3:2;
  D.need=D.wait.over||D.step===5||D.step===7||D.step===8||D.step===9&&(D.labels.some(b=>!b.linked)||!D.labels.length&&D.jobs.every(j=>j.passes.length&&j.passes.every(p=>p.expectReturn!==true)))||H.open.length>0&&D.step<5||!!D.late;
  D.say=_qcfSay(D);
  return D;
}
/* What is still to do at QC after the garment dye before the PO may be closed: the count after the last work. Closing before it would take the PO off the Garment dye tab with pieces that can never pass.
   Same shape as an outside job, so a manager drops it with a reason in the same way (js/vendor-pass.js vgpNotDone). */
const _qcfUncounted=(po,passes)=>{const d=qcfDye(po,passes,0);return d&&(d.pass||d.before)&&(d.unseen>0||d.expect>0&&d.afterLeft>0)?d:null;};
const qcfUndone=(po,passes)=>_qcfUncounted(po,passes)?[{kind:'after',label:'count after the garment dye',vendor:'',at:'dye'}]:[];
function qcfUndoneWhy(po,passes){const d=_qcfUncounted(po,passes);return!d?'':d.unseen>0?`${_qcfPcs(d.unseen)} came back from the garment dye and are not counted by QC yet. Count them in QC Department, Garment dye.`:`Only ${d.afterN} of ${_qcfPcs(d.expect)} are counted again after the garment dye. Pieces pass only after that count (QC Department, Garment dye).`;}
function _qcfSay(D){   // where it is, in one line
  const t=[];
  if(D.step===1)return D.po.poStatus==='reserved'||!D.po.poStatus?'Draft. Nothing is cut yet':'Being cut';
  if(D.step===2)return'Cut, '+_qcfPcs(D.cutN)+'. Nothing came to QC yet';
  if(D.step<=4){
    const fix=_qcfSum(D.repair),wait=D.hand.open.reduce((n,b)=>n+b.total,0),rest=D.short-fix-wait-D.wait.sewing;   // each piece that is not here is named once
    t.push(`QC has ${D.haveN} of ${D.want}`);if(wait)t.push(wait+' sent but not counted');if(D.boxN)t.push(D.boxN+' B-stock');if(fix)t.push(fix+' in repair');if(rest>0)t.push(rest+' short');if(D.wait.sewing)t.push(D.wait.sewing+' still at stitching');
    else if(D.wait.from&&!D.wait.over)t.push(`waits up to ${QCF_WAIT_DAYS} days, day ${D.wait.days+1}`);
    return(D.wait.over?'Can go forward: waited '+D.wait.days+' days. ':'')+t.join(', ');
  }
  if(D.step===5)return`${D.full?'The lot is full, ':'Marked complete, '}${_qcfPcs(D.haveN)}${D.short?', '+D.short+' short':''}. Make the gate pass`;
  if(D.step===6)return D.before?'At '+D.vendor+', sent before this app made the gate pass':`${_qcfPcs(D.sent)} at ${D.vendor}, day ${D.outDays+1}${D.late==='late'?'. Late':D.late?'. More than '+QCF_DYE_DAYS+' days':''}`;
  if(D.step===7){if(D.back||D.seen)t.push(`${D.back} of ${D.sent} back`);if(D.out)t.push(D.out+' still at '+D.vendor);if(D.unseen>0)t.push(D.unseen+' not counted here yet');if(D.shadeN)t.push(D.shadeN+' sent back for the shade');if(D.badN)t.push(D.badN+' damaged');if(D.late==='late')t.push('late');return t.join(', ')||D.lost+' did not come back';}
  if(D.step===8)return _qcfPcs(D.expect)+' back. Say where they go next';
  if(D.step===9)return`${D.afterN} of ${D.expect} counted after the last work${D.next.map(x=>', '+x.n+' at '+x.dest).join('')}`;
  return`${_qcfPcs(D.afterN)} can be sorted, ${D.readyN} passed`;
}
/* Pieces that are missing at QC and not settled: not found in a batch QC counted, or left out of a garment dye lot. A closed PO is settled. */
function qcfShort(po,passes,now){
  if(!po||po.flow!==2||po.currentStage==='completed'||po.poStatus==='cancelled')return 0;
  const a=qcfHandover(po).short,d=qcfIsDye(po)?qcfDye(po,passes,now||0):null;
  return Math.max(a,d&&(d.pass?Math.max(0,d.want-d.sent-d.boxN):d.lotdone?d.short:0));
}
/* A PO made for overselling, all of it sorted, with fewer passed than ordered (that many were put on Shopify): {ordered, passed, fewer}, else null. */
function qcfFewer(po,passes){
  if(!po||po.flow!==2||po.oversell!==true||po.poStatus==='cancelled')return null;
  const ordered=_qcfN(po.qty)||_qcfSum(po.sizes),got=qcfReceived(po),gotN=_qcfSum(got),s=_qcfSorted(po),n=k=>_qcfSum(s[k]),first=n('passed')+n('bstock')+QCF_REPAIR.reduce((a,k)=>a+n(k),0);
  if(!gotN||gotN-qcfLost(po,passes).n>first||qcfRepairs(po).some(g=>g.open>0)||po.currentStage!=='completed'&&gotN<_qcfSum(po.cutQty)-_qcfV().vgpOutside(po,passes||[]).lost)return null;
  const passed=n('passed')+n('rework_to_barcode');return passed<ordered?{ordered,passed,fewer:ordered-passed}:null;
}

/* ── may this entry be added to this PO? ── */
const _qcfWhole=(m,zero)=>_qcfObj(m)&&Object.keys(m).length<=30&&Object.values(m).every(v=>Number.isInteger(v)&&v>=(zero?0:1)&&v<=100000);
/* '' = yes, else the reason. po: the live PO (its log without this entry). passes: its gate passes as the server has them. o.lot: the sizes of a receipt that is saved in the same step. */
function qcfCheck(po,e,passes,now,o){
  if(!po||po.flow!==2)return'This is not a new-style PO.';
  if(po.poStatus==='cancelled')return'This PO is cancelled.';
  if(!QCF_WHATS.includes(e.what))return'Unknown entry.';
  if(_qcfList(po.qcLog).length>=QCF_LOG_MAX)return'The QC list of this PO is full. Tell Afnan.';
  const over=(m,cap,say)=>{for(const k of Object.keys(m||{}))if(_qcfN(m[k])>(cap[k]||0))return say(k,cap[k]||0);return'';};
  if(e.what==='batch'){
    const ids=_qcfIds(e),l=qcfBatches(po);if(!ids.length)return'Pick the stitching batch.';
    for(const id of ids){const b=l.find(x=>x.id===id);if(!b)return'Stitching took this batch back. Look at the list again.';if(b.linked){const k=qcfEntries(po,'batch').find(x=>_qcfIds(x).includes(id));return`${k.byName||k.by} counted this batch already.`;}}
    return e.lotId&&!(o&&o.lot)&&!_qcfLot(po,e.lotId)?'That QC receipt is not on this PO.':'';
  }
  if(e.what==='again'||e.what==='mended'){
    const g=qcfRepairs(po).find(x=>x.id===e.src&&x.size===e.size);if(!g)return'That repair is not on this PO.';
    if(!Number.isInteger(e.qty)||e.qty<1)return'Write the pieces as a whole number.';
    if(e.what==='again')return e.qty<=g.more?'':g.open?`${g.more?'Only '+_qcfPcs(g.more):'None of these'} can be repaired again. A piece is repaired at most twice: then it is passed or B-stock.`:'Nothing of this repair is open.';
    if(!qcfIsDye(po))return'This PO has no garment dye.';
    if(_qcfV().vgpPassesOf(po,'dye',passes||[]).length)return'The gate pass to the dyer is made. Add a late piece to that pass instead.';
    return e.qty<=g.open-g.mended?'':`Only ${_qcfPcs(g.open-g.mended)} of this repair are open.`;
  }
  if(e.what==='undo'){
    const x=qcfEntries(po).find(y=>y.id===e.undo);if(!x)return'This was taken back already.';
    if(x.what==='again'){const g=qcfRepairs(po).find(y=>y.id===x.src&&y.size===x.size);return g&&g.second<_qcfN(x.qty)?'Some of these pieces already came back from the second repair, so this cannot be taken back.':'';}
    if(String(e.why||'').trim().length<3)return'Write why, at least 3 letters.';
    if(x.what==='late')return'This is a note of a change on the gate pass. Change the gate pass itself.';
    const rest=Object.assign({},po,{qcLog:_qcfList(po.qcLog).concat(e)});
    if(x.what==='after'){const s=_qcfSorted(po);for(const k of Object.keys(x.sizes||{})){let a=0;qcfEntries(rest,'after').forEach(y=>{a+=_qcfN((y.sizes||{})[k]);});const used=((s.passed||{})[k]||0)+((s.rework_to_barcode||{})[k]||0);if(a<used)return`${used} of size ${k} passed already, so this count cannot be taken back.`;}}
    if(x.what==='dyeback'){
      const d=qcfDye(po,passes,now);
      if(x.back&&d.pass&&d.pass.id===x.passId&&d.back>d.seen-_qcfSum(x.good)-_qcfSum(x.bad))return`These pieces are recorded as back on ${x.passId}. Afnan or Ammar removes that return on the gate pass first.`;
      const r=qcfDye(rest,passes,now);const no=over(r.after,r.home,k=>`Size ${k} was counted again after the dye. Take that count back first.`);if(no)return no;
    }
    if(x.what==='mended'||x.what==='lotdone'){if(_qcfV().vgpPassesOf(po,'dye',passes||[]).length)return'The gate pass to the dyer is made already.';}
    return'';
  }
  const d=qcfDye(po,passes,now);if(!d)return'This PO has no garment dye.';
  if(e.what==='lotdone'){
    if(d.pass||d.before)return'The lot has gone to the dyer already.';
    if(!d.cutN)return'This PO is not cut yet.';
    if(!d.haveN)return'QC has no pieces of this PO yet.';
    if(d.lotdone)return'This lot is marked complete already.';
    if(d.full)return'The lot is full. Make the gate pass.';
    if(e.have!==d.haveN||e.want!==d.want)return`The count changed: QC has ${d.haveN} of ${d.want} now. Look again.`;
    return String(e.why||'').trim().length<3?'Write why the lot goes without the rest, at least 3 letters.':'';
  }
  if(['dyeback','miss','late'].includes(e.what)){
    if(!d.pass||d.pass.id!==e.passId)return'The gate pass to the dyer changed. Open the PO again.';
    if(e.what==='late')return e.to>e.from?'':'Nothing was added to the pass.';
    if(e.what==='miss')return!d.out?`Nothing is waited for on ${e.passId}.`:Number.isInteger(e.qty)&&e.qty>0&&e.qty<=d.out?'':`At most ${_qcfPcs(d.out)} can be missing.`;
    if(!['good','bad','shade'].every(k=>_qcfWhole(e[k]||{},true)))return'Use whole numbers only.';
    const back=_qcfAdd(_qcfAdd({},e.good),e.bad),n=_qcfSum(back);if(!n&&!_qcfSum(e.shade))return'Write the pieces that came.';
    const no=over(_qcfAdd(Object.assign({},back),e.shade),_qcfPos(_qcfAdd(_qcfAdd(Object.assign({},d.on),d.good,-1),d.bad,-1)),(k,c)=>`Size ${k}: only ${c} of this size can still come back.`);if(no)return no;
    if(d.over&&n>d.unseen)return`${e.passId} is closed, so no more pieces can come back on it. Afnan, Ammar or Mustafa can open it again on the gate pass.`;
    return d.seen+n>d.sent?`${d.sent} went out, so not more than that can come back.`:'';
  }
  if(!d.homeN)return'Count what came back from the garment dye first.';
  if(e.what==='route')return e.to!=='labels'&&!d.jobs.some(j=>j.kind===e.to)?'Pick where the pieces go.':d.routes.some(r=>r.to===e.to)?'This is said already.':'';
  if(e.what==='after'){
    if(!_qcfWhole(e.sizes)||!_qcfSum(e.sizes))return'Write the pieces you counted.';
    const twice=_qcfIds(e).find(id=>d.labels.some(b=>b.id===id&&b.linked));if(twice)return'Somebody counted this batch already.';
    if(_qcfSum(e.sizes)>d.here)return d.next.map(x=>_qcfPcs(x.n)+' are still at '+x.dest).join(', ')+'. '+(d.here?`Only ${d.here} are here to count.`:'Count them when they are back.');
    return over(e.sizes,d.afterMax,(k,c)=>c?`Size ${k}: only ${c} are back from the dye and not counted again yet.`:`Size ${k}: every piece that came back is counted already.`);
  }
  return'Unknown entry.';
}

/* The check sheet that QC prints and fills by hand: the numbers of the paper (js/print-engine.js 'qc-check'). kind 'batch' (b: one of qcfBatches) or 'back' (from the vendor of pass p).
   faults: names for the fault columns; the rest stay empty to write on. */
function qcfSheet(po,kind,x,o){
  o=o||{};const back=kind==='back',items=back?(x.items||[]).reduce((m,i)=>_qcfAdd(m,{[i.size]:i.units}),{}):x.good,bad=back?{}:x.bad,sizes=qcfSizes(back?items:x.all);
  return{documentNumber:po.id,id:po.id,kind,title:back?'Check: pieces back from '+(x.dest||'the vendor'):'Check: batch from stitching',article:[po.code,po.name].filter(Boolean).join(' · '),
    facts:back?[['Gate pass',x.id],['Vendor',x.dest||''],['Work',x.purpose||''],['Sent',o.sentOn||''],['Pieces sent',String(_qcfSum(items))],['Back before',String(_qcfN(x.returnedQty))]]
      :[['Sent by',x.by],['Sent on',o.sentOn||''],['Pieces',String(x.sent)],['Damaged',String(x.damaged)]],
    cols:back?['Sent','Back','Passed']:['Sent','Counted','Passed'],faults:(o.faults||[]).slice(0,5),tail:back?['Wrong shade','Damaged','Missing']:['Repair','B-stock'],
    rows:sizes.map(s=>({size:s,sent:String((items[s]||0)+(bad[s]||0))})),total:String(_qcfSum(items)+_qcfSum(bad)),productImage:po.imgFront||'',barcode:o.barcode||null,printedAt:o.printedAt||'',printedBy:o.by||''};
}
/* ── the writer: never throws, {ok, already?, entry, po} or {ok:false, code, error} ── */
function qcfNewId(){return'QF-'+Date.now()+'-'+_phRand(4,'0123456789abcdefghijklmnopqrstuvwxyz');}
const _qcfMay=()=>typeof qcdCan==='function'&&qcdCan('receive')===true;   // the QC logins and the three managers; never the test login
const _QCF_NO='Only QC, Afnan, Ammar and Mustafa can save this.';
// The entry as it is stored: only what this kind of entry carries, with who and when.
function _qcfClean(e,now){
  const a=_phActor({}),keys={batch:['lotId','stitchIds'],lotdone:['have','want','why'],dyeback:['passId','good','bad','shade','faults','back'],route:['to'],after:['sizes','stitchIds'],late:['passId','from','to','asked'],miss:['passId','qty'],mended:['src','size','qty'],again:['src','size','qty'],undo:['undo','why']}[e.what]||[];
  const x={id:String(e.id||''),what:e.what};
  keys.forEach(k=>{let v=e[k];if(v===undefined||v===null)return;if(typeof v==='string')v=v.trim().slice(0,300);else if(_qcfObj(v))v=_qcfPos(v);else if(Array.isArray(v)){if(!v.length)return;v=v.slice(0,60);}x[k]=v;});
  return Object.assign(x,{at:now,by:a.u,byName:a.name,day:phDay(now)});
}
/* Inside a transaction: the live PO with this entry judged. {already} or {list, entry, po}. passes: undefined = read them here. */
async function _qcfJudge(tx,poId,e,now,passes){
  const s=await tx.get(doc(db,'pos',poId)),po=s&&s.exists()?Object.assign({},s.data(),{id:poId}):null;if(!po)throw _phRefuse('missing',poId+' is not on file any more.');
  const list=Array.isArray(po.qcLog)?po.qcLog:[];if(list.some(x=>x&&x.id===e.id))return{already:true,list,po};
  const all=passes||(qcfIsDye(po)?await vgpTxPasses(tx,poId,po):[]),no=qcfCheck(po,e,all,now);if(no)throw _phRefuse('refused',no);
  const entry=_qcfClean(e,now);return{entry,list:list.concat(entry),po,passes:all};
}
function _qcfHold(poId,list){   // the copies on this page; the live listeners bring the same (js/qc-live.js)
  if(typeof qclIsLive==='function'&&qclIsLive()&&typeof qclSeen==='function'&&qclSeen(poId)>0)return;
  const own=typeof _qcd!=='undefined'&&_qcd.pos&&Array.isArray(_qcd.pos.rows)?_qcd.pos.rows:[];
  (typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).concat(own).forEach(p=>{if(p&&(p.fbKey===poId||p.id===poId))p.qcLog=list;});
}
const _QCF_SAID={batch:'Stitching batch counted',lotdone:'Dye lot marked complete',dyeback:'Back from garment dye',route:'After dye',after:'Counted after dye',late:'Late piece added',miss:'Missing pieces reported',mended:'Repaired, joins the dye lot',again:'Second repair',undo:'QC entry taken back'};
const _qcfText=e=>[e.passId,e.to,e.size&&e.size+' '+e.qty,!e.size&&e.qty,e.sizes&&_qcfMapText(e.sizes),e.good&&'good '+_qcfSum(e.good),e.bad&&_qcfSum(e.bad)&&'damaged '+_qcfSum(e.bad),e.shade&&_qcfSum(e.shade)&&'wrong shade '+_qcfSum(e.shade),e.have!==undefined&&e.have+' of '+e.want,e.why].filter(Boolean).join(', ');
const _qcfMapText=m=>qcfSizes(m).map(k=>k+' '+m[k]).join(' · ');
const _qcfBusy={};
/* Adds one entry. e.id is made by the form before its first try (qcfNewId), so pressing again after a lost answer finds it and saves nothing twice. */
async function qcfSave(poId,e,o){
  const now=o&&typeof o.now==='number'?o.now:Date.now();
  if(!_qcfMay())return _phFail('forbidden',_QCF_NO);
  if(!e||!e.id)return _phFail('invalid','The entry has no id.');
  if(_phOffline())return _phFail('offline','No internet. Nothing is saved yet; your numbers stay here. Press again when it is back.');
  if(_qcfBusy[poId])return _phFail('busy','Still saving. Wait a moment.');
  _qcfBusy[poId]=true;
  try{
    let r=null;
    await _phSilent(true,()=>_qcfRun(async tx=>{r=null;const j=await _qcfJudge(tx,poId,e,now);r=j;if(!j.already)tx.update(doc(db,'pos',poId),{qcLog:j.list});}));
    _qcfHold(poId,r.list);if(!r.already)_phLog(_QCF_SAID[e.what],poId+' - '+_qcfText(r.entry));
    return{ok:true,already:!!r.already,entry:r.entry||r.list.find(x=>x.id===e.id),list:r.list};
  }catch(x){return x&&x.vgp?_phFail('offline',x.message):_phFromError(x);}
  finally{delete _qcfBusy[poId];}
}
async function _qcfRun(fn){for(let n=0;;n++){try{return await runTransaction(db,fn);}catch(e){if(!(e&&e.code==='aborted')||n>=3)throw e;await new Promise(r=>setTimeout(r,40+Math.random()*80));}}}
/* Pieces back from the garment dye. Good and damaged pieces go on the gate pass as a return (the existing _gpReturnOp, js/gatepass.js) and into qcLog in ONE transaction. Pieces somebody wrote as
   back on the pass already are only counted here. Wrong shade only: nothing is back, so the pass stays as it is. e: {id, what:'dyeback', passId, good, bad, shade, faults}; o: {date}. */
async function qcfSaveBack(poId,e,o){
  o=o||{};if(!_qcfMay())return _phFail('forbidden',_QCF_NO);
  if(_phOffline())return _phFail('offline','No internet. Nothing is saved yet; your numbers stay here. Press again when it is back.');
  const n=_qcfSum(e.good)+_qcfSum(e.bad);if(!n)return qcfSave(poId,e,o);
  let live;try{live=await vgpChain(poId);}catch(x){return _phFail('offline',`Could not read ${poId} and its gate pass. Nothing was saved.`);}
  if(!live.po)return _phFail('missing',poId+' is not on file any more.');
  const po=Object.assign({},live.po,{id:poId}),had=_qcfList(po.qcLog).find(x=>x.id===e.id);if(had){_qcfHold(poId,po.qcLog);return{ok:true,already:true,entry:had,list:po.qcLog};}
  const now=o.now||Date.now(),no=qcfCheck(po,e,live.passes,now);if(no)return _phFail('refused',no);
  const back=n-Math.max(0,qcfDye(po,live.passes,now).unseen);if(back<=0)return qcfSave(poId,e,o);
  if(_qcfBusy[poId])return _phFail('busy','Still saving. Wait a moment.');
  _qcfBusy[poId]=true;e=Object.assign({},e,{back});
  try{
    let r=null;const stop=(c,t)=>{throw Object.assign(new Error(t),{gpCode:c});};
    const also={reads:async(tx,pass)=>{
      try{r=await _qcfJudge(tx,poId,e,now,[pass]);}catch(x){if(x&&x.phRefusal)stop('qcf',x.phRefusal.error);throw x;}
      if(r.already)stop('qcf-had','Saved already.');
      if(n-Math.max(0,qcfDye(r.po,[pass],now).unseen)!==back)stop('qcf','Somebody changed the gate pass meanwhile. Look at the numbers and save again.');
    },writes:tx=>{tx.update(doc(db,'pos',poId),{qcLog:r.list});}};
    const bad=_qcfSum(e.bad),x=await _gpReturnOp('record',e.passId,{qty:back,date:o.date||_gpDayStr(),notes:bad?`QC counted ${bad} damaged`:'',also});
    if(x.ok){_gpApplyReturnOp(x.plan,x);if(r)_qcfHold(poId,r.list);_phLog(_QCF_SAID.dyeback,poId+' - '+_qcfText(r?r.entry:e));return{ok:true,entry:r?r.entry:e,list:r?r.list:null,ret:x.id};}
    if(x.code==='qcf-had'){_qcfHold(poId,r.list);return{ok:true,already:true,entry:r.list.find(y=>y.id===e.id),list:r.list};}
    return _phFail(x.code,x.error);
  }finally{delete _qcfBusy[poId];}
}
// The two halves of "one save" for a late piece: the edit of the pass (js/gp-edit.js) takes them into its own transaction.
function _qcfLateAlso(poId,e,now){
  const r={};
  return{r,also:{reads:async(tx,live)=>{try{delete r.already;Object.assign(r,await _qcfJudge(tx,poId,e,now,[live]));}catch(x){if(x&&x.phRefusal)throw Object.assign(new Error(x.phRefusal.error),{gpCode:'qcf'});throw x;}},writes:tx=>{if(!r.already)tx.update(doc(db,'pos',poId),{qcLog:r.list});}}};
}
/* A manager says yes to a request (js/gp-edit.js gpeApprove): when it adds pieces to the pass to the dyer, the line of the qcLog belongs to the same save. {also, done()} or null. */
function qcfLateOf(pass,items,req){
  const po=(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).find(p=>p&&p.id===pass.poId),from=_qcfN(pass.totalUnits),to=_qcfList(items).reduce((a,i)=>a+_qcfN(i.units),0);
  if(!qcfIsDye(po)||vgpKindOf(pass)!=='dye'||to<=from)return null;
  const key=po.fbKey||po.id,l=_qcfLateAlso(key,{id:'QF-'+req.id,what:'late',passId:pass.id,from,to,asked:req.requestedByName||req.requestedBy||''},Date.now());
  return{also:l.also,done:()=>_qcfHold(key,l.r.list)};
}
/* A late piece on the gate pass to the dyer. A manager's edit (gpeEdit, js/gp-edit.js) and its qcLog line are ONE transaction. The live rules let only the three managers and Abbas change a pass, so
   from a QC login it goes to them as the usual request (gpeRequest): {ok, asked:true}. add: {S:n}. */
async function qcfAddLate(poId,pass,add,why,id){
  if(!_qcfMay())return _phFail('forbidden',_QCF_NO);
  if(_phOffline())return _phFail('offline','No internet. Nothing is saved yet; your numbers stay here. Press again when it is back.');
  if(!_qcfWhole(add)||!_qcfSum(add))return _phFail('invalid','Write the late pieces as whole numbers.');
  const items=(pass.items||[]).map(i=>add[i.size]?{size:i.size,units:_qcfN(i.units)+add[i.size]}:Object.assign({},i)),from=_qcfN(pass.totalUnits),to=from+_qcfSum(add),now=Date.now();
  Object.keys(add).filter(s=>!items.some(i=>i.size===s)).forEach(s=>items.push({size:s,units:add[s]}));
  const input={baseRev:parseInt(pass.rev,10)||0,reason:String(why||'').trim()||'Late piece',items},e={id,what:'late',passId:pass.id,from,to};
  if(!gpeIsManager(_phActor({}).u)){const r=await gpeRequest('edit',pass.id,input);return r.ok?{ok:true,asked:true}:_phFail(r.code,r.error);}
  const late=_qcfLateAlso(poId,e,now),r=late.r,also=late.also;
  const x=await gpeEdit(pass.id,input,{also});
  if(!x.ok){   // the answer of an earlier press may have been lost: then the pass is changed already and the line is on the PO
    try{const s=await getDoc(doc(db,'pos',poId)),l=s.exists()&&s.data().qcLog||[],had=!(s.metadata&&s.metadata.fromCache)&&l.find(y=>y.id===id);if(had){_qcfHold(poId,l);if(typeof gplReload==='function')gplReload({});return{ok:true,already:true,entry:had};}}catch(y){/* the reason below stands */}
    return _phFail(x.code,x.error);
  }
  _qcfHold(poId,r.list);return{ok:true,entry:r.entry};
}
/* For the receipt writer (js/ph-qc-write.js phQcAddLot, opts.batch {id, stitchIds}): the qcLog list with the batch entry, for the same transaction. Throws a refusal. */
function qcfLotLog(po,batch,lotId,sizes,now){
  const list=Array.isArray(po.qcLog)?po.qcLog:[],e={id:batch.id,what:'batch',lotId,stitchIds:batch.stitchIds},no=qcfCheck(po,e,[],now,{lot:sizes});
  if(no)throw _phRefuse('refused',no);
  return list.concat(_qcfClean(e,now));
}
if(typeof module!=='undefined'&&module.exports)module.exports={QCF_STEPS,QCF_WAIT_DAYS,QCF_DYE_DAYS,QCF_DYE_LATE,QCF_ROUNDS,QCF_WHATS,qcfSizes,qcfEntries,qcfSent,qcfReceived,qcfBatches,qcfHandover,qcfRepairs,qcfIsDye,qcfPassRoom,qcfPassStop,qcfDye,qcfShort,qcfFewer,qcfCheck,qcfSheet,qcfLost,qcfLostText,qcfLotStop,qcfUndone,qcfUndoneWhy};

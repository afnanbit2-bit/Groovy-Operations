/* qc-steps.js: QC of a new-style PO between stitching and the warehouse, worked out from what is on file. Prefix qcs / _qcs / QCS_.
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
const QCS_STEPS=Object.freeze(['Draft','Cut','Counting','Lot full','Gate pass','At the dyer','Back, count it','Next work','Count again','Ready to barcode']);
const QCS_WAIT_DAYS=3;                  // a lot waits so long for damaged pieces, from the day the last good piece was stitched
const QCS_DYE_DAYS=4,QCS_DYE_LATE=10;   // normal at the dyer, and late
const QCS_ROUNDS=2;                     // a piece is repaired at most twice
const QCS_LOG_MAX=400;
const QCS_REPAIR=Object.freeze(['rafu','washing','alteration']);
const QCS_WHATS=Object.freeze(['batch','lotdone','dyeback','route','after','late','miss','mended','again','undo']);
const _qcsV=()=>typeof vgpPassesOf==='function'?{vgpPassesOf,vgpOutside,vgpBefore,vgpJobs}:require('./vendor-pass.js');

const _qcsObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const _qcsList=x=>(Array.isArray(x)?x:[]).filter(_qcsObj);
const _qcsN=v=>{const n=Number(v);return isFinite(n)?n:0;};
const _qcsSum=m=>Object.values(m||{}).reduce((a,v)=>a+_qcsN(v),0);
function _qcsAdd(to,m,sign){Object.keys(m||{}).forEach(k=>{const n=(to[k]||0)+(sign||1)*_qcsN(m[k]);if(n)to[k]=n;else delete to[k];});return to;}
const _qcsPos=m=>Object.fromEntries(Object.entries(m).filter(e=>e[1]>0));
const _qcsDayNo=ms=>Math.floor((ms+5*3600000)/864e5);   // the day in Pakistan, as a number
const _qcsMs=v=>{const n=typeof v==='number'?v:Date.parse(v);return isFinite(n)?n:null;};
const _qcsPcs=n=>n+(n===1?' piece':' pieces');
const _QCS_ORDER=['XXS','XS','S','M','L','XL','XXL','2XL','XXXL','3XL','4XL','5XL'];
function qcsSizes(){   // every size named in some maps, in the usual order
  const s=new Set();[].forEach.call(arguments,m=>Object.keys(m||{}).forEach(k=>s.add(k)));
  const at=k=>{const i=_QCS_ORDER.indexOf(k.toUpperCase());return i<0?99:i;};
  return[...s].sort((a,b)=>at(a)-at(b)||a.localeCompare(b,'en',{numeric:true}));
}

/* ── the log and what stitching sent ── */
// Entries that stand: no undo entry, and none that was taken back.
function _qcsStand(l){l=_qcsList(l);const gone=new Set(l.filter(e=>e.what==='undo').map(e=>e.undo));return l.filter(e=>e.what!=='undo'&&!gone.has(e.id));}
function qcsEntries(po,what){const l=_qcsStand(po&&po.qcLog);return what?l.filter(e=>e.what===what):l;}
// Stitching's own rule says which of its entries stand (js/stitch-core.js); sizes are the good pieces, bad the damaged ones, and both come to QC.
const _qcsStitch=po=>(typeof stcStands==='function'?stcStands:require('./stitch-core.js').stcStands)(po);
// The batches stitching sent: lot 'sew' (before QC counts the first time) or 'labels' (after the garment dye).
function qcsSent(po,lot){
  return _qcsStitch(po).filter(e=>e.what==='out'&&(e.lot||'sew')===(lot||'sew')).map(e=>{
    const all=_qcsPos(_qcsAdd(_qcsAdd({},e.sizes),e.bad));return{id:e.id,at:_qcsMs(e.at),by:e.byName||e.by||'',good:_qcsPos(_qcsAdd({},e.sizes)),bad:_qcsPos(_qcsAdd({},e.bad)),all,sent:_qcsSum(e.sizes),damaged:_qcsSum(e.bad),total:_qcsSum(all)};
  }).filter(b=>b.total>0);
}
function qcsReceived(po){const o={};_qcsList(po&&po.packingReceipts).forEach(e=>{if(e.size)_qcsAdd(o,{[e.size]:e.qty});});return _qcsPos(o);}
// What one receipt of QC holds, or null when it is cancelled or not on the PO.
function _qcsLot(po,lotId){
  const l=_qcsList(po&&po.packingReceipts);if(!lotId||l.some(e=>e.voidOf===lotId))return null;
  const o={};l.filter(e=>e.receiptId===lotId).forEach(e=>_qcsAdd(o,{[e.size]:e.qty}));return Object.keys(o).length?o:null;
}
/* The stitching batches with QC's count: each has {linked, lotId, counted, diff, sizes:{S:diff}}. linked: QC said it counted this one, and that receipt was not cancelled. diff: counted less sent,
   null when it is not known. One receipt for several batches: the difference is of all of them together (with: their ids). */
function qcsBatches(po){
  const l=qcsSent(po,'sew'),links=qcsEntries(po,'batch').filter(e=>!e.lotId||_qcsLot(po,e.lotId));
  return l.map(b=>{
    const k=links.find(e=>_qcsIds(e).includes(b.id)),got=k&&_qcsLot(po,k.lotId);
    if(!k)return Object.assign({linked:false,lotId:'',counted:null,diff:null,sizes:{},with:[]},b);
    const mates=l.filter(x=>_qcsIds(k).includes(x.id)),sizes=got?mates.reduce((o,x)=>_qcsAdd(o,x.all,-1),Object.assign({},got)):{};
    return Object.assign({linked:true,lotId:k.lotId||'',counted:got,diff:got?_qcsSum(got)-mates.reduce((a,x)=>a+x.total,0):null,sizes,with:mates.map(x=>x.id)},b);
  });
}
const _qcsIds=e=>Array.isArray(e.stitchIds)?e.stitchIds:[];
/* {sent, damaged, counted, open:[batches not counted], short}. short: pieces of the batches QC counted that it did not find, and has not found since. */
function qcsHandover(po){
  const l=qcsBatches(po),done=l.filter(b=>b.linked),got=_qcsSum(qcsReceived(po)),sum=(a,k)=>a.reduce((n,b)=>n+b[k],0);
  return{sent:sum(l,'sent'),damaged:sum(l,'damaged'),total:sum(l,'total'),counted:got,open:l.filter(b=>!b.linked),short:Math.max(0,sum(done,'total')-got)};
}

/* ── how it was sorted, and repairs ── */
function _qcsSorted(po){   // {kind:{S:n}}
  const o={};_qcsList(po&&po.qcDispositions).forEach(e=>{if(e.size&&e.kind)_qcsAdd(o[e.kind]=o[e.kind]||{},{[e.size]:e.qty});});return o;
}
/* Every repair group of a PO, the oldest first: {id, size, kind, faults, at, by, qty, done, open, mended, more, second, round, again, againAt}. A group is one repair row of qcDispositions, less what
   was cancelled. open = more + second: out for (or just back from) the first repair, and those in their second, the last one. Only `more` pieces may be sent once more. mended: repaired before the
   garment dye, they are in the lot. A result row carries the repair it came back from (round 1 or 2); one without it is taken off the first, so a third repair can never slip in. The one place for this rule. */
function qcsRepairs(po){
  const rows=_qcsList(po&&po.qcDispositions),isRes=e=>e.kind==='rework_to_barcode'||e.kind==='rework_to_bstock',sum=(l,f)=>l.filter(f).reduce((n,e)=>n+_qcsN(e.qty),0);
  const roundOf=x=>x.voidOf?(rows.find(y=>'QCV-'+y.id===x.id)||x).round:x.round;   // a row that takes a result back names no round (js/qc-v1-write.js qcUndoRework): it has that of the row it takes back
  const L=qcsEntries(po),gs=rows.filter(e=>QCS_REPAIR.includes(e.kind)&&_qcsN(e.qty)>=0).map(e=>{
    const mine=x=>x.src===e.id&&x.size===e.size;
    return{row:e,qty:_qcsN(e.qty)+sum(rows,x=>mine(x)&&QCS_REPAIR.includes(x.kind)&&_qcsN(x.qty)<0),again:L.filter(x=>x.what==='again'&&mine(x)),
      done:sum(rows,x=>mine(x)&&isRes(x)),done2:sum(rows,x=>mine(x)&&isRes(x)&&roundOf(x)===2),mendQ:sum(L,x=>x.what==='mended'&&mine(x))};
  }).filter(g=>g.qty>0);
  const loose={};rows.filter(e=>isRes(e)&&!gs.some(g=>g.row.id===e.src&&g.row.size===e.size)).forEach(e=>_qcsAdd(loose,{[e.size]:e.qty}));   // old results name no group: they are taken off the oldest
  gs.forEach(g=>{const z=g.row.size,t=Math.min(Math.max(0,g.qty-g.done),Math.max(0,loose[z]||0));g.done+=t;loose[z]=(loose[z]||0)-t;});
  return gs.map(g=>{
    const e=g.row,open=Math.max(0,g.qty-g.done),more=Math.min(open,Math.max(0,g.qty-sum(g.again,()=>true)-(g.done-g.done2)));
    return{id:e.id,size:e.size,kind:e.kind,faults:_qcsList(e.faults).map(f=>({f:String(f.f),n:Math.min(_qcsN(f.n),g.qty)})).filter(f=>f.n>0),at:_qcsMs(e.at||e.ts),by:e.by||'',qty:g.qty,done:g.done,open,
      mended:Math.min(g.mendQ,open),more,second:open-more,round:open&&!more?QCS_ROUNDS:1,again:g.again,againAt:g.again.reduce((m,x)=>Math.max(m,_qcsN(x.at)),0)};
  }).sort((a,b)=>(a.at||0)-(b.at||0));
}
/* Pieces QC had counted that a vendor lost afterwards (a pass of the garment dye, or of a job behind it, that was closed short): {n, sizes, open, list:[{id, dest, n, sizes}]}. New-style POs only.
   sizes: worked out where they are certain (QC counted by size what came back from the dye; nothing came back; the pass has one size). open: the pieces whose size nobody knows; never guessed. */
function qcsLost(po,passes){
  const out={n:0,sizes:{},open:0,list:[]};if(!po||po.flow!==2)return out;
  const V=_qcsV(),L=qcsEntries(po,'dyeback');
  V.vgpJobs(po).filter(j=>j.at!=='cut').forEach(j=>V.vgpPassesOf(po,j.kind,passes||[]).filter(p=>p.closedShort&&!p.expectReturn).forEach(p=>{
    const n=Math.max(0,_qcsN(p.totalUnits)-_qcsN(p.returnedQty));if(!n)return;
    const left=_qcsList(p.items).reduce((o,i)=>_qcsAdd(o,{[i.size]:i.units}),{});
    L.filter(e=>e.passId===p.id).forEach(e=>_qcsAdd(_qcsAdd(left,e.good,-1),e.bad,-1));
    const k=Object.keys(left),sizes=k.length===1?{[k[0]]:n}:Object.values(left).every(v=>v>0)&&_qcsSum(left)===n?left:null;
    out.n+=n;if(sizes)_qcsAdd(out.sizes,sizes);else out.open+=n;out.list.push({id:p.id,dest:p.dest||j.vendor,n,sizes});
  }));
  return out;
}
// "3 lost at Febknit (GP-951): M 2 · L 1", one line for each pass.
const qcsLostText=l=>l.list.map(x=>`${x.n} lost at ${x.dest} (${x.id})${x.sizes?': '+_qcsMapText(x.sizes):', the sizes were not written'}`);

/* ── garment dye ── */
const qcsIsDye=po=>!!(po&&po.flow===2&&po.work&&po.work.dye);
/* How many pieces of a size may still become ready (passed, or repaired and passed): only those counted after the garment dye. Infinity for every other PO. */
function qcsPassRoom(po,size){
  if(!qcsIsDye(po))return Infinity;
  const s=_qcsSorted(po),n=k=>(s[k]&&s[k][size])||0;let after=0;qcsEntries(po,'after').forEach(e=>{after+=_qcsN((e.sizes||{})[size]);});
  return Math.max(0,after-n('passed')-n('rework_to_barcode'));
}
/* Why qty more pieces of a size cannot be sorted as passed now ('' = they can). Asked inside the save, on the live PO (window.qcRecord, js/production.js). */
function qcsPassStop(po,size,qty){
  if(!(_qcsN(qty)>0))return'';
  const room=qcsPassRoom(po,size);if(qty<=room)return'';
  return`This is a garment dye PO. ${room?`Only ${_qcsPcs(room)} of size ${size} can pass now`:`No piece of size ${size} can pass yet`}: pieces pass only after they are counted again after the garment dye (QC Department, Garment dye). Repair and B-stock can be saved now.`;
}
/* Why the one gate pass to the dyer cannot be made now ('' = it can): the lot is full, or QC marked it complete, and only pieces that are ready go. Asked by every button for that pass and again inside the
   save (js/vendor-pass.js vgpMake). sizes: {S:n} of the pass, when they are typed. */
function qcsLotStop(po,passes,sizes){
  const d=qcsDye(po,passes,0);if(!d||d.pass||d.before)return'';
  if(d.step!==5)return`QC has ${d.haveN} of ${d.want}. The garment dye has one gate pass for the whole PO, so the lot must be full, or QC marks it complete first (QC Department, Garment dye).`;
  const k=Object.keys(sizes||{}).find(z=>sizes[z]>(d.have[z]||0));
  return k?`Size ${k}: only ${d.have[k]||0} can go. The rest is in repair or B-stock.`:'';
}
/* Everything about one garment dye PO: null for any other. passes: the gate passes in memory (or the server's). now: ms.
   step 1 to 10 (QCS_STEPS) is what the PO waits for. need: QC has something to do now. */
function qcsDye(po,passes,now){
  if(!qcsIsDye(po))return null;
  const V=_qcsV(),all=passes||[],cut=_qcsPos(_qcsAdd({},po.cutQty)),cutN=_qcsSum(cut),got=qcsReceived(po),sorted=_qcsSorted(po),reps=qcsRepairs(po),H=qcsHandover(po),L=qcsEntries(po);
  const before=V.vgpBefore(po,'dye',all),pass=V.vgpPassesOf(po,'dye',all)[0]||null,vendor=(V.vgpJobs(po).find(j=>j.kind==='dye')||{}).vendor||'Febknit';
  const D={po,vendor:pass&&pass.dest||vendor,before,pass,cut,cutN,got,gotN:_qcsSum(got),hand:H,want:Math.max(0,cutN-V.vgpOutside(po,all).lost)};
  // before the dye: what can go on the pass now = counted, less what is in repair and what is B-stock
  const away={};_qcsList(po.qcDispositions).forEach(e=>{if((e.kind==='bstock'||e.kind==='rework_to_bstock')&&!(pass&&(_qcsMs(e.at||e.ts)||0)>=(pass.ts||0)))_qcsAdd(away,{[e.size]:e.qty});});
  D.boxN=_qcsSum(away);   // B-stock found before the dye: those pieces are settled, nobody waits for them
  D.repair={};reps.forEach(g=>{if(g.open-g.mended>0)_qcsAdd(D.repair,{[g.size]:g.open-g.mended});});_qcsAdd(away,D.repair);
  D.have=_qcsPos(_qcsAdd(Object.assign({},got),away,-1));D.haveN=Math.min(_qcsSum(D.have),D.want||Infinity);
  D.short=Math.max(0,D.want-D.haveN-D.boxN);D.lotdone=qcsEntries(po,'lotdone').pop()||null;D.full=cutN>0&&D.short===0;D.reps=reps;
  // the wait: from the last good piece stitched. Without the stitching page's list: from QC's last count
  const outs=qcsSent(po,'sew').filter(b=>b.sent>0),lastR=_qcsList(po.packingReceipts).filter(e=>_qcsN(e.qty)>0).reduce((m,e)=>Math.max(m,_qcsMs(e.ts)||0),0);
  const from=outs.length?Math.max.apply(null,outs.map(b=>b.at||0)):lastR,sewing=outs.length?Math.max(0,D.want-H.total):0;
  D.wait={from:from||null,days:from?Math.max(0,_qcsDayNo(now)-_qcsDayNo(from)):0,sewing};D.wait.over=!pass&&!before&&!D.full&&!D.lotdone&&!sewing&&D.gotN>0&&D.wait.days>=QCS_WAIT_DAYS;
  // at the dyer and back
  D.on=pass?(Array.isArray(pass.items)?pass.items:[]).reduce((o,i)=>_qcsAdd(o,{[i.size]:i.units}),{}):{};D.sent=pass?_qcsN(pass.totalUnits):0;D.back=pass?Math.min(D.sent,_qcsN(pass.returnedQty)):0;
  D.over=!!pass&&pass.expectReturn!==true&&!!(pass.closedAt||pass.closedShort||pass.returnStatus==='Complete');D.left=pass?D.sent-D.back:0;D.out=D.over?0:D.left;D.lost=D.over?D.left:0;
  D.outDays=pass&&!D.over&&pass.ts?Math.max(0,_qcsDayNo(now)-_qcsDayNo(pass.ts)):0;D.late=D.outDays>QCS_DYE_LATE?'late':D.outDays>QCS_DYE_DAYS?'due':'';
  const mine=pass?L.filter(e=>e.what==='dyeback'&&e.passId===pass.id):[],sum=k=>mine.reduce((o,e)=>_qcsAdd(o,e[k]),{});
  D.good=sum('good');D.bad=sum('bad');D.shade=sum('shade');D.goodN=_qcsSum(D.good);D.badN=_qcsSum(D.bad);D.shadeN=_qcsSum(D.shade);D.seen=D.goodN+D.badN;D.unseen=D.back-D.seen;   // unseen > 0: back on the pass, not counted by size here
  D.miss=pass?L.filter(e=>e.what==='miss'&&e.passId===pass.id).pop()||null:null;if(D.miss&&!D.out)D.miss=null;
  // after the dye
  D.routes=qcsEntries(po,'route');D.jobs=V.vgpJobs(po).filter(j=>j.at==='dye').map(j=>({kind:j.kind,label:j.label,vendor:j.vendor,passes:V.vgpPassesOf(po,j.kind,all),before:V.vgpBefore(po,j.kind,all)}));
  D.after=L.filter(e=>e.what==='after').reduce((o,e)=>_qcsAdd(o,e.sizes),{});D.afterN=_qcsSum(D.after);
  D.home=before&&before.was==='back'?Object.assign({},got):_qcsAdd(Object.assign({},D.good),D.bad);D.homeN=_qcsSum(D.home);   // what is back in the factory, by size
  D.next=D.jobs.reduce((l,j)=>l.concat(j.passes.filter(p=>p.expectReturn===true).map(p=>({dest:p.dest||j.vendor,n:Math.max(0,_qcsN(p.totalUnits)-_qcsN(p.returnedQty))}))),[]).filter(x=>x.n>0);D.nextN=D.next.reduce((a,x)=>a+x.n,0);   // out with a later job
  D.here=Math.max(0,D.homeN-Math.max(D.afterN,D.nextN));   // in the factory and not counted again yet
  D.afterMax=_qcsPos(_qcsAdd(Object.assign({},D.home),D.after,-1));D.expect=before&&before.was==='back'?D.gotN:D.goodN;D.afterLeft=Math.max(0,D.expect-D.afterN);
  const used=new Set(qcsEntries(po,'after').reduce((a,e)=>a.concat(_qcsIds(e)),[]));D.labels=qcsSent(po,'labels').map(b=>Object.assign({linked:used.has(b.id)},b));
  D.ready={};['passed','rework_to_barcode'].forEach(k=>_qcsAdd(D.ready,sorted[k]));D.readyN=_qcsSum(D.ready);
  D.sizes=qcsSizes(cut,got,D.on,D.good,D.bad,D.after);
  const gone=before&&before.was==='out',home=before&&before.was==='back';
  D.step=!cutN?1:gone?6:pass&&!D.back&&!D.seen&&!D.over?6:pass&&(D.out>0||D.unseen>0)?7:pass||home?(D.expect>0&&D.afterLeft===0?10:D.routes.length||D.afterN?9:pass&&!D.expect?7:8):D.full||D.lotdone?5:D.wait.over?4:D.gotN||H.total?3:2;
  D.need=D.wait.over||D.step===5||D.step===7||D.step===8||D.step===9&&(D.labels.some(b=>!b.linked)||!D.labels.length&&D.jobs.every(j=>j.passes.length&&j.passes.every(p=>p.expectReturn!==true)))||H.open.length>0&&D.step<5||!!D.late;
  D.say=_qcsSay(D);
  return D;
}
/* What is still to do at QC after the garment dye before the PO may be closed: the count after the last work. Closing before it would take the PO off the Garment dye tab with pieces that can never pass.
   Same shape as an outside job, so a manager drops it with a reason in the same way (js/vendor-pass.js vgpNotDone). */
const _qcsUncounted=(po,passes)=>{const d=qcsDye(po,passes,0);return d&&(d.pass||d.before)&&(d.unseen>0||d.expect>0&&d.afterLeft>0)?d:null;};
const qcsUndone=(po,passes)=>_qcsUncounted(po,passes)?[{kind:'after',label:'count after the garment dye',vendor:'',at:'dye'}]:[];
function qcsUndoneWhy(po,passes){const d=_qcsUncounted(po,passes);return!d?'':d.unseen>0?`${_qcsPcs(d.unseen)} came back from the garment dye and are not counted by QC yet. Count them in QC Department, Garment dye.`:`Only ${d.afterN} of ${_qcsPcs(d.expect)} are counted again after the garment dye. Pieces pass only after that count (QC Department, Garment dye).`;}
function _qcsSay(D){   // where it is, in one line
  const t=[];
  if(D.step===1)return D.po.poStatus==='reserved'||!D.po.poStatus?'Draft. Nothing is cut yet':'Being cut';
  if(D.step===2)return'Cut, '+_qcsPcs(D.cutN)+'. Nothing came to QC yet';
  if(D.step<=4){
    const fix=_qcsSum(D.repair),wait=D.hand.open.reduce((n,b)=>n+b.total,0),rest=D.short-fix-wait-D.wait.sewing;   // each piece that is not here is named once
    t.push(`QC has ${D.haveN} of ${D.want}`);if(wait)t.push(wait+' sent but not counted');if(D.boxN)t.push(D.boxN+' B-stock');if(fix)t.push(fix+' in repair');if(rest>0)t.push(rest+' short');if(D.wait.sewing)t.push(D.wait.sewing+' still at stitching');
    else if(D.wait.from&&!D.wait.over)t.push(`waits up to ${QCS_WAIT_DAYS} days, day ${D.wait.days+1}`);
    return(D.wait.over?'Can go forward: waited '+D.wait.days+' days. ':'')+t.join(', ');
  }
  if(D.step===5)return`${D.full?'The lot is full, ':'Marked complete, '}${_qcsPcs(D.haveN)}${D.short?', '+D.short+' short':''}. Make the gate pass`;
  if(D.step===6)return D.before?'At '+D.vendor+', sent before this app made the gate pass':`${_qcsPcs(D.sent)} at ${D.vendor}, day ${D.outDays+1}${D.late==='late'?'. Late':D.late?'. More than '+QCS_DYE_DAYS+' days':''}`;
  if(D.step===7){if(D.back||D.seen)t.push(`${D.back} of ${D.sent} back`);if(D.out)t.push(D.out+' still at '+D.vendor);if(D.unseen>0)t.push(D.unseen+' not counted here yet');if(D.shadeN)t.push(D.shadeN+' sent back for the shade');if(D.badN)t.push(D.badN+' damaged');if(D.late==='late')t.push('late');return t.join(', ')||D.lost+' did not come back';}
  if(D.step===8)return _qcsPcs(D.expect)+' back. Say where they go next';
  if(D.step===9)return`${D.afterN} of ${D.expect} counted after the last work${D.next.map(x=>', '+x.n+' at '+x.dest).join('')}`;
  return`${_qcsPcs(D.afterN)} can be sorted, ${D.readyN} passed`;
}
/* Pieces that are missing at QC and not settled: not found in a batch QC counted, or left out of a garment dye lot. A closed PO is settled. */
function qcsShort(po,passes,now){
  if(!po||po.flow!==2||po.currentStage==='completed'||po.poStatus==='cancelled')return 0;
  const a=qcsHandover(po).short,d=qcsIsDye(po)?qcsDye(po,passes,now||0):null;
  return Math.max(a,d&&(d.pass?Math.max(0,d.want-d.sent-d.boxN):d.lotdone?d.short:0));
}
/* A PO made for overselling, all of it sorted, with fewer passed than ordered (that many were put on Shopify): {ordered, passed, fewer}, else null. */
function qcsFewer(po,passes){
  if(!po||po.flow!==2||po.oversell!==true||po.poStatus==='cancelled')return null;
  const ordered=_qcsN(po.qty)||_qcsSum(po.sizes),got=qcsReceived(po),gotN=_qcsSum(got),s=_qcsSorted(po),n=k=>_qcsSum(s[k]),first=n('passed')+n('bstock')+QCS_REPAIR.reduce((a,k)=>a+n(k),0);
  if(!gotN||gotN-qcsLost(po,passes).n>first||qcsRepairs(po).some(g=>g.open>0)||po.currentStage!=='completed'&&gotN<_qcsSum(po.cutQty)-_qcsV().vgpOutside(po,passes||[]).lost)return null;
  const passed=n('passed')+n('rework_to_barcode');return passed<ordered?{ordered,passed,fewer:ordered-passed}:null;
}

/* ── may this entry be added to this PO? ── */
const _qcsWhole=(m,zero)=>_qcsObj(m)&&Object.keys(m).length<=30&&Object.values(m).every(v=>Number.isInteger(v)&&v>=(zero?0:1)&&v<=100000);
/* '' = yes, else the reason. po: the live PO (its log without this entry). passes: its gate passes as the server has them. o.lot: the sizes of a receipt that is saved in the same step. */
function qcsCheck(po,e,passes,now,o){
  if(!po||po.flow!==2)return'This is not a new-style PO.';
  if(po.poStatus==='cancelled')return'This PO is cancelled.';
  if(!QCS_WHATS.includes(e.what))return'Unknown entry.';
  if(_qcsList(po.qcLog).length>=QCS_LOG_MAX)return'The QC list of this PO is full. Tell Afnan.';
  const over=(m,cap,say)=>{for(const k of Object.keys(m||{}))if(_qcsN(m[k])>(cap[k]||0))return say(k,cap[k]||0);return'';};
  if(e.what==='batch'){
    const ids=_qcsIds(e),l=qcsBatches(po);if(!ids.length)return'Pick the stitching batch.';
    for(const id of ids){const b=l.find(x=>x.id===id);if(!b)return'Stitching took this batch back. Look at the list again.';if(b.linked){const k=qcsEntries(po,'batch').find(x=>_qcsIds(x).includes(id));return`${k.byName||k.by} counted this batch already.`;}}
    return e.lotId&&!(o&&o.lot)&&!_qcsLot(po,e.lotId)?'That QC receipt is not on this PO.':'';
  }
  if(e.what==='again'||e.what==='mended'){
    const g=qcsRepairs(po).find(x=>x.id===e.src&&x.size===e.size);if(!g)return'That repair is not on this PO.';
    if(!Number.isInteger(e.qty)||e.qty<1)return'Write the pieces as a whole number.';
    if(e.what==='again')return e.qty<=g.more?'':g.open?`${g.more?'Only '+_qcsPcs(g.more):'None of these'} can be repaired again. A piece is repaired at most twice: then it is passed or B-stock.`:'Nothing of this repair is open.';
    if(!qcsIsDye(po))return'This PO has no garment dye.';
    if(_qcsV().vgpPassesOf(po,'dye',passes||[]).length)return'The gate pass to the dyer is made. Add a late piece to that pass instead.';
    return e.qty<=g.open-g.mended?'':`Only ${_qcsPcs(g.open-g.mended)} of this repair are open.`;
  }
  if(e.what==='undo'){
    const x=qcsEntries(po).find(y=>y.id===e.undo);if(!x)return'This was taken back already.';
    if(x.what==='again'){const g=qcsRepairs(po).find(y=>y.id===x.src&&y.size===x.size);return g&&g.second<_qcsN(x.qty)?'Some of these pieces already came back from the second repair, so this cannot be taken back.':'';}
    if(String(e.why||'').trim().length<3)return'Write why, at least 3 letters.';
    if(x.what==='late')return'This is a note of a change on the gate pass. Change the gate pass itself.';
    const rest=Object.assign({},po,{qcLog:_qcsList(po.qcLog).concat(e)});
    if(x.what==='after'){const s=_qcsSorted(po);for(const k of Object.keys(x.sizes||{})){let a=0;qcsEntries(rest,'after').forEach(y=>{a+=_qcsN((y.sizes||{})[k]);});const used=((s.passed||{})[k]||0)+((s.rework_to_barcode||{})[k]||0);if(a<used)return`${used} of size ${k} passed already, so this count cannot be taken back.`;}}
    if(x.what==='dyeback'){
      const d=qcsDye(po,passes,now);
      if(x.back&&d.pass&&d.pass.id===x.passId&&d.back>d.seen-_qcsSum(x.good)-_qcsSum(x.bad))return`These pieces are recorded as back on ${x.passId}. Afnan or Ammar removes that return on the gate pass first.`;
      const r=qcsDye(rest,passes,now);const no=over(r.after,r.home,k=>`Size ${k} was counted again after the dye. Take that count back first.`);if(no)return no;
    }
    if(x.what==='mended'||x.what==='lotdone'){if(_qcsV().vgpPassesOf(po,'dye',passes||[]).length)return'The gate pass to the dyer is made already.';}
    return'';
  }
  const d=qcsDye(po,passes,now);if(!d)return'This PO has no garment dye.';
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
    if(e.what==='miss')return!d.out?`Nothing is waited for on ${e.passId}.`:Number.isInteger(e.qty)&&e.qty>0&&e.qty<=d.out?'':`At most ${_qcsPcs(d.out)} can be missing.`;
    if(!['good','bad','shade'].every(k=>_qcsWhole(e[k]||{},true)))return'Use whole numbers only.';
    const back=_qcsAdd(_qcsAdd({},e.good),e.bad),n=_qcsSum(back);if(!n&&!_qcsSum(e.shade))return'Write the pieces that came.';
    const no=over(_qcsAdd(Object.assign({},back),e.shade),_qcsPos(_qcsAdd(_qcsAdd(Object.assign({},d.on),d.good,-1),d.bad,-1)),(k,c)=>`Size ${k}: only ${c} of this size can still come back.`);if(no)return no;
    if(d.over&&n>d.unseen)return`${e.passId} is closed, so no more pieces can come back on it. Afnan, Ammar or Mustafa can open it again on the gate pass.`;
    return d.seen+n>d.sent?`${d.sent} went out, so not more than that can come back.`:'';
  }
  if(!d.homeN)return'Count what came back from the garment dye first.';
  if(e.what==='route')return e.to!=='labels'&&!d.jobs.some(j=>j.kind===e.to)?'Pick where the pieces go.':d.routes.some(r=>r.to===e.to)?'This is said already.':'';
  if(e.what==='after'){
    if(!_qcsWhole(e.sizes)||!_qcsSum(e.sizes))return'Write the pieces you counted.';
    const twice=_qcsIds(e).find(id=>d.labels.some(b=>b.id===id&&b.linked));if(twice)return'Somebody counted this batch already.';
    if(_qcsSum(e.sizes)>d.here)return d.next.map(x=>_qcsPcs(x.n)+' are still at '+x.dest).join(', ')+'. '+(d.here?`Only ${d.here} are here to count.`:'Count them when they are back.');
    return over(e.sizes,d.afterMax,(k,c)=>c?`Size ${k}: only ${c} are back from the dye and not counted again yet.`:`Size ${k}: every piece that came back is counted already.`);
  }
  return'Unknown entry.';
}

/* The check sheet that QC prints and fills by hand: the numbers of the paper (js/print-engine.js 'qc-check'). kind 'batch' (b: one of qcsBatches) or 'back' (from the vendor of pass p).
   faults: names for the fault columns; the rest stay empty to write on. */
function qcsSheet(po,kind,x,o){
  o=o||{};const back=kind==='back',items=back?(x.items||[]).reduce((m,i)=>_qcsAdd(m,{[i.size]:i.units}),{}):x.good,bad=back?{}:x.bad,sizes=qcsSizes(back?items:x.all);
  return{documentNumber:po.id,id:po.id,kind,title:back?'Check: pieces back from '+(x.dest||'the vendor'):'Check: batch from stitching',article:[po.code,po.name].filter(Boolean).join(' · '),
    facts:back?[['Gate pass',x.id],['Vendor',x.dest||''],['Work',x.purpose||''],['Sent',o.sentOn||''],['Pieces sent',String(_qcsSum(items))],['Back before',String(_qcsN(x.returnedQty))]]
      :[['Sent by',x.by],['Sent on',o.sentOn||''],['Pieces',String(x.sent)],['Damaged',String(x.damaged)]],
    cols:back?['Sent','Back','Passed']:['Sent','Counted','Passed'],faults:(o.faults||[]).slice(0,5),tail:back?['Wrong shade','Damaged','Missing']:['Repair','B-stock'],
    rows:sizes.map(s=>({size:s,sent:String((items[s]||0)+(bad[s]||0))})),total:String(_qcsSum(items)+_qcsSum(bad)),productImage:po.imgFront||'',barcode:o.barcode||null,printedAt:o.printedAt||'',printedBy:o.by||''};
}
/* ── who is saving: the PIN of QC flow v1 ───────────────────────────────────────────────────────────────────────────────────────────
   With that switch on (js/qc-v1-write.js) a save by a QC login carries the stamp netlify/functions/qc-pin.js signs for the person who typed a PIN. Every screen of ours asks through qcsPin, and nowhere
   else. qcv1PinCheck, should QC flow v1 bring its own box, is used first: it answers {employeeId, stamp} or null. Until then the small box below asks the function.
   The PIN goes from the field to the function and is kept nowhere. Only the stamp is held, in memory, until it runs out (5 minutes). */
const qcsV1=()=>typeof qcv1On==='function'&&typeof session!=='undefined'&&!!session&&qcv1On(session.u)===true;
let _qcsHeld=null;   // {u, name, pin:{employeeId, stamp}, until}
const qcsPinHeld=()=>_qcsHeld&&typeof session!=='undefined'&&session&&_qcsHeld.u===session.u&&_qcsHeld.until>Date.now()?_qcsHeld:null;
function qcsPinForget(){_qcsHeld=null;}
// -> undefined (this save needs none) | {employeeId, stamp} | null (the person gave none)
async function qcsPin(){
  if(!qcsV1()||!qcfStampRequired(session.u)||_phOffline())return undefined;
  const had=qcsPinHeld();if(had)return had.pin;
  if(typeof qcv1PinCheck==='function')return(await qcv1PinCheck())||null;
  return _qcsPinBox(session.u);
}
// The person behind one save -> null (none needed) | {employeeId, byName} | {error}. o.pin: a stamp that was asked for already.
async function _qcsWho(o){
  if(o&&o.who!==undefined)return o.who;
  if(!qcsV1())return null;
  const pin=o&&o.pin?o.pin:await qcsPin();if(pin===null)return{error:_QCS_NOPIN};
  const w=qcv1Who(session.u,pin,Date.now());if(w.error)qcsPinForget();return w;
}
const _QCS_NOPIN='No PIN was entered.';
function _qcsPinBox(u){
  if(typeof document==='undefined'||!document.body||document.getElementById('qcs-pin'))return Promise.resolve(null);
  const people=qcfEmployeeIds().filter(id=>qcfMayActUnder(id,u)).map(qcfPerson);
  if(!people.length){if(typeof showToast==='function')showToast('Nobody on the QC list may save under the login "'+u+'". Ask an owner to put this login on the list.',true);return Promise.resolve(null);}
  return new Promise(resolve=>{
    const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e;},wrap=el('div','po-dlg'),card=el('div','po-dlg-card');
    wrap.id='qcs-pin';wrap.setAttribute('role','dialog');wrap.setAttribute('aria-modal','true');wrap.setAttribute('aria-labelledby','qcs-pin-t');wrap.appendChild(card);
    const t=el('div','po-dlg-msg','Who is saving this?');t.id='qcs-pin-t';card.appendChild(t);
    const field=(text,f)=>{const l=el('label','po-dlg-label',text);l.appendChild(f);card.appendChild(l);return f;};
    const who=field('Name',el('select','po-dlg-input'));who.id='qcs-pin-who';people.forEach(p=>{const o=el('option','',p.name);o.value=p.employeeId;who.appendChild(o);});
    const pin=field('PIN',el('input','po-dlg-input'));pin.id='qcs-pin-in';pin.type='password';pin.inputMode='numeric';pin.maxLength=6;pin.setAttribute('autocomplete','one-time-code');
    const say=el('div','qcs-pin-say');say.id='qcs-pin-say';say.setAttribute('role','alert');card.appendChild(say);
    const row=el('div','po-dlg-row'),no=el('button','btn btn-outline','Cancel'),ok=el('button','btn btn-primary','Save');no.type=ok.type='button';ok.id='qcs-pin-ok';row.appendChild(no);row.appendChild(ok);card.appendChild(row);
    let busy=false,over=false;
    const end=r=>{if(over)return;over=true;pin.value='';document.removeEventListener('keydown',key,true);if(wrap.parentNode)wrap.parentNode.removeChild(wrap);resolve(r);};
    const go=async()=>{
      if(busy)return;const typed=pin.value,id=who.value;pin.value='';
      if(!/^\d{4,6}$/.test(typed)){say.textContent='A PIN is 4 to 6 digits.';pin.focus();return;}
      busy=true;ok.disabled=true;say.textContent='';const r=await _qcsPinAsk(id,typed);busy=false;ok.disabled=false;if(over)return;
      if(!r.ok){say.textContent=r.error;pin.focus();return;}
      const p={employeeId:id,stamp:r.stamp};_qcsHeld={u,name:qcfPerson(id).name,pin:p,until:Math.min(Number(r.expiresAt)||0,Date.now()+300000)-15000};end(p);
    };
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();end(null);}else if(e.key==='Enter'&&e.target===pin){e.preventDefault();go();}};
    ok.addEventListener('click',go);no.addEventListener('click',()=>end(null));document.addEventListener('keydown',key,true);
    document.body.appendChild(wrap);pin.focus();
  });
}
// One question to the function -> {ok, stamp, expiresAt} | {ok:false, error}. Nothing typed is ever part of an error or a log.
async function _qcsPinAsk(employeeId,pin){
  try{
    const idToken=await auth.currentUser.getIdToken(),r=await fetch('/.netlify/functions/qc-pin',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'verify',idToken,employeeId,pin})});
    const j=await r.json().catch(()=>null);
    if(j&&j.ok===true&&typeof j.stamp==='string')return j;
    return{ok:false,error:j&&typeof j.error==='string'&&j.error?j.error:'The PIN could not be checked. Try again.'};
  }catch(e){return{ok:false,error:'The PIN could not be checked: no answer. Try again.'};}
}
// "Saving as Haris", with a way to change the person while the stamp still holds (a shared login). null when nobody typed a PIN yet.
function qcsPinEl(){
  const h=qcsPinHeld();if(!h||!qcsV1())return null;
  const e=document.createElement('div'),b=document.createElement('button');e.className='qcs-as';e.appendChild(document.createTextNode('Saving as '+h.name));
  b.type='button';b.textContent='Change';b.setAttribute('aria-label','Change who is saving');b.addEventListener('click',()=>{qcsPinForget();if(e.parentNode)e.parentNode.removeChild(e);});e.appendChild(b);return e;
}
/* ── the writer: never throws, {ok, already?, entry, po} or {ok:false, code, error} ── */
function qcsNewId(){return'QF-'+Date.now()+'-'+_phRand(4,'0123456789abcdefghijklmnopqrstuvwxyz');}
const _qcsMay=()=>typeof qcdCan==='function'&&qcdCan('receive')===true;   // the QC logins and the three managers; never the test login
const _QCS_NO='Only QC, Afnan, Ammar and Mustafa can save this.';
// The entry as it is stored: only what this kind of entry carries, with who and when.
function _qcsClean(e,now,who){
  const a=_phActor({}),keys={batch:['lotId','stitchIds'],lotdone:['have','want','why'],dyeback:['passId','good','bad','shade','faults','back'],route:['to'],after:['sizes','stitchIds'],late:['passId','from','to','asked'],miss:['passId','qty'],mended:['src','size','qty'],again:['src','size','qty'],undo:['undo','why']}[e.what]||[];
  const x={id:String(e.id||''),what:e.what};
  keys.forEach(k=>{let v=e[k];if(v===undefined||v===null)return;if(typeof v==='string')v=v.trim().slice(0,300);else if(_qcsObj(v))v=_qcsPos(v);else if(Array.isArray(v)){if(!v.length)return;v=v.slice(0,60);}x[k]=v;});
  return Object.assign(x,{at:now,by:a.u,byName:who&&who.byName||a.name,day:phDay(now)},who&&who.employeeId?{emp:who.employeeId}:{});
}
/* Inside a transaction: the live PO with this entry judged. {already} or {list, entry, po}. passes: undefined = read them here. */
async function _qcsJudge(tx,poId,e,now,passes,who){
  const s=await tx.get(doc(db,'pos',poId)),po=s&&s.exists()?Object.assign({},s.data(),{id:poId}):null;if(!po)throw _phRefuse('missing',poId+' is not on file any more.');
  const list=Array.isArray(po.qcLog)?po.qcLog:[];if(list.some(x=>x&&x.id===e.id))return{already:true,list,po};
  const all=passes||(qcsIsDye(po)?await vgpTxPasses(tx,poId,po):[]),no=qcsCheck(po,e,all,now);if(no)throw _phRefuse('refused',no);
  const entry=_qcsClean(e,now,who);return{entry,list:list.concat(entry),po,passes:all};
}
function _qcsHold(poId,list){   // the copies on this page; the live listeners bring the same (js/qc-live.js)
  if(typeof qclIsLive==='function'&&qclIsLive()&&typeof qclSeen==='function'&&qclSeen(poId)>0)return;
  const own=typeof _qcd!=='undefined'&&_qcd.pos&&Array.isArray(_qcd.pos.rows)?_qcd.pos.rows:[];
  (typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).concat(own).forEach(p=>{if(p&&(p.fbKey===poId||p.id===poId))p.qcLog=list;});
}
const _QCS_SAID={batch:'Stitching batch counted',lotdone:'Dye lot marked complete',dyeback:'Back from garment dye',route:'After dye',after:'Counted after dye',late:'Late piece added',miss:'Missing pieces reported',mended:'Repaired, joins the dye lot',again:'Second repair',undo:'QC entry taken back'};
const _qcsText=e=>[e.passId,e.to,e.size&&e.size+' '+e.qty,!e.size&&e.qty,e.sizes&&_qcsMapText(e.sizes),e.good&&'good '+_qcsSum(e.good),e.bad&&_qcsSum(e.bad)&&'damaged '+_qcsSum(e.bad),e.shade&&_qcsSum(e.shade)&&'wrong shade '+_qcsSum(e.shade),e.have!==undefined&&e.have+' of '+e.want,e.why].filter(Boolean).join(', ');
const _qcsMapText=m=>qcsSizes(m).map(k=>k+' '+m[k]).join(' · ');
const _qcsBusy={};
/* Adds one entry. e.id is made by the form before its first try (qcsNewId), so pressing again after a lost answer finds it and saves nothing twice. */
async function qcsSave(poId,e,o){
  if(!_qcsMay())return _phFail('forbidden',_QCS_NO);
  if(!e||!e.id)return _phFail('invalid','The entry has no id.');
  if(_phOffline())return _phFail('offline','No internet. Nothing is saved yet; your numbers stay here. Press again when it is back.');
  const who=await _qcsWho(o);if(who&&who.error)return _phFail('pin',who.error);
  if(_qcsBusy[poId])return _phFail('busy','Still saving. Wait a moment.');
  const now=o&&typeof o.now==='number'?o.now:Date.now();
  _qcsBusy[poId]=true;
  try{
    let r=null;
    await _phSilent(true,()=>_qcsRun(async tx=>{r=null;const j=await _qcsJudge(tx,poId,e,now,undefined,who);r=j;if(!j.already)tx.update(doc(db,'pos',poId),{qcLog:j.list});}));
    _qcsHold(poId,r.list);if(!r.already)_phLog(_QCS_SAID[e.what],poId+' - '+_qcsText(r.entry));
    return{ok:true,already:!!r.already,entry:r.entry||r.list.find(x=>x.id===e.id),list:r.list};
  }catch(x){return x&&x.vgp?_phFail('offline',x.message):_phFromError(x);}
  finally{delete _qcsBusy[poId];}
}
async function _qcsRun(fn){for(let n=0;;n++){try{return await runTransaction(db,fn);}catch(e){if(!(e&&e.code==='aborted')||n>=3)throw e;await new Promise(r=>setTimeout(r,40+Math.random()*80));}}}
/* Pieces back from the garment dye. Good and damaged pieces go on the gate pass as a return (the existing _gpReturnOp, js/gatepass.js) and into qcLog in ONE transaction. Pieces somebody wrote as
   back on the pass already are only counted here. Wrong shade only: nothing is back, so the pass stays as it is. e: {id, what:'dyeback', passId, good, bad, shade, faults}; o: {date}. */
async function qcsSaveBack(poId,e,o){
  o=o||{};if(!_qcsMay())return _phFail('forbidden',_QCS_NO);
  if(_phOffline())return _phFail('offline','No internet. Nothing is saved yet; your numbers stay here. Press again when it is back.');
  const n=_qcsSum(e.good)+_qcsSum(e.bad);if(!n)return qcsSave(poId,e,o);
  const who=await _qcsWho(o);if(who&&who.error)return _phFail('pin',who.error);o.who=who;
  let live;try{live=await vgpChain(poId);}catch(x){return _phFail('offline',`Could not read ${poId} and its gate pass. Nothing was saved.`);}
  if(!live.po)return _phFail('missing',poId+' is not on file any more.');
  const po=Object.assign({},live.po,{id:poId}),had=_qcsList(po.qcLog).find(x=>x.id===e.id);if(had){_qcsHold(poId,po.qcLog);return{ok:true,already:true,entry:had,list:po.qcLog};}
  const now=o.now||Date.now(),no=qcsCheck(po,e,live.passes,now);if(no)return _phFail('refused',no);
  const back=n-Math.max(0,qcsDye(po,live.passes,now).unseen);if(back<=0)return qcsSave(poId,e,o);
  if(_qcsBusy[poId])return _phFail('busy','Still saving. Wait a moment.');
  _qcsBusy[poId]=true;e=Object.assign({},e,{back});
  try{
    let r=null;const stop=(c,t)=>{throw Object.assign(new Error(t),{gpCode:c});};
    const also={reads:async(tx,pass)=>{
      try{r=await _qcsJudge(tx,poId,e,now,[pass],who);}catch(x){if(x&&x.phRefusal)stop('qcs',x.phRefusal.error);throw x;}
      if(r.already)stop('qcs-had','Saved already.');
      if(n-Math.max(0,qcsDye(r.po,[pass],now).unseen)!==back)stop('qcs','Somebody changed the gate pass meanwhile. Look at the numbers and save again.');
    },writes:tx=>{tx.update(doc(db,'pos',poId),{qcLog:r.list});}};
    const bad=_qcsSum(e.bad),x=await _gpReturnOp('record',e.passId,{qty:back,date:o.date||_gpDayStr(),notes:bad?`QC counted ${bad} damaged`:'',also});
    if(x.ok){_gpApplyReturnOp(x.plan,x);if(r)_qcsHold(poId,r.list);_phLog(_QCS_SAID.dyeback,poId+' - '+_qcsText(r?r.entry:e));return{ok:true,entry:r?r.entry:e,list:r?r.list:null,ret:x.id};}
    if(x.code==='qcs-had'){_qcsHold(poId,r.list);return{ok:true,already:true,entry:r.list.find(y=>y.id===e.id),list:r.list};}
    return _phFail(x.code,x.error);
  }finally{delete _qcsBusy[poId];}
}
// The two halves of "one save" for a late piece: the edit of the pass (js/gp-edit.js) takes them into its own transaction.
function _qcsLateAlso(poId,e,now){
  const r={};
  return{r,also:{reads:async(tx,live)=>{try{delete r.already;Object.assign(r,await _qcsJudge(tx,poId,e,now,[live]));}catch(x){if(x&&x.phRefusal)throw Object.assign(new Error(x.phRefusal.error),{gpCode:'qcs'});throw x;}},writes:tx=>{if(!r.already)tx.update(doc(db,'pos',poId),{qcLog:r.list});}}};
}
/* A manager says yes to a request (js/gp-edit.js gpeApprove): when it adds pieces to the pass to the dyer, the line of the qcLog belongs to the same save. {also, done()} or null. */
function qcsLateOf(pass,items,req){
  const po=(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).find(p=>p&&p.id===pass.poId),from=_qcsN(pass.totalUnits),to=_qcsList(items).reduce((a,i)=>a+_qcsN(i.units),0);
  if(!qcsIsDye(po)||vgpKindOf(pass)!=='dye'||to<=from)return null;
  const key=po.fbKey||po.id,l=_qcsLateAlso(key,{id:'QF-'+req.id,what:'late',passId:pass.id,from,to,asked:req.requestedByName||req.requestedBy||''},Date.now());
  return{also:l.also,done:()=>_qcsHold(key,l.r.list)};
}
/* A late piece on the gate pass to the dyer. A manager's edit (gpeEdit, js/gp-edit.js) and its qcLog line are ONE transaction. The live rules let only the three managers and Abbas change a pass, so
   from a QC login it goes to them as the usual request (gpeRequest): {ok, asked:true}. add: {S:n}. */
async function qcsAddLate(poId,pass,add,why,id){
  if(!_qcsMay())return _phFail('forbidden',_QCS_NO);
  if(_phOffline())return _phFail('offline','No internet. Nothing is saved yet; your numbers stay here. Press again when it is back.');
  if(!_qcsWhole(add)||!_qcsSum(add))return _phFail('invalid','Write the late pieces as whole numbers.');
  const items=(pass.items||[]).map(i=>add[i.size]?{size:i.size,units:_qcsN(i.units)+add[i.size]}:Object.assign({},i)),from=_qcsN(pass.totalUnits),to=from+_qcsSum(add),now=Date.now();
  Object.keys(add).filter(s=>!items.some(i=>i.size===s)).forEach(s=>items.push({size:s,units:add[s]}));
  const input={baseRev:parseInt(pass.rev,10)||0,reason:String(why||'').trim()||'Late piece',items},e={id,what:'late',passId:pass.id,from,to};
  if(!gpeIsManager(_phActor({}).u)){const r=await gpeRequest('edit',pass.id,input);return r.ok?{ok:true,asked:true}:_phFail(r.code,r.error);}
  const late=_qcsLateAlso(poId,e,now),r=late.r,also=late.also;
  const x=await gpeEdit(pass.id,input,{also});
  if(!x.ok){   // the answer of an earlier press may have been lost: then the pass is changed already and the line is on the PO
    try{const s=await getDoc(doc(db,'pos',poId)),l=s.exists()&&s.data().qcLog||[],had=!(s.metadata&&s.metadata.fromCache)&&l.find(y=>y.id===id);if(had){_qcsHold(poId,l);if(typeof gplReload==='function')gplReload({});return{ok:true,already:true,entry:had};}}catch(y){/* the reason below stands */}
    return _phFail(x.code,x.error);
  }
  _qcsHold(poId,r.list);return{ok:true,entry:r.entry};
}
/* For the receipt writer (js/ph-qc-write.js phQcAddLot, opts.batch {id, stitchIds}): the qcLog list with the batch entry, for the same transaction. Throws a refusal. */
function qcsLotLog(po,batch,lotId,sizes,now){
  const list=Array.isArray(po.qcLog)?po.qcLog:[],e={id:batch.id,what:'batch',lotId,stitchIds:batch.stitchIds},no=qcsCheck(po,e,[],now,{lot:sizes});
  if(no)throw _phRefuse('refused',no);
  return list.concat(_qcsClean(e,now));
}
if(typeof module!=='undefined'&&module.exports)module.exports={QCS_STEPS,QCS_WAIT_DAYS,QCS_DYE_DAYS,QCS_DYE_LATE,QCS_ROUNDS,QCS_WHATS,qcsSizes,qcsEntries,qcsSent,qcsReceived,qcsBatches,qcsHandover,qcsRepairs,qcsIsDye,qcsPassRoom,qcsPassStop,qcsDye,qcsShort,qcsFewer,qcsCheck,qcsSheet,qcsLost,qcsLostText,qcsLotStop,qcsUndone,qcsUndoneWhy};

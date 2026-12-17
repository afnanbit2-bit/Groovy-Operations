/* tests/qc-m0-inv.js (test helper; from the QC simulation) - the explicit invariant checker. Everything is computed from the SERVER store (never a page copy).
   For one PO, per size:
     recv      = sum of pos.packingReceipts[].qty (signed: a lot void appends a negative entry)
     lots      = sum of LIVE po_qc_lots sizes (flow:2)
     dInit     = passed+rafu+washing+alteration+bstock      rw = rafu+washing+alteration      rwRes = rework_to_barcode+rework_to_bstock
     ready     = passed + rework_to_barcode                  bs = bstock + rework_to_bstock
     tr        = sum of pos.stockTransfers[].qty             boxed = sum of bstock_items (poId,size)
   I1 mirror      recv == lots                      (flow:2: the mirror and the lots say the same)
   I2 disp<=recv  dInit <= recv                     (nothing is dispositioned that was not received)
   I3 rework      rwRes <= rw
   I4 transfer    tr <= ready
   I5 boxed       boxed <= bs
   I6 stn docs    every stock_transfers doc of the PO is on the PO array with the same total, and the reverse
   I7 lotCount    recon.lotCount == number of lots on file
   I8 no loss     every entry a person was told "saved" (the device ledger) is still on the server            <- the lost-update detector
   I9 unique ids  no two entries share an id inside one array / collection
   I10 cartons    no item sits in a carton that was already transferred out when the item was boxed, and every item of a transferred carton is marked
   I11 conservation  recv = pendingQC + inRework + (ready - tr) + tr + (bs - boxed) + boxed with no negative term */
'use strict';
const SIZES=['XS','S','M','L','XL','2XL'];
function tally(S,poId){
  const po=S.docs.get('pos/'+poId)||{};
  const z=()=>Object.fromEntries(SIZES.map(s=>[s,0]));
  const t={recv:z(),lots:z(),dInit:z(),rw:z(),rwRes:z(),ready:z(),bs:z(),tr:z(),boxed:z(),passed:z()};
  (po.packingReceipts||[]).forEach(e=>{if(e&&e.size in t.recv)t.recv[e.size]+=Number(e.qty)||0;});
  (po.qcDispositions||[]).forEach(e=>{if(!e||!(e.size in t.recv))return;const q=Number(e.qty)||0;
    if(['passed','rafu','washing','alteration','bstock'].indexOf(e.kind)>-1)t.dInit[e.size]+=q;
    if(['rafu','washing','alteration'].indexOf(e.kind)>-1)t.rw[e.size]+=q;
    if(e.kind==='rework_to_barcode'||e.kind==='rework_to_bstock')t.rwRes[e.size]+=q;
    if(e.kind==='passed'||e.kind==='rework_to_barcode')t.ready[e.size]+=q;
    if(e.kind==='bstock'||e.kind==='rework_to_bstock')t.bs[e.size]+=q;});
  (po.stockTransfers||[]).forEach(e=>{if(e&&e.size in t.tr)t.tr[e.size]+=Number(e.qty)||0;});
  S.colKeys('po_qc_lots').forEach(k=>{const L=S.docs.get(k);if(L.poId===poId&&L.status==='live')Object.keys(L.sizes||{}).forEach(s=>{if(s in t.lots)t.lots[s]+=L.sizes[s];});});
  S.colKeys('bstock_items').forEach(k=>{const it=S.docs.get(k);if(it.poId===poId&&it.status!=='void'&&it.size in t.boxed)t.boxed[it.size]+=Number(it.qty)||0;});
  return{po,t};
}
function check(S,poId,ledger){
  const {po,t}=tally(S,poId);const bad=[];
  const flow2=po.flow===2;
  SIZES.forEach(s=>{
    if(flow2&&t.recv[s]!==t.lots[s])bad.push('I1 mirror '+s+': packingReceipts '+t.recv[s]+' vs live lots '+t.lots[s]);
    if(t.dInit[s]>t.recv[s])bad.push('I2 '+s+': dispositioned '+t.dInit[s]+' > received '+t.recv[s]);
    if(t.rwRes[s]>t.rw[s])bad.push('I3 '+s+': rework resolved '+t.rwRes[s]+' > sent to rework '+t.rw[s]);
    if(t.tr[s]>t.ready[s])bad.push('I4 '+s+': transferred '+t.tr[s]+' > barcode-ready '+t.ready[s]);
    if(t.boxed[s]>t.bs[s])bad.push('I5 '+s+': boxed '+t.boxed[s]+' > B-stock generated '+t.bs[s]);
  });
  // I6
  const onPo={};(po.stockTransfers||[]).forEach(e=>{onPo[e.transferId]=(onPo[e.transferId]||0)+(Number(e.qty)||0);});
  const docs={};S.colKeys('stock_transfers').forEach(k=>{const d=S.docs.get(k);if(d.poId===poId&&d.status!=='void')docs[d.id]=d.total;});
  Object.keys(docs).forEach(id=>{if(onPo[id]!==docs[id])bad.push('I6 '+id+': document says '+docs[id]+', the PO array says '+(onPo[id]===undefined?'nothing':onPo[id]));});
  Object.keys(onPo).forEach(id=>{if(docs[id]===undefined&&onPo[id]!==0)bad.push('I6 '+id+': on the PO array but no stock_transfers document');});
  // I7
  const rc=S.docs.get('po_qc_recon/'+poId);
  if(rc){const n=S.colKeys('po_qc_lots').filter(k=>S.docs.get(k).poId===poId).length;if(rc.lotCount!==n)bad.push('I7 lotCount '+rc.lotCount+' vs '+n+' lots on file');}
  // I9
  [['packingReceipts',po.packingReceipts],['qcDispositions',po.qcDispositions],['stockTransfers',po.stockTransfers]].forEach(([n,a])=>{
    const seen={};(a||[]).forEach(e=>{if(seen[e.id])bad.push('I9 duplicate id '+e.id+' in '+n);seen[e.id]=1;});});
  // I8: the ledger of acknowledged saves
  (ledger||[]).filter(a=>a.detail&&a.detail.poId===poId&&a.ok).forEach(a=>{
    const d=a.detail;
    if(a.kind==='dispose'){Object.keys(d.buckets).forEach(k=>{const q=Number(d.buckets[k])||0;if(!q)return;
      const hit=(po.qcDispositions||[]).some(e=>e.size===d.size&&e.kind===k&&Number(e.qty)===q&&e.by===a.byName);
      if(!hit)bad.push('I8 LOST: '+a.by+' was told "saved" for '+d.size+' '+k+' x'+q+' but it is not on the server');});}
    if(a.kind==='rework'){const kind=d.dest==='barcode'?'rework_to_barcode':'rework_to_bstock';
      if(!(po.qcDispositions||[]).some(e=>e.size===d.size&&e.kind===kind&&Number(e.qty)===Number(d.qty)&&e.by===a.byName))bad.push('I8 LOST: '+a.by+' rework '+d.size+' x'+d.qty+' -> '+d.dest+' is not on the server');}
    if(a.kind==='legacyReceive'){Object.keys(d.sizes).forEach(sz=>{const q=Number(d.sizes[sz])||0;if(!q)return;
      if(!(po.packingReceipts||[]).some(e=>e.size===sz&&Number(e.qty)===q&&e.by===a.byName))bad.push('I8 LOST: '+a.by+' classic receipt '+sz+' x'+q+' is not on the server');});}
    if(a.kind==='transfer'){Object.keys(d.sizes).forEach(sz=>{const q=Number(d.sizes[sz])||0;if(!q)return;
      if(!(po.stockTransfers||[]).some(e=>e.size===sz&&Number(e.qty)===q&&e.by===a.byName))bad.push('I8 LOST: '+a.by+' transfer '+sz+' x'+q+' is not on the PO');});}
    if(a.kind==='box'){const n=S.colKeys('bstock_items').filter(k=>{const it=S.docs.get(k);return it.poId===poId&&it.size===d.size&&Number(it.qty)===Number(d.qty)&&it.assignedBy===a.byName;}).length;
      const want=(ledger||[]).filter(x=>x.ok&&x.kind==='box'&&x.detail.poId===poId&&x.detail.size===d.size&&Number(x.detail.qty)===Number(d.qty)&&x.byName===a.byName).length;
      if(n<want)bad.push('I8 LOST: '+a.by+' boxed '+d.size+' x'+d.qty+' ('+want+' saves acknowledged, '+n+' on the server)');}
  });
  // I11 conservation with no negative term
  SIZES.forEach(s=>{const pend=t.recv[s]-t.dInit[s],inRw=t.rw[s]-t.rwRes[s],toTr=t.ready[s]-t.tr[s],toBox=t.bs[s]-t.boxed[s];
    if(pend<0||inRw<0||toTr<0||toBox<0)bad.push('I11 '+s+': a negative stock (pendingQC '+pend+', inRework '+inRw+', toTransfer '+toTr+', toBox '+toBox+') - the screens clamp it to 0 and hide it');});
  return{ok:bad.length===0,bad:[...new Set(bad)],t};
}
function checkCartons(S){
  const bad=[];
  S.colKeys('bstock_items').forEach(k=>{const it=S.docs.get(k),c=S.docs.get('bstock_cartons/'+it.cartonId);
    if(!c)bad.push('I10 item '+k+' points at a carton that does not exist ('+it.cartonId+')');
    else if(c.status==='transferred'&&!it.transferred&&it.status!=='void')bad.push('I10 item '+k+' ('+it.poId+' '+it.size+' x'+it.qty+') sits un-transferred in carton '+it.cartonId+' that was already transferred out');});
  const seen={};S.colKeys('bstock_cartons').forEach(k=>{const c=S.docs.get(k);if(seen[c.no])bad.push('I9 two cartons share number '+c.no);seen[c.no]=1;});
  return bad;
}
module.exports={check,checkCartons,tally,SIZES};

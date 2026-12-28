/* The store functions as they were before trims could differ by size (js/store.js at 77843c8), copied without a change.
   tests/trims.test.js runs them beside the new ones: an old template must give the same request, screen, stock and movements. */
function renderPoIssueBody(po,tpl){
  const qty=parseInt(po.qty)||1;
  const bodyEl=document.getElementById('iss-po-body');
  let rows='';
  for(const req of tpl.items){
    const item=allItems.find(i=>i.code===req.itemCode);if(!item)continue;
    const needed=Math.ceil((req.qtyPerPiece||req.qtyPerUnit||1)*qty);
    const bal=getBalance(item);const ok=bal>=needed;
    rows+=`<div class="issue-row">
      <div style="flex:1;min-width:0"><div><strong>${item.code}</strong> — ${item.name}</div>
        <div style="font-size:12px;color:var(--muted)">Need: ${needed} ${item.unit} · Stock: <span class="${ok?'stock-ok':'stock-low'}">${bal}</span></div></div>
      <label style="display:flex;align-items:center;gap:5px;font-size:13px;cursor:pointer;flex-shrink:0">
        <input type="checkbox" id="iss-chk-${safeId(item.code)}" ${ok?'checked':''} ${ok?'':'disabled'}> Issue</label>
    </div>`;
  }
  bodyEl.innerHTML=rows+`<button class="btn-primary" style="margin-top:10px" onclick="window.submitPoIssue()">Confirm issue for ${po.id}</button>`;
}
function _trimSizeDeduction(item,qty,po){
  const R=v=>Math.round(v*1e6)/1e6;
  const keys=Object.keys(item&&item.sizes||{});
  const avail={};keys.forEach(k=>{const v=parseFloat(item.sizes[k]);avail[k]=v>0?v:0;});
  const total=R(keys.reduce((s,k)=>s+avail[k],0));
  const want=R(Math.max(0,parseFloat(qty)||0));
  const target=Math.min(want,total);
  const take={};keys.forEach(k=>{take[k]=0;});
  const run=po&&((po.cutQty&&Object.values(po.cutQty).some(v=>parseFloat(v)>0))?po.cutQty:po.sizes)||null;
  const w={};let wSum=0;
  keys.forEach(k=>{const v=run?parseFloat(run[k]):0;w[k]=v>0?v:0;wSum+=w[k];});
  const whole=Number.isInteger(want)&&keys.every(k=>Number.isInteger(avail[k]));
  if(wSum>0&&target>0){
    keys.forEach(k=>{
      if(!w[k])return;
      const raw=target*w[k]/wSum;
      take[k]=Math.min(avail[k],whole?Math.floor(raw):R(raw));
    });
  }
  let left=R(target-keys.reduce((s,k)=>s+take[k],0));
  if(left>0){
    const order=keys.slice().sort((a,b)=>(avail[b]-take[b])-(avail[a]-take[a])||(w[b]-w[a]));
    for(const k of order){
      if(left<=0)break;
      const g=Math.min(avail[k]-take[k],left);
      if(g>0){take[k]=R(take[k]+g);left=R(left-g);}
    }
  }
  const sizes={...(item&&item.sizes||{})};
  const entries=[];
  keys.forEach(k=>{if(take[k]>0){sizes[k]=R(avail[k]-take[k]);entries.push({size:k,qty:take[k]});}});
  return{sizes,deducted:R(entries.reduce((s,e)=>s+e.qty,0)),entries};
}
async function submitPoIssue(){
  if(!_poIssueData){showToast('No PO loaded.',true);return;}
  const{po,tpl}=_poIssueData;const qty=parseInt(po.qty)||1;
  const toIssue=tpl.items.filter(req=>document.getElementById('iss-chk-'+safeId(req.itemCode))?.checked);
  if(!toIssue.length){showToast('No items selected.',true);return;}
  try{
    for(const req of toIssue){
      const item=allItems.find(i=>i.code===req.itemCode);if(!item)continue;
      const needed=Math.ceil((req.qtyPerPiece||req.qtyPerUnit||1)*qty);
      const updated={...item};
      if(item.sizeSpecific){
        updated.sizes=_trimSizeDeduction(item,needed,po).sizes;
      }else{updated.balance=Math.max(0,(parseInt(item.balance)||0)-needed);}
      await fsSet('store_items',item.code,updated);
      await fsAdd('store_transactions',{type:'issued',itemCode:item.code,itemName:item.name,issuedTo:'Production',purpose:`PO ${po.id}`,date:todayStr(),by:session.name,ts:Date.now(),qty:needed,unit:item.unit,poId:po.id});
      const idx=allItems.findIndex(i=>i.code===item.code);if(idx>=0)allItems[idx]={...updated,_id:item.code};
    }
    showToast(`Items issued for ${po.id} ✓`);_poIssueData=null;
    document.getElementById('iss-po').value='';
    document.getElementById('iss-po-status').innerHTML='';
    document.getElementById('iss-po-body').innerHTML='';
  }catch(e){showToast('Error: '+e.message,true);}
}
async function _createPoIssueRequest(po,tpl){
  if(!Array.isArray(allItems)||!allItems.length){try{await loadStoreData();}catch(_){}}
  const snapshot=(tpl.items||[]).map(ti=>{
    const needed=Math.ceil((ti.qtyPerPiece||1)*(parseInt(po.qty)||1));
    const stock=_itemStockOf(ti.itemCode);
    return{lineId:_lineId(),itemCode:ti.itemCode,itemName:ti.itemName||ti.itemCode,qtyPerPiece:ti.qtyPerPiece||1,required:needed,pricePerUnit:ti.pricePerUnit||0,issued:0,shortfall:Math.max(0,needed-stock)};
  });
  const pirId='PIR-'+po.id;
  const pirDoc={id:pirId,poId:po.id,poName:po.name||po.id,productCode:po.code||'',poQty:parseInt(po.qty)||0,templateId:tpl._id||'',templateName:tpl.productName||tpl.productType||po.code,snapshot,status:'pending',createdBy:session.name,createdAt:Date.now()};
  await fsSet('po_issue_requests',pirId,pirDoc);
  allPoIssueRequests=allPoIssueRequests.filter(r=>r.id!==pirId);
  allPoIssueRequests.unshift(pirDoc);
  const shortLines=snapshot.filter(l=>l.shortfall>0);
  await _notifyStoreRole({
    type:'po_issue_request',priority:'high',
    title:`Trim issue needed — ${po.id}`,
    message:`${po.name||po.id} (${po.qty} pcs). ${snapshot.length} items to issue.`+(shortLines.length?` ⚠ ${shortLines.length} shortfall(s).`:''),
    relatedTo:pirId,actionUrl:`po-issue-detail:${pirId}`
  });
  return pirId;
}

function renderPoIssuePickList(){
  const req=allPoIssueRequests.find(r=>r.id===_issueViewingId);
  if(!req)return`<button class="back-btn" onclick="window.showPage('po-issue-list')">← Back</button><div class="empty">Request not found.</div>`;
  const editReqs=allPoEditRequests.filter(e=>e.issueRequestId===req.id&&e.status==='pending');
  return`<button class="back-btn" onclick="window.showPage('po-issue-list')">← PO Issue Requests</button>
  <div class="page-head"><div class="page-title">${req.poId}</div><div class="page-sub">${req.poName||'—'} · ${req.poQty||0} pcs</div></div>
  ${editReqs.length?`<div class="alert-banner alert-amber">⚠ ${editReqs.length} edit request(s) pending approval. Affected lines are frozen.</div>`:''}
  <div class="card">
    <div class="card-title">Items to Issue</div>
    ${(req.snapshot||[]).map(l=>{
      const item=_findItem(l.itemCode);
      const stock=item?getBalance(item):0;
      const willIssue=Math.min(l.required-l.issued,stock);
      const short=Math.max(0,(l.required-l.issued)-stock);
      const frozen=_pirLineHasOpenEdit(req.id,l.lineId);
      const done=l.issued>=l.required;
      return`<div style="padding:10px 0;border-bottom:1px solid var(--border);${frozen?'opacity:.6;pointer-events:none':''}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:4px">
          <div><div style="font-weight:600;font-size:14px">${l.itemCode} — ${l.itemName}</div>
            <div style="font-size:12px;color:var(--muted)">Needed: ${l.required} · Issued: ${l.issued} · Stock: ${stock}</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-shrink:0">
            ${frozen?'<span style="font-size:11px;color:var(--amber);font-weight:700">⏸ EDIT PENDING</span>':done?'<span style="font-size:11px;color:var(--green);font-weight:700">✓ DONE</span>':short?`<span style="font-size:11px;color:var(--amber);font-weight:700">Short ${short}</span>`:''}
            ${!done&&!frozen&&_canApproveEdits()?`<button class="btn-sm" onclick="window.openLineEditModal('${req.id}','${l.lineId}')">Edit</button>`:''}
          </div>
        </div>
        ${!done&&!frozen&&willIssue>0?`<div style="font-size:13px;margin-top:4px">Will issue: <strong>${willIssue}</strong></div>`:''}
        ${short&&!done&&!frozen?`<div style="font-size:13px;color:var(--amber);margin-top:2px">Short ${short} pcs — shortfall recorded</div>`:''}
      </div>`;
    }).join('')}
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      <button class="btn-primary" onclick="window.submitPoBatchIssue('${req.id}')">Issue All Available Stock</button>
      ${_canApproveEdits()?`<button class="btn-outline" onclick="window.openAddLineModal('${req.id}')">+ Add Line</button>`:''}
    </div>
  </div>
  <div style="height:80px"></div>`;
}

window.submitPoBatchIssue=async function(reqId){
  const req=allPoIssueRequests.find(r=>r.id===reqId);
  if(!req){showToast('Request not found.',true);return;}
  const toIssue=(req.snapshot||[]).filter(l=>l.issued<l.required&&!_pirLineHasOpenEdit(reqId,l.lineId));
  if(!toIssue.length){showToast('Nothing to issue (all done or frozen).',true);return;}
  const newShortfalls=[];
  const updatedLines=req.snapshot.map(l=>({...l}));
  try{
    for(const l of toIssue){
      const item=_findItem(l.itemCode);if(!item)continue;
      const stock=getBalance(item);
      const qty=Math.min(l.required-l.issued,stock);
      if(qty<=0){
        if(l.required-l.issued>0)newShortfalls.push({poId:req.poId,issueRequestId:reqId,lineId:l.lineId,itemCode:l.itemCode,itemName:l.itemName,shortfall:l.required-l.issued,createdAt:Date.now(),status:'open'});
        continue;
      }
      const updated={...item};
      if(item.sizeSpecific){
        updated.sizes=_trimSizeDeduction(item,qty,allActivePOs.find(p=>p.id===req.poId)).sizes;
      }else{updated.balance=Math.max(0,(parseInt(item.balance)||0)-qty);}
      await fsSet('store_items',item.code,updated);
      await fsAdd('store_transactions',{type:'issued',itemCode:item.code,itemName:item.name,issuedTo:'PO: '+req.poId,purpose:'PO trim issue',date:todayStr(),by:session.name,ts:Date.now(),qty,unit:item.unit||'pcs',poRef:req.poId});
      const idx=allItems.findIndex(i=>i.code===item.code);if(idx>=0)allItems[idx]={...updated,_id:item.code};
      const ul=updatedLines.find(x=>x.lineId===l.lineId);if(ul)ul.issued=ul.issued+qty;
      const remaining=l.required-(l.issued+qty);
      if(remaining>0)newShortfalls.push({poId:req.poId,issueRequestId:reqId,lineId:l.lineId,itemCode:l.itemCode,itemName:l.itemName,shortfall:remaining,createdAt:Date.now(),status:'open'});
    }
    const allDone=updatedLines.every(l=>l.issued>=l.required);
    const newStatus=allDone?'fully_issued':'partial';
    await fsSet('po_issue_requests',reqId,{...req,snapshot:updatedLines,status:newStatus});
    const ri=allPoIssueRequests.findIndex(r=>r.id===reqId);
    if(ri>=0)allPoIssueRequests[ri]={...req,snapshot:updatedLines,status:newStatus};
    for(const sf of newShortfalls){
      const sfId=await fsAdd('po_shortfalls',sf);
      allPoShortfalls.push({...sf,_id:sfId});
    }
    showToast(allDone?'All items issued ✓':'Partial issue complete — shortfalls recorded');
    window.showPage('po-issue-detail');
  }catch(e){showToast('Error: '+e.message,true);}
};

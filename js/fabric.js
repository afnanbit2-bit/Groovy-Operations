// ===== Fabric Inventory module =====
// Top-level "Fabric Inventory" page (owners + managers). One home for the whole
// fabric lifecycle: Stock · Fabric In · Issue · Returns · Reports.
// Classic global script — loaded AFTER gatepass.js so it can reuse _gpEsc,
// _fabInvKey, _fabInvUpsert, allFabricInventory/Movements (declared in shared.js).
// See FABRIC_INVENTORY_PLAN.md for the full acceptance spec.
//
// Phase 1: Stock tab is fully functional (moved verbatim from store.js). The
// other sub-tabs render a phased placeholder until their phase lands.

let fabActiveTab='stock';
let _fabInvCatFilter='all';   // category (fabType) filter for the Stock tab
let _fabInvView='vendor';     // 'vendor' | 'fabric' — By Vendor is default
let _fabInvCollapsed=new Set(); // vendor names currently collapsed
let _fabInListPage=0;          // current page in Fabric In arrivals list (0-indexed)
let _fabBusy=false;           // re-entrancy guard: blocks double-submit/dupes
let _fabInAttempts={};         // submitFabricIn: what the entry on screen is (ssAttempt), until it is saved
let _fabInPlanned={};          // attempt -> the fabric code (lot) that entry was given, so a retry reuses it

// Animated busy overlay shown during any time-taking fabric write. The full-
// screen overlay also blocks clicks, so a second tap can't fire the same save
// twice (the #1 cause of duplicate entries). Used by every mutating handler.
function _fabShowBusy(on,label){
  let el=document.getElementById('fab-busy');
  if(on){
    if(!el){
      el=document.createElement('div');el.id='fab-busy';
      el.style.cssText='position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(20,20,22,.34)';
      el.innerHTML=gvLoaderHtml(96,'Working…').replace('<span class="gv-sr">','<span class="gv-sr" id="fab-busy-label">');  // bare G wing logo, no box, hidden label
      document.body.appendChild(el);
    }
    const lbl=document.getElementById('fab-busy-label');if(lbl)lbl.textContent=label||'Working…';
    el.style.display='flex';
  }else if(el){el.style.display='none';}
}
let _fabBusyTimer=null;
function _fabBusyStart(label){
  if(_fabBusy)return false;
  _fabBusy=true;_fabShowBusy(true,label);
  // Safety net: if a write/refresh ever stalls (e.g. network), force-clear the
  // overlay so it can never permanently block the whole UI.
  clearTimeout(_fabBusyTimer);
  _fabBusyTimer=setTimeout(()=>{_fabBusy=false;_fabShowBusy(false);},25000);
  return true;
}
function _fabBusyEnd(){_fabBusy=false;clearTimeout(_fabBusyTimer);_fabShowBusy(false);}

// The tabs that ENTER data. A view-only account (the CSR Team Lead) sees the
// rest; asking for one of these lands on Stock instead.
const _FAB_WRITE_TABS=['fabricin','issue','drawstring','returns'];   // Count (js/fabric-count.js) opens look-only for them
function _fabReadOnly(){return typeof isCsrLead==='function'&&isCsrLead();}
function renderFabricPage(){
  const tabs=[['stock','Stock'],['fabricin','Fabric In'],['issue','Issue'],['registry','Issue Registry'],
    ['drawstring','Drawstrings'],['returns','Returns'],['count','Count'],['reports','Reports'],['log','Log']]
    .filter(([k])=>!(_fabReadOnly()&&_FAB_WRITE_TABS.includes(k)));
  return`<div class="page-head"><div class="page-title">Fabric Inventory</div>${_fabReadOnly()?'<div class="page-sub">View only</div>':''}</div>
  <div class="gp-tabs">
    ${tabs.map(([k,l])=>`<button class="gp-tab" id="fabtab-${k}" onclick="window.switchFabTab('${k}')">${l}</button>`).join('\n    ')}
  </div>
  <div id="fab-tab-content"></div>`;
}

window.switchFabTab=function(tab){
  if(_fabReadOnly()&&_FAB_WRITE_TABS.includes(tab)){
    if(tab!=='stock'&&typeof showToast==='function')showToast('View only — fabric entries are made by the fabric team.',true);
    tab='stock';
  }
  fabActiveTab=tab;
  ['stock','fabricin','issue','registry','drawstring','returns','count','reports','log'].forEach(t=>{
    const b=document.getElementById('fabtab-'+t);
    if(b)b.classList.toggle('active',t===tab);
  });
  const el=document.getElementById('fab-tab-content');
  if(!el)return;
  if(tab==='stock'){_fabInvDrillKey=null;el.innerHTML=renderFabricInventory();}
  else if(tab==='fabricin'){
    fabRollIdx=0;_fabInListPage=0;
    el.innerHTML=renderFabricInTab();
    window.addFabRoll();
    renderFabricInList();
  }
  else if(tab==='issue'){
    _fabIssueRolls=[];_fabIssueKey=null;_fabIssueSizes=[{size:'',bundles:''}];
    _fabRibRolls=[];_fabRibKey=null;
    el.innerHTML=renderFabricIssueTab();
    _fabIssueRenderSizes();
    _fabRibRefreshStocks();window.fabRibRecalc();
    if(_fabIssuePreselectKey){
      const sel=document.getElementById('fab-iss-stock');
      if(sel){sel.value=_fabIssuePreselectKey;window.fabIssuePickStock();}
      _fabIssuePreselectKey='';
    }
    _fabFocusScan('fab-iss-scan');
  }
  else if(tab==='registry'){
    el.innerHTML=renderFabricIssueRegistry();
  }
  else if(tab==='drawstring'){
    el.innerHTML=renderDrawstrings();
  }
  else if(tab==='returns'){
    el.innerHTML=renderFabricReturnsTab();
    _fabFocusScan('fab-sret-scan');
  }
  else if(tab==='count')fctRender(el);
  else if(tab==='reports'){
    el.innerHTML=renderFabricReportsTab();
  }
  else if(tab==='log'){
    el.innerHTML=renderFabricLogTab();
  }
  else el.innerHTML=_fabPlaceholder(tab);
};

function _fabPlaceholder(tab){
  return`<div class="card" style="padding:28px;text-align:center">
    <div class="card-title" style="justify-content:center">Coming soon</div>
  </div>`;
}

// ── Stock alerts (Phase 6): 3 thresholds per fabric, colour-coded ──
function _fabAlertCfg(s){
  const t=(s&&s.thresholds)||{};
  return{t1:Number(t.t1)||50,t2:Number(t.t2)||25,t3:Number(t.t3)||10};
}
function _fabAlertLevel(s){
  const w=(s&&s.totalWeight)||0;const{t1,t2,t3}=_fabAlertCfg(s);
  if(w<=0)return{label:'Out of stock',color:'#6b7280',dot:'#9ca3af'};
  if(w<=t3)return{label:'Critical',color:'#dc2626',dot:'#dc2626'};
  if(w<=t2)return{label:'Very low',color:'#ea580c',dot:'#ea580c'};
  if(w<=t1)return{label:'Low',color:'#b45309',dot:'#f59e0b'};
  return{label:'OK',color:'#16a34a',dot:'#16a34a'};
}
window.fabSaveAlerts=async function(key){
  const s=allFabricInventory.find(x=>x._id===key);if(!s)return;
  const t1=parseFloat(document.getElementById('fab-th1')?.value)||0;
  const t2=parseFloat(document.getElementById('fab-th2')?.value)||0;
  const t3=parseFloat(document.getElementById('fab-th3')?.value)||0;
  try{
    await setDoc(doc(db,'fabric_inventory',key),{thresholds:{t1,t2,t3}},{merge:true});
    s.thresholds={t1,t2,t3};
    showToast('Alert levels saved ✓');
    if(_fabInvDrillKey)window.fabInvDrill(key);   // re-render drill AND redraw barcodes
    else{const m=document.getElementById('fab-tab-content');if(m)m.innerHTML=renderFabricInventory();}
  }catch(e){showToast('Error: '+e.message,true);}
};

// ── Stock tab ──
// renderFabricInventory (the wrapper, "New look" block at the end of this file) draws this page, or the kit host when the per-user flag is on.
function _fabStockOldHtml(){
  if(_fabInvDrillKey){return _renderFabInvDrill(_fabInvDrillKey);}
  const agg=allFabricInventory.filter(s=>s);
  const totalKg=agg.filter(s=>_fabUnitNorm(s.unit)==='kg').reduce((a,s)=>a+(s.totalWeight||0),0);
  const totalM=agg.filter(s=>_fabUnitNorm(s.unit)==='m').reduce((a,s)=>a+(s.totalWeight||0),0);
  const totalRolls=agg.reduce((a,s)=>a+(s.rollsCount||0),0);
  const totalReservedKg=agg.reduce((a,s)=>a+(s.reservedWeight||0),0);
  const alertCount=agg.filter(s=>(s.totalWeight||0)>0&&_fabAlertLevel(s).label!=='OK').length;
  const outCount=agg.filter(s=>!(s.totalWeight>0)).length;
  const partialCount=agg.reduce((a,s)=>a+(s.rolls||[]).filter(r=>r.partiallyConsumed&&(r.status||'in_stock')==='in_stock').length,0);
  const cats=[...new Set(agg.map(s=>(s.fabType||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  if(_fabInvCatFilter!=='all'&&!cats.includes(_fabInvCatFilter))_fabInvCatFilter='all';

  // Vendor map — built from active (in_stock + reserved) rolls
  const vMap={};
  for(const s of agg){
    for(const r of (s.rolls||[])){
      if(!['in_stock','reserved'].includes(r.status||'in_stock'))continue;
      const rcpt=allFabricIn.find(x=>x.id===r.sourceFabId);
      const sup=(rcpt?.supplier||'').trim()||'Unknown';
      if(!vMap[sup])vMap[sup]={totalWeight:0,rollsCount:0,fabricIds:new Set()};
      vMap[sup].totalWeight+=(r.weight||0);
      vMap[sup].rollsCount++;
      vMap[sup].fabricIds.add(s._id);
    }
  }
  const vendorNames=Object.keys(vMap).sort((a,b)=>vMap[b].totalWeight-vMap[a].totalWeight);

  // Filtered list for By Fabric view
  const filtered=agg.filter(s=>{
    if(_fabInvFilter==='in_stock'&&!(s.totalWeight>0))return false;
    if(_fabInvFilter==='empty'&&(s.totalWeight>0))return false;
    if(_fabInvFilter==='partial'&&!(s.rolls||[]).some(r=>r.partiallyConsumed&&(r.status||'in_stock')==='in_stock'))return false;
    if(_fabInvCatFilter!=='all'&&(s.fabType||'').trim()!==_fabInvCatFilter)return false;
    if(_fabInvSearchQ){const q=_fabInvSearchQ.toLowerCase();if(!`${s.fabType||''} ${s.color||''} ${s.gsm||''}`.toLowerCase().includes(q))return false;}
    return true;
  }).sort((a,b)=>(a.fabType||'').localeCompare(b.fabType||'')||(a.color||'').localeCompare(b.color||'')||(a.gsm||0)-(b.gsm||0));

  // KPI strip values
  const kpiStock=totalKg.toFixed(1)+' kg'+(totalM?`<div style="font-size:12px;font-weight:500;color:var(--muted)">+ ${totalM.toFixed(1)} m</div>`:'');
  const kpiAlerts=alertCount+(outCount?`<div style="font-size:12px;font-weight:500;color:var(--muted)">${outCount} empty</div>`:'');

  // No second "Fabric Inventory" heading here: the page head above the tabs
  // already says it, and on a phone the two stacked read as a glitch.
  let h=`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:8px;margin-bottom:14px">
    ${_fabKpiTile('Total Stock',kpiStock,'#2563eb')}
    ${_fabKpiTile('Rolls',totalRolls,'#7c3aed')}
    ${_fabKpiTile('Vendors',vendorNames.length,'#0891b2')}
    ${_fabKpiTile('Alerts',kpiAlerts,alertCount?'#dc2626':'#16a34a')}
    ${_fabKpiTile('Categories',cats.length,'#d97706')}
    ${_fabKpiTile('Reserved',totalReservedKg>0?totalReservedKg.toFixed(1)+' kg':'—',totalReservedKg?'#d97706':'#d1d5db')}
    ${_fabKpiTile('Partial',partialCount||'—',partialCount?'#b45309':'#16a34a')}
  </div>`;
  h+=_fabRelabelBannerHtml();
  h+=`<div class="card" style="margin-bottom:14px;padding:12px">
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <div style="display:flex;gap:0;border:1px solid var(--border);border-radius:8px;overflow:hidden;flex-shrink:0">
        <button onclick="window.fabInvSetView('vendor')" style="padding:6px 14px;border:none;border-right:1px solid var(--border);background:${_fabInvView==='vendor'?'var(--dark)':'var(--surface)'};color:${_fabInvView==='vendor'?'var(--on-dark)':'var(--text)'};font-size:13px;cursor:pointer;font-family:inherit">By Vendor</button>
        <button onclick="window.fabInvSetView('fabric')" style="padding:6px 14px;border:none;background:${_fabInvView==='fabric'?'var(--dark)':'var(--surface)'};color:${_fabInvView==='fabric'?'var(--on-dark)':'var(--text)'};font-size:13px;cursor:pointer;font-family:inherit">By Fabric</button>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${[['in_stock','In stock'],['empty','Out of stock'],['partial',`Partial${partialCount?` (${partialCount})`:''}`],['all','All']].map(([k,l])=>`<button onclick="window.fabInvSetFilter('${k}')" style="padding:6px 12px;border:1px solid ${_fabInvFilter===k?'var(--dark)':'var(--border)'};border-radius:999px;background:${_fabInvFilter===k?(k==='partial'?'#b45309':'var(--dark)'):'var(--surface)'};color:${_fabInvFilter===k?(k==='partial'?'#fff':'var(--on-dark)'):(k==='partial'&&partialCount?'#b45309':'var(--text)')};font-size:13px;cursor:pointer;font-family:inherit;font-weight:${k==='partial'&&partialCount?'700':'400'}">${l}</button>`).join('')}
      </div>
      <input id="finv-search" placeholder="Search fabric…" value="${_fabInvSearchQ.replace(/"/g,'&quot;')}" oninput="window.fabInvSetSearch(this.value)" style="padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;font-family:inherit;outline:none;flex:1;min-width:160px">
    </div>
    ${cats.length?`<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
      <span style="font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin-right:2px">Category</span>
      ${[['all','All'],...cats.map(c=>[c,c])].map(([k,l])=>`<button onclick="window.fabInvSetCat(${_gpJsArg(k)})" style="padding:5px 11px;border:1px solid ${_fabInvCatFilter===k?'var(--dark)':'var(--border)'};border-radius:999px;background:${_fabInvCatFilter===k?'var(--dark)':'var(--surface)'};color:${_fabInvCatFilter===k?'var(--on-dark)':'var(--text)'};font-size:13px;cursor:pointer;font-family:inherit">${_gpEsc(l)}</button>`).join('')}
    </div>`:''}
  </div>`;
  h+=((_fabInvView==='vendor'&&_fabInvFilter!=='partial')?_renderFabByVendor(vendorNames,vMap,agg):_renderFabByFabric(filtered,vMap));
  return h+'<div style="height:80px"></div>';
}

// KPI tile — colored top border, label + large value
function _fabKpiTile(label,value,accent){
  return`<div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:12px 14px;border-top:3px solid ${accent}">
    <div style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:6px;font-weight:600">${label}</div>
    <div style="font-size:21px;font-weight:800;color:var(--text);line-height:1;letter-spacing:-.01em">${value}</div>
  </div>`;
}

// Rolls whose physical label weight is now stale (partially used, or weighed again at the count) — the reprint worklist.
const _fabLabelWas=r=>r.originalWeight||r.count&&r.count.was||r.weight||0;
function _fabRelabelRolls(){
  const out=[];
  allFabricInventory.forEach(s=>(s.rolls||[]).forEach(r=>{if(r.labelStale&&(r.status||'in_stock')==='in_stock')out.push({stock:s,roll:r});}));
  return out;
}
// Bold Stock-tab alert: partially-used rolls that need a label reprint.
function _fabRelabelBannerHtml(){
  const list=_fabRelabelRolls();
  if(!list.length)return '';
  return`<div style="border:2px solid var(--accent-warning);background:var(--accent-warning-soft);border-radius:12px;padding:14px 16px;margin-bottom:14px">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
      <span style="font-size:17px">⚠️</span>
      <span style="font-weight:800;color:var(--accent-warning);font-size:15px;letter-spacing:.01em">${list.length} roll${list.length===1?' has':'s have'} a new weight: REPRINT THE LABEL</span>
    </div>
    <div style="font-size:13px;color:var(--accent-warning);margin-bottom:11px">These rolls were cut for a PO, or weighed again at the count, so the weight on the sticker is wrong. The barcode is unchanged, just reprint it.</div>
    <div style="display:flex;flex-direction:column;gap:6px">
      ${list.map(({stock,roll})=>`<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--surface);border:1px solid var(--accent-warning);border-radius:8px;padding:8px 10px">
        <span style="font-weight:700;letter-spacing:.04em;font-size:13.5px">${_gpEsc(roll.rollCode)}</span>
        <span style="font-size:13px;color:var(--muted)">${_gpEsc(stock.fabType||'')} ${stock.gsm||0}g ${_gpEsc(stock.color||'')}</span>
        <span style="font-size:13.5px"><b>${roll.weight||0}</b> ${_gpEsc(roll.unit||stock.unit||'kg')} <span style="color:var(--muted);font-size:12px">now · was ${_fabLabelWas(roll)}</span></span>
        <button onclick="window.fabReprintRoll('${_gpEsc(stock._id)}','${_gpEsc(roll.rollCode)}')" style="margin-left:auto;padding:6px 13px;border:none;border-radius:7px;background:#b45309;color:#fff;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">🖨 Reprint label</button>
      </div>`).join('')}
    </div>
  </div>`;
}
// Reprint a partial roll's label — same barcode, current weight — then clear the
// stale-label flag (logged as a relabel event) and refresh the view.
window.fabReprintRoll=async function(key,rollCode){
  const s=allFabricInventory.find(x=>x._id===key);if(!s)return;
  const r=(s.rolls||[]).find(x=>x.rollCode===rollCode);if(!r)return;
  const rcpt=allFabricIn.find(x=>x.id===r.sourceFabId);
  const supplier=rcpt?.supplier||'';
  _openRollLabelsPrint([{rollCode:r.rollCode,weight:`${r.weight||0} ${r.unit||s.unit||'kg'}`,supplier,gsm:r.gsm||s.gsm||'',color:s.color||'',fabType:s.fabType||''}]);
  try{
    await _fabInvUpsert({fabType:s.fabType,gsm:s.gsm,color:s.color,unit:s.unit||'kg',relabelRollCodes:[rollCode],note:`Label reprinted (${r.weight||0} ${r.unit||s.unit||'kg'}) by ${session.name}`,sourceCol:'fabric_inventory',sourceId:key});
    showToast('Label reprinted ✓');
  }catch(e){showToast('Printed, but flag update failed: '+e.message,true);}
  if(_fabInvDrillKey)window.fabInvDrill(_fabInvDrillKey);
  else{const m=document.getElementById('fab-tab-content');if(m&&fabActiveTab==='stock')m.innerHTML=renderFabricInventory();}
};

// Mini stock-level bar scaled to 2× the "Low" threshold
function _fabStockBar(s){
  const w=s.totalWeight||0;
  if(!w)return'';
  const t1=_fabAlertCfg(s).t1||50;
  const pct=Math.min(100,w/(t1*2)*100);
  return`<div style="width:72px;height:3px;background:var(--border);border-radius:2px;margin-top:5px;overflow:hidden"><div style="height:100%;width:${pct.toFixed(0)}%;background:${_fabAlertLevel(s).dot};border-radius:2px"></div></div>`;
}

// By Vendor view — vendor groups, each collapsible
function _renderFabByVendor(vendorNames,vMap,agg){
  if(!vendorNames.length)return`<div class="empty" style="padding:32px;text-align:center">No vendor data yet. Record fabric arrivals (Fabric In tab) to see vendor breakdown.</div>`;
  let h='';
  for(const sup of vendorNames){
    const v=vMap[sup];
    const expanded=!_fabInvCollapsed.has(sup);
    const fabrics=[...v.fabricIds].map(id=>agg.find(s=>s._id===id)).filter(Boolean).filter(s=>{
      if(_fabInvFilter==='in_stock'&&!(s.totalWeight>0))return false;
      if(_fabInvFilter==='empty'&&(s.totalWeight>0))return false;
      if(_fabInvCatFilter!=='all'&&(s.fabType||'').trim()!==_fabInvCatFilter)return false;
      if(_fabInvSearchQ){const q=_fabInvSearchQ.toLowerCase();if(!`${s.fabType||''} ${s.color||''} ${s.gsm||''}`.toLowerCase().includes(q))return false;}
      return true;
    }).sort((a,b)=>(a.fabType||'').localeCompare(b.fabType||'')||(a.color||'').localeCompare(b.color||'')||(a.gsm||0)-(b.gsm||0));
    if(!fabrics.length)continue;
    const alerts=fabrics.filter(s=>(s.totalWeight||0)>0&&_fabAlertLevel(s).label!=='OK').length;
    h+=`<div class="card" style="margin-bottom:10px;padding:0;overflow:hidden">
      <div onclick="window.fabInvToggleVendor(${_gpJsArg(sup)})" style="display:flex;align-items:center;gap:10px;padding:12px 14px;cursor:pointer;user-select:none;border-bottom:${expanded?'1px solid var(--border)':'none'};background:var(--surface-2)">
        <span style="font-size:11px;color:var(--muted);display:inline-block;transform:rotate(${expanded?'90deg':'0deg'});transition:transform .15s">▶</span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:14px;letter-spacing:.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_gpEsc(sup)}</div>
          <div style="font-size:12px;color:var(--muted);margin-top:2px">${v.totalWeight.toFixed(1)} kg · ${v.rollsCount} rolls · ${fabrics.length} fabric${fabrics.length!==1?'s':''}</div>
        </div>
        ${alerts?`<span style="background:var(--accent-urgent-soft);color:var(--accent-urgent);font-size:11px;font-weight:700;padding:3px 7px;border-radius:5px;flex-shrink:0">⚠ ${alerts} alert${alerts>1?'s':''}</span>`:''}
      </div>
      ${expanded?`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px">
        <thead><tr style="background:var(--surface);border-bottom:1px solid var(--border)">
          <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Fabric</th>
          <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">GSM</th>
          <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Color</th>
          <th style="padding:10px;text-align:right;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Stock</th>
          <th style="padding:10px;text-align:right;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Rolls</th>
          <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Status</th>
          <th></th>
        </tr></thead>
        <tbody>${fabrics.map(s=>{
          const empty=!(s.totalWeight>0);const lvl=_fabAlertLevel(s);
          return`<tr style="border-bottom:1px solid #f5f5f5${empty?';opacity:.6':''}">
            <td style="padding:10px;font-weight:600"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${lvl.dot};margin-right:6px;vertical-align:middle"></span>${_gpEsc(s.fabType||'—')}</td>
            <td style="padding:10px">${s.gsm||'—'}</td>
            <td style="padding:10px">${_gpEsc(s.color||'—')}</td>
            <td style="padding:10px;text-align:right;font-weight:700;color:${empty?'#dc2626':'var(--text)'}">${(s.totalWeight||0).toFixed(2)} ${s.unit||'kg'}${s.reservedCount?`<div style="font-size:11px;color:#d97706;font-weight:500">+${(s.reservedWeight||0).toFixed(2)} resv</div>`:''}</td>
            <td style="padding:10px;text-align:right;font-weight:600">${s.rollsCount||0}${s.reservedCount?`<div style="font-size:11px;color:#d97706">+${s.reservedCount}</div>`:''}</td>
            <td style="padding:10px"><span style="font-size:12px;font-weight:600;color:${lvl.color}">${lvl.label}</span>${_fabStockBar(s)}</td>
            <td style="padding:10px;text-align:right"><button onclick="window.fabInvDrill('${s._id}')" style="padding:5px 12px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px;cursor:pointer;font-family:inherit">Open</button></td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>`:''}
    </div>`;
  }
  return h||`<div class="empty" style="padding:24px;text-align:center">No fabric inventory rows match.</div>`;
}

// By Fabric view — flat table with vendor chips per row
function _renderFabByFabric(filtered,vMap){
  if(!filtered.length)return`<div class="empty" style="padding:24px;text-align:center">No fabric inventory rows match.</div>`;
  const fabVendors={};
  for(const[sup,v] of Object.entries(vMap)){
    for(const id of v.fabricIds){
      if(!fabVendors[id])fabVendors[id]=[];
      if(!fabVendors[id].includes(sup))fabVendors[id].push(sup);
    }
  }
  return`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px;background:var(--surface)">
    <thead><tr style="background:var(--surface-2);border-bottom:1px solid var(--border)">
      <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Fabric</th>
      <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">GSM</th>
      <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Color</th>
      <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Vendor</th>
      <th style="padding:10px;text-align:right;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Stock</th>
      <th style="padding:10px;text-align:right;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Rolls</th>
      <th style="padding:10px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Status</th>
      <th></th>
    </tr></thead>
    <tbody>${filtered.map(s=>{
      const empty=!(s.totalWeight>0);const lvl=_fabAlertLevel(s);
      const vendors=fabVendors[s._id]||[];
      return`<tr style="border-bottom:1px solid #f5f5f5${empty?';opacity:.6':''}">
        <td style="padding:10px;font-weight:600"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${lvl.dot};margin-right:6px;vertical-align:middle"></span>${_gpEsc(s.fabType||'—')}</td>
        <td style="padding:10px">${s.gsm||'—'}</td>
        <td style="padding:10px">${_gpEsc(s.color||'—')}</td>
        <td style="padding:10px">${vendors.slice(0,2).map(v=>`<span style="display:inline-block;padding:2px 7px;background:var(--surface-2);border-radius:4px;margin:1px 2px 1px 0;white-space:nowrap;font-size:11px">${_gpEsc(v)}</span>`).join('')}${vendors.length>2?`<span style="font-size:12px;color:var(--muted)">+${vendors.length-2}</span>`:''}</td>
        <td style="padding:10px;text-align:right;font-weight:700;color:${empty?'#dc2626':'var(--text)'}">${(s.totalWeight||0).toFixed(2)} ${s.unit||'kg'}${s.reservedCount?`<div style="font-size:11px;color:#d97706;font-weight:500">+${(s.reservedWeight||0).toFixed(2)} resv</div>`:''}</td>
        <td style="padding:10px;text-align:right;font-weight:600">${s.rollsCount||0}${s.reservedCount?`<div style="font-size:11px;color:#d97706">+${s.reservedCount}</div>`:''}</td>
        <td style="padding:10px"><span style="font-size:12px;font-weight:600;color:${lvl.color}">${lvl.label}</span>${_fabStockBar(s)}</td>
        <td style="padding:10px;text-align:right"><button onclick="window.fabInvDrill('${s._id}')" style="padding:5px 12px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px;cursor:pointer;font-family:inherit">Open</button></td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

function _renderFabInvDrill(key){
  const s=allFabricInventory.find(x=>x._id===key);
  if(!s){return`<div class="page-head"><div class="page-title">Not found</div></div><button class="btn-outline" onclick="window.fabInvDrill(null)">← Back</button>`;}
  const movements=allFabricMovements.filter(m=>_fabInvKey(m.fabType,m.gsm,m.color)===key).slice(0,80);
  const rolls=(s.rolls||[]).slice().sort((a,b)=>(a.status==='in_stock'?-1:1)-(b.status==='in_stock'?-1:1));
  const cfg=_fabAlertCfg(s),lvl=_fabAlertLevel(s);
  return`<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px">
    <div><div class="page-title">${_gpEsc(s.fabType||'—')} · ${s.gsm||0}gsm · ${_gpEsc(s.color||'—')}</div>
      <div class="page-sub"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${lvl.dot};margin-right:5px"></span><span style="color:${lvl.color};font-weight:600">${lvl.label}</span> · ${(s.totalWeight||0).toFixed(2)} ${s.unit||'kg'} available · ${s.rollsCount||0} rolls${s.reservedCount?` · ${(s.reservedWeight||0).toFixed(2)} ${s.unit||'kg'} (${s.reservedCount}) reserved`:''} · ${rolls.length} total rolls ever received</div></div>
    <button class="btn-outline" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.fabInvDrill(null)">← Back to Fabric Inventory</button>
  </div>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
    <button onclick="window.fabDrillJump('issue','${key}')" style="padding:7px 13px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font-size:13px;cursor:pointer;font-family:inherit">Issue this fabric →</button>
    <button onclick="window.fabDrillJump('returns','${key}')" style="padding:7px 13px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font-size:13px;cursor:pointer;font-family:inherit">Returns →</button>
    <button onclick="window.fabDrillJump('fabricin','${key}')" style="padding:7px 13px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font-size:13px;cursor:pointer;font-family:inherit">Record arrival →</button>
    <button onclick="window.fabDrillJump('reports','${key}')" style="padding:7px 13px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font-size:13px;cursor:pointer;font-family:inherit">Reports →</button>
    ${_fabCanDelete()?`<button onclick="window.fabCorrectFabric('${key}')" style="padding:7px 13px;border:1px solid var(--accent-urgent);border-radius:8px;background:var(--surface);color:var(--accent-warning);font-size:13px;cursor:pointer;font-family:inherit">✎ Correct color / type / GSM</button>`:''}
  </div>
  <div class="card" style="margin-bottom:14px"><div class="card-title">Stock alerts <span style="font-weight:400;color:var(--muted);font-size:12px">3 levels (${s.unit||'kg'}) · weight at/below each level raises the flag</span></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
      <div class="field" style="margin:0"><label>🟠 Low ≤</label><input id="fab-th1" type="number" min="0" step="0.1" value="${cfg.t1}" style="width:96px;padding:7px 10px;border:1px solid var(--border);border-radius:7px;font-family:inherit"></div>
      <div class="field" style="margin:0"><label>🟧 Very low ≤</label><input id="fab-th2" type="number" min="0" step="0.1" value="${cfg.t2}" style="width:96px;padding:7px 10px;border:1px solid var(--border);border-radius:7px;font-family:inherit"></div>
      <div class="field" style="margin:0"><label>🔴 Critical ≤</label><input id="fab-th3" type="number" min="0" step="0.1" value="${cfg.t3}" style="width:96px;padding:7px 10px;border:1px solid var(--border);border-radius:7px;font-family:inherit"></div>
      <button class="btn-outline" style="width:auto;padding:8px 16px;margin:0" onclick="window.fabSaveAlerts('${key}')">Save levels</button>
    </div>
  </div>
  <div class="card" style="margin-bottom:14px"><div class="card-title">Rolls <span style="font-weight:400;color:var(--muted);font-size:12px">${rolls.length} total · scan barcode, reprint, history${_fabCanDelete()?', edit & delete':''} per roll</span></div>
    ${rolls.length?`<div style="display:flex;align-items:center;gap:10px;padding:0 2px 8px;border-bottom:1px solid var(--soft);flex-wrap:wrap">
      <label style="display:flex;align-items:center;gap:5px;font-size:12px;color:var(--muted);cursor:pointer"><input type="checkbox" id="fab-drill-chk-all" onclick="window.toggleAllDrillChk(this)" style="cursor:pointer;width:15px;height:15px">Select all</label>
      <button id="fab-drill-print-sel" onclick="window.printSelectedDrillBarcodes()" disabled style="padding:4px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px;cursor:pointer;font-family:inherit;opacity:.5">🖨 Print selected</button>
    </div>`:''}
    ${rolls.length?rolls.map(r=>{
      const st=r.status||'in_stock';
      const stColor=st==='in_stock'?'var(--green)':st==='issued'?'#dc2626':st==='reserved'?'#d97706':st==='returned_supplier'?'#9ca3af':st==='consumed'?'#92400e':'var(--muted)';
      const rcpt=allFabricIn.find(x=>x.id===r.sourceFabId);
      const supplier=rcpt?.supplier||'';
      const wt=`${r.weight||0} ${r.unit||s.unit||'kg'}`;
      const canAct=_fabCanDelete()&&st==='in_stock';
      return`<div style="padding:8px 2px;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <input type="checkbox" class="fab-drill-chk" data-rc="${_gpEsc(r.rollCode||'')}" data-weight="${_gpEsc(wt)}" data-supplier="${_gpEsc(supplier)}" data-gsm="${r.gsm||rcpt?.gsm||s.gsm||''}" data-color="${_gpEsc(r.color||rcpt?.color||s.color||'')}" data-fabtype="${_gpEsc(s.fabType||'')}" onclick="window.updateDrillPrintCount()" style="cursor:pointer;width:15px;height:15px;flex-shrink:0">
          <span style="font-weight:700;letter-spacing:.04em;min-width:120px">${_gpEsc(r.rollCode||'—')}${(r.partiallyConsumed||(r.originalWeight&&r.originalWeight>(r.weight||0)))?' <span style="font-size:11px;font-weight:700;color:var(--accent-warning);background:var(--accent-warning-soft);padding:1px 6px;border-radius:5px;letter-spacing:.03em">PARTIAL</span>':''}${r.labelStale?' <span style="font-size:11px;font-weight:800;color:#fff;background:#dc2626;padding:1px 6px;border-radius:5px;letter-spacing:.03em">REPRINT LABEL</span>':''}</span>
          <span style="flex:1;min-width:70px">${(r.originalWeight&&r.originalWeight>(r.weight||0))?`<b>${r.weight||0}</b> / ${r.originalWeight} ${r.unit||s.unit||'kg'} <span style="color:var(--accent-warning);font-size:12px">left</span>`:wt}${r.consumedWeight?` · used ${r.consumedWeight}`:''}</span>
          <span style="color:${stColor};font-weight:600;text-transform:capitalize;font-size:12px">${st.replace('_',' ')}</span>
          <button onclick="window.printRollBarcode(${[r.rollCode||'',s.fabType||'',r.gsm||s.gsm||0,s.color||'',wt,supplier].map(_gpJsArg).join(',')})" style="padding:3px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:11px;cursor:pointer;font-family:inherit">🖨 Print</button>
          ${r.labelStale?`<button onclick="window.fabReprintRoll('${_gpEsc(key)}','${_gpEsc(r.rollCode||'')}')" title="Reprint label with the updated weight — same barcode" style="padding:3px 8px;border:none;border-radius:6px;background:#b45309;color:#fff;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit">🖨 Reprint (weight changed)</button>`:''}
          ${canAct?`<button onclick="window.editFabricRoll('${_gpEsc(r.sourceFabId||'')}','${_gpEsc(r.rollCode||'')}')" style="padding:3px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:11px;cursor:pointer;font-family:inherit">Edit</button>
          <button onclick="window.deleteFabricRoll('${_gpEsc(r.sourceFabId||'')}','${_gpEsc(r.rollCode||'')}')" title="Delete this roll" style="padding:3px 8px;border:1px solid var(--accent-urgent);border-radius:6px;background:var(--surface);color:var(--accent-urgent);font-size:11px;cursor:pointer;font-family:inherit">✕</button>`:''}
        </div>
        <div style="font-size:12px;color:var(--muted)">${_fabRollDetail(r)}</div>
        <svg class="fab-drill-bc" data-rc="${_gpEsc(r.rollCode||'')}" style="display:block;height:34px"></svg>
      </div>`;
    }).join(''):'<div class="empty" style="padding:16px;text-align:center">No rolls yet.</div>'}
  </div>
  <div class="card"><div class="card-title">Movements (${movements.length})</div>
    ${movements.length?`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="background:var(--surface-2)"><th style="padding:8px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">When</th><th style="padding:8px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Type</th><th style="padding:8px;text-align:right;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Qty</th><th style="padding:8px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Rolls</th><th style="padding:8px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Source</th><th style="padding:8px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">By</th><th style="padding:8px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;color:var(--muted)">Note</th></tr></thead>
      <tbody>${movements.map(m=>{
        // Return-to-supplier rows are shown in PURPLE across the whole line.
        const isRet=m.subtype==='return_out';
        const tColor=isRet?'#7c3aed':m.type==='in'?'var(--green)':m.type==='out'?'#dc2626':m.type==='consume'?'#92400e':'var(--muted)';
        const noteCol=isRet?'#7c3aed':'var(--muted)';
        return`<tr style="border-bottom:1px solid var(--border)">
          <td style="padding:8px;color:${isRet?'#7c3aed':'inherit'}">${new Date(m.ts).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</td>
          <td style="padding:8px;color:${tColor};font-weight:700;text-transform:uppercase">${isRet?'↩ RETURN':m.type==='in'?'+ IN':m.type==='out'?'− OUT':m.type==='consume'?'− CONSUME':m.type==='return'?'+ RETURN':m.type}</td>
          <td style="padding:8px;text-align:right;font-weight:600;color:${isRet?'#7c3aed':'inherit'}">${(m.qty||0).toFixed(2)} ${m.unit||'kg'}</td>
          <td style="padding:8px;font-size:12px;letter-spacing:.04em;color:${isRet?'#7c3aed':'inherit'}">${(m.rollCodes||[]).slice(0,3).map(_gpEsc).join(', ')}${(m.rollCodes||[]).length>3?` +${m.rollCodes.length-3}`:''}</td>
          <td style="padding:8px;font-size:12px;color:${noteCol}">${_gpEsc(m.sourceCollection||'')}/${_gpEsc(m.sourceId||'')}</td>
          <td style="padding:8px;font-size:12px;color:${noteCol}">${_gpEsc(m.by||'')}</td>
          <td style="padding:8px;font-size:12px;color:${noteCol}">${_gpEsc(m.note||'')}${(m.partialRolls&&m.partialRolls.length)?`<span style="color:var(--accent-warning);display:block;margin-top:2px">✂ ${m.partialRolls.map(pr=>`${_gpEsc(pr.rollCode)} ${pr.usedWeight} cut → ${pr.weightAfter} left`).join('; ')}</span>`:''}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`:'<div class="empty" style="padding:16px">No movements logged for this fabric yet.</div>'}
  </div>
  <div style="height:80px"></div>`;
}

// Stock handlers re-render into the tab content div so the sub-tabs persist.
window.fabInvSetFilter=function(f){_fabInvFilter=f;const m=document.getElementById('fab-tab-content');if(m)m.innerHTML=renderFabricInventory();};
window.fabInvSetCat=function(c){_fabInvCatFilter=c;const m=document.getElementById('fab-tab-content');if(m)m.innerHTML=renderFabricInventory();};
window.fabInvSetSearch=function(v){
  _fabInvSearchQ=v||'';
  clearTimeout(window._fabInvSearchTo);
  window._fabInvSearchTo=setTimeout(()=>{
    const m=document.getElementById('fab-tab-content');if(m){m.innerHTML=renderFabricInventory();const i=document.getElementById('finv-search');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}}
  },180);
};
window.fabInvDrill=function(key){_fabInvDrillKey=key;const m=document.getElementById('fab-tab-content');if(m){m.innerHTML=renderFabricInventory();if(key)_fabRenderDrillBarcodes();}};
window.fabInvSetView=function(v){_fabInvView=v;const m=document.getElementById('fab-tab-content');if(m)m.innerHTML=renderFabricInventory();};
window.fabInvToggleVendor=function(sup){if(_fabInvCollapsed.has(sup))_fabInvCollapsed.delete(sup);else _fabInvCollapsed.add(sup);const m=document.getElementById('fab-tab-content');if(m)m.innerHTML=renderFabricInventory();};

// Draw the scannable barcode into each roll's <svg> after the drill renders.
function _fabRenderDrillBarcodes(){
  document.querySelectorAll('svg.fab-drill-bc').forEach(svg=>{
    const rc=svg.getAttribute('data-rc')||'';
    if(rc&&!svg.childNodes.length)_renderRollBarcode(svg,rc);
  });
}

// Per-roll usage history line: where it came from and where it went, with
// PO / vendor / reason / timestamps — the "clear reason where it was used".
function _fabRollDetail(r){
  const d=ts=>ts?new Date(ts).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
  const st=r.status||'in_stock';
  const bits=[];
  if(r.sourceFabId)bits.push(`From ${_gpEsc(r.sourceFabId)}`);
  if(r.addedAt)bits.push(`received ${d(r.addedAt)}`);
  if(st==='reserved')bits.push(`Reserved for ${_gpEsc(r.reservedPO||'—')}${r.reservedAt?` · ${d(r.reservedAt)}`:''}`);
  if(st==='issued')bits.push(`Issued${r.issuedPO?` for PO ${_gpEsc(r.issuedPO)}`:''}${r.issuedTo?` to ${_gpEsc(r.issuedTo)}`:''}${r.issuedAt?` · ${d(r.issuedAt)}`:''}${r.issuedBy?` · by ${_gpEsc(r.issuedBy)}`:''}`);
  if(st==='returned_supplier'){const sup=_fabRollSupplier(r);bits.push(`Returned to ${sup?_gpEsc(sup):'supplier'}${r.returnReason?` — ${_gpEsc(r.returnReason)}`:''}${r.returnedToSupplierAt?` · ${d(r.returnedToSupplierAt)}`:''}`);}
  if(st==='missing')bits.push(`Not found at the roll count, confirmed by ${_gpEsc(r.missingBy||'')} · ${d(r.missingAt)}`);
  if(st==='in_stock'&&r.returnedAt)bits.push(`Returned to stock ${d(r.returnedAt)}`);
  const u=r.unit||'kg';
  // Partially-used roll: same roll, now lighter. Show what's left and the full
  // draw history (each PO it fed), plus the reprint flag if the label is stale.
  if(r.partiallyConsumed||(r.originalWeight&&r.originalWeight>(r.weight||0))){
    const drawn=(r.consumptionLog||[]).map(c=>`${c.weight} ${u}${c.po?` → PO ${_gpEsc(c.po)}`:''}`).join(', ');
    bits.push(`Partially used — ${r.weight||0} of ${r.originalWeight||r.weight||0} ${u} left${drawn?` · drawn: ${drawn}`:''}`);
    if(r.labelStale)bits.push('<span style="color:var(--accent-urgent);font-weight:700">⚠ label needs reprint (weight changed)</span>');
  }
  return bits.join(' · ')||'In stock';
}

// Jump from the Stock drill into another fabric tab, pre-selecting this fabric
// where the tab supports it — the "linked to fabric in / issue / returns".
window.fabDrillJump=function(tab,key){
  if(tab==='issue')_fabIssuePreselectKey=key||'';   // applied when the Issue tab renders
  window.switchFabTab(tab);
};

// ── Stock-drill barcode multi-print (mirrors the Fabric In select-to-print) ──
window.toggleAllDrillChk=function(master){
  document.querySelectorAll('.fab-drill-chk').forEach(c=>{c.checked=master.checked;});
  window.updateDrillPrintCount();
};
window.updateDrillPrintCount=function(){
  const boxes=[...document.querySelectorAll('.fab-drill-chk')];
  const n=boxes.filter(c=>c.checked).length;
  const btn=document.getElementById('fab-drill-print-sel');
  if(btn){btn.textContent='🖨 Print selected'+(n?` (${n})`:'');btn.disabled=!n;btn.style.opacity=n?'1':'.5';}
  const master=document.getElementById('fab-drill-chk-all');
  if(master)master.checked=n>0&&n===boxes.length;
};
window.printSelectedDrillBarcodes=function(){
  const checked=[...document.querySelectorAll('.fab-drill-chk:checked')];
  if(!checked.length){showToast('Select at least one roll to print.',true);return;}
  _openRollLabelsPrint(checked.map(c=>({rollCode:c.getAttribute('data-rc'),weight:c.getAttribute('data-weight'),supplier:c.getAttribute('data-supplier'),gsm:c.getAttribute('data-gsm')||'',color:c.getAttribute('data-color')||'',fabType:c.getAttribute('data-fabtype')||''})));
};

// ════════════════════════════════════════════════════════════════════════
//  Fabric In (Phase 2) — receiving + barcoding, moved here from gatepass.js
//  New code scheme: COLOR + TYPE + GSM - LOT, rolls -Rnn
//  e.g. Black Terry 220gsm, 1st delivery, roll 3  →  BLKTRY220-01-R03
// ════════════════════════════════════════════════════════════════════════

// ── Fabric type → 3-letter code (override-friendly map) ──
// Rib patterns first (specific) so 1x1 / 2x2 / 2x1 get distinct codes.
const FABRIC_TYPE_MAP=[
  [/rib.*1\s*x\s*1/i,'R11'],
  [/rib.*2\s*x\s*2/i,'R22'],
  [/rib.*2\s*x\s*1/i,'R21'],
  [/rib/i,'RIB'],
  [/drawstring/i,'DST'],
  [/sublimation/i,'SUB'],
  [/jersey/i,'JRS'],
  [/terry/i,'TRY'],
  [/twill/i,'TWL'],
  [/burbury/i,'BRB'],
  [/drill/i,'DRL'],
  [/denim/i,'DEN'],
  [/fleece/i,'FLC'],
  [/pfgd/i,'PFG'],
  [/cora/i,'COR']
];
function _fabTypeCode(fabType){
  if(!fabType)return'FAB';
  for(const[re,p]of FABRIC_TYPE_MAP){if(re.test(fabType))return p;}
  return(fabType.replace(/[^a-z]/gi,'').slice(0,3).toUpperCase()||'FAB');
}
// ── Colour → 3-letter code (override-friendly map) ──
const FABRIC_COLOR_MAP=[
  [/^black$|jet ?black/i,'BLK'],[/^white$|off ?white|optic/i,'WHT'],[/grey|gray|silver/i,'GRY'],
  [/navy/i,'NVY'],[/royal/i,'ROY'],[/sky/i,'SKY'],[/blue/i,'BLU'],
  [/mocha|coffee|tan|camel/i,'MOC'],[/brown|choco/i,'BRN'],[/beige|cream|ivory|sand/i,'BEG'],
  [/red|crimson|scarlet/i,'RED'],[/maroon|wine|burgundy/i,'MRN'],[/pink|rose|fuchsia/i,'PNK'],
  [/orange/i,'ORG'],[/yellow|mustard|lemon/i,'YEL'],[/gold/i,'GLD'],
  [/green|olive|lime|mint|sage/i,'GRN'],[/teal|turquoise/i,'TEL'],[/purple|violet|lilac/i,'PRP']
];
function _fabColorCode(color){
  if(!color)return'XXX';
  const c=String(color).trim();
  for(const[re,p]of FABRIC_COLOR_MAP){if(re.test(c))return p;}
  return(c.replace(/[^a-z]/gi,'').slice(0,3).toUpperCase()||'XXX');
}
// Base code for a Color+Type+GSM combo, e.g. BLKTRY220
function _fabBaseCode(fabType,gsm,color){
  return `${_fabColorCode(color)}${_fabTypeCode(fabType)}${parseInt(gsm,10)||0}`;
}
// Next 2-digit lot for a base code (running per Color+Type+GSM combo)
function _nextFabLot(baseCode){
  const re=new RegExp('^'+baseCode+'-(\\d+)','i');
  let max=0;
  for(const f of allFabricIn){const m=(f.fabCode||'').match(re);if(m){const n=parseInt(m[1],10);if(n>max)max=n;}}
  return String(max+1).padStart(2,'0');
}
// Full fabric code for this receipt, e.g. BLKTRY220-01 (preview only).
function _nextFabCode(fabType,gsm,color){
  const base=_fabBaseCode(fabType,gsm,color);
  return `${base}-${_nextFabLot(base)}`;
}
// Atomic lot allocation at save time — a transaction on counters/main keyed by
// the base code, seeded from the highest lot already loaded. Guarantees two
// receipts of the same fabric (even simultaneous) get distinct lots, so roll
// codes can never collide. Returns a zero-padded lot string.
async function _allocFabLot(baseCode){
  const field='fablot_'+baseCode.toLowerCase();
  const ref=doc(db,'counters','main');
  const esc=baseCode.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const re=new RegExp('^'+esc+'-(\\d+)','i');
  let localMax=0;
  for(const f of allFabricIn){const m=(f.fabCode||'').match(re);if(m){const n=parseInt(m[1],10);if(n>localMax)localMax=n;}}
  let lot=localMax+1;
  await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    const stored=snap.exists()?(snap.data()[field]||0):0;
    lot=Math.max(stored,localMax)+1;
    if(snap.exists())tx.update(ref,{[field]:lot});else tx.set(ref,{[field]:lot});
  });
  return String(lot).padStart(2,'0');
}
// ── Fabric In (receipt) numbers ─────────────────────────────────────────────
// 'FAB-012' <-> 12. Minted inside the receipt's own transaction (see
// submitFabricIn); the floor is the highest receipt on file.
function _fabInIdFor(n){return'FAB-'+String(n).padStart(3,'0');}
function _fabInNumberOf(id){const m=/^FAB-0*(\d+)$/i.exec(String(id==null?'':id).trim());return m?parseInt(m[1],10):null;}
async function _fabInFloorNow(){
  const loaded=(typeof allFabricIn!=='undefined'&&Array.isArray(allFabricIn)?allFabricIn:[]).map(f=>f&&f.id).filter(Boolean);
  return numberFloorNow({collection:'fabricin',loaded,numberOf:_fabInNumberOf,what:'fabric receipt'});
}
function _fabUnitForSupplier(supplier){
  return(supplier||'').toLowerCase().includes('daniyal twill')?'m':'kg';
}
// kg or metres of the entry on the screen: what the person picked, else the usual one of the supplier.
function _fabInUnit(){return document.getElementById('fab-unit')?.value||_fabUnitForSupplier(document.getElementById('fab-supplier')?.value);}

function renderFabricInTab(){
  const today=_fabToday();
  const fabTypes=['100% Poly Sublimation Jersey','Jersey Heavy','Terry Stock','Terry Fresh','Twill','Burbury 100% Cotton','Drill','Denim','Fleece','100% Cotton Cora Jersey','100% Cotton Terry Cora','PFGD Rigid','PFGD Lycra','Rib 1x1','Rib 2x2','Rib 2x1'];
  const suppliers=['Gul Enterprises','JR Trader','Akhlaq Sublimation','Khursheed Enterprise','Daniyal Twill'];
  return`<div class="card"><div class="card-title">Record fabric arrival</div>
    <div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Supplier *</label>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
          ${suppliers.map(s=>`<button type="button" class="dest-chip" onclick="window.setFabSupplier('${s}')">${s}</button>`).join('')}
        </div>
        <input id="fab-supplier" placeholder="Or type supplier name…" oninput="window.updateFabUnit()">
      </div>
      <div class="field"><label>Date</label><input id="fab-date" type="date" value="${today}"></div>
      <div class="field"><label>Fabric Type *</label>
        <select id="fab-type" onchange="window.refreshFabCode()"><option value="">Select type…</option>${fabTypes.map(t=>`<option value="${t}">${t}</option>`).join('')}</select>
      </div>
      <div class="field"><label>GSM *</label><input id="fab-gsm" type="number" min="0" placeholder="e.g. 220" onchange="window.refreshFabCode()"></div>
      <div class="field"><label>Fabric Color *</label><input id="fab-color" placeholder="e.g. Black, White, Royal Blue" onchange="window.refreshFabCode()"></div>
      <div class="field"><label>Received By</label><input value="${session.name}" readonly style="background:var(--soft);cursor:default"></div>
      <div class="field"><label>Auto fabric code</label>
        <input id="fab-code" readonly placeholder="Pick type + GSM + color to generate" style="background:var(--surface-2);color:var(--cat-notes);font-weight:700;letter-spacing:.04em">
        <div style="font-size:11px;color:var(--muted);margin-top:3px">COLOR+TYPE+GSM-LOT. Each roll tagged <span id="fab-code-roll-hint">CODE-R01</span>, <span id="fab-code-roll-hint-2">CODE-R02</span>…</div>
      </div>
      <div class="field" style="grid-column:1/-1"><label>Notes</label><textarea id="fab-notes" rows="2" style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface-2);color:var(--text);font-family:inherit;outline:none;width:100%;resize:vertical" placeholder="Optional notes"></textarea></div>
    </div>
  </div>
  <div class="card">
    <div class="card-title">Fabric rolls</div>
    <div class="field" style="max-width:220px"><label for="fab-unit">Measured in *</label><select id="fab-unit" onchange="this.dataset.picked='1';window.updateFabUnit()"><option value="kg">Kg</option><option value="m">Metres</option></select></div>
    <div id="fab-rolls-body"></div>
    <button onclick="window.addFabRoll()" style="width:100%;padding:9px;background:none;border:none;font-size:13px;color:var(--muted);cursor:pointer;border-top:1px solid var(--border);font-family:inherit;margin-top:4px">+ Add roll</button>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding:10px 14px;background:var(--dark);border-radius:8px">
      <span style="font-size:12px;color:var(--on-dark);opacity:.62;text-transform:uppercase;letter-spacing:.06em">Total weight</span>
      <span id="fab-total-weight" style="font-size:19px;font-weight:700;color:var(--on-dark)">0.00 kg</span>
    </div>
  </div>
  <button class="btn-primary" onclick="window.submitFabricIn()">Save Fabric Entry</button>
  <div class="card" style="margin-top:12px"><div class="card-title">Fabric arrivals</div>
    <div id="fab-list-body"></div>
  </div>
  <div style="height:80px"></div>`;
}

window.setFabSupplier=function(v){
  document.getElementById('fab-supplier').value=v;
  window.updateFabUnit();
};

window.updateFabUnit=function(){
  const sel=document.getElementById('fab-unit');
  if(sel&&!sel.dataset.picked)sel.value=_fabUnitForSupplier(document.getElementById('fab-supplier')?.value);   // prefilled, until somebody picks
  const unit=_fabInUnit();
  document.querySelectorAll('.fab-roll-unit').forEach(el=>el.textContent=unit);
  window.fabRecalc();
};

window.refreshFabCode=function(){
  const fabType=document.getElementById('fab-type')?.value||'';
  const gsm=document.getElementById('fab-gsm')?.value||'';
  const color=document.getElementById('fab-color')?.value||'';
  const codeEl=document.getElementById('fab-code');
  if(!codeEl)return;
  if(!fabType||!gsm||!color){codeEl.value='';
    const h1=document.getElementById('fab-code-roll-hint');if(h1)h1.textContent='CODE-R01';
    const h2=document.getElementById('fab-code-roll-hint-2');if(h2)h2.textContent='CODE-R02';
    return;
  }
  const code=_nextFabCode(fabType,gsm,color);
  codeEl.value=code;
  const h1=document.getElementById('fab-code-roll-hint');if(h1)h1.textContent=code+'-R01';
  const h2=document.getElementById('fab-code-roll-hint-2');if(h2)h2.textContent=code+'-R02';
  // Re-label any existing roll rows and re-render their barcodes
  let i=0;
  document.querySelectorAll('#fab-rolls-body .roll-row').forEach(row=>{
    i++;
    const rollCode=`${code}-R${String(i).padStart(2,'0')}`;
    const lbl=row.querySelector('.fab-roll-code');
    if(lbl)lbl.textContent=rollCode;
    // Backfill empty per-roll GSM from the form GSM (rolls added before GSM was set).
    const gsmInp=row.querySelector('.fab-roll-gsm');
    if(gsmInp&&!gsmInp.value)gsmInp.value=parseInt(gsm)||'';
    const qcCb=row.querySelector('input[type=checkbox]');
    if(qcCb)qcCb.setAttribute('onchange',`window.onFabRollQC(this,'${rollCode}')`);
    const bc=row.querySelector('.fab-roll-barcode');
    if(bc)_renderRollBarcode(bc,rollCode);
  });
};

window.addFabRoll=function(){
  fabRollIdx++;
  const fabCode=document.getElementById('fab-code')?.value||'';
  const i=document.querySelectorAll('#fab-rolls-body .roll-row').length+1;
  const rollCode=fabCode?`${fabCode}-R${String(i).padStart(2,'0')}`:`R-${String(fabRollIdx).padStart(3,'0')}`;
  const unit=_fabInUnit();
  const defaultGsm=parseInt(document.getElementById('fab-gsm')?.value)||'';
  const id='fabroll-'+fabRollIdx;
  const body=document.getElementById('fab-rolls-body');
  if(!body)return;
  const div=document.createElement('div');
  div.id=id;div.className='roll-row';
  div.style.flexDirection='column';div.style.alignItems='stretch';
  div.innerHTML=`<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span class="fab-roll-code" style="font-size:12px;font-weight:700;color:var(--dark);min-width:108px;letter-spacing:.04em">${rollCode}</span>
      <input type="number" class="fab-roll-weight" min="0" step="0.01" placeholder="0" style="width:88px;padding:7px 10px;border:1px solid var(--border);border-radius:7px;font-size:14px;background:var(--surface);outline:none;font-family:inherit" oninput="window.fabRecalc()">
      <span class="fab-roll-unit" style="font-size:13px;color:var(--muted);min-width:24px">${unit}</span>
      <input type="number" class="fab-roll-gsm" min="0" step="1" placeholder="GSM" value="${defaultGsm}" title="GSM for this roll" style="width:72px;padding:7px 10px;border:1px solid var(--border);border-radius:7px;font-size:14px;background:var(--surface);outline:none;font-family:inherit">
      <span style="font-size:12px;color:var(--muted)">gsm</span>
      <label style="display:flex;align-items:center;gap:4px;font-size:13px;cursor:pointer;flex-shrink:0;white-space:nowrap">
        <input type="checkbox" onchange="window.onFabRollQC(this,'${rollCode}')"> QC ✓
      </label>
      <button onclick="document.getElementById('${id}').remove();window.fabRecalc()" style="background:none;border:none;color:var(--muted);font-size:17px;cursor:pointer;padding:2px 6px;flex-shrink:0">×</button>
    </div>
    <svg class="fab-roll-barcode" style="display:block;height:36px;margin:4px 0 0 108px"></svg>`;
  body.appendChild(div);
  _renderRollBarcode(div.querySelector('.fab-roll-barcode'),rollCode);
  window.fabRecalc();
};

function _renderRollBarcode(svgEl,value){
  if(!svgEl||!value)return;
  try{
    if(typeof JsBarcode==='function'){
      JsBarcode(svgEl,value,{format:'CODE128',displayValue:true,fontSize:10,height:28,margin:0,width:1.4});
    }else{
      svgEl.outerHTML=`<span style="font-size:11px;color:var(--muted);margin-left:108px">${value}</span>`;
    }
  }catch(e){
    svgEl.outerHTML=`<span style="font-size:11px;color:var(--accent-urgent);margin-left:108px">Barcode error: ${e.message}</span>`;
  }
}

window.fabRecalc=function(){
  let total=0;
  document.querySelectorAll('#fab-rolls-body .roll-row').forEach(row=>{
    const inp=row.querySelector('input[type=number]');
    total+=parseFloat(inp?.value)||0;
  });
  const el=document.getElementById('fab-total-weight');
  if(el)el.textContent=total.toFixed(2)+' '+_fabInUnit();
};

window.onFabRollQC=function(checkbox){
  const row=checkbox.closest('.roll-row');
  if(row)row.style.background=checkbox.checked?'#f0fdf4':'';
};

window.submitFabricIn=async function(){
  const supplier=(document.getElementById('fab-supplier')?.value||'').trim();
  const date=document.getElementById('fab-date')?.value||'';
  const fabType=document.getElementById('fab-type')?.value||'';
  const gsm=parseInt(document.getElementById('fab-gsm')?.value)||0;
  const color=(document.getElementById('fab-color')?.value||'').trim();
  const notes=(document.getElementById('fab-notes')?.value||'').trim();
  if(!supplier||!fabType||!gsm||!color){showToast('Supplier, fabric type, GSM and color are required.',true);return;}
  const unit=_fabInUnit();
  const clash=_fabUnitClash(allFabricInventory.find(x=>x._id===_fabInvKey(fabType,gsm,color)),unit);
  if(clash){showToast(clash,true);return;}
  // Collect rows first (weight/gsm/qc). Roll CODES are assigned AFTER the atomic
  // lot is reserved, so they always match the final fabCode and never collide.
  const rows=[...document.querySelectorAll('#fab-rolls-body .roll-row')].map(row=>({
    weight:parseFloat(row.querySelector('.fab-roll-weight')?.value)||0,
    gsm:parseInt(row.querySelector('.fab-roll-gsm')?.value)||gsm,
    qcPassed:row.querySelector('input[type=checkbox]')?.checked||false
  }));
  if(!rows.length){showToast('Add at least one roll.',true);return;}
  if(rows.some(r=>!(r.weight>0))){showToast('Every roll needs a weight above 0.',true);return;}
  if(rows.some(r=>!(r.gsm>0))){showToast('Every roll needs a GSM.',true);return;}
  if(!_fabBusyStart('Saving fabric entry…'))return;
  try{
    const baseCode=_fabBaseCode(fabType,gsm,color);
    // Checked FIRST: a list that cannot be trusted refuses before any lot or
    // number is touched.
    const floor=await _fabInFloorNow();
    // The same entry pressed again (a lost answer, a slow save, a second press) is the SAME receipt: it keeps the lot it was given, so
    // its roll codes are the same. If that receipt is already on file nothing is added again; if it is not, the inventory's own
    // "this roll code is already used" check still refuses a second copy. A changed entry is a new receipt.
    const intent={supplier,date,fabType,gsm,color,notes,unit,rows};
    const attempt=ssAttempt(_fabInAttempts,intent);
    let fabCode=_fabInPlanned[attempt];
    if(fabCode){
      const hit=await getDocs(query(collection(db,'fabricin'),where('fabCode','==',fabCode)));
      if(hit.docs.length){
        const rec=hit.docs[0].data();
        if(!allFabricIn.some(f=>f.id===rec.id))allFabricIn.unshift(rec);
        delete _fabInPlanned[attempt];ssAttemptDone(_fabInAttempts,intent);
        showToast(`${fabCode} was already saved ✓ Nothing was added again.`);
        window.switchFabTab('fabricin');return;
      }
    }else{
      let lot=await _allocFabLot(baseCode);              // atomic + unique
      fabCode=`${baseCode}-${lot}`;
      // Defensive: guarantee the code is unused even against loaded data.
      let guard=0;
      while(allFabricIn.some(f=>f.fabCode===fabCode)&&guard++<5){lot=await _allocFabLot(baseCode);fabCode=`${baseCode}-${lot}`;}
      _fabInPlanned[attempt]=fabCode;
    }
    const rolls=rows.map((r,i)=>{
      const rollCode=`${fabCode}-R${String(i+1).padStart(2,'0')}`;
      return{rollCode,rollNumber:rollCode,weight:r.weight,gsm:r.gsm,unit,qcPassed:r.qcPassed,qcBy:r.qcPassed?session.name:'',qcAt:r.qcPassed?Date.now():null};
    });
    const totalWeight=parseFloat(rolls.reduce((s,r)=>s+r.weight,0).toFixed(2));
    // The FAB number is minted INSIDE the transaction that writes the receipt,
    // the inventory and the movement (mintDoc → mintNextIdInTx, js/shared.js).
    // It used to come from getNextId('fabricin') first — its own committed
    // transaction — so a refused or failed receipt spent a number for nothing.
    // The floor is the highest FAB number already on file, so a counter that
    // was reset or lags can never aim at a receipt that exists.
    const ts=Date.now();
    const buildReceipt=(n,fabId)=>({id:fabId,fabCode,ts,supplier,date,fabType,gsm,color,receivedBy:session.name,notes,unit,totalWeight,rollsCount:rolls.length,rolls});
    // Receipt doc + inventory + movement + the counter commit in ONE transaction.
    // (sourceId, and so each roll's sourceFabId, is the minted FAB id.)
    const done=await _fabInvUpsert({fabType,gsm,color,unit,oneUnit:true,addRolls:rolls.map(r=>({rollCode:r.rollCode,weight:r.weight,gsm:r.gsm,unit:r.unit})),sourceCol:'fabricin',note:`Receipt from ${supplier}`,mintDoc:{field:'fabricin',collection:'fabricin',floor,idFor:_fabInIdFor,build:buildReceipt}});
    const payload=done.minted.record,fabId=done.minted.id;
    allFabricIn.unshift(payload);
    delete _fabInPlanned[attempt];ssAttemptDone(_fabInAttempts,intent);
    await logActivity('Fabric In',`${fabId} (${fabCode}) — ${supplier} · ${fabType} ${gsm}gsm · ${color} · ${rolls.length} rolls · ${totalWeight} ${unit}`);
    showToast(`${fabCode} saved ✓ · added to inventory`);
    window.switchFabTab('fabricin');
  }catch(e){showToast('Error: '+e.message,true);}
  finally{_fabBusyEnd();}
};

function renderFabricInList(){
  const body=document.getElementById('fab-list-body');
  if(!body)return;
  if(!allFabricIn.length){body.innerHTML='<div class="empty">No fabric entries yet.</div>';return;}
  const _PG=10;
  const totalPages=Math.ceil(allFabricIn.length/_PG);
  if(_fabInListPage>=totalPages)_fabInListPage=totalPages-1;
  const page=allFabricIn.slice(_fabInListPage*_PG,(_fabInListPage+1)*_PG);
  body.innerHTML=page.map(f=>{
    const rolls=f.rolls||[];
    const qcDone=rolls.filter(r=>r.qcPassed).length;
    const total=rolls.length;
    const allQC=total>0&&qcDone===total;
    const pend=_gpPendingFor('fabric',f.id);
    const pendBadge=pend?`<span title="${pend.action==='delete'?'Delete':'Edit'} pending approval" style="display:inline-block;background:var(--accent-warning-soft);color:var(--accent-warning);font-size:11px;font-weight:600;padding:2px 6px;border-radius:4px">${pend.action==='delete'?'Delete':'Edit'} pending</span>`:'';
    return`<div>
      <div class="fab-entry-header" onclick="window.toggleFabEntry('${f.id}')">
        <div style="flex:1;min-width:0">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="font-weight:700;color:var(--red);font-size:12px">${f.id}</span>
            ${f.fabCode?`<span style="font-weight:700;color:var(--cat-notes);font-size:12px;background:var(--surface-2);padding:1px 6px;border-radius:4px;letter-spacing:.04em">${_gpEsc(f.fabCode)}</span>`:''}
            <span style="font-size:12px;color:var(--muted)">${f.date||''}</span>
            ${pendBadge}
          </div>
          <div style="font-size:14px;font-weight:500;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_gpEsc(f.supplier)} · ${_gpEsc(f.fabType||'—')}${f.gsm?` · ${_gpEsc(f.gsm)}gsm`:''}</div>
          <div style="font-size:12px;color:var(--muted)">${_gpEsc(f.color||'—')} · ${f.totalWeight||0} ${_gpEsc(f.unit||'kg')} · ${total} rolls · <span style="color:${allQC?'var(--green)':'var(--amber)'};font-weight:600">${qcDone}/${total} QC ✓</span></div>
        </div>
        <span id="fab-chev-${f.id}" style="color:var(--muted);font-size:19px;margin-left:8px;flex-shrink:0">›</span>
      </div>
      <div id="fab-rolls-${f.id}" style="display:none;padding:4px 0 8px">
        ${total?`<div style="display:flex;align-items:center;gap:10px;padding:4px 4px 8px;border-bottom:1px solid var(--soft);flex-wrap:wrap">
          <label style="display:flex;align-items:center;gap:5px;font-size:12px;color:var(--muted);cursor:pointer"><input type="checkbox" id="fab-chk-all-${f.id}" onclick="event.stopPropagation();window.toggleAllRollChk('${f.id}',this)" style="cursor:pointer;width:15px;height:15px">Select all</label>
          <button id="fab-print-sel-${f.id}" onclick="event.stopPropagation();window.printSelectedRollBarcodes('${f.id}')" disabled style="padding:4px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px;cursor:pointer;font-family:inherit;opacity:.5">🖨 Print selected</button>
        </div>`:''}
        ${rolls.map(r=>{
          const rc=r.rollCode||r.rollNumber||'';
          const rGsm=r.gsm||f.gsm||0;
          const wt=`${r.weight} ${r.unit||'kg'}`;
          // Live status pulled from the Stock inventory so Fabric In stays 100%
          // in sync with the Stock tab (issued / reserved / returned / in stock).
          const live=_fabFindRoll(rc);
          const liveSt=live?(live.roll.status||'in_stock'):'in_stock';
          const stCol=liveSt==='in_stock'?'var(--green)':liveSt==='issued'?'#dc2626':liveSt==='reserved'?'#d97706':liveSt==='returned_supplier'?'#9ca3af':'var(--muted)';
          return`<div style="display:flex;flex-direction:column;padding:8px 4px;border-bottom:1px solid #f9f9f9;font-size:13px;gap:6px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
              <input type="checkbox" class="fab-roll-chk" data-rc="${_gpEsc(rc)}" data-weight="${_gpEsc(wt)}" data-supplier="${_gpEsc(f.supplier||'')}" data-gsm="${rGsm}" data-color="${_gpEsc(f.color||'')}" data-fabtype="${_gpEsc(f.fabType||'')}" onclick="event.stopPropagation();window.updateRollPrintCount('${f.id}')" style="cursor:pointer;width:15px;height:15px;flex-shrink:0">
              <span style="font-weight:600;min-width:120px;letter-spacing:.04em">${rc}</span>
              <span style="flex:1;min-width:80px">${wt} · ${rGsm}gsm</span>
              <span style="color:${stCol};font-weight:600;text-transform:capitalize;font-size:12px">${liveSt.replace('_',' ')}</span>
              <span style="${r.qcPassed?'color:var(--green);font-weight:600':'color:var(--muted)'}">${r.qcPassed?'QC ✓':'Pending QC'}</span>
              ${r.qcPassed&&r.qcBy?`<span style="font-size:11px;color:var(--muted)">${r.qcBy}</span>`:''}
              <button onclick="event.stopPropagation();window.printRollBarcode(${[rc,f.fabType||'',rGsm,f.color||'',wt,f.supplier||''].map(_gpJsArg).join(',')})" style="padding:3px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:11px;cursor:pointer;font-family:inherit">🖨 Print</button>
              ${_fabCanDelete()&&liveSt==='in_stock'?`<button onclick="event.stopPropagation();window.editFabricRoll('${f.id}','${_gpEsc(rc)}')" title="Edit this roll (owners only)" style="padding:3px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:11px;cursor:pointer;font-family:inherit">Edit</button>
              <button onclick="event.stopPropagation();window.deleteFabricRoll('${f.id}','${_gpEsc(rc)}')" title="Delete just this roll (owners only)" style="padding:3px 8px;border:1px solid var(--accent-urgent);border-radius:6px;background:var(--surface);color:var(--accent-urgent);font-size:11px;cursor:pointer;font-family:inherit">✕ Roll</button>`:''}
            </div>
            <svg class="fab-roll-barcode-view" data-rc="${_gpEsc(rc)}" style="display:block;height:38px;margin-left:0"></svg>
          </div>`;
        }).join('')||'<div style="font-size:13px;color:var(--muted);padding:6px">No rolls recorded.</div>'}
        <div style="display:flex;gap:6px;justify-content:flex-end;padding:8px 4px 0">
          <button onclick="event.stopPropagation();window.editFabricIn('${f.id}')" style="padding:4px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px;cursor:pointer;font-family:inherit">Edit</button>
          <button onclick="event.stopPropagation();window.requestDeleteFabricIn('${f.id}')" title="Delete the whole receipt (all rolls)" style="padding:4px 10px;border:1px solid var(--accent-urgent);border-radius:6px;background:var(--surface);color:var(--accent-urgent);font-size:12px;cursor:pointer;font-family:inherit">Delete entry</button>
        </div>
      </div>
    </div>`;
  }).join('');
  if(totalPages>1){
    const p=_fabInListPage;
    body.innerHTML+=`<div style="display:flex;align-items:center;justify-content:center;gap:8px;padding:14px 0 4px;border-top:1px solid var(--border);margin-top:4px">
      <button onclick="window.fabInListGoPage(${p-1})" ${p===0?'disabled':''}
        style="padding:5px 14px;border:1px solid var(--border);border-radius:7px;background:${p===0?'var(--surface-2)':'var(--surface)'};color:${p===0?'var(--muted)':'var(--text)'};font-size:13px;cursor:${p===0?'default':'pointer'};font-family:inherit">← Prev</button>
      <span style="font-size:13px;color:var(--muted)">Page <strong style="color:var(--text)">${p+1}</strong> of ${totalPages} · ${allFabricIn.length} entries</span>
      <button onclick="window.fabInListGoPage(${p+1})" ${p===totalPages-1?'disabled':''}
        style="padding:5px 14px;border:1px solid var(--border);border-radius:7px;background:${p===totalPages-1?'var(--surface-2)':'var(--surface)'};color:${p===totalPages-1?'var(--muted)':'var(--text)'};font-size:13px;cursor:${p===totalPages-1?'default':'pointer'};font-family:inherit">Next →</button>
    </div>`;
  }
}

window.fabInListGoPage=function(n){
  _fabInListPage=n;
  renderFabricInList();
  const card=document.querySelector('#fab-list-body');
  if(card)card.scrollIntoView({behavior:'smooth',block:'start'});
};

window.toggleFabEntry=function(id){
  const rolls=document.getElementById('fab-rolls-'+id);
  const chev=document.getElementById('fab-chev-'+id);
  if(!rolls)return;
  const isOpen=rolls.style.display!=='none';
  rolls.style.display=isOpen?'none':'block';
  if(chev)chev.textContent=isOpen?'›':'⌄';
  if(!isOpen){
    rolls.querySelectorAll('svg.fab-roll-barcode-view').forEach(svg=>{
      const rc=svg.getAttribute('data-rc')||'';
      if(rc&&!svg.childNodes.length)_renderRollBarcode(svg,rc);
    });
  }
};

// 48×25mm roll label(s) on 2-across stock. The physical row holds two 48mm
// labels with a 2mm gutter → a 98mm-wide row. Multi-select pairs labels two
// per row (left, right, then the next row down); an odd count leaves the last
// right cell blank. A single label keeps the proven 48mm-wide page so the
// per-roll Print button is byte-for-byte unchanged. Accepts an array of
// {rollCode, weight, supplier}.
function _openRollLabelsPrint(labels){
  labels=(labels||[]).filter(l=>l&&l.rollCode);
  if(!labels.length){showToast('Nothing to print.',true);return;}
  const w=window.open('','_blank','width=820,height=540');
  if(!w){showToast('Allow popups to print barcodes.',true);return;}
  // Persisted settings — key namespace bumped to groovy_rl4_* so the larger
  // 100×48mm fabric-roll label defaults take effect (old rl_* values ignored).
  const defW   =parseFloat(localStorage.getItem('groovy_rl4_w')   ||'100');   // 10 cm wide
  const defH   =parseFloat(localStorage.getItem('groovy_rl4_h')   ||'48');    // 4.8 cm tall
  const defCols=parseInt  (localStorage.getItem('groovy_rl4_cols')||'1');     // 1 per row
  const defGap =parseFloat(localStorage.getItem('groovy_rl4_gap') ||'0');
  // Die-cut label printers position each label by their own gap sensor, so the
  // page height should equal the LABEL height (48mm). Default V-gap 0. Raise it
  // only for continuous (non-die-cut) roll stock where CSS must draw the gap.
  const defVgap=parseFloat(localStorage.getItem('groovy_rl4_vgap')||'0');
  const defPad =parseFloat(localStorage.getItem('groovy_rl4_pad') ||'3');
  const defRgap=parseFloat(localStorage.getItem('groovy_rl4_rgap')||'1');
  const defBcH =parseInt  (localStorage.getItem('groovy_rl4_bch') ||'80');
  const defBcW =parseFloat(localStorage.getItem('groovy_rl4_bcw') ||'2.2');
  const pageW  =defCols*defW+(defCols-1)*defGap;
  const defPitch=defH+defVgap;   // page height per label = label + inter-label gap
  const title  =labels.length===1?labels[0].rollCode:`${labels.length} labels`;
  // Embed label data safely as JSON for live rebuild
  const labelsJson=JSON.stringify(labels.map(l=>({
    rollCode:l.rollCode||'',supplier:l.supplier||'',fabType:l.fabType||'',
    gsm:l.gsm||'',color:l.color||'',weight:l.weight||''
  }))).replace(/<\/script>/gi,'<\\/script>');
  w.document.write(`<!doctype html><html><head><title>${title}</title>
    <style>
      *{margin:0;padding:0;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;color:#000}
      .hdr{display:flex;align-items:baseline;justify-content:space-between;gap:4px;border-bottom:1.6px solid #000;padding-bottom:1mm;flex-shrink:0}
      .brand{font-size:15pt;font-weight:800;letter-spacing:.5px;line-height:1}
      .htype{font-size:8pt;font-weight:700;text-transform:uppercase;letter-spacing:1.5px}
      .hsup{font-size:9.5pt;font-weight:700;max-width:46mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}
      .info{display:flex;flex-direction:column;gap:.8mm;flex-shrink:0}
      .irow{display:flex;gap:5mm;align-items:flex-end;width:100%}
      .cell{min-width:0;overflow:hidden}
      .k{font-size:6.5pt;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;line-height:1.1}
      .v{font-size:11pt;font-weight:800;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .v.big{font-size:13pt}
      svg.bc{display:block;width:100%;flex:1;min-height:0}
      .rc{font-size:12pt;font-weight:700;letter-spacing:1.5px;text-align:center;line-height:1;flex-shrink:0}
      .row{display:flex;page-break-after:always;break-after:page}
      .row:last-child{page-break-after:auto;break-after:auto}
      .pc{padding:9px 12px;background:#f5f5f5;border-bottom:1px solid #ddd;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
      .grp{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
      .gt{font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;white-space:nowrap;margin-right:1px}
      .pc label{display:flex;align-items:center;gap:4px;font-size:12px;white-space:nowrap}
      .pc input[type=number]{width:46px;padding:3px 4px;border:1px solid #bbb;border-radius:5px;font-size:12px;font-family:inherit;text-align:center}
      .pc input[type=range]{width:66px;cursor:pointer}
      .sep{width:1px;height:26px;background:#ccc;flex-shrink:0}
      .btn{padding:6px 13px;border:none;border-radius:6px;cursor:pointer;font-size:13px;font-family:inherit;font-weight:600}
      @media print{.pc{display:none}}
    </style>
    <style id="dp">
      @page{size:${pageW}mm ${defPitch}mm;margin:0}
      html,body{width:${pageW}mm}
      .row{width:${pageW}mm;height:${defPitch}mm}
      .label{width:${defW}mm;height:${defH}mm;padding:${defPad}mm ${defPad*1.5}mm;display:flex;flex-direction:column;gap:${defRgap}mm;overflow:hidden}
      .label+.label{margin-left:${defGap}mm}
    </style>
    </head><body>
    <div class="pc">
      <div class="grp">
        <span class="gt">Label</span>
        <label>W <input type="number" id="lw" value="${defW}" min="20" max="200" step="0.5"> mm</label>
        <label>H <input type="number" id="lh" value="${defH}" min="15" max="150" step="0.5"> mm</label>
      </div>
      <div class="sep"></div>
      <div class="grp">
        <span class="gt">Layout</span>
        <label>Cols <input type="number" id="lcols" value="${defCols}" min="1" max="8" step="1"></label>
        <label>Gap <input type="number" id="lgap" value="${defGap}" min="0" max="20" step="0.5"> mm</label>
        <label>V-gap <input type="number" id="lvgap" value="${defVgap}" min="0" max="20" step="0.1"> mm</label>
        <label>Pad <input type="number" id="lpad" value="${defPad}" min="0" max="12" step="0.1"> mm</label>
        <label>Row-gap <input type="number" id="lrgap" value="${defRgap}" min="0" max="8" step="0.1"> mm</label>
      </div>
      <div class="sep"></div>
      <div class="grp">
        <span class="gt">Barcode</span>
        <label>H <b id="hv">${defBcH}</b>px
          <input type="range" id="bc-h" min="20" max="160" value="${defBcH}" step="1" oninput="document.getElementById('hv').textContent=this.value;_rbc()">
        </label>
        <label>Bar <b id="wv">${defBcW.toFixed(1)}</b>
          <input type="range" id="bc-w" min="0.8" max="4" value="${defBcW}" step="0.1" oninput="document.getElementById('wv').textContent=parseFloat(this.value).toFixed(1);_rbc()">
        </label>
      </div>
      <div class="sep"></div>
      <button class="btn" style="background:#333;color:#fff" onclick="_applyAll()">Apply ↺</button>
      <button class="btn" style="background:var(--dark);color:var(--on-dark)" onclick="window.print()">🖨 Print</button>
    </div>
    <div id="labels-out"></div>
    <script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js"><\/script>
    <script>
      var _D=${labelsJson};
      function _rbc(){
        var h=parseInt(document.getElementById('bc-h').value)||26;
        var bw=parseFloat(document.getElementById('bc-w').value)||1;
        document.querySelectorAll('svg.bc').forEach(function(el){
          try{while(el.firstChild)el.removeChild(el.firstChild);
            JsBarcode(el,el.getAttribute('data-val'),{format:'CODE128',displayValue:false,height:h,margin:0,width:bw});
          }catch(e){}
        });
      }
      function _cell(k,v,big){
        var c=document.createElement('div');c.className='cell';
        var kk=document.createElement('div');kk.className='k';kk.textContent=k;
        var vv=document.createElement('div');vv.className='v'+(big?' big':'');vv.textContent=v||'—';
        c.appendChild(kk);c.appendChild(vv);return c;
      }
      function _buildRows(cols){
        var out=document.getElementById('labels-out');
        out.innerHTML='';
        for(var i=0;i<_D.length;i+=cols){
          var row=document.createElement('div');row.className='row';
          _D.slice(i,i+cols).forEach(function(l){
            var d=document.createElement('div');d.className='label';
            // Header: brand + type badge + supplier
            var hdr=document.createElement('div');hdr.className='hdr';
            var brand=document.createElement('span');brand.className='brand';brand.textContent='GROOVY';
            var htype=document.createElement('span');htype.className='htype';htype.textContent='FABRIC ROLL';
            var hsup=document.createElement('span');hsup.className='hsup';hsup.textContent=l.supplier||'';
            hdr.appendChild(brand);hdr.appendChild(htype);hdr.appendChild(hsup);
            // Info: Fabric on its own full-width row (can be long), then
            // GSM / Color / Weight sharing the second row — nothing truncates.
            var info=document.createElement('div');info.className='info';
            var r1=document.createElement('div');r1.className='irow';
            var f=_cell('Fabric',l.fabType||'');f.style.flex='1';
            r1.appendChild(f);
            var r2=document.createElement('div');r2.className='irow';
            var g=_cell('GSM',l.gsm?String(l.gsm):'');g.style.flex='0.7';
            var c=_cell('Color',l.color||'');c.style.flex='1.4';
            var w=_cell('Weight',l.weight||'',true);w.style.flex='1';w.style.textAlign='right';
            r2.appendChild(g);r2.appendChild(c);r2.appendChild(w);
            info.appendChild(r1);info.appendChild(r2);
            // Barcode fills remaining height
            var bc=document.createElementNS('http://www.w3.org/2000/svg','svg');bc.setAttribute('class','bc');bc.setAttribute('data-val',l.rollCode||'');
            // Roll code text under the barcode
            var rc=document.createElement('div');rc.className='rc';rc.textContent=l.rollCode||'';
            d.appendChild(hdr);d.appendChild(info);d.appendChild(bc);d.appendChild(rc);
            row.appendChild(d);
          });
          out.appendChild(row);
        }
      }
      function _applyAll(){
        var lw  =parseFloat(document.getElementById('lw').value)   ||100;
        var lh  =parseFloat(document.getElementById('lh').value)   ||48;
        var cols=Math.max(1,parseInt(document.getElementById('lcols').value)||1);
        var gap =parseFloat(document.getElementById('lgap').value) ||0;
        var vgap=parseFloat(document.getElementById('lvgap').value)||0;
        var pad =parseFloat(document.getElementById('lpad').value) ||3;
        var rgap=parseFloat(document.getElementById('lrgap').value)||1;
        var pw  =cols*lw+(cols-1)*gap;
        var pitch=lh+vgap;
        document.getElementById('dp').textContent=
          '@page{size:'+pw+'mm '+pitch+'mm;margin:0}'+
          'html,body{width:'+pw+'mm}'+
          '.row{width:'+pw+'mm;height:'+pitch+'mm}'+
          '.label{width:'+lw+'mm;height:'+lh+'mm;padding:'+pad+'mm '+(pad*1.5)+'mm;display:flex;flex-direction:column;gap:'+rgap+'mm;overflow:hidden}'+
          '.label+.label{margin-left:'+gap+'mm}';
        document.documentElement.style.width=pw+'mm';
        document.body.style.width=pw+'mm';
        _buildRows(cols);
        _rbc();
        try{
          localStorage.setItem('groovy_rl4_w',lw);
          localStorage.setItem('groovy_rl4_h',lh);
          localStorage.setItem('groovy_rl4_cols',cols);
          localStorage.setItem('groovy_rl4_gap',gap);
          localStorage.setItem('groovy_rl4_vgap',vgap);
          localStorage.setItem('groovy_rl4_pad',pad);
          localStorage.setItem('groovy_rl4_rgap',rgap);
          localStorage.setItem('groovy_rl4_bch',document.getElementById('bc-h').value);
          localStorage.setItem('groovy_rl4_bcw',document.getElementById('bc-w').value);
        }catch(e){}
      }
      window.addEventListener('load',function(){_buildRows(${defCols});_rbc();});
    <\/script>
    </body></html>`);
  w.document.close();
}

window.printRollBarcode=function(rollCode,fabType,gsm,color,weight,supplier){
  _openRollLabelsPrint([{rollCode,weight,supplier,gsm,color,fabType}]);
};

// Print every checked roll in one entry's expanded list as a single job.
window.printSelectedRollBarcodes=function(fabId){
  const cont=document.getElementById('fab-rolls-'+fabId);
  if(!cont)return;
  const checked=[...cont.querySelectorAll('.fab-roll-chk:checked')];
  if(!checked.length){showToast('Select at least one roll to print.',true);return;}
  _openRollLabelsPrint(checked.map(c=>({
    rollCode:c.getAttribute('data-rc'),
    weight:c.getAttribute('data-weight'),
    supplier:c.getAttribute('data-supplier'),
    gsm:c.getAttribute('data-gsm')||'',
    color:c.getAttribute('data-color')||'',
    fabType:c.getAttribute('data-fabtype')||''
  })));
};

window.toggleAllRollChk=function(fabId,master){
  const cont=document.getElementById('fab-rolls-'+fabId);
  if(!cont)return;
  cont.querySelectorAll('.fab-roll-chk').forEach(c=>{c.checked=master.checked;});
  window.updateRollPrintCount(fabId);
};

// Refresh the "Print selected (n)" button label/enabled state + the
// select-all box after any individual checkbox change.
window.updateRollPrintCount=function(fabId){
  const cont=document.getElementById('fab-rolls-'+fabId);
  if(!cont)return;
  const boxes=[...cont.querySelectorAll('.fab-roll-chk')];
  const n=boxes.filter(c=>c.checked).length;
  const btn=document.getElementById('fab-print-sel-'+fabId);
  if(btn){btn.textContent='🖨 Print selected'+(n?` (${n})`:'');btn.disabled=!n;btn.style.opacity=n?'1':'.5';}
  const master=document.getElementById('fab-chk-all-'+fabId);
  if(master)master.checked=n>0&&n===boxes.length;
};

// ── Edit / Delete fabric receipts (reuses gatepass approval globals) ──
function _fabRefreshList(){
  if(typeof currentPage!=='undefined'&&currentPage==='fabric-inventory'&&fabActiveTab==='fabricin'){
    renderFabricInList();
  }
}

window.editFabricIn=function(fabId){
  const f=allFabricIn.find(x=>x.id===fabId);
  if(!f)return showToast('Fabric entry not found.',true);
  if(_gpPendingFor('fabric',fabId))return showToast('An edit/delete is already pending for '+fabId,true);
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  const banner=_gpCanApprove()
    ?`<div style="background:var(--accent-success-soft);color:var(--accent-success);border:1px solid var(--accent-success);padding:8px 12px;border-radius:8px;font-size:13px;margin-bottom:10px">Owner/Manager: changes apply immediately.</div>`
    :`<div style="background:var(--accent-warning-soft);color:var(--accent-warning);border:1px solid var(--accent-warning);padding:8px 12px;border-radius:8px;font-size:13px;margin-bottom:10px">Your changes will be sent to owners/managers for approval.</div>`;
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()">
    <div style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h3>Edit Fabric Entry</h3><div class="sub">${f.id} · ${_gpEsc(f.supplier||'')}</div></div>
      <button onclick="window.hrmCloseModal()" style="background:none;border:none;font-size:25px;cursor:pointer;color:var(--muted);line-height:1">×</button>
    </div>
    ${banner}
    <div class="hrm-grid-2">
      <div class="field"><label>Supplier *</label><input id="fabe-supplier" value="${_gpEsc(f.supplier||'')}"></div>
      <div class="field"><label>Date</label><input id="fabe-date" type="date" value="${_gpEsc(f.date||'')}"></div>
      <div class="field"><label>Fabric Type 🔒</label><input value="${_gpEsc(f.fabType||'')}" readonly style="background:var(--soft);cursor:not-allowed;color:var(--muted)"></div>
      <div class="field"><label>Color 🔒</label><input value="${_gpEsc(f.color||'')}" readonly style="background:var(--soft);cursor:not-allowed;color:var(--muted)"></div>
      <div class="field"><label>GSM 🔒</label><input value="${f.gsm||0}" readonly style="background:var(--soft);cursor:not-allowed;color:var(--muted)"></div>
      <div class="field"><label>Total Weight 🔒</label><input value="${(f.totalWeight||0)} ${_gpEsc(f.unit||'kg')}" readonly style="background:var(--soft);cursor:not-allowed;color:var(--muted)"></div>
    </div>
    <div class="field" style="margin-top:8px"><label>Notes</label><textarea id="fabe-notes" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px">${_gpEsc(f.notes||'')}</textarea></div>
    <div style="background:var(--surface-2);padding:8px 12px;border-radius:8px;margin-top:8px;font-size:13px;color:var(--muted)">🔒 Fabric type, colour, GSM, unit and weight are derived from the rolls and define this fabric's stock bucket — they can't be edited here (it would orphan stock). To fix one of those, delete a roll (or the whole receipt) and re-add it. Only supplier, date and notes are editable.</div>
    ${!_gpCanApprove()?`<div class="field" style="margin-top:12px"><label>Reason for change *</label><textarea id="fabe-reason" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px" placeholder="Required so the approver understands why."></textarea></div>`:''}
    <div style="display:flex;gap:8px;margin-top:16px;justify-content:flex-end">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.submitFabricEdit('${fabId}')">${_gpCanApprove()?'Save Changes':'Send for Approval'}</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

function _collectFabricEditPayload(){
  const v=k=>document.getElementById(k)?.value?.trim()||'';
  // Only the safe metadata fields — type/color/gsm/unit/weight are locked
  // (they key the inventory bucket / are derived from rolls).
  return{
    supplier:v('fabe-supplier'),
    date:v('fabe-date'),
    notes:v('fabe-notes')
  };
}

window.submitFabricEdit=async function(fabId){
  const f=allFabricIn.find(x=>x.id===fabId);
  if(!f)return showToast('Fabric entry not found.',true);
  const proposed=_collectFabricEditPayload();
  if(!proposed.supplier)return showToast('Supplier is required.',true);
  try{
    if(_gpCanApprove()){
      await updateDoc(doc(db,'fabricin',fabId),{...proposed,updatedAt:Date.now(),updatedBy:session.name});
      Object.assign(f,proposed);
      await logActivity('Fabric In edited',`${fabId} by ${session.name}`);
      showToast(fabId+' updated ✓');
    }else{
      const reason=(document.getElementById('fabe-reason')?.value||'').trim();
      if(!reason)return showToast('Reason for change is required.',true);
      const currentData={supplier:f.supplier,date:f.date,notes:f.notes};
      await _gpSubmitEditRequest({type:'fabric',targetId:fabId,action:'edit',proposedData:proposed,currentData,reason});
      showToast('Edit request sent for approval ✓');
    }
    window.hrmCloseModal();
    _fabRefreshList();
  }catch(e){showToast('Save failed: '+e.message,true);}
};

// Deleting/editing/correcting a fabric receipt is owners-only, PLUS Mustafa
// by name (Sept 2026 — explicit grant, not a role-wide one: Arfat is also
// 'manager' but does NOT get this). Every other manager/worker still goes
// through the approval-request flow. Mirror in firestore.rules: fabricin
// and fabric_inventory delete.
function _fabCanDelete(){return !!(session&&(session.role==='owner'||session.u==='mustafa'));}
// Who can label fabric-issue registry entries — owners plus Uzaib (field staff).
function _fabCanLabel(){return !!(session&&(session.role==='owner'||session.u==='uzaib'));}

// Shared receipt deletion used by BOTH the owner immediate path and the
// approval-execution path. Removes the receipt's rolls from inventory AND
// deletes the receipt doc in ONE transaction (no more orphaned stock), and
// REFUSES — naming every roll — if any of its rolls has left stock (issued /
// reserved / returned) or has already been drawn from by production (a partly
// used roll): that stock has been used, so its receipt cannot quietly vanish.
// Return the rolls to stock first. Two layers: this check on what the page holds
// (a friendly message before anything is attempted), and the same refusal INSIDE
// the engine's transaction on the live data (refusePartlyUsed), which is what
// holds when another device used a roll since this page loaded. No override
// exists for a receipt (unlike a gate pass): there is nothing to "restore".
// Throws on problems so callers can surface the message.
window._fabDeleteReceipt=async function(fabId){
  const f=allFabricIn.find(x=>x.id===fabId);
  if(!f)throw new Error('Fabric entry '+fabId+' not found.');
  const codes=(f.rolls||[]).map(r=>r.rollCode||r.rollNumber).filter(Boolean);
  const used=[];
  for(const rc of codes){
    const inv=_fabFindRoll(rc);
    if(!inv)continue;                                      // already absent from inventory: nothing of it left to protect
    const st=inv.roll.status||'in_stock';
    if(st!=='in_stock')used.push(`${rc} (${st.replace('_',' ')})`);
    else if(inv.roll.partiallyConsumed||(Array.isArray(inv.roll.consumptionLog)&&inv.roll.consumptionLog.length))used.push(`${rc} (partly used)`);
  }
  if(used.length)throw new Error(`Cannot delete ${fabId} — ${used.join(', ')} ${used.length>1?'are':'is'} no longer untouched stock. Return ${used.length>1?'them':'it'} to stock first. Nothing was deleted.`);
  await _fabInvUpsert({fabType:f.fabType,gsm:f.gsm,color:f.color,unit:f.unit||'kg',deleteRollCodes:codes,refusePartlyUsed:true,note:`Receipt ${fabId} deleted`,sourceCol:'fabricin',sourceId:fabId,extraDeletes:[doc(db,'fabricin',fabId)]});
  allFabricIn=allFabricIn.filter(x=>x.id!==fabId);
};

window.requestDeleteFabricIn=async function(fabId){
  const f=allFabricIn.find(x=>x.id===fabId);
  if(!f)return showToast('Fabric entry not found.',true);
  if(_gpPendingFor('fabric',fabId))return showToast('A request is already pending for '+fabId,true);
  if(_fabCanDelete()){
    if(!confirm(`Delete ${fabId} and all its rolls from stock? This cannot be undone.`))return;
    if(!_fabBusyStart('Deleting receipt…'))return;
    try{
      await window._fabDeleteReceipt(fabId);
      await logActivity('Fabric In deleted',`${fabId} deleted by ${session.name}`);
      showToast(`${fabId} deleted`);
      _fabRefreshList();
    }catch(e){showToast(e.message||('Error: '+e),true);}
    finally{_fabBusyEnd();}
    return;
  }
  const reason=prompt(`Request to delete ${fabId}. Reason:`,'');
  if(!reason||!reason.trim())return;
  try{
    await _gpSubmitEditRequest({type:'fabric',targetId:fabId,action:'delete',currentData:f,reason:reason.trim()});
    showToast('Delete request sent for approval');
    _fabRefreshList();
  }catch(e){showToast('Request failed: '+e.message,true);}
};

// Re-render whichever fabric view is on screen after a per-roll change, so the
// roll actions work identically from the Fabric In list and the Stock drill.
function _fabAfterRollChange(fabId){
  if(fabActiveTab==='stock'&&_fabInvDrillKey){
    window.fabInvDrill(_fabInvDrillKey);            // re-render drill + barcodes
  }else{
    renderFabricInList();
    if(fabId)window.toggleFabEntry(fabId);          // keep the entry expanded
  }
}

// Delete a SINGLE roll (owners only) — for a roll entered by mistake, without
// nuking the whole entry. Only in-stock rolls qualify (issued/reserved ones are
// in use → use Returns first). A receipt roll is spliced from its receipt AND
// inventory atomically (and the receipt is removed if it was the last roll); a
// remnant / inventory-only roll is removed from inventory only. Works from both
// the Fabric In list and the Stock drill.
window.deleteFabricRoll=async function(fabId,rollCode){
  if(!_fabCanDelete())return showToast('Only owners and Mustafa can delete rolls.',true);
  const inv=_fabFindRoll(rollCode);
  if(!inv)return showToast('Roll '+rollCode+' not found.',true);
  const invStatus=inv.roll.status||'in_stock';
  if(invStatus!=='in_stock')
    return showToast(`${rollCode} is ${invStatus.replace('_',' ')} — can't delete a roll that's in use. Use Returns first.`,true);
  const f=allFabricIn.find(x=>x.id===fabId);
  const idx=f?(f.rolls||[]).findIndex(r=>(r.rollCode||r.rollNumber)===rollCode):-1;
  if(f&&idx<0&&_gpPendingFor('fabric',fabId))return showToast('A delete/edit is already pending for '+fabId,true);
  if(!confirm(`Delete roll ${rollCode}? This removes just this one roll and cannot be undone.`))return;
  if(!_fabBusyStart('Deleting roll…'))return;
  try{
    if(f&&idx>=0){
      const lastOne=f.rolls.length===1;
      const newRolls=f.rolls.filter((_,i)=>i!==idx);
      const newTotal=parseFloat(newRolls.reduce((s,r)=>s+(Number(r.weight)||0),0).toFixed(2));
      const fabRef=doc(db,'fabricin',fabId);
      const extra=lastOne
        ?{extraDeletes:[fabRef]}
        :{extraWrites:[{ref:fabRef,data:{rolls:newRolls,rollsCount:newRolls.length,totalWeight:newTotal,updatedAt:Date.now(),updatedBy:session.name},merge:true}]};
      await _fabInvUpsert({fabType:f.fabType,gsm:f.gsm,color:f.color,unit:f.unit||inv.roll.unit||'kg',deleteRollCodes:[rollCode],note:`Roll ${rollCode} deleted from ${fabId}`,sourceCol:'fabricin',sourceId:fabId,...extra});
      if(lastOne)allFabricIn=allFabricIn.filter(x=>x.id!==fabId);
      else{f.rolls=newRolls;f.rollsCount=newRolls.length;f.totalWeight=newTotal;}
      await logActivity('Fabric roll deleted',`${rollCode} removed from ${fabId} by ${session.name}${lastOne?' (entry emptied & removed)':''}`);
      showToast(lastOne?`${rollCode} deleted · ${fabId} had no rolls left and was removed`:`${rollCode} deleted ✓`);
      _fabAfterRollChange(lastOne?null:fabId);
    }else{
      // Remnant / inventory-only roll — no receipt to touch.
      const st=inv.stock;
      await _fabInvUpsert({fabType:st.fabType,gsm:st.gsm,color:st.color,unit:st.unit||inv.roll.unit||'kg',deleteRollCodes:[rollCode],note:`Roll ${rollCode} deleted`,sourceCol:'fabric_inventory',sourceId:st._id});
      await logActivity('Fabric roll deleted',`${rollCode} removed by ${session.name}`);
      showToast(`${rollCode} deleted ✓`);
      _fabAfterRollChange(null);
    }
  }catch(e){showToast('Delete failed: '+e.message,true);}
  finally{_fabBusyEnd();}
};

// Edit a SINGLE in-stock roll's weight / GSM / QC (owners only). Updates the
// receipt roll (if any) AND the inventory roll in one transaction.
window.editFabricRoll=function(fabId,rollCode){
  if(!_fabCanDelete())return showToast('Only owners and Mustafa can edit rolls.',true);
  const inv=_fabFindRoll(rollCode);
  if(!inv)return showToast('Roll '+rollCode+' not found.',true);
  if((inv.roll.status||'in_stock')!=='in_stock')return showToast(`${rollCode} is in use — only in-stock rolls can be edited.`,true);
  const r=inv.roll,unit=r.unit||inv.stock.unit||'kg';
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()">
    <div style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h3>Edit roll</h3><div class="sub">${_gpEsc(rollCode)}</div></div>
      <button onclick="window.hrmCloseModal()" style="background:none;border:none;font-size:25px;cursor:pointer;color:var(--muted);line-height:1">×</button>
    </div>
    <div class="hrm-grid-2">
      <div class="field"><label>Weight (${_gpEsc(unit)})</label><input id="fer-weight" type="number" min="0" step="0.01" value="${r.weight||0}"></div>
      <div class="field"><label>GSM</label><input id="fer-gsm" type="number" min="0" step="1" value="${r.gsm||inv.stock.gsm||0}"></div>
    </div>
    <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:14px;cursor:pointer"><input type="checkbox" id="fer-qc" ${r.qcPassed?'checked':''}> QC passed</label>
    <div style="display:flex;gap:8px;margin-top:16px;justify-content:flex-end">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.saveFabricRoll('${_gpEsc(fabId)}','${_gpEsc(rollCode)}')">Save</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window.saveFabricRoll=async function(fabId,rollCode){
  if(!_fabCanDelete())return showToast('Only owners and Mustafa can edit rolls.',true);
  const weight=parseFloat(document.getElementById('fer-weight')?.value);
  const gsm=parseInt(document.getElementById('fer-gsm')?.value);
  const qc=document.getElementById('fer-qc')?.checked||false;
  if(isNaN(weight)||weight<=0)return showToast('Enter a valid weight.',true);
  if(isNaN(gsm)||gsm<=0)return showToast('Enter a valid GSM.',true);
  const inv=_fabFindRoll(rollCode);
  if(!inv)return showToast('Roll not found.',true);
  if((inv.roll.status||'in_stock')!=='in_stock')return showToast(`${rollCode} is in use — can't edit.`,true);
  const st=inv.stock,f=allFabricIn.find(x=>x.id===fabId);
  if(!_fabBusyStart('Saving roll…'))return;
  try{
    let pending=null;
    // What came in stays what was received: only a typed correction of an untouched roll changes it, never a tick after a count or a cut.
    const r0=inv.roll,fix=Math.abs(weight-(Number(r0.weight)||0))>=0.005&&!r0.count&&!r0.partiallyConsumed&&!r0.remnant&&!(r0.consumptionLog||[]).length&&!(r0.drawsRestored||[]).length;
    if(f){
      const idx=(f.rolls||[]).findIndex(r=>(r.rollCode||r.rollNumber)===rollCode);
      if(idx>=0){
        const newRolls=f.rolls.map((r,i)=>i===idx?{...r,...(fix?{weight}:{}),gsm,qcPassed:qc,qcBy:qc?session.name:'',qcAt:qc?Date.now():null}:r);
        const newTotal=fix||f.totalWeight==null?parseFloat(newRolls.reduce((a,r)=>a+(Number(r.weight)||0),0).toFixed(2)):f.totalWeight;
        pending={newRolls,newTotal};
      }
    }
    // Edit the authoritative inventory + a movement in one transaction. The
    // receipt (fabricin) roll list is SECONDARY — update it separately and
    // best-effort so a rules gap on fabricin-update can't block the roll edit.
    await _fabInvUpsert({fabType:st.fabType,gsm:st.gsm,color:st.color,unit:st.unit||inv.roll.unit||'kg',editRolls:[{rollCode,weight,gsm,qcPassed:qc}],note:`Roll ${rollCode} edited`,sourceCol:'fabricin',sourceId:fabId});
    if(f&&pending){
      try{ await updateDoc(doc(db,'fabricin',fabId),{rolls:pending.newRolls,totalWeight:pending.newTotal,updatedAt:Date.now(),updatedBy:session.name}); }
      catch(e){ console.warn('[fabric] receipt roll-list update skipped:',e.message); }
      f.rolls=pending.newRolls;f.totalWeight=pending.newTotal;
    }
    await logActivity('Fabric roll edited',`${rollCode} by ${session.name}`).catch(()=>{});
    showToast(`${rollCode} updated ✓`);
    window.hrmCloseModal();
    _fabAfterRollChange(f?fabId:null);
  }catch(e){showToast('Save failed: '+e.message,true);}
  finally{_fabBusyEnd();}
};

// ── Correct a whole fabric entry's color / type / GSM (owner) ──
// Regenerates roll codes for the new combo and MOVES the in-stock rolls to the
// correct inventory aggregate. Barcodes change → reprint. Reserved/issued rolls
// (codes referenced elsewhere) are left in place.
window.fabCorrectFabric=function(key){
  if(!_fabCanDelete())return showToast('Only owners and Mustafa can correct a fabric entry.',true);
  const s=allFabricInventory.find(x=>x._id===key);
  if(!s)return showToast('Fabric not found.',true);
  const inStock=(s.rolls||[]).filter(r=>(r.status||'in_stock')==='in_stock').length;
  const stuck=(s.rolls||[]).length-inStock;
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()">
    <div style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h3>Correct fabric entry</h3><div class="sub">${_gpEsc(s.fabType||'')} · ${s.gsm||0}gsm · ${_gpEsc(s.color||'')}</div></div>
      <button onclick="window.hrmCloseModal()" style="background:none;border:none;font-size:25px;cursor:pointer;color:var(--muted);line-height:1">×</button>
    </div>
    <div style="background:var(--accent-warning-soft);border:1px solid var(--accent-warning);border-radius:8px;padding:9px 11px;font-size:13px;color:var(--accent-warning);margin:10px 0;line-height:1.5">Fixes a wrong entry (e.g. Cream → Bottle Green). The ${inStock} in-stock roll(s) get <strong>new barcodes</strong> and move to the corrected fabric — <strong>reprint them after</strong>.${stuck?` ${stuck} reserved/issued roll(s) stay as-is (their codes are used elsewhere).`:''}</div>
    <div class="hrm-grid-2">
      <div class="field"><label>Fabric type</label><input id="fc-type" value="${_gpEsc(s.fabType||'')}" oninput="window._fabCorrectPrev()"></div>
      <div class="field"><label>GSM</label><input id="fc-gsm" type="number" min="0" value="${s.gsm||0}" oninput="window._fabCorrectPrev()"></div>
    </div>
    <div class="field"><label>Color</label><input id="fc-color" value="${_gpEsc(s.color||'')}" placeholder="e.g. Bottle Green" oninput="window._fabCorrectPrev()"></div>
    <div style="font-size:13px;color:var(--muted);margin:6px 0 2px">New code preview: <strong id="fc-prev" style="color:var(--text)">—</strong></div>
    <div style="display:flex;gap:8px;margin-top:16px;justify-content:flex-end">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window._fabDoCorrect('${_gpEsc(key)}')">Apply correction</button>
    </div>
  </div>`;
  document.body.appendChild(back);
  window._fabCorrectPrev();
};
window._fabCorrectPrev=function(){
  const t=(document.getElementById('fc-type')?.value||'').trim();
  const g=parseInt(document.getElementById('fc-gsm')?.value)||0;
  const c=(document.getElementById('fc-color')?.value||'').trim();
  const el=document.getElementById('fc-prev');if(!el)return;
  el.textContent=(t&&g&&c)?`${_fabBaseCode(t,g,c)}-XX-R01 …`:'—';
};
window._fabDoCorrect=async function(oldKey){
  if(!_fabCanDelete())return showToast('Only owners and Mustafa can correct a fabric entry.',true);
  const s=allFabricInventory.find(x=>x._id===oldKey);
  if(!s)return showToast('Fabric not found.',true);
  const newType=(document.getElementById('fc-type')?.value||'').trim();
  const newColor=(document.getElementById('fc-color')?.value||'').trim();
  const newGsm=parseInt(document.getElementById('fc-gsm')?.value)||0;
  if(!newType||!newColor||!newGsm)return showToast('Type, GSM and color are all required.',true);
  const newKey=_fabInvKey(newType,newGsm,newColor);
  if(newKey===oldKey)return showToast('Nothing changed — new details match the current ones.',true);
  const movable=(s.rolls||[]).filter(r=>(r.status||'in_stock')==='in_stock');
  const stuck=(s.rolls||[]).length-movable.length;
  if(!movable.length)return showToast('No in-stock rolls to correct.',true);
  if(!confirm(`Move ${movable.length} roll(s) to ${newType} ${newGsm}gsm ${newColor}?\nTheir barcodes change and must be reprinted.${stuck?`\n${stuck} reserved/issued roll(s) will be left as-is.`:''}`))return;
  if(!_fabBusyStart('Correcting…'))return;
  try{
    const unit=s.unit||'kg';
    const base=_fabBaseCode(newType,newGsm,newColor);
    const lot=await _allocFabLot(base);
    const newRolls=movable.map((r,i)=>({rollCode:`${base}-${lot}-R${String(i+1).padStart(2,'0')}`,weight:r.weight,gsm:newGsm,unit,sourceFabId:r.sourceFabId,addedAt:r.addedAt||0,count:r.count}));   // the same roll: the day it came in and its count stay
    const codeMap={};movable.forEach((r,i)=>{codeMap[r.rollCode]=newRolls[i].rollCode;});
    // 1) add corrected rolls to the NEW combo, 2) remove old codes from OLD combo.
    await _fabInvUpsert({fabType:newType,gsm:newGsm,color:newColor,unit,oneUnit:!!s.unit,addRolls:newRolls,note:`Corrected from ${s.fabType} ${s.gsm}gsm ${s.color}`,sourceCol:'fabric_inventory',sourceId:newKey});
    try{
      await _fabInvUpsert({fabType:s.fabType,gsm:s.gsm,color:s.color,unit,deleteRollCodes:movable.map(r=>r.rollCode),note:`Corrected to ${newColor}`,sourceCol:'fabric_inventory',sourceId:oldKey});
    }catch(e){ showToast('Corrected rolls added, but couldn’t remove the old ones — delete the old entry manually.',true); }
    // 3) best-effort: fix the fabricin receipt(s) so their roll list matches.
    const fabIds=[...new Set(movable.map(r=>r.sourceFabId).filter(Boolean))];
    for(const fid of fabIds){
      const f=allFabricIn.find(x=>x.id===fid);if(!f)continue;
      const nr=(f.rolls||[]).map(r=>{const oc=r.rollCode||r.rollNumber;return codeMap[oc]?{...r,rollCode:codeMap[oc],color:newColor,gsm:newGsm}:r;});
      const allMoved=(f.rolls||[]).every(r=>codeMap[r.rollCode||r.rollNumber]);
      const upd={rolls:nr,updatedAt:Date.now(),updatedBy:session.name};
      if(allMoved){upd.fabType=newType;upd.gsm=newGsm;upd.color=newColor;upd.fabCode=`${base}-${lot}`;}
      try{await updateDoc(doc(db,'fabricin',fid),upd);Object.assign(f,upd);}catch(e){console.warn('[fabric] receipt correct skipped',fid,e.message);}
    }
    await logActivity('Fabric corrected',`${s.fabType} ${s.gsm}gsm ${s.color} → ${newType} ${newGsm}gsm ${newColor} · ${movable.length} rolls by ${session.name}`).catch(()=>{});
    window.hrmCloseModal();
    showToast(`Corrected ✓ · reprint ${movable.length} barcode(s)`);
    _fabBusyEnd();
    if(typeof loadData==='function')await loadData();
    window.fabInvDrill(newKey);   // jump to the corrected entry to reprint
  }catch(e){showToast('Correction failed: '+e.message,true);}
  finally{_fabBusyEnd();}
};

// ════════════════════════════════════════════════════════════════════════
//  Issue (Phase 3) — scanner-first roll issuing to a vendor, PO required.
//  All rolls in one issue must belong to a single fabric stock.
// ════════════════════════════════════════════════════════════════════════
const FAB_DESTINATIONS=['FebKnit','Al-Hamd','Al-Nisa','Aqib Sublimation','JR Traders','Rahim Gul Enterprise','Khursheed Enterprise'];
let _fabIssueRolls=[],_fabIssueKey=null,_fabIssuePreselectKey='';
// Production planning rows for the Issue form: size → pcs/bundle × bundles.
let _fabIssueSizes=[{size:'',bundles:''}];

// Roll codes are stored uppercase (e.g. GRYJRS200-01-R01). Handheld scanners
// can emit a different case (Caps-Lock state / config) or stray whitespace, so
// every scan/lookup compares on this normalized form instead of a brittle
// exact, case-sensitive match.
function _normRoll(s){return String(s||'').trim().toUpperCase().replace(/\s+/g,'');}

// Drop the cursor into a scan box right after its tab renders, so a keyboard-
// wedge scanner (the usual handheld) types straight into it with no click —
// the point-and-scan behaviour every other ERP/courier app gives. The rAF +
// timeout lets the freshly-set innerHTML mount before we focus.
function _fabFocusScan(id){
  requestAnimationFrame(()=>setTimeout(()=>{
    const el=document.getElementById(id);
    if(el){el.focus();try{el.select();}catch(_){}}
  },60));
}

function _fabFindRoll(rollCode){
  const t=_normRoll(rollCode);
  for(const s of allFabricInventory){const r=(s.rolls||[]).find(x=>_normRoll(x.rollCode)===t);if(r)return{stock:s,roll:r};}
  return null;
}

// ── Fabric Issue Registry ──
// Every fabric issue against a PO, with the cut (size breakdown / planned qty),
// bundles, fabric and weight. Source = gate passes with gpType 'fabric'.
let _fabRegPage=0,_fabRegQ='',_fabRegPer=12,_fabRegIncompleteOnly=false,_fabRegLabelFilter='';
// Cut-date filter — same shape as Monitor's `_monitorFilter`: a preset plus a
// custom from/to. Defaults to 'all' because this is a historical record, not a
// feed; defaulting to Today would leave an empty page on most mornings and
// read as broken. Filtering compares the SAME `g.date` string the card prints,
// so the filter can never disagree with what is on screen.
let _fabRegDate={preset:'all',from:'',to:''};
// Owner label palette — soft chip bg/fg + a solid dot for the picker.
const FAB_LABEL_COLORS=[
  {name:'Red',bg:'#fee2e2',fg:'#991b1b',dot:'#dc2626'},
  {name:'Amber',bg:'#fef3c7',fg:'#92400e',dot:'#d97706'},
  {name:'Green',bg:'#dcfce7',fg:'#166534',dot:'#16a34a'},
  {name:'Blue',bg:'#dbeafe',fg:'#1e40af',dot:'#2563eb'},
  {name:'Purple',bg:'#ede9fe',fg:'#5b21b6',dot:'#7c3aed'},
  {name:'Grey',bg:'#f3f4f6',fg:'#374151',dot:'#6b7280'}
];
// Pre-decided labels — always available for one-tap apply (ci = palette index).
const FAB_PRESET_LABELS=[
  {text:'HISAB DONE',ci:2},{text:'PRINTING',ci:4},{text:'URGENT',ci:0},
  {text:'ON HOLD',ci:1},{text:'REPRINT',ci:1},{text:'SHORT FABRIC',ci:0},{text:'READY',ci:2}
];
// The reusable label library = presets + every label already applied anywhere,
// deduped by text. So a custom label becomes reusable the moment it's applied.
function _fabAllUsedLabels(){
  const seen=new Map();
  FAB_PRESET_LABELS.forEach(p=>{const c=FAB_LABEL_COLORS[p.ci]||FAB_LABEL_COLORS[5];const k=p.text.toUpperCase();if(!seen.has(k))seen.set(k,{text:p.text,bg:c.bg,fg:c.fg});});
  (typeof allPasses!=='undefined'&&allPasses||[]).forEach(g=>{if(g.gpType==='fabric')(g.regLabels||[]).forEach(l=>{const k=String(l.text||'').toUpperCase();if(k&&!seen.has(k))seen.set(k,{text:l.text,bg:l.bg||'#f3f4f6',fg:l.fg||'#374151'});});});
  return [...seen.values()];
}
let _fabTagWork={id:null,incomplete:false,labels:[],colorIdx:null,_pendingText:''};
// ── Cut-date helpers ──────────────────────────────────────────────────────
// Local YYYY-MM-DD. Not toISOString(), which is UTC — in PKT (UTC+5) that
// names the previous day for anything before 5am.
function _fabRegDayStr(d){const p=n=>String(n).padStart(2,'0');return`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;}
// Today as the PKT day — what every date this file WRITES defaults to. Gate Pass Stage 5: the PKT
// day itself (js/gp-load.js), not the device's local day, so a phone set to another zone cannot write
// the wrong day onto a fabric issue (which is a gate pass). Fallback = the old local day.
function _fabToday(){return typeof gplTodayPkt==='function'?gplTodayPkt():_fabRegDayStr(new Date());}
// Units. Metres were saved as 'm' (receipts, stock buckets) and 'meters' (gate
// passes, and any issue taken from an 'm' bucket) — and 'meter/metre/metres'
// can turn up by hand. This is the ONE reader: every spelling of metres → 'm',
// blank → 'kg', anything else kept (trimmed, lower-case). It is for READING —
// comparing, grouping and totalling. Nothing stored is ever rewritten to match.
function _fabUnitNorm(u){
  const v=String(u==null?'':u).trim().toLowerCase();
  if(!v||v==='kg'||v==='kgs')return'kg';
  if(v==='m'||v==='meter'||v==='meters'||v==='metre'||v==='metres')return'm';
  return v;
}
// The day an issue belongs to. `g.date` is what the card shows, so it wins;
// a record written without one falls back to its creation timestamp.
function _fabRegDayOf(g){
  const d=String(g.date||'');
  if(/^\d{4}-\d{2}-\d{2}$/.test(d))return d;
  return g.ts?_fabRegDayStr(new Date(g.ts)):'';
}
// Inclusive [from,to] as YYYY-MM-DD, '' meaning unbounded. Plain string
// compare is correct on this format, so there is no Date maths per row.
function _fabRegDateBounds(){
  const f=_fabRegDate,today=new Date();
  if(f.preset==='today'){const t=_fabRegDayStr(today);return[t,t];}
  if(f.preset==='yesterday'){const d=new Date();d.setDate(d.getDate()-1);const t=_fabRegDayStr(d);return[t,t];}
  if(f.preset==='week'){const d=new Date();d.setDate(d.getDate()-6);return[_fabRegDayStr(d),_fabRegDayStr(today)];}
  if(f.preset==='month'){const d=new Date();d.setDate(1);return[_fabRegDayStr(d),_fabRegDayStr(today)];}
  if(f.preset==='custom')return[f.from||'',f.to||''];
  return['',''];                                                    // 'all'
}
function _fabRegDayLabel(day){
  if(!day)return 'No date';
  const d=new Date(day+'T00:00:00');
  if(isNaN(d.getTime()))return day;
  return d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
}
const _FAB_REG_PRESETS=[['all','All'],['today','Today'],['yesterday','Yesterday'],['week','Last 7 days'],['month','This month'],['custom','Custom \u25BE']];
function _fabRegRangeLabel(){
  const f=_fabRegDate;
  if(f.preset!=='custom'){const p=_FAB_REG_PRESETS.find(x=>x[0]===f.preset);return f.preset==='all'?'All dates':(p?p[1]:'All dates');}
  const[a,b]=_fabRegDateBounds();
  if(!a&&!b)return 'All dates';
  if(a&&b)return a===b?_fabRegDayLabel(a):`${_fabRegDayLabel(a)} \u2192 ${_fabRegDayLabel(b)}`;
  return a?`From ${_fabRegDayLabel(a)}`:`Up to ${_fabRegDayLabel(b)}`;
}
// Per-day roll-up of a filtered set, for the day headers in the list.
// Weight is split by unit — most issues are kg, but the field can be meters
// and adding the two together would be a made-up number.
function _fabRegDayTotals(issues){
  const m=new Map();
  issues.forEach(g=>{
    const k=_fabRegDayOf(g),t=m.get(k)||{n:0,pcs:0,bundles:0,kg:0,m:0};
    t.n++;t.pcs+=g.plannedQty||0;t.bundles+=g.totalBundles||0;
    if(_fabUnitNorm(g.fabricUnit)==='kg')t.kg+=g.fabricQty||0;else t.m+=g.fabricQty||0;
    m.set(k,t);
  });
  return m;
}
// Fabric out for a set of issues, SPLIT by unit: kg and metres are different
// quantities and adding them gives a number that means nothing.
function _fabRegUnitTotals(issues){
  const t={kg:0,m:0};
  issues.forEach(g=>{if(_fabUnitNorm(g.fabricUnit)==='kg')t.kg+=g.fabricQty||0;else t.m+=g.fabricQty||0;});
  return t;
}
function _fabIssueRecords(){
  return (typeof allPasses!=='undefined'&&allPasses||[])
    .filter(g=>g.gpType==='fabric'&&!g.voided&&((Array.isArray(g.fabrics)&&g.fabrics.length>0)||!g.gpReason))   // same rule as js/ph-mod-cutting.js: not a removed (void) pass (Stage 3), and not fabric sent out from the Gate Pass page (for process, sale, back to vendor): that was never cut, and an issue has no reason
    .sort((a,b)=>(b.ts||0)-(a.ts||0));
}

// ── Cutting masters ──────────────────────────────────────────────────────
// The list is DERIVED, never stored: the two long-standing masters, plus
// every name already recorded on a fabric issue, plus any name added in this
// session. Adding a master is therefore just picking "+ Add cutting master…"
// and issuing fabric under that name — nothing is written to make the list,
// so it needs no rules change and works for everyone who issues fabric
// (settings/* is owner-write, and Mustafa and Uzaib issue fabric). A name
// added and never used for an issue does not survive a reload, which is fine:
// it has not cut anything yet. Names match case-insensitively, so "alam"
// selects Alam rather than minting a twin.
const _FAB_CUT_MASTERS_DEFAULT=['Hassan','Alam'];
const _FAB_CUT_MASTER_NEW='__new';
let _fabCutMasterAdded=[];
function _fabCutMasterNorm(v){return String(v==null?'':v).replace(/\s+/g,' ').trim().slice(0,40);}
function _fabCutMasters(current){
  const out=[],seen=new Set();
  const add=n=>{n=_fabCutMasterNorm(n);const k=n.toLowerCase();if(!n||k===_FAB_CUT_MASTER_NEW||seen.has(k))return;seen.add(k);out.push(n);};
  _FAB_CUT_MASTERS_DEFAULT.forEach(add);
  const rest=[];const restSeen=new Set(seen);
  _fabIssueRecords().map(g=>g.cutMaster).concat(_fabCutMasterAdded,[current]).forEach(n=>{
    n=_fabCutMasterNorm(n);const k=n.toLowerCase();
    if(!n||k===_FAB_CUT_MASTER_NEW||restSeen.has(k))return;restSeen.add(k);rest.push(n);
  });
  rest.sort((a,b)=>a.localeCompare(b)).forEach(add);
  return out;
}
// The <option>s for a cutting-master <select>. `selected` is always offered,
// even when it is on no record, so editing an issue can never silently blank
// the name it was saved with.
function _fabCutMasterOptions(selected){
  const sel=_fabCutMasterNorm(selected).toLowerCase();
  return `<option value="">Select cutting master…</option>`
    +_fabCutMasters(selected).map(n=>`<option value="${_gpEsc(n)}"${n.toLowerCase()===sel?' selected':''}>${_gpEsc(n)}</option>`).join('')
    +`<option value="${_FAB_CUT_MASTER_NEW}">+ Add cutting master…</option>`;
}
function _fabCutMasterValue(id){
  const v=_fabCutMasterNorm(document.getElementById(id)?.value);
  return v===_FAB_CUT_MASTER_NEW?'':v;
}
window.fabCutMasterChange=function(sel){
  if(!sel)return;
  if(sel.value!==_FAB_CUT_MASTER_NEW){sel.dataset.prev=sel.value;return;}
  const typed=_fabCutMasterNorm(typeof prompt==='function'?prompt('Cutting master\'s name'):'');
  if(!typed){sel.value=sel.dataset.prev||'';return;}
  const existing=_fabCutMasters().find(n=>n.toLowerCase()===typed.toLowerCase());
  const name=existing||typed;
  if(!existing)_fabCutMasterAdded.push(name);
  sel.innerHTML=_fabCutMasterOptions(name);
  sel.value=name;sel.dataset.prev=name;
  showToast(existing?`${name} is already on the list — selected`:`${name} added — saved to the list with this issue`);
};
function _fabRegFiltered(){
  const f=_fabRegQ.toLowerCase();
  const[dFrom,dTo]=_fabRegDateBounds();
  return _fabIssueRecords().filter(g=>{
    if(dFrom||dTo){
      // An entry with no day at all cannot be proved to sit in the range,
      // so a bounded range excludes it rather than guessing.
      const day=_fabRegDayOf(g);
      if(!day||(dFrom&&day<dFrom)||(dTo&&day>dTo))return false;
    }
    if(_fabRegIncompleteOnly&&!g.regIncomplete)return false;
    if(_fabRegLabelFilter){const lf=_fabRegLabelFilter.toUpperCase();if(!(g.regLabels||[]).some(l=>String(l.text||'').toUpperCase()===lf))return false;}
    if(!f)return true;
    const labelText=(g.regLabels||[]).map(l=>l.text).join(' ');
    return [g.poId,g.articleName,g.articleCode,g.fabricType,g.fabricColor,g.id,g.cutMaster,labelText].some(v=>String(v||'').toLowerCase().includes(f));
  }).sort((a,b)=>{
    // Day first, newest day first, then newest within the day. _fabIssueRecords
    // sorts on `ts` alone, which is the CREATION time — an entry whose date was
    // corrected in Edit then sits away from its own day and the list grows a
    // second header for a day it already showed. Grouping by day is only
    // coherent if the order is by day. Undated entries ('') sort last.
    const da=_fabRegDayOf(a),db=_fabRegDayOf(b);
    if(da!==db)return da<db?1:-1;
    return (b.ts||0)-(a.ts||0);
  });
}
function _fabSizeLabel(s){
  const bl=Array.isArray(s.bundles)?s.bundles.join('-'):null;
  return bl!=null
    ? `${_gpEsc(s.size||'?')}: ${s.qty} [${bl}]`               // new per-bundle format
    : `${_gpEsc(s.size||'?')}: ${s.qty} (${s.perBundle||0}×${s.bundles||0})`; // legacy
}
function _fabRegRows(issues,dayTotals){
  let lastDay=null;
  return issues.map(g=>{
    // Day header whenever the date changes. Totals are the WHOLE filtered
    // day's, not this page's slice of it — "what got cut on the 14th" is a
    // property of the day, not of where the pagination happened to cut.
    let dayHead='';
    if(dayTotals){
      const day=_fabRegDayOf(g);
      if(day!==lastDay){
        lastDay=day;
        const t=dayTotals.get(day)||{n:0,pcs:0,bundles:0,kg:0,m:0};
        dayHead=`<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;margin:16px 2px 8px;padding-bottom:6px;border-bottom:1px solid var(--border)">
          <div style="font-size:14px;font-weight:800">${_gpEsc(_fabRegDayLabel(day))}</div>
          <div style="font-size:12px;color:var(--muted)">${t.n} issue${t.n===1?'':'s'} · <strong style="color:var(--text)">${t.pcs.toLocaleString()}</strong> pcs · ${t.bundles.toLocaleString()} bundles${t.kg?` · <strong style="color:var(--text)">${t.kg.toFixed(1)}</strong> kg`:''}${t.m?` · <strong style="color:var(--text)">${t.m.toFixed(1)}</strong> m`:''}</div>
        </div>`;
      }
    }
    const u=_gpEsc(_fabUnitNorm(g.fabricUnit));
    const sizes=(g.sizeBreakdown||[]).filter(s=>s.qty).map(_fabSizeLabel).join(' · ');
    const incBadge=g.regIncomplete?'<span style="background:var(--accent-urgent-soft);color:var(--accent-urgent);font-size:11px;font-weight:800;padding:2px 8px;border-radius:6px;margin-left:6px;letter-spacing:.04em">INCOMPLETE</span>':'';
    const labelChips=(g.regLabels||[]).map(l=>`<span style="background:${l.bg||'#f3f4f6'};color:${l.fg||'#374151'};font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px;margin-left:6px">${_gpEsc(l.text)}</span>`).join('');
    return dayHead+`<div style="border:1px solid var(--border);${g.regIncomplete?'border-left:3px solid #dc2626;':''}border-radius:10px;padding:12px 14px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
        <div style="font-size:16px"><span style="font-weight:800;color:var(--accent-urgent)">PO ${_gpEsc(g.poId||'—')}</span> <span style="font-weight:600;color:var(--muted);font-size:14px">${_gpEsc(g.articleName||'')}${g.articleCode?' · '+_gpEsc(g.articleCode):''}</span>${incBadge}${labelChips}</div>
        <div style="font-size:12px;color:var(--muted)">${_gpEsc(g.id||'')} · ${_gpEsc(g.date||'')}</div>
      </div>
      ${(g.fabrics&&g.fabrics.length>1)
        ?`<div style="font-size:13px;color:var(--muted);margin-top:3px">${g.fabrics.map(f=>`<span style="display:inline-block;margin-right:10px"><strong style="color:var(--text)">${_gpEsc(f.fabType||'')} ${f.gsm||0}gsm ${_gpEsc(f.color||'')}</strong> · ${(f.weight||0).toFixed(2)}kg</span>`).join('')}</div>`
        :`<div style="font-size:13px;color:var(--muted);margin-top:3px">${_gpEsc(g.fabricType||'')} ${g.fabricGsm||0}gsm ${_gpEsc(g.fabricColor||'')}</div>`}
      <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:8px;font-size:15px">
        <span><strong>${(g.plannedQty||0).toLocaleString()}</strong> pcs cut</span>
        <span><strong>${g.totalBundles||0}</strong> bundles</span>
        <span><strong>${(g.fabricQty||0).toFixed(2)}</strong> ${u} used</span>
        <span><strong>${g.avgConsumption||0}</strong> ${u}/pc avg</span>
        <span style="color:var(--muted)">${g.rollsCount||0} rolls</span>
      </div>
      ${sizes?`<div style="font-size:13px;color:var(--muted);margin-top:7px">Cut by size: ${sizes}</div>`:''}
      ${g.ribWeight?`<div style="font-size:13px;color:var(--cat-boards);margin-top:5px;font-weight:600">+ Rib: ${_gpEsc(g.ribType||'')} ${g.ribGsm||0}gsm ${_gpEsc(g.ribColor||'')} · ${(g.ribWeight||0).toFixed(2)} kg · ${g.ribRolls||0} rolls${g.ribPct?` (${g.ribPct}%)`:''}</div>`:''}
      ${(g.partialRolls&&g.partialRolls.length)?`<div style="font-size:13px;color:var(--accent-warning);margin-top:5px;font-weight:600;background:var(--accent-warning-soft);border:1px solid var(--accent-warning);border-radius:7px;padding:5px 9px">✂ Partial rolls (roll stays in stock, lighter): ${g.partialRolls.map(pr=>`${_gpEsc(pr.rollCode)} — <b>${pr.usedWeight}</b> ${_gpEsc(pr.unit||'kg')} used · ${pr.weightAfter} ${_gpEsc(pr.unit||'kg')} left${pr.weightBefore?` (was ${pr.weightBefore})`:''}`).join(' &nbsp;·&nbsp; ')}</div>`:''}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;gap:8px;flex-wrap:wrap">
        <div style="font-size:12px;color:var(--muted)">Issued by ${_gpEsc(g.issuer||g.name||'')}${g.cutMaster?` · Cut by <strong style="color:var(--text)">${_gpEsc(g.cutMaster)}</strong>`:''}</div>
        ${(_fabCanLabel()||['owner','manager'].includes(session.role))?`<div style="display:flex;gap:6px">
          ${_fabCanLabel()?`<button class="btn-outline" style="font-size:12px;padding:3px 12px" onclick="window.fabRegTag('${_gpEsc(g.id||'')}')">🏷 Label</button>`:''}
          ${['owner','manager'].includes(session.role)?`<button class="btn-outline" style="font-size:12px;padding:3px 12px" onclick="window.fabRegEdit('${_gpEsc(g.id||'')}')">Edit</button>
          <button class="btn-outline" style="font-size:12px;padding:3px 12px;color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.fabRegDeleteOne('${_gpEsc(g.id||'')}')">Delete</button>`:''}
        </div>`:''}
      </div>
    </div>`;
  }).join('');
}
function _fabRegListHTML(){
  const all=_fabRegFiltered();
  if(!all.length)return `<div class="empty" style="padding:24px;text-align:center">No fabric issues${_fabRegDate.preset!=='all'?` for <strong>${_gpEsc(_fabRegRangeLabel())}</strong>`:''}${_fabRegQ||_fabRegLabelFilter||_fabRegIncompleteOnly?' matching these filters':''}.</div>`;
  const pages=Math.ceil(all.length/_fabRegPer);
  if(_fabRegPage>=pages)_fabRegPage=Math.max(0,pages-1);
  const slice=all.slice(_fabRegPage*_fabRegPer,(_fabRegPage+1)*_fabRegPer);
  let pager='';
  if(pages>1){
    // Numbered page buttons (windowed) + Prev/Next + jump box.
    const btn=(p,lbl,dis,cur)=>`<button onclick="window.fabRegPage(${p})" ${dis?'disabled':''} class="btn-outline" style="padding:5px 11px;font-size:13px;${cur?'background:var(--dark);color:var(--on-dark);border-color:var(--line)':''}">${lbl}</button>`;
    let nums='';const from=Math.max(0,_fabRegPage-2),to=Math.min(pages-1,_fabRegPage+2);
    if(from>0)nums+=btn(0,'1',false,false)+(from>1?'<span style="color:var(--muted)">…</span>':'');
    for(let p=from;p<=to;p++)nums+=btn(p,String(p+1),false,p===_fabRegPage);
    if(to<pages-1)nums+=(to<pages-2?'<span style="color:var(--muted)">…</span>':'')+btn(pages-1,String(pages),false,false);
    pager=`<div style="display:flex;gap:6px;align-items:center;justify-content:center;flex-wrap:wrap;padding:12px 0 4px;border-top:1px solid var(--border);margin-top:6px">
      ${btn(_fabRegPage-1,'← Prev',_fabRegPage===0,false)}${nums}${btn(_fabRegPage+1,'Next →',_fabRegPage>=pages-1,false)}
      <span style="font-size:13px;color:var(--muted);margin-left:6px">${all.length} issues · go to
        <input type="number" min="1" max="${pages}" value="${_fabRegPage+1}" onchange="window.fabRegPage((parseInt(this.value)||1)-1)" style="width:52px;padding:4px;border:1px solid var(--border);border-radius:6px;font-size:13px;text-align:center">
      </span>
    </div>`;
  }
  return _fabRegRows(slice,_fabRegDayTotals(all))+pager;
}
// The date bar. Kept in its own container so changing a preset repaints the
// bar (to move the highlight / show the custom inputs) without rebuilding the
// whole card and losing the search box's caret.
function _fabRegDateBarHTML(){
  const f=_fabRegDate;
  const btn=(pre,lbl)=>`<button onclick="window.fabRegSetPreset('${pre}')" style="padding:6px 12px;border:1px solid ${f.preset===pre?'var(--dark)':'var(--border)'};border-radius:8px;background:${f.preset===pre?'var(--dark)':'var(--surface)'};color:${f.preset===pre?'var(--on-dark)':'var(--text)'};font-size:13px;font-weight:600;cursor:pointer;font-family:inherit">${lbl}</button>`;
  const dateInput=(id,val)=>`<input type="date" id="${id}" value="${_gpEsc(val)}" style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit;background:var(--surface);color:var(--text);margin-left:4px">`;
  return`<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
      <span style="font-size:11px;color:var(--muted);font-weight:800;letter-spacing:.05em;margin-right:2px">CUT DATE</span>
      ${_FAB_REG_PRESETS.map(([pre,lbl])=>btn(pre,lbl)).join('')}
    </div>
    ${f.preset==='custom'?`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px">
      <label style="font-size:12px;color:var(--muted)">From ${dateInput('fab-reg-from',f.from)}</label>
      <label style="font-size:12px;color:var(--muted)">To ${dateInput('fab-reg-to',f.to)}</label>
      <button class="btn-primary" style="width:auto;padding:6px 14px;margin-top:0;font-size:13px" onclick="window.fabRegApplyCustom()">Apply</button>
    </div>`:''}`;
}
// Totals follow the ACTIVE filters, not the whole collection — a date filter
// whose headline numbers still counted every issue ever cut would answer the
// wrong question. The caption says exactly what is being counted.
function _fabRegStatsHTML(){
  const all=_fabIssueRecords(),shown=_fabRegFiltered();
  const ut=_fabRegUnitTotals(shown);
  const outTxt=(ut.m&&!ut.kg)?`${ut.m.toFixed(1)} m`:(ut.m?`${ut.kg.toFixed(1)} kg · ${ut.m.toFixed(1)} m`:`${ut.kg.toFixed(1)} kg`);
  const totalPcs=shown.reduce((s,g)=>s+(g.plannedQty||0),0);
  const totalBundles=shown.reduce((s,g)=>s+(g.totalBundles||0),0);
  const days=new Set(shown.map(_fabRegDayOf).filter(Boolean)).size;
  const tile=(lbl,val)=>`<div style="flex:1;background:var(--surface-2);border-radius:8px;padding:9px;text-align:center"><div style="font-size:11px;color:var(--muted)">${lbl}</div><div style="font-size:19px;font-weight:800">${val}</div></div>`;
  return`<div style="display:flex;gap:8px">
      ${tile('Pieces cut',`${totalPcs.toLocaleString()} pcs`)}
      ${tile('Bundles',totalBundles.toLocaleString())}
      ${tile('Fabric out',outTxt)}
    </div>
    <div style="font-size:12px;color:var(--muted);margin:7px 2px 0">${shown.length===all.length?`All <strong style="color:var(--text)">${all.length}</strong> issues`:`<strong style="color:var(--text)">${shown.length}</strong> of ${all.length} issues`} · ${_gpEsc(_fabRegRangeLabel())}${days>1?` · across ${days} days`:''}</div>`;
}
function renderFabricIssueRegistry(){
  _fabRegPage=0;_fabRegQ='';_fabRegLabelFilter='';_fabRegIncompleteOnly=false;
  _fabRegDate={preset:'all',from:'',to:''};
  const issues=_fabIssueRecords();
  return`<div class="card"><div class="card-title" style="display:flex;justify-content:space-between;align-items:center">Fabric Issue Registry <span style="font-weight:400;color:var(--muted);font-size:12px">${issues.length} issue${issues.length===1?'':'s'}</span></div>
    ${issues.length?`<div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap">
      <button class="btn-outline" style="font-size:13px;padding:6px 14px" onclick="window.fabExportIssueRegistry()">⬇ Export Excel</button>
      <button class="btn-outline" id="fab-reg-inc-btn" style="font-size:13px;padding:6px 14px;${_fabRegIncompleteOnly?'background:#dc2626;color:#fff;border-color:#dc2626':''}" onclick="window.fabRegToggleIncomplete()">⚠ Incomplete only</button>
    </div>`:''}
    ${typeof pwkEntryHTML==='function'?pwkEntryHTML():''}
    <div id="fab-reg-datebar" style="margin-bottom:10px">${_fabRegDateBarHTML()}</div>
    <div id="fab-reg-stats" style="margin-bottom:10px">${_fabRegStatsHTML()}</div>
    <div style="display:flex;gap:8px;margin-bottom:10px;align-items:center">
      <input id="fab-reg-search" placeholder="Search PO, article, fabric, cutting master…" oninput="window.fabRegFilter(this.value)" style="flex:1;padding:10px 12px;border:1px solid var(--border);border-radius:8px;font-size:15px;box-sizing:border-box">
      <select onchange="window.fabRegSetPer(this.value)" title="Entries per page" style="padding:10px 8px;border:1px solid var(--border);border-radius:8px;font-size:14px">
        ${[12,20,50,100].map(n=>`<option value="${n}"${_fabRegPer===n?' selected':''}>${n}/page</option>`).join('')}
      </select>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:10px;align-items:center">
      <select id="fab-reg-label-filter" onchange="window.fabRegSetLabel(this.value)" title="Filter by label" style="flex:1;padding:9px 10px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface)">
        <option value="">🏷 Filter by label — all</option>
        ${_fabAllUsedLabels().map(l=>`<option value="${_gpEsc(l.text)}"${_fabRegLabelFilter===l.text?' selected':''}>${_gpEsc(l.text)}</option>`).join('')}
      </select>
    </div>
    <div id="fab-reg-list">${_fabRegListHTML()}</div>
  </div>
  <div style="height:60px"></div>`;
}
// Every filter change repaints the stats as well as the list, or the headline
// numbers would describe a set that is no longer on screen. Paging does not —
// the same set is still being shown, just a different slice of it.
function _fabRegRepaint(){
  const st=document.getElementById('fab-reg-stats');if(st)st.innerHTML=_fabRegStatsHTML();
  const el=document.getElementById('fab-reg-list');if(el)el.innerHTML=_fabRegListHTML();
}
window.fabRegPage=function(n){_fabRegPage=Math.max(0,n);const el=document.getElementById('fab-reg-list');if(el){el.innerHTML=_fabRegListHTML();el.scrollIntoView({behavior:'smooth',block:'start'});}};
window.fabRegSetPer=function(v){_fabRegPer=parseInt(v)||12;_fabRegPage=0;const el=document.getElementById('fab-reg-list');if(el)el.innerHTML=_fabRegListHTML();};
window.fabRegFilter=function(q){_fabRegQ=q||'';_fabRegPage=0;_fabRegRepaint();};
window.fabRegSetLabel=function(v){_fabRegLabelFilter=v||'';_fabRegPage=0;_fabRegRepaint();};
window.fabRegSetPreset=function(preset){
  // Custom keeps whatever dates were last applied, so re-picking Custom after
  // a preset does not silently wipe the range that is still in the inputs.
  _fabRegDate={preset,from:_fabRegDate.from,to:_fabRegDate.to};_fabRegPage=0;
  const b=document.getElementById('fab-reg-datebar');if(b)b.innerHTML=_fabRegDateBarHTML();
  _fabRegRepaint();
};
window.fabRegApplyCustom=function(){
  const from=document.getElementById('fab-reg-from')?.value||'';
  const to=document.getElementById('fab-reg-to')?.value||'';
  if(from&&to&&from>to){showToast('From date is after To date.',true);return;}
  _fabRegDate={preset:'custom',from,to};_fabRegPage=0;
  _fabRegRepaint();
};
window.fabRegToggleIncomplete=function(){
  _fabRegIncompleteOnly=!_fabRegIncompleteOnly;_fabRegPage=0;
  const b=document.getElementById('fab-reg-inc-btn');
  if(b)b.style.cssText=`font-size:13px;padding:6px 14px;${_fabRegIncompleteOnly?'background:#dc2626;color:#fff;border-color:#dc2626':''}`;
  _fabRegRepaint();
};
// ── Owner labels + Incomplete flag on a fabric-issue entry ──
window.fabRegTag=function(gpId){
  if(!_fabCanLabel()){showToast('Not allowed.',true);return;}
  const g=_fabIssueRecords().find(x=>x.id===gpId);if(!g){showToast('Entry not found.',true);return;}
  _fabTagWork={id:gpId,incomplete:!!g.regIncomplete,labels:(g.regLabels||[]).map(l=>({...l})),colorIdx:null,_pendingText:''};
  _fabRenderTagModal();
};
function _fabRenderTagModal(){
  const w=_fabTagWork;
  const g=_fabIssueRecords().find(x=>x.id===w.id)||{};
  const swatches=FAB_LABEL_COLORS.map((c,i)=>{const on=w.colorIdx===i;return`<button type="button" onclick="window._fabTagPickColor(${i})" title="${c.name}" style="width:32px;height:32px;border-radius:9px;border:2px solid var(--surface);background:${c.dot};cursor:pointer;box-shadow:${on?'0 0 0 3px #111':'0 0 0 1px var(--border)'};transform:${on?'scale(1.08)':'none'};transition:transform .1s;display:flex;align-items:center;justify-content:center;color:#fff;font-size:17px;font-weight:900;line-height:1">${on?'✓':''}</button>`;}).join('');
  const chips=w.labels.length?w.labels.map((l,i)=>`<span style="display:inline-flex;align-items:center;gap:6px;background:${l.bg};color:${l.fg};font-size:13px;font-weight:700;padding:4px 10px;border-radius:7px;margin:0 6px 6px 0">${_gpEsc(l.text)}<button onclick="window._fabTagRemove(${i})" style="background:none;border:none;color:${l.fg};cursor:pointer;font-size:16px;line-height:1;padding:0">×</button></span>`).join(''):'<span style="font-size:13px;color:var(--muted)">No labels yet.</span>';
  const known=_fabAllUsedLabels();
  const usedKeys=new Set(w.labels.map(l=>String(l.text).toUpperCase()));
  const quick=known.map((l,i)=>{const on=usedKeys.has(l.text.toUpperCase());return`<button type="button" onclick="window._fabTagQuick(${i})" ${on?'disabled':''} style="background:${l.bg};color:${l.fg};font-size:12px;font-weight:700;padding:4px 10px;border-radius:7px;border:none;cursor:${on?'default':'pointer'};opacity:${on?'.4':'1'};margin:0 6px 6px 0">${on?'✓ ':'+ '}${_gpEsc(l.text)}</button>`;}).join('');
  _fabModal('Label · PO '+_gpEsc(g.poId||''),`
    <label style="display:flex;align-items:center;gap:10px;font-size:15px;margin-bottom:16px;cursor:pointer">
      <input type="checkbox" id="fab-tag-incomplete" ${w.incomplete?'checked':''} onchange="window._fabTagToggleIncomplete(this.checked)" style="width:18px;height:18px">
      <span style="font-weight:700">Mark this issue <span style="color:var(--accent-urgent)">Incomplete</span></span>
    </label>
    <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin-bottom:6px">Quick apply <span style="font-weight:400;text-transform:none">— tap to add a saved / preset label</span></div>
    <div style="margin-bottom:14px">${quick}</div>
    <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin-bottom:6px">Labels on this entry</div>
    <div style="margin-bottom:12px">${chips}</div>
    <input id="fab-tag-text" value="${_gpEsc(w._pendingText||'')}" placeholder="Label text — e.g. Urgent, Reprint, Short fabric" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;font-size:15px;box-sizing:border-box;margin-bottom:10px">
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:16px">${swatches}
      <button type="button" class="btn-primary" style="margin:0 0 0 auto;padding:8px 14px;font-size:14px;width:auto" onclick="window._fabTagAdd()">+ Add label</button>
    </div>
    <button class="btn-primary" style="width:100%" onclick="window._fabTagSave()">Save</button>
  `);
}
window._fabTagQuick=function(i){
  const known=_fabAllUsedLabels();const l=known[i];if(!l)return;
  if(_fabTagWork.labels.some(x=>String(x.text).toUpperCase()===l.text.toUpperCase()))return;
  _fabTagWork._pendingText=document.getElementById('fab-tag-text')?.value||'';
  _fabTagWork.labels.push({text:l.text,bg:l.bg,fg:l.fg});
  _fabRenderTagModal();
};
window._fabTagPickColor=function(i){_fabTagWork._pendingText=document.getElementById('fab-tag-text')?.value||'';_fabTagWork.colorIdx=i;_fabRenderTagModal();};
window._fabTagToggleIncomplete=function(v){_fabTagWork.incomplete=!!v;};
window._fabTagRemove=function(i){_fabTagWork._pendingText=document.getElementById('fab-tag-text')?.value||'';_fabTagWork.labels.splice(i,1);_fabRenderTagModal();};
window._fabTagAdd=function(){
  const t=(document.getElementById('fab-tag-text')?.value||'').trim();
  if(!t){showToast('Enter label text.',true);return;}
  const ci=_fabTagWork.colorIdx!=null?_fabTagWork.colorIdx:0;
  const c=FAB_LABEL_COLORS[ci];
  _fabTagWork.labels.push({text:t,bg:c.bg,fg:c.fg});
  _fabTagWork.colorIdx=null;_fabTagWork._pendingText='';
  _fabRenderTagModal();
};
window._fabTagSave=async function(){
  const w=_fabTagWork;if(!w.id)return;
  // Auto-add any text typed but not yet "+ Add"-ed, so typing + Save works.
  const pend=(document.getElementById('fab-tag-text')?.value||'').trim();
  if(pend){const ci=w.colorIdx!=null?w.colorIdx:0;const c=FAB_LABEL_COLORS[ci];w.labels.push({text:pend,bg:c.bg,fg:c.fg});}
  if(!_fabBusyStart('Saving…'))return;
  try{
    await updateDoc(doc(db,'gatepasses',w.id),{regIncomplete:!!w.incomplete,regLabels:w.labels||[]});
    const g=(typeof allPasses!=='undefined'&&allPasses||[]).find(x=>x.id===w.id);
    if(g){g.regIncomplete=!!w.incomplete;g.regLabels=w.labels||[];}
    showToast('Saved ✓');window._fabModalClose();
  }catch(e){showToast('Save failed: '+e.message,true);}
  _fabBusyEnd();
  const el=document.getElementById('fab-reg-list');if(el)el.innerHTML=_fabRegListHTML();
};
// Deleting a fabric issue puts its rolls back through js/gatepass.js's ONE restock
// path (_gpDeleteGatePass → _gpRestockIssue → the engine's restockRollCodes): whole
// rolls flip back to in_stock, a partly drawn roll gets exactly its draw back, a
// retry restores nothing twice (the roll's `drawsRestored` marker), and if ANY roll
// cannot be put back NOTHING is deleted and the rolls are named. The old local
// restock swallowed every failure, could not restore a partial draw and let the
// pass be deleted anyway. The role gate for skipping unrecoverable rolls
// (afnan/ammar/mustafa) lives inside _gpRestockIssue / _gpDeleteGatePass.
function _fabDeleteIssueFn(){
  return(typeof _gpDeleteGatePassOverride==='function')?_gpDeleteGatePassOverride:null;
}
window.fabRegDeleteOne=async function(gpId){
  if(!['owner','manager'].includes(session.role)){showToast('Owners/managers only.',true);return;}
  const g=_fabIssueRecords().find(x=>x.id===gpId);if(!g){showToast('Entry not found.',true);return;}
  const del=_fabDeleteIssueFn();
  if(!del){showToast('Gate pass module not loaded — reload the page.',true);return;}
  const rollN=(g.rollCodes||[]).length+(g.ribRollCodes||[]).length;
  if(!confirm(`Delete fabric issue ${gpId} (PO ${g.poId||'—'})?\n\nThe ${rollN} issued roll(s) will be RETURNED to fabric inventory (stock restored), then this entry is removed.`))return;
  if(!_fabBusyStart('Returning to stock…'))return;
  try{
    // Restock first, delete the record only if every roll went back; for a roll
    // that cannot, afnan/ammar/mustafa are asked (by name) whether to go on anyway.
    const res=await del(gpId,{gp:g});
    await logActivity('Fabric issue deleted',`${gpId} · PO ${g.poId||''} deleted by ${session.name} · ${res.rolls||0} roll(s) returned to stock`).catch(()=>{});
    showToast(`Deleted ✓ · ${res.rolls||0} roll(s) returned to stock`);
  }catch(e){showToast('Delete failed: '+e.message,true);}
  _fabBusyEnd();
  if(typeof loadData==='function')await loadData();
  window.switchFabTab('registry');
};

// ── Edit a fabric-issue entry (owner/manager) ──
// Editable: PO, article name/code, and the cut (size + bundles). Fabric used
// (rolls) is inventory-linked and shown read-only; avg re-derives from it.
let _fabEditSizes=[],_fabEditFabUsed=0,_fabEditUnit='kg';
function _fabModal(title,html){
  let ov=document.getElementById('fab-modal-ov');
  if(!ov){ov=document.createElement('div');ov.id='fab-modal-ov';ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px';ov.addEventListener('click',e=>{if(e.target===ov)window._fabModalClose();});document.body.appendChild(ov);}
  ov.innerHTML=`<div style="background:var(--surface);border-radius:14px;max-width:600px;width:100%;max-height:88vh;overflow:auto;padding:18px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><div style="font-size:17px;font-weight:800">${title}</div><button onclick="window._fabModalClose()" style="background:none;border:none;font-size:25px;cursor:pointer;color:var(--muted);line-height:1">×</button></div>
    ${html}</div>`;
  ov.style.display='flex';
}
window._fabModalClose=function(){const ov=document.getElementById('fab-modal-ov');if(ov)ov.style.display='none';};
window.fabRegEdit=function(gpId){
  if(!['owner','manager'].includes(session.role)){showToast('Owners/managers only.',true);return;}
  const g=_fabIssueRecords().find(x=>x.id===gpId);if(!g){showToast('Entry not found.',true);return;}
  _fabEditFabUsed=g.fabricQty||0;_fabEditUnit=g.fabricUnit||'kg';
  _fabEditSizes=(g.sizeBreakdown||[]).map(s=>({size:s.size||'',bundles:Array.isArray(s.bundles)?s.bundles.join('-'):String((s.perBundle&&s.bundles)?Array(s.bundles).fill(s.perBundle).join('-'):(s.qty||''))}));
  if(!_fabEditSizes.length)_fabEditSizes=[{size:'',bundles:''}];
  _fabModal(`Edit ${gpId}`,`
    <div class="field"><label>PO number</label><input id="fed-po" value="${_gpEsc(g.poId||'')}" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box"></div>
    <div style="display:flex;gap:8px">
      <div class="field" style="flex:1"><label>Article name</label><input id="fed-article" value="${_gpEsc(g.articleName||'')}" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box"></div>
      <div class="field" style="flex:1"><label>Article code</label><input id="fed-code" value="${_gpEsc(g.articleCode||'')}" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box"></div>
    </div>
    <div class="field"><label>Cutting master</label>
      <select id="fed-cutmaster" data-prev="${_gpEsc(_fabCutMasterNorm(g.cutMaster))}" onchange="window.fabCutMasterChange(this)" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box">
        ${_fabCutMasterOptions(g.cutMaster)}
      </select>
    </div>
    <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:var(--muted);letter-spacing:.04em;margin:6px 0 6px">Cutting — bundles per size</div>
    <div id="fed-sizes"></div>
    <button type="button" class="btn-outline" style="font-size:13px;padding:5px 12px;margin-top:6px" onclick="window.fabRegAddEditSize()">+ Add size</button>
    <div style="background:var(--surface-2);border-radius:8px;padding:10px;margin-top:12px;font-size:14px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
      <span>Total cut: <strong id="fed-tot">0</strong> pcs · <strong id="fed-tb">0</strong> bundles</span>
      <span>Fabric used: <strong>${(g.fabricQty||0).toFixed(2)} ${_gpEsc(_fabEditUnit)}</strong> · Avg: <strong id="fed-avg">—</strong></span>
    </div>
    <button class="btn-primary" style="width:100%;margin-top:14px" onclick="window._fabRegSaveEdit('${_gpEsc(gpId)}')">Save changes</button>
  `);
  _fabEditRenderSizes();
};
function _fabEditRenderSizes(){
  const el=document.getElementById('fed-sizes');if(!el)return;
  el.innerHTML=_fabEditSizes.map((s,i)=>`<div class="fed-row" style="display:grid;grid-template-columns:1fr 2fr .8fr 24px;gap:6px;align-items:center;margin-bottom:6px">
    <input class="fed-size" value="${_gpEsc(s.size)}" placeholder="Size" oninput="window.fabRegEditRecalc()" style="padding:8px;border:1px solid var(--border);border-radius:7px;font-size:15px">
    <input class="fed-bundles" value="${_gpEsc(s.bundles)}" placeholder="9-8-6-7" oninput="window.fabRegEditRecalc()" style="padding:8px;border:1px solid var(--border);border-radius:7px;font-size:15px">
    <span class="fed-q" style="text-align:right;font-weight:700;font-size:15px">—</span>
    <button type="button" onclick="window.fabRegRemoveEditSize(${i})" style="background:none;border:none;color:var(--accent-urgent);cursor:pointer;font-size:19px">×</button>
  </div>`).join('');
  window.fabRegEditRecalc();
}
function _fabEditSync(){
  const rows=document.querySelectorAll('#fed-sizes .fed-row');
  if(rows.length)_fabEditSizes=Array.from(rows).map(r=>({size:r.querySelector('.fed-size')?.value||'',bundles:r.querySelector('.fed-bundles')?.value||''}));
}
window.fabRegAddEditSize=function(){_fabEditSync();_fabEditSizes.push({size:'',bundles:''});_fabEditRenderSizes();};
window.fabRegRemoveEditSize=function(i){_fabEditSync();_fabEditSizes.splice(i,1);if(!_fabEditSizes.length)_fabEditSizes=[{size:'',bundles:''}];_fabEditRenderSizes();};
window.fabRegEditRecalc=function(){
  let tot=0,tb=0;
  document.querySelectorAll('#fed-sizes .fed-row').forEach(r=>{
    const arr=_fabParseBundles(r.querySelector('.fed-bundles')?.value);const q=arr.reduce((a,b)=>a+b,0);
    tot+=q;tb+=arr.length;const qc=r.querySelector('.fed-q');if(qc)qc.textContent=q?q.toLocaleString():'—';
  });
  const t=document.getElementById('fed-tot');if(t)t.textContent=tot.toLocaleString();
  const b=document.getElementById('fed-tb');if(b)b.textContent=tb;
  const a=document.getElementById('fed-avg');if(a)a.textContent=tot>0?(_fabEditFabUsed/tot).toFixed(4)+' '+_fabEditUnit+'/pc':'—';
};
window._fabRegSaveEdit=async function(gpId){
  _fabEditSync();
  const po=(document.getElementById('fed-po')?.value||'').trim();
  const articleName=(document.getElementById('fed-article')?.value||'').trim();
  const articleCode=(document.getElementById('fed-code')?.value||'').trim();
  const cutMaster=_fabCutMasterValue('fed-cutmaster');
  {const fr=await _fabPoIsFlow2Fresh(po);if(fr!==false){showToast(fr===true?'A fabric issue cannot be pointed at a flow:2 PO: its fabric is entered on the PO document. Nothing was saved.':'Could not check this PO on the server, so nothing was saved. Try again.',true);return;}}   // Phase 6
  const sizeBreakdown=_fabEditSizes
    .map(s=>({size:(s.size||'').trim(),bundles:_fabParseBundles(s.bundles)}))
    .filter(s=>s.size||s.bundles.length)
    .map(s=>({...s,bundleCount:s.bundles.length,qty:s.bundles.reduce((a,b)=>a+b,0)}));
  const cutQty=sizeBreakdown.reduce((n,s)=>n+s.qty,0);
  const totalBundles=sizeBreakdown.reduce((n,s)=>n+s.bundleCount,0);
  const avgConsumption=cutQty>0?parseFloat((_fabEditFabUsed/cutQty).toFixed(4)):0;
  const was=_fabIssueRecords().find(g=>g.id===gpId);
  if(was&&(cutQty!==(was.cutQty||was.plannedQty||0)||po!==was.poId)){   // the PO keeps the cut it was given; this entry should say the same
    let cut=null;try{cut=await _gpIssueCut({...was,poId:po});}catch(e){showToast('Could not check this PO on the server, so nothing was saved. Try again.',true);return;}
    const all=cutQty+_fabIssueRecords().filter(g=>g.id!==gpId&&g.poId===po).reduce((n,g)=>n+(g.cutQty||g.plannedQty||0),0);
    if(cut&&all!==cut.pieces&&!confirm(`${po} was cut with ${cut.pieces} pieces. With this change its fabric issues say ${all}. The PO and its jobs do not change.\n\nSave it anyway?`))return;
  }
  if(!_fabBusyStart('Saving…'))return;
  try{
    await updateDoc(doc(db,'gatepasses',gpId),{poId:po,articleName,articleCode,cutMaster,spec:`PO ${po} · ${articleCode||articleName}`,sizeBreakdown,cutQty,plannedQty:cutQty,totalBundles,avgConsumption,totalUnits:cutQty,editedAt:Date.now(),editedBy:session.name});
    await logActivity('Fabric issue edited',`${gpId} · PO ${po} · ${cutQty} pcs by ${session.name}`).catch(()=>{});
    showToast('Entry updated ✓');
  }catch(e){showToast('Save failed: '+e.message,true);_fabBusyEnd();return;}
  _fabBusyEnd();window._fabModalClose();
  if(typeof loadData==='function')await loadData();
  window.switchFabTab('registry');
};
window.fabExportIssueRegistry=async function(){
  // Exports WHAT IS ON SCREEN, filters included — a date filter you then have
  // to re-apply in Excel would defeat the point of picking one.
  const issues=_fabRegFiltered();
  if(!issues.length){showToast('Nothing to export.',true);return;}
  const header=['Date','GP','PO','Article','Code','Fabric','GSM','Color','Pcs cut','Bundles','Fabric used','Unit','Rolls','Avg/unit','Cut by size (bundles)','Rib type','Rib kg','Rib %','Cutting master','Issued by','Status','Labels'];
  const bstr=s=>Array.isArray(s.bundles)?s.bundles.join('-'):`${s.perBundle||0}x${s.bundles||0}`;
  const rows=issues.map(g=>[
    g.date||'',g.id||'',g.poId||'',g.articleName||'',g.articleCode||'',
    g.fabricType||'',g.fabricGsm||0,g.fabricColor||'',
    g.plannedQty||0,g.totalBundles||0,g.fabricQty||0,_fabUnitNorm(g.fabricUnit),g.rollsCount||0,
    g.avgConsumption||0,
    (g.sizeBreakdown||[]).filter(s=>s.qty).map(s=>`${s.size||'?'}:${s.qty}[${bstr(s)}]`).join(' | '),
    g.ribType?`${g.ribType} ${g.ribGsm||0}gsm ${g.ribColor||''}`:'',g.ribWeight||0,g.ribPct||0,
    g.cutMaster||'',g.issuer||g.name||'',
    g.regIncomplete?'Incomplete':'',(g.regLabels||[]).map(l=>l.text).join(', ')
  ]);
  // totals row
  const tot=['TOTAL','','','','','','','',
    issues.reduce((n,g)=>n+(g.plannedQty||0),0),
    issues.reduce((n,g)=>n+(g.totalBundles||0),0),
    _fabRegUnitTotals(issues).kg,'kg','','','',
    '',issues.reduce((n,g)=>n+(g.ribWeight||0),0),'','','','','',''];
  // Metres are their own total, never added to the kg figure above.
  const totM=_fabRegUnitTotals(issues).m;
  const totRowM=totM?['TOTAL (metres)','','','','','','','','','',totM,'m','','','','','','','','','','']:null;
  const[dFrom,dTo]=_fabRegDateBounds();
  const base='fabric-issue-registry'+(dFrom||dTo?`-${dFrom||'start'}_to_${dTo||'latest'}`:'');
  const done=`Exported ${issues.length} issue${issues.length===1?'':'s'} · ${_fabRegRangeLabel()} ✓`;
  if(await _fabXlsx([header,...rows,[],tot,...(totRowM?[totRowM]:[])],'Fabric Issues',base))showToast(done);
};

// ════════════════════════════════════════════════════════════════════════
//  Drawstrings — lightweight per-color inventory (meters). Dyed in-house with
//  the fabric; used at finishing. Manual add/consume + low-stock alerts.
// ════════════════════════════════════════════════════════════════════════
let allDrawstrings=[],allDrawstringMoves=[],_dsLoaded=false;
// A FAILED load used to leave _dsLoaded false with nothing recorded, and
// both callers below re-render as soon as the load settles — and the
// renderer starts another load whenever !_dsLoaded. Any failed read (a
// permission denial, say) therefore became a load→render→load loop firing
// about once a second for as long as the page stayed open. These two hold
// the failure so it is shown once and not retried until asked.
let _dsLoadErr='',_dsLoading=null;
const DS_M_PER_UNIT=1.5;   // dori: 1 unit (piece) consumes 1.5 m of drawstring
function _dsColorKey(c){return String(c||'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');}
async function loadDrawstrings(){
  if(_dsLoading)return _dsLoading;            // never two in flight at once
  _dsLoading=(async()=>{
    try{
      const [dsSnap,mvSnap]=await Promise.all([
        getDocs(collection(db,'fabric_drawstrings')),
        getDocs(query(collection(db,'drawstring_moves'),orderBy('ts','desc'),limit(300))).catch(()=>({docs:[]}))
      ]);
      allDrawstrings=dsSnap.docs.map(d=>({...d.data(),_id:d.id}));
      allDrawstringMoves=mvSnap.docs.map(d=>({...d.data(),_id:d.id}));
      _dsLoaded=true;_dsLoadErr='';
    }catch(e){
      _dsLoadErr=(e&&(e.message||e.code))||'Could not load drawstrings';
      console.error('[drawstring] load',e);
    }finally{_dsLoading=null;}
  })();
  return _dsLoading;
}
window.dsRetryLoad=async function(){
  _dsLoadErr='';
  await loadDrawstrings();
  _dsRerender();
};
function _dsAlertLevel(d){
  const bal=d.balance||0,t=Number(d.threshold)||0;
  if(bal<=0)return{label:'Out',color:'#6b7280'};
  if(t>0&&bal<=t)return{label:'Low',color:'#dc2626'};
  return{label:'OK',color:'#16a34a'};
}
function _dsRerender(){const m=document.getElementById('fab-tab-content');if(m&&fabActiveTab==='drawstring')m.innerHTML=renderDrawstrings();}
async function _dsLog(colorKey,color,type,qty,note,units){
  const mv={color,colorKey,type,qty:parseFloat(qty)||0,note:note||'',by:session.name,ts:Date.now()};
  if(units&&units>0)mv.units=parseFloat(units)||0;
  try{const ref=doc(collection(db,'drawstring_moves'));await setDoc(ref,{...mv,id:ref.id});allDrawstringMoves.unshift({...mv,_id:ref.id});}catch(e){console.warn('[drawstring] log',e);}
}
function renderDrawstrings(){
  if(!_dsLoaded){
    if(_dsLoadErr)return '<div class="empty" style="padding:24px;text-align:center">Could not load drawstrings: '+_gpEsc(_dsLoadErr)+'<div style="margin-top:10px"><button class="btn-sm" onclick="window.dsRetryLoad()">Retry</button></div></div>';
    loadDrawstrings().then(_dsRerender);
    return gvLoaderSection('Loading drawstrings');
  }
  const total=allDrawstrings.reduce((s,d)=>s+(d.balance||0),0);
  const low=allDrawstrings.filter(d=>_dsAlertLevel(d).label==='Low').length;
  const sorted=[...allDrawstrings].sort((a,b)=>(a.color||'').localeCompare(b.color||''));
  let rows=sorted.map(d=>{
    const lvl=_dsAlertLevel(d);
    return `<div style="display:flex;align-items:center;gap:12px;padding:11px 4px;border-bottom:1px solid var(--border);flex-wrap:wrap">
      <div style="flex:1;min-width:130px"><div style="font-weight:700;font-size:15px">${_gpEsc(d.color||'—')}</div>
        <div style="font-size:12px;color:var(--muted)">alert ≤ ${d.threshold||0} m${d.updatedBy?' · '+_gpEsc(d.updatedBy):''}</div></div>
      <div style="text-align:right;min-width:82px"><div style="font-size:19px;font-weight:800;color:${lvl.color}">${(d.balance||0).toFixed(1)} m</div>
        <div style="font-size:11px;color:var(--muted)">≈ ${Math.floor((d.balance||0)/DS_M_PER_UNIT)} units</div>
        <div style="font-size:11px;font-weight:700;color:${lvl.color}">${lvl.label}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        <button class="btn-outline" style="font-size:12px;padding:5px 10px;color:var(--accent-success);border-color:var(--accent-success)" onclick="window.dsMove('${d._id}','in')">+ Add</button>
        <button class="btn-outline" style="font-size:12px;padding:5px 10px;color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.dsMove('${d._id}','out')">− Use</button>
        <button class="btn-outline" style="font-size:12px;padding:5px 10px" onclick="window.dsLogView('${d._id}')">Log</button>
        ${_fabCanDelete()?`<button class="btn-outline" style="font-size:12px;padding:5px 9px;color:var(--accent-urgent);border-color:var(--accent-urgent)" title="Delete color" onclick="window.dsDelete('${d._id}')">✕</button>`:''}
      </div>
    </div>`;
  }).join('');
  if(!sorted.length)rows='<div class="empty" style="padding:24px;text-align:center">No drawstring colors yet — add one to start tracking.</div>';
  return `<div class="card"><div class="card-title" style="display:flex;justify-content:space-between;align-items:center">Drawstrings <span style="font-weight:400;color:var(--muted);font-size:12px">${allDrawstrings.length} color${allDrawstrings.length===1?'':'s'} · ${total.toFixed(1)} m total${low?` · ${low} low`:''}</span></div>
    <button class="btn-primary" style="background:var(--dark);font-size:13px;padding:7px 14px;margin-bottom:10px" onclick="window.dsNewColor()">+ New color</button>
    <div>${rows}</div>
  </div>
  ${allDrawstringMoves.length?`<div class="card"><div class="card-title">Recent movements</div>${allDrawstringMoves.slice(0,20).map(m=>`<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;padding:6px 0;border-bottom:1px solid var(--border)"><span><strong>${_gpEsc(m.color||'')}</strong> · ${m.type==='in'?'added':'used'}${m.note?' · '+_gpEsc(m.note):''} <span style="color:var(--muted)">${_gpEsc(m.by||'')} · ${m.ts?new Date(m.ts).toLocaleDateString():''}</span></span><span style="font-weight:700;white-space:nowrap;color:${m.type==='in'?'#16a34a':'#dc2626'}">${m.type==='in'?'+':'−'}${(m.qty||0).toFixed(1)} m</span></div>`).join('')}</div>`:''}
  <div style="height:60px"></div>`;
}
window.dsNewColor=function(){
  _fabModal('New drawstring color',`
    <div class="field"><label>Color</label><input id="ds-color" placeholder="e.g. Black" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box"></div>
    <div style="display:flex;gap:8px">
      <div class="field" style="flex:1"><label>Starting stock (m)</label><input id="ds-bal" type="number" min="0" step="0.1" value="0" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box"></div>
      <div class="field" style="flex:1"><label>Low-stock alert ≤ (m)</label><input id="ds-thr" type="number" min="0" step="0.1" value="0" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box"></div>
    </div>
    <button class="btn-primary" style="width:100%;margin-top:12px" onclick="window.dsSaveNew()">Create</button>`);
};
window.dsSaveNew=async function(){
  const color=(document.getElementById('ds-color')?.value||'').trim();
  if(!color)return showToast('Enter a color.',true);
  const key=_dsColorKey(color);
  if(allDrawstrings.some(d=>d._id===key))return showToast('That color already exists.',true);
  const balance=parseFloat(document.getElementById('ds-bal')?.value)||0;
  const threshold=parseFloat(document.getElementById('ds-thr')?.value)||0;
  if(!_fabBusyStart('Saving…'))return;
  try{
    const d0={color,unit:'m',balance,threshold,createdAt:Date.now(),updatedAt:Date.now(),updatedBy:session.name};
    await setDoc(doc(db,'fabric_drawstrings',key),d0);
    allDrawstrings.push({...d0,_id:key});
    if(balance>0)await _dsLog(key,color,'in',balance,'Opening stock');
    showToast('Color added ✓');window._fabModalClose();
  }catch(e){showToast('Save failed: '+e.message,true);}
  _fabBusyEnd();_dsRerender();
};
window.dsMove=function(id,dir){
  const d=allDrawstrings.find(x=>x._id===id);if(!d)return;
  const bal=d.balance||0,isIn=dir==='in';
  window._dsMoveCtx={bal,dir};
  _fabModal(`${isIn?'Add':'Use'} drawstring · ${_gpEsc(d.color)}`,`
    <div style="display:flex;align-items:center;gap:10px;background:var(--soft);border-radius:10px;padding:10px 13px;margin-bottom:14px">
      <div style="flex:1"><div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">Current stock</div>
        <div style="font-size:20px;font-weight:800">${bal.toFixed(1)} m</div></div>
      <div style="text-align:right"><div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">≈ units</div>
        <div style="font-size:20px;font-weight:800">${Math.floor(bal/DS_M_PER_UNIT)}</div></div>
    </div>
    ${isIn?`
    <div class="field" style="margin:0"><label>Meters to add</label>
      <input id="ds-qty" type="number" min="0" step="0.1" placeholder="0" oninput="window._dsPreview()" style="width:100%;padding:12px;border:1px solid var(--border);border-radius:9px;box-sizing:border-box;font-size:20px;font-weight:700;text-align:center"></div>
    <div style="font-size:12px;color:var(--muted);margin-top:6px">Enter the length of dyed dori received.</div>`:`
    <div style="display:flex;align-items:flex-end;gap:10px">
      <div class="field" style="flex:1;margin:0"><label>Units (pieces)</label>
        <input id="ds-units" type="number" min="0" step="1" placeholder="0" oninput="window._dsUnitsToM()" style="width:100%;padding:11px;border:1px solid var(--border);border-radius:9px;box-sizing:border-box;font-size:19px;font-weight:700;text-align:center"></div>
      <div style="font-size:16px;font-weight:700;color:var(--muted);padding-bottom:12px;white-space:nowrap">×1.5 =</div>
      <div class="field" style="flex:1;margin:0"><label>Meters</label>
        <input id="ds-qty" type="number" min="0" step="0.1" placeholder="0" oninput="window._dsMToUnits()" style="width:100%;padding:11px;border:1px solid var(--border);border-radius:9px;box-sizing:border-box;font-size:19px;font-weight:700;text-align:center"></div>
    </div>
    <div style="font-size:12px;color:var(--muted);margin-top:6px">1 unit = ${DS_M_PER_UNIT} m of dori — type either box and the other fills in.</div>`}
    <div id="ds-preview" style="font-size:13.5px;font-weight:700;margin-top:11px;padding:9px 12px;border-radius:8px;background:${isIn?'#f0fdf4':'#fef2f2'};color:${isIn?'#065f46':'#991b1b'}">New balance: ${bal.toFixed(1)} m · ≈ ${Math.floor(bal/DS_M_PER_UNIT)} units</div>
    <div class="field" style="margin-top:12px"><label>Note (optional)</label><input id="ds-note" placeholder="${isIn?'e.g. dyed with PO 536':'e.g. PO 536 trousers'}" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box"></div>
    <button class="btn-primary" style="width:100%;margin-top:12px;background:${isIn?'#16a34a':'#dc2626'}" onclick="window.dsDoMove('${id}','${dir}')">${isIn?'Add to stock':'Use from stock'}</button>`);
};
// Dori converter: units × 1.5 = meters. Two-way so either field drives the other.
window._dsUnitsToM=function(){
  const u=parseFloat(document.getElementById('ds-units')?.value);
  const q=document.getElementById('ds-qty');
  if(q)q.value=(!isNaN(u)&&u>0)?parseFloat((u*DS_M_PER_UNIT).toFixed(2)):'';
  window._dsPreview();
};
window._dsMToUnits=function(){
  const m=parseFloat(document.getElementById('ds-qty')?.value);
  const u=document.getElementById('ds-units');
  if(u&&document.activeElement!==u)u.value=(!isNaN(m)&&m>0)?parseFloat((m/DS_M_PER_UNIT).toFixed(2)):'';
  window._dsPreview();
};
window._dsPreview=function(){
  const el=document.getElementById('ds-preview'),ctx=window._dsMoveCtx;if(!el||!ctx)return;
  const q=parseFloat(document.getElementById('ds-qty')?.value)||0;
  const nb=ctx.bal+(ctx.dir==='in'?q:-q);
  const short=ctx.dir==='out'&&nb<0;
  el.textContent=`New balance: ${nb.toFixed(1)} m · ≈ ${Math.floor(Math.max(0,nb)/DS_M_PER_UNIT)} units${short?' — over stock!':''}`;
};
// Per-color movement log (in + out), with in/out/balance totals.
window.dsLogView=function(id){
  const d=allDrawstrings.find(x=>x._id===id);if(!d)return;
  const moves=allDrawstringMoves.filter(m=>(m.colorKey||_dsColorKey(m.color))===id).sort((a,b)=>(b.ts||0)-(a.ts||0));
  const tin=moves.filter(m=>m.type==='in').reduce((s,m)=>s+(m.qty||0),0);
  const tout=moves.filter(m=>m.type==='out').reduce((s,m)=>s+(m.qty||0),0);
  const rows=moves.length?moves.map(m=>{
    const isIn=m.type==='in',c=isIn?'#16a34a':'#dc2626';
    const noteClean=(m.note||'').replace(new RegExp('\\s*·?\\s*'+(m.units||0)+' units$'),'').trim();
    return`<div style="display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--border)">
      <div style="min-width:0"><span style="font-weight:700;color:${c}">${isIn?'Added':'Used'}</span>${m.units?`<span style="color:var(--muted)"> · ${m.units} units</span>`:''}${noteClean?`<span style="color:var(--muted)"> · ${_gpEsc(noteClean)}</span>`:''}
        <div style="font-size:11px;color:var(--muted);margin-top:1px">${_gpEsc(m.by||'—')} · ${m.ts?new Date(m.ts).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):''}</div></div>
      <div style="font-weight:800;white-space:nowrap;color:${c}">${isIn?'+':'−'}${(m.qty||0).toFixed(1)} m</div>
    </div>`;}).join(''):'<div class="empty" style="padding:18px;text-align:center">No movements recorded yet.</div>';
  _fabModal(`Log · ${_gpEsc(d.color)}`,`
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <div style="flex:1;background:var(--accent-success-soft);border-radius:9px;padding:9px 11px"><div style="font-size:11px;color:var(--accent-success);text-transform:uppercase;letter-spacing:.04em">Total in</div><div style="font-size:17px;font-weight:800;color:var(--accent-success)">+${tin.toFixed(1)} m</div></div>
      <div style="flex:1;background:var(--accent-urgent-soft);border-radius:9px;padding:9px 11px"><div style="font-size:11px;color:var(--accent-urgent);text-transform:uppercase;letter-spacing:.04em">Total out</div><div style="font-size:17px;font-weight:800;color:var(--accent-urgent)">−${tout.toFixed(1)} m</div></div>
      <div style="flex:1;background:var(--soft);border-radius:9px;padding:9px 11px"><div style="font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Balance</div><div style="font-size:17px;font-weight:800">${(d.balance||0).toFixed(1)} m</div></div>
    </div>
    <div style="max-height:44vh;overflow-y:auto">${rows}</div>`);
};
window.dsDoMove=async function(id,dir){
  const d=allDrawstrings.find(x=>x._id===id);if(!d)return;
  const qty=parseFloat(document.getElementById('ds-qty')?.value)||0;
  const units=parseFloat(document.getElementById('ds-units')?.value)||0;
  const note=(document.getElementById('ds-note')?.value||'').trim();
  if(qty<=0)return showToast(dir==='in'?'Enter meters to add.':'Enter units or meters.',true);
  if(dir==='out'&&qty>(d.balance||0)&&!confirm(`Only ${(d.balance||0).toFixed(1)} m in stock. Use ${qty} m anyway?`))return;
  if(!_fabBusyStart('Saving…'))return;
  try{
    const nb=parseFloat(((d.balance||0)+(dir==='in'?qty:-qty)).toFixed(2));
    await updateDoc(doc(db,'fabric_drawstrings',id),{balance:nb,updatedAt:Date.now(),updatedBy:session.name});
    d.balance=nb;d.updatedBy=session.name;
    await _dsLog(id,d.color,dir,qty,units?`${note?note+' · ':''}${units} units`.trim():note,units);
    showToast(`${dir==='in'?'Added':'Used'} ${qty} m${units?` (${units} units)`:''} ✓`);window._fabModalClose();
  }catch(e){showToast('Save failed: '+e.message,true);}
  _fabBusyEnd();_dsRerender();
};
window.dsDelete=async function(id){
  if(!_fabCanDelete())return showToast('Owners only.',true);
  if(!confirm('Delete this drawstring color?'))return;
  if(!_fabBusyStart('Deleting…'))return;
  try{await deleteDoc(doc(db,'fabric_drawstrings',id));allDrawstrings=allDrawstrings.filter(x=>x._id!==id);showToast('Deleted ✓');window._fabModalClose();}
  catch(e){showToast('Delete failed: '+e.message,true);}
  _fabBusyEnd();_dsRerender();
};

// Compact rib + drawstring low-stock summary for the Dashboard. Self-contained
// so the dashboard (embellishments.js) only needs a one-line hook. Lazy-loads
// drawstrings once, then re-renders the dashboard.
function fabTrimAlertsCard(){
  if(!(session&&(['owner','manager'].includes(session.role)||session.canFabric)))return '';
  if(!_dsLoaded&&!_dsLoadErr){loadDrawstrings().then(()=>{if(typeof currentPage!=='undefined'&&currentPage==='dashboard'){if(document.getElementById('main-content')&&typeof renderPage==='function')renderPage('dashboard');}});}
  const ribs=(allFabricInventory||[]).filter(s=>/rib/i.test(s.fabType||''));
  const ribLow=ribs.filter(s=>(s.totalWeight||0)>0&&_fabAlertLevel(s).label!=='OK');
  const ribOut=ribs.filter(s=>(s.totalWeight||0)<=0);
  const dsLow=(allDrawstrings||[]).filter(d=>_dsAlertLevel(d).label==='Low');
  const dsOut=(allDrawstrings||[]).filter(d=>(d.balance||0)<=0);
  const n=ribLow.length+ribOut.length+dsLow.length+dsOut.length;
  if(!n)return '';
  const chip=(html,border,bg)=>`<span onclick="window.showPage('fabric-inventory')" style="cursor:pointer;font-size:12px;background:${bg};border:1px solid ${border};border-radius:8px;padding:3px 9px;white-space:nowrap">${html}</span>`;
  const ribChips=[...ribLow.map(s=>chip(`<strong>${_gpEsc(s.fabType)} ${_gpEsc(s.color)}</strong> · ${(s.totalWeight||0).toFixed(1)}kg <span style="color:${_fabAlertLevel(s).color};font-weight:700">${_fabAlertLevel(s).label}</span>`,'#fca5a5','#fef2f2')),
    ...ribOut.map(s=>chip(`<strong>${_gpEsc(s.fabType)} ${_gpEsc(s.color)}</strong> <span style="color:var(--muted);font-weight:700">Out</span>`,'#e5e7eb','#f9fafb'))];
  const dsChips=[...dsLow.map(d=>chip(`Drawstring <strong>${_gpEsc(d.color)}</strong> · ${(d.balance||0).toFixed(1)}m <span style="color:var(--accent-urgent);font-weight:700">Low</span>`,'#f5e1a4','#fffbeb')),
    ...dsOut.map(d=>chip(`Drawstring <strong>${_gpEsc(d.color)}</strong> <span style="color:var(--muted);font-weight:700">Out</span>`,'#e5e7eb','#f9fafb'))];
  return `<div style="background:var(--surface);border:1px solid var(--accent-urgent);border-radius:10px;padding:12px 14px;margin-bottom:16px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
      <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--accent-urgent)">⚠ Rib &amp; drawstring — low / out (${n})</div>
      <button class="btn-outline" style="font-size:12px;padding:4px 10px" onclick="window.showPage('fabric-inventory')">Fabric Inventory →</button>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">${ribChips.join('')}${dsChips.join('')}</div>
  </div>`;
}

// PO flow redesign, Phase 2: a flow:2 PO's fabric is entered on the PO document itself (one gate pass per PO, made when the PO goes live),
// so this tab never issues to one. A legacy PO (no `flow`) is never matched here. Matches by the PO key ('125' and 'PO-125' agree).
const _FAB_FLOW2_MSG='This PO is entered on the PO document, not here.';
function _fabPoIsFlow2(po){
  const t=String(po==null?'':po).trim();if(!t)return false;
  const k=typeof phPoKey==='function'?phPoKey(t):null;
  return((typeof allPOs!=='undefined'&&allPOs)||[]).some(p=>p&&p.flow===2&&(String(p.id)===t||(k!==null&&phPoKey(p.id)===k)));
}
// Phase 6: the same question, asked of the SERVER when the page's PO list does not hold the PO (a second device made it a minute ago).
// true = a flow:2 PO; false = not one (or no such PO); null = could not be read (the caller refuses: nothing may be written on a guess).
async function _fabPoIsFlow2Fresh(po){
  const t=String(po==null?'':po).trim();if(!t)return false;
  if(_fabPoIsFlow2(t))return true;
  const k=typeof phPoKey==='function'?phPoKey(t):null;
  const mem=((typeof allPOs!=='undefined'&&allPOs)||[]).some(p=>p&&(String(p.id)===t||(k!==null&&phPoKey(p.id)===k)));
  if(mem)return false;            // known and not flow:2 (flow never changes once a PO exists)
  if(k===null)return false;       // not a PO number at all (free text): nothing to look up
  try{
    const sn=await getDoc(doc(db,'pos',k));
    if(sn&&sn.metadata&&sn.metadata.fromCache===true)return null;
    return !!(sn&&sn.exists()&&(sn.data()||{}).flow===2);
  }catch(e){return null;}
}
function renderFabricIssueTab(){
  const stocks=allFabricInventory.filter(s=>(s.rolls||[]).some(r=>['in_stock','reserved'].includes(r.status||'in_stock')));
  const pos=((typeof allPOs!=='undefined'&&allPOs)||[]).filter(p=>p.poStatus!=='cancelled'&&p.flow!==2);   // flow:2 POs are not offered (their fabric is entered on the PO)
  return`<div class="card"><div class="card-title">Issue fabric to production</div>
    <div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Production Order (PO) *</label>
        <input id="fab-iss-po" list="fab-iss-po-list" placeholder="Type or pick a PO number…" autocomplete="off" onchange="window.fabIssuePoChange()" oninput="window.fabIssuePoChange()">
        <datalist id="fab-iss-po-list">${pos.map(p=>`<option value="${_gpEsc(p.id)}">${_gpEsc(p.name||'')}${p.code?` · ${_gpEsc(p.code)}`:''}${p.fabric?` · ${_gpEsc(p.fabric)}`:''}</option>`).join('')}</datalist>
        <div style="font-size:11px;color:var(--muted);margin-top:3px">Fabric is issued to the factory against this PO. Issuer, date &amp; time are recorded automatically.</div>
      </div>
      <div class="field" style="position:relative"><label>Article name *</label>
        <input id="fab-iss-article" placeholder="Type to search product name or code…" autocomplete="off"
          oninput="window.fabIssueProdSearch(this.value)" onfocus="window.fabIssueProdSearch(this.value)" onblur="setTimeout(()=>window.fabIssueProdHide(),200)">
        <div id="fab-iss-prod-drop" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:300;background:var(--surface);border:1px solid var(--border);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.13);max-height:240px;overflow-y:auto;margin-top:3px"></div>
      </div>
      <div class="field"><label>Article code *</label>
        <input id="fab-iss-code" placeholder="Auto-filled from product (editable)" autocomplete="off"></div>
    </div>
  </div>
  <div class="card"><div class="card-title">Cutting <span style="font-weight:400;color:var(--muted);font-size:12px">quantity after cutting · one number per bundle (e.g. 9-8-6-7)</span></div>
    <div class="field" style="max-width:280px"><label>Cutting master *</label>
      <select id="fab-iss-cutmaster" data-prev="" onchange="window.fabCutMasterChange(this)" style="width:100%;font-size:16px;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box">
        ${_fabCutMasterOptions('')}
      </select>
    </div>
    <div id="fab-iss-sizes" style="margin-top:12px"></div>
    <button type="button" class="btn-outline" style="font-size:13px;padding:6px 12px;margin-top:8px" onclick="window.fabIssueAddSize()">+ Add size</button>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px">
      <div class="field" style="flex:1;min-width:120px;margin:0"><label>Total quantity cut</label>
        <div id="fab-iss-totalqty" style="font-size:21px;font-weight:800;padding:8px 0">0 pcs</div></div>
      <div class="field" style="flex:1;min-width:120px;margin:0"><label>Total bundles</label>
        <div id="fab-iss-totbundles" style="font-size:21px;font-weight:800;padding:8px 0">0</div></div>
      <div class="field" style="flex:1;min-width:120px;margin:0"><label>Fabric used (rolls)</label>
        <div id="fab-iss-fabused" style="font-size:21px;font-weight:800;padding:8px 0">—</div></div>
      <div class="field" style="flex:1;min-width:120px;margin:0"><label>Avg / unit (auto)</label>
        <div id="fab-iss-avg" style="font-size:21px;font-weight:800;padding:8px 0">—</div></div>
    </div>
    <div style="font-size:12px;color:var(--muted);margin-top:2px">Avg = fabric used ÷ pieces cut, from the rolls you pick below.</div>
  </div>
  <div class="card"><div class="card-title">Pick rolls <span style="font-weight:400;color:var(--muted);font-size:12px">scan or select — one or more fabrics (e.g. 2-tone: light + dark)</span></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px">
      <div class="field" style="flex:1;min-width:200px;margin:0"><label>Scan roll barcode</label>
        <input id="fab-iss-scan" placeholder="Scan or type roll code, press Enter" autocomplete="off" onkeydown="if(event.key==='Enter'||(event.key==='Tab'&&this.value.trim())){event.preventDefault();window.fabIssueScan();}">
      </div>
      <div class="field" style="flex:1;min-width:200px;margin:0"><label>…or pick a fabric</label>
        <select id="fab-iss-stock" onchange="window.fabIssuePickStock()">
          <option value="">Select fabric…</option>
          ${stocks.map(s=>`<option value="${s._id}">${_gpEsc(s.fabType)} · ${s.gsm||0}gsm · ${_gpEsc(s.color)} — ${s.rollsCount||0} avail${s.reservedCount?` · ${s.reservedCount} reserved`:''}</option>`).join('')}
        </select>
      </div>
    </div>
    <div id="fab-iss-checklist"></div>
    <div id="fab-iss-selected" style="margin-top:10px"></div>
  </div>
  <div class="card"><div class="card-title">Rib — matching color <span style="font-weight:400;color:var(--muted);font-size:12px">≈ 4% of fabric weight · issued together (optional)</span></div>
    <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px">
      <div class="field" style="margin:0"><label>Rib %</label><input id="fab-rib-pct" type="number" min="0" step="0.5" value="4" oninput="window.fabRibRecalc()" style="width:82px;font-size:16px;padding:9px 10px"></div>
      <div class="field" style="margin:0"><label>Rib needed</label><div id="fab-rib-need" style="font-size:21px;font-weight:800;padding:6px 0">—</div></div>
      <div class="field" style="margin:0"><label>Rib picked</label><div id="fab-rib-picked" style="font-size:21px;font-weight:800;padding:6px 0">—</div></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px">
      <div class="field" style="flex:1;min-width:200px;margin:0"><label>Scan rib roll</label>
        <input id="fab-rib-scan" placeholder="Scan or type rib roll code" autocomplete="off" onkeydown="if(event.key==='Enter'||(event.key==='Tab'&&this.value.trim())){event.preventDefault();window.fabRibScan();}"></div>
      <div class="field" style="flex:1;min-width:200px;margin:0"><label>…or pick rib fabric</label>
        <select id="fab-rib-stock" onchange="window.fabRibPickStock()"><option value="">Select rib…</option></select></div>
    </div>
    <div id="fab-rib-checklist"></div>
    <div id="fab-rib-selected" style="margin-top:10px"></div>
  </div>
  <button class="btn-primary" onclick="window.submitFabricIssue()">Issue Fabric</button>
  <div style="height:80px"></div>`;
}

// Partial roll usage: a roll can be issued at less than its full weight when
// production only consumes part of it — the balance is minted back into stock as
// a remnant roll. A leftover below this cutoff (in the fabric's unit — kg, or m
// for meter-based suppliers) is treated as scrap: the whole roll is issued and
// no remnant is created, so tiny slivers don't clutter the stock list.
const FAB_REMNANT_MIN=1;
function _fabIssueSafeId(code){return String(code||'').replace(/[^a-z0-9]/gi,'_');}
// Clamp a roll's user-entered "used" weight to [0, full].
function _fabRollUse(r){const full=r.weight||0;const u=(r.useWeight==null?full:r.useWeight);return Math.max(0,Math.min(u,full));}
// Weight that actually LEAVES stock for this roll: the used amount when a real
// remnant will be minted, otherwise the whole roll (scrap rounded into usage).
function _fabRollIssuedWeight(r){const full=r.weight||0;const use=_fabRollUse(r);const leftover=parseFloat((full-use).toFixed(2));return leftover>=FAB_REMNANT_MIN?use:full;}
// Leftover that will be minted as a remnant (0 when below the scrap cutoff).
function _fabRollRemnant(r){const full=r.weight||0;const leftover=parseFloat((full-_fabRollUse(r)).toFixed(2));return leftover>=FAB_REMNANT_MIN?leftover:0;}

// ── Rib picker for the issue form (matching-color rib, issued with the fabric) ──
let _fabRibRolls=[],_fabRibKey=null;
function _fabRibStocks(){return allFabricInventory.filter(s=>/rib/i.test(s.fabType||'')&&(s.rolls||[]).some(r=>['in_stock','reserved'].includes(r.status||'in_stock')));}
// One issue can span MULTIPLE fabrics (2-tone / colour-block garments). Group
// the picked rolls by fabric combo; the first group is the "primary" fabric.
function _fabIssueGroups(){
  const map=new Map();
  for(const r of _fabIssueRolls){
    const k=r.key||_fabIssueKey;if(!k)continue;
    if(!map.has(k))map.set(k,{key:k,fabType:r.fabType,gsm:r.gsm,color:r.color,unit:r.unit||'kg',rolls:[],weight:0});
    const g=map.get(k);g.rolls.push(r);g.weight+=_fabRollIssuedWeight(r);
  }
  return [...map.values()];
}
function _fabIssuePrimaryStock(){const g=_fabIssueGroups()[0];return g?(allFabricInventory.find(x=>x._id===g.key)||null):null;}
function _fabMainStock(){return _fabIssuePrimaryStock()||allFabricInventory.find(x=>x._id===_fabIssueKey)||null;}
function _fabMainWeight(){return _fabIssueRolls.reduce((a,r)=>a+_fabRollIssuedWeight(r),0);}
window.fabRibRecalc=function(){
  const pct=parseFloat(document.getElementById('fab-rib-pct')?.value)||0;
  const need=_fabMainWeight()*pct/100;
  const picked=_fabRibRolls.reduce((a,r)=>a+(r.weight||0),0);
  const ne=document.getElementById('fab-rib-need');if(ne)ne.textContent=need?need.toFixed(2)+' kg':'—';
  const pe=document.getElementById('fab-rib-picked');if(pe){pe.textContent=picked?picked.toFixed(2)+' kg':'—';pe.style.color=(need&&picked&&picked<need*0.9)?'#dc2626':'#111';}
};
function _fabRibRefreshStocks(){
  const sel=document.getElementById('fab-rib-stock');if(!sel)return;
  const main=_fabMainStock();const color=main?main.color:'';
  const ribs=_fabRibStocks();
  const isMatch=s=>color&&_dsColorKey(s.color)===_dsColorKey(color);
  const match=ribs.filter(isMatch),other=ribs.filter(s=>!isMatch(s));
  const opt=s=>`<option value="${s._id}">${_gpEsc(s.fabType)} · ${s.gsm||0}gsm · ${_gpEsc(s.color)} — ${s.rollsCount||0} avail</option>`;
  sel.innerHTML=`<option value="">Select rib…</option>`+(match.length?`<optgroup label="Matching ${_gpEsc(color)||'color'}">${match.map(opt).join('')}</optgroup>`:'')+(other.length?`<optgroup label="Other rib">${other.map(opt).join('')}</optgroup>`:'');
  if(_fabRibKey)sel.value=_fabRibKey;
  else if(match.length===1){sel.value=match[0]._id;window.fabRibPickStock();}
}
window.fabRibScan=function(){const inp=document.getElementById('fab-rib-scan');const code=(inp?.value||'').trim();if(!code)return;_fabRibAdd(code);if(inp){inp.value='';inp.focus();}};
function _fabRibAdd(code){
  const found=_fabFindRoll(code);
  if(!found){showToast('Rib roll '+code+' not found.',true);return;}
  const{stock,roll}=found;
  if(!/rib/i.test(stock.fabType||'')){showToast(roll.rollCode+' is not a rib roll.',true);return;}
  const rc=roll.rollCode,st=roll.status||'in_stock';
  if(st==='issued'){showToast(rc+' is already issued.',true);return;}
  if(st==='returned_supplier'){showToast(rc+' was returned to supplier.',true);return;}
  if(st==='missing'){showToast(rc+' was not found at the roll count. Press Found on it in the Count tab first.',true);return;}
  if(_fabRibRolls.some(r=>r.rollCode===rc)){showToast(rc+' already selected.',true);return;}
  if(_fabRibKey&&_fabRibKey!==stock._id){showToast('All rib must be from one rib fabric. Clear to switch.',true);return;}
  _fabRibKey=stock._id;_fabRibRolls.push({rollCode:rc,weight:roll.weight||0,status:st});
  _fabRibRenderSelected();_fabRibSyncChecklist();window.fabRibRecalc();
}
window.fabRibPickStock=function(){
  const key=document.getElementById('fab-rib-stock')?.value||'';
  const wrap=document.getElementById('fab-rib-checklist');if(!wrap)return;
  if(!key){wrap.innerHTML='';return;}
  if(_fabRibKey&&_fabRibKey!==key){wrap.innerHTML='<div style="font-size:13px;color:var(--accent-urgent);padding:6px">Clear the current rib selection to pick a different rib fabric.</div>';return;}
  const stock=allFabricInventory.find(s=>s._id===key);
  const pickable=(stock?.rolls||[]).filter(r=>['in_stock','reserved'].includes(r.status||'in_stock'));
  if(!pickable.length){wrap.innerHTML='<div style="font-size:13px;color:var(--muted);padding:6px">No available rib rolls.</div>';return;}
  wrap.innerHTML=`<label style="font-size:12px;color:var(--muted)">${pickable.length} rib rolls</label><div style="display:grid;gap:4px;margin-top:4px">${pickable.map(r=>{const sel=_fabRibRolls.some(x=>x.rollCode===r.rollCode);return`<label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:7px;font-size:13px;cursor:pointer"><input type="checkbox" data-roll="${_gpEsc(r.rollCode)}" ${sel?'checked':''} onchange="window.fabRibToggle(this)"><span style="font-weight:700;letter-spacing:.04em">${_gpEsc(r.rollCode)}</span><span style="color:var(--muted)">${r.weight||0} kg</span></label>`;}).join('')}</div>`;
};
function _fabRibSyncChecklist(){if(document.getElementById('fab-rib-stock')?.value)window.fabRibPickStock();}
window.fabRibToggle=function(cb){const code=cb.dataset.roll;if(cb.checked)_fabRibAdd(code);else window.fabRibRemove(code);};
window.fabRibRemove=function(code){_fabRibRolls=_fabRibRolls.filter(r=>r.rollCode!==code);if(!_fabRibRolls.length)_fabRibKey=null;_fabRibRenderSelected();_fabRibSyncChecklist();window.fabRibRecalc();};
function _fabRibRenderSelected(){
  const el=document.getElementById('fab-rib-selected');if(!el)return;
  if(!_fabRibRolls.length){el.innerHTML='';return;}
  const stock=allFabricInventory.find(s=>s._id===_fabRibKey);
  const total=_fabRibRolls.reduce((s,r)=>s+(r.weight||0),0);
  el.innerHTML=`<div style="font-size:12px;color:var(--muted);margin-bottom:4px">${stock?`${_gpEsc(stock.fabType)} · ${stock.gsm}gsm · ${_gpEsc(stock.color)}`:''}</div>${_fabRibRolls.map(r=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;border-bottom:1px solid var(--border);font-size:13px"><span style="font-weight:700;letter-spacing:.04em">${_gpEsc(r.rollCode)}</span><span style="display:flex;gap:10px;align-items:center"><span>${r.weight||0} kg</span><button onclick="window.fabRibRemove('${_gpEsc(r.rollCode)}')" style="background:none;border:none;color:var(--accent-urgent);cursor:pointer;font-size:15px">×</button></span></div>`).join('')}<div style="display:flex;justify-content:space-between;padding:8px;margin-top:6px;background:var(--dark);border-radius:8px;color:var(--on-dark);font-size:14px"><span>${_fabRibRolls.length} rib rolls</span><span style="font-weight:700">${total.toFixed(2)} kg</span></div>`;
}

// Type-to-search the product catalog (same source as New PO) → fills article
// name + code. Free text is still allowed for one-offs not in the catalog.
window.fabIssueProdSearch=function(q){
  const dd=document.getElementById('fab-iss-prod-drop');if(!dd)return;
  const cat=(typeof PRODUCT_CATALOG!=='undefined'&&PRODUCT_CATALOG)||[];
  q=(q||'').toLowerCase().trim();
  if(!q){dd.style.display='none';return;}
  const hits=cat.filter(p=>(p.code||'').toLowerCase().includes(q)||(p.name||'').toLowerCase().includes(q)).slice(0,18);
  if(!hits.length){dd.innerHTML='<div style="padding:10px 12px;font-size:13px;color:var(--muted)">No catalog match — you can still type any name/code to use as-is</div>';dd.style.display='block';return;}
  dd.innerHTML=hits.map(p=>`<div class="prod-opt" data-code="${_gpEsc(p.code||'')}" data-name="${_gpEsc(p.name||'')}" style="padding:10px 12px;cursor:pointer;font-size:14px;border-bottom:1px solid #f3f4f6;display:flex;gap:10px;align-items:baseline"><span style="font-weight:700;color:var(--dark);min-width:84px;font-size:13px">${_gpEsc(p.code||'')}</span><span style="color:var(--text)">${_gpEsc(p.name||'')}</span></div>`).join('');
  dd.style.display='block';
  dd.querySelectorAll('.prod-opt').forEach(el=>el.addEventListener('mousedown',e=>{
    e.preventDefault();
    const a=document.getElementById('fab-iss-article');if(a)a.value=el.getAttribute('data-name')||'';
    const c=document.getElementById('fab-iss-code');if(c)c.value=el.getAttribute('data-code')||'';
    dd.style.display='none';
  }));
};
window.fabIssueProdHide=function(){const dd=document.getElementById('fab-iss-prod-drop');if(dd)dd.style.display='none';};

// Prefill article name/code from the chosen PO (only when there is a match).
window.fabIssuePoChange=function(){
  const po=(document.getElementById('fab-iss-po')?.value||'').trim();
  if(_fabPoIsFlow2(po)){showToast(_FAB_FLOW2_MSG,true);return;}
  const p=(typeof allPOs!=='undefined'&&allPOs||[]).find(x=>String(x.id)===po);
  if(!p)return;
  const nm=document.getElementById('fab-iss-article'); if(nm)nm.value=p.name||nm.value;
  const cd=document.getElementById('fab-iss-code');    if(cd)cd.value=p.code||cd.value;
};

// ── Cutting-plan size rows ──
// A size's bundles are entered as separated numbers (e.g. "9-8-6-7"); parse to
// an array of piece counts. Qty = sum, bundle count = length.
function _fabParseBundles(str){return String(str==null?'':str).split(/[^0-9.]+/).map(x=>parseFloat(x)).filter(x=>!isNaN(x)&&x>0);}
function _fabIssueSyncSizesFromDOM(){
  const rows=document.querySelectorAll('#fab-iss-sizes .fis-row');
  if(!rows.length)return;
  _fabIssueSizes=Array.from(rows).map(r=>({
    size:r.querySelector('.fis-size')?.value||'',
    bundles:r.querySelector('.fis-bundles')?.value||''
  }));
}
function _fabIssueRenderSizes(){
  const el=document.getElementById('fab-iss-sizes'); if(!el)return;
  if(!_fabIssueSizes.length)_fabIssueSizes=[{size:'',bundles:''}];
  el.innerHTML=`<div style="display:grid;grid-template-columns:1fr 2.2fr .8fr .9fr 28px;gap:8px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);padding:0 2px 6px">
      <span>Size</span><span>Bundles (e.g. 9-8-6-7)</span><span style="text-align:center"># Bundles</span><span style="text-align:right">Qty</span><span></span>
    </div>`+
    _fabIssueSizes.map((s,i)=>{
      const arr=_fabParseBundles(s.bundles);const q=arr.reduce((a,b)=>a+b,0);
      return`<div class="fis-row" style="display:grid;grid-template-columns:1fr 2.2fr .8fr .9fr 28px;gap:8px;align-items:center;margin-bottom:8px">
        <input class="fis-size" value="${_gpEsc(s.size)}" placeholder="e.g. M" oninput="window.fabIssueRecalc()" style="margin:0;font-size:16px;padding:9px 10px">
        <input class="fis-bundles" value="${_gpEsc(s.bundles)}" placeholder="9-8-6-7" oninput="window.fabIssueRecalc()" style="margin:0;font-size:16px;padding:9px 10px">
        <span class="fis-nb" style="text-align:center;font-weight:700;font-size:15px;color:var(--muted)">${arr.length||'—'}</span>
        <span class="fis-qty" style="text-align:right;font-weight:800;font-size:17px">${q?q.toLocaleString():'—'}</span>
        <button type="button" onclick="window.fabIssueRemoveSize(${i})" title="Remove" style="background:none;border:none;color:var(--accent-urgent);cursor:pointer;font-size:21px;padding:0;line-height:1">×</button>
      </div>`;
    }).join('');
  window.fabIssueRecalc();
}
window.fabIssueAddSize=function(){_fabIssueSyncSizesFromDOM();_fabIssueSizes.push({size:'',bundles:''});_fabIssueRenderSizes();};
window.fabIssueRemoveSize=function(i){_fabIssueSyncSizesFromDOM();_fabIssueSizes.splice(i,1);if(!_fabIssueSizes.length)_fabIssueSizes=[{size:'',bundles:''}];_fabIssueRenderSizes();};

// Recompute per-row qty + bundle count, totals, and the AUTO avg consumption
// (fabric used by the picked rolls ÷ pieces cut). No re-render → keeps focus.
window.fabIssueRecalc=function(){
  let total=0,totBundles=0;
  document.querySelectorAll('#fab-iss-sizes .fis-row').forEach(r=>{
    const arr=_fabParseBundles(r.querySelector('.fis-bundles')?.value);
    const q=arr.reduce((a,b)=>a+b,0); total+=q; totBundles+=arr.length;
    const qc=r.querySelector('.fis-qty'); if(qc)qc.textContent=q?q.toLocaleString():'—';
    const nc=r.querySelector('.fis-nb'); if(nc)nc.textContent=arr.length||'—';
  });
  const stock=_fabMainStock();
  const unit=stock?.unit||'kg';
  const used=_fabIssueRolls.reduce((s,r)=>s+_fabRollIssuedWeight(r),0);
  const avg=total>0?used/total:0;
  const tq=document.getElementById('fab-iss-totalqty'); if(tq)tq.textContent=total.toLocaleString()+' pcs';
  const tb=document.getElementById('fab-iss-totbundles'); if(tb)tb.textContent=totBundles.toLocaleString();
  const fu=document.getElementById('fab-iss-fabused'); if(fu)fu.textContent=used?used.toFixed(2)+' '+unit:'—';
  const av=document.getElementById('fab-iss-avg'); if(av)av.textContent=avg?avg.toFixed(3)+' '+unit:'—';
}

window.fabIssueScan=function(){
  const inp=document.getElementById('fab-iss-scan');
  const code=(inp?.value||'').trim();
  if(!code)return;
  _fabIssueAdd(code);
  if(inp){inp.value='';inp.focus();}
};

function _fabIssueAdd(code){
  const found=_fabFindRoll(code);
  if(!found){showToast('Roll '+code+' not found.',true);return;}
  const{stock,roll}=found;
  const rc=roll.rollCode;   // canonical stored code — ignore scanned-in case/spacing
  const st=roll.status||'in_stock';
  if(st==='issued'){showToast(rc+' is already issued.',true);return;}
  if(st==='returned_supplier'){showToast(rc+' was returned to supplier.',true);return;}
  if(st==='missing'){showToast(rc+' was not found at the roll count. Press Found on it in the Count tab first.',true);return;}
  if(_fabIssueRolls.some(r=>r.rollCode===rc)){showToast(rc+' already selected.',true);return;}
  const po=document.getElementById('fab-iss-po')?.value||'';
  // Hard gates (must explicitly confirm) instead of silent "issuing anyway".
  if(st==='reserved'&&roll.reservedPO&&po&&roll.reservedPO!==po){
    if(!confirm(`${rc} is reserved for ${roll.reservedPO}, not ${po}. Issue it anyway?`))return;
  }
  if(!roll.qcPassed){
    if(!confirm(`${rc} has NOT passed QC. Issue it anyway?`))return;
  }
  _fabIssueKey=stock._id;
  _fabIssueRolls.push({rollCode:rc,weight:roll.weight||0,useWeight:roll.weight||0,status:st,key:stock._id,fabType:stock.fabType,gsm:stock.gsm,color:stock.color,unit:stock.unit||'kg'});
  _fabIssueRenderSelected();_fabIssueSyncChecklist();
}

window.fabIssuePickStock=function(){
  const key=document.getElementById('fab-iss-stock')?.value||'';
  const wrap=document.getElementById('fab-iss-checklist');
  if(!wrap)return;
  if(!key){wrap.innerHTML='';return;}
  const stock=allFabricInventory.find(s=>s._id===key);
  const pickable=(stock?.rolls||[]).filter(r=>['in_stock','reserved'].includes(r.status||'in_stock'));
  if(!pickable.length){wrap.innerHTML='<div style="font-size:13px;color:var(--muted);padding:6px">No available rolls.</div>';return;}
  wrap.innerHTML=`<label style="font-size:12px;color:var(--muted)">${pickable.length} available rolls</label>
    <div style="display:grid;gap:4px;margin-top:4px">${pickable.map(r=>{
      const sel=_fabIssueRolls.some(x=>x.rollCode===r.rollCode);
      const resv=r.status==='reserved';
      return`<label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:7px;font-size:13px;cursor:pointer">
        <input type="checkbox" data-roll="${_gpEsc(r.rollCode)}" ${sel?'checked':''} onchange="window.fabIssueToggle(this)">
        <span style="font-weight:700;letter-spacing:.04em">${_gpEsc(r.rollCode)}</span>
        <span style="color:var(--muted)">${r.weight||0} ${r.unit||stock.unit||'kg'}</span>
        ${resv?`<span style="color:var(--amber);font-size:11px">reserved ${_gpEsc(r.reservedPO||'')}</span>`:''}
        ${r.qcPassed?'<span style="color:var(--green);font-size:11px">QC ✓</span>':'<span style="color:var(--muted);font-size:11px">no QC</span>'}
      </label>`;
    }).join('')}</div>`;
};

function _fabIssueSyncChecklist(){if(document.getElementById('fab-iss-stock')?.value)window.fabIssuePickStock();}

window.fabIssueToggle=function(cb){
  const code=cb.dataset.roll;
  if(cb.checked)_fabIssueAdd(code);else window.fabIssueRemove(code);
};

window.fabIssueRemove=function(code){
  _fabIssueRolls=_fabIssueRolls.filter(r=>r.rollCode!==code);
  if(!_fabIssueRolls.length)_fabIssueKey=null;
  _fabIssueRenderSelected();_fabIssueSyncChecklist();
};

// Per-roll "used" hint: shows what happens to the roll's balance — nothing
// (whole roll), a remnant kept in stock, or a sub-cutoff scrap counted as used.
function _fabIssueUseHintHtml(r){
  const full=r.weight||0,unit=r.unit||'kg',use=_fabRollUse(r);
  const leftover=parseFloat((full-use).toFixed(2));
  if(use<=0)return '<span style="color:var(--accent-urgent);font-weight:600">Enter the weight used</span>';
  if(leftover<=0)return '<span style="color:var(--muted)">Whole roll issued — nothing kept back.</span>';
  if(leftover<FAB_REMNANT_MIN)return `<span style="color:var(--muted)">Leftover ${leftover} ${unit} is under the ${FAB_REMNANT_MIN} ${unit} scrap cutoff — counted as used, no remnant.</span>`;
  return `<span style="color:var(--amber);font-weight:700">↳ Partial · roll stays in stock, just lighter (${leftover} ${unit} left) · reprint its label</span>`;
}
// Used / kept-in-stock / scrap split bar for a picked roll.
function _fabIssueBarHtml(r){
  const full=r.weight||0;if(full<=0)return '';
  const use=_fabRollUse(r),rem=_fabRollRemnant(r);
  const scrap=Math.max(0,parseFloat((full-use-rem).toFixed(2)));
  const p=x=>Math.max(0,Math.min(100,x/full*100));
  return`<div style="display:flex;height:13px;border-radius:5px;overflow:hidden;border:1px solid var(--border);background:var(--surface)" title="used ${use} · kept in stock ${rem} · scrap ${scrap}">
    <div style="width:${p(use)}%;background:#dc2626"></div>
    <div style="width:${p(rem)}%;background:var(--accent-warning)"></div>
    <div style="width:${p(scrap)}%;background:repeating-linear-gradient(45deg,#e5e7eb,#e5e7eb 3px,#d1d5db 3px,#d1d5db 6px)"></div>
  </div>`;
}
function _fabIssueRenderSelected(){
  const el=document.getElementById('fab-iss-selected');if(!el)return;
  if(!_fabIssueRolls.length){el.innerHTML='<div class="empty" style="padding:10px">No rolls selected yet.</div>';return;}
  const groups=_fabIssueGroups();
  const total=_fabIssueRolls.reduce((s,r)=>s+_fabRollIssuedWeight(r),0);
  const multi=groups.length>1;
  const groupsHtml=groups.map((g,gi)=>{
    const unit=g.unit||'kg';
    return`<div style="border:1px solid var(--border);border-radius:9px;padding:8px 10px;margin-bottom:8px">
      <div style="font-size:12px;font-weight:700;color:var(--text);margin-bottom:6px">${multi?`<span style="color:var(--muted)">Fabric ${gi+1}:</span> `:''}${_gpEsc(g.fabType||'')} · ${g.gsm||0}gsm · ${_gpEsc(g.color||'')}</div>
      ${g.rolls.map(r=>{const sid=_fabIssueSafeId(r.rollCode);const full=r.weight||0;return`<div style="border:1px solid var(--border);border-radius:8px;padding:9px 10px;margin-bottom:7px;background:var(--surface-2)">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:7px">
          <span style="font-weight:700;letter-spacing:.04em;font-size:13.5px">${_gpEsc(r.rollCode)}${r.status==='reserved'?' <span style="color:var(--amber);font-weight:400;font-size:11px">(reserved)</span>':''}</span>
          <button onclick="window.fabIssueRemove('${_gpEsc(r.rollCode)}')" title="Remove roll" style="background:none;border:none;color:var(--accent-urgent);cursor:pointer;font-size:17px;line-height:1">×</button>
        </div>
        <div style="display:flex;align-items:flex-end;gap:9px;flex-wrap:wrap">
          <div style="display:flex;flex-direction:column;gap:3px">
            <label style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">Used by production</label>
            <div style="display:flex;align-items:center;gap:7px">
              <input type="number" min="0" max="${full}" step="0.01" value="${_fabRollUse(r)}" id="fab-use-${sid}" title="Weight used by production" oninput="window.fabIssueSetUse('${_gpEsc(r.rollCode)}')" style="width:96px;padding:8px 10px;border:1px solid var(--dark);border-radius:8px;font-size:17px;font-weight:800;text-align:right;font-family:inherit;background:var(--surface)">
              <span style="font-size:13px;color:var(--muted)">${unit} of <b style="color:var(--text)">${full}</b> ${unit}</span>
              <button type="button" onclick="window.fabIssueUseFull('${_gpEsc(r.rollCode)}')" title="Use the whole roll" style="padding:5px 9px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px;cursor:pointer;font-family:inherit">Full</button>
            </div>
          </div>
        </div>
        <div id="fab-bar-${sid}" style="margin-top:8px">${_fabIssueBarHtml(r)}</div>
        <div id="fab-uh-${sid}" style="font-size:12px;margin-top:5px">${_fabIssueUseHintHtml(r)}</div>
      </div>`;}).join('')}
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);padding-top:3px"><span>${g.rolls.length} roll${g.rolls.length===1?'':'s'}</span><span style="font-weight:700;color:var(--text)" id="fab-gw-${_fabIssueSafeId(g.key)}">${g.weight.toFixed(2)} ${unit} used</span></div>
    </div>`;
  }).join('');
  el.innerHTML=`${groupsHtml}
    <div style="display:flex;justify-content:space-between;padding:8px;background:var(--dark);border-radius:8px;color:var(--on-dark);font-size:14px"><span>${_fabIssueRolls.length} rolls${multi?` · ${groups.length} fabrics`:''}</span><span style="font-weight:700" id="fab-iss-grand">${total.toFixed(2)} kg used</span></div>`;
  if(typeof window.fabIssueRecalc==='function')window.fabIssueRecalc();   // refresh cut totals + avg
  if(typeof _fabRibRefreshStocks==='function'){ if(!_fabRibRolls.length)_fabRibRefreshStocks(); window.fabRibRecalc&&window.fabRibRecalc(); }
}

// Live update when a per-roll "used" weight changes. Deliberately does NOT
// re-render the list (that would drop input focus mid-type) — it patches the
// row's bar + hint, the group + grand totals, and the derived cut/avg + rib.
window.fabIssueSetUse=function(code){
  const r=_fabIssueRolls.find(x=>x.rollCode===code);if(!r)return;
  const sid=_fabIssueSafeId(code);
  const inp=document.getElementById('fab-use-'+sid);
  const v=parseFloat(inp?.value);const full=r.weight||0;
  r.useWeight=isNaN(v)?full:Math.max(0,Math.min(v,full));
  const bar=document.getElementById('fab-bar-'+sid);if(bar)bar.innerHTML=_fabIssueBarHtml(r);
  const uh=document.getElementById('fab-uh-'+sid);if(uh)uh.innerHTML=_fabIssueUseHintHtml(r);
  _fabIssueGroups().forEach(g=>{const gw=document.getElementById('fab-gw-'+_fabIssueSafeId(g.key));if(gw)gw.textContent=g.weight.toFixed(2)+' '+(g.unit||'kg')+' used';});
  const grand=document.getElementById('fab-iss-grand');
  if(grand)grand.textContent=_fabIssueRolls.reduce((s,x)=>s+_fabRollIssuedWeight(x),0).toFixed(2)+' kg used';
  if(typeof window.fabIssueRecalc==='function')window.fabIssueRecalc();
  if(typeof window.fabRibRecalc==='function')window.fabRibRecalc();
};
// "Full" shortcut — reset a roll to whole-roll issue.
window.fabIssueUseFull=function(code){
  const r=_fabIssueRolls.find(x=>x.rollCode===code);if(!r)return;
  r.useWeight=r.weight||0;
  const inp=document.getElementById('fab-use-'+_fabIssueSafeId(code));if(inp)inp.value=r.useWeight;
  window.fabIssueSetUse(code);
};

// ── The issue commit (extracted from submitFabricIssue, behaviour unchanged) ──
// Builds the gate-pass record and takes every fabric's rolls (and the rib) plus the minted GP number in ONE
// _fabInvUpsert transaction. input = everything submitFabricIssue worked out from the screen:
//   {po, articleName, articleCode, dest, date, groups:[{key,stock,rolls,weight,..}], primary (groups[0].stock),
//    rollCodes, fabUnit, fabQty, partialUse, partialRolls, fabrics, ribStock, ribCodes, ribData, sizeBreakdown,
//    cutQty, totalBundles, avgConsumption, consumptionUnit, cutMaster,
//    txReads, txWrites,   // optional passthrough to _fabInvUpsert: extra LIVE reads / writes in the same commit
//    mintCount}           // optional: gate pass numbers to take (default 1); txWrites then writes the documents of mint.more itself
// Returns {gpId, payload, article}. Errors propagate unchanged (the engine's fabric/rolls-unavailable etc.).
async function fabIssueCommit(input){
  const{po,articleName,articleCode,dest,date,groups,primary,rollCodes,fabUnit,fabQty,partialUse,partialRolls,fabrics,ribStock,ribCodes,ribData,sizeBreakdown,cutQty,totalBundles,avgConsumption,consumptionUnit,cutMaster,txReads,txWrites,requireReservedFor,mintCount}=input;
  const article=fabrics.length>1?fabrics.map(f=>`${f.fabType} ${f.gsm||0}gsm ${f.color}`).join(' + '):`${primary.fabType} ${primary.gsm||0}gsm ${primary.color}`;
  // The gate pass IS the fabric-issue registry record. Top-level fabric* keep
  // the PRIMARY (first) fabric for back-compat; fabricQty/fabricUsed are the
  // TOTAL across all fabrics; the full per-fabric split lives in `fabrics`.
  const buildPass=(n,gpId)=>({id:gpId,ts:Date.now(),name:session.name,issuer:session.name,article,articleName,articleCode,spec:`PO ${po} · ${articleCode||articleName} · ${rollCodes.length} rolls${fabrics.length>1?` · ${fabrics.length} fabrics`:''}`,dest,date,gpType:'fabric',poId:po,fabricUnit:fabUnit,fabricQty:fabQty,fabricUsed:fabQty,rollsCount:rollCodes.length,rollCodes,fabricType:primary.fabType,fabricGsm:primary.gsm,fabricColor:primary.color,inventoryKey:primary._id,fabrics,fabricCount:fabrics.length,sizeBreakdown,cutQty,plannedQty:cutQty,totalBundles,avgConsumption,consumptionUnit,cutMaster,partialRolls,partialCount:partialRolls.length,...ribData,boras:'0',items:[],totalUnits:cutQty,totalWeight:_fabUnitNorm(fabUnit)==='kg'?fabQty:0,totalLength:_fabUnitNorm(fabUnit)==='m'?fabQty:0});
  // ONE transaction for the whole issue (and for its GP NUMBER — see mintDoc below): every fabric combo's roll take, the
  // matching rib and the gate-pass doc commit together or not at all. The first
  // combo is the engine's own bucket and carries the gate pass (mintDoc);
  // the others ride in moreBuckets. A roll that is gone from ANY of them aborts
  // everything — nothing is consumed, no pass is written — and the error names
  // every roll that was unavailable. (tolerateMissing is never used on an issue.)
  const buckets=groups.map(g=>({fabType:g.stock.fabType,gsm:g.stock.gsm,color:g.stock.color,unit:g.stock.unit||fabUnit,removeRollCodes:g.rolls.map(r=>r.rollCode),partialUse,reservePO:po,note:`Issued to factory for ${po} by ${session.name}`}));
  // The rib is one more bucket — unless it is the SAME inventory doc as a fabric
  // above (then its rolls simply join that bucket: one doc can only be read once).
  if(ribStock&&ribCodes.length){
    const ribHit=buckets.find(b=>_fabInvKey(b.fabType,b.gsm,b.color)===_fabInvKey(ribStock.fabType,ribStock.gsm,ribStock.color));
    if(ribHit)ribHit.removeRollCodes=[...new Set([...ribHit.removeRollCodes,...ribCodes])];
    else buckets.push({fabType:ribStock.fabType,gsm:ribStock.gsm,color:ribStock.color,unit:ribStock.unit||'kg',removeRollCodes:ribCodes,reservePO:po,note:`Rib issued with ${article} for ${po}`});
  }
  // PO flow Phase 3: a flow:2 make-live passes the PO id, and every roll must then be HELD for exactly that PO (the engine refuses
  // an in-stock roll or one held for another PO). Absent (every legacy caller), the buckets are unchanged.
  if(requireReservedFor)buckets.forEach(b=>{b.requireReservedFor=requireReservedFor;});
  const [mainBucket,...moreBuckets]=buckets;
  // The GP number is minted INSIDE that transaction (mintDoc → mintNextIdInTx,
  // js/shared.js), floored at the highest GP on file: a roll that is gone, a
  // refused write or no connection leaves counters/main exactly as it was. It
  // used to come from getNextId('gatepasses') first, which burned a number on
  // every refused issue.
  const floor=await _gpFloorNow();
  const done=await _fabInvUpsert({...mainBucket,moreBuckets,sourceCol:'gatepasses',mintDoc:{field:'gatepasses',collection:'gatepasses',floor,count:mintCount,idFor:_gpIdFor,build:buildPass},txReads,txWrites});
  const gpId=done.minted.id,payload=done.minted.record;
  return{gpId,payload,article};
}

window.submitFabricIssue=async function(){
  const po=(document.getElementById('fab-iss-po')?.value||'').trim();
  const articleName=(document.getElementById('fab-iss-article')?.value||'').trim();
  const articleCode=(document.getElementById('fab-iss-code')?.value||'').trim();
  const dest='Factory';                                  // issued to production, not a vendor
  const date=_fabToday();                                // auto date — the PKT day, never the UTC one
  if(!po){showToast('Enter or pick a PO (required).',true);return;}
  if(_fabPoIsFlow2(po)){showToast(_FAB_FLOW2_MSG,true);return;}   // flow:2: refused before any read or write; fabIssueCommit never runs from here
  {const fr=await _fabPoIsFlow2Fresh(po);if(fr!==false){showToast(fr===true?_FAB_FLOW2_MSG:'Could not check this PO on the server, so nothing was issued. Check the connection and try again.',true);return;}}   // Phase 6: not only the page's copy
  if(!articleName){showToast('Enter the article name.',true);return;}
  if(!articleCode){showToast('Enter the article code.',true);return;}
  if(!_fabIssueRolls.length){showToast('Select at least one roll.',true);return;}
  // An issue can span MULTIPLE fabrics (2-tone / colour-block). Group the
  // picked rolls by fabric combo; groups[0] is the primary fabric.
  const groups=_fabIssueGroups().map(g=>({...g,stock:allFabricInventory.find(s=>s._id===g.key)})).filter(g=>g.stock);
  if(!groups.length){showToast('Fabric stock not found.',true);return;}
  const primary=groups[0].stock;
  // Cutting: per size, the actual pieces cut per bundle (e.g. "9-8-6-7").
  _fabIssueSyncSizesFromDOM();
  const sizeBreakdown=_fabIssueSizes
    .map(s=>({size:(s.size||'').trim(),bundles:_fabParseBundles(s.bundles)}))
    .filter(s=>s.size||s.bundles.length)
    .map(s=>({...s,bundleCount:s.bundles.length,qty:s.bundles.reduce((a,b)=>a+b,0)}));
  const cutQty=sizeBreakdown.reduce((n,s)=>n+s.qty,0);
  const totalBundles=sizeBreakdown.reduce((n,s)=>n+s.bundleCount,0);
  const cutMaster=_fabCutMasterValue('fab-iss-cutmaster');
  if(!cutMaster){showToast('Select the cutting master — or pick "+ Add cutting master…" for someone new.',true);return;}
  if(!cutQty){ if(!confirm('No cut quantities entered. Issue anyway?'))return; }
  const rollCodes=_fabIssueRolls.map(r=>r.rollCode);
  const fabUnit=primary.unit||'kg';
  // Fabric quantity = what production actually USED (a partial roll counts only
  // its used weight; the roll stays in stock, lighter, for the next PO).
  const fabQty=parseFloat(_fabIssueRolls.reduce((s,r)=>s+_fabRollIssuedWeight(r),0).toFixed(2));
  // Rolls drawn for less than their full weight → {rollCode: usedWeight}. The
  // engine shrinks the roll in place (same code, flagged for relabel). Sub-cutoff
  // scraps are excluded here, so those rolls issue whole (no partial draw).
  const partialUse={};
  const partialRolls=[];
  _fabIssueRolls.forEach(r=>{const rem=_fabRollRemnant(r);if(rem>0){const use=_fabRollUse(r);partialUse[r.rollCode]=use;partialRolls.push({rollCode:r.rollCode,weightBefore:r.weight||0,usedWeight:use,weightAfter:parseFloat(((r.weight||0)-use).toFixed(2)),unit:r.unit||'kg'});}});
  // Avg consumption is DERIVED: total fabric used (all fabrics) ÷ pieces cut.
  const avgConsumption=cutQty>0?parseFloat((fabQty/cutQty).toFixed(4)):0;
  const consumptionUnit=fabUnit;
  // Per-fabric split (weight + its own avg) recorded on the issue.
  const fabrics=groups.map(g=>({inventoryKey:g.key,fabType:g.stock.fabType,gsm:g.stock.gsm||0,color:g.stock.color,unit:g.stock.unit||'kg',rollCodes:g.rolls.map(r=>r.rollCode),rollsCount:g.rolls.length,weight:parseFloat((g.weight||0).toFixed(2)),avgConsumption:cutQty>0?parseFloat(((g.weight||0)/cutQty).toFixed(4)):0}));
  // Matching-color rib issued alongside (optional) — 4% of the TOTAL fabric weight.
  const ribStock=_fabRibRolls.length?allFabricInventory.find(s=>s._id===_fabRibKey):null;
  const ribCodes=_fabRibRolls.map(r=>r.rollCode);
  const ribWeight=parseFloat(_fabRibRolls.reduce((a,r)=>a+(r.weight||0),0).toFixed(2));
  const ribPct=parseFloat(document.getElementById('fab-rib-pct')?.value)||0;
  const ribData=ribStock?{ribType:ribStock.fabType,ribGsm:ribStock.gsm||0,ribColor:ribStock.color,ribRollCodes:ribCodes,ribRolls:ribCodes.length,ribWeight,ribPct}:{};
  if(!_fabBusyStart('Issuing fabric…'))return;
  try{
    const{gpId,payload,article}=await fabIssueCommit({po,articleName,articleCode,dest,date,groups,primary,rollCodes,fabUnit,fabQty,partialUse,partialRolls,fabrics,ribStock,ribCodes,ribData,sizeBreakdown,cutQty,totalBundles,avgConsumption,consumptionUnit,cutMaster});
    await logActivity('Fabric issued',`${gpId} — ${rollCodes.length} rolls of ${article} to factory for ${po}${cutQty?` · cut ${cutQty} pcs / ${totalBundles} bundles`:''}${partialRolls.length?` · ${partialRolls.length} partial (roll kept in stock)`:''}${ribCodes.length?` · rib ${ribWeight}kg`:''} by ${session.name}`);
    // The issue is what tells the Embellishment Department a job is coming:
    // which PO, which fabric, which article and the planned cut per size. It
    // does nothing for a PO with no embellishment, and a failure here must
    // never undo an issue that already landed. See js/embellishments.js.
    let embFail='';
    if(typeof embOnFabricIssued==='function'){
      const _poDoc=(typeof allPOs!=='undefined'&&allPOs||[]).find(p=>p.id===po);
      const _emb=_poDoc?await embOnFabricIssued(_poDoc,payload).catch(e=>({ok:false,error:String(e&&e.message||e)})):null;
      if(_emb&&_emb.ok===false)embFail=' · '+_emb.error;
    }
    showToast(`${gpId} issued ✓ · ${rollCodes.length} rolls${ribCodes.length?` + ${ribCodes.length} rib`:''}${embFail}`,!!embFail);
    _fabIssueRolls=[];_fabIssueKey=null;_fabIssueSizes=[{size:'',bundles:''}];_fabRibRolls=[];_fabRibKey=null;
    _fabBusyEnd();   // drop the overlay before the (slower) refresh so the UI never stays blocked
    if(typeof loadData==='function')await loadData();
    window.switchFabTab('issue');
  }catch(e){showToast('Error: '+e.message,true);}
  finally{_fabBusyEnd();}
};

// ════════════════════════════════════════════════════════════════════════
//  Returns (Phase 4) — two modes:
//   • Vendor → Stock: issued rolls come back; whole or partial (mints remnant)
//   • To Supplier: in-stock rolls leave permanently with a reason
// ════════════════════════════════════════════════════════════════════════
const FAB_RETURN_REASONS=['Defective','Wrong color','Wrong GSM','Excess','Shade variation','Other'];
let _fabSRetFilterKey='';   // optional "pick a fabric" filter for the returns list

function renderFabricReturnsTab(){
  return renderFabRetSupplier();
}

// Collect rolls in a given status across all stocks → [{key,stock,roll}]
function _fabRollsByStatus(status){
  const out=[];
  allFabricInventory.forEach(s=>(s.rolls||[]).forEach(r=>{if((r.status||'in_stock')===status)out.push({key:s._id,stock:s,roll:r});}));
  return out;
}

// Origin supplier of a roll, auto-derived from the Fabric In receipt it came
// from — so a return is always sent back to the supplier it arrived from.
function _fabRollSupplier(roll){
  const rcpt=allFabricIn.find(x=>x.id===roll.sourceFabId);
  return rcpt?.supplier||'';
}

// ── To Supplier ──
function renderFabRetSupplier(){
  let inStock=_fabRollsByStatus('in_stock');
  if(!inStock.length)return'<div class="empty" style="padding:24px;text-align:center">No in-stock rolls to return to a supplier.</div>';
  // Distinct fabrics present (for the optional "pick a fabric" filter).
  const fabs=[...new Map(inStock.map(x=>[x.key,x.stock])).values()].sort((a,b)=>(a.fabType||'').localeCompare(b.fabType||''));
  if(_fabSRetFilterKey&&!fabs.some(s=>s._id===_fabSRetFilterKey))_fabSRetFilterKey='';
  const shown=_fabSRetFilterKey?inStock.filter(x=>x.key===_fabSRetFilterKey):inStock;
  return`<div class="card"><div class="card-title">Return to supplier <span style="font-weight:400;color:var(--muted);font-size:12px">to the supplier each roll came from — auto-picked</span></div>
    <div class="form-grid" style="margin-bottom:8px">
      <div class="field"><label>Reason *</label>
        <select id="fab-sret-reason"><option value="">Select reason…</option>${FAB_RETURN_REASONS.map(r=>`<option value="${r}">${r}</option>`).join('')}</select>
      </div>
      <div class="field"><label>Note</label><input id="fab-sret-note" placeholder="Optional detail"></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px">
      <div class="field" style="flex:1;min-width:200px;margin:0"><label>Scan roll to select</label>
        <input id="fab-sret-scan" placeholder="Scan or type roll code, press Enter" autocomplete="off" onkeydown="if(event.key==='Enter'||(event.key==='Tab'&&this.value.trim())){event.preventDefault();window.fabSRetScan();}">
      </div>
      <div class="field" style="flex:1;min-width:200px;margin:0"><label>…or pick a fabric</label>
        <select id="fab-sret-fabric" onchange="window.fabSRetFilter(this.value)">
          <option value="">All fabrics</option>
          ${fabs.map(s=>`<option value="${s._id}" ${_fabSRetFilterKey===s._id?'selected':''}>${_gpEsc(s.fabType)} · ${s.gsm||0}gsm · ${_gpEsc(s.color)}</option>`).join('')}
        </select>
      </div>
    </div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="background:var(--surface-2)"><th style="padding:6px"></th><th style="padding:6px;text-align:left">Roll</th><th style="padding:6px;text-align:left">Fabric</th><th style="padding:6px;text-align:left">Supplier (origin)</th><th style="padding:6px;text-align:right">Weight</th></tr></thead>
      <tbody>${shown.map(x=>{const sup=_fabRollSupplier(x.roll);return`<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px;text-align:center"><input type="checkbox" class="fab-sret-cb" data-key="${x.key}" data-roll="${_gpEsc(x.roll.rollCode)}" data-supplier="${_gpEsc(sup)}"></td>
        <td style="padding:6px;font-weight:700;letter-spacing:.04em">${_gpEsc(x.roll.rollCode)}${x.roll.remnant?' <span style="color:var(--amber);font-size:11px">remnant</span>':''}</td>
        <td style="padding:6px;color:var(--muted)">${_gpEsc(x.stock.fabType)} ${x.stock.gsm}g ${_gpEsc(x.stock.color)}</td>
        <td style="padding:6px;font-weight:600;color:${sup?'var(--text)':'#dc2626'}">${sup?_gpEsc(sup):'unknown'}</td>
        <td style="padding:6px;text-align:right">${x.roll.weight||0} ${x.stock.unit||'kg'}</td>
      </tr>`;}).join('')}</tbody>
    </table></div>
    <button class="btn-primary" style="margin-top:12px" onclick="window.submitFabRetSupplier()">Return selected to supplier</button>
  </div><div style="height:80px"></div>`;
}

window.fabSRetFilter=function(key){
  _fabSRetFilterKey=key||'';
  const el=document.getElementById('fab-tab-content');
  if(el){el.innerHTML=renderFabricReturnsTab();_fabFocusScan('fab-sret-scan');}
};

window.fabSRetScan=function(){
  const inp=document.getElementById('fab-sret-scan');
  const code=(inp?.value||'').trim();
  if(!code)return;
  const t=_normRoll(code);
  const cb=[...document.querySelectorAll('.fab-sret-cb')].find(c=>_normRoll(c.dataset.roll)===t);
  if(!cb)showToast(code+' is not an in-stock roll.',true);else cb.checked=true;
  if(inp){inp.value='';inp.focus();}
};

window.submitFabRetSupplier=async function(){
  const reason=document.getElementById('fab-sret-reason')?.value||'';
  const note=(document.getElementById('fab-sret-note')?.value||'').trim();
  if(!reason){showToast('Select a reason.',true);return;}
  const rows=[...document.querySelectorAll('.fab-sret-cb:checked')];
  if(!rows.length){showToast('Tick at least one roll.',true);return;}
  const fullReason=note?`${reason} — ${note}`:reason;
  // Group by inventory key; track the auto-picked origin supplier(s) per group
  // so the stock log records "returned to {supplier} — {reason}".
  const byKey={};
  rows.forEach(cb=>{
    const k=cb.dataset.key;
    byKey[k]=byKey[k]||{codes:[],suppliers:new Set()};
    byKey[k].codes.push(cb.dataset.roll);
    if(cb.dataset.supplier)byKey[k].suppliers.add(cb.dataset.supplier);
  });
  if(!_fabBusyStart('Returning to supplier…'))return;
  try{
    for(const key of Object.keys(byKey)){
      const s=allFabricInventory.find(x=>x._id===key);if(!s)continue;
      const sup=[...byKey[key].suppliers].join(', ')||'unknown supplier';
      await _fabInvUpsert({fabType:s.fabType,gsm:s.gsm,color:s.color,unit:s.unit||'kg',supplierReturnRollCodes:byKey[key].codes,reason:fullReason,note:`Returned to ${sup} — ${fullReason} · by ${session.name}`,sourceCol:'fabric_returns',sourceId:'supplier-return'});
    }
    await logActivity('Fabric returned to supplier',`${rows.length} roll(s) — ${fullReason} by ${session.name}`);
    showToast(`${rows.length} roll(s) returned to supplier ✓`);
    _fabSRetFilterKey='';
    _fabBusyEnd();   // drop the overlay before the (slower) refresh
    if(typeof loadData==='function')await loadData();
    window.switchFabTab('returns');
  }catch(e){showToast('Error: '+e.message,true);}
  finally{_fabBusyEnd();}
};

// Put rolls HELD for a PO back in stock. codes = the rolls the person was asked about; why = 'deleted' | 'cancelled'.
// A held roll goes back at its SAVED weight, so the caller must ask first whether it is still uncut.
// One transaction, judged on the LIVE stock: if any of the rolls is no longer held for this PO it throws and nothing changes.
// Returns the number of rolls put back.
window.fabReleaseForPO=async function(poId,codes,why){
  const groups=allFabricInventory.map(s=>({fabType:s.fabType,gsm:s.gsm,color:s.color,unit:s.unit||'kg',
    releaseRollCodes:(s.rolls||[]).filter(r=>r.status==='reserved'&&r.reservedPO===poId&&codes.includes(r.rollCode)).map(r=>r.rollCode)})).filter(g=>g.releaseRollCodes.length);
  if(!groups.length)return 0;
  const n=groups.reduce((a,g)=>a+g.releaseRollCodes.length,0);
  await _fabInvUpsert({...groups[0],moreBuckets:groups.slice(1),strictRelease:true,requireReservedFor:poId,note:`Put back in stock — PO ${poId} ${why}`,sourceCol:'pos',sourceId:poId});
  await logActivity('Fabric put back in stock',`${n} held roll(s) of ${why} PO ${poId}`);
  return n;
};

// ════════════════════════════════════════════════════════════════════════
//  Reports (Phase 6) — stock-on-hand, movements, fabric used per PO.
//  Excel via SheetJS; PDF via a print-friendly window (browser print).
// ════════════════════════════════════════════════════════════════════════
// What each PO was given and used, one row per unit (metres and kilos are never added up). An issued roll is used in full unless a rest of it
// came back into stock. This is NOT waste: what is lost in a cut is not recorded anywhere.
function _fabUsedByPO(){
  const by={};
  const bump=(po,unit,iss,used)=>{if(!po)return;const k=po+'|'+unit,x=by[k]=by[k]||{po,unit,issued:0,used:0};x.issued+=iss;x.used+=used;};
  allFabricInventory.forEach(s=>(s.rolls||[]).forEach(r=>{
    const u=_fabUnitNorm(r.unit||s.unit);
    if((r.status||'')==='issued'||r.consumedWeight)bump(r.issuedPO||r.reservedPO,u,r.weight||0,r.consumedWeight||(r.returnedRemnant?0:r.weight||0));
    // Partial draws: the roll stayed in stock, lighter; each draw went to a PO and was used in full.
    (r.consumptionLog||[]).forEach(c=>bump(c.po,u,c.weight||0,c.weight||0));
  }));
  return Object.values(by).map(x=>({...x,returned:Math.max(0,x.issued-x.used),usedPct:x.issued?x.used/x.issued*100:0}))
    .sort((a,b)=>String(b.po).localeCompare(String(a.po),undefined,{numeric:true}));
}

// ── Reporting period (day / week / month / specific date / all) ──
let _fabRptPeriod='today',_fabRptDate='';
let _fabLogQ='',_fabLogAction='all';

function _fabPeriodRange(){
  const now=new Date();
  const sod=d=>{const x=new Date(d);x.setHours(0,0,0,0);return x.getTime();};
  const eod=d=>{const x=new Date(d);x.setHours(23,59,59,999);return x.getTime();};
  switch(_fabRptPeriod){
    case 'today':return{from:sod(now),to:eod(now),label:'Today · '+now.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})};
    case '7d':return{from:sod(new Date(now.getTime()-6*864e5)),to:eod(now),label:'Last 7 days'};
    case 'month':return{from:new Date(now.getFullYear(),now.getMonth(),1).getTime(),to:eod(now),label:now.toLocaleDateString('en-GB',{month:'long',year:'numeric'})};
    case 'custom':{const d=_fabRptDate?new Date(_fabRptDate):now;return{from:sod(d),to:eod(d),label:d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})};}
    default:return{from:0,to:Date.now()+864e5,label:'All time'};
  }
}

// Display label + colour per movement subtype (returns are purple).
function _fabActionMeta(m){
  const s=m.subtype||'';
  if(s==='receipt')return{label:'Received',color:'#16a34a',bg:'#f0fdf4',sign:'+'};
  if(s==='issue')return{label:'Issued to factory',color:'#dc2626',bg:'#fef2f2',sign:'−'};
  if(s==='return_out')return{label:'Returned to supplier',color:'#7c3aed',bg:'#faf5ff',sign:'−'};
  if(s==='return_in')return{label:'Returned to stock',color:'#16a34a',bg:'#f0fdf4',sign:'+'};
  if(s==='reserve')return{label:'Reserved',color:'#d97706',bg:'#fffbeb',sign:'◆'};
  if(s==='release')return{label:'Released',color:'#0891b2',bg:'#ecfeff',sign:'○'};
  if(s==='delete')return{label:'Deleted',color:'#6b7280',bg:'#f9fafb',sign:'✕'};
  if(s==='edit')return{label:'Edited',color:'#2563eb',bg:'#eff6ff',sign:'✎'};
  if(s==='relabel')return{label:'Label reprinted',color:'#b45309',bg:'#fffbeb',sign:'🖨'};
  return{label:(m.type||'move').toUpperCase(),color:'#6b7280',bg:'#f5f5f5',sign:'•'};
}
function _fabParsePO(note){const m=/for\s+(\S+)\s+by/i.exec(note||'');return m?m[1]:'';}
// Break a movement note into a PO chip, supplier chip and any real extra note,
// so standard machine-generated notes don't duplicate the row's own labels.
function _fabLogDetail(m){
  const note=m.note||'';let po='',supplier='',extra='',mm;
  if((mm=/for\s+(\S+)\s+by/i.exec(note)))po=mm[1];
  if((mm=/from\s+(.+?)\s*$/i.exec(note))&&/^Receipt/i.test(note))supplier=mm[1].trim();
  const isStd=/\bby\b/i.test(note)&&/^(Issued|Reserved|Released|Returned|Received)/i.test(note)||/^Receipt from/i.test(note);
  if(note&&!isStd)extra=note;
  return{po,supplier,extra};
}
function _fabFmtDT(ts){return new Date(ts).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'2-digit',hour:'2-digit',minute:'2-digit'});}
function _fabFmtTime(ts){return new Date(ts).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});}
function _fabLogDayLabel(ts){
  const d=new Date(ts),n=new Date(),s=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const diff=Math.round((s(n)-s(d))/86400000);
  if(diff===0)return 'Today';
  if(diff===1)return 'Yesterday';
  return d.toLocaleDateString('en-GB',{weekday:'short',day:'2-digit',month:'short',year:'2-digit'});
}

function _fabReportsOldHtml(){
  const{from,to,label}=_fabPeriodRange();
  const movs=allFabricMovements.filter(m=>m.ts>=from&&m.ts<=to).sort((a,b)=>b.ts-a.ts);
  const agg=arr=>arr.reduce((o,m)=>{o.count++;const u=_fabUnitNorm(m.unit);o.qty[u]=(o.qty[u]||0)+(m.qty||0);o.rolls+=(m.rollCodes||[]).length;return o;},{count:0,qty:{},rolls:0});
  const amounts=q=>Object.entries(q).filter(([,n])=>n).sort();   // [['kg',12.5],['m',105]]
  const sub=s=>movs.filter(m=>m.subtype===s);
  const received=agg(sub('receipt')),issued=agg(sub('issue')),returned=agg(sub('return_out')),edited=agg(sub('edit')),deleted=agg(sub('delete'));
  const fabrics=allFabricInventory.length;
  const rollsNow=allFabricInventory.reduce((a,s)=>a+(s.rollsCount||0),0);
  const kg=allFabricInventory.filter(s=>_fabUnitNorm(s.unit)==='kg').reduce((a,s)=>a+(s.totalWeight||0),0);
  const lvls=allFabricInventory.map(_fabAlertLevel);
  const crit=lvls.filter(l=>l.label==='Critical'||l.label==='Out of stock').length;
  const low=lvls.filter(l=>l.label==='Low'||l.label==='Very low').length;
  const gpById={};(typeof allPasses!=='undefined'&&allPasses?allPasses:[]).forEach(g=>{gpById[g.id]=g;});
  const byPO={};
  sub('issue').forEach(m=>{const g=gpById[m.sourceId];const po=(g&&g.poId)||_fabParsePO(m.note)||'—';(byPO[po]=byPO[po]||{po,qty:{},sum:0,rolls:0,count:0});const u=_fabUnitNorm(m.unit);byPO[po].qty[u]=(byPO[po].qty[u]||0)+(m.qty||0);byPO[po].sum+=m.qty||0;byPO[po].rolls+=(m.rollCodes||[]).length;byPO[po].count++;});
  const poRows=Object.values(byPO).sort((a,b)=>b.sum-a.sum);
  const rets=sub('return_out');
  const byUser={};movs.forEach(m=>{const u=m.by||'—';(byUser[u]=byUser[u]||{u,n:0});byUser[u].n++;});
  const userRows=Object.values(byUser).sort((a,b)=>b.n-a.n);

  const periods=[['today','Today'],['7d','Week'],['month','Month'],['custom','Specific date'],['all','All time']];
  const chip=(k,l)=>`<button onclick="window.fabRptSetPeriod('${k}')" style="padding:6px 13px;border:1px solid ${_fabRptPeriod===k?'var(--dark)':'var(--border)'};border-radius:999px;background:${_fabRptPeriod===k?'var(--dark)':'var(--surface)'};color:${_fabRptPeriod===k?'var(--on-dark)':'var(--text)'};font-size:13px;cursor:pointer;font-family:inherit">${l}</button>`;
  const card=(title,c,a)=>`<div style="flex:1;min-width:150px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:12px 14px">
    <div style="font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">${title}</div>
    <div style="font-size:23px;font-weight:800;color:${c};margin-top:3px">${(amounts(a.qty).length?amounts(a.qty):[['kg',0]]).map(([u,n])=>`${n.toFixed(1)}<span style="font-size:13px;font-weight:600;color:var(--muted)"> ${_gpEsc(u)}</span>`).join(' ')}</div>
    <div style="font-size:12px;color:var(--muted)">${a.count} events · ${a.rolls} rolls</div>
  </div>`;
  const btn=(l,fn)=>`<button class="btn-outline" style="width:auto;padding:9px 16px;margin:0" onclick="window.${fn}()">${l}</button>`;
  const used=_fabUsedByPO();

  return`<div class="card"><div class="card-title">Fabric report <span style="font-weight:400;color:var(--muted);font-size:12px">${label}</span></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:${_fabRptPeriod==='custom'?'8':'0'}px">
      ${periods.map(([k,l])=>chip(k,l)).join('')}
    </div>
    ${_fabRptPeriod==='custom'?`<input type="date" value="${_fabRptDate||_fabToday()}" onchange="window.fabRptSetDate(this.value)" style="padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px">`:''}
  </div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px">
    ${card('Received','#16a34a',received)}
    ${card('Issued','#dc2626',issued)}
    ${card('Returned','#7c3aed',returned)}
    <div style="flex:1;min-width:150px;background:var(--dark);border-radius:12px;padding:12px 14px;color:var(--on-dark)">
      <div style="font-size:12px;color:var(--on-dark);opacity:.7;text-transform:uppercase;letter-spacing:.04em">Stock now</div>
      <div style="font-size:23px;font-weight:800;margin-top:3px">${kg.toFixed(1)}<span style="font-size:13px;font-weight:600;color:var(--on-dark);opacity:.7"> kg</span></div>
      <div style="font-size:12px;color:var(--on-dark);opacity:.7">${fabrics} fabrics · ${rollsNow} rolls${crit?` · <span style="color:var(--on-dark);opacity:.7;font-weight:700">${crit} critical</span>`:''}${low?` · <span style="color:var(--on-dark);opacity:.7;font-weight:700">${low} low</span>`:''}</div>
    </div>
  </div>
  <div class="card"><div class="card-title">Issued against PO <span style="font-weight:400;color:var(--muted);font-size:12px">${label}</span></div>
    ${poRows.length?`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="background:var(--surface-2)"><th style="padding:8px;text-align:left">PO</th><th style="padding:8px;text-align:right">Issues</th><th style="padding:8px;text-align:right">Rolls</th><th style="padding:8px;text-align:right">Qty</th></tr></thead>
      <tbody>${poRows.map(p=>`<tr style="border-bottom:1px solid var(--border)"><td style="padding:8px;font-weight:700">${_gpEsc(p.po)}</td><td style="padding:8px;text-align:right">${p.count}</td><td style="padding:8px;text-align:right">${p.rolls}</td><td style="padding:8px;text-align:right;font-weight:600">${amounts(p.qty).map(([u,n])=>n.toFixed(2)+' '+_gpEsc(u)).join(' · ')||'0'}</td></tr>`).join('')}</tbody>
    </table></div>`:'<div class="empty" style="padding:14px">No fabric issued in this period.</div>'}
  </div>
  <div class="card"><div class="card-title" style="color:var(--cat-boards)">Returned to supplier <span style="font-weight:400;color:var(--muted);font-size:12px">${label}</span></div>
    ${rets.length?`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="background:var(--surface-2)"><th style="padding:8px;text-align:left">When</th><th style="padding:8px;text-align:left">Fabric</th><th style="padding:8px;text-align:right">Rolls</th><th style="padding:8px;text-align:right">Qty</th><th style="padding:8px;text-align:left">Detail</th></tr></thead>
      <tbody>${rets.map(m=>`<tr style="border-bottom:1px solid var(--border);color:var(--cat-boards)"><td style="padding:8px">${_fabFmtDT(m.ts)}</td><td style="padding:8px">${_gpEsc(m.fabType)} ${m.gsm}g ${_gpEsc(m.color)}</td><td style="padding:8px;text-align:right">${(m.rollCodes||[]).length}</td><td style="padding:8px;text-align:right;font-weight:600">${(m.qty||0).toFixed(2)}</td><td style="padding:8px;font-size:12px">${_gpEsc(m.note||'')}</td></tr>`).join('')}</tbody>
    </table></div>`:'<div class="empty" style="padding:14px">No supplier returns in this period.</div>'}
  </div>
  <div class="card"><div class="card-title">Activity by person <span style="font-weight:400;color:var(--muted);font-size:12px">${label} · ${movs.length} events</span></div>
    ${userRows.length?`<div style="display:flex;gap:8px;flex-wrap:wrap">${userRows.map(u=>`<div style="background:var(--surface-2);border-radius:8px;padding:8px 12px;font-size:13px"><span style="font-weight:700">${_gpEsc(u.u)}</span> · ${u.n} actions</div>`).join('')}</div>`:'<div class="empty" style="padding:14px">No activity in this period.</div>'}
    <div style="font-size:12px;color:var(--muted);margin-top:10px">Received ${received.count} · Issued ${issued.count} · Returned ${returned.count} · Edited ${edited.count} · Deleted ${deleted.count} — every event is in the immutable <b>Log</b> tab with name, date &amp; time.</div>
  </div>
  <div class="card"><div class="card-title">Fabric used per PO <span style="font-weight:400;color:var(--muted);font-size:12px">all-time</span></div>
    <div style="font-size:12px;color:var(--muted);margin-bottom:8px">Used is what was issued, less what came back into stock. The waste of a cut is not recorded.</div>
    ${used.length?`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="background:var(--surface-2)"><th style="padding:8px;text-align:left">PO</th><th style="padding:8px;text-align:right">Issued</th><th style="padding:8px;text-align:right">Used</th><th style="padding:8px;text-align:right">Came back</th><th style="padding:8px;text-align:right">Used %</th></tr></thead>
      <tbody>${used.map(w=>`<tr style="border-bottom:1px solid var(--border)"><td style="padding:8px;font-weight:700">${_gpEsc(w.po)}</td><td style="padding:8px;text-align:right">${w.issued.toFixed(2)} ${_gpEsc(w.unit)}</td><td style="padding:8px;text-align:right">${w.used.toFixed(2)}</td><td style="padding:8px;text-align:right">${w.returned.toFixed(2)}</td><td style="padding:8px;text-align:right;font-weight:600">${w.usedPct.toFixed(1)}%</td></tr>`).join('')}</tbody>
    </table></div>`:'<div class="empty" style="padding:14px">No issued fabric yet.</div>'}
  </div>
  <div class="card"><div class="card-title">Exports</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${btn('⬇ Stock on hand (Excel)','fabExportStock')}
      ${btn('⬇ Full audit log (Excel)','fabExportMovements')}
      ${btn('⬇ Fabric used per PO (Excel)','fabExportUsed')}
      ${btn('🖨 Print report (PDF)','fabPrintReport')}
    </div>
  </div><div style="height:80px"></div>`;
}

window.fabRptSetPeriod=function(p){_fabRptPeriod=p;const m=document.getElementById('fab-tab-content');if(m)m.innerHTML=renderFabricReportsTab();};
window.fabRptSetDate=function(v){_fabRptDate=v;const m=document.getElementById('fab-tab-content');if(m)m.innerHTML=renderFabricReportsTab();};

// ── Log tab — full, append-only, immutable audit of every fabric event ──
function _fabLogOldHtml(){
  const q=_fabLogQ.toLowerCase();
  // Apply the SEARCH filter first so the action-chip counts reflect the search.
  let base=allFabricMovements.slice().sort((a,b)=>b.ts-a.ts);
  if(q)base=base.filter(m=>`${m.fabType||''} ${m.gsm||''} ${m.color||''} ${(m.rollCodes||[]).join(' ')} ${m.by||''} ${m.note||''}`.toLowerCase().includes(q));
  const counts={all:base.length};
  for(const m of base){const s=m.subtype||'';counts[s]=(counts[s]||0)+1;}
  let movs=(_fabLogAction!=='all')?base.filter(m=>(m.subtype||'')===_fabLogAction):base;
  const total=movs.length;
  const rows=movs.slice(0,400);
  const acts=[['all','All'],['receipt','Received'],['issue','Issued'],['return_out','Returned'],['reserve','Reserved'],['edit','Edited'],['delete','Deleted']];
  const chip=(k,l)=>{const on=_fabLogAction===k,c=counts[k]||0;
    return`<button onclick="window.fabLogSetAction('${k}')" style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border:1px solid ${on?'#111':'var(--border)'};border-radius:999px;background:${on?'var(--dark)':'var(--surface)'};color:${on?'var(--on-dark)':'var(--text)'};font-size:13px;cursor:pointer;font-family:inherit">${l}<span style="font-size:11px;font-weight:700;opacity:${on?'.75':'.45'}">${c}</span></button>`;};
  let lastDay='';
  const body=rows.map(m=>{
    const a=_fabActionMeta(m),{po,supplier,extra}=_fabLogDetail(m),codes=m.rollCodes||[];
    const dl=_fabLogDayLabel(m.ts);
    let head='';
    if(dl!==lastDay){lastDay=dl;head=`<div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);padding:14px 2px 6px;border-bottom:1px solid var(--border);margin-bottom:2px">${dl}</div>`;}
    return head+`<div style="display:flex;gap:11px;align-items:flex-start;padding:10px 4px;border-bottom:1px solid #f4f4f5">
      <div style="width:30px;height:30px;border-radius:9px;background:${a.bg};color:${a.color};display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;flex-shrink:0;margin-top:1px">${a.sign}</div>
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">
          <span style="font-weight:700;font-size:14.5px;color:var(--text)">${_gpEsc(m.fabType||'—')} ${m.gsm||0}g ${_gpEsc(m.color||'')}</span>
          <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;color:${a.color};background:${a.bg};padding:2px 7px;border-radius:6px">${a.label}</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;font-size:12px;color:var(--muted)">
          <span>${_fabFmtTime(m.ts)}</span>
          ${po?`<span style="font-weight:700;color:var(--text);background:var(--soft);border-radius:5px;padding:1px 7px">PO ${_gpEsc(po)}</span>`:''}
          ${supplier?`<span>from <span style="color:var(--text);font-weight:600">${_gpEsc(supplier)}</span></span>`:''}
          <span>by ${_gpEsc(m.by||'—')}</span>
        </div>
        ${codes.length?`<div style="font-size:11px;color:var(--muted);letter-spacing:.02em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;margin-top:4px">${codes.slice(0,6).map(_gpEsc).join(' · ')}${codes.length>6?` +${codes.length-6} more`:''}</div>`:''}
        ${(m.partialRolls&&m.partialRolls.length)?`<div style="font-size:11px;color:var(--accent-warning);margin-top:3px">${m.partialRolls.map(pr=>`✂ ${_gpEsc(pr.rollCode)}: ${pr.usedWeight} ${m.unit||'kg'} cut · ${pr.weightAfter} ${m.unit||'kg'} left in stock (was ${pr.weightBefore})`).join('<br>')}</div>`:''}
        ${extra?`<div style="font-size:12px;color:${a.color};margin-top:3px">${_gpEsc(extra)}</div>`:''}
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="font-size:15px;font-weight:800;color:${a.color};white-space:nowrap">${a.sign==='+'||a.sign==='−'?a.sign:''}${(m.qty||0).toFixed(2)}</div>
        <div style="font-size:11px;color:var(--muted)">${m.unit||'kg'}</div>
      </div>
    </div>`;
  }).join('');
  return`<div class="card"><div class="card-title">Audit log <span style="font-weight:400;color:var(--muted);font-size:12px">append-only · every fabric event · cannot be edited or deleted</span></div>
    <div style="background:var(--accent-success-soft);border:1px solid var(--accent-success);color:var(--accent-success);font-size:12px;padding:7px 11px;border-radius:8px;margin-bottom:10px">🔒 Permanent record — who did what to which fabric, with date &amp; time. Entries can never be altered or removed.</div>
    <input id="fab-log-search" value="${_fabLogQ.replace(/"/g,'&quot;')}" oninput="window.fabLogSearch(this.value)" placeholder="Search fabric, roll, PO, person, note…" style="width:100%;padding:8px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;font-family:inherit;outline:none;margin-bottom:10px">
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${acts.map(([k,l])=>chip(k,l)).join('')}</div>
    <div style="font-size:12px;color:var(--muted);margin-bottom:2px">${total} event${total===1?'':'s'}${total>400?' · showing latest 400 (refine with search)':''}</div>
    ${rows.length?body:'<div class="empty" style="padding:20px;text-align:center">No matching events.</div>'}
  </div><div style="height:80px"></div>`;
}

window.fabLogSetAction=function(a){_fabLogAction=a;const m=document.getElementById('fab-tab-content');if(m)m.innerHTML=renderFabricLogTab();};
window.fabLogSearch=function(v){
  _fabLogQ=v||'';
  clearTimeout(window._fabLogTo);
  window._fabLogTo=setTimeout(()=>{const m=document.getElementById('fab-tab-content');if(m){m.innerHTML=renderFabricLogTab();const i=document.getElementById('fab-log-search');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}}},180);
};

async function _fabXlsx(aoa,sheetName,fileBase){
  if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){showToast('Excel library not loaded.',true);return false;}
  const ws=XLSX.utils.aoa_to_sheet(aoa);const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,sheetName);
  XLSX.writeFile(wb,`${fileBase}-${_fabToday()}.xlsx`);
  return true;
}

window.fabExportStock=function(){
  const rows=[['Fabric','GSM','Color','Roll Code','Status','Weight','Original Wt','Unit','Source','PO','Partially Used','Label Reprint','Drawn (PO:qty)']];
  allFabricInventory.forEach(s=>(s.rolls||[]).forEach(r=>{
    const partial=(r.partiallyConsumed||(r.originalWeight&&r.originalWeight>(r.weight||0)))?'yes':'';
    const drawn=(r.consumptionLog||[]).map(c=>`${c.po||'?'}:${c.weight}`).join('; ');
    rows.push([s.fabType,s.gsm,s.color,r.rollCode,r.status||'in_stock',r.weight||0,r.originalWeight||'',r.unit||s.unit||'kg',r.sourceFabId||'',r.issuedPO||r.reservedPO||'',partial,r.labelStale?'needed':'',drawn]);
  }));
  _fabXlsx(rows,'Stock','Groovy-Fabric-Stock');
};

window.fabExportMovements=function(){
  const rows=[['When','Type','Subtype','Fabric','GSM','Color','Qty','Unit','Rolls','By','Note','Partial Detail']];
  allFabricMovements.forEach(m=>{
    const partial=(m.partialRolls||[]).map(pr=>`${pr.rollCode}:${pr.usedWeight}cut→${pr.weightAfter}left(was ${pr.weightBefore})`).join('; ');
    rows.push([new Date(m.ts).toLocaleString('en-GB'),m.type,m.subtype||'',m.fabType,m.gsm,m.color,m.qty||0,m.unit||'kg',(m.rollCodes||[]).join(' '),m.by||'',m.note||'',partial]);
  });
  _fabXlsx(rows,'Movements','Groovy-Fabric-Movements');
};

window.fabExportUsed=function(){
  const rows=[['PO','Unit','Issued','Used','Came back','Used %']];
  _fabUsedByPO().forEach(w=>rows.push([w.po,w.unit,w.issued.toFixed(2),w.used.toFixed(2),w.returned.toFixed(2),w.usedPct.toFixed(1)]));
  _fabXlsx(rows,'Fabric used','Groovy-Fabric-Used-Per-PO');
};

window.fabPrintReport=function(){
  const w=window.open('','_blank');if(!w){showToast('Allow popups to print.',true);return;}
  const stockRows=allFabricInventory.map(s=>{const l=_fabAlertLevel(s);return`<tr><td>${_gpEsc(s.fabType)} ${s.gsm}g ${_gpEsc(s.color)}</td><td style="text-align:right">${(s.totalWeight||0).toFixed(2)} ${s.unit||'kg'}</td><td style="text-align:right">${s.rollsCount||0}</td><td style="color:${l.color}">${l.label}</td></tr>`;}).join('');
  const used=_fabUsedByPO().map(x=>`<tr><td>${_gpEsc(x.po)}</td><td style="text-align:right">${x.issued.toFixed(2)} ${_gpEsc(x.unit)}</td><td style="text-align:right">${x.used.toFixed(2)}</td><td style="text-align:right">${x.returned.toFixed(2)}</td><td style="text-align:right">${x.usedPct.toFixed(1)}%</td></tr>`).join('');
  w.document.write(`<!doctype html><html><head><title>Fabric Inventory Report</title><style>
    body{font-family:Arial,Helvetica,sans-serif;padding:24px;color:#111}
    h1{font-size:19px;margin:0 0 4px}h2{font-size:15px;margin:20px 0 6px}
    .sub{font-size:12px;color:var(--muted);margin-bottom:8px}
    table{width:100%;border-collapse:collapse;font-size:12px}
    th,td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left}
    th{background:#f3f3f3}
    @media print{body{padding:0}}
  </style></head><body>
    <h1>Groovy — Fabric Inventory Report</h1>
    <div class="sub">Generated ${new Date().toLocaleString('en-GB')}</div>
    <h2>Stock on hand</h2>
    <table><thead><tr><th>Fabric</th><th style="text-align:right">Stock</th><th style="text-align:right">Rolls</th><th>Alert</th></tr></thead><tbody>${stockRows||'<tr><td colspan="4">No stock</td></tr>'}</tbody></table>
    <h2>Fabric used per PO</h2>
    <table><thead><tr><th>PO</th><th style="text-align:right">Issued</th><th style="text-align:right">Used</th><th style="text-align:right">Came back</th><th style="text-align:right">Used %</th></tr></thead><tbody>${used||'<tr><td colspan="5">No issued fabric</td></tr>'}</tbody></table>
    <script>window.addEventListener('load',function(){setTimeout(function(){window.print();},250);});<\/script>
  </body></html>`);
  w.document.close();
};

// ── New look (ui-kit/src/screens/FabricInventory.tsx): Fabric Stock, Reports and Log ───────────────────────────────────────────
// Behind the per-user flag in js/kit-mount.js (kitEnabled(), off for everyone). Flag off, or the kit fails to load / throws: the three
// _fab*OldHtml() functions above draw today's tabs, byte for byte. The page head and the tab bar stay today's (all eight tabs); only the CONTENT of
// Stock, Reports and Log is the kit. The stock drill (a fabric's rolls, alert levels, correct / delete) stays today's page: "Open" calls
// window.fabInvDrill, and its Back button brings the kit back. READ-ONLY: the model is the data this file already loaded; the kit's filters keep
// their own state and only copy it into today's view variables (so Back from a drill lands on the same filters). Every action is the
// function today's button calls (fabInvDrill, fabDrillJump, fabReprintRoll, fabExport*, fabPrintReport).
function _fabKitOn(){return typeof kitEnabled==='function'&&kitEnabled();}
function _fabKitErr(name){
  const f=(typeof _posOptFailed!=='undefined'&&_posOptFailed||[]).find(x=>x.name===name)
    ||((typeof _posLoadFailed!=='undefined'&&_posLoadFailed||[]).includes(name)?{name,err:null}:null);
  if(!f)return null;
  const err=f.err;
  const why=err&&(err.code==='resource-exhausted'||/quota|exhausted/i.test(String(err.message||'')))
    ?'The Firestore read quota or rate limit is exhausted. Check Firebase Console → Usage.'
    :(err&&(err.code==='permission-denied'||String(err.message||'').indexOf('permissions')>-1))
      ?'The read was refused. Check that the published firestore.rules match the repo.'
      :'The read did not come back.';
  return{why,message:(err&&err.message)||'unknown error'};
}
function _fabKitStocks(){
  const rcpt=new Map();allFabricIn.forEach(x=>{if(!rcpt.has(x.id))rcpt.set(x.id,x);});
  return allFabricInventory.filter(s=>s).map(s=>{
    const lvl=_fabAlertLevel(s);
    const partialRolls=(s.rolls||[]).filter(r=>r.partiallyConsumed&&(r.status||'in_stock')==='in_stock').length;
    return{id:s._id,fabType:s.fabType||'',gsm:s.gsm||0,color:s.color||'',unit:s.unit||'kg',unitN:_fabUnitNorm(s.unit),
      totalWeight:s.totalWeight||0,rollsCount:s.rollsCount||0,reservedWeight:s.reservedWeight||0,reservedCount:s.reservedCount||0,
      level:lvl.label,t1:_fabAlertCfg(s).t1,partialRolls,partial:partialRolls>0,
      rolls:(s.rolls||[]).filter(r=>['in_stock','reserved'].includes(r.status||'in_stock')).map(r=>({w:r.weight||0,sup:((rcpt.get(r.sourceFabId)||{}).supplier||'').trim()||'Unknown'}))};
  });
}
function _fabKitMovs(){
  const gpById={};(typeof allPasses!=='undefined'&&allPasses?allPasses:[]).forEach(g=>{gpById[g.id]=g;});
  return allFabricMovements.map((m,n)=>({id:m._id||('m'+n),ts:m.ts,subtype:m.subtype||'',type:m.type||'',unit:m.unit||'',qty:m.qty||0,codes:m.rollCodes||[],by:m.by||'',note:m.note||'',
    fabType:m.fabType||'',gsm:m.gsm||0,color:m.color||'',
    partials:(m.partialRolls||[]).map(pr=>({rollCode:pr.rollCode,usedWeight:pr.usedWeight,weightAfter:pr.weightAfter,weightBefore:pr.weightBefore})),
    po:m.subtype==='issue'?((gpById[m.sourceId]&&gpById[m.sourceId].poId)||_fabParsePO(m.note)||''):''}));
}
function _fabKitModel(view){
  const loading=typeof _posLoadAt!=='undefined'&&_posLoadAt==null&&!allFabricInventory.length&&!allFabricMovements.length;
  const needStocks=view==='stock'||view==='reports';
  return{view,loading,readOnly:_fabReadOnly(),
    stocks:needStocks?_fabKitStocks():[],movs:_fabKitMovs(),used:view==='reports'?_fabUsedByPO():[],
    relabel:view==='stock'?_fabRelabelRolls().map(({stock,roll})=>({stockId:stock._id,rollCode:roll.rollCode||'',fabric:`${stock.fabType||''} ${stock.gsm||0}g ${stock.color||''}`,weight:roll.weight||0,was:_fabLabelWas(roll),unit:roll.unit||stock.unit||'kg'})):[],
    invError:_fabKitErr('fabric_inventory'),movError:_fabKitErr('fabric_movements'),rcptError:view==='stock'?_fabKitErr('fabricin'):null,
    initial:{view:_fabInvView,filter:_fabInvFilter,cat:_fabInvCatFilter,q:_fabInvSearchQ,period:_fabRptPeriod,date:_fabRptDate,action:_fabLogAction,lq:_fabLogQ,today:_fabToday()},
    now:Date.now()};
}
// The old tab drawn into the tab area (the fallback, and "Open today's ...").
function _fabOldInto(view){
  const m=document.getElementById('fab-tab-content');if(!m)return;
  if(view==='stock')m.innerHTML=_fabStockOldHtml();
  else if(view==='reports')m.innerHTML=_fabReportsOldHtml();
  else m.innerHTML=_fabLogOldHtml();
}
// Retry = the same reads loadData makes for the fabric data, then the tab is drawn again.
async function _fabKitReload(){
  const names=['fabric_inventory','fabric_movements','fabricin'];
  const failed=await _posRunLoads(_POS_LOADS.filter(j=>names.includes(j.name)));
  _posOptFailed=(_posOptFailed||[]).filter(f=>!names.includes(f.name)).concat(failed.filter(f=>f.job.optional).map(f=>({name:f.job.name,err:f.err})));
  _posLoadFailed=(_posLoadFailed||[]).filter(n=>!names.includes(n)).concat(failed.filter(f=>!f.job.optional).map(f=>f.job.name));
  if(_posLoadAt==null)_posLoadAt=Date.now();
}
function _fabKitActions(view){
  const redraw=()=>{const m=document.getElementById('fab-tab-content');if(m&&fabActiveTab===view)window.switchFabTab(view);};
  return{
    open:id=>window.fabInvDrill(id),
    issue:id=>window.fabDrillJump('issue',id),
    reprint:(id,code)=>window.fabReprintRoll(id,code),
    exportStock:()=>window.fabExportStock(),exportMovements:()=>window.fabExportMovements(),exportUsed:()=>window.fabExportUsed(),printReport:()=>window.fabPrintReport(),
    // copies the kit's choices into today's view variables only (so Back from a drill, or switching tabs, finds the same filters)
    remember:st=>{
      if(st.view!=null)_fabInvView=st.view==='fabric'?'fabric':'vendor';
      if(st.filter!=null)_fabInvFilter=st.filter;
      if(st.cat!=null)_fabInvCatFilter=st.cat;
      if(st.q!=null)_fabInvSearchQ=String(st.q);
      if(st.period!=null)_fabRptPeriod=st.period;
      if(st.date!=null)_fabRptDate=st.date;
      if(st.action!=null)_fabLogAction=st.action;
      if(st.lq!=null)_fabLogQ=String(st.lq);
    },
    openOld:()=>{const h=document.getElementById('fab-kit-host');if(h)kitUnmount(h);_fabOldInto(view);},
    retry:async()=>{await _fabKitReload();redraw();},
  };
}
function _fabKitMount(view){
  const host=document.getElementById('fab-kit-host');
  if(!host||fabActiveTab!==view)return;
  kitMount(host,'FabricInventory',{vm:_fabKitModel(view),actions:_fabKitActions(view)},()=>{if(host.isConnected!==false&&fabActiveTab===view)_fabOldInto(view);});
}
function _fabKitHost(view){setTimeout(()=>_fabKitMount(view),0);return'<div id="fab-kit-host"></div>';}
function renderFabricInventory(){return(_fabKitOn()&&!_fabInvDrillKey)?_fabKitHost('stock'):_fabStockOldHtml();}
function renderFabricReportsTab(){return _fabKitOn()?_fabKitHost('reports'):_fabReportsOldHtml();}
function renderFabricLogTab(){return _fabKitOn()?_fabKitHost('log'):_fabLogOldHtml();}

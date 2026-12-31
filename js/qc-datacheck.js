/* QC M0.5 (17 Dec 2026): the READ-ONLY "QC data check". Names qcdc / _qcdc / QCDC_, CSS .qcdc- (one block in css/main.css). Classic script, loaded
   right after js/qc-dept.js, which gets ONE typeof-guarded line that draws the header button. It WRITES NOTHING (a test scans for write APIs).
   WHY: before QC M0 the classic QC writers overwrote whole arrays from a page copy, so two people saving at once could silently lose entries
   while both were told "recorded". Nobody knows whether entries were already lost on live data. Every classic save also wrote an Activity Log
   row. This compares those rows with the PO arrays and the bstock_items documents and lists SUSPECTED losses.
   WHAT IT CAN AND CANNOT PROVE: an activity row with no matching array entry is a SUSPECTED loss, never proof (the entry may have been
   corrected later, the detail text may have been written by an older build, the activity row may belong to a write that was refused after the
   log, or the PO may not be loaded). Only the five classic actions below are covered; new-style QC lots (po_qc_lots) have their own history and
   are not looked at. The activity read is bounded (newest QCDC_LIMIT rows); older rows are not checked and the screen says so.
   The activity strings are the EXACT templates of js/production.js (packRecord, bookTransfer, qcRecord, qcResolveRework, bstockAssign). */

const QCDC_USERS=Object.freeze(['afnan','ammar','mustafa','claude']);   // by USERNAME, fails closed; 'claude' = the QA harness (this screen only reads)
const QCDC_LIMIT=3000;
const QCDC_WINDOW_MS=15*60*1000;   // the entry's ts is taken before the write, the log row after it
const QCDC_ACTIONS=Object.freeze({'Packing receipt':'receipt','Stock transfer':'transfer','QC disposition':'disposition','QC rework resolved':'rework','B-stock boxed':'bstock','B-stock carton transferred':'carton'});
const QCDC_LABEL=Object.freeze({receipt:'Packing receipt',transfer:'Stock transfer',disposition:'QC disposition',rework:'QC rework resolved',bstock:'B-stock boxed'});

function qcdcCan(u){
  const n=typeof u==='string'?u:(typeof session!=='undefined'&&session&&typeof session.u==='string'?session.u:'');
  return QCDC_USERS.indexOf(String(n).trim().toLowerCase())>-1||typeof gvUserHasRole==='function'&&gvUserHasRole(n,'own','opm');
}
function _qcdcMs(v){
  if(typeof v==='number'&&isFinite(v))return v;
  if(typeof v==='string'&&v){const t=Date.parse(v);if(isFinite(t))return t;}
  if(v&&typeof v==='object'){if(typeof v.toMillis==='function'){try{return v.toMillis();}catch(e){}}if(typeof v.seconds==='number')return v.seconds*1000;}
  return null;
}
function _qcdcEntryTime(e){
  const t=_qcdcMs(e&&e.ts);if(t!==null)return t;
  const m=/^(?:RCV|QCD|RWR|BSI)-(\d{12,})/.exec(String(e&&(e.dispId||e.receiptId||e.id)||''));
  return m?Number(m[1]):null;
}
function _qcdcItems(txt){   // "S×20, M×10" -> [{size,qty}] or null when any piece does not fit
  const out=[];const parts=String(txt).split(', ');
  for(let i=0;i<parts.length;i++){const m=/^(.+?)×(\d+)$/.exec(parts[i].trim());if(!m)return null;out.push({a:m[1],qty:Number(m[2])});}
  return out.length?out:null;
}
// parse one Activity Log row -> {ok:true,kind,po,by,expected:[{store,size,kind,qty,transferId}]} | {ok:false,kind,why} | {skip:true,kind}
function qcdcParseActivity(row){
  const action=String(row&&row.action||'');
  const kind=QCDC_ACTIONS[action];
  if(!kind)return{ignore:true};
  if(kind==='carton')return{skip:true,kind:kind};
  const detail=String(row.detail||'');
  const bi=detail.indexOf(' by ');   // the first one: the sizes, PO and ids never hold " by ", a person's name might
  if(bi<0)return{ok:false,kind:kind,why:'the detail has no "by <name>" ending'};
  const by=detail.slice(bi+4).trim();let body=detail.slice(0,bi);
  const bad=why=>({ok:false,kind:kind,why:why});
  if(kind==='receipt'){
    body=body.replace(/\s+received$/,'');
    const m=/^(\S+) — (.+)$/.exec(body);if(!m)return bad('the receipt text does not match the writer\'s template');
    const it=_qcdcItems(m[2]);if(!it)return bad('the sizes and quantities could not be read');
    return{ok:true,kind:kind,po:m[1],by:by,expected:it.map(x=>({store:'packingReceipts',size:x.a,kind:'',qty:x.qty}))};
  }
  if(kind==='transfer'){
    const m=/^(\S+) — (\S+) (.+)$/.exec(body);if(!m)return bad('the transfer text does not match the writer\'s template');
    const it=_qcdcItems(m[3]);if(!it)return bad('the sizes and quantities could not be read');
    return{ok:true,kind:kind,po:m[2],by:by,expected:it.map(x=>({store:'stockTransfers',size:x.a,kind:'',qty:x.qty,transferId:m[1]}))};
  }
  if(kind==='disposition'){
    const m=/^(\S+) (.+?) — (.+)$/.exec(body);if(!m)return bad('the disposition text does not match the writer\'s template');
    const parts=m[3].split(', '),exp=[];
    for(let i=0;i<parts.length;i++){const k=/^([a-z_]+)×(\d+)$/.exec(parts[i].trim());if(!k)return bad('a bucket and quantity could not be read');exp.push({store:'qcDispositions',size:m[2],kind:k[1],qty:Number(k[2])});}
    return{ok:true,kind:kind,po:m[1],by:by,expected:exp};
  }
  if(kind==='rework'){
    const m=/^(\S+) (.+?) — (.+)$/.exec(body);if(!m)return bad('the rework text does not match the writer\'s template');
    const a=/^fixed (\d+), failed (\d+)(?: \([^)]*\))?$/.exec(m[3]);
    if(a)return{ok:true,kind:kind,po:m[1],by:by,expected:[{store:'qcDispositions',size:m[2],kind:'rework_to_barcode',qty:Number(a[1])},{store:'qcDispositions',size:m[2],kind:'rework_to_bstock',qty:Number(a[2])}].filter(x=>x.qty>0)};
    const b=/^(\d+) → (barcode|bstock)$/.exec(m[3]);
    if(b)return{ok:true,kind:kind,po:m[1],by:by,expected:[{store:'qcDispositions',size:m[2],kind:b[2]==='barcode'?'rework_to_barcode':'rework_to_bstock',qty:Number(b[1])}]};
    return bad('the rework outcome could not be read');
  }
  const m=/^(\S+) (.+?)×(\d+) → (\S+)$/.exec(body);   // bstock
  if(!m)return bad('the B-stock text does not match the writer\'s template');
  return{ok:true,kind:kind,po:m[1],by:by,expected:[{store:'bstock',size:m[2],kind:'',qty:Number(m[3])}]};
}
function _qcdcIsVoidRow(e){return !!e&&(!!e.voidOf||!!e.voided||(Number(e.qty)||0)<0);}

/* activityRows: [{action,detail,ts,user,u}], pos: PO documents (id + the four arrays), bstockItems: bstock_items documents.
   -> {perPo:[{po,suspected:[],matched,unparsed:[],voidRows}], totals} */
function qcdcCompare(activityRows,pos,bstockItems,opts){
  const win=opts&&typeof opts.window==='number'?opts.window:QCDC_WINDOW_MS;
  const byPo={};
  (Array.isArray(pos)?pos:[]).forEach(p=>{
    if(!p||!p.id)return;
    const pools={packingReceipts:[],stockTransfers:[],qcDispositions:[],bstock:[]};let voids=0;
    ['packingReceipts','stockTransfers','qcDispositions'].forEach(k=>{
      (Array.isArray(p[k])?p[k]:[]).forEach(e=>{if(!e||typeof e!=='object')return;if(_qcdcIsVoidRow(e)){voids++;return;}pools[k].push({e:e,t:_qcdcEntryTime(e),used:false,qty:Number(e.qty)||0});});
    });
    byPo[p.id]={pools:pools,voids:voids};
  });
  (Array.isArray(bstockItems)?bstockItems:[]).forEach(it=>{
    if(!it||!it.poId||!byPo[it.poId])return;
    if(_qcdcIsVoidRow(it))return;
    byPo[it.poId].pools.bstock.push({e:it,t:_qcdcEntryTime(it),used:false,qty:Number(it.qty)||0});
  });
  const rows=(Array.isArray(activityRows)?activityRows:[]).map(r=>({r:r,t:_qcdcMs(r&&r.ts)})).sort((a,b)=>(a.t||0)-(b.t||0));
  const out={};const T={rows:0,checkedRows:0,matched:0,suspected:0,unparsed:0,unknownPo:0,skipped:0};
  const slot=po=>out[po]||(out[po]={po:po,suspected:[],matched:0,unparsed:[],voidRows:byPo[po]?byPo[po].voids:0});
  rows.forEach(x=>{
    const r=x.r,P=qcdcParseActivity(r);
    if(P.ignore)return;
    T.rows++;
    if(P.skip){T.skipped++;return;}
    const text=String(r.detail||'');
    const who=String(r.user||'');
    if(!P.ok){T.unparsed++;slot('(unreadable rows)').unparsed.push({kind:P.kind,at:x.t,by:who,activityText:text,why:P.why});return;}
    if(!byPo[P.po]){T.unknownPo++;slot(P.po).unparsed.push({kind:P.kind,at:x.t,by:P.by,activityText:text,why:'this PO is not in the loaded PO list, so its arrays could not be read'});return;}
    T.checkedRows++;
    const rec=slot(P.po);
    P.expected.forEach(ex=>{
      const pool=byPo[P.po].pools[ex.store];
      let cands=pool.filter(c=>!c.used&&String(c.e.size)===String(ex.size)&&(ex.kind?c.e.kind===ex.kind:true)&&(ex.transferId?c.e.transferId===ex.transferId:true)&&(ex.transferId||x.t===null||c.t===null||Math.abs(c.t-x.t)<=win));
      cands.sort((a,b)=>Math.abs((a.t===null?0:a.t)-(x.t||0))-Math.abs((b.t===null?0:b.t)-(x.t||0)));
      let pick=null;
      const exact=cands.find(c=>c.qty===ex.qty);
      if(exact)pick=[exact];
      else{let sum=0;const acc=[];for(let i=0;i<cands.length&&sum<ex.qty;i++){if(sum+cands[i].qty>ex.qty)continue;acc.push(cands[i]);sum+=cands[i].qty;}if(sum===ex.qty&&acc.length)pick=acc;}
      if(pick){pick.forEach(c=>{c.used=true;});rec.matched++;T.matched++;return;}
      const have=cands.reduce((a,c)=>a+c.qty,0);
      T.suspected++;
      rec.suspected.push({kind:QCDC_LABEL[P.kind],size:ex.size,bucket:ex.kind||'',qty:ex.qty,at:x.t,by:P.by||who,activityText:text,
        why:cands.length?('entries of that size'+(ex.kind?' and bucket':'')+' exist near that time but add up to '+have+', not '+ex.qty):('no '+(ex.kind?ex.kind+' ':'')+'entry for size '+ex.size+(ex.transferId?' on '+ex.transferId:' near that time')+' is on the PO')});
    });
  });
  const perPo=Object.keys(out).sort().map(k=>out[k]);
  T.poCount=perPo.length;T.poWithSuspected=perPo.filter(p=>p.suspected.length).length;T.couldNotCheck=T.unparsed+T.unknownPo;
  return{perPo:perPo,totals:T};
}

/* ── loading (read only, bounded, never rejects) ── */
let _qcdc={state:null,busy:false};
function _qcdcTimeout(p,ms,what){return Promise.race([p,new Promise((_,rej)=>setTimeout(()=>rej(new Error(what+' took longer than '+Math.round(ms/1000)+' s')),ms))]);}
function _qcdcRead(name,q){
  return _qcdcTimeout(Promise.resolve().then(()=>getDocs(q)),20000,name).then(s=>{
    if(s&&s.metadata&&s.metadata.fromCache)throw new Error('answered from this device\'s copy, not the server');
    return s.docs.map(d=>Object.assign({},d.data(),{_id:d.id}));
  }).catch(e=>{throw new Error(name+': '+(e&&e.message||e));});
}
async function qcdcLoad(){
  if(!qcdcCan())return{status:'denied'};
  try{
    if(typeof getDocs!=='function'||typeof query!=='function'||typeof collection!=='function')throw new Error('the database bridge is not available');
    const pos=(typeof allPOs!=='undefined'&&Array.isArray(allPOs))?allPOs:null;
    if(!pos||!pos.length)throw new Error('the PO list is not loaded (open the PO Registry once, then check again)');
    const acts=await _qcdcRead('activity',query(collection(db,'activity'),orderBy('ts','desc'),limit(QCDC_LIMIT)));
    const bs=await _qcdcRead('bstock_items',collection(db,'bstock_items'));
    const res=qcdcCompare(acts,pos,bs);
    const ts=acts.map(a=>_qcdcMs(a.ts)).filter(t=>t!==null);
    res.coverage={rows:acts.length,limit:QCDC_LIMIT,capped:acts.length>=QCDC_LIMIT,from:ts.length?Math.min.apply(null,ts):null,to:ts.length?Math.max.apply(null,ts):null,pos:pos.length,bstock:bs.length};
    return{status:'ok',result:res};
  }catch(e){return{status:'error',error:String(e&&e.message||e)};}
}

/* ── the panel ── */
function _qcdcEl(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined&&txt!==null)e.textContent=String(txt);return e;}
function _qcdcFmt(ms){if(ms===null||ms===undefined||!isFinite(ms))return 'unknown time';return new Date(ms+5*3600000).toISOString().slice(0,16).replace('T',' ')+' PKT';}
function qcdcPaintInto(host,state){
  while(host.firstChild)host.removeChild(host.firstChild);
  const box=_qcdcEl('div','qcdc-panel');box.id='qcdc-panel';
  const head=_qcdcEl('div','qcdc-head');
  head.appendChild(_qcdcEl('div','qcdc-title','QC data check'));
  const close=_qcdcEl('button','qcdc-btn','Close');close.type='button';close.addEventListener('click',function(){qcdcClose();});head.appendChild(close);
  box.appendChild(head);host.appendChild(box);
  if(!qcdcCan()||(state&&state.status==='denied')){box.appendChild(_qcdcEl('p','qcdc-note','✕ This check is for Afnan, Ammar and Mustafa only. Nothing was loaded.'));return;}
  box.appendChild(_qcdcEl('p','qcdc-note','Read-only. This screen compares the Activity Log with the QC records on each PO and lists what looks missing. It changes nothing.'));
  if(!state||state.status==='loading'){box.appendChild(_qcdcEl('p','qcdc-state','… Reading the Activity Log and the PO records. Nothing is shown until both have been read.'));return;}
  if(state.status==='error'){
    const a=_qcdcEl('div','qcdc-alert','✕ Could not check: '+state.error+'. This is not a clean result: nothing was compared.');a.setAttribute('role','alert');box.appendChild(a);
    const r=_qcdcEl('button','qcdc-btn','Retry');r.type='button';r.addEventListener('click',function(){qcdcRun();});box.appendChild(r);return;
  }
  const R=state.result,T=R.totals,C=R.coverage;
  box.appendChild(_qcdcEl('p','qcdc-cover','Read '+C.rows+' Activity Log rows ('+_qcdcFmt(C.from)+' to '+_qcdcFmt(C.to)+'), '+C.pos+' POs and '+C.bstock+' B-stock items.'+(C.capped?' The newest '+C.limit+' rows were read; older rows were NOT checked.':' That is every row there is.')));
  const tiles=_qcdcEl('div','qcdc-tiles');
  [['Looks fine',T.matched,'✓','ok'],['Suspected lost',T.suspected,'⚠','warn'],['Could not check',T.couldNotCheck,'?','info']].forEach(function(t){
    const d=_qcdcEl('div','qcdc-tile qcdc-'+t[3]);d.appendChild(_qcdcEl('span','qcdc-tn',t[1]));d.appendChild(_qcdcEl('span','qcdc-tl',t[2]+' '+t[0]));tiles.appendChild(d);
  });
  box.appendChild(tiles);
  const ex=_qcdcEl('div','qcdc-explain');
  ex.appendChild(_qcdcEl('p','qcdc-p','A suspected loss means the Activity Log says someone saved an entry, but the PO has no matching entry of that size and quantity at about that time. It is not proof: the entry may have been corrected later, the log text may be from an older version, or the PO list may be out of date. What to do: ask the two people involved what they saw; if they confirm the entry is missing, record it again in the normal screen. This screen never changes anything.'));
  ex.appendChild(_qcdcEl('p','qcdc-p','Not covered: new-style QC lots (they keep their own history), carton transfers ('+T.skipped+' in the log), and anything saved before the oldest row read.'));
  box.appendChild(ex);
  const ex2=_qcdcEl('button','qcdc-btn','Export to Excel');ex2.type='button';ex2.addEventListener('click',function(){qcdcExport();});
  const re=_qcdcEl('button','qcdc-btn','Check again');re.type='button';re.addEventListener('click',function(){qcdcRun();});
  const bar=_qcdcEl('div','qcdc-bar');bar.appendChild(ex2);bar.appendChild(re);box.appendChild(bar);
  const flagged=R.perPo.filter(p=>p.suspected.length);
  if(!flagged.length){box.appendChild(_qcdcEl('p','qcdc-state',T.matched?'✓ No suspected losses in the rows that could be checked.':'Nothing could be compared.'));}
  flagged.forEach(function(p){
    const sec=_qcdcEl('div','qcdc-po');
    sec.appendChild(_qcdcEl('div','qcdc-poh',p.po+' · '+p.suspected.length+' suspected · '+p.matched+' matched'+(p.voidRows?' · '+p.voidRows+' void/negative rows on the PO':'')));
    p.suspected.forEach(function(s){
      const r=_qcdcEl('div','qcdc-row');
      r.appendChild(_qcdcEl('div','qcdc-what','⚠ '+s.kind+': size '+s.size+(s.bucket?' '+s.bucket:'')+' × '+s.qty));
      r.appendChild(_qcdcEl('div','qcdc-meta',_qcdcFmt(s.at)+' · '+s.by));
      r.appendChild(_qcdcEl('div','qcdc-said','Activity said: '+s.activityText));
      r.appendChild(_qcdcEl('div','qcdc-why','Why flagged: '+s.why));
      sec.appendChild(r);
    });
    box.appendChild(sec);
  });
  const un=R.perPo.filter(p=>p.unparsed.length);
  if(un.length){
    const d=_qcdcEl('details','qcdc-un');d.appendChild(_qcdcEl('summary','',''+T.couldNotCheck+' rows could not be checked'));
    un.forEach(function(p){p.unparsed.forEach(function(u){d.appendChild(_qcdcEl('div','qcdc-uline',p.po+' · '+_qcdcFmt(u.at)+' · '+u.activityText+' — '+u.why));});});
    box.appendChild(d);
  }
}
function _qcdcHost(){return document.getElementById('qcd-host')||document.getElementById('main-content');}
async function qcdcRun(){
  const h=_qcdcHost();if(!h||_qcdc.busy)return;
  _qcdc.busy=true;_qcdc.state={status:'loading'};qcdcPaintInto(h,_qcdc.state);
  try{_qcdc.state=await qcdcLoad();}finally{_qcdc.busy=false;}
  const h2=_qcdcHost();if(h2)qcdcPaintInto(h2,_qcdc.state);
  return _qcdc.state;
}
function qcdcOpen(){if(!qcdcCan())return;return qcdcRun();}
function qcdcClose(){if(typeof qcdPaintBody==='function')qcdPaintBody();else if(typeof showPage==='function')showPage('qc-dept');}
function qcdcHeaderButton(){
  if(!qcdcCan())return null;
  const b=_qcdcEl('button','qcdc-open','QC data check');b.type='button';b.addEventListener('click',function(){qcdcOpen();});return b;
}
function qcdcRows(result){
  const susp=[['PO','Action','Size','Bucket','Qty','When (PKT)','By','Activity said','Why flagged']],un=[['PO','Action','When (PKT)','By','Activity said','Why not checked']];
  result.perPo.forEach(p=>{
    p.suspected.forEach(s=>susp.push([p.po,s.kind,s.size,s.bucket,s.qty,_qcdcFmt(s.at),s.by,s.activityText,s.why]));
    p.unparsed.forEach(u=>un.push([p.po,u.kind||'',_qcdcFmt(u.at),u.by,u.activityText,u.why]));
  });
  const T=result.totals,C=result.coverage||{};
  const sum=[['QC data check'],['Rows read',C.rows],['From',_qcdcFmt(C.from)],['To',_qcdcFmt(C.to)],['Capped at '+QCDC_LIMIT+' rows',C.capped?'yes (older rows not checked)':'no'],['Looks fine',T.matched],['Suspected lost',T.suspected],['Could not check',T.couldNotCheck],['Carton transfers skipped',T.skipped],['Note','A suspected loss is not proof. This file was made by a read-only check.']];
  return{summary:sum,suspected:susp,unchecked:un};
}
async function qcdcExport(){
  const st=_qcdc.state;
  if(!st||st.status!=='ok'){if(typeof showToast==='function')showToast('Run the check first.',true);return false;}
  if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){if(typeof showToast==='function')showToast('The spreadsheet library did not load - refresh and try again.',true);return false;}
  try{
    const r=qcdcRows(st.result),wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(r.summary),'Summary');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(r.suspected),'Suspected lost');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(r.unchecked),'Could not check');
    XLSX.writeFile(wb,'qc-data-check.xlsx');return true;
  }catch(e){if(typeof showToast==='function')showToast('Could not make the file: '+(e&&e.message||e),true);return false;}
}
if(typeof module!=='undefined'&&module.exports)module.exports={qcdcCan,qcdcParseActivity,qcdcCompare,qcdcRows,QCDC_USERS};

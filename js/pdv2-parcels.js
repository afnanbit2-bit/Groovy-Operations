/* pdv2-parcels (Dec 2026, Project Denim v2 phase 3): the Parcels tab's date range, Excel export and parcel detail sheet. UI and DERIVED data only: no Firestore read or write, no new
   collection, no rule. Classic script in the one shared scope, so every global starts with pdv2pc or _pdv2pc. Built with createElement and textContent only.
   Two halves. PURE (node-testable, no DOM, no other file): the range presets (calendar days in Pakistan time, as the parcels' `day` is), the status tally, the export column table
   (PDV2PC_EXPORT, keyed by AUDIENCE: only `owner` exists; a later partner-facing export adds its own key and reuses the mapping) and the status timeline. RENDER half: the range
   button and sheet, the export preview sheet and the parcel detail sheet, built on pdv2SheetOpen / pdv2Toast (js/pdv2-ui.js) and the page helpers of js/project-denim.js, which is loaded
   after this file and only called at click time.
   The export NEVER carries Groovy's revenue share: no column of PDV2PC_EXPORT may name it (a test holds that). `babar` (Babar and accounts) is the reduced sheet: CN, units, customer name, total. The timeline lists only what the parcel record carries (dates PostEx
   gave, the CPR dates, the warehouse receipt); a step without a date says so and nothing is invented. */

/* ── pure: date range ─────────────────────────────────────────────────────────────────────────────────────────────── */
const PDV2PC_PRESETS=[['today','Today'],['7','Last 7 days'],['30','Last 30 days'],['month','This month'],['last','Last month'],['all','All time'],['custom','Custom']];
const PDV2PC_MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function pdv2pcValidDay(s){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s==null?'':s));if(!m)return false;
  const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));
  return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3];
}
function pdv2pcAddDays(day,n){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(day);return new Date(Date.UTC(+m[1],+m[2]-1,+m[3]+n)).toISOString().slice(0,10);}
function pdv2pcDayText(d,withYear){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d||''));
  return m?parseInt(m[3],10)+' '+PDV2PC_MONTHS[parseInt(m[2],10)-1]+(withYear===false?'':' '+m[1]):'';
}
// today = 'YYYY-MM-DD' (Pakistan day). Returns {id, from, to, label}; from/to are '' when open. "This month" runs from the 1st to today (no order is dated in the future);
// "Last month" is the whole previous calendar month, across a year end too. Custom: bad dates are dropped, a reversed pair is swapped.
function pdv2pcRange(id,today,custom){
  const p=PDV2PC_PRESETS.filter(x=>x[0]===id)[0],t=pdv2pcValidDay(today)?today:'';
  const out={id:p?p[0]:'all',from:'',to:'',label:p?p[1]:'All time'};
  if(!p||!t||out.id==='all')return out;
  if(id==='today'){out.from=t;out.to=t;}
  else if(id==='7'){out.from=pdv2pcAddDays(t,-6);out.to=t;}
  else if(id==='30'){out.from=pdv2pcAddDays(t,-29);out.to=t;}
  else if(id==='month'){out.from=t.slice(0,8)+'01';out.to=t;}
  else if(id==='last'){const first=t.slice(0,8)+'01',end=pdv2pcAddDays(first,-1);out.to=end;out.from=end.slice(0,8)+'01';}
  else{
    let a=custom&&pdv2pcValidDay(custom.from)?custom.from:'',b=custom&&pdv2pcValidDay(custom.to)?custom.to:'';
    if(a&&b&&a>b){const x=a;a=b;b=x;}
    out.from=a;out.to=b;
  }
  return out;
}
function pdv2pcRangeDates(r){
  if(!r.from&&!r.to)return'';
  if(r.from&&r.to&&r.from===r.to)return pdv2pcDayText(r.from);
  const y=r.from&&r.to&&r.from.slice(0,4)===r.to.slice(0,4);
  return(r.from?pdv2pcDayText(r.from,!y):'start')+' - '+(r.to?pdv2pcDayText(r.to):'today');
}
// '' when both are good dates in order, else the sentence for the sheet.
function pdv2pcCustomCheck(from,to){
  if(!pdv2pcValidDay(from)||!pdv2pcValidDay(to))return'Pick both dates.';
  if(from>to)return'The first date must be on or before the second.';
  return'';
}
// The tally the status tiles and chips show, over a list that already has every filter EXCEPT status.
function pdv2pcTally(list,bucketIds){
  const out={n:list.length,counts:{},cod:{},noRecord:{none:0,before:0}};
  bucketIds.forEach(id=>{out.counts[id]=0;out.cod[id]=0;});
  list.forEach(p=>{
    if(out.counts[p.bucket]===undefined)return;
    out.counts[p.bucket]++;
    if(p.cod!=null)out.cod[p.bucket]+=p.cod;
    if(p.bucket==='norecord'&&(p.sub==='none'||p.sub==='before'))out.noRecord[p.sub]++;
  });
  return out;
}
// The filters in words, for the export preview and the "Export info" sheet. f = {status label or '', range {label,from,to}, q, mixed}.
function pdv2pcFilterWords(f){
  const w=[],r=f.range||{id:'all'};
  if(r.id!=='all'){const d=pdv2pcRangeDates(r);w.push('Order date: '+(r.id==='custom'?(d||'custom'):r.label+(d?' ('+d+')':'')));}
  if(f.status)w.push('Status: '+f.status);
  if(f.q)w.push('Search: "'+f.q+'"');
  if(f.mixed)w.push('Mixed parcels only');
  return w;
}

/* ── pure: export ─────────────────────────────────────────────────────────────────────────────────────────────────── */
// A cell that is text and starts with = + - @ (or a tab / carriage return) would run as a formula in Excel: prefix an apostrophe. Numbers are untouched.
function pdv2pcSafe(v){
  if(typeof v!=='string')return v;
  return/^[=+\-@\t\r]/.test(v)?"'"+v:v;
}
// One table, keyed by audience. get(p,ctx) -> string | number | ''. ctx = {bucket:p=>label, pay:p=>payment label}. Money is the WHOLE parcel (a mixed parcel's COD covers the other products too).
const PDV2PC_EXPORT={
  owner:[
    {h:'Order #',get:p=>'#'+p.orderNumber},
    {h:'Order date',get:p=>p.day||''},
    {h:'CN',get:p=>p.cn||''},
    {h:'Status',get:(p,c)=>c.bucket(p)},
    {h:'PostEx status',get:p=>p.raw||''},
    {h:'Products',get:p=>p.items.map(i=>i.title+' · '+(i.size||'?')+' × '+i.qty).join('; ')},
    {h:'Babar units',get:p=>p.babarQty},
    {h:'Mixed parcel',get:p=>p.mixed?'Yes':'No'},
    {h:'COD, whole parcel (Rs)',get:p=>p.cod==null?'':p.cod},
    {h:'Courier fee + tax (Rs)',get:p=>p.pay&&p.cod!=null?p.pay.fee+p.pay.tax:''},
    {h:'Expected net (Rs)',get:p=>p.pay&&p.bucket==='delivered'&&p.pay.net!=null?p.pay.net:''},
    {h:'Payment',get:(p,c)=>c.pay(p)},
    {h:'CPR no.',get:p=>p.pay?[p.pay.c1,p.pay.c2].filter(Boolean).join(' + '):''},
    {h:'CPR date',get:p=>p.pay?[p.pay.d1,p.pay.d2].filter(Boolean).join(' + '):''}
  ],
  // The partner / accounts sheet (plan-v2 section 2): CN, units in the CN, customer name, total. Nothing else, and never Groovy's share.
  babar:[
    {h:'CN',get:p=>p.cn||''},
    {h:'Order #',get:p=>'#'+p.orderNumber},
    {h:'Order date',get:p=>p.day||''},
    {h:'Status',get:(p,c)=>c.bucket(p)},
    {h:'Units in CN',get:p=>p.babarQty},
    {h:'Customer name',get:p=>p.customerName||'not captured'},
    {h:'Total (Rs)',get:p=>pdv2pcTotal(p)}
  ]
};
// The parcel's total as the partner sees it: the courier COD when PostEx has one, else the Shopify order total. Whole parcel (a mixed parcel's total covers its other lines too). '' when neither exists.
function pdv2pcTotal(p){const v=p.cod!=null?p.cod:(Number(p.total)>0?Number(p.total):null);return v===null?'':v;}
// {audience, head:[..], rows:[[..]]} with one row per parcel in `list`, in the order given; null for an audience that has no column set.
function pdv2pcExport(list,audience,ctx){
  const cols=PDV2PC_EXPORT[audience];if(!cols)return null;
  return{audience,head:cols.map(c=>c.h),rows:list.map(p=>cols.map(c=>pdv2pcSafe(c.get(p,ctx))))};
}

/* ── pure: status timeline ────────────────────────────────────────────────────────────────────────────────────────── */
// Steps [{label, sub, state:'done'|'cur'|'pending'}] from what the parcel record carries. rc = pdReceiptOf(cn) ({kind, doc}). No date on record is said, never guessed.
function pdv2pcTimeline(p,rc){
  const st=[],add=(label,sub,state)=>st.push({label,sub,state});
  const dt=(d,none)=>d?pdv2pcDayText(d):(none||'date not on record');
  add('Ordered on Shopify',dt(p.day),'done');
  if(p.bucket==='norecord'){
    add('No PostEx record',p.sub==='before'?'the order is older than PostEx history':'not booked with PostEx yet','cur');
    return st;
  }
  add('Booked with PostEx',dt(p.pxDay),'done');
  if(p.bucket==='delivered'){
    add('Delivered',dt(p.deliveryDay),'done');
    const y=p.pay;
    if(y){
      [[y.c1,y.d1],[y.c2,y.d2]].forEach(c=>{if(c[0])add('On CPR '+c[0],dt(c[1]),'done');});
      if(y.settle)add('Settled by PostEx',dt(y.settleDay),'done');
      else if(y.c1||y.c2)add('Settled by PostEx','not marked settled','pending');
      else if(y.cod!=null&&y.cod>0)add('Remitted on a CPR','no CPR number yet','pending');
    }
  }else if(p.bucket==='returned'){
    add('Returned by PostEx',p.raw?'PostEx: '+p.raw:'status on record','done');
    const k=rc&&rc.kind;
    if(k==='received')add('Received at the warehouse',dt(rc.doc&&rc.doc.receivedDay)+(rc.doc&&(rc.doc.receivedByName||rc.doc.receivedBy)?' by '+(rc.doc.receivedByName||rc.doc.receivedBy):''),'done');
    else add('Received at the warehouse',k==='unavailable'?'receipt records could not be read':k==='void'?'receipt voided':k==='pending'?'reading receipts…':'not received yet','pending');
  }else if(p.bucket==='dispatched'||p.bucket==='out'){
    add(p.bucket==='out'?'Out for delivery':'With the courier',p.raw?'PostEx: '+p.raw:'','cur');
    add('Delivered','not yet','pending');
  }else{
    add(p.raw||'PostEx status',p.bucket==='unmapped'?'this page does not know the status':'not dispatched','cur');
  }
  if(!st.some(s=>s.state==='cur')){for(let i=st.length-1;i>=0;i--)if(st[i].state==='done'){st[i].state='cur';break;}}
  return st;
}

/* ── render: shared bits ──────────────────────────────────────────────────────────────────────────────────────────── */
function _pdv2pcH(text){return _pdv2El('h4','pdv2-pc-h',text);}
function _pdv2pcKv(card,k,v){const r=_pdv2El('div','pdv2-pc-kv');r.appendChild(_pdv2El('span','pdv2-pc-k',k));r.appendChild(_pdv2El('span','pdv2-pc-v',v===''||v==null?'-':v));card.appendChild(r);}

/* ── render: the date range button and sheet ──────────────────────────────────────────────────────────────────────── */
function pdv2pcRangeNow(){return pdv2pcRange(_pdPf.rng,pdPktDay(),{from:_pdPf.cf,to:_pdPf.ct});}
// o (optional, the Payments tab and the print sheet use it): {range: a pdv2pcRange result, id: the button's id, onOpen: fn}. No argument = the Parcels tab's order-date filter.
function pdv2pcRangeButton(o){
  o=o||{};
  const r=o.range||pdv2pcRangeNow();
  const w=_pdv2El('div','pd-f pd-f-range');w.appendChild(_pdv2El('span','pd-f-l',o.label||'Order date'));
  const b=_pdv2El('button','pd-in pdv2-pc-rb'+(r.id!=='all'?' on':''));b.id=o.id||'pd-f-range';b.setAttribute('type','button');b.setAttribute('aria-haspopup','dialog');
  b.appendChild(pdv2Icon('calendar'));
  b.appendChild(_pdv2El('span','pdv2-pc-rb-t',r.id==='custom'?(pdv2pcRangeDates(r)||'Custom'):r.label));
  b.appendChild(pdv2Icon('chevron','pdv2-pc-rb-c'));
  b.addEventListener('click',o.onOpen||pdv2pcRangeOpen);
  w.appendChild(b);return w;
}
// X (optional): {title, cur: fn -> the current range, onPick: fn(id, custom)} picks for another tab; a click passes an Event, which has no onPick, so the default is the Parcels filter.
function pdv2pcRangeOpen(X){
  X=X&&typeof X.onPick==='function'?X:null;
  const today=pdPktDay(),cur=X?X.cur():pdv2pcRangeNow();
  const pick=(id,custom)=>{if(X)X.onPick(id,custom);else pdSetRange(id,custom);};
  const box=_pdv2El('div','pdv2-pc-rs');
  const ul=_pdv2El('div','pdv2-pc-presets');ul.setAttribute('role','group');ul.setAttribute('aria-label','Date range');
  const cu=_pdv2El('div','pdv2-pc-custom');
  let showCustom=cur.id==='custom';
  const rowFor=(id,label)=>{
    const on=id===cur.id;
    const b=_pdv2El('button','pdv2-pc-pre'+(on?' on':''));b.setAttribute('type','button');b.setAttribute('aria-pressed',on?'true':'false');
    const t=_pdv2El('span','pdv2-pc-pre-t');t.appendChild(_pdv2El('b','',label));
    const sub=id==='custom'?(cur.id==='custom'?pdv2pcRangeDates(cur):'pick two dates'):(id==='all'?'every order':pdv2pcRangeDates(pdv2pcRange(id,today)));
    if(sub)t.appendChild(_pdv2El('small','',sub));
    b.appendChild(t);if(on)b.appendChild(pdv2Icon('check'));
    b.addEventListener('click',()=>{
      if(id==='custom'){showCustom=true;cu.hidden=false;Array.prototype.forEach.call(ul.children,x=>{const o=x===b;x.classList.toggle('on',o);x.setAttribute('aria-pressed',o?'true':'false');});from.focus();return;}
      pick(id);pdv2SheetClose();
    });
    return b;
  };
  PDV2PC_PRESETS.forEach(p=>ul.appendChild(rowFor(p[0],p[1])));
  box.appendChild(ul);
  const mk=(id,label,val)=>{const l=_pdv2El('label','pdv2-pc-df');l.appendChild(_pdv2El('span','pd-f-l',label));const i=document.createElement('input');i.setAttribute('type','date');i.className='pd-in';i.id=id;i.value=val;l.appendChild(i);return[l,i];};
  const a=mk('pdv2-pc-from','From',cur.from||pdv2pcAddDays(today,-29)),z=mk('pdv2-pc-to','To',cur.to||today),from=a[1],to=z[1];
  const row=_pdv2El('div','pdv2-pc-drow');row.appendChild(a[0]);row.appendChild(z[0]);cu.appendChild(row);
  const err=_pdv2El('div','pdv2-pc-err');err.setAttribute('role','alert');cu.appendChild(err);
  const ap=_pdv2El('button','pd-btn pd-btn-primary pdv2-pc-apply','Apply');ap.setAttribute('type','button');
  ap.addEventListener('click',()=>{
    const e=pdv2pcCustomCheck(from.value,to.value);
    if(e){err.textContent=e;return;}
    pick('custom',{from:from.value,to:to.value});pdv2SheetClose();
  });
  cu.appendChild(ap);cu.hidden=!showCustom;box.appendChild(cu);
  pdv2SheetOpen(X&&X.title||'Date range',box);
}

/* ── render: Excel export ─────────────────────────────────────────────────────────────────────────────────────────── */
let _pdv2pcX=null; // the export the open sheet will download: {x:{head,rows}, words:[..], name}
function pdv2pcExportCtx(){return{bucket:p=>{const l=_pdBucketOf(p.bucket).label;return p.bucket==='norecord'?(p.sub==='before'?'No courier record - before PostEx history':'No PostEx record yet'):l;},pay:p=>{if(!p.pay||(p.bucket!=='delivered'&&p.bucket!=='returned'))return'';return _pdPayOf(pdPayState(p,pdPktDay()).id).label;}};}
function pdv2pcExportButton(){
  const b=_pdv2El('button','pd-btn pdv2-pc-xb');b.id='pd-f-export';b.setAttribute('type','button');
  b.appendChild(pdv2Icon('download'));b.appendChild(_pdv2El('span','','Export to Excel'));
  b.addEventListener('click',pdv2pcExportOpen);return b;
}
// Builds the export for exactly the rows the list shows (every filter, the whole list, not just the first page) and opens the preview.
function pdv2pcExportOpen(){
  const v=_pdPcView();if(!v)return false;
  const x=pdv2pcExport(v.list,pdv2rlAudience(),pdv2pcExportCtx());
  const words=pdv2pcFilterWords({range:v.range,status:_pdPf.status?_pdBucketOf(_pdPf.status).label:'',q:String(_pdPf.q||'').trim(),mixed:_pdPf.mixed});
  _pdv2pcX={x,words,name:'Denim-parcels-'+pdPktDay()+'.xlsx'};
  const n=x.rows.length,box=_pdv2El('div','pdv2-pc-xs');
  const card=_pdv2El('div','pdv2-pc-card');
  _pdv2pcKv(card,'Rows',n);_pdv2pcKv(card,'Columns',x.head.length);_pdv2pcKv(card,'Filters',words.length?words.join(' · '):'none (every parcel)');
  box.appendChild(card);
  box.appendChild(_pdv2pcH(n?'Preview (first '+Math.min(5,n)+')':'Preview'));
  if(n){
    const w=_pdv2El('div','pdv2-pc-xtw');w.setAttribute('tabindex','0');w.setAttribute('role','region');w.setAttribute('aria-label','Preview of the first rows');
    const t=_pdv2El('table','pdv2-pc-xt'),hr=_pdv2El('tr');x.head.forEach(h=>hr.appendChild(_pdv2El('th','',h)));t.appendChild(hr);
    x.rows.slice(0,5).forEach(r=>{const tr=_pdv2El('tr');r.forEach(c=>tr.appendChild(_pdv2El('td','',c)));t.appendChild(tr);});
    w.appendChild(t);box.appendChild(w);
  }else box.appendChild(_pdv2El('div','pdv2-pc-none','No rows to export for these filters.'));
  const dl=_pdv2El('button','pd-btn pd-btn-primary pdv2-pc-dl','Download .xlsx');dl.setAttribute('type','button');if(!n)dl.disabled=true;
  dl.addEventListener('click',pdv2pcExportDownload);box.appendChild(dl);
  box.appendChild(_pdv2El('p','pd-note','Money is per whole parcel: a mixed parcel\'s COD also covers the other products. Expected net is COD minus PostEx fee and tax, not PostEx\'s confirmed amount.'));
  pdv2SheetOpen('Export to Excel',box,true);
  return true;
}
async function pdv2pcExportDownload(){
  const E=_pdv2pcX;if(!E)return false;
  if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){pdv2Toast('The Excel library is not loaded on this page: nothing was exported.',4200);return false;}
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([E.x.head].concat(E.x.rows)),'Parcels');
  const info=[['Project Denim parcels export'],['Rows',E.x.rows.length],['Filters',E.words.length?E.words.join(' · '):'none'],['Exported on',pdPktDay()],['Source','GRVY Operations; derived from the parcel board, read-only. Money is per whole parcel.']];
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(info),'Export info');
  XLSX.writeFile(wb,E.name);
  pdv2SheetClose();
  pdv2Toast('Downloaded '+E.x.rows.length+' parcel'+(E.x.rows.length===1?'':'s')+' · '+E.name,3600);
  return true;
}

/* ── render: parcel detail sheet ──────────────────────────────────────────────────────────────────────────────────── */
function pdv2pcCopy(text,done){
  const ok=()=>{if(done)done(true);};
  try{
    if(typeof navigator!=='undefined'&&navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(ok,()=>{if(done)done(false);});return;}
  }catch(e){}
  if(done)done(false);
}
function pdv2pcDetailOpen(p){
  const box=_pdv2El('div','pdv2-pc-ds');
  const chips=_pdv2El('div','pdv2-pc-chips');chips.appendChild(_pdChip(p));
  if(p.pay&&(p.bucket==='delivered'||p.bucket==='returned'))chips.appendChild(_pdPayChip(p));
  const rc=_pdRcvChip(p);if(rc)chips.appendChild(rc);
  box.appendChild(chips);
  const cnr=_pdv2El('div','pdv2-pc-cn');cnr.appendChild(_pdv2El('span','pdv2-pc-cn-t',p.cn?'CN '+p.cn:'No CN'));
  if(p.cn){
    const cb=_pdv2El('button','pd-btn pdv2-pc-copy','Copy CN');cb.setAttribute('type','button');
    cb.addEventListener('click',()=>pdv2pcCopy(p.cn,ok=>{cb.textContent=ok?'Copied':'Copy failed';pdv2Toast(ok?'CN copied':'Could not copy: select the number and copy it',2200);}));
    cnr.appendChild(cb);
  }
  box.appendChild(cnr);
  // money, from the existing pay-state (whole parcel)
  box.appendChild(_pdv2pcH('Money (whole parcel)'));
  const m=_pdv2El('div','pdv2-pc-card');
  const y=p.pay,show=y&&(p.bucket==='delivered'||p.bucket==='returned');
  _pdv2pcKv(m,'COD',p.cod==null?(p.bucket==='norecord'?'unknown - no courier record':'not recorded'):pdMoney(p.cod));
  if(show){
    const ps=pdPayState(p,pdPktDay());
    _pdv2pcKv(m,'Payment',_pdPayOf(ps.id).label+(ps.overdue?' · overdue ('+ps.days+' days)':''));
    if(y.cod!=null){_pdv2pcKv(m,'Courier fee',pdMoney(y.fee));_pdv2pcKv(m,'Tax',pdMoney(y.tax));}
    if(p.bucket==='delivered'&&y.cod!==null)_pdv2pcKv(m,'Expected net',pdMoney(y.net));
    if(p.bucket==='returned')_pdv2pcKv(m,'Return charge',pdMoney(y.charge));
    if(y.c1)_pdv2pcKv(m,'CPR no.',y.c1+(y.d1?' · '+pdDayText(y.d1):''));
    if(y.c2)_pdv2pcKv(m,'CPR no. (2)',y.c2+(y.d2?' · '+pdDayText(y.d2):''));
  }
  box.appendChild(m);
  // units / lines
  box.appendChild(_pdv2pcH('Babar units ('+p.babarQty+')'));
  const L=_pdv2El('div','pdv2-pc-card');
  p.items.forEach(i=>{
    const r=_pdv2El('div','pdv2-pc-line');
    r.appendChild(_pdv2El('span','pdv2-pc-line-t',i.title));
    r.appendChild(_pdv2El('span','pdv2-pc-line-m',(i.size?'size '+i.size:'size ?')+' × '+i.qty+' · '+pdMoney(i.price)+(i.refunded?' · refunded '+i.refunded:'')));
    L.appendChild(r);
  });
  if(p.mixed)L.appendChild(_pdv2El('div','pdv2-pc-mixed','Mixed parcel: the order has '+(p.orderLines-p.babarLines)+' other line(s). The COD above covers the whole parcel.'));
  box.appendChild(L);
  // timeline
  box.appendChild(_pdv2pcH('Delivery timeline'));
  const tl=_pdv2El('ol','pdv2-pc-tl');
  pdv2pcTimeline(p,pdReceiptOf(p.cn)).forEach((s,i)=>{
    const li=_pdv2El('li','pdv2-pc-step '+s.state);li.setAttribute('style','--i:'+i);
    li.appendChild(_pdv2El('b','',s.label));li.appendChild(_pdv2El('span','',s.sub));tl.appendChild(li);
  });
  box.appendChild(tl);
  box.appendChild(_pdv2El('p','pd-note','Only dates PostEx and this page hold are shown. PostEx\'s full scan history is not loaded here.'));
  // everything else the old inline detail carried
  const more=_pdv2El('details','pdv2-pc-more');more.appendChild(_pdv2El('summary','','All details'));more.appendChild(_pdDetailNode(p));box.appendChild(more);
  pdv2SheetOpen('#'+p.orderNumber+(p.day?' · '+pdv2pcDayText(p.day):''),box);
}

/* ── render: the reduced parcel view of the partner and accounts logins (CN, units in the CN, customer name, total; plan-v2 section 2) ─────────────────────────────────────────────────────── */
function pdv2pcReducedRow(p){
  const li=_pdv2El('li','pd-prow pd-st-'+p.bucket);
  const b=_pdv2El('button','pd-prow-btn');b.setAttribute('type','button');b.setAttribute('aria-haspopup','dialog');
  const a=_pdv2El('div','pd-pr-a');a.appendChild(_pdv2El('span','pd-pr-cn',p.cn?'CN '+p.cn:'no CN yet'));a.appendChild(_pdv2El('span','pd-pr-sub',p.babarQty+' unit'+(p.babarQty===1?'':'s')+' in this CN'));b.appendChild(a);
  const c=_pdv2El('div','pd-pr-b');c.appendChild(_pdv2El('span','pd-pr-no',p.customerName||'name not captured'));c.appendChild(_pdv2El('span','pd-pr-sub',pdv2pcDayText(p.day)));b.appendChild(c);
  const s=_pdv2El('div','pd-pr-c');s.appendChild(_pdChip(p));b.appendChild(s);
  const t=pdv2pcTotal(p),m=_pdv2El('div','pd-pr-d');m.appendChild(_pdv2El('span','pd-pr-cod',t===''?'Total -':'Total '+pdMoney(t)));b.appendChild(m);
  b.addEventListener('click',()=>pdv2pcReducedDetail(p));
  li.appendChild(b);
  if(typeof pdv2chCanUse==='function'&&pdv2chCanUse())li.appendChild(pdv2chBtn('parcel',p.cn||p.orderNumber,'parcel '+(p.cn?'CN '+p.cn:'#'+p.orderNumber)));   // Babar and accounts may comment too (same thread as the owners')
  return li;
}
function pdv2pcReducedDetail(p){
  const box=_pdv2El('div','pdv2-pc-ds');
  const chips=_pdv2El('div','pdv2-pc-chips');chips.appendChild(_pdChip(p));box.appendChild(chips);
  const card=_pdv2El('div','pdv2-pc-card');
  _pdv2pcKv(card,'CN',p.cn||'no CN yet');_pdv2pcKv(card,'Order',pdv2pcDayText(p.day)?'#'+p.orderNumber+' · '+pdv2pcDayText(p.day):'#'+p.orderNumber);
  _pdv2pcKv(card,'Units in this CN',p.babarQty);_pdv2pcKv(card,'Customer name',p.customerName||'not captured');
  const t=pdv2pcTotal(p);_pdv2pcKv(card,'Total',t===''?'not on record':pdMoney(t));
  box.appendChild(card);
  box.appendChild(_pdv2pcH('Units'));
  const L=_pdv2El('div','pdv2-pc-card');
  p.items.forEach(i=>{const r=_pdv2El('div','pdv2-pc-line');r.appendChild(_pdv2El('span','pdv2-pc-line-t',i.title));r.appendChild(_pdv2El('span','pdv2-pc-line-m',(i.size?'size '+i.size:'size ?')+' × '+i.qty));L.appendChild(r);});
  if(p.mixed)L.appendChild(_pdv2El('div','pdv2-pc-mixed','Mixed parcel: the order has other lines, so the total covers the whole parcel.'));
  box.appendChild(L);
  pdv2SheetOpen('CN '+(p.cn||'-'),box);
}

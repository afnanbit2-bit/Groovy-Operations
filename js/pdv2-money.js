/* pdv2-money (Dec 2026, Project Denim v2 phase 4): the Money tabs (Payments, Statement) restyle helpers and PRINT BY DATE. UI and DERIVED data only: no Firestore read or write, no collection,
   no rule. Classic script in the one shared scope, so every global starts with pdv2mn or _pdv2mn. Built with createElement and textContent only.
   Two halves. PURE (node-testable, no DOM): the print ranges (Day / Week / Month / Custom, Pakistan calendar days), the Payments filter + KPIs, the Statement over a range, and the two
   REPORT builders, whose column sets are keyed by AUDIENCE ('owner' | 'babar'). RENDER half: KPI strip, chips, month sheet, the print sheet and its preview.
   The 'babar' column sets never name or carry Groovy's 60% share, the Net Pool or the costs (a test scans the built model); the 'owner' sets may, as the screen does. The statement over a
   range is the existing pdStmtBuild of each month the range touches, keeping the rows whose CPR day is in the range: a whole month therefore prints exactly the month's totals.
   The PDF is the print engine's `denim-report` variant (js/print-engine.js): it only draws the model built here. */

/* ── pure: print range ────────────────────────────────────────────────────────────────────────────────────────────── */
const PDV2MN_KINDS=[['day','Day'],['week','Week'],['month','Month'],['custom','Custom']];
function pdv2mnMonthOk(m){return/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m||''));}
function pdv2mnLastDay(m){return pdv2pcAddDays(new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),1)).toISOString().slice(0,10),-1);}
function pdv2mnMonthText(m){return pdv2mnMonthOk(m)?['January','February','March','April','May','June','July','August','September','October','November','December'][+m.slice(5,7)-1]+' '+m.slice(0,4):'';}
// kind: day | week | month | custom. o = {day, end, month, from, to}. today = 'YYYY-MM-DD' (Pakistan day).
// Day = one day; Week = the 7 days ENDING on `end`; Month = the whole calendar month; Custom = two good dates (error text otherwise). Returns {kind, from, to, label, error}.
function pdv2mnPrintRange(kind,today,o){
  o=o||{};
  const k=PDV2MN_KINDS.some(x=>x[0]===kind)?kind:'month',t=pdv2pcValidDay(today)?today:'';
  const out={kind:k,from:'',to:'',label:'',error:''};
  if(k==='day'){const d=pdv2pcValidDay(o.day)?o.day:t;out.from=d;out.to=d;out.label=pdv2pcDayText(d);}
  else if(k==='week'){const e=pdv2pcValidDay(o.end)?o.end:t;if(e){out.from=pdv2pcAddDays(e,-6);out.to=e;out.label=pdv2pcRangeDates(out);}}
  else if(k==='month'){const m=pdv2mnMonthOk(o.month)?o.month:t.slice(0,7);if(m){out.from=m+'-01';out.to=pdv2mnLastDay(m);out.label=pdv2mnMonthText(m);}}
  else{
    out.error=pdv2pcCustomCheck(o.from,o.to);
    if(!out.error){out.from=o.from;out.to=o.to;out.label=pdv2pcRangeDates(out);}
  }
  if(!out.from)out.error=out.error||'No date.';
  return out;
}
function pdv2mnInRange(day,from,to){
  if(!from&&!to)return true;
  if(!day)return false;
  return(!from||day>=from)&&(!to||day<=to);
}
function pdv2mnFmt(v,t){
  if(t==='rs')return v==null||v===''?'-':(v<0?'-':'')+pdMoney(Math.abs(v));
  if(t==='n')return v==null||v===''?'':String(Math.round(Number(v)||0));
  return v==null?'':String(v);
}

/* ── pure: Payments ───────────────────────────────────────────────────────────────────────────────────────────────── */
// The day a parcel's money is dated by: its earliest CPR date, else its delivery day, else its order day.
function pdv2mnPayDay(p){
  const y=p&&p.pay,ds=y?[y.d1,y.d2].filter(Boolean).sort():[];
  return ds[0]||(p&&(p.deliveryDay||p.day))||'';
}
// A CPR group is settled when none of its delivered parcels is unsettled, else pending.
function pdv2mnCprState(g){return g.notSettled>0?'pending':'settled';}
// f = {status,q,flagged,cs ('' | 'pending' | 'settled'),from,to}. Returns the parcels (parcel view) and the CPR groups (CPR view) the Payments tab and the print both use.
function pdv2mnPayFiltered(parcels,f,today){
  const base=pdPayFilter(parcels,f,today),inr=d=>pdv2mnInRange(d,f.from,f.to),ranged=!!(f.from||f.to);
  let groups=pdCprGroups(base,today);
  if(f.cs)groups=groups.filter(g=>pdv2mnCprState(g)===f.cs);
  const undated=groups.filter(g=>!g.day).length;
  if(ranged)groups=groups.filter(g=>g.day&&inr(g.day));
  return{parcels:ranged?base.filter(p=>inr(pdv2mnPayDay(p))):base,groups,undated};
}
// The three KPI cards, over every parcel (not the filters): cash received = expected net of remitted parcels; pending = on a CPR not settled + not remitted; overdue = not remitted past the limit.
function pdv2mnKpis(parcels,today){
  const s=pdPayStats(parcels,today),o={received:{n:s.by.remitted.n,net:s.by.remitted.net},pending:{n:s.by.partial.n+s.by.notremitted.n,net:s.by.partial.net+s.by.notremitted.net},overdue:{n:0,net:0},noNet:s.by.remitted.noNet+s.by.partial.noNet+s.by.notremitted.noNet};
  (parcels||[]).forEach(p=>{const st=pdPayState(p,today);if(st.overdue){o.overdue.n++;if(p.pay&&p.pay.net!=null)o.overdue.net+=p.pay.net;}});
  return o;
}

/* ── pure: Statement over a range ─────────────────────────────────────────────────────────────────────────────────── */
function pdv2mnMonthsIn(from,to){
  const out=[];if(!pdv2pcValidDay(from)||!pdv2pcValidDay(to)||from>to)return out;
  let m=from.slice(0,7);const end=to.slice(0,7);
  while(m<=end&&out.length<60){out.push(m);const y=+m.slice(0,4),mo=+m.slice(5,7);m=mo===12?(y+1)+'-01':y+'-'+String(mo+1).padStart(2,'0');}
  return out;
}
// The units sold with a CPR day in [from, to]: every month the range touches through the existing pdStmtBuild, then the rows (and excluded lines) of those days. Totals are the sum of the rows.
function pdv2mnStmtRange(parcels,range,raw){
  const rows=[],excluded=[],att=[];let set=null;
  pdv2mnMonthsIn(range.from,range.to).forEach(m=>{
    const st=pdStmtBuild({parcels,month:m,raw});set=st.set;
    st.rows.forEach(r=>{if(pdv2mnInRange(r.cprDay,range.from,range.to))rows.push(r);});
    st.excluded.forEach(r=>{if(pdv2mnInRange(r.cprDay,range.from,range.to))excluded.push(r);});
  });
  const totals=_pdSEmpty(),by={};
  rows.forEach(r=>{_pdSAdd(totals,r);if(!by[r.product])by[r.product]={product:r.product,t:_pdSEmpty()};_pdSAdd(by[r.product].t,r);});
  return{rows,excluded,totals,perArticle:Object.keys(by).sort().map(k=>by[k]),set:set||pdStmtSettings(raw).v};
}

/* ── pure: report column sets, keyed by audience ──────────────────────────────────────────────────────────────────── */
// get(row, ctx). t: 's' text | 'n' count | 'rs' rupees. w: points or 'flex'. A total is computed by the SAME get over the totals object, never by re-adding the printed cells.
const PDV2MN_PAY_COLS={
  owner:[
    {h:'CPR no.',t:'s',w:'flex',get:g=>g.number},
    {h:'CPR date',t:'s',w:96,get:g=>g.day?pdv2pcDayText(g.day):'no date'},
    {h:'Status',t:'s',w:70,get:g=>pdv2mnCprState(g)==='settled'?'Settled':'Pending'},
    {h:'Parcels',t:'n',w:56,get:g=>g.rows.length},
    {h:'Delivered',t:'n',w:62,get:g=>g.delivered},
    {h:'Returned',t:'n',w:60,get:g=>g.returned},
    {h:'COD (Rs)',t:'rs',w:84,get:g=>g.codSum},
    {h:'Return charges',t:'rs',w:86,get:g=>g.chargeSum},
    {h:'Net (Rs)',t:'rs',w:84,get:g=>g.net}
  ],
  babar:[
    {h:'CPR no.',t:'s',w:'flex',get:g=>g.number},
    {h:'CPR date',t:'s',w:110,get:g=>g.day?pdv2pcDayText(g.day):'no date'},
    {h:'Status',t:'s',w:90,get:g=>pdv2mnCprState(g)==='settled'?'Settled':'Pending'},
    {h:'Parcels',t:'n',w:70,get:g=>g.rows.length},
    {h:'Units',t:'n',w:70,get:g=>g.rows.reduce((n,r)=>n+(r.p.babarQty||0),0)}
  ]
};
const PDV2MN_ST_COLS={
  owner:[
    {h:'Article',t:'s',w:'flex',get:a=>a.product},
    {h:'Units',t:'n',w:44,get:a=>a.t.qty},
    {h:'Realised',t:'rs',w:76,get:a=>a.t.realised},
    {h:'Costs',t:'rs',w:76,get:a=>a.t.costs},
    {h:'Net Pool',t:'rs',w:76,get:a=>a.t.pool},
    {h:'Groovy 60%',t:'rs',w:76,get:a=>a.t.groovy},
    {h:'Babar 40%',t:'rs',w:76,get:a=>a.t.babar},
    {h:'Cost recovery',t:'rs',w:80,get:a=>a.t.recovery},
    {h:'Babar receives',t:'rs',w:86,get:a=>a.t.receives}
  ],
  babar:[
    {h:'Article',t:'s',w:'flex',get:a=>a.product},
    {h:'Units',t:'n',w:60,get:a=>a.t.qty},
    {h:'Realised',t:'rs',w:96,get:a=>a.t.realised},
    {h:'Cost recovery',t:'rs',w:100,get:a=>a.t.recovery},
    {h:'40% share',t:'rs',w:100,get:a=>a.t.babar},
    {h:'Babar receives',t:'rs',w:110,get:a=>a.t.receives}
  ]
};
function _pdv2mnPlain(cols){return cols.map(c=>({h:c.h,t:c.t,w:c.w}));}
function pdv2mnFilterWords(f){
  const w=[];
  if(f.status){const b=PD_PAY.filter(x=>x.id===f.status)[0];w.push('Payment state: '+(b?b.label:f.status));}
  if(f.cs)w.push('CPR: '+(f.cs==='pending'?'pending only':'settled only'));
  if(f.q)w.push('Search: "'+f.q+'"');
  if(f.flagged)w.push('Gaps and checks only');
  return w;
}
function _pdv2mnRangeLine(range){return range.label+(range.kind==='month'||range.kind==='day'?'':'')+(range.kind==='custom'||range.kind==='week'?'':'');}
// The Payments report: one row per CPR number dated in the range. {audience, kind, title, lines, figures, cols, rows, total, empty, notes, name}; null for an unknown audience.
function pdv2mnPayReport(parcels,today,range,audience,f){
  const cols=PDV2MN_PAY_COLS[audience];if(!cols)return null;
  f=Object.assign({status:'',q:'',flagged:false,cs:''},f||{},{from:range.from,to:range.to});
  const v=pdv2mnPayFiltered(parcels,f,today),gs=v.groups;
  const sum=(c)=>gs.reduce((n,g)=>n+(Number(c.get(g))||0),0);
  const tot=cols.map(c=>c.t==='s'?'':sum(c));tot[0]='Total ('+gs.length+' CPR'+(gs.length===1?'':'s')+')';
  const settled=gs.filter(g=>pdv2mnCprState(g)==='settled').length,pending=gs.length-settled;
  const filt=pdv2mnFilterWords(f);
  const notes=['Babar parcels only, whole parcels: a CPR also pays parcels that are not Babar\'s, which are not loaded here.',
    'A parcel on two receipts is listed under both and counted in each Parcels figure.'];
  if(audience==='owner')notes.unshift('Amounts are the EXPECTED net per whole parcel (COD minus PostEx fee and tax), not PostEx\'s confirmed amount. CPR rows with no single amount are left out of the money columns.');
  if(v.undated&&(range.from||range.to))notes.push(v.undated+' CPR number'+(v.undated===1?' has':'s have')+' no date on record and cannot be placed in a date range.');
  return{audience,kind:'payments',title:'Project Denim - Payments by CPR',documentType:'Denim Payments',
    lines:[range.label].concat(filt.length?['Filters: '+filt.join(' · ')]:[]),
    figures:audience==='owner'?[['CPR numbers',gs.length,'n'],['Settled',settled,'n'],['Pending',pending,'n'],['Net in range',gs.reduce((n,g)=>n+g.net,0),'rs']]
      :[['CPR numbers',gs.length,'n'],['Settled',settled,'n'],['Pending',pending,'n']],
    cols:_pdv2mnPlain(cols),rows:gs.map(g=>cols.map(c=>c.get(g))),total:gs.length?tot:null,empty:'No CPR number is dated in this range.',notes,
    name:'Denim-payments-'+(range.from||'start')+'_'+(range.to||'today')+'-'+audience+'.pdf'};
}
// The Statement report: one row per article sold in the range, plus the totals. raw = the saved settings document or null.
function pdv2mnStmtReport(parcels,range,audience,raw){
  const cols=PDV2MN_ST_COLS[audience];if(!cols)return null;
  const S=pdv2mnStmtRange(parcels,range,raw),T={product:'Total',t:S.totals};
  const notes=['Units are counted as sold when the parcel is delivered and PostEx has given it a settled courier receipt (CPR); the CPR date places a unit in a day.',
    'Prices are the Shopify line price before any order discount (order discounts are not loaded).'];
  if(audience==='owner')notes.push('Figures follow the term sheet\'s Net Pool; the settings in force are the saved ones, or the provisional defaults. The term sheet is not a binding contract.');
  if(S.excluded.length)notes.push(S.excluded.length+' line(s) with unknown inputs (payment method, quantity or price) are excluded from these totals.');
  return{audience,kind:'statement',title:'Project Denim - Statement of Babar Enterprise',documentType:'Denim Statement',
    lines:[range.label+' · by CPR date'],
    figures:audience==='owner'?[['Units sold',S.totals.qty,'n'],['Realised price',S.totals.realised,'rs'],['Net Pool',S.totals.pool,'rs'],['Babar receives',S.totals.receives,'rs']]
      :[['Units sold',S.totals.qty,'n'],['Realised price',S.totals.realised,'rs'],['Babar receives',S.totals.receives,'rs']],
    cols:_pdv2mnPlain(cols),rows:S.perArticle.map(a=>cols.map(c=>c.get(a))),total:S.perArticle.length?cols.map(c=>c.get(T)):null,empty:'No unit has a settled courier receipt dated in this range.',notes,
    name:'Denim-statement-'+range.from+'_'+range.to+'-'+audience+'.pdf'};
}
// The data object printDocument({type:'denim-report'}) draws: the model plus who printed it and when.
function pdv2mnPrintData(m,printedOn,printedBy){
  return{documentType:m.documentType,documentNumber:'',title:m.title,lines:m.lines,figures:m.figures,cols:m.cols,rows:m.rows,total:m.total,empty:m.empty,notes:m.notes,printedOn,printedBy:printedBy||''};
}

/* ── render: shared bits ──────────────────────────────────────────────────────────────────────────────────────────── */
function _pdv2mnKpi(label,value,sub,cls){
  const c=_pdv2El('div','pdv2-mn-kpi'+(cls?' '+cls:''));
  c.appendChild(_pdv2El('div','pdv2-mn-kpi-l',label));c.appendChild(_pdv2El('div','pdv2-mn-kpi-v',value));c.appendChild(_pdv2El('div','pdv2-mn-kpi-s',sub));
  return c;
}
function _pdv2mnMon(n){return n<0?'-'+pdMoney(-n):pdMoney(n);}
// The KPI strip of the Payments tab.
function pdv2mnPayKpis(parcels,today){
  const k=pdv2mnKpis(parcels,today),box=_pdv2El('div','pdv2-mn-kpis');box.id='pd-paykpis';
  const par=n=>n+' parcel'+(n===1?'':'s');
  box.appendChild(_pdv2mnKpi('Cash received',_pdv2mnMon(k.received.net),par(k.received.n)+' remitted · expected net','ok'));
  box.appendChild(_pdv2mnKpi('Pending',_pdv2mnMon(k.pending.net),par(k.pending.n)+' not remitted yet','warn'));
  box.appendChild(_pdv2mnKpi('Overdue',String(k.overdue.n),(k.overdue.n?_pdv2mnMon(k.overdue.net)+' · over '+PD_PAY_OVERDUE_DAYS+' days since delivery':'nothing past '+PD_PAY_OVERDUE_DAYS+' days'),k.overdue.n?'bad':''));
  return box;
}
// A row of filter chips. items [[id,label,count|null,cssClass]], cur = the active id, onPick(id).
function pdv2mnChips(items,cur,onPick,label){
  const C=_pdv2El('div','pd-fchips');C.setAttribute('role','group');C.setAttribute('aria-label',label);
  items.forEach(it=>{
    const on=it[0]===cur;
    const b=_pdv2El('button','pd-fchip'+(it[3]?' '+it[3]:'')+(on?' on':''));b.setAttribute('type','button');b.setAttribute('aria-pressed',on?'true':'false');
    b.appendChild(_pdv2El('span','pd-fchip-t',it[1]));if(it[2]!=null)b.appendChild(_pdv2El('span','pd-fchip-n',it[2]));
    b.addEventListener('click',()=>onPick(on?'':it[0]));C.appendChild(b);
  });
  return C;
}
// An iOS-style two-or-three way segmented control (not the page tabs).
function pdv2mnSeg(items,cur,onPick,label){
  const s=_pdv2El('div','pdv2-mn-seg');s.setAttribute('role','group');s.setAttribute('aria-label',label);
  items.forEach(it=>{const on=it[0]===cur,b=_pdv2El('button','pdv2-mn-seg-b'+(on?' on':''),it[1]);b.setAttribute('type','button');b.setAttribute('aria-pressed',on?'true':'false');b.addEventListener('click',()=>onPick(it[0]));s.appendChild(b);});
  return s;
}
function pdv2mnCprChip(g){
  const st=pdv2mnCprState(g),c=_pdv2El('span','pd-chip pdv2-mn-cs '+st);
  c.appendChild(pdv2Icon(st==='settled'?'check':'circle'));c.appendChild(_pdv2El('span','pd-chip-t',st==='settled'?'Settled':'Pending'));
  return c;
}

/* ── render: the Payments range (a filter on the tab) ─────────────────────────────────────────────────────────────── */
function pdv2mnPayRangeNow(){return pdv2pcRange(_pdPay.rng,pdPktDay(),{from:_pdPay.cf,to:_pdPay.ct});}
function pdv2mnPayFilter(){const r=pdv2mnPayRangeNow();return{status:_pdPay.status,q:_pdPay.q,flagged:_pdPay.flagged,cs:_pdPay.cs,from:r.from,to:r.to};}
function pdv2mnPaySetRange(id,custom){
  const r=pdv2pcRange(id,pdPktDay(),custom);
  _pdPay.rng=r.id;_pdPay.cf=r.id==='custom'&&custom?String(custom.from||''):'';_pdPay.ct=r.id==='custom'&&custom?String(custom.to||''):'';
  _pdPay.limit=PD_PX_PAGE;_pdPay.open='';_pdPaint();
}
function pdv2mnPayRangeButton(){
  return pdv2pcRangeButton({range:pdv2mnPayRangeNow(),id:'pd-pay-range',label:'CPR date',onOpen:()=>pdv2pcRangeOpen({title:'CPR date',cur:pdv2mnPayRangeNow,onPick:pdv2mnPaySetRange})});
}

/* ── render: Statement month stepper and sheet ────────────────────────────────────────────────────────────────────── */
// months: 'YYYY-MM' newest first. The stepper steps through the months that have sales (plus the one shown).
function pdv2mnMonthBar(months,cur,onPick){
  const bar=_pdv2El('div','pdv2-mn-mon'),i=months.indexOf(cur);
  const step=(d,label)=>{
    const b=_pdv2El('button','pdv2-mn-step',d<0?'‹':'›');b.setAttribute('type','button');b.setAttribute('aria-label',label);
    const to=months[i+(d<0?1:-1)];
    if(i<0||!to)b.disabled=true;else b.addEventListener('click',()=>onPick(to));
    return b;
  };
  bar.appendChild(step(-1,'Earlier month'));
  const b=_pdv2El('button','pdv2-mn-mb');b.id='pd-st-month';b.setAttribute('type','button');b.setAttribute('aria-haspopup','dialog');
  b.appendChild(pdv2Icon('calendar'));b.appendChild(_pdv2El('span','pdv2-mn-mb-t',pdv2mnMonthText(cur)));b.appendChild(pdv2Icon('chevron','pdv2-mn-mb-c'));
  b.addEventListener('click',()=>{
    const box=_pdv2El('div','pdv2-pc-rs'),ul=_pdv2El('div','pdv2-pc-presets');ul.setAttribute('role','group');ul.setAttribute('aria-label','Month');
    months.forEach(m=>{
      const on=m===cur,r=_pdv2El('button','pdv2-pc-pre'+(on?' on':''));r.setAttribute('type','button');r.setAttribute('aria-pressed',on?'true':'false');
      const t=_pdv2El('span','pdv2-pc-pre-t');t.appendChild(_pdv2El('b','',pdv2mnMonthText(m)));r.appendChild(t);if(on)r.appendChild(pdv2Icon('check'));
      r.addEventListener('click',()=>{pdv2SheetClose();onPick(m);});ul.appendChild(r);
    });
    box.appendChild(ul);pdv2SheetOpen('Month (by CPR date)',box);
  });
  bar.appendChild(b);bar.appendChild(step(1,'Later month'));
  return bar;
}

/* ── render: the article table of the Statement ───────────────────────────────────────────────────────────────────── */
function pdv2mnArticleTable(perArticle,totals){
  const cols=PDV2MN_ST_COLS[pdv2rlAudience()],w=_pdv2El('div','pdv2-mn-tw');w.setAttribute('tabindex','0');w.setAttribute('role','region');w.setAttribute('aria-label','Per article');
  const t=_pdv2El('table','pdv2-mn-tbl'),hr=_pdv2El('tr');
  cols.forEach(c=>hr.appendChild(_pdv2El('th',c.t==='s'?'':'r',c.h)));t.appendChild(hr);
  const add=(a,cls)=>{const tr=_pdv2El('tr',cls||'');cols.forEach(c=>{const v=c.get(a),td=_pdv2El(c.t==='s'?'th':'td',(c.t==='s'?'':'r')+(c.t==='rs'&&v<0?' neg':''),pdv2mnFmt(v,c.t));if(c.t==='s')td.setAttribute('scope','row');tr.appendChild(td);});t.appendChild(tr);};
  perArticle.forEach(a=>add(a));
  add({product:'Total',t:totals},'tot');
  w.appendChild(t);return w;
}

/* ── render: the print sheet ──────────────────────────────────────────────────────────────────────────────────────── */
let _pdv2mnP=null; // {what:'payments'|'statement', kind, day, end, month, from, to}
function pdv2mnPrintRangeNow(){return pdv2mnPrintRange(_pdv2mnP.kind,pdPktDay(),_pdv2mnP);}
function pdv2mnPrintModel(audience){
  const d=_pdPar.data;if(!d||!d.parcels||!_pdv2mnP)return null;
  const r=pdv2mnPrintRangeNow();if(r.error)return null;
  return _pdv2mnP.what==='payments'?pdv2mnPayReport(d.parcels,pdPktDay(),r,audience,{status:_pdPay.status,q:_pdPay.q,flagged:_pdPay.flagged,cs:_pdPay.cs}):pdv2mnStmtReport(d.parcels,r,audience,_pdStRaw());
}
function pdv2mnPrintButton(what){
  const b=_pdv2El('button','pd-btn pdv2-mn-pb');b.id='pd-'+(what==='payments'?'pay':'st')+'-print';b.setAttribute('type','button');
  b.appendChild(pdv2Icon('print'));b.appendChild(_pdv2El('span','','Print'));
  b.addEventListener('click',()=>pdv2mnPrintOpen(what));return b;
}
function pdv2mnPrintOpen(what){
  const d=_pdPar.data;if(!d||!d.parcels)return false;
  const today=pdPktDay();
  _pdv2mnP={what,kind:'month',day:today,end:today,month:what==='statement'?_pdStMonth(d.parcels):today.slice(0,7),from:pdv2pcAddDays(today,-29),to:today};
  const box=_pdv2El('div','pdv2-mn-ps');
  const body=_pdv2El('div','pdv2-mn-pbody');
  box.appendChild(pdv2mnSeg(PDV2MN_KINDS,_pdv2mnP.kind,k=>{_pdv2mnP.kind=k;paint(true);},'Print range'));
  box.appendChild(body);
  function months(){
    const ms={};ms[today.slice(0,7)]=1;
    if(what==='statement')pdStmtMonths(d.parcels).forEach(m=>{ms[m]=1;});
    else pdCprGroups(d.parcels,today).forEach(g=>{if(g.day)ms[g.day.slice(0,7)]=1;});
    ms[_pdv2mnP.month]=1;
    return Object.keys(ms).sort().reverse();
  }
  function field(label,id,type,key){
    const l=_pdv2El('label','pdv2-pc-df');l.appendChild(_pdv2El('span','pd-f-l',label));
    const i=document.createElement('input');i.setAttribute('type',type);i.className='pd-in';i.id=id;i.value=_pdv2mnP[key];
    i.addEventListener('change',()=>{_pdv2mnP[key]=i.value;paint(false);});l.appendChild(i);return l;
  }
  function paint(rebuild){
    const k=_pdv2mnP.kind;
    Array.prototype.forEach.call(box.firstChild.children,(b,i)=>{const on=PDV2MN_KINDS[i][0]===k;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on?'true':'false');});
    while(body.firstChild)body.removeChild(body.firstChild);
    const ctl=_pdv2El('div','pdv2-mn-pctl');
    if(k==='day')ctl.appendChild(field('Day','pdv2-mn-day','date','day'));
    else if(k==='week')ctl.appendChild(field('Week ending','pdv2-mn-end','date','end'));
    else if(k==='month'){
      const l=_pdv2El('label','pdv2-pc-df');l.appendChild(_pdv2El('span','pd-f-l','Month'));
      const s=document.createElement('select');s.className='pd-in';s.id='pdv2-mn-month';
      months().forEach(m=>{const o=document.createElement('option');o.setAttribute('value',m);o.textContent=pdv2mnMonthText(m);if(m===_pdv2mnP.month)o.setAttribute('selected','');s.appendChild(o);});
      s.value=_pdv2mnP.month;s.addEventListener('change',()=>{_pdv2mnP.month=s.value;paint(false);});l.appendChild(s);ctl.appendChild(l);
    }else{const row=_pdv2El('div','pdv2-pc-drow');row.appendChild(field('From','pdv2-mn-from','date','from'));row.appendChild(field('To','pdv2-mn-to','date','to'));ctl.appendChild(row);}
    body.appendChild(ctl);
    const r=pdv2mnPrintRangeNow(),m=pdv2mnPrintModel(pdv2rlAudience());
    if(r.error||!m){const e=_pdv2El('div','pdv2-pc-err',r.error||'Nothing to print.');e.setAttribute('role','alert');body.appendChild(e);}
    else body.appendChild(pdv2mnPreview(m));
    const go=_pdv2El('button','pd-btn pd-btn-primary pdv2-mn-go');go.id='pdv2-mn-go';go.setAttribute('type','button');
    go.appendChild(pdv2Icon('print'));go.appendChild(_pdv2El('span','','Print or save as PDF'));
    if(r.error||!m)go.disabled=true;else go.addEventListener('click',pdv2mnPrintRun);
    body.appendChild(go);
    body.appendChild(_pdv2El('p','pd-note','Opens a PDF (A4, landscape) in a new tab and downloads it. The PDF has exactly the rows and totals shown above.'));
  }
  paint(true);
  pdv2SheetOpen(what==='payments'?'Print payments':'Print statement',box,true);
  return true;
}
// The on-sheet preview: the model as a table (the first rows, all totals).
function pdv2mnPreview(m){
  const w=_pdv2El('div','pdv2-mn-pv');
  w.appendChild(_pdv2El('div','pdv2-mn-pv-t',m.title));
  m.lines.forEach(l=>w.appendChild(_pdv2El('div','pdv2-mn-pv-s',l)));
  const fg=_pdv2El('div','pdv2-mn-pv-f');m.figures.forEach(f=>{const x=_pdv2El('div','pdv2-mn-pv-fi');x.appendChild(_pdv2El('span','',f[0]));x.appendChild(_pdv2El('b','',pdv2mnFmt(f[1],f[2])));fg.appendChild(x);});w.appendChild(fg);
  const tw=_pdv2El('div','pdv2-mn-tw');tw.setAttribute('tabindex','0');tw.setAttribute('role','region');tw.setAttribute('aria-label','Preview of the printed table');
  const t=_pdv2El('table','pdv2-mn-tbl'),hr=_pdv2El('tr');m.cols.forEach(c=>hr.appendChild(_pdv2El('th',c.t==='s'?'':'r',c.h)));t.appendChild(hr);
  const row=(r,cls)=>{const tr=_pdv2El('tr',cls||'');m.cols.forEach((c,i)=>tr.appendChild(_pdv2El(c.t==='s'?'th':'td',c.t==='s'?'':'r',c.t==='s'?pdv2mnFmt(r[i],c.t):pdv2mnFmt(r[i],c.t))));t.appendChild(tr);};
  m.rows.slice(0,40).forEach(r=>row(r));
  if(!m.rows.length){const tr=_pdv2El('tr','none'),td=_pdv2El('td','',m.empty);td.setAttribute('colspan',String(m.cols.length));tr.appendChild(td);t.appendChild(tr);}
  if(m.total)row(m.total,'tot');
  tw.appendChild(t);w.appendChild(tw);
  if(m.rows.length>40)w.appendChild(_pdv2El('p','pd-note','Showing 40 of '+m.rows.length+' rows here; all '+m.rows.length+' are printed.'));
  return w;
}
function pdv2mnPrintRun(){
  const m=pdv2mnPrintModel(pdv2rlAudience());if(!m)return false;
  if(typeof window==='undefined'||typeof window.printDocument!=='function'){pdv2Toast('The print engine is not loaded yet, retry in a moment.',3600);return false;}
  const who=typeof session!=='undefined'&&session&&session.name?session.name:'';
  window.printDocument({type:'denim-report',data:pdv2mnPrintData(m,pdPktDay(),who),filename:m.name});
  pdv2SheetClose();
  return true;
}

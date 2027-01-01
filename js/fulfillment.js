/* Groovy Operations — fulfillment.js
   Daily Performance (Dispatch & Returns) tracker + analytics.

   Plain global CLASSIC script (NO import/export) — same convention as every
   other /js/*.js file. Firebase globals (db, collection, doc, getDocs,
   setDoc, query, orderBy, limit, …) are bridged onto window by the bootstrap
   module in index.html before this runs. Shared utils (showToast,
   logActivity, session, currentPage, gvSkeleton) live in shared.js and are
   visible here through the single shared global lexical scope.

   Data model — one Firestore doc per calendar day:
     collection: fulfillment_reports
     doc id:     'YYYY-MM-DD'  (= the report date)
     {
       date, dispatched:[{brand,courier,shipments,amount}, …],
       returns:[{brand,courier,shipments,amount}, …],
       dispatchedTotal:{shipments,amount}, returnsTotal:{shipments,amount},
       enteredBy, enteredByU, enteredAt, updatedAt
     }
   This mirrors the two daily reports Umair (fulfilment) posts — a Dispatched
   sheet and a Returns sheet, both keyed to the same date. */

// ── Fixed brand/courier row templates (match Umair's report layout) ──
const FULFILL_DISPATCH_ROWS=[
  {brand:'GROOVY',            courier:'POST-EX'},
  {brand:'AGAINST',           courier:'POST-EX'},
  {brand:'Groovy/Against/Culture', courier:'TCS'},
  {brand:'Groovy/Against/Culture', courier:'BYKIA'},
];
const FULFILL_RETURN_ROWS=[
  {brand:'GROOVY',          courier:'POST-EX'},
  {brand:'AGAINST',         courier:'POST-EX'},
  {brand:'Groovy/Culture',  courier:'TCS'},
  {brand:'Groovy/Against/Culture', courier:'BYKIA'},
];
// The brand/courier rows currently rendered in the entry form — the fixed
// template for a new day, or a saved record's own rows when editing (imported
// days can carry a different return layout). Recalc + save read from here so
// the labels shown always match what gets written.
let _fulfillActiveRows={d:FULFILL_DISPATCH_ROWS,r:FULFILL_RETURN_ROWS};

// ── Module state ──
let fulfillReports=[];          // cached docs, newest first
let fulfillReportsLoaded=false;
let _fulfillSection='reporting';// 'reporting' (manual daily) | 'postex' (courier API) | 'accounts' (js/warehouse-sales.js) | 'purchases' (js/purchases.js) | 'returns' (js/warehouse-returns.js) | 'receive' (js/receive-stock.js) | 'fromqc' (js/wh-receive.js)
let _fulfillTab='analytics';    // reporting sub-tab: 'analytics' | 'entry' | 'log'
let _fulfillRangeKey='30d';     // active range preset key (or 'custom')
let _fulfillFrom=null;          // custom-range start (ISO) — used when key==='custom'
let _fulfillTo=null;            // custom-range end   (ISO)
let _fulfillTrend='daily';      // trend bucket: 'daily' | 'weekly' | 'monthly'
let _fulfillMetric='shipments'; // chart metric: 'shipments' | 'value'
let _fulfillCalMetric='volume'; // calendar colouring: 'volume' | 'rate'
let _fulfillEntryDate=null;     // ISO date currently in the entry form
let _fulfillLogSearch='';       // Log tab search query
let _fulfillLogPage=1;          // Log tab current page (1-based)
let _fulfillLogPerPage=10;      // Log tab entries per page

// ── Small helpers ──
function _fnum(n){return Number(n||0).toLocaleString('en-US');}
function _fRs(n){return 'Rs '+_fnum(Math.round(Number(n||0)));}
function _fulfillToday(){
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function _fulfillFmtDate(iso){
  if(!iso)return '—';
  const d=new Date(iso+'T00:00:00');
  return isNaN(d)?iso:d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'2-digit'});
}
function _fulfillCutoff(days){
  const d=new Date();d.setDate(d.getDate()-(days-1));
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function _fulfillISO(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function _fulfillAddDays(iso,n){const d=new Date(iso+'T00:00:00');d.setDate(d.getDate()+n);return _fulfillISO(d);}
function _fulfillDaysBetween(a,b){return Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000)+1;}
// Resolve a preset key → {from,to} (inclusive ISO bounds; null = open/all-time).
function _fulfillPreset(key){
  const today=_fulfillToday();
  const now=new Date(today+'T00:00:00');
  switch(key){
    case 'today':     return {from:today,to:today};
    case 'yesterday': {const y=_fulfillAddDays(today,-1);return {from:y,to:y};}
    case '7d':        return {from:_fulfillAddDays(today,-6),to:today};
    case '30d':       return {from:_fulfillAddDays(today,-29),to:today};
    case '90d':       return {from:_fulfillAddDays(today,-89),to:today};
    case 'thismonth': return {from:_fulfillISO(new Date(now.getFullYear(),now.getMonth(),1)),to:today};
    case 'lastmonth': return {from:_fulfillISO(new Date(now.getFullYear(),now.getMonth()-1,1)),to:_fulfillISO(new Date(now.getFullYear(),now.getMonth(),0))};
    case 'all':       return {from:null,to:null};
    default:          return null;
  }
}
// The active [from,to] for the current selection.
function _fulfillRange(){
  if(_fulfillRangeKey==='custom')return {from:_fulfillFrom,to:_fulfillTo};
  return _fulfillPreset(_fulfillRangeKey)||_fulfillPreset('30d');
}
function _fulfillDayName(iso,long){
  const d=new Date(iso+'T00:00:00');
  return isNaN(d)?'':d.toLocaleDateString('en-GB',{weekday:long?'long':'short'});
}
function _fulfillFmtDateShort(iso){
  const d=new Date(iso+'T00:00:00');
  return isNaN(d)?iso:d.toLocaleDateString('en-GB',{day:'2-digit',month:'short'});
}
// Monday (ISO week start) of the week containing `iso`, as YYYY-MM-DD.
function _fulfillMonday(iso){
  const d=new Date(iso+'T00:00:00');
  const off=(d.getDay()+6)%7; // 0=Mon … 6=Sun
  d.setDate(d.getDate()-off);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function _niceCeil(v){
  if(v<=5)return 5;
  const p=Math.pow(10,Math.floor(Math.log10(v)));
  const n=v/p;const m=n<=1?1:n<=2?2:n<=5?5:10;
  return m*p;
}
// Aggregate a list of daily reports into totals + per-brand / per-courier maps.
function _sumFulfill(list){
  let dShip=0,dAmt=0,rShip=0,rAmt=0;const brand=_fulfillNM(),courier=_fulfillNM();
  const bump=(map,key,f)=>{const o=map[key]||(map[key]={dShip:0,dAmt:0,rShip:0,rAmt:0});f(o);};
  const al=_fulfillCfg().aliases; // renamed brands / couriers merge into their latest name (read time only)
  const rb=n=>fulfillResolve(al,'brand',n),rc=n=>fulfillResolve(al,'courier',n);
  for(const rep of list){
    for(const row of (rep.dispatched||[])){
      dShip+=row.shipments||0;dAmt+=row.amount||0;
      bump(brand,rb(row.brand),o=>{o.dShip+=row.shipments||0;o.dAmt+=row.amount||0;});
      bump(courier,rc(row.courier),o=>{o.dShip+=row.shipments||0;o.dAmt+=row.amount||0;});
    }
    for(const row of (rep.returns||[])){
      rShip+=row.shipments||0;rAmt+=row.amount||0;
      bump(brand,rb(row.brand),o=>{o.rShip+=row.shipments||0;o.rAmt+=row.amount||0;});
      bump(courier,rc(row.courier),o=>{o.rShip+=row.shipments||0;o.rAmt+=row.amount||0;});
    }
  }
  return {dShip,dAmt,rShip,rAmt,brand,courier};
}
// Group daily reports into ISO weeks (Mon start), sorted oldest first.
function _fulfillWeekly(reps){
  const map={};
  for(const r of reps){
    const wk=_fulfillMonday(r.date);
    const m=map[wk]||(map[wk]={week:wk,dShip:0,dAmt:0,rShip:0,rAmt:0,days:0,recDisp:0});
    const dS=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;
    m.dShip+=dS;
    m.dAmt+=(r.dispatchedTotal&&r.dispatchedTotal.amount)||0;
    m.rShip+=(r.returnsTotal&&r.returnsTotal.shipments)||0;
    m.rAmt+=(r.returnsTotal&&r.returnsTotal.amount)||0;
    if(r.returnsRecorded!==false)m.recDisp+=dS; // dispatched on days whose returns were recorded
    m.days++;
  }
  return Object.values(map).sort((a,b)=>a.week.localeCompare(b.week));
}
// Group daily reports into calendar months, sorted oldest first.
function _fulfillMonthly(reps){
  const map={};
  for(const r of reps){
    const k=r.date.slice(0,7); // YYYY-MM
    const m=map[k]||(map[k]={month:k,dShip:0,dAmt:0,rShip:0,rAmt:0,days:0,recDisp:0});
    const dS=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;
    m.dShip+=dS;
    m.dAmt+=(r.dispatchedTotal&&r.dispatchedTotal.amount)||0;
    m.rShip+=(r.returnsTotal&&r.returnsTotal.shipments)||0;
    m.rAmt+=(r.returnsTotal&&r.returnsTotal.amount)||0;
    if(r.returnsRecorded!==false)m.recDisp+=dS;
    m.days++;
  }
  return Object.values(map).sort((a,b)=>a.month.localeCompare(b.month));
}
function _fulfillMonthLabel(ym){
  const d=new Date(ym+'-01T00:00:00');
  return isNaN(d)?ym:d.toLocaleDateString('en-GB',{month:'short',year:'2-digit'});
}
// Small ▲/▼ % change chip. invert=true → "up" is bad (returns, return-rate).
function _deltaChip(cur,prev,invert){
  if(prev==null)return '';
  if(prev===0)return cur>0?'<span style="font-size:13px;color:var(--muted)"> · new</span>':'';
  const pct=Math.round(100*(cur-prev)/prev);
  const arrow=pct>0?'▲':pct<0?'▼':'▬';
  const good=pct===0?null:(invert?pct<0:pct>0);
  const color=good===null?'var(--muted)':(good?'var(--accent-success)':'var(--accent-urgent)');
  return `<span style="font-size:13px;font-weight:600;color:${color}"> ${arrow} ${Math.abs(pct)}%</span>`;
}
// Series-driven inline SVG line chart. Every chart uses ONE y-axis (never a
// dual axis — measures of different scale get their own chart). points carry
// named keys; `series`=[{key,color,label,area,dash,width}]. Per-point <title>
// gives a native hover tooltip; a legend shows for ≥2 series (a single series
// is named by the panel title). points:[{label, <key>:num, …}].
function _fulfillLineChart(points,series,opts){
  opts=opts||{};
  const W=720,H=opts.height||230,padL=54,padR=18,padT=18,padB=44;
  const n=points.length;
  const keys=series.map(s=>s.key);
  const maxV=Math.max(opts.minMax||1,...points.reduce((a,p)=>{keys.forEach(k=>{if(p[k]!=null)a.push(p[k]);});return a;},[]));
  const top=_niceCeil(maxV);
  const suf=opts.ySuffix||'';
  const X=i=>n<=1?padL+(W-padL-padR)/2:padL+(i*(W-padL-padR)/(n-1));
  const Y=v=>H-padB-((v/top)*(H-padT-padB));
  let grid='';
  for(let t=0;t<=4;t++){const gv=top*t/4,gy=Y(gv);
    grid+=`<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W-padR}" y2="${gy.toFixed(1)}" stroke="#ececec" stroke-width="1"/>`
        +`<text x="${padL-8}" y="${(gy+4).toFixed(1)}" text-anchor="end" font-size="12" fill="#999">${_fnum(Math.round(gv))}${suf}</text>`;}
  const step=Math.max(1,Math.ceil(n/12));
  let xlab='';points.forEach((p,i)=>{if(i%step!==0&&i!==n-1)return;xlab+=`<text x="${X(i).toFixed(1)}" y="${H-padB+18}" text-anchor="middle" font-size="12" fill="#777">${p.label}</text>`;});
  let body='';
  for(const s of series){
    // Only plot points that have a value; null (e.g. a not-recorded day) breaks
    // the line and draws no dot rather than dropping to a misleading zero.
    const valid=points.map((p,i)=>({i,v:p[s.key]})).filter(o=>o.v!=null);
    const pts=valid.map(o=>`${X(o.i).toFixed(1)},${Y(o.v).toFixed(1)}`);
    if(s.area&&valid.length>1)body+=`<polygon points="${X(valid[0].i).toFixed(1)},${Y(0).toFixed(1)} ${pts.join(' ')} ${X(valid[valid.length-1].i).toFixed(1)},${Y(0).toFixed(1)}" fill="${s.color}" fill-opacity="0.07"/>`;
    if(valid.length>1)body+=`<polyline points="${pts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="${s.width||2.5}"${s.dash?` stroke-dasharray="${s.dash}"`:''}/>`;
    body+=valid.map(o=>`<circle cx="${X(o.i).toFixed(1)}" cy="${Y(o.v).toFixed(1)}" r="${n<=16?3.5:2.5}" fill="${s.color}"><title>${points[o.i].label} · ${s.label}: ${_fnum(o.v)}${suf}</title></circle>`).join('');
  }
  const legend=series.length>1?`<div style="display:flex;gap:20px;justify-content:center;margin-top:8px;font-size:14px">${series.map(s=>`<span style="display:inline-flex;align-items:center;gap:7px"><span style="width:18px;height:3px;background:${s.color};display:inline-block;border-radius:2px"></span>${s.label}</span>`).join('')}</div>`:'';
  // min-width keeps the chart legible on phones (it scrolls) instead of shrinking to nothing.
  return `<div style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" style="height:${H}px;display:block;width:100%;min-width:560px">${grid}${body}${xlab}</svg></div>${legend}`;
}
// Average dispatched shipments by weekday (Mon…Sun) — reveals the weekly rhythm.
function _fulfillWeekdayPattern(reps){
  const names=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const sum=[0,0,0,0,0,0,0],cnt=[0,0,0,0,0,0,0];
  for(const r of reps){const d=new Date(r.date+'T00:00:00');if(isNaN(d))continue;const wd=(d.getDay()+6)%7;sum[wd]+=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;cnt[wd]++;}
  return names.map((nm,i)=>({label:nm,value:cnt[i]?Math.round(sum[i]/cnt[i]):0,days:cnt[i]}));
}
// Simple vertical bar chart (magnitude by category). 4px rounded tops, direct labels.
function _fulfillBarChart(bars,color){
  color=color||'#111111';
  const max=Math.max(1,...bars.map(b=>b.value));
  return `<div style="display:flex;align-items:flex-end;gap:10px;height:170px;padding-top:6px">
    ${bars.map(b=>`<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;justify-content:flex-end" title="${b.label}: ${_fnum(b.value)} avg${b.days!=null?' · '+b.days+' day'+(b.days===1?'':'s'):''}">
      <div style="font-size:13px;font-weight:600">${_fnum(b.value)}</div>
      <div style="width:72%;max-width:46px;background:${b.value?color:'#e5e5e5'};border-radius:4px 4px 0 0;height:${Math.round((b.value/max)*120)}px;min-height:${b.value?2:0}px"></div>
      <div style="font-size:13px;color:var(--muted)">${b.label}</div>
    </div>`).join('')}
  </div>`;
}
// Inline magnitude bar + status-coloured % label for the brand/courier tables.
function _fulfillRateBar(rr,rrColor){
  return `<div style="display:flex;align-items:center;gap:7px;justify-content:flex-end">
    <div style="width:52px;height:6px;background:var(--soft);border-radius:3px;overflow:hidden"><div style="height:100%;width:${Math.min(100,rr)}%;background:${rrColor(rr)}"></div></div>
    <span style="font-weight:600;min-width:34px;text-align:right;color:${rrColor(rr)}">${rr}%</span>
  </div>`;
}

// Fixed colour per courier (colour follows the entity, never its rank).
const _FULFILL_COURIER_COLORS={'POST-EX':'#7B1F2A','BLUE-EX':'#185FA5','TCS':'#B47512','BYKIA':'#0E7C7B'};

// GitHub-style month calendar heat-map of daily dispatched volume. Sequential
// single-hue green ramp (light→dark = more). Independent of the trend toggle.
function _fulfillCalendarHeatmap(reps,metric){
  metric=metric==='rate'?'rate':'volume';
  const byV={},byRate={},has={},rec={};let maxV=0;
  for(const r of reps){
    const v=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;
    const rs=(r.returnsTotal&&r.returnsTotal.shipments)||0;
    byV[r.date]=v;byRate[r.date]=v?Math.round(100*rs/v):0;has[r.date]=true;
    rec[r.date]=r.returnsRecorded!==false; // returns recorded that day?
    if(v>maxV)maxV=v;
  }
  const months=[...new Set(reps.map(r=>r.date.slice(0,7)))].sort();
  const ramp=['#EDEDED','#D6E8DC','#A9CDB4','#5E9A73','#14532D'];
  const lvl=v=>{if(!v)return 0;const q=v/(maxV||1);return q<=0.25?1:q<=0.5?2:q<=0.75?3:4;};
  // Highlighted day: busiest (volume mode) or worst return rate (rate mode,
  // recorded days only).
  let bestDate=null,bestVal=-1;
  for(const d in has){if(metric==='rate'&&!rec[d])continue;const val=metric==='rate'?byRate[d]:byV[d];if(val>bestVal){bestVal=val;bestDate=d;}}
  const cellStyle=(h,v,rate,recorded)=>{
    if(!h)return {bg:'#F1F1F1',fg:'#bdbdbd'};
    // In rate mode a day whose returns were never recorded is shown as no-data,
    // not a misleading green 0%.
    if(metric==='rate')return recorded?{bg:_fulfillRateColor(rate),fg:'#fff'}:{bg:'#F1F1F1',fg:'#bdbdbd'};
    const L=lvl(v);return {bg:ramp[L],fg:L>=3?'#fff':'#3a3a3a'};
  };
  const wd=['Mo','Tu','We','Th','Fr','Sa','Su'];
  const grids=months.map(ym=>{
    const y=+ym.slice(0,4),m=+ym.slice(5,7);
    const startOff=(new Date(y,m-1,1).getDay()+6)%7;
    const days=new Date(y,m,0).getDate();
    let mV=0,mRw=0,mRecDisp=0;
    for(let d=1;d<=days;d++){const iso=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;if(has[iso]){mV+=byV[iso];if(rec[iso]){mRw+=(byRate[iso]/100)*byV[iso];mRecDisp+=byV[iso];}}}
    const mRate=mRecDisp?Math.round(100*mRw/mRecDisp):0;
    const totalTxt=metric==='rate'?mRate+'% avg':_fnum(mV)+' disp';
    let cells=wd.map(w=>`<div style="font-size:11px;color:var(--muted);text-align:center;line-height:16px">${w}</div>`).join('');
    for(let i=0;i<startOff;i++)cells+='<div style="width:28px;height:28px"></div>';
    for(let d=1;d<=days;d++){
      const iso=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      const h=!!has[iso],v=byV[iso]||0,rate=byRate[iso]||0,recorded=rec[iso]!==false,st=cellStyle(h,v,rate,recorded);
      const ring=iso===bestDate?'box-shadow:0 0 0 2px #111;':'';
      const tip=`${_fulfillFmtDate(iso)}${h?': '+_fnum(v)+' dispatched · '+(recorded?rate+'% return':'returns not recorded'):' · no data'}`;
      cells+=`<div title="${tip}" style="width:28px;height:28px;border-radius:5px;background:${st.bg};color:${st.fg};display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;${ring}">${d}</div>`;
    }
    return `<div style="display:inline-block;vertical-align:top;margin:0 26px 12px 0">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:14px;margin-bottom:6px">
        <span style="font-size:14px;font-weight:700">${_fulfillMonthLabel(ym)}</span>
        <span style="font-size:12px;color:var(--muted)">${totalTxt}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,28px);gap:4px">${cells}</div>
    </div>`;
  }).join('');
  const sw=(c,l)=>`<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:14px;height:14px;border-radius:3px;background:${c};display:inline-block"></span>${l}</span>`;
  const legend=metric==='rate'
    ? `<div style="display:flex;align-items:center;gap:14px;margin-top:8px;font-size:12px;color:var(--muted);flex-wrap:wrap">${sw('#14532D','≤8%')}${sw('#B47512','8–15%')}${sw('#7B1F2A','>15%')}${sw('#F1F1F1','no data')}<span style="margin-left:auto">□ ring = worst day</span></div>`
    : `<div style="display:flex;align-items:center;gap:5px;margin-top:8px;font-size:12px;color:var(--muted);flex-wrap:wrap">Less ${ramp.map(c=>`<span style="width:14px;height:14px;border-radius:3px;background:${c};display:inline-block"></span>`).join('')} More <span style="margin-left:12px">□ ring = busiest day (${_fnum(maxV)})</span></div>`;
  return `<div style="overflow-x:auto;white-space:nowrap;padding:2px 0 4px">${grids}</div>${legend}`;
}

// Net-revenue waterfall: Dispatched value → minus Returns → Net.
function _fulfillWaterfall(dAmt,rAmt){
  const net=dAmt-rAmt,max=Math.max(1,dAmt),h=v=>Math.round((Math.max(0,v)/max)*112);
  const col=(label,inner,valTxt,color)=>`<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:5px">
    <div style="font-size:12px;font-weight:700;color:${color};text-align:center;line-height:1.25">${valTxt}</div>${inner}
    <div style="font-size:13px;color:var(--muted)">${label}</div></div>`;
  const bar=(height,color)=>`<div style="width:66%;max-width:76px;height:${height}px;background:${color};border-radius:4px 4px 0 0"></div>`;
  // Returns segment hangs from the Dispatched height down to Net.
  const retInner=`<div style="width:66%;max-width:76px;height:${h(dAmt)}px;display:flex;flex-direction:column;justify-content:flex-start" title="Returns ${_fRs(rAmt)}">
    <div style="height:${h(rAmt)}px;background:var(--accent-urgent);border-radius:4px 4px 0 0;width:100%"></div></div>`;
  // Extra top padding gives the tallest bar's value label clearance from the card title.
  return `<div style="display:flex;align-items:flex-end;gap:12px;height:190px;padding-top:26px">
    ${col('Dispatched',bar(h(dAmt),'var(--accent-success)'),_fRs(dAmt),'var(--accent-success)')}
    ${col('− Returns',retInner,'− '+_fRs(rAmt),'var(--accent-urgent)')}
    ${col('= Net',bar(h(net),'#111'),_fRs(net),'#111')}
  </div>`;
}

// Weekly return-rate % per courier — "is a courier getting worse?" One line per
// courier (colour = entity). Returns {points, series, weeks}.
function _fulfillCourierTrend(reps){
  const weeks=_fulfillNM();
  for(const r of reps){
    const wk=_fulfillMonday(r.date);const w=weeks[wk]||(weeks[wk]=_fulfillNM());
    for(const row of (r.dispatched||[])){const c=_resolveCourier(row.courier);(w[c]=w[c]||{d:0,r:0}).d+=row.shipments||0;}
    for(const row of (r.returns||[])){const c=_resolveCourier(row.courier);(w[c]=w[c]||{d:0,r:0}).r+=row.shipments||0;}
  }
  const wkKeys=Object.keys(weeks).sort();
  const totals=_fulfillNM();for(const wk of wkKeys)for(const c in weeks[wk])totals[c]=(totals[c]||0)+weeks[wk][c].d;
  const couriers=Object.entries(totals).filter(([,d])=>d>0).sort((a,b)=>b[1]-a[1]).map(([c])=>c);
  // point / series keys carry a prefix so a courier called 'label' or '__proto__' can never clash with the point's own fields
  const points=wkKeys.map(wk=>{const p={label:_fulfillFmtDateShort(wk)};couriers.forEach(c=>{const cc=weeks[wk][c]||{d:0,r:0};p['c:'+c]=cc.d?Math.round(100*cc.r/cc.d):0;});return p;});
  const series=couriers.map(c=>({key:'c:'+c,color:fulfillCourierColor(c),label:_fulfillEsc(c)}));
  return {points,series,weeks:wkKeys.length};
}

// Return-rate → status colour (hex, for SVG fills). green ≤8 · amber 8–15 · red >15.
function _fulfillRateColor(rr){return rr>=15?'#7B1F2A':rr>=8?'#B47512':'#14532D';}

// Primary volume chart — stacked "cap on top" bars: delivered (light) + returned
// (coloured by return-rate severity). Value on top, colour-coded rate % under each
// bar, and a dashed average line. points:[{label,d,r,rate}]. opts.value → Rs labels.
function _fulfillVolumeBars(points,opts){
  opts=opts||{};
  const isVal=!!opts.value,fmt=v=>isVal?_fRs(v):_fnum(v);
  const n=points.length,dense=n>18;
  const W=720,H=opts.height||255,padL=54,padR=16,padT=28,padB=dense?40:54;
  const top=_niceCeil(Math.max(1,...points.map(p=>p.d||0)));
  const Y=v=>H-padB-((v/top)*(H-padT-padB));
  const slot=(W-padL-padR)/Math.max(1,n),cx=i=>padL+slot*i+slot/2;
  const bw=Math.min(slot*0.6,48);
  let grid='';
  for(let t=0;t<=4;t++){const gv=top*t/4,gy=Y(gv);
    grid+=`<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W-padR}" y2="${gy.toFixed(1)}" stroke="#eee"/><text x="${padL-8}" y="${(gy+4).toFixed(1)}" text-anchor="end" font-size="12" fill="#aaa">${_fnum(Math.round(gv))}</text>`;}
  const avg=points.reduce((s,p)=>s+(p.d||0),0)/Math.max(1,n),ay=Y(avg);
  const avgLine=`<line x1="${padL}" y1="${ay.toFixed(1)}" x2="${W-padR}" y2="${ay.toFixed(1)}" stroke="#111" stroke-width="1" stroke-dasharray="4 4" opacity="0.45"/><text x="${W-padR}" y="${(ay-5).toFixed(1)}" text-anchor="end" font-size="11" fill="#666">avg ${fmt(Math.round(avg))}</text>`;
  const step=Math.max(1,Math.ceil(n/14));
  let bars='';
  points.forEach((p,i)=>{
    const c=cx(i),d=p.d||0,r=p.r||0,net=Math.max(0,d-r),rateNA=p.rate==null,col=rateNA?'#999':_fulfillRateColor(p.rate);
    const tip=`${p.label} · Dispatched ${fmt(d)} · ${rateNA?'returns not recorded':'Returns '+fmt(r)+' ('+p.rate+'%) · Net '+fmt(net)}`;
    bars+=`<rect x="${(c-bw/2).toFixed(1)}" y="${Y(net).toFixed(1)}" width="${bw.toFixed(1)}" height="${(Y(0)-Y(net)).toFixed(1)}" fill="#EAEAEA"><title>${tip}</title></rect>`;
    if(d>0&&r>0)bars+=`<rect x="${(c-bw/2).toFixed(1)}" y="${Y(d).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1,Y(net)-Y(d)-2).toFixed(1)}" rx="3" fill="${col}"><title>${tip}</title></rect>`;
    if(!dense){
      bars+=`<text x="${c.toFixed(1)}" y="${(Y(d)-6).toFixed(1)}" text-anchor="middle" font-size="11" fill="#222" font-weight="700">${fmt(d)}</text>`;
      bars+=`<text x="${c.toFixed(1)}" y="${(H-padB+17).toFixed(1)}" text-anchor="middle" font-size="11" fill="#777">${p.label}</text>`;
      bars+=`<text x="${c.toFixed(1)}" y="${(H-padB+32).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="${col}">${rateNA?'—':p.rate+'%'}</text>`;
    }else if(i%step===0||i===n-1){
      bars+=`<text x="${c.toFixed(1)}" y="${(H-padB+17).toFixed(1)}" text-anchor="middle" font-size="11" fill="#777">${p.label}</text>`;
    }
  });
  const key=(c,l)=>`<span style="display:inline-flex;align-items:center;gap:7px"><span style="width:16px;height:12px;border-radius:3px;background:${c};display:inline-block"></span>${l}</span>`;
  const legend=`<div style="display:flex;gap:16px;justify-content:center;margin-top:8px;font-size:14px;flex-wrap:wrap">${key('#EAEAEA','Delivered')}${key('#14532D','Returned ≤8%')}${key('#B47512','8–15%')}${key('#7B1F2A','>15%')}</div>`;
  return `<div style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" style="height:${H}px;display:block;width:100%;min-width:560px">${grid}${avgLine}${bars}</svg></div>${legend}`;
}
// Owners, managers, and the dedicated fulfilment account (Umair) may view
// and record daily performance.
function _canViewFulfillment(){return session&&(session.role==='owner'||session.role==='manager'||session.role==='fulfillment');}
function _canEditFulfillment(){return _canViewFulfillment();}

// Jump straight to a tab/section (used by mobile nav + deep links).
window.showFulfillTab=function(tab){
  if(tab==='postex'){_fulfillSection='postex';}
  else if(tab==='accounts'&&_fulfillCanAccounts()){_fulfillSection='accounts';}
  else if(tab==='purchases'&&_fulfillCanPurchases()){_fulfillSection='purchases';}
  else if(tab==='returns'&&_fulfillCanReturns()){_fulfillSection='returns';}
  else if(tab==='receive'&&_fulfillCanReceive()){_fulfillSection='receive';}
  else if(tab==='fromqc'&&_fulfillCanFromQc()){_fulfillSection='fromqc';}
  else{_fulfillSection='reporting';_fulfillTab=(['entry','log'].includes(tab)||(tab==='settings'&&_fulfillCanLookSettings())?tab:'analytics');}
  // No .then/.catch here: the render marks the nav itself (see
  // renderFulfillmentPage), and a render that THROWS must stay an unhandled
  // rejection — that is what js/diagnostics.js records. Catching it here made
  // a broken tap look like a tap that did nothing.
  return window.showPage('fulfillment');
};
// The Accounts section (customer purchases, js/warehouse-sales.js) is Umair's
// and the owners' — managers see Courier Performance but not this. typeof-
// guarded: a build without that file shows the page exactly as before.
function _fulfillCanAccounts(){return typeof whsCanView==='function'&&whsCanView();}
// The Purchases section (employee purchases, js/purchases.js — Phase D): Umair, Mustafa and the owners, by USERNAME (Arfat shares the
// manager role and gets nothing). typeof-guarded, fails closed: a build without that file shows the page exactly as before.
function _fulfillCanPurchases(){return typeof pbuyCanLook==='function'&&pbuyCanLook();}
// The Returns section (courier returns received at the warehouse, js/warehouse-returns.js): Umair, Mustafa and the owners, by USERNAME. typeof-guarded, fails closed.
function _fulfillCanReturns(){return typeof wrtCanLook==='function'&&wrtCanLook();}
// The Receive stock section (js/receive-stock.js): the names in WHR_PILOT_USERS. typeof-guarded, fails closed.
function _fulfillCanReceive(){return typeof whrCanLook==='function'&&whrCanLook();}
// From QC (js/wh-receive.js): pieces QC sends on a PO. A section of its own, apart from Receive stock. typeof-guarded, fails closed.
function _fulfillCanFromQc(){return typeof whiCanSee==='function'&&whiCanSee();}
// Every tab here is one page id ('fulfillment'), so showPage can only ever
// light the first button. Light the one that matches what is on screen.
function _fulfillMarkNav(){
  const key=_fulfillSection==='accounts'?'fulfillment-accounts'
    :_fulfillSection==='purchases'?'fulfillment-purchases'
    :_fulfillSection==='returns'?'fulfillment-returns'
    :_fulfillSection==='receive'?'fulfillment-receive'
    :_fulfillSection==='fromqc'?'fulfillment-fromqc'
    :_fulfillSection==='reporting'&&_fulfillTab==='entry'?'fulfillment-entry'
    :_fulfillSection==='reporting'&&_fulfillTab==='log'?'fulfillment-log':'fulfillment';
  const btn=document.querySelector(`#mob-nav [data-mob-id="${key}"]`);
  if(btn){
    document.querySelectorAll('#mob-nav .mob-nav-btn').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
  }
  const acc=document.getElementById('nav-fulfillment-accounts'),cp=document.getElementById('nav-fulfillment'),pur=document.getElementById('nav-fulfillment-purchases'),ret=document.getElementById('nav-fulfillment-returns'),rec=document.getElementById('nav-fulfillment-receive'),fqc=document.getElementById('nav-fulfillment-fromqc');
  const on=(el,v)=>{if(el)el.classList.toggle('on',v);};
  on(cp,key!=='fulfillment-accounts'&&key!=='fulfillment-purchases'&&key!=='fulfillment-returns'&&key!=='fulfillment-receive'&&key!=='fulfillment-fromqc');on(rec,key==='fulfillment-receive');on(fqc,key==='fulfillment-fromqc');on(acc,key==='fulfillment-accounts');on(pur,key==='fulfillment-purchases');on(ret,key==='fulfillment-returns');
  // On a phone the Log, Returns and From QC tabs live behind More (the five-button bar), so light More while one is on screen.
  if(!btn&&(key==='fulfillment-log'||key==='fulfillment-returns'||key==='fulfillment-receive'||key==='fulfillment-fromqc')){const more=document.querySelector('#mob-nav [data-mob-id="more"]');if(more){document.querySelectorAll('#mob-nav .mob-nav-btn').forEach(b=>b.classList.remove('active'));more.classList.add('active');}}
}

// ── Data loading ──
async function loadFulfillmentData(){
  // New look: while the reports are being read, the kit's off-switch, manifest and script are fetched and run too (kitPrepare), so the screen does not wait for them after the data
  try{if(typeof kitPrepare==='function'&&typeof currentPage!=='undefined'&&currentPage==='fulfillment'&&_fulfillSection==='reporting'&&['analytics','entry','log'].includes(_fulfillTab)&&_fulfillKitOn(_fulfillTab))kitPrepare('Courier:'+_fulfillTab);}catch(e){}
  const settingsP=_fulfillLoadSettings(); // never rejects
  try{
    const q=query(collection(db,'fulfillment_reports'),orderBy('date','desc'),limit(400));
    const snap=await getDocs(q);
    fulfillReports=snap.docs.map(d=>({id:d.id,...d.data()}));
    fulfillReportsLoaded=true;_fulfillReadErr='';
  }catch(e){
    console.warn('[fulfillment] load failed',e);
    fulfillReports=[];fulfillReportsLoaded=true;_fulfillReadErr=String((e&&(e.code||e.message))||'read refused');   // _fulfillReadErr: only the new-look screens show it (an error, not an empty list)
  }
  await settingsP;
}

// ══════════════════════════════════════════════════════════════════════
//  SETTINGS — the brand + courier rows Record Day offers (Dec 2026)
//  fulfillment_settings/rows = {v:1, dispatched:[{id,brand,courier,active}],
//    returns:[…], aliases:{brand:{OLD:NEW},courier:{OLD:NEW}}, rev, updatedAt,
//    updatedBy, updatedByU}. Two lists (dispatch and returns differ); array
//  order = display order. Missing / unreadable / malformed doc, or a list with
//  no active row, falls back to the built-in rows above, so the form is never
//  empty. A rename records old→new in `aliases`; saved days are NEVER
//  rewritten — Analytics merges old and new names when it reads them.
//  Only afnan, ammar and mustafa may open or write it (rules mirror this).
// ══════════════════════════════════════════════════════════════════════
const FULFILL_SETTINGS_USERS=['afnan','ammar','mustafa'];
const FULFILL_BRAND_MAX=28, FULFILL_COURIER_MAX=14;
let _fulfillSettings={doc:null,loaded:false,error:null};
let _fulfillSetWork=null;      // working copy {dispatched:[],returns:[]} while editing on the Settings tab
let _fulfillSetNotice=null;    // renames the last save could NOT record as aliases [{kind,from,to,why}] — shown until dismissed or the next edit
let _fulfillSetResetAsk=false; // the inline "Discard unsaved changes?" strip
let _fulfillSetConfirm=null;   // {list,id} — the inline "remove permanently?" strip
let _fulfillEntryRev=null;     // settings rev captured when a NEW day's Record Day form was drawn
let _fulfillEntryBase=null;    // {date,at}: the saved day the open form was drawn from (at = its updatedAt; null = nothing was saved yet)
let _fulfillClash=null;        // {date,live,pdf}: somebody else saved this day while the form was open; the person has to choose

/** View only (28 Dec 2026): the Settings tab OPENS for the QA harness (qaCanLook, js/shared.js); every save below still asks _fulfillCanSettings() and is refused. */
function _fulfillCanLookSettings(){return _fulfillCanSettings()||(typeof qaCanLook==='function'&&qaCanLook());}
function _fulfillCanSettings(){
  return typeof session!=='undefined'&&!!session&&typeof session.u==='string'&&FULFILL_SETTINGS_USERS.indexOf(session.u.trim().toLowerCase())>=0;
}
// Name-keyed maps are null-prototype objects: a courier called 'constructor' or '__proto__' must be an ordinary key.
function _fulfillNM(src){const o=Object.create(null);if(src)for(const k of Object.keys(src))Object.defineProperty(o,k,{value:src[k],enumerable:true,writable:true,configurable:true});return o;}
function _fulfillEsc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
// Case / whitespace-insensitive key for a brand or courier string.
function fulfillKey(s){return String(s==null?'':s).trim().replace(/\s+/g,' ').toLowerCase();}
function _fulfillDefaultList(src,prefix){return src.map((r,i)=>({id:prefix+(i+1),brand:r.brand,courier:r.courier,active:true}));}
function _fulfillCleanAliases(a){
  const out={brand:_fulfillNM(),courier:_fulfillNM()};
  if(!a||typeof a!=='object')return out;
  for(const kind of ['brand','courier']){
    const m=a[kind];if(!m||typeof m!=='object'||Array.isArray(m))continue;
    for(const k of Object.keys(m)){if(typeof m[k]==='string'&&k.trim()&&m[k].trim())Object.defineProperty(out[kind],k,{value:m[k],enumerable:true,writable:true,configurable:true});}
  }
  return out;
}
// Normalise a stored settings doc → {dispatched,returns,aliases,rev,fromDefaults}. Never throws.
function fulfillNormSettings(raw){
  const defD=_fulfillDefaultList(FULFILL_DISPATCH_ROWS,'d'),defR=_fulfillDefaultList(FULFILL_RETURN_ROWS,'r');
  const dropped={dispatched:0,returns:0};
  // One bad row no longer sinks the list: the valid rows are kept (in order) as long as one of them is active.
  const cleanList=(l,def,which)=>{
    if(!Array.isArray(l))return def;
    const out=[],ids=new Set();let bad=0;
    for(const r of l){
      if(!r||typeof r!=='object'||typeof r.id!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(r.id)||ids.has(r.id)||typeof r.brand!=='string'||typeof r.courier!=='string'||!r.brand.trim()||!r.courier.trim()){bad++;continue;}
      ids.add(r.id);out.push({id:r.id,brand:r.brand.trim(),courier:r.courier.trim(),active:r.active!==false});
    }
    if(!out.some(r=>r.active))return def;
    dropped[which]=bad;return out;
  };
  const ok=raw&&typeof raw==='object'&&!Array.isArray(raw);
  const d=ok?cleanList(raw.dispatched,defD,'dispatched'):defD,r=ok?cleanList(raw.returns,defR,'returns'):defR;
  // `repaired` says which list was NOT taken from the stored doc (so the Settings tab can say so instead of repairing silently).
  const repaired={dispatched:ok&&d===defD,returns:ok&&r===defR};
  const rev=ok&&Number.isInteger(raw.rev)&&raw.rev>=0?raw.rev:0;
  return {dispatched:d,returns:r,aliases:ok?_fulfillCleanAliases(raw.aliases):_fulfillCleanAliases(null),rev,fromDefaults:!ok||(d===defD&&r===defR),repaired,dropped};
}
function _fulfillCfg(){return fulfillNormSettings(_fulfillSettings.doc);}
// Follow aliases (a chain OLD→NEW→NEWER resolves to the latest). Loop-safe.
function fulfillResolve(aliases,kind,name){
  const raw=String(name==null?'':name).trim();
  const m=(aliases&&aliases[kind])||{};
  const byKey=_fulfillNM();for(const k of Object.keys(m))Object.defineProperty(byKey,fulfillKey(k),{value:m[k],enumerable:true,writable:true,configurable:true});
  let cur=raw;
  for(let i=0;i<20;i++){
    const k=fulfillKey(cur);
    if(!Object.prototype.hasOwnProperty.call(byKey,k))break;
    const next=String(byKey[k]).trim();
    if(fulfillKey(next)===k){cur=next;break;}
    cur=next;
  }
  return cur;
}
const _resolveBrand=n=>fulfillResolve(_fulfillCfg().aliases,'brand',n);
const _resolveCourier=n=>fulfillResolve(_fulfillCfg().aliases,'courier',n);

// Record Day template rows = the ACTIVE rows, in order.
function fulfillTemplate(cfg,list){return cfg[list==='r'?'returns':'dispatched'].filter(r=>r.active).map(r=>({brand:r.brand,courier:r.courier}));}
// A saved day keeps its OWN rows first, exactly as recorded; template rows it lacks are appended (dedupe after alias resolution).
function fulfillMergeRows(saved,template,aliases){
  if(!saved||!saved.length)return template;
  const k=r=>fulfillKey(fulfillResolve(aliases,'brand',r.brand))+'|'+fulfillKey(fulfillResolve(aliases,'courier',r.courier));
  const seen=new Set(saved.map(k));
  return saved.concat(template.filter(r=>!seen.has(k(r))));
}
// Courier colours: known couriers keep theirs; any other gets a stable colour from its name.
const _FULFILL_COURIER_PALETTE=['#9569D3','#389440','#CF59CF','#697C96','#D65C85','#6E9325'];
function fulfillCourierColor(name){
  const n=String(name==null?'':name).trim();
  const known=Object.prototype.hasOwnProperty.call(_FULFILL_COURIER_COLORS,n.toUpperCase())?_FULFILL_COURIER_COLORS[n.toUpperCase()]:null;
  if(known)return known;
  let h=5381;const k=fulfillKey(n);
  for(let i=0;i<k.length;i++)h=((h*33)^k.charCodeAt(i))>>>0;
  return _FULFILL_COURIER_PALETTE[h%_FULFILL_COURIER_PALETTE.length];
}
// Excel import: accepted brand spellings come from the ACTIVE rows (+ the old five + aliases); case-insensitive.
function fulfillCanonBrand(raw,cfg){
  const s=String(raw==null?'':raw).trim();
  const fromAlias=fulfillResolve(cfg.aliases,'brand',s);
  if(fulfillKey(fromAlias)!==fulfillKey(s)||Object.keys(cfg.aliases.brand).some(k=>fulfillKey(k)===fulfillKey(s)))return fromAlias;
  const map=_fulfillNM();
  ['GROOVY','AGAINST','Cultured Legacy','Groovy/Against/Culture','Groovy/Culture'].forEach(b=>{map[fulfillKey(b)]=b;});
  cfg.dispatched.concat(cfg.returns).forEach(r=>{if(r.active)map[fulfillKey(r.brand)]=r.brand;});
  return map[fulfillKey(s)]||s;
}
function fulfillCanonCourier(raw,cfg){return fulfillResolve(cfg.aliases,'courier',raw);}

// Validation of a working copy (pure). Archived rows are not checked for duplicates; every list needs one active row.
function fulfillSettingsValidate(work){
  const errors=[],out={};
  for(const [list,label] of [['dispatched','Dispatched'],['returns','Returns']]){
    const rows=((work&&work[list])||[]).map(r=>({id:String(r.id),brand:String(r.brand==null?'':r.brand).trim(),courier:String(r.courier==null?'':r.courier).trim(),active:r.active!==false}));
    const seen=new Set();
    rows.forEach((r,i)=>{
      const at=`${label} row ${i+1}`;
      if(!r.brand)errors.push(`${at}: brand is empty.`);
      else if(r.brand.length>FULFILL_BRAND_MAX)errors.push(`${at}: brand is longer than ${FULFILL_BRAND_MAX} characters.`);
      if(!r.courier)errors.push(`${at}: courier is empty.`);
      else if(r.courier.length>FULFILL_COURIER_MAX)errors.push(`${at}: courier is longer than ${FULFILL_COURIER_MAX} characters.`);
      if(r.active&&r.brand&&r.courier){const k=fulfillKey(r.brand)+'|'+fulfillKey(r.courier);if(seen.has(k))errors.push(`${at}: ${r.brand} · ${r.courier} appears twice in ${label}.`);seen.add(k);}
    });
    if(!rows.some(r=>r.active))errors.push(`${label} needs at least one active row.`);
    out[list]=rows;
  }
  return {ok:!errors.length,errors,value:out};
}
// Alias bookkeeping for a rename old→new: renaming back clears the alias, chains stay resolvable.
function fulfillRecordRename(aliases,kind,oldName,newName){
  const m=_fulfillNM(aliases[kind]);
  const nk=fulfillKey(newName);
  for(const k of Object.keys(m))if(fulfillKey(k)===nk)delete m[k];
  if(oldName===newName){aliases[kind]=m;return aliases;}
  for(const k of Object.keys(m))if(fulfillKey(m[k])===fulfillKey(oldName))m[k]=newName;
  Object.defineProperty(m,oldName,{value:newName,enumerable:true,writable:true,configurable:true});
  aliases[kind]=m;return aliases;
}
// New aliases after saving `work` over `base` (both validated lists). A brand / courier text is only aliased when no
// other row still uses the old text and the old text did not go to two different places.
function fulfillComputeAliases(base,work,aliases,skipped){
  const out={brand:_fulfillNM(aliases.brand),courier:_fulfillNM(aliases.courier)};
  for(const kind of ['brand','courier']){
    const pairs=_fulfillNM();
    for(const list of ['dispatched','returns']){
      const byId={};base[list].forEach(r=>{byId[r.id]=r;});
      for(const w of work[list]){
        const b=byId[w.id];if(!b||b[kind]===w[kind])continue;
        const k=fulfillKey(b[kind]);
        if(pairs[k]&&fulfillKey(pairs[k].to)!==fulfillKey(w[kind]))pairs[k].conflict=true;
        else if(!pairs[k])pairs[k]={from:b[kind],to:w[kind],conflict:false};
      }
    }
    for(const k of Object.keys(pairs)){
      const p=pairs[k];
      if(p.conflict){if(skipped)skipped.push({kind,from:p.from,to:p.to,why:'conflict'});continue;}
      const stillUsed=['dispatched','returns'].some(list=>work[list].some(w=>fulfillKey(w[kind])===k&&!(fulfillKey(p.to)===k)));
      if(stillUsed){if(skipped)skipped.push({kind,from:p.from,to:p.to,why:'used'});continue;}
      fulfillRecordRename(out,kind,p.from,p.to);
    }
  }
  return out;
}

// Load once per page load; runs beside the reports read and NEVER rejects or blocks long.
async function _fulfillLoadSettings(){
  try{
    const snap=await Promise.race([getDoc(doc(db,'fulfillment_settings','rows')),new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),6000))]);
    _fulfillSettings={doc:snap&&snap.exists&&snap.exists()?snap.data():null,loaded:true,error:null};
  }catch(e){
    console.warn('[fulfillment] settings load failed',e);
    _fulfillSettings={doc:null,loaded:true,error:(e&&e.message)||'could not read'};
  }
}


// ── Settings tab UI ──────────────────────────────────────────────────
// One line above Record Day for the three people who can fix it; nobody else is told.
function _fulfillCfgWarn(){
  if(!_fulfillCanSettings())return '';
  const c=_fulfillCfg(),bits=[];
  if(_fulfillSettings.error)bits.push('the saved rows could not be read');
  if(c.repaired.dispatched||c.repaired.returns)bits.push('a saved list was damaged or empty, so built-in rows are used');
  if(c.dropped.dispatched||c.dropped.returns)bits.push((c.dropped.dispatched+c.dropped.returns)+' damaged saved row(s) were ignored');
  return bits.length?`<div role="status" style="margin-bottom:10px;font-size:14px;color:var(--accent-warning)">Row settings: ${_fulfillEsc(bits.join('; '))}. Open Settings to check.</div>`:'';
}
function _fulfillSetStart(){
  if(_fulfillSetWork)return _fulfillSetWork;
  const cfg=_fulfillCfg();
  _fulfillSetWork={dispatched:cfg.dispatched.map(r=>Object.assign({},r)),returns:cfg.returns.map(r=>Object.assign({},r)),isNew:{}};
  return _fulfillSetWork;
}
function _fulfillSetDirty(){
  if(!_fulfillSetWork)return false;
  const cfg=_fulfillCfg();
  const sig=l=>JSON.stringify(l.map(r=>[r.id,r.brand,r.courier,r.active!==false]));
  return sig(_fulfillSetWork.dispatched)!==sig(cfg.dispatched)||sig(_fulfillSetWork.returns)!==sig(cfg.returns);
}
function _fulfillSetPreview(list){
  const rows=(_fulfillSetWork||_fulfillSetStart())[list].filter(r=>r.active!==false&&String(r.brand).trim()&&String(r.courier).trim());
  return rows.length?rows.map(r=>`<li>${_fulfillEsc(String(r.brand).trim())} · ${_fulfillEsc(String(r.courier).trim())}</li>`).join(''):'<li style="color:var(--muted)">No active rows</li>';
}
function _fulfillSetRowHTML(list,r,i,n){
  const id=_fulfillEsc(r.id),L=list==='returns'?'returns':'dispatched';
  const arch=r.active===false,isNew=!!_fulfillSetWork.isNew[r.id];
  const confirming=_fulfillSetConfirm&&_fulfillSetConfirm.list===L&&_fulfillSetConfirm.id===r.id;
  const inp=(field,max,label,val)=>`<label style="display:block;flex:1;min-width:120px"><span style="font-size:12px;color:var(--muted)">${label} <span id="fs-cnt-${L}-${id}-${field}">${String(val).length}/${max}</span></span>
    <input type="text" value="${_fulfillEsc(val)}" maxlength="${max}" ${arch?'disabled':''} aria-label="${label}" oninput="window.fulfillSetInput('${L}','${id}','${field}',this)"
      style="width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--border);border-radius:7px;font-size:16px;background:var(--surface-2);color:var(--text);font-family:inherit;box-sizing:border-box"></label>`;
  const btn=(label,fn,dis,extra)=>`<button class="btn-sm" style="min-height:44px;${extra||''}" ${dis?'disabled':''} onclick="${fn}">${label}</button>`;
  const strip=confirming?`<div role="alert" style="margin-top:8px;padding:8px 10px;border:1px solid var(--accent-urgent);border-radius:7px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:14px">
      <span style="flex:1;min-width:160px">Delete this row? Saved days keep it.</span>
      <button class="btn-sm" style="min-height:44px;background:var(--accent-urgent);color:var(--on-dark)" onclick="window.fulfillSetDelete('${L}','${id}',true)">Yes, delete</button>
      <button class="btn-sm" style="min-height:44px" onclick="window.fulfillSetDelete('${L}','${id}',false)">Keep it</button></div>`:'';
  return `<div class="fs-row" data-row="${id}" style="padding:10px 0;border-top:1px solid var(--border);${arch?'opacity:.6':''}">
    <div style="display:flex;gap:8px;flex-wrap:wrap">${inp('brand',FULFILL_BRAND_MAX,'Brand',r.brand)}${inp('courier',FULFILL_COURIER_MAX,'Courier',r.courier)}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center">
      ${btn('↑',`window.fulfillSetMove('${L}','${id}',-1)`,i===0,'min-width:44px')}${btn('↓',`window.fulfillSetMove('${L}','${id}',1)`,i===n-1,'min-width:44px')}
      ${arch?btn('Restore',`window.fulfillSetRestore('${L}','${id}')`,false):btn('Archive',`window.fulfillSetArchive('${L}','${id}')`,false)}
      ${arch?'':btn('+ Courier for this brand',`window.fulfillSetAdd('${L}','${id}')`,false)}
      ${btn('Delete',`window.fulfillSetDelete('${L}','${id}')`,false)}
      ${arch?'<span style="font-size:13px;color:var(--muted)">Archived</span>':''}${isNew?'<span style="font-size:13px;color:var(--muted)">New</span>':''}
    </div>${strip}</div>`;
}
function fulfillSkippedMessage(n){
  const lbl=n.kind==='brand'?'brand':'courier';
  return n.why==='conflict'
    ?`The ${lbl} '${n.from}' was renamed to different names in different rows, so no history merge was recorded. Give those rows the same new name to merge.`
    :`The ${lbl} '${n.from}' was renamed to '${n.to}' here, but another row still uses '${n.from}', so Analytics will show them as separate lines. Rename the other row too to merge them.`;
}
// rows (working copy) still using a skipped rename's old text, as "Dispatched row 2" labels
function _fulfillSkippedRows(n,src){
  const out=[];
  [['dispatched','Dispatched'],['returns','Returns']].forEach(([l,lab])=>src[l].forEach((r,i)=>{if(fulfillKey(r[n.kind])===fulfillKey(n.from)&&fulfillKey(n.from)!==fulfillKey(n.to))out.push(`${lab} row ${i+1}`);}));
  return out;
}
function _fulfillTouch(){
  if(_fulfillSetNotice){_fulfillSetNotice=null;const e=document.getElementById('fs-notice');if(e)e.style.display='none';}
}
function _renderFulfillSettings(){
  if(!_fulfillCanLookSettings())return '<div class="empty">Settings are restricted to owners and the operations manager.</div>';
  if(typeof brgScheduleConnectionCard==='function')brgScheduleConnectionCard();   // bridge hook: mounts the Bridge connection card (js/bridge.js)
  const w=_fulfillSetStart();
  const cfgNow=_fulfillCfg();
  const notice=[];
  const sk=(_fulfillSetNotice||[]).map((n,i)=>{const rows=_fulfillSkippedRows(n,w);return `<div style="margin-top:6px">${_fulfillEsc(fulfillSkippedMessage(n))}${rows.length?` <span style="color:var(--muted)">(${_fulfillEsc(rows.join(', '))})</span> <button class="btn-sm" style="min-height:44px" onclick="window.fulfillSetApplyRename(${i})">Rename ${rows.length>1?'those rows':'that row'} to ${_fulfillEsc(n.to)}</button>`:''}</div>`;}).join('');
  if(_fulfillSettings.error)notice.push('The saved rows could not be read ('+_fulfillEsc(_fulfillSettings.error)+'), so the built-in rows are shown. Saving will replace them.');
  ['dispatched','returns'].forEach(l=>{const nm=l==='returns'?'Returns':'Dispatched';if(cfgNow.repaired[l])notice.push(nm+' rows: the stored list was missing, damaged or had no active row, so the built-in rows are used until you save.');else if(cfgNow.dropped[l])notice.push(nm+' rows: '+cfgNow.dropped[l]+' damaged stored row(s) were ignored; the rest are shown. Saving writes the cleaned list.');});
  const card=(list,title,accent)=>`<div class="card" style="margin-bottom:12px">
    <div class="card-title" style="border-bottom:none;margin-bottom:4px;color:${accent};font-size:14px">${title}</div>
    <div id="fs-rows-${list}">${w[list].map((r,i)=>_fulfillSetRowHTML(list,r,i,w[list].length)).join('')}</div>
    <div style="margin-top:10px"><button class="btn-outline" onclick="window.fulfillSetAdd('${list}')">+ Add row</button></div>
    <div style="margin-top:12px;border-top:1px solid var(--border);padding-top:8px"><div style="font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Record Day preview</div>
      <ol id="fs-prev-${list}" style="margin:6px 0 0 18px;padding:0;font-size:14px">${_fulfillSetPreview(list)}</ol></div></div>`;
  return `${sk?`<div class="card" id="fs-notice" role="alert" style="margin-bottom:12px;border-left:3px solid var(--accent-warning);font-size:14px"><div style="display:flex;gap:8px;align-items:flex-start"><div style="flex:1;font-weight:600">Some renames were not merged in Analytics</div><button class="btn-sm" style="min-height:44px" onclick="window.fulfillSetDismissNotice()">Dismiss</button></div>${sk}</div>`:''}${notice.length?`<div class="card" role="alert" style="margin-bottom:12px;border-left:3px solid var(--accent-warning);font-size:14px">${notice.map(n=>'<div>'+n+'</div>').join('')}</div>`:''}<div style="font-size:15px;margin-bottom:12px;color:var(--muted)">Choose the brand and courier rows Record Day offers. Reorder them, add, rename, archive or delete. Only owners and the operations manager can change this.</div>
    <div id="fs-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:12px;align-items:start">
      ${card('dispatched','DISPATCHED ROWS','var(--accent-success)')}${card('returns','RETURNS ROWS','var(--accent-urgent)')}</div>
    <div class="card" style="margin-bottom:12px;font-size:14px;color:var(--muted);line-height:1.5">
      Renaming a brand or courier keeps history merged: Analytics shows the old and the new name as one. Saved days, the Log, the PDF and WhatsApp show exactly what was recorded, and no saved day is rewritten. The Excel export of the Log keeps the names exactly as they were recorded (it is a record of what was entered, so it is not renamed). Archiving or deleting a row only changes new and edited days; an old day opened for editing still shows the rows it recorded.</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
      <button class="btn-primary" id="fs-save" style="min-width:160px" onclick="window.fulfillSetSave()">Save changes</button>
      <button class="btn-outline" onclick="window.fulfillSetReset()">Reset</button>
      ${_fulfillSetResetAsk?`<span role="alert" style="display:inline-flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:14px;padding:6px 8px;border:1px solid var(--accent-warning);border-radius:7px"><span>Discard unsaved changes?</span><button class="btn-sm" style="min-height:44px" onclick="window.fulfillSetReset(true)">Discard</button><button class="btn-sm" style="min-height:44px" onclick="window.fulfillSetResetCancel()">Keep editing</button></span>`:''}
      <span id="fs-dirty" style="font-size:13px;font-weight:700;color:var(--accent-warning);${_fulfillSetDirty()?'':'display:none'}">Unsaved changes</span></div>${typeof brgMountHtml==='function'?`<div style="margin-top:16px">${brgMountHtml()}</div>`:''}`;
}
function _fulfillSetRerender(){
  const b=document.getElementById('fulfill-body');
  if(b&&_fulfillTab==='settings')b.innerHTML=_fulfillBody();   // = _renderFulfillSettings(), plus the way back when the new look handed over to this form
}
function _fulfillSetFind(list,id){const w=_fulfillSetStart();const l=w[list==='returns'?'returns':'dispatched'];return {l,i:l.findIndex(r=>r.id===id)};}
window.fulfillSetInput=function(list,id,field,el){
  if(!_fulfillCanSettings())return;
  const {l,i}=_fulfillSetFind(list,id);if(i<0||(field!=='brand'&&field!=='courier'))return;
  _fulfillTouch();
  l[i][field]=el.value;
  const max=field==='brand'?FULFILL_BRAND_MAX:FULFILL_COURIER_MAX;
  const c=document.getElementById(`fs-cnt-${list}-${id}-${field}`);if(c)c.textContent=String(el.value.length)+'/'+max;
  const p=document.getElementById('fs-prev-'+list);if(p)p.innerHTML=_fulfillSetPreview(list);
  const d=document.getElementById('fs-dirty');if(d)d.style.display=_fulfillSetDirty()?'':'none';
};
window.fulfillSetMove=function(list,id,dir){
  if(!_fulfillCanSettings())return;
  const {l,i}=_fulfillSetFind(list,id),j=i+(dir<0?-1:1);
  if(i<0||j<0||j>=l.length)return;
  _fulfillTouch();
  const t=l[i];l[i]=l[j];l[j]=t;_fulfillSetRerender();
};
window.fulfillSetArchive=function(list,id){
  if(!_fulfillCanSettings())return;
  const {l,i}=_fulfillSetFind(list,id);if(i<0)return;
  if(l.filter(r=>r.active!==false).length<=1)return showToast('Keep at least one active row in this list.',true);
  _fulfillTouch();l[i].active=false;_fulfillSetRerender();
};
window.fulfillSetRestore=function(list,id){
  if(!_fulfillCanSettings())return;
  const {l,i}=_fulfillSetFind(list,id);if(i<0)return;
  const k=fulfillKey(l[i].brand)+'|'+fulfillKey(l[i].courier);
  if(l.some(r=>r.active!==false&&r.id!==id&&fulfillKey(r.brand)+'|'+fulfillKey(r.courier)===k))return showToast('An active row already has this brand and courier.',true);
  _fulfillTouch();l[i].active=true;_fulfillSetRerender();
};
// Delete = first-class on every row. confirm===undefined asks; true deletes; false cancels.
window.fulfillSetDelete=function(list,id,confirm){
  if(!_fulfillCanSettings())return;
  const L=list==='returns'?'returns':'dispatched';
  const {l,i}=_fulfillSetFind(L,id);if(i<0)return;
  if(confirm===false){_fulfillSetConfirm=null;return _fulfillSetRerender();}
  if(l[i].active!==false&&l.filter(r=>r.active!==false).length<=1)return showToast('Keep at least one active row in this list.',true);
  if(confirm!==true){_fulfillSetConfirm={list:L,id};return _fulfillSetRerender();}
  _fulfillTouch();l.splice(i,1);delete _fulfillSetWork.isNew[id];_fulfillSetConfirm=null;_fulfillSetRerender();
};
window.fulfillSetAdd=function(list,afterId){
  if(!_fulfillCanSettings())return;
  const L=list==='returns'?'returns':'dispatched';
  const {l,i}=_fulfillSetFind(L,afterId||'');
  const id='r'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  l.splice(afterId&&i>=0?i+1:l.length,0,{id,brand:afterId&&i>=0?l[i].brand:'',courier:'',active:true});
  _fulfillTouch();_fulfillSetWork.isNew[id]=true;_fulfillSetRerender();
};
window.fulfillSetReset=function(confirm){
  if(!_fulfillCanSettings())return;
  if(confirm!==true&&_fulfillSetDirty()){_fulfillSetResetAsk=true;return _fulfillSetRerender();}
  _fulfillSetWork=null;_fulfillSetConfirm=null;_fulfillSetResetAsk=false;_fulfillSetRerender();
};
window.fulfillSetResetCancel=function(){_fulfillSetResetAsk=false;_fulfillSetRerender();};
window.fulfillSetDismissNotice=function(){_fulfillSetNotice=null;_fulfillSetRerender();};
// Apply a skipped rename to EVERY row (working copy, both lists, archived too) still using the old text; saving then records the alias.
window.fulfillSetApplyRename=function(i){
  if(!_fulfillCanSettings())return;
  const n=(_fulfillSetNotice||[])[i];if(!n)return;
  const w=_fulfillSetStart();let c=0;
  ['dispatched','returns'].forEach(l=>w[l].forEach(r=>{if(fulfillKey(r[n.kind])===fulfillKey(n.from)){r[n.kind]=n.to;c++;}}));
  _fulfillSetNotice=null;_fulfillSetRerender();
  showToast(c?`${c} row(s) renamed to '${n.to}' in the working copy. Save to merge the history.`:'No other rows use that name.',!c);
};
window.fulfillSetSave=async function(){
  if(!_fulfillCanSettings())return showToast('Not allowed.',true);
  const w=_fulfillSetStart();
  const v=fulfillSettingsValidate(w);
  if(!v.ok)return showToast(v.errors[0],true);
  if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false)return showToast('Saving the rows needs a connection. Nothing was saved; your changes are kept here.',true);
  const cfg=_fulfillCfg();
  const skipped=[];
  const aliases=fulfillComputeAliases(cfg,v.value,cfg.aliases,skipped);
  const payload={v:1,dispatched:v.value.dispatched,returns:v.value.returns,aliases,rev:cfg.rev+1,updatedAt:Date.now(),updatedBy:session.name,updatedByU:session.u};
  const ref=doc(db,'fulfillment_settings','rows');
  const btn=document.getElementById('fs-save');if(btn)btn.disabled=true;
  try{
    await runTransaction(db,async tx=>{
      const s=await tx.get(ref);
      const remote=s.exists()&&Number.isInteger(s.data().rev)?s.data().rev:0;
      if(remote!==cfg.rev){const e=new Error('stale');e.stale=true;throw e;}
      tx.set(ref,payload);
    });
    _fulfillSettings={doc:payload,loaded:true,error:null};
    _fulfillSetWork=null;_fulfillSetConfirm=null;
    const c2=_fulfillCfg();
    _fulfillActiveRows={d:fulfillTemplate(c2,'d'),r:fulfillTemplate(c2,'r')};
    try{logActivity('Fulfilment settings updated',`Courier rows saved (rev ${payload.rev})`);}catch(_){}
    _fulfillSetNotice=skipped.length?skipped:null;_fulfillSetResetAsk=false;
    if(skipped.length)showToast('Settings saved. '+fulfillSkippedMessage(skipped[0])+(skipped.length>1?' (+'+(skipped.length-1)+' more, see the Settings tab)':''),true);
    else showToast('Settings saved ✓');
    _fulfillSetRerender();
    if(_fulfillTab==='entry'){const b=document.getElementById('fulfill-body');if(b)b.innerHTML=_renderFulfillEntry();}
  }catch(e){
    console.warn('[fulfillment] settings save failed',e);
    if(btn)btn.disabled=false;
    if(e&&e.stale)showToast('Someone else changed these rows. Reload the page, then redo your change.',true);
    else if(e&&(e.code==='unavailable'||/offline|network/i.test(e.message||'')))showToast('Saving the rows needs a connection. Nothing was saved; your changes are kept here.',true);
    else if(e&&(e.code==='permission-denied'||/permission/i.test(e.message||'')))showToast('Settings are not published yet — ask an owner to republish firestore.rules.',true);
    else showToast('Save failed: '+((e&&e.message)||'unknown'),true);
  }
};

// ══════════════════════════════════════════════════════════════════════
//  PART 2 — PostEx courier link (READ-ONLY): dispatch auto-fill + reconcile
//  ---------------------------------------------------------------------
//  postex_orders is populated by the Netlify sync function (one PII-free doc
//  per parcel). Here we only READ it, roll it up per dispatch day, and use it
//  to (a) show courier truth beside Umair's manual entry and (b) offer a
//  one-tap fill of the POST-EX dispatch row. Manual entry stays the source of
//  truth — PostEx never overwrites a saved report. Returns-by-calendar-day is
//  deliberately NOT auto-filled: PostEx exposes only an order's CURRENT status,
//  not when it flipped, so per-day returns is cohort analysis (a later part).
// ══════════════════════════════════════════════════════════════════════
let postexOrders=[];            // cached postex_orders docs (read-only)
let postexOrdersLoaded=false;
let postexMeta=null;            // postex_sync_meta/last_run summary
let _postexLoading=null;        // in-flight load promise (dedupe concurrent calls)
let _postexIdxCache=null;       // memoised per-day rollup
let _postexSyncing=false;       // a manual "Sync now" is in flight
let _postexError=null;          // last read error message (surfaced in the UI)
let _postexTab='overview';      // PostEx sub-tab: 'overview' | 'pipeline' | 'cohort'
let _postexPipeMode='all';      // pipeline scope: 'all' | 'flight' (in-flight only)
let _postexCohortPeriod='weekly'; // cohort bucket: 'weekly' | 'monthly'
let _postexCprFetching=false;   // a manual "Fetch CPR now" is in flight
let _postexProgressTimer=null;  // loading-bar animation interval
let _postexProgressPct=0;       // displayed loading %
let _postexLoadDone=0;          // parcels read so far (loading bar)
let _postexLoadTotal=1;         // about how many a full read brings

// ── What the PostEx tab reads ───────────────────────────────────
// ONLY these fields of a parcel are used by the tab (Overview, Pipeline, Return rate, COD, Receipts, the new-look lists) and by psStage. They are the
// whole field list of the read, so the other half of each document (SKU text, merchant, sync stamps ...) never travels. A field a screen starts to read
// must be added to `_postexFields()`: tests/postex-load.test.js runs every screen on parcels that record what is read and fails on a field that is not listed.
function _postexFields(){return PS_FIELDS.concat(['balancePayment','cityName','cod','cpr1Date','cpr2Date','cprNumber_1','cprNumber_2','dispatched','orderDeliveryDate','orderPickupDate','orderRefNumber',
  'reservePayment','reversalFee','reversalTax','settle','settlementDate','trackingNumber','transactionDate','transactionFee','transactionTax','upfrontPayment']);}   // PS_FIELDS (js/parcel-stage.js) = status, statusCategory
const _POSTEX_FROM='2026-06-01';      // PostEx data starts 2026-06
const _POSTEX_CEILING=200000;         // safety stop of the paging, far above today's size (about 33,000 on 31 Dec 2026)
const _POSTEX_EXPECT=40000;           // only for the loading bar: about how many parcels a full read brings
function _postexSlim(d){const o={};for(const f of _postexFields())if(d[f]!==undefined)o[f]=d[f];return o;}
// ── Local cache (browser) ──────────────────────────────────────
// Cache the loaded parcels in localStorage so re-opening the tab is instant, and refresh in the background when the cache is getting old. The browser
// keeps about 5 MB per site: a copy of all parcels (about 18 MB with 33,000 of them) can never be saved, and the old code tried, failed silently and read
// everything again each time. Above _POSTEX_CACHE_MAX_ROWS no copy is written (and an old one is removed); the read itself is the fast one (below).
const _POSTEX_CACHE_KEY='groovy_postex_cache_v1';
const _POSTEX_CACHE_TTL=45*60*1000;   // trust cache without refetch (45 min)
const _POSTEX_CACHE_STALE=10*60*1000; // silently refresh if older than this
const _POSTEX_CACHE_MAX_ROWS=5000;    // about 2.8 MB of text: fits next to the app's other saved data
function _postexReadCache(){
  try{
    const raw=localStorage.getItem(_POSTEX_CACHE_KEY);
    if(!raw)return null;
    const o=JSON.parse(raw);
    return (o&&Array.isArray(o.parcels))?o:null;
  }catch(e){return null;}
}
function _postexWriteCache(){
  try{
    if(postexOrders.length>_POSTEX_CACHE_MAX_ROWS){localStorage.removeItem(_POSTEX_CACHE_KEY);return;}
    localStorage.setItem(_POSTEX_CACHE_KEY,JSON.stringify({ts:Date.now(),parcels:postexOrders,meta:postexMeta}));
  }
  catch(e){/* quota exceeded / disabled — caching is best-effort */}
}

// The read: every parcel booked from _POSTEX_FROM on, only the fields above. Same read as the support late list (olkLoadWindow, js/order-lookup.js):
// REST first, 3-day slices in parallel, a page of 1,000 at a time; the Firestore SDK (whole documents, one page after another) only when REST is not
// available or fails. A read that stopped at the ceiling is an error, never a quietly short list.
async function _postexReadParcels(onCount){
  const w=await olkLoadWindow('postex_orders','transactionDate',_POSTEX_FROM,Date.now(),_postexFields(),_POSTEX_CEILING,onCount);
  if(w.truncated)throw new Error('The PostEx read stopped early (too many parcels for one read). Tap Retry, and tell Ammar if it happens again.');
  return w.items.map(it=>_postexSlim(it.d));
}

async function loadPostexData(){
  _postexError=null;
  try{
    // Race against a timeout so a hung read surfaces an error + retry rather
    // than leaving the tab on "Loading…" forever. The loading bar follows the
    // number of parcels read so far.
    _postexLoadTotal=_POSTEX_EXPECT;_postexLoadDone=0;
    const load=_postexReadParcels(n=>{_postexLoadDone=Math.min(n,_POSTEX_EXPECT);});
    const timeout=new Promise((_,rej)=>setTimeout(()=>rej(new Error('Timed out reading courier data — network may be slow. Tap Retry.')),45000));
    postexOrders=await Promise.race([load,timeout]);
    postexOrdersLoaded=true;_postexIdxCache=null;
    try{
      const m=await getDoc(doc(db,'postex_sync_meta','last_run'));
      postexMeta=(m&&typeof m.exists==='function'?m.exists():m&&m.exists)?m.data():null;
    }catch(e){/* keep whatever meta we have */}
    _postexWriteCache();   // persist the fresh pull for instant next open (small data only)
  }catch(e){console.warn('[fulfillment] postex load failed',e);postexOrders=[];postexOrdersLoaded=true;_postexIdxCache=null;_postexError=(e&&e.message)?e.message:String(e);}
}
// Ensure data is ready. Instant from cache when fresh; refreshes in background
// when the cache is stale; otherwise does a full (progress-barred) fetch.
function _postexEnsure(){
  if(postexOrdersLoaded)return Promise.resolve();
  const c=_postexReadCache();
  if(c&&(Date.now()-c.ts)<_POSTEX_CACHE_TTL){
    postexOrders=c.parcels;postexMeta=c.meta||postexMeta;postexOrdersLoaded=true;_postexIdxCache=null;
    if((Date.now()-c.ts)>_POSTEX_CACHE_STALE&&!_postexLoading){
      _postexLoading=loadPostexData().then(()=>{
        _postexIdxCache=null;
        if((typeof currentPage==='undefined'||currentPage==='fulfillment')&&_fulfillSection==='postex')_postexInject();
      });
    }
    return Promise.resolve();
  }
  if(!_postexLoading)_postexLoading=loadPostexData();
  return _postexLoading;
}

// Per-day dispatch rollup keyed on the ACTUAL dispatch day (courier pickup,
// falling back to booking date). Only 'dispatched' parcels count; the status
// split is cohort-to-date context ("of parcels dispatched that day, N are now
// delivered / returned / still moving"), not per-day events.
function _postexDayIndex(){
  if(_postexIdxCache)return _postexIdxCache;
  const idx={};
  for(const o of postexOrders){
    if(!o||!o.dispatched)continue;
    const day=String(o.orderPickupDate||o.transactionDate||'').slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day))continue;
    const e=idx[day]||(idx[day]={ship:0,cod:0,delivered:0,returned:0,inTransit:0});
    e.ship++;e.cod+=Number(o.cod||0);
    const k=psStage(o);   // by STAGE: a parcel still on its way back is not "returned" (the stock is not here yet), it stays unresolved
    if(psStageInfo(k).kind==='delivered')e.delivered++;
    else if(k==='returned')e.returned++;
    else e.inTransit++;
  }
  _postexIdxCache=idx;return idx;
}

// Humanise a lastRun timestamp → "just now" / "12m ago" / "3h ago" / "2d ago".
function _postexAgo(ts){
  if(!ts)return 'never';
  const s=Math.max(0,Math.floor((Date.now()-ts)/1000));
  if(s<90)return 'just now';
  const m=Math.floor(s/60);if(m<60)return m+'m ago';
  const h=Math.floor(m/60);if(h<24)return h+'h ago';
  return Math.floor(h/24)+'d ago';
}

// Whole-portfolio status tally across every cached parcel.
function _postexOverview(){
  // Counted by STAGE (psStage, js/parcel-stage.js), the same truth as the Pipeline tab: returned = stage `returned` only; a parcel still coming
  // back is `back` (not returned, not in flight); in_transit + pending (not booked) = in flight.
  const s={total:0,delivered:0,returned:0,back:0,in_transit:0,pending:0,cancelled:0,dispatched:0,cod:0,codDelivered:0,codInTransit:0};
  for(const o of postexOrders){
    s.total++;
    const k=psStage(o),kind=psStageInfo(k).kind;
    if(kind==='delivered')s.delivered++;
    else if(k==='returned')s.returned++;
    else if(k==='out_for_return')s.back++;
    else if(kind==='cancelled')s.cancelled++;
    else if(kind==='pre')s.pending++;
    else if(kind==='transit')s.in_transit++;
    const cod=Number(o.cod||0);
    s.cod+=cod;
    if(o.dispatched)s.dispatched++;
    if(kind==='delivered')s.codDelivered+=cod;
    else if(PS_FLIGHT_KINDS.includes(kind))s.codInTransit+=cod;
  }
  return s;
}

// The synced-status bar shown at the top of the PostEx tab.
function _postexSyncBar(){
  const when=postexMeta&&postexMeta.lastRun?_postexAgo(postexMeta.lastRun):'never';
  const n=postexOrders.length;
  return `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;background:var(--dark);color:var(--on-dark);border-radius:12px;padding:12px 16px;margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:8px;min-width:0">
        <span style="font-size:16px">⚡</span>
        <div><div style="font-size:15px;font-weight:800">PostEx courier data</div>
        <div style="font-size:13px;opacity:.7">${_fnum(n)} parcels cached · synced ${when}</div></div>
      </div>
      <button class="btn-sm" style="background:var(--surface);color:var(--text);border:none" ${_postexSyncing?'disabled':''} onclick="window.fulfillSyncPostex()">${_postexSyncing?'Syncing…':'Sync now'}</button>
    </div>`;
}

// Small KPI tile reused across PostEx views.
function _pxKpi(label,val,sub,color){
  return `<div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:15px 14px;text-align:center">
      <div style="font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px">${label}</div>
      <div style="font-size:25px;font-weight:800;color:${color||'var(--text)'}">${val}</div>
      ${sub?`<div style="font-size:13px;color:var(--muted);margin-top:3px">${sub}</div>`:''}</div>`;
}

// PostEx tab wrapper — sync bar + sub-tabs (Overview | Pipeline | …) + body.
function _renderPostexTab(){
  if(!postexOrdersLoaded)
    return `<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        <span style="font-size:15px;color:var(--muted)">Loading PostEx courier data… <b id="postex-progress-pct" style="color:var(--text)">${Math.round(_postexProgressPct)||0}%</b></span>
        <button class="btn-sm" onclick="window.fulfillRetryPostex()">Retry</button>
      </div>
      <div style="height:8px;background:var(--soft);border-radius:6px;overflow:hidden">
        <div id="postex-progress-fill" style="height:100%;width:${Math.max(6,_postexProgressPct)}%;background:var(--dark);border-radius:6px;transition:width .25s ease"></div>
      </div></div>`;
  // New look (kit, flag per user): Overview and Return rate, including their error and empty states. The loading bar above stays today's.
  if((_postexTab==='overview'||_postexTab==='cohort')&&_postexKitOn()){setTimeout(_postexKitMount,0);return '<div id="postex-kit-host"></div>';}
  if(_postexMoreOn(_postexTab)){setTimeout(_postexMoreMount,0);return '<div id="postex-kit-host"></div>';}   // Pipeline, COD, CPR: one flag each
  return _postexOldTab();
}
function _postexOldTab(){
  // Read failed outright (permissions, timeout, etc.).
  if(_postexError)
    return `${_postexSyncBar()}<div class="card" style="border-left:3px solid var(--accent-urgent)">
      <div style="font-size:15px;font-weight:800;color:var(--accent-urgent);margin-bottom:6px">Couldn't read courier data</div>
      <div style="font-size:14px;color:var(--muted);margin-bottom:8px">${_postexError}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="btn-sm" onclick="window.fulfillRetryPostex()">Retry</button>
        <span style="font-size:13px;color:var(--muted)">If this mentions <i>permissions</i>, the <code>postex_orders</code> read rule needs publishing.</span>
      </div></div>`;
  if(!postexOrders.length){
    // The sync (Admin SDK) wrote parcels, but the client read 0 → a rules gap.
    const wrote=postexMeta&&(postexMeta.written||postexMeta.fetched)||0;
    if(wrote)
      return `${_postexSyncBar()}<div class="card" style="border-left:3px solid var(--accent-warning)">
        <div style="font-size:15px;font-weight:800;color:var(--accent-warning);margin-bottom:6px">Synced ${_fnum(wrote)} parcels — but this account can't read them yet</div>
        <div style="font-size:14px;color:var(--muted)">The last sync wrote <b>${_fnum(wrote)}</b> parcels server-side, yet the app read back <b>0</b>. That means the <code>postex_orders</code> read rule needs publishing in the Firebase console. Once it's live, hit <b>Sync now</b> or reload.</div></div>`;
    return `${_postexSyncBar()}<div class="empty">No PostEx parcels synced yet.<br><br>Hit <b>Sync now</b> above, or the scheduled sync will pull them within a few hours.</div>`;
  }

  const sub=(id,label)=>`<button class="tab-btn${_postexTab===id?' active':''}" onclick="window.switchPostexTab('${id}')">${label}</button>`;
  const body=_postexTab==='pipeline'?_renderPostexPipeline()
            :_postexTab==='cohort'?_renderPostexCohort()
            :_postexTab==='cod'?_renderPostexCOD()
            :_postexTab==='cpr'?_renderPostexCPR()
            :_renderPostexOverview();
  return `${_postexSyncBar()}
    <div class="tab-bar" style="margin-bottom:14px;overflow-x:auto;white-space:nowrap">${sub('overview','Overview')}${sub('pipeline','Pipeline')}${sub('cohort','Return Rate')}${sub('cod','COD')}${sub('cpr','CPR')}</div>
    <div id="postex-subbody">${body}</div>`;
}

// Switch PostEx sub-tab and re-render the section body.
window.switchPostexTab=function(tab){
  _postexTab=(['pipeline','cohort','cod','cpr'].includes(tab)?tab:'overview');
  const el=document.getElementById('fulfill-body');
  if(el)el.innerHTML=_renderPostexTab();
};

// ── PostEx › Overview ──
function _renderPostexOverview(){
  const s=_postexOverview();
  const settled=s.delivered+s.returned;             // completed journeys
  const delRate=settled?Math.round(100*s.delivered/settled):0;
  const retRate=settled?Math.round(100*s.returned/settled):0;

  const segs=[
    {k:'delivered',label:'Delivered',c:'#14532D'},
    {k:'in_transit',label:'In transit',c:'#B47512'},
    {k:'pending',label:'Unbooked',c:'#9CA3AF'},
    {k:'back',label:'On the way back',c:'#B91C1C'},
    {k:'returned',label:'Returned',c:'#7B1F2A'},
    {k:'cancelled',label:'Cancelled',c:'#4B5563'},
  ].map(x=>({...x,v:s[x.k]})).filter(x=>x.v>0);
  const barTot=segs.reduce((a,x)=>a+x.v,0)||1;
  const bar=`<div style="display:flex;height:26px;border-radius:8px;overflow:hidden;border:1px solid var(--border)">
      ${segs.map(x=>`<div title="${x.label}: ${_fnum(x.v)}" style="width:${(100*x.v/barTot).toFixed(2)}%;background:${x.c}"></div>`).join('')}
    </div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:10px">
      ${segs.map(x=>`<span style="display:inline-flex;align-items:center;gap:6px;font-size:13px"><span style="width:10px;height:10px;border-radius:2px;background:${x.c};display:inline-block"></span>${x.label} <b>${_fnum(x.v)}</b> <span style="color:var(--muted)">${Math.round(100*x.v/barTot)}%</span></span>`).join('')}
    </div>`;

  const sec=(title,body)=>`<div class="card" style="margin-bottom:14px"><div class="card-title" style="font-size:13px">${title}</div>${body}</div>`;
  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      <div style="grid-column:1/-1">${_pxKpi('Total parcels',_fnum(s.total),`${_fnum(s.dispatched)} dispatched`,'#111')}</div>
      ${_pxKpi('Delivered',_fnum(s.delivered),`${delRate}% of completed`,'#14532D')}
      ${_pxKpi('Returned',_fnum(s.returned),`${retRate}% return rate`,retRate>=15?'#7B1F2A':retRate>=8?'#B47512':'#14532D')}
      ${_pxKpi('On the way back',_fnum(s.back),'not back yet','#B91C1C')}
      ${_pxKpi('In flight now',_fnum(s.in_transit+s.pending),'still moving','#B47512')}
    </div>
    ${sec('Status distribution — all synced parcels',bar)}
    ${sec('COD value',`<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        ${_pxKpi('Delivered (collected)',_fRs(s.codDelivered),'cash realised','#14532D')}
        ${_pxKpi('In flight',_fRs(s.codInTransit),'not yet collected','#B47512')}
      </div>`)}`;
}

// ── PostEx › Pipeline ──
// Shipment-journey stages. WHICH stage a parcel is in comes from js/parcel-stage.js (psStage; the stages, their order, labels and kinds are PS_STAGES),
// the same truth order-lookup uses. Only the bar colour (and the one label this screen kept, "Unbooked") is this screen's.
const _POSTEX_COLORS={unbooked:'#9CA3AF',booked:'#94A3B8',picked_up:'#CA8A04',at_warehouse:'#CA8A04',in_transit:'#B47512',out_for_delivery:'#D97706',attempted:'#EA580C',delivered:'#14532D',out_for_return:'#B91C1C',returned:'#7B1F2A',cancelled:'#4B5563',unknown:'#6B7280'};
const _postexLabel=st=>st.key==='unbooked'?'Unbooked':st.key==='out_for_return'?'On the way back':st.label;
function _postexPipeline(){
  const counts={},cod={};
  PS_STAGES.forEach(st=>{counts[st.key]=0;cod[st.key]=0;});
  for(const o of postexOrders){
    const k=psStage(o);
    counts[k]++;cod[k]+=Number(o.cod||0);
  }
  return {counts,cod};
}
window.setPostexPipeMode=function(m){
  _postexPipeMode=(m==='flight'?'flight':'all');
  const el=document.getElementById('postex-subbody');
  if(el)el.innerHTML=_renderPostexPipeline();
};
function _renderPostexPipeline(){
  const {counts,cod}=_postexPipeline();
  const total=postexOrders.length||1;
  const byKind=k=>PS_STAGES.filter(s=>s.kind===k).reduce((a,s)=>a+counts[s.key],0);
  const inFlight=PS_FLIGHT_KINDS.reduce((a,k)=>a+byKind(k),0);
  const codFlight=PS_STAGES.filter(s=>PS_FLIGHT_KINDS.includes(s.kind)).reduce((a,s)=>a+cod[s.key],0);
  const delivered=byKind('delivered'),returned=counts.returned,onTheWayBack=counts.out_for_return,cancelled=byKind('cancelled');   // Returned = stage returned only; a parcel still coming back is its own figure and is not in flight

  const mode=_postexPipeMode;
  const stages=PS_STAGES.filter(s=>counts[s.key]>0&&(mode==='all'||PS_FLIGHT_KINDS.includes(s.kind)));
  const maxV=Math.max(1,...stages.map(s=>counts[s.key]));
  const rows=stages.map(s=>{
    const v=counts[s.key],pct=total?Math.round(100*v/total):0;
    const term=!PS_FLIGHT_KINDS.includes(s.kind);
    return `<div style="display:flex;align-items:center;gap:9px;margin-bottom:9px">
        <div style="width:104px;flex-shrink:0;font-size:13.5px;font-weight:600;line-height:1.2">${_postexLabel(s)}${term?'':' <span style="color:var(--muted);font-weight:400">•</span>'}</div>
        <div style="flex:1;min-width:0;background:var(--soft);border-radius:6px;height:22px;overflow:hidden">
          <div style="width:${Math.max(2,100*v/maxV).toFixed(1)}%;background:${_POSTEX_COLORS[s.key]};height:100%;border-radius:6px"></div>
        </div>
        <div style="width:88px;flex-shrink:0;text-align:right;font-size:13.5px"><b>${_fnum(v)}</b> <span style="color:var(--muted)">${pct}%</span></div>
      </div>`;
  }).join('');

  const mBtn=(m,l)=>`<button class="filter-chip${mode===m?' active':''}" style="padding:4px 11px" onclick="window.setPostexPipeMode('${m}')">${l}</button>`;

  // Transparency: the exact raw PostEx status strings and where each one maps.
  const raw={};
  for(const o of postexOrders){const k=o.status||'(blank)';const e=raw[k]||(raw[k]={n:0,stages:{}});e.n++;e.stages[psStage(o)]=1;}
  const rawRows=Object.entries(raw).sort((a,b)=>b[1].n-a[1].n).map(([k,e])=>{
    const labels=Object.keys(e.stages).map(sk=>sk==='unknown'?'<span style="color:var(--accent-warning)">Unknown</span>':_postexLabel(psStageInfo(sk))).join(' / ');
    return `<tr style="border-bottom:1px solid var(--border);font-size:13.5px">
        <td style="padding:5px 6px">${_fulfillEsc(k)}</td>
        <td style="padding:5px 6px;color:var(--muted)">→ ${labels}</td>
        <td style="padding:5px 6px;text-align:right;font-weight:600">${_fnum(e.n)}</td></tr>`;
  }).join('');

  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      ${_pxKpi('In flight now',_fnum(inFlight),'still moving','#B47512')}
      ${_pxKpi('COD in flight',_fRs(codFlight),'not yet collected','#B47512')}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      ${_pxKpi('Delivered',_fnum(delivered),'terminal','#14532D')}
      ${_pxKpi('Returned',_fnum(returned),'back with us','#7B1F2A')}
      ${_pxKpi('On the way back',_fnum(onTheWayBack),'not back yet','#B91C1C')}
      ${_pxKpi('Cancelled',_fnum(cancelled),'terminal','#4B5563')}
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="card-title" style="font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        Shipment pipeline — where every parcel is now
        <span style="display:inline-flex;gap:4px">${mBtn('all','All')}${mBtn('flight','In flight only')}</span>
      </div>
      ${rows||'<div style="font-size:14px;color:var(--muted)">No parcels in this view.</div>'}
      <div style="font-size:12px;color:var(--muted);margin-top:6px">• = still moving · bars scaled to the largest stage shown · % of all ${_fnum(total)} parcels</div>
    </div>
    <details class="card" style="margin-bottom:14px">
      <summary style="cursor:pointer;font-size:13px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Raw PostEx statuses (${Object.keys(raw).length}) — verify mapping</summary>
      <div style="overflow-x:auto;margin-top:10px"><table style="width:100%;border-collapse:collapse">
        <thead><tr style="text-align:left"><th style="padding:5px 6px;font-size:12px;color:var(--muted)">PostEx status</th><th style="padding:5px 6px;font-size:12px;color:var(--muted)">Mapped stage</th><th style="padding:5px 6px;font-size:12px;color:var(--muted);text-align:right">Count</th></tr></thead>
        <tbody>${rawRows}</tbody>
      </table></div>
      <div style="font-size:12px;color:var(--muted);margin-top:6px">Any "Unknown" row is a status js/parcel-stage.js does not recognise — tell me and I'll add it. The stage also reads the PostEx category, so one status can map to two stages.</div>
    </details>`;
}

// ── PostEx › Return Rate (true cohort) ──
// Group DISPATCHED parcels by their dispatch period (week/month) and track how
// that cohort resolved. Return rate = returned / (delivered+returned) = of the
// parcels that reached an outcome, the share that came back. Recent cohorts are
// still "maturing" (many parcels unresolved), so their rate is provisional —
// the headline "true" rate uses only cohorts that are ≥90% resolved.
function _postexCohorts(period){
  const idx=_postexDayIndex();                 // per dispatch-day rollup
  const map={};
  for(const day of Object.keys(idx)){
    const key=period==='monthly'?day.slice(0,7):_fulfillMonday(day);
    const m=map[key]||(map[key]={key,ship:0,delivered:0,returned:0,inTransit:0,cod:0});
    const d=idx[day];
    m.ship+=d.ship;m.delivered+=d.delivered;m.returned+=d.returned;m.inTransit+=d.inTransit;m.cod+=d.cod;
  }
  return Object.values(map).sort((a,b)=>a.key.localeCompare(b.key));
}
const _postexMature=c=>c.ship>0&&(c.delivered+c.returned)/c.ship>=0.9;
window.setPostexCohortPeriod=function(p){
  _postexCohortPeriod=(p==='monthly'?'monthly':'weekly');
  const el=document.getElementById('postex-subbody');
  if(el)el.innerHTML=_renderPostexCohort();
};
// Vertical bar chart of cohort return rate over time (immature cohorts faded).
function _postexCohortChart(cohorts,period){
  const rated=cohorts.filter(c=>c.delivered+c.returned>0);
  if(!rated.length)return '<div style="font-size:14px;color:var(--muted)">Not enough resolved parcels yet to chart.</div>';
  const rates=rated.map(c=>100*c.returned/(c.delivered+c.returned));
  const ceil=Math.max(20,_niceCeil(Math.max(...rates)));
  const H=118;
  const col=c=>{
    const resolved=c.delivered+c.returned;
    const rate=resolved?100*c.returned/resolved:0;
    const mature=_postexMature(c);
    const h=Math.max(2,Math.round(H*Math.min(rate,ceil)/ceil));
    const color=_fulfillRateColor(rate);
    const lbl=period==='monthly'?_fulfillMonthLabel(c.key):_fulfillFmtDateShort(c.key);
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;min-width:50px">
        <div style="font-size:13px;font-weight:700;color:${color}">${mature?'':'~'}${rate.toFixed(0)}%</div>
        <div style="width:28px;height:${H}px;background:var(--soft);border-radius:5px;display:flex;align-items:flex-end;overflow:hidden">
          <div title="${mature?'':'still maturing — '}${_fnum(c.returned)} of ${_fnum(resolved)} resolved returned" style="width:100%;height:${h}px;background:${color};opacity:${mature?1:0.4};border-radius:5px 5px 0 0"></div>
        </div>
        <div style="font-size:11px;color:var(--muted);text-align:center;line-height:1.1;white-space:nowrap">${lbl}</div>
      </div>`;
  };
  return `<div style="overflow-x:auto"><div style="display:flex;gap:8px;align-items:flex-end;padding:4px 2px;min-width:min-content">${rated.map(col).join('')}</div></div>
    <div style="font-size:12px;color:var(--muted);margin-top:8px">Faded/~ bars are recent cohorts still maturing (&lt;90% resolved) — their rate will move as parcels settle.</div>`;
}
function _renderPostexCohort(){
  const period=_postexCohortPeriod;
  const cohorts=_postexCohorts(period);
  if(!cohorts.length)return '<div class="empty">No dispatched parcels yet.</div>';
  const S=f=>cohorts.reduce((a,c)=>a+f(c),0);
  const totShip=S(c=>c.ship),totDel=S(c=>c.delivered),totRet=S(c=>c.returned),totIn=S(c=>c.inTransit);
  const totRes=totDel+totRet;
  const portfolio=totRes?100*totRet/totRes:0;
  const mature=cohorts.filter(_postexMature);
  const mRet=mature.reduce((a,c)=>a+c.returned,0),mRes=mature.reduce((a,c)=>a+c.delivered+c.returned,0);
  const trueRate=mRes?100*mRet/mRes:portfolio;
  const rc=_fulfillRateColor(trueRate);

  const pBtn=(p,l)=>`<button class="filter-chip${period===p?' active':''}" style="padding:4px 11px" onclick="window.setPostexCohortPeriod('${p}')">${l}</button>`;
  const th=(t,a)=>`<th style="padding:7px 6px;border-bottom:2px solid var(--border);font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;text-align:${a||'left'}">${t}</th>`;
  const td=(v,a,x)=>`<td style="padding:8px 6px;text-align:${a||'left'};${x||''}">${v}</td>`;
  const rows=[...cohorts].reverse().map(c=>{
    const resolved=c.delivered+c.returned;
    const rate=resolved?100*c.returned/resolved:null;
    const matPct=c.ship?Math.round(100*resolved/c.ship):0;
    const mat=_postexMature(c);
    const lbl=period==='monthly'?_fulfillMonthLabel(c.key):'Wk '+_fulfillFmtDateShort(c.key);
    const rateCell=rate==null?'<span style="color:var(--muted)">—</span>'
      :`<span style="font-weight:700;color:${_fulfillRateColor(rate)}">${mat?'':'~'}${rate.toFixed(1)}%</span>`;
    return `<tr style="border-bottom:1px solid var(--border);font-size:14.5px">
        ${td(lbl,'left','font-weight:600;white-space:nowrap')}
        ${td(_fnum(c.ship),'right')}
        ${td(_fnum(c.delivered),'right','color:var(--muted)')}
        ${td(_fnum(c.returned),'right')}
        ${td(c.inTransit?_fnum(c.inTransit):'—','right','color:var(--muted)')}
        ${td(rateCell,'right')}
        ${td(`<span style="font-size:12px;color:${mat?'var(--accent-success)':'var(--accent-warning)'}">${matPct}%</span>`,'right')}
      </tr>`;
  }).join('');

  const sec=(title,body,extra)=>`<div class="card" style="margin-bottom:14px"><div class="card-title" style="font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">${title}${extra||''}</div>${body}</div>`;
  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      ${_pxKpi('True return rate',trueRate.toFixed(1)+'%',`mature cohorts · ${_fnum(mRes)} resolved`,rc)}
      ${_pxKpi('Portfolio rate',portfolio.toFixed(1)+'%',`all ${_fnum(totRes)} resolved`,'#111')}
    </div>
    <div style="display:flex;gap:10px;margin-bottom:14px">
      ${_pxKpi('Dispatched',_fnum(totShip),'in these cohorts','#111')}
      ${_pxKpi('Returned',_fnum(totRet),'came back','#7B1F2A')}
      ${_pxKpi('Unresolved',_fnum(totIn),'not counted yet','#B47512')}
    </div>
    ${sec('Return rate by dispatch '+(period==='monthly'?'month':'week'),_postexCohortChart(cohorts,period),`<span style="display:inline-flex;gap:4px">${pBtn('weekly','Weekly')}${pBtn('monthly','Monthly')}</span>`)}
    ${sec('Cohort detail',`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">
        <thead><tr>${th(period==='monthly'?'Month':'Week of')}${th('Dispatched','right')}${th('Delivered','right')}${th('Returned','right')}${th('In transit','right')}${th('Return %','right')}${th('Resolved','right')}</tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div style="font-size:12px;color:var(--muted);margin-top:6px">Return % = returned ÷ (delivered + returned). "Resolved" = share of the cohort that reached an outcome; ~ marks cohorts under 90% resolved (rate still provisional).</div>`)}`;
}

// ── PostEx › COD Reconciliation ──
// The money view. COD (invoicePayment) is collected from the customer on
// delivery; PostEx charges a delivery fee+tax on delivered parcels and a
// reversal fee+tax on returns, then releases the net to the merchant
// (upfrontPayment). Everything here is summed straight from the parcel docs.
function _postexCOD(){
  const r={collected:0,inflight:0,lost:0,delFee:0,delTax:0,revFee:0,revTax:0,
           released:0,reserve:0,balance:0,deliveredN:0,inflightN:0,returnedN:0};
  for(const o of postexOrders){
    const kind=psStageInfo(psStage(o)).kind,cod=Number(o.cod||0);   // by STAGE, not the courier's category (a Delivered parcel with a stale category is still collected)
    if(kind==='delivered'){r.collected+=cod;r.delFee+=Number(o.transactionFee||0);r.delTax+=Number(o.transactionTax||0);r.deliveredN++;}
    else if(PS_FLIGHT_KINDS.includes(kind)){r.inflight+=cod;r.inflightN++;}
    else if(kind==='rto'){r.lost+=cod;r.revFee+=Number(o.reversalFee||0);r.revTax+=Number(o.reversalTax||0);r.returnedN++;}
    r.released+=Number(o.upfrontPayment||0);
    r.reserve+=Number(o.reservePayment||0);
    r.balance+=Number(o.balancePayment||0);
  }
  r.fees=r.delFee+r.delTax+r.revFee+r.revTax;
  r.net=r.collected-r.fees;                 // what you actually earn after PostEx charges
  r.outstanding=r.net-r.released;           // net earned not yet released by PostEx
  r.feeRate=r.collected?100*r.fees/r.collected:0;
  return r;
}
function _renderPostexCOD(){
  const r=_postexCOD();
  const row=(label,val,sign,color,strong)=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 2px;border-bottom:1px solid var(--border);font-size:${strong?'15px':'14px'}">
      <span style="${strong?'font-weight:800':'color:var(--muted)'}">${sign?`<span style="display:inline-block;width:14px;color:var(--muted)">${sign}</span>`:''}${label}</span>
      <span style="font-weight:${strong?800:600};color:${color||'var(--text)'}">${_fRs(val)}</span>
    </div>`;
  const sec=(title,body,extra)=>`<div class="card" style="margin-bottom:14px"><div class="card-title" style="font-size:13px">${title}${extra||''}</div>${body}</div>`;

  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      ${_pxKpi('COD collected',_fRs(r.collected),`${_fnum(r.deliveredN)} delivered`,'#14532D')}
      ${_pxKpi('Still to collect',_fRs(r.inflight),`${_fnum(r.inflightN)} in flight`,'#B47512')}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      ${_pxKpi('PostEx charges',_fRs(r.fees),`${r.feeRate.toFixed(1)}% of collected`,'#7B1F2A')}
      ${_pxKpi('Net to you',_fRs(r.net),'after all charges','#111')}
    </div>
    ${sec('Money breakdown — delivered COD',
      row('Gross COD collected',r.collected,'','#14532D')+
      row('Delivery fee',-r.delFee,'−','#7B1F2A')+
      row('Delivery tax',-r.delTax,'−','#7B1F2A')+
      row('Reversal fee (RTO)',-r.revFee,'−','#7B1F2A')+
      row('Reversal tax (RTO)',-r.revTax,'−','#7B1F2A')+
      row('Net earned',r.net,'=','#111',true)
    )}
    ${sec('Settlement with PostEx',
      row('Net earned',r.net,'','#111')+
      row('Released to you (upfront)',r.released,'','#14532D')+
      row('Outstanding from PostEx',r.outstanding,'',r.outstanding>0?'#B47512':'#14532D',true),
      '')}
    ${sec('Return cost',
      row('COD lost to returns (not collected)',r.lost,'','#7B1F2A')+
      row('Reversal charges paid on returns',r.revFee+r.revTax,'','#7B1F2A')+
      `<div style="font-size:13px;color:var(--muted);margin-top:8px">${_fnum(r.returnedN)} parcels returned or on their way back — you neither collect their COD nor recover the reversal handling charge.</div>`)}
    <div style="font-size:12px;color:var(--muted);margin:-4px 2px 8px">Figures are summed from parcel records. Settlement releases follow PostEx's payout cycle, so "Outstanding" reflects timing as well as amounts.</div>`;
}

// ── PostEx › CPR (Cash Payment Receipt reconciliation) ──
// Each settled parcel carries a CPR number (the PostEx receipt it was paid
// under). Group parcels by cprNumber_1 to reconstruct each receipt — which
// shipments it covers and the total upfront payment — so it can be checked
// against PostEx's actual CPR invoice. Populated by postex-payments-background.
function _postexCPRs(){
  const map={};
  let withCpr=0,eligible=0;
  for(const o of postexOrders){
    const kind=psStageInfo(psStage(o)).kind;   // by STAGE: delivered, or a return (back or still coming)
    if(kind==='delivered'||kind==='rto')eligible++;
    const cpr=o.cprNumber_1||o.cprNumber_2;      // the order's CPR (either field)
    if(!cpr)continue;
    withCpr++;
    // Per-order net exactly as the CPR computes it: collected COD (0 on a
    // return) minus PostEx's shipping charge (transactionFee) and GST
    // (transactionTax). Delivered orders net positive; returns net negative.
    const delivered=kind==='delivered';
    const gross=delivered?Number(o.cod||0):0;
    const net=gross-Number(o.transactionFee||0)-Number(o.transactionTax||0);
    const m=map[cpr]||(map[cpr]={cpr,n:0,delivered:0,returned:0,gross:0,net:0,settled:0,date:null});
    m.n++;
    if(delivered)m.delivered++;else if(kind==='rto')m.returned++;
    m.gross+=gross;m.net+=net;
    if(o.settle===true)m.settled++;
    // A receipt shows its OWN date: the upfront date for a group keyed by the
    // upfront number, the reserve date for one keyed by the reserve number.
    // Only when that is missing: the settlement date, then the other receipt's.
    const own=o.cprNumber_1?o.cpr1Date:o.cpr2Date, other=o.cprNumber_1?o.cpr2Date:o.cpr1Date;
    const dt=own||o.settlementDate||other||null;
    if(dt&&(!m.date||String(dt)>String(m.date)))m.date=dt;
  }
  const cprs=Object.values(map).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  return {cprs,withCpr,eligible};
}
function _postexCprDate(v){const s=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?_fulfillFmtDate(s):'—';}
function _renderPostexCPR(){
  const {cprs,withCpr,eligible}=_postexCPRs();
  const pct=eligible?Math.round(100*withCpr/eligible):0;
  const progress=`<div class="card" style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <span style="font-size:13px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">CPR enrichment</span>
        <span style="font-size:13px;color:var(--muted)">${_fnum(withCpr)} of ${_fnum(eligible)} delivered/returned parcels have CPR data</span>
      </div>
      <div style="height:8px;background:var(--soft);border-radius:6px;overflow:hidden"><div style="height:100%;width:${Math.max(2,pct)}%;background:var(--accent-success);border-radius:6px"></div></div>
      <div style="font-size:12px;color:var(--muted);margin-top:6px">CPR data is fetched one parcel at a time from PostEx's Payment Status API and fills in over a few daily runs. Use <b>Fetch CPR now</b> to speed up the backfill.</div>
      <button class="btn-sm" style="margin-top:10px" ${_postexCprFetching?'disabled':''} onclick="window.fulfillFetchCPR()">${_postexCprFetching?'Fetching…':'Fetch CPR now'}</button>
    </div>`;

  if(!cprs.length)
    return `${progress}<div class="empty">No CPR receipts yet.<br><br>Hit <b>Fetch CPR now</b> above (or the daily run will populate them), then <b>Sync now</b> to pull the enriched data.</div>`;

  const totalNet=cprs.reduce((a,c)=>a+c.net,0);
  const totalShip=cprs.reduce((a,c)=>a+c.n,0);
  const th=(t,a)=>`<th style="padding:7px 6px;border-bottom:2px solid var(--border);font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;text-align:${a||'left'}">${t}</th>`;
  const td=(v,a,x)=>`<td style="padding:8px 6px;text-align:${a||'left'};${x||''}">${v}</td>`;
  const rows=cprs.map(c=>{
    return `<tr style="border-bottom:1px solid var(--border);font-size:14.5px">
        ${td(c.cpr,'left','font-weight:700;white-space:nowrap')}
        ${td(_postexCprDate(c.date),'left','color:var(--muted);white-space:nowrap')}
        ${td(_fnum(c.n),'right')}
        ${td(`<span style="color:var(--muted)">${_fnum(c.delivered)}/${_fnum(c.returned)}</span>`,'right')}
        ${td(_fRs(c.net),'right','font-weight:700')}
      </tr>`;
  }).join('');
  return `${progress}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      ${_pxKpi('CPR receipts',_fnum(cprs.length),`${_fnum(totalShip)} shipments`,'#111')}
      ${_pxKpi('Total net payout',_fRs(totalNet),'PostEx → you','#14532D')}
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="card-title" style="font-size:13px">Cash Payment Receipts — newest first</div>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">
        <thead><tr>${th('CPR number')}${th('Paid on')}${th('Shipments','right')}${th('Del / Ret','right')}${th('Net payout','right')}</tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div style="font-size:12px;color:var(--muted);margin-top:6px">Net payout = collected COD − shipping − GST across a receipt's shipments (returns collect 0 but still carry charges). Match against PostEx's CPR "Net Total". Del / Ret = delivered vs returned shipments on the receipt.</div>
    </div>`;
}
// Trigger the CPR/payment enrichment, then refresh once it's had time to run.
window.fulfillFetchCPR=async function(){
  if(_postexCprFetching)return;
  _postexCprFetching=true;
  const el=document.getElementById('postex-subbody');
  if(el&&_postexTab==='cpr')el.innerHTML=_renderPostexCPR();
  else _postexMoreRepaint();   // new look on screen: show "Fetching..."
  showToast('CPR fetch started — a small batch runs in the background (~1 min).');
  try{await fetch('/.netlify/functions/postex-payments-background?limit=300');}catch(e){/* background 202 */}
  setTimeout(async()=>{
    postexOrdersLoaded=false;_postexLoading=null;
    try{localStorage.removeItem(_POSTEX_CACHE_KEY);}catch(e){}
    await loadPostexData();
    _postexCprFetching=false;
    if((typeof currentPage==='undefined'||currentPage==='fulfillment')&&_fulfillSection==='postex')_postexInject();
    showToast('CPR data refreshed ✓ — click again for the next batch.');
  },75000);
};

// Animate the loading bar toward real progress (parcels read so far),
// creeping smoothly so it never looks stuck; stops when the DOM is gone.
function _postexStartProgress(){
  _postexStopProgress();
  _postexProgressPct=6;
  _postexProgressTimer=setInterval(()=>{
    const f=document.getElementById('postex-progress-fill');
    const p=document.getElementById('postex-progress-pct');
    if(!f&&!p){_postexStopProgress();return;}          // loading DOM replaced
    const base=10+80*(_postexLoadDone/(_postexLoadTotal||1)); // real signal
    const ceil=Math.min(base+12,95);
    _postexProgressPct=Math.min(ceil,_postexProgressPct+Math.max(0.6,(ceil-_postexProgressPct)*0.14));
    if(f)f.style.width=_postexProgressPct.toFixed(0)+'%';
    if(p)p.textContent=_postexProgressPct.toFixed(0)+'%';
  },150);
}
function _postexStopProgress(){if(_postexProgressTimer){clearInterval(_postexProgressTimer);_postexProgressTimer=null;}}

// After a PostEx-tab render, top up its body once data is loaded.
async function _postexInject(){
  if(typeof currentPage!=='undefined'&&currentPage!=='fulfillment')return;
  if(!postexOrdersLoaded)_postexStartProgress();       // animate while fetching
  try{ await _postexEnsure(); }
  catch(e){ _postexError=(e&&e.message)?e.message:String(e); postexOrdersLoaded=true; }
  _postexStopProgress();
  if(typeof currentPage!=='undefined'&&currentPage!=='fulfillment')return;
  if(_fulfillSection!=='postex')return;
  const el=document.getElementById('fulfill-body');
  if(!el)return;
  // Never let a render throw leave the tab stuck on the loading placeholder.
  try{ el.innerHTML=_renderPostexTab(); }
  catch(e){ el.innerHTML=`<div class="card" style="border-left:3px solid var(--accent-urgent)"><div style="font-weight:800;color:var(--accent-urgent);margin-bottom:6px">Couldn't render PostEx view</div><div style="font-size:14px;color:var(--muted);margin-bottom:8px">${(e&&e.message)||e}</div><button class="btn-sm" onclick="window.fulfillRetryPostex()">Retry</button></div>`; }
}
// Schedule an inject after the caller has set innerHTML (next tick).
function _postexSchedule(){if(typeof _postexInject==='function')setTimeout(_postexInject,0);}

// Reset + reload PostEx data (used by Retry buttons).
window.fulfillRetryPostex=function(){
  postexOrdersLoaded=false;_postexLoading=null;_postexError=null;_postexIdxCache=null;_postexProgressPct=0;
  const el=document.getElementById('fulfill-body');
  if(el)el.innerHTML=_renderPostexTab();  // shows the loading state
  _postexSchedule();
};

// Manually trigger the background sync, then reload the cache after it finishes.
window.fulfillSyncPostex=async function(){
  if(_postexSyncing)return;
  _postexSyncing=true;
  const el=document.getElementById('fulfill-body');
  if(el&&_fulfillSection==='postex')el.innerHTML=_renderPostexTab();  // show "Syncing…"
  showToast('PostEx sync started — refreshing in ~90s…');
  try{await fetch('/.netlify/functions/postex-sync-background');}catch(e){/* background returns 202/none */}
  setTimeout(async()=>{
    postexOrdersLoaded=false;_postexLoading=null;
    await loadPostexData();
    _postexSyncing=false;
    if((typeof currentPage==='undefined'||currentPage==='fulfillment')&&_fulfillSection==='postex')_postexInject();
    showToast('PostEx data refreshed ✓');
  },90000);
};

// ── Page shell + tab switch ──
function _fulfillBody(){
  if(_fulfillTab==='settings'&&!_fulfillCanLookSettings())_fulfillTab='analytics'; // fails closed
  if(_fulfillKitHand&&_fulfillKitHand.tab!==_fulfillTab)_fulfillKitHand=null;   // a hand-off to today's screen lasts for that tab only
  // New look (kit, flag per user, off for everyone): Analytics, Record Day (view only) and Log.
  if((_fulfillTab==='analytics'||_fulfillTab==='entry'||_fulfillTab==='log')&&_fulfillKitOn(_fulfillTab)){setTimeout(_fulfillKitMount,0);return '<div id="fulfill-kit-host"></div>';}
  if(_fulfillTab==='settings'&&_fulfillKitOn('settings')){setTimeout(_fulfillSetKitMount,0);return '<div id="fulfill-kit-host"></div>';}   // Settings, new look: VIEW ONLY, every change is made on today's form
  return _fulfillOldBody();
}
function _fulfillOldBody(){
  const body=_fulfillTab==='settings'?_renderFulfillSettings()
        :_fulfillTab==='entry'?_renderFulfillEntry()
        :_fulfillTab==='log'?_renderFulfillLog()
        :_renderFulfillAnalytics();
  if(_fulfillKitHand&&_fulfillKitHand.tab===_fulfillTab)return `<div style="margin-bottom:10px"><button class="btn-outline" onclick="window.fulfillKitBack()">‹ Back to the new look</button></div>${body}`;
  return body;
}

// Is the most recent working day (yesterday, skipping Sunday) still unrecorded?
function _fulfillMissedInfo(){
  let day=_fulfillAddDays(_fulfillToday(),-1);
  if(new Date(day+'T00:00:00').getDay()===0)day=_fulfillAddDays(day,-1); // skip Sunday
  return {date:day,missed:!fulfillReports.some(r=>r.date===day)};
}
function _fulfillMissedBanner(){
  if(!fulfillReports.length)return '';
  const mi=_fulfillMissedInfo();
  if(!mi.missed)return '';
  return `<div style="background:var(--accent-warning-soft);border:1px solid var(--accent-warning);border-radius:10px;padding:11px 14px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <span style="font-size:14px;font-weight:600;color:var(--accent-warning)">⚠ ${_fulfillDayName(mi.date,true)}, ${_fulfillFmtDate(mi.date)} isn't recorded yet.</span>
    <button class="btn-sm" onclick="window.fulfillEditDate('${mi.date}')">Record it now</button>
  </div>`;
}

// Primary section switch (Daily Reporting ⇄ PostEx) — a compact segmented pill.
function _fulfillSectionBar(){
  const seg=(id,icon,label)=>`<button onclick="window.switchFulfillSection('${id}')"
      style="display:inline-flex;align-items:center;gap:7px;padding:9px 16px;border:none;border-radius:9px;cursor:pointer;font-family:inherit;font-size:14px;font-weight:700;transition:all .12s;
      background:${_fulfillSection===id?'var(--dark)':'transparent'};color:${_fulfillSection===id?'var(--on-dark)':'var(--muted)'};box-shadow:${_fulfillSection===id?'0 1px 3px rgba(0,0,0,.18)':'none'}">
      <span style="font-size:15px">${icon}</span>${label}</button>`;
  // flex-wrap: three segments (with Accounts) are wider than a 390px phone,
  // and an unwrapped pill pushed the last one off the screen.
  return `<div style="display:inline-flex;flex-wrap:wrap;max-width:100%;gap:3px;background:var(--soft);border-radius:12px;padding:4px;margin-bottom:16px">
      ${seg('reporting','📋','Daily Reporting')}${seg('postex','⚡','PostEx')}${typeof brgCanSee==='function'&&brgCanSee()?seg('bridge','🌉','Bridge'):''}${_fulfillCanAccounts()?seg('accounts','🧾','Accounts'):''}${_fulfillCanPurchases()?seg('purchases','🛍','Purchases'):''}${_fulfillCanReturns()?seg('returns','↩','Returns'):''}${_fulfillCanReceive()?seg('receive','📦','Receive stock'):''}${_fulfillCanFromQc()?seg('fromqc','📥','From QC'):''}
    </div>`;
}

// Every route onto this page — the logo, Profile and back, a dashboard card,
// showFulfillTab — goes through here, and showPage has already lit the
// FIRST button (every section is one page id). So the render is what
// re-lights the one that matches what is actually on screen.
function renderFulfillmentPage(){
  const html=_renderFulfillmentPage();
  try{_fulfillMarkNav();}catch(_){}
  return html;
}
function _renderFulfillmentPage(){
  if(!_canViewFulfillment())
    return '<div class="empty">Courier Performance is restricted to owners and managers.</div>';
  const head=(sub,title)=>`<div class="page-head">
    <div class="page-title">${title||'Courier Performance'}</div>
    <div class="page-sub">${sub}</div>
  </div>`;

  // ── Accounts section (customer purchases — js/warehouse-sales.js) ──
  if(_fulfillSection==='accounts'){
    if(_fulfillCanAccounts()&&typeof whsSectionHTML==='function')
      return `${head('Customer purchases — each one copied from its ERP bill, with the bill attached','Accounts')}
        ${_fulfillSectionBar()}
        <div id="fulfill-body">${whsSectionHTML()}</div>`;
    _fulfillSection='reporting';
  }

  // ── Returns section (courier returns received at the warehouse — js/warehouse-returns.js) ──
  if(_fulfillSection==='returns'){
    if(_fulfillCanReturns()&&typeof wrtSectionHTML==='function')
      return `${head('Returns from the courier — scan each box PostEx sent back to record that it reached the warehouse','Returns')}
        ${_fulfillSectionBar()}
        <div id="fulfill-body">${wrtSectionHTML()}</div>`;
    _fulfillSection='reporting';
  }
  // ── From QC (pieces QC sent are counted in: js/wh-receive.js). The full window, so no page head; Umair changes section in his menu, everybody else needs the bar to leave it ──
  if(_fulfillSection==='fromqc'){
    if(_fulfillCanFromQc())return`${session.role==='fulfillment'?'':`<div style="padding:14px 20px 0">${_fulfillSectionBar()}</div>`}${whiSectionHTML()}`;
    _fulfillSection='reporting';
  }
  // ── Receive stock section (finished stock counted as it arrives: js/receive-stock.js) ──
  if(_fulfillSection==='receive'){
    if(_fulfillCanReceive()&&typeof whrSectionHTML==='function')
      return `${head('Scan every piece. Typing is only for big stacks and missing tags.','Receive stock')}
        ${_fulfillSectionBar()}
        <div id="fulfill-body">${whrSectionHTML()}</div>`;
    _fulfillSection='reporting';
  }
  // ── Purchases section (employee purchases — js/purchases.js) ──
  if(_fulfillSection==='purchases'){
    if(_fulfillCanPurchases()&&typeof pbuySectionHTML==='function')
      return `${head('Employee purchases — what staff buy at the staff price, and the stock to deduct in the ERP','Purchases')}
        ${_fulfillSectionBar()}
        <div id="fulfill-body">${pbuySectionHTML()}</div>`;
    _fulfillSection='reporting';
  }

  // ── Bridge section (js/bridge.js) ──  // bridge hook
  if(_fulfillSection==='bridge'){
    if(typeof brgCanSee==='function'&&brgCanSee()&&typeof brgSectionHTML==='function')
      return `${head('Bridge courier: parcels booked from Order Lookup, with their status')}
        ${_fulfillSectionBar()}
        <div id="fulfill-body">${brgSectionHTML()}</div>`;
    _fulfillSection='reporting';
  }

  // ── PostEx section (API-driven) ──
  if(_fulfillSection==='postex'){
    _postexSchedule();  // load + fill once innerHTML is set
    return `${head('PostEx courier intelligence — live parcel data')}
      ${_fulfillSectionBar()}
      <div id="fulfill-body">${_renderPostexTab()}</div>`;
  }

  // ── Daily Reporting section (manual) ──
  if(_fulfillTab==='settings'&&!_fulfillCanLookSettings())_fulfillTab='analytics'; // a stale tab never exposes the editor
  const tab=(id,label)=>`<button class="tab-btn${_fulfillTab===id?' active':''}" onclick="window.switchFulfillTab('${id}')">${label}</button>`;
  return `${head('Daily reporting — dispatch &amp; returns recorded per day, analysed over time')}
    ${_fulfillSectionBar()}
    ${_fulfillMissedBanner()}
    <div class="tab-bar">
      ${tab('analytics','Analytics')}${tab('entry','Record Day')}${tab('log','Log')}${_fulfillCanLookSettings()?tab('settings','Settings'):''}
    </div>
    <div id="fulfill-body">${_fulfillBody()}</div>`;
}

// Switch the primary section and re-render the whole page.
window.switchFulfillSection=function(sec){
  _fulfillSection=(sec==='postex'?'postex':sec==='bridge'&&typeof brgCanSee==='function'&&brgCanSee()?'bridge':sec==='accounts'&&_fulfillCanAccounts()?'accounts':sec==='purchases'&&_fulfillCanPurchases()?'purchases':sec==='returns'&&_fulfillCanReturns()?'returns':sec==='receive'&&_fulfillCanReceive()?'receive':sec==='fromqc'&&_fulfillCanFromQc()?'fromqc':'reporting');
  const m=document.getElementById('main-content');
  if(m)m.innerHTML=renderFulfillmentPage();
  _fulfillMarkNav();
};

// Owner/manager dashboard widget — injected at the top of #main-content on the
// main dashboard (all logic here so shared.js only needs a one-line hook).
async function _fulfillDashboardInject(){
  if(!session||!(session.role==='owner'||session.role==='manager'))return;
  if(typeof currentPage!=='undefined'&&currentPage!=='dashboard')return;
  if(!fulfillReportsLoaded){try{await loadFulfillmentData();}catch(e){return;}}
  if(typeof currentPage!=='undefined'&&currentPage!=='dashboard')return;
  const m=document.getElementById('main-content');
  if(!m||document.getElementById('fulfill-dash-card'))return;
  const latest=[...fulfillReports].sort((a,b)=>(b.date||'').localeCompare(a.date||''))[0];
  const mi=_fulfillMissedInfo();
  let lat='No days recorded yet';
  if(latest){
    const ds=(latest.dispatchedTotal&&latest.dispatchedTotal.shipments)||0;
    const rate=(latest.returnsRecorded!==false&&ds)?Math.round(100*((latest.returnsTotal&&latest.returnsTotal.shipments)||0)/ds):null;
    lat=`${_fulfillFmtDate(latest.date)} · ${_fnum(ds)} dispatched${rate!=null?' · '+rate+'% return':''}`;
  }
  const accent=mi.missed?'var(--accent-warning)':'var(--accent-success)';
  const right=mi.missed
    ? `<span style="font-size:14px;font-weight:600;color:var(--accent-warning);white-space:nowrap">⚠ ${_fulfillFmtDate(mi.date)} not recorded ›</span>`
    : `<span style="font-size:14px;color:var(--muted);white-space:nowrap">View analytics ›</span>`;
  const div=document.createElement('div');
  div.id='fulfill-dash-card';
  div.innerHTML=`<div onclick="window.showPage('fulfillment')" style="cursor:pointer;background:var(--surface);border:1px solid var(--border);border-left:4px solid ${accent};border-radius:12px;padding:12px 16px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
    <div><div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)">Courier Performance</div>
    <div style="font-size:16px;font-weight:700;margin-top:2px">${lat}</div></div>${right}</div>`;
  m.insertBefore(div,m.firstChild);
}

window.switchFulfillTab=function(tab){
  if(tab==='settings'&&!_fulfillCanLookSettings())tab='analytics';
  _fulfillTab=tab;
  if(_fulfillKitHand&&_fulfillKitHand.tab!==tab)_fulfillKitHand=null;
  const body=document.getElementById('fulfill-body');
  document.querySelectorAll('#main-content .tab-bar .tab-btn').forEach(b=>b.classList.remove('active'));
  const btn=document.querySelector(`#main-content .tab-bar .tab-btn[onclick*="'${tab}'"]`);
  if(btn)btn.classList.add('active');
  if(!body)return;
  body.innerHTML=_fulfillBody();
  if(tab==='entry')window._fulfillRecalc();
  _fulfillMarkNav();
};

// ══════════════════════════════════════════════════════════════════════
//  ENTRY — record / edit a single day
// ══════════════════════════════════════════════════════════════════════
function _renderFulfillEntry(){
  if(!_canEditFulfillment())
    return '<div class="empty">Recording is restricted to owners and managers.</div>';
  const date=_fulfillEntryDate||_fulfillToday();
  _fulfillEntryDate=date;
  const existing=fulfillReports.find(r=>r.date===date);
  // Editing a saved day starts from its own saved rows (imported days can carry
  // a different layout, and this keeps their values aligned by index) but tops
  // up any brand/courier the current template has and the saved day doesn't —
  // e.g. a courier added after that day was recorded — as blank trailing rows,
  // so the entry form always offers every current courier going forward.
  const cw=_fulfillCfgWarn();
  // The template is the ACTIVE rows of Settings (built-in rows until someone saves any); a saved day keeps its own rows first.
  const cfg=_fulfillCfg();
  _fulfillEntryRev=existing?null:cfg.rev;
  _fulfillEntryBase={date,at:_fulfillStamp(existing)};_fulfillClash=null;
  _fulfillActiveRows={
    d:fulfillMergeRows(existing&&existing.dispatched,fulfillTemplate(cfg,'d'),cfg.aliases),
    r:fulfillMergeRows(existing&&existing.returns,fulfillTemplate(cfg,'r'),cfg.aliases)
  };

  // Clear a lone "0" on focus and select the contents so the first keystroke
  // overwrites — no more deleting the placeholder zero before typing.
  const _focusJS="this.value==='0'&&(this.value='');this.select()";
  const rowInputs=(rows,section,saved)=>rows.map((r,i)=>{
    const s=(saved&&saved[i])||{};
    return `<tr>
      <td style="padding:9px 6px;font-size:14px;font-weight:600;line-height:1.25;word-break:break-word">${_fulfillEsc(r.brand)}</td>
      <td style="padding:9px 4px;font-size:13px;color:var(--muted);word-break:break-word">${_fulfillEsc(r.courier)}</td>
      <td style="padding:5px 4px"><input type="number" min="0" inputmode="numeric" id="fd-${section}-${i}-ship"
        value="${s.shipments!=null?s.shipments:''}" placeholder="0" oninput="window._fulfillRecalc()" onfocus="${_focusJS}"
        style="width:100%;min-width:0;padding:10px 8px;border:1px solid var(--border);border-radius:7px;font-size:16px;text-align:right;background:var(--surface-2);font-family:inherit;outline:none"></td>
      <td style="padding:5px 4px"><input type="number" min="0" inputmode="numeric" id="fd-${section}-${i}-amt"
        value="${s.amount!=null?s.amount:''}" placeholder="0" oninput="window._fulfillRecalc()" onfocus="${_focusJS}"
        style="width:100%;min-width:0;padding:10px 8px;border:1px solid var(--border);border-radius:7px;font-size:16px;text-align:right;background:var(--surface-2);font-family:inherit;outline:none"></td>
    </tr>`;
  }).join('');

  const tbl=(title,rows,section,saved,accent)=>`<div class="card" style="margin-bottom:12px">
    <div class="card-title" style="border-bottom:none;margin-bottom:6px;color:${accent};font-size:14px">${title}</div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;table-layout:fixed">
      <thead><tr style="text-align:left">
        <th style="width:32%;padding:6px 6px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Brand</th>
        <th style="width:19%;padding:6px 6px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Courier</th>
        <th style="width:24%;padding:6px 4px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;text-align:right">Ships</th>
        <th style="width:25%;padding:6px 4px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;text-align:right">Amount</th>
      </tr></thead>
      <tbody>${rowInputs(rows,section,saved)}</tbody>
      <tfoot><tr style="border-top:2px solid var(--border)">
        <td colspan="2" style="padding:9px;font-size:15px;font-weight:700">GRAND TOTAL</td>
        <td id="fd-${section}-tot-ship" style="padding:9px;font-size:17px;font-weight:700;text-align:right">0</td>
        <td id="fd-${section}-tot-amt" style="padding:9px;font-size:17px;font-weight:700;text-align:right">Rs 0</td>
      </tr></tfoot>
    </table></div>
  </div>`;

  return `${cw}<div class="card" style="margin-bottom:12px;display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
      <div class="field" style="flex:1;min-width:180px">
        <label>Report date</label>
        <input type="date" id="fd-date" value="${date}" max="${_fulfillToday()}" onchange="window.loadFulfillDate()">
      </div>
      <div style="font-size:15px;font-weight:600;color:${existing?'var(--accent-warning)':'var(--text)'};padding-bottom:10px">
        ${existing?'✎ Editing ':''}${_fulfillDayName(date,true)}, ${_fulfillFmtDate(date)}
      </div>
    </div>
    ${tbl('DISPATCHED',_fulfillActiveRows.d,'d',existing&&existing.dispatched,'var(--accent-success)')}
    ${tbl('RETURNS',_fulfillActiveRows.r,'r',existing&&existing.returns,'var(--accent-urgent)')}
    <label style="display:flex;align-items:center;gap:9px;font-size:14px;color:var(--muted);margin:-4px 2px 12px;cursor:pointer">
      <input type="checkbox" id="fd-ret-na" ${existing&&existing.returnsRecorded===false?'checked':''} onchange="window._fulfillToggleRetNA()" style="width:16px;height:16px;cursor:pointer">
      Returns not recorded for this day — exclude from return-rate averages (don't count as 0%)
    </label>
    <div id="fd-clash"></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn-primary" id="fd-save-btn" style="flex:1;min-width:160px" onclick="window.saveFulfillReport()">${existing?'Update record':'Save record'}</button>
      <button class="btn-outline" style="flex:1;min-width:160px;font-size:15px;font-weight:600" onclick="window.saveFulfillReport(true)">${existing?'Update':'Save'} &amp; download PDF</button>
    </div>`;
}

window.loadFulfillDate=function(){
  const el=document.getElementById('fd-date');
  if(!el||!el.value)return;
  _fulfillEntryDate=el.value;
  const body=document.getElementById('fulfill-body');
  if(body){body.innerHTML=_renderFulfillEntry();window._fulfillRecalc();}
};

function _fulfillReadSection(section,rows){
  const out=[];
  let tShip=0,tAmt=0;
  for(let i=0;i<rows.length;i++){
    const ship=parseInt((document.getElementById(`fd-${section}-${i}-ship`)||{}).value)||0;
    const amt=parseFloat((document.getElementById(`fd-${section}-${i}-amt`)||{}).value)||0;
    out.push({brand:rows[i].brand,courier:rows[i].courier,shipments:ship,amount:amt});
    tShip+=ship;tAmt+=amt;
  }
  return {rows:out,totShip:tShip,totAmt:tAmt};
}

// Toggle the "returns not recorded" state — grey out + clear the returns inputs.
window._fulfillToggleRetNA=function(){
  const na=!!(document.getElementById('fd-ret-na')||{}).checked;
  _fulfillActiveRows.r.forEach((_,i)=>['ship','amt'].forEach(k=>{
    const el=document.getElementById('fd-r-'+i+'-'+k);
    if(el){el.disabled=na;el.style.opacity=na?0.4:1;if(na)el.value='';}
  }));
  window._fulfillRecalc();
};
window._fulfillRecalc=function(){
  const d=_fulfillReadSection('d',_fulfillActiveRows.d);
  const r=_fulfillReadSection('r',_fulfillActiveRows.r);
  const set=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;};
  set('fd-d-tot-ship',_fnum(d.totShip));set('fd-d-tot-amt',_fRs(d.totAmt));
  set('fd-r-tot-ship',_fnum(r.totShip));set('fd-r-tot-amt',_fRs(r.totAmt));
};

// The first thing wrong with the typed day ('' = fine): a day that has not come yet, a minus, a part parcel, or text that is not a number.
function _fulfillEntryProblem(date){
  if(date>_fulfillToday())return 'That day has not come yet. Pick today or an earlier day.';
  for(const [sec,rows,part] of [['d',_fulfillActiveRows.d,'Dispatched'],['r',_fulfillActiveRows.r,'Returns']])for(let i=0;i<rows.length;i++)for(const [k,what] of [['ship','parcels'],['amt','amount']]){
    const el=document.getElementById(`fd-${sec}-${i}-${k}`);if(!el)continue;
    const v=String(el.value==null?'':el.value).trim(),n=Number(v),at=`${part}, ${rows[i].brand} · ${rows[i].courier}: the ${what}`;
    if((el.validity&&el.validity.badInput)||(v&&!isFinite(n)))return at+' is not a number.';
    if(n<0)return at+' cannot be a minus number.';
    if(k==='ship'&&n!==Math.floor(n))return at+' must be a whole number.';
  }
  return '';
}
// When a saved day was last written (null = there is no saved day). Old days without the field count as 0.
function _fulfillStamp(rec){return rec?(Number(rec.updatedAt)||0):null;}
// What each side has for the day, one line per brand + courier that is not empty on both sides.
function _fulfillClashRows(live,d,r){
  const out=[];
  [['Dispatched',(live&&live.dispatched)||[],d.rows],['Returns',(live&&live.returns)||[],r.rows]].forEach(([part,theirs,mine])=>{
    const m=new Map();
    const put=(x,side)=>{const k=fulfillKey(x.brand)+'|'+fulfillKey(x.courier);const e=m.get(k)||{part,name:`${x.brand} · ${x.courier}`,t:[0,0],m:[0,0]};e[side][0]+=Number(x.shipments)||0;e[side][1]+=Number(x.amount)||0;m.set(k,e);};
    theirs.forEach(x=>put(x,'t'));mine.forEach(x=>put(x,'m'));
    m.forEach(e=>{if(e.t[0]||e.t[1]||e.m[0]||e.m[1])out.push(e);});
  });
  return out;
}
function _fulfillClashHtml(c,rows){
  const live=c.live,who=_fulfillEsc(live.updatedBy||live.enteredBy||'Someone else');
  const at=live.updatedAt?new Date(Number(live.updatedAt)+5*3600000).toISOString().slice(11,16):'';
  const td='padding:6px;border-bottom:1px solid var(--border)';
  const val=v=>`${_fnum(v[0])} · ${_fRs(v[1])}`;
  return `<div class="card" role="alert" style="margin-bottom:12px;border:2px solid var(--accent-warning)">
    <div style="font-size:16px;font-weight:700;margin-bottom:4px">${who} has already saved this day${at?' at '+at:''}</div>
    <div style="font-size:14px;color:var(--muted);margin-bottom:10px">It was saved after you opened this form. Your numbers are not saved yet. Look at both and choose.</div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px">
      <thead><tr style="text-align:left;color:var(--muted)"><th style="${td}"></th><th style="${td}">Saved by ${who}</th><th style="${td}">Yours</th></tr></thead>
      <tbody>${rows.map(e=>`<tr><td style="${td}">${e.part}: ${_fulfillEsc(e.name)}</td><td style="${td}">${val(e.t)}</td><td style="${td};${e.t[0]!==e.m[0]||e.t[1]!==e.m[1]?'font-weight:700':''}">${val(e.m)}</td></tr>`).join('')}</tbody>
    </table></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">
      <button class="btn-primary" style="flex:1;min-width:160px;margin-top:0" onclick="window.fulfillClashPick('theirs')">Keep theirs and open it</button>
      <button class="btn-outline" style="flex:1;min-width:160px;font-size:15px;font-weight:600" onclick="window.fulfillClashPick('mine')">Save mine instead</button>
    </div>
  </div>`;
}
window.fulfillClashPick=function(which){
  const c=_fulfillClash;if(!c)return;
  if(which==='mine')return window.saveFulfillReport(c.pdf,_fulfillStamp(c.live));
  _fulfillPutReport(c.date,c.live);
  const body=document.getElementById('fulfill-body');
  if(body){body.innerHTML=_renderFulfillEntry();window._fulfillRecalc();}
};
// Put one saved day into the page's list (newest first).
function _fulfillPutReport(date,data){
  const rec={id:date,...data};
  const idx=fulfillReports.findIndex(x=>x.date===date);
  if(idx>-1)fulfillReports[idx]=rec;else fulfillReports.push(rec);
  fulfillReports.sort((a,b)=>b.date.localeCompare(a.date));
}

// overAt: the save time of the other person's day that this person has seen and chosen to replace.
window.saveFulfillReport=async function(alsoPdf,overAt){
  if(!_canEditFulfillment())return showToast('Not allowed.',true);
  const date=(document.getElementById('fd-date')||{}).value;
  if(!date)return showToast('Pick a date first.',true);
  const bad=_fulfillEntryProblem(date);if(bad)return showToast(bad+' Nothing was saved.',true);
  const d=_fulfillReadSection('d',_fulfillActiveRows.d);
  const r=_fulfillReadSection('r',_fulfillActiveRows.r);
  if(d.totShip===0&&d.totAmt===0&&r.totShip===0&&r.totAmt===0)
    return showToast('Enter at least one shipment or amount.',true);

  const retNA=!!(document.getElementById('fd-ret-na')||{}).checked;
  const existing=fulfillReports.find(x=>x.date===date);
  if(!existing&&_fulfillEntryRev!=null){
    // A new day is written with the rows the form showed; if Settings changed since (here or on another device), reopen it.
    await _fulfillLoadSettings();
    if(_fulfillCfg().rev!==_fulfillEntryRev)return showToast('Rows changed, reopen Record Day.',true);
  }
  if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false)return showToast('You are offline. Saving a day needs a connection, so nothing was saved. Your numbers are kept here.',true);
  const btn=document.getElementById('fd-save-btn');
  if(btn){btn.disabled=true;btn.textContent='Saving…';}
  const payload={
    date,
    dispatched:d.rows, returns:r.rows,
    dispatchedTotal:{shipments:d.totShip,amount:d.totAmt},
    returnsTotal:{shipments:r.totShip,amount:r.totAmt},
    returnsRecorded:!retNA,
    updatedAt:Date.now(),
    updatedBy:session.name, updatedByU:session.u,
  };
  // The form was drawn from the page's copy. Compare with what is on file at this moment: another person may have saved the day since.
  const seen=overAt!==undefined?overAt:(_fulfillEntryBase&&_fulfillEntryBase.date===date?_fulfillEntryBase.at:_fulfillStamp(existing));
  try{
    let other=null;
    await runTransaction(db,async tx=>{
      other=null;
      const ref=doc(db,'fulfillment_reports',date);
      const snap=await tx.get(ref),live=snap.exists()?snap.data():null;
      if(live&&_fulfillStamp(live)!==seen){other=live;return;}
      const first=live||{};
      payload.enteredBy=first.enteredBy||session.name;payload.enteredByU=first.enteredByU||session.u;payload.enteredAt=first.enteredAt||payload.updatedAt;
      tx.set(ref,payload);
    });
    if(other){
      _fulfillClash={date,live:other,pdf:alsoPdf===true};
      const box=document.getElementById('fd-clash');
      if(box){box.innerHTML=_fulfillClashHtml(_fulfillClash,_fulfillClashRows(other,d,r));if(typeof box.scrollIntoView==='function')box.scrollIntoView({behavior:'smooth',block:'center'});}
      showToast(`${other.updatedBy||other.enteredBy||'Someone else'} has already saved this day. Yours is not saved yet: choose below.`,true);
      if(btn){btn.disabled=false;btn.textContent=existing?'Update record':'Save record';}
      return;
    }
    _fulfillClash=null;
    _fulfillPutReport(date,payload);
    logActivity('Fulfilment report',`${existing?'Updated':'Recorded'} ${date} — ${_fnum(d.totShip)} dispatched / ${_fnum(r.totShip)} returned`);
    showToast(`Saved ${_fulfillFmtDate(date)} ✓`);
    if(alsoPdf===true)window.fulfillPdf(date);
    _fulfillTab='log';
    const m=document.getElementById('main-content');
    if(m)m.innerHTML=renderFulfillmentPage();
  }catch(e){
    console.warn('[fulfillment] save failed',e);
    showToast('Save failed: '+(e.message||'permission denied'),true);
    if(btn){btn.disabled=false;btn.textContent=existing?'Update record':'Save record';}
  }
};

// ══════════════════════════════════════════════════════════════════════
//  ANALYTICS
// ══════════════════════════════════════════════════════════════════════
window.setFulfillRange=function(key){
  _fulfillRangeKey=key;
  if(key!=='custom'){const p=_fulfillPreset(key);if(p){_fulfillFrom=p.from;_fulfillTo=p.to;}}
  const body=document.getElementById('fulfill-body');
  if(body)body.innerHTML=_renderFulfillAnalytics();
};
window.applyFulfillCustom=function(){
  let f=(document.getElementById('fr-from')||{}).value;
  let t=(document.getElementById('fr-to')||{}).value;
  if(!f||!t)return showToast('Pick both a From and To date.',true);
  if(f>t){const tmp=f;f=t;t=tmp;}
  _fulfillRangeKey='custom';_fulfillFrom=f;_fulfillTo=t;
  const body=document.getElementById('fulfill-body');
  if(body)body.innerHTML=_renderFulfillAnalytics();
};
window.setFulfillTrend=function(mode){
  _fulfillTrend=(['weekly','monthly'].includes(mode)?mode:'daily');
  const body=document.getElementById('fulfill-body');
  if(body)body.innerHTML=_renderFulfillAnalytics();
};
window.setFulfillMetric=function(m){
  _fulfillMetric=(m==='value'?'value':'shipments');
  const body=document.getElementById('fulfill-body');
  if(body)body.innerHTML=_renderFulfillAnalytics();
};
window.setFulfillCal=function(m){
  _fulfillCalMetric=(m==='rate'?'rate':'volume');
  const body=document.getElementById('fulfill-body');
  if(body)body.innerHTML=_renderFulfillAnalytics();
};

function _renderFulfillAnalytics(){
  if(!fulfillReports.length)
    return `<div class="empty">No daily reports yet.<br><br>
      <button class="btn-outline" onclick="window.switchFulfillTab('entry')">Record the first day</button></div>`;

  const rng=_fulfillRange();const from=rng.from,to=rng.to;
  const reps=fulfillReports.filter(r=>(from==null||r.date>=from)&&(to==null||r.date<=to));
  if(!reps.length)
    return `${_fulfillRangeBar(from,to)}<div class="empty">No reports in this date range.</div>`;

  const repsAsc=[...reps].sort((a,b)=>a.date.localeCompare(b.date));
  const cur=_sumFulfill(reps);
  const days=reps.length;
  const avgPerDay=days?Math.round(cur.dShip/days):0;
  const best=repsAsc.reduce((m,r)=>{const v=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;return v>m.val?{val:v,date:r.date}:m;},{val:0,date:null});
  // Return rate over RECORDED days only — days whose returns were never entered
  // (returnsRecorded===false) are excluded so the rate isn't optimistically diluted.
  const _recRate=list=>{const rec=list.filter(r=>r.returnsRecorded!==false);const d=rec.reduce((s,r)=>s+((r.dispatchedTotal&&r.dispatchedTotal.shipments)||0),0);const rr=rec.reduce((s,r)=>s+((r.returnsTotal&&r.returnsTotal.shipments)||0),0);return d?100*rr/d:0;};
  const retRate=_recRate(reps);
  const naDays=reps.filter(r=>r.returnsRecorded===false).length;

  // ── Compare: the immediately-preceding window of equal length ──
  let prev=null,prevRate=null,prevFrom=null,prevTo=null;
  if(from&&to){
    const len=_fulfillDaysBetween(from,to);
    prevTo=_fulfillAddDays(from,-1);
    prevFrom=_fulfillAddDays(prevTo,-(len-1));
    const prevReps=fulfillReports.filter(r=>r.date>=prevFrom&&r.date<=prevTo);
    if(prevReps.length){prev=_sumFulfill(prevReps);prevRate=_recRate(prevReps);}
  }

  const kpi=(label,val,sub,color)=>`<div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:16px 14px;text-align:center">
    <div style="font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px">${label}</div>
    <div style="font-size:27px;font-weight:800;color:${color||'var(--text)'}">${val}</div>
    ${sub?`<div style="font-size:13px;color:var(--muted);margin-top:3px">${sub}</div>`:''}
  </div>`;
  const sec=(title,body,extra)=>`<div class="card" style="margin-bottom:14px"><div class="card-title" style="font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:8px">${title}${extra||''}</div>${body}</div>`;
  const th=(t,align)=>`<th style="padding:8px 6px;border-bottom:2px solid var(--border);font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;text-align:${align||'left'}">${t}</th>`;
  const td=(v,align,extra)=>`<td style="padding:9px 6px;text-align:${align||'left'};${extra||''}">${v}</td>`;
  const rrColor=rr=>rr>=15?'var(--accent-urgent)':rr>=8?'var(--accent-warning)':'var(--accent-success)';

  // ── Trend chart + breakdown (daily / weekly / monthly) ──
  const mode=_fulfillTrend;
  const isValue=_fulfillMetric==='value';
  // Normalise the chosen mode into a common bucket shape.
  let buckets,firstCol,firstColHdr,daily=false;
  if(mode==='weekly'){
    buckets=_fulfillWeekly(repsAsc).map(w=>({...w,label:'Wk of '+_fulfillFmtDateShort(w.week),chart:_fulfillFmtDateShort(w.week)}));
    firstColHdr=th('Week of');firstCol=b=>td(b.label,'left','font-weight:600;white-space:nowrap');
  }else if(mode==='monthly'){
    buckets=_fulfillMonthly(repsAsc).map(m=>({...m,label:_fulfillMonthLabel(m.month),chart:_fulfillMonthLabel(m.month)}));
    firstColHdr=th('Month');firstCol=b=>td(b.label,'left','font-weight:600;white-space:nowrap');
  }else{
    daily=true;
    buckets=repsAsc.slice(-31).map(r=>{const dS=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;const recd=r.returnsRecorded!==false;return {
      date:r.date,label:_fulfillFmtDate(r.date),chart:_fulfillFmtDateShort(r.date),days:1,rec:recd,recDisp:recd?dS:0,
      dShip:dS,dAmt:(r.dispatchedTotal&&r.dispatchedTotal.amount)||0,
      rShip:(r.returnsTotal&&r.returnsTotal.shipments)||0,rAmt:(r.returnsTotal&&r.returnsTotal.amount)||0
    };});
    firstColHdr=th('Date')+th('Day');firstCol=b=>td(_fulfillFmtDate(b.date),'left','font-weight:600;white-space:nowrap')+td(_fulfillDayName(b.date),'left','color:var(--muted)');
  }
  // Return rate per bucket, honouring not-recorded days (recDisp), → null when unknown.
  const bucketRate=b=>{const rd=b.recDisp!=null?b.recDisp:(b.rec===false?0:b.dShip);return rd?Math.round(100*b.rShip/rd):(b.rec===false||(b.recDisp===0)?null:0);};
  const unit=buckets.length+' '+(mode==='weekly'?'week':mode==='monthly'?'month':'day')+(buckets.length===1?'':'s');
  const trendLabel=(daily?'last ':'')+unit;

  // Chart points — metric toggle plots shipment counts or Rs value (value =
  // net-revenue trend: gap between the two lines is the net). `rate` is the
  // shipment-based return rate for its own (separate-axis) chart.
  const points=buckets.map(b=>({label:b.chart,d:isValue?b.dAmt:b.dShip,r:isValue?b.rAmt:b.rShip,rate:bucketRate(b)}));

  const breakdownHead=`${firstColHdr}${th('Days','right')}${th('Dispatched','right')}${th('Value','right')}${th('Returns','right')}${th('Net','right')}${th('Ret %','right')}${th('vs prev','right')}`;
  const cmpKey=isValue?'dAmt':'dShip';
  const breakdownRows=buckets.map((b,i)=>({b,prev:i>0?buckets[i-1][cmpKey]:null})).reverse().map(({b,prev})=>{
    const rr=bucketRate(b);
    const net=b.dAmt-b.rAmt;
    const rrCell=rr==null?'<span style="color:var(--muted)">—</span>':`<span style="font-weight:600;color:${rrColor(rr)}">${rr}%</span>`;
    return `<tr style="border-bottom:1px solid var(--border);font-size:15px">
      ${firstCol(b)}
      ${td(b.days,'right','color:var(--muted)')}
      ${td(_fnum(b.dShip),'right','font-weight:600')}
      ${td(_fRs(b.dAmt),'right','color:var(--muted)')}
      ${td(rr==null?'<span style="color:var(--muted)">n/a</span>':_fnum(b.rShip),'right')}
      ${td(_fRs(net),'right','font-weight:600')}
      ${td(rrCell,'right')}
      ${td(_deltaChip(b[cmpKey],prev,false)||'<span style="color:var(--muted)">—</span>','right')}
    </tr>`;
  }).join('');

  const tBtn=(m,l)=>`<button class="filter-chip${mode===m?' active':''}" style="padding:4px 11px" onclick="window.setFulfillTrend('${m}')">${l}</button>`;
  const mBtn=(m,l)=>`<button class="filter-chip${_fulfillMetric===m?' active':''}" style="padding:4px 11px" onclick="window.setFulfillMetric('${m}')">${l}</button>`;
  const trendToggle=`<span style="display:inline-flex;gap:10px;flex-wrap:wrap">
    <span style="display:inline-flex;gap:4px">${tBtn('daily','Daily')}${tBtn('weekly','Weekly')}${tBtn('monthly','Monthly')}</span>
    <span style="display:inline-flex;gap:4px">${mBtn('shipments','Shipments')}${mBtn('value','Value')}</span>
  </span>`;

  const rankRows=map=>Object.entries(map).sort((a,b)=>b[1].dShip-a[1].dShip).map(([name,v])=>{
    const rr=v.dShip?Math.round(100*v.rShip/v.dShip):0;
    return `<tr style="border-bottom:1px solid var(--border);font-size:15px">
      ${td(_fulfillEsc(name),'left','font-weight:600')}${td(_fnum(v.dShip),'right')}${td(_fRs(v.dAmt),'right','color:var(--muted)')}${td(_fnum(v.rShip),'right')}${td(_fulfillRateBar(rr,rrColor),'right')}
    </tr>`;
  }).join('');
  const brandRows=rankRows(cur.brand);
  const courierRows=rankRows(cur.courier);
  const weekday=_fulfillWeekdayPattern(reps);
  const calendar=_fulfillCalendarHeatmap(reps,_fulfillCalMetric);
  const calToggle=`<span style="display:inline-flex;gap:4px">
    <button class="filter-chip${_fulfillCalMetric==='volume'?' active':''}" style="padding:4px 11px" onclick="window.setFulfillCal('volume')">Volume</button>
    <button class="filter-chip${_fulfillCalMetric==='rate'?' active':''}" style="padding:4px 11px" onclick="window.setFulfillCal('rate')">Return rate</button>
  </span>`;
  const ct=_fulfillCourierTrend(reps);
  const courierTrend=ct.weeks>=2&&ct.series.length
    ? _fulfillLineChart(ct.points,ct.series,{ySuffix:'%',minMax:10,height:220})
    : '<div class="empty" style="padding:1.6rem">Need at least 2 weeks of data for a courier trend.</div>';

  const rateSub=naDays
    ? `${naDays} day${naDays===1?'':'s'} not recorded`
    : (prevRate!=null
      ? `${(retRate-prevRate>=0?'+':'')}${(retRate-prevRate).toFixed(1)}pp vs prev`
      : 'returns ÷ dispatched');
  const cmpNote=prev
    ? `<span style="font-size:13px;color:var(--muted);font-weight:500">▲▼ vs ${_fulfillFmtDate(prevFrom)} → ${_fulfillFmtDate(prevTo)}</span>`
    : '';
  const netVal=cur.dAmt-cur.rAmt;
  const modeCap=mode.charAt(0).toUpperCase()+mode.slice(1);

  return `${_fulfillRangeBar(from,to)}
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:14px">
    ${kpi('Dispatched',_fnum(cur.dShip),_fRs(cur.dAmt)+' value'+(prev?_deltaChip(cur.dShip,prev.dShip,false):''),'var(--accent-success)')}
    ${kpi('Returns',_fnum(cur.rShip),_fRs(cur.rAmt)+' value'+(prev?_deltaChip(cur.rShip,prev.rShip,true):''),'var(--accent-urgent)')}
    ${kpi('Net value',_fRs(netVal),(prev?_deltaChip(netVal,prev.dAmt-prev.rAmt,false)+' ':'')+'after returns','var(--text)')}
    ${kpi('Return rate',retRate.toFixed(1)+'%',rateSub,rrColor(retRate))}
    ${kpi('Avg / day',_fnum(avgPerDay),days+' day'+(days===1?'':'s')+' recorded')}
    ${kpi('Best day',_fnum(best.val),best.date?_fulfillFmtDate(best.date):'—')}
  </div>

  ${sec(modeCap+' volume — '+trendLabel+(isValue?' · value (Rs)':' · shipments'),
    _fulfillVolumeBars(points,{value:isValue}),trendToggle)}

  ${sec('Return rate over time (%)',_fulfillLineChart(points,[{key:'rate',color:'#B47512',label:'Return rate',area:true}],{ySuffix:'%',minMax:10,height:200}))}

  <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px">
    ${sec('Avg dispatched by weekday',_fulfillBarChart(weekday))}
    ${sec('Net revenue build-up',_fulfillWaterfall(cur.dAmt,cur.rAmt))}
  </div>

  ${sec('Dispatch calendar — '+(_fulfillCalMetric==='rate'?'return rate':'daily volume'),calendar,calToggle)}

  ${sec(modeCap+' breakdown',`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;min-width:580px">
    <thead><tr>${breakdownHead}</tr></thead><tbody>${breakdownRows}</tbody></table></div>`,cmpNote)}

  <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px">
    ${sec('By brand · return rate',`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;min-width:320px">
      <thead><tr>${th('Brand')}${th('Disp','right')}${th('Value','right')}${th('Ret','right')}${th('Ret %','right')}</tr></thead>
      <tbody>${brandRows}</tbody></table></div>`)}
    ${sec('By courier · return rate',`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;min-width:320px">
      <thead><tr>${th('Courier')}${th('Disp','right')}${th('Value','right')}${th('Ret','right')}${th('Ret %','right')}</tr></thead>
      <tbody>${courierRows}</tbody></table></div>`)}
  </div>

  ${sec('Courier return-rate trend (weekly)',courierTrend)}`;
}

// Date-range control: preset chips + a From/To calendar for a custom range,
// an Excel export button, and a label showing the active range and the
// comparison window (the equal-length period immediately before it).
function _fulfillRangeBar(from,to){
  const presets=[['today','Today'],['yesterday','Yesterday'],['7d','Last 7 Days'],['30d','Last 30 Days'],['90d','Last 90 Days'],['thismonth','This Month'],['lastmonth','Last Month'],['all','All']];
  const chips=presets.map(([k,l])=>`<button class="filter-chip${_fulfillRangeKey===k?' active':''}" onclick="window.setFulfillRange('${k}')">${l}</button>`).join('');
  const today=_fulfillToday();
  let label,cmp='';
  if(from&&to){
    label=`${_fulfillFmtDate(from)} → ${_fulfillFmtDate(to)} · ${_fulfillDaysBetween(from,to)} days`;
    const len=_fulfillDaysBetween(from,to);
    const pTo=_fulfillAddDays(from,-1),pFrom=_fulfillAddDays(pTo,-(len-1));
    cmp=`<span style="color:var(--muted)"> · vs ${_fulfillFmtDate(pFrom)} → ${_fulfillFmtDate(pTo)}</span>`;
  }else{
    label='All time';
  }
  return `<div style="margin-bottom:14px">
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${chips}</div>
    <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
      <div class="field" style="width:150px"><label>From</label><input type="date" id="fr-from" value="${from||''}" max="${today}"></div>
      <div class="field" style="width:150px"><label>To</label><input type="date" id="fr-to" value="${to||''}" max="${today}"></div>
      <button class="btn-outline" onclick="window.applyFulfillCustom()">Apply range</button>
      <button class="btn-pdf" onclick="window.fulfillExport()" title="Export all days to Excel" style="margin-left:auto">⤓ Excel</button>
    </div>
    <div style="font-size:13px;color:var(--text);font-weight:600;margin-top:8px">${label}${cmp}</div>
  </div>`;
}

// ══════════════════════════════════════════════════════════════════════
//  LOG — date-wise list of every saved report, with PDF + edit
// ══════════════════════════════════════════════════════════════════════
function _fulfillLogRow(r){
  const ds=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;
  const da=(r.dispatchedTotal&&r.dispatchedTotal.amount)||0;
  const rs=(r.returnsTotal&&r.returnsTotal.shipments)||0;
  const ra=(r.returnsTotal&&r.returnsTotal.amount)||0;
  const rr=ds?Math.round(100*rs/ds):0;
  const who=r.enteredBy||r.updatedBy||'—';
  return `<div class="po-row" style="cursor:default">
    <div class="po-info">
      <div class="po-num" style="font-size:14px">${_fulfillDayName(r.date,true)}, ${_fulfillFmtDate(r.date)}</div>
      <div class="po-name" style="font-size:16px">${_fnum(ds)} dispatched · ${_fRs(da)}</div>
      <div class="po-meta" style="font-size:14px">${r.returnsRecorded===false?'Returns not recorded':`Returns ${_fnum(rs)} · ${_fRs(ra)} · Ret ${rr}%`} · by ${_fulfillEsc(who)}</div>
    </div>
    <div style="display:flex;gap:6px;flex-shrink:0">
      <button class="btn-pdf" onclick="window.fulfillPdf('${r.date}')">PDF</button>
      <button class="btn-outline" onclick="window.fulfillShareWa('${r.date}')">Share to WhatsApp</button>
      <button class="btn-outline" onclick="window.fulfillEditDate('${r.date}')">Edit</button>
    </div>
  </div>`;
}

// Rows + pagination only — re-rendered on search / page / per-page change so
// the search box keeps focus (the shell around it is not re-rendered).
function _fulfillLogResults(){
  const q=_fulfillLogSearch.trim().toLowerCase();
  let list=[...fulfillReports].sort((a,b)=>b.date.localeCompare(a.date));
  if(q)list=list.filter(r=>{
    const hay=`${_fulfillFmtDate(r.date)} ${_fulfillDayName(r.date,true)} ${r.date} ${r.enteredBy||r.updatedBy||''}`.toLowerCase();
    return hay.includes(q);
  });
  const total=list.length;
  const per=_fulfillLogPerPage;
  const pages=Math.max(1,Math.ceil(total/per));
  if(_fulfillLogPage>pages)_fulfillLogPage=pages;
  if(_fulfillLogPage<1)_fulfillLogPage=1;
  const start=(_fulfillLogPage-1)*per;
  const slice=list.slice(start,start+per);
  const from=total?start+1:0,to=Math.min(start+per,total);

  const pager=`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0 12px;flex-wrap:wrap">
    <div style="font-size:14px;color:var(--muted)">Showing ${from}–${to} of ${total}${q?' matching':' days'}</div>
    <div style="display:flex;gap:4px;align-items:center">
      <button class="btn-outline" ${_fulfillLogPage<=1?'disabled style="opacity:.4;cursor:not-allowed"':''} onclick="window.fulfillLogGoto(${_fulfillLogPage-1})">‹ Prev</button>
      <span style="font-size:14px;padding:0 8px;white-space:nowrap">Page ${_fulfillLogPage} / ${pages}</span>
      <button class="btn-outline" ${_fulfillLogPage>=pages?'disabled style="opacity:.4;cursor:not-allowed"':''} onclick="window.fulfillLogGoto(${_fulfillLogPage+1})">Next ›</button>
    </div>
  </div>`;

  const rows=slice.length?slice.map(_fulfillLogRow).join(''):'<div class="empty">No days match your search.</div>';
  return pager+rows;
}

function _renderFulfillLog(){
  if(!fulfillReports.length)
    return `<div class="empty">No days recorded yet.<br><br>
      <button class="btn-outline" onclick="window.switchFulfillTab('entry')">Record the first day</button></div>`;
  const sv=String(_fulfillLogSearch).replace(/"/g,'&quot;');
  const perOpts=[10,25,50,100].map(n=>`<option value="${n}"${_fulfillLogPerPage===n?' selected':''}>${n} / page</option>`).join('');
  return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <input id="fl-search" value="${sv}" placeholder="Search date, day, or person…" oninput="window.fulfillLogSearch(this.value)"
          style="padding:9px 12px;border:1px solid var(--border);border-radius:8px;font-size:15px;background:var(--surface-2);font-family:inherit;outline:none;min-width:230px">
        <select onchange="window.fulfillLogPerPage(this.value)" style="padding:9px 8px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface);font-family:inherit">${perOpts}</select>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${(session.role==='owner'||session.role==='manager')?`<label class="btn-pdf" style="cursor:pointer" title="Import a Dispatch/Returns Excel workbook">⤒ Import Excel<input type="file" accept=".xlsx,.xls" style="display:none" onchange="window.fulfillImport(this)"></label>`:''}
        <button class="btn-pdf" onclick="window.fulfillExport()" title="Export all days to Excel">⤓ Export Excel</button>
      </div>
    </div>
    <div id="fl-results">${_fulfillLogResults()}</div>`;
}

// Parse a 3-sheet Dispatch/Returns workbook (same shape as the export) into
// per-day rows. Mirrors the server-side importer: strict date rows only, brand
// normalisation, GRAND-TOTAL rows skipped.
function _fulfillParseWorkbook(wb){
  const MON={jan:'01',feb:'02',mar:'03',apr:'04',may:'05',jun:'06',jul:'07',aug:'08',sep:'09',oct:'10',nov:'11',dec:'12'};
  const isDate=s=>/^\d{1,2}-[A-Za-z]{3}-\d{2}$/.test(String(s).trim());
  const pdate=s=>{const p=String(s).trim().split('-');return `20${p[2]}-${MON[p[1].toLowerCase()]}-${String(p[0]).padStart(2,'0')}`;};
  const cfg=_fulfillCfg();
  const canon=b=>fulfillCanonBrand(b,cfg);
  const findSheet=name=>wb.SheetNames.find(n=>n.toLowerCase().indexOf(name)>-1);
  const grid=n=>n?XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:''}):[];
  const parseLines=nm=>{const rows=grid(findSheet(nm)).slice(1);const by={};for(const r of rows){if(!isDate(r[0]))continue;const date=pdate(r[0]);const brand=String(r[1]).trim();if(brand.toUpperCase()==='GRAND TOTAL'||!brand)continue;(by[date]=by[date]||{rows:[]}).rows.push({brand:canon(r[1]),courier:fulfillCanonCourier(r[2],cfg),shipments:parseInt(r[3])||0,amount:parseFloat(r[4])||0});}return by;};
  const disp=parseLines('dispatch'),ret=parseLines('return');
  return {dates:[...new Set(Object.keys(disp))].sort(),disp,ret};
}

// Read the chosen workbook, confirm, and bulk-write one doc per day. A day with
// no returns rows is saved returnsRecorded:false (not a fake 0%).
window.fulfillImport=async function(input){
  if(!(session.role==='owner'||session.role==='manager'))return showToast('Import is restricted to owners and managers.',true);
  const file=input&&input.files&&input.files[0];if(!file)return;
  if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){input.value='';return showToast('Excel library not loaded — retry in a moment.',true);}
  try{
    const buf=await file.arrayBuffer();
    const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
    const p=_fulfillParseWorkbook(wb);
    if(!p.dates.length){input.value='';return showToast('No dated rows found — expected a Dispatched sheet.',true);}
    const overwrite=p.dates.filter(d=>fulfillReports.some(r=>r.date===d)).length;
    const msg=`Import ${p.dates.length} day(s), ${_fulfillFmtDate(p.dates[0])} → ${_fulfillFmtDate(p.dates[p.dates.length-1])}?`+(overwrite?`\n\n${overwrite} existing day(s) will be overwritten.`:'');
    if(!confirm(msg)){input.value='';return;}
    showToast('Importing…');
    const now=Date.now();const batch=writeBatch(db);
    for(const date of p.dates){
      const dRows=(p.disp[date]&&p.disp[date].rows)||[];
      const rRec=!!p.ret[date];
      const rRows=(p.ret[date]&&p.ret[date].rows)||[];
      const dS=dRows.reduce((s,x)=>s+x.shipments,0),dA=dRows.reduce((s,x)=>s+x.amount,0);
      const rS=rRows.reduce((s,x)=>s+x.shipments,0),rA=rRows.reduce((s,x)=>s+x.amount,0);
      batch.set(doc(db,'fulfillment_reports',date),{
        date,dispatched:dRows,returns:rRows,
        dispatchedTotal:{shipments:dS,amount:dA},returnsTotal:{shipments:rS,amount:rA},
        returnsRecorded:rRec,
        enteredBy:session.name,enteredByU:session.u,enteredAt:now,
        updatedBy:session.name,updatedByU:session.u,updatedAt:now,source:'excel-import'
      });
    }
    await batch.commit();
    logActivity('Fulfilment import',`Imported ${p.dates.length} days from Excel (${p.dates[0]}…${p.dates[p.dates.length-1]})`);
    await loadFulfillmentData();
    _fulfillTab='log';
    const m=document.getElementById('main-content');if(m)m.innerHTML=renderFulfillmentPage();
    showToast(`Imported ${p.dates.length} day(s) ✓`);
  }catch(e){
    console.warn('[fulfillment] import failed',e);
    showToast('Import failed: '+(e.message||'could not read file'),true);
  }finally{if(input)input.value='';}
};

window.fulfillLogSearch=function(v){_fulfillLogSearch=v;_fulfillLogPage=1;const el=document.getElementById('fl-results');if(el)el.innerHTML=_fulfillLogResults();};
window.fulfillLogPerPage=function(v){_fulfillLogPerPage=parseInt(v)||10;_fulfillLogPage=1;const el=document.getElementById('fl-results');if(el)el.innerHTML=_fulfillLogResults();};
window.fulfillLogGoto=function(p){_fulfillLogPage=p;const el=document.getElementById('fl-results');if(el){el.innerHTML=_fulfillLogResults();const m=document.getElementById('main-content');if(m)m.scrollTop=0;}};

window.fulfillEditDate=function(date){
  _fulfillEntryDate=date;
  _fulfillTab='entry';
  const m=document.getElementById('main-content');
  if(m){m.innerHTML=renderFulfillmentPage();window._fulfillRecalc();}
};

// Export every recorded day to an Excel workbook (SheetJS).
// Two sheets: a per-day summary and a per-line-item detail.
window.fulfillExport=async function(){
  const reps=[...fulfillReports].sort((a,b)=>a.date.localeCompare(b.date));
  if(!reps.length)return showToast('Nothing to export yet.',true);
  const summary=reps.map(r=>{
    const ds=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;
    const da=(r.dispatchedTotal&&r.dispatchedTotal.amount)||0;
    const rs=(r.returnsTotal&&r.returnsTotal.shipments)||0;
    const ra=(r.returnsTotal&&r.returnsTotal.amount)||0;
    return {
      Date:r.date, Day:_fulfillDayName(r.date,true),
      'Dispatched Shipments':ds, 'Dispatched Value':da,
      'Returns Shipments':r.returnsRecorded===false?'not recorded':rs, 'Returns Value':r.returnsRecorded===false?'not recorded':ra,
      'Net Value':r.returnsRecorded===false?'':da-ra, 'Return %':r.returnsRecorded===false?'':(ds?Math.round(100*rs/ds):0),
      'Entered By':r.enteredBy||r.updatedBy||''
    };
  });
  const detail=[];
  for(const r of reps){
    (r.dispatched||[]).forEach(row=>detail.push({Date:r.date,Day:_fulfillDayName(r.date,true),Type:'Dispatched',Brand:row.brand,Courier:row.courier,Shipments:row.shipments||0,Amount:row.amount||0}));
    (r.returns||[]).forEach(row=>detail.push({Date:r.date,Day:_fulfillDayName(r.date,true),Type:'Return',Brand:row.brand,Courier:row.courier,Shipments:row.shipments||0,Amount:row.amount||0}));
  }
  if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null))return showToast('Excel library not loaded — retry in a moment.',true);
  try{
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(summary),'Daily Summary');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(detail),'Detail');
    XLSX.writeFile(wb,`daily-performance-${_fulfillToday()}.xlsx`);
    showToast(`Exported ${reps.length} day${reps.length===1?'':'s'} ✓`);
  }catch(e){
    console.warn('[fulfillment] export failed',e);
    showToast('Export failed: '+(e.message||'unknown'),true);
  }
};

// The ONE definition of what the day's PDF carries (fulfillPdf and the
// WhatsApp share both build from it, so the numbers cannot differ).
// _dpTable (js/print-engine.js, not edited) never truncates, and a long courier overprints the Shipments digits, so names are
// clamped here, only for the paper copy (the stored day is untouched).
const FULFILL_PDF_BRAND_MAX=30, FULFILL_PDF_COURIER_MAX=14;
function fulfillPdfClamp(t,max){const x=String(t==null?'':t);return x.length>max?x.slice(0,max-3)+'...':x;}
function _fulfillPdfRows(rows){return (rows||[]).map(r=>Object.assign({},r,{brand:fulfillPdfClamp(r.brand,FULFILL_PDF_BRAND_MAX),courier:fulfillPdfClamp(r.courier,FULFILL_PDF_COURIER_MAX)}));}
function _fulfillPdfData(r,date){
  return {
    documentType:'Daily Performance',
    id:date,
    date:date,
    dateLabel:_fulfillFmtDate(date),
    issuedDate:_fulfillFmtDate(date),
    issuedBy:r.enteredBy||r.updatedBy||'—',
    dispatched:_fulfillPdfRows(r.dispatched),
    returns:_fulfillPdfRows(r.returns),
    dispatchedTotal:r.dispatchedTotal||{shipments:0,amount:0},
    returnsTotal:r.returnsTotal||{shipments:0,amount:0},
    returnsRecorded:r.returnsRecorded!==false,   // false = nobody entered the returns: print that, never 0%
    urduLevel:'minimal'
  };
}

// Generate (open + download) the one-day PDF via the shared print engine.
window.fulfillPdf=function(date){
  const r=fulfillReports.find(x=>x.date===date);
  if(!r)return showToast('Report not found.',true);
  if(typeof printDocument!=='function')return showToast('Print engine not loaded yet — retry in a moment.',true);
  printDocument({
    type:'daily-performance',
    filename:`daily-performance-${date}.pdf`,
    data:_fulfillPdfData(r,date)
  });
};

// Short plain-text day summary (WhatsApp caption). Pure: reads only the PDF's
// own data. The date is the stored YYYY-MM-DD day (PKT) formatted from the
// string, never a UTC slice. phShareFile encodes it for the wa.me link.
function fulfillWaText(data){
  const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(data.date||''));
  const label=m?m[3]+' '+(MON[Number(m[2])-1]||m[2])+' '+m[1]:String(data.date||'');
  const d=data.dispatchedTotal||{},r=data.returnsTotal||{};
  const ds=Number(d.shipments||0),da=Number(d.amount||0),rs=Number(r.shipments||0),ra=Number(r.amount||0);
  const rate=ds>0?Math.round(rs/ds*1000)/10:0;
  const top='Daily Performance — '+label+'\nDispatched: '+_fnum(ds)+' shipments · '+_fRs(da);
  if(data.returnsRecorded===false)return top+'\nReturns: not recorded';
  return top+'\nReturns: '+_fnum(rs)+' shipments · '+_fRs(ra)+' ('+rate+'%)';
}
window.fulfillWaText=fulfillWaText;

// Build the same PDF as a blob (no tab) and hand it to the share helper.
window.fulfillShareWa=async function(date){
  const r=fulfillReports.find(x=>x.date===date);
  if(!r)return showToast('No saved report for that day — save it first.',true);
  if(typeof printDocument!=='function')return showToast('Print engine not loaded yet — retry in a moment.',true);
  const data=_fulfillPdfData(r,date);
  let out;
  try{
    out=await printDocument({type:'daily-performance',filename:`daily-performance-${date}.pdf`,deliver:'blob',data});
  }catch(e){return showToast('Could not build the PDF: '+(e&&e.message||e),true);}
  if(!out||!out.blob)return showToast('Could not build the PDF.',true);
  return phShareFile(out.blob,out.filename||`daily-performance-${date}.pdf`,fulfillWaText(data));
};

// ══════════════════════════════════════════════════════════════════════
//  NEW LOOK (kit screens CourierReports and Postex; flag per user, off for everyone)
//  Daily reporting: Analytics, Record Day (VIEW ONLY) and Log. PostEx: Overview, Return rate, Pipeline, COD and Cash payment receipts. Settings (VIEW ONLY).
//  READ ONLY: the screens are handed numbers computed here with the SAME helpers the old tabs use (_sumFulfill, _fulfillWeekly, _postexOverview,
//  _postexCohorts ...), nothing new is read or written. Every button is today's function. Saving a day stays on today's Record Day:
//  "Record or edit this day" hands over to it (_fulfillKitHand) with a "Back to the new look" link. A kit failure draws the old body.
// ══════════════════════════════════════════════════════════════════════
let _fulfillReadErr='';    // set when the reports read was refused: the kit shows an error (today's tabs show an empty list)
let _fulfillKitHand=null;  // {tab}: today's screen is shown for that tab (Record Day edit, "more charts") until the person goes back
function _fulfillKitOn(tab){
  return typeof kitEnabled==='function'&&kitEnabled('Courier:'+tab)&&_canViewFulfillment()&&!(_fulfillKitHand&&_fulfillKitHand.tab===tab);
}
window.fulfillKitBack=function(){
  _fulfillKitHand=null;
  const body=document.getElementById('fulfill-body');
  if(body)body.innerHTML=_fulfillBody();
};
function _fulfillKitHandOff(tab,date){
  _fulfillKitHand={tab};
  if(date)_fulfillEntryDate=date;
  const body=document.getElementById('fulfill-body');
  if(body){body.innerHTML=_fulfillBody();if(tab==='entry')window._fulfillRecalc();}
}
// A kit change of range / trend is mirrored into the old tab's own variables, so today's Analytics opens on the same range.
function _fulfillKitRemember(p){
  if(p.rangeKey){_fulfillRangeKey=p.rangeKey;if(p.rangeKey==='custom'){_fulfillFrom=p.from;_fulfillTo=p.to;}else{const r=_fulfillPreset(p.rangeKey);if(r){_fulfillFrom=r.from;_fulfillTo=r.to;}}}
  if(p.mode)_fulfillTrend=(['weekly','monthly'].includes(p.mode)?p.mode:'daily');
}
const _fulfillKitPct=(cur,prev,invert)=>{   // the arrow chip of _deltaChip as plain data: null = no chip, {isNew}, or {pct,good}
  if(prev==null)return null;
  if(prev===0)return cur>0?{isNew:true}:null;
  const pct=Math.round(100*(cur-prev)/prev);
  return {pct,good:pct===0?null:(invert?pct<0:pct>0)};
};
function _fulfillKitAnalytics(p){
  p=p||{};
  const key=p.rangeKey||_fulfillRangeKey;
  let from,to;
  if(key==='custom'){from=p.from!==undefined?p.from:_fulfillFrom;to=p.to!==undefined?p.to:_fulfillTo;}
  else{const r=_fulfillPreset(key)||_fulfillPreset('30d');from=r.from;to=r.to;}
  const mode=['weekly','monthly'].includes(p.mode||_fulfillTrend)?(p.mode||_fulfillTrend):'daily';
  const out={rangeKey:key,from,to,mode,empty:'',label:'',cmp:''};
  if(!fulfillReports.length){out.empty='none';return out;}
  if(from&&to){
    const len=_fulfillDaysBetween(from,to),pTo=_fulfillAddDays(from,-1),pFrom=_fulfillAddDays(pTo,-(len-1));
    out.label=`${_fulfillFmtDate(from)} → ${_fulfillFmtDate(to)} · ${len} days`;out.cmp=`vs ${_fulfillFmtDate(pFrom)} → ${_fulfillFmtDate(pTo)}`;
  }else out.label='All time';
  const reps=fulfillReports.filter(r=>(from==null||r.date>=from)&&(to==null||r.date<=to));
  if(!reps.length){out.empty='range';return out;}
  const repsAsc=[...reps].sort((a,b)=>a.date.localeCompare(b.date));
  const cur=_sumFulfill(reps),days=reps.length,avg=days?Math.round(cur.dShip/days):0;
  const best=repsAsc.reduce((m,r)=>{const v=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;return v>m.val?{val:v,date:r.date}:m;},{val:0,date:null});
  const recRate=list=>{const rec=list.filter(r=>r.returnsRecorded!==false);const d=rec.reduce((s,r)=>s+((r.dispatchedTotal&&r.dispatchedTotal.shipments)||0),0);const rr=rec.reduce((s,r)=>s+((r.returnsTotal&&r.returnsTotal.shipments)||0),0);return d?100*rr/d:0;};
  const retRate=recRate(reps),naDays=reps.filter(r=>r.returnsRecorded===false).length;
  let prev=null,prevRate=null;
  if(from&&to){
    const len=_fulfillDaysBetween(from,to),pTo=_fulfillAddDays(from,-1),pFrom=_fulfillAddDays(pTo,-(len-1));
    const prevReps=fulfillReports.filter(r=>r.date>=pFrom&&r.date<=pTo);
    if(prevReps.length){prev=_sumFulfill(prevReps);prevRate=recRate(prevReps);}
  }
  const net=cur.dAmt-cur.rAmt;
  out.tiles={dShip:cur.dShip,dAmt:cur.dAmt,rShip:cur.rShip,rAmt:cur.rAmt,net,rate:retRate,naDays,rateDiff:prevRate!=null&&!naDays?retRate-prevRate:null,avg,days,bestVal:best.val,bestDate:best.date?_fulfillFmtDate(best.date):'',
    dDelta:prev?_fulfillKitPct(cur.dShip,prev.dShip,false):null,rDelta:prev?_fulfillKitPct(cur.rShip,prev.rShip,true):null,nDelta:prev?_fulfillKitPct(net,prev.dAmt-prev.rAmt,false):null};
  let buckets;
  if(mode==='weekly')buckets=_fulfillWeekly(repsAsc).map(w=>({...w,label:'Wk of '+_fulfillFmtDateShort(w.week),chart:_fulfillFmtDateShort(w.week)}));
  else if(mode==='monthly')buckets=_fulfillMonthly(repsAsc).map(m=>({...m,label:_fulfillMonthLabel(m.month),chart:_fulfillMonthLabel(m.month)}));
  else buckets=repsAsc.slice(-31).map(r=>{const dS=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0;const recd=r.returnsRecorded!==false;return {
    date:r.date,label:_fulfillFmtDate(r.date)+' '+_fulfillDayName(r.date),chart:_fulfillFmtDateShort(r.date),days:1,rec:recd,recDisp:recd?dS:0,dShip:dS,dAmt:(r.dispatchedTotal&&r.dispatchedTotal.amount)||0,
    rShip:(r.returnsTotal&&r.returnsTotal.shipments)||0,rAmt:(r.returnsTotal&&r.returnsTotal.amount)||0};});
  const bucketRate=b=>{const rd=b.recDisp!=null?b.recDisp:(b.rec===false?0:b.dShip);return rd?Math.round(100*b.rShip/rd):(b.rec===false||(b.recDisp===0)?null:0);};
  out.buckets=buckets.map((b,i)=>({label:b.label,chart:b.chart,days:b.days,dShip:b.dShip,dAmt:b.dAmt,rShip:b.rShip,rAmt:b.rAmt,net:b.dAmt-b.rAmt,rate:bucketRate(b),delta:i>0?_fulfillKitPct(b.dShip,buckets[i-1].dShip,false):null})).reverse();
  out.unit=buckets.length+' '+(mode==='weekly'?'week':mode==='monthly'?'month':'day')+(buckets.length===1?'':'s');
  const rank=map=>Object.entries(map).sort((a,b)=>b[1].dShip-a[1].dShip).map(([name,v])=>({name,dShip:v.dShip,dAmt:v.dAmt,rShip:v.rShip,rate:v.dShip?Math.round(100*v.rShip/v.dShip):0}));
  out.brand=rank(cur.brand);out.courier=rank(cur.courier);
  return out;
}
function _fulfillKitLog(){
  return [...fulfillReports].sort((a,b)=>b.date.localeCompare(a.date)).map(r=>{
    const ds=(r.dispatchedTotal&&r.dispatchedTotal.shipments)||0,da=(r.dispatchedTotal&&r.dispatchedTotal.amount)||0,rs=(r.returnsTotal&&r.returnsTotal.shipments)||0,ra=(r.returnsTotal&&r.returnsTotal.amount)||0;
    const who=r.enteredBy||r.updatedBy||'—';
    return {date:r.date,dayName:_fulfillDayName(r.date,true),dateText:_fulfillFmtDate(r.date),ds,da,rs,ra,rr:ds?Math.round(100*rs/ds):0,rec:r.returnsRecorded!==false,who,
      hay:`${_fulfillFmtDate(r.date)} ${_fulfillDayName(r.date,true)} ${r.date} ${who}`.toLowerCase()};
  });
}
// Record Day, as a VIEW: the saved day (or the blank rows today's form would offer) without priming any of the form's save state.
function _fulfillKitEntry(date){
  date=date||_fulfillEntryDate||_fulfillToday();
  const existing=fulfillReports.find(r=>r.date===date),cfg=_fulfillCfg();
  const side=(saved,list)=>{const rows=fulfillMergeRows(saved,fulfillTemplate(cfg,list),cfg.aliases).map((r,i)=>{const s=(saved&&saved[i])||{};return {brand:r.brand,courier:r.courier,ship:s.shipments!=null?s.shipments:null,amt:s.amount!=null?s.amount:null};});return {rows,totShip:rows.reduce((a,r)=>a+(r.ship||0),0),totAmt:rows.reduce((a,r)=>a+(r.amt||0),0)};};
  const warn=_fulfillCanSettings()?(_fulfillSettings.error?'the saved rows could not be read':''):'';
  return {date,today:_fulfillToday(),dayName:_fulfillDayName(date,true),dateText:_fulfillFmtDate(date),saved:!!existing,who:existing?(existing.updatedBy||existing.enteredBy||''):'',
    d:side(existing&&existing.dispatched,'d'),r:side(existing&&existing.returns,'r'),retNA:!!(existing&&existing.returnsRecorded===false),canEdit:_canEditFulfillment(),warn};
}
function _fulfillKitModel(tab){
  const m={tab,error:_fulfillReadErr,canExport:true,canEdit:_canEditFulfillment(),page:25};
  if(m.error)return m;
  if(tab==='analytics'){m.analytics=_fulfillKitAnalytics({rangeKey:_fulfillRangeKey,from:_fulfillFrom,to:_fulfillTo,mode:_fulfillTrend});m.today=_fulfillToday();}
  else if(tab==='log')m.log=_fulfillKitLog();
  else m.entry=_fulfillKitEntry();
  return m;
}
const _fulfillKitActions={
  analytics:p=>{_fulfillKitRemember(p);return _fulfillKitAnalytics(p);},
  entry:d=>_fulfillKitEntry(d),
  recordDay:date=>_fulfillKitHandOff('entry',date),          // today's Record Day (the only place a day is saved)
  editDay:date=>{_fulfillKitHand={tab:'entry'};window.fulfillEditDate(date);},   // Log "Edit": today's form for that day
  moreCharts:()=>_fulfillKitHandOff('analytics'),            // weekday, calendar, waterfall, courier trend: not in the new look yet
  openTab:t=>window.switchFulfillTab(t),
  exportExcel:()=>window.fulfillExport(),
  retry:()=>{fulfillReportsLoaded=false;loadFulfillmentData().then(()=>{const b=document.getElementById('fulfill-body');if(b&&currentPage==='fulfillment')b.innerHTML=_fulfillBody();});}
};
function _fulfillKitMount(){
  const host=document.getElementById('fulfill-kit-host');
  if(!host)return;
  const tab=_fulfillTab;
  kitMount(host,'CourierReports',{vm:_fulfillKitModel(tab),actions:_fulfillKitActions},()=>{if(host.isConnected!==false){host.innerHTML=_fulfillOldBody();if(tab==='entry')window._fulfillRecalc();}},'Courier:'+tab);
}

// ── PostEx, new look ──
function _postexKitOn(){return typeof kitEnabled==='function'&&kitEnabled('Courier:postex')&&_canViewFulfillment();}
function _postexKitCohort(period){
  const cohorts=_postexCohorts(period);
  if(!cohorts.length)return {period,rows:[]};
  const S=f=>cohorts.reduce((a,c)=>a+f(c),0);
  const totShip=S(c=>c.ship),totDel=S(c=>c.delivered),totRet=S(c=>c.returned),totIn=S(c=>c.inTransit),totRes=totDel+totRet;
  const portfolio=totRes?100*totRet/totRes:0;
  const mature=cohorts.filter(_postexMature);
  const mRet=mature.reduce((a,c)=>a+c.returned,0),mRes=mature.reduce((a,c)=>a+c.delivered+c.returned,0);
  const trueRate=mRes?100*mRet/mRes:portfolio;
  return {period,totShip,totDel,totRet,totIn,totRes,portfolio,trueRate,mRes,
    rows:[...cohorts].reverse().map(c=>{const resolved=c.delivered+c.returned;return {key:c.key,label:period==='monthly'?_fulfillMonthLabel(c.key):'Wk '+_fulfillFmtDateShort(c.key),ship:c.ship,delivered:c.delivered,returned:c.returned,inTransit:c.inTransit,
      rate:resolved?100*c.returned/resolved:null,mature:_postexMature(c),resolvedPct:c.ship?Math.round(100*resolved/c.ship):0};})};
}
function _postexKitModel(){
  const s=_postexOverview(),settled=s.delivered+s.returned;
  const wrote=postexMeta&&(postexMeta.written||postexMeta.fetched)||0;
  return {tab:_postexTab==='cohort'?'cohort':'overview',error:_postexError||'',parcels:postexOrders.length,syncedAgo:postexMeta&&postexMeta.lastRun?_postexAgo(postexMeta.lastRun):'never',syncing:_postexSyncing,wrote,
    overview:{total:s.total,dispatched:s.dispatched,delivered:s.delivered,returned:s.returned,back:s.back,inTransit:s.in_transit,pending:s.pending,cancelled:s.cancelled,
      delRate:settled?Math.round(100*s.delivered/settled):0,retRate:settled?Math.round(100*s.returned/settled):0,codDelivered:s.codDelivered,codInFlight:s.codInTransit},
    cohort:{weekly:_postexKitCohort('weekly'),monthly:_postexKitCohort('monthly')},period:_postexCohortPeriod};
}
const _postexKitActions={
  sync:()=>window.fulfillSyncPostex(),
  retry:()=>window.fulfillRetryPostex(),
  tab:t=>window.switchPostexTab(t),                                   // Pipeline, COD and CPR are today's views
  remember:st=>{if(st.tab)_postexTab=(st.tab==='cohort'?'cohort':'overview');if(st.period)_postexCohortPeriod=(st.period==='monthly'?'monthly':'weekly');}
};
function _postexKitMount(){
  const host=document.getElementById('postex-kit-host');
  if(!host)return;
  kitMount(host,'Postex',{vm:_postexKitModel(),actions:_postexKitActions},()=>{if(host.isConnected!==false)host.innerHTML=_postexOldTab();},'Courier:postex');
}

// ── PostEx: Pipeline, COD and Cash payment receipts, new look ──
// Flag keys 'Postex:pipeline', 'Postex:cod', 'Postex:receipts' (js/kit-mount.js; off for everyone). Totals come from today's own helpers (_postexPipeline,
// _postexCOD, _postexCPRs) and every parcel's stage and colour from psStage / psTone, so the old and the new screens can never show different counts.
const _POSTEX_MORE={pipeline:['Postex:pipeline','PostexPipeline'],cod:['Postex:cod','PostexCod'],cpr:['Postex:receipts','PostexReceipts']};
function _postexMoreOn(tab){const d=Object.prototype.hasOwnProperty.call(_POSTEX_MORE,tab)?_POSTEX_MORE[tab]:null;return !!d&&typeof kitEnabled==='function'&&kitEnabled(d[0])&&_canViewFulfillment();}
const _pxDay=v=>{const s=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s:'';};
const _pxGap=(from,to)=>from&&to&&from<=to?_fulfillDaysBetween(from,to)-1:null;   // whole days between two dates; null = unknown
// One plain row per parcel, built once per data load and only when a list is opened. `owed` is the parcel's share of today's "Outstanding from PostEx":
// (what it earned after charges) - (what PostEx released), with exactly the kinds _postexCOD adds up, so the rows sum to that figure.
let _postexRowsMemo=null;
function _postexKitRows(){
  if(_postexRowsMemo&&_postexRowsMemo.src===postexOrders)return _postexRowsMemo.rows;
  const today=_fulfillToday();
  const rows=postexOrders.map((o,i)=>{
    const k=psStage(o),st=psStageInfo(k),cod=Number(o.cod||0),del=st.kind==='delivered',rto=st.kind==='rto',flight=PS_FLIGHT_KINDS.includes(st.kind);
    const fee=del?Number(o.transactionFee||0)+Number(o.transactionTax||0):rto?Number(o.reversalFee||0)+Number(o.reversalTax||0):0;
    const released=Number(o.upfrontPayment||0),booked=_pxDay(o.transactionDate),moved=_pxDay(o.orderPickupDate)||booked,done=_pxDay(o.orderDeliveryDate);
    return {id:String(o.trackingNumber||'')+'#'+i,trk:String(o.trackingNumber||''),ref:String(o.orderRefNumber||''),city:String(o.cityName||''),raw:String(o.status||''),stage:k,label:_postexLabel(st),kind:st.kind,tone:psTone(k),flight,
      cod,fee,released,owed:(del?cod:0)-fee-released,cpr:String(o.cprNumber_1||o.cprNumber_2||''),settled:o.settle===true,shipFee:Number(o.transactionFee||0)+Number(o.transactionTax||0),
      booked,bookedText:_postexCprDate(booked),pickupText:_postexCprDate(_pxDay(o.orderPickupDate)),doneText:_postexCprDate(done),
      days:flight?_pxGap(moved,today):null,sinceDone:del?_pxGap(done||moved,today):null};
  });
  _postexRowsMemo={src:postexOrders,rows};
  return rows;
}
function _postexMorePipe(){
  const {counts,cod}=_postexPipeline(),total=postexOrders.length;
  const flightKeys=PS_STAGES.filter(x=>PS_FLIGHT_KINDS.includes(x.kind)).map(x=>x.key),sum=(o,keys)=>keys.reduce((a,k)=>a+o[k],0);
  const raw={};
  for(const o of postexOrders){const k=o.status||'(blank)';const e=raw[k]||(raw[k]={n:0,stages:{}});e.n++;e.stages[psStage(o)]=1;}
  return {total,inFlight:sum(counts,flightKeys),codFlight:sum(cod,flightKeys),delivered:counts.delivered,returned:counts.returned,back:counts.out_for_return,cancelled:counts.cancelled,
    stages:PS_STAGES.map(x=>({key:x.key,label:_postexLabel(x),n:counts[x.key],cod:cod[x.key],flight:PS_FLIGHT_KINDS.includes(x.kind),tone:psTone(x.key)})),
    raw:Object.entries(raw).sort((a,b)=>b[1].n-a[1].n).map(([k,e])=>({status:k,labels:Object.keys(e.stages).map(sk=>_postexLabel(psStageInfo(sk))),unknown:!!e.stages.unknown,n:e.n})),mode:_postexPipeMode==='flight'?'flight':'all'};
}
function _postexMoreReceipts(){
  const {cprs,withCpr,eligible}=_postexCPRs();
  // Cleared = PostEx marked every shipment on the receipt as settled (the parcel's own `settle` field, which today's code already counts). Open = not all yet.
  return {withCpr,eligible,pct:eligible?Math.round(100*withCpr/eligible):0,fetching:_postexCprFetching,list:cprs.map(c=>({cpr:String(c.cpr),day:_pxDay(c.date),date:_postexCprDate(c.date),n:c.n,delivered:c.delivered,returned:c.returned,gross:c.gross,net:c.net,settled:c.settled}))};
}
function _postexMoreModel(tab){
  const wrote=postexMeta&&(postexMeta.written||postexMeta.fetched)||0;
  const m={tab,error:_postexError||'',parcels:postexOrders.length,syncedAgo:postexMeta&&postexMeta.lastRun?_postexAgo(postexMeta.lastRun):'never',syncing:_postexSyncing,wrote,page:25};
  if(m.error||!m.parcels)return m;
  if(tab==='pipeline')m.pipe=_postexMorePipe();
  else if(tab==='cod')m.cod=_postexCOD();
  else m.receipts=_postexMoreReceipts();
  return m;
}
function _fulfillKitCopy(text){
  const ok=()=>showToast('Copied '+text),no=()=>showToast('Could not copy. Select the number and copy it by hand.',true);
  try{navigator.clipboard.writeText(text).then(ok,no);}catch(e){no();}
}
const _postexMoreActions={
  sync:()=>window.fulfillSyncPostex(),
  retry:()=>window.fulfillRetryPostex(),
  tab:t=>window.switchPostexTab(t),
  rows:()=>_postexKitRows(),
  fetchCpr:()=>window.fulfillFetchCPR(),
  copy:t=>_fulfillKitCopy(t),
  remember:st=>{if(st&&st.mode)_postexPipeMode=(st.mode==='flight'?'flight':'all');}
};
function _postexMoreMount(){
  const host=document.getElementById('postex-kit-host'),d=_POSTEX_MORE[_postexTab];
  if(!host||!d)return;
  kitMount(host,d[1],{vm:_postexMoreModel(_postexTab),actions:_postexMoreActions},()=>{if(host.isConnected!==false){if(typeof kitUnmount==='function')kitUnmount(host);host.innerHTML=_postexOldTab();}},d[0]);
}
function _postexMoreRepaint(){if(_postexMoreOn(_postexTab)&&document.getElementById('postex-kit-host'))_postexMoreMount();}

// ── Courier Settings, new look: VIEW ONLY ──
// Flag key 'Courier:settings'. The rows, notices and preview are read from today's own normalised settings (_fulfillCfg); every change hands over to today's
// form, which owns the save, its checks and its guards. "Used on N days" is counted from the reports this page has already read: no new read.
function _fulfillSetUsage(){
  if(_fulfillReadErr||!fulfillReportsLoaded)return null;
  const al=_fulfillCfg().aliases,key=r=>fulfillKey(fulfillResolve(al,'brand',r.brand))+'|'+fulfillKey(fulfillResolve(al,'courier',r.courier)),out={dispatched:_fulfillNM(),returns:_fulfillNM(),days:fulfillReports.length};
  for(const rep of fulfillReports)for(const l of ['dispatched','returns']){
    const seen=new Set();
    (Array.isArray(rep[l])?rep[l]:[]).forEach(r=>{if(r&&Number(r.shipments)>0)seen.add(key(r));});
    seen.forEach(k=>{const e=out[l][k]||(out[l][k]={n:0,last:''});e.n++;if(rep.date>e.last)e.last=rep.date;});
  }
  out.of=(l,r)=>{const e=out[l][key(r)];return {used:e?e.n:0,last:e?_fulfillFmtDate(e.last):''};};
  return out;
}
function _fulfillSetKitModel(){
  const cfg=_fulfillCfg(),u=_fulfillSetUsage(),notices=[];
  if(_fulfillSettings.error)notices.push('The saved rows could not be read ('+_fulfillSettings.error+'), so the built-in rows are shown.');
  ['dispatched','returns'].forEach(l=>{const nm=l==='returns'?'Returns':'Dispatched';
    if(cfg.repaired[l])notices.push(nm+' rows: the stored list was missing, damaged or had no active row, so the built-in rows are used.');
    else if(cfg.dropped[l])notices.push(nm+' rows: '+cfg.dropped[l]+' damaged stored row(s) were ignored. The rest are shown.');});
  const rows=l=>cfg[l].map((r,i)=>Object.assign({id:r.id,list:l,pos:i+1,brand:r.brand,courier:r.courier,active:r.active!==false},u?u.of(l,r):{used:null,last:''}));
  const al=cfg.aliases,renames=[];
  ['brand','courier'].forEach(k=>Object.keys(al[k]).forEach(n=>renames.push({kind:k,from:n,to:fulfillResolve(al,k,n)})));
  const by=_fulfillSettings.doc||{};
  return {canEdit:_fulfillCanSettings(),readError:_fulfillSettings.error||'',notices,dirty:_fulfillSetDirty(),skipped:(_fulfillSetNotice||[]).map(fulfillSkippedMessage),
    dispatched:rows('dispatched'),returns:rows('returns'),usageDays:u?u.days:null,renames,builtIn:!!cfg.fromDefaults,savedText:by.updatedAt?'Last saved '+_postexAgo(by.updatedAt)+(by.updatedBy?' by '+by.updatedBy:''):'',extras:typeof brgCanSee==='function'&&brgCanSee()};
}
const _fulfillSetKitActions={
  openForm:rowId=>{   // today's Settings form; with a row id it is brought into view
    _fulfillKitHandOff('settings');
    if(rowId)setTimeout(()=>{const e=[...document.querySelectorAll('.fs-row')].find(x=>x.getAttribute('data-row')===rowId);if(e){e.scrollIntoView({block:'center'});const f=e.querySelector('input:not([disabled])');if(f)f.focus();}},0);
  },
  addRow:(list,afterId)=>{_fulfillKitHandOff('settings');window.fulfillSetAdd(list,afterId);},   // adds the empty row on today's form; nothing is saved until its Save changes
  mountExtras:host=>{if(host&&typeof window.brgRenderBridgeCard==='function')window.brgRenderBridgeCard(host);},
  unmountExtras:host=>{if(host&&typeof kitUnmount==='function')setTimeout(()=>{if(!host.isConnected)kitUnmount(host);},0);}   // not inside React's own commit
};
function _fulfillSetKitMount(){
  const host=document.getElementById('fulfill-kit-host');
  if(!host||_fulfillTab!=='settings')return;
  kitMount(host,'CourierSettings',{vm:_fulfillSetKitModel(),actions:_fulfillSetKitActions},()=>{if(host.isConnected!==false){if(typeof kitUnmount==='function')kitUnmount(host);host.innerHTML=_fulfillOldBody();}},'Courier:settings');
}

/* pdv2-overview (Dec 2026, Project Denim v2 phase 2): the Overview tab. DISPLAY AND DERIVED METRICS ONLY: no Firestore read or write, no collection, no rule.
   Everything is computed from what the Parcels tab already holds (`_pdPar.data.parcels`, the receipts `_pdRet`, the stock snapshot `_pd.snap`) through the existing functions
   pdStmtSold (the statement's sold rule), pdPayState / pdPayStats (the Payments tab's states) and pdSummary (the Stock tab's units). Classic script in the one shared scope:
   every global is pdv2ov* / _pdv2ov*. Two halves:
   1. PURE (no DOM, unit-tested in node): pdv2ovMetrics and its helpers.
   2. RENDER (hand-written SVG built with createElementNS, textContent only): pdv2ovSection builds the tab once per data signature and reuses that node on every later repaint,
      so a repaint that changed nothing costs nothing and the charts are built only when the tab is opened. Animations run once (class .done is added after they finish).
   Units are the Babar units on a parcel (`babarQty`). Every figure that cannot be known says "unavailable" (never 0). Money is the Payments tab's EXPECTED NET (cod - fee - tax),
   not PostEx's confirmed remitted amount. */
const PDV2OV_WEEKS=12,PDV2OV_SPARK=8;
/* ── pure half ───────────────────────────────────────────────────────────────────────────────────────────────────── */
const _pdv2ovDayOk=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
// Monday (PKT calendar day string) of the week that holds `day`; '' for anything that is not a day.
function pdv2ovWeekStart(day){
  if(!_pdv2ovDayOk(day))return'';
  const t=Date.parse(day+'T00:00:00Z');if(isNaN(t))return'';
  return new Date(t-((new Date(t).getUTCDay()+6)%7)*86400000).toISOString().slice(0,10);
}
// The n week starts ending with the week of `today`, oldest first.
function pdv2ovWeeks(today,n){
  const last=pdv2ovWeekStart(today),out=[];
  if(!last)return out;
  const t=Date.parse(last+'T00:00:00Z');
  for(let i=n-1;i>=0;i--)out.push(new Date(t-i*7*86400000).toISOString().slice(0,10));
  return out;
}
const _pdv2ovQty=p=>{const q=Number(p&&p.babarQty);return isFinite(q)&&q>0?q:0;};
// o = {parcels, today:'YYYY-MM-DD' (PKT), stock:number|null, receipts:{ok:bool,map:{CN:receipt}}|null, weeks?:number}.
// Returns every number the tab shows. Nothing here throws on odd data. `receipts` null or ok:false = the warehouse receipts are unreadable: every figure that needs them is null.
function pdv2ovMetrics(o){
  const parcels=(o&&o.parcels)||[],today=o&&o.today,rc=o&&o.receipts&&o.receipts.ok?o.receipts.map||{}:null;
  const stock=o&&typeof o.stock==='number'&&isFinite(o.stock)?o.stock:null;
  const weeks=pdv2ovWeeks(today,(o&&o.weeks)||PDV2OV_WEEKS);
  const wi={};weeks.forEach((w,i)=>{wi[w]=i;});
  const units={},parcelsBy={};PD_BUCKETS.forEach(b=>{units[b.id]=0;parcelsBy[b.id]=0;});
  const m={parcels:parcels.length,units:0,unitsBy:units,parcelsBy,sold:0,soldParcels:0,deliveredPending:0,deliveredPendingParcels:0,returnedUnits:0,returnedParcels:0,
    inReturn:rc?0:null,inReturnParcels:rc?0:null,backAtWarehouse:rc?0:null,backParcels:rc?0:null,pipeline:0,pipelineParcels:0,stock,weeks:[],soldBefore:0,soldAfter:0,cash:null,spark:{sold:[]}};
  const soldW=weeks.map(()=>0),backW=rc?weeks.map(()=>0):null;
  parcels.forEach(p=>{
    const q=_pdv2ovQty(p),b=units[p.bucket]===undefined?'unmapped':p.bucket;
    units[b]+=q;parcelsBy[b]++;m.units+=q;
    const s=pdStmtSold(p);
    if(s.sold){
      m.sold+=q;m.soldParcels++;
      const i=wi[pdv2ovWeekStart(s.day)];
      if(i!==undefined)soldW[i]+=q;else if(s.day<weeks[0])m.soldBefore+=q;else m.soldAfter+=q;
    }else if(p.bucket==='delivered'){m.deliveredPending+=q;m.deliveredPendingParcels++;}
    if(p.bucket==='dispatched'||p.bucket==='out'){m.pipeline+=q;m.pipelineParcels++;}
    if(p.bucket==='returned'){
      m.returnedUnits+=q;m.returnedParcels++;
      if(rc){const r=rc[pdCnNorm(p.cn)];if(r&&r.status==='received'){m.backAtWarehouse+=q;m.backParcels++;}else{m.inReturn+=q;m.inReturnParcels++;}}
    }
  });
  // cash: the Payments tab's own states, so the two tabs can never disagree
  const ps=pdPayStats(parcels,today);
  const got=ps.by.remitted,wait1=ps.by.notremitted,wait2=ps.by.partial;
  const pendingNet=wait1.net+wait2.net,tot=got.net+pendingNet;
  m.cash={received:got.net,pending:pendingNet,receivedParcels:got.n,pendingParcels:wait1.n+wait2.n,noAmount:got.noNet+wait1.noNet+wait2.noNet,pct:tot>0?got.net/tot:null,overdue:ps.overdue};
  // weeks of units received back at the warehouse, by the day the box was scanned in (PostEx gives no return date)
  if(rc)Object.keys(rc).forEach(k=>{
    const r=rc[k];if(!r||r.status!=='received')return;
    const i=wi[pdv2ovWeekStart(r.receivedDay)];
    if(i!==undefined)backW[i]+=(r.lines||[]).reduce((n,l)=>n+(Number(l.qtyBack)>0?Number(l.qtyBack):0),0);
  });
  m.weeks=weeks.map((w,i)=>({start:w,sold:soldW[i],back:backW?backW[i]:null}));
  m.spark.sold=soldW.slice(-PDV2OV_SPARK);
  // where every unit is now. The not-yet-dispatched and no-courier-record units are NOT in it (they are not on the way anywhere); received returns are back on the shelf (stock).
  const seg=(id,label,n,tone,hint)=>({id,label,units:n,tone,hint});
  m.flow=[];
  if(stock!==null)m.flow.push(seg('stock','On the shelf',stock,'stock','Shopify stock now (positive counts only)'));
  m.flow.push(seg('sold','Sold and paid',m.sold,'sold','Delivered, on a CPR and settled (the statement rule)'));
  m.flow.push(seg('pending','Delivered, not yet sold',m.deliveredPending,'pending','Delivered but no settled CPR yet, or prepaid with no receipt'));
  m.flow.push(seg('transit','In delivery',m.pipeline,'transit','Dispatched or out for delivery'));
  m.flow.push(seg('return',rc?'In return process':'Returned at PostEx',rc?m.inReturn:m.returnedUnits,'return',rc?'Returned at PostEx, not yet received at the warehouse':'Returned at PostEx (warehouse receipts could not be read, so not split)'));
  m.flowTotal=m.flow.reduce((n,s)=>n+s.units,0);
  m.funnel=[['dispatched','Dispatched','transit'],['out','Out for delivery','out'],['delivered','Delivered','sold'],['returned','Returned','return']].map(a=>({id:a[0],label:a[1],tone:a[2],units:units[a[0]],parcels:parcelsBy[a[0]]}));
  m.notShipped={units:units.other+units.norecord,parcels:parcelsBy.other+parcelsBy.norecord};
  return m;
}
/* ── render half ─────────────────────────────────────────────────────────────────────────────────────────────────── */
const _pdv2ovNS='http://www.w3.org/2000/svg';
const _pdv2ovFmt=n=>Math.round(n).toLocaleString('en-US');
const _pdv2ovU=n=>_pdv2ovFmt(n)+(Math.round(n)===1?' unit':' units'),_pdv2ovP=n=>_pdv2ovFmt(n)+(Math.round(n)===1?' parcel':' parcels');
const _pdv2ovPct=f=>(Math.round(f*1000)/10).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
const _pdv2ovMon=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const _pdv2ovDay=d=>_pdv2ovDayOk(d)?Number(d.slice(8))+' '+_pdv2ovMon[Number(d.slice(5,7))-1]:'';
function _pdv2ovSvg(tag,attrs,parent){
  const e=document.createElementNS(_pdv2ovNS,tag);
  Object.keys(attrs||{}).forEach(k=>e.setAttribute(k,String(attrs[k])));
  if(parent)parent.appendChild(e);
  return e;
}
function _pdv2ovText(tag,cls,text,attrs){const e=_pdv2ovSvg(tag,attrs||{});if(cls)e.setAttribute('class',cls);e.textContent=text;return e;}
const _pdv2ovReduce=()=>typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let _pdv2ov={sig:'',node:null,metrics:null,sel:-1,timer:0};
let _pdv2ovRef={dc:null,donut:null,segs:[],btns:[],counters:[]}; // nodes the in-place updates touch (set by the build)
// The signature of everything the tab shows: a repaint with the same signature reuses the node.
function _pdv2ovSig(today,stock,rcOk){
  const rm=_pdRet.map||{};
  const rs=Object.keys(rm).sort().map(k=>k+':'+rm[k].status+':'+(rm[k].rev||0)).join(',');
  return[_pdPar.gen,_pdPar.at,today,stock,rcOk?1:0,rs].join('|');
}
function pdv2ovStock(){
  if(_pd.cat.state!=='ok'||_pd.snap.state!=='ok'||!_pd.snap.stock)return null;
  const active=_pd.reg.rows.filter(r=>r.active!==false),byId={};
  (_pd.cat.products||[]).forEach(p=>{byId[p.productId]=p;});
  const found=active.map(r=>byId[String(r.productId)]).filter(Boolean);
  return pdSummary(active.length,found,_pd.snap.stock).units;
}
function _pdv2ovSr(parent,rows){ // the text alternative of a chart: a list a screen reader walks (visually hidden)
  const ul=document.createElement('ul');ul.className='pdv2-sr';
  rows.forEach(r=>{const li=document.createElement('li');li.textContent=r;ul.appendChild(li);});
  parent.appendChild(ul);
}
function _pdv2ovCard(title,hint,cls){
  const c=_pdEl('section','pdv2-ov-card'+(cls?' '+cls:''));
  const h=_pdEl('h3','pdv2-ov-h',title);if(hint)h.appendChild(_pdEl('small','',hint));
  c.appendChild(h);return c;
}
function _pdv2ovKpi(o){ // o = {label,icon,tone,value:number|null,sub,spark:[numbers]|null,money}
  const c=_pdEl('div','pdv2-kpi pdv2-t-'+o.tone);
  const top=_pdEl('div','pdv2-kpi-top');const ic=_pdEl('span','pdv2-kpi-ic');ic.appendChild(pdv2Icon(o.icon));top.appendChild(ic);top.appendChild(_pdEl('span','pdv2-kpi-l',o.label));c.appendChild(top);
  const row=_pdEl('div','pdv2-kpi-row');c.appendChild(row);
  if(o.value===null||o.value===undefined)row.appendChild(_pdEl('div','pdv2-kpi-v na','Unavailable'));
  else{const v=_pdEl('div','pdv2-kpi-v'+(o.money?' money':''),o.money?pdMoney(o.value):_pdv2ovFmt(o.value));_pdv2ovRef.counters.push({el:v,to:Math.round(o.value),money:!!o.money});row.appendChild(v);}
  const sp=o.spark;
  if(sp&&sp.length>1&&sp.some(x=>x>0)){
    const mx=Math.max.apply(null,sp),w=64,h=28;
    const pts=sp.map((v,i)=>(i/(sp.length-1)*w).toFixed(1)+','+(h-2-v/mx*(h-4)).toFixed(1)).join(' ');
    const s=_pdv2ovSvg('svg',{viewBox:'0 0 '+w+' '+h,class:'pdv2-spark','aria-hidden':'true',focusable:'false'});
    _pdv2ovSvg('polyline',{points:pts,class:'pdv2-spark-l',pathLength:'100'},s);
    row.appendChild(s);
  }
  c.appendChild(_pdEl('div','pdv2-kpi-s',o.sub));
  return c;
}
function _pdv2ovDonut(m){
  const card=_pdv2ovCard('Where every unit is','tap a legend'),segs=m.flow,tot=m.flowTotal;
  const wrap=_pdEl('div','pdv2-donut');
  const svg=_pdv2ovSvg('svg',{viewBox:'0 0 200 200',role:'img','aria-label':'Where every unit is: '+(tot?segs.map(s=>s.label+' '+_pdv2ovFmt(s.units)).join(', ')+'. Total '+_pdv2ovU(tot)+'.':'no units to show'),class:'pdv2-donut-svg'});
  const r=80,C=2*Math.PI*r;let off=0;
  _pdv2ovSvg('circle',{cx:100,cy:100,r,class:'pdv2-donut-track'},svg);
  segs.forEach((s,i)=>{
    if(!tot||!s.units)return;
    const l=s.units/tot*C,gap=segs.filter(x=>x.units>0).length>1?2:0;
    const c=_pdv2ovSvg('circle',{cx:100,cy:100,r,class:'pdv2-arc pdv2-t-'+s.tone,'data-i':i,'stroke-dasharray':Math.max(l-gap,0.5).toFixed(2)+' '+C.toFixed(2),'stroke-dashoffset':(-off).toFixed(2),
      'data-tip':s.label+': '+_pdv2ovU(s.units)+' ('+_pdv2ovPct(s.units/tot)+')',style:'--len:'+C.toFixed(2)+';animation-delay:'+(i*90)+'ms'},svg);
    c.addEventListener('click',()=>pdv2ovSelect(_pdv2ov.sel===i?-1:i));
    _pdv2ovRef.segs.push({i,el:c});
    off+=l;
  });
  wrap.appendChild(svg);
  const dc=_pdEl('div','pdv2-donut-c');_pdv2ovRef.dc=dc;_pdv2ovRef.donut=wrap;wrap.appendChild(dc);
  card.appendChild(wrap);
  const lg=_pdEl('div','pdv2-lg');
  segs.forEach((s,i)=>{
    const b=_pdEl('button','pdv2-lg-b pdv2-t-'+s.tone);b.setAttribute('type','button');b.setAttribute('aria-pressed','false');b.title=s.hint;
    b.appendChild(_pdEl('i','pdv2-dot'));b.appendChild(_pdEl('span','pdv2-lg-t',s.label));b.appendChild(_pdEl('b','pdv2-lg-n',_pdv2ovFmt(s.units)));
    b.addEventListener('click',()=>pdv2ovSelect(_pdv2ov.sel===i?-1:i));_pdv2ovRef.btns.push(b);lg.appendChild(b);
  });
  card.appendChild(lg);
  if(m.stock===null)card.appendChild(_pdEl('div','pdv2-ov-note','Stock is unavailable (the snapshot or catalog could not be read), so the shelf is not in this chart.'));
  card.appendChild(_pdEl('div','pdv2-ov-note','Not in the chart: '+_pdv2ovFmt(m.notShipped.units)+' units on orders not yet dispatched or with no courier record, and returns already received (back on the shelf).'));
  _pdv2ovSr(card,segs.map(s=>s.label+': '+_pdv2ovU(s.units)));
  return card;
}
// In place update of the donut centre, the segments and the legend: no rebuild.
function pdv2ovSelect(i){
  _pdv2ov.sel=i;
  const m=_pdv2ov.metrics,R=_pdv2ovRef;if(!m||!R.dc)return;
  const segs=m.flow,tot=m.flowTotal,s=i>=0?segs[i]:null,dc=R.dc;
  while(dc.firstChild)dc.removeChild(dc.firstChild);
  if(!tot){dc.appendChild(_pdEl('b','pdv2-big','0'));dc.appendChild(_pdEl('span','','units'));}
  else if(!s){dc.appendChild(_pdEl('b','pdv2-big',_pdv2ovFmt(tot)));dc.appendChild(_pdEl('span','','units in total'));}
  else{dc.appendChild(_pdEl('b','pdv2-big',_pdv2ovFmt(s.units)));dc.appendChild(_pdEl('span','',s.label));dc.appendChild(_pdEl('span','pdv2-dc-p',_pdv2ovPct(s.units/tot)));}
  R.donut.classList.toggle('f',i>=0);
  R.segs.forEach(x=>x.el.classList.toggle('on',x.i===i));
  R.btns.forEach((b,j)=>{b.classList.toggle('on',j===i);b.setAttribute('aria-pressed',j===i?'true':'false');});
}
function _pdv2ovFunnel(m){
  const card=_pdv2ovCard('Delivery stages','units now');
  const rows=m.funnel,mx=Math.max.apply(null,rows.map(r=>r.units).concat([1])),W=340,RH=60,H=rows.length*RH;
  const svg=_pdv2ovSvg('svg',{viewBox:'0 0 '+W+' '+H,role:'img',class:'pdv2-fun','aria-label':'Delivery stages in units: '+rows.map(r=>r.label+' '+_pdv2ovFmt(r.units)).join(', ')});
  rows.forEach((r,i)=>{
    const y=i*RH,bw=r.units?Math.max(r.units/mx*W,22):0;
    svg.appendChild(_pdv2ovText('text','pdv2-fun-l',r.label,{x:0,y:y+14}));
    svg.appendChild(_pdv2ovText('text','pdv2-fun-n',_pdv2ovFmt(r.units),{x:W,y:y+14,'text-anchor':'end'}));
    _pdv2ovSvg('rect',{x:0,y:y+24,width:W,height:22,rx:11,class:'pdv2-fun-bg'},svg);
    if(bw)_pdv2ovSvg('rect',{x:0,y:y+24,width:bw.toFixed(1),height:22,rx:11,class:'pdv2-fun-b pdv2-t-'+r.tone,style:'animation-delay:'+(i*90)+'ms','data-tip':r.label+': '+_pdv2ovU(r.units)+' in '+_pdv2ovP(r.parcels)},svg);
  });
  card.appendChild(svg);
  card.appendChild(_pdEl('div','pdv2-ov-note','Same buckets as the Parcels tab. Orders not yet dispatched or with no courier record ('+_pdv2ovFmt(m.notShipped.units)+' units) are left out.'));
  _pdv2ovSr(card,rows.map(r=>r.label+': '+_pdv2ovU(r.units)+' in '+_pdv2ovP(r.parcels)));
  return card;
}
function _pdv2ovWeekly(m){
  const card=_pdv2ovCard('Weekly sold and received back','units, last '+m.weeks.length+' weeks');
  const w=m.weeks,haveBack=w.length>0&&w[0].back!==null;
  const mx=Math.max.apply(null,w.map(d=>d.sold+(d.back||0)).concat([1])),W=340,H=110,x0=26,bw=(W-x0-4)/Math.max(w.length,1);
  const top=Math.max(Math.ceil(mx/4)*4,4);
  const svg=_pdv2ovSvg('svg',{viewBox:'0 0 '+W+' 150',role:'img',class:'pdv2-cols','aria-label':'Weekly units sold (by CPR week) and received back at the warehouse (by scan week), last '+w.length+' weeks'});
  [0,.5,1].forEach(f=>{const y=(125-f*H).toFixed(1);_pdv2ovSvg('line',{x1:x0,x2:W,y1:y,y2:y,class:'pdv2-ax'},svg);svg.appendChild(_pdv2ovText('text','pdv2-axt',Math.round(top*f),{x:x0-5,y:(Number(y)+3).toFixed(1),'text-anchor':'end'}));});
  w.forEach((d,i)=>{
    const x=x0+i*bw+bw*.16,wd=bw*.68,hs=d.sold/top*H,hr=(d.back||0)/top*H;
    const tip=_pdv2ovDay(d.start)+' week: '+_pdv2ovFmt(d.sold)+' sold'+(haveBack?', '+_pdv2ovFmt(d.back)+' received back':'');
    if(hs>0)_pdv2ovSvg('rect',{x:x.toFixed(1),y:(125-hs).toFixed(1),width:wd.toFixed(1),height:hs.toFixed(1),rx:3,class:'pdv2-col pdv2-t-sold',style:'animation-delay:'+(i*40)+'ms'},svg);
    if(hr>0)_pdv2ovSvg('rect',{x:x.toFixed(1),y:(125-hs-hr-(hs>0?1:0)).toFixed(1),width:wd.toFixed(1),height:hr.toFixed(1),rx:3,class:'pdv2-col pdv2-t-return',style:'animation-delay:'+(i*40+160)+'ms'},svg);
    _pdv2ovSvg('rect',{x:(x0+i*bw).toFixed(1),y:10,width:bw.toFixed(1),height:115,class:'pdv2-hit','data-tip':tip},svg);
    if(i%2===(w.length-1)%2)svg.appendChild(_pdv2ovText('text','pdv2-axt',_pdv2ovDay(d.start),{x:(x+wd/2).toFixed(1),y:141,'text-anchor':'middle'}));
  });
  card.appendChild(svg);
  const lg=_pdEl('div','pdv2-lg pdv2-lg-static');
  [['sold','Sold (by CPR week)'],['return','Received back (by scan week)']].forEach(a=>{if(a[0]==='return'&&!haveBack)return;const s=_pdEl('span','pdv2-lg-b pdv2-t-'+a[0]);s.appendChild(_pdEl('i','pdv2-dot'));s.appendChild(_pdEl('span','pdv2-lg-t',a[1]));lg.appendChild(s);});
  card.appendChild(lg);
  if(!haveBack)card.appendChild(_pdEl('div','pdv2-ov-note','Received-back units are unavailable: the warehouse receipts could not be read.'));
  else card.appendChild(_pdEl('div','pdv2-ov-note','PostEx gives no return date, so returns are shown by the week the box was scanned in at the warehouse.'));
  if(m.soldBefore)card.appendChild(_pdEl('div','pdv2-ov-note',_pdv2ovFmt(m.soldBefore)+' sold units are older than these weeks.'));
  _pdv2ovSr(card,w.map(d=>'Week of '+_pdv2ovDay(d.start)+': '+_pdv2ovFmt(d.sold)+' sold'+(haveBack?', '+_pdv2ovFmt(d.back)+' received back':'')));
  return card;
}
function _pdv2ovCash(m){
  const card=_pdv2ovCard('Cash received vs pending','expected net of PostEx fees'),c=m.cash;
  const row=_pdEl('div','pdv2-ring-row');
  const R=46,C=2*Math.PI*R,f=c.pct===null?0:c.pct;
  const svg=_pdv2ovSvg('svg',{viewBox:'0 0 120 120',class:'pdv2-ring',role:'img','aria-label':c.pct===null?'No cash on record yet':'Cash received '+pdMoney(c.received)+', pending '+pdMoney(c.pending)+': '+_pdv2ovPct(c.pct)+' received'});
  _pdv2ovSvg('circle',{cx:60,cy:60,r:R,class:'pdv2-ring-bg'},svg);
  if(c.pct!==null)_pdv2ovSvg('circle',{cx:60,cy:60,r:R,class:'pdv2-ring-v','stroke-dasharray':C.toFixed(2),'stroke-dashoffset':(C*(1-f)).toFixed(2),style:'--len:'+C.toFixed(2),'data-tip':'Received '+pdMoney(c.received)+' ('+_pdv2ovPct(f)+')'},svg);
  row.appendChild(svg);
  const t=_pdEl('div','pdv2-ring-t');
  t.appendChild(_pdEl('div','pdv2-big',c.pct===null?'-':_pdv2ovPct(f)));
  t.appendChild(_pdEl('div','pdv2-ov-note','of delivered COD received'));
  const kv=_pdEl('dl','pdv2-kv');
  [['Received (settled CPR)',pdMoney(c.received),'sold'],['Pending',pdMoney(c.pending),'pending']].forEach(a=>{const dt=_pdEl('dt','');const d=_pdEl('i','pdv2-dot pdv2-t-'+a[2]);dt.appendChild(d);dt.appendChild(document.createTextNode(a[0]));kv.appendChild(dt);kv.appendChild(_pdEl('dd','',a[1]));});
  t.appendChild(kv);row.appendChild(t);card.appendChild(row);
  card.appendChild(_pdEl('div','pdv2-ov-note','Pending = delivered cash-on-delivery parcels with no CPR, or on a CPR PostEx has not settled'+(c.overdue?' ('+c.overdue+' overdue)':'')+(c.noAmount?'; '+c.noAmount+' parcel(s) with no amount on record are not in these figures':'')+'. An expected figure, not PostEx\'s confirmed payment.'));
  return card;
}
function _pdv2ovLater(){
  const c=_pdEl('section','pdv2-ov-card pdv2-later');
  c.appendChild(_pdEl('h3','pdv2-ov-h','Coming in a later update'));
  c.appendChild(_pdEl('p','pdv2-ov-note','Owed to Babar after payments made, return on investment, units supplied and the computed return rate need data this page does not hold yet (a payments ledger and the supply list). They will appear here when that data exists; nothing is estimated in the meantime.'));
  return c;
}
// Count-up of the KPI values: once, on first paint, never under reduced motion. The final text is already in place, so nothing depends on this running.
function _pdv2ovCountUp(){
  if(_pdv2ovReduce()||typeof requestAnimationFrame!=='function')return;
  _pdv2ovRef.counters.forEach(c=>{
    if(!(c.to>0))return;
    const t0=Date.now(),fmt=v=>c.money?pdMoney(v):_pdv2ovFmt(v);
    const step=()=>{const k=Math.min(1,(Date.now()-t0)/900),e=1-Math.pow(1-k,3);c.el.textContent=fmt(c.to*e);if(k<1)requestAnimationFrame(step);else c.el.textContent=fmt(c.to);};
    step();
  });
}
// One shared tooltip for every [data-tip] in the tab: hover on a pointer, tap on touch. Text only.
function _pdv2ovTips(root){
  const tip=_pdEl('div','pdv2-tip');tip.setAttribute('role','tooltip');tip.setAttribute('hidden','');root.appendChild(tip);
  const hide=()=>tip.setAttribute('hidden','');
  const show=(el,e)=>{
    tip.textContent=el.getAttribute('data-tip');tip.removeAttribute('hidden');
    const r=root.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
    tip.style.left=Math.max(8,Math.min(x,r.width-8))+'px';tip.style.top=Math.max(0,y-12)+'px';
  };
  const find=e=>e.target&&e.target.closest?e.target.closest('[data-tip]'):null;
  root.addEventListener('pointermove',e=>{if(e.pointerType!=='mouse')return;const t=find(e);if(t)show(t,e);else hide();});
  root.addEventListener('pointerdown',e=>{const t=find(e);if(t&&e.pointerType!=='mouse')show(t,e);else if(!t)hide();});
  root.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')hide();}); // a finger lifting is not leaving: the tip stays until the next tap elsewhere or a scroll
  root.addEventListener('scroll',hide,true);
}
function _pdv2ovBuild(m){
  const root=_pdEl('div','pdv2-ov');
  const kp=_pdEl('div','pdv2-kpis');
  const rcNote=m.inReturn===null?'returned at PostEx: '+_pdv2ovFmt(m.returnedUnits)+' (receipts unreadable)':_pdv2ovFmt(m.backAtWarehouse)+' received back so far';
  kp.appendChild(_pdv2ovKpi({label:'In stock now',icon:'stock',tone:'stock',value:m.stock,sub:m.stock===null?'the Shopify snapshot could not be read':'on the shelf (Shopify)'}));
  kp.appendChild(_pdv2ovKpi({label:'Units sold',icon:'delivered',tone:'sold',value:m.sold,sub:'delivered, on a settled CPR ('+_pdv2ovFmt(m.soldParcels)+' parcels)',spark:m.spark.sold}));
  kp.appendChild(_pdv2ovKpi({label:'In return process',icon:'returns',tone:'return',value:m.inReturn,sub:rcNote}));
  kp.appendChild(_pdv2ovKpi({label:'In delivery',icon:'dispatched',tone:'transit',value:m.pipeline,sub:_pdv2ovFmt(m.unitsBy.dispatched)+' with the courier, '+_pdv2ovFmt(m.unitsBy.out)+' out for delivery'}));
  kp.appendChild(_pdv2ovKpi({label:'COD cash received',icon:'payments',tone:'cash',value:m.cash.received,money:true,sub:pdMoney(m.cash.pending)+' still pending'}));
  root.appendChild(kp);
  const g=_pdEl('div','pdv2-ov-grid');
  g.appendChild(_pdv2ovDonut(m));g.appendChild(_pdv2ovFunnel(m));g.appendChild(_pdv2ovWeekly(m));g.appendChild(_pdv2ovCash(m));
  root.appendChild(g);
  root.appendChild(_pdv2ovLater());
  _pdv2ovTips(root);
  return root;
}
// The tab. Gate (loading, errors) is the Parcels tab's own; the metrics and the node are rebuilt only when the signature changes.
function pdv2ovSection(){
  const sec=_pdEl('section','pd-panel pd-overview');
  const hd=_pdSecHead(sec,'Overview');
  if(!_pdGate(sec))return sec;
  const d=_pdPar.data;
  _pdSecInfo(sec,hd,'overview','Every figure is worked out from the parcels the Parcels tab already holds: nothing extra is read. Units are Babar units. Sold = delivered, on a CPR and settled, the same rule as the Statement. In return = returned at PostEx and not yet received at the warehouse. Cash is the expected net after PostEx fees (as on the Payments tab). Stock is the latest Shopify snapshot. Read '+pdAgeWords(_pdPar.at)+'.');
  const today=pdPktDay(),stock=pdv2ovStock(),rcOk=_pdRet.state==='ok',sig=_pdv2ovSig(today,stock,rcOk);
  if(_pdv2ov.sig!==sig||!_pdv2ov.node){
    const m=pdv2ovMetrics({parcels:d.parcels,today,stock,receipts:rcOk?{ok:true,map:_pdRet.map}:null});
    if(_pdv2ov.timer)clearTimeout(_pdv2ov.timer);
    _pdv2ovRef={dc:null,donut:null,segs:[],btns:[],counters:[]};
    _pdv2ov={sig,node:_pdv2ovBuild(m),metrics:m,sel:-1,timer:0};
    pdv2ovSelect(-1);
    _pdv2ovCountUp();
    const n=_pdv2ov.node;
    _pdv2ov.timer=setTimeout(()=>{n.classList.add('done');},1800); // the entrance animations have finished: a later repaint must not replay them
  }
  sec.appendChild(_pdv2ov.node);
  return sec;
}

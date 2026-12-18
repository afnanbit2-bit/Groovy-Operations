/* pdv2-restock (Dec 2026, Project Denim v2 phase 8): the Restock tab and the sales projection. DISPLAY AND DERIVED NUMBERS ONLY: no Firestore read or write, no collection, no rule.
   Inputs are what the Denim page already holds: the parcels (`_pdPar.data.parcels`, each with its items), the catalog variants (`pdCells`) and the stock snapshot (`_pd.snap.stock`).
   Classic script in the one shared scope: every global is pdv2rs* / _pdv2rs*. Two halves:
   1. PURE (no DOM, unit-tested in node): pdv2rsBuild and its helpers.
   2. RENDER (hand-written SVG, textContent only): pdv2rsSection, the detail sheet and its projection chart.
   DEFINITIONS (shown on the tab). SOLD = the Statement's rule (`pdStmtSold`): delivered, on a CPR and settled, dated by the CPR day. It trails the real sale by the days PostEx takes to settle,
   so velocity is a floor, never an overstatement. VELOCITY = units sold per day. Rate used for cover and the projection = units sold in the last 30 days / the days of history we have (at most 30).
   COVER = stock now / rate. STOCK-OUT DATE = today + floor(cover). SUGGESTED = ceil(rate x cover target - stock now), never below 0. PROJECTION = stock now - rate x days, never below 0.
   Why this is not js/shopify.js's restock: Inventory Intelligence judges ALL Groovy sales from Shopify order lines against a lead time per article (Needs Attention issues); the Denim deal's own
   definition of sold is the settled-parcel rule above, so the numbers here come from the parcels. The two are not forked formulas of one thing: they answer different questions on different data. */
const PDV2RS_TARGETS=[30,45,60,90],PDV2RS_TARGET_DEFAULT=45,PDV2RS_LOW_DAYS=30,PDV2RS_MIN_HISTORY=14,PDV2RS_HORIZON=30,PDV2RS_TARGET_KEY='groovy-pdv2-rs-target';
/* ── pure half ───────────────────────────────────────────────────────────────────────────────────────────────────── */
const _pdv2rsDayOk=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+'T00:00:00Z'));
function pdv2rsAddDays(day,n){
  if(!_pdv2rsDayOk(day))return'';
  return new Date(Date.parse(day+'T00:00:00Z')+Math.round(n)*86400000).toISOString().slice(0,10);
}
function pdv2rsDaysBetween(a,b){ // whole days from a to b (b later = positive); NaN when either is not a day
  if(!_pdv2rsDayOk(a)||!_pdv2rsDayOk(b))return NaN;
  return Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000);
}
const _pdv2rsNorm=s=>String(s==null?'':s).trim().toUpperCase();
const _pdv2rsNum=n=>{n=Number(n);return isFinite(n)?n:0;};
// One sold event per item of every sold parcel: {day,qty,pid,sku,size}. Not-sold parcels (in transit, returned, delivered but unsettled) give none.
function pdv2rsSoldEvents(parcels){
  const out=[];
  (parcels||[]).forEach(p=>{
    if(!p)return;
    const s=pdStmtSold(p);
    if(!s.sold||!_pdv2rsDayOk(s.day))return;
    (p.items||[]).forEach(i=>{const q=_pdv2rsNum(i.qty);if(q>0)out.push({day:s.day,qty:q,pid:String(i.pid||''),sku:String(i.sku||''),size:String(i.size||'')});});
  });
  return out;
}
// Units sold in the `win` days that end on `today` (inclusive). Days after today are ignored.
function pdv2rsUnitsIn(days,today,win){
  const from=pdv2rsAddDays(today,-(win-1));let n=0;
  (days||[]).forEach(e=>{if(e.day>=from&&e.day<=today)n+=e.qty;});
  return n;
}
// Days of history behind the figures: from the first sold day (any product) to today, inclusive. 0 when nothing was ever sold.
function pdv2rsHistoryDays(events,today){
  let first='';
  (events||[]).forEach(e=>{if(e.day<=today&&(!first||e.day<first))first=e.day;});
  if(!first)return{first:'',days:0};
  return{first,days:pdv2rsDaysBetween(first,today)+1};
}
// o = {stock:number|null, sold7, sold30, histDays, today, target}. Everything a row shows.
function pdv2rsRow(o){
  const hist=Math.max(0,Math.floor(_pdv2rsNum(o.histDays))),eff30=Math.max(1,Math.min(30,hist)),eff7=Math.max(1,Math.min(7,hist));
  const stock=typeof o.stock==='number'&&isFinite(o.stock)?o.stock:null,target=_pdv2rsNum(o.target)>0?_pdv2rsNum(o.target):PDV2RS_TARGET_DEFAULT;
  const sold30=_pdv2rsNum(o.sold30),sold7=_pdv2rsNum(o.sold7);
  const rate=hist>0?sold30/eff30:0,rate7=hist>0?sold7/eff7:0;
  const have=stock===null?0:Math.max(0,stock);
  let cover=null,outDay='';
  if(stock!==null&&stock<=0){cover=0;outDay=o.today;}
  else if(stock!==null&&rate>0){cover=stock/rate;outDay=pdv2rsAddDays(o.today,Math.floor(cover));}
  const suggested=rate>0?Math.max(0,Math.ceil(rate*target-have-1e-9)):0;
  const status=stock===null?'unknown':stock<=0?'out':(rate>0&&cover<PDV2RS_LOW_DAYS?'low':'ok');
  return{stock,sold7,sold30,rate,rate7,cover,outDay,suggested,status,target};
}
// The stock line of a variant: stock now minus rate x day, never below 0. Day 0..days.
function pdv2rsProjection(stock,rate,days){
  const s=Math.max(0,_pdv2rsNum(stock)),r=Math.max(0,_pdv2rsNum(rate)),out=[];
  for(let d=0;d<=days;d++)out.push(Math.max(0,s-r*d));
  return out;
}
// o = {products:[{productId,title,cells:[{label,variantId,sku,stock:number|null}]}], parcels, today, target}.
// Returns {rows,history,summary,unmatched}. Never throws on odd data. A sold item that matches no variant is counted in `unmatched` and never added to a row.
function pdv2rsBuild(o){
  const today=o&&o.today,target=_pdv2rsNum(o&&o.target)>0?_pdv2rsNum(o.target):PDV2RS_TARGET_DEFAULT;
  const events=pdv2rsSoldEvents(o&&o.parcels),hist=pdv2rsHistoryDays(events,today);
  const bySku={},bySize={},rows=[];
  ((o&&o.products)||[]).forEach(p=>{
    (p.cells||[]).forEach(c=>{
      const r={pid:String(p.productId),title:String(p.title||''),label:String(c.label==null?'':c.label),variantId:c.variantId,sku:String(c.sku||''),_ev:[]};
      rows.push(r);
      if(r.sku)bySku[_pdv2rsNorm(r.sku)]=r;
      // a size label made unique ("32 - Olive") still matches by its first part when that part is free
      const k=r.pid+'|'+_pdv2rsNorm(r.label.split(' - ')[0]);if(!bySize[k])bySize[k]=r;
    });
  });
  const unmatched={units:0,items:0};
  events.forEach(e=>{
    const r=(e.sku&&bySku[_pdv2rsNorm(e.sku)])||bySize[e.pid+'|'+_pdv2rsNorm(e.size)];
    if(r)r._ev.push(e);else{unmatched.units+=e.qty;unmatched.items++;}
  });
  const out=rows.map(r=>{
    const cell=((o.products||[]).filter(p=>String(p.productId)===r.pid)[0]||{cells:[]}).cells.filter(c=>c.variantId===r.variantId&&String(c.label)===r.label)[0];
    const m=pdv2rsRow({stock:cell?cell.stock:null,sold7:pdv2rsUnitsIn(r._ev,today,7),sold30:pdv2rsUnitsIn(r._ev,today,30),histDays:hist.days,today,target});
    return Object.assign({pid:r.pid,title:r.title,label:r.label,variantId:r.variantId,sku:r.sku},m);
  });
  const by={ok:0,low:0,out:0,unknown:0};let sug=0,demand=0,limited=0,known=0;
  out.forEach(r=>{by[r.status]++;sug+=r.suggested;demand+=r.rate*PDV2RS_HORIZON;if(r.stock!==null){known++;limited+=Math.min(Math.max(0,r.stock),r.rate*PDV2RS_HORIZON);}});
  const summary={variants:out.length,by,suggested:sug,expected:Math.round(demand),limited:Math.round(limited),limitedOf:known,horizon:PDV2RS_HORIZON,target,
    sold30:out.reduce((n,r)=>n+r.sold30,0),sold7:out.reduce((n,r)=>n+r.sold7,0)};
  const low=hist.days<PDV2RS_MIN_HISTORY;
  return{rows:out,history:{first:hist.first,days:hist.days,low,none:hist.days===0},summary,unmatched,target};
}
// Worst first: out of stock (with sales first), then low by days of cover.
function pdv2rsAttention(rows){
  return(rows||[]).filter(r=>r.status==='out'||r.status==='low').sort((a,b)=>{
    const ra=a.status==='out'?0:1,rb=b.status==='out'?0:1;
    if(ra!==rb)return ra-rb;
    if(a.status==='out')return b.sold30-a.sold30||(a.title<b.title?-1:a.title>b.title?1:0);
    return a.cover-b.cover;
  });
}
// The cover target the person chose: memory, then localStorage (this device only), else the default. Never a Firestore value.
let _pdv2rsTarget=0;
function pdv2rsTargetGet(){
  if(_pdv2rsTarget)return _pdv2rsTarget;
  let v=0;
  try{v=Number(localStorage.getItem(PDV2RS_TARGET_KEY));}catch(e){}
  _pdv2rsTarget=PDV2RS_TARGETS.indexOf(v)>=0?v:PDV2RS_TARGET_DEFAULT;
  return _pdv2rsTarget;
}
function pdv2rsTargetSet(n){
  n=Number(n);if(PDV2RS_TARGETS.indexOf(n)<0)return;
  _pdv2rsTarget=n;
  try{localStorage.setItem(PDV2RS_TARGET_KEY,String(n));}catch(e){}
  _pdv2rs.sig='';_pdPaint();
}
// Who may open this tab. Owners and the existing Denim audience now; Phase 6 narrows it to the restock login and Babar's master login here, in one place.
function pdv2rsCanSee(){return typeof pdCanSee==='function'&&pdCanSee();}
/* ── render half ─────────────────────────────────────────────────────────────────────────────────────────────────── */
let _pdv2rs={sig:'',node:null,model:null,all:false,timer:0};
const _pdv2rsWord={ok:'OK',low:'Low',out:'Out',unknown:'No stock data'};
const _pdv2rsU=n=>n+' unit'+(n===1?'':'s');
const _pdv2rsF1=n=>(Math.round(n*10)/10).toLocaleString('en-US');
function _pdv2rsCoverText(r){
  if(r.status==='unknown')return'stock unavailable';
  if(r.status==='out')return r.sold30>0?'Out of stock':'Out of stock, no recent sales';
  if(r.cover===null)return'no sales in the last 30 days';
  return Math.round(r.cover)+' day'+(Math.round(r.cover)===1?'':'s')+' of cover';
}
function _pdv2rsName(r){return r.title.split(' | ')[0].split(' - ')[0]+' '+r.label;}
function _pdv2rsRowLabel(r){
  return _pdv2rsName(r)+': '+(r.stock===null?'stock unavailable':r.stock+' in stock')+', '+_pdv2rsCoverText(r)+(r.suggested>0?', suggested order '+r.suggested:'')+'. Opens the details.';
}
function _pdv2rsKpi(label,tone,value,sub){
  const c=_pdEl('div','pdv2-kpi pdv2-t-'+tone);
  const top=_pdEl('div','pdv2-kpi-top');top.appendChild(_pdEl('span','pdv2-kpi-l',label));c.appendChild(top);
  c.appendChild(_pdEl('div','pdv2-kpi-v'+(value===null?' na':''),value===null?'Unavailable':String(value)));
  c.appendChild(_pdEl('div','pdv2-kpi-s',sub));return c;
}
function _pdv2rsSummaryCard(m){
  const s=m.summary,h=m.history;
  const card=_pdv2ovCard('Sales projection','next '+s.horizon+' days','pdv2-rs-sum');
  if(h.none){card.appendChild(_pdEl('p','pdv2-rs-note','No settled sales yet, so there is no sales pace to project. Stock is shown; cover and reorder numbers appear once sales settle.'));return card;}
  const big=_pdEl('div','pdv2-rs-big');big.appendChild(_pdEl('b','',_pdv2rsU(s.expected)));big.appendChild(_pdEl('span','',' expected to sell in the next '+s.horizon+' days'));card.appendChild(big);
  card.appendChild(_pdEl('p','pdv2-rs-note',s.limitedOf>0&&s.limited<s.expected?'Stock on hand limits that to about '+_pdv2rsU(s.limited)+': the rest would sell only if restocked in time.':'Stock on hand covers the whole figure.'));
  const how=_pdEl('p','pdv2-rs-note');
  how.appendChild(_pdEl('b','','How it is worked out. '));
  how.appendChild(document.createTextNode('For every size: units sold in the last 30 days / '+Math.min(30,h.days)+' day'+(Math.min(30,h.days)===1?'':'s')+' of history, times '+s.horizon+' days, added up. The pace stays flat: no growth, seasonality, promotions or returns are assumed.'));
  card.appendChild(how);
  if(h.low)card.appendChild(_pdEl('p','pdv2-rs-warn','Only '+h.days+' day'+(h.days===1?'':'s')+' of sales history (since '+_pdv2ovDay(h.first)+'): under '+PDV2RS_MIN_HISTORY+' days, so treat every figure as rough.'));
  return card;
}
function _pdv2rsTargetControl(){
  const w=_pdEl('div','pdv2-rs-ctl');
  const l=_pdEl('label','',"Cover target");l.setAttribute('for','pdv2-rs-target');w.appendChild(l);
  const sel=_pdEl('select','pdv2-rs-sel');sel.id='pdv2-rs-target';
  PDV2RS_TARGETS.forEach(n=>{const o=_pdEl('option','',n+' days');o.value=String(n);if(n===pdv2rsTargetGet())o.selected=true;sel.appendChild(o);});
  sel.addEventListener('change',()=>pdv2rsTargetSet(sel.value));
  w.appendChild(sel);
  w.appendChild(_pdEl('small','','How many days of sales a reorder should cover. Kept on this device only.'));
  return w;
}
function _pdv2rsList(m){
  const card=_pdv2ovCard('Low stock','sorted by days of cover','pdv2-rs-listcard');
  const att=pdv2rsAttention(m.rows),show=_pdv2rs.all?att:att.slice(0,12);
  if(!att.length){card.appendChild(_pdEl('p','pdv2-rs-note',m.history.none?'Nothing is out of stock. Low-stock alerts need sales history.':'Nothing is low or out of stock right now.'));return card;}
  const ul=_pdEl('div','pdv2-rs-list');
  show.forEach(r=>{
    const b=_pdEl('button','pdv2-rs-row pdv2-rs-s-'+r.status);b.setAttribute('type','button');b.setAttribute('aria-label',_pdv2rsRowLabel(r));
    b.appendChild(_pdEl('span','pdv2-rs-stk',r.stock===null?'-':String(r.stock)));
    const mid=_pdEl('span','pdv2-rs-mid');mid.appendChild(_pdEl('b','',_pdv2rsName(r)));
    mid.appendChild(_pdEl('span','',_pdv2rsCoverText(r)+' · '+_pdv2rsF1(r.rate*7)+'/week'));b.appendChild(mid);
    const rt=_pdEl('span','pdv2-rs-sug');rt.appendChild(_pdEl('b','',r.suggested>0?'+'+r.suggested:'-'));rt.appendChild(_pdEl('small','',r.suggested>0?'suggested':'no pace'));b.appendChild(rt);
    b.addEventListener('click',()=>pdv2rsOpen(r,m));ul.appendChild(b);
  });
  card.appendChild(ul);
  if(att.length>12){
    const t=_pdEl('button','pd-btn pdv2-rs-more',_pdv2rs.all?'Show fewer':'Show all '+att.length);t.setAttribute('type','button');t.setAttribute('aria-expanded',_pdv2rs.all?'true':'false');
    t.addEventListener('click',()=>{_pdv2rs.all=!_pdv2rs.all;_pdv2rs.sig='';_pdPaint();});card.appendChild(t);
  }
  return card;
}
function _pdv2rsHeat(m){
  const card=_pdv2ovCard('Stock by size','tap a cell','pdv2-rs-heatcard');
  const sizes=[],seen={};
  m.rows.forEach(r=>{const k=r.label;if(!seen[k]){seen[k]=1;sizes.push(k);}});
  sizes.sort(pdSizeCompare);
  const prods=[],pseen={};m.rows.forEach(r=>{if(!pseen[r.pid]){pseen[r.pid]=1;prods.push(r.pid);}});
  if(!prods.length){card.appendChild(_pdEl('p','pdv2-rs-note','No products to show.'));return card;}
  const wrap=_pdEl('div','pdv2-rs-hwrap');
  const t=_pdEl('table','pdv2-rs-heat');
  t.appendChild(_pdEl('caption','pdv2-sr','Stock on hand by product and size. Each cell opens the size details.'));
  const hr=_pdEl('tr');hr.appendChild(_pdEl('th','', 'Product')).setAttribute('scope','col');
  sizes.forEach(s=>{const th=_pdEl('th','',s);th.setAttribute('scope','col');hr.appendChild(th);});
  const hd=_pdEl('thead');hd.appendChild(hr);t.appendChild(hd);
  const tb=_pdEl('tbody');
  prods.forEach(pid=>{
    const rs=m.rows.filter(r=>r.pid===pid),tr=_pdEl('tr');
    const th=_pdEl('th','',rs[0].title.split(' | ')[0]);th.setAttribute('scope','row');th.title=rs[0].title;tr.appendChild(th);
    sizes.forEach(s=>{
      const r=rs.filter(x=>x.label===s)[0],td=_pdEl('td');
      if(!r){td.appendChild(_pdEl('span','pdv2-rs-none','·'));tr.appendChild(td);return;}
      const b=_pdEl('button','pdv2-rs-cell pdv2-rs-s-'+r.status);b.setAttribute('type','button');b.setAttribute('aria-label',_pdv2rsRowLabel(r)+' Status '+_pdv2rsWord[r.status]+'.');
      b.setAttribute('data-tip',_pdv2rsName(r)+': '+(r.stock===null?'stock unavailable':r.stock+' in stock')+' · '+_pdv2rsCoverText(r));
      b.appendChild(_pdEl('b','',r.stock===null?'-':String(r.stock)));
      if(r.status==='low'||r.status==='out')b.appendChild(_pdEl('i','',r.status));
      b.addEventListener('click',()=>pdv2rsOpen(r,m));td.appendChild(b);tr.appendChild(td);
    });
    tb.appendChild(tr);
  });
  t.appendChild(tb);wrap.appendChild(t);card.appendChild(wrap);
  const lg=_pdEl('div','pdv2-rs-lg');
  [['ok','OK: '+PDV2RS_LOW_DAYS+'+ days of cover, or no recent sales'],['low','Low: under '+PDV2RS_LOW_DAYS+' days of cover'],['out','Out of stock']].forEach(a=>{
    const s=_pdEl('span','pdv2-rs-s-'+a[0]);s.appendChild(_pdEl('i','pdv2-dot'));s.appendChild(document.createTextNode(a[1]));lg.appendChild(s);});
  card.appendChild(lg);
  return card;
}
const _pdv2rsCols=['--pdv2-red','--pdv2-orange','--pdv2-indigo','--pdv2-teal'];
function _pdv2rsOverview(m){ // the depletion lines of the four tightest sizes, 60 days ahead
  const card=_pdv2ovCard('Projected stock-out','next 60 days','pdv2-rs-ovcard');
  const top=pdv2rsAttention(m.rows).filter(r=>r.rate>0&&r.stock>0).slice(0,4);
  if(!top.length){card.appendChild(_pdEl('p','pdv2-rs-note',m.history.none?'Needs sales history.':'No size with stock is running down inside the window.'));return card;}
  const H=60,W=340,HT=150,mx=Math.max.apply(null,top.map(r=>r.stock).concat([4])),xs=d=>30+d/H*300,ys=v=>130-v/mx*115;
  const svg=_pdv2ovSvg('svg',{viewBox:'0 0 '+W+' '+HT,class:'pdv2-rs-svg',role:'img','aria-label':'Projected depletion of the tightest sizes: '+top.map(r=>_pdv2rsName(r)+' out in about '+Math.round(r.cover)+' days').join('; ')});
  [0,.5,1].forEach(f=>{_pdv2ovSvg('line',{class:'pdv2-ax',x1:30,x2:335,y1:ys(mx*f),y2:ys(mx*f)},svg);_pdv2ovText('text','pdv2-axt',String(Math.round(mx*f)),{x:0,y:ys(mx*f)+3},svg);});
  [0,14,30,60].forEach(d=>svg.appendChild(_pdv2ovText('text','pdv2-axt',d+'d',{x:xs(d),y:146,'text-anchor':'middle'})));
  top.forEach((r,i)=>{
    const dz=Math.min(H,r.cover),end=r.stock-r.rate*dz;
    const pts=[[0,r.stock],[dz,Math.max(0,end)],[H,Math.max(0,r.stock-r.rate*H)]].map(p=>xs(p[0]).toFixed(1)+','+ys(p[1]).toFixed(1)).join(' ');
    const ln=_pdv2ovSvg('polyline',{points:pts,class:'pdv2-rs-ln',pathLength:100,fill:'none',stroke:'var('+_pdv2rsCols[i]+')','data-tip':_pdv2rsName(r)+': out in about '+Math.round(r.cover)+' days ('+_pdv2ovDay(r.outDay)+')'},svg);
    ln.style.animationDelay=(i*120)+'ms';
  });
  card.appendChild(svg);
  const lg=_pdEl('div','pdv2-rs-lg');
  top.forEach((r,i)=>{const s=_pdEl('span','');const d=_pdEl('i','pdv2-dot');d.style.setProperty('--c','var('+_pdv2rsCols[i]+')');s.appendChild(d);s.appendChild(document.createTextNode(_pdv2rsName(r)));lg.appendChild(s);});
  card.appendChild(lg);
  card.appendChild(_pdEl('p','pdv2-rs-note','Assumes sales continue at the last-30-day pace of each size.'));
  return card;
}
function _pdv2rsBanners(sec,m,stockOk){
  if(!stockOk)sec.appendChild(_pdEl('div','pdv2-rs-warn','The Shopify stock snapshot could not be read, so stock, cover and reorder numbers are unavailable (never shown as 0).'));
  if(m.history.low&&!m.history.none)sec.appendChild(_pdEl('div','pdv2-rs-warn','Only '+m.history.days+' day'+(m.history.days===1?'':'s')+' of settled sales so far (since '+_pdv2ovDay(m.history.first)+'). Paces and suggestions are rough until there are at least '+PDV2RS_MIN_HISTORY+' days.'));
  if(m.unmatched.units>0)sec.appendChild(_pdEl('div','pdv2-rs-note','Not counted in any size: '+_pdv2rsU(m.unmatched.units)+' sold ('+m.unmatched.items+' line'+(m.unmatched.items===1?'':'s')+') that match no size in the catalog.'));
}
function _pdv2rsBuildNode(m,stockOk){
  const root=_pdEl('div','pdv2-ov pdv2rs');
  const s=m.summary;
  _pdv2rsBanners(root,m,stockOk);
  const kp=_pdEl('div','pdv2-kpis');
  kp.appendChild(_pdv2rsKpi('Need restocking','return',stockOk?s.by.low+s.by.out:null,stockOk?s.by.low+' low, '+s.by.out+' out of stock':'stock unavailable'));
  kp.appendChild(_pdv2rsKpi('Suggested to order','stock',stockOk&&!m.history.none?s.suggested:null,m.history.none?'needs sales history':'units, to cover '+m.target+' days'));
  kp.appendChild(_pdv2rsKpi('Sold, last 30 days','sold',s.sold30,'units (last 7 days: '+s.sold7+')'));
  kp.appendChild(_pdv2rsKpi('Expected, next 30 days','transit',m.history.none?null:s.expected,m.history.none?'needs sales history':'units at the current pace'));
  root.appendChild(kp);
  const top=_pdEl('div','pdv2-ov-grid');top.appendChild(_pdv2rsSummaryCard(m));
  const cc=_pdv2ovCard('Settings','this device only','pdv2-rs-setcard');cc.appendChild(_pdv2rsTargetControl());
  const def=_pdEl('p','pdv2-rs-note');def.appendChild(_pdEl('b','','Sold '));
  def.appendChild(document.createTextNode('= delivered, on a CPR and settled (the Statement rule), dated by the CPR day. It trails the real sale by the days PostEx takes to settle, so paces are a floor. Cover = stock / pace. Suggested = pace x target - stock.'));
  cc.appendChild(def);top.appendChild(cc);root.appendChild(top);
  const g=_pdEl('div','pdv2-ov-grid');g.appendChild(_pdv2rsList(m));g.appendChild(_pdv2rsOverview(m));root.appendChild(g);
  root.appendChild(_pdv2rsHeat(m));
  _pdv2ovTips(root);
  return root;
}
// The model from what the page holds. products = active registry products found in the catalog.
function _pdv2rsModel(){
  const active=_pd.reg.rows.filter(r=>r.active!==false),byId={};
  (_pd.cat.products||[]).forEach(p=>{byId[p.productId]=p;});
  const stock=_pd.snap.state==='ok'&&_pd.snap.stock?_pd.snap.stock:null;
  const products=active.map(r=>byId[String(r.productId)]).filter(Boolean).map(p=>({productId:p.productId,title:p.title,cells:pdCells(p,stock)}));
  return{stockOk:!!stock,m:pdv2rsBuild({products,parcels:_pdPar.data.parcels,today:pdPktDay(),target:pdv2rsTargetGet()})};
}
function pdv2rsSection(){
  const sec=_pdEl('section','pd-panel pd-restock');
  const hd=_pdSecHead(sec,'Restock');
  if(!_pdGate(sec))return sec;
  _pdSecInfo(sec,hd,'restock','Which sizes are running low, how many days of cover they have and what to reorder. Everything is worked out from data this page already holds: nothing extra is read and nothing is written. Sold = delivered, on a CPR and settled, the same rule as the Statement. Read '+pdAgeWords(_pdPar.at)+'.');
  const x=_pdv2rsModel(),m=x.m;
  const sig=[_pdPar.gen,_pdPar.at,m.target,x.stockOk?1:0,_pdv2rs.all?1:0,m.rows.map(r=>r.pid+r.label+':'+r.stock+':'+r.sold30+':'+r.sold7).join(',')].join('|');
  if(_pdv2rs.sig!==sig||!_pdv2rs.node){
    if(_pdv2rs.timer)clearTimeout(_pdv2rs.timer);
    const n=_pdv2rsBuildNode(m,x.stockOk);
    _pdv2rs={sig,node:n,model:m,all:_pdv2rs.all,timer:0};
    _pdv2rs.timer=setTimeout(()=>{n.classList.add('done');},1800);
  }
  sec.appendChild(_pdv2rs.node);
  return sec;
}
/* ── detail sheet: the projection chart of one size ───────────────────────────────────────────────────────────────── */
function _pdv2rsChart(r,m){
  const target=m.target,H=Math.max(60,target),W=340,HT=190,L=34,R=330,T=14,B=160;
  const have=Math.max(0,r.stock||0),after=have+r.suggested;
  const mx=Math.max(4,have,after,r.rate*target);
  const xs=d=>L+d/H*(R-L),ys=v=>B-v/mx*(B-T);
  const svg=_pdv2ovSvg('svg',{viewBox:'0 0 '+W+' '+HT,class:'pdv2-rs-svg pdv2-rs-big-svg',role:'img','aria-label':'Projected stock of '+_pdv2rsName(r)+' over the next '+H+' days at '+_pdv2rsF1(r.rate)+' units a day'+(r.status==='out'||r.cover===null?'':', running out around '+_pdv2ovDay(r.outDay))});
  [0,.5,1].forEach(f=>{_pdv2ovSvg('line',{class:'pdv2-ax',x1:L,x2:R,y1:ys(mx*f),y2:ys(mx*f)},svg);_pdv2ovText('text','pdv2-axt',String(Math.round(mx*f)),{x:0,y:ys(mx*f)+3},svg);});
  const ticks=[0,14,30,45,60,90].filter(d=>d<=H);
  ticks.forEach(d=>svg.appendChild(_pdv2ovText('text','pdv2-axt',d+'d',{x:xs(d),y:B+16,'text-anchor':'middle'})));
  // the cover target
  _pdv2ovSvg('line',{class:'pdv2-rs-tgt',x1:xs(target),x2:xs(target),y1:T,y2:B},svg);
  svg.appendChild(_pdv2ovText('text','pdv2-rs-tgt-t','target '+target+'d',{x:xs(target)-3,y:T+9,'text-anchor':'end'}));
  const series=pdv2rsProjection(r.stock,r.rate,H);
  const pts=series.map((v,d)=>xs(d).toFixed(1)+','+ys(v).toFixed(1));
  // area under the line
  _pdv2ovSvg('polygon',{class:'pdv2-rs-area',points:xs(0).toFixed(1)+','+B+' '+pts.join(' ')+' '+xs(H).toFixed(1)+','+B},svg);
  if(r.suggested>0&&r.rate>0){ // what the line would be if the suggested quantity arrived today
    const s2=pdv2rsProjection(after,r.rate,H);
    _pdv2ovSvg('polyline',{class:'pdv2-rs-ln2',points:s2.map((v,d)=>xs(d).toFixed(1)+','+ys(v).toFixed(1)).join(' '),fill:'none'},svg);
  }
  _pdv2ovSvg('polyline',{class:'pdv2-rs-ln pdv2-rs-lnmain',points:pts.join(' '),pathLength:100,fill:'none'},svg);
  if(r.rate>0&&r.stock>0&&r.cover<=H){
    _pdv2ovSvg('circle',{class:'pdv2-rs-dot',cx:xs(r.cover).toFixed(1),cy:ys(0).toFixed(1),r:4.5},svg);
    svg.appendChild(_pdv2ovText('text','pdv2-rs-dot-t','out '+_pdv2ovDay(r.outDay),{x:Math.min(xs(r.cover),R-4).toFixed(1),y:B-8,'text-anchor':xs(r.cover)>R-50?'end':'middle'}));
  }
  // hover / tap columns every 5 days
  for(let d=0;d<=H;d+=5){
    const x0=xs(d)-(R-L)/H*2.5;
    _pdv2ovSvg('rect',{class:'pdv2-hit',x:Math.max(L,x0).toFixed(1),y:T,width:((R-L)/H*5).toFixed(1),height:B-T,'data-tip':'Day '+d+' ('+_pdv2ovDay(pdv2rsAddDays(pdPktDay(),d))+'): about '+Math.round(series[d])+' in stock'+(r.suggested>0&&r.rate>0?', '+Math.round(pdv2rsProjection(after,r.rate,H)[d])+' if the suggested '+r.suggested+' arrived today':'')},svg);
  }
  return svg;
}
function pdv2rsOpen(r,m){
  const body=_pdEl('div','pdv2-rs-sheet');
  const hd=_pdEl('div','pdv2-rs-sh');
  hd.appendChild(_pdEl('span','pdv2-rs-chip pdv2-rs-s-'+r.status,_pdv2rsWord[r.status]));
  hd.appendChild(_pdEl('span','pdv2-rs-sk',r.sku?'SKU '+r.sku:'No SKU'));body.appendChild(hd);
  const kv=_pdEl('dl','pdv2-kv');
  const add=(k,v)=>{kv.appendChild(_pdEl('dt','',k));kv.appendChild(_pdEl('dd','',v));};
  add('Stock now',r.stock===null?'unavailable':r.stock<0?r.stock+' (oversold)':String(r.stock));
  add('Sold, last 30 days',_pdv2rsU(r.sold30));add('Sold, last 7 days',_pdv2rsU(r.sold7));
  add('Pace used (30-day)',m.history.none?'no sales yet':_pdv2rsF1(r.rate)+' a day ('+_pdv2rsF1(r.rate*7)+' a week)');
  add('Pace, last 7 days',m.history.none?'no sales yet':_pdv2rsF1(r.rate7)+' a day');
  add('Days of cover',r.status==='unknown'?'unavailable':r.cover===null?'no pace to judge by':_pdv2rsF1(r.cover)+' days');
  add('Projected stock-out',r.outDay?(r.status==='out'?'now':_pdv2ovDay(r.outDay)):'none projected');
  add('Cover target',m.target+' days');
  add('Suggested order',r.suggested>0?_pdv2rsU(r.suggested):r.rate>0?'none needed':'none: no sales pace yet');
  body.appendChild(kv);
  body.appendChild(_pdEl('div','pdv2-rs-ch',null));
  const wrap=body.lastChild;wrap.appendChild(_pdv2rsChart(r,m));
  _pdv2ovSr(body,_pdv2rsSeries(r,m));
  const lg=_pdEl('div','pdv2-rs-lg');
  [['pdv2-rs-k1','Projected stock'],['pdv2-rs-k2','If the suggested quantity arrived today'],['pdv2-rs-k3','Cover target']].forEach(a=>{const s=_pdEl('span');s.appendChild(_pdEl('i','pdv2-rs-key '+a[0]));s.appendChild(document.createTextNode(a[1]));lg.appendChild(s);});
  body.appendChild(lg);
  const nt=m.history.low&&!m.history.none?'Only '+m.history.days+' days of history: rough. ':'';
  body.appendChild(_pdEl('p','pdv2-rs-note',nt+'The line assumes the 30-day pace continues unchanged. It is a projection, not a forecast: promotions, seasons and returns are not modelled.'));
  _pdv2ovTips(wrap);
  pdv2SheetOpen(_pdv2rsName(r),body,true);
}
function _pdv2rsSeries(r,m){ // the chart's text alternative
  const rows=[_pdv2rsName(r)+': '+(r.stock===null?'stock unavailable':r.stock+' now')];
  if(r.rate>0&&r.stock!==null){[7,14,30,45,60].forEach(d=>rows.push('In '+d+' days: about '+Math.round(Math.max(0,r.stock-r.rate*d))));}
  return rows;
}

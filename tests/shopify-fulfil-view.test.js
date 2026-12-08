/* Inventory Intel for the FULFILMENT role (Umair), Phase D (D15 / D16). Units only: revenue, stock at selling price, cash tied up, rupees at
   stake, the average selling price, revenue charts and shares, the Weekly Close, Advanced and Ignored views and every write to the shared
   ignore / type / season list are hidden. ONE predicate (_siMoneyHidden) decides; _siPKR, the one money formatter, can only print an em dash
   for a hidden role. The owner / Mustafa / CSR lead / Marketing lead views are held byte for byte against digests captured from the pre-change
   file (9bc7e78). The clock is pinned to 2026-08-31 and the checks DRIVE the real renderers over a fixture with real issues in every band.
   Each "break" mutates the source and requires the named check to FAIL. On-screen redaction only: shopify_* is readable by every signed-in user. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto');
const harness=require('./harness');
const {suite}=harness;
const J=JSON.stringify;
const SRC=fs.readFileSync(path.join(__dirname,'../js/shopify.js'),'utf8');
const SHARED=fs.readFileSync(path.join(__dirname,'../js/shared.js'),'utf8');

const SESS={
  umair:{uid:'u9',u:'umair',name:'Umair',role:'fulfillment'},
  owner:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
  mustafa:{uid:'u2',u:'mustafa',name:'Mustafa',role:'manager'},
  csr:{uid:'u3',u:'sami',name:'Sami',role:'csr_lead'},
  mkt:{uid:'u4',u:'daniyal',name:'Daniyal',role:'creator_content_ops_lead'}
};
const PIN_MS=Date.parse('2026-08-31T12:00:00+05:00');
let PIN_CLOCK=true;   // the clock-pin break below switches it off: the digests must then fail
function load(src,sess,extra){
  const store={},calls={setDoc:0};
  const a=harness.loadApp({files:[],session:sess,
    globals:Object.assign({localStorage:{getItem:k=>store[k]==null?null:store[k],setItem(k,v){store[k]=String(v);},removeItem(k){delete store[k];}},
      getDocs:()=>Promise.resolve({forEach(){}}),getDoc:()=>Promise.resolve({exists:()=>false}),setDoc:()=>{calls.setDoc++;return Promise.resolve();}},extra||{})});
  vm.runInContext(src,a.ctx,{filename:'shopify.js'});
  /* Pin the page's own clock. _siDaysAgo (js/shopify.js) reads new Date(), and it draws "live Nd" and "189d", so a fixture that pins only
     _siPktDate gives a different page every day (found by the round-2 review: 38 scenarios moved at 05:00 UTC). No-argument construction
     and Date.now() answer 2026-08-31 12:00 PKT; a Date built from an argument is the real thing. */
  if(PIN_CLOCK){const Real=a.ctx.Date;
    a.ctx.Date=class extends Real{constructor(...x){if(x.length===0)super(PIN_MS);else super(...x);}static now(){return PIN_MS;}};}
  a.calls=calls;
  return a;
}
/* FIXTURE (today 2026-08-31, price 1000 a unit): the Needs Attention fixture, so every band and reason exists:
   R1..R10 run out (critical), A1 (act), O1 stock-out (critical, with a sales-loss estimate), V1 overstock, D1 / D2 dead, F1 demand drop,
   T1 voided units (data check), H a size hole, N1 too new. One weekly close and the snapshots carry real figures, so every money path has input. */
function fixture(a){
  const R=c=>a.run(c);
  R('_siPktDate=function(off){return _siAxDayStr(_siAxDayNum("2026-08-31")+(off||0));}');
  const dn=R('_siAxDayNum("2026-06-01")'),last=R('_siAxDayNum("2026-08-31")'),ds=n=>R('_siAxDayStr('+n+')');
  const days=[],D={};for(let n=dn;n<=last;n++){days.push(n);D[n]=ds(n);}
  const items=[],prods=[],defs=[];
  const li=(sku,q,day,st)=>({sku,quantity:q,price:1000,order_created_at:day+'T12:00:00+05:00',financial_status:st||'paid'});
  const prod=(c,size,pub)=>({_id:c+'-'+size,sku:c+'-'+size,product_title:'Art '+c,color:'Blue',size,product_type:'Tees',status:'active',price:1000,published_at:pub===''?'':'2025-01-01T10:00:00+05:00'});
  const art=(c,o)=>{
    const sizes=o.sizes||{M:1};
    Object.keys(sizes).forEach(sz=>{prods.push(prod(c,sz));
      days.forEach(n=>{const q=o.daily(n,sz);if(q>0)items.push(li(c+'-'+sz,q,D[n]));});
      defs.push([c,sz,o.stock]);});
  };
  prods.push(prod('GF','M'));items.push(li('GF-M',10,'2026-06-01'));
  // a tip line (every sale under Rs 1): the data-quality note about it quotes a price floor
  prods.push(Object.assign(prod('TIPQ','TG'),{product_title:'Tip',price:0.01}));items.push({sku:'TIPQ-TG',quantity:100,price:0.01,order_created_at:'2026-08-30T12:00:00+05:00',financial_status:'paid'});
  for(let k=1;k<=10;k++)art('R'+k,{daily:()=>3+k,stock:()=>28});
  art('A1',{daily:()=>4,stock:()=>60});
  const aug20=R('_siAxDayNum("2026-08-20")'),aug21=R('_siAxDayNum("2026-08-21")');
  art('O1',{daily:n=>n<=aug20?4:0,stock:n=>n<aug21?50:0});
  art('V1',{daily:n=>n%2===0?1:0,stock:()=>400});
  const jun10=R('_siAxDayNum("2026-06-10")');
  art('D1',{daily:n=>n===jun10?10:0,stock:()=>40});
  art('D2',{daily:n=>n===jun10?10:0,stock:()=>200});
  const jul7=R('_siAxDayNum("2026-07-07")'),aug4=R('_siAxDayNum("2026-08-04")');
  art('F1',{daily:n=>n<jul7?0:(n<aug4?6:2),stock:()=>300});
  art('T1',{daily:()=>1,stock:()=>100});items.push(li('T1-M',12,'2026-07-01','voided'));
  art('H',{sizes:{S:1,M:1,L:1},daily:(n,sz)=>sz==='S'?2:1,stock:(n,sz)=>sz==='S'?0:100});
  prods.push(prod('N1','M',''));items.push(li('N1-M',3,'2026-08-20'));defs.push(['N1','M',()=>500]);
  const base=R('_siAxDayNum("2026-08-01")'),snaps=[];
  for(let k=0;k<31;k++){const n=base+k,it={};let i=0;defs.forEach(([c,sz,fn])=>{it['i'+(i++)]={sku:c+'-'+sz,available:fn(n,sz),inventory_item_id:'i'+i,variant_id:c+'-'+sz};});snaps.push({date:ds(n),items:it});}
  const closes=[{week_ending:'2026-08-29',total_revenue:123456,total_units:700,top_sku:{sku:'R10-M',quantity:50},top_category:{name:'Tees',revenue:99999}}];
  R('_siProducts='+J(prods)+';_siLineItems='+J(items)+';_siOrders=[];_siWeeklyCloses='+J(closes)+';_siHist=_siAxBuildHistory('+J(snaps)+');_siHistState="ok";_siSnapshot='+J(snaps[30])+';_siPrevSnapshot='+J(snaps[23])+';_siAxCache=null;_siNaMemo=null;_siLoaded=true;_siMetaState="ok"');
}
// The money words: a figure, a currency, or a name of a sales-value measure. Case-sensitive "Rs" so the class name rs never matches.
const MONEY=/PKR|₨|\bRs[ .\d]|[Rr]evenue|selling price|[Cc]ash tied|Cash Tied|Cash Freed|[Ii]nventory [Vv]alue|[Ss]tock value|worth|unit price|[Rr]upee|at stake|average (selling )?price/;
const hits=h=>{const m=MONEY.exec(String(h));return m?m[0]:null;};

// Every renderer the role could reach, in every state. Returns {scenario name: html}.
function snap(a){
  const R=c=>a.run(c),out={};
  const reset='_siNaSel="";_siNaBand="";_siNaFilter="all";_siAxOvSit="";_siAxOvTile="reorder";_siAxModeSel="overview";_siAxSel="";_siAxCmp=[];_siAxMetric="units_week";_siAxBasis="calendar";_siAxBucket="week";_siAxWin="all";_siAxPrev=false;_siAxQuery="";_siAxPfSort="demand";_siAxPfCls="";_siAxPfCat="";_siAxPfSeason="";_siAxPfAll=false;_siAxPfConcAll=false;_siAxMsg="";';
  const sec=(name,s,sub,pre)=>{R(reset+'_siSection='+J(s)+';_siSub='+J(sub||'')+';'+(pre||''));out[name]=R('_siRenderSection(_siComputeMetrics(),_siComputeSkuTable())');};
  sec('today','today','');
  sec('today / weekly','today','weekly');sec('today / ignored','today','ignored');sec('today / advanced','today','advanced');
  sec('articles / type & season','articles','typeseason');
  sec('attention','attention','');
  ['urgent','saleloss','returns','overstock','dead','demand','cash'].forEach(f=>sec('attention filter '+f,'attention','','_siNaFilter='+J(f)+';'));
  ['critical','act','watch'].forEach(b=>sec('attention band '+b,'attention','','_siNaBand='+J(b)+';_siNaShow={critical:true,act:true,watch:true};_siNaWatchOpen=true;'));
  ['R10','R1','A1','O1','V1','D1','D2','F1','T1','H'].forEach(c=>sec('attention detail '+c,'attention','','_siNaSel='+J(c)+';'));
  ['reorder','risk','stuck','winner'].forEach(t=>{
    sec('articles overview '+t,'articles','','_siAxOvTile='+J(t)+';_siAxOvAll=true;');
    const first=R('(()=>{try{const l=_siAxOvList().list;return l.length?l[0].a.code:""}catch(e){return""}})()');
    if(first)sec('overview situation '+t+' '+first,'articles','','_siAxOvTile='+J(t)+';_siAxOvSit='+J(first)+';');
  });
  sec('portfolio','articles','','_siAxModeSel="portfolio";_siAxPfAll=true;_siAxPfConcAll=true;');
  ['demand','cover','value','units'].forEach(k=>sec('portfolio order by '+k,'articles','','_siAxModeSel="portfolio";_siAxPfSort='+J(k)+';'));
  sec('search (nothing picked)','articles','','_siAxModeSel="search";');
  sec('search results','articles','','_siAxModeSel="search";_siAxQuery="R1";');
  ['R10','O1','V1','D2','F1','H','T1','N1'].forEach(c=>{
    sec('article '+c,'articles','','_siAxModeSel="search";_siAxSel='+J(c)+';');
    sec('article '+c+' by month','articles','','_siAxModeSel="search";_siAxSel='+J(c)+';_siAxBucket="month";');
  });
  const metrics=R('Object.keys(_SI_AX_METRICS)');
  sec('compare (nothing picked)','articles','','_siAxModeSel="compare";');
  sec('compare one','articles','','_siAxModeSel="compare";_siAxCmp=["R10"];');
  metrics.forEach(m=>['calendar','launch'].forEach(b=>sec('compare '+m+' '+b,'articles','','_siAxModeSel="compare";_siAxCmp=["R10","O1","V1"];_siAxMetric='+J(m)+';_siAxBasis='+J(b)+';')));
  ['winter','months'].forEach(w=>[false,true].forEach(p=>sec('compare window '+w+(p?' + previous year':''),'articles','','_siAxModeSel="compare";_siAxCmp=["R10","D2"];_siAxWin='+J(w)+';_siAxPrev='+p+';')));
  sec('compare months revenue state','articles','','_siAxModeSel="compare";_siAxCmp=["R10","D2"];_siAxWin="months";_siAxMetric="revenue_month";');
  sec('sku table','skutable','');
  sec('sku table (a selection)','skutable','','_siSkuSelected=new Set(["R10-M","O1-M"]);');
  // whole-page and chrome pieces
  ['today','attention','articles','skutable'].forEach(s=>{R('_siSection='+J(s)+';_siSub=""');out['tab bar '+s]=R('_siTabBar()');});
  R('_siSection="today";_siSub=""');
  out['rail']=R('_siTkRailHtml()');
  out['restock card']=R('_siRestockCardHtml()');
  out['overview tiles']=R('_siOverviewAttnTiles()');
  out['ignore button']=R('_siIgBtnHtml("R10","si-na-ig")+_siIgBtnHtml("O1")');
  out['season control']=R('_siSeasonCtlHtml("R10")');
  // the sub-view renderers called DIRECTLY (not through the section list): they must not hand over their figures either
  out['direct: weekly']=R('_siWeeklySection()');
  out['direct: advanced']=R('_siAdvancedSection(_siComputeSkuTable())');
  out['direct: ignored']=R('_siIgnoredSectionHtml()');
  out['direct: type & season']=R('_siTsSectionHtml()');
  out['direct: daily movement']=R('_siDailyMovementTable()');
  out['direct: playbooks']=R('(()=>{const s=_siNaState();return s.issues.map(i=>{const p=_siNaPlaybook(i);return [p.situation,p.why,p.actions.map(x=>x.text).join(" "),p.avoid.join(" "),p.confidence,_siNaAtText(i),_siNaFactsHtml(i)].join(" | ");}).join("\\n")})()');
  out['direct: metrics']=R('JSON.stringify(_siComputeMetrics())');
  return out;
}
const dig=h=>crypto.createHash('sha1').update(String(h)).digest('hex').slice(0,12);
const digAll=o=>dig(Object.keys(o).map(k=>k+'\u0001'+o[k]).join('\u0002'));

// Digests captured from the PRE-CHANGE file (git show 9bc7e78:js/shopify.js) over this exact fixture: the audiences that keep money must not move.
const GOLDEN={owner:'ddfce409fbad',mustafa:'487cdac7d669',csr:'f2b142db0beb',mkt:'f2b142db0beb'};
const GOLDEN_COUNT=98;

function check(src){
  const o={};
  // ── the predicate ──
  const pred=s=>{const a=load(src,s);return a.run('_siMoneyHidden()');};
  o['predicate: Umair (role fulfillment, username umair) hides money']=pred(SESS.umair)===true;
  o['predicate: role fulfillment alone hides it, any username']=pred({uid:'x',u:'someone',name:'S',role:'fulfillment'})===true;
  o['predicate: username umair alone hides it, even with the role missing or wrong (fail closed)']=pred({uid:'x',u:'umair',name:'U'})===true&&pred({uid:'x',u:'umair',name:'U',role:'owner'})===true;
  o['predicate: owner, Mustafa, the CSR lead and the Marketing lead keep money']=pred(SESS.owner)===false&&pred(SESS.mustafa)===false&&pred(SESS.csr)===false&&pred(SESS.mkt)===false;
  o['predicate: a second owner (ammar) keeps money']=pred({uid:'x',u:'ammar',name:'A',role:'owner'})===false;
  o['predicate: an unknown role or username hides it (fail closed), e.g. a manager who is not Mustafa']=pred({uid:'x',u:'arfat',name:'Arfat',role:'manager'})===true&&pred({uid:'x',u:'zed',name:'Z',role:'nobody'})===true&&pred({uid:'x',u:'zed',name:'Z'})===true;
  o['predicate: no session hides it']=(()=>{const a=load(src,SESS.owner);return a.run('(()=>{const keep=session;session=null;const r=_siMoneyHidden();session=keep;return r})()');})()===true;
  o['predicate: a session whose role getter throws hides it']=(()=>{const a=load(src,SESS.owner);return a.run('(()=>{const keep=session;session={get role(){throw new Error("x")},get u(){throw new Error("y")}};const r=_siMoneyHidden();session=keep;return r})()');})()===true;
  o['the page audience: Umair is let in (the role scope grants it); a plain manager still is not']=(()=>{
    const t=(s)=>load(src,s).run('_siTkAllowed()');
    return t(SESS.umair)===true&&t(SESS.owner)===true&&t(SESS.mustafa)===true&&t(SESS.csr)===true&&t(SESS.mkt)===true&&t({uid:'x',u:'arfat',name:'Arfat',role:'manager'})===false;})();
  // ── the formatter is the choke point ──
  {const a=load(src,SESS.umair);
    o['_siPKR for Umair: every number prints an em dash, nothing else']=a.run('[0,1,1500,-5,1e9,"12"].map(_siPKR).join("|")')==='—|—|—|—|—|—';
    o['_siAxPfRs (the portfolio formatter) goes through it']=a.run('_siAxPfRs(123456)')==='—';
    const b=load(src,SESS.owner);
    o['_siPKR for the owner is unchanged']=b.run('_siPKR(1500)+"|"+_siPKR(0)+"|"+_siPKR(null)')==='PKR 1,500|PKR 0|—';}
  // ── what Umair is handed ──
  const U=load(src,SESS.umair);fixture(U);
  const su=snap(U);
  const names=Object.keys(su);
  o['Umair: the scenario set is large (sections, filters, bands, details, situations, portfolio, 8 articles x 2, compare x metrics, tables)']=names.length>=90;
  const bad=names.filter(n=>n!=='direct: metrics'&&hits(su[n]));
  o['Umair: NO scenario carries a money figure or a sales-value label ('+(bad.length?bad.slice(0,3).map(n=>n+' -> '+hits(su[n])).join('; '):'none')+')']=bad.length===0;
  const empty=names.filter(n=>!/^(ignore button|season control|restock card|direct: daily movement)$/.test(n)&&!String(su[n]).trim());
  o['Umair: no scenario is blank (a leak check on an empty string would pass for the wrong reason)']=empty.length===0;
  o['Umair: units still show: Today has Units On Hand, Sell-Through and Units Sold, and the article codes are in Needs Attention']=/Units On Hand/.test(su['today'])&&/Sell-Through 7d/.test(su['today'])&&/Units Sold 7d/.test(su['today'])&&/data-code="R10"/.test(su['attention'])&&/Overstocked \/ dead stock/.test(su['today']);
  o['Umair: Needs Attention still lists the lost units and the reasons (units are not hidden)']=/units/.test(su['attention detail O1'])&&/Out of stock|Runs out/.test(su['attention'])&&/Overstocked/.test(su['attention filter overstock'])&&/Dead stock/.test(su['attention filter dead']);
  o['Umair: the SKU table keeps On Hand, Sold 7d, Sold 30d, Sold since live and no revenue column']=/On Hand/.test(su['sku table'])&&/Sold 7d/.test(su['sku table'])&&/Sold since live/.test(su['sku table']);
  o['Umair: Articles keeps Overview, Portfolio, Search and Compare with units figures']=/Portfolio/.test(su['articles overview reorder'])&&/Units sold/.test(su['portfolio'])&&/Units on hand/.test(su['portfolio'])&&/Units sold per week/.test(su['compare units_week calendar']);
  // Today's money cards are not drawn
  o['Umair: Today has no Inventory Value card and no Daily Movement card']=!/Inventory Value/.test(su['today'])&&!/Daily Movement/.test(su['today']);
  o['Umair: the Overstocked / dead stock tile counts articles, it does not value them']=/articles? with stock that is not moving/.test(su['overview tiles']);
  // Portfolio structure
  o['Umair: the Portfolio has no revenue / stock-value tile, column, bar or cash table']=!/Revenue at list price|Stock at selling price|% revenue|Revenue \(list\)|Cash tied up|Value at selling price/.test(su['portfolio']);
  o['Umair: the Portfolio keeps the units tables (class mix, category, selling window, concentration) and the stock-out card']=/Class mix/.test(su['portfolio'])&&/% units/.test(su['portfolio'])&&/Concentration/.test(su['portfolio'])&&/Stock-outs/.test(su['portfolio'])&&/Winter share of units/.test(su['portfolio']);
  o['Umair: the Portfolio "Order by" has no Stock value, and a stale value choice orders by demand']=(()=>{const codes=h=>(h.match(/si-pf-link" data-code="[A-Z0-9]+"/g)||[]).join();return!/value="value"/.test(su['portfolio'])&&!/value="value"/.test(su['portfolio order by value'])&&codes(su['portfolio order by value'])===codes(su['portfolio order by demand'])&&codes(su['portfolio order by value']).length>0;})();
  // metrics
  o['Umair: the Compare metric list has no revenue option, and a stale revenue choice draws units per week']=!/revenue_/.test(su['compare units_week calendar'])&&!/Revenue per/.test(su['compare revenue_week calendar'])&&/Units sold per week/.test(su['compare revenue_week calendar'])&&/Units sold per month|units/.test(su['compare revenue_month launch']);
  o['Umair: the revenue-metric state is repaired at the setter too']=(()=>{const a=load(src,SESS.umair);fixture(a);a.run('window._siAxSetMetric("revenue_week")');return a.run('_siAxMetric')==='units_week';})();
  // the article page
  o['Umair: an article page has no Revenue, Average unit price, Weekly close or revenue column, and keeps its units']=!/Revenue|Average unit price|Weekly close/.test(su['article R10'])&&/Sold since live/.test(su['article R10'])&&/Units per week/.test(su['article R10'])&&/Units/.test(su['article R10 by month']);
  o['Umair: the measure definitions drop "Average unit price" (it is revenue divided by units)']=!/Average unit price/.test(su['article R10'])&&!/Average unit price/.test(su['compare units_week calendar']);
  // sub-views: unreachable
  const same=(x,y)=>su[x]===su[y];
  o['Umair: Weekly Close, Ignored and Advanced render Today (the sub-view ids do not resolve)']=same('today / weekly','today')&&same('today / ignored','today')&&same('today / advanced','today');
  o['Umair: Type & season (a write queue) renders the Articles section, not the queue']=!/si-ts-/.test(su['articles / type & season']);
  {const a=load(src,SESS.umair);fixture(a);
    const ids=a.run('JSON.stringify(_siSubviews().map(x=>x.id))');
    o['Umair: the sub-view list is empty of weekly, ignored, advanced and typeseason']=ids==='[]';
    o['Umair: every old id for those views resolves to a section, never to a hidden sub-view']=['weekly','ignored','advanced','typeseason'].every(id=>{const r=JSON.parse(a.run('JSON.stringify(_siSecResolve('+J(id)+'))'));return r.sub===''&&(r.sec==='today');});
    a.run('_siSection="today";_siSub=""');
    const bar=a.run('_siTabBar()');
    o['Umair: the tab bar has four tabs and no sub-view bar (no Weekly Close, Ignored, Advanced, Type & season)']=(bar.match(/class="gp-tab[ "]/g)||[]).length===4&&!/si-sub-bar|Weekly Close|Ignored|Advanced|Type &amp; season/.test(bar);
    o['Umair: the left rail lists the four sections']=(a.run('_siTkRailHtml()').match(/si-tk-item/g)||[]).length===4;
    a.run('_siSection="articles";_siSub=""');
    o['Umair: the Articles tab has no Type & season button']=!/Type &amp; season/.test(a.run('_siTabBar()'));
    o['direct calls of the four hidden sub-view renderers draw "not available"']=['direct: weekly','direct: advanced','direct: ignored','direct: type & season'].every(n=>/not available for your account/.test(su[n]));
    o['direct: the daily movement table draws nothing']=su['direct: daily movement']==='';
    o['direct: _siComputeMetrics carries no revenue or stock value for Umair']=(()=>{const m=JSON.parse(su['direct: metrics']);return!('revenue7' in m)&&!('totalValue' in m)&&m.totalOnHand>0&&m.unitsSold7>0;})();}
  // writes
  {const a=load(src,SESS.umair);fixture(a);
    const r1=a.run('_siIgWrite("R10",{ignoreForever:true,ignoredBy:"umair"},"ok","Article ignored","the ignore list")');
    a.run('window.__w1=null');
    o['Umair: the ignore writer refuses (no setDoc, the list is unchanged)']=a.calls.setDoc===0&&a.run('_siMeta.has("R10")')===false;
    Promise.resolve(r1);
    const r2=a.run('window._siTsSet("R10","season","winter")');Promise.resolve(r2);
    o['Umair: the type / season setter refuses too']=a.calls.setDoc===0&&a.run('_siMetaOf("R10").season')==null;
    o['Umair: no Ignore / Restore button and no season control is drawn anywhere on Needs Attention or an article']=!/si-ig-btn/.test(su['attention'])&&!/si-ig-btn/.test(su['attention detail R10'])&&!/si-ig-btn/.test(su['article R10'])&&su['ignore button']===''&&su['season control']==='';
    o['Umair: the attention rows and details show no season / type control']=!/si-ts-opt|si-sc/.test(su['attention detail R10'])&&!/si-ts-opt|si-sc/.test(su['article R10']);}
  // restock card: a manager tool (PO draft, bell recipients), not drawn for this role
  o['Umair: the restock card (a PO-draft and bell tool for the three managers) is not drawn; the owner still gets it']=su['restock card']===''&&su['today'].indexOf('id="si-rs"')<0&&(()=>{const b=load(src,SESS.owner);fixture(b);return/id="si-rs"/.test(b.run('_siRestockCardHtml()'));})();
  // CSV export
  {let csv='';
    const a=load(src,SESS.umair,{Blob:function(parts){csv=parts.join('');},URL:{createObjectURL:()=> 'blob:x',revokeObjectURL(){}}});fixture(a);
    a.run('_siSkuSelected=new Set(["R10-M","O1-M","V1-M"])');
    a.run('window._siExportSelectedCsv()');
    o['Umair: the SKU CSV export has rows and no money column or word']=csv.split('\n').length===4&&!hits(csv)&&/^SKU,Product,Color,Size,On Hand,Sold 7d,Sold 30d,Weeks of Supply/.test(csv);}
  // sort
  {const a=load(src,SESS.umair);fixture(a);const b=load(src,SESS.owner);fixture(b);
    const cmp=(x,y)=>'_siNaCmp({band:"act",at:5,lost:1,clsLabel:"x",code:"A"},{band:"act",at:1,lost:9,clsLabel:"x",code:"B"})';
    o['Needs Attention order: the owner ranks by rupees at stake first, Umair ranks by units lost']=b.run(cmp())<0&&a.run(cmp())>0;
    const ids=x=>JSON.stringify(x.run('_siNaState().issues.map(i=>i.code)'));
    o['Needs Attention order for Umair is still banded (critical first), rupees never used']=a.run('_siNaState().issues.slice(0,11).every(i=>i.band==="critical")')===true&&ids(a).length>10;
    o['Umair: the issue rows carry an empty "at" cell (no rupees at stake, no "at selling price")']=!/class="at">[^<]/.test(su['attention'])&&!/class="at">[^<]/.test(su['attention filter cash']);
    // memo: the Needs Attention and Portfolio memos are rebuilt when the role changes under the same page
    const sw=load(src,SESS.owner);fixture(sw);sw.run('_siNaState();_siAxPf();');
    const before=sw.run('JSON.stringify([_siNaMemo.hid,_siAxPfMemo.hid])');
    sw.run('session={uid:"u9",u:"umair",name:"U",role:"fulfillment"};_siNaState();_siAxPf();');
    const after=sw.run('JSON.stringify([_siNaMemo.hid,_siAxPfMemo.hid])');
    o['the Needs Attention and Portfolio memos are keyed on the money flag (owner builds, then the role changes: both are rebuilt)']=before==='[false,false]'&&after==='[true,true]';}
  // ── the other audiences are unchanged ──
  {const c=load(src,SESS.owner);o['the page clock is pinned: Date.now() and new Date() read 2026-08-31 12:00 PKT, an explicit Date is untouched']=c.run('Date.now()')===PIN_MS&&c.run('new Date().getTime()')===PIN_MS&&c.run('new Date("2020-01-02T03:04:05Z").getTime()')===Date.parse('2020-01-02T03:04:05Z');}
  const golden={};
  Object.keys(GOLDEN).forEach(k=>{const a=load(src,SESS[k]);fixture(a);const s=snap(a);golden[k]=digAll(s);
    o['unchanged for '+k+': every one of '+Object.keys(s).length+' scenarios is byte for byte what the pre-change file drew (digest)']=golden[k]===GOLDEN[k]&&Object.keys(s).length===GOLDEN_COUNT;
    if(k==='owner'){
      const mon=Object.keys(s).filter(n=>hits(s[n]));
      o['teeth: the OWNER view does carry money in many scenarios ('+mon.length+'), so the Umair scan above is not scanning an empty field']=mon.length>=60;
      o['teeth: the owner still has Inventory Value, Daily Movement, Revenue, Stock at selling price and the revenue metrics']=/Inventory Value/.test(s['today'])&&/Daily Movement/.test(s['today'])&&/Revenue \(counted\)/.test(s['article R10 by month'])&&/Stock at selling price/.test(s['portfolio'])&&/revenue_week/.test(s['compare units_week calendar'])&&/PKR [\d,]+ at selling price/.test(s['attention filter cash'])&&/si-ig-btn/.test(s['attention'])&&/si-sc/.test(s['article R10']);
      o['teeth: the owner still has Weekly Close, Ignored, Advanced and Type & season in the tab bar sub-views']=/Weekly Close/.test(a.run('(_siSection="today",_siSub="",_siTabBar())'))&&/Type &amp; season/.test(a.run('(_siSection="articles",_siSub="",_siTabBar())'));
      o['teeth: the owner restock card still has the PO-draft path gate (draft button only for production managers)']=/id="si-rs"/.test(s['restock card']);
    }});
  // determinism: the digests mean something only if the same run twice agrees
  {const a=load(src,SESS.owner);fixture(a);o['the scenario digest is deterministic (same source, same clock, same fixture, twice)']=digAll(snap(a))===golden.owner;}
  // ── structure: the choke point and the single predicate ──
  const code=src.replace(/\/\/[^\n]*/g,'');
  o['structure: the money formatter is the only place that spells "PKR " (every site reads it)']=(code.match(/'PKR '/g)||[]).length===1;
  o['structure: _siPKR checks the predicate itself']=/function _siPKR\(n\)\{if\(n==null\|\|_siMoneyHidden\(\)\)return'—';/.test(src);
  o['structure: exactly one function decides (a second copy of the role test would be a second source of truth)']=(code.match(/role==='fulfillment'/g)||[]).length===2&&(src.match(/function _siMoneyHidden\(/g)||[]).length===1;
  o['structure: the three money-bearing renderers in the sub-view list are filtered by ONE list']=/_SI_SUBVIEWS_NOMONEY=Object\.freeze\(\['weekly','ignored','advanced','typeseason'\]\)/.test(src);
  o['structure: this role is let in at the page (the shared.js scope grant is the other half)']=/session\.role==='fulfillment'\);\}catch/.test(src)&&/id!=='shopify-intel'/.test(SHARED);
  return o;
}
module.exports=async function(){
  const s=suite('shopify-fulfil-view');
  s.section('Inventory Intel, units only for the fulfilment role');
  const o=check(SRC);
  const brk=(name,a,b,names)=>{
    if(SRC.indexOf(a)<0){o['break target exists: '+name]=false;return;}
    let r;try{r=check(SRC.split(a).join(b));}catch(e){r={};names.forEach(n=>r[n]=false);}
    const key=n=>Object.keys(r).find(k=>k.indexOf(n)===0)||n;
    o['break "'+name+'" fails "'+names[0]+'"']=names.every(n=>r[key(n)]===false);
  };
  brk('predicate: the username test dropped','if(s.u===\'umair\'||s.role===\'fulfillment\')return true;','',['predicate: username umair alone hides it']);
  brk('predicate fails OPEN on a throw','}catch(e){return true;}\n}\nfunction _siPKR','}catch(e){return false;}\n}\nfunction _siPKR',['predicate: a session whose role getter throws hides it']);
  brk('predicate fails open with no session','if(!s)return true;','if(!s)return false;',['predicate: no session hides it']);
  brk('predicate allow-list widened to every manager','s.role===\'owner\'||s.u===\'mustafa\'||s.role===\'csr_lead\'','s.role===\'owner\'||s.role===\'manager\'||s.role===\'csr_lead\'',['predicate: an unknown role or username hides it']);
  brk('formatter forgets the predicate','function _siPKR(n){if(n==null||_siMoneyHidden())return\'—\';','function _siPKR(n){if(n==null)return\'—\';',['_siPKR for Umair: every number prints an em dash']);
  brk('Inventory Value card drawn again',"${_siMoneyHidden()?'':`<div class=\"stat-card\">\n      <div class=\"stat-label\">Inventory Value</div>","${false?'':`<div class=\"stat-card\">\n      <div class=\"stat-label\">Inventory Value</div>",['Umair: Today has no Inventory Value card']);
  brk('daily movement card drawn again',"${_siMoneyHidden()?'':`<div class=\"card\">\n    <div class=\"card-title\">Daily Movement (14 days)</div>","${false?'':`<div class=\"card\">\n    <div class=\"card-title\">Daily Movement (14 days)</div>",['Umair: Today has no Inventory Value card']);
  brk('daily movement table not guarded',"  if(_siMoneyHidden())return'';   // a revenue-per-day table","  if(false)return'';   // a revenue-per-day table",['direct: the daily movement table draws nothing']);
  brk('metrics source keeps revenue',"if(_siMoneyHidden()){delete out.revenue7;delete out.totalValue;}","",['direct: _siComputeMetrics carries no revenue']);
  brk('cash tile says the value',"const cashSub=_siMoneyHidden()?","const cashSub=false?",['Umair: the Overstocked / dead stock tile counts articles']);
  brk('sub-views not filtered',"function _siSubviews(){return _siMoneyHidden()?","function _siSubviews(){return false?",['Umair: the sub-view list is empty']);
  brk('hidden sub-view ids resolve to their sub-view',"if(_siMoneyHidden()&&_SI_SUBVIEWS_NOMONEY.indexOf(id)>=0)return{sec:'today',sub:''};","",['Umair: every old id for those views resolves to a section']);
  brk('typeseason left in the list',"['weekly','ignored','advanced','typeseason']","['weekly','ignored','advanced']",['Umair: the sub-view list is empty']);
  brk('ignore button drawn','  if(_siMoneyHidden())return\'\';   // the ignore list is shared and writable','  if(false)return\'\';   // the ignore list is shared and writable',['Umair: no Ignore / Restore button']);
  brk('ignore writer not guarded',"  if(_siMoneyHidden()){if(typeof showToast==='function')showToast('This view is read only.',true);return false;}","",['Umair: the ignore writer refuses']);
  brk('season control drawn',"  if(_siMoneyHidden())return'';   // writes to the shared type/season list","  if(false)return'';   // writes to the shared type/season list",['Umair: no Ignore / Restore button']);
  brk('revenue metric offered',"function _siAxMetricKeys(){return Object.keys(_SI_AX_METRICS).filter(k=>!(_SI_AX_METRICS[k].money&&_siMoneyHidden()));}","function _siAxMetricKeys(){return Object.keys(_SI_AX_METRICS);}",['Umair: the Compare metric list has no revenue option']);
  brk('revenue metric not repaired in the series',"if(_SI_AX_METRICS[metric]&&_SI_AX_METRICS[metric].money&&_siMoneyHidden())metric='units_week';","",['Umair: the Compare metric list has no revenue option']);
  brk('revenue metric not repaired in the setter',"_siAxMetric=_siAxMetricEff(v);","_siAxMetric=v;",['Umair: the revenue-metric state is repaired at the setter too']);
  brk('article revenue column kept',"].concat(_siMoneyHidden()?[]:[{key:'r',label:'Revenue'","].concat(false?[]:[{key:'r',label:'Revenue'",['Umair: an article page has no Revenue']);
  brk('article revenue KPI kept',"${_siMoneyHidden()?'':kpi('Revenue (counted)'","${false?'':kpi('Revenue (counted)'",['Umair: an article page has no Revenue']);
  brk('average unit price KPI kept',"${_siMoneyHidden()?'':kpi('Average unit price'","${false?'':kpi('Average unit price'",['Umair: an article page has no Revenue']);
  brk('weekly close details kept',"${_siMoneyHidden()?'':`<details class=\"card si-ax-defs\"><summary class=\"card-title\" style=\"cursor:pointer\">Weekly close","${false?'':`<details class=\"card si-ax-defs\"><summary class=\"card-title\" style=\"cursor:pointer\">Weekly close",['Umair: an article page has no Revenue']);
  brk('asp definition kept',"_SI_AX_DEFS.filter(d=>d.k!=='asp'||!_siMoneyHidden())","_SI_AX_DEFS",['Umair: the measure definitions drop']);
  brk('compare revenue column kept',"{key:'rev',money:true,","{key:'rev',",['Umair: NO scenario carries a money figure']);
  brk('money column filter removed',"function _siMoneyCols(cols){return _siMoneyHidden()?cols.filter(c=>!c.money):cols;}","function _siMoneyCols(cols){return cols;}",['Umair: NO scenario carries a money figure']);
  brk('portfolio revenue tiles kept',"hid?tile('Units on hand',t.stockUnits,'in the latest snapshot'):","false?tile('Units on hand',t.stockUnits,'in the latest snapshot'):",['Umair: the Portfolio has no revenue']);
  brk('portfolio class-mix revenue bar kept',"${hid?'':`<div class=\"si-pf-lab\">Revenue at list price</div>","${false?'':`<div class=\"si-pf-lab\">Revenue at list price</div>",['Umair: the Portfolio has no revenue']);
  brk('portfolio category money columns kept',"function _siAxPfCatHtml(pf){\n  const hid=_siMoneyHidden();","function _siAxPfCatHtml(pf){\n  const hid=false;",['Umair: NO scenario carries a money figure']);
  brk('portfolio cash table kept',"  if(hid)return lostHtml;","",['Umair: the Portfolio has no revenue']);
  brk('portfolio readout names the stock value',"  if(_siMoneyHidden()){}   // no stock-value sentence for a role that sees units only\n  else if(pf.tot.stockVal>0","  if(pf.tot.stockVal>0",['Umair: NO scenario carries a money figure']);
  brk('portfolio value sort offered',"function _siPfSorts(){return _siMoneyHidden()?_SI_PF_SORTS.filter(o=>o.k!=='value'):_SI_PF_SORTS;}","function _siPfSorts(){return _SI_PF_SORTS;}",['Umair: the Portfolio "Order by" has no Stock value']);
  brk('Needs Attention rupees text drawn',"  if(_siMoneyHidden())return'';   // rupees at stake / at selling price","  if(false)return'';   // rupees at stake / at selling price",['Umair: the issue rows carry an empty']);
  brk('Needs Attention facts show the value',"if(n.valueTied!=null&&!_siMoneyHidden())F.push","if(n.valueTied!=null)F.push",['Umair: NO scenario carries a money figure']);
  brk('Needs Attention playbook names the value',"(n.valueTied!=null&&!hid?' ('+money(n.valueTied)+' at selling price, cost is not recorded)':'')","' ('+money(n.valueTied)+' at selling price, cost is not recorded)'",['Umair: NO scenario carries a money figure']);
  brk('Needs Attention ranks by rupees for everyone',"if(!_siMoneyHidden()){const ax=x.at==null","if(true){const ax=x.at==null",['Needs Attention order: the owner ranks by rupees']);
  brk('Needs Attention memo not keyed on the flag',"if(_siNaMemo&&_siNaMemo.hid!==_siMoneyHidden())_siNaMemo=null;","",['the Needs Attention and Portfolio memos are keyed']);
  brk('Portfolio memo not keyed on the flag',"if(_siAxPfMemo&&_siAxPfMemo.hid!==_siMoneyHidden())_siAxPfMemo=null;","",['the Needs Attention and Portfolio memos are keyed']);
  brk('restock card drawn for the units-only role',"function _siRestockCardHtml(){\n  if(!_siRestockCanSee())return'';","function _siRestockCardHtml(){\n  if(!_siRestockCanSee()&&!_siMoneyHidden())return'';",['Umair: the restock card (a PO-draft']);
  brk('page audience forgets the role',"||session.role==='fulfillment');}catch(e){return false;}","||false);}catch(e){return false;}",['the page audience: Umair is let in']);
  brk('data-quality note quotes the price floor',"(_siMoneyHidden()?'every sale was for a token price; ':'every sale priced under Rs 1; ')","'every sale priced under Rs 1; '",['Umair: NO scenario carries a money figure']);
  brk('timeline note quotes the lost value',"const rs=!_siMoneyHidden()&&sum.price!=null","const rs=sum.price!=null",['Umair: NO scenario carries a money figure']);
  // the clock pin: with it off, the page reads the real clock ("live Nd" moves every day) and the held digests must fail
  {PIN_CLOCK=false;let r;try{r=check(SRC);}catch(e){r={};}finally{PIN_CLOCK=true;}
    const kk=Object.keys(r).filter(k=>k.indexOf('unchanged for ')===0);
    o['break "the page clock is not pinned" fails "unchanged for owner"']=kk.length>0&&kk.every(k=>r[k]===false);}
  Object.keys(o).forEach(k=>s.ok(k,o[k]));
  return s;
};
module.exports._snap=snap;module.exports._fixture=fixture;module.exports._load=load;module.exports._digAll=digAll;module.exports._SESS=SESS;

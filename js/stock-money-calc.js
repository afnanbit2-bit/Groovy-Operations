/* stock-money-calc.js: the cost model and the money figures of "Money" inside Inventory Intel. Pure: no page, no database, no clock.
   js/stock-money.js feeds it with the plan of stkPlanNow(), the loaded sales, the saved cost cells and the owners' loaded Shopify costs.
   No figure and no rate lives in this file (it is a public file): every number comes in through stkmModel(input).
   One saved cell = {k, leg, n, v:[{from, val, by, at}]}: v only grows, so it is also the log of who changed what.
     - the value in force on a date is the entry with the latest `from` on or before it; of two entries with the same `from` the one typed last counts;
     - val is rupees a piece (or a parcel), for fabric also {q, u:'kg'|'m', r}; 0 = typed as "none": it costs nothing; null = taken away again;
     - ad spend carries its period, {from, to, val}, and counts at its daily rate for the 30 days shown.
   Row ids do not hang on words: shop, or c / s / f + the lowest product code in the category / kind / product group, or the product's code.
   Prefix: stkm. Rules: docs/claude/inventory-intel.md, "Money". Something that is not known is null, never 0. */
const STKM_MAKE=['fab','sti','prn','emb','trm','dye','pkg'],STKM_COLS=[...STKM_MAKE,'tot','del','rtn'],STKM_SHARED=['run','ads','tgt'];
// names follow the accounts in Master Accounts (js/ma-core.js): 5010 to 5080
const STKM_LEG={fab:['Fabric','5010'],sti:['Stitching','5020'],prn:['Printing','5030'],emb:['Embroidery','5030'],trm:['Trims','5040'],dye:['Garment dye','5050'],pkg:['Packaging','5080'],tot:['Or the whole cost',''],
  del:['Delivery and courier tax','5060'],rtn:['Return cost','5070'],run:['Running costs',''],ads:['Ad spend','6020'],tgt:['Profit wanted after ads','']};
const STKM_MAXRS=100000,STKM_BOUGHT='Not made here';
const STKM_SHOPTOT='The Whole shop row takes no whole cost: one cost cannot fit every product. Type it on a category, a kind or a product.';
const _stkmPct=l=>l==='run'||l==='tgt';
const stkmNum=v=>v==null?null:typeof v==='number'?v:v.q*v.r;
const stkmSame=(a,b)=>JSON.stringify(a==null?null:a)===JSON.stringify(b==null?null:b);
const stkmDtxt=d=>!d?'the start':new Date(String(d).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const stkmCellTxt=v=>v==null?'':v===0?'none':Number.isInteger(v)?v.toLocaleString('en-US'):v.toLocaleString('en-US',{maximumFractionDigits:1});
const stkmRawTxt=v=>v==null?'':v===0?'none':typeof v==='number'?String(v):v.q+' '+v.u+' x '+v.r;
const stkmRsTxt=v=>v===0?'none':'Rs '+stkmCellTxt(v);
const _stkmDn=d=>Date.parse(d+'T00:00:00Z')/864e5;
const _stkmSlug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');

/* What a person may type: {v: number | {q,u,r} | null} or {err: why not}. A comma is read only as a thousands mark. */
function stkmParse(t,l){
  let s=String(t).trim().replace(/[\u0660-\u0669\u06f0-\u06f9]/g,d=>d.charCodeAt(0)&15);if(s==='')return{v:null};   // Urdu and Arabic digits are read as digits
  const whole=l==='tot'||l==='ads';                          // these two cannot be nothing
  if(/^none$/i.test(s))return whole?{err:'Only a single cost can be none. Press Delete to clear this one.'}:{v:0};
  if(/^[-\u2212]/.test(s))return{err:'A cost cannot be less than nothing.'};
  s=s.replace(/^rs\.?\s*/i,'').replace(/\s*(rs\.?|\/-|\/=)$/i,'').replace(/\s*rs\.?$/i,'').trim();
  if(_stkmPct(l))s=s.replace(/\s*%$/,'');else if(/%$/.test(s))return{err:'Only the boxes above the table are typed as a %.'};
  const one=x=>{x=x.trim();if(/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(x))x=x.replace(/,/g,'');else if(/^\d{1,3}( \d{3})+(\.\d*)?$/.test(x))x=x.replace(/ /g,'');
    return /^(\d+\.?\d*|\.\d+)$/.test(x)?+x:NaN;};
  const hint=/,/.test(s)?' A comma is read only as a thousands mark, such as 1,350: use a point for decimals.':'';
  const lim=v=>!isFinite(v)?{err:'That number is too long.'}:v===0?(whole?{err:'0 is not a cost. Press Delete to clear it.'}:{err:'0 is not a cost. Type none if it costs nothing.',zero:1}):
    _stkmPct(l)?(v>100?{err:(l==='run'?'Running costs are a share of net sales':'The profit wanted is a share of what a piece leaves')+': 100% at most.'}:{v}):l==='ads'?(v>1e9?{err:'More than Rs 1,000M of ads is not taken. Check the number.'}:{v}):
    v>STKM_MAXRS?{err:'More than Rs 100,000 a piece is not taken. Check the number.'}:{v};
  let m;
  if(l==='ads'&&(m=/^(.*\d)\s*([km])$/i.exec(s))){const v=one(m[1]);return isNaN(v)?{err:'Type the ad spend in rupees, such as 2,500,000 or 2.5M.'+hint}:lim(v*(m[2].toLowerCase()==='k'?1e3:1e6));}
  const v=one(s);if(!isNaN(v))return lim(v);
  if((m=/^(.+?)\s*(kg|m)?\s*[x*\u00d7@]\s*(?:rs\.?\s*)?(.+)$/i.exec(s))){
    if(l!=='fab')return{err:'Only fabric takes a quantity x price. Type one number here.'};
    const q=one(m[1]),r=one(m[3]);if(isNaN(q)||isNaN(r))return{err:'Type kg a piece x price, such as 0.62 x 850.'+hint};
    const c=lim(q*r);return c.err?c:{v:{q,u:(m[2]||'kg').toLowerCase(),r}};}
  return{err:(l==='fab'?'Type a number, or kg a piece x price, such as 0.62 x 850.':_stkmPct(l)?'Type a number of %, such as 12.':'Type a number, such as 1350.')+hint};
}
/* The owners' file of Shopify's recorded costs: {type:'groovy-shopify-costs', v:1, made, from, to, shop:{...}, p:{CODE:[cost a piece, cost of goods of the days, Shopify's profit of the days]}}.
   Gives {ok:{...}} ready to save, or {err}. All or nothing. */
function stkmReadFile(text){
  const is=x=>!!x&&typeof x==='object'&&!Array.isArray(x),day=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x),n0=x=>x===null||typeof x==='number'&&isFinite(x);let d;
  if(typeof text!=='string'||text.length>900000)return{err:'This file is too large to be a cost file.'};
  try{d=JSON.parse(text);}catch(e){return{err:'This file cannot be read. It is damaged, or not a cost file.'};}
  if(!is(d)||d.type!=='groovy-shopify-costs'||!is(d.p))return{err:'This is not a file of Shopify costs.'};
  if(d.v!==1)return{err:'This cost file is of a newer kind. Refresh the app first.'};
  if(!day(d.made)||!day(d.from)||!day(d.to)||d.from>d.to)return{err:'The dates in this cost file are missing or wrong.'};
  const p={},codes=Object.keys(d.p);if(!codes.length||codes.length>4000)return{err:'This cost file holds no product, or too many.'};
  for(const c of codes){const a=d.p[c];
    if(!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(c)||!Array.isArray(a)||a.length!==3||!a.every(n0)||a[0]!=null&&!(a[0]>0&&a[0]<=STKM_MAXRS))return{err:'The cost of '+c.slice(0,24)+' in this file is not a number that can be used. Nothing was loaded.'};
    p[c]=a;}
  const s=is(d.shop)?d.shop:{},shop={};
  for(const k of ['orders','pieces','deliveryCharged','net','metaSpend','metaValue','metaPurchases']){if(s[k]==null)continue;if(typeof s[k]!=='number'||!isFinite(s[k])||s[k]<0)return{err:'The shop figure "'+k+'" in this file is not a number. Nothing was loaded.'};shop[k]=s[k];}
  return{ok:{type:d.type,v:1,made:d.made,from:d.from,to:d.to,shop,p,n:codes.length}};
}

/* The whole model. input = {products, today, from, to, docs, ops, base, season}:
   products = one per code: {id, code, t, cat, sub, fam, prn, emb, dye, rate, pr, stock, st, gross, net, rets, ord, rtd, nu, ordR, rtdR, ret, retHigh, make, care, pace, mk, sleep, live, doMake, ends, restOver, order, seasonOk};
   from, to = the 30 days of sales; docs = the saved cells by id; ops = this device's unsent changes; base = the loaded Shopify costs or null. */
function stkmModel(inp){
  const P=inp.products.map(p=>Object.assign({},p)),TODAY=inp.today,FROM=inp.from,WIN=inp.to,base=inp.base||null,docs=inp.docs||{},ops=inp.ops||[];
  const shop=base&&base.shop||{},sameWin=!!base&&base.from===FROM&&base.to===WIN,ordAll=P.reduce((s,p)=>s+p.ord,0);
  // pieces in a parcel and what a customer pays for delivery: from the loaded file. On other days than the file's the ratios stay and the orders are counted from them
  const PPO=!(shop.orders>0)?null:sameWin?ordAll/shop.orders:shop.pieces>0?shop.pieces/shop.orders:null,ORDERS=PPO?(sameWin?shop.orders:ordAll/PPO):null,CHG=shop.orders>0&&shop.deliveryCharged!=null?shop.deliveryCharged/shop.orders:null;
  const C={P,TODAY,FROM,WIN,PPO,ORDERS,CHG,base,sameWin,shop};

  /* ---------- rows: whole shop > category > kind > product group > product; a value typed on a row is the start for all below ---------- */
  const shopRow={key:'shop',id:'shop',lvl:0,name:'Whole shop',par:null,ps:P,kids:[]},rowBy={shop:shopRow},byId={shop:shopRow};
  const lower=(a,b)=>a.length!==b.length?a.length<b.length:a<b;
  for(const p of P){
    const row=(key,lvl,name,par)=>{let r=rowBy[key];if(!r){r=rowBy[key]={key,lvl,name,par,ps:[],kids:[]};par.kids.push(r);}r.ps.push(p);return r;};
    const c=row('c-'+_stkmSlug(p.cat),1,p.cat,shopRow),s=row('s-'+_stkmSlug(p.cat+' > '+p.sub),2,p.sub,c),f=p.fam?row('f-'+_stkmSlug(p.cat+' > '+p.sub)+'-'+_stkmSlug(p.fam),3,p.famName||p.fam,s):s;
    p.row=rowBy[p.id]={key:p.id,id:p.id,lvl:4,name:p.t,par:f,ps:[p],kids:[],p};f.kids.push(p.row);
    p.bought=p.cat===STKM_BOUGHT;
    p.rate=p.rate==null?null:p.rate;p.rateUse=p.rate!=null&&!(p.emb&&!p.prn)?p.rate:null;   // an embroidered-only product does not take the printing rate
    p.needPrn=!!p.prn||p.rateUse!=null;p.needEmb=!!p.emb;p.print=!!(p.prn||p.emb);
    // Shopify's recorded cost of a piece, and Shopify's own figures for the days of the file (used only while those are the days shown)
    const b=base&&base.p&&base.p[p.id]||null;p.shopUnit=b&&b[0]>0?b[0]:null;p.shopCogs=b&&sameWin?b[1]:null;p.shopGp=b&&sameWin?b[2]:null;
    p.back=p.pr==null?null:p.make*p.pr;p.avgPr=p.ord>0?p.gross/p.ord:null;
  }
  for(const k in rowBy){const r=rowBy[k];if(!r.id)r.id='csf'[r.lvl-1]+r.ps.map(p=>String(p.id)).reduce((a,b)=>lower(b,a)?b:a);byId[r.id]=r;}
  // which legs matter: bought-in products have one purchase cost; printing, embroidery and dye only where tagged (printing also where the rate list has it)
  const need=(p,l)=>l==='del'||l==='rtn'||l==='tot'?true:p.bought?false:l==='prn'?p.needPrn:l==='emb'?p.needEmb:l==='dye'?!!p.dye:true;
  for(const k in rowBy){const r=rowBy[k];r.need={};for(const l of STKM_COLS)r.need[l]=r.ps.some(p=>need(p,l));}
  const halves={};for(const k in rowBy){const r=rowBy[k];if(r.lvl===3)(halves[r.name]=halves[r.name]||[]).push(r);}
  Object.assign(C,{shopRow,rowBy,byId,need,halves});

  /* ---------- costs in force: what is in the database, with this device's unsent changes on top ---------- */
  const EFF={},ekey=e=>e.to?e.from+'>'+e.to:e.from,ADKEY=FROM+'>'+WIN;
  {const put=(id,e)=>{const x=EFF[id]||(EFF[id]={}),o=x[ekey(e)];if(!o||e.at>=o.at)x[ekey(e)]=e;};
    for(const id in docs)for(const e of docs[id].v||[])put(id,e);for(const o of ops)put(o.k+'~'+o.leg,o);}
  // ad spend: the period typed last that touches the 30 days, at its daily rate. The same 30 days: the figure as typed
  const adPick=x=>{let r=null;for(const f in x){const e=x[f];if(!e.to||e.val==null||e.to<FROM||e.from>WIN)continue;if(!r||e.at>r.at)r=e;}
    if(!r||ekey(r)===ADKEY)return r;return Object.assign({},r,{val:r.val/(_stkmDn(r.to)-_stkmDn(r.from)+1)*(_stkmDn(WIN)-_stkmDn(FROM)+1),part:1});};
  const pick=(x,date,l)=>{if(!x)return null;if(l==='ads')return adPick(x);
    let r=null;for(const f in x){const e=x[f];if(e.to||e.val==null||f>date)continue;if(!r||f>r.from)r=e;}return r;};
  const exact=(row,l,from)=>{const x=EFF[row.id+'~'+l],e=x&&x[l==='ads'?ADKEY:from];return e&&e.val!=null?e.val:null;};
  const own=(row,l,date)=>{const e=pick(EFF[row.id+'~'+l],date,l);return e?{raw:e.val,v:stkmNum(e.val),w:[e.by,e.at],since:e.from,part:e.part?[e.from,e.to]:null}:null;};
  const nextOn=(row,l,date)=>{const x=EFF[row.id+'~'+l];let r=null;if(x)for(const f in x){const e=x[f];if(!e.to&&f>date&&(!r||f<r.from))r=e;}return r;};
  // a leg's value for a row: typed here, else the product's printing rate, else the nearest row above. null = missing, never 0
  function res(row,l,date){for(let r=row;r;r=r.par){const o=own(r,l,date);if(o){o.src=r===row?'own':'up';o.at=r;return o;}
      if(r===row&&l==='prn'&&row.p&&row.p.rateUse!=null)return{v:row.p.rateUse,src:'list',at:row};}
    return null;}
  // the cost to make one piece on a date. The nearest complete answer wins, walking up from the product:
  // on each row first a whole cost typed there, then the legs if every needed leg is known from this row down. Else Shopify's recorded cost, else missing.
  function cost(p,date){const row=p.row,legs={},needL=p.bought?[]:STKM_MAKE.filter(l=>need(p,l)),n=needL.length;let k=0,make=null;
    for(let r=row;r&&!make;r=r.par){
      const t=own(r,'tot',date);
      if(t){make={v:t.v,src:'typed',whole:1,at:r,how:'whole cost '+(r===row?'typed here':'from '+r.name)};
        if(k)make.note='The legs typed nearer are not used until every leg is typed.';break;}
      for(const l of needL){if(legs[l])continue;const o=own(r,l,date);
        if(o){o.src=r===row?'own':'up';o.at=r;legs[l]=o;k++;}
        else if(r===row&&l==='prn'&&p.rateUse!=null){legs[l]={v:p.rateUse,src:'list',at:row};k++;}}
      if(n&&k===n){let sum=0,o=0,u=0,li=0;const ups=new Set();for(const l of needL){const x=legs[l];sum+=x.v;x.src==='own'?o++:x.src==='list'?li++:(u++,ups.add(x.at.name));}
        make={v:sum,src:'typed',at:r,how:[o&&'typed here',u&&'from '+(ups.size===1?[...ups][0]:'the rows above'),li&&'the printing rate list'].filter(Boolean).join(' and ')};
        for(let a=r.par;a;a=a.par)if(own(a,'tot',date)){make.note='Every leg is known nearer, so the whole cost on '+a.name+' is not used.';break;}}}
    if(!make){for(const l of needL)if(!legs[l]){const o=res(row,l,date);if(o)legs[l]=o;}
      if(p.shopUnit!=null)make={v:p.shopUnit,src:'shopify',how:'Shopify\u2019s recorded cost'};}
    // a cost typed with a later start date: say when the figure changes
    let next=null;for(let r=row;r;r=r.par)for(const l of [...needL,'tot','del','rtn']){const e=nextOn(r,l,date);if(e&&(!next||e.from<next))next=e.from;}
    if(make&&next){make.next=next;if(date===TODAY)make.how+=', changes on '+stkmDtxt(next);}
    return{legs,n,k,make,del:res(row,'del',date),rtn:res(row,'rtn',date),next};}
  // The cost for the 30 days. Sales by day are not used here, so a cost that changed inside them counts by the days it was in force, as if every day sold the same.
  function costWin(p){const segs=[],end=_stkmDn(WIN)+1;let d=FROM;
    for(;;){const c=cost(p,d),to=c.next&&c.next<=WIN?c.next:null;segs.push([c,(to?_stkmDn(to):end)-_stkmDn(d)]);if(!to)break;d=to;}
    const last=segs[segs.length-1][0];if(segs.length===1)return last;
    const avg=get=>segs.every(s=>get(s[0])!=null)?segs.reduce((x,s)=>x+get(s[0])*s[1],0)/(end-_stkmDn(FROM)):null;   // a day with no value: no average, the last day's answer stands
    const out={legs:{},n:last.n,k:last.k,make:last.make,del:last.del,rtn:last.rtn,next:last.next,mix:segs.length},mk=avg(c=>c.make?c.make.v:null);
    if(mk!=null){const legs=segs.every(s=>s[0].make.src==='typed'&&!s[0].make.whole);
      out.make={v:mk,src:segs.some(s=>s[0].make.src==='typed')?'typed':'shopify',whole:legs?0:1,how:'by the days each cost was in force'};
      if(legs)for(const l of STKM_MAKE){const v=avg(c=>c.legs[l]?c.legs[l].v:0);if(v)out.legs[l]={v};}}
    for(const l of ['del','rtn']){const v=avg(c=>c[l]?c[l].v:null);if(v!=null)out[l]={v};}
    return out;}
  const shopVal=(l,date)=>{const o=own(shopRow,l,date);return o?o.v:null;};
  const adsOwn=own(shopRow,'ads',WIN);
  Object.assign(C,{EFF,ADKEY,pick,exact,own,nextOn,res,cost,costWin,shopVal,adsOwn});
  // a saved cost without a row: nothing is deleted, nothing uses it
  C.lost=()=>{const a=[];for(const id in docs){const d=docs[id];if(!byId[d.k])a.push(d);}for(const o of ops)if(!byId[o.k]&&!a.some(d=>d.k===o.k&&d.leg===o.leg))a.push({k:o.k,leg:o.leg,n:o.n,v:[o]});return a;};

  /* ---------- the money of each product and of the shop ---------- */
  const T=C.T={net:0,nu:0,gross:0,rets:0,rtd:0,makeN:0,makeBack:0,sleepSug:0,sleepSugN:0,makeSugPcs:0,
    gp:0,netGp:0,noGpN:0,noGpNet:0,cost:0,noCostN:0,noCostPcs:0,restCost:0,makeTie:0,makeProfit:0,makeProfitCare:0,mixN:0,makeNoCostN:0,makeNoCostPcs:0,sleepCost:0,sleepNoCostPcs:0,
    covTyped:0,covShop:0,typedN:0,untypedN:0,makeBackK:0,makeCostN:0,careTie:0,endCost:0,longCost:0,restOverCost:0,orderTie:0,
    ppo:PPO,chg:CHG,orders:ORDERS,tgt:shopVal('tgt',TODAY),run:shopVal('run',TODAY),runW:shopVal('run',WIN),adsTyped:adsOwn?adsOwn.v:null,adsPart:adsOwn&&adsOwn.part||null,now:inp.season||'the season'};
  T.ads=T.adsTyped!=null?T.adsTyped:sameWin&&shop.metaSpend!=null?shop.metaSpend:null;   // not typed: the figure of the loaded file, only for its own days
  for(const p of P){
    T.net+=p.net;T.nu+=p.nu;T.gross+=p.gross;T.rets+=p.rets;T.rtd+=p.rtd;
    if(p.doMake&&p.live){T.makeN++;T.makeBack+=p.back||0;}
    if(!p.seasonOk){if(p.sleep>0){T.sleepSug+=p.sleep*(p.pr||0);T.sleepSugN++;}if(p.doMake)T.makeSugPcs+=p.make;}
    const cw=p.cW=costWin(p),cn=p.cN=cost(p,TODAY),r=p.ret||0;       // the 30 days use the costs in force then, by their days; stock, POs and price room use today's, the newest in force
    if(cw.mix&&p.nu)T.mixN++;
    p.uc=cn.make?cn.make.v:null;p.ucSrc=cn.make?cn.make.src:null;
    // the 30 days: profit = net sales - pieces kept x cost. On Shopify's cost, for the days of the loaded file, Shopify's own figure
    p.srcW=cw.make&&cw.make.src==='typed'?'typed':(sameWin?p.shopGp!=null:!!cw.make)?'shopify':null;   // the days of the file: only where Shopify has a profit figure, as Shopify counts it
    p.gp=p.srcW==='typed'?p.net-p.nu*cw.make.v:p.srcW==='shopify'?(p.shopGp!=null?p.shopGp:p.net-p.nu*cw.make.v):null;p.margin=p.gp!=null&&p.net>0?p.gp/p.net:null;
    // looking ahead, for one piece a customer keeps: returns make 1/(1-r) parcels go out and r/(1-r) come back
    const d=cn.del&&PPO&&CHG!=null?(cn.del.v-CHG)/PPO/(1-r):null,t=cn.rtn&&PPO?cn.rtn.v/PPO*r/(1-r):null,rn=T.run==null||p.pr==null?null:T.run/100*p.pr;
    p.per={price:p.pr,make:p.uc,del:d,rtn:t,run:rn};
    p.left1=p.uc==null||p.pr==null?null:p.pr-p.uc-(d||0)-(t||0)-(rn||0);                     // left of one piece before ads = the most an ad may cost
    p.roas=p.left1>0?p.pr/p.left1:null;p.roasMeta=p.left1>0?p.pr/(1-r)/p.left1:null;
    p.tie=p.uc==null?null:p.make*p.uc;p.profit=p.left1==null?null:p.make*p.left1;
    p.profitCare=p.left1==null?null:p.care*p.left1-(p.make-p.care)*p.uc;                     // the whole PO is made, only the careful count sells: the rest is stock, paid for
    p.perRupee=p.tie>0&&p.profit!=null?p.profit/p.tie:null;p.daysBack=p.tie>0&&p.pace>0&&p.profit>0?p.mk+p.tie/(p.pace*p.pr):null;   // a PO that loses money never pays itself back
    p.cost=p.uc==null?null:p.stock*p.uc;p.sleepCost=p.uc==null?null:p.sleep*p.uc;p.room=p.left1==null?null:p.left1/p.pr;
    if(p.gp!=null){T.gp+=p.gp;T.netGp+=p.net;p.srcW==='typed'?(T.covTyped+=p.net,T.typedN++):T.covShop+=p.net;}else if(p.net){T.noGpN++;T.noGpNet+=p.net;}
    if(p.cost!=null)T.cost+=p.cost;else if(p.stock>0){T.noCostN++;T.noCostPcs+=p.stock;}
    if(!p.live)T.restCost+=p.cost||0;
    if(p.doMake&&p.live){if(p.profit==null){T.makeNoCostN++;T.makeNoCostPcs+=p.make;}else{T.makeTie+=p.tie;T.makeProfit+=p.profit;T.makeProfitCare+=p.profitCare;T.makeBackK+=p.back;T.makeCostN++;T.careTie+=p.care*p.uc;}}
    if(p.sleep>0){if(p.uc==null)T.sleepNoCostPcs+=p.sleep;else{T.sleepCost+=p.sleepCost;p.ends?T.endCost+=p.sleepCost:T.longCost+=p.sleepCost;}}
    if(p.restOver&&p.uc!=null)T.restOverCost+=p.restOver*p.uc;
    if(p.order&&p.tie!=null)T.orderTie+=p.tie;
    p.alive=p.stock>0||p.nu>0||p.ord>0;if(p.alive&&p.ucSrc!=='typed')T.untypedN++;
  }
  T.delTyped=P.some(p=>p.cW.del);T.rtnTyped=P.some(p=>p.cW.rtn);T.delNow=P.some(p=>p.cN.del);T.rtnNow=P.some(p=>p.cN.rtn);
  T.margin=T.netGp>0?T.gp/T.netGp:0;T.covMiss=T.net-T.covTyped-T.covShop;T.makePerRupee=T.makeTie>0?T.makeProfit/T.makeTie:0;
  T.makeBackNo=T.makeBack-T.makeBackK;T.typedShare=T.netGp>0?T.covTyped/T.netGp:0;
  C.roi=P.filter(p=>p.doMake&&p.live&&p.perRupee!=null).sort((a,b)=>b.perRupee-a.perRupee);

  /* the 30 days of a set of products, with an optional what-if s = {dp, dc, dr, del, rtn, run} */
  C.agg=function(ps,s){s=s||{};const dp=s.dp||0,dc=s.dc||0,dr=s.dr||0,o={gross:0,rets:0,dis:0,net:0,netK:0,unkNet:0,unkN:0,legs:{},whole:0,shopCost:0,costAll:0,del:0,delMiss:0,rtn:0,rtnMiss:0,run:0,n:ps.length,typedGp:0,shopGpSame:0};
    const run=s.run!=null?s.run:T.runW;
    for(const p of ps){const g=p.gross*(1+dp),rets=Math.max(0,p.rets*(1+dp)+g*dr),dis=(p.gross-p.rets-p.net)*(1+dp),net=g-rets-dis;
      const kept=Math.min(Math.max(p.ord,p.nu),Math.max(0,p.nu-p.ord*dr)),back=Math.max(0,p.rtd+p.ord*dr),c=p.cW;
      o.gross+=g;o.rets+=rets;o.dis+=dis;o.net+=net;
      if(p.gp==null){if(p.net||net){o.unkNet+=net;o.unkN++;}}
      else{o.netK+=net;let x;
        if(p.srcW==='typed'){x=kept*c.make.v*(1+dc);if(c.make.whole)o.whole+=x;else for(const l of STKM_MAKE)if(c.legs[l])o.legs[l]=(o.legs[l]||0)+kept*c.legs[l].v*(1+dc);
          if(p.shopGp!=null){o.typedGp+=p.gp;o.shopGpSame+=p.shopGp;}else if(p.shopUnit!=null){o.typedGp+=p.gp;o.shopGpSame+=p.net-p.nu*p.shopUnit;}}
        else{x=(p.shopCogs!=null?p.shopCogs*(p.nu>0?kept/p.nu:1):c.make?kept*c.make.v:0)*(1+dc);o.shopCost+=x;}
        o.costAll+=x;}
      if(p.gp==null)continue;                                  // sales with no cost are set aside in the chain: their delivery, returns and running costs are too
      const d=s.del!=null?s.del:c.del?c.del.v:null,t=s.rtn!=null?s.rtn:c.rtn?c.rtn.v:null;
      if(d==null||!PPO||CHG==null){if(p.ord)o.delMiss++;}else o.del+=p.ord/PPO*(d-CHG);
      if(t==null||!PPO){if(back)o.rtnMiss++;}else o.rtn+=back/PPO*t;
      if(run!=null)o.run+=run/100*net;}
    o.runMiss=run==null;o.gp=o.netK-o.costAll;o.margin=o.netK>0?o.gp/o.netK:null;o.retShare=o.gross>0?o.rets/o.gross:0;
    o.adsK=T.ads!=null&&o.net>0?T.ads*o.netK/o.net:null;        // ads are taken off by the share of the sales whose cost is known
    o.left=o.gp-(o.delMiss?0:o.del)-(o.rtnMiss?0:o.rtn)-(o.runMiss?0:o.run);return o;};
  return C;
}
if(typeof module!=='undefined'&&module.exports)module.exports={stkmModel,stkmParse,stkmReadFile,stkmNum,STKM_COLS,STKM_MAKE,STKM_LEG};

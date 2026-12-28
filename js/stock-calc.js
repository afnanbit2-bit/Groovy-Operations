/* Stock calculator: how many pieces to make, what will be left over, what does not sell. The ONE place these rules live.
   Pure: no page, no database, no clock (today is passed in). js/stock-plan-data.js feeds it with what Inventory Intel has loaded.
   Prefix: stk. Rules and result shape: docs/claude/inventory-intel.md, "Stock calculator". Something that is not known is null, never 0. */
const STK={
  // decided by the owner
  sell:45,safety:15,baseDays:10,printDays:3,embDays:3,subDays:3,dyeDays:4,   // days: selling, safety, making (plus printing, embroidery or patches, garment dye)
  inStock:30,                                                     // the pace of a size is counted over its last 30 days in stock
  dead:60,                                                        // days in season without a sale
  sizes:['XS','S','M','L','XL','2XL'],                            // the only sizes made here
  noMake:['Not made here','Accessories','Not a garment'],         // categories that are never made here (jeans, caps, tips)
  buy:'Not made here',                                            // of those, the ones that are ordered from a supplier
  // suggested defaults, one name each, waiting for the owner's yes
  emptyOnce:true,                                                 // a size with no stock cannot sell while its PO is being made: do not make pieces for those days
  slow:0.25,late:5,                                               // careful count: this much slower, and the PO this many days late
  minPO:30,                                                       // the smallest PO for one colour
  retHigh:0.35,retMin:20,                                         // high returns: this share of at least this many pieces
  floor:7,                                                        // fewer days in stock than this count as this many
  half:180,                                                       // six months: more stock than this is on the sell-off list
  few:10,                                                         // an estimate for an empty size needs this many sold pieces on both sides
  retPrior:20                                                     // pieces at the shop's own returns share that steady a product with few orders
};
const STK_SEASONS=[{id:'spring',name:'Spring',start:'02-01'},{id:'summer',name:'Summer',start:'05-01'},{id:'autumn',name:'Autumn',start:'09-01'},{id:'winter',name:'Winter',start:'11-01'}];
const _stkNum=day=>Date.parse(day+'T00:00:00Z')/864e5,_stkDay=n=>new Date(n*864e5).toISOString().slice(0,10);
const _stkUp=x=>Math.max(0,Math.ceil(x-1e-6));   // whole pieces, rounded up; a rounding error of the computer is not a piece
const _stkSum=(l,f)=>l.reduce((s,x)=>s+(f(x)||0),0);
const _stkText=day=>{const d=new Date(day+'T00:00:00Z');return d.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()];};
const _stkList=l=>l.length<2?l.join(''):l.slice(0,-1).join(', ')+' and '+l[l.length-1];
function stkSizeName(z){const s=String(z==null?'':z).trim().toUpperCase();return({SMALL:'S',MEDIUM:'M',LARGE:'L',XXL:'2XL',XXXL:'3XL',ONE:'One size','ONE SIZE':'One size',ONESIZE:'One size',OS:'One size','FREE SIZE':'One size'})[s]||s;}
/* The season of a day (YYYY-MM-DD). Each season ends the day before the next one starts. */
function stkSeason(day,seasons){
  const L=[...(seasons||STK_SEASONS)].sort((a,b)=>a.start<b.start?-1:1),md=day.slice(5);
  return(L.filter(s=>s.start<=md).pop()||L[L.length-1]).id;
}
/* The calendar of one plan: at(n) = the season n days from today (n may be below 0). */
function stkCal(today,seasons){
  const n0=_stkNum(today),m=new Map();
  return{today,seasons:seasons||STK_SEASONS,n0,day:n=>_stkDay(n0+n),at:n=>{let s=m.get(n);if(!s)m.set(n,s=stkSeason(_stkDay(n0+n),seasons));return s;}};
}
/* The days that count for a product with these seasons, when a PO takes `making` days.
   cover = the days a PO must last; sell = those of them in season; run = days until its season ends (180 = no end within six months);
   must = its season ends inside the cover; wait = days until its season starts (0 = in season); again = days until it sells again after the end. */
function stkDays(se,cal,making){
  const on=n=>se.includes(cal.at(n)),cover=STK.sell+making+STK.safety,live=on(0),r={cover,sell:0,live,run:0,wait:0,must:false,ends:false,again:null};
  for(let i=1;i<=cover;i++)if(on(i))r.sell++;
  if(live)while(r.run<STK.half&&on(r.run+1))r.run++;
  else while(r.wait<366&&!on(r.wait))r.wait++;
  r.must=live&&r.sell<cover;r.ends=live&&r.run<STK.half;
  if(r.ends)for(let i=r.run+1;i<r.run+366;i++)if(on(i)){r.again=i;break;}
  return r;
}
/* Days to make it. typed (on the product) wins, then avg (its last 3 finished POs), then the rule. work = {print,emb,sub,dye}, or null when it is not known. */
function stkMaking(p){
  const w=p.work||{},buy=p.cat===STK.buy;
  if(p.typedDays>0)return{days:p.typedDays,from:'Typed on the product',sure:true};
  if(buy)return{days:STK.baseDays,from:"The supplier's time is not known",sure:false};   // whatever its tags say: the supplier does the print and the dye
  if(p.avgDays>0)return{days:p.avgDays,from:'Last 3 finished POs',sure:true};
  return{days:STK.baseDays+(w.print?STK.printDays:0)+(w.emb?STK.embDays:0)+(w.sub?STK.subDays:0)+(w.dye?STK.dyeDays:0),from:p.work?'The rule':'The rule, print and dye not known',sure:!!p.work&&!p.workSug};
}
/* The first month whose records are whole: la = the month it was launched (counted from then), sf = the first full month of the order records. */
function _stkFrom(p){
  const s=p.salesFrom||'';let sf=s.slice(0,7);if(s.slice(8)>'01')sf=_stkDay(Date.UTC(+s.slice(0,4),+s.slice(5,7),1)/864e5).slice(0,7);
  const la=(p.launched||'').slice(0,7);return la||sf?{la,sf}:null;
}
/* Pieces a day from the same season one year before (the one that runs in `start` days), before returns. null = it was not on sale, or no records. */
function _stkLastYear(p,cal,start,from){
  const d=new Date((cal.n0+start)*864e5),s=cal.at(start),of=(y,m)=>stkSeason(_stkDay(Date.UTC(y,m,15)/864e5),cal.seasons);   // a month belongs to the season of its 15th
  let y=d.getUTCFullYear()-1,m=d.getUTCMonth(),u=0,n=0,k=0;
  while(k++<12&&of(m?y:y-1,(m+11)%12)===s){m--;if(m<0){m=11;y--;}}
  for(k=0;k<12&&of(y,m)===s;k++){const key=y+'-'+String(m+1).padStart(2,'0');if(key>=from.la&&key>=from.sf){u+=p.months[key]||0;n+=new Date(Date.UTC(y,m+1,0)).getUTCDate();}if(++m>11){m=0;y++;}}
  return n?u/n:null;
}
/* Pieces ordered one year before in the whole run of seasons that starts in `start` days. null when it was not on sale for all of it. */
function _stkLastRun(p,cal,start,from){
  const ks=new Set();for(let i=start;i<start+366&&p.seasons.includes(cal.at(i));i++){const d=cal.day(i);ks.add((Number(d.slice(0,4))-1)+d.slice(4,7));}
  const a=[...ks].sort();return a.length&&a[0]>from.la&&a[0]>=from.sf?_stkSum(a,k=>p.months[k]):null;
}
const _stkRate=(z,keep)=>z.on>0||z.sold>0?z.sold/Math.max(z.on||0,STK.floor)*keep:null;   // what one size sells a day; null = no day in stock, so not known
const _stkBack=(p,share)=>share==null||p.ord==null?null:((p.rtd||0)+STK.retPrior*share)/(p.ord+STK.retPrior);   // the share that comes back
/* The pace, after returns (keep = the share customers keep). mode: sizes = each size over its own days in stock; last = the same season last year (an estimate);
   none = nothing to go on. A size with no day in stock has pace null: it is not known, not 0. */
function stkPace(p,keep,cal,days){
  const known=p.sizes.some(z=>z.on!=null),first=_stkFrom(p);
  if(days.live&&p.sizes.some(z=>z.on>0)){
    const sizes=p.sizes.map(z=>_stkRate(z,keep));
    return{mode:'sizes',sizes,total:_stkSum(sizes,v=>v)};
  }
  if(days.live&&!known)return{mode:'none',total:null,why:'The days in stock are not known yet'};
  const ly=first?_stkLastYear(p,cal,days.wait,first):null;
  return ly==null?{mode:'none',total:null,why:days.live?'Empty all month, and no sales in this season last year to go on':'No sales in its season last year to go on'}:{mode:'last',total:ly*keep};
}
/* Pieces to make for one size (or for a whole product when only its total is known).
   q = stock, below 0 = sold but not delivered; pace a day; pos = open POs [{q,in}] (in = days until they arrive); sell = selling days counted; making = days until a new PO arrives.
   The first pieces of an open PO go to the customers who wait, once. pace2 = the pace after the new pieces arrive (the careful count). */
function stkMake(q,pace,pos,sell,making,pace2){
  const m=Math.min(making,sell),v=pace2==null?pace:pace2;
  let s=Math.max(0,q),owed=Math.max(0,-q);
  if(!STK.emptyOnce)return _stkUp(v*sell-s-_stkSum(pos,o=>o.q)+owed);
  let t=0;[...pos].sort((a,b)=>a.in-b.in).forEach(o=>{const at=Math.min(o.in,m),pay=Math.min(owed,o.q);s=Math.max(0,s-pace*(at-t))+o.q-pay;owed-=pay;t=at;});
  return _stkUp(v*(sell-m)-Math.max(0,s-pace*(m-t))+owed);
}
/* Pieces still there after `run` days at this pace. */
function stkLeft(q,pace,run){return Math.max(0,Math.floor(q-pace*run+1e-6));}
/* Days in season, on the shelf, without a sale, counted back from yesterday. Stops at 60 (dead). null = the last sale is not known. */
function stkDead(p,cal){
  const from=p.lastSale||[p.launched,p.salesFrom].filter(Boolean).sort().pop();if(!from)return null;
  const out=new Set(p.outDays||[]),end=_stkNum(from)-cal.n0;let n=0;
  for(let i=-1;i>(p.lastSale?end:end-1)&&i>-400&&n<STK.dead;i--)if(p.seasons.includes(cal.at(i))&&!out.has(cal.day(i)))n++;
  return n;
}
/* Shares a whole number out by weight; the rounding goes to the largest remainders. */
function _stkShare(n,w){
  const t=_stkSum(w,x=>x);if(!(t>0))return w.map(()=>null);
  const a=w.map(x=>n*x/t),f=a.map(Math.floor);let r=n-_stkSum(f,x=>x);
  a.map((x,i)=>[x-f[i],i]).sort((x,y)=>y[0]-x[0]||x[1]-y[1]).slice(0,r).forEach(([,i])=>f[i]++);return f;
}
/* The pieces of the open POs for each size. A PO without sizes is shared out by pace. up = its pieces that are already on Shopify: they are in the stock, so they are not counted again. */
function _stkPOs(p,making,pace){
  const by=p.sizes.map(()=>[]),all=[];
  (p.pos||[]).forEach(o=>{
    const n=Math.max(0,o.q-(o.up||0)),at=Math.max(0,making-(o.age||0));if(!n)return;all.push({q:n,in:at});
    const w=p.sizes.map((z,i)=>o.sizes?_stkSum(Object.entries(o.sizes),([k,x])=>stkSizeName(k)===z.z?Number(x):0):pace.sizes&&pace.sizes[i]||0);
    _stkShare(n,w).forEach((x,i)=>{if(x)by[i].push({q:x,in:at});});
  });
  return{by,all,n:_stkSum(all,o=>o.q)};
}
function _stkOne(p,cal,O){
  const mk=stkMaking(p),d=stkDays(p.seasons,cal,mk.days),it={p,id:p.id,code:p.code,name:p.name,cat:p.cat,sub:p.sub,price:p.price==null?null:p.price,ignored:!!p.ignored,making:mk,days:d};
  it.made=!STK.noMake.includes(p.cat)&&!p.retired;it.buy=p.cat===STK.buy&&!p.retired;
  it.returns=_stkBack(p,O.share);
  it.retHigh=p.ord>=STK.retMin&&p.rtd/p.ord>=STK.retHigh;
  const keep=1-(it.returns||0),pace=stkPace(p,keep,cal,d),po=_stkPOs(p,mk.days,pace),late=Math.min(d.sell,mk.days+(d.must?O.late:0));
  it.mode=pace.mode;it.pace=pace.total;it.onOrder=po.n;it.estimate=pace.mode==='last';it.why0=pace.why||'';
  const noStock=p.sizes.some(z=>z.q==null);
  it.stock=noStock?null:_stkSum(p.sizes,z=>Math.max(0,z.q));it.owed=noStock?null:_stkSum(p.sizes,z=>Math.max(0,-z.q));
  it.sizes=p.sizes.map((z,i)=>({z:z.z,q:z.q,on:z.on,sold:z.sold,pace:pace.sizes?pace.sizes[i]:null,po:_stkSum(po.by[i],o=>o.q),off:it.made&&!STK.sizes.includes(z.z),empty:false,est:null,estMake:null,make:null,care:null,left:null,lostDay:null,lasts:null}));
  it.make=it.care=it.left=it.lostDay=null;
  if(noStock||pace.mode==='none')return it;
  if(pace.mode==='sizes'){
    it.make=it.care=it.left=it.lostDay=0;
    it.sizes.forEach((z,i)=>{
      const v=z.pace||0;z.empty=z.pace==null&&z.q<=0;
      if(z.q>0){z.left=stkLeft(z.q,v,d.run);z.lasts=v>0?z.q/v:null;it.left+=z.left;}
      if(z.pace!=null&&p.price!=null){z.lostDay=z.q<=0?v*p.price:0;it.lostDay+=z.lostDay;}
      if(z.off||z.pace==null&&z.q>=0)return;                                                // no pace: nothing to count with (an empty size gets an estimate later)
      z.make=stkMake(z.q,v,po.by[i],d.sell,mk.days);z.care=stkMake(z.q,v,po.by[i],d.sell,late,v*(1-O.slow));
      it.make+=z.make;it.care+=z.care;
    });
  }else{                                                                                     // one pace for the whole product, last year's
    const v=pace.total,m=d.live?mk.days:0,q=it.stock-it.owed,w=p.sizes.map((z,i)=>it.sizes[i].off?0:z.all||0),W=_stkSum(w,x=>x);
    it.make=stkMake(q,v,po.all,d.sell,m);it.care=d.live?stkMake(q,v,po.all,d.sell,late,v*(1-O.slow)):null;
    if(d.live){it.left=stkLeft(it.stock,v,d.run);it.lostDay=p.price==null?null:it.stock<=0?v*p.price:0;}
    if(W)_stkShare(it.make,p.sizes.map((z,i)=>Math.max(0,w[i]/W*(it.make+Math.max(0,q)+po.n)-Math.max(0,z.q)-it.sizes[i].po))).forEach((x,i)=>{if(!it.sizes[i].off)it.sizes[i].make=x;});   // each size by its share of all pieces sold
  }
  if(p.price==null)it.lostDay=null;
  return it;
}
/* A product with no season cannot be planned, so it gets no quantity. What it sells a day does not need a season, so an empty size that was selling is still seen:
   out = its empty sizes that sold in their last days in stock, with those that were empty all month (pace null) when the product sells at all. */
function _stkBare(p,share){
  const keep=1-(_stkBack(p,share)||0),sizes=p.sizes.map(z=>{const v=_stkRate(z,keep);return{z:z.z,q:z.q,on:z.on,sold:z.sold,all:z.all||0,pace:v,lasts:z.q>0&&v>0?z.q/v:null};}),sells=sizes.some(z=>z.pace>0);
  const out=p.retired||!sells?[]:sizes.filter(z=>z.q!=null&&z.q<=0&&(z.pace>0||z.pace===null&&z.on===0&&z.all>0));
  return{p,id:p.id,code:p.code,name:p.name,why:'No season yet',hint:p.oldSeason||'',ignored:!!p.ignored,making:stkMaking(p),sizes,out,pace:sells?_stkSum(sizes,z=>z.pace):null,
    stock:p.sizes.some(z=>z.q==null)?null:_stkSum(p.sizes,z=>Math.max(0,z.q)),lostDay:p.price==null?null:_stkSum(out,z=>z.pace)*p.price};
}
/* A size in season that was empty all month has no pace of its own. Its estimate stands beside the count, never in it: the pace of the product's sizes in stock,
   times the usual share of that size against those same sizes in the other products of its kind. Too few sold pieces on either side: not known. */
function _stkEstimate(items){
  const kin=new Map();items.forEach(i=>{if(i.mode==='sizes'){const k=i.cat+'>'+i.sub;kin.set(k,[...kin.get(k)||[],i]);}});
  items.forEach(it=>{
    it.empty=it.sizes.filter(z=>z.empty&&!z.off);it.est=it.empty.length?0:null;it.estNo=0;it.estCounts=false;if(!it.empty.length)return;
    const inS=it.sizes.filter(z=>z.pace!=null),own=_stkSum(inS,z=>z.pace),names=inS.map(z=>z.z),m=Math.min(it.making.days,it.days.sell);
    it.empty.forEach(e=>{
      let a=0,b=0,n=0;
      kin.get(it.cat+'>'+it.sub).forEach(k=>{if(k===it)return;const x=k.sizes.find(z=>z.z===e.z&&z.pace!=null),y=k.sizes.filter(z=>z.pace!=null&&names.includes(z.z));if(x&&y.length){a+=x.pace;n+=x.sold;b+=_stkSum(y,z=>z.pace);}});
      if(_stkSum(inS,z=>z.sold)<STK.few||n<STK.few||!(b>0)){it.estNo++;return;}
      e.est=own*a/b;e.estMake=Math.max(0,stkMake(0,e.est,[{q:Math.max(0,e.po-Math.max(0,-e.q)),in:m}],it.days.sell,it.making.days));it.est+=e.estMake;
    });
    if(it.estNo===it.empty.length)it.est=null;
    it.estCounts=it.made&&it.make<STK.minPO&&it.make+(it.est||0)>=STK.minPO;                 // not a PO only because the empty size is not counted
  });
}
function _stkWhy(it,cal){
  const p=it.p,d=it.days,out=[],many=!!p.pos&&p.pos.length>1,add=(k,t)=>out.push({k,t}),em=it.sizes.filter(z=>!z.off&&z.q<=0).map(z=>z.z),n1=x=>Math.round(x*10)/10;
  if(it.stock===null)add('nostock','The stock is not known');
  if(em.length&&d.live)add('empty',em.length===it.sizes.filter(z=>!z.off).length?'Every size is empty':_stkList(em)+(em.length>1?' are empty':' is empty'));
  if(it.pace!=null)add('pace',(it.estimate?'Sold ':'Sells ')+n1(it.pace)+' a day'+(it.estimate?' in the same season last year, an estimate':''));
  else if(it.why0)add('nopace',it.why0);
  if(it.owed>0)add('owed',it.owed+(it.owed===1?' piece is':' pieces are')+' sold and not delivered yet');
  if(it.onOrder>0)add('po',it.make===0?(many?'The open POs, '+it.onOrder+' pieces, cover it':'The open PO of '+it.onOrder+' pieces covers it'):it.onOrder+' pieces are on '+(many?p.pos.length+' open POs':'an open PO')+' and are taken off');
  if(p.pos===null)add('nopo','Open POs could not be read, so none are taken off');
  if(it.make>0){
    if(!d.live)add('wait','Its season starts '+_stkText(cal.day(d.wait))+', so start by '+_stkText(cal.day(it.startIn)));
    else if(d.must)add('end',d.sell>it.making.days?'A PO today arrives '+_stkText(cal.day(it.making.days))+', '+(d.run-it.making.days)+' days before its season ends':'Its season ends before a PO today arrives');
    if(p.launched&&cal.n0-_stkNum(p.launched)<90)add('new','On sale for less than 90 days, so its pace may still change');
    if(it.retHigh)add('returns',Math.round(p.rtd/p.ord*100)+'% comes back: check the size chart and the quality first');
  }
  if(it.empty.length)add('estimate',_stkList(it.empty.map(z=>z.z))+(it.empty.length>1?' were':' was')+' empty all month: '+(it.est==null?'not known how many':'about '+it.est+' more'+(it.estNo?', the rest not known':'')));
  if(it.left>0)add('left',it.left+(d.ends?' will be left when its season ends '+_stkText(cal.day(d.run)):' are more than six months of stock'));
  if(!p.seasonOk)add('season','Season suggested, not approved');
  if(!it.making.sure&&!it.buy)add('making',p.work?'Print and dye suggested, not approved':'Print and dye not known, '+it.making.days+' days counted');
  return out;
}
/* The whole plan. products = the input described in docs/claude/inventory-intel.md. today = 'YYYY-MM-DD' (Pakistan).
   opts: seasons (the owner's chain), slow, late (the careful count), nothing else. A product with no season, no stock figure or no pace is in `missing`, never counted as 0.
   bare = every product without a season, with its pace; blind = those of them that are empty in a size that was selling, the one that loses most first. */
function stkPlan(products,today,opts){
  opts=opts||{};
  const cal=stkCal(today,opts.seasons),ro=products.filter(p=>p.ord!=null),ord=_stkSum(ro,p=>p.ord),share=ord?_stkSum(ro,p=>p.rtd)/ord:null;
  const O={share,slow:opts.slow==null?STK.slow:opts.slow,late:opts.late==null?STK.late:opts.late},ready=products.filter(p=>p.seasons&&p.seasons.length);
  const items=ready.map(p=>_stkOne(p,cal,O));_stkEstimate(items);
  let left=0;while(cal.at(left+1)===cal.at(0)&&left<366)left++;
  items.forEach(it=>{
    const p=it.p,d=it.days,m=x=>x==null||p.price==null?null:x*p.price;
    it.live=d.live;it.startIn=d.live?0:Math.max(0,d.wait-it.making.days);it.back=m(it.make);it.leftValue=m(it.left);it.retail=m(it.stock);
    it.needPace=d.ends&&it.stock>0&&d.run?it.stock/d.run:null;
    it.idle=d.live&&it.stock>0?stkDead(p,cal):null;it.dead=it.idle!=null&&it.idle>=STK.dead;
    const from=_stkFrom(p),u=!d.live&&it.stock>0&&from?_stkLastRun(p,cal,d.wait,from):null;
    it.lastRun=u;it.restOver=u==null?null:Math.max(0,Math.round(it.stock-u*(1-(it.returns||0))));   // resting stock above what it sold in all of its last season
    it.isPO=it.made&&it.make>=STK.minPO;it.isSmall=it.made&&d.live&&it.make>0&&it.make<STK.minPO;it.isOrder=it.buy&&d.live&&it.make>0;
    it.why=_stkWhy(it,cal);
  });
  const L=items.filter(i=>!i.ignored),desc=(...f)=>(a,b)=>{for(const g of f){const x=(g(b)||0)-(g(a)||0);if(x)return x;}return a.code<b.code?-1:1;};
  const lost=i=>i.lostDay,back=i=>i.back,lv=i=>i.leftValue,ret=i=>i.retail;
  const make={now:L.filter(i=>i.isPO&&i.live).sort(desc(i=>!i.retHigh,lost,back)),next:L.filter(i=>i.isPO&&!i.live).sort(desc(back)),small:L.filter(i=>i.isSmall).sort(desc(lost,back)),
    empty:L.filter(i=>i.made&&i.empty.length).sort(desc(i=>i.estCounts,i=>i.est,back)),order:L.filter(i=>i.isOrder).sort(desc(lost,back))};
  const sell={end:L.filter(i=>i.left>0&&i.days.ends).sort(desc(lv)),long:L.filter(i=>i.left>0&&!i.days.ends).sort(desc(lv)),rest:L.filter(i=>!i.live&&i.stock>0).sort(desc(ret)),dead:L.filter(i=>i.dead).sort(desc(ret))};
  const bare=products.filter(p=>!ready.includes(p)).map(p=>_stkBare(p,share)),open=bare.filter(b=>!b.ignored),blind=open.filter(b=>b.out.length).sort(desc(lost,i=>i.pace));
  const missing=[...open,
    ...L.filter(i=>i.stock===null||i.pace===null).map(i=>({id:i.id,code:i.code,name:i.name,stock:i.stock,why:i.stock===null?'The stock is not known':i.why0,hint:''}))];
  // sums of a list: n products, pcs pieces, value at selling price; noPrice = how many of them have no price, so are not in the value; sug = pieces of products whose season nobody approved
  const sum=(l,f,g)=>({n:l.length,pcs:_stkSum(l,f),value:_stkSum(l,g),noPrice:l.filter(i=>i.price==null).length,sug:_stkSum(l.filter(i=>!i.p.seasonOk),f)});
  const mk=i=>i.make,lf=i=>i.left,st=i=>i.stock,must=make.now.filter(i=>i.days.must),losing=L.filter(i=>i.lostDay>0);
  const T={now:Object.assign(sum(make.now,mk,back),{care:_stkSum(make.now,i=>i.care),must:must.length,mustPcs:_stkSum(must,mk),mustCare:_stkSum(must,i=>i.care),retHigh:make.now.filter(i=>i.retHigh).length}),
    next:sum(make.next,mk,back),small:sum(make.small,mk,back),order:sum(make.order,mk,back),
    empty:{n:make.empty.length,sizes:_stkSum(make.empty,i=>i.empty.length),pcs:_stkSum(make.empty,i=>i.est),unknown:_stkSum(make.empty,i=>i.estNo),more:make.empty.filter(i=>i.estCounts).length},
    end:sum(sell.end,lf,lv),long:sum(sell.long,lf,lv),rest:Object.assign(sum(sell.rest,st,ret),{over:_stkSum(sell.rest,i=>i.restOver)}),dead:sum(sell.dead,st,ret),
    losing:{n:losing.length,day:_stkSum(losing,lost),make:_stkSum(make.now,lost)},stock:sum(L.filter(i=>i.stock>0),st,ret),missing:missing.length,noSeason:open.length,ignored:products.filter(p=>p.ignored).length,all:products.length};
  const s=cal.seasons.find(x=>x.id===cal.at(0));
  return{bare:new Map(bare.map(b=>[b.id,b])),blind,today,season:{id:s.id,name:s.name,left,ends:cal.day(left)},slow:O.slow,late:O.late,returns:share,make,sell,missing,ignored:items.filter(i=>i.ignored),items,by:new Map(items.map(i=>[i.id,i])),T};
}

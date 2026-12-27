/* What the stock calculator (js/stock-calc.js) is fed with: the records Inventory Intel and the Product library have ALREADY loaded. Writes nothing; the only read is stkLibrary() for people without the library page.
   Prefix: stkd (stkPlanNow is the one door). What is not loaded or not known is null, and plan.state says which part. docs/claude/inventory-intel.md, "Stock calculator". */
const STKD_LOOK=60;        // a size's last 30 days in stock are looked for in this many days
const STKD_KNOWN=20;       // of the last 30 days, at least this many must have a stock count by size; fewer: the days in stock are "not known"
const STKD_RETURNS=90;     // returns are counted on the orders of this many days, because a parcel comes back weeks after it was ordered
let _stkdMemo=null,_stkdLib=null;

/* The library's copy on this device, when the library was not opened yet in this visit. Gives true when there is a copy. The three who have the library: no database read.
   Everyone else in Inventory Intel cannot open the library, so the product records and the season list (nothing more) are read here: all of them once per device, then only what changed. */
function stkLibrary(){
  if(_plibD&&(_plibD.art||plibCanEdit()))return Promise.resolve(!!_plibD.art);
  if(!_stkdLib)_stkdLib=(async()=>{
    try{
      await _plibOpenCopy();
      if(!plibCanEdit()&&!_siOffBlocked()){await Promise.all(['art','sea'].map(k=>_plibRead(k,'',!_plibD[k]||k==='sea')));_plibKeep();}
    }catch(e){console.warn('[stock plan] library copy:',e&&e.message);}
    _stkdLib=null;return!!(_plibD&&_plibD.art);
  })();
  return _stkdLib;
}
/* Every counted sale by code and size and day, BEFORE returns: {code:{S:Map(day -> pieces)}}, with the pieces that came back beside it. Voided and cancelled orders are left out by _siClean. */
function _stkdSales(cl){
  const by=new Map(),get=c=>{let o=by.get(c);if(!o)by.set(c,o={sizes:{},days:new Map(),back:new Map()});return o;};
  const add=(code,sku,li,day,n)=>{const o=get(code),z=stkSizeName(_siAxSizeOf(sku,li)),m=o.sizes[z]||(o.sizes[z]=new Map());m.set(day,(m.get(day)||0)+n);o.days.set(day,(o.days.get(day)||0)+n);};
  cl.lineItems.forEach(r=>add(r.code,r.nsku,r.li,r.day,r.qty));
  cl.excluded.forEach(x=>{if(x.kind!=='refunded')return;add(x.code,x.sku,null,x.day,x.qty);const b=get(x.code).back;b.set(x.day,(b.get(x.day)||0)+x.qty);});
  return by;
}
/* Which sizes were in stock at the close of each day: {code:{day:Set of sizes}}, from the folds of the daily stock records. */
function _stkdStock(ins,from){
  const by=new Map();
  ins.forEach((l,day)=>{if(day>=from)l.forEach(([c,t])=>{let o=by.get(c);if(!o)by.set(c,o={});o[day]=new Set(t.split(' ').map(x=>stkSizeName(_siAxSizeOf(x?c+'-'+x:c,null))));});});
  return by;
}
/* The last 30 days on which a size could be bought: in stock at the close of the day or of the day before, or sold that day. A size with no such day in the last 30 days was empty all month: 0 days. */
function _stkdDays(z,stock,sold,ins,today){
  let on=0,n=0;
  for(let i=1;i<=STKD_LOOK&&on<STK.inStock;i++){
    if(i===STK.inStock+1&&!on)break;
    const d=_siAxDayAdd(today,-i),e=_siAxDayAdd(d,-1),s=sold&&sold.get(d)||0;
    if(!ins.has(d)||!ins.has(e))continue;                                       // no count of that day: it is not used, on either side
    if(s>0||stock&&(stock[d]&&stock[d].has(z)||stock[e]&&stock[e].has(z))){on++;n+=s;}
  }
  return{on,sold:n};
}
function _stkdInput(today){
  const idx=_siAxIndex(),cl=_siCleanLast,sales=_stkdSales(cl),ins=_siHistState==='ok'&&_siHistIn||new Map(),stock=_stkdStock(ins,_siAxDayAdd(today,-STKD_LOOK-2));
  let known=0;for(let i=1;i<=STK.inStock;i++){const d=_siAxDayAdd(today,-i);if(ins.has(d)&&ins.has(_siAxDayAdd(d,-1)))known++;}
  const lib=_plibD&&_plibD.art?_plibModel():null,synced=idx.quality.returns.synced,retFrom=_siAxDayAdd(today,-STKD_RETURNS),q={},prod={};
  for(const id in _siSnapshot.items){const x=_siSnapshot.items[id]||{},c=_siAxCode(x.sku);if(!c)continue;const o=q[c]||(q[c]={}),z=stkSizeName(_siAxSizeOf(x.sku,null));o[z]=(o[z]||0)+(Number(x.available)||0);}   // below 0 stays below 0: sold, not delivered
  cl.products.forEach(p=>{const o=prod[p._code]||(prod[p._code]={price:null,live:false});if(o.price===null&&Number(p.price)>0)o.price=Number(p.price);if(!p.status||p.status==='active')o.live=true;});
  const products=[];
  idx.list.forEach(a=>{
    const it=lib&&(lib.by.get(a.code)||lib.by.get(a.code+'-T')),pr=prod[a.code]||{},have=q[a.code],s=sales.get(a.code)||{sizes:{},days:new Map(),back:new Map()},A=it&&it.a||{};
    const names=[...new Set(have?Object.keys(have):Object.keys(s.sizes))].sort(_siAxSizeSort);
    if(!names.length||!pr.live&&!(have&&Object.values(have).some(n=>n>0)))return;      // no longer sold and nothing left of it
    const [cat,sub]=it?[it.group,it.kind]:_plibKind(a.code,a.category,names.some(z=>/^\d\d$/.test(z)));
    if(cat==='Not a garment')return;
    const months={};let last='',ord=0,rtd=0;
    s.days.forEach((n,d)=>{months[d.slice(0,7)]=(months[d.slice(0,7)]||0)+n;if(d>last)last=d;if(d>=retFrom&&d<today)ord+=n;});s.back.forEach((n,d)=>{if(d>=retFrom&&d<today)rtd+=n;});
    const tag=k=>it&&Array.isArray(it.tags[k])?it.tags[k]:[],des=tag('design'),prn=plibPrintTags(des,tag('method')),w=it&&(it.work||it.po.work),lead=it?_plibLead(it,{}):null,po=_siPoOpenFor(a.code,today),old=_siMetaOf(a.code).season||it&&it.old;
    const other=new Set((it&&it.others||[]).map(p=>p.fbKey||p.id)),mine=o=>!other.has(o.id);   // POs under this code with another product's name (js/product-library.js): not counted, as New PO says
    const raised=new Map((_siPoByCode.get(a.code)||[]).map(x=>[x.id,x]));
    products.push({id:a.code,code:a.code,name:it?it.name:a.name,img:it&&it.img||a.img||'',cat,sub,retired:!!(it&&it.ret),ignored:_siIgnored(a.code),
      seasons:it&&it.seasons||null,seasonOk:!!it&&plibApproved(it.a),oldSeason:old?_PLIB_OLDMARK[old]||'':'',price:pr.price==null?null:pr.price,
      launched:_siAxLiveDay(a)||a.firstDay||'',salesFrom:idx.cov||'',months,lastSale:last||null,ord:synced?ord:null,rtd:synced?rtd:null,
      typedDays:A.leadDays||null,avgDays:lead&&lead.from==='Last 3 finished POs'?lead.auto:null,
      work:w?{print:!!w.printing,emb:!!w.embroidery,sub:!!w.sublimation,dye:!!w.dye}:des.length?{print:prn.printing,sub:prn.sublimation,emb:des.includes('Embroidered')||des.includes('Patches'),dye:tag('washed').includes('Garment dye')}:null,workSug:!(it&&it.work),
      pos:po.state==='ok'?po.open.filter(mine).map(o=>({id:o.id,q:o.qty,up:o.up||0,age:o.ageDays,got:o.got!=null,sizes:(raised.get(o.id)||{}).sizes||null})):null,
      oldPos:po.state==='ok'?po.legacy.filter(o=>o.got==null).filter(mine).map(o=>({id:o.id,q:o.qty})):[],   // old style, under 45 days, not seen arriving or finished: only said on the row, in no quantity
      outDays:_siHist&&_siHist.byCode.get(a.code)?[..._siHist.byCode.get(a.code)].filter(x=>x[1]===0).map(x=>x[0]):[],
      sizes:names.map(z=>{const m=s.sizes[z],d=known<STKD_KNOWN?{on:null,sold:null}:_stkdDays(z,stock.get(a.code),m,ins,today);let all=0;if(m)m.forEach(n=>{all+=n;});return{z,q:have?have[z]:null,on:d.on,sold:d.sold,all};})});
  });
  return{products,state:{stock:_siSnapshot.date||null,sizeDays:known,sizeDaysOk:known>=STKD_KNOWN,history:_siHistState,salesFrom:idx.cov||null,returns:synced,pos:_siPoState,ignore:_siMetaState,library:!!lib,
    noCode:lib?lib.items.filter(i=>!i.code).length:null}};
}
/* The plan for today from what is loaded now, or null while Inventory Intel has not loaded. opts: slow and late (the careful count).
   plan.state says what is missing: sizeDaysOk false = no pace yet; library false = no seasons; returns false = before returns; pos and ignore: 'ok' or not. */
function stkPlanNow(opts){
  if(!_siLoaded||!_siSnapshot||!_siSnapshot.items)return null;
  const o=opts||{},today=_siPktDate(0),idx=_siAxIndex(),lib=_plibD&&_plibD.art?_plibModel():null;
  const key=[today,idx,_siHistIn,_siHistState,_siIgKey(),_siMetaState,_siPoSig(),lib],same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
  if(!_stkdMemo||!same(_stkdMemo.key,key))_stkdMemo={key,input:_stkdInput(today),plans:new Map()};
  const k=[o.slow,o.late].join('|'),m=_stkdMemo;
  if(!m.plans.has(k))m.plans.set(k,Object.assign(stkPlan(m.input.products,today,{slow:o.slow,late:o.late,seasons:_plibSeasons()}),{state:m.input.state}));
  return m.plans.get(k);
}

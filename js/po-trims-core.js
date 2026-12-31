/* js/po-trims-core.js: the trims of one PO, the rules. Prefix: trp. Pure: no page, no database. Loaded after js/trims.js (what a PO needs) and js/store.js (_trimSizeDeduction).
   The record is po_issue_requests/PIR-<PO>. A line: {lineId,itemCode,itemName,qtyPerPiece,required,issued,shortfall,pricePerUnit,bySize?,issuedBySize?}; `issued` = set aside, already off the shelf stock.
   Optional since 31 Dec 2026 (a request without them works): on the request `trims` (the product's list when the PO was made: a running PO keeps it), `sig` (which count this is), `bags`
   ({sew|labels:{at,by,byName}|null}: given to stitching); on a line `k` (its name from count to count), `bag` ('sew'|'labels'), `hand` ('qty'|'swap'|'add'|'remove': changed by hand and approved),
   `took` (from which boxes of a sized item). docs/claude/po-trims.md */
const TRP_BAGS=Object.freeze({sew:'For sewing',labels:'Labels, after garment dye'});
const _trpN=v=>Math.round((parseFloat(v)||0)*1e6)/1e6;
const _trpSum=o=>_trpN(Object.values(o||{}).reduce((a,v)=>a+(Number(v)||0),0));
const _trpObj=(o,f)=>Object.fromEntries(Object.entries(o||{}).map(([k,v])=>[k,f(k,v)]).filter(e=>e[1]>0));
const trpCut=po=>!!(po&&po.cutQty&&Object.values(po.cutQty).some(v=>parseFloat(v)>0));
const trpNew=po=>!!po&&po.flow===2;
const trpOff=po=>!!po&&po.poStatus==='cancelled';
// Live: the cut is saved. Before that it is a draft for the Store.
const trpLive=po=>trpCut(po)&&!trpOff(po);
const trpDye=po=>!!(po&&po.flow===2&&po.work&&po.work.dye);
const trpBags=po=>trpDye(po)?['sew','labels']:['sew'];

/* ── the count ── */
// The PO as it is counted: once it is cut, every trim follows the cut pieces.
const _trpPo=po=>trpCut(po)?Object.assign({},po,{qty:_trpSum(po.cutQty)}):po;
// The same text for the same count: product and pieces by size.
const trpSig=po=>JSON.stringify([po.code||'',trpCut(po)?'cut':'',Object.entries(trimRun(_trpPo(po)).n).sort()]);
// Names for the lines, in their order: the same item twice gets |2.
function _trpKeys(){const n={};return l=>{const b=l.itemCode+(l.bySize?'|z':'');n[b]=(n[b]||0)+1;return n[b]>1?b+'|'+n[b]:b;};}
// What was changed by hand. A request from before has no mark: a line with no amount a piece was added, one that is not its own sum was typed.
const _trpHand=(l,qty)=>l.hand||(l.k||l.bySize?'':!l.qtyPerPiece?'add':l.required!==Math.ceil(l.qtyPerPiece*(qty||1))?'qty':'');
/* The trims list of a request from before, read back from its own lines, so a later change of the product does not reach it. */
function trpOldTrims(req,po){
  const run=trimRun({qty:req.poQty,sizes:po.sizes}).n;
  return(req.snapshot||[]).filter(l=>['','swap'].includes(_trpHand(l,req.poQty))).map(l=>{
    const t={itemCode:l.itemCode,itemName:l.itemName,qtyPerPiece:l.qtyPerPiece,pricePerUnit:l.pricePerUnit||0};
    if(l.bySize)t.bySize=Object.fromEntries(Object.keys(run).filter(Boolean).map(z=>[z,{qtyPerPiece:_trpN((l.bySize[z]||0)/run[z])}]));
    return t;
  });
}
// The bag somebody chose for a store item on the product's list, or ''.
const _trpBagIn=(trims,code)=>((trims||[]).find(t=>t.bag&&(t.itemCode===code||Object.values(t.bySize||{}).some(x=>x.itemCode===code)))||{}).bag||'';
/* What each size needs of a plain line whose store item is kept by size (size labels), or null: a line of this kind is counted size by size, so 3 S are no M. Not when the amount was typed by hand,
   when some pieces have no size, or when the item has none of these sizes. */
function _trpEach(l,item,po){
  if(!trpNew(po)||!item||!item.sizeSpecific||l.hand==='qty'||!(l.qtyPerPiece>0))return null;
  const n=trimRun(_trpPo(po)).n,box=new Set(Object.keys(item.sizes||{}).map(_trimSize)),zs=Object.keys(n);
  return!n['']&&zs.some(z=>box.has(z))?Object.fromEntries(zs.map(z=>[z,_trpN(n[z]*l.qtyPerPiece)])):null;
}
const trpBagOf=(l,item)=>l.bag||(/label/i.test([item&&item.category,item&&item.name,l.itemName].join(' '))?'labels':'sew');
/* Count again. req: the request as it is now, or null. trims: the list to count from. find(code): the store item, or undefined when the Store is not in memory. id(): a new line id.
   What is set aside stays on its line, what was changed by hand stays as it was approved. Gives the fields to save: {snapshot,trims,sig,note,status}. */
function trpCount(req,po,trims,find,id){
  const same=!!req&&(req.productCode||'')===(po.code||''),need=trimNeed(trims,_trpPo(po),t=>t.qtyPerPiece||1),was={},key=_trpKeys(),oldKey=_trpKeys(),done=new Set();
  (req&&req.snapshot||[]).forEach(l=>{const hand=same?_trpHand(l,req.poQty):'';was[l.k||(hand==='add'||!l.qtyPerPiece&&!l.bySize?'+'+l.lineId:oldKey(l))]=Object.assign({},l,hand?{hand}:{});});
  const short=(l,o)=>{const i=find(l.itemCode);if(!i)return o?o.shortfall||0:trpGap(l).more;const t=trimTake(i,l);return Math.max(0,_trpN(trpGap(l).more-(t?t.qty:gvdBalance(i))));};
  const lines=need.lines.map(c=>{
    const k=key(c),o=was[k];done.add(k);
    if(o&&(o.hand==='qty'||o.hand==='remove'))return Object.assign({},o,{k});
    const l=Object.assign({lineId:id()},o,{itemCode:o&&o.hand==='swap'?o.itemCode:c.itemCode,itemName:o&&o.hand==='swap'?o.itemName:c.itemName||c.itemCode,qtyPerPiece:c.qtyPerPiece,required:c.required,pricePerUnit:c.pricePerUnit||0,issued:o&&o.issued||0,k});
    delete l.bySize;
    // Kashif's page has no store items: a line that was by size stays by size
    const item=find(l.itemCode),each=c.bySize||l.issued>0&&!l.took&&!l.issuedBySize?null:_trpEach(l,item||o&&o.bySize&&{sizeSpecific:true,sizes:trimRun(_trpPo(po)).n},po);
    if(c.bySize)l.bySize=c.bySize;
    else if(each){l.bySize=each;l.required=Math.ceil(_trpSum(each));if(l.took){l.issuedBySize=l.took;delete l.took;}_trpFull(l);}
    else if(l.issuedBySize){l.took=l.took||l.issuedBySize;delete l.issuedBySize;}
    const bag=o&&o.bag||_trpBagIn(trims,c.itemCode)||(item?trpBagOf(l,item):'');if(bag)l.bag=bag;
    l.shortfall=short(l,o);return l;
  });
  Object.keys(was).filter(k=>!done.has(k)&&(was[k].hand||was[k].issued>0)).forEach(k=>{const o=Object.assign({},was[k],{k});if(!o.hand){o.required=0;delete o.bySize;}lines.push(o);});   // not needed any more: only what is set aside for it is left, to put back
  return{snapshot:lines,trims:JSON.parse(JSON.stringify(trims||[])),sig:trpSig(po),note:need.note||'',status:trpStatus(lines),productCode:po.code||'',poQty:trpCut(po)?_trpSum(po.cutQty):parseInt(po.qty)||0};
}
// The list a request is counted from: its own, never the product's of today. One with none (or of another product) takes the product's.
const trpTrimsOf=(req,po,tpl)=>{const own=req&&(req.productCode||'')===(po.code||'')?req.trims||trpOldTrims(req,po):[];return own.length?own:tpl&&tpl.items||[];};
// Must this PO be counted: the first time, from other pieces, or because its request is empty and the product has a list by now?
const trpDue=(req,po,tpl)=>trpNew(po)&&!trpOff(po)&&!trpPast(po,'sew')&&(trpStale(req,po)||!!(tpl&&(tpl.items||[]).length)&&!trpTrimsOf(req,po,null).length);
// Is this request counted from other pieces than the PO has now? Only new-style POs are counted again, and never one that is sewn already.
const trpStale=(req,po)=>!!req&&trpNew(po)&&!trpOff(po)&&!trpPast(po,'sew')&&req.sig!==trpSig(po);

/* ── one line ── */
/* {more, over}: what is still to set aside, and what is set aside and not needed. Lines by size look at each size: too many M are no L. */
function trpGap(l){
  const a=l.bySize,b=l.issuedBySize;
  if(a&&b&&!l.took){
    const over=_trpSum(_trpObj(b,(z,n)=>_trpN(n-(a[z]||0)))),more=_trpSum(_trpObj(a,(z,n)=>_trpN(n-(b[z]||0))));
    return over||!more?{more,over}:{more:Math.max(more,_trpN(l.required-(l.issued||0))),over};
  }
  return{more:Math.max(0,_trpN(l.required-(l.issued||0))),over:Math.max(0,_trpN((l.issued||0)-l.required))};
}
// Every size matches: then the line is full, whatever the rounding of its total says.
function _trpFull(l){if(!l.took&&l.bySize&&l.issuedBySize&&l.issued>0){const g=trpGap(l);if(!g.more&&!g.over)l.issued=l.required;}}
const trpStatus=L=>L.every(l=>!trpGap(l).more)?'fully_issued':L.some(l=>l.issued>0)?'partial':'pending';
const _trpTook=l=>l.took||l.issuedBySize||{};
/* Take trims for a line out of a store item. Changes both. most: a number, or {size:n} for a line by size; nothing = all that is needed. Gives how many were taken. */
function trpTake(item,l,po,most){
  const g=trpGap(l),had=l.issuedBySize||{},byZ=most&&typeof most==='object';
  const t=l.took?null:trimTake(item,byZ?Object.assign({},l,{bySize:_trpObj(l.bySize,(z,n)=>_trpN((had[z]||0)+Math.min(Math.max(0,n-(had[z]||0)),_trpN(most[z]))))}):l);
  if(t){
    if(!t.qty)return 0;
    item.sizes=t.sizes;l.issuedBySize=Object.assign({},had);Object.entries(t.take).forEach(([z,n])=>{l.issuedBySize[z]=_trpN((had[z]||0)+n);});
    l.issued=_trpN((l.issued||0)+t.qty);
    _trpFull(l);return t.qty;
  }
  const want=byZ?_trpSum(most):most==null?g.more:_trpN(most),qty=Math.min(want,g.more,Math.max(0,gvdBalance(item)));if(!(qty>0))return 0;
  if(item.sizeSpecific){
    if(!l.took&&!l.bySize&&l.issuedBySize){l.took=l.issuedBySize;delete l.issuedBySize;}   // it was by size until its amount was changed by hand
    const d=_trimSizeDeduction(item,qty,po);item.sizes=d.sizes;
    if(l.took||!l.issued){l.took=Object.assign({},l.took);d.entries.forEach(e=>{l.took[e.size]=_trpN((l.took[e.size]||0)+e.qty);});}   // issued before this was kept: the boxes are not known, so they are asked for when it goes back
  }else item.balance=_trpN(_trpN(item.balance)-qty);
  l.issued=_trpN((l.issued||0)+qty);
  return qty;
}
/* What goes back when nobody types it: a number, {size:n}, or null when the item is kept by size and nobody wrote from which boxes it came. all: everything, not only what is too many. */
function trpBackPlan(item,l,po,all){
  const g=trpGap(l),n=all?l.issued||0:g.over;if(!(n>0))return 0;
  if(!item||!item.sizeSpecific)return n;
  const had=_trpTook(l),sum=_trpSum(had);if(sum<=0||Math.abs(sum-l.issued)>=1)return null;
  if(all)return _trpObj(had,(z,v)=>v);
  if(l.bySize&&!l.took)return _trpObj(had,(z,v)=>_trpN(v-(l.bySize[z]||0)));
  return Object.fromEntries(_trimSizeDeduction({sizes:had},n,po).entries.map(e=>[e.size,e.qty]));
}
/* Put trims of a line back into the store item. Changes both. what: a number, or {size:n}. Gives how many went back; throws {say} when it cannot be right. */
function trpPut(item,l,what){
  const no=t=>{throw Object.assign(new Error(t),{say:t});},qty=typeof what==='object'?_trpSum(what):_trpN(what);
  if(!(qty>0))no('Type how many go back.');
  if(qty>_trpN(l.issued)+1e-6)no(`Only ${_trpN(l.issued)} of ${l.itemName||l.itemCode} are set aside. Nothing was put back.`);
  if(!item.sizeSpecific){item.balance=_trpN(_trpN(item.balance)+qty);}
  else{
    if(typeof what!=='object')no(`${l.itemName||l.itemCode} is kept by size. Type how many of each size go back.`);
    const box={},had=l.took?'took':l.issuedBySize?'issuedBySize':'';item.sizes=Object.assign({},item.sizes);Object.keys(item.sizes).forEach(z=>{box[_trimSize(z)]=z;});
    if(had)l[had]=Object.assign({},l[had]);
    Object.entries(what).filter(e=>_trpN(e[1])>0).forEach(([z,n])=>{
      const b=box[_trimSize(z)];if(b===undefined)no(`${l.itemName||l.itemCode} has no size ${z} in the Store. Nothing was put back.`);
      const has=had?[z,_trimSize(z)].find(k=>k in l[had]):null;
      if(had&&_trpSum(l[had])>=l.issued-1&&_trpN(n)>(l[had][has]||0)+1e-6)no(`Only ${l[had][has]||0} of size ${z} are set aside. Nothing was put back.`);
      item.sizes[b]=_trpN(_trpN(item.sizes[b])+_trpN(n));if(has)l[had][has]=Math.max(0,_trpN(l[had][has]-n));
    });
  }
  l.issued=l.took||l.issuedBySize?_trpSum(_trpTook(l))?_trpN(l.issued-qty):0:_trpN(l.issued-qty);
  _trpFull(l);return qty;
}

/* ── one bag ── */
const _trpLines=(req,po,bag,find)=>(req&&req.snapshot||[]).filter(l=>(l.required>0||l.issued>0)&&(!trpDye(po)||trpBagOf(l,find(l.itemCode))===bag));
// Nothing is waiting for this bag any more: QC has the sewn pieces, or the labels are on.
function trpPast(po,bag){
  if(!po||!trpNew(po)||typeof porQc!=='function')return false;
  const Q=porQc(po),out=l=>typeof stcStands==='function'?stcStands(po).filter(e=>e.what==='out'&&e.lot===l).reduce((a,e)=>a+_trpSum(e.sizes)+_trpSum(e.bad),0):0;
  return Q.closed||porStageOf(po)==='completed'||(bag==='labels'?Q.sent>0||out('labels')>=_trpSum(po.cutQty)*0.9&&trpCut(po):Q.rec>0||Q.counts.length>0||trpCut(po)&&out('sew')>=_trpSum(po.cutQty));
}
// The lot was sent to the garment dye: now the labels are waited for.
const trpAtDye=(po,passes)=>vgpPassesOf(po,'dye',passes).length>0||!!vgpBefore(po,'dye',passes)||typeof stcStands==='function'&&stcStands(po).some(e=>e.lot==='labels')||typeof porWords==='function'&&porWords(po).some(w=>w.to==='dye');
// Stitching stopped because trims are missing, and did not go on since.
function trpStopped(po,bag){
  if(typeof stcStands!=='function'||!po.stitch)return null;
  const e=stcStands(po).filter(x=>x.lot===bag&&(x.what==='stop'||x.what==='go')).pop();
  return e&&e.what==='stop'&&e.why==='trims'?e:null;
}
/* One bag of one PO: {po,req,bag,lines,state,urgent,live,more,over,given,stop}. state: 'list' the product has no trims list, 'count' it has one and this PO is not counted, 'prepare', 'ready', 'given',
   'back' (cancelled, and pieces are still set aside), or '' (nothing to do or to show). o: {find, passes, tpl(code)} */
function trpBag(po,req,bag,o){
  const lines=_trpLines(req,po,bag,o.find),r={po,req,bag,lines,live:trpLive(po),more:lines.filter(l=>trpGap(l).more>0).length,over:lines.filter(l=>trpGap(l).over>0).length,given:req&&req.bags&&req.bags[bag]||null,stop:null,state:'',urgent:false};
  if(trpOff(po)){r.state=(trpDye(po)?lines:req&&req.snapshot||[]).some(l=>l.issued>0)?'back':'';r.live=false;return r;}
  const past=trpPast(po,bag);
  r.stop=past?null:trpStopped(po,bag);
  // not counted from a trims list yet. Lines can be there: what is set aside of an older list, and goes back
  if(bag==='sew'&&!past&&trpNew(po)&&!trpTrimsOf(req,po,null).length){
    const list=((o.tpl(po.code)||{}).items||[]).length>0;
    if(list||!(req&&req.snapshot||[]).some(l=>l.required>0)){r.state=list?'count':'list';r.urgent=r.live;return r;}
  }
  if(!lines.length)return r;
  r.state=!past&&(r.more||r.over||r.stop)?'prepare':r.given?'given':past?'':'ready';
  r.urgent=!!r.stop||r.live&&r.more>0&&r.state==='prepare'&&(bag==='sew'||trpAtDye(po,o.passes));
  return r;
}
/* The lists: {prepare,ready,given}, each a bag of a PO. Urgent first, then what goes back, then the priority of the PO, then the date it is due (or was made). o: as trpBag, and high(po) -> 0 urgent, 1 high, 2 normal */
function trpRows(pos,reqOf,o){
  const out={prepare:[],ready:[],given:[]},day=p=>p.dueDate?Date.parse(p.dueDate)||0:4e12+(Number(p.ts)||0);
  (pos||[]).filter(trpNew).forEach(po=>{if(porStageOf(po)==='completed')return;const req=reqOf(po.id);trpBags(po).forEach(bag=>{const r=trpBag(po,req,bag,o);if(r.state)(out[r.state]||out.prepare).push(r);});});
  const rank=r=>r.urgent?0:r.state==='back'?1:2;
  ['prepare','ready'].forEach(k=>out[k].sort((a,b)=>rank(a)-rank(b)||o.high(a.po)-o.high(b.po)||day(a.po)-day(b.po)));
  out.given.sort((a,b)=>b.given.at-a.given.at);
  return out;
}
/* What to buy: the shelf stock is handed out to the bags in the order of the list; what is then missing is added up per store item. [{code,name,unit,need,stock,short,sizes,pos}], most POs first. */
function trpBuy(rows,find){
  const box={},by={};
  rows.filter(r=>r.state==='prepare').forEach(r=>r.lines.forEach(l0=>{
    const g=trpGap(l0);if(!g.more)return;
    const c=l0.itemCode,it=find(c),b=by[c]||(by[c]={code:c,name:it&&it.name||l0.itemName||c,unit:it&&it.unit||'pcs',need:0,stock:it?gvdBalance(it):0,short:0,sizes:{},pos:[]}),l=JSON.parse(JSON.stringify(l0));
    if(it){const v=box[c]=box[c]||JSON.parse(JSON.stringify(it));trpTake(v,l,r.po);}
    const left=trpGap(l).more;b.need=_trpN(b.need+g.more);if(!left)return;
    b.short=_trpN(b.short+left);if(!b.pos.includes(r.po.id))b.pos.push(r.po.id);
    if(l.bySize)Object.entries(l.bySize).forEach(([z,n])=>{const x=_trpN(n-(l.issuedBySize&&l.issuedBySize[z]||0));if(x>0&&!l.took&&it&&it.sizeSpecific)b.sizes[z]=_trpN((b.sizes[z]||0)+x);});
  }));
  return Object.values(by).filter(b=>b.short>0).sort((a,b)=>b.pos.length-a.pos.length||b.short-a.short);
}
/* For Stitching and the PO Registry: the trims of one bag in one word, '' when the PO has nothing for it. known: the request was read. */
function trpWord(po,req,bag){
  const lines=_trpLines(req,po,bag,()=>undefined);
  if(req&&!lines.length&&(req.snapshot||[]).length)return'';
  return!lines.length||lines.some(l=>trpGap(l).more)?'not':req.bags&&req.bags[bag]?'given':'ready';
}
if(typeof module!=='undefined'&&module.exports)module.exports={TRP_BAGS};

/* fabric-suppliers-core.js: the accounts of the fabric suppliers, what each roll cost, and which fabric is moving. Prefix fsc. PURE: no DOM, no database, no session.
   The sums of an account (oldest first, paid ahead) are the ones of js/vendor-accounts-core.js: fscBook() gives this book in that form. Nothing of Master Accounts is touched.
   Everything is one collection, fabric_book, which only Afnan and Ammar read. No price is ever put on fabricin, fabric_inventory or fabric_movements: every login reads those. Nothing is deleted.
   Every row: {kind, no: its id, vendor: the supplier's id, date, amount, note, status posted | void, by, ts, rev, edits}, and by kind:
     supplier  id "S-jr-traders", from its first name, so two open pages cannot make it twice: name, names (its other spellings on receipts). date, amount: what was owed on that day (0 = nothing, minus = paid ahead). Fabric received up to that day, and payments before it, are in that amount
     purchase  id "P-FAB-012": the price of one receipt. fab, key, fabric; qty, unit, rate: as it is billed (amount = qty x rate); recv: what came in, in the stock unit (the cost of one kg or metre in stock is amount / recv);
               rcpt {qty,unit,key,date}: the receipt as Afnan saw it. When the receipt says something else later, fscFlags names it
     back      id "R-<movement or gate pass>-<receipt>": fabric that went back to the supplier, a credit. src, fab, key, fabric, qty, unit, rate; rcpt {qty,unit,key,date,vendor}: the return as Afnan saw it. Crediting less, or to another supplier, is his choice and no difference
     payment   id "VP-…": method, proof, bill (always null), as in the vendor accounts
     adjust    id "A-…": plus or minus, with a reason (note)
     rate      id "RT-<fabric key>-<unit>": a typed price for one kg or metre of a fabric. key, fabric, unit, rate. No supplier
   A void row stays void. The same receipt priced again gets the next id, "P-FAB-012-2".
   docs/claude/fabric-suppliers.md */
const FSC_STILL_DAYS=60;   // Afnan: 60 days without moving is dead
const _FSC_MORE={supplier:'name,names',purchase:'fab,key,fabric,qty,unit,rate,recv,rcpt',back:'src,fab,key,fabric,qty,unit,rate,rcpt',payment:'method,proof',adjust:'',rate:'key,fabric,unit,rate'};
const _fscKeys=kind=>['vendor','date','amount','note'].concat(_FSC_MORE[kind]?_FSC_MORE[kind].split(','):[]);
/* Afnan enters everything; Ammar records payments too. */
const fscMay=kind=>_stkmFabMine()||_acctIsSuper()&&kind==='payment';   // the same person who types fabric costs in Inventory Intel (js/stock-money.js)
const fscQty=n=>Math.round((Number(n)||0)*100)/100;
const _fscSum=(l,f)=>l.reduce((n,x)=>n+f(x),0);
const _fscLive=roll=>['in_stock','reserved'].includes(roll.status||'in_stock')&&Number(roll.weight)>0;
const fscFabric=x=>`${x.fabType||'Fabric'} ${x.gsm||0} gsm ${x.color||''}`.trim();

/* ── suppliers and their spellings ── */
const fscSuppliers=book=>(book||[]).filter(d=>d&&d.kind==='supplier').sort((a,b)=>a.name.localeCompare(b.name));
const _fscNames=s=>[s.name].concat(s.names).map(maNorm);
const fscSupplierOf=(book,text)=>{const n=maNorm(text);return n&&fscSuppliers(book).find(s=>_fscNames(s).includes(n))||null;};
/* A receipt (fabricin) in the words of this file. */
function fscReceipt(f){
  return{id:f.id,supplier:String(f.supplier||'').trim(),date:maIsDay(f.date)?f.date:f.ts?vacToday(f.ts):'',key:_fabInvKey(f.fabType,f.gsm,f.color),fabric:fscFabric(f),qty:fscQty(f.totalWeight),unit:_fabUnitNorm(f.unit),rolls:(f.rolls||[]).length};
}
/* The spellings on receipts that no supplier has yet: [{name,receipts}], the most used first. */
function fscLoose(book,receipts){
  const by={};
  receipts.forEach(r=>{if(r.supplier&&!fscSupplierOf(book,r.supplier)){const k=maNorm(r.supplier);(by[k]=by[k]||{name:r.supplier,receipts:0}).receipts++;}});
  return Object.values(by).sort((a,b)=>b.receipts-a.receipts||a.name.localeCompare(b.name));
}

/* ── the account of a supplier ── */
/* In the opening balance already: fabric received or returned up to the opening day, a payment or adjustment before it. */
const fscBefore=(d,s)=>!!s&&(d.kind==='purchase'||d.kind==='back'?d.date<=s.date:d.date<s.date);
/* This book as js/vendor-accounts-core.js reads one: a purchase is a bill, fabric that went back is a minus on it. Only what counts in a balance. row: the row it was made from. */
function fscBook(book){
  const sup={},bill={};
  (book||[]).forEach(d=>{if(d.kind==='supplier')sup[d.no]=d;});
  const L=(book||[]).filter(d=>d.status==='posted'&&d.kind!=='rate'&&(d.kind==='supplier'||sup[d.vendor]&&!fscBefore(d,sup[d.vendor])));
  L.forEach(d=>{if(d.kind==='purchase')bill[d.vendor+' '+d.fab]=d.no;});   // a credit comes off a bill of the same supplier only; without one it stands by itself
  return L.map(d=>Object.assign({},d,{row:d},d.kind==='supplier'?{kind:'vendor'}:d.kind==='purchase'?{kind:'bill'}:d.kind==='back'?{kind:'adjust',amount:-d.amount,bill:bill[d.vendor+' '+d.fab]||''}:{}));
}
const _FSC_SIDE={supplier:'open',purchase:'bought',back:'back',payment:'paid',adjust:'adjust'};
/* The ledger inside the dates, oldest first ('' = every supplier): {forward, rows:[{row,side,move,balance}], bought, back, adjust, paid, open, closing}. move has its sign: plus is owed. */
function fscLedger(book,supplier,range){
  const r=range||{},all=_vacLive(fscBook(book),supplier),out={forward:0,rows:[],bought:0,back:0,adjust:0,paid:0,open:0,closing:0};
  all.forEach(d=>{
    const move=_vacMove(d),side=_FSC_SIDE[d.row.kind];out.closing+=!r.to||d.date<=r.to?move:0;
    if(r.from&&d.date<r.from)out.forward+=move;
    else if(_vacIn(d.date,r)){out[side]+=side==='adjust'||side==='open'?move:Math.abs(move);out.rows.push({row:d.row,side,move,balance:out.closing});}
  });
  return out;
}
/* Owed to one supplier today; minus: paid ahead. */
const fscBalance=(book,supplier)=>fscLedger(book,supplier).closing;
/* What is still to pay, oldest first: the opening balance and every purchase, less what went back. [{row,total,paid,left}] */
function fscUnpaid(book,supplier){
  const B=fscBook(book),paid=vacAllocate(B,supplier).paid,off=_vacAdj(B);
  return _vacLive(B,supplier).filter(d=>d.kind==='bill'||d.kind==='vendor'||d.kind==='adjust'&&d.row.kind==='adjust').map(d=>{const total=d.amount+(d.kind==='bill'&&off[d.no]||0);return{row:d.row,total,paid:paid[d.no]||0,left:total-(paid[d.no]||0)};}).filter(x=>x.left>0);
}

/* ── what a roll cost ── */
/* book -> where a cost is looked up. Every cost is for one unit of the stock (kg or metre). */
function fscCosts(book){
  const out={fab:{},typed:{},last:{}};
  (book||[]).filter(d=>d.status==='posted').forEach(d=>{
    if(d.kind==='rate')out.typed[d.key+' '+d.unit]=d.rate;
    if(d.kind!=='purchase')return;
    const c={cost:d.amount/d.recv,unit:d.rcpt.unit,row:d},k=d.key+' '+c.unit,l=out.last[k];out.fab[d.fab]=c;
    if(!l||d.date>l.row.date||d.date===l.row.date&&d.ts>l.row.ts)out.last[k]=c;
  });
  return out;
}
/* {cost, how}: receipt (its own receipt has a price) | typed (the price typed for this fabric) | estimate (the last purchase of the same fabric) | none. A price per metre never values a kilo. */
function fscCost(costs,roll,key,unit){
  const own=costs.fab[roll.sourceFabId],k=key+' '+unit;
  return own&&own.unit===unit?{cost:own.cost,how:'receipt'}:costs.typed[k]?{cost:costs.typed[k],how:'typed'}:costs.last[k]?{cost:costs.last[k].cost,how:'estimate'}:{cost:0,how:'none'};
}

/* ── moving or dead ── */
/* The last day this roll moved, '' = not known. Held, released, relabelled, weighed or counted is not a move. addedAt counts only without a receipt and for the rest of a cut roll that came back. */
function fscLastMove(roll,receipt){
  const ms=Math.max(0,...['issuedAt','lastDrawAt','returnedAt','lastRestoreAt','returnedToSupplierAt'].concat(receipt&&!roll.remnant?[]:['addedAt']).map(k=>Number(roll[k])||0)),day=ms?vacToday(ms):'',came=receipt?receipt.date:'';
  return day>came?day:came;
}
/* Every fabric with stock left. o: {book, receipts, stocks: fabric_inventory, today}.
   {fabrics:[{key,name,unit,qty,worth,rolls,none: rolls without a price,estimate,last,days,state: moving | dead | unknown,still:{n,worth}: its own rolls that lay 60 days or more}], sum:{worth,moving,dead,unknown,none:{rolls,kg,m},estimate}}
   The state belongs to the fabric: rolls are stacked, so an untouched roll of a fabric used every week is not dead. */
function fscWorth(o){
  const costs=fscCosts(o.book),recs=new Map(o.receipts.map(r=>[r.id,r])),days=d=>d?Math.max(0,maDaysBetween(d,o.today)):null,sum={worth:0,moving:0,dead:0,unknown:0,estimate:0,none:{rolls:0,kg:0,m:0}};
  const fabrics=(o.stocks||[]).map(s=>{
    const all=s.rolls||[],move=r=>fscLastMove(r,recs.get(r.sourceFabId)),live=all.filter(_fscLive);
    if(!live.length)return null;
    const last=all.map(move).sort().pop()||'',n=days(last);
    const rolls=live.map(r=>{
      const unit=_fabUnitNorm(r.unit||s.unit),c=fscCost(costs,r,s._id,unit),d=days(move(r));
      return{code:r.rollCode||'',qty:fscQty(r.weight),unit,held:r.status==='reserved'?r.reservedPO||'a PO':'',fab:r.sourceFabId||'',cost:c.cost,how:c.how,worth:Math.round(c.cost*r.weight),days:d,still:d!==null&&d>=FSC_STILL_DAYS};
    }).sort((a,b)=>(b.days===null)-(a.days===null)||b.days-a.days||a.code.localeCompare(b.code));
    const units=[...new Set(rolls.map(r=>r.unit))],still=rolls.filter(r=>r.still),f={key:s._id,name:fscFabric(s),unit:units[0],qty:units.map(u=>[fscQty(_fscSum(rolls.filter(r=>r.unit===u),r=>r.qty)),u]),worth:_fscSum(rolls,r=>r.worth),rolls,none:rolls.filter(r=>r.how==='none').length,
      estimate:rolls.some(r=>r.how==='estimate'),last,days:n,state:n===null?'unknown':n>=FSC_STILL_DAYS?'dead':'moving',still:{n:still.length,worth:_fscSum(still,r=>r.worth)}};
    sum.worth+=f.worth;sum[f.state]+=f.worth;
    rolls.forEach(r=>{if(r.how==='estimate')sum.estimate+=r.worth;if(r.how==='none'){sum.none.rolls++;sum.none[r.unit]=fscQty((sum.none[r.unit]||0)+r.qty);}});
    return f;
  }).filter(Boolean).sort((a,b)=>b.worth-a.worth||a.name.localeCompare(b.name));
  return{fabrics,sum};
}

/* ── what waits for Afnan ── */
const _fscPriced=(book,kind,f)=>(book||[]).find(d=>d.kind===kind&&d.status==='posted'&&f(d))||null;
/* Receipts without a price, the newest first: the receipt, supplier: its row or null, before: received up to the opening day (then the price is for the worth of the fabric only), left: rolls still here,
   last: the last rate of this supplier and fabric in the same unit (0 = none), need: false when nothing depends on the price (before the opening day, and no roll left without one). */
function fscToPrice(o){
  const costs=fscCosts(o.book),left={};
  (o.stocks||[]).forEach(s=>(s.rolls||[]).filter(_fscLive).forEach(r=>{const x=left[r.sourceFabId]=left[r.sourceFabId]||{n:0,bare:0};x.n++;if(fscCost(costs,r,s._id,_fabUnitNorm(r.unit||s.unit)).how!=='typed')x.bare++;}));
  return o.receipts.filter(r=>!costs.fab[r.id]).map(r=>{
    const supplier=fscSupplierOf(o.book,r.supplier),before=!!supplier&&r.date<=supplier.date,x=left[r.id]||{n:0,bare:0};
    const same=(o.book||[]).filter(d=>d.kind==='purchase'&&d.status==='posted'&&supplier&&d.vendor===supplier.no&&d.key===r.key).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:b.ts-a.ts)[0];
    return Object.assign({},r,{supplier,text:r.supplier,before,left:x.n,last:same?{rate:same.rate,unit:same.unit}:null,need:!before||x.bare>0});
  }).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:String(b.id).localeCompare(String(a.id),'en',{numeric:true}));
}
/* Every return to a supplier, from both ways out: the Returns tab of Fabric Inventory (a movement) and an outward gate pass "Return to vendor". One line per receipt the rolls came from, so each has one rate.
   o: {book, receipts, stocks, moves: the return_out movements, passes: the return_vendor passes}. {id, src, fab, date, text: the supplier as written, supplier, key, fabric, qty, unit, codes, rate: what was paid (0 = not known), before, row: its credit, or null} */
function fscReturns(o){
  const roll={},recs=new Map(o.receipts.map(r=>[r.id,r])),costs=fscCosts(o.book),out=[];
  (o.stocks||[]).forEach(s=>(s.rolls||[]).forEach(r=>{roll[r.rollCode]=r;}));
  const add=(src,date,x,codes,qty,unit,vendor)=>{
    const by={};let rest=qty;
    codes.forEach(c=>{const r=roll[c],f=r&&r.sourceFabId||'';(by[f]=by[f]||{codes:[],qty:0}).codes.push(c);if(r){by[f].qty+=Number(r.weight)||0;rest-=Number(r.weight)||0;}});
    if(!codes.length)by['']={codes:[],qty:0};
    if(by['']&&rest>0)by[''].qty=rest;   // rolls the stock does not know any more: the rest of the total
    Object.keys(by).filter(f=>fscQty(by[f].qty)>0).forEach(fab=>{
      const rec=recs.get(fab),text=vendor||rec&&rec.supplier||'',supplier=fscSupplierOf(o.book,text),key=_fabInvKey(x.fabType,x.gsm,x.color),c=costs.fab[fab]||costs.last[key+' '+unit];
      out.push({id:'R-'+src+'-'+(fab||'none'),src,fab,date,text,supplier,key,fabric:fscFabric(x),qty:fscQty(by[fab].qty),unit,codes:by[fab].codes,rate:c&&c.unit===unit?Math.round(c.cost*100)/100:0,before:!!supplier&&date<=supplier.date,row:_fscPriced(o.book,'back',d=>d.src===src&&d.fab===fab)});
    });
  };
  (o.moves||[]).filter(m=>m.subtype==='return_out').forEach(m=>add(m._id||m.id,vacToday(m.ts),m,m.rollCodes||[],Number(m.qty)||0,_fabUnitNorm(m.unit),''));
  (o.passes||[]).filter(p=>p.gpReason==='return_vendor'&&p.gpType==='fabric'&&!p.voided&&!p.cancelled).forEach(p=>add(p.id,maIsDay(p.date)?p.date:vacToday(p.ts),{fabType:p.fabricType,gsm:p.fabricGsm,color:p.fabricColor},p.rollCodes||[],Number(p.fabricQty)||0,_fabUnitNorm(p.fabricUnit),String(p.sourceVendor||'').trim()));
  return out.sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:a.id.localeCompare(b.id));
}
/* Saved rows that no longer say what the fabric records say: [{row, why:[text], now, gone}]. now: the receipt or the return as it is today. gone: it was deleted or voided. */
function fscFlags(o,returns){
  const recs=new Map(o.receipts.map(r=>[r.id,r])),q=(n,u)=>`${n} ${u}`;
  return(o.book||[]).filter(d=>d.status==='posted'&&(d.kind==='purchase'||d.kind==='back')).map(row=>{
    const back=row.kind==='back',now=back?returns.find(r=>r.src===row.src&&r.fab===row.fab):recs.get(row.fab),why=[];
    if(!now)return{row,gone:true,now:null,why:[back?`The return ${row.src.startsWith('GP')?row.src+' ':''}was voided or deleted`:`The receipt ${row.fab} was deleted`]};
    const was=row.rcpt,sup=back?now.supplier:fscSupplierOf(o.book,now.supplier);
    if(now.qty!==was.qty||now.unit!==was.unit)why.push(`${back?'Returned':'Received'} ${q(was.qty,was.unit)} then, ${q(now.qty,now.unit)} now`);
    if(now.key!==was.key)why.push(`It was ${row.fabric}, now ${now.fabric}`);
    if(now.date!==was.date)why.push(`The date was ${was.date}, now ${now.date}`);
    if(sup&&sup.no!==row.vendor&&sup.no!==was.vendor)why.push(`The supplier is ${sup.name} now`);else if(!back&&!sup)why.push(`${now.supplier||'No name'} is no supplier here yet`);
    return why.length?{row,now:Object.assign({},now,{sup}),why,gone:false}:null;
  }).filter(Boolean);
}

/* ── building what is saved. meta: {by, at}. was: the row that is changed, or null. An answer is {id,data,was} or {error,field}. ── */
function _fscDoc(kind,no,x,more,meta,was,reason){
  const d=Object.assign({kind,no,vendor:x.vendor||'',date:x.date||vacToday(meta.at),amount:x.amount,note:maStr(x.note,500),status:'posted',by:meta.by,ts:meta.at,rev:1,edits:[]},more);
  if(!was)return{id:no,data:d,was:null};
  const ch={};_fscKeys(kind).forEach(k=>{ch[k]=d[k];});
  return _vacTrace(was,Object.assign({},was,ch),meta,maStr(reason,500),_fscKeys(kind));
}
/* One live row for a thing: the next free id after the void ones. */
const _fscNext=(book,id)=>{let n=1,no=id;while((book||[]).some(d=>d.no===no&&d.status==='void'))no=id+'-'+ ++n;return no;};
const _fscUnit=u=>u==='m'?'metre':'kg';
function _fscTyped(x){
  const n=Number(String(x.qty===undefined?'':x.qty).replace(/,/g,'').trim()||NaN),rate=vacRate(x.rate);
  if(!(n>0&&n<=1000000))return{error:'Write the quantity, like 125.5.',field:'qty'};
  if(!['kg','m'].includes(x.unit))return{error:'Pick kg or metres.',field:'unit'};
  if(Number.isNaN(rate))return{error:`Write the price of one ${_fscUnit(x.unit)} in rupees, like 850 or 850.50.`,field:'rate'};
  const qty=fscQty(n),amount=vacAmount(qty,rate);
  return amount>0?{qty,unit:x.unit,rate,amount}:{error:'This would be 0 rupees.',field:'rate'};
}
/* x: {name, names, date, amount, reason}, was: the supplier corrected; its old name stays as a spelling, the receipts have it. One spelling belongs to one supplier. */
function fscSupplier(x,meta,book,was){
  const name=maStr(x.name,80),amount=maParseRupees(x.amount),day=_vacDayErr(x.date,meta),names=(x.names||[]).concat(was?was.name:[]).map(n=>maStr(n,80)).filter((n,i,l)=>n&&maNorm(n)!==maNorm(name)&&l.findIndex(m=>maNorm(m)===maNorm(n))===i);
  if(!name)return{error:'Write the name of the supplier.',field:'name'};
  const dup=[name].concat(names).map(n=>[n,fscSupplierOf((book||[]).filter(d=>!was||d.no!==was.no),n)]).find(p=>p[1]);
  if(dup)return{error:`${dup[0]} belongs to ${dup[1].name} already.`,field:'name'};
  if(names.length>40)return{error:'That is more than 40 spellings.',field:'name'};
  if(day)return{error:day,field:'date'};
  if(!Number.isInteger(amount)||Math.abs(amount)>1000000000)return{error:'Write what is owed on that day in whole rupees, or 0.',field:'amount'};
  let no=was?was.no:'S-'+maNorm(name).replace(/[^\p{L}\p{N}]+/gu,'-');for(const id=no,n=[1];!was&&(book||[]).some(d=>d.no===no);)no=id+'-'+ ++n[0];
  return _fscDoc('supplier',no,{vendor:no,date:x.date,amount,note:x.note},{name,names},meta,was,x.reason);
}
/* The price of a receipt. r: a line of fscToPrice, or {…receipt, supplier: the row}. x: {qty, unit, rate, note, reason}: as it is billed. */
function fscPurchase(r,x,meta,book,was){
  if(!r.supplier)return{error:`Put ${r.text||'this name'} under a supplier first.`,field:'supplier'};
  if(!(r.qty>0))return{error:'This receipt has no quantity.',field:'qty'};
  if(!was&&_fscPriced(book,'purchase',d=>d.fab===r.id))return{error:r.id+' has a price already.',field:'rate'};
  const t=_fscTyped(x);if(t.error)return t;
  return _fscDoc('purchase',was?was.no:_fscNext(book,'P-'+r.id),{vendor:r.supplier.no,date:r.date,amount:t.amount,note:x.note},
    {fab:r.id,key:r.key,fabric:r.fabric,qty:t.qty,unit:t.unit,rate:t.rate,recv:was&&x.recv?x.recv:r.qty,rcpt:{qty:r.qty,unit:r.unit,key:r.key,date:x.seen||r.date}},meta,was,x.reason);
}
/* The receipt of a saved price, as it was then: what an edit of the price starts from. */
const fscOfRow=(row,book)=>({id:row.fab,fabric:row.fabric,key:row.key,qty:row.rcpt.qty,unit:row.rcpt.unit,date:row.date,supplier:fscSuppliers(book).find(s=>s.no===row.vendor)});
/* The return of a saved credit, as it was then: what an edit of the credit starts from. */
const fscOfBack=row=>Object.assign({},row,{qty:row.rcpt.qty,unit:row.rcpt.unit,supplier:row.rcpt.vendor?{no:row.rcpt.vendor}:null,codes:[]});
/* A credit for a return (a line of fscReturns). x: {vendor, qty, rate, note, reason}. */
function fscBack(r,x,meta,book,was){
  const s=fscSuppliers(book).find(d=>d.no===x.vendor),t=_fscTyped(Object.assign({},x,{unit:x.unit||r.unit}));
  if(!s)return{error:'Pick the supplier.',field:'vendor'};
  if(t.error)return t;
  if(!was&&r.row)return{error:'This return has its credit already.',field:'rate'};
  if(!was&&r.date<=s.date)return{error:`It went back before ${s.name}'s opening day, so the opening balance has it already.`,field:'vendor'};
  return _fscDoc('back',was?was.no:_fscNext(book,r.id),{vendor:s.no,date:r.date,amount:t.amount,note:x.note},{src:r.src,fab:r.fab,key:r.key,fabric:r.fabric,qty:t.qty,unit:t.unit,rate:t.rate,rcpt:{qty:r.qty,unit:r.unit,key:r.key,date:x.seen||r.date,vendor:(r.supplier||{}).no||''}},meta,was,x.reason);
}
const _fscEarly=(book,vendor,date)=>{const s=fscSuppliers(book).find(d=>d.no===vendor);return s&&date<s.date?{error:`The opening balance of ${s.date} has everything before that day in it. Pick that day or later.`,field:'date'}:null;};
/* x: {vendor, amount, date, method, note, proof, no, reason}. The checks are vacPayment's. advance: rupees above everything owed. */
function fscPayment(x,meta,book,was){
  const w=_fscEarly(book,x.vendor,x.date)||vacPayment(Object.assign({},x,{bill:null}),meta,fscBook(book));
  if(w.error||!was)return w;
  if(was.proof&&w.data.proof&&w.data.proof.publicId===was.proof.publicId)w.data.proof=was.proof;
  return _fscDoc('payment',was.no,w.data,{method:w.data.method,proof:w.data.proof},meta,was,x.reason);
}
/* x: {vendor, amount with its sign, date, note: why, reason} */
function fscAdjust(x,meta,book,was){
  const amount=maParseRupees(x.amount),date=x.date||vacToday(meta.at),day=_vacDayErr(date,meta);
  if(!Number.isInteger(amount)||!amount||Math.abs(amount)>1000000000)return{error:'Write the amount in whole rupees.',field:'amount'};
  if(day)return{error:day,field:'date'};
  if(!maStr(x.note))return{error:'Say why.',field:'note'};
  return _fscEarly(book,x.vendor,date)||_fscDoc('adjust',was?was.no:_vacNo('A',meta),{vendor:x.vendor,date,amount,note:x.note},{},meta,was,x.reason);
}
/* A typed price for one kg or metre of a fabric. f: {key,name,unit} */
function fscRate(f,x,meta,book){
  const rate=vacRate(x.rate),was=_fscPriced(book,'rate',d=>d.key===f.key&&d.unit===f.unit);
  if(Number.isNaN(rate))return{error:`Write the price of one ${_fscUnit(f.unit)} in rupees, like 850 or 850.50.`,field:'rate'};
  return _fscDoc('rate',was?was.no:_fscNext(book,'RT-'+f.key+'-'+f.unit),{amount:0,note:x.note},{key:f.key,fabric:f.name,unit:f.unit,rate},meta,was,x.reason||(was?'New price':''));
}
/* The one-tap answer to a flag. keep: the bill was right, only remember what the receipt says now. */
function fscFix(flag,keep,meta,book){
  const {row,now}=flag;
  if(flag.gone)return fscVoid(row,row.kind==='back'?'The return was voided or deleted':'The receipt was deleted',meta);
  if(row.kind==='back'){   // only what changed follows; what Afnan chose himself stays
    const v=(now.supplier||{}).no,w=row.rcpt;
    return fscBack(keep?Object.assign({},now,{date:row.date}):now,{vendor:!keep&&v&&v!==w.vendor?v:row.vendor,qty:!keep&&now.qty!==w.qty?now.qty:row.qty,unit:keep?row.unit:now.unit,rate:row.rate,note:row.note,seen:now.date,reason:keep?'The return changed, the credit stays':'Follows the return'},meta,book,row);
  }
  if(!now.sup)return{error:`Put ${now.supplier||'this name'} under a supplier first.`};
  const same=row.unit===row.rcpt.unit&&row.qty===row.rcpt.qty;   // billed for what came in: the bill follows. Billed in another way: only the cost of one unit does
  return fscPurchase(Object.assign({},now,{supplier:keep?{no:row.vendor}:now.sup},keep?{date:row.date}:{}),{qty:keep||!same?row.qty:now.qty,unit:row.unit,rate:row.rate,note:row.note,recv:keep?row.recv:now.qty,seen:now.date,reason:keep?'The receipt changed, the bill stays':'Follows the receipt'},meta,book,row);
}
function fscVoid(row,reason,meta){
  if(row.kind==='supplier')return{error:'A supplier is not voided. Correct it instead.'};
  if(!fscMay(row.kind))return{error:'Only Afnan can void this.'};
  const r=vacVoid(row,reason,meta,[]);
  return r.error&&!maStr(reason)?Object.assign(r,{field:'reason'}):r;
}

/* The Excel file of one supplier: [{name,rows}]. who: login -> name, what: a row in words */
function fscExport(o){
  const g=fscLedger(o.book,o.supplier.no,o.range),r=o.range||{},n=(x,s)=>x.side===s?x.move:'';
  return[
    {name:'Summary',rows:[['Supplier',o.supplier.name],['From',r.from||'the start'],['To',r.to||'today'],['Owed before',g.forward+g.open],['Bought',g.bought],['Went back',g.back],['Adjusted',g.adjust],['Paid',g.paid],['Owed today',fscBalance(o.book,o.supplier.no)]]},
    {name:'Ledger',rows:[['Date','Entry','Quantity','Unit','Rate','Purchase','Went back','Adjusted','Paid','Balance','Note','Entered by'],['','Brought forward','','','','','','','',g.forward,'','']].concat(g.rows.map(x=>[x.row.date,o.what(x.row),x.row.qty||'',x.row.unit||'',x.row.rate||'',n(x,'bought'),x.side==='back'?-x.move:'',n(x,'adjust'),x.side==='paid'?-x.move:'',x.balance,x.row.note,o.who(x.row.by)]))},
    {name:'Not paid yet',rows:[['Date','Entry','Bill','Paid','Left']].concat(fscUnpaid(o.book,o.supplier.no).map(x=>[x.row.date,o.what(x.row),x.total,x.paid,x.left]))}
  ];
}

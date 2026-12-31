/* vendor-accounts-core.js: the accounts of the outside vendors (printing, embroidery, sublimation, garment dye). Prefix vac. PURE: no DOM, no database, no session. Uses the small helpers of ma-core.js (days, rupees, names) and vgpJobs;
   nothing is read from or written to Master Accounts.
   Everything is one collection, vendor_book, and nothing in it is ever deleted. Every row: {kind, no: its id, vendor: the vendor's id, date, amount, note, status, by, ts, rev, edits}, and by kind:
     vendor    id "V-lx2k3a9". The vendor itself: name, names (other spellings on POs), stores (its records in Store Accounts). date: the first PO day that counts here; amount: what was owed on that day (0 = nothing, minus = we paid too
               much before). An owner makes and corrects it (vacSetup). Its vendor field is its own id
     bill      one per PO and job, id "PO-1404-printing" (vacBillId): po, job, article, articleName, pieces, rate, auto, hand. status open (added by hand, no price yet, counts for nothing) | posted | void
     adjust    id "VA-261230-7K2F9A": bill, po, job. Plus or minus on one bill, with a reason (note). The bill itself never changes; bill + its adjustments is what is to be paid. Cancelled, never edited
     payment   id "VP-261230-7K2F9A": method cash | bank | other, proof: the picture or PDF, or null (cash only), bill: the one bill it pays ("Mark paid"), or null: it pays the oldest bill first
   A bill keeps the pieces and price it was saved with. Every change (price, pieces, vendor, day, entered again after a void; a new proof; a vendor's start) adds one row to edits with the values before it, and the rules
   (rules-candidates/vendor-book.edits.json) refuse a change without it.
   A write is {id,data,was}: save data at id, only if the stored document is still `was` (null: there is none; else the same rev). An answer with {error,field} saves nothing.
   docs/claude/vendor-accounts.md */
const VAC_METHODS=[['cash','Cash','Paid in cash'],['bank','Bank transfer','Paid by bank transfer'],['other','Other','Paid another way']];   // all but cash need proof
const VAC_PROOF_MAX=10485760;   // 10 MB
const _VAC_OWNERS=['afnan','ammar'];
const _VAC_OF={bill:['vendor','date','pieces','rate','amount','status','voidedAt','voidedBy','voidReason'],vendor:['names','stores','date','amount'],payment:['proof']};   // what an edit row keeps of the row before it
const vacJobLabel=job=>(VGP_JOBS.find(j=>j[0]===job)||[0,String(job||'')])[1];
/* The day in Pakistan, on any device. */
const vacToday=ms=>new Date((ms===undefined?Date.now():ms)+5*3600000).toISOString().slice(0,10);
/* One spelling per PO: "1404", "po 1404", "PO_01404" are PO-1404 and 17 is PO-017, as the app numbers them. Another vendor-made number stays as typed, in capitals. '' = not a number. */
function vacPoKey(x){
  const s=String(x===undefined||x===null?'':x).toUpperCase().replace(/[\s_]+/g,''),m=/^(?:PO-?)?0*([1-9]\d{0,7})$/.exec(s);
  return m?'PO-'+m[1].padStart(3,'0'):/^(?!PO)(?=.*\d)[A-Z0-9][A-Z0-9-]{1,18}$/.test(s)&&!/^[\d-]+$/.test(s)?s:'';
}
const vacBillId=(po,job)=>vacPoKey(po)+'-'+job;
const _vacSum=(l,f)=>l.reduce((n,x)=>n+f(x),0);
const _vacIn=(day,r)=>!r||(!r.from||day>=r.from)&&(!r.to||day<=r.to);
const _vacOrder=(a,b)=>a.date<b.date?-1:a.date>b.date?1:(b.kind==='vendor')-(a.kind==='vendor')||(a.ts||0)-(b.ts||0)||String(a.no).localeCompare(String(b.no));
/* A price per piece: rupees, two decimals at most, as the rate cards hold it. NaN when it is not one. */
function vacRate(v){const n=maParseRupees(v);return n>0&&n<=100000&&Math.round(n*100)/100===n?n:NaN;}
/* Whole rupees. Counted in paisa, so 82.50 x 3 is 248 here and in the rules. */
const vacAmount=(pieces,rate)=>Math.round(Math.round(rate*100)*pieces/100);
/* The vendors kept here, by name. */
const vacVendors=book=>(book||[]).filter(d=>d&&d.kind==='vendor').sort((a,b)=>String(a.name).localeCompare(String(b.name)));
/* Pieces of a PO: {ordered, cut}. cut: null until cutting is final. */
function vacPieces(po){
  const add=o=>_vacSum(Object.values(o||{}),v=>Number(v)||0),st=po.stages&&po.stages.cutting,done=po.cutAt||st&&st.done||po.cutEntry&&po.cutEntry.committedAt;
  return{ordered:Number(po.qty)||add(po.sizes),cut:done&&add(po.cutQty)||null};
}
/* The product a price is remembered for: its code, else its name. */
const vacArticle=(code,name)=>maStr(code,80).toUpperCase()||maStr(name,80).toUpperCase();

/* The history of a row, each change with what it became: `after` is what the next change found, or the row as it is now. */
const vacHistory=row=>row.edits.map((e,i)=>Object.assign({},e,{after:i+1<row.edits.length?row.edits[i+1].before:row}));
/* ── The price memory: the price a person set last for this product and job. Bills the app made with it count only when there is no other. {rate,by,at,bill} or null ── */
function vacPrice(book,article,job){
  const set=[],own=[];
  (book||[]).forEach(b=>{
    if(!b||b.kind!=='bill'||b.job!==job||b.article!==article||b.status!=='posted')return;
    const last=vacHistory(b).filter(x=>x.after.rate>0&&x.after.rate!==x.before.rate).pop();
    (last||!b.auto?set:own).push({rate:b.rate,by:last?last.by:b.by,at:last?last.at:b.ts,bill:b.no});
  });
  return(set.length?set:own).sort((a,b)=>b.at-a.at||(a.bill<b.bill?-1:1))[0]||null;
}

/* The net of the live adjustments of each bill: {billNo: rupees}. */
const _vacAdj=book=>(book||[]).reduce((m,d)=>{if(d&&d.kind==='adjust'&&d.status==='posted')m[d.bill]=(m[d.bill]||0)+d.amount;return m;},{});
/* ── Who paid what: a payment for one bill goes to that bill, everything else to the oldest bill first (the opening balance is the oldest). What a bill cannot take, because it is void now or
   became smaller, goes to the oldest too. {paid:{no:rupees}, advance: paid more than billed} of one vendor ── */
function vacAllocate(book,vendor){
  const live=(book||[]).filter(d=>d&&d.vendor===vendor&&d.status==='posted'),adj=_vacAdj(live),own=new Set(live.filter(d=>d.kind==='bill').map(d=>d.no)),paid={},tied={};let free=0;
  // An adjustment counts with its bill; one whose bill is gone stands by itself, so no rupee is lost. A minus is money for the others.
  const bills=live.filter(d=>d.kind!=='payment'&&!(d.kind==='adjust'&&own.has(d.bill))).map(d=>({no:d.no,date:(d.kind==='vendor'?'0':'')+d.date,amount:d.amount+(d.kind==='bill'&&adj[d.no]||0)}))
    .filter(b=>{if(b.amount<0)free-=b.amount;return b.amount>0;});
  live.filter(d=>d.kind==='payment').forEach(p=>{if(p.bill)tied[p.bill]=(tied[p.bill]||0)+p.amount;else free+=p.amount;});
  bills.forEach(b=>{paid[b.no]=Math.min(b.amount,tied[b.no]||0);});
  free+=_vacSum(Object.keys(tied),k=>tied[k]-(paid[k]||0));
  const r=maAllocateFifo(free,bills.map(b=>({id:b.no,date:b.date,outstanding:b.amount-paid[b.no]})));
  r.allocations.forEach(a=>{paid[a.id]+=a.amount;});
  return{paid,advance:r.remainder};
}

/* ── The lines: every job of every PO at a vendor, and what was added by hand. o: {pos,book}. Newest PO first.
   {id,po,job,jobLabel,vendor: its id,vendorName,day,article,articleName,ordered,cut,pieces,hand,inApp,row,voided,price,rate,amount,adjust,adjusts,total,paid,left,state,warn}
   amount: the bill. adjust: the net of its adjustments; adjusts: their rows, cancelled ones too. total: what is to be paid, amount + adjust.
   inApp: the app has the PO. row: its bill in the book, or null. voided: it had one, and somebody voided it. price: the remembered one. vendor '': the PO names a vendor that is not kept here.
   state: price (needs a price) | unpaid | part | paid. warn: cancelled (the PO) | vendor (the PO names another one now) | job (the PO has no such job any more) ── */
function vacLines(o){
  const vendors=vacVendors(o.book),byName={},rows={},pos={},out=[],shares={},net=_vacAdj(o.book),adjs={};
  vendors.forEach(p=>{[p.name].concat(p.names).forEach(n=>{byName[maNorm(n)]=p;});shares[p.no]=vacAllocate(o.book,p.no).paid;});
  (o.book||[]).forEach(b=>{if(b&&b.kind==='bill')rows[b.no]=b;if(b&&b.kind==='adjust')(adjs[b.bill]=adjs[b.bill]||[]).push(b);});
  const add=(id,po,job,name)=>{
    const was=rows[id],row=was&&was.status!=='void'?was:null,own=byName[maNorm(name)],p=row?vendors.find(v=>v.no===row.vendor)||{no:row.vendor,name:''}:own;
    const day=po?String(po.createdAt||'').slice(0,10):row.date,off=!!po&&po.poStatus==='cancelled';
    if(!row&&(off||p&&day<p.date))return;
    const n=po?vacPieces(po):{ordered:row.pieces,cut:null},article=row?row.article:vacArticle(po.code,po.name),price=vacPrice(o.book,article,job);
    const billed=!!row&&row.status==='posted',amount=billed?row.amount:0,adjust=billed&&net[id]||0,total=amount+adjust,paid=billed&&(shares[row.vendor]||{})[id]||0;
    out.push({id,po:po?vacPoKey(po.id):row.po,job,jobLabel:vacJobLabel(job),vendor:p?p.no:'',vendorName:p&&p.name||name||'',day,article,articleName:row?row.articleName:maStr(po.name,200),
      ordered:n.ordered,cut:n.cut,pieces:n.cut||n.ordered||(row?row.pieces:0),hand:!!row&&row.hand,inApp:!!po,row,voided:was&&!row?was:null,price,
      rate:billed?row.rate:price?price.rate:0,amount,adjust,adjusts:(adjs[id]||[]).slice().sort(_vacOrder),total,paid,left:total-paid,state:!billed?'price':paid>=total?'paid':paid?'part':'unpaid',
      warn:!row?'':off?'cancelled':po&&!row.hand?(!name?'job':own!==p?'vendor':''):''});
  };
  (o.pos||[]).forEach(po=>{const k=po&&vacPoKey(po.id);if(!k)return;pos[k]=po;vgpJobs(po).forEach(j=>add(vacBillId(k,j.kind),po,j.kind,j.vendor));});
  const seen=new Set(out.map(l=>l.id));
  Object.values(rows).forEach(b=>{if(b.status!=='void'&&!seen.has(b.no))add(b.no,pos[b.po],b.job,'');});
  return out.sort((a,b)=>a.day<b.day?1:a.day>b.day?-1:b.id.localeCompare(a.id,'en',{numeric:true}));
}

/* ── Building what is saved. meta: {by, at} = the login and Date.now(). ── */
function _vacDoc(kind,no,x,meta){
  const date=x.date||vacToday(meta.at);
  return{kind,no,vendor:x.vendor,date,amount:x.amount,note:maStr(x.note,500),status:'posted',by:meta.by,ts:meta.at,rev:1,edits:[]};
}
const _vacDayErr=(day,meta)=>!maIsDay(day)?'Pick a real day.':day>vacToday(meta.at)?'The day cannot be in the future.':'';
const _vacBill=(line,rate,meta,x)=>Object.assign(_vacDoc('bill',line.id,{vendor:line.vendor,date:x.date,amount:rate?vacAmount(line.pieces,rate):0,note:x.note},meta),
  {po:line.po,job:line.job,article:line.article,articleName:line.articleName,pieces:line.pieces,rate:rate||0,auto:!!x.auto,hand:!!x.hand},rate?{}:{status:'open'});
/* d, traced: what differs from row goes into a new row of edits. keys: the fields that may change (else _VAC_OF). */
function _vacTrace(row,d,meta,why,keys){
  const of=x=>Object.fromEntries((keys||_VAC_OF[row.kind]).map(k=>[k,x[k]===undefined?null:x[k]])),before=of(row),now=of(d),fields=Object.keys(now).filter(k=>JSON.stringify(now[k])!==JSON.stringify(before[k])&&!/^void/.test(k));
  if(!why)return{error:'Say why it is changed.',field:'reason'};
  if(!fields.length)return{error:'Nothing is changed.'};
  return{id:row.no,data:Object.assign(d,{rev:row.rev+1,edits:row.edits.concat({by:meta.by,at:meta.at,reason:why,fields,before})}),was:row};
}
/* A traced change of a bill. ch: any of vendor, date, pieces, rate. A void one is entered again by it. */
function vacEdit(row,ch,meta,reason){
  const d=Object.assign({},row,ch),day=ch.date&&_vacDayErr(ch.date,meta);if(day)return{error:day,field:'date'};
  ['voidedAt','voidedBy','voidReason'].forEach(k=>delete d[k]);
  if(!(Number.isInteger(d.pieces)&&d.pieces>0))return{error:'Pieces: use a whole number.'};
  if(d.rate&&Number.isNaN(vacRate(d.rate))||!d.rate&&row.status!=='open')return{error:'Write the price of one piece in rupees.'};
  d.amount=d.rate?vacAmount(d.pieces,d.rate):0;d.status=d.rate?'posted':'open';
  if(d.rate&&!d.amount)return{error:'This bill would be 0 rupees.'};
  return _vacTrace(row,d,meta,maStr(reason,500));
}
const _VAC_BELOW='The adjustments would take off more than this bill. Cancel one first.';
/* A price is entered on a line: the bill is made, or changed (then a reason is needed). over: rupees already paid on this bill beyond its new amount. Say it before saving: they go to the oldest bill. */
function vacSetPrice(line,typed,meta,x){
  const rate=vacRate(typed),o=x||{},was=line.row||line.voided;
  if(Number.isNaN(rate))return{error:'Write the price of one piece in rupees, like 45 or 82.50.'};
  if(!line.vendor)return{error:`${line.vendorName||'This vendor'} is not in Vendors yet.`};
  if(!(line.pieces>0))return{error:`${line.po} has no pieces yet.`};
  if(!vacAmount(line.pieces,rate))return{error:'This bill would be 0 rupees.'};
  const day=o.date&&_vacDayErr(o.date,meta);if(day)return{error:day};
  if(!was)return{id:line.id,data:_vacBill(line,rate,meta,o),was:null,over:0};
  const open=was.status!=='posted',r=vacEdit(was,Object.assign({rate,pieces:line.pieces},open?{vendor:line.vendor,date:o.date||vacToday(meta.at)}:o.date?{date:o.date}:{}),meta,o.reason||(was.status==='open'?'Price entered':open?'Entered again':''));
  if(!r.error&&r.data.amount+line.adjust<0)return{error:_VAC_BELOW};
  return r.error?r:Object.assign(r,{over:Math.max(0,line.paid-r.data.amount-line.adjust)});
}
/* The bills to make by themselves: a remembered price, pieces, and no bill yet. Never one that somebody voided. */
function vacAutoBills(lines,meta){
  return lines.filter(l=>l.state==='price'&&l.price&&l.vendor&&!l.voided&&!l.warn&&l.pieces>0).map(l=>vacSetPrice(l,l.price.rate,meta,{auto:true,reason:'Price of '+l.price.bill})).filter(r=>!r.error);
}
/* The pieces of a PO moved after its bill was made: cutting is final, or the draft was changed. save: the changes to save at once, nobody is asked. ask: [{line,over}] where more is paid than the bill would then be:
   a person says yes, then save vacSetPrice(line, line.rate, meta, {reason}). */
function vacPieceEdits(lines,meta){
  const save=[],ask=[];
  lines.filter(l=>l.row&&l.warn!=='cancelled'&&l.pieces>0&&l.pieces!==l.row.pieces).forEach(l=>{
    const r=vacEdit(l.row,{pieces:l.pieces},meta,l.cut?'Cutting is final':'The PO was changed');
    if(r.error)return;
    const over=l.row.status==='posted'?l.paid-r.data.amount-l.adjust:0;
    if(over>0)ask.push({line:l,over});else save.push(r);
  });
  return{save,ask};
}
/* A PO added by hand. x: {po,job,vendor,article,articleName,pieces,rate,date,note}; an app PO (in o.pos) brings its own product and pieces. No price: it waits, or takes the remembered one. o: {pos,book} */
function vacAddPo(x,meta,o){
  const po=vacPoKey(x.po),job=VGP_JOBS.some(j=>j[0]===x.job)?x.job:'',id=po+'-'+job,vendor=vacVendors(o.book).find(p=>p.no===x.vendor),was=(o.book||[]).find(b=>b&&b.no===id)||null,app=(o.pos||[]).find(p=>p&&vacPoKey(p.id)===po);
  if(!po)return{error:'Write the PO number, like 1404.',field:'po'};
  if(!job)return{error:'Pick the work.',field:'job'};
  if(!vendor)return{error:'Pick the vendor.',field:'vendor'};
  if(was&&was.status!=='void')return{error:`${po} ${vacJobLabel(job).toLowerCase()} is already with ${(vacVendors(o.book).find(p=>p.no===was.vendor)||{name:'another vendor'}).name}.`,field:'po'};
  if(app&&app.poStatus==='cancelled')return{error:po+' is cancelled.',field:'po'};
  const n=app&&vacPieces(app),pieces=n?n.cut||n.ordered:Number(String(x.pieces===undefined?'':x.pieces).replace(/,/g,'').trim()||NaN),name=maStr(app?app.name:x.articleName,200),article=vacArticle(app?app.code:x.article,name);
  if(!article)return{error:'Write the product.',field:'articleName'};
  if(!(Number.isInteger(pieces)&&pieces>0&&pieces<=1000000))return{error:'Write the pieces as a whole number.',field:'pieces'};
  const typed=String(x.rate===undefined||x.rate===null?'':x.rate).trim(),known=vacPrice(o.book,article,job),rate=typed?vacRate(typed):known?known.rate:0;
  if(Number.isNaN(rate))return{error:'Write the price of one piece in rupees, like 45 or 82.50.',field:'rate'};
  const day=x.date&&_vacDayErr(x.date,meta);if(day)return{error:day,field:'date'};
  if(rate&&!vacAmount(pieces,rate))return{error:'This bill would be 0 rupees.',field:'rate'};
  if(!was)return{id,data:_vacBill({id,po,job,vendor:vendor.no,article,articleName:name||article,pieces},rate,meta,{date:x.date,note:x.note,hand:true,auto:!typed&&!!rate}),was:null};
  return rate?vacEdit(was,{vendor:vendor.no,pieces,rate,date:x.date||vacToday(meta.at)},meta,'Added again by hand'):{error:'This one was voided before. Write its price to add it again.',field:'rate'};
}
const _vacNo=(kind,meta)=>kind+'-'+vacToday(meta.at).replace(/-/g,'').slice(2)+'-'+Math.random().toString(36).slice(2,8).toUpperCase().padEnd(6,'0');
/* An adjustment of a line that has a bill. x: {line,amount,note,date}; amount with its sign, "-500" takes off. note: the reason, needed. */
function vacAdjust(x,meta){
  const l=x.line,amount=maParseRupees(x.amount),note=maStr(x.note,200),day=_vacDayErr(x.date||vacToday(meta.at),meta);
  if(!l||!l.row||l.row.status!=='posted')return{error:'Enter the price first. An adjustment belongs to a bill.',field:'line'};
  if(!Number.isInteger(amount)||!amount||Math.abs(amount)>1000000000)return{error:'Write the amount in whole rupees.',field:'amount'};
  if(!note)return{error:'Say why.',field:'note'};
  if(day)return{error:day,field:'date'};
  if(amount<0&&-amount>l.left)return{error:l.left>0?`Only ${maRs(l.left)} is left on this bill, so no more can be taken off.`:'This bill is paid. Nothing can be taken off it.',field:'amount'};
  const no=_vacNo('VA',meta);
  return{id:no,data:Object.assign(_vacDoc('adjust',no,{vendor:l.row.vendor,date:x.date,amount,note},meta),{bill:l.id,po:l.po,job:l.job}),was:null};
}
/* A payment. x: {vendor,amount,date,method,bill,note,proof,no}. bill: the line's id for "Mark paid", with its line in x.line so it never pays more than is left. proof: the stored file (vadPay uploads it), needed unless cash.
   no: given when the same payment is tried again, so it is never saved twice. advance: rupees above everything owed. */
function vacPayment(x,meta,book){
  const amount=maParseRupees(x.amount),owed=vacAccount({book,lines:[],vendor:x.vendor}).balance,day=_vacDayErr(x.date||vacToday(meta.at),meta),proof=_vacFile(x.proof,meta);
  if(!vacVendors(book).some(p=>p.no===x.vendor))return{error:'Pick the vendor.',field:'vendor'};
  if(!(Number.isInteger(amount)&&amount>0&&amount<=1000000000))return{error:'Write the amount in whole rupees.',field:'amount'};
  if(!VAC_METHODS.some(m=>m[0]===x.method))return{error:'Pick how it was paid.',field:'method'};
  if(day)return{error:day,field:'date'};
  if(x.bill&&!(x.line&&x.line.id===x.bill&&x.line.vendor===x.vendor&&x.line.left>0))return{error:'This bill has nothing left to pay.',field:'bill'};
  if(x.bill&&amount>x.line.left)return{error:`Only ${maRs(x.line.left)} is left on this bill.`,field:'amount'};
  if(!proof&&(x.proof||x.method!=='cash'))return{error:x.proof?_VAC_NOFILE:'Add the proof of payment: a picture or a PDF.',field:'proof'};
  const no=x.no||_vacNo('VP',meta);
  return{id:no,data:Object.assign(_vacDoc('payment',no,Object.assign({},x,{amount}),meta),{method:x.method,bill:x.bill||null,proof}),was:null,advance:x.bill?0:Math.max(0,amount-Math.max(0,owed))};
}
const _VAC_NOFILE='Use a picture or a PDF, 10 MB at most.';
/* The stored form of an uploaded file, or null: private files only. */
const _vacFile=(a,meta)=>{const f=a&&a.type==='authenticated'?maAttachClean(a):null;return f&&f.bytes>0&&f.bytes<=VAC_PROOF_MAX?Object.assign(f,{by:meta.by,at:meta.at}):null;};
/* Proof on a payment that counts, now or later. Another one takes its place; the first stays in the history. */
function vacProof(row,file,meta){
  const proof=_vacFile(file,meta);
  if(row.kind!=='payment'||row.status!=='posted')return{error:'Proof goes on a payment that counts.'};
  return proof?_vacTrace(row,Object.assign({},row,{proof}),meta,row.proof?'Another proof':'Proof added'):{error:_VAC_NOFILE,field:'proof'};
}
/* Mustafa voids any bill or adjustment and his own payments; an owner voids everything but a vendor. */
const vacCanVoid=(row,u)=>row.status!=='void'&&row.kind!=='vendor'&&(_VAC_OWNERS.includes(u)||u==='mustafa'&&(row.kind==='bill'||row.kind==='adjust'||row.kind==='payment'&&row.by==='mustafa'));
/* book: needed. A bill with live adjustments is not voided before they are cancelled: they mean nothing without it. over: rupees then paid beyond the bill (a plus is cancelled); they go to the oldest bill. */
function vacVoid(row,reason,meta,book){
  if(!vacCanVoid(row,meta.by))return{error:row.status==='void'?'It is void already.':'Only Afnan or Ammar can void this.'};
  const why=maStr(reason,500),live=book.filter(d=>d&&d.kind==='adjust'&&d.status==='posted'&&d.bill===(row.kind==='adjust'?row.bill:row.no)),bill=row.kind==='adjust'&&book.find(d=>d&&d.no===row.bill&&d.status==='posted');
  if(!why)return{error:'Say why it is voided.'};
  if(row.kind==='bill'&&live.length)return{error:`Cancel its ${live.length===1?'adjustment':live.length+' adjustments'} first.`};
  const left=bill?bill.amount+_vacSum(live.filter(d=>d.no!==row.no),d=>d.amount):0;
  if(left<0)return{error:_VAC_BELOW};
  return{id:row.no,data:Object.assign({},row,{status:'void',voidedAt:meta.at,voidedBy:meta.by,voidReason:why}),was:row,over:bill?Math.max(0,(vacAllocate(book,row.vendor).paid[bill.no]||0)-left):0};
}

/* ── Setting the vendors up (an owner, once each; again to correct the start day or what was owed). Its row and the marks on its records in Store Accounts (moved:{day,at,by}) are saved together, so a vendor is in one place at any moment. ── */
const _VAC_PLAIN=/^(al|the|and|m|s|ms|print|prints|printer|printers|printing|embroidery|embroideries|emb|sublimation|dye|dyeing|dyers|garment|garments|works|work|house|textile|textiles|traders|company|co|pvt|ltd|vendor|store)$/;
/* Could these two names be the same vendor? By their own words, never by "printing" alone: "Al-Nisa" and "Nisa Embroidery", "Feb Knit" and "Febknit". */
function vacAlike(a,b){
  const w=x=>String(x||'').toLowerCase().split(/[^a-z0-9]+/).filter(t=>t&&!_VAC_PLAIN.test(t)),x=w(a),y=w(b),j=x.join(''),k=y.join('');
  return!!j&&!!k&&(x.some(t=>t.length>2&&y.includes(t))||j===k||Math.min(j.length,k.length)>3&&(j.startsWith(k)||k.startsWith(j)));
}
/* What the set-up step shows, one row per vendor of VGP_JOBS. o: {pos, book, stores: acctStoreVendors(), today}.
   {job, jobLabel, name: as most POs write it, names: every spelling on the POs, vendor: its row when it is set up already, or null, stores: its records in Store Accounts [{id,name,balance,moved}], balance: what the store owes it,
   day, opening: offered, or what is set} */
function vacSetupPlan(o){
  return VGP_JOBS.map(([job,jobLabel,usual])=>{
    const n={};
    (o.pos||[]).forEach(po=>vgpJobs(po).forEach(j=>{if(vacAlike(j.vendor,usual))n[j.vendor]=(n[j.vendor]||0)+1;}));
    const names=Object.keys(n).sort((a,b)=>n[b]-n[a]||a.localeCompare(b)),name=names[0]||usual,all=names.concat(usual),vendor=_vacNamed(o.book,all)||null;
    const stores=(o.stores||[]).filter(v=>vendor&&vendor.stores.includes(v.id)||!v.moved&&all.some(x=>vacAlike(v.name,x))),balance=_vacSum(stores,v=>v.balance);
    return{job,jobLabel,name,names,vendor,stores,balance,day:vendor?vendor.date:o.today,opening:vendor?vendor.amount:balance};
  });
}
const _vacNamed=(book,names)=>vacVendors(book).find(p=>[p.name].concat(p.names).some(n=>names.some(m=>maNorm(m)===maNorm(n))));
/* Saves one row of that step. x: {row, day, opening, stores: ids of its store records, reason: for a correction}. o as above. {writes:[{col,id,data,was,merge}], vendor} or {error,field}. */
function vacSetup(x,meta,o){
  const w=x.row,old=w.vendor,amount=maParseRupees(x.opening),day=_vacDayErr(x.day,meta),all=[w.name].concat(w.names),taken=_vacNamed((o.book||[]).filter(d=>!old||d.no!==old.no),all);
  if(!_VAC_OWNERS.includes(meta.by))return{error:'Only Afnan or Ammar sets up a vendor.'};
  if(taken)return{error:`${taken.name} already has the POs of ${w.name}.`,field:'names'};
  if(day)return{error:day,field:'day'};
  if(!Number.isInteger(amount)||Math.abs(amount)>1000000000)return{error:'Write what is owed on that day in whole rupees, or 0.',field:'opening'};
  const no=old?old.no:'V-'+meta.at.toString(36)+Math.random().toString(36).slice(2,6),name=old?old.name:w.name,kept=old?old.stores:[],more=kept.concat(x.stores.filter(v=>!kept.includes(v))),stores=more.length?more:['moved_'+no];   // a store record once moved stays with it
  const ch={date:x.day,amount,names:(old?old.names:[]).concat(all).filter((n,i,l)=>l.findIndex(m=>maNorm(m)===maNorm(n))===i&&maNorm(n)!==maNorm(name)),stores};
  const r=old?_vacTrace(old,Object.assign({},old,ch),meta,maStr(x.reason,500)):{id:no,data:Object.assign(_vacDoc('vendor',no,{vendor:no},meta),{name},ch),was:null};
  if(r.error)return r;
  // No record in the store: a small one is made there, already moved, so nobody starts a second account under the name.
  return{vendor:r.data,writes:[r].concat(stores.map(v=>{
    const s=(o.stores||[]).find(q=>q.id===v),moved={day:x.day,at:meta.at,by:meta.by};
    return s||kept.includes(v)?{col:'acct_vendors',id:v,data:{moved},was:s||null,merge:true}:{col:'acct_vendors',id:v,data:{name,kind:'service',active:false,moved,createdAt:meta.at,createdBy:meta.by},was:null};
  }))};
}

/* ── Reading: dates, figures, ledger, search, Excel ── */
const VAC_RANGES=[['all','All dates'],['month','This month'],['last','Last month'],['three','Last 3 months']];
/* {from,to}, both days included, '' = open. */
function vacRange(key,today){
  const m=maMonthOf(today),l=maMonthAdd(m,-1);
  return key==='month'?{from:m+'-01',to:today}:key==='last'?{from:l+'-01',to:l+'-'+maDaysInMonth(l)}:key==='three'?{from:maMonthAdd(m,-2)+'-01',to:today}:{from:'',to:''};
}
/* The rows of one vendor ('' = all of them) that count, oldest first. */
const _vacLive=(book,vendor)=>(book||[]).filter(d=>d&&d.status==='posted'&&d.amount&&(!vendor||d.vendor===vendor)).sort(_vacOrder);
const _vacMove=d=>d.kind==='payment'?-d.amount:d.amount;
/* The dashboard. o: {lines,book,vendor,range}. billed: bills only; adjusted: the net of the adjustments, by their own day. balance and advance are of today; the rest is inside the dates (a bill by its day, a line without a bill by its PO's day).
   months: [{month,billed,adjusted,paid}] without a gap. products: [{article,articleName,pieces,amount}], the biggest first. */
function vacAccount(o){
  const live=_vacLive(o.book,o.vendor),here=live.filter(d=>_vacIn(d.date,o.range)),bills=here.filter(d=>d.kind==='bill'),pays=here.filter(d=>d.kind==='payment'),adjs=here.filter(d=>d.kind==='adjust'),balance=_vacSum(live,_vacMove),months=[],by={};
  const lines=(o.lines||[]).filter(l=>(!o.vendor||l.vendor===o.vendor)&&_vacIn(l.row&&l.row.status==='posted'?l.row.date:l.day,o.range)),all=bills.concat(pays,adjs).map(d=>maMonthOf(d.date)).sort();
  const sum=(l,m)=>_vacSum(l.filter(d=>!m||maMonthOf(d.date)===m),d=>d.amount);
  for(let m=all[0];m&&m<=all[all.length-1];m=maMonthAdd(m,1))months.push({month:m,billed:sum(bills,m),adjusted:sum(adjs,m),paid:sum(pays,m)});
  bills.forEach(b=>{const p=by[b.article]=by[b.article]||{article:b.article,articleName:b.articleName,pieces:0,amount:0};p.pieces+=b.pieces;p.amount+=b.amount;});
  return{balance,advance:Math.max(0,-balance),billed:sum(bills),adjusted:sum(adjs),paid:sum(pays),pieces:_vacSum(bills,b=>b.pieces),lines,needPrice:lines.filter(l=>l.state==='price').length,
    unpaid:lines.filter(l=>l.state==='unpaid'||l.state==='part').length,months,products:Object.values(by).sort((a,b)=>b.amount-a.amount)};
}
const _vacWhat=d=>d.kind==='bill'?`${d.po} · ${vacJobLabel(d.job)}`:d.kind==='adjust'?`Adjustment · ${d.po} · ${vacJobLabel(d.job)}`:d.kind==='vendor'?'Owed at the start':VAC_METHODS.find(m=>m[0]===d.method)[2]+(d.bill?' for '+d.bill:'');
/* The ledger inside the dates: {forward, rows:[{date,no,what,detail,billed,adjusted,paid,balance,row}], billed, adjusted, paid, closing}. adjusted has its sign. forward: what was owed before the first day. */
function vacLedger(book,vendor,range){
  const live=_vacLive(book,vendor),r=range||{},forward=r.from?_vacSum(live.filter(d=>d.date<r.from),_vacMove):0;let run=forward;
  const rows=live.filter(d=>_vacIn(d.date,r)).map(d=>{
    run+=_vacMove(d);const m=_vacMove(d);
    return{date:d.date,no:d.no,what:_vacWhat(d),detail:d.kind==='bill'?`${d.articleName}, ${maGroup(d.pieces)} pieces at ${maRsRate(d.rate)}`:d.note,billed:d.kind==='adjust'?0:Math.max(0,m),adjusted:d.kind==='adjust'?m:0,paid:d.kind==='adjust'?0:Math.max(0,-m),balance:run,row:d};
  });
  return{forward,rows,billed:_vacSum(rows,x=>x.billed),adjusted:_vacSum(rows,x=>x.adjusted),paid:_vacSum(rows,x=>x.paid),closing:run};
}
/* Lines that match what is typed: a PO number in any spelling, else words of the product, the job or the vendor. */
function vacSearch(lines,q){
  const t=maNorm(q),n=/^(?:po)?[\s_-]*0*(\d+)$/.exec(t);
  return!t?lines:lines.filter(l=>n?l.po.replace(/^PO-0*/,'').includes(n[1])||maNorm(l.article).includes(t):t.split(' ').every(w=>maNorm([l.po,l.article,l.articleName,l.jobLabel,l.vendorName].join(' ')).includes(w)));
}
/* The Excel file: [{name,rows}], one array per row, amounts as numbers. o: {lines,book,vendor,range,name: the vendor's, who: login -> name} */
function vacExport(o){
  const a=vacAccount(o),g=vacLedger(o.book,o.vendor,o.range),r=o.range||{},pays=g.rows.filter(x=>x.row.kind==='payment').map(x=>x.row),who=o.who||(u=>u),word={price:'Needs a price',unpaid:'Not paid',part:'Part paid',paid:'Paid'};
  return[
    {name:'Summary',rows:[['Vendor',o.name||'All vendors'],['From',r.from||'the start'],['To',r.to||'today'],['Billed',a.billed],['Adjusted',a.adjusted],['Paid',a.paid],['Pieces',a.pieces],['Owed today',a.balance]]},
    {name:'POs',rows:[['PO','PO date','Vendor','Work','Product','Code','Pieces','Price','Bill','Adjusted','To pay','Paid','Left','State','Adjustments']].concat(a.lines.map(l=>[l.po,l.day,l.vendorName,l.jobLabel,l.articleName,l.article,l.row&&l.row.status==='posted'?l.row.pieces:l.pieces,l.state==='price'?'':l.rate,l.amount,l.adjust,l.total,l.paid,l.left,word[l.state],l.adjusts.filter(d=>d.status==='posted').map(d=>`${maRsSigned(d.amount)} ${d.note}`).join('; ')]))},
    {name:'Ledger',rows:[['Date','Entry','Detail','Billed','Adjusted','Paid','Balance'],['','Brought forward','','','','',g.forward]].concat(g.rows.map(x=>[x.date,x.what,x.detail,x.billed,x.adjusted,x.paid,x.balance]),[['','Total','',g.billed,g.adjusted,g.paid,g.closing]])},
    {name:'Payments',rows:[['Date','Number','Amount','How','For','Note','Proof','Entered by']].concat(pays.map(p=>[p.date,p.no,p.amount,VAC_METHODS.find(m=>m[0]===p.method)[1],p.bill||'Oldest first',p.note,p.proof?'Yes':'No',who(p.by)]))}
  ];
}

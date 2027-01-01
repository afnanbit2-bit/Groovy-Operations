/* vendor-accounts-core.js: the accounts of the outside vendors (printing, embroidery, sublimation, garment dye). Prefix vac. PURE: no DOM, no database, no session. Uses the small helpers of ma-core.js (days, rupees, names) and vgpJobs;
   nothing is read from or written to Master Accounts.
   Everything is one collection, vendor_book, and nothing in it is ever deleted. Every row: {kind, no: its id, vendor: the vendor's id, date, amount, note, status, by, ts, rev, edits}, and by kind:
     vendor    id "V-lx2k3a9". The vendor itself: name, names (other spellings on POs), stores (its records in Store Accounts). date: the first PO day that counts here; amount: what was owed on that day (0 = nothing, minus = we paid too
               much before). An owner makes and corrects it (vacSetup). Its vendor field is its own id
     bill      one per PO and job, id "PO-1404-printing" (vacBillId): po, job, article, articleName, pieces, rate, auto, hand, once (this price is not for the next POs). status open (added by hand, no price yet, counts for nothing) |
               posted | free (no charge, with a reason) | void
     adjust    id "VA-261230-7K2F9A": bill, po, job, pieces (damaged or missing ones it is for, else 0). Plus or minus on one bill, with a reason (note). The bill itself never changes; bill + its adjustments is what is to be paid. Cancelled, never edited
     payment   id "VP-261230-7K2F9A": method cash | bank | other, proof: the picture or PDF, or null (cash only), bill: the one bill it pays ("Mark paid"), or the one invoice, or null: it pays the oldest bill first
     invoice   id "AP-2612-001" (js/vendor-invoices.js): several bills on one paper, paid by one payment. A bill holds the number in inv; when that invoice is paid, the bill is locked: only an owner changes it (_vacLocked, and the rule)
   A bill keeps the pieces and price it was saved with. Every change (price, pieces, vendor, day, entered again after a void; a new proof; a vendor's start) adds one row to edits with the values before it, and the rules
   (rules-candidates/vendor-book.edits.json) refuse a change without it. An adjustment, and a payment for one bill, raise the rev of that bill in the same save and change nothing else of it: of two at the same moment one is refused.
   A write is {id,data,was,touch}: save data at id, only if the stored document is still `was` (null: there is none; else the same rev). touch: a second write that goes with it. An answer with {error,field} saves nothing.
   docs/claude/vendor-accounts.md */
const VAC_METHODS=[['cash','Cash','Paid in cash'],['bank','Bank transfer','Paid by bank transfer'],['other','Other','Paid another way']];   // all but cash need proof
const VAC_PROOF_MAX=10485760;   // 10 MB
/* Who: the lists of Store Accounts, by login and never by role: _ACCT_SUPER_USERS (the owners) and ACCT_OUTSIDE_USERS (the three). tests/vendor-proof.test.js holds them equal to the rule and to the server's list. */
const _VAC_OF={bill:['vendor','date','article','articleName','pieces','rate','amount','status','hand','once','note','voidedAt','voidedBy','voidReason'],vendor:['names','stores','date','amount'],payment:['proof'],invoice:['lines','old','amount']};   // what an edit row keeps of the row before it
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
/* The day of a bill, when nobody types another one: the day of its PO, and never before the vendor starts here. line: {day, start}. To take the day of the cut or of the return instead, change it here only. */
const vacBillDay=line=>line.day&&line.start&&line.day<line.start?line.start:line.day;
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
/* Are these the same product? By the code; and by the exact name while one of them has no code yet, so a product that gets its code later keeps its price. x, y: {article,articleName} as on a bill. */
const _vacNameOnly=x=>x.article===vacArticle('',x.articleName);
const vacSame=(x,y)=>x.article===y.article||(_vacNameOnly(x)||_vacNameOnly(y))&&vacArticle('',x.articleName)===vacArticle('',y.articleName);
/* ── The price memory: the price a person set last for this product and job, unless they said that it is for that bill only (once). Bills the app made with it count only when there is no other.
   {rate,by,at,bill, day: of that bill} or null ── */
function vacPrice(book,article,job,name){
  const set=[],own=[],of={article,articleName:name===undefined?article:name};
  (book||[]).forEach(b=>{
    if(!b||b.kind!=='bill'||b.job!==job||!vacSame(b,of)||!['posted','free'].includes(b.status))return;
    const first=b.edits.length?b.edits[0].before:b,put=(l,x,by,at)=>{if(x.rate>0&&!x.once)l.push({rate:x.rate,by,at,bill:b.no,day:b.date});};
    put(b.auto?own:set,first,b.by,b.ts);
    vacHistory(b).forEach(e=>{if(e.after.rate!==e.before.rate||e.after.once!==e.before.once)put(set,e.after,e.by,e.at);});
  });
  return(set.length?set:own).sort((a,b)=>b.at-a.at||(a.bill<b.bill?-1:1))[0]||null;
}
/* The same for many lines: only the bills of that product are looked at, and each product once. (article,job,name) => vacPrice */
function _vacPrices(book){
  const by={},got={},put=(k,b)=>(by[k]=by[k]||[]).push(b);
  (book||[]).forEach(b=>{if(b&&b.kind==='bill'){const n=vacArticle('',b.articleName);put(b.job+'|'+b.article,b);if(n!==b.article)put(b.job+'|'+n,b);}});
  return(article,job,name)=>{const n=vacArticle('',name),k=[job,article,n].join('|');return k in got?got[k]:got[k]=vacPrice([...new Set((by[job+'|'+article]||[]).concat(by[job+'|'+n]||[]))],article,job,name);};
}
/* Is a new price on this line offered for the next POs too? Not when the line is older than the bill of the price that is remembered. */
const vacNextOn=line=>!line.price||line.price.bill===line.id||line.day>=line.price.day;

/* The net of the live adjustments of each bill: {billNo: rupees}. */
const _vacAdj=book=>(book||[]).reduce((m,d)=>{if(d&&d.kind==='adjust'&&d.status==='posted')m[d.bill]=(m[d.bill]||0)+d.amount;return m;},{});
const _vacInvoices=book=>(book||[]).reduce((m,d)=>{if(d&&d.kind==='invoice')m[d.no]=d;return m;},{});
/* The invoice that holds this bill now: an open or a paid one with the bill on it, or null. inv: _vacInvoices(book). */
const vacInvOf=(bill,inv,status)=>{const i=bill&&bill.inv&&inv[bill.inv];return i&&bill.no in i.lines&&(status?i.status===status:i.status!=='void')?i:null;};
/* ── Who paid what: a payment for one bill goes to that bill, everything else to the oldest bill first (the opening balance is the oldest). What a bill cannot take, because it is void now or
   became smaller, goes to the oldest too. The payment of an invoice goes to its bills, and those bills are served first, so they stay paid whatever happens to another payment. {paid:{no:rupees}, advance: paid more than billed} of one vendor ── */
function vacAllocate(book,vendor){
  const live=(book||[]).filter(d=>d&&d.vendor===vendor&&d.status==='posted'),adj=_vacAdj(live),inv=_vacInvoices(book),own=new Set(live.filter(d=>d.kind==='bill').map(d=>d.no)),paid={},tied={};let free=0;
  // An adjustment counts with its bill; one whose bill is gone stands by itself, so no rupee is lost. A minus is money for the others.
  const bills=live.filter(d=>d.kind!=='payment'&&!(d.kind==='adjust'&&own.has(d.bill))).map(d=>({no:d.no,date:(d.kind==='vendor'?'0':vacInvOf(d,inv,'paid')?'!':'')+d.date,amount:d.amount+(d.kind==='bill'&&adj[d.no]||0)}))
    .filter(b=>{if(b.amount<0)free-=b.amount;return b.amount>0;});
  live.filter(d=>d.kind==='payment').forEach(p=>{
    if(inv[p.bill]){let rest=p.amount;Object.entries(inv[p.bill].lines).forEach(([k,l])=>{const n=Math.min(rest,l.due);tied[k]=(tied[k]||0)+n;rest-=n;});free+=rest;}
    else if(p.bill)tied[p.bill]=(tied[p.bill]||0)+p.amount;
    else free+=p.amount;
  });
  bills.forEach(b=>{paid[b.no]=Math.min(b.amount,tied[b.no]||0);});
  free+=_vacSum(Object.keys(tied),k=>tied[k]-(paid[k]||0));
  const r=maAllocateFifo(free,bills.map(b=>({id:b.no,date:b.date,outstanding:b.amount-paid[b.no]})));
  r.allocations.forEach(a=>{paid[a.id]+=a.amount;});
  return{paid,advance:r.remainder};
}

/* ── The work at the vendor, by the gate passes of the PO (js/vendor-pass.js), or null: no pass is known. {ids, sent, back, damaged, missing: closed short, done: every pass is finished}. mine: the passes of the PO; all: for a pass typed by hand ── */
function vacOut(po,job,mine,all){
  const l=vgpPassesOf(po,job,mine),b=po.jobsBefore&&vgpBefore(po,job,all);if(!l.length)return b?{ids:b.pass?[b.pass]:[],sent:0,back:0,damaged:0,missing:0,done:b.was==='back'}:null;
  const o={ids:l.map(p=>p.id),sent:_vgpSent(l),back:_vgpBack(l),damaged:0,missing:0,done:l.every(vgpCameBack)};
  l.filter(p=>p.closedShort&&!p.expectReturn).forEach(p=>{const s=vgpShort(p)||{damaged:0,missing:_vgpLeft(p)};o.damaged+=s.damaged;o.missing+=s.missing;});
  return o;
}

/* How far the work of a line is, for an invoice: {wait: it is not back, or part of it, left: rupees of what is left to pay for that part, text}. l: a line of vacLines, or its copy on an invoice (pieces, rate, left, cut, inApp, out). */
function vacWork(l){
  const o=l.out,all=text=>({wait:'all',left:l.left,text});
  if(!o)return l.inApp&&!l.cut?all('Not cut yet'):{wait:'',left:0,text:l.inApp?'No gate pass':''};
  if(o.done||o.sent&&o.back>=o.sent)return{wait:'',left:0,text:o.sent?`${maGroup(o.back)} of ${maGroup(o.sent)} back`:'Back'};
  if(!o.sent)return all('Not back yet');
  return o.back?{wait:'part',left:Math.min(l.left,vacAmount(o.sent-o.back,l.rate)),text:`${maGroup(o.back)} of ${maGroup(o.sent)} back`}:all(`0 of ${maGroup(o.sent)} back`);
}
const vacGone=l=>l.warn==='cancelled'||l.warn==='deleted'?l.warn:'';

/* ── The lines: every job of every PO at a vendor, and what was added by hand. o: {pos,book, passes: the gate passes, gone: {"PO-1404":true} POs that the server does not have any more}. Newest PO first.
   {id,po,job,jobLabel,vendor: its id,vendorName,poVendor: the name on the PO,start: the vendor's first day,day,article,articleName,ordered,cut,pieces,hand,inApp,row,voided,price,rate,amount,adjust,adjusts,total,paid,left,state,out,offer,app,warn,inv,locked}
   amount: the bill. adjust: the net of its adjustments; adjusts: their rows, cancelled ones too. total: what is to be paid, amount + adjust.
   inApp: the app has the PO. row: its bill in the book, or null. voided: it had one, and somebody voided it. price: the remembered one. vendor '': the PO names a vendor that is not kept here.
   state: price (needs a price) | free (no charge) | unpaid | part | paid. out: vacOut. offer: {pieces,amount} damaged and missing pieces that no adjustment took off yet.
   inv: the open or paid invoice it is on. locked: that invoice is paid.
   warn: cancelled (the PO) | deleted (the PO, the server said so) | missing (the PO is not in the list) | vendor (the PO names another one now) | job (the PO has no such job any more) |
   clash (typed by hand, and later the app got a PO with this number for another product or vendor, app: {article,articleName,pieces,vendor,vendorName,day}; the line stays as it was typed) ── */
function vacLines(o){
  const vendors=vacVendors(o.book),byName={},rows={},pos={},out=[],shares={},invs=_vacInvoices(o.book),priceOf=_vacPrices(o.book),net=_vacAdj(o.book),adjs={},passes={},first=vendors.map(v=>v.date).sort()[0]||'';
  vendors.forEach(p=>{[p.name].concat(p.names).forEach(n=>{byName[maNorm(n)]=p;});shares[p.no]=vacAllocate(o.book,p.no).paid;});
  (o.book||[]).forEach(b=>{if(b&&b.kind==='bill')rows[b.no]=b;if(b&&b.kind==='adjust')(adjs[b.bill]=adjs[b.bill]||[]).push(b);});
  (o.passes||[]).forEach(p=>{if(p&&p.poId)(passes[p.poId]=passes[p.poId]||[]).push(p);});
  const add=(id,real,job,name)=>{
    const was=rows[id],row=was&&was.status!=='void'?was:null,own=byName[maNorm(name)],p=row?vendors.find(v=>v.no===row.vendor)||{no:row.vendor,name:''}:own,code=real&&vacArticle(real.code,real.name),off=!!real&&real.poStatus==='cancelled';
    const clash=!!row&&row.hand&&!!real&&(Number(real.ts)||Date.parse(real.createdAt)||0)>row.ts&&(code!==row.article&&maNorm(real.name)!==maNorm(row.articleName)||!!name&&own!==p),po=clash?null:real,day=po?String(po.createdAt||'').slice(0,10):row.date;
    if(!row&&(off||day<(p?p.date:first)))return;
    const n=po?vacPieces(po):{ordered:row.pieces,cut:null},article=row?row.article:code,price=priceOf(article,job,row?row.articleName:maStr(po.name,200)),inv=vacInvOf(was,invs),mine=(adjs[id]||[]).slice().sort(_vacOrder),left=out=>Math.min(vacAmount(out,row.rate),total);
    const billed=!!row&&row.status==='posted',amount=billed?row.amount:0,adjust=billed&&net[id]||0,total=amount+adjust,paid=billed&&(shares[row.vendor]||{})[id]||0,work=po?vacOut(po,job,passes[po.id]||[],o.passes):null;
    const short=billed&&work?work.damaged+work.missing-_vacSum(mine.filter(a=>a.status==='posted'),a=>a.pieces):0,moved=row&&row.edits.filter(e=>e.fields.includes('vendor')).pop();   // moved by a person from the vendor that the PO names: that is no news
    out.push({id,po:real?vacPoKey(real.id):row.po,job,jobLabel:vacJobLabel(job),vendor:p?p.no:'',vendorName:p&&p.name||name||'',poVendor:name,start:p&&p.date||'',day,article,articleName:row?row.articleName:maStr(po.name,200),
      inv:inv?inv.no:'',locked:!!inv&&inv.status==='paid',ordered:n.ordered,cut:n.cut,pieces:n.cut||n.ordered||(row?row.pieces:0),hand:!!row&&row.hand,inApp:!!po,row,voided:was&&!row?was:null,price,
      rate:billed?row.rate:price?price.rate:0,amount,adjust,adjusts:mine,total,paid,left:total-paid,state:!billed?row&&row.status==='free'?'free':'price':paid>=total?'paid':paid?'part':'unpaid',out:work,offer:short>0&&total>0?{pieces:short,amount:left(short)}:null,
      app:clash?{article:code,articleName:maStr(real.name,200),pieces:(x=>x.cut||x.ordered)(vacPieces(real)),vendor:own?own.no:'',vendorName:own&&own.name||name,day:String(real.createdAt||'').slice(0,10)}:null,
      warn:!row?'':clash?'clash':off?'cancelled':row.hand?'':!real?(o.gone||{})[row.po]?'deleted':'missing':!name?'job':own!==p&&!(own&&moved&&moved.before.vendor===own.no)?'vendor':''});
  };
  (o.pos||[]).forEach(po=>{const k=po&&vacPoKey(po.id);if(!k)return;pos[k]=po;vgpJobs(po,true).forEach(j=>add(vacBillId(k,j.kind),po,j.kind,j.vendor));});
  const seen=new Set(out.map(l=>l.id));
  Object.values(rows).forEach(b=>{if(b.status!=='void'&&!seen.has(b.no))add(b.no,pos[b.po],b.job,'');});
  return out.sort((a,b)=>a.day<b.day?1:a.day>b.day?-1:b.id.localeCompare(a.id,'en',{numeric:true}));
}
/* What a person has to decide, one row each, oldest PO first: [{kind,line,bulk}]. kind: clash | deleted | cancelled (a bill is still to pay) | vendor (nobody here has that name) | below (its adjustments take off more than the bill of the new
   pieces) | for the owners only: locked (the pieces of a PO on a paid invoice changed) | short (damaged or missing pieces of one, found after it was paid) | deleted or cancelled with nothing left to pay but paid. An owner can leave those
   three as they are (vacKeep). bulk: several of the kind can be done together. plan: vacSetupPlan: a spelling of a vendor that is only not set up, or not known in that spelling, is said there
   and not here. */
function vacChecks(lines,plan,owner){
  const known=new Set([].concat(...plan.map(r=>r.names)).map(maNorm)),out=[],put=(kind,line,bulk)=>out.push({kind,line,bulk:!!bulk}),off=l=>l.left>0&&!l.paid&&!l.adjusts.some(a=>a.status==='posted');
  lines.forEach(l=>{
    if(l.warn==='clash')put('clash',l);
    else if(vacGone(l)&&(l.left>0||owner&&l.paid>0&&!_vacKept(l,'gone')))put(l.warn,l,off(l));
    else if(!l.vendor&&!known.has(maNorm(l.vendorName)))put('vendor',l,l.pieces>0);
    else if(_vacMoved(l)&&(l.locked?owner&&!_vacKept(l,'locked'):l.row.status==='posted'&&vacAmount(l.pieces,l.row.rate)+l.adjust<0))put(l.locked?'locked':'below',l);
    if(owner&&l.locked&&l.offer&&!_vacKept(l,'short'))put('short',l);
  });
  return out.sort((a,b)=>a.line.day<b.line.day?-1:a.line.day>b.line.day?1:0);
}
const _vacMoved=l=>!!l.row&&l.warn!=='cancelled'&&l.pieces>0&&l.pieces!==l.row.pieces;   // the PO has other pieces than its bill
/* An owner leaves a bill as it is. The note says what was seen, so the same thing is not asked again, and another number is. kind: as in vacChecks (gone: deleted or cancelled). */
const _VAC_KEEP={locked:l=>`The PO has ${maGroup(l.pieces)} pieces.`,short:l=>`${maGroup(l.out.damaged+l.out.missing)} damaged or missing.`,gone:l=>`The PO is ${vacGone(l)}.`};
const _vacKept=(l,kind)=>l.row.note.includes(_VAC_KEEP[kind](l));
const vacKeep=(line,reason,meta,kind)=>vacEdit(line.row,{note:maStr(_VAC_KEEP[kind](line)+' The bill stays. '+maStr(reason,200)+(line.row.note?' '+line.row.note:''),500)},meta,reason);
/* What the app did by itself, newest first: [{at,line: the bill,edit: with before and after, or null: it made the bill with the remembered price}]. vendor '' = all of them. */
function vacAppDid(book,vendor){
  const out=[];
  book.filter(b=>b.kind==='bill'&&(!vendor||b.vendor===vendor)).forEach(b=>{if(b.auto&&!b.hand)out.push({at:b.ts,row:b,edit:null});vacHistory(b).forEach(e=>{if(e.fields.includes('pieces')&&!e.fields.includes('rate')&&_VAC_APP.test(e.reason))out.push({at:e.at,row:b,edit:e});});});
  return out.sort((a,b)=>b.at-a.at);
}
const _VAC_APP=/^(Cutting is final|The PO was changed)/;

/* ── Building what is saved. meta: {by, at} = the login and Date.now(). ── */
function _vacDoc(kind,no,x,meta){
  const date=x.date||vacToday(meta.at);
  return{kind,no,vendor:x.vendor,date,amount:x.amount,note:maStr(x.note,500),status:'posted',by:meta.by,ts:meta.at,rev:1,edits:[]};
}
const _vacDayErr=(day,meta)=>!maIsDay(day)?'Pick a real day.':day>vacToday(meta.at)?'The day cannot be in the future.':'';
const _vacBill=(line,rate,meta,x)=>Object.assign(_vacDoc('bill',line.id,{vendor:line.vendor,date:x.date||vacBillDay(line),amount:rate?vacAmount(line.pieces,rate):0,note:x.note},meta),
  {po:line.po,job:line.job,article:line.article,articleName:line.articleName,pieces:line.pieces,rate:rate||0,auto:!!x.auto,hand:!!x.hand,once:!!x.once},rate?{}:{status:'open'});
const _vacEarly=(day,start)=>start&&day<start?`The account starts on ${maDayLabel(start,true)}. Pick that day or a later one.`:'';
/* d, traced: what differs from row goes into a new row of edits. keys: the fields that may change (else _VAC_OF). */
function _vacTrace(row,d,meta,why,keys){
  const of=x=>Object.fromEntries((keys||_VAC_OF[row.kind]).map(k=>[k,x[k]===undefined?null:x[k]])),before=of(row),now=of(d),fields=Object.keys(now).filter(k=>JSON.stringify(now[k])!==JSON.stringify(before[k])&&!/^void/.test(k));
  if(!why)return{error:'Say why it is changed.',field:'reason'};
  if(!fields.length)return{error:'Nothing is changed.'};
  return{id:row.no,data:Object.assign(d,{rev:row.rev+1,edits:row.edits.concat({by:meta.by,at:meta.at,reason:why,fields,before})}),was:row};
}
/* A traced change of a bill. ch: any of vendor, date, article, articleName, pieces, rate, hand, once, and status 'free' or 'open' for one without a price. A void one is entered again by it. */
function vacEdit(row,ch,meta,reason){
  const d=Object.assign({},row,ch),day=ch.date&&_vacDayErr(ch.date,meta);if(day)return{error:day,field:'date'};
  ['voidedAt','voidedBy','voidReason'].forEach(k=>delete d[k]);
  if(!(Number.isInteger(d.pieces)&&d.pieces>0))return{error:'Pieces: use a whole number.'};
  const to=ch.status||(d.rate?'posted':row.status);
  if(!['posted','open','free'].includes(to)||to==='posted'&&Number.isNaN(vacRate(d.rate)))return{error:'Write the price of one piece in rupees.'};
  if(to!=='posted')d.rate=0;
  d.amount=d.rate?vacAmount(d.pieces,d.rate):0;d.status=to;
  if(d.rate&&!d.amount)return{error:'This bill would be 0 rupees.'};
  return _vacTrace(row,d,meta,maStr(reason,500));
}
/* A bill on a paid invoice: refused for everybody but the owners, here and by the rule. */
const _vacLocked=(line,meta)=>line&&line.locked&&!_ACCT_SUPER_USERS.includes(meta.by)?{error:`Paid on invoice ${line.inv}. Only Afnan or Ammar can change this.`}:null;
const _VAC_BELOW='The adjustments would take off more than this bill. Cancel one first.';
/* A price is entered on a line: the bill is made, or changed (then a reason is needed). x: {date, reason, once, auto}; once: not for the next POs (left out: by vacNextOn). over: rupees already paid on this bill beyond its new amount. Say it before saving: they go to the oldest bill. */
function vacSetPrice(line,typed,meta,x){
  const rate=vacRate(typed),o=x||{},was=line.row||line.voided;
  if(_vacLocked(line,meta))return _vacLocked(line,meta);
  if(Number.isNaN(rate))return{error:'Write the price of one piece in rupees, like 45 or 82.50. For work that costs nothing choose No charge.'};
  if(!line.vendor)return{error:`${line.vendorName||'This vendor'} is not in Vendors yet.`};
  if(!(line.pieces>0))return{error:`${line.po} has no pieces yet.`};
  if(!vacAmount(line.pieces,rate))return{error:'This bill would be 0 rupees.'};
  const day=o.date&&(_vacDayErr(o.date,meta)||_vacEarly(o.date,line.start));if(day)return{error:day};
  const once=o.once!==undefined?!!o.once:was&&was.rate===rate?!!was.once:!vacNextOn(line);
  if(!was)return{id:line.id,data:_vacBill(line,rate,meta,Object.assign({},o,{once})),was:null,over:0};
  const open=was.status!=='posted',r=vacEdit(was,Object.assign({rate,once,pieces:line.pieces},open?{vendor:line.vendor,date:o.date||vacBillDay(line)}:o.date?{date:o.date}:{},line.voided?{article:line.article,articleName:line.articleName}:{}),meta,
    o.reason||(was.status==='open'?'Price entered':open?'Entered again':''));
  if(!r.error&&r.data.amount+line.adjust<0)return{error:_VAC_BELOW};
  return r.error?r:Object.assign(r,{over:Math.max(0,line.paid-r.data.amount-line.adjust)});
}
const _vacNoAdj=(line,meta)=>_vacLocked(line,meta)||(line.adjusts.some(a=>a.status==='posted')?{error:'Cancel its adjustments first.'}:null);
/* Work that costs nothing: no money, and nothing is remembered. over: rupees paid on it, which go to the oldest bill. */
function vacFree(line,reason,meta){
  const why=maStr(reason,200),was=line.row||line.voided,none=_vacNoAdj(line,meta);
  if(none)return none;
  if(!why)return{error:'Say why it costs nothing.',field:'reason'};
  if(!line.vendor||!(line.pieces>0))return{error:line.vendor?`${line.po} has no pieces yet.`:'Choose the vendor first.'};
  const r=was?vacEdit(was,Object.assign({status:'free',pieces:line.pieces},line.voided?{vendor:line.vendor,date:vacBillDay(line),article:line.article,articleName:line.articleName}:{}),meta,why):{id:line.id,data:Object.assign(_vacBill(line,0,meta,{note:why}),{status:'free'}),was:null};
  return r.error?r:Object.assign(r,{over:line.paid});
}
/* Another day on a bill, traced. */
function vacSetDay(line,day,reason,meta){
  if(_vacLocked(line,meta))return _vacLocked(line,meta);
  const bad=_vacDayErr(day,meta)||_vacEarly(day,line.start);
  return bad?{error:bad,field:'date'}:Object.assign({field:'reason'},vacEdit(line.row,{date:day},meta,reason));
}
/* Another vendor did this work: the bill goes over with its price and pieces; without a bill the line is kept there by hand, with the remembered price when there is one. over: what was paid on it stays with the vendor it was paid to, for the oldest bill. */
function vacMove(line,to,reason,meta,book){
  const v=vacVendors(book).find(p=>p.no===to),why=maStr(reason,200),was=line.row||line.voided,rate=line.price?line.price.rate:0,none=_vacNoAdj(line,meta);
  if(none)return none;
  if(!v||v.no===line.vendor)return{error:v?`It is with ${v.name} already.`:'Pick the vendor.',field:'vendor'};
  if(!why)return{error:'Say why.',field:'reason'};
  if(!(line.pieces>0))return{error:`${line.po} has no pieces yet.`};
  const date=vacBillDay({day:line.row?line.row.date:line.day,start:v.date});
  if(!was)return{id:line.id,data:_vacBill(Object.assign({},line,{vendor:v.no}),rate,meta,{date,note:why,hand:true,auto:!!rate}),was:null,over:0};
  const r=vacEdit(was,Object.assign({vendor:v.no,date},line.voided?{article:line.article,articleName:line.articleName,pieces:line.pieces,rate,hand:true,status:rate?'posted':'open'}:{}),meta,why);
  return r.error?r:Object.assign(r,{over:line.paid});
}
/* A line typed by hand has the number of another PO in the app (warn clash). x.how same: it is that PO, the line takes its product, vendor and pieces. other: it is not, the line gets the number x.no and the PO of the app stands by itself.
   {id,data,was,over} or {writes:[..],over} */
function vacClash(line,x,meta,o){
  const row=line.row,app=line.app,none=_vacNoAdj(line,meta);if(none)return none;
  if(x.how==='same'){
    const v=vacVendors(o.book).find(p=>p.no===(app.vendor||row.vendor)),r=vacEdit(row,{article:app.article,articleName:app.articleName,pieces:app.pieces,vendor:v.no,date:vacBillDay({day:app.day,start:v.date}),hand:row.status==='open'},meta,'It is the PO in the app');
    return r.error?r:Object.assign(r,{over:v.no===row.vendor?Math.max(0,line.paid-r.data.amount):line.paid});
  }
  const po=vacPoKey(x.no),id=po+'-'+line.job;
  if(!po||po===line.po)return{error:'Write another number for the line, like 1404-A.',field:'no'};
  if(o.book.some(b=>b.no===id)||(o.pos||[]).some(p=>p&&vacPoKey(p.id)===po))return{error:po+' is taken already.',field:'no'};
  const d=Object.assign(_vacBill(Object.assign({},line,{id,po,pieces:row.pieces}),row.rate,meta,{date:row.date,note:'Was typed as '+line.po,hand:true,once:row.once}),row.status==='free'?{status:'free'}:{});
  return{writes:[{id,data:d,was:null},vacVoid(row,`Typed by hand, now ${po}`,meta,o.book)],over:line.paid};
}
/* The bills to make by themselves: a remembered price, pieces, and no bill yet. Never one that somebody voided. */
function vacAutoBills(lines,meta){
  return lines.filter(l=>l.state==='price'&&l.price&&l.vendor&&!l.voided&&!l.warn&&l.pieces>0).map(l=>vacSetPrice(l,l.price.rate,meta,{auto:true,reason:'Price of '+l.price.bill})).filter(r=>!r.error);
}
/* The pieces of a PO moved after its bill was made: cutting is final, or the draft was changed. The bill follows by itself; when more is paid than it is now, that goes to the oldest bill or stays paid ahead, and the reason says it.
   Not when the bill is locked, or when its adjustments would take off more than it: those are for a person (vacChecks). */
function vacPieceEdits(lines,meta){
  return lines.filter(l=>_vacMoved(l)&&!l.locked).map(l=>{
    const now=l.row.rate?vacAmount(l.pieces,l.row.rate)+l.adjust:0,over=l.row.status==='posted'?l.paid-now:0;
    return now<0?{error:_VAC_BELOW}:vacEdit(l.row,{pieces:l.pieces},meta,(l.cut?'Cutting is final':'The PO was changed')+(over>0?`. ${maRs(over)} more was paid: it goes to the oldest bill, or stays paid ahead`:''));
  }).filter(r=>!r.error);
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
  const typed=String(x.rate===undefined||x.rate===null?'':x.rate).trim(),known=vacPrice(o.book,article,job,name),rate=typed?vacRate(typed):known?known.rate:0;
  if(Number.isNaN(rate))return{error:'Write the price of one piece in rupees, like 45 or 82.50.',field:'rate'};
  const date=app?vacBillDay({day:String(app.createdAt||'').slice(0,10),start:vendor.date}):x.date,day=date&&(_vacDayErr(date,meta)||_vacEarly(date,vendor.date)),once=!!typed&&!vacNextOn({price:known,id,day:date||vacToday(meta.at)});if(day)return{error:day,field:'date'};
  if(rate&&!vacAmount(pieces,rate))return{error:'This bill would be 0 rupees.',field:'rate'};
  if(!was)return{id,data:_vacBill({id,po,job,vendor:vendor.no,article,articleName:name||article,pieces},rate,meta,{date,note:x.note,hand:true,once,auto:!typed&&!!rate}),was:null};
  return rate?vacEdit(was,{vendor:vendor.no,article,articleName:name||article,pieces,rate,once,date:date||vacToday(meta.at)},meta,'Added again by hand'):{error:'This one was voided before. Write its price to add it again.',field:'rate'};
}
const _vacNo=(kind,meta)=>kind+'-'+vacToday(meta.at).replace(/-/g,'').slice(2)+'-'+Math.random().toString(36).slice(2,8).toUpperCase().padEnd(6,'0');
const _vacTouch=bill=>({id:bill.no,data:Object.assign({},bill,{rev:bill.rev+1}),was:bill});   // see the head of this file
/* An adjustment of a line that has a bill. x: {line,amount,note,date,pieces}; amount with its sign, "-500" takes off, the whole bill at most. note: the reason, needed. pieces: the damaged and missing ones it is for (line.offer).
   Left empty, they are taken from the reason ("4 damaged, 3 missing"), so what was typed before the pass is closed is not offered again. over: rupees then paid beyond the bill; they go to the oldest one, or stay paid ahead. */
const vacShortIn=note=>_vacSum([...String(note||'').matchAll(/(\d+)\s*(?:pcs|pieces?|units?)?\s*(?:damaged|missing|lost|short|spoil(?:ed|t)|torn|smudged|bad)/gi)],m=>+m[1]);
function vacAdjust(x,meta){
  const typed=String(x.pieces||'').replace(/,/g,'').trim(),pieces=typed?Number(typed):vacShortIn(x.note),l=x.line,amount=maParseRupees(x.amount),note=maStr(x.note,200),on=x.date||vacToday(meta.at),day=_vacDayErr(on,meta)||_vacEarly(on,l&&l.start);
  if(_vacLocked(l,meta))return _vacLocked(l,meta);
  if(!l||!l.row||l.row.status!=='posted')return{error:'Enter the price first. An adjustment belongs to a bill.',field:'line'};
  if(!Number.isInteger(amount)||!amount||Math.abs(amount)>1000000000)return{error:'Write the amount in whole rupees.',field:'amount'};
  if(!note)return{error:'Say why.',field:'note'};
  if(day)return{error:day,field:'date'};
  if(!(Number.isInteger(pieces)&&pieces>=0&&pieces<=1000000))return{error:'Write the pieces as a whole number.',field:'pieces'};
  if(amount<0&&-amount>l.total)return{error:`This bill is ${maRs(l.total)}${l.adjust?' after its adjustments':''}, so no more can be taken off.`,field:'amount'};
  const no=_vacNo('VA',meta);
  return{id:no,data:Object.assign(_vacDoc('adjust',no,{vendor:l.row.vendor,date:x.date,amount,note},meta),{bill:l.id,po:l.po,job:l.job,pieces:amount<0?pieces:0}),was:null,touch:_vacTouch(l.row),over:Math.max(0,l.paid-l.total-amount)};
}
/* A payment. x: {vendor,amount,date,method,bill,note,proof,no}. bill: the line's id for "Mark paid", with its line in x.line so it never pays more than is left. inv: an open invoice in place of a bill, x.lines: its lines as they are now (vinPayErr): the payment is exactly what is due on it. proof: the stored file (vadPay uploads it), needed unless cash.
   no: given when the same payment is tried again, so it is never saved twice. advance: rupees above everything owed. */
function vacPayment(x,meta,book){
  const inv=x.inv,amount=inv?inv.amount:maParseRupees(x.amount),owed=vacAccount({book,lines:[],vendor:x.vendor}).balance,day=_vacDayErr(x.date||vacToday(meta.at),meta),proof=_vacFile(x.proof,meta);
  if(!vacVendors(book).some(p=>p.no===x.vendor))return{error:'Pick the vendor.',field:'vendor'};
  if(!(Number.isInteger(amount)&&amount>0&&amount<=1000000000))return{error:'Write the amount in whole rupees.',field:'amount'};
  if(!VAC_METHODS.some(m=>m[0]===x.method))return{error:'Pick how it was paid.',field:'method'};
  if(day)return{error:day,field:'date'};
  if(inv?vinPayErr(inv,x.lines):_vacLocked(x.line,meta))return inv?vinPayErr(inv,x.lines):_vacLocked(x.line,meta);
  if(x.bill&&!inv&&!(x.line&&x.line.id===x.bill&&x.line.vendor===x.vendor&&x.line.left>0))return{error:'This bill has nothing left to pay.',field:'bill'};
  if(x.bill&&!inv&&amount>x.line.left)return{error:`Only ${maRs(x.line.left)} is left on this bill.`,field:'amount'};
  if(!proof&&(x.proof||x.method!=='cash'))return{error:x.proof?_VAC_NOFILE:'Add the proof of payment: a picture or a PDF.',field:'proof'};
  const no=x.no||_vacNo('VP',meta);
  return{id:no,data:Object.assign(_vacDoc('payment',no,Object.assign({},x,{amount}),meta),{method:x.method,bill:x.bill||null,proof}),was:null,touch:inv?vinPaid(inv,no):x.bill?_vacTouch(x.line.row):null,same:inv?vinBills(inv,book):[],advance:x.bill?0:Math.max(0,amount-Math.max(0,owed))};
}
/* What is asked before a payment is saved, or null: {same: a payment of the same amount on the same day, early: the day is before the vendor's start, old: days ago, when over 60, ahead: {over: rupees above everything owed, owed}}. */
function vacPayAsk(x,meta,book){
  const v=vacVendors(book).find(p=>p.no===x.vendor),amount=maParseRupees(x.amount),day=x.date||vacToday(meta.at),same=book.find(d=>d.kind==='payment'&&d.status==='posted'&&d.vendor===x.vendor&&d.amount===amount&&d.date===day)||null,ago=maDaysBetween(day,vacToday(meta.at)),old=ago>60?ago:0,early=day<v.date?v.date:'',owed=Math.max(0,vacAccount({book,lines:[],vendor:x.vendor}).balance),ahead=!x.bill&&amount>owed?{over:amount-owed,owed}:null;
  return same||early||old||ahead?{same,early,old,ahead}:null;
}
/* What others did to this account between two reads of the book: the rows that are new or different. x: {vendor, bill: or null}. Payments of the vendor, and of that bill also its adjustments and the bill itself. */
function vacNews(was,now,x){
  const old=new Map(was.map(d=>[d.no,d])),of=d=>JSON.stringify([d.status,d.amount,d.vendor]);
  return now.filter(d=>{const o=old.get(d.no);return(d.kind==='payment'&&d.vendor===x.vendor||!!x.bill&&(d.no===x.bill||d.kind==='adjust'&&d.bill===x.bill))&&(o?of(o)!==of(d):d.status!=='void');});
}
const _VAC_NOFILE='Use a picture or a PDF, 10 MB at most.';
/* The stored form of an uploaded file, or null: private files only. */
const _vacFile=(a,meta)=>{const f=a&&a.type==='authenticated'?maAttachClean(a):null;return f&&f.bytes>0&&f.bytes<=VAC_PROOF_MAX?Object.assign(f,{by:meta.by,at:meta.at}):null;};
/* Proof on a payment that counts, now or later. Another one takes its place; the first stays in the history. */
function vacProof(row,file,meta,book){
  const proof=_vacFile(file,meta);
  if(!_vacMine(row,meta.by,book))return{error:_VAC_PAIDON};
  if(row.kind!=='payment'||row.status!=='posted')return{error:'Proof goes on a payment that counts.'};
  return proof?_vacTrace(row,Object.assign({},row,{proof}),meta,row.proof?'Another proof':'Proof added'):{error:_VAC_NOFILE,field:'proof'};
}
const _VAC_PAIDON='It belongs to a paid invoice. Only Afnan or Ammar can change this.';
/* May this login touch the row, as far as paid invoices go? Not a bill on one, nor an adjustment or a payment of such a bill, nor the payment of the invoice. */
const _vacMine=(row,u,book)=>{
  if(_ACCT_SUPER_USERS.includes(u))return true;
  const inv=_vacInvoices(book),b=row.kind==='bill'?row:row.bill&&(book||[]).find(d=>d&&d.no===row.bill);
  return row.status!=='paid'&&!inv[row.bill]&&!vacInvOf(b,inv,'paid');
};
/* Mustafa voids any bill, adjustment or open invoice and his own payments; an owner voids everything but a vendor. */
const vacCanVoid=(row,u,book)=>row.status!=='void'&&row.kind!=='vendor'&&row.status!=='paid'&&_vacMine(row,u,book)&&(_ACCT_SUPER_USERS.includes(u)||ACCT_OUTSIDE_USERS.includes(u)&&(row.kind!=='payment'||row.by===u));
/* Would a bill of a paid invoice be short without this payment? */
const _vacHolds=(row,book)=>{const inv=_vacInvoices(book),was=vacAllocate(book,row.vendor).paid,now=vacAllocate(book.filter(d=>d.no!==row.no),row.vendor).paid;return book.some(b=>b.kind==='bill'&&vacInvOf(b,inv,'paid')&&(now[b.no]||0)<(was[b.no]||0));};
/* book: needed. A bill with live adjustments is not voided before they are cancelled: they mean nothing without it. over: rupees then paid beyond the bill (a plus is cancelled); they go to the oldest bill.
   The payment of an invoice takes its invoice along: that is cancelled, and its bills are open and unlocked. */
function vacVoid(row,reason,meta,book){
  if(!vacCanVoid(row,meta.by,book))return{error:row.status==='void'?'It is void already.':!_vacMine(row,meta.by,book)?_VAC_PAIDON:'Only Afnan or Ammar can void this.'};
  if(row.kind==='payment'&&!row.bill&&!_ACCT_SUPER_USERS.includes(meta.by)&&_vacHolds(row,book))return{error:_VAC_PAIDON};
  const why=maStr(reason,500),live=book.filter(d=>d&&d.kind==='adjust'&&d.status==='posted'&&d.bill===(row.kind==='adjust'?row.bill:row.no)),bill=row.kind==='adjust'&&book.find(d=>d&&d.no===row.bill&&d.status==='posted');
  if(!why)return{error:'Say why it is voided.'};
  if(row.kind==='bill'&&live.length)return{error:`Cancel its ${live.length===1?'adjustment':live.length+' adjustments'} first.`};
  const left=bill?bill.amount+_vacSum(live.filter(d=>d.no!==row.no),d=>d.amount):0;
  if(left<0)return{error:_VAC_BELOW};
  const off=(d,why)=>({id:d.no,data:Object.assign({},d,{status:'void',voidedAt:meta.at,voidedBy:meta.by,voidReason:why}),was:d}),inv=row.kind==='payment'&&_vacInvoices(book)[row.bill];
  return Object.assign(off(row,why),{touch:inv?off(inv,maStr('Its payment is void: '+why,500)):null,over:bill?Math.max(0,(vacAllocate(book,row.vendor).paid[bill.no]||0)-left):0});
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
    (o.pos||[]).forEach(po=>vgpJobs(po,true).forEach(j=>{if(vacAlike(j.vendor,usual))n[j.vendor]=(n[j.vendor]||0)+1;}));
    const names=Object.keys(n).sort((a,b)=>n[b]-n[a]||a.localeCompare(b)),name=names[0]||usual,all=names.concat(usual),vendor=_vacNamed(o.book,all)||null;
    const stores=(o.stores||[]).filter(v=>vendor&&vendor.stores.includes(v.id)||!v.moved&&all.some(x=>vacAlike(v.name,x))),balance=_vacSum(stores,v=>v.balance);
    return{job,jobLabel,name,names,vendor,stores,balance,day:vendor?vendor.date:o.today,opening:vendor?vendor.amount:balance};
  });
}
const _vacNamed=(book,names)=>vacVendors(book).find(p=>[p.name].concat(p.names).some(n=>names.some(m=>maNorm(m)===maNorm(n))));
/* Saves one row of that step. x: {row, day, opening, stores: ids of its store records, reason: for a correction}. o as above. {writes:[{col,id,data,was,merge}], vendor} or {error,field}. */
function vacSetup(x,meta,o){
  const w=x.row,old=w.vendor,amount=maParseRupees(x.opening),day=_vacDayErr(x.day,meta),all=[w.name].concat(w.names),taken=_vacNamed((o.book||[]).filter(d=>!old||d.no!==old.no),all);
  if(!_ACCT_SUPER_USERS.includes(meta.by))return{error:'Only Afnan or Ammar sets up a vendor.'};
  if(taken)return{error:`${taken.name} already has the POs of ${w.name}.`,field:'names'};
  if(day)return{error:day,field:'day'};
  const first=old&&x.day>old.date?(o.book||[]).filter(d=>d.vendor===old.no&&d.kind!=='vendor'&&d.status!=='void').map(d=>d.date).sort()[0]:'';
  if(first&&first<x.day)return{error:`Its first bill or payment here is of ${maDayLabel(first,true)}. Pick that day or an earlier one.`,field:'day'};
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

/* What such a correction does to what is owed: {now, after}, or null (not set up yet, or no amount is typed). */
function vacSetupLeft(row,opening,book){const v=row.vendor,n=maParseRupees(opening);if(!v||!Number.isInteger(n))return null;const now=vacAccount({book,lines:[],vendor:v.no}).balance;return{now,after:now-v.amount+n};}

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
/* What is left to pay, in three parts that always add up to it: {left, back: bills whose work is back, out: bills whose work is not back or not known, old: {date,amount,paid,left} what was owed at the start}. vendor '' = all of them (old: only left). */
function vacLeft(lines,book,vendor){
  if(!vendor)return vacVendors(book).map(v=>vacLeft(lines,book,v.no)).reduce((a,b)=>({left:a.left+b.left,back:a.back+b.back,out:a.out+b.out,old:{left:a.old.left+b.old.left}}),{left:0,back:0,out:0,old:{left:0}});
  const v=vacVendors(book).find(p=>p.no===vendor),left=Math.max(0,vacAccount({book,lines:[],vendor}).balance),back=_vacSum(lines.filter(l=>l.vendor===vendor&&l.out&&l.out.done),l=>l.left),paid=vacAllocate(book,vendor).paid[vendor]||0,old={date:v.date,amount:v.amount,paid,left:Math.max(0,v.amount-paid)};
  return{left,back,out:left-back-old.left,old};
}
const _vacWhat=d=>d.kind==='bill'?`${d.po} · ${vacJobLabel(d.job)}`:d.kind==='adjust'?`Adjustment · ${d.po} · ${vacJobLabel(d.job)}`:d.kind==='vendor'?'Owed at the start':VAC_METHODS.find(m=>m[0]===d.method)[2]+(d.bill?' for '+(/[a-z]$/.test(d.bill)?'':'invoice ')+d.bill:'');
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
/* The Excel file: [{name,rows}], one array per row, amounts as numbers. o: {lines,book,vendor,range,name: the vendor's, who: login -> name, today}. "Owed at the start" plus billed, adjusted and less paid is "Owed at the end". */
function vacExport(o){
  const a=vacAccount(o),g=vacLedger(o.book,o.vendor,o.range),r=o.range||{},of=k=>g.rows.map(x=>x.row).filter(d=>d.kind===k),pays=of('payment'),adjs=of('adjust'),who=o.who||(u=>u),word={price:'Needs a price',free:'No charge',unpaid:'Not paid',part:'Part paid',paid:'Paid'};
  const start=g.forward+_vacSum(of('vendor'),d=>d.amount),sum=k=>_vacSum(a.lines,l=>l[k]),bill=d=>o.book.find(b=>b.no===d.bill)||{articleName:''},units=l=>l.row&&l.row.status==='posted'?l.row.pieces:l.pieces;
  return[
    {name:'Summary',rows:[['Vendor',o.name||'All vendors'],['From',r.from||'the start'],['To',r.to||'today'],['Owed at the start of these dates',start],['Billed in these dates',a.billed],['Adjustments in these dates',a.adjusted],['Paid in these dates',a.paid],['Owed at the end of these dates',g.closing],
      ['Pieces billed in these dates',a.pieces],['Left to pay today'+(o.today?', '+o.today:''),a.balance]]},
    {name:'POs',rows:[['PO','PO date','Bill date','Vendor','Work','Product','Code','Pieces','Price per piece','Bill','Adjustments','To pay','Paid up to today','Left today','State','Why adjusted','Invoice']].concat(a.lines.map(l=>[l.po,l.day,l.row&&l.state!=='price'?l.row.date:'',l.vendorName,l.jobLabel,l.articleName,l.article,units(l),l.state==='price'?'':l.rate,l.amount,l.adjust,l.total,l.paid,l.left,word[l.state],
      l.adjusts.filter(d=>d.status==='posted').map(d=>`${maRsSigned(d.amount)} ${d.note}`).join('; '),l.inv]),[['Total','','','','','','',_vacSum(a.lines,units),'',sum('amount'),sum('adjust'),sum('total'),sum('paid'),sum('left'),'','','']])},
    {name:'Adjustments',rows:[['Date','PO','Work','Product','Amount','Why','Entered by']].concat(adjs.map(d=>[d.date,d.po,vacJobLabel(d.job),bill(d).articleName,d.amount,d.note,who(d.by)]),[['Total','','','',a.adjusted,'','']])},
    {name:'Ledger',rows:[['Date','Entry','Detail','Billed','Adjusted','Paid','Balance'],['','Brought forward','','','','',g.forward]].concat(g.rows.map(x=>[x.date,x.what,x.detail,x.billed,x.adjusted,x.paid,x.balance]),[['','Total','',g.billed,g.adjusted,g.paid,g.closing]])},
    {name:'Payments',rows:[['Date','Number','Amount','How it was paid','For','Note','Proof','Entered by']].concat(pays.map(p=>[p.date,p.no,p.amount,VAC_METHODS.find(m=>m[0]===p.method)[1],p.bill||'Oldest first',p.note,p.proof?'Yes':'No',who(p.by)]),[['Total','',a.paid,'','','','','']])}
  ];
}

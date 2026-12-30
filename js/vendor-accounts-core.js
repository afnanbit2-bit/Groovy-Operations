/* vendor-accounts-core.js: the accounts of the outside vendors (printing, embroidery, sublimation, garment dye). Prefix vac. PURE: no DOM, no database, no session. Uses ma-core.js and vgpJobs.
   The book is one collection, ma_vendor_book, and nothing in it is ever deleted:
     bill      one per PO and job, id "PO-1404-printing" (vacBillId). status open (added by hand, no price yet, posts nothing) | posted | void
     payment   id "VP-261230-7K2F". bill: the one bill it pays ("Mark paid"), or null: it pays the oldest bill first. attachments: the proof, may come later
     opening   id "OPEN-<party>", an owner's; minus = we paid too much before
   A vendor is an ma_parties record an owner marked desk:true; deskFrom = the first PO day that counts here (older work is in the opening balance).
   A bill keeps the pieces and price it was saved with. Every change (price, pieces, vendor, day, entered again after a void) adds one row to edits with the values before it, and the rules
   (rules-candidates/vendor-book.edits.json) refuse a change without it. So when the cut becomes final, vacPieceEdits offers that same traced change; it is never worked out silently.
   A write is {id,data,was}: save data at id, only if the stored document is still `was` (null: there is none; else the same rev). An answer with {error} saves nothing.
   docs/claude/master-accounts.md, "Vendor accounts". */
const VAC_HOLDERS=['1011','1012','1020'];   // cash with Afnan, cash with Ammar, MCB. Never the store drawer
const _VAC_OF=['party','date','pieces','rate','amount','status','voidedAt','voidedBy','voidReason'];   // what an edit row keeps of the row before it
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
const _vacOrder=(a,b)=>a.date<b.date?-1:a.date>b.date?1:(b.kind==='opening')-(a.kind==='opening')||(a.ts||0)-(b.ts||0)||String(a.no).localeCompare(String(b.no));
/* A price per piece: rupees, two decimals at most, as the rate cards hold it. NaN when it is not one. */
function vacRate(v){const n=maParseRupees(v);return n>0&&n<=100000&&Math.round(n*100)/100===n?n:NaN;}
/* Whole rupees. Counted in paisa, so 82.50 x 3 is 248 here and in the rules. */
const vacAmount=(pieces,rate)=>Math.round(Math.round(rate*100)*pieces/100);
/* The vendors kept here, by name. */
const vacVendors=parties=>(parties||[]).filter(p=>p&&p.desk===true).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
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

/* ── Who paid what: a payment for one bill goes to that bill, everything else to the oldest bill first (the opening balance is the oldest). What a bill cannot take, because it is void now or
   became smaller, goes to the oldest too. {paid:{no:rupees}, advance: paid more than billed} of one vendor ── */
function vacAllocate(book,party){
  const live=(book||[]).filter(d=>d&&d.party===party&&d.status==='posted'),bills=live.filter(d=>d.kind!=='payment'&&d.amount>0),paid={},tied={};
  let free=_vacSum(live.filter(d=>d.kind==='opening'&&d.amount<0),d=>-d.amount);
  live.filter(d=>d.kind==='payment').forEach(p=>{if(p.bill)tied[p.bill]=(tied[p.bill]||0)+p.amount;else free+=p.amount;});
  bills.forEach(b=>{paid[b.no]=Math.min(b.amount,tied[b.no]||0);});
  free+=_vacSum(Object.keys(tied),k=>tied[k]-(paid[k]||0));
  const r=maAllocateFifo(free,bills.map(b=>({id:b.no,date:(b.kind==='opening'?'0':'')+b.date,outstanding:b.amount-paid[b.no]})));
  r.allocations.forEach(a=>{paid[a.id]+=a.amount;});
  return{paid,advance:r.remainder};
}

/* ── The lines: every job of every PO at a vendor, and what was added by hand. o: {pos,parties,book}. Newest PO first.
   {id,po,job,jobLabel,party,vendor,day,article,articleName,ordered,cut,pieces,hand,row,voided,price,rate,amount,paid,left,state,warn}
   row: its bill in the book, or null. voided: it had one, and somebody voided it. price: the remembered one. party '': the PO names a vendor that is not kept here.
   state: price (needs a price) | unpaid | part | paid. warn: cancelled (the PO) | vendor (the PO names another one now) | job (the PO has no such job any more) ── */
function vacLines(o){
  const vendors=vacVendors(o.parties),byName={},rows={},pos={},out=[],shares={};
  vendors.forEach(p=>{byName[maNorm(p.name)]=p;shares[p.id]=vacAllocate(o.book,p.id).paid;});
  (o.book||[]).forEach(b=>{if(b&&b.kind==='bill')rows[b.no]=b;});
  const add=(id,po,job,name)=>{
    const was=rows[id],row=was&&was.status!=='void'?was:null,own=byName[maNorm(name)],p=row?vendors.find(v=>v.id===row.party)||{id:row.party,name:''}:own;
    const day=po?String(po.createdAt||'').slice(0,10):row.date,off=!!po&&po.poStatus==='cancelled';
    if(!row&&(off||p&&p.deskFrom&&day<p.deskFrom))return;
    const n=po?vacPieces(po):{ordered:row.pieces,cut:null},article=row?row.article:vacArticle(po.code,po.name),price=vacPrice(o.book,article,job);
    const billed=!!row&&row.status==='posted',amount=billed?row.amount:0,paid=billed&&(shares[row.party]||{})[id]||0;
    out.push({id,po:po?vacPoKey(po.id):row.po,job,jobLabel:vacJobLabel(job),party:p?p.id:'',vendor:p&&p.name||name||'',day,article,articleName:row?row.articleName:maStr(po.name,200),
      ordered:n.ordered,cut:n.cut,pieces:n.cut||n.ordered||(row?row.pieces:0),hand:!!row&&row.hand,row,voided:was&&!row?was:null,price,
      rate:billed?row.rate:price?price.rate:0,amount,paid,left:amount-paid,state:!billed?'price':paid>=amount?'paid':paid?'part':'unpaid',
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
  return Object.assign({kind,no,party:x.party,date},maPeriodLabels(date),{amount:x.amount,note:maStr(x.note,500),status:'posted',by:meta.by,ts:meta.at,rev:1,edits:[]});
}
const _vacDayErr=(day,meta)=>!maIsDay(day)?'Pick a real day.':day>vacToday(meta.at)?'The day cannot be in the future.':'';
/* The stored fields of a row: Master Accounts adds dt and id when it reads one. */
const _vacRow=row=>{const d=Object.assign({},row);delete d.dt;delete d.id;return d;};
const _vacBill=(line,rate,meta,x)=>Object.assign(_vacDoc('bill',line.id,{party:line.party,date:x.date,amount:rate?vacAmount(line.pieces,rate):0,note:x.note},meta),
  {po:line.po,job:line.job,article:line.article,articleName:line.articleName,pieces:line.pieces,rate:rate||0,auto:!!x.auto,hand:!!x.hand},rate?{}:{status:'open'});
/* A traced change of a bill or an opening. ch: any of party, date, pieces, rate; amount for an opening. {id,data,was} or {error}. A void one is entered again by it. */
function vacEdit(row,ch,meta,reason){
  const before=Object.fromEntries(_VAC_OF.map(k=>[k,row[k]===undefined?null:row[k]])),why=maStr(reason,500),d=Object.assign(_vacRow(row),ch);
  if(!why)return{error:'Say why it is changed.'};
  const day=ch.date&&_vacDayErr(ch.date,meta);if(day)return{error:day};
  ['voidedAt','voidedBy','voidReason'].forEach(k=>delete d[k]);
  if(row.kind==='bill'){
    if(!(Number.isInteger(d.pieces)&&d.pieces>0))return{error:'Pieces: use a whole number.'};
    if(d.rate&&Number.isNaN(vacRate(d.rate))||!d.rate&&row.status!=='open')return{error:'Write the price of one piece in rupees.'};
    d.amount=d.rate?vacAmount(d.pieces,d.rate):0;d.status=d.rate?'posted':'open';
    if(d.rate&&!d.amount)return{error:'This bill would be 0 rupees.'};
  }else{d.status='posted';if(!Number.isInteger(d.amount)||!d.amount)return{error:'Write the opening balance in whole rupees.'};}
  Object.assign(d,maPeriodLabels(d.date));
  const fields=['party','date','pieces','rate','amount','status'].filter(k=>before[k]!==(d[k]===undefined?null:d[k]));
  if(!fields.length)return{error:'Nothing is changed.'};
  d.rev=row.rev+1;d.edits=row.edits.concat({by:meta.by,at:meta.at,reason:why,fields,before});
  return{id:row.no,data:d,was:row};
}
/* A price is entered on a line: the bill is made, or changed (then a reason is needed). over: rupees already paid on this bill beyond its new amount. Say it before saving: they go to the oldest bill. */
function vacSetPrice(line,typed,meta,x){
  const rate=vacRate(typed),o=x||{},was=line.row||line.voided;
  if(Number.isNaN(rate))return{error:'Write the price of one piece in rupees, like 45 or 82.50.'};
  if(!line.party)return{error:`${line.vendor||'This vendor'} is not in Vendors yet.`};
  if(!(line.pieces>0))return{error:`${line.po} has no pieces yet.`};
  if(!vacAmount(line.pieces,rate))return{error:'This bill would be 0 rupees.'};
  const day=o.date&&_vacDayErr(o.date,meta);if(day)return{error:day};
  if(!was)return{id:line.id,data:_vacBill(line,rate,meta,o),was:null,over:0};
  const open=was.status!=='posted',r=vacEdit(was,Object.assign({rate,pieces:line.pieces},open?{party:line.party,date:o.date||vacToday(meta.at)}:o.date?{date:o.date}:{}),meta,o.reason||(was.status==='open'?'Price entered':open?'Entered again':''));
  return r.error?r:Object.assign(r,{over:Math.max(0,line.paid-r.data.amount)});
}
/* The bills to make by themselves: a remembered price, pieces, and no bill yet. Never one that somebody voided. */
function vacAutoBills(lines,meta){
  return lines.filter(l=>l.state==='price'&&l.price&&l.party&&!l.voided&&!l.warn&&l.pieces>0).map(l=>vacSetPrice(l,l.price.rate,meta,{auto:true,reason:'Price of '+l.price.bill})).filter(r=>!r.error);
}
/* The pieces of a PO moved after its bill was made: the cut became final, or the draft was changed. save: changes that can be saved at once. ask: [{line,over}] where more is paid than the new amount,
   so a person must say yes; then save line's own vacSetPrice(line, line.rate, meta, {reason}). */
function vacPieceEdits(lines,meta){
  const save=[],ask=[];
  lines.filter(l=>l.row&&l.warn!=='cancelled'&&l.pieces>0&&l.pieces!==l.row.pieces).forEach(l=>{
    const r=vacEdit(l.row,{pieces:l.pieces},meta,`${l.cut?'The cut is final':'The PO was changed'}: ${l.pieces} pieces, was ${l.row.pieces}`);
    if(r.error)return;
    if(l.row.status==='posted'&&l.paid>r.data.amount)ask.push({line:l,over:l.paid-r.data.amount});else save.push(r);
  });
  return{save,ask};
}
/* A PO added by hand. x: {po,job,party,article,articleName,pieces,rate,date,note}; an app PO (in o.pos) brings its own product and pieces. No price: it waits, or takes the remembered one. */
function vacAddPo(x,meta,o){
  const po=vacPoKey(x.po),job=VGP_JOBS.some(j=>j[0]===x.job)?x.job:'',id=po+'-'+job,vendor=vacVendors(o.parties).find(p=>p.id===x.party),was=(o.book||[]).find(b=>b&&b.no===id)||null,app=(o.pos||[]).find(p=>p&&vacPoKey(p.id)===po);
  if(!po)return{error:'Write the PO number, like 1404.',field:'po'};
  if(!job)return{error:'Pick the work.',field:'job'};
  if(!vendor)return{error:'Pick the vendor.',field:'party'};
  if(was&&was.status!=='void')return{error:`${po} ${vacJobLabel(job).toLowerCase()} is already with ${(vacVendors(o.parties).find(p=>p.id===was.party)||{name:'another vendor'}).name}.`,field:'po'};
  if(app&&app.poStatus==='cancelled')return{error:po+' is cancelled.',field:'po'};
  const n=app&&vacPieces(app),pieces=n?n.cut||n.ordered:Number(String(x.pieces===undefined?'':x.pieces).replace(/,/g,'').trim()||NaN),name=maStr(app?app.name:x.articleName,200),article=vacArticle(app?app.code:x.article,name);
  if(!article)return{error:'Write the product.',field:'articleName'};
  if(!(Number.isInteger(pieces)&&pieces>0&&pieces<=1000000))return{error:'Write the pieces as a whole number.',field:'pieces'};
  const typed=String(x.rate===undefined||x.rate===null?'':x.rate).trim(),known=vacPrice(o.book,article,job),rate=typed?vacRate(typed):known?known.rate:0;
  if(Number.isNaN(rate))return{error:'Write the price of one piece in rupees, like 45 or 82.50.',field:'rate'};
  const day=x.date&&_vacDayErr(x.date,meta);if(day)return{error:day,field:'date'};
  if(rate&&!vacAmount(pieces,rate))return{error:'This bill would be 0 rupees.',field:'rate'};
  if(!was)return{id,data:_vacBill({id,po,job,party:vendor.id,article,articleName:name||article,pieces},rate,meta,{date:x.date,note:x.note,hand:true,auto:!typed&&!!rate}),was:null};
  return rate?vacEdit(was,{party:vendor.id,pieces,rate,date:x.date||vacToday(meta.at)},meta,'Added again by hand'):{error:'This one was voided before. Write its price to add it again.',field:'rate'};
}
/* A payment. x: {party,amount,date,holder,bill,note}. bill: the line's id for "Mark paid", with its line in x.line so it never pays more than is left. advance: rupees above everything owed. */
function vacPayment(x,meta,o){
  const amount=maParseRupees(x.amount),owed=vacAccount({book:o.book,lines:[],party:x.party}).balance,day=_vacDayErr(x.date||vacToday(meta.at),meta);
  if(!vacVendors(o.parties).some(p=>p.id===x.party))return{error:'Pick the vendor.',field:'party'};
  if(!(Number.isInteger(amount)&&amount>0&&amount<=1000000000))return{error:'Write the amount in whole rupees.',field:'amount'};
  if(!VAC_HOLDERS.includes(x.holder))return{error:'Pick where the money came from.',field:'holder'};
  if(day)return{error:day,field:'date'};
  if(x.bill&&!(x.line&&x.line.id===x.bill&&x.line.party===x.party&&x.line.left>0))return{error:'This bill has nothing left to pay.',field:'bill'};
  if(x.bill&&amount>x.line.left)return{error:`Only ${maRs(x.line.left)} is left on this bill.`,field:'amount'};
  const no='VP-'+vacToday(meta.at).replace(/-/g,'').slice(2)+'-'+Math.random().toString(36).slice(2,8).toUpperCase().padEnd(6,'0');
  return{id:no,data:Object.assign(_vacDoc('payment',no,Object.assign({},x,{amount}),meta),{holder:x.holder,bill:x.bill||null,attachments:[]}),was:null,advance:x.bill?0:Math.max(0,amount-Math.max(0,owed))};
}
/* What was owed when the vendor's account starts here (an owner only). Minus: we had paid too much. book: a void opening is entered again. */
function vacOpening(x,meta,book){
  const amount=maParseRupees(x.amount),date=x.date||vacToday(meta.at),no='OPEN-'+x.party,was=(book||[]).find(b=>b&&b.no===no),day=_vacDayErr(date,meta);
  if(!Number.isInteger(amount)||!amount)return{error:'Write the opening balance in whole rupees.',field:'amount'};
  if(day)return{error:day,field:'date'};
  return was?vacEdit(was,{amount,date},meta,x.reason):{id:no,data:_vacDoc('opening',no,Object.assign({},x,{amount,date}),meta),was:null};
}
/* The opening journals of Master Accounts that already hold a payable to this vendor: with one, an opening here would count the same debt twice. Their numbers. */
const vacOpeningClash=(party,docs)=>(docs||[]).filter(d=>maIsOpening(d)&&(d.lines||[]).some(l=>l.party===party&&String(l.account)==='2010')).map(d=>d.no);
/* Proof on a payment, now or later: only the file is added. att: maAttachFromUpload(...).att */
function vacProof(row,att){
  const a=maAttachClean(att);
  return row.kind!=='payment'||row.status!=='posted'?{error:'Proof goes on a payment that counts.'}:!a?{error:'That file cannot be kept.'}:row.attachments.length>=10?{error:'This payment has 10 files already.'}
    :{id:row.no,data:Object.assign(_vacRow(row),{attachments:row.attachments.concat(a)}),was:row};
}
/* Mustafa voids any bill and his own payments; an owner voids everything. */
const vacCanVoid=(row,u)=>row.status!=='void'&&(MA_OWNERS.includes(u)||u==='mustafa'&&(row.kind==='bill'||row.kind==='payment'&&row.by==='mustafa'));
function vacVoid(row,reason,meta){
  if(!vacCanVoid(row,meta.by))return{error:row.status==='void'?'It is void already.':'Only Afnan or Ammar can void this.'};
  const why=maStr(reason,500);
  return why?{id:row.no,data:Object.assign(_vacRow(row),{status:'void',voidedAt:meta.at,voidedBy:meta.by,voidReason:why}),was:row}:{error:'Say why it is voided.'};
}

/* ── Reading: dates, figures, ledger, search, Excel ── */
const VAC_RANGES=[['all','All dates'],['month','This month'],['last','Last month'],['three','Last 3 months']];
/* {from,to}, both days included, '' = open. */
function vacRange(key,today){
  const m=maMonthOf(today),l=maMonthAdd(m,-1);
  return key==='month'?{from:m+'-01',to:today}:key==='last'?{from:l+'-01',to:l+'-'+maDaysInMonth(l)}:key==='three'?{from:maMonthAdd(m,-2)+'-01',to:today}:{from:'',to:''};
}
/* The rows of one vendor (party '' = all of them) that count, oldest first. */
const _vacLive=(book,party)=>(book||[]).filter(d=>d&&d.status==='posted'&&(!party||d.party===party)).sort(_vacOrder);
const _vacMove=d=>d.kind==='payment'?-d.amount:d.amount;
/* The dashboard. o: {lines,book,party,range}. balance and advance are of today; the rest is inside the dates (a bill by its day, a line without a bill by its PO's day).
   months: [{month,billed,paid}] without a gap. products: [{article,articleName,pieces,amount}], the biggest first. */
function vacAccount(o){
  const live=_vacLive(o.book,o.party),here=live.filter(d=>_vacIn(d.date,o.range)),bills=here.filter(d=>d.kind==='bill'),pays=here.filter(d=>d.kind==='payment'),balance=_vacSum(live,_vacMove),months=[],by={};
  const lines=(o.lines||[]).filter(l=>(!o.party||l.party===o.party)&&_vacIn(l.row&&l.row.status==='posted'?l.row.date:l.day,o.range)),all=bills.concat(pays).map(d=>d.month).sort();
  const sum=(l,m)=>_vacSum(l.filter(d=>!m||d.month===m),d=>d.amount);
  for(let m=all[0];m&&m<=all[all.length-1];m=maMonthAdd(m,1))months.push({month:m,billed:sum(bills,m),paid:sum(pays,m)});
  bills.forEach(b=>{const p=by[b.article]=by[b.article]||{article:b.article,articleName:b.articleName,pieces:0,amount:0};p.pieces+=b.pieces;p.amount+=b.amount;});
  return{balance,advance:Math.max(0,-balance),billed:sum(bills),paid:sum(pays),pieces:_vacSum(bills,b=>b.pieces),lines,needPrice:lines.filter(l=>l.state==='price').length,
    unpaid:lines.filter(l=>l.state==='unpaid'||l.state==='part').length,months,products:Object.values(by).sort((a,b)=>b.amount-a.amount)};
}
const _vacWhat=d=>d.kind==='bill'?`${d.po} · ${vacJobLabel(d.job)}`:d.kind==='opening'?'Opening balance':'Payment'+(d.bill?' for '+d.bill:'');
/* The ledger inside the dates: {forward, rows:[{date,no,what,detail,billed,paid,balance,row}], billed, paid, closing}. forward: what was owed before the first day. */
function vacLedger(book,party,range){
  const live=_vacLive(book,party),r=range||{},forward=r.from?_vacSum(live.filter(d=>d.date<r.from),_vacMove):0;let run=forward;
  const rows=live.filter(d=>_vacIn(d.date,r)).map(d=>{
    run+=_vacMove(d);const m=_vacMove(d);
    return{date:d.date,no:d.no,what:_vacWhat(d),detail:d.kind==='bill'?`${d.articleName}, ${maGroup(d.pieces)} pieces at ${maRsRate(d.rate)}`:d.note,billed:Math.max(0,m),paid:Math.max(0,-m),balance:run,row:d};
  });
  return{forward,rows,billed:_vacSum(rows,x=>x.billed),paid:_vacSum(rows,x=>x.paid),closing:run};
}
/* Lines that match what is typed: a PO number in any spelling, else words of the product, the job or the vendor. */
function vacSearch(lines,q){
  const t=maNorm(q),n=/^(?:po)?[\s_-]*0*(\d+)$/.exec(t);
  return!t?lines:lines.filter(l=>n?l.po.replace(/^PO-0*/,'').includes(n[1])||maNorm(l.article).includes(t):t.split(' ').every(w=>maNorm([l.po,l.article,l.articleName,l.jobLabel,l.vendor].join(' ')).includes(w)));
}
/* The Excel file: [{name,rows}], one array per row, amounts as numbers. o: {lines,book,party,range,vendor: its name, who: login -> name, holder: code -> name} */
function vacExport(o){
  const a=vacAccount(o),g=vacLedger(o.book,o.party,o.range),r=o.range||{},pays=g.rows.filter(x=>x.row.kind==='payment').map(x=>x.row),who=o.who||(u=>u),holder=o.holder||(c=>c),word={price:'Needs a price',unpaid:'Not paid',part:'Part paid',paid:'Paid'};
  return[
    {name:'Summary',rows:[['Vendor',o.vendor||'All vendors'],['From',r.from||'the start'],['To',r.to||'today'],['Billed',a.billed],['Paid',a.paid],['Pieces',a.pieces],['Owed today',a.balance]]},
    {name:'POs',rows:[['PO','PO date','Vendor','Work','Product','Code','Pieces','Price','Bill','Paid','Left','State']].concat(a.lines.map(l=>[l.po,l.day,l.vendor,l.jobLabel,l.articleName,l.article,l.row&&l.row.status==='posted'?l.row.pieces:l.pieces,l.state==='price'?'':l.rate,l.amount,l.paid,l.left,word[l.state]]))},
    {name:'Ledger',rows:[['Date','Entry','Detail','Billed','Paid','Balance'],['','Brought forward','','','',g.forward]].concat(g.rows.map(x=>[x.date,x.what,x.detail,x.billed,x.paid,x.balance]),[['','Total','',g.billed,g.paid,g.closing]])},
    {name:'Payments',rows:[['Date','Number','Amount','Paid from','For','Note','Proof','Entered by']].concat(pays.map(p=>[p.date,p.no,p.amount,holder(p.holder),p.bill||'Oldest first',p.note,p.attachments.length?'Yes':'No',who(p.by)]))}
  ];
}

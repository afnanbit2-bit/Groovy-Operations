/* vendor-invoices.js: invoices of the outside vendors, several bills on one paper. Prefix vin. PURE like js/vendor-accounts-core.js, whose helpers it uses: no DOM, no database, no session.
   A row of vendor_book: {kind:'invoice', no: "AP-2612-001" = short name of the vendor, year and month, running number, vendor, date: the day it was made, range:{from,to} the dates that were chosen, amount: what is due, old: what was
   still owed from the old balance then (said on the paper, not in the total), lines:{billNo: a copy of the line, _vinCopy}, status open | paid | void, payment: its payment once it is paid}.
   Each bill on it holds its number in inv, saved together, so a bill is on one live invoice only. The copy is what is printed. While the invoice is open, vinStale says when a bill moved away from its copy; "Update" takes the new figures
   and adds a row to edits (the version on the paper is one more than those). A payment pays exactly the amount, and never an out-of-date one. Paid: the copy never changes again, and the bills are locked (_vacLocked).
   docs/claude/vendor-accounts.md */

/* "Asghar Printing" is AP, "Febknit" is FEB. */
function vinCode(name){
  const w=String(name||'').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  return(w.length>1?w.map(x=>x[0]).join(''):w[0]||'').slice(0,3).padEnd(2,'X');
}
/* The next free number. Two vendors with the same letters share one row of numbers, so none is given twice; of two people at the same moment one is refused and gets the next one (vadInvoice). */
function vinNo(book,name,day){
  const pre=`${vinCode(name)}-${day.slice(2,4)}${day.slice(5,7)}-`,top=Math.max(0,...book.filter(d=>d.kind==='invoice'&&d.no.startsWith(pre)).map(d=>+d.no.slice(pre.length)));
  return pre+String(top+1).padStart(3,'0');
}
/* What the invoice keeps of a line of vacLines. */
const _vinCopy=l=>({po:l.po,job:l.job,date:l.day,article:l.row.article,articleName:l.articleName,pieces:l.row.pieces,rate:l.rate,amount:l.amount,adjust:l.adjust,adjusts:l.adjusts.filter(a=>a.status==='posted').map(a=>({amount:a.amount,note:a.note})),
  paid:l.paid,due:l.left,cut:!!l.cut,inApp:l.inApp,gone:vacGone(l),out:l.out?{sent:l.out.sent,back:l.out.back,damaged:l.out.damaged,missing:l.out.missing,done:l.out.done}:null});
const _VIN_FIGS=['pieces','rate','amount','adjust','paid','due','article'];
/* Why a line starts without a tick: {warn} it is in Decisions, {work} its work is not back; or null. */
const vinWait=l=>['cancelled','deleted','clash'].includes(l.warn)?{warn:l.warn}:vacWork(l).wait==='all'?{work:vacWork(l).text}:null;
/* How far the work of each line on an invoice is: an open one as it is now (lines: vacLines), a paid or cancelled one as it was kept. {billNo: vacWork} */
const vinWork=(inv,lines)=>Object.fromEntries(Object.entries(inv.lines).map(([k,c])=>{const l=inv.status==='open'&&(lines||[]).find(x=>x.id===k);return[k,vacWork(l&&l.row?Object.assign({},l,{left:c.due}):Object.assign({},c,{left:c.due}))];}));
/* Rupees of older bills of the vendor that are still to pay and not on the paper. from: its first day, "ids": what is on it. */
const vinOlder=(lines,vendor,from,ids)=>_vacSum(lines.filter(l=>l.vendor===vendor&&l.left>0&&!ids.includes(l.id)&&l.day<from),l=>l.left);
const vinOlderOf=(inv,lines)=>inv.status!=='open'?0:vinOlder(lines,inv.vendor,Object.values(inv.lines).map(l=>l.date).sort()[0],Object.keys(inv.lines));
const _vinOld=(book,vendor)=>vacLeft([],book,vendor).old.left;
/* The lines an invoice for these dates can have, by the day of the bill, oldest first: {lines: with something left and on no live invoice, left: without a price, so left out}. */
function vinPick(lines,vendor,range){
  const here=lines.filter(l=>l.vendor===vendor&&_vacIn(l.row&&l.row.status==='posted'?l.row.date:l.day,range)).reverse();
  return{lines:here.filter(l=>l.left>0&&!l.inv),left:here.filter(l=>l.state==='price')};
}
/* The bills of an invoice as they are in the book. */
const vinBills=(inv,book)=>book.filter(b=>b.kind==='bill'&&b.no in inv.lines);
/* A new invoice. x: {vendor, range, ids: the ticked lines}. o: {book, lines}. {id,data,was,touch: its bills} */
function vinMake(x,meta,o){
  const v=vacVendors(o.book).find(p=>p.no===x.vendor),L=vinPick(o.lines,x.vendor,x.range).lines.filter(l=>x.ids.includes(l.id)),gone=x.ids.length-L.length;
  if(!x.ids.length)return{error:'Tick at least one PO.'};
  if(gone)return{error:`${gone===1?'A PO':gone+' POs'} you ticked changed meanwhile: paid, or on another invoice. Look at the list again.`};
  // The rules look at the invoice each bill was on before, and may look at 20 rows in one save.
  if(new Set(L.map(l=>l.row.inv).filter(Boolean)).size>17)return{error:'These POs were on more than 17 different cancelled invoices, and the database cannot check so many at once. Choose fewer POs and make two invoices.'};
  if(L.length>200)return{error:'200 POs at most on one invoice. Choose shorter dates.'};
  const day=vacToday(meta.at),no=vinNo(o.book,v.name,day);
  return{id:no,data:Object.assign(_vacDoc('invoice',no,{vendor:v.no,date:day,amount:_vacSum(L,l=>l.left)},meta),{status:'open',range:{from:x.range.from,to:x.range.to},old:_vinOld(o.book,v.no),lines:Object.fromEntries(L.map(l=>[l.id,_vinCopy(l)]))}),was:null,
    touch:L.map(l=>({id:l.id,data:Object.assign({},l.row,{inv:no,rev:l.row.rev+1}),was:l.row}))};
}
/* The bills of an open invoice whose figures are not those of the paper any more, or whose PO was cancelled or deleted after it was made: their numbers. */
const vinStale=(inv,lines)=>inv.status!=='open'?[]:Object.keys(inv.lines).filter(k=>{
  const l=lines.find(x=>x.id===k),now=l&&l.row&&l.row.status==='posted'&&l.vendor===inv.vendor?_vinCopy(l):null;
  return!now||now.gone&&now.gone!==inv.lines[k].gone||_VIN_FIGS.some(f=>now[f]!==inv.lines[k][f]);
});
/* ["PO-431 is cancelled."]: what happened to its POs after it was made. */
const vinGone=(inv,lines)=>vinStale(inv,lines).map(k=>lines.find(l=>l.id===k)).filter(l=>l&&vacGone(l)&&vacGone(l)!==inv.lines[l.id].gone).map(l=>`${l.po} ${l.warn==='deleted'?'was deleted':'is cancelled'}.`);
const vinPayErr=(inv,lines)=>inv.status!=='open'?{error:inv.status==='paid'?`Invoice ${inv.no} is paid already.`:`Invoice ${inv.no} is cancelled.`}:vinStale(inv,lines).length?{error:vinGone(inv,lines).length?`${vinGone(inv,lines).join(', ')} Press Update to take it off, then pay.`:'A bill on this invoice changed since it was made. Press Update first, then pay.'}:null;
/* The new figures on an open invoice. A bill with nothing left to pay goes off it, and so does one whose PO was cancelled or deleted meanwhile. */
function vinUpdate(inv,meta,o){
  const L=Object.keys(inv.lines).map(k=>o.lines.find(l=>l.id===k)).filter(l=>l&&l.left>0&&l.vendor===inv.vendor&&(!vacGone(l)||vacGone(l)===inv.lines[l.id].gone));
  if(inv.status!=='open')return vinPayErr(inv,o.lines);
  if(!L.length)return{error:'Nothing is left to pay on it. Cancel the invoice.'};
  return _vacTrace(inv,Object.assign({},inv,{lines:Object.fromEntries(L.map(l=>[l.id,_vinCopy(l)])),old:_vinOld(o.book,inv.vendor),amount:_vacSum(L,l=>l.left)}),meta,'New figures: '+vinStale(inv,o.lines).map(k=>inv.lines[k].po).join(', ').slice(0,400));
}
/* The invoice as it is saved together with its payment. */
const vinPaid=(inv,payment)=>({id:inv.no,data:Object.assign({},inv,{status:'paid',payment,rev:inv.rev+1}),was:inv});
const vinVersion=inv=>inv.edits.length+1;
/* The last change of an owner to a bill, an adjustment or a payment of a paid invoice after it was paid: {by,at}, or null. The invoice itself stays as it was paid. */
function vinLater(inv,book){
  const pay=inv.status==='paid'&&book.find(d=>d.no===inv.payment);if(!pay)return null;
  const out=[],put=(by,at)=>{if(at>pay.ts)out.push({by,at});};
  book.forEach(d=>{const b=d.kind==='bill'?d.no:d.bill;if(!(b in inv.lines))return;if(d.status==='void')put(d.voidedBy,d.voidedAt);if(d.kind!=='bill')put(d.by,d.ts);d.edits.forEach(e=>put(e.by,e.at));});
  return out.sort((a,b)=>b.at-a.at)[0]||null;
}
/* The invoices of a vendor, newest first. */
const vinList=(book,vendor)=>book.filter(d=>d.kind==='invoice'&&d.vendor===vendor).sort((a,b)=>b.ts-a.ts);
const _vinRows=inv=>Object.entries(inv.lines).sort(([a,x],[b,y])=>x.date<y.date?-1:x.date>y.date?1:a.localeCompare(b,'en',{numeric:true}));
const _vinDay=d=>+d.slice(8)+' '+MA_MONTHS[+d.slice(5,7)-1].slice(0,3)+' '+d.slice(0,4),_vinRs=n=>(n<0?'-':'')+'Rs '+maGroup(n);
/* "1 Dec to 31 Dec 2026". */
const vinDates=r=>{const a=r.from&&_vinDay(r.from),b=r.to&&_vinDay(r.to);return!a&&!b?'All dates':!a?'Until '+b:!b?'From '+a:a===b?a:(a.slice(-4)===b.slice(-4)?a.slice(0,-5):a)+' to '+b;};
/* Everything the paper says, as text (js/print-engine.js, 'vendor-invoice', draws it and counts nothing). who: login -> name. o: {book, stale, lines: vacLines, for an open one} */
function vinPdf(inv,o){
  const v=vacVendors(o.book).find(p=>p.no===inv.vendor)||{name:''},pay=o.book.find(d=>d.no===inv.payment),n=vinVersion(inv),R=_vinRows(inv),W=vinWork(inv,o.lines),wait=_vacSum(Object.values(W),w=>w.left),older=vinOlderOf(inv,o.lines||[]);
  return{number:inv.no,version:n>1?`Version ${n}, ${_vinDay(vacToday(inv.edits[n-2].at))}`:'',date:_vinDay(inv.date),by:o.who(inv.by),vendor:v.name,range:vinDates(inv.range),status:inv.status,
    stamp:inv.status==='void'?`CANCELLED. ${inv.voidReason}`:inv.status==='paid'&&pay?`PAID on ${_vinDay(pay.date)}, ${VAC_METHODS.find(m=>m[0]===pay.method)[1].toLowerCase()}`:o.stale?'A bill changed after this paper was made. Update it before it is paid.':'',
    rows:R.map(([k,l])=>({po:l.po,date:_vinDay(l.date),name:l.articleName,code:l.article===vacArticle('',l.articleName)?'':l.article,work:vacJobLabel(l.job),pieces:maGroup(l.pieces),rate:maRsRate(l.rate).replace(/[^\d.,]/g,''),amount:maGroup(l.amount),adjust:l.adjust?(l.adjust<0?'-':'')+maGroup(l.adjust):'',paid:l.paid?'-'+maGroup(l.paid):'',due:maGroup(l.due),
      notes:l.adjusts.map(a=>`${a.amount<0?'Take off':'Add'} ${_vinRs(Math.abs(a.amount))}: ${a.note}`).concat(W[k].wait||l.out?[W[k].text+(!l.out?'':l.out.damaged?`, ${maGroup(l.out.damaged)} damaged`:'')+(l.out&&l.out.missing?`, ${maGroup(l.out.missing)} missing`:'')]:[],l.gone?[`The PO ${l.gone==='deleted'?'was deleted':'is cancelled'}`]:[])})),
    count:R.length,pieces:maGroup(_vacSum(R,([,l])=>l.pieces)),sums:[['Bills',_vinRs(_vacSum(R,([,l])=>l.amount))],['Adjustments',_vinRs(_vacSum(R,([,l])=>l.adjust))],['Paid already',_vinRs(-_vacSum(R,([,l])=>l.paid))]].filter((x,i)=>!i||x[1]!=='Rs 0'),total:_vinRs(inv.amount),
    under:[wait?`Of this total, ${_vinRs(wait)} is for work that ${inv.status==='open'?'is':'was'} not back yet.`:'',inv.old?`Not in this total: ${_vinRs(inv.old)} was still owed from the old balance.`:'',older?`Older unpaid POs, not on this invoice: ${_vinRs(older)}.`:''].filter(Boolean)};
}

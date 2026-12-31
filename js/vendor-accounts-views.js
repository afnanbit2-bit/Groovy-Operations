/* vendor-accounts-views.js: Accounts > Vendors, the Decisions view and the invoices. Prefix vna, loaded after js/vendor-accounts.js, whose drawing, dialogs and saving it uses. What is due, stale or locked: js/vendor-invoices.js and
   vacChecks (js/vendor-accounts-core.js); the paper: js/print-engine.js, 'vendor-invoice'. docs/claude/vendor-accounts.md */
const _VNA_FEW=25;   // rows shown at a time in Decisions
const _vnaInv=id=>vadData.book.find(d=>d.kind==='invoice'&&d.no===id);

/* ── decisions: everything the app cannot settle by itself. The pages show one line with the count; the view has them all ── */
const _VNA_KINDS=[['cancelled','PO cancelled'],['deleted','PO deleted'],['vendor','No vendor'],['clash','Same number twice'],['below','Adjustments too high'],['locked','Paid invoice, other pieces'],['short','Paid invoice, pieces damaged or missing'],['setup','Set-up'],['fail','Not saved']];
const _VNA_SAY={
  clash:l=>[`By hand: ${_vnaEsc(l.articleName)}. In the app: ${_vnaEsc(l.app.articleName)}${l.app.vendorName?', '+_vnaEsc(l.app.vendorName):''}.`,_vnaB('clash',l.id,'Choose')],
  deleted:l=>_vnaOff(l),cancelled:l=>_vnaOff(l),
  vendor:l=>[`The PO says ${_vnaEsc(l.poVendor)||'nobody'}. It is in no account.`,_vnaB('move',l.id,'Choose vendor')],
  below:l=>[`${maGroup(l.pieces)} pieces now, and its adjustments take off more than that bill.`,_vnaB('adjust',l.id,'Open adjustments')],
  locked:l=>[`Billed for ${_vnaMany(l.row.pieces,'piece')} on paid invoice ${l.inv}. The PO has ${maGroup(l.pieces)} now.`,_vnaB('keep',l.id,'Decide')],
  short:l=>[`${[l.out.damaged?l.out.damaged+' damaged':'',l.out.missing?l.out.missing+' missing':''].filter(Boolean).join(', ')}, found after invoice ${l.inv} was paid. ${_vnaOffer(l)}.`,_vnaB('keepshort',l.id,'Leave it','vna-link')+_vnaB('take',l.id,`Take off ${_vnaRs(l.offer.amount)}`)]
};
const _vnaOff=l=>l.left<=0?[`${_vnaRs(l.paid)} is paid for it${l.locked?`, on invoice ${l.inv}`:''}.`,_vnaB('keepgone',l.id,'Leave it','vna-link')+_vnaB('see',l.id,'Look')]:[`Its bill of ${_vnaRs(l.total)} still counts${l.paid?`, and ${_vnaRs(l.paid)} is paid on it`:''}.`,l.paid||l.adjusts.some(a=>a.status==='posted')?_vnaB('see',l.id,'Look'):_vnaB('void',l.id,'Void bill')];
/* [{k,kind,vendor,line,bulk,text,btn}], in the order of the kinds, the oldest PO first. */
function _vnaDecisions(vendor){
  const out=vacChecks(_vna.lines,_vna.plan,_vnaOwner()).map(x=>{const [text,btn]=_VNA_SAY[x.kind](x.line);return{k:x.kind+x.line.id,kind:x.kind,vendor:x.line.vendor,line:x.line,bulk:x.bulk,text,btn};}),own=_vnaOwner(),set=(k,text)=>out.push({k,kind:'setup',vendor:'',text,btn:own?_vnaB('setup','','Open the set-up'):''});
  _vna.autoFail.forEach((x,i)=>out.push({k:'f'+i,kind:'fail',vendor:'',text:`<b>${_vnaEsc(x.id||'Bills')}</b> could not be saved by the app. ${_vnaEsc(_vnaTxt(x.error))}`,btn:_vnaB('again','','Try again')}));
  const miss=_vna.plan.filter(r=>!r.vendor);if(miss.length)set('miss',`<b>${miss.map(r=>_vnaEsc(r.name)).join(', ')}: not set up yet.</b> ${own?'The POs come here after that.':'Afnan or Ammar does it first.'}`);
  _vna.plan.filter(r=>r.vendor).forEach(r=>{
    const l=_vna.lines.filter(x=>!x.vendor&&r.names.some(n=>maNorm(x.vendorName)===maNorm(n)));
    if(l.length)set('odd'+r.job,`<b>${_vnaEsc(r.vendor.name)} is written ${_vnaEsc(l[0].vendorName)} on ${l.slice(0,4).map(x=>x.po).join(', ')}${l.length>4?` and ${l.length-4} more`:''}.</b> ${own?'Open the set-up and save it again to bring them here.':'Afnan or Ammar brings them here in the set-up.'}`);
  });
  return(vendor?out.filter(x=>x.vendor===vendor):out).sort((a,b)=>_VNA_KINDS.findIndex(k=>k[0]===a.kind)-_VNA_KINDS.findIndex(k=>k[0]===b.kind));
}
function _vnaDecideLine(vendor){
  const n=_vnaDecisions(vendor).length;
  return n?`<div class="vna-note vna-decide" data-k="decide">${_vnaI('warn',18)}<p><b>${n} to decide</b></p>${_vnaB('decide',vendor,'Open')}</div>`:'';
}
const _vnaTicked=L=>L.filter(x=>x.bulk&&_vna.tick[x.line.id]);
function _vnaDecideHTML(){
  const did=_vna.did,v=_vna.dv,V=vacVendors(vadData.book),all=_vnaDecisions(''),here=all.filter(x=>!v||x.vendor===v),L=here.filter(x=>!_vna.kind||x.kind===_vna.kind),app=vacAppDid(vadData.book,v);
  const vend=n=>V.length>1?`<div class="vna-togs" role="group" aria-label="Vendor">${_vnaTog('dv','','All vendors',!v)}${V.map(x=>[x,n(x.no)]).filter(x=>x[1]||x[0].no===v).map(([x,c])=>_vnaTog('dv',x.no,`${_vnaEsc(x.name)} ${c}`,v===x.no)).join('')}</div>`:'';
  const top=_vnaHead('Decisions','Only what the app cannot settle by itself.',_vnaRead())+`<div class="vna-card"><div class="vna-top"><div class="vna-togs" role="group" aria-label="Show">${_vnaTog('did','','To decide '+here.length,!did)}${_vnaTog('did','1','Changed by the app',did)}</div></div><div class="vna-filters">`;
  if(did)return top+vend(no=>vacAppDid(vadData.book,no).length)+'</div>'+(app.slice(0,_vna.n).map(_vnaDid).join('')||'<p class="vna-none vna-mute">The app changed nothing yet.</p>')+_vnaRest(app.length,'change')+'</div>';
  const kinds=_VNA_KINDS.map(([k,n])=>[k,n,here.filter(x=>x.kind===k).length]).filter(x=>x[2]||x[0]===_vna.kind);
  const shown=L.slice(0,Math.max(_VNA_FEW,_vna.n-_VNA_MORE+_VNA_FEW));
  return top+vend(no=>all.filter(x=>x.vendor===no).length)+(kinds.length>1?`<div class="vna-togs" role="group" aria-label="Kind">${_vnaTog('dkind','','All kinds',!_vna.kind)}${kinds.map(([k,n,c])=>_vnaTog('dkind',k,`${n} ${c}`,_vna.kind===k)).join('')}</div>`:'')+'</div>'
    +(kinds.filter(([k])=>shown.some(x=>x.kind===k)).map(([k,n])=>{
      const G=shown.filter(x=>x.kind===k),many=G.filter(x=>x.bulk),T=_vnaTicked(G),act=k==='vendor'?['movemany',`Choose vendor for ${T.length}`]:['voidmany',`Void ${_vnaMany(T.length,'bill')}`];
      return`<section class="vna-group" data-k="g${k}"><div class="vna-gh"><h2>${n}, ${L.filter(x=>x.kind===k).length}</h2><span class="vna-grow"></span>${many.length>1?_vnaB('tickall',k,T.length===many.length?'Untick all':'Tick all','vna-link')+(T.length?_vnaB(act[0],k,act[1],'vna-btn vna-main'):''):''}</div>
        ${G.map(x=>{const l=x.line;return`<div class="vna-dec" data-k="${x.k}">${x.bulk&&many.length>1?`<input type="checkbox" class="vna-box" data-f="tick.${l.id}"${_vna.tick[l.id]?' checked':''} aria-label="Tick ${l.po}">`:''}<div>${l?`${_vnaB('see',l.id,`${l.po} ${l.jobLabel.toLowerCase()}`,'vna-link vna-in-l')}<span class="vna-sub">${[l.vendorName,_vnaDay(l.day)].filter(Boolean).map(_vnaEsc).join(', ')}</span>`:''}<p>${x.text}</p></div><span class="vna-decb">${x.btn}</span></div>`;}).join('')}</section>`;}).join('')
      ||`<p class="vna-none vna-mute">${here.length?'Nothing of this kind.':'Nothing to decide.'}</p>`)
    +(L.length>shown.length?`<div class="vna-rest"><span class="vna-small vna-mute">Showing ${shown.length} of ${L.length}</span>${_vnaB('nextdec','',`Show ${Math.min(_VNA_FEW,L.length-shown.length)} more`)}</div>`:'')+'</div>';
}
/* One change of the app, with its day and reason. */
function _vnaDid(x,i){
  const b=x.row,e=x.edit,what=e?`${maGroup(e.before.pieces)} to ${maGroup(e.after.pieces)} pieces${e.before.amount!==e.after.amount?`, bill ${_vnaRs(e.before.amount)} to ${_vnaRs(e.after.amount)}`:''}. ${_vnaEsc(_vnaTxt(e.reason))}.`:`Bill made with the remembered price, ${maGroup(vacHistory(b).length?b.edits[0].before.pieces:b.pieces)} pieces.`;
  return`<div class="vna-dec" data-k="did${b.no}${x.at}${i}"><div>${_vnaLine(b.no)?_vnaB('see',b.no,_vnaBillName(b.no),'vna-link vna-in-l'):`<b>${_vnaBillName(b.no)}</b>`}<span class="vna-sub">${_vnaDay(vacToday(x.at))}, ${_vnaClock(x.at)}</span><p>${what}</p></div></div>`;
}

/* ── invoices ── */
const _vnaInvState=(i,stale)=>_vnaChip({open:'open',paid:'paid',void:'off'}[i.status])+(stale?`<span class="vna-sub vna-warn">${_vnaI('warn',13)}Changed since it was made</span>`:'');
const _vnaInvActs=(i,stale)=>i.status!=='open'?'':stale?_vnaB('invupdate',i.no,_vna.busy==='inv'?'Saving':'Update','vna-btn vna-main',_vna.busy?' disabled':''):_vnaB('payinv',i.no,'Mark paid','vna-btn',` aria-label="Mark invoice ${i.no} paid"`);
const _vnaStale=i=>vinStale(i,_vna.lines);
_VNA_TAB.invoices=v=>{
  const L=vinList(vadData.book,v.no);
  return _vnaCount(L.length?_vnaMany(L.length,'invoice')+'. All dates.':'')+_vnaTable(['Number','Made','Dates of the POs','>POs','>Total','State',''],L.slice(0,_vna.n).map(i=>{const st=_vnaStale(i).length>0;
    return`<tr data-k="${i.no}" class="${_vna.fresh===i.no?'fresh':''}${i.status==='void'?' off':''}"><td class="s3 first">${_vnaB('invoice',i.no,i.no,'vna-link vna-in-l')}</td><td class="s3" data-l="Made">${_vnaDay(i.date)}<span class="vna-sub">${_vnaEsc(_vnaWho(i.by))}</span></td><td class="s3" data-l="Dates of the POs">${vinDates(i.range)}</td><td class="n s3" data-l="POs">${Object.keys(i.lines).length}</td><td class="n s3 left" data-l="Total">${_vnaRs(i.amount)}</td><td class="s3 second">${_vnaInvState(i,st)}</td><td class="n"><div class="vna-rowacts">${_vnaInvActs(i,st)}${_vnaB('print',i.no,_vnaI('print')+'Print','vna-btn',` aria-label="Print invoice ${i.no}"`)}</div></td></tr>`;}).join(''),'No invoice yet. Choose the dates, then press Make invoice.','inv')+_vnaRest(L.length,'invoice');
};
/* The lines of a paper: of an invoice (its copies), or of one that is being made (tick: with boxes). */
/* A tick that a person did not touch: off for a PO that waits in Decisions, or whose work is not back. */
const _vnaNoTick=l=>l.id in _vna.off?_vna.off[l.id]:!!vinWait(l);
const _vnaWorkSay=w=>!w||!w.text?'':`<span class="vna-sub${w.wait?' vna-warn':''}">${w.wait?_vnaI('clock',13):''}${w.text}</span>`;
const _vnaInvTable=(rows,tick,sum)=>`<table class="vna-t inv"><thead><tr>${tick?'<th></th>':''}<th>PO</th><th>Product</th><th class="n">Pieces</th><th class="n">Price</th><th class="n">Bill</th><th class="n">Adjusted</th><th class="n">Paid already</th><th class="n">Due</th></tr></thead><tbody>${rows.map(([k,l,why,off,work])=>`<tr data-k="${k}"${off?' class="off"':''}>${tick?`<td class="vna-tickc"><input type="checkbox" class="vna-box" data-f="off.${k}"${off?'':' checked'} aria-label="${l.po} on the invoice"></td>`:''}<td class="s2 first"><b>${l.po}</b><span class="vna-sub">${_vnaDay(l.date)}</span>${why||''}</td>
    <td class="${tick?'s3':'s4'}" data-l="Product">${_vnaEsc(l.articleName)}<span class="vna-sub">${[l.article===vacArticle('',l.articleName)?'':l.article,vacJobLabel(l.job)].filter(Boolean).map(_vnaEsc).join(', ')}</span></td><td class="n s2" data-l="Pieces">${maGroup(l.pieces)}${_vnaWorkSay(work)}</td><td class="n s2" data-l="Price">${_vnaRate(l.rate)}</td><td class="n s2" data-l="Bill">${_vnaRs(l.amount)}</td><td class="n s2${l.adjust?'':' none'}" data-l="Adjusted">${l.adjust?_vnaRs(l.adjust):''}</td><td class="n s2${l.paid?'':' none'}" data-l="Paid already">${l.paid?_vnaRs(l.paid):''}</td><td class="n s2 left" data-l="Due">${_vnaRs(l.due)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="${tick?8:7}" class="s3">Total to pay</td><td class="n s3">${_vnaRs(sum)}</td></tr></tfoot></table>`;
const _vnaUnder=(wait,old,older)=>`${wait?`<p class="vna-small vna-padl vna-waits" data-k="wait"><b>${_vnaRs(wait)} of this total is for work that is not back yet.</b></p>`:''}${old||older?`<p class="vna-small vna-mute vna-padl" data-k="old">${[old?`Not in this total: ${_vnaRs(old)} still owed from the old balance.`:'',older?`Older unpaid POs, not on this invoice: ${_vnaRs(older)}.`:''].filter(Boolean).join(' ')}</p>`:''}`;
const _vnaWaits=W=>Object.values(W).reduce((n,w)=>n+w.left,0);
/* What to know before an invoice is paid: work that is not back, and a PO on it that is cancelled or deleted. */
function _vnaPayWarn(i){
  const n=_vnaWaits(vinWork(i,_vna.lines)),off=Object.values(i.lines).filter(l=>l.gone).map(l=>`${l.po} ${l.gone==='deleted'?'was deleted':'is cancelled'}`);
  return n||off.length?`<div class="vna-note" data-k="warn">${_vnaI('warn',18)}<p>${n?`<b>${_vnaRs(n)} of this is for work that is not back yet.</b> `:''}${off.length?off.join(', ')+'.':''}</p></div>`:'';
}
function _vnaMakeHTML(v){
  const p=vinPick(_vna.lines,v.no,_vnaRange()),on=p.lines.filter(l=>!_vnaNoTick(l)),ids=on.map(l=>l.id),first=on.map(l=>l.day).sort()[0],sum=on.reduce((n,l)=>n+l.left,0),busy=_vna.busy==='inv';
  return _vnaHead('Make invoice',`${_vnaEsc(v.name)}. Every bill of these dates with something left to pay, and on no other invoice.`,_vnaRead())+_vnaDates()+(_vna.invErr?`<div class="vna-note" role="alert" data-k="ierr">${_vnaI('warn',18)}<p>${_vnaEsc(_vna.invErr)}</p></div>`:'')
    +(p.left.length?`<div class="vna-note" data-k="noprice">${_vnaI('warn',18)}<p><b>Left out, no price yet:</b> ${p.left.slice(0,12).map(l=>_vnaB('see',l.id,l.po,'vna-link vna-in-l')).join(', ')}${p.left.length>12?` and ${p.left.length-12} more`:''}.</p></div>`:'')
    +(p.lines.length?`<div class="vna-card">${p.lines.some(l=>vinWait(l))?'<p class="vna-small vna-mute vna-padl">Without a tick: work that is not back, and POs that wait in Decisions. Tick one to pay it anyway.</p>':''}${_vnaInvTable(p.lines.map(l=>[l.id,_vinCopy(l),l.warn?`<span class="vna-sub vna-warn">${_vnaI('warn',13)}${_VNA_WARN[l.warn](l)}</span>`:'',_vnaNoTick(l),vacWork(l)]),true,sum)}${_vnaUnder(on.reduce((n,l)=>n+vacWork(l).left,0),_vinOld(vadData.book,v.no),first?vinOlder(_vna.lines,v.no,first,ids):0)}</div>
      <div class="vna-acts vna-stick">${_vnaB('invsave','',busy?'Saving':`Make invoice for ${_vnaMany(on.length,'PO')}, ${_vnaRs(sum)}`,'vna-btn vna-main',busy||!on.length?' disabled':'')}</div>`:'<div class="vna-card vna-pad vna-stop"><p>No bill of these dates is left to pay.</p></div>');
}
function _vnaInvoiceHTML(i){
  const stale=_vnaStale(i),st=stale.length>0,later=vinLater(i,vadData.book),pay=vadData.book.find(d=>d.no===i.payment),n=vinVersion(i),W=vinWork(i,_vna.lines),gone=vinGone(i,_vna.lines),note=(k,t,b)=>`<div class="vna-note" data-k="${k}">${_vnaI('warn',18)}<p>${t}</p>${b||''}</div>`;
  const acts=`<div class="vna-acts2">${_vnaB('print',i.no,_vnaI('print')+'Print')}${i.status==='open'?_vnaB('void',i.no,'Cancel this invoice'):''}${st?'':i.status==='open'?_vnaB('payinv',i.no,'Mark paid','vna-btn vna-main'):''}</div>`;
  return _vnaHead(i.no,`${_vnaEsc((_vnaV()||{}).name)}. ${vinDates(i.range)}. Made ${_vnaDay(i.date)} by ${_vnaEsc(_vnaWho(i.by))}${n>1?`, version ${n}`:''}. ${_vnaInvState(i)}`,_vnaRead()+acts)
    +(st?note('stale',`<b>Changed since it was made:</b> ${gone.length?gone.join(' ')+' Update takes it off.':stale.map(k=>i.lines[k].po).join(', ')+'.'} Update it, print it again, then pay.`,_vnaInvActs(i,true)):'')
    +(i.status==='void'?note('off',`<b>Cancelled</b> by ${_vnaEsc(_vnaWho(i.voidedBy))}, ${_vnaDay(vacToday(i.voidedAt))}. ${_vnaEsc(i.voidReason)}`):'')
    +(pay&&i.status==='paid'?`<div class="vna-card vna-pad" data-k="paid"><p><b>Paid ${_vnaDay(pay.date)}</b>, ${VAC_METHODS.find(m=>m[0]===pay.method)[1].toLowerCase()}, entered by ${_vnaEsc(_vnaWho(pay.by))}. ${pay.proof?_vnaB('proof',pay.no,'Look at the proof','vna-link vna-in-l'):''}</p><p class="vna-small vna-mute">Its POs are locked: only Afnan or Ammar can change them. The figures here stay as they were paid.</p></div>`:'')
    +(later?note('later',`<b>Changed later by ${_vnaEsc(_vnaWho(later.by))}</b>, ${_vnaDay(vacToday(later.at))}. This invoice still shows what was paid.`):'')
    +`<div class="vna-card">${_vnaInvTable(_vinRows(i).map(([k,l])=>[k,l,stale.includes(k)?`<span class="vna-sub vna-warn">${_vnaI('warn',13)}Changed</span>`:l.gone?`<span class="vna-sub vna-warn">${_vnaI('warn',13)}${_VNA_WARN[l.gone]()}</span>`:'',false,W[k]]),false,i.amount)}${_vnaUnder(_vnaWaits(W),i.old,vinOlderOf(i,_vna.lines))}</div>`;
}
async function _vnaInvSave(){
  const v=_vnaV(),r=_vnaRange(),ids=vinPick(_vna.lines,v.no,r).lines.filter(l=>!_vnaNoTick(l)).map(l=>l.id),i=await _vnaRun('inv',()=>vadInvoice({vendor:v.no,range:r,ids}));
  if(!i)return;
  _vna.invErr=i.error?_vnaTxt(i.error):'';if(i.error){_vnaPaint();return;}
  _vna.off={};_vnaLog('Vendor invoice made',v.name+', '+i.no);
  _vna.view='vendor';_vna.tab='invoices';_vnaMark();_vnaGo({view:'invoice',inv:i.no});showToast(`Invoice ${i.no} is made. Print it now, or later from Invoices.`);
}
async function _vnaInvUpdate(no){
  const i=await _vnaRun('inv',()=>vadInvoiceUpdate(no));if(!i)return;
  if(!i.error)_vnaLog('Vendor invoice updated',no);_vnaPaint();showToast(i.error?_vnaTxt(i.error):`Invoice ${no} has the new figures, version ${vinVersion(i)}. Print it again.`,!!i.error);
}
const _vnaPrint=no=>{const i=_vnaInv(no);return window.printDocument({type:'vendor-invoice',data:vinPdf(i,{book:vadData.book,who:_vnaWho,stale:_vnaStale(i).length>0,lines:_vna.lines}),filename:no+'.pdf'});};

/* ── their dialogs ── */
/* An owner leaves something as it is, with a reason. */
const _vnaLeave=(D,say)=>{const l=_vnaLine(D.id);return _vnaDlgHead(`Leave ${l.po} as it is`,`${_vnaOf(l)}. ${say(l)}`)+_vnaInput(D,'reason','Why',{more:' maxlength="200"',focus:true})+_vnaDlgErr(D)+_vnaDlgActs(D,'Leave it');};
const _vnaKeep=(D,kind)=>_vnaTry(Object.assign({field:'reason'},vacKeep(_vnaLine(D.id),D.d.reason.trim(),vadMeta(),kind)));
const _vnaManyLines=D=>D.many.map(_vnaLine).filter(Boolean);
Object.assign(_VNA_DLG,{
  payinv(D){const i=_vnaInv(D.id);return _vnaDlgPay(D,`Mark invoice ${i.no} paid`,`${_vnaEsc((_vnaV()||{}).name)}, ${vinDates(i.range)}.`,i.vendor,null,'Mark paid',i);},
  keep(D){
    const l=_vnaLine(D.id),same=D.d.how==='same',r=vacSetPrice(l,l.rate,vadMeta(),{reason:'-'});
    return _vnaDlgHead(`${l.po} is on a paid invoice`,`${_vnaOf(l)}. Billed for ${maGroup(l.row.pieces)}, the PO has ${maGroup(l.pieces)} now.`)+`<div class="vna-togs" role="group" aria-label="What to do">${_vnaTog('how','same','Leave the bill',same)}${_vnaTog('how','new',`Bill ${maGroup(l.pieces)} pieces`,!same)}</div>${_vnaInput(D,'reason','Why',{more:' maxlength="200"',focus:true})}${_vnaDlgErr(D)}
      <div class="vna-pays"><p>${same?`The bill stays ${_vnaRs(l.amount)}.`:r.error?_vnaEsc(_vnaTxt(r.error)):`New bill ${_vnaRs(r.data.amount)}. Invoice ${l.inv} stays as it was paid.`}</p>${same||r.error?'':_vnaOver(r.over)}</div>${_vnaDlgActs(D,same?'Leave it':'Save the new bill')}`;
  },
  keepshort:D=>_vnaLeave(D,l=>`${_vnaOffer(l)}. Nothing is taken off.`),keepgone:D=>_vnaLeave(D,l=>`${_VNA_WARN[l.warn](l)} The ${_vnaRs(l.paid)} that is paid for it stays.`),
  voidmany(D){const L=_vnaManyLines(D);return _vnaDlgHead(`Void ${_vnaMany(L.length,'bill')}`,`${_vnaRs(L.reduce((n,l)=>n+l.total,0))} together. Nothing is paid on them.`)+`<p class="vna-pays vna-manyl">${L.map(l=>`${l.po} ${l.jobLabel.toLowerCase()}`).join(', ')}</p>`+_vnaInput(D,'reason','Why',{more:' maxlength="200"',focus:true})+_vnaDlgErr(D)+_vnaDlgActs(D,`Void ${_vnaMany(L.length,'bill')}`);},
  movemany(D){const L=_vnaManyLines(D);return _vnaDlgHead(`Vendor of ${_vnaMany(L.length,'PO')}`,'They go to one vendor, each with its remembered price when there is one.')+`<p class="vna-pays vna-manyl">${L.map(l=>`${l.po} ${l.jobLabel.toLowerCase()}, ${_vnaEsc(l.poVendor)}`).join('; ')}</p>`+_vnaVendorTogs(D,'')+_vnaInput(D,'reason','Why',{more:' maxlength="200"'})+_vnaDlgErr(D)+_vnaDlgActs(D,`Choose for ${_vnaMany(L.length,'PO')}`);}
});
Object.assign(_VNA_NEW,{payinv:id=>({amount:String(_vnaInv(id).amount),date:vacToday(),method:'',note:''}),keep:()=>({how:'same',reason:''}),keepshort:()=>({reason:''}),keepgone:()=>({reason:''}),voidmany:k=>({reason:k==='deleted'?'The PO was deleted':'The PO is cancelled'}),movemany:()=>({who:'',reason:''})});
/* Several bills, one after the other: each is saved by itself, so one that somebody else changed does not hold up the rest. */
async function _vnaMany1(D,make){
  let done=0,bad='',field='';
  for(const id of D.many.slice()){
    const l=_vnaLine(id);if(!l){D.many=D.many.filter(x=>x!==id);continue;}
    const w=make(l);if(w.error){bad=w.error;field=w.field||(D.d.reason.trim()?'':'reason');break;}
    try{await vadSave(w);done++;D.many=D.many.filter(x=>x!==id);delete _vna.tick[id];}catch(e){bad=`${l.po}: ${_vnaWhy(e)}`;if(!e.stale)break;}
  }
  D.did=(D.did||0)+done;return bad?{error:(D.did?`${D.did} saved. `:'')+bad,field}:{many:D.did};
}
Object.assign(_VNA_SAVE,{
  payinv:D=>vadPay(Object.assign({vendor:_vnaInv(D.id).vendor,bill:D.id,sure:!!D.ask},D.d),D.d.method==='cash'?null:D.file),
  keep:async D=>{const l=_vnaLine(D.id),w=D.d.how==='same'?vacKeep(l,D.d.reason.trim(),vadMeta(),'locked'):vacSetPrice(l,l.rate,vadMeta(),{reason:D.d.reason,once:!!l.row.once});return w.error?Object.assign({field:'reason'},w):vadSave(w);},
  keepshort:async D=>_vnaKeep(D,'short'),keepgone:async D=>_vnaKeep(D,'gone'),
  voidmany:D=>_vnaMany1(D,l=>vacVoid(l.row,D.d.reason,vadMeta(),vadData.book)),movemany:D=>_vnaMany1(D,l=>vacMove(l,D.d.who,D.d.reason,vadMeta(),vadData.book))
});
Object.assign(_VNA_SAID,{payinv:r=>[`Invoice ${r.bill} is paid. Its POs are locked.`,'Vendor invoice paid'],keep:r=>[`${r.po}: decided.`,'Vendor bill of a paid invoice decided'],keepshort:r=>[`${r.po} stays as it is.`,'Vendor bill left as it is'],keepgone:r=>[`${r.po} stays as it is.`,'Vendor bill left as it is'],voidmany:r=>[`${_vnaMany(r.many,'bill')} voided.`,'Vendor bills voided'],movemany:r=>[`${_vnaMany(r.many,'PO')} moved.`,'Vendor work moved to another vendor']});
Object.assign(_VNA_DO,{
  decide:id=>_vnaGo({view:'decide',dv:id,kind:'',did:false}),did:id=>{Object.assign(_vna,{did:!!id,n:_VNA_MORE});_vnaPaint();},dv:id=>{Object.assign(_vna,{dv:id,vendor:id||_vna.vendor,kind:'',n:_VNA_MORE,tick:{}});_vnaPaint();},dkind:id=>{Object.assign(_vna,{kind:id,n:_VNA_MORE,tick:{}});_vnaPaint();},
  nextdec:()=>{_vna.n+=_VNA_FEW;_vnaPaint();},tickall:k=>{const all=[...document.querySelectorAll(`#vna-page [data-k="g${k}"] .vna-box`)],on=all.every(x=>x.checked);all.forEach(x=>{const id=x.dataset.f.slice(5);if(on)delete _vna.tick[id];else _vna.tick[id]=true;});_vnaPaint();},
  make:()=>{_vna.off={};_vna.invErr='';_vnaGo({view:'make'});},invsave:()=>_vnaInvSave(),invoice:id=>{const i=_vnaInv(id);if(_vna.dlg)_vnaDlgShut(true);_vnaGo({view:'invoice',inv:id,vendor:i.vendor});},invupdate:id=>_vnaInvUpdate(id),print:id=>_vnaPrint(id),
  payinv:(id,el)=>_vnaDlgOpen('payinv',id,el),keep:(id,el)=>_vnaDlgOpen('keep',id,el),keepshort:(id,el)=>_vnaDlgOpen('keepshort',id,el),keepgone:(id,el)=>_vnaDlgOpen('keepgone',id,el)
});
['voidmany','movemany'].forEach(k=>{_VNA_DO[k]=(kind,el)=>{const many=_vnaTicked(_vnaDecisions('')).filter(x=>x.kind===kind).map(x=>x.line.id);if(many.length)_vnaDlgOpen(k,kind,el,null,many);};});

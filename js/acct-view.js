/* Store Accounts, view only (30 Dec 2026): totals on every list, everything that stops a month close shown together, and a new entry from the
   vendor's own page. Nothing here writes, and no rule, check or total of js/store-accounts.js changes. Off until ACCT_VIEW_USERS has names in it:
   with it off every page is what js/store-accounts.js draws by itself. */
const ACCT_VIEW_USERS=[];   // sign-in names that get it. Empty = nobody
function acctViewOn(){return typeof session!=='undefined'&&!!session&&ACCT_VIEW_USERS.includes(session.u);}

/* ── Totals ── */
// rows: [{e,fx}], fx = _acctEffect(e). Pure. `key` is one money account, or '' for all of them together (a transfer between two of our own accounts is then
// neither in nor out). Void and pending entries are counted, never added. billed / paid are the vendor's side: a bill paid when it was bought is both.
function _acctListTotals(rows,accounts,key){
  const t={count:0,voided:0,pending:0,in:0,out:0,net:0,credit:0,billed:0,paid:0,owed:0};
  for(const r of rows||[]){
    const e=r.e,fx=r.fx;t.count++;
    if(e.status==='void'){t.voided++;continue;}
    if(e.status==='pending'){t.pending++;continue;}
    const m=(key?[key]:accounts).reduce((s,k)=>s+(fx[k]||0),0),a=Math.round(e.amount||0);
    if(m>0)t.in+=m;else t.out-=m;
    t.net+=m;t.owed+=fx.payable;
    if(e.type==='purchase'){t.billed+=a;if(e.source==='credit')t.credit+=a;else t.paid+=a;}
    else if(e.type==='opening')t.billed+=a;
    else if(e.type==='payment')t.paid+=a;
  }
  return t;
}
function _acctViewMoney(n){return (n<0?'−':'')+_acctPKR(Math.abs(n));}
function _acctViewBar(first,cells,note,where){
  return `<div class="acct-sum ${where}"><div class="acct-sum-n">${first}</div><dl>${cells.map(c=>`<div><dt>${c[0]}</dt><dd>${_acctViewMoney(c[1])}</dd></div>`).join('')}</dl>${note?`<div class="acct-sum-t">${note}</div>`:''}</div>`;
}
// kind: 'money' (default) or 'vendor'. all = how many entries the list has with no filter. `html` is the list itself; the same line goes above and below it.
function _acctViewTotals(html,list,all,opts){
  opts=opts||{};
  const rows=list.map(e=>({e,fx:_acctEffect(e)}));
  const t=_acctListTotals(rows,ACCT_ACCOUNTS.map(a=>a.key),opts.key||'');
  const cells=opts.kind==='vendor'?[['Bills',t.billed],['Paid',t.paid],['Net',t.billed-t.paid]]
    :[['Money in',t.in],['Money out',t.out],['Net',t.net]].concat(t.credit&&!opts.key?[['Bought on credit',t.credit]]:[]);
  const notes=[];
  if(opts.pages>1)notes.push('The totals cover every page.');
  const left=[t.voided?t.voided+' void':'',t.pending?t.pending+' pending':''].filter(Boolean).join(' and ');
  if(left)notes.push(`Not added: ${left}.`);
  const first=`Showing <b>${t.count.toLocaleString('en-PK')}</b> of ${Math.max(all,t.count).toLocaleString('en-PK')} entr${all===1?'y':'ies'}`;
  return _acctViewBar(first,cells,notes.join(' '),'top')+html+(t.count?_acctViewBar(first,cells,'','end'):'');
}
function _acctViewUnpaid(html,ag){
  const n=ag.unpaid.length,sum=ag.unpaid.reduce((s,i)=>s+Math.round(i.open||0),0),bill=ag.unpaid.reduce((s,i)=>s+Math.round(i.amount||0),0);
  const first=`<b>${n}</b> unpaid bill${n===1?'':'s'}`,cells=[['Billed',bill],['Paid so far',bill-sum],['Unpaid total',sum]];
  return n?_acctViewBar(first,cells,'','top')+html+_acctViewBar(first,cells,'','end'):html;
}

/* ── A new entry from the vendor's own page ── */
function _acctViewVendorButtons(v,bal){
  return `${bal>0?`<button class="btn-primary" style="width:auto;margin:0;padding:9px 14px" onclick="window.acctForm('payment',{vendorId:'${v._id}'})">Pay ${_acctPKR(bal)}</button>`:''}
      <button class="btn-outline" onclick="window.acctViewVendorMenu('${v._id}')">New entry for this vendor</button>
      <button class="btn-outline" onclick="window.acctViewStatement()">Statement</button>`;
}
window.acctViewVendorMenu=function(id){
  const v=_acctVendor(id);if(!v)return;
  _acctModal('New entry: '+_acctEsc(v.name),`<div class="acct-menu">${[['purchase','Purchase','A bill from this vendor, paid now or later'],['payment','Payment','Money given to this vendor']].map(i=>`<button class="acct-menu-item" onclick="window.acctViewVendorForm('${i[0]}','${id}')"><b>${i[1]}</b><span>${i[2]}</span></button>`).join('')}</div>`,'<button class="btn-outline" onclick="window.acctModalClose()">Cancel</button>');
};
// Today's form, with the vendor filled in and not changeable. The value is still read by the form's own save.
window.acctViewVendorForm=function(type,id){
  window.acctForm(type,{vendorId:id});
  const s=document.getElementById('f-vendor');
  if(s&&s.value===id)s.disabled=true;
};
window.acctViewStatement=function(){
  window.acctVendorTab('statement');
  const el=document.getElementById('acct-v-list');if(el&&el.scrollIntoView)el.scrollIntoView({block:'start'});
};

/* ── What stops a month close ── */
// Pure. Every reason window.acctCloseMonth refuses, in its order, each with done true or false. It decides nothing: acctCloseMonth runs its own checks.
// i = {who, closed, loadErr, counted (raw text), note, entries, whText (null = nothing waiting), book (cash book), banks (_acctCloseBankCounts), bankNames}
function _acctCloseBlockers(month,i){
  const n=parseInt(i.counted),typed=String(i.counted==null?'':i.counted).trim()!=='';
  const pend=(i.entries||[]).filter(e=>e.status==='pending'&&e.month<=month);
  const bad=Object.keys(i.banks||{}).filter(k=>isNaN(i.banks[k].variance)),off=Object.keys(i.banks||{}).filter(k=>i.banks[k].variance!==0&&!isNaN(i.banks[k].variance));
  const countOk=!isNaN(n)&&n>=0,diff=(countOk&&n!==i.book)||off.length>0,name=k=>(i.bankNames||{})[k]||k;
  const out=[];
  const add=(key,done,wrong,title,text,fix)=>out.push({key,done,status:done?'done':wrong?'fix':'todo',title,text,fix:done?'':fix||''});
  if(!i.who)add('who',false,true,'Who closes the month','Afnan or Ammar closes the month: this login does not see every bill.');
  add('count',countOk,typed,'Cash counted',countOk?'Typed in below.':typed?'The count must be a number, zero or more.':'Type the cash in the drawer below.','count');
  if(i.closed)add('closed',false,true,'Month already closed','This month is closed.');
  add('pending',!pend.length,false,'Pending cash in',pend.length?`${pend.length} cash in entr${pend.length===1?'y is':'ies are'} waiting to be confirmed or voided.`:'Nothing is waiting.','pending');
  if(i.loadErr)add('load',false,true,'Store Accounts not read','Some entries could not be read. Check the connection and open this page again.');
  add('warehouse',!i.whText,false,'Warehouse payments',i.whText||'Nothing is waiting.','warehouse');
  add('bank',!bad.length,true,'Bank statement balances',bad.length?`${bad.map(name).join(', ')}: type a number, or leave it blank.`:'Blank means the statement matches the book.','bank');
  add('note',!diff||!!String(i.note||'').trim(),true,'Note for a difference',!diff?'No difference to explain so far.':String(i.note||'').trim()?'Typed in below.':'The count or a statement differs from the book, so write why.','note');
  return out;
}
const _ACCT_VIEW_ST={done:['ok','✓','Done'],todo:['warn','!','To do'],fix:['urgent','✕','Fix this']};
const _ACCT_VIEW_GO={count:'Type the count',pending:'Open pending cash in',warehouse:'Open warehouse payments',bank:'Go to the bank fields',note:'Write the note'};
let _acctViewTried='';      // the month whose close was pressed and refused: its open items are marked
function _acctViewCloseRead(month,blank){   // blank: the page is being drawn, so its fields start empty
  const val=id=>{const el=blank?null:document.getElementById(id);return el?el.value:'';};
  const last=month+'-'+_acctDaysInMonth(month),b=_acctBalances(last);
  return {who:_acctSeesOutside(),closed:_acctMonthClosed(month),loadErr:!!_acctLoadErr,counted:val('acct-close-counted'),note:val('acct-close-note'),entries:acctEntries,
    whText:!_acctWhOn()||!_acctCanEntry()?null:_acctWhBlockText(last),book:b.cash,banks:_acctCloseBankCounts(b,k=>val('acct-close-bank-'+k)),bankNames:Object.fromEntries(ACCT_BANKS.map(a=>[a.key,a.short]))};
}
function _acctViewCloseHTML(month,blank){
  const list=_acctCloseBlockers(month,_acctViewCloseRead(month,blank)),left=list.filter(x=>!x.done).length,tried=_acctViewTried===month&&left>0;
  return `${tried?`<div class="acct-cv-say" role="alert"><b>${left} thing${left===1?'':'s'} to fix first. Nothing was closed.</b></div>`:''}
    <div class="acct-cv-n">${left?`${left} of ${list.length} still to do before ${_acctMonthLabel(month)} can be closed`:`Ready to close ${_acctMonthLabel(month)}`}</div>
    <ul>${list.map(x=>{const s=_ACCT_VIEW_ST[x.status];return `<li class="${tried&&!x.done?'hit':''}"><span class="acct-chip ${s[0]}"><span aria-hidden="true">${s[1]}</span> ${s[2]}</span><div><b>${x.title}</b><span>${_acctEsc(x.text)}</span></div>${x.fix?`<button class="btn-outline" onclick="window.acctViewFix('${x.fix}')">${_ACCT_VIEW_GO[x.fix]}</button>`:''}</li>`;}).join('')}</ul>`;
}
function _acctViewCloseBox(month){return `<div id="acct-cv" class="acct-cv" data-month="${month}">${_acctViewCloseHTML(month,true)}</div>`;}
function _acctViewClosePaint(){const el=document.getElementById('acct-cv');if(el)el.innerHTML=_acctViewCloseHTML(el.dataset.month);}
window.acctViewPaint=_acctViewClosePaint;
window.acctViewFix=function(k){
  if(k==='warehouse')return window.acctWarehouse();
  let id={count:'acct-close-counted',note:'acct-close-note',pending:'acct-cv-pending'}[k];
  if(k==='bank'){const r=_acctViewCloseRead(document.getElementById('acct-cv').dataset.month).banks;id='acct-close-bank-'+Object.keys(r).find(x=>isNaN(r[x].variance));}
  const el=document.getElementById(id);if(!el)return;
  if(el.scrollIntoView)el.scrollIntoView({block:'center'});
  if(el.focus)el.focus({preventScroll:true});
};
// The button. The close itself is acctCloseMonth, unchanged and always called; this only keeps what was typed and marks what is left.
window.acctViewClose=async function(month){
  const ids=['acct-close-counted','acct-close-note'].concat(ACCT_BANKS.map(a=>'acct-close-bank-'+a.key));
  const was=ids.map(id=>(document.getElementById(id)||{}).value||'');
  await window.acctCloseMonth(month);
  if(_acctMonthClosed(month)){_acctViewTried='';return;}
  ids.forEach((id,n)=>{const el=document.getElementById(id);if(el&&!el.value&&was[n])el.value=was[n];});   // a refusal can redraw the page
  _acctViewTried=month;_acctViewClosePaint();
  const el=document.getElementById('acct-cv');if(el&&el.querySelector('.acct-cv-say')&&el.scrollIntoView)el.scrollIntoView({block:'nearest'});
};
if(typeof module!=='undefined'&&module.exports)module.exports={_acctListTotals,_acctCloseBlockers,ACCT_VIEW_USERS};

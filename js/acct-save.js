/* Store Accounts, what changes on save (30 Dec 2026): an owner clears many flagged entries at once, and a warning before the same bill is saved twice.
   Off until ACCT_SAVE_USERS has names in it. The writes themselves stay in js/store-accounts.js (_acctClearOne, _acctWrite). */
const ACCT_SAVE_USERS=[];   // sign-in names that get it. Empty = nobody
function acctSaveOn(){return typeof session!=='undefined'&&!!session&&ACCT_SAVE_USERS.includes(session.u);}

/* ── The same bill twice ── */
const ACCT_DUP_FLAG='possible duplicate',_ACCT_DUP_TYPES=['purchase','payment','runner_pay'];
// Pure. The entry already in the books that `entry` looks like: same vendor (or person, or payee), same amount, same date, not void. A bill on credit and
// the payment that settles it the same day are not the same thing twice; a bill paid when it was bought and a payment can be. null = none.
function _acctFindDuplicate(entry,entries){
  if(!entry||!_ACCT_DUP_TYPES.includes(entry.type))return null;
  const who=e=>e.vendorId?'v:'+e.vendorId:(n=>n?'n:'+n:'')(String((e.type==='purchase'?e.payee:e.person)||'').trim().toLowerCase().replace(/\s+/g,' '));
  const kind=e=>e.type==='runner_pay'?'runner':e.type==='purchase'&&e.source==='credit'?'bill':e.type==='payment'?'payment':'paid';
  const k=kind(entry),w=who(entry),a=Math.round(entry.amount||0);if(!w||!a)return null;
  const like=x=>x.type===entry.type||(k==='paid'&&kind(x)==='payment')||(k==='payment'&&kind(x)==='paid');
  return (entries||[]).find(x=>x&&x.status!=='void'&&_ACCT_DUP_TYPES.includes(x.type)&&x._id!==entry._id&&x.date===entry.date&&Math.round(x.amount||0)===a&&who(x)===w&&like(x))||null;
}
let _acctDupDone=null;
// Shown over the form, which stays as it was typed. Resolves {save, note}; it never blocks and never writes.
function _acctDupAsk(entry,hit){
  if(_acctDupDone)window.acctDupAct('back');
  return new Promise(done=>{
    _acctDupDone=r=>{_acctDupDone=null;document.getElementById('acct-dup')?.remove();if(r.open){window.acctModalClose();window.acctOpenEntry(hit._id);}done(r);};
    const m=document.createElement('div');m.id='acct-dup';m.className='acct-modal-back';
    m.innerHTML=`<div class="acct-modal" style="max-width:480px" role="alertdialog" aria-modal="true" aria-labelledby="acct-dup-t">
      <div class="acct-modal-head"><span id="acct-dup-t">This may already be in the books</span></div>
      <div class="acct-modal-body">
        <div class="acct-dup-hit"><span class="acct-chip warn"><span aria-hidden="true">!</span> Same ${entry.vendorId?'vendor':'person'}, amount and date</span>
          <b>${_acctEsc(ACCT_TYPES[hit.type].label)}, ${_acctPKR(hit.amount)}, ${_acctDateLabel(hit.date)}</b>
          <span>${_acctEsc(_acctVendorName(hit)||hit.payee||hit.person||'')}${hit.ref?', ref '+_acctEsc(hit.ref):', no ref'}. Entered by ${_acctEsc(hit.byName||hit.by||'')}.</span></div>
        <button class="btn-primary" id="acct-dup-back" onclick="window.acctDupAct('back')">Go back and check</button>
        <button class="btn-outline" onclick="window.acctDupAct('open')">Open that entry</button><div class="acct-dup-s">Opening it closes this form. Nothing is saved.</div>
        <label for="acct-dup-why">Why it is a different bill (optional)</label><input id="acct-dup-why" maxlength="200" value="${_acctEsc(entry.twinReason||'')}">
        <button class="btn-outline" onclick="window.acctDupAct('save')">It is a different bill: save anyway</button><div class="acct-dup-s">An owner will see it under Needs review.</div>
      </div></div>`;
    document.body.appendChild(m);const b=document.getElementById('acct-dup-back');if(b&&b.focus)b.focus();
  });
}
window.acctDupAct=function(act){
  if(!_acctDupDone)return;
  const el=document.getElementById('acct-dup-why');
  _acctDupDone({save:act==='save',open:act==='open',note:act==='save'&&el?String(el.value||'').trim().slice(0,200):''});
};
// From _acctWrite, for a new entry only. true = go on and save.
async function _acctDupCheck(entry){
  const hit=_acctFindDuplicate(entry,acctEntries);if(!hit)return true;
  const r=await _acctDupAsk(entry,hit);if(!r.save)return false;
  entry.reviewFlags=entry.reviewFlags.concat(ACCT_DUP_FLAG);entry.needsReview=!entry.reviewedAt;
  if(r.note)entry.dupNote=r.note;
  return true;
}

/* ── Clear many ── */
let _acctPick=new Set(),_acctPickSaid={},_acctPickEnd=null,_acctPickRun='';
function _acctPickQueue(){return acctEntries.filter(e=>e.needsReview&&!e.reviewedAt&&e.status!=='void');}
function _acctPicked(){return _acctPickQueue().filter(e=>_acctPick.has(e._id));}
function _acctPickSum(l){return l.reduce((s,e)=>s+Math.round(e.amount||0),0);}
function _acctPickBox(e){return `<td class="pick" onclick="event.stopPropagation()"><label><input type="checkbox" aria-label="Pick ${_acctEsc(_acctParticulars(e))} ${_acctPKR(e.amount)}"${_acctPick.has(e._id)?' checked':''} onchange="window.acctPick('${e._id}',this.checked)"></label></td>`;}
function _acctPickChip(e){return _acctPickSaid[e._id]?` <span class="acct-chip warn"><span aria-hidden="true">!</span> ${_acctEsc(_acctPickSaid[e._id])}</span>`:'';}
function _acctPickBarHTML(){
  const l=_acctPicked(),n=l.length,q=_acctPickQueue().length;
  if(_acctPickRun)return `<b role="status">${_acctPickRun}</b>`;
  return `<label class="all"><input type="checkbox"${n&&n===q?' checked':''} onchange="window.acctPickAll(this.checked)"> Pick all ${q}</label>
    <span>${n?`<b>${n} picked, total ${_acctPKR(_acctPickSum(l))}</b>, clearing as ${_acctEsc(_acctUser().byName||_acctUser().by)}`:'Tick the entries you have checked.'}</span>
    <button class="btn-primary" ${n?'':'disabled'} onclick="window.acctPickAsk()">${n?`Clear ${n} entr${n===1?'y':'ies'}`:'Clear entries'}</button>`;
}
function _acctPickBar(){
  const r=_acctPickEnd;
  return `${r?`<div class="acct-pick-end" role="status"><b>${r.ok} cleared, ${r.left.length} not cleared</b>${r.left.length?`<ul>${r.left.map(x=>`<li>${_acctEsc(x.what)}: ${_acctEsc(x.why)}</li>`).join('')}</ul>`:''}</div>`:''}<div class="acct-pick" id="acct-pick">${_acctPickBarHTML()}</div>`;
}
function _acctPickPaint(){const el=document.getElementById('acct-pick');if(el)el.innerHTML=_acctPickBarHTML();}
window.acctPick=function(id,on){if(_acctPickRun)return;if(on)_acctPick.add(id);else _acctPick.delete(id);_acctPickPaint();};
window.acctPickAll=function(on){if(_acctPickRun)return;_acctPick=new Set(on?_acctPickQueue().map(e=>e._id):[]);_acctRerender();};
window.acctPickAsk=function(){
  if(!_acctCanAdmin()||_acctPickRun)return;
  const l=_acctPicked(),n=l.length;if(!n)return;
  _acctModal(`Clear ${n} entr${n===1?'y':'ies'}?`,`<div class="acct-pick-list">${l.map(e=>`<div><span>${_acctDateLabel(e.date)}, ${_acctEsc(_acctVendorName(e)||e.payee||e.person||_acctParticulars(e))}<small>${_acctEsc((e.reviewFlags||[]).join(', '))}</small></span><b>${_acctPKR(e.amount)}</b></div>`).join('')}<div class="tot"><span>Total</span><b>${_acctPKR(_acctPickSum(l))}</b></div></div>
    <div class="acct-dup-s">Each one is read again first. One that changed since this page loaded is left for you to look at.</div>`,
    `<button class="btn-outline" onclick="window.acctModalClose()">Cancel</button><button class="btn-primary" style="width:auto;padding:10px 16px" onclick="window.acctPickClear(${_acctEsc(JSON.stringify(l.map(e=>e._id)))})">Clear ${n} entr${n===1?'y':'ies'}</button>`);
};
const _ACCT_CLEAR_WHY={changed:'Changed, look again',gone:'It is no longer in the books',unread:'Could not be read again',failed:'Not saved'};
// One after the other, each through _acctClearOne, so one that fails stops nothing. `ids` is exactly what the confirm window listed.
window.acctPickClear=async function(ids){
  if(!_acctCanAdmin()||_acctPickRun)return;
  window.acctModalClose();
  const end={ok:0,left:[]};_acctPickSaid={};_acctPickEnd=null;
  for(const [n,id] of ids.entries()){
    _acctPickRun=`Clearing ${n+1} of ${ids.length}. Keep this page open.`;_acctPickPaint();
    const e=_acctById(id),what=e?`${_acctDateLabel(e.date)}, ${_acctVendorName(e)||e.payee||e.person||_acctParticulars(e)}, ${_acctPKR(e.amount)}`:'An entry';
    let r;try{r=await _acctClearOne(id);}catch(x){r={r:'failed',why:String(x&&x.message||x)};}
    if(r.r==='ok'){end.ok++;_acctPick.delete(id);continue;}
    const why=_ACCT_CLEAR_WHY[r.r]+(r.why?` (${r.why})`:'');
    end.left.push({what,why});_acctPickSaid[id]=_ACCT_CLEAR_WHY[r.r];
    if(r.r==='changed'||r.r==='gone')_acctPick.delete(id);   // looked at again before it is picked again
  }
  _acctPickRun='';_acctPickEnd=end;
  showToast(`${end.ok} cleared, ${end.left.length} not cleared`,end.left.length>0);
  _acctRerender();
  return end;
};
if(typeof module!=='undefined'&&module.exports)module.exports={_acctFindDuplicate,ACCT_SAVE_USERS};

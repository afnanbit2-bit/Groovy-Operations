/* ─────────────────────────────────────────────────────────────────────────
   HRM ▸ Policy Engine, Phase C (Dec 2026) — grade bands, loan table and rules, deduction order, discount ladder, and the re-grade tool.
   Owners only change anything here (afnan, ammar, through _canEditPolicy); Mustafa sees the same screen read-only (hrm.js shows the
   "Request a change" banner above it). Every decision comes from js/payroll-policy.js (`ppol*`, pure); this file is the screens and the
   writes. Prefix `ppe` (top-level names are shared by every classic script). No native prompt()/confirm(): the in-page modal asks.

   The two hooks js/hrm.js calls (renderPolicyEnginePage), both behind `typeof`:
     ppeSectionsHTML()   the sections as one HTML string: Grades, Loans, Deductions, Discounts, Pay & attendance. It reads memory
                         (hrmPolicies, allEmployees, allLoans), writes nothing, and returns '' when js/payroll-policy.js is missing so the
                         page falls back to the older one. The Pay & attendance inputs keep the ids `pol-<key>` and Save = window.policySave(key).
     ppeAfterRender()    wiring that needs a read (does the published discount copy exist?). Never throws.

   Writes (each checks the owner gate again, refuses out loud when offline, never throws, never deletes, never writes a salary, a loan,
   an advance or a payslip):
     ppeSavePolicy(key,value,reason,opts)   one of loanTable | loanRules | deductionOrder | discountLadder. ONE transaction: re-read
                         hrm_policies/main, update the key, one policy_change_log row per changed key, and — for the discount ladder — the
                         copy hrm_discounts/current (so Phase D's recorder can read it; the rules make it an exact copy of the policy).
     ppeRegradeApply({plan,polNew,reason,trigger})   the grade moves. `plan` comes from ppeRegradePreview(); `polNew` is null (first run /
                         manual check) or {paygrades:<the new bands>} (a band save); `trigger` is 'bands' | 'first-run' | 'manual'.
                         It re-reads employees and the policy from the SERVER, refuses when the live plan's signature differs from the
                         previewed one (or the stored bands moved), and writes the moves, the policy and the log rows in ONE transaction.
                         A second apply of the same plan is refused as stale and changes nothing. Afterwards (never inside the
                         transaction) the staff directory is synced for each mover; a failed sync never rolls the grades back.
     ppePublishDiscounts()   writes only hrm_discounts/current, from the ladder the policy holds (or the decided default).

   Grades are written ONLY here (and by the employee form / increment save in hrm.js): nothing that loads, renders or runs payroll
   ever changes one, and the first run is never silent — until `regradeLastRunAt` exists a banner asks an owner to run it.
   Strings that come from data reach the page through _hrmEsc. No literal colour: every style is a ppe-* class (css/main.css).
   Everything in the tests is fake ('Employee A'). Never run against live data by its author.
   ───────────────────────────────────────────────────────────────────────── */

const PPE_GRADES=['P1','P2','P3','P4','P5'];
const PPE_KEYS=['loanTable','loanRules','deductionOrder','discountLadder'];
const PPE_TRIGGERS=['bands','first-run','manual'];
const PPE_MAX_ROWS=400;               // a regrade larger than this is refused: one transaction must stay far under the 500-write limit
const PPE_READ_MS=60000;
const PPE_PAY_KEYS=['payrollStartDate','attendanceCountsFrom','payDayMonthly','payDayFortnightlyFirst','payDayFortnightlySecond','payDayWeeklyWeekday'];
const PPE_LOAN_COLS=[
  {k:'maxMultiple',label:'Max × basic',step:'0.1',min:'0'},
  {k:'maxMonths',label:'Max months',step:'1',min:'1'},
  {k:'maxInstallmentPct',label:'Installment cap % of basic',step:'1',min:'1'},
  {k:'minServiceMonths',label:'Months of service needed',step:'1',min:'0'}
];
const PPE_ORDER_LABEL={advance:'Advance',loan:'Loan installment',purchases:'Purchases'};

let _ppeBusy=false;          // one write at a time (a double press is refused, not repeated)
let _ppeModal=null;          // what the open modal will do: {kind:'regrade',preview} | {kind:'keys',entries}
let _ppeOrderWork=null;      // an unsaved re-ordering of the deductions (null = the saved order)

// ── small helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
function _ppeEsc(s){
  if(typeof _hrmEsc==='function')return _hrmEsc(s);
  return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function _ppeNum(n){return _ppeEsc(String(Math.round(Number(n)||0)).replace(/\B(?=(\d{3})+(?!\d))/g,','));}
function _ppeMoney(n){return(n===null||n===undefined)?'—':'PKR '+_ppeNum(n);}
function _ppeClone(o){return JSON.parse(JSON.stringify(o));}
function _ppeCanEdit(){return typeof _canEditPolicy==='function'&&!!_canEditPolicy();}
function _ppeU(){return(typeof session!=='undefined'&&session&&session.u)?String(session.u):'';}
function _ppeName(){return(typeof session!=='undefined'&&session&&session.name)?String(session.name):_ppeU();}
function _ppeOffline(){return typeof navigator!=='undefined'&&!!navigator&&navigator.onLine===false;}
function _ppeToast(t,bad){if(typeof showToast==='function')showToast(t,!!bad);}
function _ppeReasonMax(){return(typeof _HRM_REASON_MAX==='number')?_HRM_REASON_MAX:300;}
function _ppeCleanReason(s){return String(s==null?'':s).replace(/\s+/g,' ').trim();}
function _ppeErrText(e){
  const m=String((e&&e.message)||e||'failed');
  return m.length>200?m.slice(0,197)+'…':m;
}
function _ppeFail(code,error){return{ok:false,code,error};}
function _ppeMap(e){
  if(e&&e.ppeCode)return _ppeFail(e.ppeCode,_ppeErrText(e));
  if(e&&(e.code==='permission-denied'||/insufficient permissions/i.test(String(e.message||''))))return _ppeFail('permission','Refused by the database rules. Only an owner may change this.');
  return _ppeFail('failed',_ppeErrText(e));
}
function _ppeThrow(code,text){const e=new Error(text);e.ppeCode=code;throw e;}
function _ppeTimed(p,ms,what){
  let t;
  const timer=new Promise((_,rej)=>{t=setTimeout(()=>rej(Object.assign(new Error(what+' took too long — nothing was changed.'),{ppeCode:'unread'})),ms);});
  return Promise.race([Promise.resolve(p),timer]).finally(()=>clearTimeout(t));
}
// the live policy as the page holds it, normalised (a missing key is the decided default)
function _ppeHave(){return typeof ppolPolicy==='function'&&typeof ppolValidate==='function';}
function _ppeMem(){return(typeof hrmPolicies!=='undefined'&&hrmPolicies&&typeof hrmPolicies==='object')?hrmPolicies:null;}
function _ppeEmps(){return(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:null;}
function _ppeLoans(){return(typeof allLoans!=='undefined'&&Array.isArray(allLoans))?allLoans:[];}
// the stored paygrades read the way the policy reads them (invalid or absent = the decided defaults), with every min re-derived
function _ppeEffPaygrades(doc){
  const r=ppolValidate('paygrades',doc&&doc.paygrades);
  return r.ok?r.value:_ppeClone(PPOL_DEFAULTS.paygrades);
}
// a canonical text of paygrades: equality only
function _ppePgKey(pg){
  return PPE_GRADES.map(g=>{const r=(pg&&pg[g])||{};return g+':'+[r.label,r.salaryMin,r.salaryMax,r.incrementPercent,r.active].join(',');}).join('|');
}
function _ppeBase(doc){
  return{paygradesKey:_ppePgKey(_ppeEffPaygrades(doc)),bandsHash:ppolBandsHash(ppolPolicy(doc).bands)};
}
function _ppeSlips(){return(typeof allPayslips!=='undefined'&&Array.isArray(allPayslips))?allPayslips:[];}   // the page's payslips: a simple-piece person's grade is judged on their paid ones
function _ppeEmpFp(e){
  e=e||{};
  return JSON.stringify([e.basicSalary===undefined?null:e.basicSalary,e.payType===undefined?null:e.payType,
    e.referenceIncome===undefined?null:e.referenceIncome,e.status===undefined?null:e.status,e.paygrade===undefined?null:e.paygrade]);
}
// `polNew` -> the new paygrades object, or null. Accepts {paygrades:{...}} or a bare {P1..P5}.
function _ppeNewPaygrades(polNew){
  if(polNew===null||polNew===undefined)return null;
  if(typeof polNew!=='object')return undefined;
  const pg=(polNew.paygrades&&typeof polNew.paygrades==='object')?polNew.paygrades:(polNew.P1?polNew:null);
  if(!pg)return undefined;
  const r=ppolValidate('paygrades',pg);
  return r.ok?r.value:undefined;
}
function _ppeActiveCount(){
  const a=_ppeEmps();
  return a?a.filter(e=>e&&e.status!=='inactive').length:0;
}
function _ppeGradeLabel(g){return g?_ppeEsc(g):'<span class="ppe-dim">none</span>';}

// ── the five sections ───────────────────────────────────────────────────────────────────────────────────────────────────
function _ppeFirstRunHTML(can,doc){
  const at=doc&&Number(doc.regradeLastRunAt);
  if(at>0){
    const who=typeof doc.regradeLastRunBy==='string'?doc.regradeLastRunBy:'';
    const when=typeof _hrmTimeAgo==='function'?_hrmTimeAgo(at):'';
    return`<div class="ppe-last" id="ppe-lastrun">Grades were last checked against the bands ${_ppeEsc(when)}${who?' by '+_ppeEsc(who):''}.</div>`;
  }
  return`<div class="ppe-banner" id="ppe-firstrun" role="alert">
    <div><strong>Grades have not been checked against the salary bands yet.</strong>
      <div class="ppe-sub">Every active person's grade should be the band of their basic. Nothing changes until you look at the list and confirm it.</div></div>
    ${can?`<button class="btn-primary ppe-btn" onclick="window.ppeRegradeFirstRun()">Re-grade everyone</button>`:`<div class="ppe-sub">An owner needs to run the first re-grade.</div>`}
  </div>`;
}
function _ppeGradesHTML(can,doc,pol){
  const pg=_ppeEffPaygrades(doc),dis=can?'':' disabled';
  const bad=pol.bandsInvalid?`<div class="ppe-warn" role="alert">The stored grade bands are not valid (they must rise from P1 to P4), so the decided bands are being used. Save new bands to fix this.</div>`:'';
  const rows=PPE_GRADES.map(g=>{
    const r=pg[g];
    const up=g==='P5'?`<span class="ppe-open">and above</span>`
      :`<input type="number" class="ppe-in" id="ppe-band-${g}" value="${_ppeEsc(r.salaryMax)}" min="1" step="1" inputmode="numeric"${dis} oninput="window.ppeBandsInput()" aria-label="${g} up to">`;
    return`<tr>
      <td><span class="paygrade-badge ${g.toLowerCase()}">${g}</span></td>
      <td class="ppe-r"><span id="ppe-from-${g}">${_ppeNum(r.salaryMin)}</span></td>
      <td class="ppe-r">${up}</td>
      <td class="ppe-c"><input type="number" class="ppe-in ppe-in-s" id="ppe-inc-${g}" value="${_ppeEsc(r.incrementPercent)}" min="0" step="any"${dis} aria-label="${g} annual percent">%</td>
      <td class="ppe-c"><select class="ppe-in" id="ppe-act-${g}"${dis} aria-label="${g} active"><option value="true"${r.active?' selected':''}>ON</option><option value="false"${r.active?'':' selected'}>OFF</option></select></td>
    </tr>`;
  }).join('');
  return`<div class="card ppe-sec" id="ppe-sec-grades">
    <div class="ppe-head"><div class="ppe-h">Grade bands · پے گریڈ</div>
      ${can?`<div class="ppe-actions"><button class="btn-outline ppe-btn" onclick="window.ppeBandsPreview()">Preview changes</button><button class="btn-outline ppe-btn" onclick="window.ppeRegradeCheck()">Re-grade check</button></div>`:''}</div>
    <div class="ppe-sub">A person's grade is the band their basic salary falls in (piece-rate staff: their reference income). Only the "up to" figure of P1–P4 is edited; each "from" follows it. P5 has no top.</div>
    ${bad}${_ppeFirstRunHTML(can,doc)}
    <div class="ppe-scroll"><table class="ppe-table"><thead><tr><th>Grade</th><th class="ppe-r">From</th><th class="ppe-r">Up to</th><th class="ppe-c">Annual %</th><th class="ppe-c">Active</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="ppe-sub">Changing a band never changes a salary or an existing loan. You see who would move, and what it does to their loan limit and discount, before anything is saved.</div>
  </div>`;
}
function _ppeLoansHTML(can,pol){
  const dis=can?'':' disabled',lt=pol.loanTable,lr=pol.loanRules;
  const head=PPE_LOAN_COLS.map(c=>`<th class="ppe-r">${_ppeEsc(c.label)}</th>`).join('');
  const rows=PPE_GRADES.map(g=>`<tr><td><span class="paygrade-badge ${g.toLowerCase()}">${g}</span></td>${PPE_LOAN_COLS.map(c=>
    `<td class="ppe-r"><input type="number" class="ppe-in ppe-in-s" id="ppe-lt-${g}-${c.k}" value="${_ppeEsc(lt[g][c.k])}" min="${c.min}" step="${c.step}"${dis} aria-label="${g} ${_ppeEsc(c.label)}"></td>`).join('')}</tr>`).join('');
  return`<div class="card ppe-sec" id="ppe-sec-loans">
    <div class="ppe-head"><div class="ppe-h">Loans · قرض</div>${can?`<button class="btn-outline ppe-btn" onclick="window.ppeLoansSave()">Save loan policy</button>`:''}</div>
    <div class="ppe-sub">What a person of each grade may borrow, over how long, and how much of their basic one installment may take.</div>
    <div class="ppe-scroll"><table class="ppe-table"><thead><tr><th>Grade</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    <div class="ppe-rules">
      <label class="ppe-field"><span>One active loan at a time</span><select class="ppe-in" id="ppe-lr-one"${dis}><option value="true"${lr.oneActive?' selected':''}>ON</option><option value="false"${lr.oneActive?'':' selected'}>OFF</option></select></label>
      <label class="ppe-field"><span>Wait after a loan finishes (days)</span><input type="number" class="ppe-in ppe-in-s" id="ppe-lr-cool" value="${_ppeEsc(lr.coolOffDays)}" min="0" max="365" step="1"${dis}></label>
      <label class="ppe-field"><span>Interest (%)</span><input type="number" class="ppe-in ppe-in-s" id="ppe-lr-int" value="${_ppeEsc(lr.interestPct)}" min="0" max="100" step="0.1"${dis}></label>
    </div>
    <div class="ppe-sub">Existing loans keep their own terms. A change here applies to loans approved from now on. Interest, when set, is added once to the amount.</div>
  </div>`;
}
function _ppeFlatPurchasing(){
  const a=_ppeEmps()||[];
  return a.filter(e=>e&&e.status!=='inactive'&&Math.round(Number(e.purchasingDeduction))>0)
    .map(e=>({name:typeof e.name==='string'?e.name:'',amount:Math.round(Number(e.purchasingDeduction))}))
    .sort((x,y)=>x.name.toLowerCase()<y.name.toLowerCase()?-1:x.name.toLowerCase()>y.name.toLowerCase()?1:0);
}
function _ppeDeductionsHTML(can,pol){
  const saved=pol.deductionOrder,order=_ppeOrderWork||saved,changed=JSON.stringify(order)!==JSON.stringify(saved);
  const items=order.map((k,i)=>`<li class="ppe-order-row"><span class="ppe-order-n">${i+1}</span><span class="ppe-order-t">${_ppeEsc(PPE_ORDER_LABEL[k]||k)}</span>
    ${can?`<span class="ppe-order-b"><button class="btn-outline ppe-mini" onclick="window.ppeOrderStep('${k}',-1)"${i===0?' disabled':''} aria-label="Move ${_ppeEsc(PPE_ORDER_LABEL[k]||k)} up">▲</button><button class="btn-outline ppe-mini" onclick="window.ppeOrderStep('${k}',1)"${i===order.length-1?' disabled':''} aria-label="Move ${_ppeEsc(PPE_ORDER_LABEL[k]||k)} down">▼</button></span>`:''}</li>`).join('');
  let flat='';
  if(can){
    const list=_ppeFlatPurchasing();
    if(list.length)flat=`<div class="ppe-flat" id="ppe-flat"><div class="ppe-sub"><strong>The flat "Purchasing Ded." figure is retired.</strong> Payroll no longer deducts it; purchases will be charged from the purchases list instead. These people still have a stored figure — type it as Other on their next payslip if it should still be taken:</div>
      <ul class="ppe-flat-list">${list.map(x=>`<li>${_ppeEsc(x.name||'—')} · ${_ppeMoney(x.amount)} a month</li>`).join('')}</ul></div>`;
  }
  return`<div class="card ppe-sec" id="ppe-sec-deductions">
    <div class="ppe-head"><div class="ppe-h">Deductions · کٹوتی</div>${can?`<div class="ppe-actions"><button class="btn-outline ppe-btn" onclick="window.ppeOrderReset()"${changed?'':' disabled'}>Reset</button><button class="btn-outline ppe-btn" onclick="window.ppeOrderSave()"${changed?'':' disabled'}>Save order</button></div>`:''}</div>
    <div class="ppe-sub">When a payslip is too small for everything, the money is shared out in this order. Whatever cannot be taken carries to the next payslip, flagged.</div>
    <ol class="ppe-order" id="ppe-order">${items}</ol>
    ${changed?`<div class="ppe-sub" id="ppe-order-dirty">Not saved yet.</div>`:''}
    <div class="ppe-sub">"Other" (a deduction typed on the payslip) is always taken first, before this list.</div>${flat}
  </div>`;
}
function _ppeDiscountsHTML(can,pol){
  const dis=can?'':' disabled',ld=pol.discountLadder;
  const cells=PPE_GRADES.map(g=>`<td class="ppe-c"><span class="paygrade-badge ${g.toLowerCase()}">${g}</span><div><input type="number" class="ppe-in ppe-in-s" id="ppe-dl-${g}" value="${_ppeEsc(ld[g])}" min="0" max="100" step="1"${dis} aria-label="${g} discount percent">%</div></td>`).join('');
  return`<div class="card ppe-sec" id="ppe-sec-discounts">
    <div class="ppe-head"><div class="ppe-h">Staff discount · ڈسکاؤنٹ</div>${can?`<button class="btn-outline ppe-btn" onclick="window.ppeDiscountSave()">Save discounts</button>`:''}</div>
    <div class="ppe-sub">The percentage off the Shopify selling price for each grade. There is no limit on how many items. Saving also updates the copy the warehouse recorder reads.</div>
    <div class="ppe-scroll"><table class="ppe-table"><tbody><tr>${cells}</tr></tbody></table></div>
    ${can?`<div class="ppe-mirror"><span id="ppe-disc-mirror" class="ppe-sub">Checking the published copy…</span><button class="btn-outline ppe-btn" id="ppe-disc-publish" hidden onclick="window.ppeDiscountPublish()">Publish discount ladder</button></div>`:''}
  </div>`;
}
function _ppePayInput(d,v,can){
  const dis=can?'':' disabled',base=`id="pol-${d.key}" ${dis}`;
  if(d.type==='date')return`<input type="date" ${base} value="${_ppeEsc(String(v==null?'':v))}" class="ppe-in">`;
  return`<input type="number" ${base} value="${_ppeEsc(String(v==null?'':v))}"${d.min!=null?` min="${d.min}"`:''}${d.max!=null?` max="${d.max}"`:''} class="ppe-in ppe-in-s">`;
}
function _ppePayHTML(can){
  if(typeof POLICY_DEFS==='undefined'||!Array.isArray(POLICY_DEFS)||typeof _policyValue!=='function')return'';
  const cards=PPE_PAY_KEYS.map(k=>POLICY_DEFS.find(d=>d.key===k)).filter(Boolean).map(d=>`<div class="ppe-pay-row">
      <div class="ppe-pay-t"><div class="ppe-pay-l">${_ppeEsc(d.label)}</div><div class="ppe-sub">${_ppeEsc(d.desc)}</div></div>
      <div class="ppe-pay-i">${_ppePayInput(d,_policyValue(d.key),can)}${can?`<button class="btn-outline ppe-btn" onclick="window.policySave('${d.key}')">Save</button>`:''}</div>
    </div>`).join('');
  if(!cards)return'';
  return`<div class="card ppe-sec" id="ppe-sec-pay"><div class="ppe-head"><div class="ppe-h">Pay days &amp; attendance</div></div>${cards}</div>`;
}
// Phase E: the piece-rate card (js/piece-rates.js, loaded after this file). '' when that file is missing or throws, so the page is what it was.
function _ppePieceRatesHTML(){
  try{if(typeof ppieceRatesSectionHTML==='function'){const h=ppieceRatesSectionHTML();return typeof h==='string'?h:'';}}catch(e){try{console.error('ppieceRatesSectionHTML failed',e);}catch(_e){}}
  return'';
}
function ppeSectionsHTML(){
  if(!_ppeHave())return'';
  const can=_ppeCanEdit(),doc=_ppeMem(),pol=ppolPolicy(doc);
  const invalid=(pol.invalidKeys||[]).filter(k=>k!=='paygrades');
  const warn=invalid.length?`<div class="ppe-warn" role="alert">These stored policies are not valid, so the decided defaults are being used until they are saved again: ${_ppeEsc(invalid.join(', '))}.</div>`:'';
  return`<div class="ppe" id="ppe-root">${warn}${_ppeGradesHTML(can,doc,pol)}${_ppeLoansHTML(can,pol)}${_ppeDeductionsHTML(can,pol)}${_ppeDiscountsHTML(can,pol)}${_ppePieceRatesHTML()}${_ppePayHTML(can)}</div>`;
}

// ── after the page is on screen: the published discount copy ────────────────────────────────────────────────────────────
async function ppeAfterRender(){
  try{if(typeof ppieceRatesAfterRender==='function')ppieceRatesAfterRender();}catch(e){/* Phase E card: never blocks the discount check below */}
  try{
    if(!_ppeHave()||!_ppeCanEdit()||typeof currentPage==='undefined'||currentPage!=='hrm-policy')return;
    const say=document.getElementById('ppe-disc-mirror'),btn=document.getElementById('ppe-disc-publish');
    if(!say)return;
    let text='',show=false;
    try{
      const snap=await _ppeTimed(getDoc(doc(db,'hrm_discounts','current')),PPE_READ_MS,'Reading the published discount copy');
      if(!snap.metadata||snap.metadata.fromCache){text='The published copy could not be checked just now (no connection to the server).';}
      else if(!snap.exists()){text='The discount ladder has not been published for the warehouse recorder yet.';show=true;}
      else{
        const want=ppolPolicy(_ppeMem()).discountLadder,got=(snap.data()||{}).ladder;
        const same=got&&typeof got==='object'&&PPE_GRADES.every(g=>got[g]===want[g]);
        text=same?'The published copy matches this ladder.':'The published copy is out of date — publish it again.';show=!same;
      }
    }catch(e){text='The published copy could not be checked: '+_ppeErrText(e);}
    const say2=document.getElementById('ppe-disc-mirror'),btn2=document.getElementById('ppe-disc-publish')||btn;
    if(say2)say2.textContent=text;
    if(btn2)btn2.hidden=!show;
  }catch(e){try{console.error('ppeAfterRender failed',e);}catch(_e){}}
}

// ── the modal ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function _ppeOpenModal(inner,wide){
  const old=document.getElementById('hrm-modal-back');if(old&&old.remove)old.remove();
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{if(ev.target===back)window.ppeCancel();};
  back.innerHTML=`<div class="hrm-modal ppe-modal${wide?' ppe-modal-w':''}" onclick="event.stopPropagation()">${inner}</div>`;
  document.body.appendChild(back);
}
function _ppeRerender(){
  try{
    if(typeof currentPage!=='undefined'&&currentPage==='hrm-policy'&&typeof renderPolicyEnginePage==='function'){
      const m=document.getElementById('main-content');if(m)m.innerHTML=renderPolicyEnginePage();
    }
  }catch(e){try{console.error('ppe rerender failed',e);}catch(_e){}}
}
function _ppeReasonBox(def){
  return`<div class="field"><label for="ppe-reason">Reason *</label><textarea id="ppe-reason" class="ppe-text" rows="2" maxlength="${_ppeReasonMax()}">${_ppeEsc(def||'')}</textarea></div>`;
}
function _ppeReadReason(){
  const el=document.getElementById('ppe-reason');
  return _ppeCleanReason(el?el.value:'');
}
window.ppeCancel=function(){
  _ppeModal=null;
  if(typeof window.hrmCloseModal==='function')window.hrmCloseModal();else{const b=document.getElementById('hrm-modal-back');if(b&&b.remove)b.remove();}
};

// ── policy saves (loans, deductions, discounts) ─────────────────────────────────────────────────────────────────────────
const _PPE_FIELD_LABEL={maxMultiple:'max × basic',maxMonths:'max months',maxInstallmentPct:'installment cap %',minServiceMonths:'months of service'};
const _PPE_RULE_LABEL={oneActive:'One active loan',coolOffDays:'Wait after a loan (days)',interestPct:'Interest %'};
function _ppeDiff(key,oldV,newV){
  const out=[],f=(v,k)=>v===true?'ON':v===false?'OFF':String(v);
  if(key==='loanTable'){
    PPE_GRADES.forEach(g=>Object.keys(_PPE_FIELD_LABEL).forEach(k=>{
      if(oldV[g][k]!==newV[g][k])out.push(g+' '+_PPE_FIELD_LABEL[k]+': '+oldV[g][k]+' → '+newV[g][k]);
    }));
  }else if(key==='loanRules'){
    Object.keys(_PPE_RULE_LABEL).forEach(k=>{if(oldV[k]!==newV[k])out.push(_PPE_RULE_LABEL[k]+': '+f(oldV[k])+' → '+f(newV[k]));});
  }else if(key==='deductionOrder'){
    if(JSON.stringify(oldV)!==JSON.stringify(newV))out.push('Order: '+oldV.map(x=>PPE_ORDER_LABEL[x]||x).join(', ')+' → '+newV.map(x=>PPE_ORDER_LABEL[x]||x).join(', '));
  }else if(key==='discountLadder'){
    PPE_GRADES.forEach(g=>{if(oldV[g]!==newV[g])out.push(g+': '+oldV[g]+'% → '+newV[g]+'%');});
  }
  return out;
}
function _ppeLog(key,oldValue,newValue,reason,now,extra){
  const ref=doc(collection(db,'policy_change_log'));
  const data=Object.assign({id:ref.id,policyKey:key,oldValue,newValue,changedBy:_ppeName(),changedAt:now,reason,
    affectedEmployees:_ppeActiveCount(),notificationsSent:[]},extra||{});
  return{ref,data};
}
async function _ppeAfterWrite(keys,logs,now){
  // memory and the side effects. Nothing here can undo the commit and nothing here throws.
  try{
    const m=_ppeMem();
    if(m){keys.forEach(e=>{m[e.key]=e.value;});m.lastUpdatedBy=_ppeName();m.lastUpdatedAt=now;}
    if(typeof allPolicyChanges!=='undefined'&&Array.isArray(allPolicyChanges))logs.forEach(l=>allPolicyChanges.unshift(Object.assign({},l.data,{_id:l.ref.id})));
  }catch(e){/* memory only */}
  for(let i=0;i<keys.length;i++){
    const e=keys[i],l=logs[i];
    try{
      if(typeof _hrmNotify==='function')await _hrmNotify({type:'policy_change',title:'Policy updated',
        message:`${e.key} changed from ${JSON.stringify(e.old)} to ${JSON.stringify(e.value)}. ${l.data.reason||''}`.trim(),forRole:'all',relatedTo:l.ref.id,priority:'normal'});
    }catch(_e){/* a notice that fails never undoes a saved policy */}
    try{if(typeof logActivity==='function')await logActivity('Policy changed',`${e.key}: ${JSON.stringify(e.old)} → ${JSON.stringify(e.value)}`);}catch(_e){/* same */}
  }
}
/* The one writer for loanTable / loanRules / deductionOrder / discountLadder. entries: [{key,value,expectOld?}] — `expectOld` is the
   text of the value the person saw (JSON of the normalised old value); when the live policy no longer holds it the save is refused
   as stale. opts.force writes an entry even when the live policy already holds that value. Returns {ok,changed:[keys]} or
   {ok:false,code,error}; code is one of forbidden, invalid, reason, offline, busy, missing, nochange, stale, permission, unread, failed. */
async function _ppeSaveKeys(entries,reason,opts){
  const o=opts||{};
  if(!_ppeCanEdit())return _ppeFail('forbidden','Owners only.');
  if(!_ppeHave())return _ppeFail('failed','The policy module is not loaded.');
  if(!Array.isArray(entries)||!entries.length)return _ppeFail('invalid','Nothing to save.');
  const why=_ppeCleanReason(reason);
  if(!why)return _ppeFail('reason','A reason is required.');
  if(why.length>_ppeReasonMax())return _ppeFail('reason','The reason must be '+_ppeReasonMax()+' characters or fewer.');
  const clean=[],seen={};
  for(let i=0;i<entries.length;i++){
    const en=entries[i]||{};
    if(PPE_KEYS.indexOf(en.key)<0||seen[en.key])return _ppeFail('invalid','"'+String(en.key)+'" cannot be saved here.');
    seen[en.key]=true;
    const v=ppolValidate(en.key,en.value);
    if(!v.ok)return _ppeFail('invalid',v.error);
    clean.push({key:en.key,value:v.value,expectOld:typeof en.expectOld==='string'?en.expectOld:null});
  }
  if(_ppeOffline())return _ppeFail('offline','You are offline. Nothing was saved — try again when you are connected.');
  if(_ppeBusy)return _ppeFail('busy','A save is already in progress.');
  _ppeBusy=true;
  try{
    const now=Date.now(),polRef=doc(db,'hrm_policies','main'),written=[],logs=[];
    let mirrorLadder=null;
    await runTransaction(hdb,async tx=>{
      written.length=0;logs.length=0;mirrorLadder=null;
      const snap=await tx.get(polRef);
      if(!snap.exists())_ppeThrow('missing','The policy document was not found. Open the HR pages once so it is created, then try again.');
      const live=snap.data()||{},eff=ppolPolicy(live),patch={};
      clean.forEach(en=>{
        const old=eff[en.key];
        if(en.expectOld!==null&&JSON.stringify(old)!==en.expectOld)_ppeThrow('stale','This policy changed since you opened it. Reload the page and try again — nothing was saved.');
        if(JSON.stringify(old)===JSON.stringify(en.value)&&!o.force)return;
        patch[en.key]=en.value;written.push({key:en.key,value:en.value,old});
      });
      if(!written.length)_ppeThrow('nochange','No change.');
      patch.lastUpdatedBy=_ppeName();patch.lastUpdatedAt=now;
      tx.update(polRef,patch);
      written.forEach(w=>{
        const l=_ppeLog(w.key,w.old,w.value,why,now);
        logs.push(l);tx.set(l.ref,l.data);
        if(w.key==='discountLadder')mirrorLadder=w.value;
      });
      if(mirrorLadder)tx.set(doc(db,'hrm_discounts','current'),{ladder:mirrorLadder,updatedAt:now,updatedBy:_ppeU()});
    });
    await _ppeAfterWrite(written,logs,now);
    return{ok:true,changed:written.map(w=>w.key)};
  }catch(e){return _ppeMap(e);}
  finally{_ppeBusy=false;}
}
// the public single-key writer
function ppeSavePolicy(key,value,reason,opts){
  return _ppeSaveKeys([{key,value,expectOld:opts&&typeof opts.expectOld==='string'?opts.expectOld:null}],reason,opts);
}
// true when the stored ladder already holds exactly the cleaned figures as numbers (five keys, strict equality)
function _ppeLadderIsClean(stored,clean){
  if(!stored||typeof stored!=='object'||Array.isArray(stored))return false;
  const ks=['P1','P2','P3','P4','P5'];
  return Object.keys(stored).length===ks.length&&ks.every(k=>stored[k]===clean[k]);
}
// Publish the discount copy (hrm_discounts/current) from the ladder the policy holds; writes nothing else (but, when the stored ladder
// is not in its cleaned form, that same cleaned ladder on the policy document so the rule's equality holds — see below).
async function ppePublishDiscounts(){
  if(!_ppeCanEdit())return _ppeFail('forbidden','Owners only.');
  if(!_ppeHave())return _ppeFail('failed','The policy module is not loaded.');
  if(_ppeOffline())return _ppeFail('offline','You are offline. Nothing was saved — try again when you are connected.');
  if(_ppeBusy)return _ppeFail('busy','A save is already in progress.');
  _ppeBusy=true;
  try{
    const now=Date.now();
    await runTransaction(hdb,async tx=>{
      const snap=await tx.get(doc(db,'hrm_policies','main'));
      if(!snap.exists())_ppeThrow('missing','The policy document was not found.');
      const live=snap.data()||{};
      const ladder=ppolPolicy(live).discountLadder;
      /* The rule (dsMirrorsPolicy) compares the copy with the ladder the policy document will hold AFTER this write, exactly as it is
         stored. A stored ladder holding digit strings ('10'), a missing or out-of-range P-value reads as the cleaned figure here but
         not there, so the copy would be refused. When the stored ladder is not already the cleaned one, the SAME cleaned object is
         written to the policy document in this transaction: nothing changes in what payroll reads (ppolPolicy already gave these
         figures), only the stored form. A policy with no stored ladder is left alone (the rule reads the decided defaults). */
      if(live.discountLadder!==undefined&&!_ppeLadderIsClean(live.discountLadder,ladder))tx.update(doc(db,'hrm_policies','main'),{discountLadder:ladder});
      tx.set(doc(db,'hrm_discounts','current'),{ladder,updatedAt:now,updatedBy:_ppeU()});
    });
    try{if(typeof logActivity==='function')await logActivity('Discount ladder published','hrm_discounts/current');}catch(_e){/* the write stands */}
    return{ok:true};
  }catch(e){return _ppeMap(e);}
  finally{_ppeBusy=false;}
}

function _ppeSaySave(res,done){
  if(res.ok){_ppeToast(done||'Policy saved ✓');return true;}
  if(res.code==='nochange'){_ppeToast('No change.');return false;}
  _ppeToast('Not saved. '+(res.error||'Save failed.'),true);
  return false;
}
// open the "diff + reason" modal for one or more keys; the keys' new values are what the person typed (already validated)
function _ppeAskKeys(title,items){
  const lines=[],entries=[];
  items.forEach(it=>{
    const d=_ppeDiff(it.key,it.old,it.value);
    if(!d.length)return;
    d.forEach(x=>lines.push(x));
    entries.push({key:it.key,value:it.value,expectOld:JSON.stringify(it.old)});
  });
  if(!entries.length){_ppeToast('No change.');return false;}
  _ppeModal={kind:'keys',entries};
  _ppeOpenModal(`<h3>${_ppeEsc(title)}</h3>
    <div class="sub">This changes how payroll and loans work from now on. The change is logged and everyone is notified.</div>
    <ul class="ppe-diff">${lines.map(x=>`<li>${_ppeEsc(x)}</li>`).join('')}</ul>
    ${_ppeReasonBox('')}
    <div class="ppe-actions-end"><button class="btn-outline" onclick="window.ppeCancel()">Cancel</button>
      <button class="btn-primary ppe-btn" id="ppe-go" onclick="window.ppeKeysGo()">Save</button></div>`);
  return true;
}
window.ppeKeysGo=async function(){
  const m=_ppeModal;
  if(!m||m.kind!=='keys')return;
  const reason=_ppeReadReason();
  if(!reason)return _ppeToast('A reason is required.',true);
  const btn=document.getElementById('ppe-go');if(btn)btn.disabled=true;
  const res=await _ppeSaveKeys(m.entries,reason);
  if(res.ok){
    _ppeSaySave(res);
    if(m.entries.some(e=>e.key==='deductionOrder'))_ppeOrderWork=null;
    window.ppeCancel();_ppeRerender();
  }else{
    _ppeSaySave(res);
    if(btn)btn.disabled=false;
    if(res.code==='stale'||res.code==='forbidden'||res.code==='missing'){window.ppeCancel();_ppeRerender();}
  }
};

// loans
function _ppeReadLoanInputs(){
  const get=id=>{const el=document.getElementById(id);return el?String(el.value==null?'':el.value).trim():'';};
  const lt={};
  PPE_GRADES.forEach(g=>{lt[g]={};PPE_LOAN_COLS.forEach(c=>{lt[g][c.k]=get('ppe-lt-'+g+'-'+c.k);});});
  return{loanTable:lt,loanRules:{oneActive:get('ppe-lr-one')==='true',coolOffDays:get('ppe-lr-cool'),interestPct:get('ppe-lr-int')}};
}
window.ppeLoansSave=function(){
  if(!_ppeCanEdit())return _ppeToast('Owners only.',true);
  if(!_ppeHave())return;
  const inp=_ppeReadLoanInputs(),pol=ppolPolicy(_ppeMem());
  const a=ppolValidate('loanTable',inp.loanTable);
  if(!a.ok)return _ppeToast(a.error,true);
  const b=ppolValidate('loanRules',inp.loanRules);
  if(!b.ok)return _ppeToast(b.error,true);
  _ppeAskKeys('Save the loan policy',[{key:'loanTable',old:pol.loanTable,value:a.value},{key:'loanRules',old:pol.loanRules,value:b.value}]);
};

// deductions
window.ppeOrderStep=function(item,dir){
  if(!_ppeCanEdit()||!_ppeHave())return;
  const base=_ppeOrderWork||ppolPolicy(_ppeMem()).deductionOrder.slice();
  const i=base.indexOf(item),j=i+(dir<0?-1:1);
  if(i<0||j<0||j>=base.length)return;
  const t=base[i];base[i]=base[j];base[j]=t;
  _ppeOrderWork=base;
  _ppeRerender();
};
window.ppeOrderReset=function(){_ppeOrderWork=null;_ppeRerender();};
window.ppeOrderSave=function(){
  if(!_ppeCanEdit())return _ppeToast('Owners only.',true);
  if(!_ppeHave())return;
  const pol=ppolPolicy(_ppeMem()),work=_ppeOrderWork||pol.deductionOrder;
  const v=ppolValidate('deductionOrder',work);
  if(!v.ok)return _ppeToast(v.error,true);
  _ppeAskKeys('Save the deduction order',[{key:'deductionOrder',old:pol.deductionOrder,value:v.value}]);
};

// discounts
function _ppeReadLadderInputs(){
  const out={};
  PPE_GRADES.forEach(g=>{const el=document.getElementById('ppe-dl-'+g);out[g]=el?String(el.value==null?'':el.value).trim():'';});
  return out;
}
window.ppeDiscountSave=function(){
  if(!_ppeCanEdit())return _ppeToast('Owners only.',true);
  if(!_ppeHave())return;
  const v=ppolValidate('discountLadder',_ppeReadLadderInputs());
  if(!v.ok)return _ppeToast(v.error,true);
  _ppeAskKeys('Save the staff discounts',[{key:'discountLadder',old:ppolPolicy(_ppeMem()).discountLadder,value:v.value}]);
};
window.ppeDiscountPublish=async function(){
  const res=await ppePublishDiscounts();
  if(res.ok){_ppeToast('Discount ladder published ✓');await ppeAfterRender();}
  else _ppeToast('Not published. '+res.error,true);
};

// ── the re-grade tool ───────────────────────────────────────────────────────────────────────────────────────────────────
/* A preview from MEMORY (writes and reads nothing): {ok,plan,polNew,trigger,bandsChanged,oldPaygrades,newPaygrades}. `polNew` null = judge
   against the stored bands (first run / manual check); {paygrades} = the bands as proposed. The plan carries `ppeBase` (the stored
   bands it was built against) so an apply can tell when they moved. */
function ppeRegradePreview(polNew,trigger){
  if(!_ppeCanEdit())return _ppeFail('forbidden','Owners only.');
  if(!_ppeHave()||typeof ppolRegradePlan!=='function')return _ppeFail('failed','The policy module is not loaded.');
  const emps=_ppeEmps(),doc0=_ppeMem();
  if(!emps||!doc0||(typeof hrmDataLoaded!=='undefined'&&!hrmDataLoaded))return _ppeFail('unread','The HR data has not loaded yet. Reload the page and try again.');
  if(PPE_TRIGGERS.indexOf(trigger)<0)return _ppeFail('invalid','Unknown re-grade type.');
  const nu=_ppeNewPaygrades(polNew);
  if(nu===undefined)return _ppeFail('invalid','The new grade bands are not valid.');
  if((trigger==='bands')!==(nu!==null))return _ppeFail('invalid','A band save needs the new bands; a re-grade check must not carry any.');
  const merged=nu?Object.assign({},doc0,{paygrades:nu}):doc0;
  const plan=ppolRegradePlan(emps,ppolPolicy(merged),{loans:_ppeLoans(),polOld:ppolPolicy(doc0),slips:_ppeSlips()});
  plan.ppeBase=_ppeBase(doc0);
  const oldPg=_ppeEffPaygrades(doc0);
  return{ok:true,plan,polNew:nu?{paygrades:nu}:null,trigger,oldPaygrades:oldPg,newPaygrades:nu,
    bandsChanged:!!nu&&_ppePgKey(nu)!==_ppePgKey(oldPg)};
}

function _ppeServerRows(snap){return snap.docs.map(d=>Object.assign({_id:d.id},d.data()));}

async function ppeRegradeApply(args){
  try{
    const a=(args&&typeof args==='object')?args:{};
    if(!_ppeCanEdit())return _ppeFail('forbidden','Owners only.');
    if(!_ppeHave()||typeof ppolRegradePlan!=='function')return _ppeFail('failed','The policy module is not loaded.');
    const plan=a.plan,trigger=a.trigger;
    if(PPE_TRIGGERS.indexOf(trigger)<0)return _ppeFail('invalid','Unknown re-grade type.');
    if(!plan||typeof plan!=='object'||!Array.isArray(plan.rows)||typeof plan.signature!=='string')return _ppeFail('invalid','There is no preview to apply. Preview again.');
    const why=_ppeCleanReason(a.reason);
    if(!why)return _ppeFail('reason','A reason is required.');
    if(why.length>_ppeReasonMax())return _ppeFail('reason','The reason must be '+_ppeReasonMax()+' characters or fewer.');
    const nu=_ppeNewPaygrades(a.polNew);
    if(nu===undefined)return _ppeFail('invalid','The new grade bands are not valid.');
    if((trigger==='bands')!==(nu!==null))return _ppeFail('invalid','A band save needs the new bands; a re-grade check must not carry any.');
    if(!plan.ppeBase||typeof plan.ppeBase!=='object')return _ppeFail('stale','This preview is out of date. Preview again — nothing was saved.');
    if(plan.rows.length>PPE_MAX_ROWS)return _ppeFail('too-many','Too many people to move at once ('+plan.rows.length+'). Nothing was changed.');
    if(_ppeOffline())return _ppeFail('offline','You are offline. Nothing was saved — try again when you are connected.');
    if(_ppeBusy)return _ppeFail('busy','A save is already in progress.');
    _ppeBusy=true;
    try{return await _ppeRegradeRun(plan,nu,why,trigger);}
    finally{_ppeBusy=false;}
  }catch(e){return _ppeMap(e);}
}

async function _ppeRegradeRun(plan,nu,why,trigger){
  const STALE='Something changed since the preview — preview again. Nothing was saved.';
  // 1. the live data, from the SERVER (an answer from this device's offline copy is not an answer)
  const [esnap,psnap]=await Promise.all([
    _ppeTimed(getDocs(collection(db,'employees')),PPE_READ_MS,'Reading the employees'),
    _ppeTimed(getDoc(doc(db,'hrm_policies','main')),PPE_READ_MS,'Reading the policy')
  ]);
  if(!esnap||!esnap.metadata||esnap.metadata.fromCache||!psnap||!psnap.metadata||psnap.metadata.fromCache)
    return _ppeFail('unread','The people or the policy could not be read from the server (no connection, or only this device\'s copy answered). Nothing was changed.');
  if(!psnap.exists())return _ppeFail('missing','The policy document was not found.');
  const liveDoc=psnap.data()||{},emps=_ppeServerRows(esnap);
  // 2. the bands it was previewed against must still be the stored ones
  const base=_ppeBase(liveDoc);
  if(base.paygradesKey!==plan.ppeBase.paygradesKey||base.bandsHash!==plan.ppeBase.bandsHash)return _ppeFail('stale',STALE);
  const oldPg=_ppeEffPaygrades(liveDoc);
  if(trigger==='bands'&&_ppePgKey(nu)===_ppePgKey(oldPg))return _ppeFail('nochange','No change.');
  // 3. re-plan on the live people: the signature must be the one that was previewed
  const merged=nu?Object.assign({},liveDoc,{paygrades:nu}):liveDoc;
  const re=ppolRegradePlan(emps,ppolPolicy(merged),{loans:[],polOld:ppolPolicy(liveDoc),slips:_ppeSlips()});
  if(re.signature!==plan.signature)return _ppeFail('stale',STALE);
  if(re.rows.length>PPE_MAX_ROWS)return _ppeFail('too-many','Too many people to move at once ('+re.rows.length+'). Nothing was changed.');
  const byId={};emps.forEach(e=>{byId[e._id]=e;});
  const now=Date.now(),polRef=doc(db,'hrm_policies','main'),logs=[],patches=[];
  const changes=re.rows.map(r=>({employeeId:r.employeeId,employeeName:r.name,from:r.from,to:r.to,basis:r.basis}));
  // 4. ONE transaction: re-check every person and the policy, then every write
  await runTransaction(hdb,async tx=>{
    logs.length=0;patches.length=0;
    const ps=await tx.get(polRef);
    const es=await Promise.all(re.rows.map(r=>tx.get(doc(db,'employees',r.employeeId))));
    if(!ps.exists())_ppeThrow('missing','The policy document was not found.');
    const b2=_ppeBase(ps.data()||{});
    if(b2.paygradesKey!==plan.ppeBase.paygradesKey||b2.bandsHash!==plan.ppeBase.bandsHash)_ppeThrow('stale',STALE);
    re.rows.forEach((r,i)=>{
      if(!es[i].exists()||_ppeEmpFp(es[i].data())!==_ppeEmpFp(byId[r.employeeId]))_ppeThrow('stale',STALE);
    });
    re.rows.forEach(r=>{
      const patch={paygrade:r.to,paygradeBasis:r.basis,paygradeFrom:r.from,paygradeSetAt:now,paygradeSetBy:_ppeU(),updatedAt:now};
      patches.push({id:r.employeeId,patch});
      tx.update(doc(db,'employees',r.employeeId),patch);
    });
    const pp={regradeLastRunAt:now,regradeLastRunBy:_ppeU(),lastUpdatedBy:_ppeName(),lastUpdatedAt:now};
    if(nu){
      pp.paygrades=nu;
      const l=_ppeLog('paygrades',oldPg,nu,why,now,{affectedEmployees:re.rows.length});
      logs.push(l);tx.set(l.ref,l.data);
    }
    tx.update(polRef,pp);
    const l2=_ppeLog('regrade',null,{count:re.rows.length,bandsHash:ppolBandsHash(ppolPolicy(merged).bands)},why,now,
      {changes,affectedEmployees:re.rows.length,trigger});
    logs.push(l2);tx.set(l2.ref,l2.data);
  });
  // 5. committed. Memory, the staff directory, the bell and the activity log follow; none of them can undo the grades.
  try{
    const m=_ppeMem();
    if(m){if(nu)m.paygrades=nu;m.regradeLastRunAt=now;m.regradeLastRunBy=_ppeU();m.lastUpdatedBy=_ppeName();m.lastUpdatedAt=now;}
    const mem=_ppeEmps();
    if(mem)patches.forEach(p=>{const e=mem.find(x=>x&&x._id===p.id);if(e)Object.assign(e,p.patch);});
    if(typeof allPolicyChanges!=='undefined'&&Array.isArray(allPolicyChanges))logs.slice().reverse().forEach(l=>allPolicyChanges.unshift(Object.assign({},l.data,{_id:l.ref.id})));
  }catch(e){/* memory only */}
  let syncFailed=0,synced=0;
  if(typeof sdSync==='function'){
    for(let i=0;i<patches.length;i++){
      try{
        const rec=Object.assign({},byId[patches[i].id],patches[i].patch);
        const r=await sdSync(patches[i].id,rec);
        if(r&&r.ok)synced++;else syncFailed++;
      }catch(e){syncFailed++;}
    }
  }
  try{
    if(nu&&typeof _hrmNotify==='function')await _hrmNotify({type:'policy_change',title:'Policy updated',
      message:`paygrades changed from ${JSON.stringify(oldPg)} to ${JSON.stringify(nu)}. ${why}`.trim(),forRole:'all',relatedTo:logs[0].ref.id,priority:'normal'});
  }catch(_e){/* the grades stand */}
  try{if(typeof logActivity==='function')await logActivity('Grades re-checked',`${re.rows.length} moved (${trigger})`);}catch(_e){/* same */}
  return{ok:true,moved:re.rows.length,bandsChanged:!!nu,synced,syncFailed,trigger};
}

// ── the re-grade screens ────────────────────────────────────────────────────────────────────────────────────────────────
function _ppeEffectsText(ef){
  if(!ef)return'';
  const bits=[];
  if(ef.loanLimitBefore!==null||ef.loanLimitAfter!==null)bits.push('Loan limit '+_ppeMoney(ef.loanLimitBefore)+' → '+_ppeMoney(ef.loanLimitAfter));
  if(ef.capBefore!==null||ef.capAfter!==null)bits.push('Installment cap '+_ppeMoney(ef.capBefore)+' → '+_ppeMoney(ef.capAfter));
  if(ef.discountBefore!==null||ef.discountAfter!==null)bits.push('Discount '+(ef.discountBefore===null?'—':ef.discountBefore+'%')+' → '+(ef.discountAfter===null?'—':ef.discountAfter+'%'));
  return bits.join(' · ');
}
function _ppeRegradeModalHTML(pv){
  const plan=pv.plan,n=plan.rows.length,t=pv.trigger;
  const title=t==='bands'?'Save the new grade bands':t==='first-run'?'Re-grade everyone':'Re-grade check';
  let bandsBlock='';
  if(t==='bands'){
    const f=pg=>PPE_GRADES.map((g,i)=>g+(i===4?' above '+_ppeNum(pg.P4.salaryMax):' up to '+_ppeNum(pg[g].salaryMax))).join(' · ');
    bandsBlock=`<div class="ppe-bands"><div><span class="ppe-dim">Now</span> ${f(pv.oldPaygrades)}</div><div><span class="ppe-dim">New</span> ${f(pv.newPaygrades)}</div></div>`;
  }
  const rows=plan.rows.map(r=>{
    const ef=r.effects||{},warn=[];
    if(ef.activeLoanOverCap)warn.push('Has an active loan whose installment is above the new cap (the loan is not changed).');
    if(ef.pendingLoan)warn.push('Has a loan waiting for approval — check it again.');
    return`<li class="ppe-mover"><div class="ppe-mover-h"><strong>${_ppeEsc(r.name||'—')}</strong> <span class="ppe-move">${_ppeGradeLabel(r.from)} → ${_ppeGradeLabel(r.to)}</span> <span class="ppe-dim">on ${_ppeEsc(r.basis==='reference'?'reference income':r.basis==='average'?'average piece pay':'salary')} ${_ppeMoney(r.amount)}</span></div>
      <div class="ppe-sub">${_ppeEsc(_ppeEffectsText(ef))}</div>${warn.map(w=>`<div class="ppe-warn-s">${_ppeEsc(w)}</div>`).join('')}</li>`;
  }).join('');
  const skipped=plan.skipped||[],stored=skipped.filter(s=>s.why==='stored-basis').length,inact=skipped.filter(s=>s.why==='inactive').length;
  const def=t==='first-run'?'First check of grades against the salary bands':t==='manual'?'Manual grade check':'';
  return`<h3>${_ppeEsc(title)}</h3>
    <div class="sub">${n?`${n} ${n===1?'person changes':'people change'} grade`:'Nobody changes grade'} · ${_ppeNum(plan.unchanged)} already correct${stored?` · ${stored} keep their stored grade (no salary to judge by)`:''}${inact?` · ${inact} inactive left alone`:''}</div>
    ${bandsBlock}
    ${n?`<ul class="ppe-movers">${rows}</ul>`:''}
    <div class="ppe-sub">Salaries and existing loans are not changed. The staff directory is updated afterwards.</div>
    ${_ppeReasonBox(def)}
    <div class="ppe-actions-end"><button class="btn-outline" onclick="window.ppeCancel()">Cancel</button>
      <button class="btn-primary ppe-btn" id="ppe-go" onclick="window.ppeRegradeGo()">${t==='bands'?'Save bands'+(n?' and re-grade '+n:''):n?'Re-grade '+n:'Record the check'}</button></div>`;
}
function _ppeOpenRegrade(pv){
  _ppeModal={kind:'regrade',preview:pv};
  _ppeOpenModal(_ppeRegradeModalHTML(pv),true);
}
window.ppeRegradeFirstRun=function(){
  const pv=ppeRegradePreview(null,'first-run');
  if(!pv.ok)return _ppeToast(pv.error,true);
  _ppeOpenRegrade(pv);
};
window.ppeRegradeCheck=function(){
  const m=_ppeMem(),first=!(m&&Number(m.regradeLastRunAt)>0);
  const pv=ppeRegradePreview(null,first?'first-run':'manual');
  if(!pv.ok)return _ppeToast(pv.error,true);
  _ppeOpenRegrade(pv);
};
window.ppeBandsInput=function(){
  try{
    let prev=0;
    for(let i=0;i<4;i++){
      const g=PPE_GRADES[i],el=document.getElementById('ppe-band-'+g);
      const from=document.getElementById('ppe-from-'+PPE_GRADES[i+1]);
      const v=el?Number(String(el.value).trim()):NaN;
      if(from)from.textContent=isFinite(v)&&Math.floor(v)===v&&v>=1?String(v+1).replace(/\B(?=(\d{3})+(?!\d))/g,','):'—';
      prev=v;
    }
  }catch(e){/* cosmetic */}
};
function _ppeReadBandInputs(){
  const get=id=>{const el=document.getElementById(id);return el?String(el.value==null?'':el.value).trim():'';};
  const maxes={};
  ['P1','P2','P3','P4'].forEach(g=>{maxes[g]=get('ppe-band-'+g);});
  const extra={};
  for(let i=0;i<PPE_GRADES.length;i++){
    const g=PPE_GRADES[i],p=get('ppe-inc-'+g),n=Number(p);
    if(p===''||!isFinite(n)||n<0)return{ok:false,error:g+' annual % must be a number, 0 or more.'};
    extra[g]={incrementPercent:n,active:get('ppe-act-'+g)==='true'};
  }
  return{ok:true,maxes,extra};
}
window.ppeBandsPreview=function(){
  if(!_ppeCanEdit())return _ppeToast('Owners only.',true);
  if(!_ppeHave())return;
  const doc0=_ppeMem();
  if(!doc0)return _ppeToast('The HR data has not loaded yet. Reload the page and try again.',true);
  const inp=_ppeReadBandInputs();
  if(!inp.ok)return _ppeToast(inp.error,true);
  const oldPg=_ppeEffPaygrades(doc0);
  const r=ppolBandsFromMaxes(inp.maxes,oldPg);
  if(!r.ok)return _ppeToast(r.error,true);
  const merged=_ppeClone(r.paygrades);
  PPE_GRADES.forEach(g=>{merged[g].incrementPercent=inp.extra[g].incrementPercent;merged[g].active=inp.extra[g].active;});
  const v=ppolValidate('paygrades',merged);
  if(!v.ok)return _ppeToast(v.error,true);
  if(_ppePgKey(v.value)===_ppePgKey(oldPg))return _ppeToast('No change.');
  const pv=ppeRegradePreview({paygrades:v.value},'bands');
  if(!pv.ok)return _ppeToast(pv.error,true);
  _ppeOpenRegrade(pv);
};
window.ppeRegradeGo=async function(){
  const m=_ppeModal;
  if(!m||m.kind!=='regrade')return;
  const reason=_ppeReadReason();
  if(!reason)return _ppeToast('A reason is required.',true);
  const btn=document.getElementById('ppe-go');if(btn)btn.disabled=true;
  const pv=m.preview;
  const res=await ppeRegradeApply({plan:pv.plan,polNew:pv.polNew,reason,trigger:pv.trigger});
  if(res.ok){
    const parts=[(pv.trigger==='bands'?'Grade bands saved. ':'Grades checked. ')+(res.moved===1?'1 person moved.':res.moved+' people moved.')];
    if(res.syncFailed)parts.push(res.syncFailed+' staff directory '+(res.syncFailed===1?'entry was':'entries were')+' not updated — rebuild it from Employees ▸ Rebuild staff directory.');
    _ppeToast(parts.join(' '),!!res.syncFailed);
    window.ppeCancel();_ppeRerender();
    return;
  }
  if(res.code==='nochange'){_ppeToast('No change.');window.ppeCancel();_ppeRerender();return;}
  _ppeToast('Not saved. '+res.error,true);
  if(res.code==='stale'||res.code==='forbidden'||res.code==='missing'){window.ppeCancel();_ppeRerender();}
  else if(btn)btn.disabled=false;
};

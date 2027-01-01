/* Groovy Operations — loans-policy.js (Phase C, C4)
   The policy loan flow on the Loans page: choose a person and an amount, see the limit, the months, the CALCULATED installment,
   the eligibility reasons and the take-home after it; an owner approves. Plus the legacy loans: the policy-suggested installment
   is shown and an owner sets the installment. Plain classic script, NO import/export. Every top-level name is prefixed pln / _pln /
   PLN (all classic scripts share one global scope). Loaded after js/hrm.js and js/payroll-policy.js; every call into them happens
   at CALL time and is typeof-guarded where a missing helper must fail closed.

   Hooks (wired by hrm.js, C5): plnOpenNew() = window.loanNew, plnCardExtraHTML(loan) = the extra lines of a loan card.

   WRITERS. Each resolves {ok:true,...} or {ok:false,code,message}; NONE ever throws and NONE deletes anything (a test scans this
   file for deleteDoc / tx.delete). A write that is refused (the rules), offline, or stale writes nothing: a request, an approval, a
   rejection and a legacy installment are each ONE runTransaction (needs a connection: offline is refused up front, never queued).
   Codes: forbidden, offline, busy, invalid, missing, inactive, unread, not-allowed (a hard policy limit), legacy-loan (an ACTIVE or
   PAUSED legacy loan with money left runs beside it: the app has one installment figure per person; approve/create-approved only, no override reaches it,
   a request may still be made), eligibility (reasons and no
   written override), note-needed, moved (the figures changed since they were shown or requested), stale, not-pending, not-legacy,
   refused (the database said no), failed.
     plnRequest({employeeId,amount,months,reason,note})   Mustafa or an owner: a PENDING loan carrying the calculated fields
     plnApprove(loanId,{override:{reason}})                owners only: pending -> active in ONE transaction, employee balances moved
     plnCreateApproved({employeeId,amount,months,reason,override,expect})   owners only: request + approve in ONE transaction
     plnReject(loanId,reason)                              owners only: pending -> rejected (a reason is required)
     plnSetLegacyInstallment(loanId,amount)                owners only: a LEGACY loan's installment (never a calc field)
   HARD limits (policy numbers: amount over the limit, months over the maximum, installment over the cap, no basic to base it on)
   can NOT be overridden by anyone. Eligibility REASONS (service, an existing loan, the wait after a loan, unknown dates) block unless
   an OWNER gives a written reason, which is stored on the loan (`override`). Mustafa may REQUEST (a note is required when the person
   is not eligible) but never approve.

   THE BALANCE MATH of an approval is the old loanSubmit's, once: the employee's loanBalance += the loan's total, and
   loanMonthlyDeduction = the calculated installment. Nothing else moves; legacy loans are never touched except by
   plnSetLegacyInstallment, which writes ONLY monthlyDeduction + installmentSet* (+ the employee's installment while the loan is active).
   Not proven here: a real Firestore, a real screen. The tests drive this over an in-memory Firestore. */

// ── small helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────
const PLN_REASON_MAX=300;                  // the longest written reason / note (hrm.js has the same limit)
const _PLN_BUSY=new Set();                 // keys of writes in flight: a second press while one runs writes nothing
let _plnUiBusy=false;                      // a dialog's save is running

function _plnEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function _plnFmt(n){
  if(typeof _hrmFmtPKR==='function')return _hrmFmtPKR(n);
  return'PKR '+(Number(n)||0).toLocaleString('en-PK');
}
function _plnClean(s){return String(s==null?'':s).replace(/\s+/g,' ').trim();}
function _plnId(id){return String(id==null?'':id).replace(/[^A-Za-z0-9_-]/g,'');}   // a document id as it goes into an onclick
function _plnFail(code,message,extra){return Object.assign({ok:false,code,message},extra||{});}
function _plnErr(code,message){const e=new Error(message);e.plnCode=code;return e;}
function _plnOffline(){return typeof navigator!=='undefined'&&!!navigator&&navigator.onLine===false;}
function _plnToday(){
  if(typeof _payTodayPkt==='function')return _payTodayPkt();
  return new Date(Date.now()+5*3600000).toISOString().slice(0,10);
}
// 'YYYY-MM' n months after ym
function _plnMonthAdd(ym,n){
  const y=Number(ym.slice(0,4)),m=Number(ym.slice(5,7)),t=y*12+(m-1)+n,ny=Math.floor(t/12),nm=t-ny*12+1;
  return ny+'-'+(nm<10?'0':'')+nm;
}
function _plnDate(ms){
  const d=new Date(ms);
  if(!ms||isNaN(d))return'—';
  return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
}
function _plnSession(){return(typeof session!=='undefined'&&session)?session:null;}
function _plnCanRequest(){return typeof _canManageLoans==='function'&&!!_canManageLoans();}   // owners + Mustafa
function _plnIsOwner(){return typeof _canApproveHRMOps==='function'&&!!_canApproveHRMOps();}  // afnan, ammar
// the policy as payroll reads it: the document given, else (none given, or none found) the page's own copy, else the decided defaults
function _plnPol(raw){return ppolPolicy(raw===undefined||raw===null?(typeof hrmPolicies!=='undefined'?hrmPolicies:null):raw);}
// a simple-piece person judged on the average of their paid slips (`slips` given, else the page's own list); anyone else comes back as is
function _plnWithSlips(emp,slips){
  if(typeof ppolWithSimplePiece!=='function')return emp;
  return ppolWithSimplePiece(emp,slips!==undefined?slips:(typeof allPayslips!=='undefined'&&Array.isArray(allPayslips)?allPayslips:[]));
}
// how the basis is named on the screen: the monthly basic, the reference income (old piece pay) or the average of paid slips (simple piece pay)
function _plnBasisName(kind,form){
  if(kind==='reference')return form==='long'?'reference monthly income':'reference income';
  if(kind==='average')return form==='long'?'average monthly pay':'average pay';
  return form==='long'?'monthly basic':'basic';
}
function _plnLoans(){return(typeof allLoans!=='undefined'&&Array.isArray(allLoans))?allLoans:[];}
function _plnEmps(){return(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:[];}
function _plnAmountIn(v){          // an amount as typed: a whole number or something ppolLoanPlan will refuse (never rounded here)
  if(typeof v==='number')return v;
  return String(v==null?'':v).trim();
}
function _plnMonthsIn(v){
  if(v===null||v===undefined)return null;
  if(typeof v==='number')return v;
  const t=String(v).trim();
  return t===''?null:t;
}
// the three words of a pay cycle for a sentence
function _plnCycleWord(c){return c==='fortnightly'?'15-day':c==='weekly'?'weekly':'monthly';}
function _plnWho(l,k){return _plnEsc(l[k+'Name']||l[k]||'—');}

// ── reading the live data ──────────────────────────────────────────────────────────────────────────────────────────────
/* The employee, this person's loans and the policy as the SERVER has them now. An offline cached answer is refused: a loan must
   not be judged on data that may be missing a loan. strictPolicy: an unreadable policy refuses (approval); otherwise the page's
   copy of the policy stands in (a request is judged again at approval). */
async function _plnReadLive(empId,strictPolicy){
  let eSnap,lSnap,pSnap=null;
  try{
    eSnap=await getDoc(doc(db,'employees',empId));
    lSnap=await getDocs(query(collection(db,'loans'),where('employeeId','==',empId)));
  }catch(e){return _plnFail('unread',`Could not read this person's record and loans (${(e&&e.message)||'read failed'}) — nothing was saved.`);}
  if((eSnap&&eSnap.metadata&&eSnap.metadata.fromCache)||(lSnap&&lSnap.metadata&&lSnap.metadata.fromCache))
    return _plnFail('unread',"Could not read this person's record and loans (offline?) — nothing was saved. Try again once you're connected.");
  if(!eSnap||!eSnap.exists())return _plnFail('missing','This employee no longer exists. Reload the page.');
  try{pSnap=await getDoc(doc(db,'hrm_policies','main'));}
  catch(e){if(strictPolicy)return _plnFail('unread',`Could not read the loan policy (${(e&&e.message)||'read failed'}) — nothing was saved.`);}
  if(pSnap&&pSnap.metadata&&pSnap.metadata.fromCache&&strictPolicy)
    return _plnFail('unread',"Could not read the loan policy (offline?) — nothing was saved. Try again once you're connected.");
  const policy=(pSnap&&pSnap.exists&&pSnap.exists()&&!(pSnap.metadata&&pSnap.metadata.fromCache))?pSnap.data():null;
  const emp=Object.assign({},eSnap.data(),{_id:empId});
  let slips=[];   // only a simple-piece person's grade depends on their slips; unreadable or offline -> none -> no policy loan (never a guess)
  if(emp.payType==='piecesimple'){
    try{
      const sSnap=await getDocs(query(collection(db,'payslips'),where('employeeId','==',empId)));
      if(!(sSnap&&sSnap.metadata&&sSnap.metadata.fromCache))slips=sSnap.docs.map(d=>Object.assign({},d.data(),{_id:d.id}));
    }catch(e){slips=[];}
  }
  return{ok:true,emp,slips,loans:lSnap.docs.map(d=>Object.assign({},d.data(),{_id:d.id})),policy};
}

/* The plan for one request on the data given (pure but for hrm.js's provisional-join-date look-up). `loans` are this person's
   records WITHOUT the loan being judged (a pending loan must not count as the "existing loan" that blocks itself). */
function _plnCompute(a){
  const pol=_plnPol(a.policy);
  const prov=typeof _isProvisionalJoinDate==='function'?!!_isProvisionalJoinDate(a.emp):false;
  const others=(a.loans||[]).filter(l=>l&&l._id!==a.selfId);
  return{pol,plan:ppolLoanPlan(_plnWithSlips(a.emp,a.slips),_plnAmountIn(a.principal),_plnMonthsIn(a.months),pol,{today:a.today,loans:others,joinDateProvisional:prov})};
}
function _plnFigures(plan){return{installment:plan.installment,total:plan.total,months:plan.months,grade:plan.grade};}
// what moved between the figures somebody saw (expect) and the plan now; '' when nothing did
function _plnMoved(expect,plan){
  if(!expect||typeof expect!=='object')return'';
  const diffs=[];
  const money=(k,label)=>{if(expect[k]!==undefined&&expect[k]!==null&&expect[k]!==plan[k])diffs.push(`${label} ${_plnFmt(expect[k])} → ${plan[k]===null?'—':_plnFmt(plan[k])}`);};
  money('installment','installment');money('total','total to repay');
  if(expect.months!==undefined&&expect.months!==null&&expect.months!==plan.months)diffs.push(`months ${expect.months} → ${plan.months===null?'—':plan.months}`);
  if(expect.grade&&expect.grade!==plan.grade)diffs.push(`grade ${expect.grade} → ${plan.grade||'—'}`);
  return diffs.join('; ');
}
/* An ACTIVE or PAUSED legacy loan of this person's (one made before the calculated flow) that still owes money. The app keeps ONE installment figure per person
   (employees.loanMonthlyDeduction); approving a calculated loan writes the calculated installment there, which would replace the
   legacy loan's own figure and leave it charged the wrong amount for as long as it lasts (and lose it while the new loan is paused).
   A PAUSED legacy loan counts too: resuming it writes ITS figure back over the new loan's. One with nothing left to pay (a loan the
   old mark-paid emptied without closing) does not count, whatever its status says. So a calculated loan is not APPROVED beside one, whatever an owner writes (a REQUEST may still be made: it waits). `loans` is
   this person's records without the loan being judged. */
function _plnActiveLegacy(loans,selfId){
  return(Array.isArray(loans)?loans:[]).filter(l=>l&&typeof l==='object'&&l._id!==selfId&&(l.status==='active'||l.status==='paused')&&_plnLeft(l)>0&&ppolIsLegacy(l));
}
function _plnLegacyText(list){
  const n=list.length;
  const left=list.map(l=>_plnFmt(_plnLeft(l))).join(' + ');
  const paused=list.filter(l=>l.status==='paused').length;
  const what=paused===n?(n===1?'an older loan, paused':n+' older loans, all paused'):(paused?n+' older loans (some paused)':(n===1?'an older loan running':n+' older loans running'));
  return`This person still has ${what} (${left} left). The app keeps only one monthly installment figure per person, so a new loan cannot be approved beside ${n===1?'it':'them'} — it would replace the older loan's installment (and resuming a paused loan would replace the new one's). Wait until ${n===1?'that loan is':'those loans are'} finished or removed, then approve this one.`;
}
/* The decision on the data given: refuses (hard problems, an active legacy loan, figures that moved, eligibility reasons with no written override) or
   approves. override = {reason}; it is kept only when a reason actually needs it. */
function _plnJudge(a){
  const c=_plnCompute(a),plan=c.plan;
  if(plan.problems.length)return _plnFail('not-allowed',plan.problems.map(p=>p.text).join(' '),{plan});
  const leg=_plnActiveLegacy(a.loans,a.selfId);
  if(leg.length)return _plnFail('legacy-loan',_plnLegacyText(leg),{plan});          // a hard stop: no override reaches it
  const mv=_plnMoved(a.expect,plan);
  if(mv)return _plnFail('moved',`The figures changed since ${a.direct?'the screen was shown':'this loan was requested'}: ${mv}. ${a.direct?'Reload the page and look at the figures again.':'Reject this request and ask for a new one.'}`,{plan});
  let override=null;
  if(plan.reasons.length){
    const text=_plnClean(a.override&&a.override.reason);
    if(!text)return _plnFail('eligibility','Not eligible: '+plan.reasons.map(r=>r.text).join(' ')+' An owner can approve it anyway with a written reason.',{plan});
    if(text.length>PLN_REASON_MAX)return _plnFail('invalid',`The reason must be ${PLN_REASON_MAX} characters or fewer.`,{plan});
    const s=_plnSession();
    override={by:s?s.u:'',byName:s?s.name:'',at:Date.now(),reason:text};
  }
  return{ok:true,plan,pol:c.pol,override};
}
function _plnTx(e,verb){      // a thrown error into a result: ours keep their code, the database's refusal is named
  if(e&&e.plnCode)return _plnFail(e.plnCode,e.message);
  const m=(e&&e.message)||String(e);
  if(/permission|insufficient|PERMISSION_DENIED/i.test(m))return _plnFail('refused',`The database refused this (the rules) — nothing was ${verb}.`);
  return _plnFail('failed',`${m} — nothing was ${verb}.`);
}
function _plnSnapshotOf(pol,grade){
  const row=pol.loanTable[grade]||{};
  return{maxMultiple:row.maxMultiple,maxMonths:row.maxMonths,maxInstallmentPct:row.maxInstallmentPct,minServiceMonths:row.minServiceMonths,
    coolOffDays:pol.loanRules.coolOffDays,interestPct:pol.loanRules.interestPct,oneActive:pol.loanRules.oneActive};
}
function _plnEligibility(plan){return{ok:plan.reasons.length===0,reasons:plan.reasons.map(r=>({code:r.code,text:r.text}))};}
// the calculated fields every Phase C loan carries from the moment it is requested (so pcoreLoanIsLegacy is false for it)
function _plnCalcFields(plan){
  return{calcInstallment:plan.installment,calcMonths:plan.months,gradeAtApproval:plan.grade,principal:plan.principal,interestAmount:plan.interestAmount,
    totalAmount:plan.total,monthlyDeduction:plan.installment,totalMonths:plan.months,basisAmount:plan.basisAmount,basisKind:plan.basisKind};
}
function _plnMemSet(l){        // the page's list: replace by id, else put first
  if(typeof allLoans==='undefined'||!Array.isArray(allLoans))return;
  const i=allLoans.findIndex(x=>x&&x._id===l._id);
  if(i>=0)allLoans[i]=l;else allLoans.unshift(l);
}
function _plnMemEmp(id,patch){
  if(typeof allEmployees==='undefined'||!Array.isArray(allEmployees))return;
  const e=allEmployees.find(x=>x&&x._id===id);
  if(e)Object.assign(e,patch);
}
// best effort, AFTER the commit: a failed notice or log row never changes the result of a write that landed
async function _plnAfter(fn){try{await fn();}catch(e){try{console.warn('loans-policy: follow-up failed',e&&e.message);}catch(_e){}}}
async function _plnLog(action,detail){if(typeof logActivity==='function')await logActivity(action,detail);}
async function _plnNotify(p){if(typeof _hrmNotify==='function')await _hrmNotify(p);}

// ── REQUEST ────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function plnRequest(input){
  input=input||{};
  if(!_plnCanRequest())return _plnFail('forbidden','Owners and Mustafa only.');
  if(_plnOffline())return _plnFail('offline','You are offline. This needs a connection — nothing was saved.');
  const empId=String(input.employeeId||'');
  if(!empId)return _plnFail('invalid','Choose an employee.');
  const reason=_plnClean(input.reason),note=_plnClean(input.note);
  if(reason.length>PLN_REASON_MAX)return _plnFail('invalid',`The reason must be ${PLN_REASON_MAX} characters or fewer.`);
  if(note.length>PLN_REASON_MAX)return _plnFail('invalid',`The note must be ${PLN_REASON_MAX} characters or fewer.`);
  const key='request:'+empId;
  if(_PLN_BUSY.has(key))return _plnFail('busy','This request is already being sent — wait a moment.');
  _PLN_BUSY.add(key);
  try{
    const live=await _plnReadLive(empId,false);
    if(!live.ok)return live;
    if(live.emp.status==='inactive')return _plnFail('inactive','This person is not an active employee.');
    const today=_plnToday();
    const c=_plnCompute({emp:live.emp,slips:live.slips,loans:live.loans,policy:live.policy,principal:input.amount,months:input.months,today,selfId:''});
    const plan=c.plan;
    if(plan.problems.length)return _plnFail('not-allowed',plan.problems.map(p=>p.text).join(' '),{plan});
    if(plan.reasons.length&&!note)return _plnFail('note-needed','This person is not eligible: '+plan.reasons.map(r=>r.text).join(' ')+' Write a note for the owner who decides.',{plan});
    const s=_plnSession();
    const ref=doc(collection(db,'loans'));
    const now=Date.now();
    const data=Object.assign({
      id:ref.id,employeeId:empId,employeeName:live.emp.name||'',
      startMonth:'',endMonth:'',reason,approvedBy:'',approvedAt:null,status:'pending',paidVia:'',paidOn:'',
      remainingBalance:plan.total,paymentHistory:[],notes:'',
      eligibility:_plnEligibility(plan),override:null,
      requestedBy:s?s.u:'',requestedByName:s?s.name:'',requestedAt:now,createdVia:'policy'
    },_plnCalcFields(plan));
    if(note)data.requestNote=note;
    try{
      await runTransaction(hdb,async tx=>{
        const eSnap=await tx.get(doc(db,'employees',empId));
        if(!eSnap.exists())throw _plnErr('missing','This employee no longer exists. Reload the page.');
        const cur=Object.assign({},eSnap.data(),{_id:empId});
        if(cur.status==='inactive')throw _plnErr('inactive','This person is not an active employee.');
        const c2=_plnCompute({emp:cur,slips:live.slips,loans:live.loans,policy:live.policy,principal:input.amount,months:input.months,today,selfId:''});
        if(c2.plan.problems.length)throw _plnErr('not-allowed',c2.plan.problems.map(p=>p.text).join(' '));
        const mv=_plnMoved(_plnFigures(plan),c2.plan);
        if(mv)throw _plnErr('moved',`The figures changed while the request was being sent: ${mv}. Reload the page and look at the figures again.`);
        tx.set(ref,data);
      });
    }catch(e){return _plnTx(e,'saved');}
    const loan=Object.assign({},data,{_id:ref.id});
    _plnMemSet(loan);
    await _plnAfter(()=>_plnNotify({type:'loan_request',title:'Loan approval needed',
      message:`${_plnEsc(s?s.name:'Someone')} asked for a loan of ${_plnFmt(plan.total)} for ${_plnEsc(live.emp.name||'')} (${_plnEsc(plan.grade)}): ${_plnFmt(plan.installment)}/month for ${plan.months} months.`,
      forRole:'owner',relatedTo:ref.id,priority:'high',actionRequired:true,actionUrl:'hrm-loans'}));
    await _plnAfter(()=>_plnLog('Loan requested',`${live.emp.name||''} · ${_plnFmt(plan.total)} over ${plan.months} months · ${_plnFmt(plan.installment)}/month${plan.reasons.length?' · not eligible: '+plan.reasons.map(r=>r.code).join(', '):''}`));
    return{ok:true,loan,plan};
  }finally{_PLN_BUSY.delete(key);}
}

// ── APPROVE (pending -> active) and the owner's direct path (create + approve in one transaction) ─────────────────────────
async function _plnApprovalRun(o){
  const direct=!!o.direct,loanId=o.loanId||'',empId=o.empId;
  const live=await _plnReadLive(empId,true);
  if(!live.ok)return live;
  if(live.emp.status==='inactive')return _plnFail('inactive','This person is not an active employee.');
  const input=o.input||{},loan=o.loan||null;
  const principal=direct?input.amount:loan.principal;
  const months=direct?input.months:loan.calcMonths;
  const expect=direct?(input.expect||null):{installment:loan.calcInstallment,total:loan.totalAmount,months:loan.calcMonths,grade:loan.gradeAtApproval};
  const today=_plnToday();
  const judge=(emp,loans,policy)=>_plnJudge({emp,slips:live.slips,loans,policy,principal,months,today,selfId:loanId,expect,direct,override:o.override});
  const pre=judge(live.emp,live.loans,live.policy);
  if(!pre.ok)return pre;
  const loanRef=direct?doc(collection(db,'loans')):doc(db,'loans',loanId);
  const empRef=doc(db,'employees',empId),polRef=doc(db,'hrm_policies','main');
  const otherIds=live.loans.map(l=>l._id).filter(id=>id!==loanId);
  const s=_plnSession();
  let res;
  try{
    res=await runTransaction(hdb,async tx=>{
      // ── every read first ──
      let cur=null;
      if(!direct){
        const lSnap=await tx.get(loanRef);
        if(!lSnap.exists())throw _plnErr('missing','This loan no longer exists. Reload the page.');
        cur=lSnap.data();
        if(cur.status!=='pending')throw _plnErr('not-pending',`This loan is ${cur.status||'no longer pending'}, not pending — reload the page.`);
        if(cur.employeeId!==empId)throw _plnErr('stale','This loan belongs to another employee now. Reload the page.');
        if(cur.principal!==loan.principal||cur.calcMonths!==loan.calcMonths||cur.totalAmount!==loan.totalAmount)throw _plnErr('stale','This loan changed while it was being approved. Reload the page.');
      }
      const eSnap=await tx.get(empRef);
      if(!eSnap.exists())throw _plnErr('missing','This employee no longer exists. Reload the page.');
      const pSnap=await tx.get(polRef);
      const others=[];
      for(const id of otherIds){const x=await tx.get(doc(db,'loans',id));if(x.exists())others.push(Object.assign({},x.data(),{_id:id}));}
      // ── decide, on what the transaction read ──
      const emp2=Object.assign({},eSnap.data(),{_id:empId});
      if(emp2.status==='inactive')throw _plnErr('inactive','This person is not an active employee.');
      const policy=pSnap.exists()?pSnap.data():live.policy;
      const d=judge(emp2,others,policy);
      if(!d.ok)throw _plnErr(d.code,d.message);
      const plan=d.plan,now=Date.now();
      const startMonth=today.slice(0,7),endMonth=_plnMonthAdd(startMonth,plan.months-1);
      const approval=Object.assign({
        status:'active',approvedBy:s?s.name:'',approvedByU:s?s.u:'',approvedAt:now,startMonth,endMonth,
        policySnapshot:_plnSnapshotOf(d.pol,plan.grade),eligibility:_plnEligibility(plan),override:d.override
      },_plnCalcFields(plan));
      const empPatch={loanBalance:Math.round(Number(emp2.loanBalance)||0)+plan.total,loanMonthlyDeduction:plan.installment,updatedAt:now};
      let loanDoc;
      if(direct){
        loanDoc=Object.assign({
          id:loanRef.id,employeeId:empId,employeeName:emp2.name||'',reason:_plnClean(input.reason),paidVia:'',paidOn:'',
          remainingBalance:plan.total,paymentHistory:[],notes:'',
          requestedBy:s?s.u:'',requestedByName:s?s.name:'',requestedAt:now,createdVia:'policy'
        },approval);
        tx.set(loanRef,loanDoc);
      }else{
        tx.update(loanRef,approval);
        loanDoc=Object.assign({},cur,approval);
      }
      tx.update(empRef,empPatch);
      return{plan,loanDoc,empPatch,emp:emp2,override:d.override};
    });
  }catch(e){return _plnTx(e,'approved');}
  const saved=Object.assign({},res.loanDoc,{_id:loanRef.id});
  _plnMemSet(saved);
  _plnMemEmp(empId,res.empPatch);
  const plan=res.plan,name=res.emp.name||'';
  await _plnAfter(()=>_plnNotify({type:'loan_added',title:'New loan added',
    message:`A loan of ${_plnFmt(plan.total)} has been recorded. ${_plnFmt(plan.installment)}/month for ${plan.months} months starting ${saved.startMonth}.`,
    forUser:res.emp.username||'',relatedTo:loanRef.id,priority:'normal'}));
  if(!direct&&saved.requestedBy&&saved.requestedBy!==(s?s.u:''))
    await _plnAfter(()=>_plnNotify({type:'loan_decision',title:'Loan approved',message:`The loan of ${_plnFmt(plan.total)} for ${_plnEsc(name)} was approved by ${_plnEsc(s?s.name:'')}.`,forUser:saved.requestedBy,relatedTo:loanRef.id,priority:'normal'}));
  await _plnAfter(()=>_plnLog('Loan approved',`${name} · ${_plnFmt(plan.total)} over ${plan.months} months · ${_plnFmt(plan.installment)}/month (${plan.grade})${res.override?' · override: '+res.override.reason:''}`));
  return{ok:true,loan:saved,plan,override:res.override};
}

async function plnApprove(loanId,opts){
  opts=opts||{};
  if(!_plnIsOwner())return _plnFail('forbidden','Only the owners (Afnan and Ammar) approve a loan.');
  if(_plnOffline())return _plnFail('offline','You are offline. This needs a connection — nothing was saved.');
  const id=String(loanId||'');
  if(!id)return _plnFail('invalid','Choose a loan.');
  const key='approve:'+id;
  if(_PLN_BUSY.has(key))return _plnFail('busy','This loan is already being approved — wait a moment.');
  _PLN_BUSY.add(key);
  try{
    let snap;
    try{snap=await getDoc(doc(db,'loans',id));}
    catch(e){return _plnFail('unread',`Could not read this loan (${(e&&e.message)||'read failed'}) — nothing was saved.`);}
    if(snap&&snap.metadata&&snap.metadata.fromCache)return _plnFail('unread',"Could not read this loan (offline?) — nothing was saved. Try again once you're connected.");
    if(!snap||!snap.exists())return _plnFail('missing','This loan no longer exists. Reload the page.');
    const loan=Object.assign({},snap.data(),{_id:id});
    if(loan.status!=='pending')return _plnFail('not-pending',`This loan is ${loan.status||'no longer pending'}, not pending — reload the page.`);
    if(ppolIsLegacy(loan)||typeof loan.principal!=='number'||typeof loan.calcMonths!=='number')return _plnFail('invalid','This request has no calculated figures, so it cannot be approved. Reject it and make a new one.');
    return await _plnApprovalRun({direct:false,loanId:id,empId:loan.employeeId,loan,override:opts.override||null});
  }finally{_PLN_BUSY.delete(key);}
}

async function plnCreateApproved(input){
  input=input||{};
  if(!_plnIsOwner())return _plnFail('forbidden','Only the owners (Afnan and Ammar) approve a loan.');
  if(_plnOffline())return _plnFail('offline','You are offline. This needs a connection — nothing was saved.');
  const empId=String(input.employeeId||'');
  if(!empId)return _plnFail('invalid','Choose an employee.');
  if(_plnClean(input.reason).length>PLN_REASON_MAX)return _plnFail('invalid',`The reason must be ${PLN_REASON_MAX} characters or fewer.`);
  const key='new:'+empId;
  if(_PLN_BUSY.has(key))return _plnFail('busy','This loan is already being created — wait a moment.');
  _PLN_BUSY.add(key);
  try{return await _plnApprovalRun({direct:true,empId,input,override:input.override||null});}
  finally{_PLN_BUSY.delete(key);}
}

// ── REJECT ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function plnReject(loanId,reason){
  if(!_plnIsOwner())return _plnFail('forbidden','Only the owners (Afnan and Ammar) reject a loan.');
  if(_plnOffline())return _plnFail('offline','You are offline. This needs a connection — nothing was saved.');
  const id=String(loanId||''),why=_plnClean(reason);
  if(!id)return _plnFail('invalid','Choose a loan.');
  if(!why)return _plnFail('invalid','A reason is required to reject a loan.');
  if(why.length>PLN_REASON_MAX)return _plnFail('invalid',`The reason must be ${PLN_REASON_MAX} characters or fewer.`);
  const key='reject:'+id;
  if(_PLN_BUSY.has(key))return _plnFail('busy','This loan is already being rejected — wait a moment.');
  _PLN_BUSY.add(key);
  try{
    const s=_plnSession(),ref=doc(db,'loans',id);
    let res;
    try{
      res=await runTransaction(hdb,async tx=>{
        const snap=await tx.get(ref);
        if(!snap.exists())throw _plnErr('missing','This loan no longer exists. Reload the page.');
        const cur=snap.data();
        if(cur.status!=='pending')throw _plnErr('not-pending',`This loan is ${cur.status||'no longer pending'}, not pending — reload the page.`);
        const patch={status:'rejected',rejectedBy:s?s.u:'',rejectedByName:s?s.name:'',rejectedAt:Date.now(),rejectReason:why};
        tx.update(ref,patch);
        return Object.assign({},cur,patch);
      });
    }catch(e){return _plnTx(e,'rejected');}
    const loan=Object.assign({},res,{_id:id});
    _plnMemSet(loan);
    if(loan.requestedBy&&loan.requestedBy!==(s?s.u:''))
      await _plnAfter(()=>_plnNotify({type:'loan_decision',title:'Loan request rejected',message:`The loan request for ${_plnEsc(loan.employeeName||'')} was rejected by ${_plnEsc(s?s.name:'')}: ${_plnEsc(why)}`,forUser:loan.requestedBy,relatedTo:id,priority:'normal'}));
    await _plnAfter(()=>_plnLog('Loan rejected',`${loan.employeeName||''} · ${_plnFmt(loan.totalAmount)} · ${why}`));
    return{ok:true,loan};
  }finally{_PLN_BUSY.delete(key);}
}

// ── A LEGACY LOAN'S INSTALLMENT ────────────────────────────────────────────────────────────────────────────────────────
// How much a legacy loan still owes: remainingBalance, else (an older record without it) the total.
function _plnLeft(l){
  const r=l&&l.remainingBalance;
  const n=Math.round(Number(r===undefined||r===null?(l&&l.totalAmount):r));
  return isFinite(n)&&n>0?n:0;
}
async function plnSetLegacyInstallment(loanId,amount){
  if(!_plnIsOwner())return _plnFail('forbidden','Only the owners (Afnan and Ammar) set a loan installment.');
  if(_plnOffline())return _plnFail('offline','You are offline. This needs a connection — nothing was saved.');
  const id=String(loanId||'');
  if(!id)return _plnFail('invalid','Choose a loan.');
  const amt=typeof amount==='number'?amount:(/^\s*\d+\s*$/.test(String(amount==null?'':amount))?Number(amount):NaN);
  if(!isFinite(amt)||Math.floor(amt)!==amt||amt<1)return _plnFail('invalid','The installment must be a whole number of rupees, 1 or more.');
  const key='legacy:'+id;
  if(_PLN_BUSY.has(key))return _plnFail('busy','This installment is already being saved — wait a moment.');
  _PLN_BUSY.add(key);
  try{
    const lRef=doc(db,'loans',id);
    let pre;
    try{pre=await getDoc(lRef);}
    catch(e){return _plnFail('unread',`Could not read this loan (${(e&&e.message)||'read failed'}) — nothing was saved.`);}
    if(pre&&pre.metadata&&pre.metadata.fromCache)return _plnFail('unread',"Could not read this loan (offline?) — nothing was saved. Try again once you're connected.");
    if(!pre||!pre.exists())return _plnFail('missing','This loan no longer exists. Reload the page.');
    const empId=pre.data().employeeId;
    const eRef=doc(db,'employees',empId),pRef=doc(db,'hrm_policies','main');
    let pPre=null;
    try{pPre=await getDoc(pRef);}catch(e){pPre=null;}
    const s=_plnSession();
    let res;
    try{
      res=await runTransaction(hdb,async tx=>{
        const lSnap=await tx.get(lRef);
        if(!lSnap.exists())throw _plnErr('missing','This loan no longer exists. Reload the page.');
        const cur=Object.assign({},lSnap.data(),{_id:id});
        const eSnap=await tx.get(eRef);
        const pSnap=await tx.get(pRef);
        if(!ppolIsLegacy(cur))throw _plnErr('not-legacy','This loan was calculated by the policy: its installment is the calculated one and is not set by hand.');
        if(cur.status!=='active'&&cur.status!=='paused')throw _plnErr('invalid',`Only an active or paused loan has an installment to set (this one is ${cur.status||'unknown'}).`);
        const left=_plnLeft(cur);
        if(amt>left)throw _plnErr('invalid',`The installment cannot be more than what is still owed (${_plnFmt(left)}).`);
        const emp=eSnap.exists()?Object.assign({},eSnap.data(),{_id:empId}):null;
        const policy=pSnap.exists()?pSnap.data():(pPre&&pPre.exists&&pPre.exists()?pPre.data():null);
        const sug=emp?ppolLoanSuggestLegacy(cur,emp,_plnPol(policy)):{installment:null};
        const now=Date.now();
        const patch={monthlyDeduction:amt,installmentSetBy:s?s.u:'',installmentSetByName:s?s.name:'',installmentSetAt:now};
        if(typeof sug.installment==='number'&&sug.installment>=1)patch.installmentSuggested=sug.installment;
        tx.update(lRef,patch);
        // the employee's own installment is what payroll reads: only an ACTIVE loan puts it there (a paused one keeps 0 until resumed)
        const empPatch=(cur.status==='active'&&eSnap.exists())?{loanMonthlyDeduction:amt,updatedAt:now}:null;
        if(empPatch)tx.update(eRef,empPatch);
        return{loan:Object.assign({},cur,patch),empPatch,emp};
      });
    }catch(e){return _plnTx(e,'saved');}
    _plnMemSet(res.loan);
    if(res.empPatch)_plnMemEmp(empId,res.empPatch);
    await _plnAfter(()=>_plnLog('Loan installment set',`${res.loan.employeeName||''} · ${_plnFmt(amt)}/month${res.loan.installmentSuggested?' (policy suggested '+_plnFmt(res.loan.installmentSuggested)+')':''}`));
    return{ok:true,loan:res.loan};
  }finally{_PLN_BUSY.delete(key);}
}

// ── THE LOAN CARD'S EXTRA LINES (hrm.js: _hrmPlnExtra) ─────────────────────────────────────────────────────────────────
// Every stored string goes through _plnEsc; ids go through _plnId. '' for a loan that needs no extra line.
function plnCardExtraHTML(l){
  if(!l||typeof l!=='object'||l.status==='removed')return'';
  const owner=_plnIsOwner(),id=_plnId(l._id||l.id);
  const legacy=ppolIsLegacy(l);
  if(l.status==='pending'){
    const el=(l.eligibility&&Array.isArray(l.eligibility.reasons))?l.eligibility.reasons:[];
    return`<div class="pln-extra pln-pending">
      <span class="pln-tag pln-tag-pending">Pending approval</span>
      <div class="pln-line">Requested by ${_plnWho(l,'requestedBy')} on ${_plnEsc(_plnDate(l.requestedAt))} · ${_plnFmt(l.totalAmount)} · ${_plnFmt(l.calcInstallment)}/month × ${_plnEsc(l.calcMonths)} months (${_plnEsc(l.gradeAtApproval||'—')})</div>
      ${l.reason?`<div class="pln-line">Reason: ${_plnEsc(l.reason)}</div>`:''}
      ${el.length?`<div class="pln-line pln-warnline">Not eligible when requested:</div><ul class="pln-reasons">${el.map(r=>`<li>${_plnEsc(r&&r.text)}</li>`).join('')}</ul>`:''}
      ${l.requestNote?`<div class="pln-line">Note: ${_plnEsc(l.requestNote)}</div>`:''}
      ${owner&&id?`<div class="pln-actions"><button class="btn-primary pln-btn" onclick="window.plnUiApprove('${id}')">Approve</button><button class="btn-outline pln-btn" onclick="window.plnUiReject('${id}')">Reject</button></div>`
        :`<div class="pln-line pln-muted">Waiting for an owner to approve.</div>`}
    </div>`;
  }
  if(l.status==='rejected'){
    return`<div class="pln-extra">
      <span class="pln-tag pln-tag-rejected">Rejected</span>
      <div class="pln-line">By ${_plnWho(l,'rejectedBy')}${l.rejectedAt?' on '+_plnEsc(_plnDate(l.rejectedAt)):''} · ${_plnEsc(l.rejectReason||'—')}</div>
      ${l.requestedBy?`<div class="pln-line pln-muted">Requested by ${_plnWho(l,'requestedBy')}</div>`:''}
    </div>`;
  }
  if(!legacy){
    const ov=l.override&&typeof l.override==='object'?l.override:null;
    return`<div class="pln-extra">
      <span class="pln-tag pln-tag-calc">Calculated</span>
      <div class="pln-line">${_plnFmt(l.calcInstallment)}/month × ${_plnEsc(l.calcMonths)} months (grade ${_plnEsc(l.gradeAtApproval||'—')} at approval)${Number(l.interestAmount)>0?` · interest ${_plnFmt(l.interestAmount)}`:''}</div>
      ${ov?`<div class="pln-line pln-warnline">Approved with an override by ${_plnWho(ov,'by')}: ${_plnEsc(ov.reason||'—')}</div>`:''}
    </div>`;
  }
  // a LEGACY loan: its terms are its own; the screen shows what the policy would suggest and an owner sets the installment
  let h=`<div class="pln-extra"><span class="pln-tag pln-tag-legacy">Legacy loan</span> <span class="pln-muted">keeps its own terms</span>`;
  if(l.status==='active'||l.status==='paused'){
    const emp=_plnWithSlips(_plnEmps().find(e=>e&&e._id===l.employeeId)),pol=_plnPol();
    const sug=emp?ppolLoanSuggestLegacy(l,emp,pol):{installment:null,why:'no-basis'};
    if(typeof sug.installment==='number'&&sug.installment>=1){
      const lim=ppolLoanLimits(emp,pol);
      h+=`<div class="pln-line">Policy-suggested installment: ${_plnFmt(sug.installment)}/month (grade ${_plnEsc(lim.grade||'—')}, ${_plnEsc(sug.months)} months)${sug.overCap?' — even over the longest term this goes past the grade\'s installment cap':''}</div>`;
    }else{
      h+=`<div class="pln-line pln-muted">No suggestion: ${sug.why==='no-basis'?'this person has no basic salary to base one on.':sug.why==='nothing-left'?'nothing is left to pay.':'the policy cap is under PKR 1.'}</div>`;
    }
    if(l.installmentSetBy||l.installmentSetByName)h+=`<div class="pln-line pln-muted">Installment set by ${_plnWho(l,'installmentSetBy')}${l.installmentSetAt?' on '+_plnEsc(_plnDate(l.installmentSetAt)):''}${l.installmentSuggested?' (policy suggested '+_plnFmt(l.installmentSuggested)+')':''}</div>`;
    if(owner&&id)h+=`<div class="pln-actions"><button class="btn-outline pln-btn" onclick="window.plnUiSetInstallment('${id}')">Set installment</button></div>`;
  }
  return h+'</div>';
}

// ── THE NEW-LOAN SCREEN ────────────────────────────────────────────────────────────────────────────────────────────────
/* The figures for a person, an amount and months AS TYPED, from the page's own data (the writers re-judge everything on the
   server's). Never writes. {emp,plan,pol,hasAmount} or {emp:null}. */
function plnPreview(empId,amountText,monthsText,selfLoanId){
  const emp=empId?_plnEmps().find(e=>e&&e._id===empId):null;
  if(!emp)return{emp:null,plan:null,pol:_plnPol(),hasAmount:false};
  const loans=_plnLoans().filter(l=>l&&l.employeeId===empId);
  const a=_plnAmountIn(amountText),hasAmount=!(a===''||a===null);
  const c=_plnCompute({emp,loans,policy:undefined,principal:a,months:monthsText,today:_plnToday(),selfId:selfLoanId||''});
  return{emp,plan:c.plan,pol:c.pol,hasAmount,legacy:_plnActiveLegacy(loans,selfLoanId||'')};
}
/* The figures panel (pure markup). `opts.hasAmount` false = the limits and eligibility only. Every figure comes from the plan. */
function plnPanelHTML(emp,plan,pol,opts){
  opts=opts||{};
  if(!emp||!plan)return'<div class="pln-hint">Choose a person to see their limit.</div>';
  const L=plan.limits||{};
  const problems=plan.problems.filter(p=>opts.hasAmount||(p.code!=='amount-invalid'&&p.code!=='months-invalid'));
  let h='';
  if(!L.ok){
    return`<div class="pln-grade">${_plnEsc(emp.name||'')}</div><ul class="pln-problems">${problems.map(p=>`<li>${_plnEsc(p.text)}</li>`).join('')||'<li>No policy loan can be worked out for this person.</li>'}</ul>`;
  }
  const row=pol.loanTable[L.grade]||{};
  h+=`<div class="pln-grade">Grade <b>${_plnEsc(L.grade)}</b> · ${_plnBasisName(L.basis,'long')} ${_plnFmt(L.basisAmount)}</div>`;
  if(L.basis==='average')h+=`<div class="pln-note">Based on the average of this person's last 3 to 6 paid piece-rate payslips, turned into a monthly figure. It moves as new payslips are paid.</div>`;
  if(L.storedGradeDiffers)h+=`<div class="pln-note pln-warn">The stored grade is ${_plnEsc(emp.paygrade)}; the loan uses ${_plnEsc(L.grade)}, the band of the current ${_plnBasisName(L.basis,'short')}.</div>`;
  h+=`<dl class="pln-figs">
    <dt>Most this grade can borrow</dt><dd>${_plnFmt(L.maxAmount)} (${_plnEsc(row.maxMultiple)} × ${_plnBasisName(L.basis,'short')})</dd>
    <dt>Longest term</dt><dd>${_plnEsc(L.maxMonths)} months</dd>
    <dt>Installment cap</dt><dd>${_plnFmt(L.cap)} a month (${_plnEsc(row.maxInstallmentPct)}% of ${_plnBasisName(L.basis,'short')})</dd>`;
  if(opts.hasAmount&&plan.installment!==null){
    h+=`<dt>Calculated installment</dt><dd><b>${_plnFmt(plan.installment)}</b> a month for ${_plnEsc(plan.months)} months${plan.minMonths!==null?` (shortest possible: ${_plnEsc(plan.minMonths)})`:''}</dd>`;
    if(plan.interestAmount>0)h+=`<dt>Interest</dt><dd>${_plnFmt(plan.interestAmount)} (${_plnEsc(pol.loanRules.interestPct)}%) · total to repay ${_plnFmt(plan.total)}</dd>`;
    if(plan.cycle&&plan.cycle!=='monthly')h+=`<dt>Taken from each ${_plnCycleWord(plan.cycle)} payslip</dt><dd>${_plnFmt(plan.cycleInstallment)}</dd>`;
    if(plan.takeHome)h+=`<dt>Pay for the period</dt><dd>${_plnFmt(plan.takeHome.periodBase)} → ${_plnFmt(plan.takeHome.afterInstallment)} after this installment</dd>`;
  }
  h+='</dl>';
  if(opts.hasAmount&&plan.takeHome&&plan.takeHome.advanceFirst>0)h+=`<div class="pln-note">An advance of ${_plnFmt(plan.takeHome.advanceFirst)} is taken from pay first.</div>`;
  if(problems.length)h+=`<ul class="pln-problems">${problems.map(p=>`<li>${_plnEsc(p.text)}</li>`).join('')}</ul>`;
  if(opts.legacy&&opts.legacy.length)h+=`<div class="pln-note pln-warn" id="pln-legacy-note">${_plnEsc(_plnLegacyText(opts.legacy))}${opts.forRequest?' You can still send the request: it waits until then.':' It cannot be approved yet — no written reason overrides this.'}</div>`;
  if(plan.reasons.length)h+=`<div class="pln-elig-head">Eligibility</div><ul class="pln-reasons">${plan.reasons.map(r=>`<li>${_plnEsc(r.text)}</li>`).join('')}</ul>`;
  else if(!problems.length&&opts.hasAmount)h+='<div class="pln-note pln-ok">Eligible.</div>';
  return h;
}
function _plnModal(inner,wide){
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{if(ev.target===back&&typeof window.hrmCloseModal==='function')window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal pln-modal" onclick="event.stopPropagation()" style="max-width:${wide||560}px">${inner}</div>`;
  document.body.appendChild(back);
  return back;
}
function _plnRepaintLoans(){
  if(typeof currentPage!=='undefined'&&currentPage==='hrm-loans'&&typeof renderLoansPage==='function'){
    const m=document.getElementById('main-content');if(m)m.innerHTML=renderLoansPage();
  }
}
function _plnVal(id){const e=document.getElementById(id);return e&&e.value!==undefined&&e.value!==null?String(e.value):'';}

function plnOpenNew(){
  if(!_plnCanRequest()){if(typeof showToast==='function')showToast('Owners and Mustafa only.',true);return;}
  if(typeof hrmS4DataLoaded!=='undefined'&&hrmS4DataLoaded===false){if(typeof showToast==='function')showToast("The loans haven't loaded yet. Reload the page and try again.",true);return;}
  const owner=_plnIsOwner();
  const emps=_plnEmps().filter(e=>e&&e.status!=='inactive')
    .slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
  const opts=emps.map(e=>`<option value="${_plnEsc(e._id)}">${_plnEsc(e.name||'')}${e.paygrade?' ('+_plnEsc(e.paygrade)+')':''}</option>`).join('');
  _plnUiBusy=false;
  _plnModal(`<h3>New Loan</h3>
    <div class="sub">${owner?'The limit, the months and the installment come from the policy. You approve it here.':'The limit, the months and the installment come from the policy. An owner approves it.'}</div>
    <div class="field"><label>Employee *</label><select id="pln-emp" onchange="window.plnUiRecalc()"><option value="">Choose a person…</option>${opts}</select></div>
    <div class="field"><label>Loan amount (PKR) *</label><input id="pln-amount" type="number" min="1" step="1" inputmode="numeric" oninput="window.plnUiRecalc()"></div>
    <div class="field"><label>Months (leave blank for the shortest the installment cap allows)</label><input id="pln-months" type="number" min="1" step="1" inputmode="numeric" oninput="window.plnUiRecalc()"></div>
    <div class="field"><label>Reason / notes</label><textarea id="pln-reason" rows="2" maxlength="${PLN_REASON_MAX}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div id="pln-panel" class="pln-panel" aria-live="polite"><div class="pln-hint">Choose a person to see their limit.</div></div>
    <div id="pln-ovbox" class="pln-ovbox" style="display:none"><label id="pln-ovlabel" for="pln-override"></label>
      <textarea id="pln-override" rows="2" maxlength="${PLN_REASON_MAX}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div id="pln-msg" class="pln-msg" role="alert"></div>
    <div class="pln-footer"><button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button id="pln-go" class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" disabled onclick="window.plnUiSubmit()">${owner?'Approve loan':'Send to an owner for approval'}</button></div>`);
}

window.plnUiRecalc=function(){
  const panel=document.getElementById('pln-panel');if(!panel)return;
  const v=plnPreview(_plnVal('pln-emp'),_plnVal('pln-amount'),_plnVal('pln-months'));
  const owner=_plnIsOwner();
  panel.innerHTML=plnPanelHTML(v.emp,v.plan,v.pol,{hasAmount:v.hasAmount,legacy:v.legacy,forRequest:!owner});

  const blocking=v.plan?v.plan.problems.filter(p=>v.hasAmount||(p.code!=='amount-invalid'&&p.code!=='months-invalid')):[];
  const reasons=v.plan?v.plan.reasons:[];
  const ob=document.getElementById('pln-ovbox');
  if(ob){
    ob.style.display=(reasons.length&&!blocking.length)?'':'none';
    const lb=document.getElementById('pln-ovlabel');
    if(lb)lb.textContent=owner?'Override — why this loan should go ahead anyway (required, kept on the loan) *':'Note for the owner — why this request should go ahead (required) *';
  }
  const go=document.getElementById('pln-go');
  if(go)go.disabled=!(v.emp&&v.hasAmount&&v.plan&&v.plan.approvable)||(owner&&v.legacy&&v.legacy.length>0);   // an owner cannot approve beside an active legacy loan (a request can still be sent)
  const msg=document.getElementById('pln-msg');if(msg)msg.textContent='';
};

window.plnUiSubmit=async function(){
  if(_plnUiBusy)return;
  const empId=_plnVal('pln-emp');
  const v=plnPreview(empId,_plnVal('pln-amount'),_plnVal('pln-months'));
  const msg=document.getElementById('pln-msg'),go=document.getElementById('pln-go');
  const say=t=>{if(msg)msg.textContent=t;};
  if(!v.emp)return say('Choose a person.');
  if(!v.hasAmount)return say('Enter the loan amount.');
  if(!v.plan.approvable)return say(v.plan.problems.map(p=>p.text).join(' '));
  const text=_plnClean(_plnVal('pln-override')),owner=_plnIsOwner();
  if(owner&&v.legacy&&v.legacy.length)return say(_plnLegacyText(v.legacy));
  if(v.plan.reasons.length&&!text)return say(owner?'This person is not eligible. Write the reason this loan should go ahead anyway.':'This person is not eligible. Write a note for the owner who decides.');
  const base={employeeId:empId,amount:v.plan.principal,months:v.plan.months,reason:_plnVal('pln-reason')};
  _plnUiBusy=true;if(go)go.disabled=true;
  let res;
  try{
    res=owner?await plnCreateApproved(Object.assign(base,{override:text?{reason:text}:null,expect:_plnFigures(v.plan)}))
             :await plnRequest(Object.assign(base,{note:text}));
  }catch(e){res=_plnFail('failed',(e&&e.message)||'Failed — nothing was saved.');}
  _plnUiBusy=false;
  if(res.ok){
    if(typeof showToast==='function')showToast(owner?'Loan approved ✓':'Sent to an owner for approval ✓');
    if(typeof window.hrmCloseModal==='function')window.hrmCloseModal();
    _plnRepaintLoans();
  }else{
    if(res.code==='moved'&&typeof window.plnUiRecalc==='function')window.plnUiRecalc();   // repaint the figures first (it clears the message)
    say(res.message);
    if(typeof showToast==='function')showToast(res.message,true);
    if(go&&!(res.code==='moved'))go.disabled=false;
  }
};

// ── approve / reject / set installment dialogs ─────────────────────────────────────────────────────────────────────────
window.plnUiApprove=function(id){
  if(!_plnIsOwner())return showToast('Only the owners (Afnan and Ammar) approve a loan.',true);
  const l=_plnLoans().find(x=>x&&x._id===id);
  if(!l||l.status!=='pending')return showToast('This loan is not pending any more. Reload the page.',true);
  const v=plnPreview(l.employeeId,l.principal,l.calcMonths,l._id);
  const reasons=v.plan?v.plan.reasons:[];
  const pid=_plnId(id);
  _plnUiBusy=false;
  _plnModal(`<h3>Approve loan</h3>
    <div class="sub">${_plnEsc(l.employeeName||'—')} · ${_plnFmt(l.totalAmount)} · requested by ${_plnWho(l,'requestedBy')}</div>
    <div id="pln-panel" class="pln-panel">${plnPanelHTML(v.emp,v.plan,v.pol,{hasAmount:true,legacy:v.legacy})}</div>
    ${reasons.length?`<div class="pln-ovbox"><label for="pln-ov">Override — why this loan should go ahead anyway (required, kept on the loan) *</label><textarea id="pln-ov" rows="2" maxlength="${PLN_REASON_MAX}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>`:''}
    <div id="pln-msg" class="pln-msg" role="alert"></div>
    <div class="pln-footer"><button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button id="pln-go" class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" ${v.plan&&v.plan.approvable&&!(v.legacy&&v.legacy.length)?'':'disabled'} onclick="window.plnUiApproveGo('${pid}')">Approve loan</button></div>`);
};
window.plnUiApproveGo=async function(id){
  if(_plnUiBusy)return;
  const msg=document.getElementById('pln-msg'),go=document.getElementById('pln-go');
  const text=_plnClean(_plnVal('pln-ov'));
  _plnUiBusy=true;if(go)go.disabled=true;
  let res;
  try{res=await plnApprove(id,{override:text?{reason:text}:null});}
  catch(e){res=_plnFail('failed',(e&&e.message)||'Failed — nothing was saved.');}
  _plnUiBusy=false;
  if(res.ok){if(typeof showToast==='function')showToast('Loan approved ✓');window.hrmCloseModal();_plnRepaintLoans();}
  else{if(msg)msg.textContent=res.message;if(typeof showToast==='function')showToast(res.message,true);if(go)go.disabled=false;}
};
window.plnUiReject=function(id){
  if(!_plnIsOwner())return showToast('Only the owners (Afnan and Ammar) reject a loan.',true);
  const l=_plnLoans().find(x=>x&&x._id===id);
  if(!l||l.status!=='pending')return showToast('This loan is not pending any more. Reload the page.',true);
  _plnUiBusy=false;
  _plnModal(`<h3>Reject loan request</h3>
    <div class="sub">${_plnEsc(l.employeeName||'—')} · ${_plnFmt(l.totalAmount)} · requested by ${_plnWho(l,'requestedBy')}</div>
    <div class="field"><label for="pln-rj">Reason *</label><textarea id="pln-rj" rows="2" maxlength="${PLN_REASON_MAX}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div id="pln-msg" class="pln-msg" role="alert"></div>
    <div class="pln-footer"><button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button id="pln-go" class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0;background:var(--accent-urgent)" onclick="window.plnUiRejectGo('${_plnId(id)}')">Reject request</button></div>`,480);
};
window.plnUiRejectGo=async function(id){
  if(_plnUiBusy)return;
  const msg=document.getElementById('pln-msg'),go=document.getElementById('pln-go');
  _plnUiBusy=true;if(go)go.disabled=true;
  let res;
  try{res=await plnReject(id,_plnVal('pln-rj'));}
  catch(e){res=_plnFail('failed',(e&&e.message)||'Failed — nothing was saved.');}
  _plnUiBusy=false;
  if(res.ok){if(typeof showToast==='function')showToast('Request rejected.');window.hrmCloseModal();_plnRepaintLoans();}
  else{if(msg)msg.textContent=res.message;if(typeof showToast==='function')showToast(res.message,true);if(go)go.disabled=false;}
};
window.plnUiSetInstallment=function(id){
  if(!_plnIsOwner())return showToast('Only the owners (Afnan and Ammar) set a loan installment.',true);
  const l=_plnLoans().find(x=>x&&x._id===id);
  if(!l||(l.status!=='active'&&l.status!=='paused')||!ppolIsLegacy(l))return showToast('Only an active or paused legacy loan has an installment to set.',true);
  const emp=_plnWithSlips(_plnEmps().find(e=>e&&e._id===l.employeeId));
  const pol=_plnPol();
  const sug=emp?ppolLoanSuggestLegacy(l,emp,pol):{installment:null,why:'no-basis'};
  const cur=Number(l.monthlyDeduction)>0?_plnFmt(l.monthlyDeduction)+'/month':'variable (typed on each payslip)';
  _plnUiBusy=false;
  _plnModal(`<h3>Set installment</h3>
    <div class="sub">${_plnEsc(l.employeeName||'—')} · ${_plnFmt(_plnLeft(l))} still owed · now ${_plnEsc(cur)}</div>
    <div class="pln-panel">${typeof sug.installment==='number'&&sug.installment>=1
      ?`<div class="pln-line">Policy-suggested installment: <b>${_plnFmt(sug.installment)}</b> a month (${_plnEsc(sug.months)} months; the grade's cap is ${_plnFmt(sug.cap)})${sug.overCap?' — even over the longest term this goes past the cap':''}.</div>`
      :`<div class="pln-line pln-muted">No suggestion: ${sug.why==='no-basis'?'this person has no basic salary to base one on.':'nothing to suggest.'}</div>`}
      <div class="pln-line pln-muted">This is a legacy loan: you decide the installment. It keeps its other terms.${l.status==='paused'?' The loan is paused, so payroll takes nothing until it is resumed.':''}</div></div>
    <div class="field"><label for="pln-inst">Installment per month (PKR) *</label><input id="pln-inst" type="number" min="1" step="1" inputmode="numeric" value="${typeof sug.installment==='number'&&sug.installment>=1?_plnEsc(sug.installment):''}"></div>
    <div id="pln-msg" class="pln-msg" role="alert"></div>
    <div class="pln-footer"><button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button id="pln-go" class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.plnUiSetInstallmentGo('${_plnId(id)}')">Set installment</button></div>`,480);
};
window.plnUiSetInstallmentGo=async function(id){
  if(_plnUiBusy)return;
  const msg=document.getElementById('pln-msg'),go=document.getElementById('pln-go');
  _plnUiBusy=true;if(go)go.disabled=true;
  let res;
  try{res=await plnSetLegacyInstallment(id,_plnVal('pln-inst'));}
  catch(e){res=_plnFail('failed',(e&&e.message)||'Failed — nothing was saved.');}
  _plnUiBusy=false;
  if(res.ok){if(typeof showToast==='function')showToast('Installment set ✓');window.hrmCloseModal();_plnRepaintLoans();}
  else{if(msg)msg.textContent=res.message;if(typeof showToast==='function')showToast(res.message,true);if(go)go.disabled=false;}
};

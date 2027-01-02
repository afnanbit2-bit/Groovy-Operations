/* Groovy Operations — hrm.js
   Plain global JS (NO modules). Loaded via <script src>. Firebase globals
   (db, auth, rtdb, setDoc, doc, collection, query, ...) are provided on
   window by the bootstrap module in index.html before __bootApp() runs.
   Code is byte-identical to the original single-file index.html. */

const HRM_DEFAULT_POLICIES={
  workingDaysPerMonth:26,
  defaultShiftStart:"09:00",
  defaultShiftEnd:"17:00",
  lateGraceMinutes:30,
  lateCountBeforeAbsent:3,
  absentDeductionFormula:"salary_div_workingdays",
  paygrades:{
    P1:{label:"P1",salaryMin:0,     salaryMax:35000,  incrementPercent:8, active:false},
    P2:{label:"P2",salaryMin:35001, salaryMax:50000,  incrementPercent:10,active:false},
    P3:{label:"P3",salaryMin:50001, salaryMax:70000,  incrementPercent:12,active:false},
    P4:{label:"P4",salaryMin:70001, salaryMax:100000, incrementPercent:15,active:false},
    P5:{label:"P5",salaryMin:100001,salaryMax:999999, incrementPercent:20,active:false}
  },
  autoIncrementActive:false,
  // Phase B (individual payroll). payrollStartDate: nobody is asked for pay before it. attendanceCountsFrom: blank =
  // attendance is never counted (no absence is deducted; unpaid days are typed on the payslip). Pay days: monthly = day of
  // the NEXT month; fortnightly first half = day of the SAME month; fortnightly second half = day of the NEXT month;
  // weekly = weekday (0=Sun..6=Sat) after the period's Sunday.
  payrollStartDate:'2026-11-01',
  attendanceCountsFrom:'',
  payDayMonthly:5,
  payDayFortnightlyFirst:15,
  payDayFortnightlySecond:5,
  payDayWeeklyWeekday:2
};

async function seedHRMPoliciesIfEmpty(){
  try{
    const ref=doc(db,'hrm_policies','main');
    const snap=await getDoc(ref);
    if(snap.exists())return false;
    await setDoc(ref,{...HRM_DEFAULT_POLICIES,lastUpdatedBy:(session&&session.name)||'system',lastUpdatedAt:Date.now()});
    return true;
  }catch(e){console.warn('seedHRMPolicies failed:',e.message);return false;}
}

// Who reads EVERY employee record and payslip: owners and managers (the QA harness signs in with role 'owner' and reads everything,
// read-only). Everyone else is allowed only their OWN record and slips by firestore.rules (17 Dec 2026), and rules are not filters,
// so for them the whole-collection reads below must be narrowed to their own, or the rules refuse the read outright.
function _hrmReadsAll(){return !!(session&&(session.role==='owner'||session.role==='manager'));}
// This person's own employee record(s), in the shape of a snapshot ({docs:[...]}): by id when the session carries an empId (a sign-up
// account), else by where('username','==',session.u), the same link as allEmployees.find(e=>e.username===session.u).
async function _hrmReadOwnEmployees(){
  if(session&&session.empId){
    try{const sn=await getDoc(doc(db,'employees',String(session.empId)));if(sn.exists())return{docs:[sn]};}catch(e){}
  }
  return getDocs(query(collection(db,'employees'),where('username','==',String((session&&session.u)||''))));
}
// This person's own payslips: where('employeeId','==',their employee id), which the rules can prove. No id yet -> null (nothing to ask).
function _hrmOwnSlipsQuery(){
  const me=(session&&session.employee)||allEmployees.find(e=>e&&((session&&session.empId&&e._id===String(session.empId))||e.username===(session&&session.u)))||null;
  return me&&me._id?query(collection(db,'payslips'),where('employeeId','==',me._id)):null;
}
/* What a login that may not read hrm_policies/main (everyone but owners and managers: firestore.rules) works with instead: the built-in defaults with the two
   copies staff may read laid over them (hrm_public/shifts, hrm_policy_public/leave). Never throws. `staffCopy` marks it: the pay rules are NOT in it (working
   days, deduction order, cap), so no amount is ever worked out from it (_hrmPolicyFull). */
async function _hrmReadStaffPolicy(){
  const read=(c,id)=>getDoc(doc(db,c,id)).then(sn=>sn.exists()?sn.data():null).catch(()=>null);
  const[shifts,leave,hols]=await Promise.all([read('hrm_public','shifts'),read('hrm_policy_public','leave'),read('hrm_public','holidays')]);
  const p={...HRM_DEFAULT_POLICIES,...(shifts||{}),...(leave||{}),staffCopy:true};
  if(leave&&Array.isArray(leave.leaveHolidays)){const named=hols&&Array.isArray(hols.holidays)?hols.holidays:[];p.holidays=leave.leaveHolidays.map(d=>named.find(h=>h&&h.date===d)||{date:d,name:'Public holiday'});}
  return p;
}
function _hrmPolicyFull(){return !!hrmPolicies&&hrmPolicies.staffCopy!==true;}
let hrmEmployeesLoadError=null;   // F4 (Phase D review): why the employees read failed on the last loadHRMData (null = it worked)
/* Server clock for HRM writes (22 Dec 2026). Firestore rules refuse a write whose integer client timestamp (at, createdAt, decidedAt, ...) is not
   within 5 minutes of server time (nearMs). Factory PCs drift, so every such stamp is built from hrmServerNow(), never Date.now().
   The offset comes from the Date header of a same-origin HEAD (1 s resolution, fine against 5 minutes), less half the round trip; the smallest
   round trip of the samples wins. A failure is silent and leaves the offset as it was (0 if never synced). */
let _hrmClockOffset=0,_hrmClockRtt=Infinity,_hrmClockAt=0,_hrmClockBusy=null;
function hrmServerNow(){return Date.now()+_hrmClockOffset;}
function hrmClockOffsetFromResponse(dateHeader,sentAt,recvAt){
  const t=Date.parse(dateHeader||'');
  if(!isFinite(t)||!isFinite(sentAt)||!isFinite(recvAt)||recvAt<sentAt)return null;
  const rtt=recvAt-sentAt;
  return{offset:t+rtt/2-recvAt,rtt};
}
async function hrmSyncServerClock(){
  if(_hrmClockBusy)return _hrmClockBusy;
  _hrmClockBusy=(async()=>{
    try{
      if(typeof fetch!=='function')return _hrmClockOffset;
      const sent=Date.now();
      const r=await fetch('/version.json',{method:'HEAD',cache:'no-store',credentials:'same-origin'});
      const recv=Date.now();
      const o=hrmClockOffsetFromResponse(r&&r.headers&&r.headers.get?r.headers.get('Date'):'',sent,recv);
      if(o){
        // first answer always taken; a later one only when its round trip was shorter, or the last good one is older than 10 minutes
        if(!_hrmClockAt||o.rtt<=_hrmClockRtt||Date.now()-_hrmClockAt>600000){_hrmClockOffset=o.offset;_hrmClockRtt=o.rtt;}
        _hrmClockAt=Date.now();
      }
    }catch(e){/* silent: the offset stays as it was */}
    finally{_hrmClockBusy=null;}
    return _hrmClockOffset;
  })();
  return _hrmClockBusy;
}
/* Call at the top of every save handler (awaited), before any record is built. Cheap: it only fetches when never synced or older than 10 minutes. */
async function hrmEnsureServerClock(){
  if(!_hrmClockAt||Date.now()-_hrmClockAt>600000)await hrmSyncServerClock();
  return _hrmClockOffset;
}
function hrmClockReset(){_hrmClockOffset=0;_hrmClockRtt=Infinity;_hrmClockAt=0;_hrmClockBusy=null;}

let _hrmLoadBusy=null;   // one load at a time: a second caller while it runs gets the same answer
function loadHRMData(){
  if(!_hrmLoadBusy)_hrmLoadBusy=_hrmLoadAll().finally(()=>{_hrmLoadBusy=null;});
  return _hrmLoadBusy;
}
async function _hrmLoadAll(){
  hrmEnsureServerClock();   // fire and forget: stamps are built from hrmServerNow()
  const readsAll=_hrmReadsAll();
  try{
    // Owners and managers only: the rules refuse hrm_policies/main and increment_logs to everyone else, so those reads are not made for them.
    if(readsAll)await seedHRMPoliciesIfEmpty();
    // F4: the employees read is CAUGHT on its own. Since Phase D the rules refuse it to the fulfilment account (Umair: salary data), and one
    // refused read used to throw the whole function into its catch, so the payslips and notices never loaded.
    // A refused read leaves allEmployees as it was and hrmDataLoaded FALSE (never "loaded, and empty"): the failure is recorded, not hidden.
    // An owner's or manager's FAILED policy read still throws: their pages work out pay, and must never do it on the built-in defaults.
    let empErr=null;
    const[empSnap,policies,incSnap]=await Promise.all([
      (readsAll?getDocs(collection(db,'employees')):_hrmReadOwnEmployees()).catch(e=>{empErr=e||new Error('read failed');return null;}),
      readsAll?getDoc(doc(db,'hrm_policies','main')).then(sn=>sn.exists()?sn.data():{...HRM_DEFAULT_POLICIES}):_hrmReadStaffPolicy(),
      readsAll?getDocs(collection(db,'increment_logs')).catch(()=>({docs:[]})):{docs:[]}
    ]);
    hrmEmployeesLoadError=empErr?((empErr&&empErr.message)||String(empErr)):null;
    if(empSnap)allEmployees=empSnap.docs.map(d=>({...d.data(),_id:d.id}));
    else if(empErr)console.warn('loadHRMData: employees not read ('+hrmEmployeesLoadError+') - the rest of the HRM data still loads');
    hrmPolicies=policies;
    // The Departments page's default shifts (settings/hrm_departments) ride along with the policy. Never throws; unreadable = the built-in department table.
    if(typeof hshiftLoadDepartments==='function')await hshiftLoadDepartments();
    allIncrementLogs=incSnap.docs.map(d=>({...d.data(),_id:d.id}));
    // A WORKER whose own-record read was refused or failed (e.g. a fingerprint sign-in token with no email claim) is still marked loaded: renderMyWork
    // re-runs loadHRMData whenever a worker's hrmDataLoaded is false, so leaving it false would loop forever. Nothing a worker sees needs more than his own record.
    hrmDataLoaded=!!empSnap||(!!empErr&&!readsAll&&!!session&&session.role==='worker');
    // Background-load payroll data (used by worker payslip cue + owner Pending Payroll KPI)
    if(typeof loadPayrollData==='function'&&!payrollDataLoaded){loadPayrollData().then(()=>{ if(currentPage==='dashboard'||currentPage==='my-work'||currentPage==='me'){const m=document.getElementById('main-content');if(m&&typeof renderPage==='function')renderPage(currentPage);} });}
    // Attach paygrade/employee record onto session if not yet attached
    if(session&&!session.employee){
      const me=allEmployees.find(x=>x.username===session.u)||(session.empId?allEmployees.find(x=>x._id===String(session.empId)):null);
      if(me){session.employee=me;session.paygrade=me.paygrade;session.k40UserId=me.k40UserId||'';}
    }
  }catch(e){console.warn('loadHRMData failed:',e.message);}
  // Background-load Session 4 data (HRM notifications, advances, loans, policy log). Outside the try: a failure above never costs anyone their notices.
  if(typeof loadHRMSession4Data==='function'&&!hrmS4DataLoaded){loadHRMSession4Data().then(()=>{ if(currentPage==='dashboard'||currentPage==='my-work'||currentPage==='me'){const m=document.getElementById('main-content');if(m&&typeof renderPage==='function')renderPage(currentPage);} });}
}

// ── HRM attendance helpers (Realtime DB) ─────────────────────
async function getMyAttendanceToday(k40UserId){
  if(!k40UserId)return null;
  try{
    const today=_payTodayPkt();
    const snap=await rtdbGet(rtdbRef(rtdb,`attendance/${today}/${k40UserId}`));
    let raw=snap.exists()?snap.val():null;
    // Manual attendance correction: the machine's punches with the day's active correction laid over them (the original is never changed)
    if(typeof hcorrEmpDay==='function')raw=(await hcorrEmpDay(k40UserId,today,raw)).punches;
    if(!raw)return null;
    const punches=Object.values(raw).sort((a,b)=>(a.timestamp||'').localeCompare(b.timestamp||''));
    const firstIn=punches.find(p=>p.type==='in')||punches[0];
    const lastPunch=punches[punches.length-1];
    return{firstIn,lastPunch,punches};
  }catch(e){return null;}
}

async function getMyMonthSummary(k40UserId){
  const k40=String(k40UserId==null?'':k40UserId).trim();
  if(!k40)return{present:0,late:0,absent:0,lateCount:0};
  try{
    const[yyyy,mmNum,dayOfMonth]=_payTodayPkt().split('-').map(Number);   // Karachi day, not the device clock
    const mm=String(mmNum).padStart(2,'0');
    // Resolve the employee so late cutoff respects their per-employee shiftStart.
    const emp=allEmployees.find(e=>String(e.k40UserId||'').trim()===k40)||null;
    let present=0,late=0,absent=0;
    // Manual attendance correction: this person's corrections for the month (null = none to apply: the machine's punches count exactly as before)
    const corrByDay=typeof hcorrEmpRange==='function'?await hcorrEmpRange(emp,`${yyyy}-${mm}-01`,`${yyyy}-${mm}-${String(dayOfMonth).padStart(2,'0')}`):null;
    // Leave management: this person's own approved leave for the month (null = none to apply: counted exactly as before)
    const leaveByDay=typeof hleaveEmpRange==='function'&&emp?await hleaveEmpRange(emp,`${yyyy}-${mm}-01`,`${yyyy}-${mm}-${String(dayOfMonth).padStart(2,'0')}`):null;
    for(let d=1;d<=dayOfMonth;d++){
      const dd=String(d).padStart(2,'0');
      const date=`${yyyy}-${mm}-${dd}`;
      const dayOfWeek=new Date(date+'T00:00:00').getDay(); // 0=Sun ... 6=Sat
      const isSunday=dayOfWeek===0;
      // Shift timings Phase 4: a public holiday is never an absence (only while department shift templates are in force that day)
      const isHoliday=typeof hshiftHolidayName==='function'&&!!hshiftHolidayName(date);
      const snap=await rtdbGet(rtdbRef(rtdb,`attendance/${date}/${k40}`));
      let rawPunches=snap.exists()?(snap.val()||{}):null;
      let dayFlag=null;
      if(corrByDay&&corrByDay[date]){const m=hcorrMerge(emp,date,rawPunches,corrByDay[date]);rawPunches=m.punches;dayFlag=m.flags;}
      if(dayFlag&&dayFlag.unpaid){
        // a day marked unpaid by hand is an absence on a working day, whatever the machine recorded
        if(!isSunday&&!isHoliday)absent++;
      } else if(rawPunches||(dayFlag&&dayFlag.present)){
        // Any punch on the day = present (regardless of IN or OUT type)
        const punches=Object.values(rawPunches||{}).sort((a,b)=>(a.timestamp||'').localeCompare(b.timestamp||''));
        if(punches.length||(dayFlag&&dayFlag.present)){
          present++;
          if(punches.length&&!(dayFlag&&dayFlag.noJudge)){
            const firstIn=punches.find(p=>p.type==='in')||punches[0];
            if(_isLatePunch(firstIn,emp,date))late++;
          }
        } else if(!isSunday&&!isHoliday){
          absent++;
        }
      } else if(!isSunday&&!isHoliday){
        // Absent only counts on working days (Mon–Sat); Sundays and public holidays are off
        const lv=leaveByDay&&leaveByDay[date];
        if(lv){if(!lv.paid)absent+=lv.half?0.5:1;else if(lv.half)absent+=0.5;}    // approved leave: paid is not an absence (half = 0.5); unpaid costs the day (a half day costs half, 18 Dec 2026)
        else absent++;
      }
    }
    return{present,late,absent,lateCount:late};
  }catch(e){return{present:0,late:0,absent:0,lateCount:0};}
}

async function getFactoryNowCounts(){
  try{
    const snap=await rtdbGet(rtdbRef(rtdb,'attendance/live'));
    if(!snap.exists())return{inCount:0,outCount:0};
    const live=snap.val();
    let inCount=0,outCount=0;
    Object.values(live).forEach(rec=>{
      if(rec&&rec.status==='in')inCount++;
      else outCount++;
    });
    return{inCount,outCount};
  }catch(e){return{inCount:0,outCount:0};}
}

function _hrmGreetingTime(){
  const h=new Date(Date.now()+5*3600000).getUTCHours();   // Karachi hour, not the device's
  if(h<12)return'morning';
  if(h<17)return'afternoon';
  return'evening';
}
function _hrmFmtPKR(n){return'PKR '+(Number(n)||0).toLocaleString('en-PK');}
// ── Payroll permission helpers ──
// Mustafa can view payroll. Only Afnan + Ammar can run/process a whole
// month or mark it entirely paid (_canProcessPayroll) — that's a company-
// wide, hard-to-reverse action. Mustafa CAN manage individual payslips
// (override a value, mark one person paid) via _canManagePayslips — added
// Sept 2026, scoped narrowly so his new power doesn't extend to running
// payroll itself. Mirror in firestore.rules: payslips write.
function _canViewPayroll(){ return session&&(['afnan','ammar','mustafa'].includes(session.u)||gvHasRole('own','opm','ppr','pck','pcl')||(typeof isQaSession==='function'&&isQaSession())); }   // QA harness: view only (17 Dec 2026)
function _canProcessPayroll(){ return session&&(['afnan','ammar'].includes(session.u)||gvHasRole('own')); }
function _canManagePayslips(){ return session&&(['afnan','ammar','mustafa'].includes(session.u)||gvHasRole('own','opm','ppr','pcl')); }
// Second check on a payslip (January payroll, Ammar's rule): Mustafa prepares and clears, Afnan or Ammar checks in between.
// ONE place says who may check (the portal mirrors it in stores/payrollWriter.ts, PayEnv.canCheck). A status GATE only: no money is touched.
function _canCheckPayslips(sess){ const u=sess===undefined?session:sess; return !!u&&(['afnan','ammar'].includes(u.u)||gvUserHasRole(u.u,'own')); }   // pck joins when the rules let a checker write the check: today that code only reads payslips
// Is this APPROVED payslip without a valid check? (no check, or the net moved since the checker saw it). A draft, paid or legacy slip is never judged.
function _payUnchecked(slip){
  return !!slip&&slip.status==='approved'&&(!slip.checkedBy||Number(slip.checkedNet)!==Number(slip.netPayable));
}
// The reason typed to pay an unchecked slip: trimmed, 5 to 200 characters, else null.
function _payNoCheckReason(raw){
  const r=typeof raw==='string'?raw.trim():'';
  return(r.length>=5&&r.length<=200)?r:null;
}
// A simple piece payslip of PKR 0 is paid only with the reason typed when it was approved (a slip approved before that rule existed has none: set it back to a draft and type one). null = fine.
function _payZeroReasonGate(slip){
  if(typeof pcoreSimpleNeedsZeroReason!=='function'||!pcoreSimpleNeedsZeroReason(slip))return null;
  return{code:'zero-pay-reason',message:'This piece payslip is for PKR 0 and has no reason. Set it back to a draft, type the reason and approve it again. Nothing was paid.',short:'PKR 0 with no reason'};
}
// Why an APPROVED payslip may not be paid yet (null = fine). A slip with a valid check pays as always. A slip WITHOUT one pays only when the
// call carries a reason (5 to 200 characters) AND the payer may manage payslips (Mustafa, Afnan, Ammar): the owner check stays the normal route.
function _payCheckGate(slip,reason){
  if(!_payUnchecked(slip))return null;
  if(_payNoCheckReason(reason)&&_canManagePayslips())return null;
  return{code:'not-checked',message:'Not checked. Add a reason to pay it anyway.',short:'not checked yet'};
}
// Session 4 — Advances / Loans / Policy: same view tier as Payroll.
// Advance approve/reject/mark-paid is _canApproveAdvances (afnan, ammar,
// mustafa — Afnan's explicit grant, Dec 2026; by username, so Arfat, who
// shares Mustafa's manager role, does NOT get it). _canApproveHRMOps stays
// owners-only and still gates everything else (Clear active advances,
// Remove Loan, the loan-policy owner check). Loans got their own explicit grant
// (_canManageLoans, Sept 2026): loans have no separate pending→approved
// step in this app (loanSubmit creates them straight into 'active'), so
// "approve a loan" here means create/pause/resume — mirror in
// firestore.rules: loans write.
function _canViewHRMOps(){ return session&&(['afnan','ammar','mustafa'].includes(session.u)||gvHasRole('own','opm')||(typeof isQaSession==='function'&&isQaSession())); }   // QA harness: view only (17 Dec 2026)
function _canApproveHRMOps(){ return session&&(['afnan','ammar'].includes(session.u)||gvHasRole('own')); }
// Advances only: approve, reject, mark paid (Dec 2026 grant to Mustafa). firestore.rules advance_requests
// write is isOM() already, so no rules change is needed for this.
function _canApproveAdvances(){ return session&&(['afnan','ammar','mustafa'].includes(session.u)||gvHasRole('own','opm')); }
function _canManageLoans(){ return session&&(['afnan','ammar','mustafa'].includes(session.u)||gvHasRole('own','opm')); }
function _canEditPolicy(){ return session&&(['afnan','ammar'].includes(session.u)||gvHasRole('own')); }
/* The flat "purchasing deduction" is retired once the Phase C deduction policy is in force (payroll-core makes every individual payslip with
   it, and takes no flat figure then). Same condition as payroll-individual's _pindDedCtx. Without js/payroll-policy.js the old figure is
   still taken, so an estimate keeps subtracting it. Called at CALL time (payroll-policy.js loads after this file). */
function _hrmFlatPurchasingRetired(){
  return typeof ppolPolicy==='function'&&typeof pcoreComputeSlip==='function';
}
/* What this person's payslip for the running month comes to so far: {net, doc}, worked out by the payslip itself (js/payslip-screen.js pslipPreviewFor), or null when
   it cannot be known: the login may not read the pay rules (every worker, see _hrmReadStaffPolicy), or a read failed. The caller then shows the basic salary and
   says so; a made-up deduction is never shown. Without js/payslip-screen.js: the older estimate. */
async function _hrmEstimate(emp,monthSummary){
  if(!emp||!_hrmPolicyFull())return null;
  if(typeof pslipPreviewFor!=='function')return{net:_hrmEstSalary(emp,monthSummary),doc:null};
  try{
    const r=await pslipPreviewFor(emp,_payPeriodOf('monthly',_payTodayPkt().slice(0,8)+'01'));
    return r.unread?null:{net:r.doc.netPayable,doc:r.doc};
  }catch(e){console.warn('salary estimate failed:',e&&e.message);return null;}
}
/* Simple piece pay: nothing is known in advance (the pay is the lines typed on the payslip), so no estimate is made from the basic salary; the screens say so. */
const HRM_PAID_BY_PIECE='Paid by piece';
function _hrmPaidByPiece(emp){return !!emp&&emp.payType==='piecesimple';}
function _hrmEstText(emp,est){return _hrmPaidByPiece(emp)?HRM_PAID_BY_PIECE:_hrmFmtPKR(est?est.net:(emp&&emp.basicSalary)||0);}
function _hrmEstSalary(emp,monthSummary){
  if(!emp||!emp.basicSalary)return 0;
  const policies=hrmPolicies||HRM_DEFAULT_POLICIES;
  const wd=policies.workingDaysPerMonth||26;
  const dailyRate=emp.basicSalary/wd;
  const absent=monthSummary?monthSummary.absent:0;
  const advance=emp.advanceBalance||0;
  const loanDed=emp.loanMonthlyDeduction||0;
  const purchDed=_hrmFlatPurchasingRetired()?0:(emp.purchasingDeduction||0);
  return Math.max(0,Math.round(emp.basicSalary-(absent*dailyRate)-advance-loanDed-purchDed));
}

function renderHRMStub(title,iconName,msg){
  // Backwards compat: if old signature renderHRMStub(title,msg) was used,
  // shift parameters so it still works.
  if(typeof iconName==='string'&&msg===undefined){msg=iconName;iconName='gear';}
  const head=`<div class="page-head"><div class="page-title"><span class="page-title-icon">${_icon(iconName,22)}</span> ${title}</div><div class="page-sub">HRM module</div></div>`;
  return head+`<div class="card" style="text-align:center;padding:36px 18px"><div style="display:inline-flex;align-items:center;justify-content:center;color:var(--muted);margin-bottom:10px">${_icon(iconName,40)}</div><div style="font-weight:700;margin-bottom:6px">${title}</div><div style="color:var(--muted);font-size:14px;max-width:480px;margin:0 auto">${msg}</div></div>`;
}

function renderMePage(){
  // Personal page for workers — attendance widget + quick links
  if(!session)return'<div class="empty">Not logged in.</div>';
  const widget=typeof renderWorkerHRMWidget==='function'?renderWorkerHRMWidget():'';
  const sublink=`<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
    <button class="btn-outline" onclick="window.showPage('my-work')" style="font-size:13px">← My Work</button>
    <button class="btn-outline" onclick="window.showPage('gatepass')" style="font-size:13px">Gate Pass</button>
    ${(typeof _canSeeCreativeHub==='function'&&_canSeeCreativeHub())?`<button class="btn-outline" onclick="window.showPage('creative-hub')" style="font-size:13px">Milanote</button>`:''}
    ${(typeof phCanSee==='function'&&phCanSee())?`<button class="btn-outline" onclick="window.showPage('prod-ops')" style="font-size:13px">Production Ops</button>`:''}
  </div>`;
  // Leave management: a read-only "My leave" card, filled in after the page is drawn (js/shared.js); nothing is drawn unless leave is switched on
  return widget+(typeof hleaveMeAfterRender==='function'?'<div id="hleave-me"></div>':'')+sublink;
}

function renderHRMDashboardWidget(){
  if(!session)return'';
  const role=session.role;
  const emp=session.employee||(allEmployees.find(e=>e.username===session.u))||null;
  const paygrade=(emp&&emp.paygrade)||session.paygrade||'';
  const k40=session.k40UserId||(emp&&emp.k40UserId)||'';
  const isOwner=role==='owner';
  const isManager=role==='manager';
  const isWorker=role==='worker';
  const greeting=_hrmGreetingTime();
  const nowStr=formatTime12hr(new Date().toISOString());
  const designation=(emp&&emp.designation)||session.title||'';
  const pgClass=paygrade?paygrade.toLowerCase():'';
  const pgBadge=paygrade?`<span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(paygrade)}</span>`:'';

  const greetingHTML=`<div class="hrm-greeting">
    <div class="greeting-left">
      <div class="greeting-name">Good ${greeting}, ${_hrmEsc(session.name)} 👋</div>
      <div class="greeting-sub">${_hrmEsc(designation)}${pgBadge?' · '+pgBadge:''}</div>
    </div>
    <div class="greeting-time" id="hrm-clock">${nowStr}</div>
  </div>${typeof hshiftHolidayReminderHTML==='function'?hshiftHolidayReminderHTML():''}`;

  // Owner KPI strip — populated async
  if(isOwner){
    return`${greetingHTML}
    <div id="owner-bug-banner"></div>
    <div id="owner-payroll-alert"></div>
    <div class="owner-kpi-strip" id="owner-kpi-strip">
      <div class="kpi-card"><div class="kpi-icon">${_icon('people',22)}</div><div class="kpi-num" id="owner-kpi-in">—</div><div class="kpi-label">Staff IN today</div></div>
      <div class="kpi-card amber"><div class="kpi-icon">${_icon('clock',22)}</div><div class="kpi-num" id="owner-kpi-late">—</div><div class="kpi-label">Late today</div></div>
      <div class="kpi-card"><div class="kpi-icon">${_icon('box',22)}</div><div class="kpi-num">${allPOs.filter(p=>p.currentStage&&p.currentStage!=='completed').length}</div><div class="kpi-label">Active POs</div></div>
      <div class="kpi-card amber" style="cursor:pointer" onclick="window.showPage('hrm-payroll')"><div class="kpi-icon">${_icon('money',22)}</div><div class="kpi-num" id="owner-kpi-payroll">—</div><div class="kpi-label">Pending Payroll</div></div>
      <div class="kpi-card red"><div class="kpi-icon">${_icon('list',22)}</div><div class="kpi-num" id="owner-kpi-notif">${(typeof storeNotifications!=='undefined'?storeNotifications.length:0)}</div><div class="kpi-label">Notifications</div></div>
    </div>`;
  }

  if(isManager){
    return`${greetingHTML}
    <div class="mgr-stats-row" id="mgr-stats-row">
      <div class="card stat-card mgr">
        <div class="stat-label">Factory Now</div>
        <div class="stat-big green" id="mgr-fac-in">—</div>
        <div class="stat-sub" id="mgr-fac-sub">loading…</div>
      </div>
      <div class="card stat-card mgr">
        <div class="stat-label">My Month</div>
        <div class="stat-big" id="mgr-my-month">—</div>
        <div class="stat-sub" id="mgr-my-month-sub">loading…</div>
      </div>
      <div class="card stat-card mgr">
        <div class="stat-label">My Salary Est.</div>
        <div class="stat-big" id="mgr-my-salary">—</div>
        <div class="stat-sub" id="mgr-my-salary-sub">After deductions</div>
      </div>
    </div>`;
  }

  if(isWorker){
    const advRow=(emp&&emp.advanceBalance>0)?`<div class="advance-row">Advance balance: <span class="text-red">${_hrmFmtPKR(emp.advanceBalance)}</span></div>`:'';
    return`${greetingHTML}
    <div class="card hrm-attendance-card" id="hrm-att-card">
      <div class="card-title">Today's Attendance · حاضری</div>
      <div class="att-status in-no" id="hrm-att-status"><span>⏳</span><span>Loading…</span></div>
      <div class="att-hours" id="hrm-att-hours"></div>
    </div>
    <div class="card hrm-month-card" id="hrm-month-card">
      <div class="card-title">This Month · اس مہینے</div>
      <div class="month-grid">
        <div class="month-stat green"><div class="stat-num" id="hrm-m-present">—</div><div class="stat-label">Present</div></div>
        <div class="month-stat amber"><div class="stat-num" id="hrm-m-late">—</div><div class="stat-label">Late</div></div>
        <div class="month-stat red"><div class="stat-num" id="hrm-m-absent">—</div><div class="stat-label">Absent</div></div>
      </div>
      <div class="salary-preview"><span id="hrm-est-label">Est. salary this month:</span> <strong id="hrm-est-salary">${emp?(_hrmPaidByPiece(emp)?HRM_PAID_BY_PIECE:_hrmFmtPKR(emp.basicSalary)):'PKR —'}</strong></div>
      ${advRow}
    </div>`;
  }
  return greetingHTML;
}

// Async populator — runs after dashboard render to fill live attendance
async function _hrmPopulateDashboard(){
  if(!session)return;
  const emp=session.employee||(allEmployees.find(e=>e.username===session.u))||null;
  const k40=session.k40UserId||(emp&&emp.k40UserId)||'';
  const role=session.role;

  if(role==='owner'){
    // Subscribe to live attendance + today's punches; KPIs update in real-time
    if(typeof _ensureOwnerDashboardLive==='function')_ensureOwnerDashboardLive();
    if(typeof _populateOwnerPayrollKPI==='function')_populateOwnerPayrollKPI();
    if(typeof _populateOwnerBugBanner==='function')_populateOwnerBugBanner();
    return;
  }

  if(role==='manager'){
    try{
      const fac=await getFactoryNowCounts();
      const elIn=document.getElementById('mgr-fac-in');if(elIn)elIn.textContent=fac.inCount+' IN';
      const elSub=document.getElementById('mgr-fac-sub');if(elSub)elSub.textContent=`${fac.outCount} out`;
      if(k40){
        const m=await getMyMonthSummary(k40);
        const eM=document.getElementById('mgr-my-month');if(eM)eM.textContent=m.present+' days';
        const eMS=document.getElementById('mgr-my-month-sub');if(eMS)eMS.textContent=`${m.late} late · ${m.absent} absent`;
        const est=await _hrmEstimate(emp,m);
        const eS=document.getElementById('mgr-my-salary');if(eS&&emp)eS.textContent=_hrmEstText(emp,est);
        const eSS=document.getElementById('mgr-my-salary-sub');if(eSS)eSS.textContent=_hrmPaidByPiece(emp)?'Pieces cut x price, typed on the payslip':est?'After deductions':'Basic salary, before deductions';
      } else {
        const eMS=document.getElementById('mgr-my-month-sub');if(eMS)eMS.textContent='No K40 ID';
        const eS=document.getElementById('mgr-my-salary');if(eS&&emp)eS.textContent=_hrmEstText(emp,null);
      }
    }catch(e){}
    return;
  }

  if(role==='worker'){
    if(!k40){
      const st=document.getElementById('hrm-att-status');
      if(st){st.className='att-status in-no';st.innerHTML='<span>—</span><span>K40 ID not set</span>';}
      return;
    }
    try{
      const att=await getMyAttendanceToday(k40);
      const st=document.getElementById('hrm-att-status');
      const hr=document.getElementById('hrm-att-hours');
      if(att&&att.firstIn){
        if(st){st.className='att-status in-yes';st.innerHTML=`<span class="pulse-dot"></span><span>Punched in at <strong>${formatTime12hr(att.firstIn.time)||'—'}</strong></span>`;}
        if(hr){
          const start=att.firstIn.time||'';
          const end=att.lastPunch?.time||'';
          if(start&&end&&end>start){
            const[h1,m1]=start.split(':').map(Number),[h2,m2]=end.split(':').map(Number);
            const mins=(h2*60+m2)-(h1*60+m1);
            hr.textContent=`Hours worked: ${Math.floor(mins/60)}h ${mins%60}m`;
          } else {
            hr.textContent=`Punches today: ${att.punches.length}`;
          }
        }
      } else {
        if(st){st.className='att-status in-no';st.innerHTML='<span>⏳</span><span>Not punched yet</span>';}
        if(hr)hr.textContent='';
      }
      const m=await getMyMonthSummary(k40);
      const e1=document.getElementById('hrm-m-present');if(e1)e1.textContent=m.present;
      const e2=document.getElementById('hrm-m-late');if(e2)e2.textContent=m.late;
      const e3=document.getElementById('hrm-m-absent');if(e3)e3.textContent=m.absent;
      const est=await _hrmEstimate(emp,m);
      const eS=document.getElementById('hrm-est-salary');if(eS&&emp)eS.textContent=_hrmEstText(emp,est);
      const eL=document.getElementById('hrm-est-label');if(eL&&!est)eL.textContent=_hrmPaidByPiece(emp)?'Pay this month:':'Basic salary, before deductions:';
    }catch(e){}
  }
}

// Dashboard widget population is triggered explicitly via renderPage('dashboard').

// ── HRM Employees page ──
function _hrmDepartments(){
  const set=new Set();
  allEmployees.forEach(e=>{ if(e.department)set.add(e.department); });
  return Array.from(set).sort();
}

// Detect placeholder/seeded join dates: any joinDate value shared by 5+ employees
// is almost certainly the batch-seed default, not a real joining date.
function _provisionalJoinDateValue(){
  const counts={};
  allEmployees.forEach(e=>{ if(e.joinDate)counts[e.joinDate]=(counts[e.joinDate]||0)+1; });
  let best=null,n=0;
  Object.entries(counts).forEach(([d,c])=>{ if(c>n){best=d;n=c;} });
  return n>=5?best:null;
}
// NOTE (Phase B review B5, a hypothesis about live data, NOT changed): a date shared by 5+ people is treated as the seeded
// placeholder. If five or more REAL hires after payrollStartDate ever share one join date, their dates are ignored and they look
// due from payrollStartDate. Check the All staff tab for people whose start day looks too early after a hiring day.
function _isProvisionalJoinDate(emp,seedDate){
  if(!emp.joinDate)return true;
  if(seedDate===undefined)seedDate=_provisionalJoinDateValue();
  return seedDate!=null&&emp.joinDate===seedDate;
}

// ── Phase A hooks (employee data hygiene) ───────────────────
// Everything here is OPTIONAL wiring into files that load AFTER hrm.js
// (js/staff-directory.js, js/hrm-cleanup.js). Every call is typeof-guarded,
// best effort, and can never fail or delay the employee write it follows.
const _HRMA_TOOL_USERS=['afnan','ammar'];   // by USERNAME (not role); mirrors HCL_USERS in js/hrm-cleanup.js
function _hrmAToolUser(){return !!(typeof session!=='undefined'&&session&&(_HRMA_TOOL_USERS.indexOf(session.u)>=0||gvHasRole('own')));}

// Employees-page buttons: "Clean up duplicate records" (hclOpen) and
// "Rebuild staff directory" (sdRebuildOpen). Each is drawn only when its
// function exists and the signed-in user is afnan or ammar. Handlers are
// static strings (no data is interpolated).
function _hrmAToolsHTML(){
  if(!_hrmAToolUser())return'';
  let h='';
  if(typeof window.hclOpen==='function'||typeof hclOpen==='function')h+=`<button class="btn-outline" id="hrm-clean-btn" onclick="window.hclOpen()" style="font-size:14px;width:auto;padding:8px 16px;margin-top:0">Clean up duplicate records</button>`;
  if(typeof window.sdRebuildOpen==='function'||typeof sdRebuildOpen==='function')h+=`<button class="btn-outline" id="hrm-sd-rebuild-btn" onclick="window.sdRebuildOpen()" style="font-size:14px;width:auto;padding:8px 16px;margin-top:0">Rebuild staff directory</button>`;
  return h;
}

// Staff-directory sync after an employee write (decisions Q4). The employee
// write has ALREADY committed when this runs; the directory write is a
// second, best-effort write. Returns a promise that never rejects and
// resolves to sdSync's answer ({ok,...}) or null when js/staff-directory.js
// is not loaded. Callers do NOT await it on the save path.
function _hrmASdSync(empId,emp){
  if(typeof sdSync!=='function')return Promise.resolve(null);
  try{
    return Promise.resolve(sdSync(empId,emp)).then(r=>r,e=>({ok:false,error:(e&&e.message)||String(e)}));
  }catch(e){return Promise.resolve({ok:false,error:(e&&e.message)||String(e)});}
}
function _hrmASdRemove(empId){
  if(typeof sdRemove!=='function')return Promise.resolve(null);
  try{
    return Promise.resolve(sdRemove(empId)).then(r=>r,e=>({ok:false,error:(e&&e.message)||String(e)}));
  }catch(e){return Promise.resolve({ok:false,error:(e&&e.message)||String(e)});}
}
// One toast for a failed directory write. `what` = 'updated' | 'removed'.
function _hrmASdFailToast(what,r,count){
  if(!r||r.ok!==false)return;
  const msg=(r.error||r.code||'unknown error');
  const n=(count&&count>1)?` (${count} records)`:'';
  try{
    showToast(`Saved. Staff directory not ${what}${n}: ${msg}. Rebuild it from Employees ▸ Rebuild staff directory.`,true);
  }catch(e){}
}

function renderHRMEmployeesPage(){
  if(!session||!['owner','manager'].includes(session.role)){
    return'<div class="empty">Owners and managers only.</div>';
  }
  const depts=_hrmDepartments();
  const paygrades=['P1','P2','P3','P4','P5'];
  const activeStaff=allEmployees.filter(e=>e.status!=='inactive');
  const total=activeStaff.length;
  const trackedCount=activeStaff.filter(e=>String(e.k40UserId||'').trim()).length;
  const subText=trackedCount===total?`${total} active staff`:`${total} active · ${total-trackedCount} not tracked by attendance`;
  const seedDate=_provisionalJoinDateValue();
  const pendingCount=seedDate?activeStaff.filter(e=>_isProvisionalJoinDate(e,seedDate)).length:0;
  const dupeGroups=_hrmFindDuplicateEmployees();
  const dupeExtras=dupeGroups.reduce((s,g)=>s+(g.list.length-1),0);
  const banner=(pendingCount>0)?`<div class="card" style="border-left:3px solid var(--accent-warning);background:var(--accent-warning-soft);padding:12px 14px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <div>
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:.07em;color:var(--accent-warning);font-weight:700">📌 Mustafa &middot; Job Item #1</div>
      <div style="font-size:15px;font-weight:600;margin-top:2px">Set join dates &mdash; ${pendingCount} employee${pendingCount===1?'':'s'} pending</div>
      <div style="font-size:13px;color:var(--muted);margin-top:2px">Records seeded with a placeholder date. Edit each person and set their real joining date.</div>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.hrmShowPendingJoin()">${_empFilterPending?'Show all':'Show pending'}</button>
    </div>
  </div>`:'';
  const dupeBanner=(dupeExtras>0&&session.role==='owner')?`<div class="card" style="border-left:3px solid var(--accent-urgent);background:var(--accent-urgent-soft);padding:12px 14px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <div>
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:.07em;color:var(--accent-urgent);font-weight:700">⚠ Duplicate records detected</div>
      <div style="font-size:15px;font-weight:600;margin-top:2px">${dupeExtras} duplicate employee record${dupeExtras===1?'':'s'} (${dupeGroups.length} username${dupeGroups.length===1?'':'s'} appear more than once)</div>
      <div style="font-size:13px;color:var(--muted);margin-top:2px">Seed must have run twice. Click below to deactivate duplicates &mdash; the best record per username is kept (one with K40 ID + join date), the rest are flipped to <code>status: inactive</code> (reversible).</div>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="btn-primary" style="width:auto;font-size:13px;padding:6px 12px;margin-top:0" onclick="window.hrmDeactivateDuplicates()">Deactivate ${dupeExtras} duplicate${dupeExtras===1?'':'s'}</button>
    </div>
  </div>`:'';
  return`<div class="page-head">
    <div class="page-title"><span class="page-title-icon">${_icon('people',22)}</span> Employees</div>
    <div class="page-sub" title="Staff with no K40 device ID don't appear in attendance — typically co-founders/advisors who don't punch.">${subText}</div>
  </div>
  ${dupeBanner}
  ${banner}
  <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">
    <input id="emp-search" placeholder="Search name, username, designation…" oninput="window.hrmFilterEmployees()" value="${_empFilterQ}" style="flex:1;min-width:160px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface);outline:none">
    <select id="emp-dept" onchange="window.hrmFilterEmployees()" style="padding:8px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface);outline:none">
      <option value="">All departments</option>
      ${depts.map(d=>`<option value="${d}" ${_empFilterDept===d?'selected':''}>${d}</option>`).join('')}
    </select>
    <select id="emp-pay" onchange="window.hrmFilterEmployees()" style="padding:8px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface);outline:none">
      <option value="">All paygrades</option>
      ${paygrades.map(p=>`<option value="${p}" ${_empFilterPay===p?'selected':''}>${p}</option>`).join('')}
    </select>
    <button class="btn-primary" onclick="window.hrmAddEmployee()" style="font-size:14px;width:auto;padding:8px 16px;margin-top:0">+ Add Employee</button>
    ${_hrmAToolsHTML()}
  </div>
  <div id="emp-grid-wrap">${_renderEmpGrid()}</div>`;
}

function _renderEmpGrid(){
  let list=allEmployees.filter(e=>e.status!=='inactive');
  const q=(_empFilterQ||'').toLowerCase().trim();
  if(q)list=list.filter(e=>(e.name||'').toLowerCase().includes(q)||(e.username||'').toLowerCase().includes(q)||(e.designation||'').toLowerCase().includes(q));
  if(_empFilterDept)list=list.filter(e=>e.department===_empFilterDept);
  if(_empFilterPay)list=list.filter(e=>e.paygrade===_empFilterPay);
  if(_empFilterPending){
    const seed=_provisionalJoinDateValue();
    list=list.filter(e=>_isProvisionalJoinDate(e,seed));
  }
  list.sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  if(!list.length)return'<div class="empty">No employees match.</div>';
  const seed=_provisionalJoinDateValue();
  return`<div class="emp-grid">${list.map(e=>_empCardHTML(e,seed)).join('')}</div>`;
}

function _empCardHTML(e,seedDate){
  const pgClass=(e.paygrade||'').toLowerCase();
  const provisional=_isProvisionalJoinDate(e,seedDate);
  const join=(e.joinDate&&!provisional)?new Date(e.joinDate).toLocaleDateString('en-GB',{month:'short',year:'numeric'}):'—';
  const k40=String(e.k40UserId||'').trim();
  const k40Line=k40
    ?`K40 ID: ${k40}`
    :`K40 ID: <span style="display:inline-block;background:var(--soft);color:var(--muted);font-size:11px;font-weight:600;padding:2px 8px;border-radius:10px;letter-spacing:.04em" title="No K40 device ID — not tracked by attendance.">NOT TRACKED</span>`;
  const shiftStart=String(e.shiftStart||'').trim();
  const shiftEnd=String(e.shiftEnd||'').trim();
  const shiftLine=k40&&(shiftStart||shiftEnd)
    ?`<br>Shift: ${_hrmEsc(shiftStart||'default')}–${_hrmEsc(shiftEnd||'default')}`
    :'';
  return`<div class="emp-card">
    <div class="emp-row">
      <div>
        <div class="emp-name">${_hrmEsc(e.name||'—')}</div>
        <div class="emp-desg">${_hrmEsc(e.designation||'—')} · ${_hrmEsc(e.department||'—')}</div>
      </div>
      <span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(e.paygrade||'—')}</span>
    </div>
    <div class="emp-meta">
      Basic: <strong>${_hrmFmtPKR(e.basicSalary)}</strong><br>
      Joined: ${join}<br>
      ${k40Line}${shiftLine}
    </div>
    <div class="emp-actions">
      <button class="btn-outline" onclick="window.hrmViewEmployee(${_hrmJsArg(e._id)})">View Profile</button>
      <button class="btn-outline" onclick="window.hrmEditEmployee(${_hrmJsArg(e._id)})">Edit</button>
    </div>
  </div>`;
}

// Group active employees by username (case-insensitive). Returns groups with >1 entry.
function _hrmFindDuplicateEmployees(){
  const byUser={};
  for(const e of allEmployees){
    if(e.status==='inactive')continue;
    const key=String(e.username||'').trim().toLowerCase();
    if(!key)continue;
    (byUser[key]=byUser[key]||[]).push(e);
  }
  const groups=[];
  for(const[username,list]of Object.entries(byUser)){
    if(list.length>1)groups.push({username,list});
  }
  return groups;
}

// Pick the "keeper" from a duplicate group: prefer ones with k40UserId set,
// then with a real (non-provisional) joinDate, then the most recently updated.
function _hrmRankEmployeeForKeep(seedDate){
  return(a,b)=>{
    const ak=(a.k40UserId&&String(a.k40UserId).trim())?1:0;
    const bk=(b.k40UserId&&String(b.k40UserId).trim())?1:0;
    if(ak!==bk)return bk-ak;
    const aj=(a.joinDate&&!_isProvisionalJoinDate(a,seedDate))?1:0;
    const bj=(b.joinDate&&!_isProvisionalJoinDate(b,seedDate))?1:0;
    if(aj!==bj)return bj-aj;
    return(b.updatedAt||b.createdAt||0)-(a.updatedAt||a.createdAt||0);
  };
}

window.hrmDeactivateDuplicates=async function(){
  if(!session||session.role!=='owner'){showToast('Owners only.',true);return;}
  const groups=_hrmFindDuplicateEmployees();
  if(!groups.length){showToast('No duplicates found.');return;}
  const seedDate=_provisionalJoinDateValue();
  const rank=_hrmRankEmployeeForKeep(seedDate);
  const toDeactivate=[];
  for(const g of groups){
    const sorted=g.list.slice().sort(rank);
    for(let i=1;i<sorted.length;i++)toDeactivate.push(sorted[i]);
  }
  if(!confirm(`Deactivate ${toDeactivate.length} duplicate employee record${toDeactivate.length===1?'':'s'}?\n\nThe best record per username is kept; the rest are flipped to status: inactive (reversible — you can edit them later to re-activate).`))return;
  try{
    const batch=writeBatch(hdb);
    for(const e of toDeactivate){
      batch.update(doc(db,'employees',e._id),{status:'inactive',deactivatedReason:'duplicate cleanup',deactivatedAt:Date.now(),updatedAt:Date.now()});
      e.status='inactive';
    }
    await batch.commit();
    // Phase A: keep the staff directory in step (best effort, after the commit;
    // never awaited by the dedupe; ONE toast if any directory write failed).
    if(typeof sdSync==='function'){
      Promise.all(toDeactivate.map(e=>_hrmASdSync(e._id,e))).then(rs=>{
        const bad=rs.filter(r=>r&&r.ok===false);
        if(bad.length)_hrmASdFailToast('updated',bad[0],bad.length);
      });
    }
    await logActivity('Employees deduped',`${toDeactivate.length} duplicate record(s) deactivated`);
    showToast(`Deactivated ${toDeactivate.length} duplicate${toDeactivate.length===1?'':'s'} ✓`);
    const m=document.getElementById('main-content');
    if(m&&currentPage==='hrm-employees')m.innerHTML=renderHRMEmployeesPage();
  }catch(err){showToast('Dedupe failed: '+err.message,true);}
};

window.hrmFilterEmployees=function(){
  _empFilterQ=document.getElementById('emp-search')?.value||'';
  _empFilterDept=document.getElementById('emp-dept')?.value||'';
  _empFilterPay=document.getElementById('emp-pay')?.value||'';
  const wrap=document.getElementById('emp-grid-wrap');
  if(wrap)wrap.innerHTML=_renderEmpGrid();
};

window.hrmShowPendingJoin=function(){
  _empFilterPending=!_empFilterPending;
  const m=document.getElementById('main-content');
  if(m)m.innerHTML=renderHRMEmployeesPage();
};

window.hrmViewEmployee=function(id){
  _empViewingId=id;
  const e=allEmployees.find(x=>x._id===id);
  if(!e){showToast('Employee not found.',true);return;}
  const logs=allIncrementLogs.filter(l=>l.employeeId===id).sort((a,b)=>(b.effectiveFrom||'').localeCompare(a.effectiveFrom||''));
  const isOwner=session.role==='owner';
  const pgClass=(e.paygrade||'').toLowerCase();
  const back=document.createElement('div');
  back.className='hrm-modal-back';
  back.id='hrm-modal-back';
  back.onclick=ev=>{ if(ev.target===back)window.hrmCloseModal(); };
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
      <div>
        <h3>${_hrmEsc(e.name)}</h3>
        <div class="sub">${_hrmEsc(e.designation||'—')} · ${_hrmEsc(e.department||'—')} · <span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(e.paygrade||'—')}</span></div>
      </div>
      <button onclick="window.hrmCloseModal()" style="background:none;border:none;font-size:25px;cursor:pointer;color:var(--muted);line-height:1">×</button>
    </div>
    <div class="hrm-section-title">Personal</div>
    <div class="hrm-grid-2">
      <div class="hrm-kv"><span class="k">Username</span><span class="v">${_hrmEsc(e.username||'—')}</span></div>
      <div class="hrm-kv"><span class="k">Status</span><span class="v">${_hrmEsc(e.status||'active')}</span></div>
      <div class="hrm-kv"><span class="k">Phone</span><span class="v">${_hrmEsc(e.phone||'—')}</span></div>
      <div class="hrm-kv"><span class="k">CNIC</span><span class="v">${_hrmEsc(e.cnic||'—')}</span></div>
      <div class="hrm-kv"><span class="k">Address</span><span class="v">${_hrmEsc(e.address||'—')}</span></div>
      <div class="hrm-kv"><span class="k">Bank Account</span><span class="v">${_hrmEsc(e.bankAccount||'—')}</span></div>
      <div class="hrm-kv"><span class="k">K40 ID</span><span class="v">${_hrmEsc(e.k40UserId||'—')}</span></div>
      <div class="hrm-kv"><span class="k">Join Date</span><span class="v">${(e.joinDate&&!_isProvisionalJoinDate(e))?e.joinDate:'<em style="color:var(--muted);font-weight:500">— not set</em>'}</span></div>
    </div>
    <div class="hrm-section-title">Salary</div>
    <div class="hrm-grid-2">
      <div class="hrm-kv"><span class="k">Basic Salary</span><span class="v">${_hrmFmtPKR(e.basicSalary)}</span></div>
      <div class="hrm-kv"><span class="k">Advance Balance</span><span class="v">${_hrmFmtPKR(e.advanceBalance)}</span></div>
      <div class="hrm-kv"><span class="k">Loan Balance</span><span class="v">${_hrmFmtPKR(e.loanBalance)}</span></div>
      <div class="hrm-kv"><span class="k">Loan Monthly Ded.</span><span class="v">${_hrmFmtPKR(e.loanMonthlyDeduction)}</span></div>
      ${Number(e.purchasingDeduction)>0?`<div class="hrm-kv"><span class="k">Purchasing Ded. (retired)</span><span class="v">${_hrmFmtPKR(e.purchasingDeduction)}</span></div>`:''}
    </div>
    <div class="hrm-section-title">Pay structure</div>
    <div class="hrm-grid-2" id="emp-view-paystructure">
      <div class="hrm-kv"><span class="k">Pay Type</span><span class="v">${_payTypeOf(e)==='piece'?'Piece rate':_payTypeOf(e)==='piecesimple'?'Piece rate (pieces × price)':'Fixed salary'}</span></div>
      <div class="hrm-kv"><span class="k">Pay Cycle</span><span class="v">${HRM_PAY_CYCLES[_payCycleOf(e)].label}</span></div>
      <div class="hrm-kv"><span class="k">On payroll</span><span class="v">${_onPayrollOf(e)?'Yes':'No'}</span></div>
      <div class="hrm-kv"><span class="k">Grade</span><span class="v">${_hrmEsc(e.paygrade||'—')}</span></div>
      ${_payTypeOf(e)==='piece'?`<div class="hrm-kv"><span class="k">Reference income</span><span class="v">${typeof ppieceReferenceViewHTML==='function'?ppieceReferenceViewHTML(e):_HRM_REF_INCOME_NOTE}</span></div>`:''}
      ${_payTypeOf(e)==='piece'&&typeof ppieceAliasViewHTML==='function'?ppieceAliasViewHTML(e):''}
    </div>
    <div class="hrm-section-title">Increment History</div>
    <div>${logs.length?logs.map(_hrmIncLogRow).join(''):'<div class="empty" style="padding:14px">No increments recorded yet.</div>'}</div>
    ${e.notes?`<div class="hrm-section-title">Notes</div><div style="font-size:14px;color:var(--text);background:var(--surface-2);padding:10px;border-radius:8px;border:1px solid var(--border)">${_hrmEsc(e.notes)}</div>`:''}
    <div style="display:flex;gap:8px;margin-top:16px;justify-content:flex-end;flex-wrap:wrap">
      ${isOwner?`<button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.hrmShowAddIncrement(${_hrmJsArg(e._id)})">+ Add Increment</button>`:''}
      <button class="btn-outline" onclick="window.hrmEditEmployee(${_hrmJsArg(e._id)})">Edit</button>
      <button class="btn-outline" onclick="window.hrmCloseModal()">Close</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

function _hrmIncLogRow(l){
  const dir=l.incrementAmount>=0?'+':'';
  return`<div class="inc-log-row">
    <strong>${l.effectiveFrom||'—'}</strong> · ${_hrmEsc(l.type||'annual')} · ${_hrmFmtPKR(l.oldSalary)} → ${_hrmFmtPKR(l.newSalary)} (${dir}${_hrmFmtPKR(l.incrementAmount)} · ${dir}${(l.incrementPercent||0).toFixed(1)}%)
    <div style="margin-top:3px;color:var(--muted);font-size:12px">Approved by ${_hrmEsc(l.approvedBy||'—')}${l.reason?' · '+_hrmEsc(l.reason):''}${l.wasOverridden?' · <em>overridden</em>':''}</div>
  </div>`;
}

window.hrmCloseModal=function(){
  document.getElementById('hrm-modal-back')?.remove();
};

window.hrmAddEmployee=function(){
  if(!['owner','manager'].includes(session.role))return showToast('Owners and managers only.',true);
  _hrmShowEmployeeForm(null);
};

window.hrmEditEmployee=function(id){
  if(!['owner','manager'].includes(session.role))return showToast('Owners and managers only.',true);
  const e=allEmployees.find(x=>x._id===id);
  if(!e)return showToast('Employee not found.',true);
  _hrmShowEmployeeForm(e);
};

// ── Phase B: pay structure on the profile ──────────────────────────────
// What a stored employee document means when the new fields are absent (nothing is migrated): payType 'fixed',
// onPayroll true. The grade is READ-ONLY here: it is set from the salary bands when an employee is CREATED and is
// never part of an edit's payload (an edit must not wipe or silently change it). Nothing in Phase B uses it for money.
function _payTypeOf(e){return e&&(e.payType==='piece'||e.payType==='piecesimple')?e.payType:'fixed';}
function _onPayrollOf(e){return !(e&&e.onPayroll===false);}
const _HRM_GRADE_NOTE='Grade updates automatically from Phase C.';
// Phase C: the note once the policy module (js/payroll-policy.js) is loaded. Without it the Phase B wording stays.
const _HRM_GRADE_NOTE_C='Set automatically from the salary bands (Policy Engine).';
function _hrmGradeNoteText(){return typeof ppolTargetGrade==='function'?_HRM_GRADE_NOTE_C:_HRM_GRADE_NOTE;}
// Phase C: which grade a pay structure maps to, or null when js/payroll-policy.js is not loaded (then nothing here changes).
// `over` overlays what the form says (basicSalary, payType, status) on the stored record. `change` is true only for an ACTIVE
// person whose grade is not a stored-only one (basis 'stored': owners with no basic, piece rate without a reference income) and
// whose target differs from the stored grade. Pure: no write, no read.
function _hrmGradeTarget(empBase,over){
  if(typeof ppolTargetGrade!=='function'||typeof ppolPolicy!=='function')return null;
  try{
    const emp=Object.assign({},empBase||{},over||{});
    const t=ppolTargetGrade(emp,ppolPolicy(hrmPolicies||{}),typeof allPayslips!=='undefined'?allPayslips:[]);   // slips: a simple-piece person is judged on the average of their paid ones
    if(!t||typeof t.grade!=='string')return null;
    const kind=typeof t.basis==='string'?t.basis:((t.basis&&t.basis.kind)||'');
    const from=(empBase&&empBase.paygrade)||'';
    return{from,to:t.grade,basis:kind,change:!!t.grade&&kind!=='stored'&&emp.status!=='inactive'&&t.grade!==from};
  }catch(e){try{console.warn('grade target failed',e);}catch(_e){}return null;}
}
function _hrmGradeChangeText(g,why){
  if(!g||!g.change)return'';
  return`${g.from?`Grade will change ${g.from} → ${g.to}`:`Grade will be set to ${g.to}`} — this changes the loan limit and the staff discount.${why||''}`;
}
let _hrmFormEmpId='';        // the employee the open form edits ('' = a new one, which has no notice)
let _hrmGradeAck='';         // 'id|from>to' the person already saw on the first Save press; a second press with the same key saves
function _hrmFormGradeChange(){
  if(!_hrmFormEmpId)return null;
  const base=allEmployees.find(x=>x._id===_hrmFormEmpId);if(!base)return null;
  return _hrmGradeTarget(base,{basicSalary:Number(document.getElementById('ef-salary')?.value||0),payType:_payTypeOf({payType:document.getElementById('ef-paytype')?.value}),status:document.getElementById('ef-status')?.value||base.status});
}
// Repaints #ef-grade-change from the form as it stands. Any change of what it says drops an earlier "press again to confirm".
window.hrmGradeNotice=function(){
  const box=document.getElementById('ef-grade-change');if(!box)return;
  const g=_hrmFormGradeChange();
  const key=g&&g.change?_hrmFormEmpId+'|'+g.from+'>'+g.to:'';
  if(_hrmGradeAck&&_hrmGradeAck!==key){_hrmGradeAck='';const b=document.getElementById('ef-save');if(b)b.textContent='Save Changes';}
  box.textContent=_hrmGradeChangeText(g);
  box.style.display=g&&g.change?'':'none';
};
const _HRM_REF_INCOME_NOTE='Calculated from piece payslips - coming later';
// The notice text a form shows when it opens (a stored grade already out of step with the bands). '' = nothing to say.
function _hrmGradeInitial(e){return e?_hrmGradeChangeText(_hrmGradeTarget(e,{})):'';}
/* A person paid 'piecesimple' has no basic salary, so the bands cannot give a grade, and a purchase (staff discount) needs one. An OWNER can set it by hand on the employee form:
   P1 to P5, only for that pay type; it is written with basis 'manual' (grade, paygradeFrom, paygradeSetAt, paygradeSetBy) in the same save. '' = nothing to set. */
const HRM_MANUAL_GRADES=['P1','P2','P3','P4','P5'];
function _hrmManualGradeOwner(){return typeof _canProcessPayroll==='function'&&_canProcessPayroll();}
function _hrmManualGradeChoice(payType,stored){
  if(payType!=='piecesimple'||!_hrmManualGradeOwner())return'';
  const el=typeof document!=='undefined'?document.getElementById('ef-grade-manual'):null;
  const v=el?String(el.value||''):'';
  return HRM_MANUAL_GRADES.indexOf(v)>=0&&v!==String(stored||'')?v:'';
}
function _hrmManualGradeHTML(e,pt){
  if(!_hrmManualGradeOwner())return'';
  return`<div id="ef-grade-manual-wrap" style="${pt==='piecesimple'?'':'display:none;'}margin-top:8px"><label style="font-size:12px;color:var(--muted)">Set the grade by hand (owners only): a person paid by piece has no basic salary to work it out from</label>
        <select id="ef-grade-manual"><option value="">Keep as it is</option>${HRM_MANUAL_GRADES.map(g=>`<option value="${g}">${g}</option>`).join('')}</select></div>`;
}
function _hrmPayStructureFormHTML(e){
  const pt=_payTypeOf(e);
  return`<div class="hrm-section-title" id="ef-paystructure-title">Pay structure</div>
    <div class="hrm-grid-2" id="ef-paystructure">
      <div class="field"><label>Pay type</label>
        <select id="ef-paytype" onchange="window.hrmPayTypeChanged&&window.hrmPayTypeChanged()">${[['fixed','Fixed salary'],['piece','Piece rate (cutting masters, by gate pass)'],['piecesimple','Piece rate (pieces × price, typed on the payslip)']].map(([k,l])=>`<option value="${k}" ${pt===k?'selected':''}>${l}</option>`).join('')}</select>
      </div>
      <div class="field"><label>Pay Cycle</label>
        <select id="ef-paycycle">${Object.keys(HRM_PAY_CYCLES).map(k=>`<option value="${k}" ${_payCycleOf(e)===k?'selected':''}>${HRM_PAY_CYCLES[k].label}</option>`).join('')}</select>
      </div>
      <div class="field"><label>Grade</label>
        <div id="ef-grade" style="padding:8px 0;font-weight:600">${e?_hrmEsc(e.paygrade||'—'):'<em style="color:var(--muted);font-weight:500">set from the salary bands when created</em>'}</div>
        <div id="ef-grade-note" style="font-size:12px;color:var(--muted)">${_hrmGradeNoteText()}</div>
        <div id="ef-grade-change" role="status" style="${_hrmGradeInitial(e)?'':'display:none;'}font-size:12px;color:var(--accent-warning);background:var(--accent-warning-soft);padding:6px 8px;border-radius:6px;margin-top:6px">${_hrmEsc(_hrmGradeInitial(e))}</div>
        ${_hrmManualGradeHTML(e,pt)}
      </div>
      <div class="field"><label>On payroll</label>
        <label style="display:flex;align-items:center;gap:8px;font-weight:500"><input type="checkbox" id="ef-onpayroll" ${_onPayrollOf(e)?'checked':''}> Pay this person through payroll</label>
      </div>
      <div class="field" id="ef-refincome-wrap" style="${pt==='piece'?'':'display:none'}"><label>Reference income</label><div id="ef-refincome" style="font-size:13px;color:var(--muted)">${pt==='piece'?(typeof ppieceReferenceLineText==='function'?_hrmEsc(ppieceReferenceLineText(e)):_HRM_REF_INCOME_NOTE):''}</div></div>
      ${typeof ppieceProfileFormHTML==='function'?ppieceProfileFormHTML(e):''}
    </div>`;
}
window.hrmPayTypeChanged=function(){
  window.hrmGradeNotice();
  const mw=document.getElementById('ef-grade-manual-wrap'),pts=document.getElementById('ef-paytype');
  if(mw&&pts)mw.style.display=pts.value==='piecesimple'?'':'none';
  const sel=document.getElementById('ef-paytype'),wrap=document.getElementById('ef-refincome-wrap'),line=document.getElementById('ef-refincome');
  if(!sel||!wrap||!line)return;
  const piece=sel.value==='piece';
  wrap.style.display=piece?'':'none';
  line.textContent=piece?_HRM_REF_INCOME_NOTE:'';
  if(typeof ppieceProfileSync==='function')ppieceProfileSync(piece,_hrmFormEmpId);
};

function _hrmShowEmployeeForm(e){
  const isEdit=!!e;
  _hrmFormEmpId=e&&e._id?e._id:'';_hrmGradeAck='';_hrmFormBase=e?Object.assign({},e):null;
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';
  back.id='hrm-modal-back';
  back.onclick=ev=>{ if(ev.target===back)window.hrmCloseModal(); };
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()">
    <h3>${isEdit?'Edit Employee':'Add Employee'}</h3>
    <div class="sub">${isEdit?_hrmEsc(e.name):'New staff member'}</div>
    <div class="hrm-grid-2">
      <div class="field"><label>Full name *</label><input id="ef-name" value="${_hrmEsc(e?.name||'')}"></div>
      <div class="field"><label>Username *</label><input id="ef-username" value="${_hrmEsc(e?.username||'')}"></div>
      <div class="field"><label>Designation</label><input id="ef-designation" value="${_hrmEsc(e?.designation||'')}"></div>
      <div class="field"><label>Department</label>${typeof hshiftDeptSelectHTML==='function'?hshiftDeptSelectHTML(e?.department||'','ef-department',_hrmEsc):`<input id="ef-department" value="${_hrmEsc(e?.department||'')}">`}</div>
      <div class="field"><label>Basic Salary <span style="font-weight:400;color:var(--muted)">(monthly)</span></label><input id="ef-salary" type="number" value="${e?.basicSalary||0}" oninput="window.hrmGradeNotice()"></div>
      <div class="field"><label>Join Date</label><input id="ef-join" type="date" value="${e&&e.joinDate&&!_isProvisionalJoinDate(e)?e.joinDate:''}"></div>
      <div class="field"><label>K40 User ID</label><input id="ef-k40" value="${_hrmEsc(e?.k40UserId||'')}"></div>
      <div class="field"><label>Phone</label><input id="ef-phone" value="${_hrmEsc(e?.phone||'')}"></div>
      <div class="field"><label>Shift Start <span style="font-weight:400;color:var(--muted)">(blank → ${(hrmPolicies&&hrmPolicies.defaultShiftStart)||HRM_DEFAULT_POLICIES.defaultShiftStart})</span></label><input id="ef-shift-start" type="time" value="${e?.shiftStart||''}"></div>
      <div class="field"><label>Shift End <span style="font-weight:400;color:var(--muted)">(blank → ${(hrmPolicies&&hrmPolicies.defaultShiftEnd)||HRM_DEFAULT_POLICIES.defaultShiftEnd})</span></label><input id="ef-shift-end" type="time" value="${e?.shiftEnd||''}"></div>
      <div class="field"><label>CNIC</label><input id="ef-cnic" value="${_hrmEsc(e?.cnic||'')}"></div>
      <div class="field"><label>Bank Account</label><input id="ef-bank" value="${_hrmEsc(e?.bankAccount||'')}"></div>
      <div class="field"><label>Status</label>
        <select id="ef-status">${['active','inactive'].map(s=>`<option value="${s}" ${e?.status===s?'selected':''}>${s}</option>`).join('')}</select>
      </div>
      <div class="field"><label>Advance Balance</label><div id="ef-adv-ro" style="padding:8px 0;font-weight:600">${_hrmFmtPKR(e?.advanceBalance||0)}</div><div style="font-size:12px;color:var(--muted)">Set by approved advances (Advances page), not typed here.</div></div>
      <div class="field"><label>Loan Balance</label><div id="ef-loan-ro" style="padding:8px 0;font-weight:600">${_hrmFmtPKR(e?.loanBalance||0)}</div><div style="font-size:12px;color:var(--muted)">Set by loans (Loans page), not typed here.</div></div>
      <div class="field"><label>Loan Monthly Ded.</label><div id="ef-loanmd-ro" style="padding:8px 0;font-weight:600">${_hrmFmtPKR(e?.loanMonthlyDeduction||0)}</div><div style="font-size:12px;color:var(--muted)">Set by the loan (Loans page), not typed here.</div></div>
    </div>
    ${_hrmPayStructureFormHTML(e)}
    <div class="field" style="margin-top:8px"><label>Address</label><input id="ef-address" value="${_hrmEsc(e?.address||'')}"></div>
    <div class="field"><label>Notes</label><textarea id="ef-notes" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px">${_hrmEsc(e?.notes||'')}</textarea></div>
    <div style="display:flex;gap:8px;margin-top:16px;justify-content:space-between;align-items:center;flex-wrap:wrap">
      <div>${isEdit&&session.role==='owner'?`<button class="btn-outline" style="color:var(--accent-urgent);border-color:var(--accent-urgent);font-size:14px;width:auto;padding:8px 14px;margin-top:0" onclick="window.hrmDeleteEmployee(${_hrmJsArg(e._id)})">Delete employee</button>`:''}</div>
      <div style="display:flex;gap:8px">
        <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
        <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" id="ef-save" onclick="window.hrmSaveEmployee(${_hrmJsArg(e?._id||'')})">${isEdit?'Save Changes':'Create Employee'}</button>
      </div>
    </div>
  </div>`;
  document.body.appendChild(back);
  if(typeof ppieceProfileSync==='function'){const _ps=document.getElementById('ef-paytype');ppieceProfileSync(!!_ps&&_ps.value==='piece',_hrmFormEmpId);}
}

// Employee form checks (Ammar, 17 Dec 2026). Returns '' when the form is fine, else one plain-English sentence for the toast.
// A NEW record is checked in full. An EDIT checks only the fields the person changed, so an old record that already holds
// a bad value (a legacy join date, a short CNIC) can still be saved for something else.
function _hrmDigits(x){return String(x==null?'':x).replace(/\D/g,'');}
function _hrmEmployeeFormError(data,rawSalary,base,others){
  const isNew=!base;
  const changed=(f,norm)=>isNew||String(norm?norm(data[f]):data[f]==null?'':data[f]).trim()!==String(norm?norm(base[f]):base[f]==null?'':base[f]).trim();
  const raw=String(rawSalary==null?'':rawSalary).trim();
  if(changed('basicSalary')&&raw!==''&&(!/^\d+(\.\d+)?$/.test(raw)||!isFinite(Number(raw))))
    return/^-/.test(raw)?'Basic salary cannot be negative. Enter 0 or more.':'Basic salary must be a number, for example 35000.';
  if(data.joinDate&&changed('joinDate')){
    const j=data.joinDate;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(j)||isNaN(Date.parse(j+'T00:00:00Z')))return'Join date is not a real date. Pick it from the calendar.';
    if(j<'2000-01-01')return'Join date cannot be before 2000. Check the year.';
    const lim=new Date(Date.parse(_payTodayPkt()+'T00:00:00Z')+86400000).toISOString().slice(0,10);
    if(j>lim)return'Join date cannot be in the future. Check the date.';
  }
  if(data.cnic&&changed('cnic')){
    if(!/^(\d{5}-\d{7}-\d|\d{13})$/.test(data.cnic))return'CNIC must be 13 digits, like 12345-1234567-1.';
    const d=_hrmDigits(data.cnic),o=others.find(x=>_hrmDigits(x.cnic)===d);
    if(o)return`This CNIC already belongs to ${o.name||'another employee'}. Check the number.`;
  }
  if(data.k40UserId&&changed('k40UserId')){
    const o=others.find(x=>String(x.k40UserId==null?'':x.k40UserId).trim()===data.k40UserId);
    if(o)return`K40 ID ${data.k40UserId} is already used by ${o.name||'another employee'}. Each person needs their own.`;
  }
  return'';
}
function _hrmMaskLast4(x){const t=String(x==null?'':x).replace(/[^0-9A-Za-z]/g,'');return t?(t.length>4?'****'+t.slice(-4):'****'):'(none)';}
/* An edit writes ONLY the fields the person changed in the form (office check, Dec 2026): the page's copy can be hours old, and writing every field put back
   a salary, a bank account or a status somebody else had changed since. */
let _hrmFormBase=null;      // the record as the open form showed it when it was opened
let _hrmEmpSaving=false;    // a save is on its way: a second press does nothing
const _HRM_EMP_LABEL={name:'name',username:'username',designation:'designation',department:'department',basicSalary:'basic salary',joinDate:'join date',k40UserId:'K40 ID',shiftStart:'shift start',shiftEnd:'shift end',phone:'phone',cnic:'CNIC',
  bankAccount:'bank account',status:'status',address:'address',notes:'notes',payCycle:'pay cycle',payType:'pay type',onPayroll:'"on payroll" tick',cutMasterAlias:'cutting master name'};
// A stored field in the words of the form (absent = the default the form shows), so "the same" means the same on screen.
function _hrmEmpFieldNorm(f,emp){
  const x=emp?emp[f]:undefined;
  if(f==='basicSalary')return Number(x)||0;
  if(f==='payCycle')return _payCycleOf(emp||{});
  if(f==='payType')return _payTypeOf({payType:x});
  if(f==='onPayroll')return x!==false;
  if(f==='status')return x||'active';
  if(f==='joinDate')return emp&&x&&!_isProvisionalJoinDate(emp)?x:'';
  return String(x==null?'':x).trim();
}
function _hrmEmpChanges(data,base){
  const out={};
  Object.keys(data).forEach(f=>{if(f!=='updatedAt'&&_hrmEmpFieldNorm(f,data)!==_hrmEmpFieldNorm(f,base))out[f]=data[f];});
  return out;
}
// Who else has this username: {name,active} or null. The page's list first, then the server's (a second device, a page opened hours ago).
async function _hrmUsernameHolder(username,id){
  const u=username.toLowerCase(),same=x=>String(x.username||'').trim().toLowerCase()===u;
  const snap=await getDocs(query(collection(db,'employees'),where('username','==',username)));
  const all=allEmployees.filter(x=>x._id!==id&&same(x)).concat(snap.docs.filter(d=>d.id!==id).map(d=>d.data()));
  const o=all.find(x=>x.status!=='inactive')||all[0];
  return o?{name:o.name||'another employee',active:o.status!=='inactive'}:null;
}
window.hrmSaveEmployee=async function(id){
  if(!['owner','manager'].includes(session.role))return showToast('Owners and managers only.',true);
  if(_hrmEmpSaving)return;
  _hrmEmpSaving=true;
  const sb=document.getElementById('ef-save');if(sb)sb.disabled=true;
  try{await _hrmSaveEmployeeForm(id);}
  finally{_hrmEmpSaving=false;if(sb)sb.disabled=false;}
};
async function _hrmSaveEmployeeForm(id){
  const v=k=>document.getElementById(k)?.value?.trim()||'';
  const num=k=>Number(document.getElementById(k)?.value||0);
  const data={
    name:v('ef-name'),
    username:v('ef-username'),
    designation:v('ef-designation'),
    department:v('ef-department'),
    basicSalary:num('ef-salary'),
    joinDate:v('ef-join'),
    k40UserId:v('ef-k40'),
    shiftStart:v('ef-shift-start'),
    shiftEnd:v('ef-shift-end'),
    phone:v('ef-phone'),
    cnic:v('ef-cnic'),
    bankAccount:v('ef-bank'),
    status:v('ef-status')||'active',
    address:v('ef-address'),
    notes:v('ef-notes'),
    updatedAt:Date.now()
  };
  if(!data.name||!data.username)return showToast('Name and username are required.',true);
  const formBase=id?(_hrmFormBase&&_hrmFormBase._id===id?_hrmFormBase:allEmployees.find(x=>x._id===id)||null):null;
  const formErr=_hrmEmployeeFormError(data,document.getElementById('ef-salary')?.value,formBase,allEmployees.filter(x=>x._id!==id));
  if(formErr)return showToast(formErr,true);
  const payCycleEl=document.getElementById('ef-paycycle');
  if(payCycleEl)data.payCycle=_payCycleOf(payCycleEl.value);
  else if(!id)data.payCycle='monthly';
  // Phase B pay structure. payType: 'fixed' unless the select says 'piece'. onPayroll: the checkbox (an element that is
  // absent, or one that reports nothing, means "on payroll"). `paygrade` is NOT in an edit's payload (it would wipe the
  // stored grade); only a NEW employee gets one, from the salary bands (pcoreGradeFor, Phase B1), else ''.
  const ptEl=document.getElementById('ef-paytype');
  data.payType=_payTypeOf({payType:ptEl&&ptEl.value});
  const opEl=document.getElementById('ef-onpayroll');
  data.onPayroll=opEl?opEl.checked!==false:true;
  // Phase E: a piece person is paid weekly; only an OWNER's save may carry the cutting master name (js/piece-rates.js, owner-only fields)
  if(typeof ppieceProfilePayload==='function'){const _pp=ppieceProfilePayload(id);if(_pp&&_pp.error)return showToast(_pp.error,true);if(_pp&&_pp.data)Object.assign(data,_pp.data);}
  // Phase C (a build without js/payroll-policy.js behaves exactly as above). `loanMonthlyDeduction` and `purchasingDeduction`
  // are NOT in the payload of an edit: the form no longer has either input, and reading a missing input would write 0 over the
  // stored figure of every employee on every save. A NEW employee starts at 0 for both, as before.
  // advanceBalance and loanBalance are display-only in the form (audit fix, 16 Dec 2026): an edit never carries them (the stored figures stay), a NEW employee starts at 0.
  if(!id){data.loanMonthlyDeduction=0;data.purchasingDeduction=0;data.advanceBalance=0;data.loanBalance=0;}
  try{
    if(!formBase||_hrmEmpFieldNorm('username',formBase).toLowerCase()!==data.username.toLowerCase()){
      const o=await _hrmUsernameHolder(data.username,id);
      if(o&&o.active)return showToast(`The username "${data.username}" is already used by ${o.name}. Each person needs their own. Choose another.`,true);
      if(o&&!confirm(`The username "${data.username}" belonged to ${o.name}, who is inactive. Use it for ${data.name} anyway?`))return;
    }
    if(id){
      const changes=_hrmEmpChanges(data,formBase),fields=Object.keys(changes);
      // ONE transaction: the live record is read, compared with what the form showed, graded, and only then changed.
      const r=await runTransaction(hdb,async tx=>{
        const ref=doc(db,'employees',id),snap=await tx.get(ref);
        if(!snap.exists())return{gone:true};
        const live=Object.assign({},snap.data(),{_id:id});
        const clash=formBase?fields.filter(f=>_hrmEmpFieldNorm(f,live)!==_hrmEmpFieldNorm(f,formBase)&&_hrmEmpFieldNorm(f,live)!==_hrmEmpFieldNorm(f,data)):[];
        if(clash.length)return{live,clash};
        // The edit carries the grade fields ONLY when the bands say this person's grade differs from the stored one (never for
        // an inactive record, nor when the basis is 'stored'). The first Save press names the change in the form; the second,
        // with the same change on screen, saves it.
        const now=Date.now(),after=Object.assign({},live,changes),patch=Object.assign({},changes);
        const g=_hrmGradeTarget(live,{basicSalary:Number(after.basicSalary)||0,payType:_hrmEmpFieldNorm('payType',after),status:_hrmEmpFieldNorm('status',after)});
        const manual=_hrmManualGradeChoice(_hrmEmpFieldNorm('payType',after),live.paygrade);      // an owner's hand-set grade for a simple-piece person wins over the bands
        if(manual)Object.assign(patch,{paygrade:manual,paygradeBasis:'manual',paygradeFrom:live.paygrade||'',paygradeSetAt:now,paygradeSetBy:session.u});
        else if(g&&g.change){
          if(_hrmGradeAck!==id+'|'+g.from+'>'+g.to)return{live,ask:g};
          Object.assign(patch,{paygrade:g.to,paygradeBasis:g.basis,paygradeFrom:g.from,paygradeSetAt:now,paygradeSetBy:session.u});
        }
        if(!Object.keys(patch).length)return{live,same:true};
        patch.updatedAt=now;
        tx.update(ref,patch);
        return{live,patch,grade:manual?{from:live.paygrade||'',to:manual,basis:'manual'}:g&&g.change?g:null};
      });
      if(r.gone)return showToast('This employee record no longer exists. Nothing was saved. Reload the page.',true);
      const i=allEmployees.findIndex(e=>e._id===id),emp=Object.assign({},r.live,r.patch||{});
      if(i>=0)allEmployees[i]=emp;
      if(r.clash){
        // The form now knows the live value of these fields: pressing Save again is a clear choice to replace it.
        if(_hrmFormBase&&_hrmFormBase._id===id)r.clash.forEach(f=>{_hrmFormBase[f]=r.live[f];});
        const shown=f=>f==='basicSalary'?_hrmFmtPKR(r.live[f]):f==='onPayroll'?(r.live[f]===false?'off':'on'):String(_hrmEmpFieldNorm(f,r.live)||'(empty)');
        return showToast(`Not saved. While this form was open, someone else changed the ${r.clash.map(f=>`${_HRM_EMP_LABEL[f]||f} to ${shown(f)}`).join(', the ')}. Press Save again to use your own value, or Cancel to keep theirs.`,true);
      }
      if(r.ask){
        const g=r.ask;
        _hrmGradeAck=id+'|'+g.from+'>'+g.to;
        const box=document.getElementById('ef-grade-change');
        if(box){box.textContent=_hrmGradeChangeText(g,' Press "Confirm and save" to apply it.');box.style.display='';}
        const sb=document.getElementById('ef-save');if(sb)sb.textContent='Confirm and save';
        showToast(`Grade will change${g.from?` ${g.from} → ${g.to}`:` to ${g.to}`}. Press "Confirm and save" to apply it.`);
        return;
      }
      showToast(r.same?'Nothing was changed.':'Employee updated ✓');
      _hrmGradeAck='';
      if(r.grade){try{await logActivity('Grade changed',`${emp.name}: ${r.grade.from||'—'} → ${r.grade.to} (${'basicSalary' in changes?'salary edit':'employee edit'})`);}catch(_e){}}
      // Audit trail (17 Dec 2026): salary, bank account, CNIC and status edits from this form. logActivity records WHO. Grade is
      // logged just above; a salary INCREMENT has its own increment_logs row (hrmSubmitIncrement), a different path, so no overlap.
      // Bank account and CNIC are masked to the last 4. A failing log never fails the save.
      const lines=[],was=r.live;
      if('basicSalary' in changes)lines.push(['Employee salary changed',`${emp.name} (${id}): salary ${Number(was.basicSalary)||0} → ${emp.basicSalary}`]);
      if('bankAccount' in changes)lines.push(['Employee bank details changed',`${emp.name} (${id}): bank account ${_hrmMaskLast4(was.bankAccount)} → ${_hrmMaskLast4(emp.bankAccount)}`]);
      if('cnic' in changes)lines.push(['Employee CNIC changed',`${emp.name} (${id}): CNIC ${_hrmMaskLast4(was.cnic)} → ${_hrmMaskLast4(emp.cnic)}`]);
      if('status' in changes)lines.push(['Employee status changed',`${emp.name} (${id}): status ${was.status||'active'} → ${emp.status}`]);
      for(const [a,d] of lines){try{await logActivity(a,d);}catch(_e){console.warn('audit log failed',_e);}}
      // Phase A: directory mirror (also covers deactivate / reactivate, which are
      // status edits in this form). Fire-and-forget; a failure only toasts.
      if(typeof sdSync==='function')_hrmASdSync(id,emp).then(r=>_hrmASdFailToast('updated',r));
    } else {
      const g=_hrmGradeTarget({},{basicSalary:data.basicSalary,payType:data.payType,status:data.status});
      if(g){
        data.paygrade=g.to;
        if(g.to){data.paygradeBasis=g.basis;data.paygradeFrom='';data.paygradeSetAt=Date.now();data.paygradeSetBy=session.u;}
      }else if(typeof pcoreGradeFor==='function')data.paygrade=(pcoreGradeFor(data.basicSalary,(hrmPolicies&&hrmPolicies.paygrades)||HRM_DEFAULT_POLICIES.paygrades)||'');
      else data.paygrade='';
      const manualNew=_hrmManualGradeChoice(data.payType,'');
      if(manualNew){data.paygrade=manualNew;data.paygradeBasis='manual';data.paygradeFrom='';data.paygradeSetAt=Date.now();data.paygradeSetBy=session.u;}
      data.createdBy=session.name;
      data.createdAt=Date.now();
      const ref=doc(collection(db,'employees'));
      data.id=ref.id;
      await setDoc(ref,data);
      allEmployees.push({...data,_id:ref.id});
      showToast('Employee created ✓');
      if(typeof sdSync==='function')_hrmASdSync(ref.id,{...data,_id:ref.id}).then(r=>_hrmASdFailToast('updated',r));
    }
    window.hrmCloseModal();
    if(currentPage==='hrm-employees'){const w=document.getElementById('emp-grid-wrap');if(w)w.innerHTML=_renderEmpGrid();}
  }catch(e){showToast('Save failed: '+(typeof navigator!=='undefined'&&navigator.onLine===false?'there is no internet. Nothing was saved. Try again when the connection is back.':e.message),true);}
}

window.hrmDeleteEmployee=async function(id){
  if(!session||session.role!=='owner')return showToast('Owners only.',true);
  const e=allEmployees.find(x=>x._id===id);
  if(!e)return showToast('Employee not found.',true);
  const msg=`Permanently delete ${e.name}?\n\n` +
    `This removes the employee record from Firestore. Their historical attendance ` +
    `(keyed by K40 ID ${e.k40UserId||'—'}) and any payslips already issued will remain, ` +
    `but they'll disappear from the Employees list, payroll runs, and dashboards.\n\n` +
    `If you might rehire them, hit Cancel and just set Status → inactive instead.\n\n` +
    `Type DELETE in the next prompt to confirm.`;
  if(!confirm(msg))return;
  const typed=prompt(`To confirm deletion of ${e.name}, type DELETE`);
  if(typed!=='DELETE'){showToast('Deletion cancelled.');return;}
  try{
    await deleteDoc(doc(db,'employees',id));
    allEmployees=allEmployees.filter(x=>x._id!==id);
    // Phase A: remove the directory entry AFTER the employee doc is gone (the
    // rule only allows the delete once the employee no longer exists). Best effort.
    if(typeof sdRemove==='function')_hrmASdRemove(id).then(r=>{if(r&&r.ok===false){try{showToast(`Deleted. Staff directory entry not removed: ${r.error||r.code||'unknown error'}. Rebuild it from Employees ▸ Rebuild staff directory.`,true);}catch(_e){}}});
    await logActivity('Employee deleted',`${e.name} (${e.username})`);
    showToast(`${e.name} deleted ✓`);
    window.hrmCloseModal();
    if(currentPage==='hrm-employees'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderHRMEmployeesPage();}
  }catch(err){showToast('Delete failed: '+err.message,true);}
};

// Phase C: the "grade will change" line for an increment to `newSalary` ('' when js/payroll-policy.js is not loaded or nothing changes).
function _hrmIncGradeText(e,newSalary){
  const n=Number(newSalary);
  if(!e||!(n>0))return'';
  return _hrmGradeChangeText(_hrmGradeTarget(e,{basicSalary:n}));
}
window.hrmIncGradeNotice=function(empId){
  const box=document.getElementById('inc-grade-change');if(!box)return;
  const e=allEmployees.find(x=>x._id===empId);
  const t=_hrmIncGradeText(e,document.getElementById('inc-new')?.value);
  box.textContent=t;box.style.display=t?'':'none';
};
window.hrmShowAddIncrement=function(empId){
  if(session.role!=='owner')return showToast('Owners only.',true);
  const e=allEmployees.find(x=>x._id===empId);if(!e)return;
  const policies=hrmPolicies||HRM_DEFAULT_POLICIES;
  const pg=policies.paygrades?.[e.paygrade];
  const suggestedPct=pg?.incrementPercent||10;
  const suggestedAmt=Math.round((e.basicSalary||0)*suggestedPct/100);
  const suggestedNew=(e.basicSalary||0)+suggestedAmt;
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';
  back.id='hrm-modal-back';
  back.onclick=ev=>{ if(ev.target===back)window.hrmCloseModal(); };
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:520px">
    <h3>Add Increment — ${_hrmEsc(e.name)}</h3>
    <div class="sub">Current basic: <strong>${_hrmFmtPKR(e.basicSalary)}</strong> · Paygrade: <span class="paygrade-badge ${_hrmEsc((e.paygrade||'').toLowerCase())}">${_hrmEsc(e.paygrade||'—')}</span></div>
    <div class="field"><label>Increment Type</label>
      <select id="inc-type">${['annual','performance','promotion','probation'].map(t=>`<option value="${t}">${t.charAt(0).toUpperCase()+t.slice(1)}</option>`).join('')}</select>
    </div>
    <div class="field"><label>New Salary (PKR) *</label><input id="inc-new" type="number" value="${suggestedNew}" oninput="window.hrmIncGradeNotice(${_hrmJsArg(empId)})"></div>
    <div id="inc-grade-change" role="status" style="${_hrmIncGradeText(e,suggestedNew)?'':'display:none;'}font-size:12px;color:var(--accent-warning);background:var(--accent-warning-soft);padding:6px 8px;border-radius:6px;margin:6px 0">${_hrmEsc(_hrmIncGradeText(e,suggestedNew))}</div>
    <div style="font-size:13px;color:var(--muted);background:var(--surface-2);padding:8px;border-radius:6px;border:1px dashed var(--border);margin:6px 0">
      <strong>${_hrmEsc(e.paygrade)}</strong> recommended: <strong>+${suggestedPct}%</strong> = ${_hrmFmtPKR(suggestedAmt)} → ${_hrmFmtPKR(suggestedNew)} <em>(reference only)</em>
    </div>
    <div class="field"><label>Effective From</label><input id="inc-eff" type="date" value="${_payTodayPkt()}"></div>
    <div class="field"><label>Reason / Notes</label><textarea id="inc-reason" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div style="display:flex;gap:8px;margin-top:16px;justify-content:flex-end">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.hrmSubmitIncrement(${_hrmJsArg(empId)},${suggestedPct})">Submit Increment</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window.hrmSubmitIncrement=async function(empId,suggestedPct){
  if(session.role!=='owner')return showToast('Owners only.',true);
  const e=allEmployees.find(x=>x._id===empId);if(!e)return;
  const newSalary=Number(document.getElementById('inc-new')?.value||0);
  const type=document.getElementById('inc-type')?.value||'annual';
  const effectiveFrom=document.getElementById('inc-eff')?.value||_payTodayPkt();
  const reason=document.getElementById('inc-reason')?.value?.trim()||'';
  if(!newSalary||newSalary<=0)return showToast('Enter a valid new salary.',true);
  const oldSalary=e.basicSalary||0;
  const incrementAmount=newSalary-oldSalary;
  const incrementPercent=oldSalary?(incrementAmount/oldSalary*100):0;
  const wasOverridden=Math.abs(incrementPercent-suggestedPct)>0.5;
  try{
    const logRef=doc(collection(db,'increment_logs'));
    const log={
      id:logRef.id,
      employeeId:empId,
      employeeName:e.name,
      oldSalary,
      newSalary,
      incrementAmount,
      incrementPercent:Number(incrementPercent.toFixed(2)),
      paygrade:e.paygrade,
      paygradeSuggestedPercent:suggestedPct,
      wasOverridden,
      reason,
      approvedBy:session.name,
      approvedAt:Date.now(),
      effectiveFrom,
      type
    };
    await setDoc(logRef,log);
    // Phase C: when the new basic puts this person in another band, the grade moves in the SAME update (the modal showed it
    // before this press). Without js/payroll-policy.js the update is exactly {basicSalary, updatedAt}.
    const now=Date.now();
    const empPatch={basicSalary:newSalary,updatedAt:now};
    const gc=_hrmGradeTarget(e,{basicSalary:newSalary});
    const gradeMoves=!!(gc&&gc.change);
    if(gradeMoves){empPatch.paygrade=gc.to;empPatch.paygradeBasis=gc.basis;empPatch.paygradeFrom=gc.from;empPatch.paygradeSetAt=now;empPatch.paygradeSetBy=session.u;}
    await updateDoc(doc(db,'employees',empId),empPatch);
    const gradeBefore=e.paygrade||'';
    e.basicSalary=newSalary;
    if(gradeMoves)Object.assign(e,{paygrade:gc.to,paygradeBasis:gc.basis,paygradeFrom:gc.from,paygradeSetAt:now,paygradeSetBy:session.u});
    allIncrementLogs.push({...log,_id:logRef.id});
    await logActivity('Increment approved',`${e.name}: ${_hrmFmtPKR(oldSalary)} → ${_hrmFmtPKR(newSalary)}`);
    if(gradeMoves){
      try{await logActivity('Grade changed',`${e.name}: ${gradeBefore||'—'} → ${gc.to} (increment)`);}catch(_e){}
      // the directory mirror carries the grade; best effort, never rolls the increment back
      if(typeof sdSync==='function')_hrmASdSync(empId,e).then(r=>_hrmASdFailToast('updated',r));
    }
    showToast('Increment recorded ✓');
    window.hrmCloseModal();
    window.hrmViewEmployee(empId);
  }catch(err){showToast('Save failed: '+err.message,true);}
};

// ── HRM Session 2: Worker my-work HRM widget + Attendance page ──

// Resolve an employee's effective late cutoff on a day = (shift start) + late grace. The shift comes from resolveShift in
// js/hrm-shifts.js (the one place that decides it). Returns "HH:MM" or null when the global lateCutoffActive toggle is OFF.
// `dateStr` is the day of the punch ('YYYY-MM-DD'); it only matters once Shift Templates are switched on (shiftTemplatesFrom).
function _attLateCutoffFor(emp,dateStr,requests){
  const policies=hrmPolicies||HRM_DEFAULT_POLICIES;
  if(typeof hshiftLateCutoff==='function')return hshiftLateCutoff(emp,dateStr,policies,requests);
  // Only used when js/hrm-shifts.js did not load: exactly what the app did before shift templates existed.
  if(policies.lateCutoffActive===false)return null;
  const start=String((emp&&emp.shiftStart)||policies.defaultShiftStart||HRM_DEFAULT_POLICIES.defaultShiftStart).trim();
  if(!/^\d{2}:\d{2}$/.test(start))return null;
  const grace=Math.max(0,Number(policies.lateGraceMinutes!=null?policies.lateGraceMinutes:HRM_DEFAULT_POLICIES.lateGraceMinutes)||0);
  if(!grace)return start;
  const[h,m]=start.split(':').map(Number);
  const total=h*60+m+grace;
  const hh=String(Math.floor(total/60)%24).padStart(2,'0');
  const mm=String(total%60).padStart(2,'0');
  return`${hh}:${mm}`;
}
function _isLatePunch(p,emp,dateStr,requests){
  if(!p||!p.time)return false;
  const cut=_attLateCutoffFor(emp,dateStr,requests);
  return!!(cut&&p.time>cut);
}
function _attDateLabel(iso){
  if(!iso)return'';
  const d=new Date(iso+'T00:00:00');
  return d.toLocaleDateString('en-GB',{weekday:'long',day:'2-digit',month:'long',year:'numeric'});
}
function _attTodayDelta(iso){
  const today=_payTodayPkt();
  if(iso===today)return'Today';
  const a=new Date(iso+'T00:00:00'), b=new Date(today+'T00:00:00');
  const days=Math.round((b-a)/(1000*60*60*24));
  if(days===1)return'Yesterday';
  if(days>0)return`${days} days ago`;
  if(days===-1)return'Tomorrow';
  return`in ${-days} days`;
}
function _attMinutesBetween(start,end){
  if(!start||!end||end<=start)return 0;
  const[h1,m1]=start.split(':').map(Number),[h2,m2]=end.split(':').map(Number);
  return(h2*60+m2)-(h1*60+m1);
}
function _attHoursLabel(start,end){
  const mins=_attMinutesBetween(start,end);
  if(!mins)return'—';
  return`${Math.floor(mins/60)}h ${mins%60}m`;
}
function _attLateMinutes(time,emp,dateStr){
  if(!time)return 0;
  const cut=_attLateCutoffFor(emp,dateStr);
  if(!cut)return 0;
  return _attMinutesBetween(cut,time);
}
// How many lates make one absent day on `dateStr`: the lateCountBeforeAbsent policy once Shift Templates are switched on, 3 before
// (and when js/hrm-shifts.js is missing). Never below 1.
function _attLatesPerDay(policies,dateStr){
  if(typeof hshiftLateCount==='function'){
    const pol=policies||hrmPolicies||HRM_DEFAULT_POLICIES;
    // a payroll policy (pcorePolicy) carries none of the shift keys: they come from the loaded policies, so a payslip follows the same switch
    return hshiftLateCount(typeof hshiftPoliciesFor==='function'?hshiftPoliciesFor(pol):pol,dateStr);
  }
  return 3;
}
// Last day ('YYYY-MM-DD') of a 'YYYY-MM' month, or '' when it is not one.
function _attMonthEndDay(monthKey){
  const m=/^(\d{4})-(\d{2})$/.exec(String(monthKey||''));
  if(!m||Number(m[2])<1||Number(m[2])>12)return'';
  return`${m[1]}-${m[2]}-${String(new Date(Date.UTC(Number(m[1]),Number(m[2]),0)).getUTCDate()).padStart(2,'0')}`;
}
// Convert "HH:MM" / "HH:MM:SS" / ISO timestamp to 12-hour with AM/PM (e.g. "20:06" → "8:06 PM").
// Returns the input unchanged when it can't be parsed (so "—" / "" pass through).
function formatTime12hr(timeString){
  if(timeString==null)return'';
  const s=String(timeString).trim();
  if(!s||/[ap]m\b/i.test(s))return s;
  let h,m;
  const hm=s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if(hm){h=parseInt(hm[1],10);m=hm[2];}
  else{
    const d=new Date(s);
    if(isNaN(d.getTime()))return s;
    // Karachi (UTC+5, no DST) whatever the device's own zone. A stamp with a Z / offset is an instant: shift it to Karachi.
    // A stamp with no zone is the wall clock as written, so its own hour is the Karachi hour.
    if(/(Z|[+-]\d{2}:?\d{2})$/i.test(s)){const k=new Date(d.getTime()+5*3600000);h=k.getUTCHours();m=String(k.getUTCMinutes()).padStart(2,'0');}
    else{h=d.getHours();m=String(d.getMinutes()).padStart(2,'0');}
  }
  if(isNaN(h)||h<0||h>23)return s;
  const period=h>=12?'PM':'AM';
  let h12=h%12;if(h12===0)h12=12;
  return`${h12}:${m} ${period}`;
}

// Compose punches keyed by k40UserId from a snapshot of attendance/{date}
function _attPunchesByUser(dayData){
  const out={};
  if(!dayData)return out;
  Object.entries(dayData).forEach(([uid,punchMap])=>{
    const punches=Object.values(punchMap||{}).sort((a,b)=>(a.timestamp||'').localeCompare(b.timestamp||''));
    const firstIn=punches.find(p=>p.type==='in')||punches[0];
    const lastPunch=punches[punches.length-1];
    out[String(uid)]={punches,firstIn,lastPunch};
  });
  return out;
}

// ── Worker my-work HRM widget ──
function renderWorkerHRMWidget(){
  if(!session)return'';
  const emp=session.employee||(allEmployees.find(e=>e.username===session.u))||null;
  const greeting=_hrmGreetingTime();
  const nowStr=formatTime12hr(new Date().toISOString());
  const dateStr=new Date(Date.now()+5*3600000).toLocaleDateString('en-GB',{weekday:'short',day:'2-digit',month:'short',timeZone:'UTC'});
  const designation=(emp&&emp.designation)||session.title||'';
  const paygrade=(emp&&emp.paygrade)||session.paygrade||'';
  const pgClass=paygrade?paygrade.toLowerCase():'';
  const pgBadge=paygrade?`<span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(paygrade)}</span>`:'';
  const advance=(emp&&emp.advanceBalance)||0;
  const basic=(emp&&emp.basicSalary)||0;
  const advanceRow=advance>0?`<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);font-size:13px;color:var(--accent-urgent)">Advance balance: ${_hrmFmtPKR(advance)}</div>`:'';
  return`<div class="hrm-greeting" style="margin-bottom:16px">
    <div class="greeting-left" style="min-width:0">
      <div class="greeting-name">Good ${greeting}, ${_hrmEsc(session.name)} 👋</div>
      <div class="greeting-sub">${_hrmEsc(designation)}${pgBadge?' · '+pgBadge:''}</div>
    </div>
    <div style="text-align:right;color:rgba(255,255,255,.6);font-size:13px" id="wrk-clock">${nowStr}<br>${dateStr}</div>
  </div>
  <div class="wrk-hrm-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
    <div class="card" style="padding:16px">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:10px">Today · آج</div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px" id="wrk-att-row">
        <span class="pulse-dot" id="wrk-att-dot" style="display:none"></span>
        <span style="font-size:15px;font-weight:600;color:var(--accent-warning)" id="wrk-att-label">Loading…</span>
      </div>
      <div style="font-size:13px;color:var(--muted)" id="wrk-att-hours">Hours: —</div>
    </div>
    <div class="card" style="padding:16px">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:10px">This Month · اس مہینے</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;text-align:center">
        <div style="background:var(--accent-success-soft);border-radius:6px;padding:6px"><div style="font-size:19px;font-weight:700;color:var(--accent-success)" id="wrk-m-present">—</div><div style="font-size:11px;color:var(--muted)">Present</div></div>
        <div style="background:var(--accent-warning-soft);border-radius:6px;padding:6px"><div style="font-size:19px;font-weight:700;color:var(--accent-warning)" id="wrk-m-late">—</div><div style="font-size:11px;color:var(--muted)">Late</div></div>
        <div style="background:var(--accent-urgent-soft);border-radius:6px;padding:6px"><div style="font-size:19px;font-weight:700;color:var(--accent-urgent)" id="wrk-m-absent">—</div><div style="font-size:11px;color:var(--muted)">Absent</div></div>
      </div>
    </div>
  </div>
  <div class="card" style="padding:16px;margin-bottom:16px;border-left:3px solid #1A1A2E">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div>
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)">${hrmPolicies&&!_hrmPolicyFull()?'Basic Salary · بنیادی تنخواہ':'Estimated Salary · تخمینہ تنخواہ'}${emp&&_payCycleOf(emp)!=='monthly'?` <span id="wrk-est-cycle" style="text-transform:none;letter-spacing:0;font-weight:600">(monthly estimate)</span>`:''}</div>
        <div style="font-size:23px;font-weight:700;color:var(--text);margin-top:4px" id="wrk-est-salary">${emp?_hrmFmtPKR(basic):'—'}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:2px" id="wrk-est-breakdown">${emp?`Basic ${_hrmFmtPKR(basic)}`:''}</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:12px;color:var(--muted)">3 lates = 1 absent</div>
        <div id="wrk-late-badges" style="margin-top:4px"></div>
      </div>
    </div>
    <div id="wrk-advance-row">${advanceRow}</div>
    <div id="wrk-payslip-cue"></div>
  </div>
  <div id="wrk-notif-banner"></div>
  <div id="wrk-extra-cards"></div>`;
}

async function _populateWorkerHRMWidget(){
  if(!session||!document.getElementById('wrk-att-label'))return;   // the card is on My Work (workers) and on Me (everyone who has that page)
  const emp=session.employee||(allEmployees.find(e=>e.username===session.u))||null;
  if(!emp){ const lbl=document.getElementById('wrk-att-label'); if(lbl)lbl.textContent=hrmDataLoaded||hrmEmployeesLoadError?'No staff record for this login':'Loading employee profile…'; if(typeof _renderWorkerNotifBanner==='function')_renderWorkerNotifBanner(); return; }
  const k40=emp.k40UserId||session.k40UserId||'';
  if(!k40){
    const lbl=document.getElementById('wrk-att-label'); if(lbl){lbl.textContent='K40 ID not set';lbl.style.color='var(--accent-warning)';}
    return;
  }
  try{
    const att=await getMyAttendanceToday(k40);
    const dot=document.getElementById('wrk-att-dot');
    const lbl=document.getElementById('wrk-att-label');
    const hrs=document.getElementById('wrk-att-hours');
    if(att&&att.firstIn){
      if(dot)dot.style.display='inline-block';
      if(lbl){lbl.textContent=`Punched in at ${formatTime12hr(att.firstIn.time)||'—'}`;lbl.style.color='var(--accent-success)';}
      if(hrs){
        const start=att.firstIn.time||'';
        const end=att.lastPunch?.time||'';
        hrs.textContent=`Hours: ${_attHoursLabel(start,end)}`;
      }
    } else {
      if(dot)dot.style.display='none';
      if(lbl){lbl.textContent='Not punched yet';lbl.style.color='var(--accent-warning)';}
      if(hrs)hrs.textContent='Hours: —';
    }
    const m=await getMyMonthSummary(k40);
    const e1=document.getElementById('wrk-m-present');if(e1)e1.textContent=m.present;
    const e2=document.getElementById('wrk-m-late');if(e2)e2.textContent=m.late;
    const e3=document.getElementById('wrk-m-absent');if(e3)e3.textContent=m.absent;

    // The payslip's own figures so far, or, when they cannot be known here, the basic salary and nothing worked out from it
    const latesPerDay=_attLatesPerDay(hrmPolicies,_payTodayPkt());
    const advance=emp.advanceBalance||0;
    const est=await _hrmEstimate(emp,m),d=est&&est.doc;
    const eS=document.getElementById('wrk-est-salary');if(eS)eS.textContent=_hrmEstText(emp,est);
    const eB=document.getElementById('wrk-est-breakdown');
    if(eB){
      const parts=[`Basic ${_hrmFmtPKR(emp.basicSalary||0)}`];
      if(!est)parts[0]='Before deductions. Your payslip shows what is taken off.';
      if(_hrmPaidByPiece(emp))parts[0]='Your pay is the pieces cut x the price, typed on your payslip.';
      if(d){
        if(d.absentDeduction>0)parts.push(`− ${_hrmFmtPKR(d.absentDeduction)} (${d.effectiveAbsentDays}d)`);
        if(d.overtimePay>0)parts.push(`+ overtime ${_hrmFmtPKR(d.overtimePay)}`);
        if(d.advanceDeduction>0)parts.push(`− advance ${_hrmFmtPKR(d.advanceDeduction)}`);
        if(d.loanDeduction>0)parts.push(`− loan ${_hrmFmtPKR(d.loanDeduction)}`);
        if(d.purchasingDeduction>0)parts.push(`− purchases ${_hrmFmtPKR(d.purchasingDeduction)}`);
      }
      eB.textContent=parts.join(' ');
    }
    const badgeWrap=document.getElementById('wrk-late-badges');
    if(badgeWrap){
      const lc=m.late||0;
      const badges=[];
      if(lc>=Math.max(1,latesPerDay-1))badges.push(`<span style="display:inline-block;background:var(--accent-warning-soft);color:var(--accent-warning);font-size:11px;font-weight:600;padding:2px 8px;border-radius:10px;margin-top:4px">⚠ ${lc} lates this month</span>`);
      if(d&&d.lateAbsentEquivalent>0)badges.push(`<span style="display:inline-block;background:var(--accent-urgent-soft);color:var(--accent-urgent);font-size:11px;font-weight:600;padding:2px 8px;border-radius:10px;margin-top:4px;margin-left:4px">🔴 Absent deducted</span>`);
      badgeWrap.innerHTML=badges.join('');
    }
    const advRow=document.getElementById('wrk-advance-row');
    if(advRow)advRow.innerHTML=advance>0?`<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);font-size:13px;color:var(--accent-urgent)">Advance balance: ${_hrmFmtPKR(advance)}</div>`:'';
    // Last-month payslip cue
    const cue=document.getElementById('wrk-payslip-cue');
    if(cue&&payrollDataLoaded){
      const last=_myLastPayslip();
      if(last){
        const status=(last.status||'draft').toUpperCase();
        const badgeBg=last.status==='paid'?'var(--accent-success-soft)':'var(--accent-warning-soft)';
        const badgeFg=last.status==='paid'?'var(--accent-success)':'var(--accent-warning)';
        cue.innerHTML=`<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer" onclick="window.openPayslip(${_hrmJsArg(last._id)},${_hrmJsArg(last.employeeId)})">
          <div>
            <div style="font-size:13px;color:var(--muted)">${_paySlipPeriod(last).label} payslip available</div>
            <div style="font-size:15px;font-weight:700;color:var(--text)">${_hrmFmtPKR(last.netPayable)} <span style="font-size:11px;font-weight:600;background:${badgeBg};color:${badgeFg};padding:2px 8px;border-radius:8px;margin-left:6px">${status}</span></div>
          </div>
          <span style="font-size:19px;color:var(--muted)">›</span>
        </div>`;
      } else {
        cue.innerHTML='';
      }
    }
    // Rich cards: advance / loan / last payslip
    const extra=document.getElementById('wrk-extra-cards');
    if(extra){
      const cards=[];
      if((emp.advanceBalance||0)>0){
        cards.push(`<div class="card" style="padding:12px;margin-top:8px;border-left:3px solid var(--accent-urgent)">
          <div style="font-size:12px;text-transform:uppercase;color:var(--accent-urgent);letter-spacing:.06em">Advance Balance</div>
          <div style="font-size:19px;font-weight:700;margin-top:2px">${_hrmFmtPKR(emp.advanceBalance)}</div>
          <div id="wrk-adv-note" style="font-size:12px;color:var(--muted);margin-top:2px">Taken from your next payslip as it is processed</div>
        </div>`);
      }
      if((emp.loanBalance||0)>0){
        cards.push(`<div class="card" style="padding:12px;margin-top:8px;border-left:3px solid var(--accent-warning)">
          <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div><div style="font-size:12px;text-transform:uppercase;color:var(--accent-warning);letter-spacing:.06em">Loan Balance</div><div style="font-size:19px;font-weight:700;margin-top:2px">${_hrmFmtPKR(emp.loanBalance)}</div></div>
            <div id="wrk-loan-inst" style="text-align:right">${(emp.loanMonthlyDeduction||0)>0
              ?`<div style="font-size:12px;color:var(--muted)">Monthly</div><div style="font-size:14px;font-weight:600">${_hrmFmtPKR(emp.loanMonthlyDeduction)}</div>`
              :`<div style="font-size:12px;color:var(--muted)">Installment</div><div style="font-size:14px;font-weight:600">variable</div>`}</div>
          </div>
        </div>`);
      }
      if(typeof _myLastPayslip==='function'){
        const last=_myLastPayslip();
        if(last&&last.status==='paid'){
          cards.push(`<div class="card" style="padding:12px;margin-top:8px;cursor:pointer" onclick="window.openPayslip(${_hrmJsArg(last._id)},${_hrmJsArg(last.employeeId)})">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><div style="font-size:12px;text-transform:uppercase;color:var(--accent-success);letter-spacing:.06em">Last Payslip</div><div style="font-size:15px;font-weight:600;margin-top:2px">${_paySlipPeriod(last).label}</div><div style="font-size:12px;color:var(--muted);margin-top:2px">${_hrmFmtPKR(last.netPayable)} · Paid ${_hrmEsc(last.paidOn||'—')}</div></div><span style="color:var(--muted)">›</span></div>
          </div>`);
        }
      }
      extra.innerHTML=cards.join('');
    }
    // HRM notif banner (at top, above content)
    if(typeof _renderWorkerNotifBanner==='function')_renderWorkerNotifBanner();
  }catch(e){console.warn('worker HRM populate failed',e);}
}

// ── Attendance page ──
function renderAttendancePage(){
  if(!session||!['owner','manager'].includes(session.role)){
    return'<div class="empty">Owners and managers only.</div>';
  }
  const tabBtn=(id,label)=>`<button class="att-tab ${attendanceTab===id?'active':''}" onclick="window.attendanceSetTab(${_hrmJsArg(id)})" style="padding:8px 18px;border:1px solid var(--border);border-bottom:${attendanceTab===id?'2px solid #1A1A2E':'1px solid var(--border)'};background:${attendanceTab===id?'var(--surface)':'var(--surface-2)'};font-weight:${attendanceTab===id?'700':'500'};font-size:14px;cursor:pointer;font-family:inherit;color:${attendanceTab===id?'var(--text)':'var(--muted)'};border-radius:8px 8px 0 0;margin-right:4px">${label}</button>`;
  const tabs=`<div style="display:flex;border-bottom:1px solid var(--border);margin-bottom:16px;flex-wrap:wrap">${tabBtn('daily','Daily')}${tabBtn('monthly','Monthly')}</div>`;
  const activeStaff=allEmployees.filter(e=>e.status!=='inactive');
  const activeCount=activeStaff.length;
  const trackedCount=activeStaff.filter(e=>String(e.k40UserId||'').trim()).length;
  const subText=trackedCount===activeCount?`${trackedCount} tracked staff`:`${trackedCount} tracked · ${activeCount-trackedCount} not tracked`;
  const head=`<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px"><div><div class="page-title"><span class="page-title-icon">${_icon('clock',22)}</span> Attendance · حاضری</div><div class="page-sub" title="Staff with no K40 device ID are not tracked by the clock and don't appear in attendance.">${subText}</div></div>${typeof hcorrHeadButtonHTML==='function'?hcorrHeadButtonHTML():''}<div id="att-sync-pill" style="font-size:13px;color:var(--muted);padding:6px 10px;border:1px solid var(--border);border-radius:20px;background:var(--surface-2);display:flex;align-items:center;gap:6px;cursor:default" title="ZKTeco sync status">⏳ Sync: checking…</div></div>`;
  const body=attendanceTab==='monthly'?renderAttendanceMonthly():renderAttendanceDaily();
  return head+tabs+`<div id="att-body">${body}</div>`;
}

function renderAttendanceDaily(){
  const today=_payTodayPkt();
  const isToday=attendanceDate===today;
  return`<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;gap:8px;flex-wrap:wrap">
    <button onclick="window.attendancePrevDay()" class="btn-outline">← Previous</button>
    <div style="text-align:center;flex:1;min-width:140px">
      <div style="font-size:19px;font-weight:600">${_attDateLabel(attendanceDate)}</div>
      <div style="font-size:13px;color:var(--muted)">${_attTodayDelta(attendanceDate)}</div>
    </div>
    <button onclick="window.attendanceNextDay()" class="btn-outline" ${isToday?'disabled style="opacity:.4;cursor:not-allowed"':''}>Next →</button>
  </div>
  <div class="att-summary-strip" style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px" id="att-summary-strip">
    <div class="card" style="padding:16px;text-align:center"><div style="font-size:29px;font-weight:700;color:var(--accent-success)" id="att-tot-in">—</div><div style="font-size:12px;color:var(--muted);margin-top:4px">Punched IN</div></div>
    <div class="card" style="padding:16px;text-align:center"><div style="font-size:29px;font-weight:700;color:var(--accent-urgent)" id="att-tot-absent">—</div><div style="font-size:12px;color:var(--muted);margin-top:4px">Absent</div></div>
    <div class="card" style="padding:16px;text-align:center;background:var(--accent-warning-soft)"><div style="font-size:29px;font-weight:700;color:var(--accent-warning)" id="att-tot-late">—</div><div style="font-size:12px;color:var(--muted);margin-top:4px">Late Arrivals</div></div>
    <div class="card" style="padding:16px;text-align:center" title="Active employees with a K40 device ID. Only these are tracked by attendance."><div style="font-size:29px;font-weight:700;color:var(--text)">${allEmployees.filter(e=>e.status!=='inactive'&&String(e.k40UserId||'').trim()).length}</div><div style="font-size:12px;color:var(--muted);margin-top:4px">Tracked Staff</div></div>
  </div>
  <div class="section-title">Staff Presence</div>
  <div id="att-grid-wrap">${gvLoaderSection('Loading attendance')}</div>
  ${session.role==='owner'?`<div id="att-log-wrap" style="margin-top:20px"></div><div id="att-late-wrap" style="margin-top:16px"></div>`:''}`;
}

function _attendanceAfterRender(){
  if(currentPage!=='attendance')return;
  _attendanceSubscribeMeta();
  if(attendanceTab==='daily'){
    _attendanceSubscribeDaily(attendanceDate);
    _attendanceSubscribeLive();
  } else {
    _attendanceUnsubscribeDayAndLive();
    _renderAttendanceMonthly();
  }
}

function _attendanceUnsubscribeDayAndLive(){
  try{ if(_attLiveUnsub){const r=rtdbRef(rtdb,'attendance/live');rtdbOff(r);_attLiveUnsub=null;} }catch(_){}
  try{ if(_attDayUnsub){const r=rtdbRef(rtdb,`attendance/${_attDayUnsub}`);rtdbOff(r);_attDayUnsub=null;} }catch(_){}
}
function _attendanceUnsubscribeAll(){
  _attendanceUnsubscribeDayAndLive();
  try{ if(_attMetaUnsub){const r=rtdbRef(rtdb,'attendance/_meta');rtdbOff(r);_attMetaUnsub=false;} }catch(_){}
}

// Subscribe to /attendance/_meta — written by the ZKTeco sync script on every
// attempt (success or failure). Lets the page show "last synced N min ago"
// and surface errors when the script is alive but failing.
let _attMetaUnsub=false,_attMetaTickInt=null;
function _attendanceSubscribeMeta(){
  if(!_attMetaUnsub){
    const r=rtdbRef(rtdb,'attendance/_meta');
    rtdbOnValue(r,snap=>{
      const meta=snap.exists()?snap.val():null;
      _renderAttSyncPill(meta);
    });
    _attMetaUnsub=true;
  }
  // Tick every 30s so the "X min ago" stays current even without new pushes.
  if(_attMetaTickInt)clearInterval(_attMetaTickInt);
  _attMetaTickInt=setInterval(()=>{
    if(currentPage!=='attendance'){clearInterval(_attMetaTickInt);_attMetaTickInt=null;return;}
    rtdbGet(rtdbRef(rtdb,'attendance/_meta')).then(s=>_renderAttSyncPill(s.exists()?s.val():null)).catch(()=>{});
  },30000);
}

function _renderAttSyncPill(meta){
  const el=document.getElementById('att-sync-pill');
  if(!el)return;
  if(!meta||!meta.lastSyncAt){
    el.style.background='#FAEEDA';el.style.borderColor='#E5C07B';el.style.color='#854F0B';
    el.innerHTML='⚠️ Sync: never ran';
    el.title='No heartbeat from the ZKTeco sync script. Check the factory PC.';
    return;
  }
  const ageMin=(Date.now()-new Date(meta.lastSyncAt).getTime())/60000;
  const ago=ageMin<1?'just now':ageMin<60?`${Math.round(ageMin)}m ago`:ageMin<1440?`${Math.round(ageMin/60)}h ago`:`${Math.round(ageMin/1440)}d ago`;
  if(meta.lastSyncOk===false){
    el.style.background='#FBE7E9';el.style.borderColor='#E94560';el.style.color='#9B1B2D';
    el.innerHTML=`🔴 Sync error · ${ago}`;
    el.title=`Last error: ${meta.lastError||'(unknown)'}\nHost: ${meta.host||'?'}`;
  } else if(ageMin>5){
    el.style.background='#FAEEDA';el.style.borderColor='#E5C07B';el.style.color='#854F0B';
    el.innerHTML=`🟠 Sync stale · ${ago}`;
    el.title=`Sync hasn't run for ${ago}. Check the factory PC.\nHost: ${meta.host||'?'}`;
  } else {
    el.style.background='#EAF3DE';el.style.borderColor='#7FA85C';el.style.color='#3B6D11';
    el.innerHTML=`🟢 Sync OK · ${ago}`;
    el.title=`Last sync: ${new Date(new Date(meta.lastSyncAt).getTime()+5*3600000).toLocaleDateString('en-GB',{timeZone:'UTC'})+' '+formatTime12hr(new Date(meta.lastSyncAt).toISOString())}\nRecords: ${meta.recordsPushed||0}\nCursor: ${meta.cursor||'—'}\nHost: ${meta.host||'?'}`;
  }
}

// Manual attendance correction: the daily view and the owner dashboard hold the day's RTDB punches RAW (dailyAttendanceRaw) and show them with the day's active
// corrections laid over them (dailyAttendanceData, dailyCorrFlags: k40 id -> {present,unpaid,noJudge}). With no corrections for the day, dailyAttendanceData IS the raw object.
let dailyAttendanceRaw={},dailyAttendanceRawDate='',dailyCorrFlags={};
function _attSetDay(date,raw){
  dailyAttendanceRaw=raw;dailyAttendanceRawDate=date;
  _attApplyDayCorrections();
}
function _attApplyDayCorrections(){
  const v=typeof hcorrDayView==='function'?hcorrDayView(dailyAttendanceRawDate,dailyAttendanceRaw):{data:dailyAttendanceRaw,flags:{}};
  dailyAttendanceData=v.data;dailyCorrFlags=v.flags||{};
}
// The day's corrections were read (and there are some): show them on whichever view is up.
function _attDayCorrectionsArrived(date){
  if(dailyAttendanceRawDate!==date)return;
  _attApplyDayCorrections();
  if(currentPage==='attendance'&&attendanceTab==='daily'&&attendanceDate===date&&document.getElementById('att-grid-wrap'))_renderAttendanceDailyContent();
  if(currentPage==='dashboard'&&session&&session.role==='owner')_updateOwnerLiveKPIs();
}

function _attendanceSubscribeDaily(date){
  // Re-subscribe if date changed
  if(_attDayUnsub&&_attDayUnsub!==date){
    try{rtdbOff(rtdbRef(rtdb,`attendance/${_attDayUnsub}`));}catch(_){}
    _attDayUnsub=null;
  }
  if(_attDayUnsub===date){
    // Already subscribed (e.g. dashboard owner-KPI listener took it first).
    // The freshly rendered DOM is still on "Loading…" — render now from cache.
    if(currentPage==='attendance'&&attendanceTab==='daily')_renderAttendanceDailyContent();
    return;
  }
  const r=rtdbRef(rtdb,`attendance/${date}`);
  rtdbOnValue(r,snap=>{
    _attSetDay(date,snap.exists()?snap.val():{});
    if(currentPage==='attendance'&&attendanceTab==='daily')_renderAttendanceDailyContent();
  });
  _attDayUnsub=date;
  if(typeof hcorrEnsureDay==='function')hcorrEnsureDay(date,()=>_attDayCorrectionsArrived(date));
  if(typeof hleaveEnsureDay==='function')hleaveEnsureDay(date,()=>_attDayLeaveArrived(date));
}
// The day's approved leave was read (and there is some): repaint whichever view is up so the absent cards become "on leave".
function _attDayLeaveArrived(date){
  if(currentPage==='attendance'&&attendanceTab==='daily'&&attendanceDate===date&&document.getElementById('att-grid-wrap'))_renderAttendanceDailyContent();
}

function _attendanceSubscribeLive(){
  if(_attLiveUnsub){
    // Already subscribed — make sure the just-rendered attendance DOM gets the
    // cached live state (otherwise OUT statuses don't appear until next push).
    if(currentPage==='attendance'&&attendanceTab==='daily'&&attendanceDate===_payTodayPkt()){
      _renderAttendanceDailyContent();
    }
    return;
  }
  const r=rtdbRef(rtdb,'attendance/live');
  rtdbOnValue(r,snap=>{
    liveAttendanceData=snap.exists()?snap.val():{};
    // Re-render owner KPI cards on dashboard if we're there
    if(currentPage==='dashboard'&&session&&session.role==='owner'){_updateOwnerLiveKPIs();}
    // Re-render today's attendance (only useful if viewing today)
    if(currentPage==='attendance'&&attendanceTab==='daily'&&attendanceDate===_payTodayPkt()){
      _renderAttendanceDailyContent();
    }
  });
  _attLiveUnsub=true;
}

// True when `dateStr` is a weekly off for this person: the resolved shift says it is not a work day (Sunday by default).
function _attIsWeeklyOff(emp,dateStr){
  if(typeof hshiftResolve==='function'&&typeof _hshiftLoadedPolicies==='function')return hshiftResolve(emp,dateStr,_hshiftLoadedPolicies()).workDay===false;
  return new Date(dateStr+'T00:00:00').getDay()===0;
}

function _renderAttendanceDailyContent(){
  const punchesByUser=_attPunchesByUser(dailyAttendanceData);
  const today=_payTodayPkt();
  const isToday=attendanceDate===today;

  let totalIn=0,totalLate=0,totalAbsent=0;
  // Shift timings Phase 4: the name of the public holiday on this day ('' when it is not one)
  const holName=typeof hshiftHolidayName==='function'?hshiftHolidayName(attendanceDate):'';
  // Only show K40-tracked active employees. Co-founders/advisors without a
  // device ID don't punch in and shouldn't be flagged absent.
  const emps=allEmployees.slice().filter(e=>e.status!=='inactive'&&String(e.k40UserId||'').trim());
  const rows=emps.map(emp=>{
    const k40=String(emp.k40UserId).trim();
    const data=punchesByUser[k40];
    // Manual attendance correction: a day-level correction (present: machine down; unpaid) and whether any punch here was added or fixed by hand
    const cf=dailyCorrFlags&&dailyCorrFlags[k40]||null;
    // Weekly off: the resolved shift says this is not a work day (Sunday by default; a custom shift may differ). Never absent or late.
    const weeklyOff=!holName&&_attIsWeeklyOff(emp,attendanceDate);
    const offDay=!!holName||weeklyOff;
    let status='absent';
    if(data&&data.firstIn){
      status='in';
      if(!offDay&&_isLatePunch(data.firstIn,emp,attendanceDate))status='late';
      // If today and live data says they punched out, show 'out'
      if(isToday&&liveAttendanceData[k40]&&liveAttendanceData[k40].status==='out')status='out';
    }
    if(cf&&cf.unpaid)status='unpaid';
    else if(cf&&cf.present){if(status==='absent')status='present';else if(cf.noJudge&&status==='late')status='in';}
    if(status==='absent'&&offDay)status='holiday';      // nobody is absent on a public holiday or a weekly off (the card says which)
    // Leave management: a day with no punch on approved leave is "on leave", not absent (unpaid leave is still deducted by payroll like an absence)
    const lv=status==='absent'&&typeof hleaveDayEntry==='function'?hleaveDayEntry(emp._id,attendanceDate):null;
    if(lv)status='leave';
    if(status==='absent'||(status==='unpaid'&&!offDay))totalAbsent++;
    else if(status!=='holiday'&&status!=='unpaid'){totalIn++; if(status==='late')totalLate++;}
    // Shift timings Phase 2: this day's early leave / missing punch-out (null unless department shift templates are in force)
    const facts=cf&&(cf.unpaid||cf.noJudge)?null:(typeof hshiftDayFactsFor==='function'?hshiftDayFactsFor(emp,attendanceDate,data&&data.punches):null);
    const row={emp,data,status,facts,holiday:holName,weeklyOff};
    if(lv)row.leave=lv;
    if(cf||(data&&data.punches&&data.punches.some(p=>p&&p.corrected)))row.corrected=cf?'a day-level correction':'a punch was added or fixed by hand';
    return row;
  });
  if(typeof hshiftEnsureDayExcuses==='function')hshiftEnsureDayExcuses(attendanceDate);

  const order={in:0,present:0,late:1,out:2,holiday:3,leave:3,unpaid:4,absent:4};
  rows.sort((a,b)=>(order[a.status]-order[b.status])||(a.emp.name||'').localeCompare(b.emp.name||''));

  // Update summary cards
  const eIn=document.getElementById('att-tot-in');if(eIn)eIn.textContent=totalIn;
  const eL=document.getElementById('att-tot-late');if(eL)eL.textContent=totalLate;
  const eA=document.getElementById('att-tot-absent');if(eA)eA.textContent=totalAbsent;

  // Render staff grid
  const wrap=document.getElementById('att-grid-wrap');
  if(wrap){
    const holBanner=holName?(typeof hshiftHolidayBannerHTML==='function'?hshiftHolidayBannerHTML(holName):''):(rows.length&&rows.every(r=>r.weeklyOff)&&typeof hshiftWeeklyOffBannerHTML==='function'?hshiftWeeklyOffBannerHTML():'');
    wrap.innerHTML=holBanner+(rows.length?`<div class="attendance-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px">${rows.map(r=>_attEmpCardHTML(r)).join('')}</div>`:'<div class="empty">No employees configured.</div>');
  }

  if(session.role==='owner'){
    // Punch log table
    const allPunches=[];
    Object.entries(punchesByUser).forEach(([uid,d])=>{
      const emp=emps.find(e=>String(e.k40UserId)===String(uid));
      const empName=emp?emp.name:`User${uid}`;
      d.punches.forEach(p=>allPunches.push({...p,empName,k40:uid,_emp:emp||null}));
    });
    allPunches.sort((a,b)=>(b.timestamp||'').localeCompare(a.timestamp||''));
    const logWrap=document.getElementById('att-log-wrap');
    if(logWrap){
      logWrap.innerHTML=`<div class="card"><div class="card-title" style="padding:14px 16px 8px;font-weight:700">Punch Log · حاضری لاگ</div>
        <table class="punch-log-table" style="width:100%;border-collapse:collapse;font-size:14px">
          <thead><tr style="background:#1A1A2E;color:white">
            <th style="padding:10px;text-align:left">Time</th>
            <th style="padding:10px;text-align:left">Name</th>
            <th style="padding:10px;text-align:left">Type</th>
            <th style="padding:10px;text-align:left">Status</th>
          </tr></thead>
          <tbody>${allPunches.length?allPunches.map(p=>_attPunchRow(p,attendanceDate)).join(''):'<tr><td colspan="4" style="padding:14px;color:var(--muted);text-align:center">No punches yet on this day.</td></tr>'}</tbody>
        </table></div>`;
    }
    // Late list
    const lates=rows.filter(r=>r.status==='late');
    const lateWrap=document.getElementById('att-late-wrap');
    if(lateWrap){
      lateWrap.innerHTML=(lates.length?_attLateBlockHTML(lates):'')+(typeof hshiftDayOutBlockHTML==='function'?hshiftDayOutBlockHTML(rows):'');
    }
  }
}

function _attEmpCardHTML(row){
  const{emp,data,status}=row;
  const pgClass=(emp.paygrade||'').toLowerCase();
  const pgBadge=`<span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(emp.paygrade||'—')}</span>`;
  const corrChip=row.corrected&&typeof hcorrChipHTML==='function'?hcorrChipHTML(row.corrected):'';
  if(status==='unpaid'||status==='present'){      // a day corrected by hand with no punches to show (Manual attendance correction)
    return`<div class="card" style="padding:14px;border-left:3px solid ${status==='present'?'var(--accent-success)':'var(--border)'}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div style="min-width:0"><div style="font-weight:600;font-size:15px">${_hrmEsc(emp.name)}</div><div style="font-size:12px;color:var(--muted)">${_hrmEsc(emp.designation||'—')}</div></div>${pgBadge}</div>
      <div style="margin-top:10px;font-size:14px;font-weight:500">${status==='present'?'Present (machine down)':'Unpaid day'}${corrChip}</div>
    </div>`;
  }
  if(status==='leave'){      // approved leave (Leave management)
    return`<div class="card" style="padding:14px;border-left:3px solid var(--border);opacity:0.85">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div style="min-width:0"><div style="font-weight:600;font-size:15px">${_hrmEsc(emp.name)}</div><div style="font-size:12px;color:var(--muted)">${_hrmEsc(emp.designation||'—')}</div></div>${pgBadge}</div>
      <div style="margin-top:10px;font-size:14px;color:var(--muted)">On leave${typeof hleaveChipHTML==='function'?hleaveChipHTML(typeof hleaveEntryWords==='function'?hleaveEntryWords(row.leave):'On leave','approved'):''}</div>
    </div>`;
  }
  if(status==='holiday'){
    return`<div class="card" style="padding:14px;border-left:3px solid var(--border);opacity:0.75">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div style="min-width:0"><div style="font-weight:600;font-size:15px">${_hrmEsc(emp.name)}</div><div style="font-size:12px;color:var(--muted)">${_hrmEsc(emp.designation||'—')}</div></div>${pgBadge}</div>
      <div style="margin-top:10px;font-size:14px;color:var(--muted)">${row.holiday?(typeof hshiftHolidayChip==='function'?hshiftHolidayChip(row.holiday):'Public holiday'):(typeof hshiftWeeklyOffChip==='function'?hshiftWeeklyOffChip():'Weekly off')}</div>
    </div>`;
  }
  if(status==='absent'){
    return`<div class="card" style="padding:14px;border-left:3px solid var(--border);opacity:0.75">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div style="min-width:0"><div style="font-weight:600;font-size:15px">${_hrmEsc(emp.name)}</div><div style="font-size:12px;color:var(--muted)">${_hrmEsc(emp.designation||'—')}</div></div>${pgBadge}</div>
      <div style="margin-top:10px;font-size:14px;color:var(--muted)">Not punched</div>
    </div>`;
  }
  const firstIn=data.firstIn;
  const lastPunch=data.lastPunch;
  const start=firstIn?.time||'';
  const end=lastPunch?.time||'';
  const hours=_attHoursLabel(start,end);
  const isOut=status==='out';
  const isLate=status==='late';
  const borderColor=isLate?'var(--accent-warning)':(isOut?'#9CA3AF':'var(--accent-success)');
  const statusLabel=isLate?'LATE':(isOut?'OUT':'IN');
  const statusColor=isLate?'var(--accent-warning)':(isOut?'#555':'var(--accent-success)');
  const dot=isOut?'':`<span class="pulse-dot"></span>`;
  const lateBadge=isLate?`<span style="display:inline-block;background:var(--accent-warning-soft);color:var(--accent-warning);font-size:11px;font-weight:600;padding:2px 8px;border-radius:10px;margin-top:6px">LATE</span>`:'';
  return`<div class="card" style="padding:14px;border-left:3px solid ${borderColor}">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
      <div style="min-width:0"><div style="font-weight:600;font-size:15px">${_hrmEsc(emp.name)}</div><div style="font-size:12px;color:var(--muted)">${_hrmEsc(emp.designation||'—')}</div>${lateBadge}</div>
      ${pgBadge}
    </div>
    <div style="margin-top:10px;display:flex;align-items:center;gap:6px">${dot}<span style="font-size:14px;font-weight:500;color:${statusColor}">${statusLabel}</span><span style="font-size:13px;color:var(--muted)">${isOut?`out at ${formatTime12hr(end)}`:`since ${formatTime12hr(start)}`}</span>${corrChip}</div>
    <div style="font-size:13px;color:var(--muted);margin-top:4px">Hours: ${hours}</div>
    ${row.holiday&&typeof hshiftHolidayChip==='function'?'<div style="margin-top:6px">'+hshiftHolidayChip(row.holiday)+'</div>':''}
    ${row.facts&&typeof hshiftFactChips==='function'?hshiftFactChips(row.facts):''}
  </div>`;
}

function _attPunchRow(p,dateStr){
  const isIn=(p.type||'in').toLowerCase()==='in';
  const tint=isIn?'#F4FAEC':'#fff';
  const typeBg=isIn?'#EAF3DE':'#F0F0F0';
  const typeFg=isIn?'#3B6D11':'#555';
  const emp=p._emp||null;
  const lateLabel=(isIn&&_isLatePunch(p,emp,dateStr))?`<span style="background:var(--accent-warning-soft);color:var(--accent-warning);font-size:12px;font-weight:600;padding:2px 8px;border-radius:10px">LATE +${_attLateMinutes(p.time,emp,dateStr)}m</span>`:'<span style="color:var(--muted);font-size:13px">—</span>';
  return`<tr style="background:${tint};border-bottom:1px solid var(--border)">
    <td style="padding:10px;font-weight:600">${formatTime12hr(p.time)}${p.corrected&&typeof hcorrChipHTML==='function'?hcorrChipHTML(p.was?'replaces the recorded '+p.was:'added by hand'):''}</td>
    <td style="padding:10px">${_hrmEsc(p.empName||p.name||'—')}</td>
    <td style="padding:10px"><span style="background:${typeBg};color:${typeFg};padding:2px 10px;border-radius:10px;font-size:12px;font-weight:600">${isIn?'IN':'OUT'}</span></td>
    <td style="padding:10px">${lateLabel}</td>
  </tr>`;
}

function _attLateBlockHTML(lates){
  // Compute simple per-employee monthly late count from the cached month if available
  const monthByEmp=_attMonthSummary?_attMonthSummary.byEmp:null;
  const latesPerDay=_attLatesPerDay(hrmPolicies,attendanceDate);
  const items=lates.map(({emp,data})=>{
    const time=data.firstIn?.time||'';
    const lateMins=_attLateMinutes(time,emp,attendanceDate);
    const monthly=monthByEmp?(monthByEmp[emp._id]?.late||0):'—';
    const monthlyNum=typeof monthly==='number'?monthly:0;
    const warnAt=Math.max(1,latesPerDay-1);
    const badgeBg=monthlyNum>=latesPerDay?'var(--accent-urgent-soft)':(monthlyNum>=warnAt?'var(--accent-warning-soft)':'#F0F0F0');
    const badgeFg=monthlyNum>=latesPerDay?'var(--accent-urgent)':(monthlyNum>=warnAt?'var(--accent-warning)':'#555');
    const triggered=monthlyNum>=latesPerDay?' 🔴 Absent triggered':'';
    return`<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid var(--border);gap:10px;flex-wrap:wrap">
      <div style="min-width:0"><div style="font-weight:600">${_hrmEsc(emp.name)}</div><div style="font-size:13px;color:var(--muted)">${_hrmEsc(emp.designation||'—')}</div></div>
      <div style="text-align:right"><div style="color:var(--accent-warning);font-weight:600">Arrived ${formatTime12hr(time)}</div><div style="font-size:13px;color:var(--muted)">Late by ${lateMins} mins</div></div>
      <span style="background:${badgeBg};color:${badgeFg};padding:3px 10px;border-radius:10px;font-size:12px;font-weight:600">${monthly} lates this month${triggered}</span>
    </div>`;
  }).join('');
  return`<div class="card" style="border:1px solid #EF9F27;padding:0">
    <div class="card-title" style="color:var(--accent-warning);padding:14px 16px 6px;font-weight:700">⚠ Late Arrivals · دیر سے آنے والے</div>
    ${items}
  </div>`;
}

// ── Monthly view ──
function renderAttendanceMonthly(){
  const months=[];
  const[nowY,nowM]=_payTodayPkt().split('-').map(Number);   // Karachi month
  for(let i=0;i<12;i++){
    const d=new Date(nowY,nowM-1-i,1);
    const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
    const lbl=d.toLocaleDateString('en-GB',{month:'long',year:'numeric'});
    months.push({key,lbl});
  }
  const selectHTML=`<select id="att-month-pick" onchange="window.attendanceSetMonth(this.value)" style="padding:8px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface);outline:none">${months.map(m=>`<option value="${m.key}" ${m.key===attendanceMonth?'selected':''}>${m.lbl}</option>`).join('')}</select>`;
  return`<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;gap:8px;flex-wrap:wrap">
    <div style="display:flex;align-items:center;gap:10px">
      <span style="font-size:14px;color:var(--muted)">Month:</span>${selectHTML}
    </div>
    <div style="font-size:13px;color:var(--muted)">Late→Absent rule: 3 lates count as 1 absent</div>
  </div>
  <div id="att-month-wrap">${gvLoaderSection('Loading monthly attendance')}</div>`;
}

async function _renderAttendanceMonthly(){
  const wrap=document.getElementById('att-month-wrap');
  if(wrap)wrap.innerHTML=gvLoaderSection('Loading monthly attendance');
  const summary=await _computeMonthlyAttendance(attendanceMonth);
  _attMonthSummary=summary;
  const policies=hrmPolicies||HRM_DEFAULT_POLICIES;
  const wd=policies.workingDaysPerMonth||26;
  const latesPerDay=_attLatesPerDay(policies,_attMonthEndDay(attendanceMonth));
  const rows=allEmployees.slice().filter(e=>e.status!=='inactive'&&String(e.k40UserId||'').trim()).map(e=>{
    const s=summary.byEmp[e._id]||{present:0,late:0,absent:0};
    // a grade at or above otMinGrade is exempt from these deductions when managerialExemptFromDeductions is on (Phase 3)
    const exemptDed=typeof hshiftExemptFromDeductions==='function'&&hshiftExemptFromDeductions(e,policies,_attMonthEndDay(attendanceMonth));
    const lateAbsentEquiv=exemptDed?0:Math.floor((s.late||0)/latesPerDay);
    // early leaves and missing punch-outs (zero, and no columns, unless department shift templates are in force)
    const emq0=typeof hshiftEarlyMissingEq==='function'?hshiftEarlyMissingEq(s,policies,_attMonthEndDay(attendanceMonth)):{earlyEq:0,missingOutEq:0,has:false};
    const emq=exemptDed?Object.assign({},emq0,{earlyEq:0,missingOutEq:0}):emq0;
    const totalDeductDays=(s.absent||0)+lateAbsentEquiv+emq.earlyEq+emq.missingOutEq;
    const dailyRate=(e.basicSalary||0)/wd;
    const deduction=Math.round(totalDeductDays*dailyRate);
    const advance=e.advanceBalance||0;
    const loanDed=e.loanMonthlyDeduction||0;
    const netEst=_hrmPaidByPiece(e)?null:Math.max(0,Math.round((e.basicSalary||0)-deduction-advance-loanDed));      // null = paid by piece: no estimate
    let rowBg='';
    if((s.absent||0)>3)rowBg='background:var(--accent-urgent-soft)';
    else if((s.late||0)>=Math.max(1,latesPerDay-1))rowBg='background:var(--accent-warning-soft)';
    return{e,s,lateAbsentEquiv,emq,totalDeductDays,deduction,netEst,rowBg};
  }).sort((a,b)=>(a.e.name||'').localeCompare(b.e.name||''));

  const showEm=rows.some(r=>r.emq&&r.emq.has);
  // Shift timings Phase 4: the public holidays of this month (only while templates are in force on them)
  const holNote=typeof hshiftHolidayMonthNote==='function'?hshiftHolidayMonthNote(attendanceMonth):'';
  const html=holNote+`<div class="card" style="padding:0;overflow:auto">
    <table class="att-month-table" style="width:100%;border-collapse:collapse;font-size:14px;min-width:${showEm?'960':'720'}px">
      <thead><tr style="background:#1A1A2E;color:white">
        <th style="padding:10px;text-align:left">Employee</th>
        <th style="padding:10px;text-align:center">Grade</th>
        <th style="padding:10px;text-align:center">Present</th>
        <th style="padding:10px;text-align:center">Late</th>
        <th style="padding:10px;text-align:center">Late→Absent</th>
        ${showEm?'<th style="padding:10px;text-align:center">Early leaves</th><th style="padding:10px;text-align:center">No punch-out</th><th style="padding:10px;text-align:center">Early + no punch-out→Absent</th>':''}
        <th style="padding:10px;text-align:center">Absent</th>
        <th style="padding:10px;text-align:center">Deduction</th>
        <th style="padding:10px;text-align:center">Net Est.</th>
      </tr></thead>
      <tbody>${rows.map(r=>{
        const pgClass=(r.e.paygrade||'').toLowerCase();
        return`<tr style="${r.rowBg};border-bottom:1px solid var(--border)">
          <td style="padding:10px"><div style="font-weight:600">${_hrmEsc(r.e.name)}</div><div style="font-size:12px;color:var(--muted)">${_hrmEsc(r.e.designation||'—')}</div></td>
          <td style="padding:10px;text-align:center"><span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(r.e.paygrade||'—')}</span></td>
          <td style="padding:10px;text-align:center;font-weight:600;color:var(--accent-success)">${r.s.present}${Array.isArray(r.s.corrDays)&&r.s.corrDays.length&&typeof hcorrChipHTML==='function'?hcorrChipHTML(r.s.corrDays.length+(r.s.corrDays.length===1?' day':' days')+' corrected by hand: '+r.s.corrDays.map(x=>x.d).join(', ')):''}</td>
          <td style="padding:10px;text-align:center;color:var(--accent-warning)">${r.s.late}</td>
          <td style="padding:10px;text-align:center;color:var(--accent-warning)">${r.lateAbsentEquiv}</td>
          ${showEm?`<td style="padding:10px;text-align:center;color:var(--accent-warning)">${r.s.early||0}</td><td style="padding:10px;text-align:center;color:var(--accent-warning)">${r.s.missingOut||0}</td><td style="padding:10px;text-align:center;color:var(--accent-warning)">${r.emq.earlyEq+r.emq.missingOutEq}</td>`:''}
          <td style="padding:10px;text-align:center;color:var(--accent-urgent)">${r.s.absent}${Array.isArray(r.s.leaveDays)&&r.s.leaveDays.length&&typeof hleaveChipHTML==='function'?hleaveChipHTML(r.s.leaveDays.map(x=>x.d+' '+x.t+(x.half?' (half day)':'')+(x.auto?' (taken automatically)':'')+(x.worked?' (worked)':'')).join(', '),'leave '+r.s.leaveDays.length):''}</td>
          <td style="padding:10px;text-align:center">${_hrmFmtPKR(r.deduction)}</td>
          <td style="padding:10px;text-align:center;font-weight:700">${r.netEst===null?HRM_PAID_BY_PIECE:_hrmFmtPKR(r.netEst)}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>
  </div>${showEm&&typeof hshiftOutListHTML==='function'?`<div class="card" id="att-out-card" style="padding:14px;margin-top:12px"><div style="font-weight:600;font-size:15px;margin-bottom:4px">Missing punch-outs and early leaves</div>${typeof hshiftReportNote==='function'?hshiftReportNote(summary,_attMonthEndDay(attendanceMonth)):''}${hshiftOutListHTML(summary,allEmployees.filter(e=>e.status!=='inactive'&&String(e.k40UserId||'').trim()))}</div>`:''}`;
  if(wrap)wrap.innerHTML=html;
}

// Attendance for ANY run of days (Dec 2026, pay cycles). startDay/endDay are
// 'YYYY-MM-DD' keys, inclusive. opts.today (a day key, optional) bounds the
// end to today so a future day is never read or counted; today itself is
// counted exactly as the monthly view has always counted it (someone who has
// not punched yet is absent). opts.tag/opts.label only change the console
// diagnostic. Besides the per-employee counts it reports which working days
// (Mon–Sat, before today) nobody tracked punched at all — the payroll page
// warns about those, because every tracked employee is counted absent on
// them (an outage, a holiday, or the days before the clock existed).
async function _computeAttendanceRange(startDay,endDay,opts){
  opts=opts||{};
  let lastDay=endDay;
  if(opts.today&&lastDay>opts.today)lastDay=opts.today;
  const byEmp={};
  allEmployees.forEach(e=>{ byEmp[e._id]={present:0,late:0,absent:0}; });
  // Shift timings Phase 2: early leaves and missing punch-outs, only while department shift templates are in force somewhere in the range
  // (off: byEmp is exactly what it always was). Excuses are read once for the range; a read that failed marks every person
  // (excusesUnread), and nothing is then charged for these two (a day that might be excused is never charged).
  const spol=typeof hshiftPolicy==='function'&&typeof hshiftDayFacts==='function'?hshiftPolicy(hrmPolicies||HRM_DEFAULT_POLICIES):null;
  const tallyOn=!!(spol&&hshiftActiveOn(spol,lastDay));
  // Shift timings Phase 3: overtime days, only while overtime is in force somewhere in the range (otherwise no key is added to anyone's tally)
  const otOn=!!(tallyOn&&typeof hshiftComputeOt==='function'&&hshiftOtActiveOn(spol,lastDay));
  let excuseMap={},excusesUnread=false;

  // Leave rules v2: while leave is in force with auto-deduct on (from leaveFrom), an absence with no request comes off Annual, then Casual instead of being docked. That needs the
  // person's WHOLE leave year, so the days from the start of that leave year up to the range are read and walked too (into a scratch tally: they count for nothing else).
  // With leave off, or auto-deduct off, or before leaveFrom, autoOn is false and nothing below differs from before.
  const lpol=typeof hleavePolicy==='function'&&typeof hleaveActiveOn==='function'?hleavePolicy(hrmPolicies||HRM_DEFAULT_POLICIES):null;
  const autoOn=!!(lpol&&typeof hleaveAutoOn==='function'&&typeof hleaveDeriveAuto==='function'&&typeof hleaveLoadAutoCtx==='function'&&hleaveAutoOn(lpol,lastDay));
  const loopFrom=autoOn&&hleaveAutoFromDay(lpol,startDay)<startDay?hleaveAutoFromDay(lpol,startDay):startDay;
  // Read each day in parallel via .get (one network call per day)
  const days=[],allDays=[];
  if(!isNaN(_payDayNum(startDay))&&!isNaN(_payDayNum(lastDay))){
    for(let d=loopFrom,n=0;d<=lastDay&&n<400;d=_payAddDays(d,1),n++){allDays.push(d);if(d>=startDay)days.push(d);}
  }
  // A day whose read FAILED looks exactly like a day nobody punched (the snapshot is null either way), so the failures are
  // recorded: the payroll page says "could not be read" instead of blaming a holiday, and the result is never cached.
  const failedDays=[];
  const snaps=await Promise.all(allDays.map(date=>rtdbGet(rtdbRef(rtdb,`attendance/${date}`)).catch(()=>{failedDays.push(date);return null;})));
  // a day BEFORE the range that could not be read may have been an absence: the figures are then unknown, so every day of the range is recorded as unread (fails closed)
  if(autoOn&&failedDays.some(d=>d<startDay))days.forEach(d=>{if(failedDays.indexOf(d)<0)failedDays.push(d);});
  failedDays.sort();
  // Manual attendance correction: the range's corrections, read once (one range query). A read that failed FAILS CLOSED: every day of the range is recorded
  // as unread (failedDays, which already keeps a payslip from being approved and a past month from being cached) and correctionsUnread says why.
  let corrMap={},correctionsUnread=false;
  if(typeof hcorrLoad==='function'){
    const cr=await hcorrLoad(loopFrom,lastDay);
    if(cr.unread){
      correctionsUnread=true;
      days.forEach(d=>{if(failedDays.indexOf(d)<0)failedDays.push(d);});
      failedDays.sort();
    }else corrMap=cr.map;
  }
  const hasCorr=Object.keys(corrMap).length>0;
  // Leave management: the range's APPROVED leave, read once, and only while leave is switched on (leaveActive, from leaveFrom). A read that failed FAILS CLOSED like the
  // corrections above: every day is recorded as unread (so no payslip is approved on it) and leaveUnread says why. With leave off nothing is read and nothing changes.
  let leaveMap={},leaveUnread=false;
  let autoCtx=null;
  if(lpol&&typeof hleaveLoad==='function'&&hleaveActiveOn(lpol,lastDay)){
    const lr=await hleaveLoad(loopFrom,lastDay);
    if(lr.unread){
      leaveUnread=true;
      days.forEach(d=>{if(failedDays.indexOf(d)<0)failedDays.push(d);});
      failedDays.sort();
    }else leaveMap=lr.map;
  }
  if(autoOn&&!leaveUnread){
    const ac=await hleaveLoadAutoCtx(loopFrom);   // every request (any status) and every reversal of the leave year, not only the range
    if(ac.unread){
      leaveUnread=true;
      days.forEach(d=>{if(failedDays.indexOf(d)<0)failedDays.push(d);});
      failedDays.sort();
    }else autoCtx=ac;
  }
  const hasLeave=Object.keys(leaveMap).length>0;
  // Shift requests: an APPROVED request changes a person's shift for the days it covers, so late, early leave, missing punch-out and overtime in this range use it
  // (only while templates are in force). Read once for the range and PASSED to every shift call below, never taken from a session copy. A read that failed FAILS
  // CLOSED like the corrections above: no override is applied, every day is recorded as unread (failedDays) and shiftRequestsUnread says why. A server refusal
  // (the rules are not published yet, so no request can exist) is not a failure: nothing is read and nothing changes.
  let srq=[],shiftRequestsUnread=false;
  if(tallyOn&&typeof hshiftLoadShiftRequests==='function'){
    const sr=await hshiftLoadShiftRequests(startDay,lastDay);
    if(sr.unread){
      shiftRequestsUnread=true;
      days.forEach(d=>{if(failedDays.indexOf(d)<0)failedDays.push(d);});
      failedDays.sort();
    }else srq=sr.rows;
  }
  if(tallyOn){
    const ex=await hshiftLoadExcuses(startDay,lastDay);
    excuseMap=ex.map;excusesUnread=ex.unread;
    allEmployees.forEach(e=>{Object.assign(byEmp[e._id],hshiftTallyNew());if(excusesUnread)byEmp[e._id].excusesUnread=true;if(otOn)byEmp[e._id].otDays=[];});
  }
  const tag=opts.tag||'[Att Range]';
  const label=opts.label||`${startDay}..${endDay}`;

  // ── Diagnostic: surface K40 ID mismatches ──
  const firstWithData=snaps.find(s=>s&&s.exists());
  if(firstWithData){
    const sampleKeys=Object.keys(firstWithData.val()||{}).map(k=>`"${k}"`);
    const empIds=allEmployees.map(e=>({name:e.name,k40:e.k40UserId,type:typeof e.k40UserId})).filter(x=>x.k40);
    const empKeys=empIds.map(x=>String(x.k40).trim());
    const matched=sampleKeys.filter(k=>empKeys.includes(k.replace(/^"|"$/g,'')));
    const unmatchedFB=sampleKeys.filter(k=>!empKeys.includes(k.replace(/^"|"$/g,'')));
    const unmatchedEmp=empIds.filter(x=>!sampleKeys.includes(`"${String(x.k40).trim()}"`));
    console.log(tag,label,'sample day Firebase keys:',sampleKeys.join(', '));
    console.log(tag+' Employee K40 IDs:',empIds);
    console.log(tag+' Matched:',matched.length,'Unmatched in Firebase:',unmatchedFB,'Employees with no Firebase data:',unmatchedEmp.map(x=>`${x.name}(${x.k40})`));
  } else {
    console.log(tag,label,opts.tag?'no attendance data found for any day in month':'no attendance data found for any day in range');
  }

  // Days nobody punched are only worth a warning before today (today is still
  // filling up) and only when somebody is tracked by the clock at all.
  const noPunchBefore=opts.today||_payTodayPkt();
  const failedSet=new Set(failedDays);
  const trackedCount=allEmployees.filter(e=>String(e.k40UserId==null?'':e.k40UserId).trim()).length;
  const noPunchDays=[];
  // The first day each person counts from (audit fix, 16 Dec 2026): a REAL join date. A missing, malformed or provisional one (the placeholder
  // shared by 5+ people, _isProvisionalJoinDate) is not trusted and excludes nothing, the same rule js/payroll-core.js applies (pcoreStartDay).
  // Days before it are not applicable for that person: not present, not late, not absent.
  const _seed=_provisionalJoinDateValue();
  const joinFrom={};
  allEmployees.forEach(e=>{joinFrom[e._id]=(typeof e.joinDate==='string'&&!_payBadDay(e.joinDate)&&!_isProvisionalJoinDate(e,_seed))?e.joinDate:'';});
  // the days before the range (auto-deduction only) are walked with the same rules into a scratch tally, so their absences are known and nothing else counts them
  const scratch={},absAll={};
  allEmployees.forEach(e=>{scratch[e._id]={present:0,late:0,absent:0};if(tallyOn)Object.assign(scratch[e._id],hshiftTallyNew());if(otOn)scratch[e._id].otDays=[];});
  snaps.forEach((snap,idx)=>{
    const date=allDays[idx];
    const inWin=date>=startDay;
    const T=inWin?byEmp:scratch;
    const isSunday=_payDow(date)===0; // 0=Sun ... 6=Sat
    // Shift timings Phase 4: a public holiday (only while templates are in force that day) is treated like Sunday: nobody is absent
    const isHoliday=!!(tallyOn&&typeof hshiftHolidayOf==='function'&&hshiftHolidayOf(spol,date));
    const rawDay=snap&&snap.exists()?snap.val():null;
    // Manual attendance correction: the day with each person's active correction laid over the machine's punches (the same object when there is none)
    const cd=hasCorr?hcorrApplyDay(rawDay,date,corrMap,allEmployees):{data:rawDay,flags:{}};
    const data=cd.data,dayFlags=cd.flags;
    const punchesByUser=_attPunchesByUser(data);
    let anyPunch=false;

    allEmployees.forEach(e=>{
      // Robust K40 lookup: trim + stringify both sides
      const k40=String(e.k40UserId==null?'':e.k40UserId).trim();
      // Skip employees with no K40 device ID (typically management — not tracked by clock)
      if(!k40)return;
      if(joinFrom[e._id]&&date<joinFrom[e._id])return;   // before they joined: not applicable
      const u=punchesByUser[k40];
      // Present if there is at least one punch record (any type) for the day
      const hasAnyPunch=u&&Array.isArray(u.punches)&&u.punches.length>0;
      const fl=dayFlags[k40]||null;
      // Leave management: this person's APPROVED leave on this day (null when leave is off, or there is none)
      const lv=hasLeave&&leaveMap[e._id]&&leaveMap[e._id][date]&&hleaveActiveOn(lpol,date)?leaveMap[e._id][date]:null;
      if(fl||(hasCorr&&hasAnyPunch&&u.punches.some(p=>p&&p.corrected))){
        // Manual attendance correction (only a day with a correction gets here): the day is tallied once, exactly as a real day would be, and listed in corrDays.
        (T[e._id].corrDays=T[e._id].corrDays||[]).push({d:date,t:fl?fl.type:'punch'});
      }
      if(fl&&fl.unpaid){
        // an unpaid day: an absence on a working day, whatever the machine recorded; no late, early leave or overtime is judged from it
        if(hasAnyPunch)anyPunch=true;
        if(!isSunday&&!isHoliday)T[e._id].absent++;
      } else if(hasAnyPunch||(fl&&fl.present)){
        anyPunch=true;
        T[e._id].present++;
        // machine down (a present day with no times given): the day counts present and nothing is judged late, early or overtime
        // on approved leave the day is not judged either (a half-day leave person arriving at noon is not late); it is listed as worked on leave
        const judge=!(fl&&fl.noJudge)&&!lv;
        if(lv&&!(fl&&fl.unpaid)&&inWin)(T[e._id].leaveDays=T[e._id].leaveDays||[]).push({d:date,t:lv.type,paid:lv.paid,half:lv.half,worked:true});
        if(judge&&u&&u.firstIn&&_isLatePunch(u.firstIn,e,date,srq))T[e._id].late++;
        // a day still going on (today) cannot be a missing punch-out or an early leave
        if(tallyOn&&judge)hshiftTallyDay(T[e._id],hshiftDayFacts(e,date,u?u.punches:[],spol,hshiftExcusedOf(excuseMap,e._id,date),date<noPunchBefore,srq),date,spol);
        if(otOn&&judge)hshiftOtTallyDay(T[e._id],hshiftComputeOt(e,date,u?u.punches:[],spol,date<noPunchBefore,srq),date);
      } else if(!isSunday&&!isHoliday){
        // Absent only on working days (Mon–Sat). Sundays and public holidays are off and not counted.
        if(lv){
          // Leave management: approved leave on a day with no punch is not an absence (a half day leaves 0.5 absent).
          const b=T[e._id];
          if(inWin)(b.leaveDays=b.leaveDays||[]).push({d:date,t:lv.type,paid:lv.paid,half:lv.half});
          b.leavePaid=(b.leavePaid||0)+(lv.half?0.5:1);
          if(lv.half){b.absent+=0.5;if(autoOn||opts.collectAbsences)(absAll[e._id]=absAll[e._id]||[]).push({d:date,n:0.5});}
        }else{
          T[e._id].absent++;
          if(autoOn||opts.collectAbsences)(absAll[e._id]=absAll[e._id]||[]).push({d:date,n:1});
        }
      }
    });
    // a day that could not be read is reported as that (failedDays), not as a day nobody punched
    if(inWin&&trackedCount&&!anyPunch&&!isSunday&&!isHoliday&&date<noPunchBefore&&!failedSet.has(date))noPunchDays.push(date);
  });
  if(autoCtx){
    const rowsBy={};
    autoCtx.rows.forEach(r=>{if(r&&r.employeeId)(rowsBy[r.employeeId]=rowsBy[r.employeeId]||[]).push(r);});
    allEmployees.forEach(e=>{
      const abs=absAll[e._id];
      if(!abs||!abs.length)return;
      const b=byEmp[e._id];
      hleaveDeriveAuto(lpol,rowsBy[e._id]||[],e._id,abs,autoCtx.adjustments,joinFrom[e._id]).forEach(ev=>{
        if(ev.d<startDay||ev.d>lastDay)return;
        if(ev.reversed){b.absent-=ev.n;(b.autoReversed=b.autoReversed||[]).push({d:ev.d,n:ev.n});return;}
        const covered=ev.taken.reduce((n,x)=>n+x.days,0);
        b.absent-=covered;
        if(covered)b.leaveAuto=(b.leaveAuto||0)+covered;
        ev.taken.forEach(x=>(b.leaveDays=b.leaveDays||[]).push({d:ev.d,t:x.type,paid:true,half:x.days===0.5,auto:true}));
        if(ev.cut>0)(b.autoCut=b.autoCut||[]).push({d:ev.d,n:ev.cut});
      });
    });
  }
  if(opts.collectAbsences)allEmployees.forEach(e=>{byEmp[e._id].absentDays=(absAll[e._id]||[]).filter(a=>a.d>=startDay);});
  const res={byEmp,startDay,endDay:lastDay,days,noPunchDays,failedDays,trackedCount,excusesUnread};
  if(leaveUnread)res.leaveUnread=true;                   // only present when true (and only while leave is switched on)
  if(correctionsUnread)res.correctionsUnread=true;      // only present when true: with no corrections the result is exactly what it always was
  if(shiftRequestsUnread)res.shiftRequestsUnread=true;  // only present when true (and only while templates are in force)
  return res;
}

async function _computeMonthlyAttendance(monthKey){
  // monthKey = YYYY-MM. Same rules as always (Karachi's today decides "current
  // month" and how far it runs; past months are cached) — the day loop itself
  // now lives in _computeAttendanceRange so a pay period can share it.
  const[yyyy,mm]=monthKey.split('-').map(Number);
  const[tY,tM,tD]=_payTodayPkt().split('-').map(Number);   // Karachi day, not the device clock
  const isCurrent=(tY===yyyy&&tM===mm);
  // Don't cache the current month — it changes throughout the day
  if(!isCurrent&&monthlyAttendanceCache[monthKey])return monthlyAttendanceCache[monthKey];
  const lastDay=isCurrent?tD:new Date(yyyy,mm,0).getDate();
  const r=await _computeAttendanceRange(`${monthKey}-01`,`${monthKey}-${String(lastDay).padStart(2,'0')}`,{tag:'[Monthly Att]',label:monthKey});
  const result={byEmp:r.byEmp,monthKey};
  // The warning data rides along without changing what the result looks like
  // (its enumerable keys are exactly what they were).
  Object.defineProperty(result,'noPunchDays',{value:r.noPunchDays,enumerable:false,writable:true});
  Object.defineProperty(result,'failedDays',{value:r.failedDays,enumerable:false,writable:true});
  Object.defineProperty(result,'days',{value:r.days,enumerable:false,writable:true});
  Object.defineProperty(result,'trackedCount',{value:r.trackedCount,enumerable:false,writable:true});
  Object.defineProperty(result,'excusesUnread',{value:!!r.excusesUnread,enumerable:false,writable:true});
  Object.defineProperty(result,'correctionsUnread',{value:!!r.correctionsUnread,enumerable:false,writable:true});
  Object.defineProperty(result,'leaveUnread',{value:!!r.leaveUnread,enumerable:false,writable:true});
  Object.defineProperty(result,'shiftRequestsUnread',{value:!!r.shiftRequestsUnread,enumerable:false,writable:true});
  // a past month is cached for the session — but never one with a day that could not be read (it would keep the outage)
  if(!isCurrent&&!r.failedDays.length&&!r.excusesUnread)monthlyAttendanceCache[monthKey]=result;
  return result;
}

// Update owner dashboard KPIs from live data (real-time)
function _updateOwnerLiveKPIs(){
  if(!session||session.role!=='owner')return;
  let inCount=0;
  Object.values(liveAttendanceData||{}).forEach(rec=>{ if(rec&&rec.status==='in')inCount++; });
  const elIn=document.getElementById('owner-kpi-in');if(elIn)elIn.textContent=inCount;
  // Late count today
  const today=_payTodayPkt();
  if(_attDayUnsub===today&&dailyAttendanceData){
    let lateCount=0;
    const punchesByUser=_attPunchesByUser(dailyAttendanceData);
    const empByK40={};
    allEmployees.forEach(e=>{const k=String(e.k40UserId||'').trim();if(k)empByK40[k]=e;});
    Object.entries(punchesByUser).forEach(([uid,d])=>{
      if(!d.firstIn)return;
      const fl=dailyCorrFlags&&dailyCorrFlags[String(uid)];
      if(fl&&(fl.unpaid||fl.noJudge))return;      // a day corrected by hand as unpaid / present (machine down) is not a late arrival
      const emp=empByK40[String(uid)];
      if(emp&&_isLatePunch(d.firstIn,emp,today))lateCount++;
    });
    const elLate=document.getElementById('owner-kpi-late');if(elLate)elLate.textContent=lateCount;
  }
}

// ── Owner dashboard live subscription (kicks in on dashboard render) ──
function _ensureOwnerDashboardLive(){
  if(!session||session.role!=='owner')return;
  // Subscribe to live presence
  if(!_attLiveUnsub){
    const r=rtdbRef(rtdb,'attendance/live');
    rtdbOnValue(r,snap=>{
      liveAttendanceData=snap.exists()?snap.val():{};
      _updateOwnerLiveKPIs();
    });
    _attLiveUnsub=true;
  }
  // Subscribe to today's attendance (for late count)
  const today=_payTodayPkt();
  if(_attDayUnsub!==today){
    if(_attDayUnsub){try{rtdbOff(rtdbRef(rtdb,`attendance/${_attDayUnsub}`));}catch(_){}_attDayUnsub=null;}
    const r=rtdbRef(rtdb,`attendance/${today}`);
    rtdbOnValue(r,snap=>{
      _attSetDay(today,snap.exists()?snap.val():{});
      _updateOwnerLiveKPIs();
    });
    _attDayUnsub=today;
    if(typeof hcorrEnsureDay==='function')hcorrEnsureDay(today,()=>_attDayCorrectionsArrived(today));
  }
}

// ── Window-exposed handlers ──
window.attendanceSetTab=function(tab){
  attendanceTab=tab;
  const m=document.getElementById('main-content');
  if(m){m.innerHTML=renderAttendancePage();_attendanceAfterRender();}
};
window.attendancePrevDay=function(){
  attendanceDate=_payAddDays(attendanceDate,-1)||attendanceDate;
  const m=document.getElementById('main-content');
  if(m){m.innerHTML=renderAttendancePage();_attendanceAfterRender();}
};
window.attendanceNextDay=function(){
  const today=_payTodayPkt();
  if(attendanceDate>=today)return;
  attendanceDate=_payAddDays(attendanceDate,1)||attendanceDate;
  const m=document.getElementById('main-content');
  if(m){m.innerHTML=renderAttendancePage();_attendanceAfterRender();}
};
window.attendanceSetMonth=function(key){
  attendanceMonth=key;
  _renderAttendanceMonthly();
};

// ───────────────────────────────────────────────────────────
// HRM Session 3 — Payroll Engine
// ───────────────────────────────────────────────────────────

// Phase A (Q6): the payslips read used to swallow its own failure, so a refused
// or offline read looked like "no payslips". These two globals make that
// visible to the History tab (js/payroll-history.js) WITHOUT changing what the
// loader resolves to, what it assigns, or when payrollDataLoaded is set:
//   payslipsLoadError  - the read's error message, or null when it succeeded
//   payslipsFromCache  - true when the answer came from the offline cache only
let payslipsLoadError=null,payslipsFromCache=false;
async function loadPayrollData(){
  try{
    let _slipsErr=null;
    // Owners and managers read every payslip; anyone else only their own (rules), so their read is narrowed to their employee id.
    const _slipsQ=_hrmReadsAll()?collection(db,'payslips'):_hrmOwnSlipsQuery();
    if(!_slipsQ)return;   // not an owner/manager and their own record is not loaded yet: nothing to ask, and payrollDataLoaded stays false so the next load asks again
    const[runsSnap,slipsSnap]=await Promise.all([
      _hrmReadsAll()?getDocs(query(collection(db,'payroll_runs'),orderBy('month','desc'))).catch(()=>({docs:[]})):{docs:[]},   // owners and managers only (rules)
      getDocs(_slipsQ).catch(e=>{_slipsErr=(e&&e.message)||String(e||'read failed');return{docs:[]};})
    ]);
    allPayrollRuns=runsSnap.docs.map(d=>({...d.data(),_id:d.id}));
    allPayslips=slipsSnap.docs.map(d=>({...d.data(),_id:d.id}));
    payslipsLoadError=_slipsErr;
    payslipsFromCache=!_slipsErr&&!!(slipsSnap&&slipsSnap.metadata&&slipsSnap.metadata.fromCache===true);
    payrollDataLoaded=true;
  }catch(e){payslipsLoadError=(e&&e.message)||String(e||'read failed');console.warn('loadPayrollData failed:',e.message);}
}

function _payrollMonthLabel(monthKey){
  if(!monthKey)return'—';
  const[y,m]=monthKey.split('-').map(Number);
  return new Date(y,m-1,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'});
}

// ── Pay cycles (Dec 2026) ───────────────────────────────────────────────
// An employee is paid MONTHLY (the default), every 15 days or WEEKLY. The
// stored figure on the employee (basicSalary) is always the MONTHLY one; what
// a period pays is derived from it (num/den below, rounded to whole rupees).
// A pay PERIOD is the calendar month, the 1st–15th or 16th–end of a month, or
// Monday–Sunday. Everything below that decides a period or a figure is pure
// (no clock, no database) so it can be tested on its own. A day is always a
// 'YYYY-MM-DD' string and is judged by UTC calendar arithmetic, never by the
// device's local time zone; "today" is the Pakistan day (UTC+5).
const HRM_PAY_CYCLES={
  monthly:{key:'monthly',label:'Monthly',noun:'Month',adj:'monthly',num:1,den:1,listLen:12},
  fortnightly:{key:'fortnightly',label:'15 days',noun:'Period',adj:'15-day',num:1,den:2,listLen:24},
  weekly:{key:'weekly',label:'Weekly',noun:'Week',adj:'weekly',num:12,den:52,listLen:26}
};
const _PAY_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const _PAY_DAY_RE=/^\d{4}-\d{2}-\d{2}$/;

// The cycle an employee (or a bare cycle string) is on. Missing/unknown = monthly.
function _payCycleOf(x){
  const raw=(x&&typeof x==='object')?x.payCycle:x;
  const k=String(raw==null?'':raw).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(HRM_PAY_CYCLES,k)?k:'monthly';
}
function _payDayNum(k){ // days since 1970-01-01, NaN for anything that is not a real calendar day
  if(typeof k!=='string'||!_PAY_DAY_RE.test(k))return NaN;
  const[y,m,d]=k.split('-').map(Number);
  const t=Date.UTC(y,m-1,d),c=new Date(t);
  if(c.getUTCFullYear()!==y||c.getUTCMonth()!==m-1||c.getUTCDate()!==d)return NaN;
  return Math.round(t/86400000);
}
function _payDayKey(n){return new Date(n*86400000).toISOString().slice(0,10);}
function _payAddDays(k,n){const v=_payDayNum(k);return isNaN(v)?'':_payDayKey(v+n);}
function _payDow(k){const v=_payDayNum(k);return isNaN(v)?-1:new Date(v*86400000).getUTCDay();} // 0=Sun
function _payMonthLastDay(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();} // m is 1-12
// Today in Pakistan (UTC+5), as a day key. Never the UTC day: between midnight
// and 5am PKT those differ.
// `at` (optional, a Date or epoch ms) is for tests and for dating a stored instant; no argument = now.
function _payTodayPkt(at){const t=at==null?Date.now():+at;return _payDayKey(Math.floor((t+5*3600000)/86400000));}

function _payMakePeriod(cycle,start,end){
  const p={cycle,periodStart:start,periodEnd:end,month:start.slice(0,7)};
  p.label=_payPeriodLabel(p);
  return p;
}
// The period of `cycle` that contains dayKey: {cycle,periodStart,periodEnd,month,label}. null for a bad day.
function _payPeriodOf(cycle,dayKey){
  const c=_payCycleOf(cycle),n=_payDayNum(dayKey);
  if(isNaN(n))return null;
  const k=_payDayKey(n),y=k.slice(0,4),m=k.slice(5,7),d=Number(k.slice(8,10));
  const last=String(_payMonthLastDay(Number(y),Number(m))).padStart(2,'0');
  if(c==='weekly'){
    const back=(new Date(n*86400000).getUTCDay()+6)%7; // Monday = 0
    return _payMakePeriod(c,_payDayKey(n-back),_payDayKey(n-back+6));
  }
  if(c==='fortnightly')return d<=15?_payMakePeriod(c,`${y}-${m}-01`,`${y}-${m}-15`):_payMakePeriod(c,`${y}-${m}-16`,`${y}-${m}-${last}`);
  return _payMakePeriod(c,`${y}-${m}-01`,`${y}-${m}-${last}`);
}
// Newest first, starting with the period that contains todayKey: 12 months, 24 halves or 26 weeks.
function _payPeriodList(cycle,todayKey){
  const c=_payCycleOf(cycle);
  let p=_payPeriodOf(c,todayKey||_payTodayPkt());
  const out=[];
  for(let i=0;p&&i<HRM_PAY_CYCLES[c].listLen;i++){out.push(p);p=_payPeriodOf(c,_payAddDays(p.periodStart,-1));}
  return out;
}
// "December 2026" for a month (what the app has always printed); otherwise
// "1–15 Dec 2026", "30 Nov – 6 Dec 2026", "28 Dec 2026 – 3 Jan 2027" (en dash).
function _payPeriodLabel(p){
  if(!p||_payBadDay(p.periodStart)||_payBadDay(p.periodEnd))return'—';
  if(_payCycleOf(p.cycle)==='monthly')return _payrollMonthLabel(p.periodStart.slice(0,7));
  const[y1,m1,d1]=p.periodStart.split('-').map(Number),[y2,m2,d2]=p.periodEnd.split('-').map(Number);
  if(y1===y2&&m1===m2)return`${d1}–${d2} ${_PAY_MON[m1-1]} ${y1}`;
  if(y1===y2)return`${d1} ${_PAY_MON[m1-1]} – ${d2} ${_PAY_MON[m2-1]} ${y1}`;
  return`${d1} ${_PAY_MON[m1-1]} ${y1} – ${d2} ${_PAY_MON[m2-1]} ${y2}`;
}
function _payBadDay(k){return isNaN(_payDayNum(k));}
// A monthly figure scaled to the cycle and rounded to whole rupees:
// monthly ×1, 15 days ×1/2, weekly ×12/52 (a year is 12 months and 52 weeks).
function _payProrate(amount,cycle){
  const c=HRM_PAY_CYCLES[_payCycleOf(cycle)];
  return Math.round((Number(amount)||0)*c.num/c.den);
}
function _payBase(basic,cycle){return _payProrate(basic,cycle);} // what one period of this cycle pays
// Two periods overlap when each starts on or before the other ends (ISO days compare as text).
function _payOverlap(a,b){
  return !!(a&&b&&a.periodStart<=b.periodEnd&&b.periodStart<=a.periodEnd);
}
// The period a run or payslip belongs to. A document written before pay cycles
// (random id, no `cycle`) is a monthly run for its whole `month`.
function _payDocPeriod(doc){
  if(!doc)return null;
  if(doc.cycle&&!_payBadDay(doc.periodStart)&&!_payBadDay(doc.periodEnd))return _payMakePeriod(_payCycleOf(doc.cycle),doc.periodStart,doc.periodEnd);
  if(/^\d{4}-\d{2}$/.test(String(doc.month||'')))return _payPeriodOf('monthly',doc.month+'-01');
  return null;
}
function _paySamePeriod(a,b){return !!(a&&b&&a.cycle===b.cycle&&a.periodStart===b.periodStart);}
// Deterministic ids for what is written from now on: monthly_2026-12-01, fortnightly_2026-12-16, weekly_2026-11-30.
function _payRunId(period){return`${period.cycle}_${period.periodStart}`;}
function _paySlipId(runId,employeeId){return`${runId}_${String(employeeId).replace(/\//g,'_')}`;}

// What every screen and file prints for a payslip, run or export. The period a document belongs to is its own
// (or, for one written before pay cycles, the month it carries); a bare preview with neither falls back to the
// period the page is on. For a MONTHLY document the label, the file key and the note are exactly what they always were.
function _paySlipPeriod(doc){return _payDocPeriod(doc)||_payCurrentPeriod();}
// The piece of a file name that says which period it is: '2026-12' for a month (as ever), else 'fortnightly-2026-12-16'.
function _payFileKey(period){return _payCycleOf(period&&period.cycle)==='monthly'?period.month:`${period.cycle}-${period.periodStart}`;}
// A non-monthly sheet's "Basic" is that period's pay, not the monthly figure: say so in words. '' for a month.
function _payBasicNote(cycle){
  const c=_payCycleOf(cycle);
  if(c==='fortnightly')return'half of the monthly basic';
  if(c==='weekly')return'12/52 of the monthly basic';
  return'';
}

// The run and the payslips of ONE (cycle, period) — found by their fields,
// never by id alone, so runs written before pay cycles are found too.
function _payrollRunForPeriod(period){
  if(!period)return null;
  const hits=allPayrollRuns.filter(r=>_paySamePeriod(_payDocPeriod(r),period));
  if(!hits.length)return null;
  const id=_payRunId(period);
  return hits.find(r=>r._id===id)||hits[0];
}
function _payslipsForRun(runOrPeriod){
  const p=_payDocPeriod(runOrPeriod);
  if(!p)return[];
  return allPayslips.filter(s=>_paySamePeriod(_payDocPeriod(s),p)).sort((a,b)=>(a.employeeName||'').localeCompare(b.employeeName||''));
}
// Old month-keyed lookups, kept for what still asks by month: monthly runs only.
function _payrollRunFor(monthKey){return _payrollRunForPeriod(_payPeriodOf('monthly',monthKey+'-01'));}
function _payslipsFor(monthKey){return _payslipsForRun(_payPeriodOf('monthly',monthKey+'-01'));}
// A run's status is DERIVED from its payslips (single payslips are marked paid
// one by one without touching the run): 'draft' (no run), 'processed',
// 'partial' (some paid) or 'paid' (every slip paid).
function _payRunStatus(run,slips){
  if(!run)return'draft';
  const list=Array.isArray(slips)?slips:_payslipsForRun(run);
  if(list.length){
    const paid=list.filter(s=>s.status==='paid').length;
    return paid===list.length?'paid':(paid>0?'partial':'processed');
  }
  return run.status==='paid'?'paid':'processed';
}
// An employee's PAID payslips that overlap `period`, other than the run being worked on.
// A payslip recorded as paid OUTSIDE the app (js/payroll-history.js, "Record an
// earlier payment"): stored paid, with no attendance (those fields are null)
// and marked paidExternally:true (plus paidVia:'outside', which is only a label).
// Used only to DISPLAY it honestly (dashes, not zeros) and to label it; no
// calculation reads it. STRICT: only the boolean true counts, the same field the
// rules and the History view (_phistIsOutside) key on; paidVia alone, 'true' or 1
// make an ordinary slip.
function _payIsOutside(s){return!!s&&s.paidExternally===true;}
// The PAID payslips of one employee for exactly this period (not overlaps).
function _paySamePeriodPaid(employeeId,period,slips){
  return(slips||[]).filter(s=>{
    if(!s||s.employeeId!==employeeId||s.status!=='paid')return false;
    const sp=_payDocPeriod(s);
    return !!sp&&_paySamePeriod(sp,period);
  });
}

function _payPaidOverlaps(employeeId,period,slips){
  return(slips||[]).filter(s=>{
    if(!s||s.employeeId!==employeeId||s.status!=='paid')return false;
    const sp=_payDocPeriod(s);
    return !!sp&&!_paySamePeriod(sp,period)&&_payOverlap(sp,period);
  });
}

// Calculate a payroll row for a single employee given attendance summary.
// `period` is optional: without one the row is a full MONTH, as before.
function _computeOneRow(emp,att,policies,period){
  const cycle=period?_payCycleOf(period.cycle):'monthly';
  const wd=(policies&&policies.workingDaysPerMonth)||26;
  const present=att?(att.present||0):0;
  const late=att?(att.late||0):0;
  const actualAbsent=att?(att.absent||0):0;
  const periodEndDay=(period&&period.periodEnd)||_payTodayPkt();
  // Shift timings Phase 3: a grade at or above otMinGrade is exempt from the three attendance deductions when managerialExemptFromDeductions is on
  // (and templates are in force); off, this is false and nothing below changes
  const exempt=typeof hshiftExemptFromDeductions==='function'&&hshiftExemptFromDeductions(emp,policies,periodEndDay);
  const lateAbsentEquivalent=exempt?0:Math.floor(late/_attLatesPerDay(policies,periodEndDay));
  // Shift timings Phase 2: whole absent days from early leaves and missing punch-outs (zero, and no extra keys, unless templates are in force)
  const em=typeof hshiftEarlyMissingEq==='function'?hshiftEarlyMissingEq(att,policies,periodEndDay):null;
  const earlyAbsentEquivalent=em&&!exempt?em.earlyEq:0,missingOutAbsentEquivalent=em&&!exempt?em.missingOutEq:0;
  const effectiveAbsentDays=actualAbsent+lateAbsentEquivalent+earlyAbsentEquivalent+missingOutAbsentEquivalent;
  // What the period pays. The daily rate is always the MONTHLY figure over the
  // policy's working days, so a day costs the same on every cycle.
  const basePay=_payBase(emp.basicSalary||0,cycle);
  const dailyRate=(emp.basicSalary||0)/wd;
  const absentDeduction=Math.min(Math.round(effectiveAbsentDays*dailyRate),basePay);
  const grossSalary=Math.max(0,Math.round(basePay-absentDeduction));
  // Purchasing is a monthly figure: charged in proportion on a shorter cycle.
  const purchasingDeduction=Math.max(0,_payProrate(emp.purchasingDeduction||0,cycle));
  const otherDeductions=0;
  // What the pay can still carry once purchasing/other are taken: the advance
  // goes first, then the loan. Neither is taken beyond its balance or the pay,
  // and what is taken is exactly what the balances drop by when it is paid.
  const available=Math.max(0,grossSalary-purchasingDeduction-otherDeductions);
  const advanceBalance=Math.max(0,Math.round(emp.advanceBalance||0));
  const advanceDeduction=Math.min(advanceBalance,available);
  const loanBalance=Math.max(0,Math.round(emp.loanBalance||0));
  const loanMonthly=Math.max(0,Math.round(emp.loanMonthlyDeduction||0));
  const installment=loanMonthly>0?_payProrate(loanMonthly,cycle):0;
  const loanDeduction=Math.max(0,Math.min(installment,loanBalance,available-advanceDeduction));
  // A loan with no fixed installment is "variable": the owner types the amount on the payslip.
  const loanVariable=loanBalance>0&&loanMonthly<=0;
  const totalDeductions=advanceDeduction+loanDeduction+purchasingDeduction+otherDeductions;
  const netPayable=Math.max(0,Math.round(grossSalary-totalDeductions));
  const row={
    employeeId:emp._id,
    employeeName:emp.name,
    designation:emp.designation||'',
    department:emp.department||'',
    paygrade:emp.paygrade||'',
    basicSalary:cycle==='monthly'?(emp.basicSalary||0):basePay,
    workingDays:wd,
    presentDays:present,
    lateDays:late,
    lateAbsentEquivalent,
    effectiveAbsentDays,
    actualAbsentDays:actualAbsent,
    dailyRate:Math.round(dailyRate),
    absentDeduction,
    grossSalary,
    advanceDeduction,
    loanDeduction,
    purchasingDeduction,
    otherDeductions,
    totalDeductions,
    netPayable,
    k40UserId:emp.k40UserId||'',
    monthlyBasic:emp.basicSalary||0,
    cycle,
    loanVariable
  };
  if(em&&em.has){
    row.earlyLeaves=att.early||0;
    row.missingOuts=att.missingOut||0;
    row.earlyAbsentEquivalent=earlyAbsentEquivalent;
    row.missingOutAbsentEquivalent=missingOutAbsentEquivalent;
    if(em.unread)row.excusesUnread=true;
  }
  // Manual attendance correction: the days of this period that were corrected by hand (the key exists only when there are some)
  if(att&&Array.isArray(att.corrDays)&&att.corrDays.length)row.correctedDays=att.corrDays.map(x=>x.d);
  // Leave management: the days of this period on approved leave (the key exists only when there are some; paid leave is already out of `actualAbsentDays`)
  if(att&&Array.isArray(att.leaveDays)&&att.leaveDays.length)row.leaveDays=att.leaveDays.map(x=>({d:x.d,t:x.t,paid:!!x.paid,half:!!x.half,worked:!!x.worked,...(x.auto?{auto:true}:{})}));
  return row;
}

// Live preview rows for one pay period (no DB writes): active employees on
// that cycle only. Attendance: the monthly view for a month (as ever), the
// bounded day range for a 15-day or weekly period. opts.paidSlips (optional)
// = the paid payslips to check for overlaps: an employee already PAID for an
// overlapping period is left out of the rows and named in `skipped`.
async function _computePayrollForPeriod(period,opts){
  opts=opts||{};
  if(!period||_payBadDay(period.periodStart)||_payBadDay(period.periodEnd))throw new Error('Pick a pay period first.');
  const cycle=_payCycleOf(period.cycle);
  const policies=hrmPolicies||HRM_DEFAULT_POLICIES;
  const today=_payTodayPkt();
  const summary=cycle==='monthly'
    ?await _computeMonthlyAttendance(period.month)
    :await _computeAttendanceRange(period.periodStart,period.periodEnd,{today});
  const skipped=[];
  // Employee exit (phase 3): people the exit guard keeps out of this period (switch OFF = none, nothing read; exits unread while ON = throws, nothing is calculated)
  const exitBlocked=typeof hexitBlockedSet==='function'?await hexitBlockedSet(period):{ids:new Set(),blocks:[]};
  exitBlocked.blocks.forEach(b=>{if(allEmployees.some(e=>e._id===b.employeeId&&e.status!=='inactive'&&_payCycleOf(e)===cycle))skipped.push({employeeId:b.employeeId,employeeName:b.employeeName,reason:'exit',overlaps:[],message:b.message});});
  const rows=allEmployees.filter(e=>e.status!=='inactive'&&_payCycleOf(e)===cycle&&!exitBlocked.ids.has(e._id)).filter(e=>{
    if(!opts.paidSlips)return true;
    const hits=_payPaidOverlaps(e._id,period,opts.paidSlips);
    if(hits.length)skipped.push({employeeId:e._id,employeeName:e.name,overlaps:hits.map(h=>({slipId:h._id,periodLabel:_payDocPeriod(h).label}))});
    // Phase A (owner decision 10): the LIVE PREVIEW (which only runs while no run
    // exists for the period) also leaves out a person already PAID for exactly
    // this period, e.g. an earlier payment recorded outside the app. Opt-in
    // (opts.skipPaidSamePeriod, passed by the preview only): processing keeps its
    // own handling, where a paid same-period payslip is kept and counted in the run.
    if(!hits.length&&opts.skipPaidSamePeriod){
      const same=_paySamePeriodPaid(e._id,period,opts.paidSlips);
      if(same.length){
        skipped.push({employeeId:e._id,employeeName:e.name,reason:'paid',overlaps:same.map(h=>({slipId:h._id,periodLabel:_payDocPeriod(h).label}))});
        return false;
      }
    }
    return !hits.length;
  }).map(e=>{
    const att=summary&&summary.byEmp&&summary.byEmp[e._id];
    return Object.assign(_computeOneRow(e,att,policies,period),{month:period.month,periodStart:period.periodStart,periodEnd:period.periodEnd,periodLabel:period.label});
  }).sort((a,b)=>(a.employeeName||'').localeCompare(b.employeeName||''));
  const totals=rows.reduce((acc,r)=>({
    basic:acc.basic+r.basicSalary,
    gross:acc.gross+r.grossSalary,
    advance:acc.advance+r.advanceDeduction,
    loan:acc.loan+r.loanDeduction,
    other:acc.other+r.otherDeductions+r.purchasingDeduction,
    deductions:acc.deductions+r.totalDeductions,
    net:acc.net+r.netPayable
  }),{basic:0,gross:0,advance:0,loan:0,other:0,deductions:0,net:0});
  return{rows,totals,monthKey:period.month,period,cycle,today,
    noPunchDays:(summary&&summary.noPunchDays)||[],
    failedDays:(summary&&summary.failedDays)||[],
    notFinished:period.periodEnd>=today,
    skipped};
}

// Compute live preview rows for a month (no DB writes). Monthly, as before.
async function _computePayrollForMonth(monthKey){
  return _computePayrollForPeriod(_payPeriodOf('monthly',monthKey+'-01'));
}

// ── Payroll page (Dec 2026, pay cycles) ─────────────────────────────────
// Which cycle and which period the page shows. They live here (not in
// shared.js) and survive every re-render; an empty key = the current period.
let _payrollCycle='monthly',_payrollPeriodKey='';
// Which view of the Payroll page is showing (Phase B): 'due' (the default: people with a period to pay, js/payroll-individual.js),
// 'staff' (everyone, the same file), 'history' (js/payroll-history.js) or 'sheet' (the Period sheet: the old run view, READ-ONLY).
let _payrollView='due';
const _PAYROLL_VIEWS=['due','staff','history','sheet'];
let _payRenderSeq=0,_payProcessBusy=false;

// ── NAME SEARCH, one box and one match rule for every Payroll tab that lists people (Dec 2026) ───────────────────────────────────
// Due, All staff, History and the Period sheet all draw the SAME box (paySearchBox) and filter with the SAME function (paySearchMatch),
// so the tabs cannot differ. The text lives here for the session: switching tab keeps it. Case-insensitive substring match on the
// person's name (or login name); the text is trimmed and its inner whitespace collapsed; empty shows everyone. The text is only ever
// put into the page with textContent / _hrmEsc, never as markup. The box repaints only what the caller hands it (the list and its
// count), after a 180 ms pause in typing, so the caret never moves. No Firestore read or write.
let _paySearchText='';
let _paySearchTimer=null;
function _paySearchNorm(s){return String(s==null?'':s).toLowerCase().replace(/\s+/g,' ').trim();}
function paySearchActive(){return _paySearchNorm(_paySearchText)!=='';}
function paySearchMatch(name,username){
  const q=_paySearchNorm(_paySearchText);
  if(!q)return true;
  return _paySearchNorm(name).indexOf(q)>=0||_paySearchNorm(username).indexOf(q)>=0;
}
// '' when no search is active, else "N of M match"
function paySearchCount(n,m){return paySearchActive()?(n+' of '+m+' match'):'';}
function paySearchNoMatchText(){return'No one matches "'+String(_paySearchText).trim()+'"';}
function paySearchUsernameOf(empId){
  const list=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:[];
  for(let i=0;i<list.length;i++){if(list[i]&&list[i]._id===empId)return list[i].username||'';}
  return'';
}
// The box. onChange() runs 180 ms after the last keystroke (and at once on Escape, which clears the box); it must repaint the list and
// the count only. A new box cancels the pending repaint of an older one.
function paySearchBox(onChange){
  const wrap=document.createElement('div');wrap.className='pind-searchbar';
  const inp=document.createElement('input');
  inp.className='pind-search';inp.setAttribute('id','payroll-search');inp.setAttribute('type','search');
  inp.setAttribute('placeholder','Search by name');inp.setAttribute('aria-label','Search by name');
  inp.setAttribute('autocomplete','off');inp.setAttribute('spellcheck','false');inp.setAttribute('maxlength','80');
  inp.value=_paySearchText;
  if(_paySearchTimer){clearTimeout(_paySearchTimer);_paySearchTimer=null;}
  const fire=()=>{_paySearchTimer=null;try{onChange();}catch(e){}};
  inp.addEventListener('input',()=>{
    _paySearchText=String(inp.value||'');
    if(_paySearchTimer)clearTimeout(_paySearchTimer);
    _paySearchTimer=setTimeout(fire,180);
  });
  inp.addEventListener('keydown',ev=>{
    if(ev&&ev.key==='Escape'&&String(inp.value||'')!==''){
      inp.value='';_paySearchText='';
      if(_paySearchTimer){clearTimeout(_paySearchTimer);_paySearchTimer=null;}
      fire();
    }
  });
  wrap.appendChild(inp);
  return wrap;
}
// A re-render that rebuilds the box (a payment finishing, say) must not drop the caret: remember it before, restore it after.
function paySearchFocusMark(){
  try{
    const a=document.activeElement;
    if(a&&a.id==='payroll-search')return{on:true,start:a.selectionStart,end:a.selectionEnd};
  }catch(e){}
  return null;
}
function paySearchRefocus(mark){
  if(!mark||!mark.on)return;
  try{
    const i=document.getElementById('payroll-search');
    if(!i)return;
    i.focus();
    if(typeof i.setSelectionRange==='function'&&typeof mark.start==='number'&&typeof mark.end==='number')i.setSelectionRange(mark.start,mark.end);
  }catch(e){}
}
const _PAY_TX_MAX=450; // one Firestore transaction carries at most 500 writes

// The period the page is on. A future period is never honoured.
function _payCurrentPeriod(){
  const today=_payTodayPkt(),cycle=_payCycleOf(_payrollCycle);
  const p=_payrollPeriodKey?_payPeriodOf(cycle,_payrollPeriodKey):null;
  return(p&&p.periodStart<=today)?p:_payPeriodOf(cycle,today);
}
// The selector's periods, newest first; the selected one is always among them.
function _payPeriodChoices(selected){
  const list=_payPeriodList(selected.cycle);
  if(!list.some(p=>p.periodStart===selected.periodStart)){list.push(selected);list.sort((a,b)=>b.periodStart.localeCompare(a.periodStart));}
  return list;
}
function _payDayShort(k){const[,m,d]=String(k).split('-').map(Number);return`${d} ${_PAY_MON[m-1]}`;}
// What to check before paying, as plain sentences (callers escape them
// before drawing): working days nobody punched, a period that is not over,
// and people left out because they were already paid for overlapping days.
function _payWarningLines(period,w){
  const out=[];
  const nf=(w.failedDays||[]).length;
  if(nf)out.push(`${nf} day${nf===1?'':'s'} could not be read: ${w.failedDays.map(_payDayShort).join(', ')} — attendance for ${nf===1?'that day':'those days'} is missing, so everyone is charged absent for the working days among them. Try again before paying.`);
  const n=(w.noPunchDays||[]).length;
  if(n)out.push(`${n} working day${n===1?'':'s'} in this period ${n===1?'has':'have'} no attendance for anyone: ${w.noPunchDays.map(_payDayShort).join(', ')}. Every tracked employee is counted absent on ${n===1?'that day':'those days'}.`);
  if(w.notFinished&&w.slipFigures)out.push(`${period.label} isn't over yet — it ends ${_payDayShort(period.periodEnd)}. These are the figures up to yesterday and they can still change.`);
  else if(w.notFinished)out.push(`${period.label} isn't over yet — it ends ${_payDayShort(period.periodEnd)}. Today counts as a working day, so anyone who hasn't punched in yet is counted absent.`);
  const sk=(w.skipped||[]).filter(x=>x.reason!=='paid'&&x.reason!=='exit');
  const sx=(w.skipped||[]).filter(x=>x.reason==='exit');
  if(sx.length)out.push(`Skipped — employee exit: ${sx.map(x=>`${x.employeeName||'—'} (${x.message||'has an exit'})`).join('; ')}.`);
  if(sk.length)out.push(`Skipped — already paid for an overlapping period: ${sk.map(x=>`${x.employeeName||'—'} (${x.overlaps.map(o=>o.periodLabel).join(', ')})`).join('; ')}.`);
  const sp=(w.skipped||[]).filter(x=>x.reason==='paid');
  if(sp.length)out.push(`Skipped — already paid for this period: ${sp.map(x=>x.employeeName||'—').join(', ')}.`);
  return out;
}
function _payWarningsHTML(lines){
  if(!lines.length)return'';
  return`<div role="status" style="border-left:3px solid var(--accent-warning);background:var(--accent-warning-soft);padding:10px 14px;border-radius:8px;margin-bottom:14px">
    <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--accent-warning)">Check before paying</div>
    <ul style="margin:6px 0 0 18px;padding:0;font-size:13px;color:var(--text)">${lines.map(l=>`<li style="margin:2px 0">${_hrmEsc(l)}</li>`).join('')}</ul>
  </div>`;
}
function _payRerender(){
  const m=document.getElementById('main-content');
  if(m){m.innerHTML=renderPayrollPage();_payrollAfterRender();}
}

// The Due / All staff / History / Period sheet strip at the top of the Payroll page. Static markup
// only (no data is interpolated). "Record earlier payment" shows in the History
// view for the people who may process payroll (afnan, ammar) and only when
// js/payroll-history.js defined payRecordEarlierPayment.
function _hrmAPayrollTabsHTML(){
  const on=_PAYROLL_VIEWS.indexOf(_payrollView)>=0?_payrollView:'due';
  const earlier=(on==='history'&&_canProcessPayroll()&&(typeof window.payRecordEarlierPayment==='function'||typeof payRecordEarlierPayment==='function'))
    ?`<button class="btn-outline" id="payroll-earlier-btn" onclick="window.payRecordEarlierPayment()" style="font-size:13px;width:auto;padding:8px 14px;margin:0 0 14px 8px;white-space:nowrap">Record earlier payment</button>`:'';
  const tab=(k,label)=>`<button class="gp-tab${on===k?' active':''}" id="payroll-tab-${k}" role="tab" aria-selected="${on===k}" onclick="window.payrollSetView('${k}')">${label}</button>`;
  return`<div id="payroll-view-strip" style="display:flex;align-items:flex-start;gap:6px;flex-wrap:wrap">
    <div class="gp-tabs" role="tablist" aria-label="Payroll view" style="flex:0 1 560px;min-width:0">
      ${tab('due','Due')}${tab('staff','All staff')}${tab('history','History')}${tab('sheet','Period sheet')}
    </div>${earlier}
  </div>`;
}
// The read-only "N of M paid through <date>" strip above the Due and All staff tabs: drawn by js/payroll-individual.js
// (pindStripHTML). Without that file there is no strip (nothing is made up).
function _payPaidThroughStripHTML(){
  if(typeof pindStripHTML!=='function')return'';
  let h='';
  try{h=pindStripHTML()||'';}catch(e){h='';}
  return`<div id="payroll-pt-strip">${h}</div>`;
}
window.payrollSetView=function(v){
  if(!_canViewPayroll())return;
  v=(v==='run')?'sheet':v;   // the old name of the Period sheet
  _payrollView=_PAYROLL_VIEWS.indexOf(v)>=0?v:'due';
  _payRerender();
};

function renderPayrollPage(){
  if(!_canViewPayroll())return'<div class="empty">Payroll is restricted to Afnan, Ammar and Mustafa.</div>';
  const tabs=(typeof hshiftHolidayReminderHTML==='function'?hshiftHolidayReminderHTML():'')+_hrmAPayrollTabsHTML();
  if(_payrollView==='history')return tabs+'<div id="payroll-history-host">'+gvLoaderSection('Loading history')+'</div>';
  if(_payrollView==='due')return _payPaidThroughStripHTML()+tabs+'<div id="payroll-due-host">'+gvLoaderSection('Loading')+'</div>';
  if(_payrollView==='staff')return _payPaidThroughStripHTML()+tabs+'<div id="payroll-staff-host">'+gvLoaderSection('Loading')+'</div>';
  // ── the Period sheet: one period at a time, READ-ONLY (nothing here creates or pays a payslip) ──
  const period=_payCurrentPeriod();
  const cyc=HRM_PAY_CYCLES[period.cycle];
  const periods=_payPeriodChoices(period);
  const run=_payrollRunForPeriod(period);
  const slips=run?_payslipsForRun(run):_payslipsForRun(period);
  let status;
  if(run)status=_payRunStatus(run,slips);
  else if(slips.length){const np=slips.filter(x=>x.status==='paid').length;status=np===slips.length?'paid':np>0?'partial':'draft';}
  else status='draft';
  const statusBadgeBg=status==='paid'?'var(--accent-success-soft)':(status==='processed'||status==='partial')?'var(--accent-warning-soft)':'#F0F0F0';
  const statusBadgeFg=status==='paid'?'var(--accent-success)':(status==='processed'||status==='partial')?'var(--accent-warning)':'#555';
  const statusLabel=status==='paid'?'Paid':status==='partial'?'Partly paid':status==='processed'?'Processed':'Draft';
  const canProcess=_canProcessPayroll();
  const paidAt=status==='paid'?((run&&run.paidAt)||slips.reduce((a,s)=>Math.max(a,s.paidAt||0),0)):0;
  const head=`<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px">
    <div>
      <div class="page-title"><span class="page-title-icon">${_icon('money',22)}</span> Payroll · تنخواہ</div>
      <div class="page-sub">Pay each person for their period${_payBasicNote(period.cycle)?` · "Basic" is this period's pay (${_payBasicNote(period.cycle)})`:''}</div>
    </div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <select id="payroll-cycle" aria-label="Pay cycle" onchange="window.payrollSetCycle(this.value)" style="padding:8px 12px;border-radius:8px;border:1px solid var(--border);background:var(--surface);font-size:14px">
        ${Object.keys(HRM_PAY_CYCLES).map(k=>`<option value="${k}" ${k===period.cycle?'selected':''}>${HRM_PAY_CYCLES[k].label}</option>`).join('')}
      </select>
      <select id="payroll-month" aria-label="Pay period" onchange="window.payrollSetPeriod(this.value)" style="padding:8px 12px;border-radius:8px;border:1px solid var(--border);background:var(--surface);font-size:14px">
        ${periods.map(p=>`<option value="${p.periodStart}" ${p.periodStart===period.periodStart?'selected':''}>${p.label}</option>`).join('')}
      </select>
      ${canProcess&&status==='paid'?`<span style="font-size:12px;color:var(--muted);background:var(--soft);border:1px solid var(--border);padding:8px 12px;border-radius:8px;display:inline-flex;align-items:center;gap:6px">🔒 Locked &mdash; paid ${paidAt?new Date(paidAt).toLocaleDateString('en-GB'):''}</span>`:''}
    </div>
  </div>`;
  const summary=`<div id="payroll-summary" class="payroll-summary-strip" style="display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-bottom:20px">
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Employees</div><div style="font-size:25px;font-weight:700;margin-top:4px" id="pr-sum-count">—</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Gross Salary</div><div style="font-size:19px;font-weight:700;margin-top:4px" id="pr-sum-gross">—</div></div>
    <div class="card" style="padding:14px;background:var(--accent-urgent-soft)"><div style="font-size:11px;text-transform:uppercase;color:var(--accent-urgent);letter-spacing:.06em">Total Deductions</div><div style="font-size:19px;font-weight:700;margin-top:4px;color:var(--accent-urgent)" id="pr-sum-deduct">—</div></div>
    <div class="card" style="padding:14px;background:var(--accent-success-soft)"><div style="font-size:11px;text-transform:uppercase;color:var(--accent-success);letter-spacing:.06em">Net Payable</div><div style="font-size:19px;font-weight:700;margin-top:4px;color:var(--accent-success)" id="pr-sum-net">—</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Status</div><div style="font-size:15px;font-weight:600;margin-top:4px"><span style="background:${statusBadgeBg};color:${statusBadgeFg};padding:3px 10px;border-radius:10px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.05em">${statusLabel}</span></div>${run&&run.processedAt?`<div style="font-size:11px;color:var(--muted);margin-top:6px">Processed by ${_hrmEsc(run.processedBy||'—')}<br>${new Date(new Date(run.processedAt).getTime()+5*3600000).toLocaleDateString('en-GB',{timeZone:'UTC'})} ${formatTime12hr(new Date(run.processedAt).toISOString())}</div>`:''}</div>
  </div>
  <div id="payroll-warnings"></div>`;
  const tableShell=`<div class="card" style="padding:0;overflow:auto">
    <table class="payroll-table" style="width:100%;border-collapse:collapse;font-size:13px;min-width:1000px">
      <thead>
        <tr style="background:#1A1A2E;color:white">
          <th style="padding:10px 8px;text-align:left">#</th>
          <th style="padding:10px 8px;text-align:left">Employee</th>
          <th style="padding:10px 8px;text-align:left">Department</th>
          <th style="padding:10px 8px;text-align:center">Grade</th>
          <th style="padding:10px 8px;text-align:right">Basic</th>
          <th style="padding:10px 8px;text-align:center">Days</th>
          <th style="padding:10px 8px;text-align:center" title="Days present">Present</th>
          <th style="padding:10px 8px;text-align:center" title="Effective absent (incl. late→absent)">Absent</th>
          <th style="padding:10px 8px;text-align:right">Gross</th>
          <th style="padding:10px 8px;text-align:right">Advance</th>
          <th style="padding:10px 8px;text-align:right">Loan</th>
          <th style="padding:10px 8px;text-align:right">Other</th>
          <th style="padding:10px 8px;text-align:right;background:var(--accent-success);color:var(--on-dark)">Net Salary</th>
          <th style="padding:10px 8px;text-align:center"></th>
        </tr>
      </thead>
      <tbody id="payroll-tbody"><tr><td colspan="14" style="padding:0;text-align:center">${gvLoaderSection('Loading payroll')}</td></tr></tbody>
      <tfoot id="payroll-tfoot"></tfoot>
    </table>
  </div>`;
  const actions=canProcess?`<div style="display:flex;gap:10px;margin-top:20px;justify-content:flex-end;flex-wrap:wrap">
    <button class="btn-outline" onclick="window.exportPayrollPDF()" style="font-size:14px">📄 Export PDF</button>
    <button class="btn-outline" onclick="window.exportPayrollExcel()" style="font-size:14px">📊 Export Excel</button>
  </div>`:'';
  // the name search (js/hrm.js paySearchBox): filled by _payrollAfterRender; the count line says how many rows match
  const search='<div id="payroll-sheet-search"></div><div id="payroll-sheet-count" class="pind-search-count" role="status" aria-live="polite"></div>';
  return tabs+head+summary+search+tableShell+actions;
}

async function _payrollAfterRender(){
  if(currentPage!=='hrm-payroll')return;
  if(_payrollView==='history'){
    // History view: hand the host element to js/payroll-history.js. A missing
    // or failing renderer is SAID on the page, never a blank host.
    const host=document.getElementById('payroll-history-host');
    if(!host)return;
    const note=t=>{host.innerHTML='';const d=document.createElement('div');d.className='empty';d.textContent=t;host.appendChild(d);};
    if(typeof phistRender!=='function'){note('History is not available.');return;}
    try{await phistRender(host);}
    catch(e){note('History could not be shown: '+((e&&e.message)||e));}
    return;
  }
  if(_payrollView==='due'||_payrollView==='staff'){
    // Due / All staff: hand the host element to js/payroll-individual.js. A missing or failing renderer is SAID on the page.
    const isDue=_payrollView==='due';
    const host=document.getElementById(isDue?'payroll-due-host':'payroll-staff-host');
    if(!host)return;
    const note=t=>{host.innerHTML='';const d=document.createElement('div');d.className='empty';d.textContent=t;host.appendChild(d);};
    const fn=isDue?(typeof pindRenderDue==='function'?pindRenderDue:null):(typeof pindRenderStaff==='function'?pindRenderStaff:null);
    if(!fn){note('This view is not available.');return;}
    try{await fn(host);}
    catch(e){note((isDue?'Due':'All staff')+' could not be shown: '+((e&&e.message)||e));}
    return;
  }
  const tbody=document.getElementById('payroll-tbody');
  if(!tbody)return;
  const sbox=document.getElementById('payroll-sheet-search');
  if(sbox){const fm=paySearchFocusMark();sbox.innerHTML='';sbox.appendChild(paySearchBox(_paySheetPaint));paySearchRefocus(fm);}
  const seq=++_payRenderSeq; // a newer selection makes this render stale
  _paySheetReady=false;
  const period=_payCurrentPeriod();
  const run=_payrollRunForPeriod(period);
  let rows,totals,warnLines=[];
  const sumRows=list=>list.reduce((a,r)=>({
    basic:a.basic+(r.basicSalary||0),
    gross:a.gross+(r.grossSalary||0),
    advance:a.advance+(r.advanceDeduction||0),
    loan:a.loan+(r.loanDeduction||0),
    other:a.other+((r.otherDeductions||0)+(r.purchasingDeduction||0)),
    deductions:a.deductions+(r.totalDeductions||0),
    net:a.net+(r.netPayable||0)
  }),{basic:0,gross:0,advance:0,loan:0,other:0,deductions:0,net:0});
  if(run){
    // Use saved payslips
    const slips=_payslipsForRun(run);
    rows=slips.map(s=>({
      ...s,
      employeeId:s.employeeId,
      employeeName:s.employeeName,
      designation:s.designation,
      department:s.department||'',
      paygrade:s.paygrade,
      _payslipId:s._id,
      _status:s.status||'draft'
    }));
    totals=rows.reduce((a,r)=>({
      basic:a.basic+(r.basicSalary||0),
      gross:a.gross+(r.grossSalary||0),
      advance:a.advance+(r.advanceDeduction||0),
      loan:a.loan+(r.loanDeduction||0),
      other:a.other+((r.otherDeductions||0)+(r.purchasingDeduction||0)),
      deductions:a.deductions+(r.totalDeductions||0),
      net:a.net+(r.netPayable||0)
    }),{basic:0,gross:0,advance:0,loan:0,other:0,deductions:0,net:0});
    if(_payRunStatus(run,slips)!=='paid')warnLines=_payWarningLines(period,{notFinished:period.periodEnd>=_payTodayPkt()});
  } else {
    // Live preview from current attendance + employee state
    let calc;
    try{calc=await _computePayrollForPeriod(period,{paidSlips:allPayslips.filter(s=>s.status==='paid'),skipPaidSamePeriod:true});}
    catch(e){
      if(seq===_payRenderSeq&&currentPage==='hrm-payroll')tbody.innerHTML=`<tr><td colspan="14" style="padding:18px;text-align:center;color:var(--accent-urgent)">Could not calculate payroll: ${_hrmEsc(e.message)}</td></tr>`;
      return;
    }
    if(seq!==_payRenderSeq||currentPage!=='hrm-payroll')return;
    // Phase B: with no run document the sheet shows the payslips already STORED for this period (any status; made one person
    // at a time) and, for everyone else who could be paid, a preview row marked "not created". Nothing here writes.
    const stored=_payslipsForRun(period).map(sl=>({
      ...sl,
      employeeId:sl.employeeId,
      employeeName:sl.employeeName,
      designation:sl.designation,
      department:sl.department||'',
      paygrade:sl.paygrade,
      _payslipId:sl._id,
      _status:sl.status||'draft'
    }));
    const have=new Set(stored.map(r=>r.employeeId));
    const canPay=e=>{
      if(typeof pcorePayable!=='function')return true;
      try{const em=allEmployees.find(x=>x._id===e.employeeId);return !em||pcorePayable(em).ok!==false;}catch(_e){return true;}
    };
    const fresh=calc.rows.filter(r=>!have.has(r.employeeId)&&canPay(r)).map(r=>({...r,_notCreated:true}));
    const slipFigures=typeof pslipPreviewFor==='function';
    const unsure=slipFigures?await _paySheetSlipFigures(fresh,period):[];
    if(seq!==_payRenderSeq||currentPage!=='hrm-payroll')return;
    rows=stored.concat(fresh).sort((a,b)=>(a.employeeName||'').localeCompare(b.employeeName||''));
    totals=stored.length||slipFigures?sumRows(rows):calc.totals;
    warnLines=_payWarningLines(period,slipFigures?_paySheetWarn(calc,period):calc);
    if(unsure.length)warnLines.push(`These figures are not complete, because something could not be read: ${unsure.join(', ')}. Open the page again before you use them.`);
  }
  _payrollComputed={rows,totals,monthKey:period.month,period,cycle:period.cycle};
  const eW=document.getElementById('payroll-warnings');if(eW)eW.innerHTML=_payWarningsHTML(warnLines);
  // Summary KPI cards
  const eC=document.getElementById('pr-sum-count');if(eC)eC.textContent=rows.length;
  const eG=document.getElementById('pr-sum-gross');if(eG)eG.textContent=_hrmFmtPKR(totals.gross);
  const eD=document.getElementById('pr-sum-deduct');if(eD)eD.textContent=_hrmFmtPKR(totals.deductions);
  const eN=document.getElementById('pr-sum-net');if(eN)eN.textContent=_hrmFmtPKR(totals.net);
  // Body rows
  _paySheetEmptyText=run?'This run has no payslips.':`No active employees are on the ${HRM_PAY_CYCLES[period.cycle].label.toLowerCase()} cycle.`;
  _paySheetReady=true;
  _paySheetPaint();
  // Footer totals
  const tfoot=document.getElementById('payroll-tfoot');
  if(tfoot){
    tfoot.innerHTML=`<tr style="background:#1A1A2E;color:white;font-weight:700">
      <td colspan="4" style="padding:12px 8px">TOTAL</td>
      <td style="padding:12px 8px;text-align:right">${_hrmFmtPKR(totals.basic)}</td>
      <td colspan="3"></td>
      <td style="padding:12px 8px;text-align:right">${_hrmFmtPKR(totals.gross)}</td>
      <td style="padding:12px 8px;text-align:right">- ${_hrmFmtPKR(totals.advance)}</td>
      <td style="padding:12px 8px;text-align:right">- ${_hrmFmtPKR(totals.loan)}</td>
      <td style="padding:12px 8px;text-align:right">- ${_hrmFmtPKR(totals.other)}</td>
      <td style="padding:12px 8px;text-align:right;background:var(--accent-success);color:var(--on-dark)">${_hrmFmtPKR(totals.net)}</td>
      <td></td>
    </tr>`;
  }
}

/* A person with no payslip yet is shown with the figures their payslip WOULD have (js/payslip-screen.js pslipPreviewFor: the days attendance counts from, automatic leave,
   the advance plan, the deduction cap, purchases, overtime), so the sheet and its exports agree with the payslip. Changes the rows in place; answers the names of
   the people whose figures could not be read in full. The first person goes alone: that fills the attendance answer the others share. */
async function _paySheetSlipFigures(rows,period){
  const unsure=[];
  const one=async r=>{
    const emp=allEmployees.find(e=>e._id===r.employeeId);
    if(!emp)return;
    try{const p=await pslipPreviewFor(emp,period);Object.assign(r,p.doc);if(p.unread)unsure.push(r.employeeName||'—');}
    catch(e){console.warn('period sheet figures failed:',e&&e.message);unsure.push(r.employeeName||'—');}
  };
  if(rows.length)await one(rows[0]);
  await Promise.all(rows.slice(1).map(one));
  return unsure;
}
// What to warn about on those rows: only the days attendance counts (a day nobody punched costs nothing when attendance is not counted), and never today, which a payslip leaves out.
function _paySheetWarn(calc,period){
  const w=pcoreAttendanceWindow(period,calc.today,pcorePolicy(hrmPolicies||HRM_DEFAULT_POLICIES));
  const inW=d=>!!w.countedFrom&&d>=w.countedFrom&&d<=w.countedTo;
  return Object.assign({},calc,{noPunchDays:calc.noPunchDays.filter(inW),failedDays:calc.failedDays.filter(inW),slipFigures:true});
}

// The Period sheet's rows, filtered by the name search. Only the rows shown change: the summary cards, the footer TOTAL and the exports always
// cover everyone in the period (the count line says so). Sheet rows are read-only: there is nothing to tick or pay here.
let _paySheetEmptyText='',_paySheetReady=false;   // ready = the rows of the period on screen have been computed (typing before that repaints nothing)
function _paySheetPaint(){
  const tbody=document.getElementById('payroll-tbody');
  if(!_paySheetReady||!tbody||!_payrollComputed||!Array.isArray(_payrollComputed.rows))return;
  const all=_payrollComputed.rows;
  const vis=all.filter(r=>paySearchMatch(r.employeeName,paySearchUsernameOf(r.employeeId)));
  const cnt=document.getElementById('payroll-sheet-count');
  if(cnt)cnt.textContent=paySearchActive()?paySearchCount(vis.length,all.length)+(all.length?' · the totals still cover everyone':''):'';
  if(!all.length)tbody.innerHTML=`<tr><td colspan="14" style="padding:18px;text-align:center;color:var(--muted)">${_hrmEsc(_paySheetEmptyText)}</td></tr>`;
  else if(!vis.length)tbody.innerHTML=`<tr><td colspan="14" class="pind-nomatch" role="status" style="padding:18px;text-align:center;color:var(--muted)">${_hrmEsc(paySearchNoMatchText())}</td></tr>`;
  else tbody.innerHTML=vis.map((r,idx)=>_payrollRowHTML(r,idx+1,!r._notCreated)).join('');
}

function _payrollRowHTML(r,idx,saved){
  const pgClass=(r.paygrade||'').toLowerCase();
  let rowBg='';
  if((r.lateAbsentEquivalent||0)>=1&&(r.actualAbsentDays||0)>=2)rowBg='background:var(--accent-urgent-soft)';
  else if((r.advanceDeduction||0)>0&&(r.loanDeduction||0)>0)rowBg='background:var(--accent-warning-soft)';
  else if(idx%2===0)rowBg='background:var(--surface-2)';
  const outside=_payIsOutside(r);
  const dash='—';
  const statusBadge=r._notCreated
    ?`<span style="background:var(--surface-2);color:var(--muted);padding:2px 8px;border-radius:8px;font-size:11px;font-weight:700;letter-spacing:.04em" title="No payslip has been made for this period yet">not created</span>`
    :saved&&r._status==='approved'
    ?`<span style="background:var(--accent-warning-soft);color:var(--accent-warning);padding:2px 8px;border-radius:8px;font-size:11px;font-weight:700;letter-spacing:.04em">APPROVED</span>`
    :saved&&r._status==='paid'
    ?(outside
      ?`<span style="background:var(--accent-success-soft);color:var(--accent-success);padding:2px 8px;border-radius:8px;font-size:11px;font-weight:700;letter-spacing:.04em" title="${_hrmEsc(r.notes||'Paid outside the app')}">Paid outside the app</span>`
      :`<span style="background:var(--accent-success-soft);color:var(--accent-success);padding:2px 8px;border-radius:8px;font-size:11px;font-weight:700;letter-spacing:.04em">PAID</span>`)
    :'';
  const loanVar=r.loanVariable&&!(r.loanDeduction>0)?`<div style="font-size:11px;color:var(--accent-warning);font-weight:600">variable</div>`:'';
  return`<tr style="${rowBg};border-bottom:1px solid var(--border)">
    <td style="padding:10px 8px">${idx}</td>
    <td style="padding:10px 8px"><div style="font-weight:600">${_hrmEsc(r.employeeName||'—')}</div><div style="font-size:12px;color:var(--muted)">${_hrmEsc(r.designation||'—')}</div></td>
    <td style="padding:10px 8px;color:var(--muted)">${_hrmEsc(r.department||'—')}</td>
    <td style="padding:10px 8px;text-align:center"><span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(r.paygrade||'—')}</span></td>
    <td style="padding:10px 8px;text-align:right">${_hrmFmtPKR(r.basicSalary)}</td>
    <td style="padding:10px 8px;text-align:center">${outside?dash:(r.workingDays||30)}</td>
    <td style="padding:10px 8px;text-align:center;color:var(--accent-success);font-weight:600">${outside?dash:(r.presentDays||0)}</td>
    <td style="padding:10px 8px;text-align:center;color:var(--accent-urgent);font-weight:600">${outside?dash:(r.effectiveAbsentDays||0)}</td>
    <td style="padding:10px 8px;text-align:right;font-weight:600">${_hrmFmtPKR(r.grossSalary)}</td>
    <td style="padding:10px 8px;text-align:right;color:var(--accent-urgent)">${(r.advanceDeduction||0)>0?'- ':''}${_hrmFmtPKR(r.advanceDeduction)}</td>
    <td style="padding:10px 8px;text-align:right">${(r.loanDeduction||0)>0?'- ':''}${_hrmFmtPKR(r.loanDeduction)}${loanVar}</td>
    <td style="padding:10px 8px;text-align:right">${((r.otherDeductions||0)+(r.purchasingDeduction||0))>0?'- ':''}${_hrmFmtPKR((r.otherDeductions||0)+(r.purchasingDeduction||0))}</td>
    <td style="padding:10px 8px;text-align:right;font-weight:700;background:var(--accent-success-soft);color:var(--accent-success)">${_hrmFmtPKR(r.netPayable)}</td>
    <td style="padding:10px 8px;text-align:center;white-space:nowrap">${statusBadge} <button class="btn-outline" style="font-size:12px;padding:5px 10px" onclick="window.openPayslip(${_hrmJsArg(r._payslipId||'')},${_hrmJsArg(r.employeeId)})">View</button></td>
  </tr>`;
}

window.payrollSetCycle=function(cycle){
  _payrollCycle=_payCycleOf(cycle);
  _payrollPeriodKey='';
  _payRerender();
};
window.payrollSetPeriod=function(key){
  _payrollPeriodKey=key;
  _payRerender();
};
// Older callers picked a month by its YYYY-MM key.
window.payrollSetMonth=function(key){
  _payrollCycle='monthly';
  _payrollPeriodKey=key+'-01';
  _payrollMonth=key;
  _payRerender();
};

// The paid payslips as the server has them now (not as this tab last saw
// them). An offline cached answer is refused: it could be missing a payment.
// With an employee id, only THAT employee's payslips are read (one single-field
// query, then filtered to the paid ones), which is all a single mark-paid needs.
async function _payFetchPaidSlips(employeeId){
  const snap=employeeId
    ?await getDocs(query(collection(db,'payslips'),where('employeeId','==',employeeId)))
    :await getDocs(query(collection(db,'payslips'),where('status','==','paid')));
  if(snap&&snap.metadata&&snap.metadata.fromCache)throw new Error("couldn't read the latest payslips (offline?). Try again once you're connected.");
  const all=snap.docs.map(d=>({...d.data(),_id:d.id}));
  const ids=new Set(all.map(s=>s._id));
  const fresh=all.filter(s=>s.status==='paid');
  return fresh.concat(allPayslips.filter(s=>s.status==='paid'&&!ids.has(s._id)&&(!employeeId||s.employeeId===employeeId)));
}

// Shift timings Phase 2: the absent-day deduction of a payslip split into separate lines (absent days, lates, early leaves, missing
// punch-outs) once early leaves or missing punch-outs cost a day. Returns [[label,amount],...] summing EXACTLY to slip.absentDeduction, or
// null (the payslip then shows its single line, exactly as before). Each line is days x the daily rate, capped by what is left of the total,
// and the last line takes the remainder, so rounding and the pay cap can never make the lines disagree with the total.
function _payAbsentLines(slip){
  if(!slip||slip.earlyAbsentEquivalent===undefined&&slip.missingOutAbsentEquivalent===undefined)return null;
  const earlyEq=Math.max(0,Number(slip.earlyAbsentEquivalent)||0),missEq=Math.max(0,Number(slip.missingOutAbsentEquivalent)||0);
  if(!(earlyEq>0||missEq>0))return null;
  const total=Math.max(0,Math.round(Number(slip.absentDeduction)||0));
  const lateEq=Math.max(0,Number(slip.lateAbsentEquivalent)||0);
  const absentDays=Math.max(0,(Number(slip.effectiveAbsentDays)||0)-lateEq-earlyEq-missEq);
  const rate=(Number(slip.monthlyBasic)>0&&Number(slip.workingDays)>0)?Number(slip.monthlyBasic)/Number(slip.workingDays):(Number(slip.dailyRate)||0);
  const parts=[['Absent',absentDays],['Lates',lateEq],['Early leaves',earlyEq],['Missing punch-outs',missEq]].filter(x=>x[1]>0);
  if(!parts.length)return null;
  let left=total;
  const dd=n=>n+(n===1?' day':' days');
  return parts.map((x,i)=>{
    const amt=i===parts.length-1?left:Math.min(Math.round(x[1]*rate),left);
    left-=amt;
    return[x[0]+' ('+dd(x[1])+')',amt];
  });
}
// The same payslip's early-leave and missing-punch-out counts for display ('' when it carries none).
function _payEarlyNote(slip){
  if(!slip||slip.earlyLeaves===undefined)return'';
  const e=Number(slip.earlyLeaves)||0,m=Number(slip.missingOuts)||0;
  if(!e&&!m&&!slip.excusesUnread)return'';
  const parts=[];
  if(e)parts.push(e+(e===1?' early leave':' early leaves'));
  if(m)parts.push(m+(m===1?' missing punch-out':' missing punch-outs'));
  let t=parts.join(' and ')+' counted';
  if(slip.excusesUnread)t+='. Excuses could not be read, so none of these were charged';
  return t+'.';
}

// One payslip document for a computed row.
function _paySlipData(r,period,runId,id){
  return Object.assign({
    id,
    payrollRunId:runId,
    month:period.month,
    cycle:period.cycle,
    periodStart:period.periodStart,
    periodEnd:period.periodEnd,
    periodLabel:period.label,
    employeeId:r.employeeId,
    employeeName:r.employeeName||'',
    designation:r.designation,
    department:r.department,
    paygrade:r.paygrade,
    basicSalary:r.basicSalary,
    monthlyBasic:r.monthlyBasic,
    workingDays:r.workingDays,
    presentDays:r.presentDays,
    lateDays:r.lateDays,
    lateAbsentEquivalent:r.lateAbsentEquivalent,
    effectiveAbsentDays:r.effectiveAbsentDays,
    actualAbsentDays:r.actualAbsentDays,
    dailyRate:r.dailyRate,
    absentDeduction:r.absentDeduction,
    grossSalary:r.grossSalary,
    advanceDeduction:r.advanceDeduction,
    loanDeduction:r.loanDeduction,
    loanVariable:!!r.loanVariable,
    purchasingDeduction:r.purchasingDeduction,
    otherDeductions:r.otherDeductions,
    totalDeductions:r.totalDeductions,
    netPayable:r.netPayable,
    status:'draft',
    paidVia:'',
    paidOn:'',
    paidBy:'',
    notes:'',
    manualAdjustments:[]
  },_payEarlyFields(r),Array.isArray(r.correctedDays)&&r.correctedDays.length?{correctedDays:r.correctedDays.slice()}:{},Array.isArray(r.leaveDays)&&r.leaveDays.length?{leaveDays:r.leaveDays.map(x=>Object.assign({},x))}:{});
}
// The early-leave / missing-punch-out keys of a computed row, only when it carries them (templates in force); {} otherwise.
function _payEarlyFields(r){
  if(!r||r.earlyLeaves===undefined)return{};
  const o={earlyLeaves:r.earlyLeaves,missingOuts:r.missingOuts,earlyAbsentEquivalent:r.earlyAbsentEquivalent,missingOutAbsentEquivalent:r.missingOutAbsentEquivalent};
  if(r.excusesUnread)o.excusesUnread=true;
  return o;
}

// What a run writes: the payslip of each computed row (a slip written before pay cycles keeps its own id, a new one gets
// the deterministic id) and the "strays" — this run's existing payslips whose employee is no longer in it (inactive, on
// another cycle, paid for overlapping days). Shared by the confirm (which counts them) and the write, so they cannot differ.
function _payRunPlan(period,calc,existing,memSlips){
  const runId=existing?existing._id:_payRunId(period);
  const targets=calc.rows.map(r=>{const m=memSlips.find(s=>s.employeeId===r.employeeId);return{row:r,id:m?m._id:_paySlipId(runId,r.employeeId)};});
  const targetIds=new Set(targets.map(t=>t.id));
  return{runId,targets,strays:memSlips.filter(s=>!targetIds.has(s._id))};
}
// A draft payslip somebody has worked on by hand: an override (every saved edit logs one — the installment of a variable loan
// is typed this way) or a note. Re-processing rewrites a draft from the calculation, so these are lost.
function _payIsEdited(s){
  return !!s&&((Array.isArray(s.manualAdjustments)&&s.manualAdjustments.length>0)||(typeof s.notes==='string'&&s.notes.trim()!==''));
}
function _payNameList(slips,max){
  const names=slips.map(s=>s.employeeName||s._id);
  return names.length>max?`${names.slice(0,max).join(', ')} and ${names.length-max} more`:names.join(', ');
}
// Write one run and its draft payslips in ONE transaction. A payslip already
// PAID (read live inside the transaction, not trusted from memory) is never
// overwritten or deleted; it stays in the run and in its totals. Drafts of
// people who are no longer in the run (inactive, another cycle, skipped for an
// overlap) are deleted. Needs a connection: a transaction cannot be queued.
async function _payWriteRun(period,calc,existing,memSlips){
  // DEPRECATED (Phase B): kept for a later cleanup PR; reachable from no screen.
  const{runId,targets,strays}=_payRunPlan(period,calc,existing,memSlips);
  if(targets.length+strays.length>_PAY_TX_MAX)throw new Error(`Too many payslips for one run (${targets.length+strays.length}; the limit is ${_PAY_TX_MAX}).`);
  const processedAt=Date.now();
  return runTransaction(hdb,async tx=>{
    const runRef=doc(db,'payroll_runs',runId);
    const runSnap=await tx.get(runRef);
    if(runSnap.exists()&&(runSnap.data()||{}).status==='paid')throw new Error('This period was marked paid while you were looking. Reload the page to see it.');
    const tSnaps=[],sSnaps=[];
    for(const t of targets)tSnaps.push(await tx.get(doc(db,'payslips',t.id)));
    for(const s of strays)sSnaps.push(await tx.get(doc(db,'payslips',s._id)));
    // every read is done: decide, then write
    const written=[],kept=[],deleted=[];
    targets.forEach((t,i)=>{
      const live=tSnaps[i].exists()?tSnaps[i].data():null;
      if(live&&live.status==='paid'){kept.push({...live,_id:t.id});return;}
      const data=_paySlipData(t.row,period,runId,t.id);
      tx.set(doc(db,'payslips',t.id),data);
      written.push({...data,_id:t.id});
    });
    strays.forEach((s,i)=>{
      if(!sSnaps[i].exists())return;
      const live=sSnaps[i].data();
      if(live.status==='paid'){kept.push({...live,_id:s._id});return;}
      tx.delete(doc(db,'payslips',s._id));
      deleted.push(s._id);
    });
    const all=written.concat(kept);
    const runData={
      id:runId,
      month:period.month,
      year:Number(period.periodStart.slice(0,4)),
      monthName:new Date(Number(period.periodStart.slice(0,4)),Number(period.periodStart.slice(5,7))-1,1).toLocaleDateString('en-GB',{month:'long'}),
      cycle:period.cycle,
      periodStart:period.periodStart,
      periodEnd:period.periodEnd,
      periodLabel:period.label,
      status:'processed',
      processedBy:session.name,
      processedAt,
      ..._payRunTotals(all),
      notes:''
    };
    tx.set(runRef,runData);
    return{run:{...runData,_id:runId},written,kept,deleted};
  });
}

window.processPayroll=async function(){
  // DEPRECATED (Phase B): kept for a later cleanup PR; reachable from no screen.
  if(!_canProcessPayroll())return showToast('Only Afnan or Ammar can process payroll.',true);
  if(_payProcessBusy)return;
  // With no employee list nobody is eligible, so every draft of the run would be deleted as a stray: refuse instead.
  if((typeof hrmDataLoaded!=='undefined'&&!hrmDataLoaded)||!allEmployees.length)return showToast('The employee list did not load — nothing was changed. Reload the page and try again.',true);
  const period=_payCurrentPeriod();
  const label=period.label;
  if(period.periodStart>_payTodayPkt())return showToast(`${label} hasn't started yet, so it can't be processed.`,true);
  const existing=_payrollRunForPeriod(period);
  const memSlips=_payslipsForRun(period);
  // paid lock: a period whose payslips are all paid is not recomputed.
  if(existing&&_payRunStatus(existing,memSlips)==='paid'){
    showToast('This period is already paid and locked. Re-processing is disabled.',true);
    return;
  }
  _payProcessBusy=true;
  try{
    showToast('Checking attendance and payslips…');
    let calc;
    try{
      // paid payslips as the server has them now, so nobody is paid twice for the same days
      const paid=await _payFetchPaidSlips();
      calc=await _computePayrollForPeriod(period,{paidSlips:paid});
    }catch(e){return showToast('Payroll error: '+e.message,true);}
    if(!calc.rows.length&&!memSlips.length){
      return showToast(`Nothing to process for ${label}: no active employees on the ${HRM_PAY_CYCLES[period.cycle].label.toLowerCase()} cycle${calc.skipped.length?` (${calc.skipped.length} skipped because they are already paid for overlapping days)`:''}.`,true);
    }
    const warn=_payWarningLines(period,calc);
    const keptPaid=memSlips.filter(s=>s.status==='paid').length;
    const verb=existing?'Re-process':'Process';
    const msg=[`${verb} payroll for ${label}?`,''];
    if(warn.length){msg.push('Please check:');warn.forEach(l=>msg.push('• '+l));msg.push('');}
    if(keptPaid)msg.push(`${keptPaid} payslip${keptPaid===1?'':'s'} already paid will be kept exactly as they are.`,'');
    // Re-processing rewrites every DRAFT from the calculation: say what that throws away (typed installments, overrides) and who is dropped.
    const plan=_payRunPlan(period,calc,existing,memSlips);
    const reset=plan.targets.map(t=>memSlips.find(m=>m._id===t.id)).filter(m=>m&&m.status!=='paid'&&_payIsEdited(m));
    const dropped=plan.strays.filter(m=>m.status!=='paid');
    if(reset.length)msg.push(`${reset.length} edited payslip${reset.length===1?'':'s'} will be RESET to the calculated figures — a typed loan installment, an override and its history are lost: ${_payNameList(reset,8)}.`,'');
    if(dropped.length)msg.push(`${dropped.length} draft payslip${dropped.length===1?'':'s'} will be DELETED because the employee is no longer in this run (inactive, on another cycle, or already paid for these days): ${_payNameList(dropped,8)}.`,'');
    msg.push("This will calculate salaries from current attendance data and create draft payslips. No money is moved until you mark them paid.");
    if(!confirm(msg.join('\n')))return;
    showToast('Processing payroll…');
    const res=await _payWriteRun(period,calc,existing,memSlips);
    // Update local state only now that the transaction committed
    const gone=new Set(res.deleted);
    allPayslips=allPayslips.filter(s=>!gone.has(s._id));
    res.written.concat(res.kept).forEach(sl=>{
      const i=allPayslips.findIndex(x=>x._id===sl._id);
      if(i>=0)allPayslips[i]=sl;else allPayslips.push(sl);
    });
    const ri=allPayrollRuns.findIndex(x=>x._id===res.run._id);
    if(ri>=0)allPayrollRuns[ri]=res.run;else allPayrollRuns.unshift(res.run);
    const net=res.run.totalNetPayable;
    await logActivity('Payroll processed',`${label} — ${res.run.totalEmployees} employees · ${_hrmFmtPKR(net)} net`);
    showToast(`Payroll processed for ${label} · ${res.run.totalEmployees} employees · ${_hrmFmtPKR(net)} net${calc.skipped.length?` · ${calc.skipped.length} skipped (already paid)`:''}`);
    _payRerender();
  }catch(e){showToast('Payroll error: '+e.message,true);}
  finally{_payProcessBusy=false;}
};

// ── Marking payslips paid (Dec 2026) ────────────────────────────────────
// Paying a payslip is what MOVES money: the employee's advance and loan
// balances drop, the loan records get a payment, the advance requests are paid
// down. All of it happens in ONE transaction per payslip, and the payslip's own
// status is read INSIDE that transaction, so a payslip can never be applied twice
// (a second tab, a double press, "Mark all" after a single pay): the second
// attempt finds it paid and refuses. Nothing here ever writes a payroll run — a
// single payslip can be paid by Mustafa, whom the rules refuse on payroll_runs;
// the run's status is DERIVED from its payslips. Document CONTENT always comes
// from the transaction's own reads; only the ids to read come from memory.
const _payMarkBusy=new Set();   // payslip ids with a mark-paid in flight on this page

function _payPlain(x){const n=Number(x);return isFinite(n)&&n>0?n:0;}
function _payR2(n){return Math.round(n*100)/100;}
// What a paid payslip really took from the balances (it can be less than the
// payslip says when a balance had moved since processing).
function _payAppliedOf(s){
  const a=s&&s.applied;
  return{advance:a&&typeof a.advance==='number'?a.advance:_payPlain(s&&s.advanceDeduction),
         loan:a&&typeof a.loan==='number'?a.loan:_payPlain(s&&s.loanDeduction)};
}
// The totals a run carries, from ALL of its payslips; "cleared" counts the paid ones only.
function _payRunTotals(slips){
  const list=slips||[];
  const sum=f=>list.reduce((a,x)=>a+(x[f]||0),0);
  const paid=list.filter(x=>x.status==='paid');
  return{
    totalEmployees:list.length,
    totalGrossSalary:sum('grossSalary'),
    totalDeductions:sum('totalDeductions'),
    totalNetPayable:sum('netPayable'),
    totalAdvanceCleared:paid.reduce((a,x)=>a+_payAppliedOf(x).advance,0),
    totalLoanCleared:paid.reduce((a,x)=>a+_payAppliedOf(x).loan,0)
  };
}
// Oldest first by approvedAt; a tie is broken by id so every screen agrees.
function _payOldestFirst(list){
  return list.slice().sort((a,b)=>((a.approvedAt||0)-(b.approvedAt||0))||String(a._id).localeCompare(String(b._id)));
}
// What a record still owes. One written without a remainingBalance at all (a salary-sheet import) is owed in full: its
// total (a loan) or its amount (an advance request). ONLY an absent field falls back — a 0 is a 0, junk counts as nothing.
function _payLeft(d,fullField){
  if(!d)return 0;
  const r=d.remainingBalance;
  return _payPlain(r===undefined||r===null?d[fullField]:r);
}
// Loans that can take a payment: this employee's, ACTIVE (not paused, completed or removed), money left. Each comes back
// as a copy whose remainingBalance is what it really owes (see _payLeft); the stored document is never touched here.
function _payLoanTargets(docs,employeeId){
  return _payOldestFirst((docs||[]).filter(l=>l&&l.employeeId===employeeId&&l.status==='active'&&_payLeft(l,'totalAmount')>0)
    .map(l=>Object.assign({},l,{remainingBalance:_payLeft(l,'totalAmount')})));
}
// Advance requests that can be paid down: this employee's, approved (or already handed over = 'paid'), money left,
// and approved AFTER the employee's latest "Clear active advances" (clearedAt, 0 = never cleared) — a request
// that was cleared by hand must not soak up a later repayment.
function _payAdvanceTargets(docs,employeeId,clearedAt){
  return _payOldestFirst((docs||[]).filter(a=>a&&a.employeeId===employeeId&&(a.status==='approved'||a.status==='paid')&&_payLeft(a,'amount')>0&&(!clearedAt||(a.approvedAt||0)>clearedAt))
    .map(a=>Object.assign({},a,{remainingBalance:_payLeft(a,'amount')})));
}
function _payClearedAt(emp){
  return Math.max(0,...(Array.isArray(emp&&emp.advanceClears)?emp.advanceClears:[]).map(c=>Number(c&&c.at)||0));
}
// Give `amount` to the targets in order, each up to what it has left. rest = what no record could take.
function _payAllocate(targets,amount){
  let left=Math.max(0,Math.round(Number(amount)||0));
  const parts=[];
  for(const t of targets){
    if(left<=0)break;
    const rem=_payPlain(t.remainingBalance),take=Math.min(rem,left);
    if(take<=0)continue;
    parts.push({doc:t,amount:take,remainingAfter:_payR2(rem-take)});
    left-=take;
  }
  return{parts,rest:left};
}
// The ids a payslip of another cycle could have for this employee over these days (the ids are deterministic).
function _payOverlapSlipIds(employeeId,period){
  const out=[];
  Object.keys(HRM_PAY_CYCLES).forEach(c=>{
    let p=_payPeriodOf(c,period.periodStart),guard=0;
    while(p&&p.periodStart<=period.periodEnd&&guard++<60){
      if(_payOverlap(p,period)&&!_paySamePeriod(p,period))out.push(_paySlipId(_payRunId(p),employeeId));
      p=_payPeriodOf(c,_payAddDays(p.periodEnd,1));
    }
  });
  return out;
}
function _payMarkErr(code,msg,short){const e=new Error(msg);e.code=code;if(short)e.short=short;return e;}

/* Phase D: MARK-PAID EXTENSIONS. A later module (js/purchases.js: employee purchases; Phase E: piece work) has records that must change in
   the SAME transaction as the payslip turning paid. It registers one extension here at load time, and _payMarkPaidTx runs every registered
   extension whose `wants` says the payslip concerns it. With none registered (or none wanting the payslip) _payMarkPaidTx is exactly what
   it was. An extension is {id, wants, preIds, check, writes[, after]} (all functions, none may throw: a throw refuses the payment):
     wants(live)                  -> bool: does this payslip (the document as the transaction reads it) concern the extension?
     preIds(live)                 -> {collection:[ids]}: the documents the extension must read; read INSIDE the transaction from the LIVE
                                     payslip (never from this page's copy), before anything is written
     check(live,snaps,ctx)        -> null | {code,message,short}: the first problem refuses the payment, nothing written. snaps is
                                     {collection:{id:DocumentSnapshot}} for exactly the ids preIds named (a missing document has .exists() false)
     writes(tx,live,snaps,ctx)    -> [{coll,id,patch}]: the updates to make in the same commit (tx is for reading only; _payMarkPaidTx applies them)
     after(writes,ctx)            optional: called after the commit, to keep this page's lists in step (a throw there is ignored)
   ctx = {slipId,empId,period,now,paidOn,emp (the employee document as read, or null),mem (this page's copy of the payslip)}.
   FAIL CLOSED: a payslip that lists purchases or credits (PAY_TX_GUARD_FIELDS non-empty) but no registered extension wants it is NOT paid
   ('extension-missing'): billing them is the extension's job, and paying without it would collect the same purchases again next period. */
const PAY_TX_EXT=[];
const PAY_TX_GUARD_FIELDS=['purchaseIds','creditIds'];
function payTxRegister(ext){
  if(!ext||typeof ext!=='object'||typeof ext.id!=='string'||!ext.id)return false;
  if(['wants','preIds','check','writes'].some(k=>typeof ext[k]!=='function'))return false;
  const i=PAY_TX_EXT.findIndex(x=>x.id===ext.id);
  if(i>=0)PAY_TX_EXT[i]=ext;else PAY_TX_EXT.push(ext);
  return true;
}
// Inside the transaction, after the existing reads: every extension that wants the live payslip, with its documents read. Throws a refusal.
async function _payTxExtRead(tx,live){
  const runs=[];
  for(const ext of PAY_TX_EXT){
    let want,pre;
    try{want=!!ext.wants(live);if(want)pre=ext.preIds(live)||{};}
    catch(e){throw _payMarkErr('extension-failed',`This payslip could not be checked (${(e&&e.message)||ext.id}). Nothing was paid.`);}
    if(!want)continue;
    const snaps={};
    for(const coll of Object.keys(pre)){
      if(!/^[A-Za-z0-9_]{1,60}$/.test(coll))throw _payMarkErr('extension-failed','This payslip could not be checked (a bad collection name). Nothing was paid.');
      snaps[coll]={};
      const ids=Array.isArray(pre[coll])?pre[coll]:[];
      if(ids.length>200)throw _payMarkErr('extension-failed','This payslip lists too many records to bill in one payment. Nothing was paid.');
      for(const id of ids){
        if(typeof id!=='string'||!id||id.indexOf('/')>=0)throw _payMarkErr('extension-failed','This payslip could not be checked (a bad record id). Nothing was paid.');
        if(!snaps[coll][id])snaps[coll][id]=await tx.get(doc(db,coll,id));
      }
    }
    runs.push({ext,snaps});
  }
  const lists=PAY_TX_GUARD_FIELDS.filter(k=>Array.isArray(live&&live[k])&&live[k].length>0);
  if(lists.length&&!runs.length)throw _payMarkErr('extension-missing',
    'This payslip lists employee purchases or credits, but this page cannot bill them (the purchases module did not load). Nothing was paid. Reload the page and try again.',
    'lists purchases that cannot be billed here — reload and try again');
  return runs;
}

// The employee's own loans and advance requests as the SERVER has them now: one single-field query each (the same
// shape as the payslips read above). Their ids come from here, never from the page's lists — those can be empty or
// stale (a failed or slow load looks exactly like "no records"). Refused, with nothing changed, when either read fails
// or is only an offline cached answer: a payment must not skip a record it could not see.
async function _payFetchRecords(employeeId){
  let ls,as;
  try{
    [ls,as]=await Promise.all([
      getDocs(query(collection(db,'loans'),where('employeeId','==',employeeId))),
      getDocs(query(collection(db,'advance_requests'),where('employeeId','==',employeeId)))
    ]);
  }catch(e){throw _payMarkErr('unread-records',`Could not read this employee's loans and advance requests (${(e&&e.message)||'read failed'}) — nothing was changed.`);}
  if((ls&&ls.metadata&&ls.metadata.fromCache)||(as&&as.metadata&&as.metadata.fromCache))
    throw _payMarkErr('unread-records',"Could not read this employee's loans and advance requests (offline?) — nothing was changed. Try again once you're connected.");
  return{loans:ls.docs.map(d=>({...d.data(),_id:d.id})),advances:as.docs.map(d=>({...d.data(),_id:d.id}))};
}

// Mark ONE payslip paid. Resolves {slip,advance,loan,asked,loans,advances,...}; rejects with an Error whose
// .code is: forbidden | missing | already-paid | overlap | variable | balance-changed | carry-changed | earlier-unpaid | loan-changed | unloaded | unread-records | invalid
// (no code = the write failed).
//   opts.paidSlips     the paid payslips as the server has them (a loop passes one fresh read for all its calls)
//   opts.skipVariable  refuse (code 'variable') a payslip whose loan installment was never entered
// What the payslip withholds is exactly what the balances drop by: when the employee's balance (read inside the
// transaction) no longer covers the advance or the loan the payslip withholds, the payment is REFUSED
// (code 'balance-changed', nothing written) and the owner edits the payslip first — there is no override, because
// paying the reduced net while the balance that justified the deduction stays put short-pays the employee.
async function _payMarkPaidTx(slipId,opts){
  opts=opts||{};
  if(!_canManagePayslips())throw _payMarkErr('forbidden','Owners and Mustafa only.');
  const mem=allPayslips.find(s=>s._id===slipId);
  if(!mem)throw _payMarkErr('missing','Payslip not found.');
  if(mem.status==='paid')throw _payMarkErr('already-paid','Already paid.');
  // Phase B opts (all optional; without them this function is exactly what it was): requireApproved = only an APPROVED payslip
  // may be paid (the individual flow); paidOn = the day the money was handed over (a real YYYY-MM-DD, validated by the caller;
  // default today in Pakistan); handedOverBy = who handed it over (written on the payslip only when given).
  if(opts.requireApproved&&mem.status!=='approved')throw _payMarkErr('not-approved','This payslip is not approved yet. Approve it first.');
  {const g=_payCheckGate(mem,opts.paidWithoutCheckReason);if(g)throw _payMarkErr(g.code,g.message,g.short);}   // second check: an approved payslip is paid once checked, or with a typed reason (also re-judged inside the transaction below)
  // A payslip made one person at a time (createdVia 'individual') is paid only once approved, by whichever path asks (the old
  // "Mark Paid" button, the console, the deprecated batch): the lifecycle must not have a side door (Phase B review B6). A slip
  // with no createdVia (older payslips, batch runs, outside payments) behaves exactly as before.
  if(mem.createdVia==='individual'&&mem.status!=='approved'&&!_payIsOutside(mem))throw _payMarkErr('not-approved','This payslip is not approved yet. Approve it first.');
  if(opts.paidOn!==undefined&&opts.paidOn!==null&&(typeof opts.paidOn!=='string'||_payBadDay(opts.paidOn)))throw _payMarkErr('invalid','The "paid on" date is not a real day.');
  const paidOnDay=(typeof opts.paidOn==='string'&&opts.paidOn)?opts.paidOn:null;
  const handedOverBy=(opts.handedOverBy!==undefined&&opts.handedOverBy!==null&&String(opts.handedOverBy).trim()!=='')?String(opts.handedOverBy).trim():null;
  const empId=mem.employeeId,period=_payDocPeriod(mem);
  if(!period||!empId)throw _payMarkErr('invalid','This payslip has no employee or pay period.');
  // loans and advance requests must be loaded, or the payment would only move the employee's balances
  if(typeof hrmS4DataLoaded!=='undefined'&&!hrmS4DataLoaded&&typeof loadHRMSession4Data==='function')await loadHRMSession4Data();
  if(typeof hrmS4DataLoaded!=='undefined'&&!hrmS4DataLoaded)throw _payMarkErr('unloaded',"The loans and advances haven't loaded yet. Reload the page and try again.");
  // 1. Paid for overlapping days? Read from the server NOW (an offline cached answer is refused).
  const paid=opts.paidSlips||await _payFetchPaidSlips(empId);
  const hit=_payPaidOverlaps(empId,period,paid.filter(x=>x._id!==slipId));
  if(hit.length){const ls=hit.map(h=>_payDocPeriod(h).label).join(', ');throw _payMarkErr('overlap',`${mem.employeeName||'This employee'} already has a paid payslip for ${ls}, which overlaps ${period.label}.`,`already paid for ${ls}, which overlaps this period`);}
  // ids to re-read INSIDE the transaction: every payslip of this employee that overlaps these days (any status, any
  // cycle) — one of them could be paid by another tab between the read above and the commit
  const ovIds=new Set(_payOverlapSlipIds(empId,period));
  paid.concat(allPayslips).forEach(x=>{
    const xp=x&&_payDocPeriod(x);
    if(xp&&x.employeeId===empId&&x._id!==slipId&&_payOverlap(xp,period)&&!_paySamePeriod(xp,period))ovIds.add(x._id);
  });
  ovIds.delete(slipId);
  // Phase C carry (js/payroll-individual.js, behind typeof: a build without it pays exactly as before): the payslips that decide what THIS one
  // carries in (the latest paid slip ending before it), re-read inside the transaction.
  const carryIds=typeof pindCarryCandidateIds==='function'?pindCarryCandidateIds(empId,period,slipId,paid):[];
  // the loan and advance-request records that could take a payment: found by a SERVER read of this employee's records
  // (their content is re-read inside the transaction below); a record with no remainingBalance is owed in full
  const recs=await _payFetchRecords(empId);
  // Phase D (js/payroll-individual.js, behind typeof): the person's purchases still owed, read from the server, so an out-of-order payment can be
  // judged on them (a failed read refuses: nothing is paid on a guess)
  let purPend=null;
  if(typeof pindPurPending==='function'&&mem.deductionDetail&&Array.isArray(mem.deductionDetail.order)){
    try{purPend=await pindPurPending(empId,period.periodEnd);}
    catch(e){throw _payMarkErr('unread-records',(e&&e.message)||"Could not read this employee's purchases — nothing was changed.");}
  }
  const loanIds=recs.loans.filter(l=>l.status!=='removed'&&l.status!=='completed'&&_payLeft(l,'totalAmount')>0).map(l=>l._id);
  const advIds=recs.advances.filter(a=>(a.status==='approved'||a.status==='paid')&&_payLeft(a,'amount')>0).map(a=>a._id);
  const slipRef=doc(db,'payslips',slipId),empRef=doc(db,'employees',empId);
  let res;
  try{res=await runTransaction(hdb,async tx=>{
    // ── every read first ──
    const sSnap=await tx.get(slipRef);
    if(!sSnap.exists())throw _payMarkErr('missing','This payslip no longer exists. Reload the page.');
    const live=sSnap.data();
    if(live.status==='paid')throw _payMarkErr('already-paid','Already paid.');
    if(opts.requireApproved&&live.status!=='approved')throw _payMarkErr('not-approved','This payslip is not approved (any more). Reload the page.');
    if(live.createdVia==='individual'&&live.status!=='approved'&&live.paidExternally!==true)throw _payMarkErr('not-approved','This payslip is not approved (any more). Reload the page.');
    {const g=_payCheckGate(live,opts.paidWithoutCheckReason);if(g)throw _payMarkErr(g.code,g.message,g.short);}
    {const g=_payZeroReasonGate(live);if(g)throw _payMarkErr(g.code,g.message,g.short);}
    if(live.employeeId!==empId)throw _payMarkErr('invalid','This payslip belongs to another employee now. Reload the page.');
    if(opts.skipVariable&&live.loanVariable)throw _payMarkErr('variable','loan installment not entered');
    const eSnap=await tx.get(empRef);
    const ovSnaps=[];for(const id of ovIds)ovSnaps.push(await tx.get(doc(db,'payslips',id)));
    const carrySnaps=[];for(const id of carryIds)carrySnaps.push(await tx.get(doc(db,'payslips',id)));
    const lSnaps=[];for(const id of loanIds)lSnaps.push(await tx.get(doc(db,'loans',id)));
    const aSnaps=[];for(const id of advIds)aSnaps.push(await tx.get(doc(db,'advance_requests',id)));
    const extRuns=PAY_TX_EXT.length||PAY_TX_GUARD_FIELDS.some(k=>Array.isArray(live[k])&&live[k].length)?await _payTxExtRead(tx,live):[];   // Phase D (none registered: nothing)
    // ── decide ──
    for(const sn of ovSnaps){
      if(!sn.exists())continue;
      const d={...sn.data(),_id:sn.id},dp=_payDocPeriod(d);
      if(d.employeeId===empId&&d.status==='paid'&&dp&&!_paySamePeriod(dp,period)&&_payOverlap(dp,period))
        throw _payMarkErr('overlap',`${mem.employeeName||'This employee'} already has a paid payslip for ${dp.label}, which overlaps ${period.label}.`,`already paid for ${dp.label}, which overlaps this period`);
    }
    // A payslip made with the deduction policy carried in what the person's last PAID payslip left unpaid. If another payslip was paid
    // since (the usual case: this period was approved while an EARLIER period was still open, and that one was paid first), what it
    // carries is no longer what the payslip says: collecting it would take the same shortfall twice, or miss one. REFUSED, nothing written.
    const carryProblem=typeof pindCarryProblem==='function'?pindCarryProblem(live,slipId,empId,period,paid,carrySnaps,eSnap.exists()?eSnap.data():null,purPend):null;
    if(carryProblem)throw _payMarkErr(carryProblem.code||'carry-changed',carryProblem.message,carryProblem.short);
    const emp=eSnap.exists()?eSnap.data():null;
    const asked={advance:Math.round(_payPlain(live.advanceDeduction)),loan:Math.round(_payPlain(live.loanDeduction))};
    // The balances as they are NOW (they may have changed since processing). If one no longer covers what this payslip
    // withholds, nothing is paid: the net on the payslip was reduced by that amount, and the balance would not drop by it.
    // A shortfall of less than one whole rupee (a fractional balance next to a whole-rupee deduction) is rounding, not a
    // change, and does not block the payment.
    const advRaw=emp?Math.max(0,Number(emp.advanceBalance)||0):0,loanRaw=emp?Math.max(0,Number(emp.loanBalance)||0):0;
    if(emp){
      const short=[],which=[];
      if(asked.advance-advRaw>=1){short.push(`${_hrmFmtPKR(asked.advance)} advance but only ${_hrmFmtPKR(Math.round(advRaw))} remains`);which.push('advance');}
      if(asked.loan-loanRaw>=1){short.push(`${_hrmFmtPKR(asked.loan)} loan but only ${_hrmFmtPKR(Math.round(loanRaw))} remains`);which.push('loan');}
      if(short.length)throw _payMarkErr('balance-changed',
        `${mem.employeeName||'This employee'}'s payslip withholds ${short.join(' and ')} — edit the payslip's ${which.join(' and ')} deduction${which.length>1?'s':''}, then mark it paid.`,
        `withholds ${short.join(' and ')} — edit the payslip first`);
    }
    // never take more than the balance holds (whole rupees; what is left of a rounding difference is not taken)
    const advBal=Math.round(advRaw),loanBal=Math.round(loanRaw);
    const advance=emp?Math.min(asked.advance,advBal):0,loan=emp?Math.min(asked.loan,loanBal):0;
    const loanDocs=lSnaps.filter(x=>x.exists()).map(x=>({...x.data(),_id:x.id}));
    const advDocs=aSnaps.filter(x=>x.exists()).map(x=>({...x.data(),_id:x.id}));
    const la=emp?_payAllocate(_payLoanTargets(loanDocs,empId),loan):{parts:[],rest:0};
    const aa=emp?_payAllocate(_payAdvanceTargets(advDocs,empId,_payClearedAt(emp)),advance):{parts:[],rest:0};
    // A payslip made with an active CALCULATED (policy) loan withholds against that loan's record. If the loan was paused, finished or
    // reduced since (so part of what is withheld has no active loan record to go on), the money would be taken from pay and land on
    // nothing: REFUSED, nothing written (the payslip is recalculated against the loan as it is now).
    const ddl=live.deductionDetail&&live.deductionDetail.loan;
    if(emp&&la.rest>0&&ddl&&ddl.calc===true)
      throw _payMarkErr('loan-changed',`${mem.employeeName||'This employee'}'s payslip withholds ${_hrmFmtPKR(asked.loan)} for a loan, but ${_hrmFmtPKR(la.rest)} of it has no active loan to go on any more (the loan was paused, finished or reduced since the payslip was made). Nothing was paid. Set the payslip back to a draft, recalculate it and approve it again.`,'the loan changed since the payslip was made — recalculate it');
    const now=Date.now();
    // Phase D: the extensions judge the payslip against the records they just read; the first problem refuses, nothing written
    let extWrites=[];
    if(extRuns.length){
      const ectx={slipId,empId,period,now,paidOn:paidOnDay||_payTodayPkt(),emp,mem};
      for(const r of extRuns){
        let pr;
        try{pr=r.ext.check(live,r.snaps,ectx);}
        catch(e){throw _payMarkErr('extension-failed',`This payslip could not be checked (${(e&&e.message)||r.ext.id}). Nothing was paid.`);}
        if(pr)throw _payMarkErr(pr.code||'extension-failed',pr.message||'This payslip cannot be paid.',pr.short);
      }
      for(const r of extRuns){
        let ws;
        try{ws=r.ext.writes(tx,live,r.snaps,ectx);}
        catch(e){throw _payMarkErr('extension-failed',`This payslip could not be billed (${(e&&e.message)||r.ext.id}). Nothing was paid.`);}
        if(!Array.isArray(ws)||ws.some(w=>!w||typeof w.coll!=='string'||typeof w.id!=='string'||!w.coll||!w.id||!w.patch||typeof w.patch!=='object'))
          throw _payMarkErr('extension-failed','This payslip could not be billed (an extension returned something unusable). Nothing was paid.');
        ws.forEach(w=>extWrites.push({ext:r.ext.id,coll:w.coll,id:w.id,patch:w.patch}));
      }
    }
    const slipPatch={status:'paid',paidOn:paidOnDay||_payTodayPkt(),paidBy:session.name,paidAt:now,
      appliedLoans:la.parts.map(p=>({loanId:p.doc._id,amount:p.amount})),
      appliedAdvances:aa.parts.map(p=>({requestId:p.doc._id,amount:p.amount})),
      applied:{at:now,by:session.u,advance,loan}};
    if(handedOverBy!==null)slipPatch.handedOverBy=handedOverBy;
    // Paid with no valid check (reason typed, judged on the LIVE slip): the slip says so, with who, when and why, and the history gets a line
    if(_payUnchecked(live)){
      slipPatch.paidWithoutCheck=true;slipPatch.paidWithoutCheckReason=_payNoCheckReason(opts.paidWithoutCheckReason);
      slipPatch.paidWithoutCheckBy=session.u;slipPatch.paidWithoutCheckByName=session.name;slipPatch.paidWithoutCheckAt=now;
      slipPatch.manualAdjustments=(Array.isArray(live.manualAdjustments)?live.manualAdjustments:[]).concat([{by:session.name,at:now,reason:'paid without check',changes:{}}]);
    }
    // ── then write ──
    tx.update(slipRef,slipPatch);
    let empPatch=null;
    if(emp&&(advance>0||loan>0)){
      empPatch={advanceBalance:Math.max(0,(Number(emp.advanceBalance)||0)-advance),loanBalance:Math.max(0,(Number(emp.loanBalance)||0)-loan),updatedAt:now};
      tx.update(empRef,empPatch);
    }
    const loanPatches=la.parts.map(p=>{
      const l=p.doc;
      const patch={remainingBalance:p.remainingAfter,paymentHistory:(Array.isArray(l.paymentHistory)?l.paymentHistory:[]).concat([{month:period.month,period:period.label,slipId,amountDeducted:p.amount,remainingAfter:p.remainingAfter}])};
      if(p.remainingAfter<=0){patch.remainingBalance=0;patch.status='completed';patch.completedAt=now;}
      tx.update(doc(db,'loans',l._id),patch);
      return{id:l._id,patch,amount:p.amount,completed:p.remainingAfter<=0};
    });
    const advPatches=aa.parts.map(p=>{
      const a=p.doc;
      const patch={remainingBalance:p.remainingAfter};
      if(p.remainingAfter<=0){patch.remainingBalance=0;patch.status='paid';patch.repaidAt=now;if(!a.paidOn)patch.paidOn=slipPatch.paidOn;}
      tx.update(doc(db,'advance_requests',a._id),patch);
      return{id:a._id,patch,amount:p.amount,completed:p.remainingAfter<=0};
    });
    extWrites.forEach(w=>tx.update(doc(db,w.coll,w.id),w.patch));
    return{slipPatch,empPatch,loanPatches,advPatches,advance,loan,asked,empMissing:!emp,loanRest:la.rest,advanceRest:aa.rest,
      extWrites,extRuns:extRuns.map(r=>r.ext),extCtx:extRuns.length?{slipId,empId,period,now,paidOn:slipPatch.paidOn,emp,mem}:null};
  });}catch(e){
    // the server says it is already paid but this page showed it open: show what the server has
    if(e&&e.code==='already-paid'){try{const sn=await getDoc(slipRef);if(sn.exists())Object.assign(mem,sn.data());}catch(_){}}
    throw e;
  }
  // The transaction committed: only now does this page's memory move.
  Object.assign(mem,res.slipPatch);
  const emp=allEmployees.find(e=>e._id===empId);
  if(emp&&res.empPatch)Object.assign(emp,res.empPatch);
  res.loanPatches.forEach(p=>{const l=allLoans.find(x=>x._id===p.id);if(l)Object.assign(l,p.patch);});
  res.advPatches.forEach(p=>{const a=allAdvances.find(x=>x._id===p.id);if(a)Object.assign(a,p.patch);});
  // Phase D: let each extension that wrote keep this page's own lists in step (never throws)
  res.extRuns.forEach(ext=>{
    if(typeof ext.after!=='function')return;
    try{ext.after(res.extWrites.filter(w=>w.ext===ext.id),res.extCtx);}catch(_e){}
  });
  const out={slip:mem,advance:res.advance,loan:res.loan,asked:res.asked,loans:res.loanPatches,advances:res.advPatches,
    empMissing:res.empMissing,loanRest:res.loanRest,advanceRest:res.advanceRest,
    differs:res.advance!==res.asked.advance||res.loan!==res.asked.loan};
  if(res.extWrites.length)out.extWrites=res.extWrites;
  return out;
}

// After every payslip of a run is paid: write the run as paid, totals from ALL its payslips as the server has them.
// Owners only (the rules refuse payroll_runs to anyone else); the page's status is derived either way.
async function _payRunWritePaid(run){
  // DEPRECATED (Phase B): kept for a later cleanup PR; reachable from no screen.
  try{
    const snap=await getDocs(query(collection(db,'payslips'),where('payrollRunId','==',run._id)));
    if(snap&&snap.metadata&&snap.metadata.fromCache)return{ok:false,why:"couldn't read the latest payslips (offline?)"};
    const fresh=snap.docs.map(d=>({...d.data(),_id:d.id}));
    fresh.forEach(sl=>{const i=allPayslips.findIndex(x=>x._id===sl._id);if(i>=0)Object.assign(allPayslips[i],sl);else allPayslips.push(sl);});
    if(!fresh.length)return{ok:false,why:'no payslips were found for this run'};
    if(fresh.some(s=>s.status!=='paid'))return{ok:false,open:true,why:'not every payslip of this run is paid yet'};
    const patch={status:'paid',..._payRunTotals(fresh),paidAt:Date.now(),paidBy:session.name};
    await updateDoc(doc(db,'payroll_runs',run._id),patch);
    const mr=allPayrollRuns.find(x=>x._id===run._id);
    if(mr)Object.assign(mr,patch);
    return{ok:true};
  }catch(e){return{ok:false,why:e.message};}
}

// What a payment could not do exactly as the payslip said, in plain words (an empty list = nothing to flag). The single
// payment puts these in its toast and "Mark all" lists them per employee, so no bulk payment is silent about them.
function _payResultNotes(r){
  const notes=[];
  const lost=r.empMissing&&(r.asked.advance>0||r.asked.loan>0);
  if(r.differs&&!r.empMissing)notes.push(`NOTE: the payslip asked for advance ${_hrmFmtPKR(r.asked.advance)} and loan ${_hrmFmtPKR(r.asked.loan)}, but their balances had changed, so ${_hrmFmtPKR(r.advance)} and ${_hrmFmtPKR(r.loan)} were applied`);
  if(lost)notes.push('NOTE: the employee record was not found, so no balance was changed');
  if(r.loanRest>0)notes.push(`${_hrmFmtPKR(r.loanRest)} of the loan had no active loan record to go on (only the employee's balance was reduced)`);
  if(r.advanceRest>0)notes.push(`${_hrmFmtPKR(r.advanceRest)} of the advance had no open advance request to go on (only the employee's balance was reduced)`);
  return notes;
}

// The sentence for what a payment applied.
function _payAppliedText(r){
  const bits=[];
  if(r.advance>0)bits.push(`advance − ${_hrmFmtPKR(r.advance)}`);
  if(r.loan>0)bits.push(`loan − ${_hrmFmtPKR(r.loan)}`);
  if(r.loans.length)bits.push(`${r.loans.length} loan record${r.loans.length===1?'':'s'} updated${r.loans.some(x=>x.completed)?' (completed)':''}`);
  if(r.advances.length)bits.push(`${r.advances.length} advance request${r.advances.length===1?'':'s'} paid down${r.advances.some(x=>x.completed)?' (settled)':''}`);
  return bits.join(' · ');
}

// "What this payment applied", for a PAID payslip's modal: the balances it reduced and the loan / advance records it paid down,
// in plain words. Everything stored (ids, reasons, names, the payer) goes through _hrmEsc. '' when nothing was recorded
// (a payslip paid before payments were tracked, or one that is not paid).
function _payAppliedBlockHTML(slip){
  if(!slip||slip.status!=='paid')return'';
  const lo=Array.isArray(slip.appliedLoans)?slip.appliedLoans:[],ad=Array.isArray(slip.appliedAdvances)?slip.appliedAdvances:[];
  const a=slip.applied&&typeof slip.applied==='object'?slip.applied:null;
  if(!a&&!lo.length&&!ad.length)return'';
  const got=_payAppliedOf(slip);
  const line=t=>`<div style="margin-top:4px">${t}</div>`;
  const rows=[];
  rows.push(line(got.advance>0||got.loan>0
    ?`Balances reduced: ${[got.advance>0?`advance − ${_hrmFmtPKR(got.advance)}`:'',got.loan>0?`loan − ${_hrmFmtPKR(got.loan)}`:''].filter(Boolean).join(' · ')}`
    :'No advance or loan balance was reduced.'));
  if(a&&(got.advance!==_payPlain(slip.advanceDeduction)||got.loan!==_payPlain(slip.loanDeduction)))
    rows.push(line(`The payslip asked for advance ${_hrmFmtPKR(_payPlain(slip.advanceDeduction))} and loan ${_hrmFmtPKR(_payPlain(slip.loanDeduction))}, but their balances had changed, so these amounts were applied.`));
  lo.forEach(x=>{
    const l=allLoans.find(y=>y._id===(x&&x.loanId));
    const h=l&&Array.isArray(l.paymentHistory)?l.paymentHistory.find(p=>p&&p.slipId===slip._id):null;
    const left=h&&typeof h.remainingAfter==='number'?(h.remainingAfter>0?`, ${_hrmFmtPKR(h.remainingAfter)} left`:', paid off'):'';
    rows.push(line(`Loan payment ${_hrmFmtPKR(x&&x.amount)} — ${l?`loan of ${_hrmFmtPKR(l.totalAmount)}${left}`:(_canViewHRMOps()?`loan record ${_hrmEsc(x&&x.loanId||'—')}`:'a loan record')}`));
  });
  ad.forEach(x=>{
    const r=allAdvances.find(y=>y._id===(x&&x.requestId));
    rows.push(line(`Advance payment ${_hrmFmtPKR(x&&x.amount)} — ${r?`request of ${_hrmFmtPKR(r.amount)}${r.reason?` (${_hrmEsc(r.reason)})`:''}`:(_canViewHRMOps()?`request ${_hrmEsc(x&&x.requestId||'—')}`:'an advance request')}`));
  });
  const loRest=got.loan-lo.reduce((t,x)=>t+_payPlain(x&&x.amount),0),adRest=got.advance-ad.reduce((t,x)=>t+_payPlain(x&&x.amount),0);
  if(loRest>0)rows.push(line(`${_hrmFmtPKR(loRest)} of the loan had no active loan record to go on: only the employee's balance was reduced.`));
  if(adRest>0)rows.push(line(`${_hrmFmtPKR(adRest)} of the advance had no open advance request to go on: only the employee's balance was reduced.`));
  if(a&&a.at)rows.push(line(`<span style="color:var(--muted)">Recorded ${_hrmEsc(new Date(new Date(a.at).getTime()+5*3600000).toLocaleDateString('en-GB',{timeZone:'UTC'})+' '+formatTime12hr(new Date(a.at).toISOString()))}${a.by?` by ${_hrmEsc(a.by)}`:''}</span>`));
  return`<div id="ps-applied" style="padding:14px 20px 16px;border-top:1px solid var(--border)">
      <div style="font-size:12px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em;margin-bottom:6px;font-weight:700">APPLIED WHEN PAID</div>
      <div style="font-size:13px;color:var(--text)">${rows.join('')}</div>
    </div>`;
}

window.markAllPaid=async function(){
  // DEPRECATED (Phase B): kept for a later cleanup PR; reachable from no screen.
  if(!_canProcessPayroll())return showToast('Only Afnan or Ammar can mark payroll paid.',true);
  if(_payProcessBusy)return;
  const period=_payCurrentPeriod();
  const run=_payrollRunForPeriod(period);
  if(!run)return showToast(_payProcessFirst(period),true);
  const all=_payslipsForRun(run);
  if(_payRunStatus(run,all)==='paid')return showToast('This period is already paid.',true);
  // a payslip that is already paid has already moved its balances: never apply it again
  const open=all.filter(s=>s.status!=='paid');
  if(!open.length)return showToast('No payslips to mark paid.',true);
  // a loan installment nobody typed in (variable loan) is not paid in bulk: it is skipped and named
  const held=open.filter(s=>s.loanVariable),todo=open.filter(s=>!s.loanVariable);
  const heldNames=held.map(s=>s.employeeName||'—').join(', ');
  if(!todo.length)return showToast(`Nothing was marked: ${held.length} payslip${held.length===1?' needs':'s need'} a loan installment typed in first (${heldNames}). Open each one, press Edit, enter it, then mark it paid.`,true);
  const totalNet=todo.reduce((s,x)=>s+(x.netPayable||0),0);
  const totalAdv=todo.reduce((s,x)=>s+(x.advanceDeduction||0),0);
  const totalLoan=todo.reduce((s,x)=>s+(x.loanDeduction||0),0);
  const lines=[`Mark all ${todo.length} employees paid for ${period.label}?`,'',
    '• Each payslip status → paid',
    `• Advance balances reduced (− ${_hrmFmtPKR(totalAdv)}) and advance requests paid down`,
    `• Loan balances reduced (− ${_hrmFmtPKR(totalLoan)}) and loan records updated`,
    `• Net disbursed: ${_hrmFmtPKR(totalNet)}`];
  if(held.length)lines.push(`• NOT included — loan installment not entered: ${heldNames}`);
  lines.push('• A payslip whose advance or loan balance no longer covers what it withholds is NOT paid: it is named, and you edit it first.',
    '• Each employee is paid on their own, so a refusal for one does not stop the others.','• The period is locked once every payslip is paid.');
  if(!confirm(lines.join('\n')))return;
  _payProcessBusy=true;
  try{
    let paidNow;
    try{paidNow=await _payFetchPaidSlips();}
    catch(e){return showToast('Mark-paid error: '+e.message,true);}
    showToast('Marking payroll paid…');
    const out={paid:[],already:[],skipped:held.map(s=>({name:s.employeeName||'—',why:'loan installment not entered'})),failed:[]};
    for(const s of todo){
      const name=s.employeeName||s._id;
      try{out.paid.push({s,r:await _payMarkPaidTx(s._id,{paidSlips:paidNow,skipVariable:true})});}
      catch(e){
        if(e.code==='already-paid')out.already.push({name});
        else if(e.code==='overlap'||e.code==='variable'||e.code==='balance-changed'||e.code==='carry-changed'||e.code==='earlier-unpaid'||e.code==='loan-changed')out.skipped.push({name,why:e.code==='variable'?'loan installment not entered':(e.short||e.message)});
        else out.failed.push({name,why:e.message});
      }
    }
    // anything a payment could not do exactly as its payslip said (a balance with no record to go on, a missing employee record)
    const noted=out.paid.map(x=>({name:x.s.employeeName||x.s._id,notes:_payResultNotes(x.r)})).filter(x=>x.notes.length);
    const netPaid=out.paid.reduce((a,x)=>a+(x.s.netPayable||0),0);
    if(out.paid.length)await logActivity('Payroll paid',`${period.label} — ${out.paid.length} employees · ${_hrmFmtPKR(netPaid)} net`);
    // the run itself is written only when nothing is left open
    let runNote='';
    if(!out.skipped.length&&!out.failed.length){
      const w=await _payRunWritePaid(run);
      if(!w.ok)runNote=w.open?` (the run stays open: ${w.why})`:` (the run record was not updated: ${w.why}; the period shows as paid from its payslips)`;
    }
    const parts=[`${out.paid.length} paid · ${_hrmFmtPKR(netPaid)}`];
    if(out.already.length)parts.push(`${out.already.length} already paid: ${out.already.map(x=>x.name).join(', ')}`);
    const left=out.skipped.concat(out.failed);
    if(left.length)parts.push(`${left.length} not paid: ${left.map(x=>`${x.name} (${x.why})`).join('; ')}`);
    if(noted.length)parts.push(`paid, but check: ${noted.map(x=>`${x.name} (${x.notes.join('; ')})`).join('; ')}`);
    showToast(parts.join(' · ')+runNote,left.length>0||noted.length>0);
    if(currentPage==='hrm-payroll')_payRerender();
  }catch(e){showToast('Mark-paid failed: '+e.message,true);}
  finally{_payProcessBusy=false;}
};

window.openPayslip=function(slipId,employeeId){
  // Phase B: the payslip screen (js/payslip-screen.js) opens every payslip - an owner's working copy, a worker's own slip
  // read-only. The modal below is the fallback for a build without that file. A row with no stored payslip (a "not
  // created" row of the Period sheet) is opened for the period the sheet is on.
  if(typeof pslipOpen==='function'){
    const opts={slipId:slipId||'',employeeId:employeeId||''};
    if(!slipId&&_payrollComputed&&_payrollComputed.period&&_payrollComputed.period.periodStart)opts.periodStart=_payrollComputed.period.periodStart;
    return pslipOpen(opts);
  }
  // For unprocessed months, slipId is empty — build a virtual preview from _payrollComputed
  let slip=null;
  if(slipId){
    slip=allPayslips.find(s=>s._id===slipId);
  } else if(_payrollComputed){
    const r=_payrollComputed.rows.find(x=>x.employeeId===employeeId);
    if(r)slip={...r,status:'preview',_id:''};
  }
  if(!slip)return showToast('Payslip not found.',true);
  _payslipViewingId=slip._id||employeeId;
  const period=_paySlipPeriod(slip);
  const monthLabel=period.label;
  const cyc=HRM_PAY_CYCLES[period.cycle];
  const pgClass=(slip.paygrade||'').toLowerCase();
  const isPreview=slip.status==='preview';
  const isPaid=slip.status==='paid';
  const isOutside=_payIsOutside(slip);   // paid outside the app: attendance fields are null, shown as dashes
  const att=v=>isOutside?'—':v;
  const canEdit=_canManagePayslips()&&!isPreview&&!isPaid; // a paid figure can't change: its balances have already moved
  const canMarkPaid=_canManagePayslips()&&!isPaid&&!isPreview;
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';
  back.id='hrm-modal-back';
  back.onclick=ev=>{ if(ev.target===back)window.hrmCloseModal(); };
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:520px;padding:0;overflow:hidden">
    <div style="background:#1A1A2E;color:white;padding:20px">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start">
        <div style="min-width:0">
          <div style="font-size:12px;letter-spacing:.06em;opacity:.6">PAYSLIP · سلپ${isPreview?' · PREVIEW':''}</div>
          <div style="margin:4px 0 0;font-size:21px;font-weight:700">${_hrmEsc(slip.employeeName||'—')}</div>
          <div style="font-size:14px;opacity:.8">${_hrmEsc(slip.designation||'—')}</div>
        </div>
        <div style="text-align:right;flex-shrink:0">
          <div style="font-size:12px;opacity:.7;white-space:nowrap" id="ps-period">${monthLabel}</div>
          ${period.cycle!=='monthly'?`<div style="font-size:12px;opacity:.7;white-space:nowrap" id="ps-cycle">${cyc.label} cycle</div>`:''}
          <span class="paygrade-badge ${_hrmEsc(pgClass)}" style="margin-top:6px;display:inline-block">${_hrmEsc(slip.paygrade||'—')}</span>
        </div>
      </div>
    </div>
    <div style="padding:20px">
      <div style="font-size:12px;text-transform:uppercase;color:var(--accent-success);letter-spacing:.06em;margin-bottom:8px;font-weight:700">EARNINGS · آمدنی</div>
      <table style="width:100%;font-size:15px">
        <tr><td style="padding:4px 0">Basic Salary${period.cycle!=='monthly'?` (${cyc.adj} pay)`:''}</td><td style="text-align:right;padding:4px 0;white-space:nowrap">${_hrmFmtPKR(slip.basicSalary)}</td></tr>
        ${period.cycle!=='monthly'&&slip.monthlyBasic?`<tr><td colspan="2" id="ps-basic-note" style="padding:0 0 4px;font-size:12px;color:var(--muted)">${_payBasicNote(period.cycle).replace(/^./,c=>c.toUpperCase())} (${_hrmFmtPKR(slip.monthlyBasic)})</td></tr>`:''}
      </table>
    </div>
    <div style="padding:0 20px 20px">
      <div style="font-size:12px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em;margin-bottom:8px;font-weight:700">ATTENDANCE · حاضری</div>
      ${_payEarlyNote(slip)&&!isOutside?`<div id="ps-early-note" style="font-size:12px;color:var(--muted);margin-bottom:8px">${_hrmEsc(_payEarlyNote(slip))}</div>`:''}
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
        <div style="background:var(--accent-success-soft);padding:8px;border-radius:8px;text-align:center"><div style="font-size:19px;font-weight:700;color:var(--accent-success)">${att(slip.presentDays||0)}</div><div style="font-size:11px;color:var(--muted)">Present</div></div>
        <div style="background:var(--accent-warning-soft);padding:8px;border-radius:8px;text-align:center"><div style="font-size:19px;font-weight:700;color:var(--accent-warning)">${att(slip.lateDays||0)}</div><div style="font-size:11px;color:var(--muted)">Late</div></div>
        <div style="background:var(--accent-warning-soft);padding:8px;border-radius:8px;text-align:center"><div style="font-size:19px;font-weight:700;color:var(--accent-warning)">${att(slip.lateAbsentEquivalent||0)}</div><div style="font-size:11px;color:var(--muted)">Late→Abs</div></div>
        <div style="background:var(--accent-urgent-soft);padding:8px;border-radius:8px;text-align:center"><div style="font-size:19px;font-weight:700;color:var(--accent-urgent)">${att(slip.actualAbsentDays||((slip.effectiveAbsentDays||0)-(slip.lateAbsentEquivalent||0)-(slip.earlyAbsentEquivalent||0)-(slip.missingOutAbsentEquivalent||0))||0)}</div><div style="font-size:11px;color:var(--muted)">Absent</div></div>
      </div>
    </div>
    <div style="padding:0 20px 20px">
      <div style="font-size:12px;text-transform:uppercase;color:var(--accent-urgent);letter-spacing:.06em;margin-bottom:8px;font-weight:700">DEDUCTIONS · کٹوتیاں</div>
      <table style="width:100%;font-size:15px;color:var(--accent-urgent)">
        ${(()=>{const sp=isOutside?null:_payAbsentLines(slip);return sp?sp.map(l=>`<tr><td style="padding:4px 0">${_hrmEsc(l[0])} × ${_hrmFmtPKR(slip.dailyRate)}</td><td style="text-align:right;padding:4px 0;white-space:nowrap">- ${_hrmFmtPKR(l[1])}</td></tr>`).join(''):`<tr><td style="padding:4px 0">Absent Deduction${isOutside?'':` (${slip.effectiveAbsentDays||0} days × ${_hrmFmtPKR(slip.dailyRate)})`}</td><td style="text-align:right;padding:4px 0;white-space:nowrap">- ${_hrmFmtPKR(slip.absentDeduction)}</td></tr>`;})()}
        <tr><td style="padding:4px 0">Advance Deduction</td><td style="text-align:right;padding:4px 0;white-space:nowrap">- ${_hrmFmtPKR(slip.advanceDeduction)}</td></tr>
        <tr><td style="padding:4px 0">Loan Deduction</td><td style="text-align:right;padding:4px 0;white-space:nowrap">- ${_hrmFmtPKR(slip.loanDeduction)}</td></tr>
        ${slip.loanVariable&&!(slip.loanDeduction>0)?`<tr><td colspan="2" id="ps-variable-flag" style="padding:0 0 4px;font-size:12px;font-weight:600;color:var(--accent-warning)">Loan installment: variable — enter it${isPaid?' (none was entered)':isPreview?' (after processing, use Edit)':' (use Edit)'}</td></tr>`:''}
        <tr><td style="padding:4px 0">Other / Purchasing</td><td style="text-align:right;padding:4px 0;white-space:nowrap">- ${_hrmFmtPKR((slip.purchasingDeduction||0)+(slip.otherDeductions||0))}</td></tr>
      </table>
    </div>
    <div style="background:var(--accent-success-soft);padding:18px 20px;border-top:2px solid var(--accent-success)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <div>
          <div style="font-size:12px;text-transform:uppercase;color:var(--accent-success);letter-spacing:.06em;font-weight:700">NET PAYABLE</div>
          <div style="font-size:12px;color:var(--muted);margin-top:2px">صافی قابل ادائیگی</div>
        </div>
        <div style="font-size:27px;font-weight:700;color:var(--accent-success)">${_hrmFmtPKR(slip.netPayable)}</div>
      </div>
      ${isPaid?(isOutside
        ?`<div id="ps-outside" style="margin-top:8px;font-size:12px;color:var(--muted)"><strong>Paid outside the app</strong> on ${_hrmEsc(slip.paidOn||'—')} · recorded by ${_hrmEsc(slip.paidBy||'—')}${slip.notes?`<div style="margin-top:2px">${_hrmEsc(slip.notes)}</div>`:''}</div>`
        :`<div style="margin-top:8px;font-size:12px;color:var(--muted)">Paid on ${_hrmEsc(slip.paidOn||'—')} by ${_hrmEsc(slip.paidBy||'—')}</div>`):''}
    </div>
    ${_payAppliedBlockHTML(slip)}
    <div style="padding:14px 20px;border-top:1px solid var(--border);display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn-outline" style="flex:1;font-size:13px" onclick="window.downloadPayslipPDF(${_hrmJsArg(slip._id||'')},${_hrmJsArg(employeeId||slip.employeeId)})">📄 Download</button>
      ${canEdit?`<button class="btn-outline" style="flex:1;font-size:13px" onclick="window.editPayslip(${_hrmJsArg(slip._id)})">✏ Edit</button>`:''}
      ${canMarkPaid?`<button class="btn-primary" style="flex:1;width:auto;padding:8px 16px;margin-top:0;font-size:13px" onclick="window.markPayslipPaid(${_hrmJsArg(slip._id)})">Mark Paid</button>`:''}
      <button class="btn-outline" style="flex:1;font-size:13px" onclick="window.hrmCloseModal()">Close</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window.markPayslipPaid=async function(slipId){
  if(!_canManagePayslips())return showToast('Owners and Mustafa only.',true);
  const slip=allPayslips.find(s=>s._id===slipId);
  if(!slip)return;
  if(slip.status==='paid')return showToast('Already paid.');
  if(_payMarkBusy.has(slipId))return;                    // a second press while one is in flight
  if(slip.createdVia==='individual'&&slip.status!=='approved'&&!_payIsOutside(slip))return showToast('Approve this payslip first — open it from the Due tab and press Approve.',true);
  const label=(_payDocPeriod(slip)||{label:slip.month}).label;
  if(!confirm(`Mark ${slip.employeeName} paid for ${label}?\nNet: ${_hrmFmtPKR(slip.netPayable)}\nAdvance cleared: ${_hrmFmtPKR(slip.advanceDeduction)}\nLoan cleared: ${_hrmFmtPKR(slip.loanDeduction)}`))return;
  // a variable loan whose installment nobody typed in: the owner must say so explicitly
  if(slip.loanVariable&&!confirm(`Loan installment not entered for ${slip.employeeName} — ${_hrmFmtPKR(slip.loanDeduction)} will be deducted from their loan for ${label}.\n\nMark paid anyway? (Press Cancel, then Edit, to type the installment first.)`))return;
  _payMarkBusy.add(slipId);
  try{
    const r=await _payMarkPaidTx(slipId);
    await logActivity('Payslip paid',`${slip.employeeName} · ${_hrmFmtPKR(slip.netPayable)}`);
    let msg=`${slip.employeeName} marked paid ✓`;
    const what=_payAppliedText(r);
    if(what)msg+=` · ${what}`;
    const notes=_payResultNotes(r);
    notes.forEach(n=>{msg+=` · ${n}`;});
    showToast(msg,notes.length>0);
    window.hrmCloseModal();
    if(currentPage==='hrm-payroll')_payRerender();
  }catch(e){
    if(e.code==='already-paid'&&currentPage==='hrm-payroll'){showToast('Already paid.');window.hrmCloseModal();_payRerender();}
    // a balance that no longer covers the payslip: say exactly what to edit; the payslip stays open on screen
    else if(e.code==='balance-changed')showToast('Not marked paid. '+e.message,true);
    else showToast('Mark paid failed: '+e.message,true);
  }
  finally{_payMarkBusy.delete(slipId);}
};

window.editPayslip=function(slipId){
  if(!_canManagePayslips())return showToast('Owners and Mustafa only.',true);
  const s=allPayslips.find(x=>x._id===slipId);
  if(!s)return;
  if(s.status==='paid')return showToast("A paid payslip can't be edited: its balances have already moved.",true);
  // a payslip made one person at a time is edited from the Due tab only: this form changes money fields without its deductionDetail,
  // which the payslip screen would then silently overwrite (second review, B4)
  if(s.createdVia==='individual')return showToast('Open this payslip from the Due tab to edit it.',true);
  const emp=allEmployees.find(e=>e._id===s.employeeId);
  const variable=!!s.loanVariable&&!(s.loanDeduction>0);
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';
  back.id='hrm-modal-back';
  back.onclick=ev=>{ if(ev.target===back)window.hrmCloseModal(); };
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:520px">
    <h3>Edit Payslip — ${_hrmEsc(s.employeeName)}</h3>
    <div class="sub">${(_payDocPeriod(s)||{label:'—'}).label} · Manual override (logs original values)</div>
    ${emp?`<div class="sub" id="ps-balances">Advance balance ${_hrmFmtPKR(emp.advanceBalance)} · Loan balance ${_hrmFmtPKR(emp.loanBalance)} — a deduction can't be more than its balance or than the pay that is left.</div>`:''}
    <div class="hrm-grid-2">
      <div class="field"><label>Present Days</label><input id="ps-present" type="number" value="${s.presentDays||0}"></div>
      <div class="field"><label>Late Days</label><input id="ps-late" type="number" value="${s.lateDays||0}"></div>
      <div class="field"><label>Effective Absent Days</label><input id="ps-absent" type="number" value="${s.effectiveAbsentDays||0}"></div>
      <div class="field"><label>Advance Deduction</label><input id="ps-adv" type="number" value="${s.advanceDeduction||0}"></div>
      <div class="field"><label>Loan Deduction${variable?' (variable — enter it)':''}</label><input id="ps-loan" type="number" value="${s.loanDeduction||0}"></div>
      <div class="field"><label>Other Deductions</label><input id="ps-other" type="number" value="${(s.otherDeductions||0)+(s.purchasingDeduction||0)}"></div>
      <div class="field"><label>Bonus / Add-back</label><input id="ps-bonus" type="number" value="0"></div>
    </div>
    ${variable?`<div id="ps-variable-note" style="margin-top:8px;font-size:13px;color:var(--accent-warning);font-weight:600">Loan installment: variable — enter it above. Saving confirms this installment — 0 means none this period.</div>`:''}
    <div class="field" style="margin-top:8px"><label>Reason / Notes *</label><textarea id="ps-reason" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div style="display:flex;gap:8px;margin-top:14px;justify-content:flex-end">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.savePayslipEdit(${_hrmJsArg(slipId)})">Save Override</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window.savePayslipEdit=async function(slipId){
  if(!_canManagePayslips())return showToast('Owners and Mustafa only.',true);
  const s=allPayslips.find(x=>x._id===slipId);
  if(!s)return;
  if(s.status==='paid')return showToast("A paid payslip can't be edited: its balances have already moved.",true);
  // an individual payslip is edited from the Due tab only (see editPayslip): this old path would change its money without its deductionDetail
  if(s.createdVia==='individual')return showToast('Open this payslip from the Due tab to edit it.',true);
  const reason=document.getElementById('ps-reason')?.value?.trim()||'';
  if(!reason)return showToast('Reason is required for manual override.',true);
  const read=k=>Number(document.getElementById(k)?.value||0);
  const vals={present:read('ps-present'),late:read('ps-late'),absent:read('ps-absent'),adv:read('ps-adv'),loan:read('ps-loan'),other:read('ps-other'),bonus:read('ps-bonus')};
  if(Object.keys(vals).some(k=>!isFinite(vals[k])||vals[k]<0))return showToast('Enter numbers of zero or more.',true);
  const newPresent=vals.present,newLate=vals.late,newAbsent=vals.absent;
  // money is whole rupees
  const newAdv=Math.round(vals.adv),newLoan=Math.round(vals.loan),newOther=Math.round(vals.other),bonus=Math.round(vals.bonus);
  const wd=s.workingDays||30;
  // A slip's basicSalary is the PERIOD pay; a day costs the MONTHLY figure over the working days. A payslip written
  // with pay cycles carries monthlyBasic and is calculated exactly as processing does (rate not rounded, absence never
  // more than the period pay). One written before pay cycles has no monthlyBasic: it keeps the formula it always had
  // (rate rounded to the rupee first, no cap), so editing an old payslip moves its figures exactly as before.
  const legacy=s.monthlyBasic==null;
  const base=s.basicSalary||0;
  const rate=legacy?Math.round(base/wd):((Number(s.monthlyBasic)||0)/wd);
  let newAbsentDed=Math.round(newAbsent*rate);
  if(!legacy)newAbsentDed=Math.min(newAbsentDed,base);
  const newGross=Math.max(0,Math.round(base-newAbsentDed+bonus));
  // caps: what the balances hold, and what the pay can carry (advance first, then the loan)
  const emp=allEmployees.find(e=>e._id===s.employeeId);
  const available=Math.max(0,newGross-newOther);
  if(emp){
    const advBal=Math.max(0,Math.round(Number(emp.advanceBalance)||0)),loanBal=Math.max(0,Math.round(Number(emp.loanBalance)||0));
    if(newAdv>advBal)return showToast(`The advance deduction (${_hrmFmtPKR(newAdv)}) is more than ${s.employeeName}'s advance balance (${_hrmFmtPKR(advBal)}).`,true);
    if(newLoan>loanBal)return showToast(`The loan deduction (${_hrmFmtPKR(newLoan)}) is more than ${s.employeeName}'s loan balance (${_hrmFmtPKR(loanBal)}).`,true);
  }
  if(newAdv>available)return showToast(`The advance deduction (${_hrmFmtPKR(newAdv)}) is more than the pay that is left (${_hrmFmtPKR(available)}) after absences and other deductions.`,true);
  if(newLoan>available-newAdv)return showToast(`The loan deduction (${_hrmFmtPKR(newLoan)}) is more than the pay that is left after the advance (${_hrmFmtPKR(available-newAdv)}).`,true);
  const newTotalDed=newAdv+newLoan+newOther;
  const newNet=Math.max(0,newGross-newTotalDed);
  const diff={};
  ['presentDays','lateDays','effectiveAbsentDays','advanceDeduction','loanDeduction'].forEach((k,i)=>{
    const newVal=[newPresent,newLate,newAbsent,newAdv,newLoan][i];
    if(newVal!==s[k])diff[k]={old:s[k],new:newVal};
  });
  if(((s.otherDeductions||0)+(s.purchasingDeduction||0))!==newOther)diff.other={old:(s.otherDeductions||0)+(s.purchasingDeduction||0),new:newOther};
  if(bonus)diff.bonus={old:0,new:bonus};
  const latesPerDayEdit=_attLatesPerDay(hrmPolicies,s.periodEnd||_attMonthEndDay(s.month));
  const update={
    presentDays:newPresent,
    lateDays:newLate,
    effectiveAbsentDays:newAbsent,
    lateAbsentEquivalent:Math.floor(newLate/latesPerDayEdit),
    actualAbsentDays:Math.max(0,newAbsent-Math.floor(newLate/latesPerDayEdit)-(s.earlyAbsentEquivalent||0)-(s.missingOutAbsentEquivalent||0)),
    absentDeduction:newAbsentDed,
    grossSalary:newGross,
    advanceDeduction:newAdv,
    loanDeduction:newLoan,
    otherDeductions:newOther,
    purchasingDeduction:0,
    totalDeductions:newTotalDed,
    netPayable:newNet
  };
  // Saving the edit confirms the installment: the owner has seen the payslip and the loan field. Typing 0 means "none this
  // period" — it must not leave the payslip flagged forever (a flagged payslip is skipped by "Mark all").
  if(s.loanVariable)update.loanVariable=false;
  // Owners also refresh the run's totals (payroll_runs is theirs alone: the rules refuse Mustafa there), so the
  // payslip is the ONLY thing Mustafa writes. The payslip's status is read inside the transaction: a payslip paid
  // on another device since this page opened is refused.
  const run=_canProcessPayroll()?_payrollRunForPeriod(_payDocPeriod(s)):null;
  const runPatch=run?_payRunTotals(_payslipsForRun(run).map(x=>x._id===s._id?{...x,...update}:x)):null;
  try{
    let adjustments=null;
    await runTransaction(hdb,async tx=>{
      const slipRef=doc(db,'payslips',slipId);
      const snap=await tx.get(slipRef);
      if(!snap.exists())throw new Error('This payslip no longer exists. Reload the page.');
      const live=snap.data();
      if(live.status==='paid')throw new Error("This payslip was marked paid while you were editing it, so it can't be changed.");
      if(live.createdVia==='individual')throw new Error('Open this payslip from the Due tab to edit it.');
      const rSnap=run?await tx.get(doc(db,'payroll_runs',run._id)):null;
      adjustments=(Array.isArray(live.manualAdjustments)?live.manualAdjustments.slice():[]).concat([{by:session.name,at:Date.now(),reason,changes:diff}]);
      tx.update(slipRef,{...update,manualAdjustments:adjustments});
      if(rSnap&&rSnap.exists())tx.update(doc(db,'payroll_runs',run._id),runPatch);
    });
    Object.assign(s,update,{manualAdjustments:adjustments});
    if(run)Object.assign(run,runPatch);
    await logActivity('Payslip override',`${s.employeeName} · ${reason}`);
    showToast('Override saved ✓');
    window.hrmCloseModal();
    if(currentPage==='hrm-payroll')_payRerender();
  }catch(e){showToast('Save failed: '+e.message,true);}
};

// ── Exports ──
// The period an export is of: the one the page computed (a month for a legacy or monthly sheet).
function _payExportPeriod(){
  const c=_payrollComputed||{};
  return c.period||_payPeriodOf('monthly',(c.monthKey||_payCurrentPeriod().month)+'-01');
}
// 'Process the month first.' on a monthly sheet; 'the period' / 'the week' on the others.
function _payProcessFirst(period){return`Nothing to export for ${(period&&period.label)||'this period'}.`;}

window.exportPayrollExcel=async function(){
  if(!_payrollComputed||!_payrollComputed.rows.length)return showToast(_payProcessFirst(_payExportPeriod()),true);
  const per=_payExportPeriod(),monthLabel=per.label,nonMonthly=per.cycle!=='monthly';
  // Phase D: a payslip can pay out a "purchase refund" (credits for voided staff purchases beyond what was due); it is part of the net but not
  // of the deductions, so the sheet gets its own column — and only when some payslip in it has one (otherwise the sheet is exactly what it was)
  const refundTotal=_payrollComputed.rows.reduce((a,r)=>a+_payPlain(r.purchaseRefund),0),hasRefund=refundTotal>0;
  // Shift timings Phase 3: an "Overtime" column (already inside Gross) only when some payslip in the sheet paid overtime
  const otTotal=_payrollComputed.rows.reduce((a,r)=>a+_payPlain(r.overtimePay),0),hasOt=otTotal>0;
  const header=['#','Employee','Designation','Department','Grade','Basic','Days','Present','Late','Late→Abs','Effective Absent','Daily Rate','Absent Deduction'].concat(hasOt?['Overtime (in Gross)']:[],['Gross','Advance','Loan','Other','Total Deductions'],hasRefund?['Purchase refund']:[],['Net Salary']);
  // a monthly sheet is exactly what it always was; another cycle says so in its title and in a line under it, because there
  // "Basic" is the pay for that period and "Days"/"Daily Rate" are the monthly working days and the monthly day rate
  const data=[
    [`GRVY Operations — Salary Sheet ${monthLabel}${nonMonthly?` (${HRM_PAY_CYCLES[per.cycle].label})`:''}`],
    nonMonthly?[`${HRM_PAY_CYCLES[per.cycle].label} cycle, ${monthLabel}. "Basic" is this period's pay (${_payBasicNote(per.cycle)}); "Days" and "Daily Rate" are per month (a day costs the monthly basic over the working days).`]:[],
    header
  ];
  _payrollComputed.rows.forEach((r,i)=>{
    data.push([
      i+1,r.employeeName,r.designation,r.department,r.paygrade,r.basicSalary,r.workingDays,
      r.presentDays,r.lateDays,r.lateAbsentEquivalent,r.effectiveAbsentDays,r.dailyRate,
      r.absentDeduction
    ].concat(hasOt?[_payPlain(r.overtimePay)]:[],[r.grossSalary,r.advanceDeduction,r.loanDeduction,
      (r.otherDeductions||0)+(r.purchasingDeduction||0),r.totalDeductions],hasRefund?[_payPlain(r.purchaseRefund)]:[],[r.netPayable]));
  });
  const t=_payrollComputed.totals;
  data.push([]);
  data.push(['','TOTAL','','','','','','','','','','',''].concat(hasOt?[otTotal]:[],[t.gross,t.advance,t.loan,t.other,t.deductions],hasRefund?[refundTotal]:[],[t.net]));
  const fileName=`Groovy-Salary-${nonMonthly?_payFileKey(per):_payrollComputed.monthKey}.xlsx`;
  if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null))return showToast('Excel library not loaded yet, retry in a moment.',true);
  const ws=XLSX.utils.aoa_to_sheet(data);
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Salary');
  XLSX.writeFile(wb,fileName);
};

window.exportPayrollPDF=async function(){
  if(!_payrollComputed||!_payrollComputed.rows.length)return showToast(_payProcessFirst(_payExportPeriod()),true);
  const per=_payExportPeriod(),nonMonthly=per.cycle!=='monthly';
  const fileKey=nonMonthly?_payFileKey(per):_payrollComputed.monthKey;
  if(window.__usePrintEngine&&typeof window.printDocument==='function'){
    const t=_payrollComputed.totals,mk=_payrollComputed.monthKey;
    // Phase D: a line for the purchase refund only when some payslip in the sheet pays one (Net Payable includes it)
    const refundTotal=_payrollComputed.rows.reduce((a,r)=>a+_payPlain(r.purchaseRefund),0);
    const refundLine=refundTotal>0?`<p>Purchase refund (included in Net Payable): ${_hrmFmtPKR(refundTotal)}</p>`:'';
    // Shift timings Phase 3: a line for overtime (already inside Gross) only when some payslip in the sheet paid any
    const otSheetTotal=_payrollComputed.rows.reduce((a,r)=>a+_payPlain(r.overtimePay),0);
    const otLine=otSheetTotal>0?`<p>Overtime (included in Gross): ${_hrmFmtPKR(otSheetTotal)}</p>`:'';
    const cycleLines=nonMonthly?`<p>Pay cycle: ${HRM_PAY_CYCLES[per.cycle].label}</p><p>Period: ${per.label}</p><p>Basic is this period's pay (${_payBasicNote(per.cycle)})</p>`:'';
    const spec={type:'generic',data:{
      documentType:'Salary Sheet',documentNumber:nonMonthly?fileKey:mk,id:nonMonthly?fileKey:mk,
      title:'Salary Sheet',subtitle:per.label,
      bodyHtml:`${cycleLines}<p>Employees: ${_payrollComputed.rows.length}</p><p>Gross: ${_hrmFmtPKR(t.gross)}</p>${otLine}<p>Advance: ${_hrmFmtPKR(t.advance)}</p><p>Loan: ${_hrmFmtPKR(t.loan)}</p><p>Other: ${_hrmFmtPKR(t.other)}</p>${refundLine}<p>Net Payable: ${_hrmFmtPKR(t.net)}</p><p>Prepared by: ${session.name}</p>`
    }};
    // a month keeps the file name the print engine has always given it; another cycle is named for its cycle and start day
    if(nonMonthly)spec.filename=`Groovy-Salary-${fileKey}.pdf`;
    return window.printDocument(spec);
  }
  const sheet=_payrollComputed;
  if(!window.jspdf&&!await gvLib('jspdf').catch(()=>null))return showToast('PDF library not loaded yet, retry in a moment.',true);
  const{jsPDF}=window.jspdf;
  const pdf=new jsPDF({unit:'mm',format:'a4',orientation:'landscape'});
  const monthLabel=per.label;
  pdf.setFont('helvetica','bold');pdf.setFontSize(14);
  pdf.text('GRVY Operations — Salary Sheet',14,14);
  pdf.setFont('helvetica','normal');pdf.setFontSize(10);
  pdf.text(nonMonthly?`${monthLabel} (${HRM_PAY_CYCLES[per.cycle].label})`:monthLabel,14,20);
  pdf.text(`Prepared by: ${session.name}`,14,25);
  pdf.text(`Generated: ${new Date().toLocaleString('en-GB')}`,14,30);
  // Table
  // Phase D: a "Refund" column (purchase refund, part of the net) only when some payslip in the sheet pays one; the Employee column gives it its room
  const refundTotal=sheet.rows.reduce((a,r)=>a+_payPlain(r.purchaseRefund),0),hasRefund=refundTotal>0;
  const cols=['#','Employee','Grade','Basic','Days','P','A','Gross','Advance','Loan','Other'].concat(hasRefund?['Refund']:[],['Net']);
  const colWidths=[8,hasRefund?34:52,12,20,10,10,10,22,22,18,18].concat(hasRefund?[18]:[],[24]);
  let x=14,y=40;
  pdf.setFillColor(26,26,46);pdf.setTextColor(255);pdf.setFont('helvetica','bold');pdf.setFontSize(9);
  pdf.rect(14,y-5,colWidths.reduce((a,b)=>a+b,0),7,'F');
  cols.forEach((c,i)=>{pdf.text(c,x+1,y);x+=colWidths[i];});
  y+=4;pdf.setTextColor(0);pdf.setFont('helvetica','normal');pdf.setFontSize(8);
  sheet.rows.forEach((r,idx)=>{
    if(y>195){pdf.addPage();y=20;}
    x=14;
    const cells=[String(idx+1),(r.employeeName||'').slice(0,28),r.paygrade||'',_hrmFmtPKR(r.basicSalary).replace('PKR ',''),String(r.workingDays||30),String(r.presentDays||0),String(r.effectiveAbsentDays||0),_hrmFmtPKR(r.grossSalary).replace('PKR ',''),_hrmFmtPKR(r.advanceDeduction).replace('PKR ',''),_hrmFmtPKR(r.loanDeduction).replace('PKR ',''),_hrmFmtPKR((r.otherDeductions||0)+(r.purchasingDeduction||0)).replace('PKR ','')].concat(hasRefund?[_hrmFmtPKR(_payPlain(r.purchaseRefund)).replace('PKR ','')]:[],[_hrmFmtPKR(r.netPayable).replace('PKR ','')]);
    if(idx%2===0){pdf.setFillColor(248,248,248);pdf.rect(14,y-3,colWidths.reduce((a,b)=>a+b,0),5,'F');}
    cells.forEach((c,i)=>{pdf.text(c,x+1,y);x+=colWidths[i];});
    y+=5;
  });
  // Totals
  const t=sheet.totals;
  if(y>190){pdf.addPage();y=20;}
  x=14;y+=2;
  pdf.setFillColor(26,26,46);pdf.setTextColor(255);pdf.setFont('helvetica','bold');pdf.setFontSize(9);
  pdf.rect(14,y-3,colWidths.reduce((a,b)=>a+b,0),6,'F');
  const totals=['','TOTAL','','','','','',_hrmFmtPKR(t.gross).replace('PKR ',''),_hrmFmtPKR(t.advance).replace('PKR ',''),_hrmFmtPKR(t.loan).replace('PKR ',''),_hrmFmtPKR(t.other).replace('PKR ','')].concat(hasRefund?[_hrmFmtPKR(refundTotal).replace('PKR ','')]:[],[_hrmFmtPKR(t.net).replace('PKR ','')]);
  totals.forEach((c,i)=>{pdf.text(c,x+1,y);x+=colWidths[i];});
  y+=14;pdf.setTextColor(0);pdf.setFont('helvetica','normal');pdf.setFontSize(9);
  pdf.text('Approved by: __________________________',14,y);
  pdf.text(`Date: __________________`,200,y);
  pdf.save(`Groovy-Salary-${fileKey}.pdf`);
};

// Phase B: the extra print-engine keys of a payslip made one person at a time (createdVia 'individual'): the day it is due,
// how attendance was treated (+ a sentence), who handed the money over, and the deductions as SEPARATE lines (unpaid days,
// the flat purchasing deduction, the typed "other" with its note). Absent keys are not added.
function _payIndividualPdfData(slip,per,deductions){
  const out={};
  if(slip.payDay)out.payDay=slip.payDay;
  const at=slip.attendance&&typeof slip.attendance==='object'?slip.attendance:null;
  if(at&&at.treatment){
    out.attendanceTreatment=at.treatment;
    const md=Number(at.manualDays)||0;
    let note='';
    if(at.treatment==='counted')note='Attendance counted for '+per.label+'.';
    else{
      note='Attendance not counted for '+per.label+(at.treatment==='partly'&&at.countedFrom?' before '+at.countedFrom:'')+'; unpaid days typed: '+md;
      if(at.manualNote)note+=' ('+at.manualNote+')';
    }
    out.attendanceNote=note;
  }
  if(slip.handedOverBy)out.handedOverBy=slip.handedOverBy;
  // separate deduction lines (replace the merged "Other / Purchasing" line)
  const lines=[];
  if(slip.absentDeduction){
    const sp=_payIsOutside(slip)?null:_payAbsentLines(slip);
    if(sp)sp.forEach(l=>lines.push([l[0]+' × '+_hrmFmtPKR(slip.dailyRate||0),l[1]]));
    else lines.push(deductions.find(d=>/^Absent Deduction/.test(d[0]))||['Absent Deduction',slip.absentDeduction]);
  }
  const md=at?Number(at.manualDays)||0:0,mded=at?Number(at.manualDeduction)||0:0;
  if(mded>0)lines.push(['Unpaid days ('+md+')',mded]);
  if(slip.advanceDeduction)lines.push(['Advance Deduction',slip.advanceDeduction]);
  if(slip.loanDeduction)lines.push(['Loan Deduction',slip.loanDeduction]);
  // Phase D: a payslip made with the itemised purchases says "Purchases" (not the retired flat figure) and hands the engine its lines
  const pp=slip.deductionDetail&&slip.deductionDetail.purchases&&typeof slip.deductionDetail.purchases==='object'?slip.deductionDetail.purchases:null;
  const itemised=!!(pp&&pp.itemsTotal!==undefined);
  if(slip.purchasingDeduction)lines.push([itemised?'Purchases':'Purchasing (flat)',slip.purchasingDeduction]);
  if(slip.otherDeductions)lines.push(['Other - '+(slip.otherNote||'other'),slip.otherDeductions]);
  out.deductions=lines.length?lines:[['None',0]];
  if(itemised){
    const items=Array.isArray(pp.items)?pp.items:[],credits=Array.isArray(pp.credits)?pp.credits:[],refund=_payPlain(slip.purchaseRefund);
    // F2: lines that did not fit this payslip (the per-payslip cap) wait for the next one; the payslip says so in plain words
    const wt=pp.waiting&&typeof pp.waiting==='object'&&typeof pbuyWaitingText==='function'?pbuyWaitingText(_payPlain(pp.waiting.items),_payPlain(pp.waiting.credits)):'';
    if(items.length||credits.length||refund>0||wt)out.purchases={
      items:items.slice(0,8).map(x=>({date:String(x&&x.date||''),articleName:String(x&&x.articleName||''),qty:_payPlain(x&&x.qty),discountPct:_payPlain(x&&x.discountPct),finalPrice:_payPlain(x&&x.finalPrice)})),
      more:Math.max(0,items.length-8),itemsTotal:_payPlain(pp.itemsTotal),
      credits:credits.slice(0,4).map(x=>({articleName:String(x&&x.articleName||''),amount:_payPlain(x&&x.amount)})),moreCredits:Math.max(0,credits.length-4),
      creditsTotal:_payPlain(pp.creditsTotal),refund,carriedIn:_payPlain(pp.carriedIn),short:_payPlain(pp.short)
    };
    if(wt&&out.purchases)out.purchases.waitingText=wt;
  }
  // Phase E: a PIECE payslip hands the engine its lines and adjustment (js/payroll-individual.js pindPiecePdfData; null for every other payslip)
  if(slip.payType==='piece'&&typeof pindPiecePdfData==='function'){const pc=pindPiecePdfData(slip);if(pc)out.piece=pc;}
  // Simple piece pay: the variant lines (pieces x price) in the same block (null for every other payslip)
  if(slip.payType==='piecesimple'&&typeof pindSimplePiecePdfData==='function'){const pc=pindSimplePiecePdfData(slip);if(pc)out.piece=pc;}
  return out;
}

window.downloadPayslipPDF=async function(slipId,employeeId){
  let slip=null;
  if(slipId)slip=allPayslips.find(s=>s._id===slipId);
  else if(_payrollComputed){
    const r=_payrollComputed.rows.find(x=>x.employeeId===employeeId);
    if(r)slip={...r,month:r.month||_payCurrentPeriod().month};
  }
  if(!slip)return showToast('Payslip not found.',true);
  // the period it pays (a month prints and files exactly as before; another cycle prints its period and files under it)
  const per=_paySlipPeriod(slip);
  const nonMonthly=per.cycle!=='monthly';
  const basicLabel=nonMonthly?`Basic Salary (${HRM_PAY_CYCLES[per.cycle].adj} pay)`:'Basic Salary';
  const fileName='Payslip-'+((slip.employeeName||'employee').replace(/\s+/g,'-'))+'-'+_payFileKey(per)+'.pdf';
  if(window.__usePrintEngine&&typeof window.printDocument==='function'){
    const ml=per.label;
    const emp=allEmployees.find(e=>e._id===slip.employeeId);
    const earnings=[[basicLabel,slip.basicSalary||0]];
    // Shift timings Phase 3: overtime is its own earnings line, only when it paid something (a payslip with no overtime key is exactly what it was)
    if(_payPlain(slip.overtimePay)>0)earnings.push(['Overtime ('+(typeof hshiftOtHM==='function'?hshiftOtHM(slip.overtimeMinutes):(slip.overtimeMinutes||0)+' min')+')',_payPlain(slip.overtimePay)]);
    const deductions=[];
    if(slip.absentDeduction){
      const sp=_payIsOutside(slip)?null:_payAbsentLines(slip);
      if(sp)sp.forEach(l=>deductions.push([l[0]+' × '+_hrmFmtPKR(slip.dailyRate||0),l[1]]));
      else deductions.push([_payIsOutside(slip)?'Absent Deduction':'Absent Deduction ('+(slip.effectiveAbsentDays||0)+' days × '+_hrmFmtPKR(slip.dailyRate||0)+')',slip.absentDeduction]);
    }
    if(slip.advanceDeduction)deductions.push(['Advance Deduction',slip.advanceDeduction]);
    if(slip.loanDeduction)deductions.push(['Loan Deduction',slip.loanDeduction]);
    const otherDed=(slip.purchasingDeduction||0)+(slip.otherDeductions||0);
    if(otherDed)deductions.push(['Other / Purchasing',otherDed]);
    if(!deductions.length)deductions.push(['None',0]);
    // A payslip recorded as paid outside the app has no attendance: the engine
    // (js/print-engine.js) swaps the four tiles for "Paid outside the app on
    // <paidOn>. Recorded by <paidBy>." and the note. Keys are added ONLY then,
    // so every other payslip's data (and PDF) is exactly what it was.
    const outsideData=_payIsOutside(slip)?{paidOutside:true,paidOutsideNote:slip.notes||''}:{};
    // Phase B: a payslip made one person at a time (createdVia 'individual') carries extra keys and splits its deductions
    // into separate lines. A payslip without that field gets NOTHING added, so its data (and PDF) is exactly what it was.
    const indivData=slip.createdVia==='individual'?_payIndividualPdfData(slip,per,deductions):{};
    return window.printDocument({type:'payslip',data:Object.assign({
      employeeName:slip.employeeName||'—',
      employeeId:slip.employeeId||slip._id||'—',
      department:(emp&&emp.department)||slip.department||'—',
      designation:slip.designation||'—',
      paygrade:slip.paygrade||'—',
      monthLabel:ml,
      basicSalary:slip.basicSalary||0,
      grossSalary:slip.grossSalary||slip.basicSalary||0,
      netPayable:slip.netPayable||0,
      presentDays:slip.presentDays||0,
      lateDays:slip.lateDays||0,
      lateAbsentEquivalent:slip.lateAbsentEquivalent||0,
      actualAbsentDays:slip.actualAbsentDays||((slip.effectiveAbsentDays||0)-(slip.lateAbsentEquivalent||0)-(slip.earlyAbsentEquivalent||0)-(slip.missingOutAbsentEquivalent||0))||0,
      earnings:earnings,
      deductions:deductions,
      status:slip.status,
      paidOn:slip.paidOn,
      paidBy:slip.paidBy,
      id:(slip.employeeName||'payslip').replace(/\s+/g,'-')
    },outsideData,indivData),filename:fileName});
  }
  if(!window.jspdf&&!await gvLib('jspdf').catch(()=>null))return showToast('PDF library not loaded yet, retry in a moment.',true);
  const{jsPDF}=window.jspdf;
  const pdf=new jsPDF({unit:'mm',format:'a4'});
  const monthLabel=per.label;
  // Header band
  pdf.setFillColor(26,26,46);pdf.rect(0,0,210,30,'F');
  pdf.setTextColor(255);pdf.setFont('helvetica','bold');pdf.setFontSize(10);
  pdf.text('PAYSLIP · سلپ',14,12);
  pdf.setFontSize(16);pdf.text(slip.employeeName||'—',14,21);
  pdf.setFont('helvetica','normal');pdf.setFontSize(9);
  pdf.text(slip.designation||'',14,27);
  pdf.setFontSize(10);pdf.text(monthLabel,196,12,{align:'right'});
  pdf.text(`Grade ${slip.paygrade||'—'}`,196,21,{align:'right'});
  // Body
  pdf.setTextColor(0);pdf.setFont('helvetica','bold');pdf.setFontSize(10);
  pdf.text('EARNINGS · آمدنی',14,42);
  pdf.setFont('helvetica','normal');
  pdf.text(basicLabel,14,49);
  pdf.text(_hrmFmtPKR(slip.basicSalary),196,49,{align:'right'});
  pdf.setFont('helvetica','bold');pdf.text('ATTENDANCE · حاضری',14,60);
  pdf.setFont('helvetica','normal');
  const att=_payIsOutside(slip)?'Paid outside the app':`Present ${slip.presentDays||0}    Late ${slip.lateDays||0}    Late→Abs ${slip.lateAbsentEquivalent||0}    Absent ${slip.actualAbsentDays||0}`;
  pdf.text(att,14,67);
  pdf.setFont('helvetica','bold');pdf.text('DEDUCTIONS · کٹوتیاں',14,78);
  pdf.setFont('helvetica','normal');
  let yy=85;
  const ded=[
    ['Absent Deduction',slip.absentDeduction],
    ['Advance',slip.advanceDeduction],
    ['Loan',slip.loanDeduction],
    ['Other / Purchasing',(slip.otherDeductions||0)+(slip.purchasingDeduction||0)]
  ];
  ded.forEach(([lbl,v])=>{ pdf.text(lbl,14,yy);pdf.text('- '+_hrmFmtPKR(v),196,yy,{align:'right'});yy+=6; });
  // Net payable band
  pdf.setFillColor(230,239,233);pdf.rect(0,yy+4,210,18,'F');
  pdf.setFont('helvetica','bold');pdf.setFontSize(11);pdf.setTextColor(20,83,45);
  pdf.text('NET PAYABLE · صافی قابل ادائیگی',14,yy+15);
  pdf.setFontSize(16);
  pdf.text(_hrmFmtPKR(slip.netPayable),196,yy+15,{align:'right'});
  // Signature line
  pdf.setTextColor(0);pdf.setFont('helvetica','normal');pdf.setFontSize(9);
  pdf.text('Employee signature: __________________________',14,260);
  pdf.text('Date: __________________',150,260);
  pdf.save(fileName);
};

// ── Worker dashboard cue: last-month payslip availability ──
function _myLastPayslip(){
  if(!session)return null;
  const me=session.employee||(allEmployees.find(e=>e.username===session.u))||null;
  if(!me)return null;
  const mine=allPayslips.filter(s=>s.employeeId===me._id).sort(_payNewestFirst);
  return mine[0]||null;
}
// Newest payslip first: by the day its period ENDS (a payslip written before pay cycles ends with its month), then the
// later start (the shorter, newer period), then when it was paid or processed, then its id so every screen agrees.
// Several payslips can share a month now (two halves, four weeks), so the month alone no longer says which is the latest.
function _payNewestFirst(a,b){
  const pa=_payDocPeriod(a),pb=_payDocPeriod(b);
  const ea=pa?pa.periodEnd:'',eb=pb?pb.periodEnd:'';
  if(ea!==eb)return eb.localeCompare(ea);
  const sa=pa?pa.periodStart:'',sb=pb?pb.periodStart:'';
  if(sa!==sb)return sb.localeCompare(sa);
  const ta=Number(a.paidAt||a.processedAt)||0,tb=Number(b.paidAt||b.processedAt)||0;
  if(ta!==tb)return tb-ta;
  return String(b._id||'').localeCompare(String(a._id||''));
}

// Only monthly runs count, and only while somebody is on the monthly cycle: a company paid entirely every 15 days or
// weekly has no month to "process", and must not be nagged for ever. Until the employees have loaded we cannot say
// nobody is monthly, so the old answer (judge by the runs alone) stands.
function _payHasMonthlyEmployees(){
  if(typeof hrmDataLoaded!=='undefined'&&!hrmDataLoaded)return true;
  return allEmployees.some(e=>e.status!=='inactive'&&_payCycleOf(e)==='monthly');
}
// Returns array of YYYY-MM keys for the last N months that have no
// processed/paid payroll_run.
function _pendingPayrollMonths(lookbackMonths){
  lookbackMonths=lookbackMonths||3;
  const out=[];
  if(!_payHasMonthlyEmployees())return out;
  const[tY,tM]=_payTodayPkt().split('-').map(Number);   // Karachi month
  for(let i=1;i<=lookbackMonths;i++){
    const d=new Date(tY,tM-1-i,1);
    const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
    const run=_payrollRunFor(key);
    if(!run||run.status==='draft')out.push(key);
  }
  return out;
}

// Phase B: how many people have a period due to be paid, from js/payroll-core.js (pcoreDueCount). null = cannot say with
// the code loaded (no payroll-core.js, or the employees are not loaded): the caller then uses the older answer. The payslips
// being unreadable (or only an offline copy) is its own answer, {unreadable:true}: never a count and never "none due".
function _payDueCountNow(){
  if(typeof pcoreDueCount!=='function'||typeof pcorePolicy!=='function')return null;
  if(typeof hrmDataLoaded!=='undefined'&&!hrmDataLoaded)return null;
  if(payslipsLoadError||payslipsFromCache)return{unreadable:true};
  try{
    const seed=_provisionalJoinDateValue();
    const emps=allEmployees.map(e=>Object.assign({},e,{provisional:_isProvisionalJoinDate(e,seed)}));
    const by={};
    allPayslips.forEach(sl=>{if(sl&&sl.employeeId)(by[sl.employeeId]=by[sl.employeeId]||[]).push(sl);});
    const n=pcoreDueCount(emps,by,_payTodayPkt(),pcorePolicy(hrmPolicies||HRM_DEFAULT_POLICIES));
    return(typeof n==='number'&&isFinite(n))?{count:n}:null;
  }catch(e){return null;}
}

function _populateOwnerPayrollKPI(){
  if(!session||session.role!=='owner')return;
  if(!payrollDataLoaded){
    // Background load + rerun once data lands
    if(typeof loadPayrollData==='function'){loadPayrollData().then(()=>_populateOwnerPayrollKPI());}
    return;
  }
  const due=_payDueCountNow();
  if(due){
    // Phase B: the tile and the banner count PEOPLE with a period due, not months with no run (there is no run any more).
    const elD=document.getElementById('owner-kpi-payroll');
    if(elD)elD.textContent=due.unreadable?'—':due.count;
    const alertD=document.getElementById('owner-payroll-alert');
    if(!alertD)return;
    if(!due.unreadable&&due.count>0){
      alertD.innerHTML=`<div class="card" style="border-left:3px solid var(--accent-warning);background:var(--accent-warning-soft);padding:12px 14px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer" onclick="window.showPage('hrm-payroll')">
      <div style="flex:1;min-width:0">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:.07em;color:var(--accent-warning);font-weight:700">📌 Payroll due</div>
        <div style="font-size:15px;font-weight:600;margin-top:2px">${due.count} ${due.count===1?'person has':'people have'} pay due.</div>
        <div style="font-size:13px;color:var(--muted);margin-top:2px">Tap to open the Payroll page.</div>
      </div>
      <span style="font-size:19px;color:var(--muted)">›</span>
    </div>`;
    } else { alertD.innerHTML=''; }
    return;
  }
  const pending=_pendingPayrollMonths(3);
  const el=document.getElementById('owner-kpi-payroll');
  if(el)el.textContent=pending.length;
  // Banner: previous month not yet processed
  const alert=document.getElementById('owner-payroll-alert');
  if(!alert)return;
  const[tY,tM]=_payTodayPkt().split('-').map(Number);   // Karachi month
  const prev=new Date(tY,tM-2,1);
  const prevKey=`${prev.getFullYear()}-${String(prev.getMonth()+1).padStart(2,'0')}`;
  const prevRun=_payrollRunFor(prevKey);
  if(_payHasMonthlyEmployees()&&(!prevRun||prevRun.status==='draft')){
    alert.innerHTML=`<div class="card" style="border-left:3px solid var(--accent-warning);background:var(--accent-warning-soft);padding:12px 14px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer" onclick="window.showPage('hrm-payroll')">
      <div style="flex:1;min-width:0">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:.07em;color:var(--accent-warning);font-weight:700">📌 Payroll ready to process</div>
        <div style="font-size:15px;font-weight:600;margin-top:2px">${_payrollMonthLabel(prevKey)} payroll has not been processed yet.</div>
        <div style="font-size:13px;color:var(--muted);margin-top:2px">Tap to open the Payroll page and run it.</div>
      </div>
      <span style="font-size:19px;color:var(--muted)">›</span>
    </div>`;
  } else { alert.innerHTML=''; }
}

// ───────────────────────────────────────────────────────────
// HRM Session 4 — Advances + Loans + Policy Engine + Notifications
// ───────────────────────────────────────────────────────────

// The notices of a login that is not an owner or manager: to them by name, to everybody, or to their role. (_myHRMNotifs shows nothing else; owners and
// managers read the whole list.) Each query stands alone; a failed one costs only its own notices.
async function _hrmReadMyNotices(){
  const ask=(f,v)=>getDocs(query(collection(db,'hrm_notifications'),where(f,'==',v))).then(sn=>sn.docs).catch(e=>{console.warn('notices not read ('+f+'):',e&&e.message);return[];});
  const u=String((session&&session.u)||''),role=String((session&&session.role)||'');
  const got=await Promise.all([ask('forUser',u),ask('forRole','all'),(role==='store'||role==='worker')?ask('forRole',role):[]]);
  const by={};
  got.forEach(list=>list.forEach(d=>{by[d.id]={...d.data(),_id:d.id};}));
  return Object.values(by).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
}
async function loadHRMSession4Data(){
  try{
    if(!_hrmReadsAll()){
      // Advances, loans and the policy log are owner / manager reads (rules), so staff ask only for their notices.
      allHRMNotifs=await _hrmReadMyNotices();
      hrmS4DataLoaded=true;
      if(typeof _renderHRMNotifBadge==='function')_renderHRMNotifBadge();
      return;
    }
    const[advSnap,loanSnap,polSnap,notifSnap]=await Promise.all([
      getDocs(query(collection(db,'advance_requests'),orderBy('requestedAt','desc'))).catch(()=>({docs:[]})),
      getDocs(query(collection(db,'loans'),orderBy('approvedAt','desc'))).catch(()=>({docs:[]})),
      getDocs(query(collection(db,'policy_change_log'),orderBy('changedAt','desc'))).catch(()=>({docs:[]})),
      getDocs(query(collection(db,'hrm_notifications'),orderBy('createdAt','desc'))).catch(()=>({docs:[]}))
    ]);
    allAdvances=advSnap.docs.map(d=>({...d.data(),_id:d.id}));
    allLoans=loanSnap.docs.map(d=>({...d.data(),_id:d.id}));
    allPolicyChanges=polSnap.docs.map(d=>({...d.data(),_id:d.id}));
    allHRMNotifs=notifSnap.docs.map(d=>({...d.data(),_id:d.id}));
    hrmS4DataLoaded=true;
    // Async housekeeping (non-blocking)
    if(typeof _scheduleIncrementDueChecks==='function')_scheduleIncrementDueChecks().catch(()=>{});
    if(typeof _renderHRMNotifBadge==='function')_renderHRMNotifBadge();
  }catch(e){console.warn('loadHRMSession4Data failed:',e.message);}
}

function _hrmTimeAgo(ts){
  if(!ts)return'';
  const diff=Date.now()-ts;
  if(diff<60000)return'just now';
  if(diff<3600000)return Math.floor(diff/60000)+'m ago';
  if(diff<86400000)return Math.floor(diff/3600000)+'h ago';
  return Math.floor(diff/86400000)+'d ago';
}

// ── HRM Notifications ─────────────────────────────────────
async function _hrmNotify(payload){
  try{
    const ref=doc(collection(db,'hrm_notifications'));
    const data={
      id:ref.id,
      type:payload.type||'info',
      title:payload.title||'',
      message:payload.message||'',
      forUser:payload.forUser||'',
      forRole:payload.forRole||'',
      relatedTo:payload.relatedTo||'',
      createdAt:Date.now(),
      readBy:[],
      priority:payload.priority||'normal',
      actionRequired:!!payload.actionRequired,
      actionUrl:payload.actionUrl||''
    };
    await setDoc(ref,data);
    allHRMNotifs.unshift({...data,_id:ref.id});
    if(typeof _renderHRMNotifBadge==='function')_renderHRMNotifBadge();
    return data;
  }catch(e){console.warn('hrmNotify failed:',e.message);}
}

function _myHRMNotifs(){
  if(!session)return[];
  const asks=typeof phQcAskBells==='function'&&typeof allPOs!=='undefined'?phQcAskBells(allPOs,session.u):[];   // QC's questions stand on their POs
  return asks.concat(allHRMNotifs).filter(n=>{
    if((n.readBy||[]).includes(session.u))return false;
    if(n.forUser&&n.forUser===session.u)return true;
    if(n.forRole==='all')return true;
    if(n.forRole==='owner'&&session.role==='owner')return true;
    if(n.forRole==='manager'&&session.role==='manager')return true;
    if(n.forRole==='owner_manager'&&['owner','manager'].includes(session.role))return true;
    if(n.forRole==='store'&&session.role==='store')return true;
    if(n.forRole==='worker'&&session.role==='worker')return true;
    return false;
  });
}

window.hrmDismissNotif=async function(id){
  if(String(id).startsWith('qcask:')){try{await phQcAskRead(id.slice(6));_renderHRMNotifBadge();_renderHRMNotifPanel();}catch(e){showToast('Dismiss failed: '+e.message,true);}return;}
  const n=allHRMNotifs.find(x=>x._id===id);if(!n)return;
  try{
    // The list as the server has it NOW, plus me: writing this page's own copy brought the notice back for whoever dismissed it first.
    const ref=doc(db,'hrm_notifications',id);
    n.readBy=await runTransaction(hdb,async tx=>{
      const sn=await tx.get(ref);
      const list=sn.exists()&&Array.isArray(sn.data().readBy)?sn.data().readBy.slice():[];
      if(sn.exists()&&!list.includes(session.u)){list.push(session.u);tx.update(ref,{readBy:list});}
      return list.includes(session.u)?list:list.concat(session.u);
    });
    _renderHRMNotifBadge();
    _renderHRMNotifPanel();
    _renderWorkerNotifBanner();
  }catch(e){showToast('Dismiss failed: '+e.message,true);}
};

function _renderHRMNotifBadge(){
  // Combined unread count: HRM notifs + legacy storeNotifications
  const hrm=_myHRMNotifs().length;
  const store=Array.isArray(storeNotifications)?storeNotifications.filter(n=>n.status==='unread').length:0;
  const total=hrm+store;
  const badge=document.getElementById('notif-badge');
  if(badge){badge.style.display=total>0?'flex':'none';badge.textContent=total>99?'99+':String(total);}
}

function _renderHRMNotifPanel(){
  // Inject HRM notifs ahead of any existing store-notif content in the panel.
  const list=document.getElementById('notif-list');
  if(!list)return;
  const my=_myHRMNotifs();
  const storeUnread=Array.isArray(storeNotifications)?storeNotifications.filter(n=>n.status==='unread'):[];
  if(!my.length&&!storeUnread.length){list.innerHTML='<div style="padding:24px 16px;text-align:center;color:var(--muted);font-size:14px">No new notifications.</div>';return;}
  const hrmHTML=my.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).map(n=>_hrmNotifCardHTML(n)).join('');
  // For store notifs, fall back to existing renderer if available
  let storeHTML='';
  if(typeof renderNotifList==='function'&&storeUnread.length){
    // existing function rewrites the panel; we'll just call it after our HRM block
  }
  list.innerHTML=hrmHTML+(storeUnread.length?'<div style="padding:8px 16px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;background:var(--surface-2)">Store</div>':'');
  // Append store notif rendering manually so both lists coexist
  if(storeUnread.length){
    const wrap=document.createElement('div');
    storeUnread.forEach(n=>{
      const div=document.createElement('div');
      div.style.cssText='padding:14px 16px;border-bottom:1px solid var(--border)';
      div.innerHTML=`<div style="font-weight:600;font-size:14px">${n.action==='edit'?'✏️ Edited':'🗑️ Deleted'}: ${_hrmEsc(n.itemCode||'')} ${_hrmEsc(n.itemName||'')}</div><div style="font-size:12px;color:var(--muted);margin-top:5px">by ${_hrmEsc(n.changedBy||'—')}</div><button onclick="window.dismissNotif(${_hrmJsArg(n._id)})" style="margin-top:10px;padding:6px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);cursor:pointer;font-size:12px;color:var(--muted)">Dismiss</button>`;
      wrap.appendChild(div);
    });
    list.appendChild(wrap);
  }
}

function _hrmNotifCardHTML(n){
  // Tokens only: the message text follows the theme, so a literal white
  // card here was light-on-light in dark mode.
  const priColor=n.priority==='high'?'var(--accent-urgent)':n.priority==='low'?'var(--muted)':'var(--text)';
  const priBg=n.priority==='high'?'var(--accent-urgent-soft)':n.priority==='low'?'var(--surface-2)':'var(--surface)';
  const actionBtn=n.actionUrl?`<button onclick="(window._hrmNotifAction||window.showPage)(${_hrmJsArg(n.actionUrl)});window.toggleNotifPanel()" style="margin-top:8px;margin-right:6px;padding:6px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);cursor:pointer;font-size:12px">View</button>`:'';
  return`<div style="padding:14px 16px;border-bottom:1px solid var(--border);border-left:3px solid ${priColor};background:${priBg}">
    <div style="display:flex;align-items:flex-start;gap:8px">
      <div style="flex:1;min-width:0">
        <div style="font-weight:700;font-size:14px;color:${priColor}">${_hrmEsc(n.title||'')}</div>
        <div style="font-size:13px;color:var(--text);margin-top:3px;line-height:1.45">${_hrmEsc(n.message||'')}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:6px">${_hrmTimeAgo(n.createdAt)}</div>
        ${actionBtn}<button onclick="window.hrmDismissNotif(${_hrmJsArg(n._id)})" style="margin-top:8px;padding:6px 10px;border:1px solid var(--border);border-radius:7px;background:var(--surface);cursor:pointer;font-size:12px;color:var(--muted)">Dismiss</button>
      </div>
    </div>
  </div>`;
}

// Inject the notification bell on app start for everyone (was owner-only before).
function _ensureNotifBell(){
  const topbarUser=document.querySelector('.topbar-user');
  if(!topbarUser||document.getElementById('notif-bell-wrap'))return;
  const bell=document.createElement('div');
  bell.id='notif-bell-wrap';
  bell.style.cssText='position:relative;cursor:pointer;margin-right:4px;display:flex;align-items:center';
  bell.onclick=()=>window.toggleNotifPanel();
  bell.innerHTML=`<span style="font-size:19px;line-height:1">🔔</span><span id="notif-badge" style="display:none;position:absolute;top:-5px;right:-5px;background:var(--accent-urgent);color:var(--on-dark);border-radius:50%;width:17px;height:17px;font-size:11px;font-weight:700;align-items:center;justify-content:center">0</span>`;
  topbarUser.insertBefore(bell,topbarUser.firstChild);
  if(!document.getElementById('notif-panel')){
    const panel=document.createElement('div');
    panel.id='notif-panel';
    panel.style.cssText='display:none;position:fixed;top:52px;right:12px;width:360px;max-height:70vh;overflow-y:auto;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.18);z-index:1000';
    panel.innerHTML=`<div style="padding:14px 16px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;position:sticky;top:0;background:var(--surface)"><span style="font-weight:700;font-size:15px">Notifications</span><button onclick="window.toggleNotifPanel()" style="background:none;border:none;font-size:21px;cursor:pointer;color:var(--muted);line-height:1">×</button></div><div id="notif-list"></div>`;
    document.body.appendChild(panel);
  }
}

// Override the existing toggle so it renders the merged panel.

// ── Increment-due detector — runs after HRM data load ──
async function _scheduleIncrementDueChecks(){
  if(!session||!_canViewHRMOps())return;
  const[nY,nM,nD]=_payTodayPkt().split('-').map(Number);
  const now=new Date(nY,nM-1,nD);   // Karachi's today at local midnight (joinDate is parsed the same way below)
  for(const e of allEmployees){
    if(!e.joinDate||e.status==='inactive')continue;
    const join=new Date(e.joinDate+'T00:00:00');
    if(isNaN(join.getTime()))continue;
    // Find the next anniversary
    const nextAnniv=new Date(now.getFullYear(),join.getMonth(),join.getDate());
    if(nextAnniv<now)nextAnniv.setFullYear(now.getFullYear()+1);
    const daysToAnniv=Math.ceil((nextAnniv-now)/(1000*60*60*24));
    if(daysToAnniv>30)continue;
    // Check we haven't already created a notification for this anniversary
    const annivKey=`increment_due_${e._id}_${nextAnniv.getFullYear()}`;
    if(allHRMNotifs.some(n=>n.relatedTo===annivKey))continue;
    await _hrmNotify({
      type:'increment_due',
      title:'Annual increment due',
      message:`${e.name} joined ${nextAnniv.getFullYear()-join.getFullYear()-1+1} year${nextAnniv.getFullYear()-join.getFullYear()>1?'s':''} ago. Annual increment review recommended.`,
      forRole:'owner_manager',
      relatedTo:annivKey,
      priority:'normal',
      actionRequired:false,
      actionUrl:'hrm-employees'
    });
  }
}

// ── Worker dashboard HRM banner: show unread HRM notifs above content ──
function _renderWorkerNotifBanner(){
  const wrap=document.getElementById('wrk-notif-banner');
  if(!wrap)return;
  const my=_myHRMNotifs().filter(n=>['policy_change','advance_approved','advance_rejected','loan_added'].includes(n.type)).slice(0,2);
  if(!my.length){wrap.innerHTML='';return;}
  wrap.innerHTML=my.map(n=>`<div style="background:var(--accent-warning-soft);border-radius:8px;padding:12px;margin-bottom:8px;display:flex;align-items:center;gap:10px">
    <span style="font-size:19px">📢</span>
    <div style="flex:1;min-width:0">
      <div style="font-size:14px;font-weight:600">${_hrmEsc(n.title||'')}</div>
      <div style="font-size:12px;color:var(--accent-warning);margin-top:2px">${_hrmEsc(n.message||'')}</div>
    </div>
    <button onclick="window.hrmDismissNotif(${_hrmJsArg(n._id)})" style="background:none;border:none;color:var(--accent-warning);font-size:17px;cursor:pointer">✕</button>
  </div>`).join('');
}

// ───────────────────────────────────────────────────────────
// SOFT REMOVE (Dec 2026) — "Remove Loan" and "Clear active advances"
// ───────────────────────────────────────────────────────────
// Owner rule: no existing production data is lost or rewritten, so NOTHING in
// this block deletes a document. A removed loan keeps its document with
// status 'removed' + who / when / why / the status it had. Clearing advances
// sets each employee's advanceBalance to 0 and KEEPS the amount it held in
// that employee's own advanceClears history. Only afnan and ammar
// (_canApproveHRMOps) can do either: Mustafa can create and pause loans
// (_canManageLoans) but not remove them. The write happens only in the
// confirm handlers, never in a render.
const _HRM_REASON_MAX=300;
const _hrmRmBusy=new Set();   // double-press guard: one key per action in flight
let _loanRemoveId=null;       // the loan the Remove dialog is open for
let _advClearSnap=null;       // {n,total} shown in the Clear dialog when it opened
// A value for an inline handler's JS argument: JS-escaped, then HTML-escaped (the attribute is decoded BEFORE the script is read, so HTML escaping alone does not close a JS string).
function _hrmJsArg(v){return"'"+_hrmEsc(String(v==null?'':v).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r?\n/g,'\\n'))+"'";}
function _hrmEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function _hrmCleanReason(s){return String(s==null?'':s).replace(/\s+/g,' ').trim();}

// THE definition of an "active advance". The Active Advances tile AND "Clear
// active advances" both read it, so the figure the owner sees and the figure
// that gets cleared cannot differ. It is the EMPLOYEE record's advanceBalance:
// that is the field payroll deducts and the worker pages show. The
// advance_requests documents are only the request history; nothing sums them.
function _hrmAdvanceRows(){return(allEmployees||[]).filter(e=>(Number(e.advanceBalance)||0)>0);}
function _hrmActiveAdvancesTotal(){return _hrmAdvanceRows().reduce((s,e)=>s+(Number(e.advanceBalance)||0),0);}

// ───────────────────────────────────────────────────────────
// ADVANCES PAGE
// ───────────────────────────────────────────────────────────

function _advanceMonthBucket(ts){
  if(!ts)return'';
  return _payTodayPkt(ts).slice(0,7);   // the Karachi month of that instant
}

function renderAdvancesPage(){
  if(!_canViewHRMOps())return'<div class="empty">Restricted.</div>';
  const all=allAdvances.slice();
  const pending=all.filter(a=>a.status==='pending');
  const thisMonth=_payTodayPkt().slice(0,7);
  const approvedThisMonth=all.filter(a=>a.status==='approved'&&_advanceMonthBucket(a.approvedAt)===thisMonth).length;
  const activeAdvancesTotal=_hrmActiveAdvancesTotal();
  const clearedYTD=all.filter(a=>a.status==='paid'&&_advanceMonthBucket(a.paidOn?new Date(a.paidOn).getTime():a.approvedAt).startsWith(String(_payTodayPkt().slice(0,4)))).reduce((s,a)=>s+(a.amount||0),0);
  const stats=`<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px" class="advances-stats-strip">
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Pending Requests</div><div style="font-size:25px;font-weight:700;color:var(--accent-warning);margin-top:4px">${pending.length}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Approved This Month</div><div style="font-size:25px;font-weight:700;color:var(--accent-success);margin-top:4px">${approvedThisMonth}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Active Advances</div><div style="font-size:19px;font-weight:700;margin-top:4px">${_hrmFmtPKR(activeAdvancesTotal)}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Cleared YTD</div><div style="font-size:19px;font-weight:700;color:var(--accent-success);margin-top:4px">${_hrmFmtPKR(clearedYTD)}</div></div>
  </div>`;
  const tabs=['pending','approved','rejected','paid','all'];
  const tabBtns=tabs.map(t=>{
    const lbl=t==='all'?'All History':t.charAt(0).toUpperCase()+t.slice(1);
    const active=_advTab===t;
    return`<button onclick="window.advSetTab('${t}')" style="padding:8px 16px;border:1px solid var(--border);border-bottom:${active?'2px solid #1A1A2E':'1px solid var(--border)'};background:${active?'var(--surface)':'var(--surface-2)'};font-weight:${active?'700':'500'};font-size:14px;cursor:pointer;font-family:inherit;color:${active?'var(--text)':'var(--muted)'};border-radius:8px 8px 0 0;margin-right:4px">${lbl}</button>`;
  }).join('');
  return`<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px">
    <div>
      <div class="page-title"><span class="page-title-icon">${_icon('list',22)}</span> Advances</div>
      <div class="page-sub">Salary advance requests and approvals</div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      ${_canApproveHRMOps()&&activeAdvancesTotal>0?`<button class="btn-outline" style="color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.advClearOpen()">Clear active advances…</button>`:''}
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.advNewRequest()">+ New Advance Request</button>
    </div>
  </div>
  ${stats}
  <div style="display:flex;border-bottom:1px solid var(--border);margin-bottom:16px;flex-wrap:wrap">${tabBtns}</div>
  <div id="adv-list">${_renderAdvList()}</div>`;
}

function _renderAdvList(){
  let list=allAdvances.slice();
  if(_advTab!=='all')list=list.filter(a=>a.status===_advTab);
  list.sort((a,b)=>(b.requestedAt||0)-(a.requestedAt||0));
  if(!list.length)return'<div class="empty">No advance requests in this category.</div>';
  return list.map(a=>_advCardHTML(a)).join('');
}

function _advCardHTML(a){
  const emp=allEmployees.find(e=>e._id===a.employeeId);
  const pgClass=(emp?.paygrade||'').toLowerCase();
  const stColor={pending:'var(--accent-warning)',approved:'var(--accent-success)',rejected:'var(--accent-urgent)',paid:'var(--text)'}[a.status]||'var(--muted)';
  const stBg={pending:'var(--accent-warning-soft)',approved:'var(--accent-success-soft)',rejected:'var(--accent-urgent-soft)',paid:'#F0F0F0'}[a.status]||'#F0F0F0';
  const planLabel=a.monthDeductionPlan>1?`Split over ${a.monthDeductionPlan} months`:'Full deduction next month';
  const canApprove=_canApproveAdvances()&&a.status==='pending';
  const canMarkPaid=_canApproveAdvances()&&a.status==='approved'&&!a.paidOn;
  const actions=canApprove?`<div style="display:flex;gap:6px;flex-direction:column">
      <button class="btn-primary" style="width:auto;padding:8px 14px;margin-top:0;background:var(--accent-success)" onclick="window.advApprove(${_hrmJsArg(a._id)})">✓ Approve</button>
      <button class="btn-outline" style="color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.advReject(${_hrmJsArg(a._id)})">✗ Reject</button>
    </div>`:canMarkPaid?`<button class="btn-primary" style="width:auto;padding:8px 14px;margin-top:0" onclick="window.advMarkPaid(${_hrmJsArg(a._id)})">Mark Paid</button>`:`<span style="background:${stBg};color:${stColor};padding:4px 10px;border-radius:10px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;align-self:flex-start">${_hrmEsc(a.status)}</span>`;
  return`<div class="card" style="padding:16px;margin-bottom:10px;border-left:3px solid ${stColor}">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
      <div style="flex:1;min-width:200px">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><div style="font-weight:700;font-size:16px">${_hrmEsc(a.employeeName||'—')}</div>${pgClass?`<span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(emp.paygrade)}</span>`:''}</div>
        <div style="font-size:13px;color:var(--muted);margin-top:2px">${_hrmEsc(emp?.designation||'—')}</div>
        <div style="margin-top:10px;font-size:15px">Requesting: <strong style="color:var(--text);font-size:19px">${_hrmFmtPKR(a.amount)}</strong></div>
        <div style="font-size:14px;color:var(--muted);margin-top:6px">Reason: ${_hrmEsc(a.reason||'—')}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:8px">Requested by ${_hrmEsc(a.requestedBy||'—')} · ${_hrmTimeAgo(a.requestedAt)}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:2px">Repayment: ${planLabel}</div>
        ${a.rejectionReason?`<div style="font-size:13px;color:var(--accent-urgent);margin-top:6px">Rejection: ${_hrmEsc(a.rejectionReason)}</div>`:''}
        ${a.paidVia?`<div style="font-size:12px;color:var(--muted);margin-top:6px">Paid via ${_hrmEsc(a.paidVia)} on ${_hrmEsc(a.paidOn||'—')} by ${_hrmEsc(a.paidBy||'—')}</div>`:''}
      </div>
      <div>${actions}</div>
    </div>
  </div>`;
}

window.advSetTab=function(t){_advTab=t;const w=document.getElementById('adv-list');if(w)w.innerHTML=_renderAdvList();const m=document.getElementById('main-content');if(m)m.innerHTML=renderAdvancesPage();};

window.advNewRequest=function(){
  if(!_canViewHRMOps())return;
  document.getElementById('hrm-modal-back')?.remove();
  const empOptions=allEmployees.filter(e=>e.status!=='inactive').sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(e=>`<option value="${_hrmEsc(e._id)}">${_hrmEsc(e.name)} (${_hrmEsc(e.paygrade)})</option>`).join('');
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:480px">
    <h3>New Advance Request</h3>
    <div class="sub">${_canApproveHRMOps()?'Will be auto-approved (you are an owner).':_canApproveAdvances()?'Submitted for approval — you can approve it from the list.':'Submitted to owners for approval.'}</div>
    <div class="field"><label>Employee *</label><select id="adv-emp">${empOptions}</select></div>
    <div class="field"><label>Amount (PKR) *</label><input id="adv-amt" type="number" min="1" step="1"></div>
    <div class="field"><label>Repayment Plan</label>
      <select id="adv-plan">
        <option value="1">Full deduction next month</option>
        <option value="2">Split over 2 months</option>
        <option value="3">Split over 3 months</option>
        <option value="4">Split over 4 months</option>
        <option value="6">Split over 6 months</option>
      </select>
    </div>
    <div class="field"><label>Reason *</label><textarea id="adv-reason" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div class="field"><label>Notes</label><input id="adv-notes"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" id="adv-submit" onclick="window.advSubmitRequest()">Submit</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window.advSubmitRequest=async function(){
  const empId=document.getElementById('adv-emp')?.value;
  const amount=Number(document.getElementById('adv-amt')?.value||0);
  const reason=document.getElementById('adv-reason')?.value?.trim()||'';
  const plan=Number(document.getElementById('adv-plan')?.value||1);
  const notes=document.getElementById('adv-notes')?.value?.trim()||'';
  if(!empId||!amount||!reason)return showToast('Employee, amount and reason are required.',true);
  if(!Number.isInteger(amount)||amount<1)return showToast('The amount must be a whole number of rupees, 1 or more.',true);
  const emp=allEmployees.find(e=>e._id===empId);if(!emp)return;
  const autoApprove=_canApproveHRMOps();
  if(_hrmRmBusy.has('adv-new'))return;                 // a second press while the first is on its way
  _hrmRmBusy.add('adv-new');
  const go=document.getElementById('adv-submit');if(go)go.disabled=true;
  try{
    const ref=doc(collection(db,'advance_requests'));
    const data={
      id:ref.id,employeeId:empId,employeeName:emp.name,amount,reason,
      requestedBy:session.name,requestedAt:Date.now(),
      status:autoApprove?'approved':'pending',
      approvedBy:autoApprove?session.name:'',
      approvedAt:autoApprove?Date.now():0,
      rejectionReason:'',paidVia:'',paidOn:'',paidBy:'',
      notes,monthDeductionPlan:plan,remainingBalance:amount
    };
    if(autoApprove){
      // the request and the balance in ONE transaction, on the balance as it is now (as advApprove does): this page's copy can be old
      const newBal=await runTransaction(hdb,async tx=>{
        const eRef=doc(db,'employees',empId),snap=await tx.get(eRef);
        if(!snap.exists())throw _advTxErr('no-employee','This employee record no longer exists. Nothing was saved.');
        const bal=(Number(snap.data().advanceBalance)||0)+amount;
        tx.set(ref,data);tx.update(eRef,{advanceBalance:bal,updatedAt:Date.now()});
        return bal;
      });
      emp.advanceBalance=newBal;
    }else await setDoc(ref,data);
    allAdvances.unshift({...data,_id:ref.id});
    await logActivity(autoApprove?'Advance auto-approved':'Advance requested',`${emp.name} · ${_hrmFmtPKR(amount)}`);
    if(!autoApprove){
      const reqNote={type:'advance_request',title:`Advance request: ${emp.name}`,message:`${session.name} requested ${_hrmFmtPKR(amount)} for ${reason}.`,relatedTo:ref.id,priority:'high',actionRequired:true,actionUrl:'hrm-advances'};
      await _hrmNotify({...reqNote,forRole:'owner'});
      // Mustafa approves advances too but is role 'manager', so forRole 'owner' never reaches him (Arfat shares the role, so 'owner_manager' is not an option).
      if(session.u!=='mustafa')await _hrmNotify({...reqNote,forUser:'mustafa'});
    } else {
      await _hrmNotify({type:'advance_approved',title:'Advance approved',message:`${_hrmFmtPKR(amount)} approved. Will be deducted from your next payroll.`,forUser:emp.username,relatedTo:ref.id,priority:'normal'});
    }
    showToast(autoApprove?'Advance approved ✓':'Request sent to owners');
    window.hrmCloseModal();
    if(currentPage==='hrm-advances'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderAdvancesPage();}
  }catch(e){showToast(e&&e.code==='no-employee'?e.message:'Submit failed: '+(e&&e.message),true);}
  finally{_hrmRmBusy.delete('adv-new');if(go)go.disabled=false;}
};

function _advTxErr(code,msg){const e=new Error(msg);e.code=code;return e;}
window.advApprove=async function(id){
  if(!_canApproveAdvances())return showToast('Not allowed — advance approvals are for the owners and Mustafa.',true);
  const a=allAdvances.find(x=>x._id===id);if(!a||a.status!=='pending')return;
  const via=prompt('Payment method (cash / bank / easypaisa):','cash');
  if(!via)return;
  try{
    // ONE transaction (audit fix, 16 Dec 2026): re-reads the request and the employee, refuses a request that is no longer pending, and
    // adds the amount to the balance it just read, so two stale copies (two tabs, two approvers) cannot add it twice.
    const update={status:'approved',approvedBy:session.name,approvedAt:Date.now(),paidVia:via.trim().toLowerCase()};
    const reqRef=doc(db,'advance_requests',id),empRef=a.employeeId?doc(db,'employees',a.employeeId):null;
    const res=await runTransaction(hdb,async tx=>{
      const rSnap=await tx.get(reqRef);
      if(!rSnap.exists())throw _advTxErr('missing','This advance request no longer exists. Reload the page.');
      const live=rSnap.data();
      if(live.status!=='pending')throw _advTxErr('not-pending','This request was already '+(live.status||'handled')+(live.approvedBy?' by '+live.approvedBy:'')+'. Nothing was changed. Reload the page.');
      let eSnap=null;
      if(empRef){eSnap=await tx.get(empRef);if(!eSnap.exists())throw _advTxErr('no-employee','The employee record for this request no longer exists. Nothing was changed.');}
      const amount=Number(live.amount)||0;
      const newBal=eSnap?(Number(eSnap.data().advanceBalance)||0)+amount:null;
      tx.update(reqRef,update);
      if(eSnap)tx.update(empRef,{advanceBalance:newBal,updatedAt:Date.now()});
      return{newBal};
    });
    Object.assign(a,update);
    const emp=allEmployees.find(e=>e._id===a.employeeId);
    if(emp&&res&&res.newBal!=null)emp.advanceBalance=res.newBal;
    await _hrmNotify({type:'advance_approved',title:'Advance approved',message:`${_hrmFmtPKR(a.amount)} approved. Will be deducted from your next payroll.`,forUser:emp?.username,relatedTo:id,priority:'normal'});
    await logActivity('Advance approved',`${a.employeeName} · ${_hrmFmtPKR(a.amount)} via ${via}`);
    showToast('Advance approved ✓');
    if(currentPage==='hrm-advances'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderAdvancesPage();}
  }catch(e){
    showToast(e&&(e.code==='not-pending'||e.code==='missing'||e.code==='no-employee')?e.message:'Approve failed: '+(e&&e.message),true);
  }
};

window.advReject=async function(id){
  if(!_canApproveAdvances())return showToast('Not allowed — advance approvals are for the owners and Mustafa.',true);
  const a=allAdvances.find(x=>x._id===id);if(!a||a.status!=='pending')return;
  const reason=prompt('Rejection reason:','');
  if(!reason||!reason.trim())return;
  try{
    const update={status:'rejected',rejectionReason:reason.trim(),approvedBy:session.name,approvedAt:Date.now()};
    await updateDoc(doc(db,'advance_requests',id),update);
    Object.assign(a,update);
    const emp=allEmployees.find(e=>e._id===a.employeeId);
    await _hrmNotify({type:'advance_rejected',title:'Advance rejected',message:`Your advance request for ${_hrmFmtPKR(a.amount)} was rejected. Reason: ${reason.trim()}`,forUser:emp?.username,relatedTo:id,priority:'high'});
    await logActivity('Advance rejected',`${a.employeeName} · ${_hrmFmtPKR(a.amount)} · ${reason.trim()}`);
    showToast('Advance rejected.');
    if(currentPage==='hrm-advances'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderAdvancesPage();}
  }catch(e){showToast('Reject failed: '+e.message,true);}
};

window.advMarkPaid=async function(id){
  if(!_canApproveAdvances())return showToast('Not allowed — advance approvals are for the owners and Mustafa.',true);
  const a=allAdvances.find(x=>x._id===id);if(!a||a.status!=='approved')return;
  if(!confirm(`Mark advance for ${a.employeeName} as paid (${_hrmFmtPKR(a.amount)})?`))return;
  try{
    const update={status:'paid',paidOn:_payTodayPkt(),paidBy:session.name};
    await updateDoc(doc(db,'advance_requests',id),update);
    Object.assign(a,update);
    await logActivity('Advance paid',`${a.employeeName} · ${_hrmFmtPKR(a.amount)}`);
    showToast('Marked paid ✓');
    if(currentPage==='hrm-advances'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderAdvancesPage();}
  }catch(e){showToast('Mark paid failed: '+e.message,true);}
};

// ── Clear active advances (owners only) ──
// Opens the dialog. Writes nothing.
window.advClearOpen=function(){
  if(!_canApproveHRMOps())return showToast('Owners only.',true);
  const rows=_hrmAdvanceRows();
  if(!rows.length)return showToast('There are no active advances to clear.');
  const total=_hrmActiveAdvancesTotal();
  const current=rows.filter(e=>e.status!=='inactive');
  const inactiveN=rows.length-current.length;
  const curTotal=current.reduce((s,e)=>s+(Number(e.advanceBalance)||0),0);
  _advClearSnap={n:rows.length,total};
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:480px">
    <h3>Clear active advances</h3>
    <div class="sub">Starts the advance ledger from a clean slate. Nothing is deleted.</div>
    <div style="padding:12px 14px;background:var(--accent-urgent-soft);border-radius:8px;margin-bottom:12px">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)">This will clear</div>
      <div id="adv-clear-total" style="font-size:25px;font-weight:700;color:var(--accent-urgent);margin-top:2px">${_hrmFmtPKR(total)}</div>
      <div id="adv-clear-count" style="font-size:14px;margin-top:2px">${rows.length} employee record${rows.length===1?'':'s'}</div>
      <div style="font-size:13px;color:var(--muted);margin-top:2px">${current.length} current (${_hrmFmtPKR(curTotal)}) · ${inactiveN} deactivated (${_hrmFmtPKR(total-curTotal)})</div>
    </div>
    <ul style="margin:0 0 12px 18px;padding:0;font-size:13px;color:var(--muted);line-height:1.5">
      <li>Each record's advance balance becomes PKR 0, so the next payroll deducts no advance for it. The amount it held is kept on that record.</li>
      <li>Advance requests (pending, approved, rejected, paid) and payslips already made are not changed.</li>
    </ul>
    <div class="field"><label>Reason *</label><textarea id="adv-clear-reason" rows="2" maxlength="${_HRM_REASON_MAX}" oninput="window._advClearCheck()" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div class="field"><label>Type CLEAR to confirm *</label><input id="adv-clear-word" autocomplete="off" oninput="window._advClearCheck()"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button id="adv-clear-go" class="btn-primary" disabled style="width:auto;padding:8px 16px;margin-top:0;background:var(--accent-urgent)" onclick="window.advClearConfirm()">Clear advances</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

// Enables the confirm button only while a reason AND the word CLEAR are
// there. The handler checks both again: a disabled attribute is not a gate.
window._advClearCheck=function(){
  const go=document.getElementById('adv-clear-go');if(!go)return;
  const reason=_hrmCleanReason(document.getElementById('adv-clear-reason')?.value);
  const word=String(document.getElementById('adv-clear-word')?.value||'').trim();
  go.disabled=!(reason&&word==='CLEAR');
};

window.advClearConfirm=async function(){
  if(!_canApproveHRMOps())return showToast('Owners only.',true);
  if(_hrmRmBusy.has('adv-clear'))return;
  const reason=_hrmCleanReason(document.getElementById('adv-clear-reason')?.value);
  const word=String(document.getElementById('adv-clear-word')?.value||'').trim();
  if(!reason)return showToast('A reason is required to clear advances.',true);
  if(reason.length>_HRM_REASON_MAX)return showToast(`The reason must be ${_HRM_REASON_MAX} characters or fewer.`,true);
  if(word!=='CLEAR')return showToast('Type CLEAR in capital letters to confirm.',true);
  // The SAME predicate the tile uses, evaluated now — and compared with what
  // the dialog showed, so the figure the owner agreed to is the figure cleared.
  const rows=_hrmAdvanceRows();
  const total=_hrmActiveAdvancesTotal();
  if(!rows.length)return showToast('There are no active advances to clear.');
  if(!_advClearSnap||_advClearSnap.n!==rows.length||_advClearSnap.total!==total){
    window.hrmCloseModal();
    return showToast('The advances changed since that window opened. Open it again to see the current figures.',true);
  }
  _hrmRmBusy.add('adv-clear');
  try{
    const go=document.getElementById('adv-clear-go');if(go)go.disabled=true;
    const now=Date.now();
    let done=0,doneTotal=0,failure=null;
    for(let i=0;i<rows.length;i+=500){            // Firestore batch limit
      const chunk=rows.slice(i,i+500);
      let staged;
      try{
        const batch=writeBatch(hdb);
        staged=chunk.map(e=>{
          const amount=Number(e.advanceBalance)||0;
          const clears=(Array.isArray(e.advanceClears)?e.advanceClears.slice():[]).concat([{at:now,by:session.u,byName:session.name,amount,reason}]);
          batch.update(doc(db,'employees',e._id),{advanceBalance:0,advanceClears:clears,updatedAt:now});
          return{e,amount,clears};
        });
        await batch.commit();
      }catch(err){failure=err;break;}   // stop at the first refused batch; later ones are not tried
      // Local state moves only after its batch has really committed.
      staged.forEach(x=>{x.e.advanceBalance=0;x.e.advanceClears=x.clears;x.e.updatedAt=now;});
      done+=chunk.length;doneTotal+=staged.reduce((s,x)=>s+x.amount,0);
    }
    if(done>0){
      await logActivity('Advances cleared',`${done} employee record${done===1?'':'s'} · ${_hrmFmtPKR(doneTotal)}${failure?` · PARTIAL, ${rows.length-done} not cleared`:''} · ${reason}`);
    }
    if(failure){
      showToast(done?`Stopped: cleared ${done} of ${rows.length} records (${_hrmFmtPKR(doneTotal)} of ${_hrmFmtPKR(total)}); a batch was refused (${failure.message}). Open it again to clear the rest.`:`Nothing was cleared: ${failure.message}`,true);
      if(!done){const go2=document.getElementById('adv-clear-go');if(go2)go2.disabled=false;return;}
    }else{
      showToast(`Cleared ${done} employee record${done===1?'':'s'} · ${_hrmFmtPKR(doneTotal)} ✓`);
    }
    window.hrmCloseModal();
    _advClearSnap=null;
    if(currentPage==='hrm-advances'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderAdvancesPage();}
  }finally{_hrmRmBusy.delete('adv-clear');}
};

// ───────────────────────────────────────────────────────────
// LOANS PAGE
// ───────────────────────────────────────────────────────────

function renderLoansPage(){
  if(!_canViewHRMOps())return'<div class="empty">Restricted.</div>';
  const all=allLoans.slice();
  const active=all.filter(l=>l.status==='active');
  const totalOutstanding=active.reduce((s,l)=>s+(l.remainingBalance||0),0);
  // a loan with no fixed installment has no end month: the month it was completed (by payroll) stands in for it
  const ytd=all.filter(l=>l.status==='completed'&&_loanEndMonth(l).startsWith(String(_payTodayPkt().slice(0,4)))).reduce((s,l)=>s+(l.totalAmount||0),0);
  const completingThisMonth=active.filter(l=>!_loanIsVariable(l)&&l.endMonth===_payTodayPkt().slice(0,7)).length;
  const stats=`<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px" class="advances-stats-strip">
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Active Loans</div><div style="font-size:25px;font-weight:700;margin-top:4px">${active.length}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Total Outstanding</div><div style="font-size:19px;font-weight:700;color:var(--accent-urgent);margin-top:4px">${_hrmFmtPKR(totalOutstanding)}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Cleared YTD</div><div style="font-size:19px;font-weight:700;color:var(--accent-success);margin-top:4px">${_hrmFmtPKR(ytd)}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Completing This Month</div><div style="font-size:25px;font-weight:700;color:var(--accent-warning);margin-top:4px">${completingThisMonth}</div></div>
  </div>`;
  // Phase C: a Pending tab once the loan flow (js/loans-policy.js) is loaded. Rejected loans are only ever listed under All.
  const filterBtns=(typeof plnOpenNew==='function'?['active','pending','completed','paused','all']:['active','completed','paused','all']).map(t=>{
    const lbl=t.charAt(0).toUpperCase()+t.slice(1);
    const a=_loanFilter===t;
    return`<button onclick="window.loanSetFilter('${t}')" style="padding:8px 16px;border:1px solid var(--border);border-bottom:${a?'2px solid #1A1A2E':'1px solid var(--border)'};background:${a?'var(--surface)':'var(--surface-2)'};font-weight:${a?'700':'500'};font-size:14px;cursor:pointer;font-family:inherit;color:${a?'var(--text)':'var(--muted)'};border-radius:8px 8px 0 0;margin-right:4px">${lbl}</button>`;
  }).join('');
  return`<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px">
    <div>
      <div class="page-title"><span class="page-title-icon">${_icon('money',22)}</span> Loans</div>
      <div class="page-sub">Long-term loan tracking with monthly deductions</div>
    </div>
    ${_canManageLoans()?`<button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.loanNew()">+ New Loan</button>`:''}
  </div>
  ${stats}
  <div style="display:flex;border-bottom:1px solid var(--border);margin-bottom:16px;flex-wrap:wrap">${filterBtns}</div>
  <div id="loan-list">${_renderLoanList()}</div>`;
}

// A loan with no fixed monthly installment (0 or blank) is "variable": the owner types the amount on each payslip.
function _loanIsVariable(l){return!(Number(l&&l.monthlyDeduction)>0);}
// 'YYYY-MM' a loan ended: its stored end month, else the month payroll completed it, else ''.
function _loanEndMonth(l){
  if(l&&l.endMonth)return String(l.endMonth);
  if(l&&l.completedAt){const d=new Date(l.completedAt);if(!isNaN(d))return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;}
  return'';
}

function _renderLoanList(){
  let list=allLoans.slice();
  if(_loanFilter!=='all')list=list.filter(l=>l.status===_loanFilter);
  // a pending loan has no approval time yet: its request time sorts it
  list.sort((a,b)=>(b.approvedAt||b.requestedAt||0)-(a.approvedAt||a.requestedAt||0));
  if(!list.length)return'<div class="empty">No loans in this filter.</div>';
  return list.map(l=>_loanCardHTML(l)).join('');
}

// Phase C: the extra lines of a loan card (suggested installment, pending request, calculated terms) from js/loans-policy.js.
// '' when that file is not loaded or it fails, so a card always draws.
function _hrmPlnExtra(l){
  if(typeof plnCardExtraHTML!=='function')return'';
  try{const h=plnCardExtraHTML(l);return typeof h==='string'?h:'';}catch(e){try{console.warn('plnCardExtraHTML failed',e);}catch(_e){}return'';}
}
function _loanCardHTML(l){
  const emp=allEmployees.find(e=>e._id===l.employeeId);
  const pgClass=(emp?.paygrade||'').toLowerCase();
  const total=l.totalAmount||0;
  const remaining=l.remainingBalance||0;
  const paidAmt=Math.max(0,total-remaining);
  const pct=total?Math.min(100,Math.round(paidAmt/total*100)):0;
  const monthsPaid=Array.isArray(l.paymentHistory)?l.paymentHistory.length:0;
  const totalMonths=l.totalMonths||(l.monthlyDeduction?Math.ceil(total/l.monthlyDeduction):0);
  const variable=_loanIsVariable(l);
  // Payments are made per pay period now (a week, 15 days or a month), so "N of M months" only reads right while N <= M
  const progressText=variable||monthsPaid>totalMonths
    ?`${monthsPaid} payment${monthsPaid===1?'':'s'}${variable?` · ${_hrmFmtPKR(paidAmt)} repaid of ${_hrmFmtPKR(total)}`:''}`
    :`${monthsPaid} of ${totalMonths} months`;
  // A removed loan (soft remove, Dec 2026) is only ever drawn under All: it
  // keeps its figures, wears a Removed badge and says who removed it and why.
  // Every stored string below goes through _hrmEsc.
  const removed=l.status==='removed';
  const removedBlock=removed?`<div style="margin-top:12px;padding:10px 12px;background:var(--accent-urgent-soft);border-radius:8px;font-size:13px">
      <span style="font-weight:700;color:var(--accent-urgent);text-transform:uppercase;letter-spacing:.05em;font-size:12px">Removed</span>
      <span style="color:var(--muted)"> by ${_hrmEsc(l.removedByName||l.removedBy||'—')}${l.removedAt?' · '+_hrmEsc(new Date(l.removedAt).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})):''} · was ${_hrmEsc(l.removedFromStatus||'—')}</span>
      <div style="margin-top:4px;color:var(--text)">Reason: ${_hrmEsc(l.removeReason||'—')}</div>
    </div>`:'';
  return`<div class="card" style="padding:16px;margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
      <div style="min-width:0">
        <div style="font-weight:700">${_hrmEsc(l.employeeName||'—')}</div>
        <div style="font-size:13px;color:var(--muted)">${_hrmEsc(emp?.designation||'—')}${pgClass?` · <span class="paygrade-badge ${_hrmEsc(pgClass)}">${_hrmEsc(emp.paygrade)}</span>`:''}</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">REMAINING</div>
        <div style="font-size:21px;font-weight:700;color:${removed?'var(--muted)':'var(--accent-urgent)'}">${_hrmFmtPKR(remaining)}</div>
      </div>
    </div>
    <div style="margin-top:14px;background:var(--surface-2);height:8px;border-radius:4px;overflow:hidden"><div style="background:var(--accent-success);height:100%;width:${pct}%"></div></div>
    <div style="display:flex;justify-content:space-between;margin-top:6px;font-size:12px;color:var(--muted);flex-wrap:wrap;gap:6px">
      ${variable?`<span class="loan-progress">${progressText}</span>`:`<span>Paid ${_hrmFmtPKR(paidAmt)}</span>
      <span class="loan-progress">${progressText}</span>
      <span>Total ${_hrmFmtPKR(total)}</span>`}
    </div>
    <div class="loan-installment" style="margin-top:10px;font-size:13px;color:var(--muted)">${variable?'Installment: variable':`Monthly deduction: ${_hrmFmtPKR(l.monthlyDeduction)} · Started ${_hrmEsc(l.startMonth||'—')} · Ends ${_hrmEsc(l.endMonth||'—')}`}</div>
    ${_hrmPlnExtra(l)}
    ${removedBlock}
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn-outline" style="font-size:12px;padding:6px 12px" onclick="window.loanShowHistory(${_hrmJsArg(l._id)})">View Payment History</button>
      ${_canManageLoans()&&l.status==='active'?`<button class="btn-outline" style="font-size:12px;padding:6px 12px" onclick="window.loanPause(${_hrmJsArg(l._id)})">Pause Loan</button>`:''}
      ${_canManageLoans()&&l.status==='paused'?`<button class="btn-outline" style="font-size:12px;padding:6px 12px" onclick="window.loanResume(${_hrmJsArg(l._id)})">Resume</button>`:''}
      ${_canApproveHRMOps()&&!removed?`<button class="btn-outline" style="font-size:12px;padding:6px 12px;color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.loanRemove(${_hrmJsArg(l._id)})">Remove Loan</button>`:''}
    </div>
  </div>`;
}

window.loanSetFilter=function(t){_loanFilter=t;const m=document.getElementById('main-content');if(m)m.innerHTML=renderLoansPage();};

window.loanNew=function(){
  if(!_canManageLoans())return showToast('Owners and Mustafa only.',true);
  // Phase C: the policy loan flow (limit, months, calculated installment, approval) replaces this form when it is loaded.
  if(typeof plnOpenNew==='function')return plnOpenNew();
  document.getElementById('hrm-modal-back')?.remove();
  const empOptions=allEmployees.filter(e=>e.status!=='inactive').sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(e=>`<option value="${_hrmEsc(e._id)}">${_hrmEsc(e.name)} (${_hrmEsc(e.paygrade)})</option>`).join('');
  const startMonth=_payTodayPkt().slice(0,7);
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:480px">
    <h3>New Loan</h3>
    <div class="sub">Long-term loan with monthly payroll deduction</div>
    <div class="field"><label>Employee *</label><select id="ln-emp">${empOptions}</select></div>
    <div class="field"><label>Total Loan Amount (PKR) *</label><input id="ln-total" type="number" min="0" oninput="window._loanCalcMonths()"></div>
    <div class="field"><label>Monthly Deduction (PKR) — optional</label><input id="ln-monthly" type="number" min="0" placeholder="Leave blank if it varies" oninput="window._loanCalcMonths()"></div>
    <div style="font-size:13px;color:var(--muted);margin:6px 0;padding:8px;background:var(--surface-2);border-radius:6px" id="ln-calc">Installment: variable — you type it on each payslip</div>
    <div class="field"><label>Start Month (only used with a monthly deduction)</label><input id="ln-start" type="month" value="${startMonth}"></div>
    <div class="field"><label>Reason / Notes</label><textarea id="ln-reason" rows="2" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.loanSubmit()">Create Loan</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window._loanCalcMonths=function(){
  const t=Number(document.getElementById('ln-total')?.value||0);
  const m=Number(document.getElementById('ln-monthly')?.value||0);
  const calc=document.getElementById('ln-calc');
  if(!m){calc.textContent='Installment: variable — you type it on each payslip';return;}
  if(!t){calc.textContent='Total months: —';return;}
  const months=Math.ceil(t/m);
  calc.textContent=`Total months: ${months} (${_hrmFmtPKR(m)}/mo for ${months} months = ${_hrmFmtPKR(months*m)})`;
};

window.loanSubmit=async function(){
  // DEPRECATED (Phase C): reachable only when js/loans-policy.js is not loaded (window.loanNew then opens the old form);
  // with it, no screen calls this and the Phase C rules refuse a loan without the calculated fields.
  if(!_canManageLoans())return showToast('Owners and Mustafa only.',true);
  const empId=document.getElementById('ln-emp')?.value;
  const total=Number(document.getElementById('ln-total')?.value||0);
  const monthly=Number(document.getElementById('ln-monthly')?.value||0);
  const startMonth=document.getElementById('ln-start')?.value;
  const reason=document.getElementById('ln-reason')?.value?.trim()||'';
  if(!empId||!total)return showToast('Employee and total amount are needed.',true);
  if(monthly<0||!isFinite(monthly))return showToast('The monthly deduction can\'t be negative.',true);
  // a blank or 0 monthly deduction = a VARIABLE loan: no fixed installment, no months, no start or end (the owner types
  // the amount on each payslip); that is exactly how the loans already in the system are stored
  const variable=!(monthly>0);
  if(!variable&&!startMonth)return showToast('A start month is needed when there is a monthly deduction.',true);
  const emp=allEmployees.find(e=>e._id===empId);if(!emp)return;
  const totalMonths=variable?0:Math.ceil(total/monthly);
  let endMonth='';
  if(!variable){
    const[sy,sm]=startMonth.split('-').map(Number);
    const endDate=new Date(sy,sm-1+totalMonths-1,1);
    endMonth=`${endDate.getFullYear()}-${String(endDate.getMonth()+1).padStart(2,'0')}`;
  }
  try{
    const ref=doc(collection(db,'loans'));
    const data={
      id:ref.id,employeeId:empId,employeeName:emp.name,
      totalAmount:total,monthlyDeduction:variable?0:monthly,startMonth:variable?'':startMonth,endMonth,totalMonths,
      reason,approvedBy:session.name,approvedAt:Date.now(),
      status:'active',paidVia:'',paidOn:'',
      remainingBalance:total,paymentHistory:[],notes:''
    };
    await setDoc(ref,data);
    allLoans.unshift({...data,_id:ref.id});
    // a variable loan leaves the employee's own installment alone (another loan of theirs may have set it)
    const empPatch=variable?{loanBalance:(emp.loanBalance||0)+total,updatedAt:Date.now()}:{loanBalance:(emp.loanBalance||0)+total,loanMonthlyDeduction:monthly,updatedAt:Date.now()};
    await updateDoc(doc(db,'employees',empId),empPatch);
    emp.loanBalance=(emp.loanBalance||0)+total;
    if(!variable)emp.loanMonthlyDeduction=monthly;
    await _hrmNotify({type:'loan_added',title:'New loan added',message:variable?`A loan of ${_hrmFmtPKR(total)} has been recorded. The installment is set on each payslip.`:`A loan of ${_hrmFmtPKR(total)} has been recorded. ${_hrmFmtPKR(monthly)}/month for ${totalMonths} months starting ${startMonth}.`,forUser:emp.username,relatedTo:ref.id,priority:'normal'});
    await logActivity('Loan created',variable?`${emp.name} · ${_hrmFmtPKR(total)} · variable installment`:`${emp.name} · ${_hrmFmtPKR(total)} over ${totalMonths} months`);
    showToast('Loan created ✓');
    window.hrmCloseModal();
    if(currentPage==='hrm-loans'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderLoansPage();}
  }catch(e){showToast('Submit failed: '+e.message,true);}
};

window.loanShowHistory=function(id){
  const l=allLoans.find(x=>x._id===id);if(!l)return;
  document.getElementById('hrm-modal-back')?.remove();
  const hist=Array.isArray(l.paymentHistory)?l.paymentHistory.slice().reverse():[];
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:520px">
    <h3>Payment History — ${_hrmEsc(l.employeeName)}</h3>
    <div class="sub">Total ${_hrmFmtPKR(l.totalAmount)} · Remaining ${_hrmFmtPKR(l.remainingBalance)} · ${_loanIsVariable(l)?'Installment: variable':_hrmFmtPKR(l.monthlyDeduction)+' /month'}</div>
    ${hist.length?`<table style="width:100%;font-size:14px;border-collapse:collapse;margin-top:8px">
      <thead><tr style="background:#1A1A2E;color:#fff"><th style="padding:8px;text-align:left">Period</th><th style="padding:8px;text-align:right">Deducted</th><th style="padding:8px;text-align:right">Remaining</th></tr></thead>
      <tbody>${hist.map(h=>`<tr style="border-bottom:1px solid var(--border)"><td style="padding:8px">${_hrmEsc(h.period||h.month)}</td><td style="padding:8px;text-align:right">${_hrmFmtPKR(h.amountDeducted)}</td><td style="padding:8px;text-align:right">${_hrmFmtPKR(h.remainingAfter)}</td></tr>`).join('')}</tbody>
    </table>`:'<div class="empty">No payments deducted yet.</div>'}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn-outline" onclick="window.hrmCloseModal()">Close</button></div>
  </div>`;
  document.body.appendChild(back);
};

/* Pause and Resume. Payroll takes the EMPLOYEE's loanMonthlyDeduction, one figure for all their loans, so it becomes the sum of the loans that are active after the
   change (one loan: 0 when paused, its own installment when resumed; an old employee with two loans keeps paying the other one). The loans are read from the server first,
   then re-read in ONE transaction with the change, so the loan and the figure cannot disagree. Returns the figure written, or null when nothing was changed. */
async function _loanSetStatus(l,status){
  const snap=await getDocs(query(collection(db,'loans'),where('employeeId','==',l.employeeId||'')));
  const ids=[...new Set(snap.docs.map(d=>d.id).concat(l._id))];
  const eRef=l.employeeId?doc(db,'employees',l.employeeId):null;
  const out=await runTransaction(hdb,async tx=>{
    const loans=[];
    for(const i of ids){const d=await tx.get(doc(db,'loans',i));if(d.exists())loans.push(Object.assign({},d.data(),{_id:i}));}
    const eSnap=eRef?await tx.get(eRef):null;
    const live=loans.find(x=>x._id===l._id);
    if(!live)return{now:'gone'};
    if(live.status!==(status==='paused'?'active':'paused'))return{now:live.status||'handled'};
    const monthly=loans.reduce((n,x)=>n+((x._id===l._id?status:x.status)==='active'?Number(x.monthlyDeduction)||0:0),0);
    tx.update(doc(db,'loans',l._id),{status});
    if(eSnap&&eSnap.exists())tx.update(eRef,{loanMonthlyDeduction:monthly,updatedAt:Date.now()});
    return{monthly};
  });
  if(out.now){
    showToast(out.now==='gone'?'This loan no longer exists. Nothing was changed. Reload the page.':`This loan is already ${out.now}. Nothing was changed. Reload the page.`,true);
    return null;
  }
  l.status=status;
  const emp=allEmployees.find(e=>e._id===l.employeeId);if(emp)emp.loanMonthlyDeduction=out.monthly;
  return out.monthly;
}
window.loanPause=async function(id){
  if(!_canManageLoans())return showToast('Owners and Mustafa only.',true);
  const l=allLoans.find(x=>x._id===id);if(!l)return;
  if(l.status==='removed')return showToast('This loan was removed.',true);
  if(!confirm(`Pause loan for ${l.employeeName}? No deductions will be taken for this loan until resumed.`))return;
  try{
    const monthly=await _loanSetStatus(l,'paused');if(monthly===null)return;
    await logActivity('Loan paused',`${l.employeeName} · ${_hrmFmtPKR(l.remainingBalance)} remaining`);
    showToast(monthly>0?`Loan paused. ${_hrmFmtPKR(monthly)}/month still goes to the other active loans.`:'Loan paused.');
    if(currentPage==='hrm-loans'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderLoansPage();}
  }catch(e){showToast('Pause failed: '+e.message,true);}
};

window.loanResume=async function(id){
  if(!_canManageLoans())return showToast('Owners and Mustafa only.',true);
  const l=allLoans.find(x=>x._id===id);if(!l)return;
  if(l.status==='removed')return showToast('This loan was removed.',true);
  try{
    const monthly=await _loanSetStatus(l,'active');if(monthly===null)return;
    await logActivity('Loan resumed',`${l.employeeName} · ${_hrmFmtPKR(l.monthlyDeduction)}/month`);
    showToast('Loan resumed.');
    if(currentPage==='hrm-loans'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderLoansPage();}
  }catch(e){showToast('Resume failed: '+e.message,true);}
};

// ── Remove Loan (owners only: afnan, ammar) ──
// Only an ACTIVE loan is deducting from payroll, and payroll reads the
// EMPLOYEE's loanMonthlyDeduction (never the loans documents). So removing an
// active loan puts that field back the way Pause does (0), or to the latest
// other active loan's monthly amount if the employee has one. Returns
// {monthlyBefore,monthlyAfter} to write, or null when there is nothing to
// change. loanBalance is NOT touched: it is a separately kept employee field
// (editable on the employee form; payroll reduces it), and nothing records
// how much of it came from this loan.
function _loanRemoveEffect(l,emp){
  if(!emp||l.status!=='active')return null;
  const before=Number(emp.loanMonthlyDeduction)||0;
  const others=allLoans.filter(x=>x._id!==l._id&&x.employeeId===l.employeeId&&x.status==='active').sort((a,b)=>(b.approvedAt||0)-(a.approvedAt||0));
  const after=others.length?(Number(others[0].monthlyDeduction)||0):0;
  return before===after?null:{monthlyBefore:before,monthlyAfter:after};
}

// Opens the dialog. Writes nothing.
window.loanRemove=function(id){
  if(!_canApproveHRMOps())return showToast('Owners only.',true);
  const l=allLoans.find(x=>x._id===id);if(!l)return;
  if(l.status==='removed')return showToast('This loan is already removed.');
  _loanRemoveId=id;
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:480px">
    <h3>Remove loan</h3>
    <div class="sub">${_hrmEsc(l.employeeName||'—')} · ${_hrmFmtPKR(l.remainingBalance)} remaining · ${_hrmEsc(l.status||'—')}</div>
    <ul style="margin:0 0 12px 18px;padding:0;font-size:13px;color:var(--muted);line-height:1.5">
      <li>It leaves every list and total on this page${l.status==='active'?' and stops its monthly deduction in payroll':''}.</li>
      <li>The record is kept, not deleted. It stays visible under All with your reason.</li>
    </ul>
    <div class="field"><label>Reason *</label><textarea id="ln-rm-reason" rows="2" maxlength="${_HRM_REASON_MAX}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button id="ln-rm-go" class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0;background:var(--accent-urgent)" onclick="window.loanRemoveConfirm()">Remove loan</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window.loanRemoveConfirm=async function(){
  if(!_canApproveHRMOps())return showToast('Owners only.',true);
  const id=_loanRemoveId;
  const key='loan-remove:'+id;
  if(!id||_hrmRmBusy.has(key))return;                 // a second press while one is in flight
  const l=allLoans.find(x=>x._id===id);
  if(!l)return showToast('Loan not found.',true);
  if(l.status==='removed')return showToast('This loan is already removed.');
  const reason=_hrmCleanReason(document.getElementById('ln-rm-reason')?.value);
  if(!reason)return showToast('A reason is required to remove a loan.',true);
  if(reason.length>_HRM_REASON_MAX)return showToast(`The reason must be ${_HRM_REASON_MAX} characters or fewer.`,true);
  _hrmRmBusy.add(key);
  try{
    const btn=document.getElementById('ln-rm-go');if(btn)btn.disabled=true;
    const now=Date.now();
    const emp=allEmployees.find(e=>e._id===l.employeeId);
    const effect=_loanRemoveEffect(l,emp);
    const patch={status:'removed',removedAt:now,removedBy:session.u,removedByName:session.name,removeReason:reason,removedFromStatus:l.status};
    if(effect)patch.removedEmployeeEffect=effect;
    try{
      // One batch: the loan and (only if payroll was deducting it) the employee
      // field payroll reads. Both land or neither does.
      const batch=writeBatch(hdb);
      batch.update(doc(db,'loans',id),patch);
      if(effect)batch.update(doc(db,'employees',emp._id),{loanMonthlyDeduction:effect.monthlyAfter,updatedAt:now});
      await batch.commit();
    }catch(e){
      showToast('Remove failed: '+e.message+' Nothing was changed.',true);
      const b2=document.getElementById('ln-rm-go');if(b2)b2.disabled=false;
      return;
    }
    // Committed: only now does local state move.
    Object.assign(l,patch);
    if(effect){emp.loanMonthlyDeduction=effect.monthlyAfter;emp.updatedAt=now;}
    await logActivity('Loan removed',`${l.employeeName} · ${_hrmFmtPKR(l.remainingBalance)} remaining · was ${patch.removedFromStatus} · ${reason}`);
    showToast('Loan removed. It is kept under All.');
    window.hrmCloseModal();
    _loanRemoveId=null;
    if(currentPage==='hrm-loans'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderLoansPage();}
  }finally{_hrmRmBusy.delete(key);}
};

// ───────────────────────────────────────────────────────────
// POLICY ENGINE PAGE
// ───────────────────────────────────────────────────────────

const POLICY_DEFS=[
  {key:'workingDaysPerMonth',label:'Working Days Per Month',desc:'Used for daily rate calculation: salary ÷ working days',type:'number',min:1,max:31,errorText:'Enter a whole number from 1 to 31',def:26},
  {key:'defaultShiftStart',label:'Default Shift Start',desc:'Used when an employee has no per-employee Shift Start',type:'time',def:'09:00'},
  {key:'defaultShiftEnd',label:'Default Shift End',desc:'Used when an employee has no per-employee Shift End',type:'time',def:'17:00'},
  {key:'lateGraceMinutes',label:'Late Grace Minutes',desc:'Punch-in after (Shift Start + grace) is marked late',type:'number',def:30},
  {key:'lateCountBeforeAbsent',label:'Lates Before Absent',desc:'How many lates collapse into one absent day. Read once Shift Templates are switched on; until then it is 3',type:'number',min:1,max:31,def:3},
  {key:'shiftTemplatesActive',label:'Shift Templates Active',desc:'When OFF, nothing changes: late is judged from the default shift and each person\'s own shift. When ON, department shift timings apply from the date below',type:'toggle',def:false},
  {key:'shiftTemplatesFrom',label:'Shift Templates From',desc:'The first day department shift timings apply. Leave blank to apply from the start once switched on',type:'date',blank:true,def:''},
  {key:'earlyLeaveCountBeforeAbsent',label:'Early Leaves Before Absent',desc:'How many early leaves make one absent day. Counted on its own, apart from lates and missing punch-outs. Used once Shift Templates are on',type:'number',min:1,max:31,def:3},
  {key:'missingOutCountBeforeAbsent',label:'Missing Punch-outs Before Absent',desc:'How many days with a punch in and no punch out make one absent day. Counted on its own. Used once Shift Templates are on',type:'number',min:1,max:31,def:3},
  {key:'earlyLeaveDeductFrom',label:'Early Leave Deductions Start On',desc:'Early leaves and missing punch-outs reduce pay only on or after this day. Leave blank to only report them (nothing is deducted)',type:'date',blank:true,def:''},
  // Shift timings Phase 3: overtime. Everything is OFF until overtimeActive is ON and overtimeFrom is set; it also needs Shift Templates Active.
  {key:'overtimeActive',label:'Overtime Active',desc:'When OFF, nobody earns overtime and every payslip is exactly as before. When ON (with Shift Templates on and a start date below), overtime on approved days is paid as its own line on the payslip',type:'toggle',def:false},
  {key:'overtimeFrom',label:'Overtime Starts On',desc:'Overtime is worked out and paid only for days on or after this date. Leave blank and no overtime is paid',type:'date',blank:true,def:''},
  {key:'otThresholdMinutes',label:'Overtime Threshold (minutes)',desc:'The last punch-out must be MORE than this long after the shift ends before any overtime counts (30 means 7:30 pm is nothing and 7:31 pm is overtime for a 7:00 pm shift)',type:'number',min:0,max:240,def:30},
  {key:'otCountFrom',label:'Count Overtime From',desc:'afterThreshold (the default) counts only the time after the threshold: 30 minutes after shift end is nothing and the 31st minute onward counts. shiftEnd counts the minutes from the shift end once the threshold is passed.',type:'select',options:['shiftEnd','afterThreshold'],optionLabels:{shiftEnd:'From the shift end',afterThreshold:'Only after the threshold'},def:'afterThreshold'},
  {key:'otRoundMinutes',label:'Round Overtime Down To (minutes)',desc:'Counted overtime is rounded DOWN to blocks of this many minutes (15 means 14 minutes counts as 0 and 31 as 30)',type:'number',min:1,max:60,def:15},
  {key:'otDailyCapMinutes',label:'Daily Overtime Cap (minutes)',desc:'No overtime is paid without approval, whatever the amount: Afnan, Ammar or Mustafa must approve it. A weekday never counts or pays more than this cap (enforced from 18 Dec 2026; 0 = no overtime counts)',type:'number',min:0,max:720,def:180},
  {key:'otOffDayCapMinutes',label:'Sunday and holiday overtime cap (minutes)',desc:'The same daily cap for a Sunday or a public holiday, counted from the first punch to the last punch (from 20 Dec 2026). Approval is still required; 0 = no overtime counts on those days',type:'number',min:0,max:720,def:360},
  {key:'otMultiplier',label:'Overtime Rate Multiplier',desc:'1 pays overtime at the person\'s own hourly rate. 1.5 or 2 pays more. Please confirm the overtime rate rules that apply to Groovy before switching overtime on, then set this',type:'number',decimal:true,step:0.05,min:0.5,max:5,def:1},
  {key:'otMinGrade',label:'No Overtime From Grade',desc:'People at this grade or higher do not earn overtime. People with no grade set cannot earn it either until a grade is set (they are listed below)',type:'select',options:['P1','P2','P3','P4','P5'],def:'P4'},
  {key:'lunchMinutes',label:'Lunch Minutes (overtime rate)',desc:'Taken off the shift length to get paid hours for the hourly rate when the person has no department shift. People in a department use that department\'s lunch minutes',type:'number',min:0,max:240,def:60},
  {key:'managerialExemptFromDeductions',label:'Higher Grades Exempt From Attendance Deductions',desc:'When ON, people at or above the grade above are not charged for lates, early leaves or missing punch-outs (absences still count). Not decided yet: OFF until it is. Used once Shift Templates are on',type:'toggle',def:false},
  // Leave management (Dec 2026, js/hrm-leave.js). Everything is OFF until leaveActive is ON. The yearly days are NOT legal numbers: 0 = not set, and the owners
  // must confirm each with the accountant before leave is switched on. A paid type whose days are 0 cannot be requested or approved.
  {key:'leaveActive',label:'Leave Active',desc:'When OFF, nothing changes: no leave can be entered and attendance and payroll are exactly as before. When ON (from the date below), approved leave is not an absence and costs no deduction; an absence with no request is taken from leave first (see Auto-Deduct below). There is no unpaid leave',type:'toggle',def:false},
  {key:'leaveFrom',label:'Leave Starts On',desc:'Leave counts only for days on or after this date. Leave blank to count from the start once switched on',type:'date',blank:true,def:''},
  {key:'leaveYearStart',label:'Leave Year Starts On',desc:'The day each leave year begins, as month and day (MM-DD). 01-01 = the calendar year. A leave year runs from this day to the day before the next one, and every yearly allowance below restarts on it. Changing it moves which days count against which year; no leave request is changed',type:'monthday',def:'01-01'},
  {key:'leaveDaysAnnual',label:'Annual Leave Days Per Year',desc:'TO BE CONFIRMED WITH THE ACCOUNTANT. Paid days per leave year. 0 = not set (annual leave then cannot be requested)',type:'number',min:0,max:366,def:0},
  {key:'leaveDaysCasual',label:'Casual Leave Days Per Year',desc:'TO BE CONFIRMED WITH THE ACCOUNTANT. Paid days per leave year. 0 = not set (casual leave then cannot be requested)',type:'number',min:0,max:366,def:0},
  {key:'leaveDaysSick',label:'Sick Leave Days Per Year',desc:'TO BE CONFIRMED WITH THE ACCOUNTANT. Paid days per leave year. 0 = not set (sick leave then cannot be requested)',type:'number',min:0,max:366,def:0},
  {key:'leaveAnnualAfterMonths',label:'Annual Leave Starts After (months)',desc:'Months of continuous service, counted from the join date, before Annual leave can be used. 0 = from day one. Casual and Sick leave are always from day one. A person with no join date on file counts as eligible',type:'number',min:0,max:36,errorText:'Enter a whole number from 0 to 36',def:12},
  {key:'leaveHalfDayValue',label:'A Half-Day Counts As (days)',desc:'What a half-day takes from the yearly days of its type: 0.5 (half a day) or 1 (a full day)',type:'select',options:['0.5','1'],def:'0.5'},
  {key:'leaveHalfDayMonthlyCap',label:'Half-Days A Month (per person)',desc:'The most half-day requests one person can have in one calendar month. A second one in the same month is refused. 0 = no half-days',type:'number',min:0,max:31,errorText:'Enter a whole number from 0 to 31',def:1},
  {key:'leaveAutoDeduct',label:'Auto-Deduct Absences From Leave',desc:'When ON (and leave is in force), a working day with no punch and no request takes 1 day from Annual, then Casual, instead of being docked from pay. When both are used up the day stays an absence. Sick leave is never taken automatically. Late and short days are never taken',type:'toggle',def:true},
  {key:'leaveApprovers',label:'Who Approves Leave',desc:'A comma-separated list: owners, and login names (for example owners,mustafa). They see the approvals. The Firestore rules let only afnan, ammar and mustafa save a decision or reverse an auto-deducted absence',type:'text',def:'owners,mustafa'},
  // Employee exit (Dec 2026, js/hrm-exit.js). Everything is OFF until exitActive is ON. The notice period is NOT a legal number: 0 = not set.
  {key:'exitActive',label:'Employee Exit Active',desc:'When OFF, nothing changes: no exit can be started and payroll, payslips and attendance are exactly as before. When ON, the Exits page under HRM tracks resignation, termination and end of contract with a clearance checklist, an audit trail, a final settlement (printed statement), a Close exit action that makes the person inactive, and a payroll guard that refuses payslips after the last working day',type:'toggle',def:false},
  {key:'exitNoticeDays',label:'Notice Days On Exit',desc:'TO BE CONFIRMED WITH THE ACCOUNTANT. Whole days between the day notice is given and the last working day. 0 = not set (no notice rule is applied). A shorter notice needs a written note on the exit',type:'number',min:0,max:365,def:0},
  {key:'absentDeductionFormula',label:'Absent Deduction Method',desc:'Formula for calculating absent-day deduction',type:'select',options:['salary_div_workingdays','fixed_amount'],def:'salary_div_workingdays'},
  {key:'autoIncrementActive',label:'Auto-Increment Active',desc:'When ON, system auto-applies paygrade increments on anniversaries',type:'toggle',def:false},
  {key:'lateCutoffActive',label:'Late Cutoff Active',desc:'When OFF, no one is ever marked late',type:'toggle',def:true},
  // Phase B: individual payroll. Dates are real YYYY-MM-DD days; pay days are whole numbers inside min..max.
  {key:'payrollStartDate',label:'Payroll Start Date',desc:'Nobody is asked for pay before this date (a person who joins later starts from their own join date)',type:'date',def:'2026-11-01'},
  {key:'attendanceCountsFrom',label:'Attendance Counts From',desc:'Absences are deducted only from this date. Leave blank to never deduct for absence (unpaid days are typed on the payslip)',type:'date',blank:true,def:''},
  {key:'payDayMonthly',label:'Pay Day — Monthly',desc:'Day of the NEXT month on which a monthly salary is paid (1–28)',type:'number',min:1,max:28,def:5},
  {key:'payDayFortnightlyFirst',label:'Pay Day — 15 days, first half',desc:'Day of the SAME month on which the 1st–15th is paid (15–28)',type:'number',min:15,max:28,def:15},
  {key:'payDayFortnightlySecond',label:'Pay Day — 15 days, second half',desc:'Day of the NEXT month on which the 16th–end is paid (1–28)',type:'number',min:1,max:28,def:5},
  {key:'payDayWeeklyWeekday',label:'Pay Day — Weekly',desc:'Weekday on which a week is paid, after its Sunday (0 = Sunday … 6 = Saturday; 2 = Tuesday)',type:'number',min:0,max:6,def:2},
  // Payslip deduction cap (Dec 2026, see the deduction cap in js/payroll-policy.js): advance + loan + purchases together never take more than this percent of one payslip's gross pay. OFF = payslips are not capped.
  {key:'deductionCapOn',label:'Deduction Cap Active',desc:'When ON, advance, loan and purchase deductions together never take more than the percent below of one payslip\'s gross pay, and what is cut is carried to the next payslip. When OFF, payslips are not capped. An owner can lift the cap on a single payslip',type:'toggle',def:true},
  {key:'deductionCapPct',label:'Deduction Cap (% of pay)',desc:'The most that advance, loan and purchases may take together, as a percent of one payslip\'s gross pay (pay after absence and late deductions, plus overtime). Whole number from 1 to 100. Used only while the cap is ON',type:'number',min:1,max:100,errorText:'Enter a whole number from 1 to 100',disabledWhen:'deductionCapOn',def:50}
];

function _policyValue(key){
  const p=hrmPolicies||{};
  if(p[key]!==undefined)return p[key];
  const def=POLICY_DEFS.find(d=>d.key===key);
  return def?def.def:'';
}

// Phase C: the policy entries the Policy Engine sections (js/policy-engine-c.js, "Pay & attendance") draw themselves, with the
// same input ids (pol-<key>) and the same Save (window.policySave). While those sections are on the page the older cards for
// these keys are not drawn, or every id would exist twice.
const _HRM_PPE_POLICY_KEYS=['payrollStartDate','attendanceCountsFrom','payDayMonthly','payDayFortnightlyFirst','payDayFortnightlySecond','payDayWeeklyWeekday'];

function renderPolicyEnginePage(){
  if(!_canViewHRMOps())return'<div class="empty">Restricted.</div>';
  const canEdit=_canEditPolicy();
  // Phase C: the new sections replace the paygrade table and the Phase B pay-day/attendance cards. A missing file or a throw
  // leaves exactly the older page.
  let _polSectionsHtml=null;
  if(typeof ppeSectionsHTML==='function'){
    try{const h=ppeSectionsHTML();if(typeof h==='string'&&h.trim())_polSectionsHtml=h;}catch(e){try{console.error('ppeSectionsHTML failed',e);}catch(_e){}}
  }
  // Shift timings by department (js/hrm-shifts.js). A missing file or a throw leaves the page as it was.
  let _polShiftHtml='';
  if(typeof hshiftSectionHTML==='function'){
    try{_polShiftHtml=hshiftSectionHTML()||'';}catch(e){try{console.error('hshiftSectionHTML failed',e);}catch(_e){}}
  }
  // Shift timings Phase 3: the overtime cards under the shift section (the no-grade list, the approval list). A missing file or a throw leaves the page as it was.
  let _polOtHtml='';
  if(typeof hovtSectionHTML==='function'){
    try{_polOtHtml=hovtSectionHTML()||'';}catch(e){try{console.error('hovtSectionHTML failed',e);}catch(_e){}}
  }
  const policyCards=POLICY_DEFS.filter(d=>_polSectionsHtml===null||_HRM_PPE_POLICY_KEYS.indexOf(d.key)<0).map(d=>{
    const v=_policyValue(d.key);
    let input='';
    if(d.type==='number')input=`<input type="number" id="pol-${d.key}" value="${v}"${d.min!=null?` min="${d.min}"`:''}${d.max!=null?` max="${d.max}"`:''}${d.step!=null?` step="${d.step}"`:''} ${canEdit&&!(d.disabledWhen&&!_policyValue(d.disabledWhen))?'':'disabled'} class="pol-ctl" style="width:80px;text-align:center">`;
    else if(d.type==='time')input=`<input type="time" id="pol-${d.key}" value="${v}" ${canEdit?'':'disabled'} class="pol-ctl">`;
    else if(d.type==='monthday')input=`<input type="text" id="pol-${d.key}" value="${_hrmEsc(String(v==null?'':v))}" maxlength="5" placeholder="MM-DD" ${canEdit?'':'disabled'} class="pol-ctl" style="width:80px;text-align:center">`;
    else if(d.type==='text')input=`<input type="text" id="pol-${d.key}" value="${_hrmEsc(String(v==null?'':v))}" maxlength="400" ${canEdit?'':'disabled'} class="pol-ctl" style="width:220px">`;
    else if(d.type==='date')input=`<input type="date" id="pol-${d.key}" value="${_hrmEsc(String(v==null?'':v))}" ${canEdit?'':'disabled'} class="pol-ctl">`;
    else if(d.type==='select')input=`<select id="pol-${d.key}" ${canEdit?'':'disabled'} class="pol-ctl">${d.options.map(o=>`<option value="${o}" ${o===v?'selected':''}>${d.optionLabels&&d.optionLabels[o]?d.optionLabels[o]:o}</option>`).join('')}</select>`;
    else if(d.type==='toggle')input=`<select id="pol-${d.key}" ${canEdit?'':'disabled'}${POLICY_DEFS.some(x=>x.disabledWhen===d.key)?` onchange="POLICY_DEFS.forEach(function(x){if(x.disabledWhen==='${d.key}'){var e=document.getElementById('pol-'+x.key);if(e)e.disabled=this.value!=='true';}},this)"`:''} class="pol-ctl" style="background:${v?'var(--accent-success-soft)':'var(--surface-2)'};color:${v?'var(--accent-success)':'var(--muted)'}"><option value="true" ${v?'selected':''}>ON</option><option value="false" ${!v?'selected':''}>OFF</option></select>`;
    const saveBtn=canEdit?`<button class="btn-outline pol-save" onclick="window.policySave('${d.key}')">Save</button>`:'';
    return`<div class="card" style="padding:14px;margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap">
        <div style="min-width:0;flex:1">
          <div style="font-weight:600;font-size:15px">${d.label}</div>
          <div style="font-size:13px;color:var(--muted);margin-top:2px">${d.desc}</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center">${input}${saveBtn}</div>
      </div>
    </div>`;
  }).join('');
  // Paygrade table
  const grades=['P1','P2','P3','P4','P5'];
  const pg=(hrmPolicies&&hrmPolicies.paygrades)||{};
  const paygradeRows=grades.map(g=>{
    const row=pg[g]||{};
    const dis=canEdit?'':'disabled';
    return`<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:8px"><span class="paygrade-badge ${g.toLowerCase()}">${g}</span></td>
      <td style="padding:8px;text-align:right"><input type="number" id="pg-${g}-min" value="${row.salaryMin||0}" ${dis} style="width:100px;text-align:right;padding:4px"></td>
      <td style="padding:8px;text-align:right"><input type="number" id="pg-${g}-max" value="${row.salaryMax||0}" ${dis} style="width:100px;text-align:right;padding:4px"></td>
      <td style="padding:8px;text-align:center"><input type="number" id="pg-${g}-pct" value="${row.incrementPercent||0}" ${dis} style="width:60px;text-align:center;padding:4px">%</td>
      <td style="padding:8px;text-align:center"><select id="pg-${g}-active" ${dis} style="padding:4px"><option value="true" ${row.active?'selected':''}>ON</option><option value="false" ${!row.active?'selected':''}>OFF</option></select></td>
    </tr>`;
  }).join('');
  const paygradeTable=`<div class="card" style="padding:16px;margin-bottom:16px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><div style="font-weight:700">Paygrade Configuration · پے گریڈ</div>${canEdit?`<button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.policySavePaygrades()">Save Paygrades</button>`:''}</div>
    <table style="width:100%;font-size:14px;margin-top:6px;border-collapse:collapse">
      <thead><tr style="background:var(--surface-2)"><th style="padding:8px;text-align:left">Grade</th><th style="padding:8px;text-align:right">Salary Min</th><th style="padding:8px;text-align:right">Salary Max</th><th style="padding:8px;text-align:center">Annual %</th><th style="padding:8px;text-align:center">Active</th></tr></thead>
      <tbody>${paygradeRows}</tbody>
    </table>
    ${!hrmPolicies?.autoIncrementActive?`<div style="margin-top:12px;padding:10px;background:var(--accent-warning-soft);border-radius:6px;font-size:13px;color:var(--accent-warning)">⚠ Auto-increments are currently INACTIVE. Toggle "Auto-Increment Active" above to enable system-wide.</div>`:''}
  </div>`;
  // Mustafa banner
  const banner=!canEdit?`<div class="card" style="padding:12px 14px;margin-bottom:14px;border-left:3px solid var(--accent-warning);background:var(--accent-warning-soft);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <div><strong>🔒 Read-only</strong><div style="font-size:13px;color:var(--muted);margin-top:2px">Only Afnan and Ammar can change policies. You can request a change.</div></div>
    <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.policyRequestChange()">Request a change</button>
  </div>`:'';
  // Change log
  const log=allPolicyChanges.slice(0,50).map(c=>`<tr style="border-bottom:1px solid var(--border)">
    <td style="padding:8px;color:var(--muted);font-size:12px">${_hrmTimeAgo(c.changedAt)}</td>
    <td style="padding:8px">${_hrmEsc(c.policyKey||'—')}</td>
    <td style="padding:8px;font-size:13px"><span style="color:var(--muted)">${_hrmEsc(JSON.stringify(c.oldValue))}</span> → <strong>${_hrmEsc(JSON.stringify(c.newValue))}</strong></td>
    <td style="padding:8px">${_hrmEsc(c.changedBy||'—')}</td>
    <td style="padding:8px;text-align:center">${c.affectedEmployees||0}</td>
  </tr>`).join('');
  const logCard=`<div class="card" style="padding:0;overflow:hidden;margin-top:16px">
    <div style="padding:14px 16px;border-bottom:1px solid var(--border);font-weight:700">Recent Policy Changes</div>
    <table style="width:100%;font-size:14px;border-collapse:collapse">
      <thead><tr style="background:var(--surface-2)"><th style="padding:8px;text-align:left">When</th><th style="padding:8px;text-align:left">Policy</th><th style="padding:8px;text-align:left">Old → New</th><th style="padding:8px;text-align:left">Changed By</th><th style="padding:8px;text-align:center">Affected</th></tr></thead>
      <tbody>${log||'<tr><td colspan="5" style="padding:14px;text-align:center;color:var(--muted)">No changes recorded yet.</td></tr>'}</tbody>
    </table>
  </div>`;
  // Phase C: the sections' own wiring (first-run banner, async reads) runs once the caller has put this HTML on the page. The
  // callers set innerHTML synchronously (js/shared.js and the Save handlers below), so a microtask lands after them.
  if(_polSectionsHtml!==null&&typeof ppeAfterRender==='function'){
    Promise.resolve().then(()=>{try{if(currentPage==='hrm-policy'&&typeof ppeAfterRender==='function')ppeAfterRender();}catch(e){try{console.error('ppeAfterRender failed',e);}catch(_e){}}});
  }
  return`<div class="page-head">
    <div class="page-title"><span class="page-title-icon">${_icon('gear',22)}</span> Policy Engine · پالیسی</div>
    <div class="page-sub">Configurable HR rules. Changes are logged and notify affected employees.</div>
  </div>
  ${banner}
  ${policyCards}
  ${_polShiftHtml}
  ${_polOtHtml}
  ${_polSectionsHtml!==null?_polSectionsHtml:paygradeTable}
  ${logCard}`;
}

async function _persistPolicyChange(key,oldValue,newValue,reason,opts){
  const affected=allEmployees.filter(e=>e.status!=='inactive').length;
  await updateDoc(doc(db,'hrm_policies','main'),{[key]:newValue,lastUpdatedBy:session.name,lastUpdatedAt:Date.now()});
  if(!hrmPolicies)hrmPolicies={};
  hrmPolicies[key]=newValue;
  // Worker copy of the leave rules (hrm_policy_public/leave): a worker cannot read hrm_policies. Best effort, BEFORE the log rows: the save above has stood, so a failure is only a notice.
  if(typeof HLEAVE_MIRROR_TRIGGERS!=='undefined'&&HLEAVE_MIRROR_TRIGGERS.indexOf(key)>=0&&typeof hleaveMirror==='function'){
    try{await setDoc(doc(db,'hrm_policy_public','leave'),hleaveMirror(hrmPolicies,Date.now()));}
    catch(e){showToast('Saved, but the copy workers read for their leave days could not be updated ('+(e&&e.message?e.message:'refused')+'). Workers will not see their days left until a leave rule is saved again.',true);}
  }
  // Worker copy of the shift rules (hrm_public/shifts), for a worker's own Attendance. Best effort, same as the leave copy.
  if(typeof HSHIFT_MIRROR_KEYS!=='undefined'&&HSHIFT_MIRROR_KEYS.indexOf(key)>=0&&typeof hshiftMirror==='function'){
    try{await setDoc(doc(db,'hrm_public','shifts'),hshiftMirror(hrmPolicies,Date.now(),session.name));}
    catch(e){showToast('Saved, but the copy workers read for their own attendance could not be updated ('+(e&&e.message?e.message:'refused')+').',true);}
  }
  // Worker copy of the holiday list (hrm_public/holidays). Best effort, same as the copies above.
  if(key==='holidays'){
    try{await setDoc(doc(db,'hrm_public','holidays'),{holidays:newValue,updatedAt:Date.now(),updatedBy:session.name});}
    catch(e){showToast('Saved, but the holiday list workers read could not be updated ('+(e&&e.message?e.message:'refused')+').',true);}
  }
  // Log
  const logRef=doc(collection(db,'policy_change_log'));
  const logData={id:logRef.id,policyKey:key,oldValue,newValue,changedBy:session.name,changedAt:Date.now(),reason:reason||'',affectedEmployees:affected,notificationsSent:[]};
  await setDoc(logRef,logData);
  allPolicyChanges.unshift({...logData,_id:logRef.id});
  // Notify all affected
  // opts.summary: a short sentence for the notification and the activity row, for a value too big to print (shift timings)
  const summary=opts&&opts.summary?String(opts.summary):'';
  if(!(opts&&opts.quiet))await _hrmNotify({type:'policy_change',title:'Policy updated',message:(summary?`${summary}. ${reason||''}`:`${key} changed from ${JSON.stringify(oldValue)} to ${JSON.stringify(newValue)}. ${reason||''}`).trim(),forRole:'all',relatedTo:logRef.id,priority:'normal'});
  await logActivity('Policy changed',summary?`${key}: ${summary}`:`${key}: ${JSON.stringify(oldValue)} → ${JSON.stringify(newValue)}`);
}

// Phase B: what a typed policy value must be, checked BEFORE anything is written. Returns {ok:true,value} or
// {ok:false,error}. Only the Phase B entries carry min/max/blank; every older policy is read exactly as it always was.
function _policyParse(def,raw){
  if(def.type==='date'){
    const t=String(raw==null?'':raw).trim();
    if(t==='')return def.blank?{ok:true,value:''}:{ok:false,error:`${def.label} needs a date.`};
    if(isNaN(_payDayNum(t)))return{ok:false,error:`${def.label}: "${t}" is not a real date (use YYYY-MM-DD).`};
    return{ok:true,value:t};
  }
  if(def.type==='number'){
    const n=Number(raw);
    if(def.decimal){
      // a decimal setting (the overtime multiplier): a number in range with at most two decimals
      const t=String(raw==null?'':raw).trim();
      if(t===''||!isFinite(n)||n<(def.min!=null?def.min:-Infinity)||n>(def.max!=null?def.max:Infinity)||Math.round(n*100)/100!==n)
        return{ok:false,error:`${def.label} must be a number from ${def.min} to ${def.max} with at most two decimals.`};
      return{ok:true,value:n};
    }
    if(def.min!=null||def.max!=null){
      const lo=def.min!=null?def.min:-Infinity,hi=def.max!=null?def.max:Infinity;
      if(String(raw==null?'':raw).trim()===''||!Number.isInteger(n)||n<lo||n>hi)return{ok:false,error:def.errorText||`${def.label} must be a whole number from ${def.min} to ${def.max}.`};
    }
    return{ok:true,value:n};
  }
  if(def.type==='monthday'){
    const t=String(raw==null?'':raw).trim();
    const m=/^(\d{2})-(\d{2})$/.exec(t);
    if(!m||+m[1]<1||+m[1]>12||+m[2]<1||+m[2]>new Date(Date.UTC(2024,+m[1],0)).getUTCDate())return{ok:false,error:`${def.label}: "${t}" is not a real month and day (use MM-DD, for example 04-01).`};
    return{ok:true,value:t};
  }
  if(def.type==='toggle')return{ok:true,value:raw==='true'};
  return{ok:true,value:raw};
}

window.policySave=async function(key){
  if(!_canEditPolicy())return showToast('Owners only.',true);
  const def=POLICY_DEFS.find(d=>d.key===key);if(!def)return;
  const el=document.getElementById('pol-'+key);if(!el)return;
  const parsed=_policyParse(def,el.value);
  if(!parsed.ok)return showToast(parsed.error,true);
  const newVal=parsed.value;
  const oldVal=_policyValue(key);
  if(JSON.stringify(oldVal)===JSON.stringify(newVal))return showToast('No change.');
  const reason=prompt(`Change ${def.label}?\n${JSON.stringify(oldVal)} → ${JSON.stringify(newVal)}\n\nThis will notify all employees. Reason:`,'');
  if(!reason||!reason.trim())return showToast('Reason needed. Nothing was saved.',true);
  try{
    await _persistPolicyChange(key,oldVal,newVal,reason.trim());
    showToast('Policy saved ✓');
    if(currentPage==='hrm-policy'){
      const m=document.getElementById('main-content');
      if(m){
        // The re-render rebuilds every pol-<key> input from the stored values, which would throw away what the owner has typed in the
        // OTHER fields but not saved yet. Remember each one (except the key just saved) and put back any that differs from what is stored.
        const typed=[];
        POLICY_DEFS.forEach(d=>{if(d.key===key)return;const e=document.getElementById('pol-'+d.key);if(e&&e.value!=null)typed.push([d.key,e.value]);});
        m.innerHTML=renderPolicyEnginePage();
        typed.forEach(t=>{const e=document.getElementById('pol-'+t[0]);if(e&&e.value!==t[1])e.value=t[1];});
      }
    }
  }catch(e){showToast('Save failed: '+e.message,true);}
};

window.policySavePaygrades=async function(){
  if(!_canEditPolicy())return showToast('Owners only.',true);
  const grades=['P1','P2','P3','P4','P5'];
  const old=hrmPolicies?.paygrades||{};
  const updated={};
  grades.forEach(g=>{
    updated[g]={
      label:g,
      salaryMin:Number(document.getElementById('pg-'+g+'-min')?.value||0),
      salaryMax:Number(document.getElementById('pg-'+g+'-max')?.value||0),
      incrementPercent:Number(document.getElementById('pg-'+g+'-pct')?.value||0),
      active:document.getElementById('pg-'+g+'-active')?.value==='true'
    };
  });
  if(JSON.stringify(old)===JSON.stringify(updated))return showToast('No change.');
  const reason=prompt('Reason for paygrade change:','');
  if(!reason||!reason.trim())return;
  try{
    await _persistPolicyChange('paygrades',old,updated,reason.trim());
    showToast('Paygrades saved ✓');
    if(currentPage==='hrm-policy'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderPolicyEnginePage();}
  }catch(e){showToast('Save failed: '+e.message,true);}
};

window.policyRequestChange=function(){
  if(!_canViewHRMOps()||_canEditPolicy())return;
  document.getElementById('hrm-modal-back')?.remove();
  const opts=POLICY_DEFS.map(d=>`<option value="${d.key}">${d.label}</option>`).join('');
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';back.onclick=ev=>{if(ev.target===back)window.hrmCloseModal();};
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:480px">
    <h3>Request a Policy Change</h3>
    <div class="sub">Sent to owners for review</div>
    <div class="field"><label>Policy *</label><select id="pcr-key">${opts}</select></div>
    <div class="field"><label>Suggested New Value *</label><input id="pcr-val"></div>
    <div class="field"><label>Reason *</label><textarea id="pcr-reason" rows="3" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px"></textarea></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button class="btn-outline" onclick="window.hrmCloseModal()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.policySubmitRequest()">Submit Request</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window.policySubmitRequest=async function(){
  const key=document.getElementById('pcr-key')?.value;
  const val=document.getElementById('pcr-val')?.value?.trim()||'';
  const reason=document.getElementById('pcr-reason')?.value?.trim()||'';
  if(!key||!val||!reason)return showToast('All fields required.',true);
  try{
    await _hrmNotify({
      type:'policy_change_request',
      title:`Policy change request from ${session.name}`,
      message:`Suggested ${key} → "${val}". Reason: ${reason}`,
      forRole:'owner',priority:'high',actionRequired:true,actionUrl:'hrm-policy'
    });
    await logActivity('Policy change requested',`${key} → ${val} · ${reason}`);
    showToast('Request sent to owners');
    window.hrmCloseModal();
  }catch(e){showToast('Submit failed: '+e.message,true);}
};

// ───────────────────────────────────────────────────────────
// Bug Tracker — internal report-a-bug pipeline
// ───────────────────────────────────────────────────────────


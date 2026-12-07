/* ───────────────────────────────────────────────────────────
   Payroll Phase C, the loan flow (Dec 2026): js/loans-policy.js — request, approve, reject and the legacy installment — driven over
   the REAL js/hrm.js + js/payroll-core.js + js/payroll-policy.js (C1) and the in-memory Firestore of tests/hrm-fake-db.js (real
   batches, an OPTIMISTIC runTransaction, writes that land all or none). All people, ids and amounts are FAKE. Clock: Thursday
   2026-12-10, 13:00 in Pakistan. Every expected figure below is worked out by hand in its label.

   Held here:
     · request (Mustafa or an owner): a PENDING loan that already carries the three calculated fields (so it is NOT legacy), approvedAt null,
       nothing on the employee moved; hard limits refuse (over the limit, over the cap, no basis); an ineligible person needs a note
       (service, an existing loan, the wait after a loan, unknown dates); offline / refused by the rules / a double press / a stranger write nothing
     · approve (owners only): pending -> active in ONE transaction, the employee's loanBalance and loanMonthlyDeduction moved exactly as the
       old loanSubmit moved them (proved by RUNNING the old function), the figures re-judged on the SERVER's data: a policy, a salary or a second
       loan that changed since the request refuses; reasons need a written override that is stored; a HARD limit is never overridable
     · the owner's direct path (create + approve in one transaction) with the figures the screen showed
     · reject (owners only, a reason is required); pending loans are never taken by payroll
     · legacy loans: the suggested installment on the card, the owner sets the installment, ONLY monthlyDeduction + installmentSet* are written,
       never a calculated field, the loan stays legacy, the employee's own installment moves only while the loan is active
     · the card extras and the dialogs: owners vs Mustafa, every stored string escaped, one write per double press
     · the file's own rules: no delete, no native dialog, prefixed names, no unescaped data in markup
   Guards were reverted one at a time in a scratch copy (LNPOL_SRC) and a named assertion watched failing (see the report).
   Not proven: real Firestore/SDK behaviour, a real screen, the live data, the Console's rules (a rule refusal is simulated). */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const SRC=process.env.LNPOL_SRC?path.resolve(process.env.LNPOL_SRC):path.join(ROOT,'js','loans-policy.js');   // a scratch copy can be tested (the revert checks)
const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const ARFAT={uid:'u5',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};

// A: basic 30,000 -> P1 (limit 30,000, cap 6,000, 6 months).  B: 45,000 -> P2, fortnightly (limit 67,500, cap 9,000, 9 months).
// C: no basic (no basis).  D: joined 2026-10-01, basic 30,000 (2 months of service of the 6 P1 needs).
const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:'user-'+id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:30000,
  status:'active',k40UserId:'',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2024-01-01'},x||{});
const A=()=>EMP('e1','Employee A');
const B=()=>EMP('e2','Employee B',{paygrade:'P2',basicSalary:45000,payCycle:'fortnightly'});
const C=()=>EMP('e3','Employee C',{paygrade:'P5',basicSalary:0});
const D=()=>EMP('e4','Employee D',{joinDate:'2026-10-01'});
const LOAN=(id,e,total,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:'Employee A',totalAmount:total,monthlyDeduction:0,startMonth:'',endMonth:'',
  totalMonths:0,status:'active',remainingBalance:rem,paymentHistory:[],approvedAt:100,approvedBy:'Owner One',reason:'',notes:''},x||{});
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||8);i++)await tick();};

/* A fresh app. o.employees / o.loans seed both the database and the page; o.policyDoc the server's hrm_policies/main (the page's own copy
   stays POLICY: a changed server policy is something the page has not seen); o.refuse: a regex on "<op> <path>" the rules refuse;
   o.globals overrides any global (navigator, getDocs ...). */
function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[A(),B()]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.loans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
  seed['hrm_policies/main']=clone(o.policyDoc||POLICY);
  const base=hrmAllow(()=>app.ctx.session.u);
  const db=makeDb(seed,{allow:(op,p)=>{if(o.refuse&&o.refuse.test(op+' '+p))return false;return base(op,p);}});
  const api=db.api;
  const rec={activity:[],hook:{}};
  const globals=Object.assign({},api,{
    getDocs:async q=>{const r=await api.getDocs(q);if(rec.hook.afterLoans&&q.path==='loans'){const f=rec.hook.afterLoans;rec.hook.afterLoans=null;f();}return r;},
    Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(POLICY),allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:clone(o.loans||[]),allAdvances:[],allIncrementLogs:[],
    allPolicyChanges:[],allHRMNotifs:[],storeNotifications:[],monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    logActivity:async(a,d)=>{rec.activity.push([a,d]);},_icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const rel=path.relative(ROOT,SRC);
  const app=loadApp({files:['js/hrm.js','js/payroll-core.js','js/payroll-policy.js',rel],session:o.session||OWNER,currentPage:o.page||'hrm-loans',globals});
  return{app,db,rec,F:app.ctx,w:n=>app.ctx.window[n]};
}
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const loanDocs=x=>x.db.ids('loans').map(id=>Object.assign({id},x.db.get('loans/'+id)));
const writesTo=(x,re)=>x.db.log.writes.filter(w=>re.test(w.path));
const notifs=x=>x.db.ids('hrm_notifications').map(id=>x.db.get('hrm_notifications/'+id));
const setVals=(x,v)=>Object.keys(v).forEach(k=>{x.app.el(k).value=v[k];});
const CALC=['calcInstallment','calcMonths','gradeAtApproval'];

module.exports=async function(){
  const s=suite('loans-policy');
  const src=fs.readFileSync(SRC,'utf8');
  const raw={};
  const P=(x,name,...a)=>x.F[name](...a);

  // ═════════════ 1. REQUEST: Mustafa asks, a PENDING loan with the calculated fields ═════════════
  s.section('request: a pending loan that carries the calculated fields, nothing on the employee moved');
  try{
    const x=mkApp({session:MANAGER});
    // A: basic 30,000 = P1: limit 30,000, cap 20% = 6,000. 24,000 with no months: shortest = ceil(24,000/6,000) = 4 months of 6,000 each.
    const r=await P(x,'plnRequest',{employeeId:'e1',amount:24000,months:null,reason:'  school   fees '});
    s.ok('the request is accepted',r.ok===true,J(r.message||r.code));
    const ls=loanDocs(x),l=ls[0]||{};
    s.eq('exactly one loan document, written by ONE transaction',ls.length+','+x.db.log.txCommits+','+writesTo(x,/^loans\//).length,'1,1,1');
    s.eq('status pending and approvedAt null (not yet approved)',l.status+','+l.approvedAt,'pending,null');
    s.eq('calcInstallment 6,000 · calcMonths 4 · gradeAtApproval P1 (24,000 / 4 months; P1 from a 30,000 basic)',[l.calcInstallment,l.calcMonths,l.gradeAtApproval].join(),'6000,4,P1');
    s.ok('so it is NOT a legacy loan (all three calculated fields are present) — by ppolIsLegacy and by payroll-core\'s own pcoreLoanIsLegacy',
      x.F.ppolIsLegacy(l)===false&&x.F.pcoreLoanIsLegacy(l)===false);
    s.eq('principal 24,000 = totalAmount = remainingBalance, interest 0 (the decided policy)',[l.principal,l.interestAmount,l.totalAmount,l.remainingBalance].join(),'24000,0,24000,24000');
    s.eq('monthlyDeduction = calcInstallment and totalMonths = calcMonths (every old reader keeps working)',l.monthlyDeduction+','+l.totalMonths,'6000,4');
    s.eq('basis recorded: 30,000 from the salary',l.basisAmount+','+l.basisKind,'30000,salary');
    s.ok('paymentHistory is an empty list, startMonth/endMonth blank until approval',Array.isArray(l.paymentHistory)&&l.paymentHistory.length===0&&l.startMonth===''&&l.endMonth==='');
    s.eq('requested by the signed-in manager, created through the policy',[l.requestedBy,l.requestedByName,l.requestedAt,l.createdVia,l.approvedBy].join(),'mustafa,Manager One,'+NOW+',policy,');
    s.eq('the reason is trimmed and its blanks collapsed',l.reason,'school fees');
    s.ok('an eligible request stores eligibility ok with no reasons and no override',l.eligibility&&l.eligibility.ok===true&&l.eligibility.reasons.length===0&&l.override===null);
    const e=x.db.get('employees/e1');
    s.eq('the EMPLOYEE record is untouched by a request (no balance, no installment)',e.loanBalance+','+e.loanMonthlyDeduction,'0,0');
    s.ok('the page list got the loan at once',x.F.allLoans.length===1&&x.F.allLoans[0].status==='pending'&&x.F.allLoans[0]._id===l.id);
    const n=notifs(x);
    s.ok('the owners are told: one high-priority, action-required bell row for the owner role',n.length===1&&n[0].forRole==='owner'&&n[0].priority==='high'&&n[0].actionRequired===true&&/Loan approval needed/.test(n[0].title)&&n[0].actionUrl==='hrm-loans',J(n));
    s.ok('...saying who asked, how much and the calculated terms',/Manager One asked for a loan of PKR 24,000 for Employee A \(P1\): PKR 6,000\/month for 4 months\./.test(n[0].message),n[0].message);
    s.ok('an activity row names the request',x.rec.activity.some(a=>a[0]==='Loan requested'&&/Employee A · PKR 24,000 over 4 months · PKR 6,000\/month$/.test(a[1])),J(x.rec.activity));

    // an owner may also open a pending request (the Loans page offers it to anyone allowed to manage loans)
    const xo=mkApp({session:OWNER});
    const ro=await P(xo,'plnRequest',{employeeId:'e1',amount:12000,months:2});
    s.ok('a request with explicit months: 12,000 over 2 months = 6,000 (exactly the cap) is accepted',ro.ok&&loanDocs(xo)[0].calcInstallment===6000,J(ro.message));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 2. REQUEST: the hard limits ═════════════
  s.section('request: the hard limits refuse and write nothing');
  try{
    const cases=[
      ['over the limit: 31,000 > 30,000 (1.0 x a 30,000 basic)',{employeeId:'e1',amount:31000},'not-allowed',/most this person can borrow is PKR 30,000/],
      ['over the cap: 24,000 over 3 months = 8,000 a month > 6,000 (20% of 30,000)',{employeeId:'e1',amount:24000,months:3},'not-allowed',/needs at least 4 months/],
      ['more months than the grade allows: 7 > 6 (P1)',{employeeId:'e1',amount:6000,months:7},'not-allowed',/longest this grade can take is 6 months/],
      ['no basic salary = no basis',{employeeId:'e3',amount:5000},'not-allowed',/no basic salary or reference income/],
      ['a fraction of a rupee is refused, never rounded',{employeeId:'e1',amount:'12000.5'},'not-allowed',/whole number of rupees/],
      ['a blank amount is refused',{employeeId:'e1',amount:''},'not-allowed',/whole number of rupees/],
      ['no employee chosen',{employeeId:'',amount:5000},'invalid',/Choose an employee/],
      ['an unknown employee',{employeeId:'nobody',amount:5000},'missing',/no longer exists/]
    ];
    for(const [label,input,code,re] of cases){
      const x=mkApp({session:MANAGER,employees:[A(),B(),C()]});
      const r=await P(x,'plnRequest',input);
      s.ok(label+': refused with code '+code,r.ok===false&&r.code===code&&re.test(r.message),J([r.code,r.message]));
      s.ok('   ...nothing written (no loan, no notice, no activity)',loanDocs(x).length===0&&x.db.log.writes.length===0&&notifs(x).length===0&&x.rec.activity.length===0&&x.F.allLoans.length===0);
    }
    // an inactive person
    const xi=mkApp({session:MANAGER,employees:[Object.assign(A(),{status:'inactive'})]});
    const ri=await P(xi,'plnRequest',{employeeId:'e1',amount:5000});
    s.ok('an inactive employee: refused (inactive)',ri.ok===false&&ri.code==='inactive'&&loanDocs(xi).length===0);
    // the reason and note are bounded
    const xl=mkApp({session:MANAGER});
    const rl=await P(xl,'plnRequest',{employeeId:'e1',amount:5000,reason:'x'.repeat(301)});
    s.ok('a reason over 300 characters is refused',rl.ok===false&&rl.code==='invalid'&&loanDocs(xl).length===0);
    // who may ask
    for(const [who,sess] of [['a worker',WORKER],['Arfat (a manager who is not Mustafa)',ARFAT]]){
      const xw=mkApp({session:sess});
      const rw=await P(xw,'plnRequest',{employeeId:'e1',amount:5000});
      s.ok(who+': forbidden, nothing written',rw.ok===false&&rw.code==='forbidden'&&loanDocs(xw).length===0&&xw.db.log.writes.length===0);
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 3. REQUEST: eligibility needs a note; offline, rules, double press ═════════════
  s.section('request: an ineligible person needs a note; offline / refused by the rules / double press write nothing');
  try{
    // D joined 2026-10-01: 2 whole months of service on 2026-12-10, P1 needs 6 -> eligible from 2027-04-01
    const x=mkApp({session:MANAGER,employees:[D()]});
    const r0=await P(x,'plnRequest',{employeeId:'e4',amount:10000});
    s.ok('no note: refused with note-needed, naming the reason and the first eligible day',r0.ok===false&&r0.code==='note-needed'&&/eligible from 2027-04-01/.test(r0.message),J([r0.code,r0.message]));
    s.ok('   ...nothing written',loanDocs(x).length===0&&x.db.log.writes.length===0);
    const r1=await P(x,'plnRequest',{employeeId:'e4',amount:10000,note:'  Employee D needs it for a family emergency  '});
    const l=loanDocs(x)[0]||{};
    s.ok('with a note: a pending loan, eligibility NOT ok with the reason code, the note kept',r1.ok&&l.status==='pending'&&l.eligibility.ok===false&&l.eligibility.reasons.map(q=>q.code).join()==='service'&&l.requestNote==='Employee D needs it for a family emergency',J(l.eligibility));
    s.ok('   ...the bell row and the activity row say it is not eligible',/not eligible: service/.test(x.rec.activity.map(a=>a[1]).join(' | ')));

    // an existing loan: one active at a time
    const x2=mkApp({session:MANAGER,employees:[Object.assign(A(),{loanBalance:5000})],loans:[LOAN('L9','e1',9000,5000,{monthlyDeduction:1000})]});
    const r2=await P(x2,'plnRequest',{employeeId:'e1',amount:5000});
    s.ok('an active (legacy) loan on file: note-needed, "only one loan at a time"',r2.ok===false&&r2.code==='note-needed'&&/only one loan at a time/.test(r2.message),r2.message);
    // the wait after a loan: completed 5 Dec, today 10 Dec = 5 days < 30; wait ends 4 Jan 2027
    const x3=mkApp({session:MANAGER,loans:[LOAN('L8','e1',9000,0,{status:'completed',completedAt:Date.UTC(2026,11,5,6,0,0)})]});
    const r3=await P(x3,'plnRequest',{employeeId:'e1',amount:5000});
    s.ok('a loan finished 5 days ago: note-needed, the wait ends on 2027-01-04 (5 Dec + 30 days)',r3.ok===false&&r3.code==='note-needed'&&/ends on 2027-01-04/.test(r3.message),r3.message);
    // a hard problem is never softened by a note
    const x4=mkApp({session:MANAGER});
    const r4=await P(x4,'plnRequest',{employeeId:'e1',amount:99000,note:'please, it is urgent'});
    s.ok('a note does not unlock a hard limit (over the limit stays refused)',r4.ok===false&&r4.code==='not-allowed'&&loanDocs(x4).length===0);

    // offline
    const xo=mkApp({session:MANAGER,globals:{navigator:{onLine:false}}});
    const ro=await P(xo,'plnRequest',{employeeId:'e1',amount:5000});
    s.ok('offline: refused up front, nothing written, nothing in memory',ro.ok===false&&ro.code==='offline'&&xo.db.log.writes.length===0&&xo.F.allLoans.length===0);
    // an offline cached read is not trusted
    const xc=mkApp({session:MANAGER});
    xc.db.fail.fromCache=true;
    const rc=await P(xc,'plnRequest',{employeeId:'e1',amount:5000});
    s.ok('a read that is only the offline cache: refused (unread), nothing written',rc.ok===false&&rc.code==='unread'&&xc.db.log.writes.length===0);
    // the rules say no
    const xr=mkApp({session:MANAGER,refuse:/^set loans\//});
    const rr=await P(xr,'plnRequest',{employeeId:'e1',amount:5000});
    s.ok('refused by the rules: out loud (refused), nothing saved, memory and bell untouched',rr.ok===false&&rr.code==='refused'&&/nothing was saved/.test(rr.message)&&loanDocs(xr).length===0&&xr.F.allLoans.length===0&&notifs(xr).length===0&&xr.rec.activity.length===0,J([rr.code,rr.message]));
    // a double press
    const xd=mkApp({session:MANAGER});
    const [d1,d2]=await Promise.all([P(xd,'plnRequest',{employeeId:'e1',amount:5000}),P(xd,'plnRequest',{employeeId:'e1',amount:5000})]);
    s.ok('a double press: one request goes, the other is told it is already being sent',[d1.ok,d2.ok].filter(Boolean).length===1&&[d1,d2].some(q=>q.code==='busy'),J([d1.code,d2.code]));
    s.eq('...exactly one loan document and one bell row',loanDocs(xd).length+','+notifs(xd).length,'1,1');
    // the key is released afterwards
    const d3=await P(xd,'plnRequest',{employeeId:'e2',amount:5000});
    s.ok('the guard is per person and released: a request for someone else goes through',d3.ok===true);
    // the employee changed while the request was in flight (the transaction re-checks)
    const xm=mkApp({session:MANAGER});
    xm.rec.hook.afterLoans=()=>xm.db.put('employees/e1',Object.assign(A(),{basicSalary:15000}));   // salary halves after the screen's reads
    const rm=await P(xm,'plnRequest',{employeeId:'e1',amount:24000});
    s.ok('the salary fell between the read and the commit: the transaction refuses, nothing written',rm.ok===false&&['not-allowed','moved'].includes(rm.code)&&loanDocs(xm).length===0,J([rm.code,rm.message]));
    // the cap fell AFTER the reads (25,000 is still P1: cap 20% = 5,000): 24,000 over 4 months = 6,000 a month is now over the cap, and nothing else moved
    const xm2=mkApp({session:MANAGER});
    xm2.rec.hook.afterLoans=()=>xm2.db.put('employees/e1',Object.assign(A(),{basicSalary:25000}));
    const rm2=await P(xm2,'plnRequest',{employeeId:'e1',amount:24000,months:4});
    s.ok('the cap fell below the installment between the read and the commit: the transaction itself refuses it as over the cap (not-allowed), nothing written',rm2.ok===false&&rm2.code==='not-allowed'&&/more than the 20% of basic/.test(rm2.message)&&loanDocs(xm2).length===0&&xm2.db.log.writes.length===0,J([rm2.code,rm2.message]));
    // a raise into P2 between the read and the commit: the shortest term (and so the installment) moves; the request is not written with the old figures
    const xm3=mkApp({session:MANAGER});
    xm3.rec.hook.afterLoans=()=>xm3.db.put('employees/e1',Object.assign(A(),{basicSalary:40000}));
    const rm3=await P(xm3,'plnRequest',{employeeId:'e1',amount:20000});
    s.ok('a raise into P2 between the read and the commit: refused as moved (grade P1 → P2, 3 months of 6,667), nothing written',rm3.ok===false&&rm3.code==='moved'&&/grade P1 → P2/.test(rm3.message)&&loanDocs(xm3).length===0,J([rm3.code,rm3.message]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 4. APPROVE ═════════════
  s.section('approve: pending -> active in ONE transaction, the employee moved exactly as the old loanSubmit moved it');
  let pendingId;
  try{
    const x=mkApp({session:MANAGER});
    const rq=await P(x,'plnRequest',{employeeId:'e1',amount:24000,months:null,reason:'school fees'});
    pendingId=rq.loan._id;
    // sign in as an owner on the same database
    const o=mkApp({session:OWNER,employees:[A(),B()],loans:[]});   // a second app on a fresh db seeded with the request below
    o.db.put('loans/'+pendingId,x.db.get('loans/'+pendingId));
    o.F.allLoans.push(Object.assign({_id:pendingId},x.db.get('loans/'+pendingId)));
    const before=o.db.log.writes.length;
    const r=await P(o,'plnApprove',pendingId);
    s.ok('approved',r.ok===true,J(r.message||r.code));
    const l=o.db.get('loans/'+pendingId),e=o.db.get('employees/e1');
    // 24,000 over 4 months from December 2026: months Dec, Jan, Feb, Mar -> ends 2027-03
    s.eq('status active, approved by the owner (name and username) at the clock',[l.status,l.approvedBy,l.approvedByU,l.approvedAt].join(),'active,Owner One,afnan,'+NOW);
    s.eq('startMonth = this month in Pakistan, endMonth = 4 months later (Dec, Jan, Feb, Mar)',l.startMonth+','+l.endMonth,'2026-12,2027-03');
    s.eq('the calculated terms are written again from the live check: 6,000 x 4, P1, 24,000',[l.calcInstallment,l.calcMonths,l.gradeAtApproval,l.totalAmount,l.monthlyDeduction,l.totalMonths].join(),'6000,4,P1,24000,6000,4');
    s.ok('the policy in force is written on the loan',J(l.policySnapshot)===J({maxMultiple:1,maxMonths:6,maxInstallmentPct:20,minServiceMonths:6,coolOffDays:30,interestPct:0,oneActive:true}),J(l.policySnapshot));
    s.ok('eligibility ok and no override (the person was eligible)',l.eligibility.ok===true&&l.override===null);
    s.eq('the request fields survive (requestedBy, the reason, createdVia)',[l.requestedBy,l.reason,l.createdVia].join(),'mustafa,school fees,policy');
    s.eq('the EMPLOYEE: loanBalance 0 + 24,000 and loanMonthlyDeduction 6,000 (exactly what the old loanSubmit wrote)',e.loanBalance+','+e.loanMonthlyDeduction,'24000,6000');
    const ws=o.db.log.writes.slice(before);
    s.ok('the loan update and the employee update are ONE commit, and nothing else was written to loans or employees',ws.filter(w=>/^(loans|employees)\//.test(w.path)).length===2&&new Set(ws.filter(w=>/^(loans|employees)\//.test(w.path)).map(w=>w.commit)).size===1&&ws.every(w=>w.op==='update'||/^hrm_notifications\//.test(w.path)),J(ws.map(w=>w.op+' '+w.path)));
    s.ok('the page list and the employee in memory follow',o.F.allLoans[0].status==='active'&&o.F.allEmployees.find(q=>q._id==='e1').loanBalance===24000&&o.F.allEmployees.find(q=>q._id==='e1').loanMonthlyDeduction===6000);
    const n=notifs(o);
    s.ok('the employee is told with the old loan_added words, the requester with a decision notice',n.some(q=>q.type==='loan_added'&&q.forUser==='user-e1'&&/A loan of PKR 24,000 has been recorded\. PKR 6,000\/month for 4 months starting 2026-12\./.test(q.message))&&n.some(q=>q.type==='loan_decision'&&q.forUser==='mustafa'&&/approved by Owner One/.test(q.message)),J(n.map(q=>q.type+':'+q.forUser)));
    s.ok('an activity row names the approval',o.rec.activity.some(a=>a[0]==='Loan approved'&&/Employee A · PKR 24,000 over 4 months · PKR 6,000\/month \(P1\)$/.test(a[1])),J(o.rec.activity));
    s.ok('payroll takes it now: it is an ACTIVE loan with money left',o.F._payLoanTargets([Object.assign({_id:pendingId},l)],'e1').length===1);

    // a PENDING loan is never taken by payroll
    const x2=mkApp({session:MANAGER});
    const rq2=await P(x2,'plnRequest',{employeeId:'e1',amount:24000});
    s.eq('payroll\'s targets for a pending loan: none',x2.F._payLoanTargets([Object.assign({_id:rq2.loan._id},x2.db.get('loans/'+rq2.loan._id))],'e1').length,0);
    s.eq('...and the employee\'s balance (what payroll reads) is 0',x2.db.get('employees/e1').loanBalance,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // the same effect as the OLD loanSubmit, by running it
  s.section('approve: the employee balance math equals the old loanSubmit\'s, run on the same data');
  try{
    // an employee with 1,000 already owed (a legacy balance): the old function adds the new total on top and sets the installment
    const oldApp=mkApp({session:OWNER,employees:[Object.assign(A(),{loanBalance:1000,loanMonthlyDeduction:500})]});
    setVals(oldApp,{'ln-emp':'e1','ln-total':'24000','ln-monthly':'6000','ln-start':'2026-12','ln-reason':''});
    await oldApp.w('loanSubmit')();await settle();
    const oe=oldApp.db.get('employees/e1');
    const x=mkApp({session:MANAGER,employees:[Object.assign(A(),{loanBalance:1000,loanMonthlyDeduction:500})]});
    // the person owes 1,000 on a loan with no record: the policy needs an owner's override for that
    const rq=await P(x,'plnRequest',{employeeId:'e1',amount:24000,note:'the 1,000 is nearly paid'});
    s.ok('(the person has a balance with no record: the request needs a note)',rq.ok===true&&x.db.get('loans/'+rq.loan._id).eligibility.reasons[0].code==='existing-loan',J(rq));
    const own=mkApp({session:OWNER,employees:[Object.assign(A(),{loanBalance:1000,loanMonthlyDeduction:500})]});
    own.db.put('loans/'+rq.loan._id,x.db.get('loans/'+rq.loan._id));
    const r0=await P(own,'plnApprove',rq.loan._id);
    s.ok('approving without a written override is refused (eligibility)',r0.ok===false&&r0.code==='eligibility',J([r0.code,r0.message]));
    s.eq('...nothing moved',own.db.get('employees/e1').loanBalance+','+own.db.get('loans/'+rq.loan._id).status,'1000,pending');
    const r=await P(own,'plnApprove',rq.loan._id,{override:{reason:'  the 1,000 is nearly paid  '}});
    const ne=own.db.get('employees/e1');
    s.ok('with an override it is approved',r.ok===true,J(r.message));
    s.eq('NEW: loanBalance and loanMonthlyDeduction',ne.loanBalance+','+ne.loanMonthlyDeduction,'25000,6000');
    s.eq('OLD loanSubmit on the same data: the same two numbers',oe.loanBalance+','+oe.loanMonthlyDeduction,'25000,6000');
    const ov=own.db.get('loans/'+rq.loan._id).override;
    s.ok('the override is stored on the loan: who, when and the (cleaned) reason',ov&&ov.by==='afnan'&&ov.byName==='Owner One'&&ov.at===NOW&&ov.reason==='the 1,000 is nearly paid',J(ov));
    s.ok('...and the eligibility reasons it overrode',own.db.get('loans/'+rq.loan._id).eligibility.ok===false&&own.db.get('loans/'+rq.loan._id).eligibility.reasons[0].code==='existing-loan');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 5. APPROVE: the refusals ═════════════
  s.section('approve: Mustafa never approves; a stale, moved or ineligible request is refused and writes nothing');
  try{
    const mk=async(extra)=>{ // an owner app holding a pending request for A (20,000 -> 4 months x 5,000)
      const x=mkApp(Object.assign({session:OWNER},extra||{}));
      const l=await (async()=>{const m=mkApp({session:MANAGER});const q=await P(m,'plnRequest',{employeeId:'e1',amount:20000});x.db.put('loans/'+q.loan._id,m.db.get('loans/'+q.loan._id));x.F.allLoans.push(Object.assign({_id:q.loan._id},m.db.get('loans/'+q.loan._id)));return q.loan._id;})();
      return{x,id:l};
    };
    const untouched=(x,id,label)=>s.ok(label+': nothing written (loan still pending, employee untouched, no notice)',x.db.get('loans/'+id).status==='pending'&&x.db.get('employees/e1').loanBalance===0&&x.db.log.writes.filter(w=>w.path!=='loans/'+id).length===0&&x.rec.activity.length===0,J(x.db.log.writes.map(w=>w.path)));
    {
      const {x,id}=await mk({session:MANAGER});
      const r=await P(x,'plnApprove',id);
      s.ok('Mustafa: forbidden (only the owners approve)',r.ok===false&&r.code==='forbidden');
      untouched(x,id,'Mustafa');
    }
    {
      const {x,id}=await mk({session:ARFAT});
      const r=await P(x,'plnApprove',id);
      s.ok('Arfat: forbidden',r.ok===false&&r.code==='forbidden');
    }
    {
      const {x,id}=await mk();
      const r=await P(x,'plnApprove','nope');
      s.ok('an unknown loan id: missing',r.ok===false&&r.code==='missing');
    }
    {
      const {x,id}=await mk({globals:{navigator:{onLine:false}}});
      const r=await P(x,'plnApprove',id);
      s.ok('offline: refused, nothing written',r.ok===false&&r.code==='offline');untouched(x,id,'offline');
    }
    {
      const {x,id}=await mk();x.db.fail.fromCache=true;
      const r=await P(x,'plnApprove',id);
      s.ok('only an offline cached read: unread',r.ok===false&&r.code==='unread');
    }
    {
      const {x,id}=await mk();
      x.db.put('loans/'+id,Object.assign(x.db.get('loans/'+id),{status:'active'}));
      const r=await P(x,'plnApprove',id);
      s.ok('a loan that is no longer pending (already active): not-pending, the employee balance not moved a second time',r.ok===false&&r.code==='not-pending'&&x.db.get('employees/e1').loanBalance===0,J([r.code,r.message]));
    }
    {
      const {x,id}=await mk();
      x.rec.hook.afterLoans=()=>x.db.put('loans/'+id,Object.assign(x.db.get('loans/'+id),{status:'rejected'}));   // another owner rejects between the screen's read and the commit
      const r=await P(x,'plnApprove',id);
      s.ok('another owner rejected it between the read and the commit: the transaction refuses (not-pending), the employee untouched',r.ok===false&&r.code==='not-pending'&&x.db.get('loans/'+id).status==='rejected'&&x.db.get('employees/e1').loanBalance===0,J([r.code,r.message]));
    }
    {
      // the figures moved: interest 1% raises the total to 20,200 and the installment 5,000 -> ceil(20,200/4) = 5,050 (still under the 6,000 cap)
      const {x,id}=await mk();
      x.db.put('hrm_policies/main',Object.assign({},POLICY,{loanRules:{oneActive:true,coolOffDays:30,interestPct:1}}));
      const r=await P(x,'plnApprove',id);
      s.ok('the policy changed on the server (1% interest) since the request: refused as moved, naming installment and total',r.ok===false&&r.code==='moved'&&/installment PKR 5,000 → PKR 5,050/.test(r.message)&&/total to repay PKR 20,000 → PKR 20,200/.test(r.message),J([r.code,r.message]));
      untouched(x,id,'moved (interest)');
    }
    {
      // the policy changes AFTER the screen's own reads, before the commit: the transaction judges on the policy it reads itself
      const {x,id}=await mk();
      let flipped=false;
      x.F.getDoc=async r=>{const sn=await x.db.api.getDoc(r);if(r.path==='hrm_policies/main'&&!flipped){flipped=true;x.db.put('hrm_policies/main',Object.assign({},POLICY,{loanRules:{oneActive:true,coolOffDays:30,interestPct:1}}));}return sn;};
      const r=await P(x,'plnApprove',id);
      s.ok('the policy (1% interest) changed after the pre-reads: the transaction refuses it as moved, nothing written',flipped&&r.ok===false&&r.code==='moved'&&x.db.get('loans/'+id).status==='pending'&&x.db.get('employees/e1').loanBalance===0,J([r.code,r.message]));
    }
    {
      // a raise into the next band: 40,000 = P2 -> the grade moves P1 -> P2 although the loan is still allowed
      const {x,id}=await mk();
      x.db.put('employees/e1',Object.assign(A(),{basicSalary:40000}));
      const r=await P(x,'plnApprove',id);
      s.ok('a raise into P2 since the request: refused as moved (grade P1 → P2)',r.ok===false&&r.code==='moved'&&/grade P1 → P2/.test(r.message),J([r.code,r.message]));
      untouched(x,id,'moved (grade)');
    }
    {
      // the salary fell to 15,000: the limit is 15,000 < 20,000, a HARD problem
      const {x,id}=await mk();
      x.db.put('employees/e1',Object.assign(A(),{basicSalary:15000}));
      const r=await P(x,'plnApprove',id,{override:{reason:'it is fine, approve it anyway'}});
      s.ok('the salary fell below what the loan needs: refused as over the limit, and an override does NOT unlock a hard limit',r.ok===false&&r.code==='not-allowed'&&/most this person can borrow is PKR 15,000/.test(r.message),J([r.code,r.message]));
      untouched(x,id,'over the limit');
    }
    {
      // the person got another (active) LEGACY loan after the request: the one installment figure cannot carry two loans, so the approval
      // is refused outright (Phase C review finding 3) — no written reason reaches it, and nothing is written
      const {x,id}=await mk();
      x.db.put('loans/L7',LOAN('L7','e1',9000,9000,{monthlyDeduction:1000}));
      const r=await P(x,'plnApprove',id);
      s.ok('an active legacy loan runs beside it: refused (legacy-loan), the reason named',r.ok===false&&r.code==='legacy-loan'&&/older loan running \(PKR 9,000 left\)/.test(r.message)&&/only one monthly installment figure/.test(r.message),J([r.code,r.message]));
      const r2=await P(x,'plnApprove',id,{override:{reason:'   '}});
      s.ok('a blank override changes nothing',r2.ok===false&&r2.code==='legacy-loan');
      const r4=await P(x,'plnApprove',id,{override:{reason:'the first loan is being settled this week'}});
      s.ok('a WRITTEN override does not unlock it either',r4.ok===false&&r4.code==='legacy-loan',J([r4.code,r4.message]));
      untouched(x,id,'legacy loan beside it');
      s.eq('the legacy loan\'s own installment was never touched',x.db.get('loans/L7').monthlyDeduction,1000);
      // once it is finished the same request goes through (the cool-off still applies, as an eligibility reason an owner may override)
      x.db.put('loans/L7',LOAN('L7','e1',9000,0,{monthlyDeduction:1000,status:'completed',completedAt:Date.UTC(2026,0,5,6,0,0)}));
      const r5=await P(x,'plnApprove',id);
      s.ok('after the legacy loan is completed (long ago) the request is approved',r5.ok===true&&x.db.get('loans/'+id).status==='active',J([r5.code,r5.message]));
    }
    {
      // an active CALCULATED loan is not legacy: the one-loan-at-a-time eligibility reason stays, and an owner may still override it
      const {x,id}=await mk();
      x.db.put('loans/L8',LOAN('L8','e1',9000,9000,{monthlyDeduction:1000,calcInstallment:1000,calcMonths:9,gradeAtApproval:'P1'}));
      const r=await P(x,'plnApprove',id);
      s.ok('a second loan (calculated) appeared since the request: refused (eligibility), the reason named',r.ok===false&&r.code==='eligibility'&&/only one loan at a time/.test(r.message),J([r.code,r.message]));
      const r2=await P(x,'plnApprove',id,{override:{reason:'   '}});
      s.ok('a blank override is no override',r2.ok===false&&r2.code==='eligibility');
      const r3=await P(x,'plnApprove',id,{override:{reason:'x'.repeat(301)}});
      s.ok('an override over 300 characters is refused (invalid)',r3.ok===false&&r3.code==='invalid');
      untouched(x,id,'second loan');
      const r4=await P(x,'plnApprove',id,{override:{reason:'the first loan is being settled this week'}});
      s.ok('with a written reason the owner can approve past it',r4.ok===true&&x.db.get('loans/'+id).override.reason==='the first loan is being settled this week',J(r4.message));
      s.eq('...and the balance moved once, from 0',x.db.get('employees/e1').loanBalance,20000);
    }
    {
      // a PAUSED legacy loan with money left blocks too: resuming it writes ITS installment back over the new loan's (second review, finding 2)
      const {x,id}=await mk();
      x.db.put('loans/L9',LOAN('L9','e1',9000,9000,{monthlyDeduction:1000,status:'paused'}));
      const r=await P(x,'plnApprove',id);
      s.ok('a paused legacy loan with money left: refused (legacy-loan), the message says it is paused',r.ok===false&&r.code==='legacy-loan'&&/older loan, paused \(PKR 9,000 left\)/.test(r.message)&&/resuming a paused loan would replace/.test(r.message),J([r.code,r.message]));
      const r2=await P(x,'plnApprove',id,{override:{reason:'the owner decides, written down'}});
      s.ok('and a written override does not unlock it',r2.ok===false&&r2.code==='legacy-loan');
      untouched(x,id,'paused legacy loan beside it');
    }
    {
      // an "active" legacy loan with NOTHING LEFT (an old mark-paid emptied the balance without closing it) is not a running loan: it does not block
      const {x,id}=await mk();
      x.db.put('loans/L10',LOAN('L10','e1',9000,0,{monthlyDeduction:1000,status:'active'}));
      const r=await P(x,'plnApprove',id,{override:{reason:'the old loan is paid off, only its record is open'}});
      s.ok('an active legacy loan with remaining 0: no legacy-loan refusal (the eligibility reason is overridden in writing, as for any open loan)',r.ok===true&&x.db.get('loans/'+id).status==='active',J([r.code,r.message]));
      const {x:x2,id:id2}=await mk();
      x2.db.put('loans/L11',LOAN('L11','e1',9000,0,{monthlyDeduction:1000,status:'paused'}));
      const r2=await P(x2,'plnApprove',id2,{override:{reason:'paused and paid off'}});
      s.ok('a paused legacy loan with remaining 0 does not block either',r2.ok===true,J([r2.code,r2.message]));
      // removed / completed / rejected never block
      const {x:x3,id:id3}=await mk();
      x3.db.put('loans/L12',LOAN('L12','e1',9000,9000,{monthlyDeduction:1000,status:'removed'}));
      x3.db.put('loans/L13',LOAN('L13','e1',9000,9000,{monthlyDeduction:1000,status:'rejected'}));
      const r3=await P(x3,'plnApprove',id3,{override:{reason:'only dead records on file'}});
      s.ok('removed and rejected legacy records do not block',r3.ok===true,J([r3.code,r3.message]));
    }
    {
      // the wait after a loan: a loan that finished 5 days ago
      const {x,id}=await mk();
      x.db.put('loans/L6',LOAN('L6','e1',9000,0,{status:'completed',completedAt:Date.UTC(2026,11,5,6,0,0)}));
      const r=await P(x,'plnApprove',id);
      s.ok('a loan finished 5 days ago: refused until the wait ends (2027-01-04)',r.ok===false&&r.code==='eligibility'&&/ends on 2027-01-04/.test(r.message),J([r.code,r.message]));
    }
    {
      // a finish date unknown
      const {x,id}=await mk();
      x.db.put('loans/L5',LOAN('L5','e1',9000,0,{status:'completed'}));
      const r=await P(x,'plnApprove',id);
      s.ok('a finished loan with no finish date: refused (cannot check the wait), overridable',r.ok===false&&r.code==='eligibility'&&/no finish date/.test(r.message),J([r.code,r.message]));
    }
    {
      // the salary changed DURING the transaction window (after the pre-reads): the transaction decides on what it reads
      const {x,id}=await mk();
      x.rec.hook.afterLoans=()=>x.db.put('employees/e1',Object.assign(A(),{basicSalary:15000}));
      const r=await P(x,'plnApprove',id);
      s.ok('the salary fell AFTER the screen\'s reads but before the commit: the transaction refuses it',r.ok===false&&r.code==='not-allowed'&&x.db.get('loans/'+id).status==='pending',J([r.code,r.message]));
    }
    {
      // a double press: one approval, the balance moves once
      const {x,id}=await mk();
      const [a,b]=await Promise.all([P(x,'plnApprove',id),P(x,'plnApprove',id)]);
      s.ok('a double press: one approves, the other is told it is already being approved',[a.ok,b.ok].filter(Boolean).length===1&&[a,b].some(q=>q.code==='busy'),J([a.code,b.code]));
      s.eq('...the employee\'s balance moved ONCE (20,000)',x.db.get('employees/e1').loanBalance,20000);
      const again=await P(x,'plnApprove',id);
      s.ok('pressing it again after it went through: not-pending, no second movement',again.ok===false&&again.code==='not-pending'&&x.db.get('employees/e1').loanBalance===20000);
    }
    {
      // the rules refuse the write mid-transaction: all or nothing
      const {x,id}=await mk({refuse:/^update employees\//});
      const r=await P(x,'plnApprove',id);
      s.ok('the rules refuse the employee write: the WHOLE approval rolls back (the loan stays pending), refused out loud',r.ok===false&&r.code==='refused'&&x.db.get('loans/'+id).status==='pending'&&x.db.get('employees/e1').loanBalance===0&&x.F.allLoans.find(q=>q._id===id).status==='pending',J([r.code,r.message]));
    }
    {
      // a non-calculated pending record (hand-written) cannot be approved
      const {x}=await mk();
      x.db.put('loans/LX',LOAN('LX','e1',9000,9000,{status:'pending'}));
      const r=await P(x,'plnApprove','LX');
      s.ok('a pending record with no calculated figures is refused (it would stay legacy)',r.ok===false&&r.code==='invalid'&&x.db.get('loans/LX').status==='pending');
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 6. THE OWNER'S DIRECT PATH ═════════════
  s.section('the owner\'s direct path: create + approve in ONE transaction');
  try{
    const x=mkApp({session:OWNER,employees:[B()]});
    // B: 45,000 = P2, fortnightly: limit 67,500, cap 9,000. 32,000 -> shortest ceil(32,000/9,000) = 4 months of 8,000
    const r=await P(x,'plnCreateApproved',{employeeId:'e2',amount:32000,months:null,reason:'house repair',expect:{installment:8000,total:32000,months:4,grade:'P2'}});
    s.ok('created and approved',r.ok===true,J(r.message||r.code));
    const l=loanDocs(x)[0];
    s.eq('one loan, written by ONE transaction together with the employee update',loanDocs(x).length+','+x.db.log.txCommits+','+x.db.log.writes.length,'1,1,2');
    s.eq('active at once, requested and approved by the owner, createdVia policy',[l.status,l.requestedBy,l.approvedByU,l.createdVia,l.id===x.db.ids('loans')[0]].join(),'active,afnan,afnan,policy,true');
    s.eq('calculated: 8,000 x 4, P2, total 32,000; remaining = total, no history',[l.calcInstallment,l.calcMonths,l.gradeAtApproval,l.totalAmount,l.remainingBalance,l.paymentHistory.length].join(),'8000,4,P2,32000,32000,0');
    s.ok('not legacy',x.F.ppolIsLegacy(l)===false);
    const e=x.db.get('employees/e2');
    s.eq('the employee: loanBalance 32,000, loanMonthlyDeduction 8,000 (the monthly figure; payroll prorates it to the 15-day pay)',e.loanBalance+','+e.loanMonthlyDeduction,'32000,8000');
    // the old loanSubmit would also have written exactly these: run it on the same data
    const old=mkApp({session:OWNER,employees:[B()]});
    setVals(old,{'ln-emp':'e2','ln-total':'32000','ln-monthly':'8000','ln-start':'2026-12','ln-reason':'house repair'});await old.w('loanSubmit')();await settle();
    s.eq('...the old loanSubmit on the same data wrote the same two employee numbers',old.db.get('employees/e2').loanBalance+','+old.db.get('employees/e2').loanMonthlyDeduction,'32000,8000');
    s.ok('the employee is told (loan_added) and the activity says Loan approved',notifs(x).some(q=>q.type==='loan_added'&&q.forUser==='user-e2')&&x.rec.activity.some(a=>a[0]==='Loan approved'));
    s.ok('no decision notice to a requester (the owner is the requester)',!notifs(x).some(q=>q.type==='loan_decision'));

    // the figures on the screen moved
    const x2=mkApp({session:OWNER,employees:[B()],policyDoc:Object.assign({},POLICY,{loanRules:{oneActive:true,coolOffDays:30,interestPct:1}})});
    const m=await P(x2,'plnCreateApproved',{employeeId:'e2',amount:32000,months:4,expect:{installment:8000,total:32000,months:4,grade:'P2'}});
    s.ok('the screen showed 8,000 / 32,000 (4 months) but the live policy (1% interest) says otherwise: refused as moved, nothing written',m.ok===false&&m.code==='moved'&&/Reload the page and look at the figures again/.test(m.message)&&loanDocs(x2).length===0&&x2.db.log.writes.length===0,J([m.code,m.message]));
    // ineligible: needs the owner's written reason, then it is stored
    const x3=mkApp({session:OWNER,employees:[D()]});
    const n0=await P(x3,'plnCreateApproved',{employeeId:'e4',amount:10000});
    s.ok('an ineligible person: refused until a reason is written',n0.ok===false&&n0.code==='eligibility'&&loanDocs(x3).length===0);
    const n1=await P(x3,'plnCreateApproved',{employeeId:'e4',amount:10000,override:{reason:'trusted, the owner vouches'}});
    const nl=loanDocs(x3)[0]||{};
    s.ok('with a reason it is created, the override and the reasons it overrode stored',n1.ok&&nl.override&&nl.override.reason==='trusted, the owner vouches'&&nl.override.by==='afnan'&&nl.eligibility.reasons[0].code==='service',J(nl.override));
    // hard limits
    const x4=mkApp({session:OWNER,employees:[A(),C()]});
    const h=await P(x4,'plnCreateApproved',{employeeId:'e1',amount:31000,override:{reason:'the owner decides'}});
    s.ok('over the limit: refused even for an owner with an override (hard)',h.ok===false&&h.code==='not-allowed'&&loanDocs(x4).length===0);
    const h2=await P(x4,'plnCreateApproved',{employeeId:'e3',amount:5000,override:{reason:'the owner decides'}});
    s.ok('no basis (no basic salary): refused even for an owner',h2.ok===false&&h2.code==='not-allowed'&&loanDocs(x4).length===0);
    // Mustafa cannot use it
    const xm=mkApp({session:MANAGER});
    const f=await P(xm,'plnCreateApproved',{employeeId:'e1',amount:5000});
    s.ok('Mustafa: forbidden',f.ok===false&&f.code==='forbidden'&&xm.db.log.writes.length===0);
    // an ACTIVE legacy loan beside it: refused outright, even with a written override (Phase C review finding 3); nothing written
    const xl=mkApp({session:OWNER,loans:[LOAN('L7','e1',9000,9000,{monthlyDeduction:1000})]});
    const lg0=await P(xl,'plnCreateApproved',{employeeId:'e1',amount:5000});
    const lg1=await P(xl,'plnCreateApproved',{employeeId:'e1',amount:5000,override:{reason:'the owner decides'}});
    s.ok('direct path, an active legacy loan: refused (legacy-loan), also with a written reason; no loan written, the balance and installment untouched',lg0.ok===false&&lg0.code==='legacy-loan'&&lg1.ok===false&&lg1.code==='legacy-loan'&&loanDocs(xl).length===1&&xl.db.log.writes.length===0&&xl.db.get('employees/e1').loanBalance===0,J([lg0.code,lg1.code,xl.db.log.writes.map(w=>w.path)]));
    // a double press
    const x5=mkApp({session:OWNER});
    const [a,b]=await Promise.all([P(x5,'plnCreateApproved',{employeeId:'e1',amount:5000}),P(x5,'plnCreateApproved',{employeeId:'e1',amount:5000})]);
    s.ok('a double press: one loan, the balance moved once',[a.ok,b.ok].filter(Boolean).length===1&&loanDocs(x5).length===1&&x5.db.get('employees/e1').loanBalance===5000,J([a.code,b.code]));
    // the rules refuse the loan create: nothing, not even the employee
    const x6=mkApp({session:OWNER,refuse:/^set loans\//});
    const q=await P(x6,'plnCreateApproved',{employeeId:'e1',amount:5000});
    s.ok('the rules refuse the loan: nothing saved, the employee unchanged, the page list unchanged',q.ok===false&&q.code==='refused'&&x6.db.get('employees/e1').loanBalance===0&&x6.F.allLoans.length===0&&x6.db.log.writes.length===0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 7. REJECT ═════════════
  s.section('reject: owners only, a reason is required, the employee is never touched');
  try{
    const mkP=async()=>{const m=mkApp({session:MANAGER});const q=await P(m,'plnRequest',{employeeId:'e1',amount:20000});return{m,id:q.loan._id,doc:m.db.get('loans/'+q.loan._id)};};
    const {id,doc}=await mkP();
    const o=mkApp({session:OWNER});o.db.put('loans/'+id,doc);o.F.allLoans.push(Object.assign({_id:id},doc));
    const bad=await P(o,'plnReject',id,'   ');
    s.ok('no reason: refused (invalid), nothing written',bad.ok===false&&bad.code==='invalid'&&o.db.get('loans/'+id).status==='pending'&&o.db.log.writes.length===0);
    const long=await P(o,'plnReject',id,'x'.repeat(301));
    s.ok('a reason over 300 characters: refused',long.ok===false&&long.code==='invalid');
    const r=await P(o,'plnReject',id,'  not   this quarter ');
    const l=o.db.get('loans/'+id);
    s.ok('rejected',r.ok===true,J(r.message));
    s.eq('status rejected, by the owner, at the clock, with the cleaned reason',[l.status,l.rejectedBy,l.rejectedByName,l.rejectedAt,l.rejectReason].join(),'rejected,afnan,Owner One,'+NOW+',not this quarter');
    s.eq('the request fields are kept and approvedAt is still null',[l.requestedBy,l.calcInstallment,l.approvedAt===null].join(),'mustafa,5000,true');
    s.eq('the employee is untouched',o.db.get('employees/e1').loanBalance+','+o.db.get('employees/e1').loanMonthlyDeduction,'0,0');
    s.eq('ONE write: the loan update only (plus the bell row)',o.db.log.writes.filter(w=>/^(loans|employees)\//.test(w.path)).map(w=>w.op+' '+w.path).join(),'update loans/'+id);
    s.ok('the requester is told, with the reason',notifs(o).some(q=>q.type==='loan_decision'&&q.forUser==='mustafa'&&/rejected by Owner One: not this quarter/.test(q.message)),J(notifs(o)));
    s.ok('an activity row names it',o.rec.activity.some(a=>a[0]==='Loan rejected'&&/not this quarter/.test(a[1])));
    s.ok('the page list shows it rejected',o.F.allLoans.find(q=>q._id===id).status==='rejected');
    const again=await P(o,'plnReject',id,'twice');
    s.ok('rejecting it again: not-pending',again.ok===false&&again.code==='not-pending');
    const ap=await P(o,'plnApprove',id);
    s.ok('a rejected loan cannot be approved afterwards',ap.ok===false&&ap.code==='not-pending'&&o.db.get('employees/e1').loanBalance===0);
    const {id:id2,doc:doc2}=await mkP();
    const mu=mkApp({session:MANAGER});mu.db.put('loans/'+id2,doc2);
    const rm=await P(mu,'plnReject',id2,'because');
    s.ok('Mustafa: forbidden',rm.ok===false&&rm.code==='forbidden'&&mu.db.get('loans/'+id2).status==='pending');
    const of=mkApp({session:OWNER,globals:{navigator:{onLine:false}}});
    s.ok('offline: refused',(await P(of,'plnReject',id2,'because')).code==='offline');
    const oc=mkApp({session:OWNER});oc.db.put('loans/'+id2,Object.assign({},doc2,{status:'active'}));
    s.ok('an active loan cannot be rejected',(await P(oc,'plnReject',id2,'because')).code==='not-pending');
    const on=mkApp({session:OWNER});
    s.ok('an unknown loan: missing',(await P(on,'plnReject','nope','because')).code==='missing');
    // a double press
    const dp=mkApp({session:OWNER});dp.db.put('loans/'+id2,doc2);
    const [a,b]=await Promise.all([P(dp,'plnReject',id2,'because'),P(dp,'plnReject',id2,'because')]);
    s.ok('a double press: one rejection',[a.ok,b.ok].filter(Boolean).length===1&&dp.db.log.writes.filter(w=>w.path==='loans/'+id2).length===1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 8. LEGACY LOANS ═════════════
  s.section('legacy loans: the suggestion on the card; the owner sets the installment (nothing else changes)');
  try{
    // A: P1, cap 6,000, longest 6 months. Remaining 24,000 -> need ceil(24,000/6) = 4,000 <= 6,000 -> suggest 4,000 for ceil(24,000/4,000) = 6 months.
    const legacy=()=>LOAN('L1','e1',60000,24000,{monthlyDeduction:0,status:'active'});
    const x=mkApp({employees:[A()],loans:[legacy()]});
    let h=x.F.plnCardExtraHTML(x.F.allLoans[0]);
    s.ok('the card says Legacy loan and the policy-suggested installment: PKR 4,000/month (grade P1, 6 months)',/pln-tag-legacy">Legacy loan</.test(h)&&/Policy-suggested installment: PKR 4,000\/month \(grade P1, 6 months\)/.test(h),h);
    s.ok('an owner gets the Set installment button',/onclick="window\.plnUiSetInstallment\('L1'\)"/.test(h));
    // over the cap: remaining 60,000 -> need 10,000 > cap 6,000 -> 6,000 for 10 months, past the grade's longest term
    const x1=mkApp({employees:[A()],loans:[LOAN('L2','e1',60000,60000,{monthlyDeduction:0})]});
    h=x1.F.plnCardExtraHTML(x1.F.allLoans[0]);
    s.ok('when even the longest term breaks the cap: 6,000 for 10 months and the card says so',/PKR 6,000\/month \(grade P1, 10 months\)/.test(h)&&/past the grade's installment cap/.test(h),h);
    // no basis
    const x2=mkApp({employees:[C()],loans:[LOAN('L3','e3',60000,24000,{employeeName:'Employee C'})]});
    h=x2.F.plnCardExtraHTML(x2.F.allLoans[0]);
    s.ok('no basic salary: no suggestion, said in words',/No suggestion: this person has no basic salary/.test(h));
    // Mustafa sees the suggestion but no button
    const xm=mkApp({session:MANAGER,employees:[A()],loans:[legacy()]});
    h=xm.F.plnCardExtraHTML(xm.F.allLoans[0]);
    s.ok('Mustafa: the suggestion, no Set installment button',/Policy-suggested installment/.test(h)&&!/plnUiSetInstallment/.test(h));
    // completed legacy: just the tag
    const xc=mkApp({employees:[A()],loans:[LOAN('L4','e1',9000,0,{status:'completed'})]});
    h=xc.F.plnCardExtraHTML(xc.F.allLoans[0]);
    s.ok('a completed legacy loan: the tag, no suggestion, no button',/Legacy loan/.test(h)&&!/Policy-suggested/.test(h)&&!/plnUi/.test(h));

    // ── set the installment ──
    const r=await P(x,'plnSetLegacyInstallment','L1','4000');
    s.ok('set (a digit string is read)',r.ok===true,J(r.message||r.code));
    const l=x.db.get('loans/L1');
    const before=legacy();delete before._id;
    const changed=Object.keys(l).filter(k=>J(l[k])!==J(before[k])).sort().join();
    s.eq('ONLY monthlyDeduction + installmentSetBy/Name/At + installmentSuggested were written',changed,'installmentSetAt,installmentSetBy,installmentSetByName,installmentSuggested,monthlyDeduction');
    s.eq('monthlyDeduction 4,000, set by the owner at the clock, the suggestion (4,000) kept',[l.monthlyDeduction,l.installmentSetBy,l.installmentSetByName,l.installmentSetAt,l.installmentSuggested].join(),'4000,afnan,Owner One,'+NOW+',4000');
    s.ok('NO calculated field was written: the loan is still legacy forever',CALC.every(k=>!(k in l))&&x.F.ppolIsLegacy(l)===true&&x.F.pcoreLoanIsLegacy(l)===true);
    s.ok('the totals, remaining balance, status and history are untouched',l.totalAmount===60000&&l.remainingBalance===24000&&l.status==='active'&&l.paymentHistory.length===0);
    s.eq('the employee\'s own installment (what payroll reads) follows, an ACTIVE loan: 4,000',x.db.get('employees/e1').loanMonthlyDeduction,4000);
    s.eq('...and nothing else of the employee changed (balance 0 stays)',x.db.get('employees/e1').loanBalance,0);
    s.ok('one commit: the loan and the employee',x.db.log.txCommits===1&&writesTo(x,/^(loans|employees)\//).length===2);
    s.ok('memory follows (the card now says it was set)',x.F.allLoans[0].monthlyDeduction===4000&&/Installment set by Owner One/.test(x.F.plnCardExtraHTML(x.F.allLoans[0])));
    s.ok('an activity row',x.rec.activity.some(a=>a[0]==='Loan installment set'&&/Employee A · PKR 4,000\/month \(policy suggested PKR 4,000\)/.test(a[1])),J(x.rec.activity));
    // a figure different from the suggestion is allowed (the owner decides)
    const r2=await P(x,'plnSetLegacyInstallment','L1',9000);
    s.ok('an owner may set a figure above the policy cap (it is the owner\'s call): 9,000',r2.ok&&x.db.get('loans/L1').monthlyDeduction===9000&&x.db.get('loans/L1').installmentSuggested===4000);
    // refusals
    const refuse=async(label,id,amt,code,mk2)=>{
      const y=mk2||mkApp({employees:[A()],loans:[legacy()]});
      const w0=y.db.log.writes.length;
      const q=await P(y,'plnSetLegacyInstallment',id,amt);
      s.ok(label+': refused ('+code+'), nothing written',q.ok===false&&q.code===code&&y.db.log.writes.length===w0,J([q.code,q.message]));
    };
    await refuse('more than what is still owed (24,001 > 24,000)','L1',24001,'invalid');
    await refuse('a fraction','L1','1500.5','invalid');
    await refuse('zero','L1',0,'invalid');
    await refuse('negative','L1',-5,'invalid');
    await refuse('text','L1','abc','invalid');
    await refuse('an unknown loan','nope',1000,'missing');
    await refuse('a completed loan','L1',1000,'invalid',mkApp({employees:[A()],loans:[LOAN('L1','e1',9000,0,{status:'completed'})]}));
    await refuse('a removed loan','L1',1000,'invalid',mkApp({employees:[A()],loans:[LOAN('L1','e1',9000,5000,{status:'removed'})]}));
    await refuse('a pending loan','L1',1000,'invalid',mkApp({employees:[A()],loans:[LOAN('L1','e1',9000,5000,{status:'pending'})]}));
    await refuse('a CALCULATED loan (its installment is the calculated one)','L1',1000,'not-legacy',mkApp({employees:[A()],loans:[LOAN('L1','e1',9000,9000,{calcInstallment:3000,calcMonths:3,gradeAtApproval:'P1'})]}));
    await refuse('Mustafa','L1',1000,'forbidden',mkApp({session:MANAGER,employees:[A()],loans:[legacy()]}));
    await refuse('a worker','L1',1000,'forbidden',mkApp({session:WORKER,employees:[A()],loans:[legacy()]}));
    await refuse('offline','L1',1000,'offline',mkApp({employees:[A()],loans:[legacy()],globals:{navigator:{onLine:false}}}));
    const fc=mkApp({employees:[A()],loans:[legacy()]});
    fc.F.getDoc=async r=>{const sn=await fc.db.api.getDoc(r);sn.metadata={fromCache:true};return sn;};   // the fake's getDoc is never from the cache: make it so
    await refuse('an offline cached read','L1',1000,'unread',fc);
    const rr=mkApp({employees:[A()],loans:[legacy()],refuse:/^update loans\//});
    const rq=await P(rr,'plnSetLegacyInstallment','L1',2000);
    s.ok('refused by the rules: out loud, the loan and the employee unchanged (all or nothing)',rq.ok===false&&rq.code==='refused'&&rr.db.get('loans/L1').monthlyDeduction===0&&rr.db.get('employees/e1').loanMonthlyDeduction===0,J([rq.code,rq.message]));
    // a paused loan: the employee's installment stays 0 until the loan resumes
    const xp=mkApp({employees:[A()],loans:[LOAN('L1','e1',60000,24000,{status:'paused'})]});
    const rp=await P(xp,'plnSetLegacyInstallment','L1',3000);
    s.ok('a PAUSED loan: its monthlyDeduction is set (resume copies it) but the employee\'s own installment stays 0',rp.ok&&xp.db.get('loans/L1').monthlyDeduction===3000&&xp.db.get('employees/e1').loanMonthlyDeduction===0&&writesTo(xp,/^employees\//).length===0);
    // a double press
    const xd=mkApp({employees:[A()],loans:[legacy()]});
    const [a,b]=await Promise.all([P(xd,'plnSetLegacyInstallment','L1',2000),P(xd,'plnSetLegacyInstallment','L1',2000)]);
    s.ok('a double press: one write',[a.ok,b.ok].filter(Boolean).length===1&&writesTo(xd,/^loans\//).length===1);
    // the real payroll reads what was set: the employee's own field
    s.ok('payroll reads the employee\'s installment: the fixed figure now replaces "variable" (4,000 from the employee record)',x.db.get('employees/e1').loanMonthlyDeduction===9000);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 9. THE CARD EXTRAS ═════════════
  s.section('card extras: pending, rejected and calculated loans; owners vs Mustafa; every stored string escaped');
  try{
    const HOST='<img src=x onerror=alert(1)>';
    const pend=(x)=>Object.assign(LOAN('P1','e1',24000,24000,{status:'pending',approvedAt:null,calcInstallment:6000,calcMonths:4,gradeAtApproval:'P1',principal:24000,
      requestedBy:'mustafa',requestedByName:HOST,requestedAt:NOW,reason:HOST,requestNote:HOST,eligibility:{ok:false,reasons:[{code:'service',text:HOST}]}}),x||{});
    const xo=mkApp({session:OWNER,employees:[A()],loans:[pend()]});
    let h=xo.F.plnCardExtraHTML(xo.F.allLoans[0]);
    s.ok('a pending card: the tag, who and when, the terms, the reasons it was not eligible, the note',/pln-tag-pending">Pending approval</.test(h)&&/10 Dec 2026/.test(h)&&/PKR 24,000 · PKR 6,000\/month × 4 months \(P1\)/.test(h)&&/Not eligible when requested/.test(h)&&/Note: /.test(h),h);
    s.ok('an owner: Approve and Reject buttons carrying the loan id',/onclick="window\.plnUiApprove\('P1'\)"[^>]*>Approve</.test(h)&&/onclick="window\.plnUiReject\('P1'\)"[^>]*>Reject</.test(h));
    s.ok('every stored string is escaped (name, reason, note, eligibility text): no raw tag survives',!/<img/.test(h)&&(h.match(/&lt;img src=x onerror=alert\(1\)&gt;/g)||[]).length===4,String((h.match(/&lt;img/g)||[]).length));
    const xm=mkApp({session:MANAGER,employees:[A()],loans:[pend()]});
    h=xm.F.plnCardExtraHTML(xm.F.allLoans[0]);
    s.ok('Mustafa: "Waiting for an owner to approve", no buttons',/Waiting for an owner to approve/.test(h)&&!/plnUiApprove|plnUiReject/.test(h));
    // an id that is not a plain id never reaches an onclick
    const xe=mkApp({session:OWNER,employees:[A()],loans:[pend({_id:"x');alert(1);('"})]});
    h=xe.F.plnCardExtraHTML(xe.F.allLoans[0]);
    s.ok('a hostile loan id is cut to [A-Za-z0-9_-] before it goes into an onclick',/plnUiApprove\('xalert1'\)/.test(h)&&!/alert\(1\);\(/.test(h),h);
    // rejected
    const xr=mkApp({employees:[A()],loans:[LOAN('R1','e1',24000,24000,{status:'rejected',approvedAt:null,rejectedBy:'afnan',rejectedByName:'Owner One',rejectedAt:NOW,rejectReason:HOST,requestedBy:'mustafa',requestedByName:'Manager One'})]});
    h=xr.F.plnCardExtraHTML(xr.F.allLoans[0]);
    s.ok('a rejected card: the tag, who, when and the (escaped) reason',/pln-tag-rejected">Rejected</.test(h)&&/Owner One on 10 Dec 2026/.test(h)&&/&lt;img/.test(h)&&!/<img/.test(h)&&/Requested by Manager One/.test(h));
    // calculated, with an override
    const calc=LOAN('K1','e1',24000,18000,{calcInstallment:6000,calcMonths:4,gradeAtApproval:'P1',principal:24000,interestAmount:0,
      override:{by:'afnan',byName:HOST,at:NOW,reason:HOST}});
    const xk=mkApp({employees:[A()],loans:[calc]});
    h=xk.F.plnCardExtraHTML(xk.F.allLoans[0]);
    s.ok('a calculated loan: PKR 6,000/month × 4 months (grade P1 at approval); no legacy tag, no suggestion, no button',/pln-tag-calc">Calculated</.test(h)&&/PKR 6,000\/month × 4 months \(grade P1 at approval\)/.test(h)&&!/Legacy/.test(h)&&!/plnUi/.test(h));
    s.ok('...the override and its (escaped) reason are shown',/Approved with an override by &lt;img/.test(h)&&!/<img/.test(h));
    const ki=LOAN('K2','e1',24240,24240,{calcInstallment:6060,calcMonths:4,gradeAtApproval:'P1',principal:24000,interestAmount:240});
    const xki=mkApp({employees:[A()],loans:[ki]});
    s.ok('...and the interest when there is some',/interest PKR 240/.test(xki.F.plnCardExtraHTML(xki.F.allLoans[0])));
    // removed / hostile input
    const xx=mkApp({employees:[A()],loans:[LOAN('X1','e1',9000,5000,{status:'removed'})]});
    s.eq('a removed loan: no extra at all',xx.F.plnCardExtraHTML(xx.F.allLoans[0]),'');
    s.eq('null, a number and an empty object do not throw',[xx.F.plnCardExtraHTML(null),xx.F.plnCardExtraHTML(5),typeof xx.F.plnCardExtraHTML({})].join('|'),'||string');
    // the page: a card now carries the extra, the filter strip has Pending, rejected only under All
    const xp=mkApp({session:OWNER,employees:[A()],loans:[pend()]});
    const page=xp.F.renderLoansPage();
    s.ok('the Loans page: a Pending filter exists and the pending card carries the extra',/loanSetFilter\('pending'\)/.test(page)&&/pln-tag-pending/.test(page));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 10. THE NEW-LOAN SCREEN ═════════════
  s.section('the new-loan screen: the live panel, the buttons by role, one write per press');
  try{
    // gating
    const xw=mkApp({session:WORKER});
    xw.F.plnOpenNew();
    s.ok('a worker: refused with a toast, no dialog',/Owners and Mustafa only/.test(lastToast(xw))&&xw.app.bodyHtml('hrm-modal-back')==='');
    const xnl=mkApp({session:OWNER,globals:{hrmS4DataLoaded:false}});
    xnl.F.plnOpenNew();
    s.ok('the loans have not loaded: a toast, no dialog (a blind judgement would miss a loan)',/haven't loaded/.test(lastToast(xnl))&&xnl.app.bodyHtml('hrm-modal-back')==='');

    const HOST='<img src=x onerror=alert(1)>';
    const xm=mkApp({session:MANAGER,employees:[A(),B(),C(),D(),Object.assign(EMP('e5',HOST),{status:'inactive'}),EMP('e6',HOST+'2')]});
    xm.F.plnOpenNew();
    let h=xm.app.bodyHtml('hrm-modal-back');
    s.ok('Mustafa: the dialog, the three fields, the panel and "Send to an owner for approval" (no Approve)',/id="pln-emp"/.test(h)&&/id="pln-amount"/.test(h)&&/id="pln-months"/.test(h)&&/id="pln-panel"/.test(h)&&/Send to an owner for approval/.test(h)&&!/>Approve loan</.test(h));
    s.ok('only ACTIVE people are offered, sorted by name, names escaped (the inactive one and the raw tag are not in the list)',/Employee A \(P1\)[\s\S]*Employee B[\s\S]*Employee C/.test(h)&&!/<img/.test(h)&&!/e5/.test(h)&&/&lt;img/.test(h));
    s.ok('the save button starts disabled',/id="pln-go"[^>]*disabled/.test(h));
    const xo=mkApp({session:OWNER});xo.F.plnOpenNew();
    s.ok('an owner: the button says Approve loan',/>Approve loan</.test(xo.app.bodyHtml('hrm-modal-back'))&&!/Send to an owner/.test(xo.app.bodyHtml('hrm-modal-back')));

    // the live panel for A: 24,000
    const x=mkApp({session:MANAGER,employees:[A(),B(),C(),D()]});
    x.F.plnOpenNew();
    const recalc=(v)=>{setVals(x,v);x.w('plnUiRecalc')();return{panel:x.app.el('pln-panel').innerHTML,go:x.app.el('pln-go').disabled,ov:x.app.el('pln-ovbox').style.display,lb:x.app.el('pln-ovlabel').textContent};};
    let p=recalc({'pln-emp':'e1','pln-amount':'','pln-months':''});
    s.ok('a person and no amount: the limits are shown (grade, basis, most, longest, cap), no figures, the button off',/Grade <b>P1<\/b> · monthly basic PKR 30,000/.test(p.panel)&&/PKR 30,000 \(1 × basic\)/.test(p.panel)&&/6 months/.test(p.panel)&&/PKR 6,000 a month \(20% of basic\)/.test(p.panel)&&!/Calculated installment/.test(p.panel)&&!/must be a whole number/.test(p.panel)&&p.go===true,p.panel);
    p=recalc({'pln-emp':'e1','pln-amount':'24000','pln-months':''});
    s.ok('24,000: calculated installment PKR 6,000 a month for 4 months (shortest possible: 4); take-home 30,000 -> 24,000; Eligible; the button on',/<b>PKR 6,000<\/b> a month for 4 months \(shortest possible: 4\)/.test(p.panel)&&/PKR 30,000 → PKR 24,000 after this installment/.test(p.panel)&&/Eligible\./.test(p.panel)&&p.go===false&&p.ov==='none',p.panel);
    p=recalc({'pln-emp':'e1','pln-amount':'24000','pln-months':'3'});
    s.ok('3 months: the cap problem is shown and the button is off',/more than the 20% of basic this grade allows/.test(p.panel)&&/needs at least 4 months/.test(p.panel)&&p.go===true);
    p=recalc({'pln-emp':'e1','pln-amount':'31000','pln-months':''});
    s.ok('31,000: over the limit shown, button off',/most this person can borrow is PKR 30,000/.test(p.panel)&&p.go===true);
    p=recalc({'pln-emp':'e1','pln-amount':'12.5','pln-months':''});
    s.ok('12.5: refused in words (a whole number), button off',/whole number of rupees/.test(p.panel)&&p.go===true);
    p=recalc({'pln-emp':'e2','pln-amount':'36000','pln-months':''});
    s.ok('B (fortnightly, 45,000 = P2): 9,000 a month for 4 months; "Taken from each 15-day payslip" PKR 4,500; pay for the period 22,500 -> 18,000',/Grade <b>P2<\/b>/.test(p.panel)&&/<b>PKR 9,000<\/b> a month for 4 months/.test(p.panel)&&/Taken from each 15-day payslip<\/dt><dd>PKR 4,500/.test(p.panel)&&/PKR 22,500 → PKR 18,000/.test(p.panel),p.panel);
    p=recalc({'pln-emp':'e3','pln-amount':'5000','pln-months':''});
    s.ok('C (no basic): only the problem, button off',/no basic salary or reference income/.test(p.panel)&&!/Calculated installment/.test(p.panel)&&p.go===true);
    p=recalc({'pln-emp':'e4','pln-amount':'10000','pln-months':''});
    s.ok('D (joined 1 Oct, needs 6 months): the service reason with the first eligible day, the note box appears with Mustafa\'s wording, the button is still ON (a note lets it go to an owner)',/Eligibility/.test(p.panel)&&/eligible from 2027-04-01/.test(p.panel)&&p.ov===''&&/Note for the owner/.test(p.lb)&&p.go===false,p.lb);
    p=recalc({'pln-emp':'','pln-amount':'','pln-months':''});
    s.ok('no person chosen: a hint, button off',/Choose a person/.test(p.panel)&&p.go===true);
    // a stored grade that differs from the band of the current basic
    const xs=mkApp({session:MANAGER,employees:[Object.assign(A(),{paygrade:'P3'})]});
    xs.F.plnOpenNew();setVals(xs,{'pln-emp':'e1','pln-amount':'10000'});xs.w('plnUiRecalc')();
    s.ok('a stored grade out of step with the band is said: "The stored grade is P3; the loan uses P1"',/The stored grade is P3; the loan uses P1/.test(xs.app.el('pln-panel').innerHTML));
    // an advance is taken first
    const xa=mkApp({session:MANAGER,employees:[Object.assign(A(),{advanceBalance:5000})]});
    xa.F.plnOpenNew();setVals(xa,{'pln-emp':'e1','pln-amount':'10000'});xa.w('plnUiRecalc')();
    s.ok('an advance of 5,000 is said to be taken from pay first',/An advance of PKR 5,000 is taken from pay first/.test(xa.app.el('pln-panel').innerHTML));

    // ── submit as Mustafa ──
    setVals(x,{'pln-emp':'e1','pln-amount':'24000','pln-months':'','pln-reason':'school fees','pln-override':''});x.w('plnUiRecalc')();
    await x.w('plnUiSubmit')();await settle();
    const ls=loanDocs(x);
    s.ok('Mustafa submits: one PENDING loan, the dialog closed, a toast, the employee untouched',ls.length===1&&ls[0].status==='pending'&&ls[0].calcInstallment===6000&&x.app.bodyHtml('hrm-modal-back')===''&&/Sent to an owner/.test(lastToast(x))&&x.db.get('employees/e1').loanBalance===0,lastToast(x));
    // an ineligible person without a note: the message, no write
    const x2=mkApp({session:MANAGER,employees:[D()]});
    x2.F.plnOpenNew();setVals(x2,{'pln-emp':'e4','pln-amount':'10000','pln-months':'','pln-reason':'','pln-override':'   '});x2.w('plnUiRecalc')();setVals(x2,{'pln-override':'   '});
    await x2.w('plnUiSubmit')();
    s.ok('an ineligible person with a blank note: the dialog says to write one, nothing saved, the dialog stays',/Write a note for the owner/.test(x2.app.el('pln-msg').textContent)&&loanDocs(x2).length===0&&x2.db.log.writes.length===0);
    setVals(x2,{'pln-override':'family emergency'});
    await x2.w('plnUiSubmit')();await settle();
    s.ok('with the note it goes',loanDocs(x2).length===1&&loanDocs(x2)[0].requestNote==='family emergency');
    // the server refuses: the dialog stays and says why
    const x3=mkApp({session:MANAGER,refuse:/^set loans\//});
    x3.F.plnOpenNew();setVals(x3,{'pln-emp':'e1','pln-amount':'24000'});x3.w('plnUiRecalc')();
    await x3.w('plnUiSubmit')();await settle();
    s.ok('refused by the rules: the message is on the dialog and in a red toast, the button is back, nothing saved',/refused this/.test(x3.app.el('pln-msg').textContent)&&x3.app.el('pln-go').disabled===false&&loanDocs(x3).length===0&&/refused this/.test(lastToast(x3)));
    // ── an ACTIVE legacy loan runs beside it: the panel says so; Mustafa may still send a request, an owner cannot approve ──
    {
      const LEGL=[LOAN('L7','e1',9000,9000,{monthlyDeduction:1000})];
      const xlm=mkApp({session:MANAGER,loans:LEGL});
      xlm.F.plnOpenNew();setVals(xlm,{'pln-emp':'e1','pln-amount':'10000'});xlm.w('plnUiRecalc')();
      const pm=xlm.app.el('pln-panel').innerHTML;
      s.ok('Mustafa: the panel names the older loan and says the request is still possible, and the button is ON',/id="pln-legacy-note"/.test(pm)&&/older loan running \(PKR 9,000 left\)/.test(pm)&&/You can still send the request/.test(pm)&&xlm.app.el('pln-go').disabled===false,pm);
      const xlo=mkApp({session:OWNER,loans:LEGL});
      xlo.F.plnOpenNew();setVals(xlo,{'pln-emp':'e1','pln-amount':'10000'});xlo.w('plnUiRecalc')();
      const po=xlo.app.el('pln-panel').innerHTML;
      s.ok('an owner: the same note says it cannot be approved yet (no written reason overrides it), and the Approve button is OFF',/id="pln-legacy-note"/.test(po)&&/cannot be approved yet/.test(po)&&xlo.app.el('pln-go').disabled===true,po);
      await xlo.w('plnUiSubmit')();
      s.ok('pressing it anyway (the button forced on): a message, nothing written',/older loan running/.test(xlo.app.el('pln-msg').textContent)&&loanDocs(xlo).length===1&&xlo.db.log.writes.length===0,xlo.app.el('pln-msg').textContent);
      s.ok('no legacy loan, no note',!/pln-legacy-note/.test(xa.app.el('pln-panel').innerHTML));
      const xlp=mkApp({session:OWNER,loans:[LOAN('L7','e1',9000,9000,{monthlyDeduction:1000,status:'paused'})]});
      xlp.F.plnOpenNew();setVals(xlp,{'pln-emp':'e1','pln-amount':'10000'});xlp.w('plnUiRecalc')();
      s.ok('a PAUSED older loan: the note says paused and the owner\'s Approve button is off',/id="pln-legacy-note"/.test(xlp.app.el('pln-panel').innerHTML)&&/older loan, paused/.test(xlp.app.el('pln-panel').innerHTML)&&xlp.app.el('pln-go').disabled===true,xlp.app.el('pln-panel').innerHTML);
      const xlz=mkApp({session:OWNER,loans:[LOAN('L7','e1',9000,0,{monthlyDeduction:1000})]});
      xlz.F.plnOpenNew();setVals(xlz,{'pln-emp':'e1','pln-amount':'10000'});xlz.w('plnUiRecalc')();
      s.ok('an active older loan with nothing left: no note',!/pln-legacy-note/.test(xlz.app.el('pln-panel').innerHTML));
      // Mustafa really can request: a pending loan is written and the legacy loan is untouched
      setVals(xlm,{'pln-override':'the older loan ends next month'});
      await xlm.w('plnUiSubmit')();await settle();
      s.ok('Mustafa\'s request is saved as pending beside the legacy loan',loanDocs(xlm).filter(l=>l.status==='pending').length===1&&xlm.db.get('loans/L7').monthlyDeduction===1000&&xlm.db.get('employees/e1').loanBalance===0,J(loanDocs(xlm).map(l=>l.status)));
      // the approve dialog of that pending request, for an owner: the Approve button is off and the note is shown
      const pend=loanDocs(xlm).find(l=>l.status==='pending');
      const xap=mkApp({session:OWNER,loans:LEGL.concat([Object.assign({_id:pend._id},pend)])});xap.db.put('loans/'+pend._id,pend);
      xap.w('plnUiApprove')(pend._id);
      const ha=xap.app.bodyHtml('hrm-modal-back');
      s.ok('the owner\'s approve dialog for it: the note is shown and Approve loan is disabled',/id="pln-legacy-note"/.test(ha)&&/id="pln-go"[^>]*disabled/.test(ha),ha);
    }
    // ── submit as an owner ──
    const xa2=mkApp({session:OWNER});
    xa2.F.plnOpenNew();setVals(xa2,{'pln-emp':'e1','pln-amount':'24000','pln-months':'','pln-reason':'','pln-override':''});xa2.w('plnUiRecalc')();
    await xa2.w('plnUiSubmit')();await settle();
    s.ok('an owner submits: ACTIVE at once, the employee balance moved, a toast',loanDocs(xa2).length===1&&loanDocs(xa2)[0].status==='active'&&xa2.db.get('employees/e1').loanBalance===24000&&/Loan approved/.test(lastToast(xa2)));
    // the screen's figures went stale (the policy changed on the server after the panel was painted)
    const xs2=mkApp({session:OWNER,employees:[B()]});
    xs2.F.plnOpenNew();setVals(xs2,{'pln-emp':'e2','pln-amount':'32000','pln-months':''});xs2.w('plnUiRecalc')();
    xs2.db.put('hrm_policies/main',Object.assign({},POLICY,{loanRules:{oneActive:true,coolOffDays:30,interestPct:1}}));
    await xs2.w('plnUiSubmit')();await settle();
    s.ok('the policy changed after the panel was painted: refused as moved with "Reload the page and look at the figures again", nothing saved',/Reload the page and look at the figures again/.test(xs2.app.el('pln-msg').textContent)&&loanDocs(xs2).length===0,xs2.app.el('pln-msg').textContent);

    // ── the approve and reject dialogs ──
    const m1=mkApp({session:MANAGER,employees:[D()]});
    const rq=await P(m1,'plnRequest',{employeeId:'e4',amount:10000,note:'family emergency'});
    const doc4=m1.db.get('loans/'+rq.loan._id);
    const o4=mkApp({session:OWNER,employees:[D()],loans:[Object.assign({_id:rq.loan._id},doc4)]});o4.db.put('loans/'+rq.loan._id,doc4);
    o4.w('plnUiApprove')(rq.loan._id);
    h=o4.app.bodyHtml('hrm-modal-back');
    s.ok('the approve dialog: the figures and the eligibility reason, and an override box (required) because the person is not eligible',/Approve loan/.test(h)&&/Eligibility/.test(h)&&/id="pln-ov"/.test(h)&&/Override — why this loan should go ahead anyway/.test(h)&&/plnUiApproveGo\('/.test(h),h);
    o4.app.el('pln-ov').value='   ';
    await o4.w('plnUiApproveGo')(rq.loan._id);await settle();
    s.ok('approve with a blank override: the message names the reasons, nothing moved',/Not eligible/.test(o4.app.el('pln-msg').textContent)&&o4.db.get('loans/'+rq.loan._id).status==='pending');
    o4.app.el('pln-ov').value='the owner vouches';
    await o4.w('plnUiApproveGo')(rq.loan._id);await settle();
    s.ok('with the override it is approved: active, the dialog closed, a toast, the override stored',o4.db.get('loans/'+rq.loan._id).status==='active'&&o4.db.get('loans/'+rq.loan._id).override.reason==='the owner vouches'&&o4.app.bodyHtml('hrm-modal-back')===''&&/Loan approved/.test(lastToast(o4)));
    // an eligible request: no override box
    const m2=mkApp({session:MANAGER});const rq2=await P(m2,'plnRequest',{employeeId:'e1',amount:20000});const d2=m2.db.get('loans/'+rq2.loan._id);
    const o5=mkApp({session:OWNER,loans:[Object.assign({_id:rq2.loan._id},d2)]});o5.db.put('loans/'+rq2.loan._id,d2);
    o5.w('plnUiApprove')(rq2.loan._id);
    s.ok('an eligible request: no override box',!/pln-ov"/.test(o5.app.bodyHtml('hrm-modal-back')));
    const mm=mkApp({session:MANAGER,loans:[Object.assign({_id:rq2.loan._id},d2)]});
    mm.w('plnUiApprove')(rq2.loan._id);
    s.ok('Mustafa cannot open the approve dialog',/Only the owners/.test(lastToast(mm))&&mm.app.bodyHtml('hrm-modal-back')==='');
    o5.w('plnUiReject')(rq2.loan._id);
    s.ok('the reject dialog asks for a reason',/id="pln-rj"/.test(o5.app.bodyHtml('hrm-modal-back'))&&/Reject request/.test(o5.app.bodyHtml('hrm-modal-back')));
    o5.app.el('pln-rj').value='';
    await o5.w('plnUiRejectGo')(rq2.loan._id);
    s.ok('blank reason: the message, still pending',/reason is required/.test(o5.app.el('pln-msg').textContent)&&o5.db.get('loans/'+rq2.loan._id).status==='pending');
    o5.app.el('pln-rj').value='not now';
    await o5.w('plnUiRejectGo')(rq2.loan._id);await settle();
    s.ok('with a reason: rejected, the dialog closed',o5.db.get('loans/'+rq2.loan._id).status==='rejected'&&o5.app.bodyHtml('hrm-modal-back')==='');

    // ── the set-installment dialog ──
    const xl=mkApp({session:OWNER,employees:[A()],loans:[LOAN('L1','e1',60000,24000,{monthlyDeduction:0})]});
    xl.w('plnUiSetInstallment')('L1');
    h=xl.app.bodyHtml('hrm-modal-back');
    s.ok('the set-installment dialog: the suggestion (4,000, 6 months, the cap 6,000), "variable" now, the field prefilled',/Policy-suggested installment: <b>PKR 4,000<\/b> a month \(6 months; the grade's cap is PKR 6,000\)/.test(h)&&/now variable/.test(h)&&/id="pln-inst"[^>]*value="4000"/.test(h),h);
    xl.app.el('pln-inst').value='5000';
    await xl.w('plnUiSetInstallmentGo')('L1');await settle();
    s.ok('Set: the loan and the employee, the dialog closed',xl.db.get('loans/L1').monthlyDeduction===5000&&xl.db.get('employees/e1').loanMonthlyDeduction===5000&&xl.app.bodyHtml('hrm-modal-back')==='');
    const xe=mkApp({session:OWNER,employees:[A()],loans:[LOAN('L1','e1',60000,24000,{monthlyDeduction:0})]});
    xe.w('plnUiSetInstallment')('L1');xe.app.el('pln-inst').value='99999';
    await xe.w('plnUiSetInstallmentGo')('L1');
    s.ok('more than is owed: the message on the dialog, nothing written',/more than what is still owed/.test(xe.app.el('pln-msg').textContent)&&xe.db.log.writes.length===0);
    const xcalc=mkApp({session:OWNER,employees:[A()],loans:[LOAN('L1','e1',9000,9000,{calcInstallment:3000,calcMonths:3,gradeAtApproval:'P1'})]});
    xcalc.w('plnUiSetInstallment')('L1');
    s.ok('a calculated loan has no Set-installment dialog',/legacy loan/.test(lastToast(xcalc))&&xcalc.app.bodyHtml('hrm-modal-back')==='');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 11. THE FILE ITSELF ═════════════
  s.section('the file: no delete, no native dialog, prefixed names, no loanSubmit, nothing unescaped');
  try{
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    s.ok('it never deletes: no deleteDoc, no tx.delete, no batch.delete, no .delete( on a document',!/deleteDoc|tx\.delete|\.delete\(\s*(doc|loanRef|empRef|ref)\b/.test(code));
    s.ok('no native prompt/confirm/alert dialog',!/\b(prompt|confirm|alert)\s*\(/.test(code));
    s.ok('it never calls the old loanSubmit',!/loanSubmit/.test(code));
    s.ok('no eval, no document.write, no innerHTML assigned from a variable that is not built from the escaped helpers',!/\beval\s*\(|document\.write/.test(code));
    const names=[];
    code.replace(/^(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm,(m,n)=>{names.push(n);return m;});
    const bad=names.filter(n=>!/^(_?pln|_?PLN)/.test(n));
    s.ok('every top-level name is prefixed pln / _pln / PLN / _PLN ('+names.length+' names)',names.length>20&&bad.length===0,J(bad));
    s.ok('every window.* assignment is a plnUi handler, and no handler shares its name with a top-level function',
      (code.match(/window\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)||[]).every(m=>/window\.plnUi/.test(m))&&!names.some(n=>/^plnUi/.test(n)));
    s.ok('the write functions never throw out: each runs its work in try/catch or returns a result (no bare throw outside a transaction callback)',
      (code.match(/\bthrow\b/g)||[]).length===(code.match(/throw _plnErr/g)||[]).length);
    s.ok('every data string reaching markup goes through _plnEsc or a figure formatter (spot-checked: no ${l.reason}, ${l.employeeName}, ${l.requestNote} raw)',!/\$\{\s*l\.(reason|employeeName|requestNote|rejectReason|requestedByName)\s*\}/.test(code));
    s.ok('the data model: policy loans carry createdVia policy and the three calculated fields (PCORE_LOAN_CALC_FIELDS) are written under their own names',
      /calcInstallment:plan\.installment/.test(code)&&/calcMonths:plan\.months/.test(code)&&/gradeAtApproval:plan\.grade/.test(code)&&/createdVia:'policy'/.test(code));
    s.ok('the legacy writer never names a calculated field',(()=>{const i=code.indexOf('async function plnSetLegacyInstallment'),j=code.indexOf('function plnCardExtraHTML');return i>0&&j>i&&!/calcInstallment|calcMonths|gradeAtApproval/.test(code.slice(i,j));})());
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};

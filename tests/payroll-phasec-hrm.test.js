/* ───────────────────────────────────────────────────────────
   Payroll Phase C, js/hrm.js side (Dec 2026): the hooks into the Phase C files, and the employee-form changes.
   What this drives: the REAL js/hrm.js over the in-memory Firestore of tests/hrm-fake-db.js. js/payroll-policy.js, js/policy-engine-c.js
   and js/loans-policy.js are written elsewhere: every hook into them is a small FAKE passed in as a global (defined below, the only
   place they exist in this file), so what is asserted is how hrm.js calls them and what it does when they are missing, throw, or
   answer something odd. All people, ids and amounts are FAKE. Clock: Thursday 2026-12-10, 13:00 in Pakistan.

   Money maths is not touched by this change: the Phase B payroll suites run unchanged beside this one.
   To run it against a scratch copy of hrm.js with one guard removed: PHASEC_HRM_FILE=<path> node tests/run.js payroll-phasec-hrm

   Not proven: the Phase C files themselves, real Firestore/SDK behaviour, a real screen.
   ─────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,10,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,
  paygrades:{P1:{label:'P1',salaryMin:0,salaryMax:35000,incrementPercent:8,active:false},P2:{label:'P2',salaryMin:35001,salaryMax:50000,incrementPercent:10,active:false}}};
const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},x||{});
const LOAN=(id,e,total,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:'Employee A',totalAmount:total,monthlyDeduction:0,startMonth:'',endMonth:'',
  totalMonths:0,status:'active',remainingBalance:rem,paymentHistory:[],approvedAt:100},x||{});

const HRM_FILE=()=>process.env.PHASEC_HRM_FILE?path.relative(ROOT,path.resolve(process.env.PHASEC_HRM_FILE)):'js/hrm.js';

// ── the fakes standing in for js/payroll-policy.js (plan 3.2 API: ppolPolicy, ppolTargetGrade) ──
const BANDS=[['P1',35000],['P2',50000],['P3',75000],['P4',100000]];
const gradeOf=n=>{n=Math.round(n);if(!(n>0))return'';for(const b of BANDS)if(n<=b[1])return b[0];return'P5';};
const PPOL={
  ppolPolicy:p=>({bands:BANDS,raw:p||{}}),
  ppolTargetGrade:(emp,pol)=>{
    const piece=emp.payType==='piece';
    let kind='stored',amount=0;
    if(piece&&Number(emp.referenceIncome)>0){kind='reference';amount=Math.round(emp.referenceIncome);}
    else if(!piece&&Number(emp.basicSalary)>0){kind='salary';amount=Math.round(emp.basicSalary);}
    const grade=kind==='stored'?(emp.paygrade||''):gradeOf(amount);
    return{grade,basis:{kind,amount},changes:kind!=='stored'&&grade!==(emp.paygrade||'')};
  }
};

function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.loans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
  seed['hrm_policies/main']=clone(o.policyDoc||POLICY);
  const db=makeDb(seed,{allow:hrmAllow(()=>app.ctx.session.u)});
  const rt=makeRtdb({});
  const rec={updates:[],activity:[],sync:[]};
  const api=db.api;
  const globals=Object.assign({},api,{
    updateDoc:async(r,d)=>{rec.updates.push({path:r.path,data:clone(d)});return api.updateDoc(r,d);},
    // an update inside a transaction is an update of the document too
    runTransaction:(d,fn)=>api.runTransaction(d,tx=>fn(Object.assign({},tx,{update:(r,x)=>{rec.updates.push({path:r.path,data:clone(x)});return tx.update(r,x);}}))),
    rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(POLICY),allEmployees:emps,allPayrollRuns:[],allPayslips:[],
    allLoans:clone(o.loans||[]),allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
    logActivity:async(a,d)=>{rec.activity.push([a,d]);},
    _icon:()=>'',auth:{currentUser:null}
  },o.stubs?o.stubs:{},o.globals||{});
  if(o.sync)globals.sdSync=async(id,emp)=>{rec.sync.push({id,emp:clone(emp)});return{ok:true};};
  const app=loadApp({files:[HRM_FILE()],session:o.session||OWNER,currentPage:o.page||'hrm-employees',globals});
  return{app,db,rec,F:app.ctx,w:n=>app.ctx.window[n],run:c=>app.run(c)};
}
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<6;i++)await tick();};
const setVals=(x,v)=>Object.keys(v).forEach(k=>{x.app.el(k).value=v[k];});
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const FORM=(over)=>Object.assign({'ef-name':'Employee A','ef-username':'e1','ef-designation':'Tester','ef-department':'Ops','ef-salary':'26000','ef-join':'','ef-k40':'','ef-shift-start':'',
  'ef-shift-end':'','ef-phone':'','ef-cnic':'','ef-bank':'','ef-status':'active','ef-adv':'0','ef-loan':'0','ef-address':'','ef-notes':'',
  'ef-paycycle':'monthly','ef-paytype':'fixed'},over||{});
// the values an OLD form would also have sent: they must never reach the database any more
const OLDFORM=(over)=>FORM(Object.assign({'ef-loanmd':'0','ef-purch':'0'},over||{}));
const empUpdates=x=>x.rec.updates.filter(u=>/^employees\//.test(u.path));

module.exports=async function(){
  const s=suite('payroll-phasec-hrm');
  const src=fs.readFileSync(path.join(ROOT,HRM_FILE()),'utf8');

  // ═════════════ 1. THE EMPLOYEE FORM: Purchasing Ded. retired, Loan Monthly Ded. read-only ═════════════
  s.section('the form: no Purchasing Ded. input, Loan Monthly Ded. is text, and neither is in an edit\'s payload');
  try{
    for(const withPol of [false,true]){
      const tag=withPol?'(policy module loaded) ':'(policy module absent) ';
      const x=mkApp({employees:[EMP('e1','Employee A',{loanMonthlyDeduction:1500,purchasingDeduction:700})],stubs:withPol?PPOL:null});
      x.w('hrmEditEmployee')('e1');
      const h=x.app.bodyHtml('hrm-modal-back');
      s.ok(tag+'the Purchasing Ded. box is gone (no input, no label)',!/ef-purch/.test(h)&&!/Purchasing Ded\./.test(h));
      s.ok(tag+'Loan Monthly Ded. is read-only text carrying the stored figure, not an input',!/id="ef-loanmd"/.test(h)&&/id="ef-loanmd-ro"[^>]*>PKR 1,500</.test(h)&&/Set by the loan/.test(h));
      // THE TRAP: the form of an older build also sent these two values; an edit must not write them, whatever the form holds
      setVals(x,OLDFORM({'ef-department':'Stores','ef-purch':'0','ef-loanmd':'0'}));
      await x.w('hrmSaveEmployee')('e1');await settle();
      const u=empUpdates(x);
      s.ok(tag+'edit: one employee update, with neither purchasingDeduction nor loanMonthlyDeduction in it',u.length===1&&!('purchasingDeduction' in u[0].data)&&!('loanMonthlyDeduction' in u[0].data),J(Object.keys(u[0]&&u[0].data||{})));
      const d=x.db.get('employees/e1');
      s.eq(tag+'edit: the stored purchasingDeduction (700) and loanMonthlyDeduction (1500) are untouched',d.purchasingDeduction+','+d.loanMonthlyDeduction,'700,1500');
      s.eq(tag+'edit: the in-memory record kept both too',x.F.allEmployees[0].purchasingDeduction+','+x.F.allEmployees[0].loanMonthlyDeduction,'700,1500');
      s.eq(tag+'edit: the real change (department) was written',d.department,'Stores');
      // nothing stored at all: still nothing written
      const y=mkApp({employees:[EMP('e1','Employee A',{loanMonthlyDeduction:undefined,purchasingDeduction:undefined})],stubs:withPol?PPOL:null});
      y.w('hrmEditEmployee')('e1');setVals(y,FORM());await y.w('hrmSaveEmployee')('e1');await settle();
      s.ok(tag+'edit of a record that never had either field does not create them',!('purchasingDeduction' in y.db.get('employees/e1'))&&!('loanMonthlyDeduction' in y.db.get('employees/e1')));
    }
    // create: both start at 0 so every reader still finds a number (as the old form wrote)
    const c=mkApp({employees:[]});
    c.w('hrmAddEmployee')();setVals(c,FORM({'ef-name':'Employee New','ef-username':'new1'}));await c.w('hrmSaveEmployee')('');await settle();
    const nd=c.db.get('employees/'+c.db.ids('employees')[0]);
    s.eq('create: loanMonthlyDeduction and purchasingDeduction start at 0',nd.loanMonthlyDeduction+','+nd.purchasingDeduction,'0,0');
    // the view modal
    const v0=mkApp({employees:[EMP('e1','Employee A')]});v0.w('hrmViewEmployee')('e1');
    s.ok('view: with no stored purchasing figure there is no Purchasing row',!/Purchasing Ded/.test(v0.app.bodyHtml('hrm-modal-back'))&&/Loan Monthly Ded\./.test(v0.app.bodyHtml('hrm-modal-back')));
    const v1=mkApp({employees:[EMP('e1','Employee A',{purchasingDeduction:700})]});v1.w('hrmViewEmployee')('e1');
    s.ok('view: a stored figure is shown, labelled retired',/Purchasing Ded\. \(retired\)<\/span><span class="v">PKR 700/.test(v1.app.bodyHtml('hrm-modal-back')));
    s.ok('the payload of hrmSaveEmployee reads neither ef-purch nor ef-loanmd',!/ef-purch|num\('ef-loanmd'\)/.test(src));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 2. THE GRADE NOTE AND THE "GRADE WILL CHANGE" NOTICE ═════════════
  s.section('the grade note, the live notice, and the two-press save that carries the grade');
  try{
    const NOTICE='Grade will change P1 → P2 — this changes the loan limit and the staff discount.';
    const noPol=mkApp({employees:[EMP('e1','Employee A')]});
    noPol.w('hrmEditEmployee')('e1');
    let h=noPol.app.bodyHtml('hrm-modal-back');
    s.ok('no policy module: the Phase B note, a hidden empty notice',/Grade updates automatically from Phase C\./.test(h)&&/id="ef-grade-change"[^>]*display:none/.test(h));
    setVals(noPol,FORM({'ef-salary':'45000'}));noPol.w('hrmGradeNotice')();
    s.ok('no policy module: typing a salary shows nothing',noPol.app.el('ef-grade-change').textContent===''&&noPol.app.el('ef-grade-change').style.display==='none');

    const x=mkApp({employees:[EMP('e1','Employee A')],stubs:PPOL,sync:true});
    x.w('hrmEditEmployee')('e1');
    h=x.app.bodyHtml('hrm-modal-back');
    s.ok('policy module: the note names the Policy Engine',/Set automatically from the salary bands \(Policy Engine\)\./.test(h)&&!/Grade updates automatically from Phase C/.test(h));
    s.ok('the notice is empty and hidden while the grade holds',/id="ef-grade-change"[^>]*display:none/.test(h));
    s.ok('Basic carries the live oninput, the Save button an id the confirm can relabel',/id="ef-salary"[^>]*oninput="window\.hrmGradeNotice\(\)"/.test(h)&&/id="ef-save"/.test(h));
    setVals(x,FORM({'ef-salary':'45000'}));x.w('hrmGradeNotice')();
    s.eq('Basic moves to a P2 salary: the notice names the change in the plan\'s words',x.app.el('ef-grade-change').textContent,NOTICE);
    s.ok('...and is shown',x.app.el('ef-grade-change').style.display==='');
    setVals(x,FORM({'ef-salary':'26000'}));x.w('hrmGradeNotice')();
    s.ok('back inside the band: empty and hidden again',x.app.el('ef-grade-change').textContent===''&&x.app.el('ef-grade-change').style.display==='none');
    // pay type toggle repaints the notice too (piece with no reference income: basis stored, no change)
    setVals(x,FORM({'ef-salary':'45000'}));x.w('hrmGradeNotice')();
    x.app.el('ef-paytype').value='piece';x.w('hrmPayTypeChanged')();
    s.ok('switching to Piece (no reference income yet, so the grade stays stored): the notice goes',x.app.el('ef-grade-change').textContent===''&&x.app.el('ef-grade-change').style.display==='none');
    x.app.el('ef-paytype').value='fixed';x.w('hrmPayTypeChanged')();
    s.eq('...and back to Fixed it returns',x.app.el('ef-grade-change').textContent,NOTICE);

    // a stored grade already out of step with the bands is said when the form OPENS
    const st=mkApp({employees:[EMP('e1','Employee A',{basicSalary:45000,paygrade:'P1'})],stubs:PPOL});
    st.w('hrmEditEmployee')('e1');
    s.ok('opening a form whose stored grade is stale shows the notice at once',/id="ef-grade-change"[^>]*>Grade will change P1 → P2/.test(st.app.bodyHtml('hrm-modal-back'))&&!/id="ef-grade-change"[^>]*display:none/.test(st.app.bodyHtml('hrm-modal-back')));
    const un=mkApp({employees:[EMP('e1','Employee A',{basicSalary:45000,paygrade:''})],stubs:PPOL});
    un.w('hrmEditEmployee')('e1');
    s.ok('an ungraded person reads "will be set to", not "will change"',/Grade will be set to P2 — this changes/.test(un.app.bodyHtml('hrm-modal-back')));

    // the save: FIRST press writes nothing and names the change; the SECOND (same change on screen) saves it
    x.w('hrmEditEmployee')('e1');setVals(x,OLDFORM({'ef-salary':'45000'}));
    await x.w('hrmSaveEmployee')('e1');await settle();
    s.ok('first press: nothing written, nothing synced',empUpdates(x).length===0&&x.rec.sync.length===0&&x.db.get('employees/e1').basicSalary===26000);
    s.ok('first press: the notice and the toast say to press Confirm and save',/Press "Confirm and save"/.test(x.app.el('ef-grade-change').textContent)&&/Confirm and save/.test(lastToast(x))&&x.app.el('ef-save').textContent==='Confirm and save',lastToast(x));
    // changing the salary again drops the confirmation: the next press is a first press again
    setVals(x,{'ef-salary':'60000'});x.w('hrmGradeNotice')();
    s.eq('a different target (P3) in the notice',x.app.el('ef-grade-change').textContent,'Grade will change P1 → P3 — this changes the loan limit and the staff discount.');
    s.eq('...and the button is back to Save Changes',x.app.el('ef-save').textContent,'Save Changes');
    await x.w('hrmSaveEmployee')('e1');await settle();
    s.ok('after the target moved, a press is a first press again: nothing written',empUpdates(x).length===0);
    await x.w('hrmSaveEmployee')('e1');await settle();
    const u=empUpdates(x);
    s.eq('second press with the same change: ONE employee update',u.length,1);
    const d=x.db.get('employees/e1');
    s.eq('...the grade moved to P3 with its basis, previous grade, time and person',[d.paygrade,d.paygradeBasis,d.paygradeFrom,d.paygradeSetAt,d.paygradeSetBy,d.basicSalary].join(),'P3,salary,P1,'+NOW+',afnan,60000');
    s.ok('...and still neither purchasingDeduction nor loanMonthlyDeduction in the payload',!('purchasingDeduction' in u[0].data)&&!('loanMonthlyDeduction' in u[0].data));
    s.ok('"Grade changed" is logged with from, to and the reason',x.rec.activity.some(a=>a[0]==='Grade changed'&&a[1]==='Employee A: P1 → P3 (salary edit)'),J(x.rec.activity));
    s.ok('the directory mirror got the NEW grade after the write',x.rec.sync.length===1&&x.rec.sync[0].emp.paygrade==='P3');
    s.eq('in memory too',x.F.allEmployees[0].paygrade,'P3');

    // no change of band: no grade key at all
    const n=mkApp({employees:[EMP('e1','Employee A')],stubs:PPOL,sync:true});
    n.w('hrmEditEmployee')('e1');setVals(n,FORM({'ef-salary':'30000'}));await n.w('hrmSaveEmployee')('e1');await settle();
    s.ok('a raise inside the band: saved on the first press, no paygrade key',empUpdates(n).length===1&&!/paygrade/.test(J(Object.keys(empUpdates(n)[0].data))),J(Object.keys(empUpdates(n)[0]&&empUpdates(n)[0].data||{})));
    s.ok('...and no "Grade changed" row',!n.rec.activity.some(a=>a[0]==='Grade changed'));
    // basis stored (an owner with no basic) keeps the stored grade
    const ow=mkApp({employees:[EMP('e1','Owner A',{basicSalary:0,paygrade:'P5'})],stubs:PPOL});
    ow.w('hrmEditEmployee')('e1');setVals(ow,FORM({'ef-salary':'0','ef-department':'Mgmt'}));await ow.w('hrmSaveEmployee')('e1');await settle();
    s.ok('no basic and not piece: the stored grade is kept, no notice, no confirm',empUpdates(ow).length===1&&!('paygrade' in empUpdates(ow)[0].data)&&ow.db.get('employees/e1').paygrade==='P5');
    // inactive records keep their grade
    const ia=mkApp({employees:[EMP('e1','Employee A',{basicSalary:45000})],stubs:PPOL});
    ia.w('hrmEditEmployee')('e1');setVals(ia,FORM({'ef-salary':'45000','ef-status':'inactive'}));await ia.w('hrmSaveEmployee')('e1');await settle();
    s.ok('an inactive record is saved at once with its stored grade',empUpdates(ia).length===1&&!('paygrade' in empUpdates(ia)[0].data)&&ia.db.get('employees/e1').paygrade==='P1');
    // a policy module that names a DIFFERENT grade but says the basis is only 'stored' must not move anyone
    const sg2=mkApp({employees:[EMP('e1','Owner A',{basicSalary:0,paygrade:'P5'})],stubs:Object.assign({},PPOL,{ppolTargetGrade:()=>({grade:'P1',basis:{kind:'stored',amount:0},changes:true})})});
    sg2.w('hrmEditEmployee')('e1');setVals(sg2,FORM({'ef-salary':'0'}));sg2.w('hrmGradeNotice')();await sg2.w('hrmSaveEmployee')('e1');await settle();
    s.ok('basis stored: no notice, saved at once, the stored grade kept even if the module names another',sg2.app.el('ef-grade-change').textContent===''&&empUpdates(sg2).length===1&&!('paygrade' in empUpdates(sg2)[0].data)&&sg2.db.get('employees/e1').paygrade==='P5');
    // a fake that answers a string basis is read too
    const sb=mkApp({employees:[EMP('e1','Employee A')],stubs:Object.assign({},PPOL,{ppolTargetGrade:(e)=>({grade:gradeOf(e.basicSalary),basis:'salary',changes:true})})});
    sb.w('hrmEditEmployee')('e1');setVals(sb,FORM({'ef-salary':'45000'}));sb.w('hrmGradeNotice')();
    s.eq('a string basis works the same',sb.app.el('ef-grade-change').textContent,NOTICE);
    // a policy module that throws or answers nonsense never breaks the form or the save
    for(const bad of [{ppolPolicy:()=>{throw new Error('x');},ppolTargetGrade:PPOL.ppolTargetGrade},{ppolPolicy:PPOL.ppolPolicy,ppolTargetGrade:()=>null},{ppolPolicy:PPOL.ppolPolicy,ppolTargetGrade:()=>({grade:5})}]){
      const b=mkApp({employees:[EMP('e1','Employee A')],stubs:bad});
      b.w('hrmEditEmployee')('e1');setVals(b,FORM({'ef-salary':'45000'}));b.w('hrmGradeNotice')();
      await b.w('hrmSaveEmployee')('e1');await settle();
      s.ok('a failing policy module: no notice, the edit still saves at once with no grade key',b.app.el('ef-grade-change').textContent===''&&empUpdates(b).length===1&&!('paygrade' in empUpdates(b)[0].data));
    }

    // create
    const cr=mkApp({employees:[],stubs:PPOL,sync:true});
    cr.w('hrmAddEmployee')();setVals(cr,FORM({'ef-name':'Employee New','ef-username':'new1','ef-salary':'45000'}));
    s.ok('Add: no notice on a new employee',cr.app.el('ef-grade-change').textContent===''&&/set from the salary bands when created/.test(cr.app.bodyHtml('hrm-modal-back')));
    await cr.w('hrmSaveEmployee')('');await settle();
    const cd=cr.db.get('employees/'+cr.db.ids('employees')[0]);
    s.eq('create: the grade comes from ppolTargetGrade, with basis, setter and time',[cd.paygrade,cd.paygradeBasis,cd.paygradeFrom,cd.paygradeSetBy,cd.paygradeSetAt].join(),'P2,salary,,afnan,'+NOW);
    s.eq('create: the directory mirror got the grade',cr.rec.sync.length===1&&cr.rec.sync[0].emp.paygrade,'P2');
    const cp=mkApp({employees:[],stubs:PPOL});
    cp.w('hrmAddEmployee')();setVals(cp,FORM({'ef-name':'Employee Piece','ef-username':'pc1','ef-salary':'45000','ef-paytype':'piece'}));await cp.w('hrmSaveEmployee')('');await settle();
    const pd=cp.db.get('employees/'+cp.db.ids('employees')[0]);
    s.ok('create, piece rate with no reference income: the grade stays blank, no grade bookkeeping fields',pd.paygrade===''&&!('paygradeBasis' in pd));
    // create with only the Phase B function: unchanged
    const pc=mkApp({employees:[],stubs:{pcoreGradeFor:(amt)=>amt>35000?'P2':'P1'}});
    pc.w('hrmAddEmployee')();setVals(pc,FORM({'ef-name':'Employee New','ef-username':'new2','ef-salary':'45000'}));await pc.w('hrmSaveEmployee')('');await settle();
    const pcd=pc.db.get('employees/'+pc.db.ids('employees')[0]);
    s.ok('create with only pcoreGradeFor: its grade, and no grade bookkeeping fields (as in Phase B)',pcd.paygrade==='P2'&&!('paygradeBasis' in pcd));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 3. INCREMENTS ═════════════
  s.section('an increment that changes the band shows it in the modal and writes the grade in the same update');
  try{
    const setInc=(x,v)=>{x.app.el('inc-new').value=String(v);x.app.el('inc-type').value='annual';x.app.el('inc-eff').value='2026-12-10';x.app.el('inc-reason').value='ok';};
    const x=mkApp({employees:[EMP('e1','Employee A')],stubs:PPOL,sync:true});
    x.w('hrmShowAddIncrement')('e1');
    let h=x.app.bodyHtml('hrm-modal-back');
    s.ok('the modal carries a hidden notice and the live oninput on New Salary',/id="inc-grade-change"[^>]*display:none/.test(h)&&/id="inc-new"[^>]*oninput="window\.hrmIncGradeNotice\('e1'\)"/.test(h));
    x.app.el('inc-new').value='45000';x.w('hrmIncGradeNotice')('e1');
    s.eq('a new salary in another band: the notice',x.app.el('inc-grade-change').textContent,'Grade will change P1 → P2 — this changes the loan limit and the staff discount.');
    x.app.el('inc-new').value='28000';x.w('hrmIncGradeNotice')('e1');
    s.ok('inside the band: gone',x.app.el('inc-grade-change').textContent===''&&x.app.el('inc-grade-change').style.display==='none');
    // the suggested salary already crosses a band: the modal opens with the notice
    const sg=mkApp({employees:[EMP('e1','Employee A',{basicSalary:34000})],stubs:PPOL});
    sg.w('hrmShowAddIncrement')('e1');
    s.ok('opening with a suggested salary that crosses the band shows the notice at once',/Grade will change P1 → P2/.test(sg.app.bodyHtml('hrm-modal-back')),sg.app.bodyHtml('hrm-modal-back').slice(0,0));
    setInc(x,45000);
    await x.w('hrmSubmitIncrement')('e1',10);await settle();
    const u=empUpdates(x);
    s.eq('the employee gets ONE update, carrying salary and grade together',u.length,1);
    s.eq('...salary, grade, basis, previous grade, setter',[u[0].data.basicSalary,u[0].data.paygrade,u[0].data.paygradeBasis,u[0].data.paygradeFrom,u[0].data.paygradeSetBy,u[0].data.paygradeSetAt].join(),'45000,P2,salary,P1,afnan,'+NOW);
    s.ok('the increment log keeps the grade the person had',x.db.get('increment_logs/'+x.db.ids('increment_logs')[0]).paygrade==='P1');
    s.ok('"Grade changed" is logged as an increment, beside "Increment approved"',x.rec.activity.some(a=>a[0]==='Increment approved')&&x.rec.activity.some(a=>a[0]==='Grade changed'&&a[1]==='Employee A: P1 → P2 (increment)'),J(x.rec.activity));
    s.ok('the directory mirror got the new grade',x.rec.sync.length===1&&x.rec.sync[0].emp.paygrade==='P2'&&x.rec.sync[0].emp.basicSalary===45000);
    // an increment inside the band: exactly what it always wrote, no sync
    const y=mkApp({employees:[EMP('e1','Employee A')],stubs:PPOL,sync:true});
    y.w('hrmShowAddIncrement')('e1');setInc(y,30000);await y.w('hrmSubmitIncrement')('e1',10);await settle();
    s.eq('inside the band the update is exactly {basicSalary, updatedAt}',J(Object.keys(empUpdates(y)[0].data).sort()),J(['basicSalary','updatedAt']));
    s.ok('...no "Grade changed" row, no directory write',!y.rec.activity.some(a=>a[0]==='Grade changed')&&y.rec.sync.length===0);
    // no policy module
    const z=mkApp({employees:[EMP('e1','Employee A')],sync:true});
    z.w('hrmShowAddIncrement')('e1');setInc(z,45000);await z.w('hrmSubmitIncrement')('e1',10);await settle();
    s.eq('no policy module: the update is exactly {basicSalary, updatedAt} even across a band',J(Object.keys(empUpdates(z)[0].data).sort()),J(['basicSalary','updatedAt']));
    s.ok('...and nothing is synced',z.rec.sync.length===0&&z.db.get('employees/e1').paygrade==='P1');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 4. THE LOANS PAGE ═════════════
  s.section('loans page: New Loan delegates, a Pending tab, the card extra, pending sorts by request time');
  try{
    const calls=[];
    const stub={plnOpenNew:()=>{calls.push('open');},plnCardExtraHTML:l=>`<div class="pln-x" data-id="${l._id}">extra ${l.status}</div>`};
    const x=mkApp({employees:[EMP('e1','Employee A')],page:'hrm-loans',stubs:stub,loans:[LOAN('L1','e1',10000,6000,{approvedAt:1000}),LOAN('L2','e1',5000,5000,{status:'pending',approvedAt:null,requestedAt:5000}),LOAN('L3','e1',3000,3000,{status:'rejected',approvedAt:null,requestedAt:400})]});
    x.w('loanNew')();
    s.ok('plnOpenNew is called once and the old form is not opened',calls.length===1&&x.app.bodyHtml('hrm-modal-back')==='');
    const wk=mkApp({employees:[EMP('e1','Employee A')],page:'hrm-loans',session:WORKER,stubs:stub});
    wk.w('loanNew')();
    s.ok('a worker is refused before the hook (it is not called)',/Owners and Mustafa only/.test(lastToast(wk))&&calls.length===1);
    const mg=mkApp({employees:[EMP('e1','Employee A')],page:'hrm-loans',session:MANAGER,stubs:stub});
    mg.w('loanNew')();
    s.ok('Mustafa reaches the hook',calls.length===2);
    const old=mkApp({employees:[EMP('e1','Employee A')],page:'hrm-loans'});
    old.w('loanNew')();
    s.ok('without js/loans-policy.js the old form opens',/id="ln-emp"/.test(old.app.bodyHtml('hrm-modal-back')));
    let h=x.F.renderLoansPage();
    s.eq('with the hook: the tabs are Active, Pending, Completed, Paused, All',(h.match(/loanSetFilter\('(\w+)'\)/g)||[]).map(m=>m.slice(15,-2)).join(),'active,pending,completed,paused,all');
    s.eq('without it: the old four',(old.F.renderLoansPage().match(/loanSetFilter\('(\w+)'\)/g)||[]).map(m=>m.slice(15,-2)).join(),'active,completed,paused,all');
    s.ok('every card carries what plnCardExtraHTML returned',/data-id="L1">extra active/.test(h)&&/data-id="L2">extra pending/.test(h)&&/data-id="L3">extra rejected/.test(h));
    s.ok('the extra sits before the buttons of its card',h.indexOf('data-id="L1"')<h.indexOf("loanShowHistory('L1')"));
    s.ok('newest first: the pending request (requested 5000) leads the approved loan (1000), the old rejected one (400) last',h.indexOf('data-id="L2"')<h.indexOf('data-id="L1"')&&h.indexOf('data-id="L1"')<h.indexOf('data-id="L3"'));
    x.w('loanSetFilter')('pending');
    const body=x.app.bodyHtml('main-content')||'';
    s.ok('the Pending filter lists only the pending loan',x.F.document.getElementById('main-content').innerHTML.indexOf('data-id="L2"')>=0&&x.F.document.getElementById('main-content').innerHTML.indexOf('data-id="L1"')<0&&body===body);
    // a failing or odd extra never takes the card down
    for(const bad of [()=>{throw new Error('x');},()=>123,()=>undefined]){
      const b=mkApp({employees:[EMP('e1','Employee A')],page:'hrm-loans',stubs:{plnCardExtraHTML:bad},loans:[LOAN('L1','e1',10000,6000)]});
      const bh=b.F.renderLoansPage();
      s.ok('a card extra that throws or returns a non-string leaves the card intact',/loanShowHistory\('L1'\)/.test(bh)&&!/undefined|123/.test(bh.slice(bh.indexOf('loan-installment'),bh.indexOf('loanShowHistory'))));
    }
    s.ok('without js/loans-policy.js a card is exactly the old one (no extra)',!/pln-x/.test(old.F.renderLoansPage()));
    s.ok('window.loanSubmit opens with the DEPRECATED (Phase C) comment as its first line',/window\.loanSubmit=async function\(\)\{\n  \/\/ DEPRECATED \(Phase C\)/.test(src));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 5. THE POLICY ENGINE PAGE ═════════════
  s.section('policy engine page: the sections replace the paygrade table and the Phase B cards, with a fallback');
  try{
    const SECTION='<section id="ppe-sections"><input id="pol-payDayMonthly"><div>Grades</div></section>';
    const MARK=['payrollStartDate','attendanceCountsFrom','payDayMonthly','payDayFortnightlyFirst','payDayFortnightlySecond','payDayWeeklyWeekday'];
    const old=mkApp({page:'hrm-policy'});
    let h=old.F.renderPolicyEnginePage();
    s.ok('without js/policy-engine-c.js: today\'s page (paygrade table and every Phase B card)',/id="pg-P1-max"/.test(h)&&MARK.every(k=>h.indexOf('id="pol-'+k+'"')>=0)&&!/ppe-sections/.test(h));
    const calls=[];
    const mk=(over,page,session)=>mkApp({page:page||'hrm-policy',session:session,stubs:Object.assign({ppeSectionsHTML:()=>SECTION,ppeAfterRender:()=>{calls.push('after');}},over||{})});
    let x=mk();
    h=x.F.renderPolicyEnginePage();
    s.ok('with it: the sections are on the page',h.indexOf('ppe-sections')>=0);
    s.ok('...the old paygrade table is gone',!/id="pg-P1-max"|policySavePaygrades/.test(h));
    s.ok('...every Phase B key card is gone, so each id exists once (the sections own them)',MARK.every(k=>h.indexOf('id="pol-'+k+'"')<0||k==='payDayMonthly')&&(h.match(/id="pol-payDayMonthly"/g)||[]).length===1);
    s.ok('...the older policy cards and the change log stay',/id="pol-lateGraceMinutes"/.test(h)&&/id="pol-workingDaysPerMonth"/.test(h)&&/Recent Policy Changes/.test(h));
    s.ok('...the sections sit after the older cards and before the log',h.indexOf('pol-lateCutoffActive')<h.indexOf('ppe-sections')&&h.indexOf('ppe-sections')<h.indexOf('Recent Policy Changes'));
    s.eq('the replaced keys are exactly the six Phase B policy keys, all real POLICY_DEFS entries',x.run("_HRM_PPE_POLICY_KEYS.join()+'|'+_HRM_PPE_POLICY_KEYS.every(k=>POLICY_DEFS.some(d=>d.key===k))")  ,MARK.join()+'|true');
    await settle();
    s.eq('ppeAfterRender runs once after the render, on the policy page',calls.length,1);
    // not on another page, not when the sections did not draw
    calls.length=0;
    const other=mk({},'hrm-loans');other.F.renderPolicyEnginePage();await settle();
    s.eq('not called when the current page is not the Policy Engine',calls.length,0);
    const fb=mk({ppeSectionsHTML:()=>{throw new Error('boom');}});
    h=fb.F.renderPolicyEnginePage();await settle();
    s.ok('sections that throw: today\'s page, no afterRender',/id="pg-P1-max"/.test(h)&&MARK.every(k=>h.indexOf('id="pol-'+k+'"')>=0)&&calls.length===0);
    for(const empty of ['','   ',null,undefined,42]){
      const e2=mk({ppeSectionsHTML:()=>empty});h=e2.F.renderPolicyEnginePage();
      s.ok('sections that answer '+J(empty)+': today\'s page',/id="pg-P1-max"/.test(h)&&/id="pol-payrollStartDate"/.test(h));
    }
    // an afterRender that throws never reaches the caller
    const tw=mk({ppeAfterRender:()=>{throw new Error('late');}});
    let unhandled=null;const onUn=e=>{unhandled=e;};process.on('unhandledRejection',onUn);
    let threw=null;try{tw.F.renderPolicyEnginePage();}catch(e){threw=e;}
    await settle();process.removeListener('unhandledRejection',onUn);
    s.ok('an afterRender that throws is swallowed: the render returns and no rejection escapes',threw===null&&unhandled===null,String(unhandled&&unhandled.message||threw));
    // a manager still sees the read-only banner; the Request-a-change list still has every policy
    const mg=mk({},'hrm-policy',MANAGER);
    h=mg.F.renderPolicyEnginePage();
    s.ok('Mustafa: the Read-only banner and the sections',/Read-only/.test(h)&&/ppe-sections/.test(h)&&/policyRequestChange/.test(h));
    s.ok('the sections hook is called with no arguments (they read the policy themselves)',(()=>{let n=-1;const y=mk({ppeSectionsHTML:function(){n=arguments.length;return SECTION;}});y.F.renderPolicyEnginePage();return n===0;})());
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 5b. THE WORKER'S ESTIMATE no longer subtracts the retired flat purchasing figure (review note 5) ═════════════
  s.section('the estimate on the worker card and the manager cards: the flat purchasing figure is subtracted only while it is still taken');
  try{
    const E=(x)=>EMP('e1','Employee A',Object.assign({basicSalary:26000,loanMonthlyDeduction:1000,purchasingDeduction:2000,advanceBalance:500,username:'zed',k40UserId:'7'},x||{}));
    const CORE={pcoreComputeSlip:function(){}};
    // _hrmEstSalary (the manager's own estimate): 26000 - 0 absent - 500 advance - 1000 loan - (2000 purchasing unless retired)
    const noPol=mkApp({employees:[E()],session:OWNER});
    const withPol=mkApp({employees:[E()],session:OWNER,stubs:Object.assign({},PPOL,CORE)});
    s.eq('no deduction policy loaded (a build without the file): the old estimate, 26000 - 500 - 1000 - 2000 = 22500',noPol.run('_hrmEstSalary')(E(),{absent:0}),22500);
    s.eq('the deduction policy is loaded: purchasing is retired, 26000 - 500 - 1000 = 24500',withPol.run('_hrmEstSalary')(E(),{absent:0}),24500);
    s.eq('with no purchasing figure the two agree (24500)',noPol.run('_hrmEstSalary')(E({purchasingDeduction:0}),{absent:0})+','+withPol.run('_hrmEstSalary')(E({purchasingDeduction:0}),{absent:0}),'24500,24500');
    s.eq('the helper itself: false without the policy module, true with it (policy file alone is not enough: the core must be loaded too)',[noPol.run('_hrmFlatPurchasingRetired')(),withPol.run('_hrmFlatPurchasingRetired')(),mkApp({stubs:PPOL}).run('_hrmFlatPurchasingRetired')()].join(),'false,true,false');
    // the worker card (async): drive the real widget with the attendance reads stubbed
    for(const [label,x,want] of [['no policy module',null,'PKR 22,500'],['with the policy module',Object.assign({},PPOL,CORE),'PKR 24,500']]){
      const w=mkApp({employees:[E()],session:WORKER,stubs:x||undefined,globals:{}});
      w.F.session.employee=E();
      w.run('getMyAttendanceToday=async()=>null');w.run('getMyMonthSummary=async()=>({present:20,late:0,absent:0})');
      const el={};['wrk-att-dot','wrk-att-label','wrk-att-hours','wrk-m-present','wrk-m-late','wrk-m-absent','wrk-est-salary','wrk-est-breakdown','wrk-late-badges','wrk-advance-row','wrk-payslip-cue'].forEach(id=>{el[id]=w.app.el(id);});
      await w.run('_populateWorkerHRMWidget')();
      const txt=w.app.el('wrk-est-salary')&&w.app.el('wrk-est-salary').textContent;
      s.eq('worker card, '+label+': 26000 - advance 500 - loan 1000'+(want==='PKR 22,500'?' - purchasing 2000':'')+' = '+want,txt,want);
    }
  }catch(e){s.ok('estimate section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ 6. THE SOURCE: every Phase C name is guarded; no money maths moved ═════════════
  s.section('source scan: Phase C names are typeof-guarded, hrm.js does not compute deductions with them');
  try{
    const names=['ppeSectionsHTML','ppeAfterRender','plnOpenNew','plnCardExtraHTML','ppolTargetGrade','ppolPolicy'];
    names.forEach(n=>s.ok(n+' is guarded by typeof '+n+"…'function'",new RegExp("typeof "+n+"\\s*(?:===|!==)\\s*'function'").test(src)));
    const used=Array.from(new Set((src.match(/\b(?:ppol|ppe|pln)[A-Z]\w*/g)||[])));
    s.ok('the only Phase C names hrm.js mentions are the six hooks',used.slice().sort().join()===names.slice().sort().join(),used.join());
    s.ok('no money function of hrm.js mentions a Phase C name (allocation, installment, carry live in the new files)',!/ppolAllocate|ppolLoanPlan|ppolCarryIn|deductionPolicy/.test(src));
    s.ok('hrm.js still has no native prompt/confirm in the code this change added',!/Confirm and save[^\n]*confirm\(/.test(src));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};

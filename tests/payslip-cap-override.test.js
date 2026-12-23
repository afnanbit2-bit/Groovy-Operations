/* ───────────────────────────────────────────────────────────
   The owner's override of the payslip deduction cap on the MAIN APP payslip screen (js/payslip-screen.js, js/payroll-individual.js), over the REAL
   js/hrm.js, js/payroll-core.js, js/payroll-policy.js and the REAL writers, the in-memory Firestore of tests/hrm-fake-db.js and tests/ph-dom.js.
   Employee A: 26,000 a month, an advance of 9,000 and a loan of 20,000 at 6,000 a month, so the 50% cap (13,000) cuts the loan to 4,000.
   Held: the checkbox is for owners only and only where the cap cut something; it carries the live percent; a ticked box with no reason blocks
   Save draft, Approve and Recalculate; with a reason the slip is worked out uncapped and says "Cap overridden by owner: <reason>"; the reason is
   stored (deductionDetail.capOverride) and written to the activity log; Mustafa saving an owner's overridden draft keeps it but cannot set one;
   the Policy page's switch and percent (js/hrm.js POLICY_DEFS) validate, and the percent is disabled while the switch is Off; Off = uncapped slip.
   All people, ids and amounts are FAKE. Not proven: a real screen or phone, the live data. ─────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const SRC=path.join(ROOT,'js','payslip-screen.js');
const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const TODAY='2026-12-10';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const ADVISOR={uid:'u5',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'}];

// Employee A: monthly, 26000 a month, 26 working days (1000 a day), an advance of 5000 and a loan of 8000 at 1000 a month
const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:'user-'+id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'11',payCycle:'monthly',advanceBalance:5000,loanBalance:8000,loanMonthlyDeduction:1000,purchasingDeduction:0},x||{});
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||30);i++)await tick();};

// Nov 2026 punches for k40 '11': present every Mon-Sat except the days in `skip`
function novDays(skip){
  const days={};
  for(let d=1;d<=30;d++){
    const k='2026-11-'+String(d).padStart(2,'0');
    if(new Date(Date.UTC(2026,10,d)).getUTCDay()===0)continue;
    if((skip||[]).indexOf(k)>=0)continue;
    days[k]={'11':{p1:{time:'09:00',type:'in',timestamp:k+'T09:00:00'}}};
  }
  return days;
}

/* A fresh app: the real js/hrm.js + js/payroll-core.js (+ the file under test) over a fresh fake Firestore and RTDB.
   o.employees / o.slips / o.loans seed BOTH the database and the page's memory. o.policy adds policy keys. o.real loads the REAL
   js/payroll-individual.js; otherwise the four writers are spies (see stubWriters). */
function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[EMP('e1','Employee A')]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  const slips=clone(o.slips||[]);
  slips.forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
  const loans=clone(o.loans||[]);
  loans.forEach(l=>{seed['loans/'+l._id]=strip(l);});
  let x;
  const base=hrmAllow(()=>x.app.ctx.session.u);
  const db=makeDb(seed,{allow:(op,p)=>base(op,p)});
  const rt=makeRtdb(o.days||{},{failDays:o.failDays});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:Object.assign({},POLICY,o.policy||{}),allEmployees:emps,allPayrollRuns:[],
    allPayslips:slips.map(s=>Object.assign({},s,{_id:s._id||s.id})),allLoans:loans,allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null},
    confirm:()=>{throw new Error('the screen must not use a native dialog');},prompt:()=>{throw new Error('the screen must not use a native dialog');}
  },o.globals||{});
  const app=loadApp({files:['js/hrm.js','js/payroll-core.js','js/payroll-policy.js'],session:o.session||OWNER,currentPage:o.page||'dashboard',globals});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8'),app.ctx,{filename:'payroll-individual.js'});
  vm.runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'payslip-screen.js'});
  const dom=domkit.install(app.ctx);
  const F=app.ctx;
  const calls={print:[],save:[],approve:[],unapprove:[],paid:[]};
  F.window.downloadPayslipPDF=(a,b)=>{calls.print.push([a,b]);};
  x={app,F,db,rt,dom,calls,
    st:()=>app.run('_pslipState'),
    modal:()=>dom.find('hrm-modal-back'),
    byId:id=>dom.find(id),
    text:id=>{const n=dom.find(id);return n?n.textContent:null;},
    btn:act=>{const m=dom.find('hrm-modal-back');return m?dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')===act)[0]||null:null;},
    acts:()=>{const m=dom.find('hrm-modal-back');return m?dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')).map(n=>n.getAttribute('data-act')):[];},
    html:()=>{const m=dom.find('hrm-modal-back');return m?domkit.toHtml(m):'';},
    all:()=>{const m=dom.find('hrm-modal-back');return m?m.textContent:'';},
    open:async opts=>{const r=await F.pslipOpen(opts);await settle();return r;},
    click:async act=>{const b=x.btn(act);if(!b)throw new Error('no button '+act);dom.click(b);await settle();},
    type:async(id,v)=>{const n=dom.find(id);if(!n)throw new Error('no field '+id);n.value=String(v);dom.dispatch(n,'input');await settle(2);},
    money:n=>F._hrmFmtPKR(n),
    toasts:()=>app.state.toasts
  };
  return x;
}


module.exports=async function(){
  const s=suite('payslip-cap-override');
  const NOV='2026-11-01',ID='monthly_2026-11-01_e1';
  const BIGE=EMP('e1','Employee A',{advanceBalance:9000,loanBalance:20000,loanMonthlyDeduction:6000});
  const LOG=[];
  const mk=o=>mkApp(Object.assign({globals:{logActivity:async(a,d)=>{LOG.push(a+' '+d);}},policy:{attendanceCountsFrom:''},employees:[BIGE],real:true,
    loans:[{_id:'l1',employeeId:'e1',employeeName:'Employee A',status:'active',totalAmount:20000,remainingBalance:20000,monthlyDeduction:6000,paymentHistory:[]}]},o||{}));
  const tickBox=async(x,on)=>{const n=x.byId('pslip-cap-override');n.checked=!!on;x.dom.dispatch(n,'change');await settle(2);};
  const shown=x=>{const b=x.byId('pslip-cap-box');return !!b&&b.style.display!=='none';};
  const nets=x=>[x.text('ps-advance-sum'),x.text('ps-loan-sum'),x.text('ps-net')].join(' | ');

  s.section('the policy keys on the main app Policy page');
  try{
    const x=mk();
    const defs=x.app.run('POLICY_DEFS');
    const on=defs.find(d=>d.key==='deductionCapOn'),pct=defs.find(d=>d.key==='deductionCapPct');
    s.eq('the switch is a toggle, default On',[on.type,on.def].join(),'toggle,true');
    s.eq('the percent is a whole number 1 to 100, default 50, tied to the switch',[pct.type,pct.min,pct.max,pct.def,pct.disabledWhen].join(),'number,1,100,50,deductionCapOn');
    const parse=(d,v)=>x.F._policyParse(d,v);
    s.eq('percent: 1, 50, 100 accepted; 0, 101, 12.5, blank and text refused',['1','50','100','0','101','12.5','','abc'].map(v=>parse(pct,v).ok).join(),'true,true,true,false,false,false,false,false');
    s.eq('percent 40 is saved as the number 40; the switch Off as false',[parse(pct,'40').value,parse(on,'false').value].join(),'40,false');
    s.ok('no long dash in the new labels (house rule for copy)',!/[\u2014\u2013]/.test(on.label+on.desc+pct.label+pct.desc));
    const src=fs.readFileSync(path.join(ROOT,'js','hrm.js'),'utf8');
    s.ok('the cards render the percent disabled while the switch is Off and the switch re-enables it',/disabledWhen&&!_policyValue\(d\.disabledWhen\)/.test(src)&&/x\.disabledWhen==='\$\{d\.key\}'/.test(src));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('owner: the box shows on a capped slip with the live percent, and not on a slip the cap did not cut');
  try{
    const x=mk();
    await x.open({employeeId:'e1',periodStart:NOV});
    s.eq('capped: advance 9000, loan 4000, net 13000',nets(x),'Advance- '+x.money(9000)+' | Loan- '+x.money(4000)+' | '+x.money(13000));
    s.ok('the box is there, labelled with 50%',shown(x)&&/Override 50% cap \(owner only\)/.test(x.text('pslip-cap-label')||''),x.text('pslip-cap-label'));
    s.ok('the reason field is hidden until it is ticked',x.byId('pslip-cap-reason')&&x.byId('pslip-cap-reason').parentNode.style.display==='none');
    const y=mk({policy:{attendanceCountsFrom:'',deductionCapPct:40}});
    await y.open({employeeId:'e1',periodStart:NOV});
    s.ok('the percent in the label is the live policy (40)',/Override 40% cap/.test(y.text('pslip-cap-label')||''),y.text('pslip-cap-label'));
    const z=mk({employees:[EMP('e1','Employee A',{advanceBalance:2000,loanBalance:0,loanMonthlyDeduction:0})],loans:[]});
    await z.open({employeeId:'e1',periodStart:NOV});
    s.ok('a slip the cap did not cut: no box',!shown(z));
    const off=mk({policy:{attendanceCountsFrom:'',deductionCapOn:false}});
    await off.open({employeeId:'e1',periodStart:NOV});
    s.eq('switch Off: uncapped (advance 9000, loan 6000, net 11000) and no box',[nets(off),shown(off)].join(' / '),'Advance- '+off.money(9000)+' | Loan- '+off.money(6000)+' | '+off.money(11000)+' / false');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('non-owner (Mustafa): no box at all');
  try{
    const x=mk({session:MANAGER});
    await x.open({employeeId:'e1',periodStart:NOV});
    s.ok('no checkbox is built',x.byId('pslip-cap-override')===null&&x.byId('pslip-cap-box')===null);
    s.ok('the carry note is still shown',/Capped at 50% of pay/.test(x.text('ps-carry-note')||''));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('reason required, then the slip is uncapped, says so, and the reason is stored and logged');
  try{
    const x=mk();
    await x.open({employeeId:'e1',periodStart:NOV});
    await tickBox(x,true);
    s.ok('ticked: the reason field shows, Save draft, Approve and Recalculate are off',x.byId('pslip-cap-reason').parentNode.style.display!=='none'&&x.btn('save').disabled&&x.btn('approve').disabled&&x.btn('recalc').disabled);
    s.eq('the figures keep the cap until a reason is typed',nets(x),'Advance- '+x.money(9000)+' | Loan- '+x.money(4000)+' | '+x.money(13000));
    await x.click('save');
    s.ok('a click on Save changes nothing and says why',x.db.get('payslips/'+ID)===undefined&&/reason for lifting the cap/.test(x.text('pslip-msg')||''),x.text('pslip-msg'));
    await x.type('pslip-cap-reason','   ');
    s.ok('blank spaces are not a reason',x.btn('approve').disabled);
    await x.type('pslip-cap-reason','Medical emergency, owner approved');
    s.ok('with a reason the buttons come back',!x.btn('save').disabled&&!x.btn('approve').disabled&&!x.btn('recalc').disabled);
    s.eq('uncapped: advance 9000, loan 6000, net 11000',nets(x),'Advance- '+x.money(9000)+' | Loan- '+x.money(6000)+' | '+x.money(11000));
    s.ok('the slip says "Cap overridden by owner: <reason>"',/Cap overridden by owner: Medical emergency, owner approved/.test(x.text('ps-cap-override')||''),x.text('ps-cap-override'));
    await x.click('save');
    const d=x.db.get('payslips/'+ID);
    s.ok('stored: draft, loan 6000, deductionDetail.capOverride.reason',!!d&&d.status==='draft'&&d.loanDeduction===6000&&d.deductionDetail.capOverride&&d.deductionDetail.capOverride.reason==='Medical emergency, owner approved',J(d&&d.deductionDetail&&d.deductionDetail.capOverride));
    s.ok('the cap record says not applied, nothing cut',d.deductionDetail.cap&&d.deductionDetail.cap.applied===false&&d.deductionDetail.cap.cutAmount===0);
    s.ok('the activity log carries the override and its reason',LOG.some(a=>/^Payslip updated .*deduction cap overridden by owner: Medical emergency, owner approved/.test(a)),LOG.join(' | ').slice(0,300));
    s.ok('reopened, the box is ticked with the stored reason',x.byId('pslip-cap-override').checked===true&&x.byId('pslip-cap-reason').value==='Medical emergency, owner approved');
    await x.click('recalc');
    s.eq('Recalculate keeps the override',nets(x),'Advance- '+x.money(9000)+' | Loan- '+x.money(6000)+' | '+x.money(11000));
    await tickBox(x,false);
    s.eq('unticked: back to the cap',nets(x),'Advance- '+x.money(9000)+' | Loan- '+x.money(4000)+' | '+x.money(13000));
    await x.click('save');
    const d2=x.db.get('payslips/'+ID);
    s.ok('saved without the override: capped again and no capOverride on the slip',d2.loanDeduction===4000&&d2.deductionDetail.capOverride===undefined);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Approve carries the override; Mustafa keeps it on a draft but cannot set a new one');
  try{
    const x=mk();
    await x.open({employeeId:'e1',periodStart:NOV});
    await tickBox(x,true);await x.type('pslip-cap-reason','Owner approved');
    await x.click('approve');
    const d=x.db.get('payslips/'+ID);
    s.ok('approved with the override stored',!!d&&d.status==='approved'&&d.loanDeduction===6000&&d.deductionDetail.capOverride.reason==='Owner approved',J(d&&[d.status,d.loanDeduction]));
    const m=mk({session:MANAGER});
    await m.open({employeeId:'e1',periodStart:NOV});
    s.ok('Mustafa on a fresh slip has no box',m.byId('pslip-cap-override')===null);
    // the writer itself: only an owner sets an override
    const w=mk({session:MANAGER});
    const r=await w.F.pindSaveSlip('e1',NOV,{capOverride:{on:true,reason:'I say so'}},{cycle:'monthly'});
    s.ok('the writer refuses a manager setting an override',r.ok===false&&r.code==='forbidden'&&/Only an owner/.test(r.message)&&w.db.get('payslips/'+ID)===undefined,J(r));
    const o=mk();
    const r2=await o.F.pindSaveSlip('e1',NOV,{capOverride:{on:true,reason:'Owner reason'}},{cycle:'monthly'});
    s.ok('the same call by an owner is saved',r2.ok===true&&o.db.get('payslips/'+ID).deductionDetail.capOverride.reason==='Owner reason');
    const keep=mk({session:MANAGER,slips:[Object.assign({},o.db.get('payslips/'+ID),{_id:ID})]});
    const r3=await keep.F.pindSaveSlip('e1',NOV,{capOverride:{on:true,reason:'Owner reason'}},{cycle:'monthly'});
    s.ok('Mustafa saving that owner draft with the same reason is allowed (the stored override stays)',r3.ok===true&&keep.db.get('payslips/'+ID).deductionDetail.capOverride.reason==='Owner reason',r3.code);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the file\'s own shape');
  const code=fs.readFileSync(SRC,'utf8');
  s.ok('no long dash in the new on-screen copy',!/Override[^\n]*[\u2014\u2013]|Cap overridden[^\n]*[\u2014\u2013]/.test(code));
  s.ok('no native dialog added',!/\b(confirm|prompt|alert)\s*\(/.test(code));
  return s;
};

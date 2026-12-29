/* ───────────────────────────────────────────────────────────
   Payroll Phase C, Policy Engine sections and the re-grade tool (Dec 2026): js/policy-engine-c.js.
   What this drives: the REAL js/payroll-policy.js (the pure core), the REAL js/hrm.js (the page that hosts the sections) and the REAL
   js/policy-engine-c.js, over the in-memory Firestore of tests/hrm-fake-db.js (real batches, an optimistic transaction with retries, an
   all-or-nothing commit, a refusal that rolls the whole transaction back). The rules of the touched collections are simulated by path +
   user (owners write policies, the ladder copy and the log; employees owners + managers). Everything is FAKE: people, ids, amounts.
   Clock: Thursday 2026-12-10, 13:00 in Pakistan.

   Held here: owners only write; Mustafa sees the screen read-only; a preview lists who moves with the effects on loan limit, cap and
   discount; an apply re-reads employees and policy from the SERVER, refuses when the previewed plan is stale (a salary changed, the
   bands moved, a person changed between the read and the commit), writes the grades + policy + log rows in ONE transaction, never writes
   a salary / loan / payslip, never deletes, logs grades only (no salary figure), is idempotent, syncs the staff directory only AFTER the
   commit (a failed sync never rolls back), refuses out loud when offline or on an offline-copy answer, and the discount ladder is saved
   together with its copy for Phase D in the same transaction.
   To run it against a scratch copy of the module with one guard removed: PPE_FILE=<path> node tests/run.js policy-engine-c

   Not proven: real Firestore / SDK behaviour (transaction contention, the rules text itself — see tests/rules-emulator-hrm.js), a real screen.
   ─────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,fixedDate,hrmAllow,clone,DENIED}=require('./hrm-fake-db');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,10,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const PPE_FILE=()=>process.env.PPE_FILE?path.relative(ROOT,path.resolve(process.env.PPE_FILE)):'js/policy-engine-c.js';

const PAYGRADES=()=>({
  P1:{label:'P1',salaryMin:0,salaryMax:35000,incrementPercent:8,active:false},
  P2:{label:'P2',salaryMin:35001,salaryMax:50000,incrementPercent:10,active:false},
  P3:{label:'P3',salaryMin:50001,salaryMax:70000,incrementPercent:12,active:false},
  P4:{label:'P4',salaryMin:70001,salaryMax:100000,incrementPercent:15,active:false},
  P5:{label:'P5',salaryMin:100001,salaryMax:999999,incrementPercent:20,active:false}
});
const POLICY=()=>({workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,
  payrollStartDate:'2026-11-01',attendanceCountsFrom:'',payDayMonthly:5,payDayFortnightlyFirst:15,payDayFortnightlySecond:5,payDayWeeklyWeekday:2,
  autoIncrementActive:false,lateCutoffActive:true,paygrades:PAYGRADES(),lastUpdatedBy:'seed',lastUpdatedAt:1});
const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},x||{});
const strip=x=>{const c=clone(x);delete c._id;return c;};
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<8;i++)await tick();};

// the people of most tests. Under the bands as stored (P1 up to 35,000) everyone is in the right grade; raising P1's top to 40,000 moves A only.
const PEOPLE=()=>[
  EMP('eA','Employee A',{basicSalary:38000,paygrade:'P2'}),
  EMP('eB','Employee B',{basicSalary:30000,paygrade:'P1'}),
  EMP('eC','Employee C',{basicSalary:120000,paygrade:'P5'}),
  EMP('eD','Employee D',{basicSalary:0,paygrade:'P5'}),                       // an owner: no basic, keeps the stored grade
  EMP('eE','Employee E',{basicSalary:38000,paygrade:'P2',status:'inactive'}),  // inactive: never touched
  EMP('eF','Employee F',{payType:'piece',basicSalary:0,paygrade:'P3'})         // piece-rate, no reference income yet: keeps the stored grade
];

function mkApp(o){
  o=o||{};
  const emps=clone(o.employees||PEOPLE());
  const seed={};
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.loans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
  seed['payslips/slip1']={employeeId:'eA',status:'paid',netPayable:111};
  seed['advance_requests/adv1']={employeeId:'eA',amount:5};
  const pol=o.policyDoc||POLICY();
  seed['hrm_policies/main']=clone(pol);
  if(o.discounts)seed['hrm_discounts/current']=clone(o.discounts);
  const user=()=>app.ctx.session.u;
  const base=hrmAllow(user);
  const deny=o.deny||[];
  const allow=(op,p)=>{
    if(deny.some(d=>p.indexOf(d)===0))return false;
    const col=p.split('/')[0],owner=['afnan','ammar'].includes(user());
    if(col==='hrm_policies')return op==='update'||op==='delete'?owner:true;
    if(col==='hrm_discounts'||col==='policy_change_log')return owner;
    return base(op,p);
  };
  const db=makeDb(seed,{allow});
  const rec={activity:[],sync:[],reads:[]};
  const api=Object.assign({},db.api,{
    getDocs:async q=>{rec.reads.push(q.path);const r=await db.api.getDocs(q);if(o.afterEmployeesRead&&q.path==='employees')o.afterEmployeesRead(db);return r;},
    getDoc:async r=>{rec.reads.push(r.path);return db.api.getDoc(r);}
  });
  const globals=Object.assign({},api,{
    Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(pol),allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:clone(o.loans||[]),allAdvances:[],allIncrementLogs:[],
    allPolicyChanges:[],allHRMNotifs:[],monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    _payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',_loanFilter:'all',_advTab:'all',
    logActivity:async(a,d)=>{rec.activity.push([a,d]);},
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  if(o.sync==='ok')globals.sdSync=async(id,emp)=>{rec.sync.push({id,emp:clone(emp),dbGrade:(db.get('employees/'+id)||{}).paygrade});return{ok:true};};
  if(o.sync==='fail')globals.sdSync=async(id,emp)=>{rec.sync.push({id,emp:clone(emp)});return{ok:false,code:'write-failed',error:'nope'};};
  if(o.sync==='throw')globals.sdSync=async()=>{throw new Error('boom');};
  const files=['js/payroll-policy.js','js/hrm.js'].concat(o.sdFile?['js/staff-directory.js']:[]).concat(o.noModule?[]:[PPE_FILE()]);
  if(o.noPolicy)files.shift();
  const app=loadApp({files,session:o.session||OWNER,currentPage:'hrm-policy',globals});
  const x={app,db,rec,F:app.ctx,w:n=>app.ctx.window[n],run:c=>app.run(c),f:n=>app.ctx[n]};
  x.set=(id,v)=>{app.el(id).value=v;};
  x.toast=()=>app.state.toasts[app.state.toasts.length-1]||'';
  x.reads=()=>rec.reads.length+db.log.attempts;
  x.html=()=>x.f('ppeSectionsHTML')();
  x.modal=()=>app.bodyHtml('hrm-modal-back');
  return x;
}
const countOf=(s,re)=>(s.match(re)||[]).length;
const writesAt=(db,p)=>db.log.writes.filter(w=>w.path===p||w.path.indexOf(p)===0);
const logRows=db=>db.ids('policy_change_log').map(i=>db.get('policy_change_log/'+i));
// the loan inputs as they stand (the defaults), then `over`
function setLoanInputs(x,over){
  const lt=JSON.parse(x.run('JSON.stringify(ppolPolicy(hrmPolicies).loanTable)')),lr=JSON.parse(x.run('JSON.stringify(ppolPolicy(hrmPolicies).loanRules)'));
  ['P1','P2','P3','P4','P5'].forEach(g=>['maxMultiple','maxMonths','maxInstallmentPct','minServiceMonths'].forEach(k=>x.set('ppe-lt-'+g+'-'+k,String(lt[g][k]))));
  x.set('ppe-lr-one',String(lr.oneActive));x.set('ppe-lr-cool',String(lr.coolOffDays));x.set('ppe-lr-int',String(lr.interestPct));
  Object.keys(over||{}).forEach(k=>x.set(k,over[k]));
}
function setBandInputs(x,over){
  const pg=PAYGRADES();
  ['P1','P2','P3','P4'].forEach(g=>x.set('ppe-band-'+g,String(pg[g].salaryMax)));
  ['P1','P2','P3','P4','P5'].forEach(g=>{x.set('ppe-inc-'+g,String(pg[g].incrementPercent));x.set('ppe-act-'+g,String(pg[g].active));});
  Object.keys(over||{}).forEach(k=>x.set(k,over[k]));
}
const GRADE_OF=(x,id)=>(x.db.get('employees/'+id)||{}).paygrade;

module.exports=async function(){
  const s=suite('policy-engine-c');
  const src=fs.readFileSync(path.join(ROOT,PPE_FILE()),'utf8');

  // ═════════════ 1. THE SECTIONS ═════════════
  s.section('sections: the five blocks, drawn from memory, writing nothing');
  try{
    const x=mkApp();
    const h=x.html();
    s.ok('ppeSectionsHTML returns the sections (one root)',typeof h==='string'&&countOf(h,/id="ppe-root"/g)===1);
    s.ok('all five sections are present',['ppe-sec-grades','ppe-sec-loans','ppe-sec-deductions','ppe-sec-discounts','ppe-sec-pay'].every(i=>h.indexOf('id="'+i+'"')>=0));
    s.ok('the band editor: up-to inputs for P1-P4 hold the stored maxes, P5 is "and above"',
      ['35000','50000','70000','100000'].every((v,i)=>h.indexOf('id="ppe-band-P'+(i+1)+'" value="'+v+'"')>=0)&&!/id="ppe-band-P5"/.test(h)&&/and above/.test(h));
    s.ok('the loan table has 20 inputs holding the decided table (P3: 2 x, 12 months, 20 %, 6 months)',
      countOf(h,/id="ppe-lt-P[1-5]-/g)===20&&/id="ppe-lt-P3-maxMultiple" value="2"/.test(h)&&/id="ppe-lt-P3-maxMonths" value="12"/.test(h)&&/id="ppe-lt-P5-minServiceMonths" value="0"/.test(h));
    s.ok('the loan rules: one active ON, 30 days, 0 interest',/id="ppe-lr-one"[^>]*><option value="true" selected/.test(h)&&/id="ppe-lr-cool" value="30"/.test(h)&&/id="ppe-lr-int" value="0"/.test(h));
    s.ok('the deduction order lists advance, loan, purchases in that order',/Advance<\/span>[\s\S]*Loan installment<\/span>[\s\S]*Purchases<\/span>/.test(h)&&countOf(h,/class="ppe-order-row"/g)===3);
    s.ok('the discount ladder holds 10 / 15 / 20 / 25 / 25',['10','15','20','25','25'].every((v,i)=>h.indexOf('id="ppe-dl-P'+(i+1)+'" value="'+v+'"')>=0));
    s.ok('Pay & attendance keeps the ids pol-<key> once each and Save = window.policySave(key)',
      ['payrollStartDate','attendanceCountsFrom','payDayMonthly','payDayFortnightlyFirst','payDayFortnightlySecond','payDayWeeklyWeekday'].every(k=>countOf(h,new RegExp('id="pol-'+k+'"','g'))===1&&h.indexOf("window.policySave('"+k+"')")>=0));
    s.ok('the policy has no discount ladder / loan table stored: the decided defaults show and there is no "invalid" warning',!/not valid/.test(h));
    s.ok('the first-run banner is shown (no regradeLastRunAt) with the owner button',/id="ppe-firstrun"/.test(h)&&/ppeRegradeFirstRun/.test(h));
    s.eq('drawing the sections wrote nothing and read nothing',x.db.log.plain.length+x.db.log.commits+x.reads(),0);

    // the page that hosts them
    const page=x.f('renderPolicyEnginePage')();
    s.ok('hrm.js renders the sections in place of the old paygrade table',page.indexOf('id="ppe-root"')>=0&&!/pg-P1-min/.test(page)&&!/policySavePaygrades/.test(page));
    s.ok('the older cards still draw (Working Days) and the Phase B keys are drawn ONCE (no duplicate input ids)',
      /id="pol-workingDaysPerMonth"/.test(page)&&countOf(page,/id="pol-payDayMonthly"/g)===1&&countOf(page,/id="pol-attendanceCountsFrom"/g)===1);
    // the owner-only banner on the host page is absent for owners; Mustafa's below
    // a missing policy module: the host page falls back to the older page
    const y=mkApp({noPolicy:true,noModule:false});
    s.eq('without js/payroll-policy.js the sections return nothing (the host page falls back)',y.html(),'');
    s.ok('and the host page then shows the older paygrade table',/pg-P1-min/.test(y.f('renderPolicyEnginePage')()));
    const z=mkApp({noModule:true});
    s.ok('without js/policy-engine-c.js the host page is the older page',/pg-P1-min/.test(z.f('renderPolicyEnginePage')())&&countOf(z.f('renderPolicyEnginePage')(),/id="pol-payDayMonthly"/g)===1);

    // the first-run banner goes once a check was recorded; the last-run line replaces it
    const doc2=POLICY();doc2.regradeLastRunAt=NOW-3600000;doc2.regradeLastRunBy='afnan';
    const w=mkApp({policyDoc:doc2});
    s.ok('after a recorded check the banner is gone and the last check is named',!/id="ppe-firstrun"/.test(w.html())&&/id="ppe-lastrun"/.test(w.html())&&/by afnan/.test(w.html()));
    // invalid stored bands are said on screen, defaults shown
    const badDoc=POLICY();badDoc.paygrades.P2.salaryMax=30000;
    s.ok('stored bands that do not rise are said out loud and the decided bands show',/not valid \(they must rise/.test(mkApp({policyDoc:badDoc}).html())&&/id="ppe-band-P2" value="50000"/.test(mkApp({policyDoc:badDoc}).html()));
    const badLoan=POLICY();badLoan.loanTable={P1:{}};
    s.ok('an invalid stored loan table is named and the defaults show',/stored policies are not valid[^<]*loanTable/.test(mkApp({policyDoc:badLoan}).html()));
  }catch(e){s.ok('sections: no throw',false,String(e&&e.stack||e));}

  s.section('sections: Mustafa reads the same screen, read-only');
  try{
    const x=mkApp({session:MANAGER});
    const h=x.html();
    s.ok('no Save / Preview / Re-grade buttons at all (no handler of the module and no policySave in the markup)',countOf(h,/window\.ppe/g)===0||/oninput="window\.ppeBandsInput\(\)"/.test(h)&&countOf(h.replace(/oninput="window\.ppeBandsInput\(\)"/g,''),/window\.ppe/g)===0);
    s.ok('no policySave button',h.indexOf('window.policySave')<0);
    const inputs=countOf(h,/<(input|select)\b/g),disabled=countOf(h,/<(input|select)\b[^>]*\bdisabled\b/g);
    s.ok('every input and select is disabled ('+disabled+' of '+inputs+')',inputs>0&&inputs===disabled,inputs+'/'+disabled);
    s.ok('the first-run banner tells him an owner has to do it, without a button',/An owner needs to run the first re-grade/.test(h)&&!/ppeRegradeFirstRun/.test(h));
    s.ok('the flat-purchasing list (owners only) is not shown to him',!/id="ppe-flat"/.test(mkApp({session:MANAGER,employees:[EMP('eA','Employee A',{purchasingDeduction:700})]}).html()));
    // every entry point refuses him
    const R=await x.f('ppeSavePolicy')('discountLadder',{P1:1,P2:2,P3:3,P4:4,P5:5},'r');
    s.ok('ppeSavePolicy: forbidden, and not even a read was started',R.ok===false&&R.code==='forbidden'&&x.reads()===0&&x.db.log.writes.length===0,J(R));
    const P=x.f('ppeRegradePreview')(null,'manual');
    s.ok('ppeRegradePreview: forbidden',P.ok===false&&P.code==='forbidden');
    const A=await x.f('ppeRegradeApply')({plan:{rows:[],signature:'x',ppeBase:{}},polNew:null,reason:'r',trigger:'manual'});
    s.ok('ppeRegradeApply: forbidden and nothing read or written',A.ok===false&&A.code==='forbidden'&&x.reads()===0&&x.db.log.writes.length===0&&x.db.log.plain.length===0,J(A));
    const B=await x.f('ppePublishDiscounts')();
    s.ok('ppePublishDiscounts: forbidden',B.ok===false&&B.code==='forbidden');
    x.w('ppeLoansSave')();x.w('ppeDiscountSave')();x.w('ppeOrderSave')();x.w('ppeBandsPreview')();x.w('ppeRegradeFirstRun')();
    s.ok('every window handler refuses him with a toast and opens no modal',x.app.state.body.length===0&&/Owners only/.test(x.toast()));
    x.w('ppeOrderStep')('loan',-1);
    s.ok('he cannot re-order the deductions either (no working copy appears)',x.run('_ppeOrderWork')===null);
    const w2=mkApp({session:OWNER2});
    s.ok('the second owner (ammar) has the editing controls',/window\.ppeBandsPreview/.test(w2.html()));
  }catch(e){s.ok('mustafa: no throw',false,String(e&&e.stack||e));}

  s.section('sections: the flat purchasing list and hostile names');
  try{
    const evil='<img src=x onerror=1>';
    const x=mkApp({employees:[EMP('eA','Employee A',{purchasingDeduction:700}),EMP('eB',evil,{purchasingDeduction:1200}),EMP('eC','Employee C',{purchasingDeduction:0}),
      EMP('eD','Employee D',{purchasingDeduction:900,status:'inactive'})]});
    const h=x.html();
    const list=(h.match(/id="ppe-flat"[\s\S]*?<\/ul>/)||[''])[0];
    s.ok('owners see the people with a stored flat figure, active only, nobody with 0',/Employee A · PKR 700/.test(list)&&/PKR 1,200/.test(list)&&!/Employee C/.test(list)&&!/Employee D/.test(list));
    s.ok('a hostile name is escaped, never markup',list.indexOf(evil)<0&&list.indexOf('&lt;img src=x onerror=1&gt;')>=0);
    s.ok('the list says the flat figure is no longer deducted',/no longer deducts it/.test(list.replace(/<[^>]+>/g,'')+h));
    s.ok('nobody with a figure = no list at all',!/id="ppe-flat"/.test(mkApp().html()));
  }catch(e){s.ok('flat list: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 2. THE DISCOUNT COPY CHECK (after render) ═════════════
  s.section('ppeAfterRender: the published discount copy');
  try{
    const x=mkApp();
    await x.f('ppeAfterRender')();
    s.ok('no copy yet: the line says so and the Publish button is shown',/has not been published/.test(x.app.el('ppe-disc-mirror').textContent)&&x.app.el('ppe-disc-publish').hidden===false);
    const y=mkApp({discounts:{ladder:{P1:10,P2:15,P3:20,P4:25,P5:25},updatedAt:1,updatedBy:'afnan'}});
    await y.f('ppeAfterRender')();
    s.ok('a matching copy: said, and the button stays hidden',/matches this ladder/.test(y.app.el('ppe-disc-mirror').textContent)&&y.app.el('ppe-disc-publish').hidden===true);
    const z=mkApp({discounts:{ladder:{P1:10,P2:15,P3:20,P4:25,P5:30},updatedAt:1,updatedBy:'afnan'}});
    await z.f('ppeAfterRender')();
    s.ok('a copy that differs: out of date, button shown',/out of date/.test(z.app.el('ppe-disc-mirror').textContent)&&z.app.el('ppe-disc-publish').hidden===false);
    const m=mkApp({session:MANAGER});
    await m.f('ppeAfterRender')();
    s.eq('Mustafa: no read at all',m.reads()+m.db.log.plain.length,0);
    // the host page schedules it after a render
    const h=mkApp();
    h.f('renderPolicyEnginePage')();await settle();
    s.ok('renderPolicyEnginePage schedules ppeAfterRender once the page is on screen',/has not been published/.test(h.app.el('ppe-disc-mirror').textContent));
    const t=mkApp({globals:{getDoc:async()=>{throw new Error('offline')}}});
    await t.f('ppeAfterRender')();
    s.ok('a failed read is said, and never throws',/could not be checked/.test(t.app.el('ppe-disc-mirror').textContent));
  }catch(e){s.ok('after render: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 3. POLICY SAVES ═════════════
  s.section('loan policy: diff, reason, one transaction, one log row per changed key');
  try{
    const x=mkApp();
    setLoanInputs(x,{'ppe-lt-P2-maxMonths':'10'});
    x.w('ppeLoansSave')();
    const m=x.modal();
    s.ok('the modal shows the diff old → new for the one cell that changed',/P2 max months: 9 → 10/.test(m)&&countOf(m,/<li>/g)===1,m.replace(/<[^>]+>/g,' ').slice(0,200));
    s.eq('nothing is written while the modal is open',x.db.log.writes.length+x.db.log.plain.length,0);
    s.ok('the Save button of the modal calls ppeKeysGo',/ppeKeysGo/.test(m));
    x.set('ppe-reason','   ');
    await x.w('ppeKeysGo')();
    s.ok('an empty reason is refused with a toast and the modal stays',/reason is required/i.test(x.toast())&&x.db.log.writes.length===0&&x.modal()!=='');
    x.set('ppe-reason','Raise  the P2   months');
    await x.w('ppeKeysGo')();await settle();
    const doc=x.db.get('hrm_policies/main');
    s.eq('stored: P2 max months is 10',doc.loanTable.P2.maxMonths,10);
    s.ok('the other cells are the decided table (P1 1x/6/20/6, P5 3x/12/25/0)',doc.loanTable.P1.maxMultiple===1&&doc.loanTable.P1.maxMonths===6&&doc.loanTable.P5.minServiceMonths===0&&doc.loanTable.P5.maxInstallmentPct===25);
    s.ok('loanRules was unchanged, so it was not written',!('loanRules' in doc));
    const rows=logRows(x.db);
    s.ok('ONE log row, for loanTable, with old and new, the collapsed reason, who, when',rows.length===1&&rows[0].policyKey==='loanTable'&&rows[0].oldValue.P2.maxMonths===9&&rows[0].newValue.P2.maxMonths===10&&rows[0].reason==='Raise the P2 months'&&rows[0].changedBy==='Owner One'&&rows[0].changedAt===NOW,J(rows));
    const commits=new Set(x.db.log.writes.map(w=>w.commit));
    s.ok('the policy update and the log row landed in ONE transaction commit',commits.size===1&&x.db.log.txCommits===1&&x.db.log.writes.some(w=>w.path==='hrm_policies/main')&&x.db.log.writes.some(w=>w.path.indexOf('policy_change_log/')===0),J([...commits]));
    s.ok('lastUpdatedBy / At moved',doc.lastUpdatedBy==='Owner One'&&doc.lastUpdatedAt===NOW);
    s.ok('memory follows: hrmPolicies and the change list',x.F.hrmPolicies.loanTable.P2.maxMonths===10&&x.F.allPolicyChanges.length===1&&x.F.allPolicyChanges[0].policyKey==='loanTable');
    s.ok('a toast says it was saved, the modal is closed, activity logged',/Policy saved/.test(x.toast())&&x.modal()===''&&x.rec.activity.some(a=>a[0]==='Policy changed'&&/loanTable/.test(a[1])));
    s.eq('everyone is notified once (the same notice _persistPolicyChange sends)',x.db.ids('hrm_notifications').length,1);
    s.ok('the notice text names the key and the reason',/loanTable changed from/.test(x.db.get('hrm_notifications/'+x.db.ids('hrm_notifications')[0]).message)&&/Raise the P2 months/.test(x.db.get('hrm_notifications/'+x.db.ids('hrm_notifications')[0]).message));
    s.ok('no salary, loan, payslip or advance was touched, and nothing was deleted',!x.db.log.writes.some(w=>/^(employees|loans|payslips|advance_requests)\//.test(w.path))&&!x.db.log.writes.some(w=>w.op==='delete')&&!x.db.log.plain.some(w=>w.op==='delete'));
  }catch(e){s.ok('loan policy: no throw',false,String(e&&e.stack||e));}

  s.section('loan policy: validation, rules key, no change');
  try{
    const x=mkApp();
    setLoanInputs(x,{'ppe-lt-P1-maxMonths':'0'});
    x.w('ppeLoansSave')();
    s.ok('a value out of range is refused with the reason in words, no modal',/P1 maximum months must be a whole number from 1 to 60/.test(x.toast())&&x.modal()==='');
    setLoanInputs(x,{'ppe-lt-P1-maxMultiple':'1.55'});
    x.w('ppeLoansSave')();
    s.ok('a multiple that is not a step of 0.1 is refused',/maximum multiple/.test(x.toast())&&x.modal()==='');
    setLoanInputs(x,{'ppe-lr-int':'abc'});
    x.w('ppeLoansSave')();
    s.ok('text in a number box is refused',/Interest must be/.test(x.toast())&&x.modal()==='');
    setLoanInputs(x,{});
    x.w('ppeLoansSave')();
    s.ok('no change at all: a toast, no modal',/No change/.test(x.toast())&&x.modal()==='');
    setLoanInputs(x,{'ppe-lr-one':'false','ppe-lr-cool':'45','ppe-lr-int':'2.5'});
    x.w('ppeLoansSave')();
    const m=x.modal();
    s.ok('the rules diff reads: one active ON → OFF, wait 30 → 45, interest 0 → 2.5',/One active loan: ON → OFF/.test(m)&&/Wait after a loan \(days\): 30 → 45/.test(m)&&/Interest %: 0 → 2.5/.test(m));
    x.set('ppe-reason','Rules');
    await x.w('ppeKeysGo')();await settle();
    const d=x.db.get('hrm_policies/main');
    s.ok('loanRules stored whole: {oneActive:false,coolOffDays:45,interestPct:2.5}',J(d.loanRules)===J({oneActive:false,coolOffDays:45,interestPct:2.5})&&!('loanTable' in d));
    s.ok('the log row is for loanRules',logRows(x.db).length===1&&logRows(x.db)[0].policyKey==='loanRules');
    // both keys at once = two rows, ONE commit
    const y=mkApp();
    setLoanInputs(y,{'ppe-lt-P4-maxMonths':'18','ppe-lr-cool':'60'});
    y.w('ppeLoansSave')();y.set('ppe-reason','Both');
    await y.w('ppeKeysGo')();await settle();
    s.ok('two changed keys = two log rows in the same single commit',logRows(y.db).map(r=>r.policyKey).sort().join()==='loanRules,loanTable'&&new Set(y.db.log.writes.map(w=>w.commit)).size===1);
  }catch(e){s.ok('loan validation: no throw',false,String(e&&e.stack||e));}

  s.section('ppeSavePolicy: gates and refusals');
  try{
    const v={P1:11,P2:15,P3:20,P4:25,P5:25};
    const x=mkApp();
    let r=await x.f('ppeSavePolicy')('paygrades',PAYGRADES(),'r');
    s.ok('paygrades cannot be saved here (a band save goes through the re-grade preview)',r.ok===false&&r.code==='invalid'&&x.reads()===0,J(r));
    r=await x.f('ppeSavePolicy')('nonsense',v,'r');
    s.ok('an unknown key is refused',r.ok===false&&r.code==='invalid');
    const dd=mkApp();
    r=await dd.f('ppeSavePolicy')('discountLadder',{P1:'11',P2:'15',P3:'20',P4:'25',P5:'25'},'digits as text');
    s.ok('a direct call with the numbers as digit text stores WHOLE NUMBERS (the validated value, never the raw one)',r.ok===true&&dd.db.get('hrm_policies/main').discountLadder.P1===11&&typeof dd.db.get('hrm_policies/main').discountLadder.P1==='number'&&dd.db.get('hrm_discounts/current').ladder.P1===11,J(r));
    r=await x.f('ppeSavePolicy')('discountLadder',v,'');
    s.ok('no reason: refused before any read',r.ok===false&&r.code==='reason'&&x.reads()===0,J(r));
    r=await x.f('ppeSavePolicy')('discountLadder',v,'x'.repeat(301));
    s.ok('a reason over 300 characters is refused',r.ok===false&&r.code==='reason');
    r=await x.f('ppeSavePolicy')('discountLadder',Object.assign({},v,{P3:101}),'r');
    s.ok('a ladder percent over 100 is refused with the words',r.ok===false&&r.code==='invalid'&&/P3 discount/.test(r.error)&&x.reads()===0,J(r));
    r=await x.f('ppeSavePolicy')('discountLadder',{P1:10,P2:15,P3:20,P4:25,P5:25},'same');
    s.ok('the value the policy already holds: nochange, nothing written',r.ok===false&&r.code==='nochange'&&x.db.log.writes.length===0&&x.db.log.commits===0,J(r));
    r=await x.f('ppeSavePolicy')('discountLadder',v,'stale',{expectOld:J({P1:10,P2:15,P3:20,P4:25,P5:99})});
    s.ok('the old value the person saw no longer holds: stale, nothing written',r.ok===false&&r.code==='stale'&&x.db.log.writes.length===0,J(r));
    // offline
    const o=mkApp({globals:{navigator:{onLine:false}}});
    r=await o.f('ppeSavePolicy')('discountLadder',v,'r');
    s.ok('offline: refused out loud before any read, nothing written',r.ok===false&&r.code==='offline'&&/offline/i.test(r.error)&&o.reads()===0&&o.db.log.writes.length===0,J(r));
    // a missing policy document
    const mx=mkApp();mx.db.docs.delete('hrm_policies/main');
    r=await mx.f('ppeSavePolicy')('discountLadder',v,'r');
    s.ok('no policy document: refused as missing, nothing created',r.ok===false&&r.code==='missing'&&mx.db.docs.has('hrm_policies/main')===false&&mx.db.docs.has('hrm_discounts/current')===false,J(r));
    // a double press
    const d=mkApp();
    const both=await Promise.all([d.f('ppeSavePolicy')('discountLadder',v,'first'),d.f('ppeSavePolicy')('discountLadder',v,'second')]);
    s.ok('two presses at once: one saves, one is refused as busy, one commit',both.filter(q=>q.ok).length===1&&both.filter(q=>q.code==='busy').length===1&&d.db.log.txCommits===1,J(both));
    r=await d.f('ppeSavePolicy')('discountLadder',{P1:12,P2:15,P3:20,P4:25,P5:25},'again');
    s.ok('the busy flag is released afterwards (a later save works)',r.ok===true,J(r));
    // a rules refusal inside the transaction rolls everything back and does not throw
    const dn=mkApp({deny:['policy_change_log/']});
    r=await dn.f('ppeSavePolicy')('discountLadder',v,'r');
    s.ok('a refused log write rolls the whole save back (policy unchanged, no copy) and returns a failure, no throw',r.ok===false&&dn.db.get('hrm_policies/main').discountLadder===undefined&&dn.db.get('hrm_discounts/current')===undefined,J(r));
  }catch(e){s.ok('save gates: no throw',false,String(e&&e.stack||e));}

  s.section('discount ladder: the copy for Phase D is written in the SAME transaction');
  try{
    const x=mkApp();
    x.set('ppe-dl-P1','12');x.set('ppe-dl-P2','15');x.set('ppe-dl-P3','21');x.set('ppe-dl-P4','25');x.set('ppe-dl-P5','26');
    x.w('ppeDiscountSave')();
    const m=x.modal();
    s.ok('the diff lists only what changed (P1, P3, P5)',/P1: 10% → 12%/.test(m)&&/P3: 20% → 21%/.test(m)&&/P5: 25% → 26%/.test(m)&&countOf(m,/<li>/g)===3);
    x.set('ppe-reason','Ladder');
    await x.w('ppeKeysGo')();await settle();
    const d=x.db.get('hrm_policies/main'),mir=x.db.get('hrm_discounts/current');
    s.ok('the policy holds the ladder',J(d.discountLadder)===J({P1:12,P2:15,P3:21,P4:25,P5:26}));
    s.ok('hrm_discounts/current = {ladder, updatedAt, updatedBy} exactly, equal to the policy ladder',mir&&J(Object.keys(mir).sort())===J(['ladder','updatedAt','updatedBy'])&&J(mir.ladder)===J(d.discountLadder)&&mir.updatedAt===NOW&&mir.updatedBy==='afnan',J(mir));
    const pc=x.db.log.writes.find(w=>w.path==='hrm_policies/main').commit,mc=x.db.log.writes.find(w=>w.path==='hrm_discounts/current').commit,lc=x.db.log.writes.find(w=>w.path.indexOf('policy_change_log/')===0).commit;
    s.ok('the policy, the copy and the log row share ONE commit',pc===mc&&mc===lc&&x.db.log.txCommits===1,J([pc,mc,lc]));
    s.eq('the copy was written by the transaction, not by a separate plain write',x.db.log.plain.filter(p=>p.path==='hrm_discounts/current').length,0);
    s.ok('a refused copy write rolls the policy back too',await (async()=>{
      const y=mkApp({deny:['hrm_discounts/']});
      const r=await y.f('ppeSavePolicy')('discountLadder',{P1:12,P2:15,P3:20,P4:25,P5:25},'r');
      return r.ok===false&&y.db.get('hrm_policies/main').discountLadder===undefined&&logRows(y.db).length===0;
    })());
    // a non-ladder key never touches the copy
    const z=mkApp();
    await z.f('ppeSavePolicy')('loanRules',{oneActive:true,coolOffDays:31,interestPct:0},'r');
    s.ok('saving the loan rules does not write the copy',z.db.get('hrm_discounts/current')===undefined);
    // publish
    const p=mkApp();
    const r=await p.f('ppePublishDiscounts')();
    s.ok('Publish writes ONLY the copy, from the ladder the policy holds (the decided defaults here), policy untouched',r.ok&&J(p.db.get('hrm_discounts/current').ladder)===J({P1:10,P2:15,P3:20,P4:25,P5:25})&&!('discountLadder' in p.db.get('hrm_policies/main'))&&p.db.log.writes.length===1&&logRows(p.db).length===0,J(r));
    const q=mkApp({policyDoc:Object.assign(POLICY(),{discountLadder:{P1:5,P2:6,P3:7,P4:8,P5:9}})});
    await q.f('ppePublishDiscounts')();
    s.ok('Publish copies a stored ladder as stored',J(q.db.get('hrm_discounts/current').ladder)===J({P1:5,P2:6,P3:7,P4:8,P5:9}));
    s.ok('a stored ladder that is already clean: only the copy is written, the policy is not touched',q.db.log.writes.length===1&&q.db.log.writes[0].path==='hrm_discounts/current'&&logRows(q.db).length===0,J(q.db.log.writes.map(w=>w.path)));
    // Phase C review note 4: a stored ladder in a form the policy cleans (digit strings, out of range, partial, an extra key) — the rule compares the copy
    // with the policy document AS STORED, so the SAME cleaned ladder is written to the policy in the same transaction
    const dirty=[
      ['digit strings',{P1:'5',P2:'6',P3:'7',P4:'8',P5:'9'},{P1:5,P2:6,P3:7,P4:8,P5:9}],
      ['out of range and junk (cleaned as the policy cleans it)',{P1:150,P2:'x',P3:7,P4:-1,P5:9.5},null],
      ['a partial ladder',{P1:5,P2:6},null],
      ['an extra key',{P1:5,P2:6,P3:7,P4:8,P5:9,P6:30},{P1:5,P2:6,P3:7,P4:8,P5:9}]
    ];
    for(const [label,stored,want] of dirty){
      const d=mkApp({policyDoc:Object.assign(POLICY(),{discountLadder:stored})});
      const eff=d.run('ppolPolicy')(d.db.get('hrm_policies/main')).discountLadder;
      const before=JSON.stringify(eff);
      const rd=await d.f('ppePublishDiscounts')();
      const pol=d.db.get('hrm_policies/main'),mir=d.db.get('hrm_discounts/current');
      s.ok('publish with a stored ladder of '+label+': ok',rd.ok===true,J(rd));
      s.ok(label+': the copy is the cleaned ladder'+(want?' ('+J(want)+')':''),mir&&J(mir.ladder)===before&&(!want||J(mir.ladder)===J(want)),J([mir&&mir.ladder,before]));
      s.ok(label+': the policy document holds EXACTLY the same ladder (what the rule compares), as numbers',J(pol.discountLadder)===J(mir.ladder)&&Object.keys(pol.discountLadder).every(k=>typeof pol.discountLadder[k]==='number'),J(pol.discountLadder));
      const pc=d.db.log.writes.find(w=>w.path==='hrm_policies/main'),mc=d.db.log.writes.find(w=>w.path==='hrm_discounts/current');
      s.ok(label+': both writes are ONE transaction commit',pc&&mc&&pc.commit===mc.commit&&d.db.log.txCommits===1,J([pc&&pc.commit,mc&&mc.commit]));
      s.ok(label+': what payroll reads is unchanged (the effective ladder is the same before and after), no change-log row, no other field of the policy written',J(d.run('ppolPolicy')(pol).discountLadder)===before&&logRows(d.db).length===0&&d.db.log.writes.every(w=>w.path==='hrm_policies/main'||w.path==='hrm_discounts/current'),J(d.db.log.writes.map(w=>w.path)));
    }
    // rule check, as the rule reads it: l.P1 == pl.get('P1',10) ... after the write, on the stored values
    const rd2=mkApp({policyDoc:Object.assign(POLICY(),{discountLadder:{P1:'5',P2:'6',P3:'7',P4:'8',P5:'9'}})});
    await rd2.f('ppePublishDiscounts')();
    const L=rd2.db.get('hrm_discounts/current').ladder,PL=rd2.db.get('hrm_policies/main').discountLadder;
    s.ok('the rule\'s equality (strict, per key, stored values) holds after the write',['P1','P2','P3','P4','P5'].every(k=>L[k]===PL[k]));
    // a refused write (the copy denied) rolls the policy back too
    const rf=mkApp({deny:['hrm_discounts/'],policyDoc:Object.assign(POLICY(),{discountLadder:{P1:'5',P2:'6',P3:'7',P4:'8',P5:'9'}})});
    const rr=await rf.f('ppePublishDiscounts')();
    s.ok('the copy is refused: nothing is saved, the stored ladder stays as it was',rr.ok===false&&J(rf.db.get('hrm_policies/main').discountLadder)===J({P1:'5',P2:'6',P3:'7',P4:'8',P5:'9'})&&rf.db.get('hrm_discounts/current')===undefined,J(rr));
    const off=mkApp({globals:{navigator:{onLine:false}}});
    s.ok('Publish offline: refused',(await off.f('ppePublishDiscounts')()).code==='offline'&&off.db.log.writes.length===0);
  }catch(e){s.ok('discounts: no throw',false,String(e&&e.stack||e));}

  s.section('deduction order');
  try{
    const x=mkApp();
    s.ok('Save order and Reset start disabled (nothing changed)',countOf(x.html(),/Reset<\/button>|Save order<\/button>/g)===2&&countOf(x.html(),/disabled>(Reset|Save order)/g)===2);
    x.w('ppeOrderStep')('loan',-1);
    s.eq('moving loan up makes a working copy: loan, advance, purchases',J(Array.from(x.run('_ppeOrderWork'))),J(['loan','advance','purchases']));
    s.ok('the sections show it as not saved yet, with the buttons enabled',/ppe-order-dirty/.test(x.html())&&!/disabled>(Reset|Save order)/.test(x.html()));
    x.w('ppeOrderStep')('loan',-1);
    s.eq('moving the first item up does nothing',J(Array.from(x.run('_ppeOrderWork'))),J(['loan','advance','purchases']));
    x.w('ppeOrderStep')('purchases',-1);
    s.eq('moving purchases up: loan, purchases, advance',J(Array.from(x.run('_ppeOrderWork'))),J(['loan','purchases','advance']));
    x.w('ppeOrderReset')();
    s.eq('Reset drops the working copy',x.run('_ppeOrderWork'),null);
    x.w('ppeOrderStep')('advance',1);
    x.w('ppeOrderSave')();
    const m=x.modal();
    s.ok('the diff names the old and the new order',/Order: Advance, Loan installment, Purchases → Loan installment, Advance, Purchases/.test(m));
    x.set('ppe-reason','Loans first');
    await x.w('ppeKeysGo')();await settle();
    s.eq('stored: deductionOrder is the new permutation',J(x.db.get('hrm_policies/main').deductionOrder),J(['loan','advance','purchases']));
    s.eq('the working copy is cleared after the save',x.run('_ppeOrderWork'),null);
    s.ok('one log row for deductionOrder',logRows(x.db).length===1&&logRows(x.db)[0].policyKey==='deductionOrder');
    s.ok('the saved order is what the sections show now',/Loan installment<\/span>[\s\S]*Advance<\/span>[\s\S]*Purchases<\/span>/.test(x.html()));
    // an unchanged order is a no-op
    x.w('ppeOrderSave')();
    s.ok('saving an unchanged order says no change',/No change/.test(x.toast()));
    // a non-permutation can never be saved
    s.ok('the writer refuses a list that is not a permutation',(await x.f('ppeSavePolicy')('deductionOrder',['advance','advance','loan'],'r')).code==='invalid');
  }catch(e){s.ok('order: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 4. THE RE-GRADE PREVIEW ═════════════
  s.section('re-grade preview: who moves and what it does (nothing is written)');
  try{
    const evil='<img src=x onerror=1>';
    const emps=PEOPLE();emps[0].name=evil;
    const x=mkApp({employees:emps});
    setBandInputs(x,{'ppe-band-P1':'40000'});
    x.w('ppeBandsPreview')();
    const m=x.modal();
    s.ok('the modal says one person changes and how many are already right',/1 person changes grade/.test(m)&&/already correct/.test(m),m.replace(/<[^>]+>/g,' ').slice(0,260));
    s.ok('the mover is listed P2 → P1 with the basis and the effects (loan limit, installment cap, discount)',/P2<\/span> → P1|P2 → P1/.test(m.replace(/<[^>]+>/g,'')) &&/Loan limit PKR 57,000 → PKR 38,000/.test(m)&&/Installment cap PKR 7,600 → PKR 7,600/.test(m)&&/Discount 15% → 10%/.test(m),m.replace(/<[^>]+>/g,' ').slice(0,500));
    s.ok('a hostile name is escaped',m.indexOf(evil)<0&&m.indexOf('&lt;img src=x onerror=1&gt;')>=0);
    s.ok('the old and the new bands are shown',/P1 up to 35,000/.test(m)&&/P1 up to 40,000/.test(m)&&/P2 up to 50,000/.test(m));
    s.ok('the reason box is empty for a band save, the button says Save bands and re-grade 1',/<textarea id="ppe-reason"[^>]*><\/textarea>/.test(m)&&/Save bands and re-grade 1/.test(m));
    s.ok('the inactive, the owner (no basic) and the piece-rate person are not listed',!/Employee D|Employee E|Employee F/.test(m)&&!/Employee C/.test(m));
    s.ok('"Salaries and existing loans are not changed" is stated',/Salaries and existing loans are not changed/.test(m));
    s.eq('the preview wrote nothing and read nothing from the server',x.db.log.writes.length+x.db.log.plain.length+x.reads(),0);
    s.ok('memory is untouched too',x.F.hrmPolicies.paygrades.P1.salaryMax===35000&&x.F.allEmployees[0].paygrade==='P2');
    // a loan flagged in the preview
    const lo=mkApp({employees:PEOPLE(),loans:[{_id:'L1',employeeId:'eA',employeeName:'Employee A',status:'active',calcInstallment:9000,calcMonths:6,gradeAtApproval:'P2',totalAmount:54000,remainingBalance:54000},
      {_id:'L2',employeeId:'eA',status:'pending',calcInstallment:100,calcMonths:1,gradeAtApproval:'P2',totalAmount:100}]});
    setBandInputs(lo,{'ppe-band-P1':'40000'});lo.w('ppeBandsPreview')();
    s.ok('an active loan whose installment is above the new cap, and a pending loan, are flagged',/active loan whose installment is above the new cap/.test(lo.modal())&&/loan waiting for approval/.test(lo.modal()));
  }catch(e){s.ok('preview: no throw',false,String(e&&e.stack||e));}

  s.section('re-grade preview: refusals');
  try{
    const x=mkApp();
    setBandInputs(x);
    x.w('ppeBandsPreview')();
    s.ok('the bands as they are: no change, no modal',/No change/.test(x.toast())&&x.modal()==='');
    setBandInputs(x,{'ppe-band-P2':'30000'});x.w('ppeBandsPreview')();
    s.ok('bands that do not rise are refused with the words',/P2 "up to" \(30,000\) must be more than P1's \(35,000\)/.test(x.toast())&&x.modal()==='');
    setBandInputs(x,{'ppe-band-P3':'abc'});x.w('ppeBandsPreview')();
    s.ok('text in a band box is refused',/P3 "up to" must be a whole number/.test(x.toast())&&x.modal()==='');
    setBandInputs(x,{'ppe-inc-P2':'-3'});x.w('ppeBandsPreview')();
    s.ok('a negative annual percent is refused',/P2 annual % must be a number/.test(x.toast())&&x.modal()==='');
    setBandInputs(x,{'ppe-inc-P2':'11'});x.w('ppeBandsPreview')();
    s.ok('only the annual % changed: the preview opens (nobody moves) and the bands row would be written',/Nobody changes grade/.test(x.modal())&&/Save bands<\/button>/.test(x.modal()));
    const pv=x.f('ppeRegradePreview')(null,'bad');
    s.ok('an unknown trigger is refused',pv.ok===false&&pv.code==='invalid');
    const pv2=x.f('ppeRegradePreview')({paygrades:PAYGRADES()},'manual');
    s.ok('a manual check must not carry bands',pv2.ok===false&&pv2.code==='invalid');
    const pv3=x.f('ppeRegradePreview')(null,'bands');
    s.ok('a band save must carry bands',pv3.ok===false&&pv3.code==='invalid');
    const nl=mkApp({globals:{hrmDataLoaded:false}});
    s.ok('before the HR data has loaded: refused',nl.f('ppeRegradePreview')(null,'manual').code==='unread');
  }catch(e){s.ok('preview refusals: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 5. THE RE-GRADE APPLY ═════════════
  s.section('re-grade apply: a band save, ONE transaction, grades only');
  try{
    const x=mkApp({sync:'ok'});
    setBandInputs(x,{'ppe-band-P1':'40000'});
    x.w('ppeBandsPreview')();
    x.set('ppe-reason','Raise  P1');
    const before={sal:x.db.get('employees/eA').basicSalary,eB:J(x.db.get('employees/eB')),eC:J(x.db.get('employees/eC')),eD:J(x.db.get('employees/eD')),eE:J(x.db.get('employees/eE')),eF:J(x.db.get('employees/eF')),slip:J(x.db.get('payslips/slip1')),adv:J(x.db.get('advance_requests/adv1'))};
    await x.w('ppeRegradeGo')();await settle();
    const a=x.db.get('employees/eA');
    s.ok('Employee A: grade P1 with the basis, the old grade, when and who',a.paygrade==='P1'&&a.paygradeBasis==='salary'&&a.paygradeFrom==='P2'&&a.paygradeSetAt===NOW&&a.paygradeSetBy==='afnan'&&a.updatedAt===NOW,J(a));
    s.eq('her salary is untouched',a.basicSalary,before.sal);
    s.ok('nobody else was written (B, C, D, E, F identical)',J(x.db.get('employees/eB'))===before.eB&&J(x.db.get('employees/eC'))===before.eC&&J(x.db.get('employees/eD'))===before.eD&&J(x.db.get('employees/eE'))===before.eE&&J(x.db.get('employees/eF'))===before.eF);
    s.ok('payslips and advances untouched',J(x.db.get('payslips/slip1'))===before.slip&&J(x.db.get('advance_requests/adv1'))===before.adv&&x.db.ids('loans').length===0);
    const pol=x.db.get('hrm_policies/main');
    s.ok('the policy holds the new bands (P1 up to 40,000, P2 from 40,001) and the check time and person',pol.paygrades.P1.salaryMax===40000&&pol.paygrades.P2.salaryMin===40001&&pol.paygrades.P2.salaryMax===50000&&pol.regradeLastRunAt===NOW&&pol.regradeLastRunBy==='afnan',J(pol.paygrades.P1));
    const rows=logRows(x.db);
    const rb=rows.find(r=>r.policyKey==='paygrades'),rr=rows.find(r=>r.policyKey==='regrade');
    s.ok('two log rows: the bands change and the regrade',rows.length===2&&rb&&rr);
    s.ok('the bands row: old and new paygrades, the collapsed reason',rb.oldValue.P1.salaryMax===35000&&rb.newValue.P1.salaryMax===40000&&rb.reason==='Raise P1'&&rb.affectedEmployees===1);
    s.ok('the regrade row: count, bands hash, who moved from → to with the basis, the trigger',rr.newValue.count===1&&rr.oldValue===null&&/P1:40000/.test(rr.newValue.bandsHash)&&J(rr.changes)===J([{employeeId:'eA',employeeName:'Employee A',from:'P2',to:'P1',basis:'salary'}])&&rr.trigger==='bands'&&rr.affectedEmployees===1);
    s.ok('the log rows carry NO salary figure (grades only)',!/38000|30000|120000/.test(J(rows)));
    const commits=new Set(x.db.log.writes.map(w=>w.commit));
    s.ok('every write (the employee, the policy, both log rows) is in ONE transaction commit',commits.size===1&&x.db.log.txCommits===1&&x.db.log.writes.length===4,J(x.db.log.writes.map(w=>w.path)));
    s.ok('no delete anywhere, no loan / payslip / advance write',!x.db.log.writes.some(w=>w.op==='delete')&&!x.db.log.plain.some(w=>w.op==='delete')&&!x.db.log.writes.some(w=>/^(loans|payslips|advance_requests)\//.test(w.path)));
    s.ok('memory follows (employee, policy)',x.F.allEmployees[0].paygrade==='P1'&&x.F.hrmPolicies.paygrades.P1.salaryMax===40000&&x.F.hrmPolicies.regradeLastRunAt===NOW);
    s.ok('the staff directory was synced for the mover only, AFTER the commit, with the new grade',x.rec.sync.length===1&&x.rec.sync[0].id==='eA'&&x.rec.sync[0].dbGrade==='P1'&&x.rec.sync[0].emp.paygrade==='P1');
    s.ok('the band change notified everyone once; activity logged "Grades re-checked"',x.db.ids('hrm_notifications').length===1&&x.rec.activity.some(q=>q[0]==='Grades re-checked'&&/1 moved \(bands\)/.test(q[1])));
    s.ok('a toast says one person moved; the modal is closed; the page was redrawn without the first-run banner',/Grade bands saved\. 1 person moved/.test(x.toast())&&x.modal()==='');
    s.ok('the banner is gone and the last check shows',!/ppe-firstrun/.test(x.html())&&/ppe-lastrun/.test(x.html()));
    s.ok('the sections show the new bands',/id="ppe-band-P1" value="40000"/.test(x.html()));
  }catch(e){s.ok('apply bands: no throw',false,String(e&&e.stack||e));}

  s.section('re-grade apply: the staff directory sync can fail without undoing anything');
  try{
    for(const mode of ['fail','throw']){
      const x=mkApp({sync:mode});
      setBandInputs(x,{'ppe-band-P1':'40000'});x.w('ppeBandsPreview')();x.set('ppe-reason','r');
      await x.w('ppeRegradeGo')();await settle();
      s.eq('sync '+mode+': the grade stays committed',GRADE_OF(x,'eA'),'P1');
      s.ok('sync '+mode+': the toast names the directory and says how to fix it',/staff directory entry was not updated/.test(x.toast())&&/Rebuild staff directory/.test(x.toast()));
    }
    const y=mkApp({sdFile:true});
    // seed a directory entry the way Phase A would have, then regrade through the REAL sdSync
    y.db.put('staff_directory/eA',{employeeId:'eA',name:'Employee A',department:'Ops',designation:'Tester',grade:'P2',active:true,updatedAt:1,updatedBy:'afnan'});
    setBandInputs(y,{'ppe-band-P1':'40000'});y.w('ppeBandsPreview')();y.set('ppe-reason','r');
    await y.w('ppeRegradeGo')();await settle();
    const e=y.db.get('staff_directory/eA');
    s.ok('with the real js/staff-directory.js: the directory entry now says grade P1 and carries exactly the eight fields',e&&e.grade==='P1'&&Object.keys(e).length===8&&e.updatedBy==='afnan',J(e));
    const n=mkApp();
    setBandInputs(n,{'ppe-band-P1':'40000'});n.w('ppeBandsPreview')();n.set('ppe-reason','r');
    await n.w('ppeRegradeGo')();await settle();
    s.eq('a build without the directory module: the grades still save, nothing throws',GRADE_OF(n,'eA'),'P1');
  }catch(e){s.ok('sync: no throw',false,String(e&&e.stack||e));}

  s.section('re-grade apply: first run and manual checks');
  try{
    const people=PEOPLE().concat([EMP('eG','Employee G',{basicSalary:60000,paygrade:'P2'}),EMP('eH','Employee H',{basicSalary:110000,paygrade:''})]);
    const x=mkApp({employees:people,sync:'ok'});
    x.w('ppeRegradeFirstRun')();
    const m=x.modal();
    s.ok('the first-run preview lists the two people in the wrong grade, with the default reason in the box',/2 people change grade/.test(m)&&/Employee G/.test(m)&&/Employee H/.test(m)&&/First check of grades against the salary bands/.test(m)&&/Re-grade 2<\/button>/.test(m));
    s.ok('an empty grade shows as "none" in the list',/none<\/span> → P5/.test(m));
    x.set('ppe-reason','First check');
    await x.w('ppeRegradeGo')();await settle();
    s.ok('G is P3 and H is P5; the others are as they were',GRADE_OF(x,'eG')==='P3'&&GRADE_OF(x,'eH')==='P5'&&GRADE_OF(x,'eA')==='P2'&&GRADE_OF(x,'eD')==='P5'&&GRADE_OF(x,'eF')==='P3');
    s.eq('H had no grade before: paygradeFrom is empty text',x.db.get('employees/eH').paygradeFrom,'');
    const pol=x.db.get('hrm_policies/main');
    s.ok('the bands are unchanged and no bands row was logged; the policy records the check',J(pol.paygrades)===J(PAYGRADES())&&pol.regradeLastRunAt===NOW&&logRows(x.db).length===1&&logRows(x.db)[0].policyKey==='regrade'&&logRows(x.db)[0].trigger==='first-run'&&logRows(x.db)[0].newValue.count===2);
    s.ok('no policy notification for a check that changed no band',x.db.ids('hrm_notifications').length===0);
    s.ok('the staff directory was synced for both movers, in order',x.rec.sync.map(q=>q.id).join()==='eG,eH'||x.rec.sync.map(q=>q.id).sort().join()==='eG,eH');
    // a second, fresh check: nobody moves, only the check time is refreshed
    const t0=x.db.log.writes.length;
    x.f('hrmPolicies');
    x.w('ppeRegradeCheck')();
    s.ok('the next check is a "manual" one and says nobody changes',/Nobody changes grade/.test(x.modal())&&/Record the check<\/button>/.test(x.modal())&&/Manual grade check/.test(x.modal()));
    x.set('ppe-reason','Looking again');
    await x.w('ppeRegradeGo')();await settle();
    const w=x.db.log.writes.slice(t0);
    s.ok('a check with nobody to move writes only the policy check time and one regrade row (count 0), no employee',w.length===2&&w.some(q=>q.path==='hrm_policies/main')&&!w.some(q=>/^employees\//.test(q.path))&&logRows(x.db).filter(r=>r.policyKey==='regrade').length===2&&logRows(x.db).some(r=>r.trigger==='manual'&&r.newValue.count===0));
    s.ok('and it leaves the bands alone',J(x.db.get('hrm_policies/main').paygrades)===J(PAYGRADES()));
  }catch(e){s.ok('first run: no throw',false,String(e&&e.stack||e));}

  s.section('re-grade apply: idempotent');
  try{
    const x=mkApp({employees:PEOPLE().concat([EMP('eG','Employee G',{basicSalary:60000,paygrade:'P2'})])});
    const pv=x.f('ppeRegradePreview')(null,'first-run');
    const r1=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:null,reason:'one',trigger:'first-run'});
    s.ok('the first apply moves G',r1.ok&&r1.moved===1&&GRADE_OF(x,'eG')==='P3',J(r1));
    const dump=x.db.dump(),w0=x.db.log.writes.length;
    const r2=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:null,reason:'two',trigger:'first-run'});
    s.ok('the SAME plan applied again is refused as stale and changes nothing at all',r2.ok===false&&r2.code==='stale'&&x.db.dump()===dump&&x.db.log.writes.length===w0,J(r2));
    const pv2=x.f('ppeRegradePreview')(null,'manual');
    s.eq('a fresh preview now has no movers',pv2.plan.rows.length,0);
    const r3=await x.f('ppeRegradeApply')({plan:pv2.plan,polNew:null,reason:'three',trigger:'manual'});
    s.ok('applying the empty plan moves nobody and only refreshes the check time',r3.ok&&r3.moved===0&&GRADE_OF(x,'eG')==='P3',J(r3));
    // a band save of the very same bands
    const same=x.f('ppeRegradePreview')({paygrades:PAYGRADES()},'bands');
    const r4=await x.f('ppeRegradeApply')({plan:same.plan,polNew:same.polNew,reason:'same',trigger:'bands'});
    s.ok('a band save that changes nothing is refused as "no change"',r4.ok===false&&r4.code==='nochange',J(r4));
  }catch(e){s.ok('idempotent: no throw',false,String(e&&e.stack||e));}

  s.section('re-grade apply: stale previews are refused, nothing written');
  try{
    // a salary changed after the preview, so the person no longer moves the way the preview said
    let x=mkApp();
    setBandInputs(x,{'ppe-band-P1':'40000'});x.w('ppeBandsPreview')();x.set('ppe-reason','r');
    x.db.put('employees/eA',Object.assign(strip(PEOPLE()[0]),{basicSalary:45000}));
    let dump=x.db.dump();
    await x.w('ppeRegradeGo')();
    s.ok('a salary changed since the preview: refused as stale, nothing written',/Something changed since the preview/.test(x.toast())&&x.db.dump()===dump&&x.db.log.txCommits===0);
    // a new person would now move too
    x=mkApp();
    setBandInputs(x,{'ppe-band-P1':'40000'});x.w('ppeBandsPreview')();
    x.db.put('employees/eZ',strip(EMP('eZ','Employee Z',{basicSalary:39000,paygrade:'P2'})));
    dump=x.db.dump();
    const pvz=x.run('_ppeModal.preview');
    let r=await x.f('ppeRegradeApply')({plan:pvz.plan,polNew:pvz.polNew,reason:'r',trigger:'bands'});
    s.ok('a person added since the preview who would also move: stale',r.ok===false&&r.code==='stale'&&x.db.dump()===dump,J(r));
    // the bands moved after the preview
    x=mkApp();
    setBandInputs(x,{'ppe-band-P1':'40000'});x.w('ppeBandsPreview')();
    const pvb=x.run('_ppeModal.preview');
    const edited=POLICY();edited.paygrades.P3.incrementPercent=13;x.db.put('hrm_policies/main',edited);
    dump=x.db.dump();
    r=await x.f('ppeRegradeApply')({plan:pvb.plan,polNew:pvb.polNew,reason:'r',trigger:'bands'});
    s.ok('the stored bands changed since the preview: stale, nothing written',r.ok===false&&r.code==='stale'&&x.db.dump()===dump,J(r));
    // a person changed BETWEEN the read and the commit (inside the transaction window)
    x=mkApp({afterEmployeesRead:db=>{db.put('employees/eA',Object.assign(strip(PEOPLE()[0]),{paygrade:'P1'}));}});
    setBandInputs(x,{'ppe-band-P1':'40000'});x.w('ppeBandsPreview')();
    const pvr=x.run('_ppeModal.preview');
    const p0=x.db.get('hrm_policies/main');
    r=await x.f('ppeRegradeApply')({plan:pvr.plan,polNew:pvr.polNew,reason:'r',trigger:'bands'});
    s.ok('a person changed after the read but before the commit: the transaction re-check refuses it',r.ok===false&&r.code==='stale'&&J(x.db.get('hrm_policies/main'))===J(p0)&&x.db.log.txCommits===0,J(r));
    // a plan with no base, or a plan that is not a plan
    x=mkApp();
    const pv=x.f('ppeRegradePreview')(null,'manual');
    const nb=Object.assign({},pv.plan);delete nb.ppeBase;
    r=await x.f('ppeRegradeApply')({plan:nb,polNew:null,reason:'r',trigger:'manual'});
    s.ok('a plan without its base is stale',r.ok===false&&r.code==='stale'&&x.reads()===0,J(r));
    r=await x.f('ppeRegradeApply')({plan:null,polNew:null,reason:'r',trigger:'manual'});
    s.ok('no plan: invalid',r.ok===false&&r.code==='invalid');
    r=await x.f('ppeRegradeApply')({});
    s.ok('no arguments: invalid, never a throw',r.ok===false);
    r=await x.f('ppeRegradeApply')();
    s.ok('undefined arguments: refused, never a throw',r.ok===false);
    r=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:null,reason:'  ',trigger:'manual'});
    s.ok('a blank reason: refused before any read',r.ok===false&&r.code==='reason'&&x.reads()===0);
    r=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:null,reason:'x'.repeat(301),trigger:'manual'});
    s.ok('a reason over 300 characters: refused',r.ok===false&&r.code==='reason');
    r=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:null,reason:'r',trigger:'nonsense'});
    s.ok('an unknown trigger: refused',r.ok===false&&r.code==='invalid');
    r=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:{paygrades:PAYGRADES()},reason:'r',trigger:'manual'});
    s.ok('bands with a manual trigger: refused',r.ok===false&&r.code==='invalid');
    r=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:null,reason:'r',trigger:'bands'});
    s.ok('a band trigger with no bands: refused',r.ok===false&&r.code==='invalid');
    const junk=PAYGRADES();junk.P2.salaryMax=10;
    r=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:{paygrades:junk},reason:'r',trigger:'bands'});
    s.ok('bands that do not rise: refused before any read',r.ok===false&&r.code==='invalid'&&x.reads()===0);
    const many=Object.assign({},pv.plan,{rows:Array.from({length:401},(_,i)=>({employeeId:'x'+i,name:'n',from:'P1',to:'P2',basis:'salary',amount:1}))});
    r=await x.f('ppeRegradeApply')({plan:many,polNew:null,reason:'r',trigger:'manual'});
    s.ok('more than 400 moves: refused as too many, nothing read',r.ok===false&&r.code==='too-many'&&x.reads()===0,J(r));
    s.ok('after all those refusals nothing was ever written',x.db.log.writes.length===0&&x.db.log.plain.length===0);
  }catch(e){s.ok('stale: no throw',false,String(e&&e.stack||e));}

  s.section('re-grade apply: offline, offline copy, busy, rules refusal');
  try{
    let x=mkApp();
    const pv=x.f('ppeRegradePreview')(null,'manual');
    x=mkApp({globals:{navigator:{onLine:false}}});
    let r=await x.f('ppeRegradeApply')({plan:pv.plan,polNew:null,reason:'r',trigger:'manual'});
    s.ok('offline: refused out loud, no read, no write',r.ok===false&&r.code==='offline'&&/offline/i.test(r.error)&&x.reads()===0&&x.db.log.writes.length===0,J(r));
    x=mkApp();x.db.fail.fromCache=true;
    const pc=x.f('ppeRegradePreview')(null,'manual');
    r=await x.f('ppeRegradeApply')({plan:pc.plan,polNew:null,reason:'r',trigger:'manual'});
    s.ok('the employees read answered from the offline copy: refused as unread, nothing written',r.ok===false&&r.code==='unread'&&x.db.log.writes.length===0&&x.db.log.attempts===0,J(r));
    // the policy read from the cache
    x=mkApp({globals:{getDoc:async r=>{const s2=await mkApp().db.api.getDoc(r);return{exists:()=>true,data:()=>POLICY(),metadata:{fromCache:true},id:'main'};}}});
    const pp=x.f('ppeRegradePreview')(null,'manual');
    r=await x.f('ppeRegradeApply')({plan:pp.plan,polNew:null,reason:'r',trigger:'manual'});
    s.ok('the policy read answered from the offline copy: refused as unread',r.ok===false&&r.code==='unread'&&x.db.log.writes.length===0,J(r));
    // a failed read
    x=mkApp();
    x.db.fail.getDocs=()=>new Error('network down');
    const pf=x.f('ppeRegradePreview')(null,'manual');
    r=await x.f('ppeRegradeApply')({plan:pf.plan,polNew:null,reason:'r',trigger:'manual'});
    s.ok('a failed read is a failure result, not a throw, and nothing was written',r.ok===false&&r.code==='failed'&&/network down/.test(r.error)&&x.db.log.writes.length===0,J(r));
    // a rules refusal inside the transaction (a manager's raw attempt cannot happen through the gate; simulate the Console refusing the log)
    x=mkApp({employees:PEOPLE().concat([EMP('eG','Employee G',{basicSalary:60000,paygrade:'P2'})]),deny:['policy_change_log/']});
    const pr=x.f('ppeRegradePreview')(null,'first-run');
    const d0=x.db.dump();
    r=await x.f('ppeRegradeApply')({plan:pr.plan,polNew:null,reason:'r',trigger:'first-run'});
    s.ok('a refused log write rolls the whole regrade back (nobody moved, no check time)',r.ok===false&&r.code==='permission'&&x.db.dump()===d0&&GRADE_OF(x,'eG')==='P2',J(r));
    s.ok('and memory did not move either',x.F.allEmployees.find(e=>e._id==='eG').paygrade==='P2'&&!x.F.hrmPolicies.regradeLastRunAt);
    // double press
    x=mkApp({employees:PEOPLE().concat([EMP('eG','Employee G',{basicSalary:60000,paygrade:'P2'})])});
    const pd=x.f('ppeRegradePreview')(null,'first-run');
    const both=await Promise.all([x.f('ppeRegradeApply')({plan:pd.plan,polNew:null,reason:'a',trigger:'first-run'}),x.f('ppeRegradeApply')({plan:pd.plan,polNew:null,reason:'b',trigger:'first-run'})]);
    s.ok('two presses at once: one applies, the other is refused as busy; one commit',both.filter(q=>q.ok).length===1&&both.filter(q=>q.code==='busy').length===1&&x.db.log.txCommits===1,J(both));
    s.ok('the busy flag is released afterwards',(await x.f('ppeRegradeApply')({plan:x.f('ppeRegradePreview')(null,'manual').plan,polNew:null,reason:'c',trigger:'manual'})).ok===true);
    // the modal button: a failure keeps the modal and re-enables the button
    x=mkApp({employees:PEOPLE().concat([EMP('eG','Employee G',{basicSalary:60000,paygrade:'P2'})]),globals:{navigator:{onLine:false}}});
    x.w('ppeRegradeFirstRun')();x.set('ppe-reason','r');
    await x.w('ppeRegradeGo')();
    s.ok('Go while offline: a red toast, the modal stays open, the button is enabled again',/offline/i.test(x.toast())&&x.modal()!==''&&x.app.el('ppe-go').disabled===false);
    await x.w('ppeCancel')();
    s.eq('Cancel closes the modal',x.modal(),'');
    x.set('ppe-reason','');
    x.w('ppeRegradeFirstRun')();x.set('ppe-reason','   ');
    await x.w('ppeRegradeGo')();
    s.ok('Go with an empty reason: a toast and nothing sent',/reason is required/i.test(x.toast()));
  }catch(e){s.ok('refusals: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 6. HYGIENE ═════════════
  s.section('hygiene: no dialogs, no raw HTML from data, no salary writes, no literal colours');
  try{
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    s.ok('no native prompt( / confirm( / alert( in the module',!/(^|[^\w.])(prompt|confirm|alert)\s*\(/.test(code));
    s.ok('no top-level name outside the ppe / _ppe / PPE prefixes',!(code.match(/^(?:async\s+)?function\s+(\w+)/gm)||[]).map(l=>l.replace(/^(?:async\s+)?function\s+/,'')).some(n=>!/^(_?ppe|PPE_)/i.test(n))&&!(code.match(/^(?:const|let|var)\s+(\w+)/gm)||[]).map(l=>l.replace(/^(?:const|let|var)\s+/,'')).some(n=>!/^(_?ppe|PPE_|_PPE_)/i.test(n)));
    s.ok('no window handler is named like a top-level function (the Board calendar freeze)',(()=>{
      const fns=(code.match(/^(?:async\s+)?function\s+(\w+)/gm)||[]).map(l=>l.replace(/^(?:async\s+)?function\s+/,''));
      const wins=(code.match(/window\.(\w+)\s*=/g)||[]).map(l=>l.replace(/window\.|\s*=/g,''));
      return wins.length>5&&!wins.some(n=>fns.indexOf(n)>=0);
    })());
    s.ok('it never writes a salary, a loan, a payslip or an advance, and has no delete',!/basicSalary\s*:/.test(code)&&!/doc\(db,\s*['"](loans|payslips|advance_requests)['"]/.test(code)&&!/deleteDoc|tx\.delete|batch\.delete/.test(code));
    s.ok('data reaches HTML only through _ppeEsc (no raw ${r.name} / ${e.name})',!/\$\{\s*(r|e|x|emp)\.name/.test(code));
    const css=fs.readFileSync(path.join(ROOT,'css/main.css'),'utf8');
    const blk=(css.match(/\/\* payroll-phase-c START \*\/[\s\S]*?\/\* payroll-phase-c END \*\//)||[''])[0];
    s.ok('the shared CSS block exists once, before the Production Ops queue block, with its end marker on its own line',countOf(css,/\/\* payroll-phase-c START \*\//g)===1&&css.indexOf('/* payroll-phase-c END */')<css.indexOf('/* ph-mod-monitor START */')&&/\n\/\* payroll-phase-c END \*\/\n/.test(css));
    s.ok('the block holds no literal colour (hex or rgb)',!/#[0-9a-fA-F]{3,8}\b/.test(blk.replace(/\/\*[\s\S]*?\*\//g,''))&&!/rgba?\(/.test(blk));
    const used=[...new Set((src.match(/class="([^"]*)"/g)||[]).join(' ').match(/ppe-[\w-]+/g)||[])];
    const missing=used.filter(c=>!new RegExp('\\.'+c.replace(/[-]/g,'\\-')+'(?![\\w-])').test(blk));
    s.ok('every ppe- class the module renders has a rule in the block',missing.length===0,missing.join(','));
    s.ok('every ppe- class in the block is a ppe-, pln- or a shared one (no stray selector)',blk.replace(/\/\*[\s\S]*?\*\//g,'').split('\n').every(l=>!/^[.#a-z]/i.test(l)||/^(\.ppe-|\.pln-|@media|\})/.test(l)||l.trim()===''||/^\}/.test(l)));
    // the script tag / precache are the integrator's: not asserted here
  }catch(e){s.ok('hygiene: no throw',false,String(e&&e.stack||e));}

  return s;
};

/* ───────────────────────────────────────────────────────────
   HRM audit fixes (Ammar, 16 Dec 2026) — js/hrm.js. Four items from a read-only audit of origin/main:
   1. advance approval is ONE transaction that re-reads the request and the employee;
   2. the employee form never writes advanceBalance / loanBalance;
   3. staff-controlled text is escaped wherever it is interpolated into HTML;
   4. the monthly attendance count does not charge absences for days before a real join date.

   Each section was run once against the OLD js/hrm.js (git show HEAD:js/hrm.js) and failed there.
   FAKE names and amounts only — this repo is public. No real Firestore or RTDB.
   ─────────────────────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb}=require('./hrm-fake-db');

const OWNER={uid:'u1',name:'Afnan',u:'afnan',title:'Co-Founder',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Ammar',u:'ammar',title:'Co-Founder',role:'owner',email:'ammar@groovy.op'};
const QUIET={log(){},warn(){},error(){},info(){}};
const clone=x=>JSON.parse(JSON.stringify(x));

// ── item 1 ──────────────────────────────────────────────────
function advRig(db,sess){
  const employees=[{_id:'E1',name:'Fake One',username:'f1',status:'active',designation:'Tester',paygrade:'P1',basicSalary:30000,advanceBalance:1000}];
  const advances=[{_id:'A1',id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,reason:'test',requestedBy:'Someone',requestedAt:1000,status:'pending',approvedBy:'',approvedAt:0,rejectionReason:'',paidVia:'',paidOn:'',paidBy:'',monthDeductionPlan:1,remainingBalance:5000}];
  const globals=Object.assign({},db.api,{console:QUIET,hrmPolicies:null,_advTab:'all',_icon:()=>'',allEmployees:employees,allAdvances:advances,allHRMNotifs:[],storeNotifications:[],
    prompt:()=>'cash'});
  const app=loadApp({files:['js/hrm.js'],session:sess,currentPage:'hrm-advances',globals});
  return{app,employees,advances,toasts:()=>app.state.toasts};
}

async function item1(s){
  s.section('1. advance approval: two stale copies approve the same request');
  try{
    const db=makeDb({
      'advance_requests/A1':{id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,status:'pending',approvedBy:'',approvedAt:0},
      'employees/E1':{name:'Fake One',username:'f1',advanceBalance:1000}
    });
    const a=advRig(db,OWNER),b=advRig(db,OWNER2);   // both load the request as pending, the balance as 1000
    await a.app.run("window.advApprove('A1')");
    await b.app.run("window.advApprove('A1')");
    s.eq('the balance was added ONCE (1000 + 5000)',db.get('employees/E1').advanceBalance,6000);
    s.eq('the request is approved, by the first approver',db.get('advance_requests/A1').approvedBy,'Afnan');
    s.ok('the second approver gets a clear refusal toast',b.toasts().some(t=>/already approved/i.test(t)&&/nothing was changed/i.test(t)),JSON.stringify(b.toasts()));
    s.ok('the second approver did not get a success toast',!b.toasts().some(t=>/Advance approved ✓/.test(t)));
    s.eq('the first approver got the success toast',a.toasts().filter(t=>/Advance approved ✓/.test(t)).length,1);
    s.eq('one approval activity row only',a.app.state.activity.length+b.app.state.activity.length,1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('1. the balance used is the one re-read, not the in-memory copy');
  try{
    const db=makeDb({
      'advance_requests/A1':{id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,status:'pending'},
      'employees/E1':{name:'Fake One',username:'f1',advanceBalance:1000}
    });
    const a=advRig(db,OWNER);
    db.put('employees/E1',{name:'Fake One',username:'f1',advanceBalance:3000});   // another writer moved it after this tab loaded
    await a.app.run("window.advApprove('A1')");
    s.eq('3000 (re-read) + 5000, not 1000 (stale) + 5000',db.get('employees/E1').advanceBalance,8000);
    s.eq('the in-memory employee follows',a.employees[0].advanceBalance,8000);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('1. a failed commit writes neither document');
  try{
    const db=makeDb({
      'advance_requests/A1':{id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,status:'pending'},
      'employees/E1':{name:'Fake One',username:'f1',advanceBalance:1000}
    },{allow:(op,p)=>p!=='employees/E1'});
    const a=advRig(db,OWNER);
    await a.app.run("window.advApprove('A1')");
    s.eq('the request is still pending',db.get('advance_requests/A1').status,'pending');
    s.eq('the balance is unchanged',db.get('employees/E1').advanceBalance,1000);
    s.ok('a failure toast',a.toasts().some(t=>/Approve failed/.test(t)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

// ── item 2 ──────────────────────────────────────────────────
function empRig(db,employees,sess,extra){
  const globals=Object.assign({},db.api,{console:QUIET,hrmPolicies:null,_icon:()=>'',allEmployees:employees,allAdvances:[],allLoans:[],allIncrementLogs:[],allHRMNotifs:[],storeNotifications:[],
    _empFilterQ:'',_empFilterDept:'',_empFilterPay:'',_empFilterPending:false},extra||{});
  return loadApp({files:['js/hrm.js'],session:sess||OWNER,currentPage:'hrm-employees',globals});
}
const fillForm=(app,v)=>Object.keys(v).forEach(k=>{app.el(k).value=String(v[k]);});

async function item2(s){
  s.section('2. the employee form: advance and loan balance are display-only');
  try{
    const db=makeDb({'employees/E1':{name:'Fake One',username:'f1',status:'active',basicSalary:30000,advanceBalance:7000,loanBalance:9000,loanMonthlyDeduction:500}});
    const emps=[Object.assign({_id:'E1'},db.get('employees/E1'))];
    const app=empRig(db,emps);
    app.run("window.hrmEditEmployee('E1')");
    const h=app.bodyHtml('hrm-modal-back');
    s.ok('no editable input for the advance balance',!/<input[^>]*id="ef-adv"/.test(h));
    s.ok('no editable input for the loan balance',!/<input[^>]*id="ef-loan"/.test(h));
    s.ok('the stored figures are still shown (7,000 and 9,000)',/id="ef-adv-ro"[^>]*>[^<]*7,000/.test(h)&&/id="ef-loan-ro"[^>]*>[^<]*9,000/.test(h),h.match(/id="ef-adv-ro"[^>]*>[^<]*/)+'');
    // an old page still open, or a console, could leave values in elements with the old ids: they must not be read
    fillForm(app,{'ef-name':'Fake One','ef-username':'f1','ef-salary':'31000','ef-adv':'1','ef-loan':'2'});
    await app.run("window.hrmSaveEmployee('E1')");
    s.ok('the edit saved (salary changed)',db.get('employees/E1').basicSalary===31000,JSON.stringify(app.state.toasts));
    s.eq('advanceBalance in the database is unchanged',db.get('employees/E1').advanceBalance,7000);
    s.eq('loanBalance in the database is unchanged',db.get('employees/E1').loanBalance,9000);
    s.eq('advanceBalance in the page state is unchanged',emps[0].advanceBalance,7000);
    s.eq('loanBalance in the page state is unchanged',emps[0].loanBalance,9000);
    s.eq('loanMonthlyDeduction is still untouched',db.get('employees/E1').loanMonthlyDeduction,500);
    const upd=db.log.writes.filter(w=>w.op==='update'&&w.path==='employees/E1').length;
    s.ok('the save was one update of the employee',upd===1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // 1 Jan 2027: the test login (look-only everywhere) edits an existing employee's details; the edit carries a log id and writes its own activity row in the SAME transaction.
  s.section('2b. the test login: a logged detail edit, and no way to add an employee');
  try{
    const QA_S={uid:'qa1',name:'Claude (QA)',u:'claude',title:'Test harness',role:'owner',qa:true,email:'claude@groovy.op'};
    const db=makeDb({'employees/E1':{name:'Fake One',username:'f1',status:'active',basicSalary:30000,designation:'Tailor'}});
    const emps=[Object.assign({_id:'E1'},db.get('employees/E1'))];
    const app=empRig(db,emps,QA_S,{isQaSession:()=>true,logActivity:()=>{throw new Error('the separate audit rows must not be written for the test login');}});
    app.run("window.hrmEditEmployee('E1')");
    fillForm(app,{'ef-name':'Fake One','ef-username':'f1','ef-salary':'31000','ef-designation':'Lead'});
    await app.run("window.hrmSaveEmployee('E1')");
    const e=db.get('employees/E1'),w=db.log.writes.filter(x=>x.op==='update'&&x.path==='employees/E1');
    s.ok('the edit saved (salary and designation)',e.basicSalary===31000&&e.designation==='Lead',JSON.stringify(app.state.toasts));
    s.ok('it is ONE update carrying a 10 to 40 character qaEditLog',w.length===1&&typeof e.qaEditLog==='string'&&e.qaEditLog.length>=10&&e.qaEditLog.length<=40);
    const row=db.get('activity/'+e.qaEditLog);
    s.ok('the audit row has that id, is written as claude, and names the salary change',!!row&&row.u==='claude'&&row.action==='Employee salary changed'&&/30000 → 31000/.test(row.detail),JSON.stringify(row));
    s.ok('the update and the audit row were written in the same transaction',db.log.writes.filter(x=>x.path==='employees/E1'||x.path==='activity/'+e.qaEditLog).every(x=>x.via==='tx'&&x.commit===db.log.writes.find(y=>y.path==='employees/E1').commit));
    const was=e.qaEditLog;
    app.run("window.hrmEditEmployee('E1')");
    fillForm(app,{'ef-designation':'Cutter','ef-salary':'31000'});
    await app.run("window.hrmSaveEmployee('E1')");
    s.ok('a second edit gets a new log id',db.get('employees/E1').qaEditLog!==was&&db.get('employees/E1').designation==='Cutter');
    app.run("window.hrmEditEmployee('E1')");
    fillForm(app,{'ef-status':'inactive','ef-salary':'31000'});
    await app.run("window.hrmSaveEmployee('E1')");
    s.ok('a change to a field the rules keep from it (status) is refused with a message and nothing is written',db.get('employees/E1').status==='active'&&app.state.toasts.some(t=>/cannot change/.test(String(t.msg||t))),JSON.stringify(app.state.toasts));
    const n=db.ids('employees').length;
    app.run('window.hrmAddEmployee()');
    fillForm(app,{'ef-name':'Fake New','ef-username':'fnew','ef-salary':'20000'});
    await app.run("window.hrmSaveEmployee('')");
    s.ok('adding an employee is refused',db.ids('employees').length===n);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('2. a new employee starts at 0 and 0');
  try{
    const db=makeDb({});
    const emps=[];
    const app=empRig(db,emps);
    app.run('window.hrmAddEmployee()');
    fillForm(app,{'ef-name':'Fake New','ef-username':'fnew','ef-salary':'20000','ef-adv':'555','ef-loan':'666'});
    await app.run("window.hrmSaveEmployee('')");
    const id=db.ids('employees')[0];
    s.ok('the employee was created',!!id,JSON.stringify(app.state.toasts));
    const d=id?db.get('employees/'+id):{};
    s.eq('advanceBalance starts at 0',d.advanceBalance,0);
    s.eq('loanBalance starts at 0',d.loanBalance,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

// ── item 4 ──────────────────────────────────────────────────
const NOW=Date.UTC(2026,11,16,7,0,0);   // 16 Dec 2026 12:00 PKT
async function item4(s){
  const {fixedDate}=require('./hrm-fake-db');
  // November 2026: the 1st is a Sunday. Everybody tracked punches in at 08:50 on Mon 10th .. Fri 14th and on no other day.
  const days={};
  ['10','11','12','13','14'].forEach(d=>{const o={};['1','2','3','4','5'].forEach((k,i)=>{o[k]={p:{time:'08:50',type:'in',timestamp:'2026-11-'+d+'T08:50:00'}};});days['2026-11-'+d]=o;});
  const E=(id,k40,join)=>({_id:id,name:'Employee '+id,username:id,status:'active',paygrade:'P1',basicSalary:26000,k40UserId:k40,joinDate:join});
  const mk=()=>{
    const emps=[E('A','1','2026-11-10'),E('B','2','2025-01-01'),E('C','3','2026-11-20'),E('D','4',''),E('E','5','not-a-date'),
      E('S1','','2026-11-20'),E('S2','','2026-11-20'),E('S3','','2026-11-20'),E('S4','','2026-11-20'),E('S5','','2026-11-20')];   // C + S1..S5 share 2026-11-20: six people = the placeholder
    const rt=makeRtdb(days,{});
    const globals=Object.assign({},makeDb({}).api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet,Date:fixedDate(NOW),console:QUIET,hrmPolicies:null,
      allEmployees:emps,allAdvances:[],allLoans:[],allIncrementLogs:[],allHRMNotifs:[],storeNotifications:[],monthlyAttendanceCache:{},_icon:()=>''});
    return loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-attendance',globals});
  };
  s.section('4. attendance range: days before a real join date are not absences');
  try{
    const app=mk();
    const r=await app.run("_computeAttendanceRange('2026-11-01','2026-11-30',{tag:'[t]',today:'2026-12-16'})");
    const b=r.byEmp;
    s.eq('joined on the 10th: present on the five punched days',b.A.present,5);
    s.eq('joined on the 10th: absent only 16-21, 23-28 and 30 (13), none of the 1st-9th',b.A.absent,13);
    s.eq('joined on the 10th: not late',b.A.late,0);
    s.eq('a normal old join date: unchanged, absent on every unpunched Mon-Sat (20)',b.B.absent,20);
    s.eq('a normal old join date: present 5',b.B.present,5);
    s.eq('a placeholder date shared by 6 people is not trusted: absent from the 2nd (20)',b.C.absent,20);
    s.eq('no join date at all: unchanged (20)',b.D.absent,20);
    s.eq('a malformed join date is not trusted: unchanged (20)',b.E.absent,20);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('4. the monthly view uses the same rule');
  try{
    const app=mk();
    const m=await app.run("_computeMonthlyAttendance('2026-11')");
    s.eq('monthly: joined on the 10th, 13 absences',m.byEmp.A.absent,13);
    s.eq('monthly: the others are as before',[m.byEmp.B.absent,m.byEmp.C.absent,m.byEmp.D.absent].join(','),'20,20,20');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('4. a punch on a day before the join date is not counted for that person');
  try{
    const app=mk();
    app.run("allEmployees.find(e=>e._id==='A').joinDate='2026-11-12'");
    const r=await app.run("_computeAttendanceRange('2026-11-01','2026-11-30',{tag:'[t]',today:'2026-12-16'})");
    s.eq('joined on the 12th: only the 12th, 13th, 14th are counted present',r.byEmp.A.present,3);
    s.eq('joined on the 12th: absent 16-21, 23-28, 30 (13)',r.byEmp.A.absent,13);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

// ── item 3 ──────────────────────────────────────────────────
const XSS='<img src=x onerror=alert(1)>';
const XSS_ESC='&lt;img src=x onerror=alert(1)&gt;';
const QUOTE='O\'Brien "Q" <b>';
const QUOTE_ESC='O&#39;Brien &quot;Q&quot; &lt;b&gt;';
const BAD_ID="e1');alert(1);('";
async function item3(s){
  const evil=(n)=>({_id:n,name:XSS,username:QUOTE,designation:XSS,department:QUOTE,paygrade:XSS,phone:XSS,cnic:QUOTE,address:XSS,bankAccount:QUOTE,notes:XSS,
    status:'active',basicSalary:30000,k40UserId:'9',joinDate:'2025-01-01',advanceBalance:0,loanBalance:0});
  const mkApp=(emps,extra)=>{
    const db=makeDb({});
    return loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-employees',globals:Object.assign({},db.api,{console:QUIET,hrmPolicies:null,_icon:()=>'',
      allEmployees:emps,allAdvances:[],allLoans:[],allIncrementLogs:[],allHRMNotifs:[],storeNotifications:[],_empFilterQ:'',_empFilterDept:'',_empFilterPay:'',_empFilterPending:false},extra||{})});
  };
  // nothing a browser would treat as markup may survive: no raw tag from the payload, no raw quote pair inside an attribute value
  const clean=(h)=>!/<img\s/i.test(h)&&!/<b>/.test(h)&&h.indexOf('onerror=alert(1)>')<0;

  s.section('3. employee list card: a hostile name is text');
  try{
    const app=mkApp([evil('E1')]);
    const h=app.run('_renderEmpGrid()');
    s.ok('no raw <img> from the name, designation or department',clean(h),h.slice(0,300));
    s.ok('the name appears escaped',h.indexOf(XSS_ESC)>=0);
    s.ok('the quote-containing department appears escaped',h.indexOf(QUOTE_ESC)>=0);
    const badApp=mkApp([evil(BAD_ID)]);
    const hb=badApp.run('_renderEmpGrid()');
    s.ok('a hostile id cannot close the JS string in the onclick',hb.indexOf("hrmViewEmployee('e1');alert(1)")<0&&hb.indexOf("hrmViewEmployee('e1\\&#39;);alert(1);(\\&#39;')")>=0,hb.match(/hrmViewEmployee\([^)]*\)[^"]*/)+'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('3. view modal and edit form');
  try{
    const app=mkApp([evil('E1')]);
    app.run("window.hrmViewEmployee('E1')");
    const v=app.bodyHtml('hrm-modal-back');
    s.ok('view modal: no raw markup from any staff field',clean(v),v.slice(0,300));
    s.ok('view modal: name, address and notes are shown as text',v.split(XSS_ESC).length>=5);
    s.ok('view modal: the quote-containing username and CNIC are escaped',v.indexOf(QUOTE_ESC)>=0);
    app.run("window.hrmEditEmployee('E1')");
    const f=app.bodyHtml('hrm-modal-back');
    s.ok('edit form: no raw markup',clean(f),f.slice(0,300));
    s.ok('edit form: a quote in the username stays INSIDE the value attribute',f.indexOf('id="ef-username" value="'+QUOTE_ESC+'"')>=0);
    s.ok('edit form: a hostile name stays inside its value attribute',f.indexOf('id="ef-name" value="'+XSS_ESC+'"')>=0);
    s.ok('edit form: the notes textarea holds text, not a tag',f.indexOf('>'+XSS_ESC+'</textarea>')>=0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('3. advance select, advance card, payslip edit');
  try{
    const app=mkApp([evil('E1')]);
    app.run('window.advNewRequest&&window.advNewRequest()');
    const sel=app.bodyHtml('hrm-modal-back');
    s.ok('advance form: the select options carry no raw markup',sel.indexOf('adv-emp')>=0&&clean(sel),sel.slice(0,300));
    s.ok('advance form: the name is an escaped option label',sel.indexOf(XSS_ESC)>=0);
    app.ctx.allAdvances=[{_id:'A1',employeeId:'E1',employeeName:XSS,amount:100,reason:QUOTE,requestedBy:XSS,requestedAt:1,status:'rejected',rejectionReason:XSS,paidVia:XSS,paidBy:XSS,paidOn:XSS}];
    const card=app.run('_advCardHTML(allAdvances[0])');
    s.ok('advance card: employee, reason, requester and rejection reason are text',clean(card)&&card.indexOf(XSS_ESC)>=0&&card.indexOf(QUOTE_ESC)>=0,card.slice(0,300));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('3. notifications: the bell panel and the worker banner');
  try{
    const note=(id,over)=>Object.assign({_id:id,type:'policy_change',title:XSS,message:QUOTE+XSS,forUser:'afnan',priority:'high',createdAt:1,actionUrl:"x');alert(1);('"},over||{});
    const app=mkApp([evil('E1')],{allHRMNotifs:[note('N1'),note("n'2")]});
    const card=app.run('_hrmNotifCardHTML(allHRMNotifs[0])');
    s.ok('bell card: title and message are text',clean(card)&&card.indexOf(XSS_ESC)>=0&&card.indexOf(QUOTE_ESC)>=0,card.slice(0,300));
    s.ok('bell card: a hostile action url cannot close the JS string',card.indexOf("showPage)('x');alert(1)")<0);
    app.el('wrk-notif-banner').innerHTML='';
    app.run('_renderWorkerNotifBanner()');
    const b=app.el('wrk-notif-banner').innerHTML;
    s.ok('worker banner: title and message are text',b.length>0&&clean(b)&&b.indexOf(XSS_ESC)>=0&&b.indexOf(QUOTE_ESC)>=0,b.slice(0,300));
    s.ok("worker banner: a notification id with a quote cannot close the JS string",b.indexOf("hrmDismissNotif('n'2')")<0&&b.indexOf("hrmDismissNotif('n\\&#39;2')")>=0,b.match(/hrmDismissNotif\([^)]*\)/g)+'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('3. overtime rows: the employee id in the Approve / Reject handlers');
  try{
    const db=makeDb({});
    const app=loadApp({files:['js/hrm.js','js/hrm-overtime.js'],session:OWNER,currentPage:'hrm-attendance',globals:Object.assign({},db.api,{console:QUIET,hrmPolicies:null,_icon:()=>'',allEmployees:[],allAdvances:[],allHRMNotifs:[]})});
    s.eq('a plain id reads as before',app.run("_hovtJs('E1')"),"'E1'");
    const x=app.run('_hovtJs('+JSON.stringify(BAD_ID)+')');
    s.ok('a hostile id cannot close the string',x.indexOf("');alert(1)")<0&&/^'e1\\&#39;\);alert\(1\);\(\\&#39;'$/.test(x),x);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('3. already-safe values are not escaped twice, and plain text is unchanged');
  try{
    const e1={_id:'E2',name:'Fake Two',username:'f2',designation:'Cutting & Sewing',department:'Ops',paygrade:'P1',status:'active',basicSalary:1000,k40UserId:'3',joinDate:'2025-01-01'};
    const app=mkApp([e1]);
    const h=app.run('_renderEmpGrid()');
    s.ok('an ampersand is escaped once (&amp;), never &amp;amp;',h.indexOf('Cutting &amp; Sewing')>=0&&h.indexOf('&amp;amp;')<0);
    s.ok('a plain name renders as before',h.indexOf('<div class="emp-name">Fake Two</div>')>=0);
    s.ok('the plain id still reads window.hrmEditEmployee(\'E2\')',h.indexOf("window.hrmEditEmployee('E2')")>=0);
    app.run("window.hrmEditEmployee('E2')");
    s.ok('the edit form shows the ampersand once-escaped in its value',app.bodyHtml('hrm-modal-back').indexOf('id="ef-designation" value="Cutting &amp; Sewing"')>=0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

module.exports=async function(){
  const s=suite('hrm-audit-fixes');
  await item1(s);
  await item2(s);
  await item3(s);
  await item4(s);
  return s.done?s.done():s;
};

/* ───────────────────────────────────────────────────────────
   HRM soft remove (Dec 2026): "Remove Loan" on the Loans page and
   "Clear active advances" on the Advances page — js/hrm.js.

   What is worth guarding (each was reverted once; the named assertion failed):
   - only afnan and ammar can do either; Mustafa (who can create and pause
     loans) and a worker see no button AND the handlers refuse;
   - NOTHING is deleted — a removed loan keeps its document, a cleared advance
     keeps its amount on the employee record;
   - a reason is required; clearing advances also needs the word CLEAR;
   - the Active Advances tile and the clear read ONE predicate;
   - removed loans leave every tab (except All) and every tile, and an active
     one stops being deducted by payroll;
   - a double press writes once; a refused write changes nothing and says so;
   - 500 per batch, and the first refused batch stops the run and says how far
     it got;
   - the two new activity verbs land in Monitor's Delete bucket.

   FAKE names and amounts only — this repo is public. Nothing here talks to a
   real Firestore: the harness's write API is replaced with recorders.
   ─────────────────────────────────────────────────────────── */
'use strict';
const harness=require('./harness');
const {loadApp,suite}=harness;

const OWNER={uid:'u1',name:'Afnan',u:'afnan',title:'Co-Founder',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Ammar',u:'ammar',title:'Co-Founder',role:'owner',email:'ammar@groovy.op'};
const MUSTAFA={uid:'u3',name:'Mustafa',u:'mustafa',title:'Manager',role:'manager',email:'mustafa@groovy.op'};
const WORKER={uid:'u4',name:'Zed Worker',u:'zed',title:'Worker',role:'worker',email:'zed@groovy.op'};
const NOW_MONTH=new Date(Date.now()+5*3600000).toISOString().slice(0,7); // Karachi month, like the app's _payTodayPkt (UTC differs from 19:00 UTC on the last day of a month)
const TAG='<img src=x onerror=alert(1)>';

function rig(o){
  o=o||{};
  const rec={batches:[],commits:[],direct:[],deletes:0,failAll:false,failBatch:new Set(),seq:0,gate:null};
  const globals={
    hrmPolicies:null,_advTab:o.tab||'all',_loanFilter:o.filter||'all',_icon:()=> '',
    allEmployees:o.employees||[],allLoans:o.loans||[],allAdvances:o.advances||[],
    collection:(db,n)=>({__col:n}),
    doc:(a,b,c)=>a&&a.__col?{col:a.__col,id:'auto'+(++rec.seq)}:{col:b,id:c},
    updateDoc:async(r,p)=>{rec.direct.push({op:'update',col:r.col,id:r.id,data:p});},
    setDoc:async(r,p)=>{rec.direct.push({op:'set',col:r.col,id:r.id,data:p});},
    addDoc:async(r,p)=>{rec.direct.push({op:'add',data:p});return{id:'x'};},
    deleteDoc:async()=>{rec.deletes++;},
    writeBatch:()=>{
      const ops=[],idx=rec.batches.length;rec.batches.push(ops);
      return{
        update(r,p){ops.push({op:'update',col:r.col,id:r.id,data:p});return this;},
        set(r,p){ops.push({op:'set',col:r.col,id:r.id,data:p});return this;},
        delete(){rec.deletes++;ops.push({op:'delete'});return this;},
        async commit(){
          await Promise.resolve();
          if(rec.gate)await rec.gate;
          if(rec.failAll||rec.failBatch.has(idx))throw new Error('permission-denied');
          rec.commits.push(ops);
        }
      };
    }
  };
  const app=loadApp({files:['js/hrm.js'],session:o.session||OWNER,currentPage:o.page||'hrm-loans',globals});
  app.run('_computeMonthlyAttendance=async()=>({byEmp:{}})');
  return{app,rec,employees:globals.allEmployees,loans:globals.allLoans,advances:globals.allAdvances};
}
const tile=(html,label)=>{const m=new RegExp(label+'</div><div[^>]*>([^<]*)</div>').exec(html);return m?m[1]:null;};
const count=(h,sub)=>h.split(sub).length-1;
const J=v=>JSON.stringify(v);
const clone=v=>JSON.parse(JSON.stringify(v));

function loanFixture(){
  const employees=[
    {_id:'E1',name:'Fake One',username:'f1',status:'active',designation:'Tester',paygrade:'P1',basicSalary:30000,loanBalance:20000,loanMonthlyDeduction:5000,advanceBalance:0},
    {_id:'E2',name:'Fake Two',username:'f2',status:'active',designation:'Tester',paygrade:'P1',basicSalary:30000,loanBalance:8000,loanMonthlyDeduction:0,advanceBalance:0},
    {_id:'E3',name:'Fake Three',username:'f3',status:'active',designation:'Tester',paygrade:'P1',basicSalary:30000,loanBalance:9000,loanMonthlyDeduction:3000,advanceBalance:0},
    {_id:'E5',name:'Fake Five',username:'f5',status:'active',designation:'Tester',paygrade:'P1',basicSalary:30000,loanBalance:0,loanMonthlyDeduction:0,advanceBalance:0}
  ];
  const loan=(id,emp,name,status,total,monthly,extra)=>Object.assign({_id:id,employeeId:emp,employeeName:name,totalAmount:total,monthlyDeduction:monthly,
    startMonth:'2026-05',endMonth:'2027-03',totalMonths:Math.ceil(total/monthly),status,remainingBalance:total,paymentHistory:[],approvedAt:1000},extra||{});
  const loans=[
    loan('L1','E1','Alpha Loanee','active',20000,5000,{endMonth:NOW_MONTH,approvedAt:6000}),
    loan('L2','E2','Bravo Loanee','paused',8000,2000,{approvedAt:5000}),
    loan('L3','E5','Delta Loanee','completed',4000,1000,{endMonth:'2026-01',approvedAt:4000}),
    loan('L4','E3','Echo Loanee','active',3000,1000,{approvedAt:2000}),
    loan('L5','E3','Echo Loanee','active',9000,3000,{approvedAt:3000})
  ];
  return{employees,loans};
}

module.exports=async function(){
  const s=suite('hrm-remove');

  // ════════════════════════ LOANS ════════════════════════
  s.section('Loans: who sees Remove Loan');
  try{
    const f=loanFixture();
    const r=rig({session:OWNER,employees:f.employees,loans:f.loans});
    const html=r.app.run('renderLoansPage()');
    s.eq('owner (afnan): one Remove Loan button per non-removed loan card in All',count(html,'>Remove Loan<'),5);
    s.ok('the button calls window.loanRemove with the loan id',html.includes("window.loanRemove('L1')"));
    s.ok('the button uses the existing danger styling (tokens only)',html.includes('color:var(--accent-urgent);border-color:var(--accent-urgent)'));
    const r2=rig({session:OWNER2,employees:loanFixture().employees,loans:loanFixture().loans});
    s.eq('owner (ammar) sees it too',count(r2.app.run('renderLoansPage()'),'>Remove Loan<'),5);
    const f3=loanFixture();
    const r3=rig({session:MUSTAFA,employees:f3.employees,loans:f3.loans});
    const h3=r3.app.run('renderLoansPage()');
    s.eq('Mustafa: NO Remove Loan button',count(h3,'>Remove Loan<'),0);
    s.ok('Mustafa still has Pause Loan (create/pause grant unchanged)',h3.includes('>Pause Loan<'));
    s.ok('Mustafa still has + New Loan',h3.includes('+ New Loan'));
    const f4=loanFixture();
    const r4=rig({session:WORKER,employees:f4.employees,loans:f4.loans});
    s.ok('a worker gets the Restricted page, no button',r4.app.run('renderLoansPage()').includes('Restricted')&&!r4.app.run('renderLoansPage()').includes('Remove Loan'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: the handlers refuse anyone but the owners');
  try{
    for(const [who,sess] of [['Mustafa',MUSTAFA],['a worker',WORKER]]){
      const f=loanFixture();
      const r=rig({session:sess,employees:f.employees,loans:f.loans});
      r.app.run("window.loanRemove('L1')");
      s.eq(who+': the dialog does not open',r.app.bodyCount('hrm-modal-back'),0);
      r.app.el('ln-rm-reason').value='trying anyway';
      r.app.run("_loanRemoveId='L1'");            // even with the target planted
      await r.app.run("window.loanRemoveConfirm()");
      s.eq(who+': nothing written',r.rec.batches.length+r.rec.direct.length,0);
      s.eq(who+': the loan is untouched',f.loans[0].status,'active');
      s.ok(who+': told it is owners only',r.app.state.toasts.some(t=>/owners only/i.test(t)));
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: the dialog, and the reason is required');
  try{
    const f=loanFixture();
    const r=rig({employees:f.employees,loans:f.loans});
    r.app.run("window.loanRemove('L1')");
    const modal=r.app.bodyHtml('hrm-modal-back');
    s.eq('opening the dialog writes nothing (a render path never writes)',r.rec.batches.length+r.rec.direct.length,0);
    s.ok('the dialog names the employee and asks for a reason',modal.includes('Alpha Loanee')&&modal.includes('id="ln-rm-reason"'));
    s.ok('it says the record is kept, not deleted',/kept, not deleted/.test(modal));
    r.app.el('ln-rm-reason').value='   ';
    await r.app.run("window.loanRemoveConfirm()");
    s.eq('a blank reason: nothing written',r.rec.batches.length,0);
    s.ok('a blank reason: toast says a reason is required',r.app.state.toasts.some(t=>/reason is required/i.test(t)));
    s.eq('a blank reason: the loan is untouched',f.loans[0].status,'active');
    r.app.el('ln-rm-reason').value='x'.repeat(301);
    await r.app.run("window.loanRemoveConfirm()");
    s.eq('a reason over 300 characters is refused, not cut',r.rec.batches.length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: removing an ACTIVE loan — what is written');
  try{
    const f=loanFixture();
    const r=rig({employees:f.employees,loans:f.loans,filter:'all'});
    const before=r.app.run('renderLoansPage()');
    r.app.run("window.loanRemove('L1')");
    r.app.el('ln-rm-reason').value='Entered by mistake';
    await r.app.run("window.loanRemoveConfirm()");
    s.eq('one batch',r.rec.commits.length,1);
    const ops=r.rec.commits[0]||[];
    s.eq('the batch holds the loan update and the employee update',ops.length,2);
    const lo=ops.find(o=>o.col==='loans')||{},eo=ops.find(o=>o.col==='employees')||{};
    s.eq('loan document id',lo.id,'L1');
    s.eq('status is removed',lo.data&&lo.data.status,'removed');
    s.eq('removedFromStatus keeps the status it had',lo.data&&lo.data.removedFromStatus,'active');
    s.eq('removeReason is stored',lo.data&&lo.data.removeReason,'Entered by mistake');
    s.eq('removedBy is the username',lo.data&&lo.data.removedBy,'afnan');
    s.eq('removedByName is the display name',lo.data&&lo.data.removedByName,'Afnan');
    s.ok('removedAt is a time',lo.data&&typeof lo.data.removedAt==='number'&&lo.data.removedAt>1e12);
    s.eq('the employee effect is recorded on the loan (nothing is lost)',J(lo.data&&lo.data.removedEmployeeEffect),J({monthlyBefore:5000,monthlyAfter:0}));
    s.eq('the loan keeps its figures: nothing else is rewritten',Object.keys(lo.data||{}).sort().join(','),
      ['removeReason','removedAt','removedBy','removedByName','removedEmployeeEffect','removedFromStatus','status'].join(','));
    s.eq('employee document id',eo.id,'E1');
    s.eq('payroll field stops deducting (as Pause does)',eo.data&&eo.data.loanMonthlyDeduction,0);
    s.ok('loanBalance is NOT touched',eo.data&&!('loanBalance' in eo.data));
    s.eq('NO delete of any document',r.rec.deletes,0);
    s.eq('no write outside the one batch',r.rec.direct.length,0);
    const act=r.app.state.activity.filter(a=>a.action==='Loan removed');
    s.eq('one "Loan removed" activity row',act.length,1);
    s.ok('it names the loan, the status it had and the reason',act[0]&&/Alpha Loanee/.test(act[0].detail)&&/was active/.test(act[0].detail)&&/Entered by mistake/.test(act[0].detail));
    s.eq('local loan status',f.loans[0].status,'removed');
    s.eq('local employee deduction',f.employees[0].loanMonthlyDeduction,0);
    s.eq('the dialog closed',r.app.bodyCount('hrm-modal-back'),0);
    s.ok('toast says it was removed and kept',r.app.state.toasts.some(t=>/Loan removed/.test(t)));
    // double press AFTER success
    await r.app.run("window.loanRemoveConfirm()");
    s.eq('a press after success writes nothing more',r.rec.batches.length,1);
    s.eq('and logs nothing more',r.app.state.activity.filter(a=>a.action==='Loan removed').length,1);
    s.ok('before the remove the tiles counted it',tile(before,'Active Loans')==='3');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: removed leaves every tab but All, and every tile');
  try{
    const f=loanFixture();
    const r=rig({employees:f.employees,loans:f.loans});
    const T=()=>r.app.run('renderLoansPage()');
    r.app.run("_loanFilter='active'");const a0=T();
    const base={active:tile(a0,'Active Loans'),out:tile(a0,'Total Outstanding'),done:tile(a0,'Cleared YTD'),soon:tile(a0,'Completing This Month')};
    s.eq('before: 3 active loans',base.active,'3');
    s.eq('before: outstanding is the 3 active loans',base.out,'PKR 32,000');
    s.eq('before: one loan completes this month',base.soon,'1');
    r.app.run("window.loanRemove('L1')");r.app.el('ln-rm-reason').value='clean slate';
    await r.app.run("window.loanRemoveConfirm()");
    const a1=T();
    s.eq('after: Active Loans tile drops',tile(a1,'Active Loans'),'2');
    s.eq('after: Total Outstanding drops by the removed loan',tile(a1,'Total Outstanding'),'PKR 12,000');
    s.eq('after: Completing This Month drops',tile(a1,'Completing This Month'),'0');
    s.eq('after: Cleared YTD is untouched',tile(a1,'Cleared YTD'),base.done);
    s.ok('after: not on the Active tab',!a1.includes('Alpha Loanee'));
    for(const t of ['paused','completed']){
      r.app.run("_loanFilter='"+t+"'");
      s.ok('after: not on the '+t+' tab',!T().includes('Alpha Loanee'));
    }
    r.app.run("_loanFilter='all'");
    const all=T();
    s.ok('All still lists it',all.includes('Alpha Loanee'));
    s.eq('All shows exactly one Removed badge',count(all,'>Removed</span>'),1);
    s.ok('All shows who removed it and what it was',/Removed<\/span>\s*<span[^>]*> by Afnan/.test(all)&&/was active/.test(all));
    s.ok('All shows the reason',all.includes('Reason: clean slate'));
    s.eq('All: the removed card has no Remove, Pause or Resume button',
      count(all,"window.loanRemove('L1')")+count(all,"window.loanPause('L1')")+count(all,"window.loanResume('L1')"),0);
    s.eq('All: the other four cards keep their Remove buttons',count(all,'>Remove Loan<'),4);
    // stale buttons (a card drawn before the remove) must not un-remove it
    const w0=r.rec.batches.length+r.rec.direct.length;
    await r.app.run("window.loanPause('L1')");await r.app.run("window.loanResume('L1')");
    s.eq('a stale Pause/Resume cannot revive a removed loan: nothing written',r.rec.batches.length+r.rec.direct.length,w0);
    s.eq('...and the loan is still removed',f.loans[0].status,'removed');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: hostile text is escaped in the All view');
  try{
    const f=loanFixture();
    f.loans[1]=Object.assign({},f.loans[1],{status:'removed',removedBy:'afnan',removedByName:TAG,removeReason:TAG,removedFromStatus:TAG,removedAt:1790000000000});
    const r=rig({employees:f.employees,loans:f.loans});
    const all=r.app.run('renderLoansPage()');
    s.ok('the raw tag never reaches the markup',!all.includes('<img'));
    s.ok('it is shown as text',all.includes('&lt;img src=x onerror=alert(1)&gt;'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: paused and completed loans touch no employee field');
  try{
    const f=loanFixture();
    const r=rig({employees:f.employees,loans:f.loans});
    for(const id of ['L2','L3']){
      r.app.run("window.loanRemove('"+id+"')");r.app.el('ln-rm-reason').value='old';
      await r.app.run("window.loanRemoveConfirm()");
    }
    s.eq('two removals, two batches',r.rec.commits.length,2);
    s.ok('each batch holds ONLY the loan document',r.rec.commits.every(b=>b.length===1&&b[0].col==='loans'));
    s.eq('their removedFromStatus is paused / completed',r.rec.commits.map(b=>b[0].data.removedFromStatus).join(','),'paused,completed');
    s.ok('no removedEmployeeEffect recorded',r.rec.commits.every(b=>!('removedEmployeeEffect' in b[0].data)));
    s.eq('E2 untouched',J(f.employees[1]),J(loanFixture().employees[1]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: an employee with two active loans keeps the other one\'s deduction');
  try{
    const f=loanFixture();                 // E3 has L4 (1000, older) and L5 (3000, newer); employee field = 3000
    const r=rig({employees:f.employees,loans:f.loans});
    r.app.run("window.loanRemove('L5')");r.app.el('ln-rm-reason').value='dup';
    await r.app.run("window.loanRemoveConfirm()");
    s.eq('E3 falls back to the remaining active loan\'s monthly amount, not 0',f.employees[2].loanMonthlyDeduction,1000);
    s.eq('recorded on the loan',J(f.loans[4].removedEmployeeEffect),J({monthlyBefore:3000,monthlyAfter:1000}));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: payroll ignores a removed loan');
  try{
    const f=loanFixture();
    const r=rig({employees:f.employees,loans:f.loans});
    const rowsOf=async()=>(await r.app.run('_computePayrollForMonth("2026-12")')).rows;
    const e1=async rows=>rows.find(x=>x.employeeId==='E1');
    const b=await rowsOf();
    s.eq('before: E1 is deducted 5000 a month',(await e1(b)).loanDeduction,5000);
    r.app.run("window.loanRemove('L1')");r.app.el('ln-rm-reason').value='mistake';
    await r.app.run("window.loanRemoveConfirm()");
    const a=await rowsOf();
    s.eq('after: E1 is deducted nothing',(await e1(a)).loanDeduction,0);
    s.eq('after: E1 net is the full salary',(await e1(a)).netPayable,30000);
    s.eq('after: the payroll total for loans dropped by exactly that amount',
      (await r.app.run('_computePayrollForMonth("2026-12")')).totals.loan,b.reduce((t,x)=>t+x.loanDeduction,0)-5000);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Loans: double press writes once; a refused write changes nothing');
  try{
    const f=loanFixture();
    const r=rig({employees:f.employees,loans:f.loans});
    r.app.run("window.loanRemove('L1')");r.app.el('ln-rm-reason').value='twice';
    let release;r.rec.gate=new Promise(res=>{release=res;});
    const p1=r.app.run("window.loanRemoveConfirm()");
    const p2=r.app.run("window.loanRemoveConfirm()");   // second press while the first is in flight
    release();await Promise.all([p1,p2]);
    s.eq('two concurrent presses: ONE batch',r.rec.batches.length,1);
    s.eq('...ONE commit',r.rec.commits.length,1);
    s.eq('...ONE activity row',r.app.state.activity.filter(a=>a.action==='Loan removed').length,1);

    const g=loanFixture();
    const q=rig({employees:g.employees,loans:g.loans});
    const snapLoans=clone(g.loans),snapEmps=clone(g.employees);
    const beforeHtml=q.app.run('renderLoansPage()');
    q.rec.failAll=true;
    q.app.run("window.loanRemove('L1')");q.app.el('ln-rm-reason').value='will be refused';
    await q.app.run("window.loanRemoveConfirm()");
    s.eq('refused: loans unchanged',J(g.loans),J(snapLoans));
    s.eq('refused: employees unchanged',J(g.employees),J(snapEmps));
    s.eq('refused: the page and its tiles are unchanged',q.app.run('renderLoansPage()'),beforeHtml);
    s.ok('refused: a toast says so and that nothing changed',q.app.state.toasts.some(t=>/Remove failed/.test(t)&&/Nothing was changed/.test(t)));
    s.eq('refused: no activity row',q.app.state.activity.filter(a=>a.action==='Loan removed').length,0);
    s.eq('refused: the dialog stays open to retry',q.app.bodyCount('hrm-modal-back'),1);
    s.eq('refused: the confirm button is usable again',q.app.el('ln-rm-go').disabled,false);
    q.rec.failAll=false;
    await q.app.run("window.loanRemoveConfirm()");
    s.eq('a retry after the refusal works (the guard was released)',g.loans[0].status,'removed');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ════════════════════════ ADVANCES ════════════════════════
  function advFixture(){
    const emp=(id,name,status,adv,extra)=>Object.assign({_id:id,name,username:id.toLowerCase(),status,designation:'Tester',paygrade:'P1',basicSalary:30000,advanceBalance:adv,loanBalance:0,loanMonthlyDeduction:0},extra||{});
    const employees=[
      emp('A1','Fake Current One','active',10000),
      emp('A2','Fake Current Two','active',5000),
      emp('A3','Fake Dup Copy','inactive',20000),
      emp('A4','Fake Zero','active',0),
      emp('A5','Fake Inactive Zero','inactive',0),
      emp('A6','Fake Negative','active',-500)          // an oddity: not an "active advance"
    ];
    const adv=(id,emp,st,amt)=>({_id:id,employeeId:emp,employeeName:'Fake',amount:amt,status:st,requestedAt:1000,remainingBalance:amt});
    const advances=[adv('R1','A1','pending',1000),adv('R2','A2','approved',2000),adv('R3','A3','rejected',3000),adv('R4','A1','paid',4000)];
    return{employees,advances};
  }

  s.section('Advances: the tile and the button');
  try{
    const f=advFixture();
    const r=rig({page:'hrm-advances',employees:f.employees,advances:f.advances});
    const html=r.app.run('renderAdvancesPage()');
    s.eq('Active Advances reads the employees\' positive balances',tile(html,'Active Advances'),'PKR 35,000');
    s.ok('owner sees Clear active advances…',html.includes('window.advClearOpen()')&&html.includes('Clear active advances…'));
    s.ok('the + New Advance Request button is still there',html.includes('+ New Advance Request'));
    s.eq('shared predicate: the tile equals the clear\'s total (a negative balance is not an advance)',
      tile(html,'Active Advances'),'PKR '+r.app.run('_hrmActiveAdvancesTotal()').toLocaleString('en-PK'));
    s.eq('the rows the clear will touch are the positive-balance ones',r.app.run('_hrmAdvanceRows().map(e=>e._id).join(",")'),'A1,A2,A3');
    const rm=rig({session:MUSTAFA,page:'hrm-advances',employees:advFixture().employees});
    s.ok('Mustafa: no Clear button',!rm.app.run('renderAdvancesPage()').includes('advClearOpen'));
    const rw=rig({session:WORKER,page:'hrm-advances',employees:advFixture().employees});
    s.ok('a worker: no Clear button',!rw.app.run('renderAdvancesPage()').includes('advClearOpen'));
    const z=advFixture();z.employees.forEach(e=>{e.advanceBalance=0;});
    const rz=rig({page:'hrm-advances',employees:z.employees});
    const hz=rz.app.run('renderAdvancesPage()');
    s.eq('at zero the tile reads PKR 0',tile(hz,'Active Advances'),'PKR 0');
    s.ok('at zero the Clear button is hidden',!hz.includes('advClearOpen'));
    rz.app.run('window.advClearOpen()');
    s.eq('at zero the dialog will not open either',rz.app.bodyCount('hrm-modal-back'),0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Advances: non-owners are refused by the handlers');
  try{
    for(const [who,sess] of [['Mustafa',MUSTAFA],['a worker',WORKER]]){
      const f=advFixture();
      const r=rig({session:sess,page:'hrm-advances',employees:f.employees});
      r.app.run('window.advClearOpen()');
      s.eq(who+': the dialog does not open',r.app.bodyCount('hrm-modal-back'),0);
      r.app.run("_advClearSnap={n:3,total:35000}");
      r.app.el('adv-clear-reason').value='trying';r.app.el('adv-clear-word').value='CLEAR';
      await r.app.run('window.advClearConfirm()');
      s.eq(who+': nothing written',r.rec.batches.length+r.rec.direct.length,0);
      s.eq(who+': balances untouched',r.app.run('_hrmActiveAdvancesTotal()'),35000);
      s.ok(who+': told it is owners only',r.app.state.toasts.some(t=>/owners only/i.test(t)));
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Advances: the dialog states the count and the total, and gates the button');
  try{
    const f=advFixture();
    const r=rig({page:'hrm-advances',employees:f.employees,advances:f.advances});
    r.app.run('window.advClearOpen()');
    const m=r.app.bodyHtml('hrm-modal-back');
    s.eq('opening writes nothing',r.rec.batches.length+r.rec.direct.length,0);
    s.ok('it states the TOTAL',m.includes('>PKR 35,000<'));
    s.ok('it states the COUNT',m.includes('>3 employee records<'));
    s.ok('it splits current from deactivated records',m.includes('2 current (PKR 15,000)')&&m.includes('1 deactivated (PKR 20,000)'));
    s.ok('it says nothing is deleted and requests are not changed',/Nothing is deleted/.test(m)&&/not changed/.test(m));
    s.ok('the confirm button starts disabled',/id="adv-clear-go"[^>]*\sdisabled/.test(m));
    // the enable rule
    const en=(reason,word)=>{r.app.el('adv-clear-reason').value=reason;r.app.el('adv-clear-word').value=word;r.app.run('window._advClearCheck()');return r.app.el('adv-clear-go').disabled===false;};
    s.eq('reason alone does not enable it',en('stale test rows',''),false);
    s.eq('the word alone does not enable it',en('','CLEAR'),false);
    s.eq('a lower-case word does not enable it',en('stale test rows','clear'),false);
    s.eq('reason + CLEAR enables it',en('stale test rows','CLEAR'),true);
    // and the HANDLER does not trust the disabled attribute
    r.app.el('adv-clear-word').value='clear';
    await r.app.run('window.advClearConfirm()');
    s.eq('handler: wrong word writes nothing',r.rec.batches.length,0);
    s.ok('handler: and says to type CLEAR',r.app.state.toasts.some(t=>/Type CLEAR/.test(t)));
    r.app.el('adv-clear-word').value='CLEAR';r.app.el('adv-clear-reason').value='  ';
    await r.app.run('window.advClearConfirm()');
    s.eq('handler: a blank reason writes nothing',r.rec.batches.length,0);
    s.ok('handler: and says a reason is required',r.app.state.toasts.some(t=>/reason is required/i.test(t)));
    r.app.el('adv-clear-reason').value='x'.repeat(301);
    await r.app.run('window.advClearConfirm()');
    s.eq('handler: a reason over 300 characters is refused',r.rec.batches.length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Advances: clearing — what is written, and what is not');
  try{
    const f=advFixture();
    f.employees[0].advanceClears=[{at:1,by:'afnan',byName:'Afnan',amount:777,reason:'earlier clear'}];   // history must survive
    const reqSnap=clone(f.advances);
    const r=rig({page:'hrm-advances',employees:f.employees,advances:f.advances});
    r.app.run('window.advClearOpen()');
    r.app.el('adv-clear-reason').value='Starting from a clean slate';r.app.el('adv-clear-word').value='CLEAR';
    await r.app.run('window.advClearConfirm()');
    s.eq('one batch',r.rec.commits.length,1);
    const ops=r.rec.commits[0]||[];
    s.eq('it touches exactly the three records that count toward Active Advances',ops.map(o=>o.id).join(','),'A1,A2,A3');
    s.ok('every write is to employees, none to advance_requests',ops.every(o=>o.col==='employees'&&o.op==='update'));
    s.ok('each sets advanceBalance to 0',ops.every(o=>o.data.advanceBalance===0));
    s.eq('the amounts are kept on each record',ops.map(o=>o.data.advanceClears[o.data.advanceClears.length-1].amount).join(','),'10000,5000,20000');
    const last=ops[0].data.advanceClears[ops[0].data.advanceClears.length-1];
    s.ok('each entry carries who, when and why',last.by==='afnan'&&last.byName==='Afnan'&&typeof last.at==='number'&&last.reason==='Starting from a clean slate');
    s.eq('an earlier clear is kept, not overwritten (history appended)',ops[0].data.advanceClears.length,2);
    s.eq('...the earlier entry is intact',ops[0].data.advanceClears[0].amount,777);
    s.ok('only advanceBalance, advanceClears and updatedAt change on the employee',ops.every(o=>Object.keys(o.data).sort().join()==='advanceBalance,advanceClears,updatedAt'));
    s.eq('NO delete of any document',r.rec.deletes,0);
    s.eq('no write outside the batch',r.rec.direct.length,0);
    s.eq('advance requests (pending, approved, rejected, paid) are untouched',J(f.advances),J(reqSnap));
    s.eq('the zero and negative records are untouched',f.employees.slice(3).map(e=>e.advanceBalance).join(','),'0,0,-500');
    const act=r.app.state.activity.filter(a=>a.action==='Advances cleared');
    s.eq('one summary activity row',act.length,1);
    s.ok('it carries the count, the total and the reason',act[0]&&/3 employee records/.test(act[0].detail)&&/PKR 35,000/.test(act[0].detail)&&/clean slate/.test(act[0].detail));
    s.ok('it names nobody',act[0]&&!/Fake/.test(act[0].detail));
    const html=r.app.el('main-content').innerHTML;
    s.eq('the tile now reads PKR 0',tile(html,'Active Advances'),'PKR 0');
    s.ok('the Clear button is gone',!html.includes('advClearOpen'));
    s.eq('the dialog closed',r.app.bodyCount('hrm-modal-back'),0);
    s.ok('toast reports how many were cleared',r.app.state.toasts.some(t=>/Cleared 3 employee records/.test(t)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Advances: the payroll after a clear');
  try{
    const f=advFixture();
    const r=rig({page:'hrm-advances',employees:f.employees,advances:f.advances});
    const before=(await r.app.run('_computePayrollForMonth("2026-12")')).rows.find(x=>x.employeeId==='A1');
    s.eq('before: A1 is deducted the advance',before.advanceDeduction,10000);
    r.app.run('window.advClearOpen()');r.app.el('adv-clear-reason').value='clean';r.app.el('adv-clear-word').value='CLEAR';
    await r.app.run('window.advClearConfirm()');
    const after=(await r.app.run('_computePayrollForMonth("2026-12")')).rows.find(x=>x.employeeId==='A1');
    s.eq('after: no advance is deducted',after.advanceDeduction,0);
    s.eq('payslips already generated live in another collection: nothing here writes to payslips/payroll_runs',
      r.rec.commits.concat(r.rec.direct).flat().filter(o=>o&&(o.col==='payslips'||o.col==='payroll_runs')).length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Advances: batches of 500, a refused batch stops the run and says how far it got');
  try{
    const mk=n=>{const f=advFixture();f.employees=[];for(let i=0;i<n;i++)f.employees.push({_id:'B'+i,name:'Fake '+i,username:'b'+i,status:i%2?'active':'inactive',advanceBalance:100,designation:'T',paygrade:'P1'});return f;};
    // all good
    let f=mk(1203);let r=rig({page:'hrm-advances',employees:f.employees});
    r.app.run('window.advClearOpen()');r.app.el('adv-clear-reason').value='bulk';r.app.el('adv-clear-word').value='CLEAR';
    await r.app.run('window.advClearConfirm()');
    s.eq('1,203 records go in batches of 500, 500 and 203',r.rec.batches.map(b=>b.length).join(','),'500,500,203');
    s.eq('all three commit',r.rec.commits.length,3);
    s.eq('afterwards the tile reads PKR 0',tile(r.app.el('main-content').innerHTML,'Active Advances'),'PKR 0');
    s.eq('...and every record is 0',f.employees.filter(e=>e.advanceBalance!==0).length,0);
    // second batch refused
    f=mk(1203);r=rig({page:'hrm-advances',employees:f.employees});
    r.rec.failBatch.add(1);
    r.app.run('window.advClearOpen()');r.app.el('adv-clear-reason').value='bulk';r.app.el('adv-clear-word').value='CLEAR';
    await r.app.run('window.advClearConfirm()');
    s.eq('a refused batch STOPS the run: the third batch is never tried',r.rec.batches.length,2);
    s.eq('only the first batch committed',r.rec.commits.length,1);
    s.eq('exactly the first 500 are cleared',f.employees.filter(e=>e.advanceBalance===0).length,500);
    s.eq('the other 703 are untouched',f.employees.filter(e=>e.advanceBalance===100).length,703);
    s.ok('the toast says how far it got and that a batch was refused',r.app.state.toasts.some(t=>/cleared 500 of 1203/.test(t)&&/refused/.test(t)));
    s.ok('the activity row says PARTIAL',r.app.state.activity.some(a=>a.action==='Advances cleared'&&/PARTIAL, 703 not cleared/.test(a.detail)&&/500 employee records/.test(a.detail)));
    s.eq('the tile shows what is still outstanding',tile(r.app.el('main-content').innerHTML,'Active Advances'),'PKR 70,300');
    s.ok('the Clear button is still offered for the rest',r.app.el('main-content').innerHTML.includes('advClearOpen'));
    // first batch refused: nothing cleared at all
    f=mk(40);r=rig({page:'hrm-advances',employees:f.employees});
    r.rec.failAll=true;
    r.app.run('window.advClearOpen()');r.app.el('adv-clear-reason').value='bulk';r.app.el('adv-clear-word').value='CLEAR';
    await r.app.run('window.advClearConfirm()');
    s.ok('nothing cleared: the toast says so',r.app.state.toasts.some(t=>/Nothing was cleared/.test(t)));
    s.eq('nothing cleared: every record unchanged',f.employees.filter(e=>e.advanceBalance!==100).length,0);
    s.eq('nothing cleared: no activity row',r.app.state.activity.filter(a=>a.action==='Advances cleared').length,0);
    s.eq('nothing cleared: the dialog stays open',r.app.bodyCount('hrm-modal-back'),1);
    s.eq('nothing cleared: the button is usable again',r.app.el('adv-clear-go').disabled,false);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Advances: double press, and a stale dialog');
  try{
    const f=advFixture();
    const r=rig({page:'hrm-advances',employees:f.employees});
    r.app.run('window.advClearOpen()');r.app.el('adv-clear-reason').value='twice';r.app.el('adv-clear-word').value='CLEAR';
    let release;r.rec.gate=new Promise(res=>{release=res;});
    const p1=r.app.run('window.advClearConfirm()');
    const p2=r.app.run('window.advClearConfirm()');
    release();await Promise.all([p1,p2]);
    s.eq('two concurrent presses: ONE batch',r.rec.batches.length,1);
    s.eq('...ONE activity row',r.app.state.activity.filter(a=>a.action==='Advances cleared').length,1);

    const g=advFixture();
    const q=rig({page:'hrm-advances',employees:g.employees});
    q.app.run('window.advClearOpen()');q.app.el('adv-clear-reason').value='stale';q.app.el('adv-clear-word').value='CLEAR';
    g.employees[0].advanceBalance=12000;           // the figure moves after the dialog opened
    await q.app.run('window.advClearConfirm()');
    s.eq('the figures changed since the dialog opened: nothing is written',q.rec.batches.length,0);
    s.ok('...and the owner is told to look again',q.app.state.toasts.some(t=>/changed since that window opened/.test(t)));
    s.eq('...the dialog is closed',q.app.bodyCount('hrm-modal-back'),0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ════════════════════════ guards that matter at the source ════════════════════════
  s.section('Source: no document is ever deleted by the new code, and no render writes');
  try{
    const fs=require('fs'),src=fs.readFileSync(require('path').join(harness.ROOT,'js/hrm.js'),'utf8');
    const seg=(from,to)=>{const a=src.indexOf(from),b=src.indexOf(to,a);return a>=0&&b>a?src.slice(a,b):'';};
    // only the NEW code: the soft-remove helpers, the Clear handlers and the Remove Loan handlers
    const block=seg('// SOFT REMOVE (Dec 2026)','// ADVANCES PAGE')+seg('// ── Clear active advances','// LOANS PAGE')+seg('// ── Remove Loan (owners only','// POLICY ENGINE PAGE');
    s.ok('found the soft-remove code',block.length>3000);
    s.ok('it never calls deleteDoc or batch.delete',!/deleteDoc\(|batch\.delete\(/.test(block));
    s.ok('it has no native confirm()/prompt() (the module\'s own dialog is used)',!/(^|[^\w.])(confirm|prompt)\(/.test(block));
    const render=src.slice(src.indexOf('function renderAdvancesPage'),src.indexOf('function _renderAdvList'));
    const rl=src.slice(src.indexOf('function renderLoansPage'),src.indexOf('window.loanSetFilter'));
    s.ok('renderAdvancesPage and renderLoansPage contain no write call',!/updateDoc\(|setDoc\(|writeBatch\(|addDoc\(|deleteDoc\(|logActivity\(/.test(render+rl));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};

/* ───────────────────────────────────────────────────────────
   Advances: Mustafa may approve, reject and mark paid (Dec 2026, Afnan's explicit grant) — js/hrm.js.

   What is held (each guard was reverted once in a scratch copy; the named assertion failed):
   - _canApproveAdvances = afnan, ammar, mustafa BY USERNAME; Arfat (also role 'manager') and workers are refused;
   - _canApproveHRMOps is unchanged (owners only) and still gates Clear active advances, Remove Loan;
   - the three handlers, driven for real as each user: allowed = the right fields are written (the request, the
     employee's advanceBalance on approve, the notice to the employee); refused = nothing written, a toast;
   - the card shows the buttons only to an approver;
   - a pending request raised by anyone but Mustafa also notifies Mustafa (forRole 'owner' never reaches a manager);
   - auto-approve on CREATE stays owner-only (Mustafa's own request is pending, he approves it from the list).

   FAKE names and amounts only — this repo is public. No real Firestore: the write API is replaced with recorders.
   ─────────────────────────────────────────────────────────── */
'use strict';
const harness=require('./harness');
const {loadApp,suite}=harness;

const AFNAN={uid:'u1',name:'Afnan',u:'afnan',title:'Co-Founder',role:'owner',email:'afnan@groovy.op'};
const AMMAR={uid:'u2',name:'Ammar',u:'ammar',title:'Co-Founder',role:'owner',email:'ammar@groovy.op'};
const MUSTAFA={uid:'u3',name:'Mustafa',u:'mustafa',title:'Manager',role:'manager',email:'mustafa@groovy.op'};
const ARFAT={uid:'u4',name:'Arfat',u:'arfat',title:'Manager',role:'manager',email:'arfat@groovy.op'};
const WORKER={uid:'u5',name:'Zed Worker',u:'zed',title:'Worker',role:'worker',email:'zed@groovy.op'};

function rig(sess){
  const rec={direct:[],seq:0};
  const employees=[
    {_id:'E1',name:'Fake One',username:'f1',status:'active',designation:'Tester',paygrade:'P1',basicSalary:30000,advanceBalance:1000},
    {_id:'E2',name:'Fake Two',username:'f2',status:'active',designation:'Tester',paygrade:'P1',basicSalary:30000,advanceBalance:0}
  ];
  const adv=(id,status,extra)=>Object.assign({_id:id,id,employeeId:'E1',employeeName:'Fake One',amount:5000,reason:'test',requestedBy:'Someone',requestedAt:1000,
    status,approvedBy:'',approvedAt:0,rejectionReason:'',paidVia:'',paidOn:'',paidBy:'',monthDeductionPlan:1,remainingBalance:5000},extra||{});
  const advances=[adv('A1','pending'),adv('A2','approved',{approvedBy:'Afnan',approvedAt:2000,paidVia:'cash'}),adv('A3','pending')];
  const globals={
    hrmPolicies:null,_advTab:'all',_icon:()=> '',
    allEmployees:employees,allAdvances:advances,allHRMNotifs:[],
    collection:(db,n)=>({__col:n}),
    doc:(a,b,c)=>a&&a.__col?{col:a.__col,id:'auto'+(++rec.seq)}:{col:b,id:c},
    updateDoc:async(r,p)=>{rec.direct.push({op:'update',col:r.col,id:r.id,data:p});},
    setDoc:async(r,p)=>{rec.direct.push({op:'set',col:r.col,id:r.id,data:p});},
    addDoc:async(r,p)=>{rec.direct.push({op:'add',data:p});return{id:'x'};},
    deleteDoc:async()=>{rec.direct.push({op:'delete'});},
    // advApprove is one transaction now (16 Dec 2026 audit fix): a minimal one over the same arrays; its writes are recorded like updateDoc's
    runTransaction:async(db,fn)=>{
      const buf=[];
      const tx={
        get:async r=>{const arr=r.col==='advance_requests'?advances:employees;const d=arr.find(x=>x._id===r.id);return{exists:()=>!!d,data:()=>d?JSON.parse(JSON.stringify(d)):undefined};},
        set(r,p){buf.push({op:'set',col:r.col,id:r.id,data:p});return tx;},
        update(r,p){buf.push({op:'update',col:r.col,id:r.id,data:p});return tx;}
      };
      const res=await fn(tx);buf.forEach(w=>rec.direct.push(w));return res;
    },
    prompt:(m)=>/payment method/i.test(String(m))?'cash':'a real reason',storeNotifications:[]
  };
  const app=loadApp({files:['js/hrm.js'],session:sess,currentPage:'hrm-advances',globals});
  return{app,rec,employees,advances,toasts:()=>app.state.toasts,
    writes:()=>rec.direct.filter(d=>d.col!=='hrm_notifications'),
    notes:()=>rec.direct.filter(d=>d.col==='hrm_notifications').map(d=>d.data)};
}
const count=(h,sub)=>h.split(sub).length-1;

module.exports=async function(){
  const s=suite('hrm-advances-mustafa');

  s.section('the helper: by username, narrower helpers unchanged');
  try{
    const r={};
    for(const [k,u] of [['afnan',AFNAN],['ammar',AMMAR],['mustafa',MUSTAFA],['arfat',ARFAT],['zed',WORKER]]){
      const x=rig(u);r[k]=[!!x.app.run('_canApproveAdvances()'),!!x.app.run('_canApproveHRMOps()')];
    }
    s.ok('afnan and ammar: both true',r.afnan[0]&&r.afnan[1]&&r.ammar[0]&&r.ammar[1]);
    s.ok('mustafa: advances true',r.mustafa[0]===true);
    s.ok('mustafa: _canApproveHRMOps STAYS false (owners only)',r.mustafa[1]===false);
    s.ok('arfat (same role manager): both false',r.arfat[0]===false&&r.arfat[1]===false);
    s.ok('a worker: both false',r.zed[0]===false&&r.zed[1]===false);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the card: buttons only for an approver');
  try{
    const x=rig(MUSTAFA);
    const pend=x.app.run("_advCardHTML(allAdvances[0])"),appr=x.app.run("_advCardHTML(allAdvances[1])");
    s.ok('Mustafa sees Approve and Reject on a pending request',pend.includes("window.advApprove('A1')")&&pend.includes("window.advReject('A1')"));
    s.ok('Mustafa sees Mark Paid on an approved, unpaid one',appr.includes("window.advMarkPaid('A2')"));
    for(const [who,sess] of [['Arfat',ARFAT],['a worker',WORKER]]){
      const y=rig(sess);
      const p=y.app.run("_advCardHTML(allAdvances[0])"),a=y.app.run("_advCardHTML(allAdvances[1])");
      s.ok(who+': no approve / reject / mark-paid button on the card',!/advApprove|advReject|advMarkPaid/.test(p+a));
    }
    // Clear active advances is NOT part of the grant
    const pg=x.app.run('renderAdvancesPage()');
    s.eq('Mustafa: the Clear active advances button is still hidden',count(pg,'advClearOpen'),0);
    s.eq('afnan: the Clear active advances button is shown',count(rig(AFNAN).app.run('renderAdvancesPage()'),'advClearOpen'),1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Mustafa: approve writes the request, the employee balance and the notice');
  try{
    const x=rig(MUSTAFA);
    await x.app.run("window.advApprove('A1')");
    const w=x.writes();
    const req=w.find(d=>d.col==='advance_requests'),emp=w.find(d=>d.col==='employees');
    s.ok('the request is updated to approved by Mustafa, payment method recorded',!!req&&req.id==='A1'&&req.data.status==='approved'&&req.data.approvedBy==='Mustafa'&&req.data.paidVia==='cash'&&req.data.approvedAt>0);
    s.ok('the employee advanceBalance moved by the amount (1000 + 5000)',!!emp&&emp.id==='E1'&&emp.data.advanceBalance===6000);
    s.eq('exactly two document writes (request, employee)',w.length,2);
    s.ok('the employee is notified',x.notes().some(n=>n.type==='advance_approved'&&n.forUser==='f1'));
    s.ok('the activity row is written',x.app.state.activity.some(a=>a.action==='Advance approved'));
    s.ok('no refusal toast',!x.toasts().some(t=>/not allowed/i.test(t)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Mustafa: reject writes the reason and touches no balance');
  try{
    const x=rig(MUSTAFA);
    await x.app.run("window.advReject('A3')");
    const w=x.writes();
    s.eq('one document write',w.length,1);
    s.ok('the request is rejected with the reason, by Mustafa',w[0]&&w[0].col==='advance_requests'&&w[0].id==='A3'&&w[0].data.status==='rejected'&&w[0].data.rejectionReason==='a real reason'&&w[0].data.approvedBy==='Mustafa');
    s.ok('the employee record is not written',!w.some(d=>d.col==='employees'));
    s.ok('the employee is told it was rejected',x.notes().some(n=>n.type==='advance_rejected'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Mustafa: mark paid writes status, date and who');
  try{
    const x=rig(MUSTAFA);
    await x.app.run("window.advMarkPaid('A2')");
    const w=x.writes();
    s.eq('one document write',w.length,1);
    s.ok('paid, with a YYYY-MM-DD day and Mustafa as payer',w[0]&&w[0].id==='A2'&&w[0].data.status==='paid'&&/^\d{4}-\d{2}-\d{2}$/.test(w[0].data.paidOn)&&w[0].data.paidBy==='Mustafa');
    s.ok('the employee balance is not touched again at payment',!w.some(d=>d.col==='employees'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the owners still can');
  try{
    for(const [who,sess] of [['afnan',AFNAN],['ammar',AMMAR]]){
      const x=rig(sess);
      await x.app.run("window.advApprove('A1')");await x.app.run("window.advMarkPaid('A2')");await x.app.run("window.advReject('A3')");
      const w=x.writes();
      s.ok(who+': approve, mark paid and reject all wrote',w.filter(d=>d.col==='advance_requests').length===3&&w.some(d=>d.col==='employees'));
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Arfat and a worker: every handler refuses and writes nothing');
  try{
    for(const [who,sess] of [['Arfat',ARFAT],['a worker',WORKER]]){
      const x=rig(sess);
      await x.app.run("window.advApprove('A1')");await x.app.run("window.advReject('A3')");await x.app.run("window.advMarkPaid('A2')");
      s.eq(who+': nothing written',x.rec.direct.length,0);
      s.eq(who+': a refusal toast for each of the three',x.toasts().filter(t=>/not allowed/i.test(t)).length,3);
      s.ok(who+': the requests are untouched',x.advances[0].status==='pending'&&x.advances[1].status==='approved'&&x.advances[2].status==='pending');
      s.eq(who+': the employee balance is untouched',x.employees[0].advanceBalance,1000);
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Mustafa is NOT given the owner-only advance and loan tools');
  try{
    const x=rig(MUSTAFA);
    x.app.run("window.advClearOpen()");
    s.eq('Clear active advances: no dialog opens',x.app.bodyCount('hrm-modal-back'),0);
    s.ok('Clear active advances: told owners only',x.toasts().some(t=>/owners only/i.test(t)));
    x.app.run("window.loanRemove('L1')");
    s.ok('Remove Loan: told owners only',x.toasts().filter(t=>/owners only/i.test(t)).length>=2);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('creating a request: auto-approve stays owner-only; Mustafa is told of others\' requests');
  try{
    const submit=async(sess)=>{
      const x=rig(sess);
      x.app.el('adv-emp').value='E2';x.app.el('adv-amt').value='4000';x.app.el('adv-reason').value='fake reason';
      x.app.el('adv-plan').value='1';x.app.el('adv-notes').value='';
      await x.app.run("window.advSubmitRequest()");
      return x;
    };
    const m=await submit(MUSTAFA);
    const mReq=m.writes().find(d=>d.col==='advance_requests');
    s.ok('Mustafa\'s own request is pending (not auto-approved)',!!mReq&&mReq.data.status==='pending'&&!m.writes().some(d=>d.col==='employees'));
    s.ok('the owners are notified, Mustafa is not told about his own',m.notes().some(n=>n.forRole==='owner')&&!m.notes().some(n=>n.forUser==='mustafa'));
    const a=await submit(ARFAT);
    const aReq=a.writes().find(d=>d.col==='advance_requests');
    s.ok('Arfat\'s request is pending',!!aReq&&aReq.data.status==='pending');
    s.ok('the owners AND Mustafa (by user) are notified',a.notes().some(n=>n.forRole==='owner')&&a.notes().some(n=>n.forUser==='mustafa'&&n.type==='advance_request'&&n.actionUrl==='hrm-advances'));
    s.ok('Arfat is not notified',!a.notes().some(n=>n.forUser==='arfat'));
    const o=await submit(AFNAN);
    const oReq=o.writes().find(d=>d.col==='advance_requests');
    s.ok('an owner\'s request is auto-approved and raises no approval request',!!oReq&&oReq.data.status==='approved'&&!o.notes().some(n=>n.type==='advance_request'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s.done?s.done():s;
};

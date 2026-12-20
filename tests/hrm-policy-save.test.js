/* ───────────────────────────────────────────────────────────
   Policy Engine save (16 Dec 2026, Ammar): js/hrm.js `policySave`.
   Drives the REAL js/hrm.js over the fake Firestore of tests/hrm-fake-db.js. All people are FAKE.
   Held here:
     · a cancelled / empty / whitespace reason shows "Reason needed. Nothing was saved." and writes nothing (no doc change, no log row)
     · after a save, what the owner typed (unsaved) in the OTHER pol-<key> inputs is still there after the page re-renders; the
       document only changed for the saved key. The fake page rebuilds every pol-* input from the HTML on re-render, like a browser.
     · a plain successful save still writes the document, one policy_change_log row and the "Policy saved" toast
   Not proven: a real browser, real Firestore. ─────────────────────────────────────────────────── */
'use strict';
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const J=JSON.stringify;
const NOW=Date.UTC(2026,11,10,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<8;i++)await tick();};

function mkApp(prompt){
  const db=makeDb({'hrm_policies/main':clone(POLICY)},{allow:hrmAllow(()=>app.ctx.session.u)});
  const rt=makeRtdb({});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(POLICY),allEmployees:[],allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,_icon:()=>'',auth:{currentUser:null},prompt
  });
  const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-policy',globals});
  // Like a browser: assigning the page's innerHTML rebuilds every pol-<key> input from the markup (value attribute / selected option).
  const main=app.el('main-content');
  main.__html='';
  Object.defineProperty(main,'innerHTML',{get(){return this.__html;},set(h){
    this.__html=h;
    String(h).replace(/<input[^>]*id="pol-([A-Za-z0-9_]+)"[^>]*?value="([^"]*)"/g,(_,k,v)=>{app.el('pol-'+k).value=v;return'';});
    String(h).replace(/<select[^>]*id="pol-([A-Za-z0-9_]+)"[^>]*>([\s\S]*?)<\/select>/g,(_,k,body)=>{
      const m=/<option value="([^"]*)"\s+selected/.exec(body);app.el('pol-'+k).value=m?m[1]:'';return'';});
  }});
  return{app,db,F:app.ctx,show:()=>{main.innerHTML=app.ctx.renderPolicyEnginePage();},W:()=>app.ctx.window,toasts:app.state.toasts,
    rows:()=>db.ids('policy_change_log').length,doc:()=>db.get('hrm_policies/main')};
}

module.exports=async function(){
  const s=suite('hrm-policy-save');

  s.section('a reason that is cancelled, empty or only spaces');
  for(const [label,answer] of [['cancelled (null)',null],['empty',''],['whitespace','   ']]){
    const x=mkApp(()=>answer);
    x.show();
    x.app.el('pol-lateGraceMinutes').value='45';
    const before=J(x.doc());
    await x.W().policySave('lateGraceMinutes');await settle();
    s.ok(label+': the owner is told nothing was saved',x.toasts.indexOf('Reason needed. Nothing was saved.')>=0,J(x.toasts));
    s.ok(label+': the document is unchanged and there are 0 log rows',J(x.doc())===before&&x.rows()===0);
  }

  s.section('other fields keep what was typed');
  {
    const x=mkApp(()=>'because');
    x.show();
    x.app.el('pol-lateGraceMinutes').value='45';           // typed, not saved
    x.app.el('pol-defaultShiftEnd').value='18:00';         // typed, not saved
    x.app.el('pol-workingDaysPerMonth').value='28';        // the one saved
    await x.W().policySave('workingDaysPerMonth');await settle();
    s.ok('the saved key is in the document',x.doc().workingDaysPerMonth===28,J(x.doc().workingDaysPerMonth));
    s.ok('the two typed fields are still in their inputs after the re-render',x.app.el('pol-lateGraceMinutes').value==='45'&&x.app.el('pol-defaultShiftEnd').value==='18:00',
      x.app.el('pol-lateGraceMinutes').value+' / '+x.app.el('pol-defaultShiftEnd').value);
    s.ok('the document did not change for the two typed fields',x.doc().lateGraceMinutes===30&&x.doc().defaultShiftEnd==='17:00');
    s.ok('an untouched field shows its stored value',x.app.el('pol-lateCountBeforeAbsent').value==='3',x.app.el('pol-lateCountBeforeAbsent').value);
    s.ok('the saved field shows the saved value',x.app.el('pol-workingDaysPerMonth').value==='28');
  }

  s.section('a plain save still works');
  {
    const x=mkApp(()=>'  new grace  ');
    x.show();
    x.app.el('pol-lateGraceMinutes').value='40';
    await x.W().policySave('lateGraceMinutes');await settle();
    const logs=x.db.ids('policy_change_log').map(i=>x.db.get('policy_change_log/'+i));
    s.ok('the document holds the new value',x.doc().lateGraceMinutes===40);
    s.ok('one log row: key, old, new, trimmed reason',logs.length===1&&logs[0].policyKey==='lateGraceMinutes'&&logs[0].oldValue===30&&logs[0].newValue===40&&logs[0].reason==='new grace',J(logs[0]));
    s.ok('the "Policy saved" toast shows',x.toasts.indexOf('Policy saved ✓')>=0,J(x.toasts));
  }
  s.section('Working Days Per Month: whole number 1 to 31 only');
  for(const v of ['1','26','31']){
    const x=mkApp(()=>'ok');x.show();
    x.app.el('pol-workingDaysPerMonth').value=v;
    await x.W().policySave('workingDaysPerMonth');await settle();
    s.ok(v+' is accepted and written',x.doc().workingDaysPerMonth===Number(v)&&x.rows()===(v==='26'?0:1),J(x.doc().workingDaysPerMonth));
  }
  for(const v of ['0','32','26.5','','abc','-5','  ']){
    const x=mkApp(()=>'because');x.show();
    x.app.el('pol-lateGraceMinutes').value='45';           // another typed field must not be saved or lost
    x.app.el('pol-workingDaysPerMonth').value=v;
    const before=J(x.doc());
    await x.W().policySave('workingDaysPerMonth');await settle();
    s.ok(JSON.stringify(v)+' is refused with the plain message',x.toasts.indexOf('Enter a whole number from 1 to 31')>=0,J(x.toasts));
    s.ok(JSON.stringify(v)+': nothing written (document unchanged, 0 log rows)',J(x.doc())===before&&x.rows()===0);
    s.ok(JSON.stringify(v)+': the other typed field is still in its box',x.app.el('pol-lateGraceMinutes').value==='45');
  }
  s.ok('the error text has no dash',!/[\u2014\u2013]/.test('Enter a whole number from 1 to 31'));
  return s;
};

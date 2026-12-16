/* ───────────────────────────────────────────────────────────
   Employee exit (Dec 2026). The plan: hrm-build-plans-1.md section B (owner sign-off: Ammar, 16 Dec 2026). Drives the REAL js/hrm-exit.js over the fake Firestore of
   tests/hrm-fake-db.js + tests/hrm-corr-scenario.js. Clock fixed: Thursday 2026-12-10, 13:00 in Pakistan. All people are FAKE ("Employee A") — this repo is public.

   PHASE 1 (policy, the document, the checklist, the audit, the status table, the Exits page)
     · hexitPolicy: OFF by default, only a literal true switches it on; the notice days are 0 = "not set"
     · hexitValidate / hexitBuild: reason mandatory, Karachi days, last day >= notice day, a short notice needs a note, one open exit per person
     · hexitStatusBuild: the table, void needs a reason (never a delete), reopen starts clean, nothing moves while the switch is off
     · hexitTickBuild: the NAMED signed-in user and a time; a loan or advance balance on the record needs a note
     · hexitStart / hexitMove / hexitTick over the fake Firestore: fresh read, stale, unread fails closed, notifications, the audit trail
     · the page: createElement + textContent (hostile text never becomes markup), who sees it; wiring: rules equal the JS, load order, precache, nav
     · the "breaks" proofs: each guard fails when undone (failing-first proof, mutated source)
   PHASE 2 (settlement) and PHASE 3 (close, printed statement, rehire guard): sections below.
   Not proven: a real screen, real Firestore (the rules are run in the emulator by tests/rules-emulator-hrm-exit.js, by hand), a printed statement. ───────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const SC=require('./hrm-corr-scenario');
const domkit=require('./ph-dom');
const HX=require('../js/hrm-exit.js');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;

const POLICY={exitActive:true,exitNoticeDays:0};
const POL=HX.hexitPolicy(POLICY);
const TODAY='2026-12-10';
const E1={_id:'e1',name:'Employee A',username:'e1',status:'active',joinDate:'2024-03-01',basicSalary:30000,loanBalance:0,advanceBalance:0};
const IN=(over)=>Object.assign({type:'resignation',noticeGivenDate:'2026-12-10',lastWorkingDay:'2026-12-24',reason:'Moving to another city',noticeNote:''},over||{});
const CTX=(over)=>Object.assign({policy:POL,today:TODAY,existing:null},over||{});
function loadMut(from,to){
  const src=read('js/hrm-exit.js');
  if(src.indexOf(from)<0)throw new Error('mutation target not found: '+from.slice(0,50));
  const sandbox={module:{exports:{}},console};
  vm.runInNewContext(src.replace(from,to),sandbox,{filename:'hrm-exit.mut.js'});
  return sandbox.module.exports;
}
// a stored exit as the app would have written it
function row(over){
  const b=HX.hexitBuild(E1,IN(),'afnan','Owner One',1000,CTX());
  return Object.assign({_id:'e1'},b.data,over||{});
}

module.exports=async function(){
  const s=suite('hrm-exit');

  // ═══════════════ PHASE 1 ═══════════════
  s.section('hexitPolicy: exit is OFF and the notice period is not set until the owner says so');
  {
    const d=HX.hexitPolicy(undefined);
    s.ok('no policy at all: inactive, notice days 0',d.active===false&&d.noticeDays===0&&d.invalid.length===0);
    s.ok('only a literal true switches it on (the string "true", 1 and "on" do not)',[POLICY,{exitActive:'true'},{exitActive:1},{exitActive:'on'}].map(p=>HX.hexitPolicy(p).active).join()==='true,false,false,false');
    s.ok('notice days: a whole number 0..365; blank and 0 mean "not set" (0)',HX.hexitPolicy({exitNoticeDays:30}).noticeDays===30&&HX.hexitPolicy({exitNoticeDays:''}).noticeDays===0&&HX.hexitPolicy({exitNoticeDays:0}).noticeDays===0);
    const bad=HX.hexitPolicy({exitNoticeDays:-3}),bad2=HX.hexitPolicy({exitNoticeDays:2.5}),bad3=HX.hexitPolicy({exitNoticeDays:'abc'}),bad4=HX.hexitPolicy({exitNoticeDays:400});
    s.ok('a bad notice number (negative, fractional, text, over 365) is 0 AND is named in `invalid`',[bad,bad2,bad3,bad4].every(b=>b.noticeDays===0&&b.invalid[0]==='exitNoticeDays'));
    const a=SC.mkApp({exit:true});
    const defs=a.app.run('POLICY_DEFS');
    const g=k=>defs.find(x=>x.key===k);
    s.ok('the policy entries exist, exitActive ships OFF and exitNoticeDays ships 0 (not set)',g('exitActive')&&g('exitActive').type==='toggle'&&g('exitActive').def===false&&g('exitNoticeDays')&&g('exitNoticeDays').def===0&&/ACCOUNTANT/.test(g('exitNoticeDays').desc));
  }

  s.section('hexitValidate / hexitBuild: the document');
  {
    const b=HX.hexitBuild(E1,IN(),'afnan','Owner One',5000,CTX());
    const d=b.data;
    s.ok('a good request builds: draft, rev 1, six checklist items none ticked, no settlement, one audit row',!b.error&&d.status==='draft'&&d.rev===1&&d.checklist.length===6&&d.checklist.every(c=>c.done===false&&c.by===''&&c.at===0)&&J(d.settlement)==='{}'&&d.audit.length===1&&d.audit[0].action==='created'&&d.audit[0].by==='afnan');
    s.ok('the checklist order and labels are the six defaults (loans, advances, store, ID card, keys, other)',J(d.checklist.map(c=>c.key))===J(['loans','advances','store','idcard','keys','other'])&&/Loans/.test(d.checklist[0].label)&&/ID card/.test(d.checklist[3].label));
    s.ok('the person is copied (id, name, username) and the document carries exactly the shape the rules allow',d.employeeId==='e1'&&d.employeeName==='Employee A'&&d.employeeUsername==='e1'&&Object.keys(d).sort().join()===['audit','checklist','createdAt','createdBy','createdByName','employeeId','employeeName','employeeUsername','lastWorkingDay','noticeGivenDate','noticeNote','reason','rev','settlement','status','type','updatedAt','voidReason'].join());
    s.ok('only afnan, ammar and mustafa can start one',['afnan','ammar','mustafa'].every(u=>!HX.hexitBuild(E1,IN(),u,'X',1,CTX()).error)&&['arfat','umair','e1',''].every(u=>/Only Afnan/.test(HX.hexitBuild(E1,IN(),u,'X',1,CTX()).error)));
    const err=(over,ctx)=>HX.hexitValidate(IN(over),Object.assign({emp:E1},CTX(ctx))).errors.join(' | ');
    s.ok('the reason is MANDATORY: blank, spaces, 4 characters are refused; 5 accepted; over 300 refused',/reason/.test(err({reason:''}))&&/reason/.test(err({reason:'      '}))&&/reason/.test(err({reason:'abcd'}))&&!err({reason:'abcde'})&&/at most 300/.test(err({reason:'x'.repeat(301)})));
    s.ok('the type must be on the list',/type of exit/.test(err({type:'retirement'}))&&HX.HEXIT_TYPES.every(t=>!err({type:t})));
    s.ok('both days must be real days (2026-02-30 and 2026-12-1 are not)',/notice was given/.test(err({noticeGivenDate:'2026-02-30'}))&&/last working day/i.test(err({lastWorkingDay:'2026-12-1'})));
    s.ok('the notice day cannot be in the future (Karachi today is 2026-12-10)',/future/.test(err({noticeGivenDate:'2026-12-11'}))&&!err({noticeGivenDate:'2026-12-10'}));
    s.ok('the last working day cannot be before the notice day, may equal it, and may not be over a year ahead',/before the day notice/.test(err({lastWorkingDay:'2026-12-09'}))&&!err({lastWorkingDay:'2026-12-10'})&&/more than a year/.test(err({lastWorkingDay:'2028-01-01'})));
    s.ok('a last working day before the join date is refused',/join date/.test(err({noticeGivenDate:'2024-01-01',lastWorkingDay:'2024-01-02'},{today:'2026-12-10'})));
    s.ok('an inactive person cannot start an exit',/already inactive/.test(HX.hexitValidate(IN(),Object.assign({emp:Object.assign({},E1,{status:'inactive'})},CTX())).errors.join()));
    s.ok('a person with a live exit cannot start another, but a VOID one does not block (it is reopened instead)',/already has an exit/.test(err({},{existing:row()}))&&!/already has an exit/.test(err({},{existing:row({status:'void'})})));
    s.ok('switched off = every start is refused with the reason',/switched off/.test(err({},{policy:HX.hexitPolicy({})})));
    s.ok('no person = refused',/Pick a person/.test(HX.hexitValidate(IN(),CTX()).errors.join()));
    // notice period (a policy, never asserted law)
    const p30=HX.hexitPolicy({exitActive:true,exitNoticeDays:30});
    s.ok('notice period set to 30: 14 days of notice needs a note of 10+ characters; with the note it is accepted; 30 days needs none',/policy is 30/.test(err({},{policy:p30}))&&!err({noticeGivenDate:'2026-11-24',lastWorkingDay:'2026-12-24'},{policy:p30})&&!err({noticeNote:'Waived by Ammar, agreed in writing'},{policy:p30}));
    s.ok('notice period NOT set (0): a short notice is never refused and no note is asked for',!err({lastWorkingDay:'2026-12-10'}));
    s.ok('the input is not mutated, and text is trimmed and collapsed',(()=>{const i=IN({reason:'  Moving   to   another city '});const c=J(i);const v=HX.hexitValidate(i,Object.assign({emp:E1},CTX()));return J(i)===c&&v.value.reason==='Moving to another city';})());
  }

  s.section('hexitStatusBuild: the table, void, reopen');
  {
    const ctx=(o)=>Object.assign({policy:POL,emp:E1},o||{});
    const mv=(st,to,note,o)=>HX.hexitStatusBuild(row({status:st}),to,note,'ammar','Owner Two',2000,ctx(o));
    s.ok('draft -> notice -> clearance work, each raising rev by 1 and appending ONE audit row',(()=>{const a=mv('draft','notice','');const b=HX.hexitStatusBuild(Object.assign({_id:'e1'},a.data),'clearance','','mustafa','M',3000,ctx());return!a.error&&!b.error&&a.data.rev===2&&b.data.rev===3&&b.data.audit.length===3&&b.data.audit[2].action==='status:clearance'&&b.data.audit[2].by==='mustafa';})());
    s.ok('every move outside the table is refused (draft->clearance, notice->draft, clearance->notice, void->notice, anything -> closed/settled in phase 1)',[['draft','clearance'],['draft','closed'],['notice','draft'],['clearance','notice'],['void','notice'],['void','clearance'],['notice','settled'],['clearance','closed']].every(m=>!!mv(m[0],m[1],'A long enough note here').error));
    s.ok('void needs a reason of 10+ characters from draft, notice and clearance; the reason is stored as voidReason; nothing is deleted',['draft','notice','clearance'].every(st=>/at least 10/.test(mv(st,'void','short').error)&&mv(st,'void','Resignation withdrawn').data.voidReason==='Resignation withdrawn'&&mv(st,'void','Resignation withdrawn').data.status==='void'));
    const v=mv('notice','void','Resignation withdrawn').data;
    s.ok('the void keeps the checklist, the dates and every earlier audit row',J(v.checklist)===J(row().checklist)&&v.lastWorkingDay==='2026-12-24'&&v.audit.length===2&&v.audit[0].action==='created');
    const re=HX.hexitStatusBuild(Object.assign({_id:'e1'},v,{checklist:v.checklist.map((c,i)=>i===2?Object.assign({},c,{done:true,by:'afnan',byName:'A',at:1}):c)}),'draft','','afnan','A',4000,ctx());
    s.ok('a void exit reopens as a DRAFT with a clean checklist, no settlement, no void reason, and the whole history kept',!re.error&&re.data.status==='draft'&&re.data.voidReason===''&&re.data.checklist.every(c=>!c.done)&&J(re.data.settlement)==='{}'&&re.data.audit.length===3);
    s.ok('an inactive person cannot be reopened (make them active first)',/inactive/.test(HX.hexitStatusBuild(Object.assign({_id:'e1'},v),'draft','','afnan','A',1,ctx({emp:Object.assign({},E1,{status:'inactive'})})).error));
    s.ok('switched off: nothing moves',/switched off/.test(mv('draft','notice','',{policy:HX.hexitPolicy({})}).error));
    s.ok('only the three can move an exit',['arfat','umair','e1'].every(u=>/Only Afnan/.test(HX.hexitStatusBuild(row(),'notice','','x'.replace('x',u),'X',1,ctx()).error)));
    s.ok('a note over 300 is refused; an unknown status or a missing exit is refused',/at most 300/.test(mv('draft','notice','x'.repeat(301)).error)&&!!mv('draft','weird','').error&&!!HX.hexitStatusBuild(null,'notice','','afnan','A',1,ctx()).error);
    s.ok('the input row is not mutated',(()=>{const r=row();const c=J(r);HX.hexitStatusBuild(r,'notice','','afnan','A',1,ctx());return J(r)===c;})());
    s.ok('a history at the cap (80 rows) is refused with a clear message',/too many times/.test(HX.hexitStatusBuild(row({audit:new Array(80).fill({at:1,by:'afnan',byName:'A',action:'edited',note:''})}),'notice','','afnan','A',1,ctx()).error));
    s.ok('the move table in JS has no entry that the rules do not (statuses and moves are the rules\' table)',J(HX.HEXIT_NEXT)===J({draft:['notice','void'],notice:['clearance','void'],clearance:['void'],settled:[],closed:[],void:['draft']}));
  }

  s.section('hexitEditBuild: details change only in a draft or notice, with an audit row');
  {
    const ctx={policy:POL,today:TODAY,emp:E1};
    const e=HX.hexitEditBuild(row({status:'notice'}),IN({lastWorkingDay:'2026-12-31',reason:'Changed plans, moving later'}),'mustafa','M',9000,ctx);
    s.ok('an edit in notice changes the days and the reason, appends one audit row, raises rev',!e.error&&e.data.lastWorkingDay==='2026-12-31'&&e.data.reason==='Changed plans, moving later'&&e.data.audit.length===2&&e.data.audit[1].action==='edited'&&e.data.rev===2);
    s.ok('an edit in clearance, settled, closed or void is refused',['clearance','settled','closed','void'].every(st=>/draft or in its notice/.test(HX.hexitEditBuild(row({status:st}),IN(),'afnan','A',1,ctx).error)));
    s.ok('an edit that breaks a rule (no reason, last day before notice) is refused',!!HX.hexitEditBuild(row(),IN({reason:''}),'afnan','A',1,ctx).error&&!!HX.hexitEditBuild(row(),IN({lastWorkingDay:'2026-12-01'}),'afnan','A',1,ctx).error);
    s.ok('the person, the creator and the checklist are untouched by an edit',(()=>{const r=row();const x=HX.hexitEditBuild(r,IN({type:'termination'}),'afnan','A',1,ctx).data;return x.employeeId===r.employeeId&&x.createdBy===r.createdBy&&J(x.checklist)===J(r.checklist)&&x.type==='termination';})());
  }

  s.section('hexitTickBuild: a NAMED user and a time; a balance on the record needs a note');
  {
    const ctx=(emp)=>({policy:POL,emp:emp||E1});
    const tk=(st,key,done,note,by,emp)=>HX.hexitTickBuild(row({status:st}),key,done,note,by||'mustafa','Manager One',7000,ctx(emp));
    const t1=tk('notice','store',true,'All returned');
    const it=t1.data.checklist.find(c=>c.key==='store');
    s.ok('a tick records who (the signed-in user), their name, the time and the note; the other items stay',!t1.error&&it.done===true&&it.by==='mustafa'&&it.byName==='Manager One'&&it.at===7000&&it.note==='All returned'&&t1.data.checklist.filter(c=>c.done).length===1);
    s.ok('the audit row names the same person',t1.data.audit[1].by==='mustafa'&&t1.data.audit[1].action==='tick:store');
    s.ok('an un-tick clears who, when and the note, and is audited',(()=>{const u=HX.hexitTickBuild(Object.assign({_id:'e1'},t1.data),'store',false,'','ammar','A',8000,ctx());const i=u.data.checklist.find(c=>c.key==='store');return!u.error&&!i.done&&i.by===''&&i.at===0&&i.note===''&&u.data.audit[2].action==='untick:store'&&u.data.audit[2].by==='ammar';})());
    s.ok('only in notice and clearance: a draft, settled, closed or void exit cannot be ticked',['draft','settled','closed','void'].every(st=>/notice period or clearance/.test(tk(st,'store',true,'').error))&&!tk('clearance','store',true,'').error);
    s.ok('an unknown item is refused; switched off is refused',/Unknown/.test(tk('notice','pension',true,'').error)&&/switched off/.test(HX.hexitTickBuild(row({status:'notice'}),'store',true,'','afnan','A',1,{policy:HX.hexitPolicy({}),emp:E1}).error));
    const owes=Object.assign({},E1,{loanBalance:12000,advanceBalance:3000});
    s.ok('loans cannot be ticked while a loan balance is on the record unless a note says how it is cleared (5+ characters)',/12000/.test(tk('notice','loans',true,'',null,owes).error)&&!tk('notice','loans',true,'Recovered from the final settlement',null,owes).error&&!tk('notice','loans',true,'',null,E1).error);
    s.ok('advances likewise (3000 on the record)',/3000/.test(tk('notice','advances',true,'',null,owes).error)&&!tk('notice','advances',true,'Recovered from the final settlement',null,owes).error);
    s.ok('"Other" needs a note saying what it was',/what "Other" was/.test(tk('notice','other',true,'').error)&&!tk('notice','other',true,'Returned the company laptop').error);
    s.ok('only the three can tick',['arfat','umair','e1'].every(u=>/Only Afnan/.test(tk('notice','store',true,'',u).error)));
    s.ok('a note over 200 characters is refused',/at most 200/.test(tk('notice','store',true,'x'.repeat(201)).error));
    s.ok('hexitChecklistDone is true only when all six are ticked',!HX.hexitChecklistDone(row())&&HX.hexitChecklistDone(row({checklist:row().checklist.map(c=>Object.assign({},c,{done:true,by:'a',at:1}))}))&&!HX.hexitChecklistDone(row({checklist:row().checklist.map((c,i)=>Object.assign({},c,{done:i<5}))})));
  }

  // ───────── saving: the fake Firestore ─────────
  const A=(o)=>SC.mkApp(Object.assign({exit:true,policies:Object.assign({},SC.ON,POLICY),employees:[SC.EMP('e1','Employee A',{joinDate:'2024-03-01'}),SC.EMP('e2','Employee B'),SC.EMP('e3','Employee C',{status:'inactive'})]},o||{}));
  const WROTE=a=>a.db.log.writes.concat(a.db.log.plain).filter(w=>w.op!=='read');
  const EXIT_W=a=>WROTE(a).filter(w=>/^employee_exits/.test(String(w.path)));
  const NOTES=a=>[...a.db.docs.entries()].filter(([k])=>/^hrm_notifications\//.test(k)).map(([,v])=>v.data);
  const MUSTAFA={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
  const AMMAR={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
  const ARFAT={uid:'u4',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
  const WORKER={uid:'u9',name:'Worker',u:'e1',role:'worker'};

  s.section('hexitStart / hexitMove / hexitTick over the fake Firestore');
  {
    const a=A();
    const r=await a.F.hexitStart('e1',IN());
    s.ok('an exit is saved as ONE document at employee_exits/<employee id>, draft',r.ok===true&&a.db.docs.has('employee_exits/e1')&&a.db.docs.get('employee_exits/e1').data.status==='draft'&&EXIT_W(a).length===1,J([r.ok,r.message]));
    s.ok('the ONLY writes are that document, the notifications and the activity row (no employee, payslip, loan or RTDB write)',WROTE(a).every(w=>/^(employee_exits|hrm_notifications|activity)/.test(String(w.path))),J(WROTE(a).map(w=>w.path)));
    const n=NOTES(a).filter(x=>x.type==='exit');
    s.ok('the OTHER approvers are told (ammar, mustafa), not the person who started it, each with a link to the page',n.length===2&&J(n.map(x=>x.forUser).sort())===J(['ammar','mustafa'])&&n.every(x=>x.actionUrl==='hrm-exits'&&/Employee A/.test(x.message)));
    s.ok('the employee record is NOT changed: still active, no new field',a.db.docs.get('employees/e1').data.status==='active');
    const again=await a.F.hexitStart('e1',IN());
    s.ok('a second exit for the same person is refused and writes nothing',again.ok===false&&again.code==='invalid'&&EXIT_W(a).length===1);
    const stale=await a.F.hexitMove('e1','notice','',{expectedRev:9});
    s.ok('a screen that saw another version is "stale": refused, nothing changed',stale.ok===false&&stale.code==='stale'&&a.db.docs.get('employee_exits/e1').data.status==='draft');
    const mv=await a.F.hexitMove('e1','notice','');
    s.ok('draft -> notice: status, rev 2, audit 2 rows; others are told',mv.ok===true&&a.db.docs.get('employee_exits/e1').data.status==='notice'&&a.db.docs.get('employee_exits/e1').data.rev===2&&a.db.docs.get('employee_exits/e1').data.audit.length===2);
    const tk=await a.F.hexitTick('e1','store',true,'');
    s.ok('a tick is saved with the signed-in user',tk.ok===true&&a.db.docs.get('employee_exits/e1').data.checklist[2].by==='afnan');
    const bad=await a.F.hexitMove('e1','closed','');
    s.ok('a move outside the table writes nothing',bad.ok===false&&bad.code==='invalid'&&a.db.docs.get('employee_exits/e1').data.status==='notice');
    const vd=await a.F.hexitMove('e1','void','short');
    s.ok('void with a short reason is refused; with a reason it is saved (never deleted)',vd.ok===false&&(await a.F.hexitMove('e1','void','Resignation withdrawn')).ok&&a.db.docs.get('employee_exits/e1').data.status==='void'&&a.db.docs.has('employee_exits/e1'));
    const ro=await a.F.hexitMove('e1','draft','');
    s.ok('a void exit is reopened as a draft; a NEW start for that person says to reopen instead',ro.ok&&a.db.docs.get('employee_exits/e1').data.status==='draft'&&a.db.docs.get('employee_exits/e1').data.audit.length>=5);
    const vv=A({exits:[row({status:'void',voidReason:'Withdrawn by the person'})]});
    s.ok('start over a void exit is refused with a pointer to Reopen',(await vv.F.hexitStart('e1',IN())).code==='void-exists');
    for(const [label,sess,expect] of [['afnan',SC.OWNER,true],['mustafa',MUSTAFA,true],['ammar',AMMAR,true],['arfat (a manager, not one of the three)',ARFAT,false],['a worker',WORKER,false]]){
      const x=A({session:sess});const rr=await x.F.hexitStart('e2',IN());
      s.ok(label+(expect?' may':' may NOT')+' start an exit',rr.ok===expect&&(expect||(rr.code==='forbidden'&&EXIT_W(x).length===0)),J([rr.ok,rr.code]));
    }
    const off=A({policies:Object.assign({},SC.ON)});const ro2=await off.F.hexitStart('e1',IN());
    s.ok('switched OFF: nothing is saved and the message names the switch',ro2.ok===false&&/switched off/.test(ro2.message)&&EXIT_W(off).length===0);
    const inact=await A().F.hexitStart('e3',IN());
    s.ok('an inactive person cannot be started',inact.ok===false&&/inactive/.test(inact.message));
    const un=A({globals:{getDoc:async()=>({exists:()=>false,data:()=>undefined,metadata:{fromCache:true}})}});
    s.ok('a read answered from the device copy FAILS CLOSED: unread, nothing saved',(await un.F.hexitStart('e1',IN())).code==='unread'&&EXIT_W(un).length===0);
    const refused=A({allow:(op,p)=>!/^employee_exits/.test(p)});const rf=await refused.F.hexitStart('e1',IN());
    s.ok('a write the rules refuse is reported as "rules need publishing", not as success',rf.ok===false&&rf.code==='refused'&&/publishing/.test(rf.message));
    const lo=A({exits:[row()]});
    const all=await lo.F.hexitLoadAll();
    s.ok('hexitLoadAll reads every exit from the server; from the device copy it says unread',all.unread===false&&all.rows.length===1&&(()=>{lo.db.fail.fromCache=true;return true;})());
    s.ok('and unread comes back from the device copy',(await lo.F.hexitLoadAll()).unread===true);
  }

  s.section('the page: text only, who sees it, the switch');
  {
    const HOSTILE='<img src=x onerror=alert(1)>';
    const a=A({exits:[row({employeeName:HOSTILE,reason:HOSTILE+' reason',noticeNote:HOSTILE,status:'notice'})],page:'hrm-exits'});
    const html=a.F.renderExitsPage();
    s.ok('the page shell is a bare container and holds no staff text',/hexit-root/.test(html)&&html.indexOf('onerror')<0);
    s.ok('a person who is not one of the three gets the restricted message',/restricted/.test(A({session:ARFAT}).F.renderExitsPage())&&/restricted/.test(A({session:WORKER}).F.renderExitsPage()));
    const src=read('js/hrm-exit.js');
    s.ok('the module never assigns innerHTML or uses insertAdjacentHTML or document.write (every staff text goes through textContent)',!/\.innerHTML\s*=/.test(src)&&!/insertAdjacentHTML|document\.write/.test(src));
  }

  s.section('wiring: rules equal the JS, load order, precache, nav');
  {
    const rules=read('firestore.rules'),idx=read('index.html'),sw=read('sw.js'),sh=read('js/shared.js');
    s.ok('the rules name the same three people as isHrmExcuser() and the JS list',/function isHrmExcuser\(\) \{[^}]*afnan@groovy\.op[^}]*ammar@groovy\.op[^}]*mustafa@groovy\.op/.test(rules)&&J(HX.HEXIT_USERS)===J(['afnan','ammar','mustafa']));
    s.ok('the rules hold the same types, checklist keys and labels as the JS',HX.HEXIT_TYPES.every(t=>rules.indexOf("'"+t+"'")>=0)&&HX.HEXIT_CHECK.every(c=>rules.indexOf("{'key':'"+c.key+"','label':'"+c.label+"','done':false")>=0));
    s.ok('the rules allow create and update only through isHrmExcuser, read for owners/managers/QA, delete for owners',/match \/employee_exits\/\{id\} \{[^}]*allow read:\s+if isQaRead\(\) \|\| isOM\(\);[^}]*allow create: if isHrmExcuser\(\) && hexitCreateOk[^}]*allow update: if isHrmExcuser\(\) && hexitUpdateOk[^}]*allow delete: if isOwner\(\);/.test(rules));
    s.ok('the audit list is append-only in the rules (prefix equal, one row added, rev + 1)',/d\.audit\[0:n\] == r\.audit/.test(rules)&&/d\.audit\.size\(\) == n \+ 1/.test(rules)&&/d\.rev == r\.rev \+ 1/.test(rules));
    s.ok('hrm-exit.js loads right after hrm-leave.js and before staff-directory.js',idx.indexOf('hrm-leave.js')<idx.indexOf('hrm-exit.js')&&idx.indexOf('hrm-exit.js')<idx.indexOf('staff-directory.js'));
    s.ok('it is precached and the cache version moved past the branch (v420)',/'\/js\/hrm-exit\.js'/.test(sw)&&Number((sw.match(/CACHE_VERSION = 'v(\d+)'/)||[])[1])>420);
    s.ok('the Exits page is in the HRM sidebar, the phone HRM sheet, the group map, the page title list and the router, each behind hexitCanManage',/hexitCanManage\(\)\)hrmSubItems\.push\(\{id:'hrm-exits'/.test(sh)&&/pageId:'hrm-exits'/.test(sh)&&/'hrm-exits':'hrm'/.test(sh)&&/'hrm-exits':'HRM Exits'/.test(sh)&&/id==='hrm-exits'/.test(sh)&&/page==='hrm-exits'/.test(read('js/embellishments.js')));
    s.ok('a person who is not one of the three has no Exits entry in the sidebar',(()=>{const x=A({session:ARFAT});return x.F.hexitCanManage()===false;})());
  }

  s.section('GOLDEN: attendance and payroll output is byte-identical to before (fixtures/hrm-corr-golden.json) with the exit module loaded, switch OFF, ON, and exits stored');
  {
    const GOLD=require('./fixtures/hrm-corr-golden.json');
    const ON_EXIT=Object.assign({},SC.ON,POLICY);
    for(const [label,mk] of [
      ['the exit module NOT loaded',x=>SC.mkApp(x)],
      ['loaded, switch OFF, nothing stored',x=>SC.mkApp(Object.assign({exit:true},x))],
      ['loaded, switch OFF, an exit STORED (it must be ignored)',x=>SC.mkApp(Object.assign({exit:true,exits:[row()]},x))],
      ['loaded, switch ON, nothing stored',x=>SC.mkApp(Object.assign({exit:true,policies:ON_EXIT},x))],
      ['loaded, switch ON, an exit stored (attendance and the monthly payroll preview are not exit readers)',x=>SC.mkApp(Object.assign({exit:true,policies:ON_EXIT,exits:[row({status:'notice'})]},x))]
    ]){
      const o=await SC.outputs(mk);
      const bad=Object.keys(GOLD).filter(k=>J(GOLD[k])!==J(o[k]));
      s.ok(label+': all 12 outputs equal the golden ones',bad.length===0,bad.join(','));
    }
  }

  // ═══════════════ the failing-first proofs: each guard fails when undone ═══════════════
  s.section('breaks: every guard fails when it is removed (mutated source)');
  {
    const ctx=(o)=>Object.assign({policy:POL,emp:E1},o||{});
    let M=loadMut("if(reason.length<HEXIT_REASON_MIN)errors.push","if(false)errors.push");
    s.ok('without the reason check a blank reason is accepted (so the check is what refuses it)',!M.hexitValidate(IN({reason:''}),Object.assign({emp:E1},CTX())).errors.some(e=>/reason/.test(e))&&HX.hexitValidate(IN({reason:''}),Object.assign({emp:E1},CTX())).errors.some(e=>/reason/.test(e)));
    M=loadMut("if(prev.status!=='notice'&&prev.status!=='clearance')return{error:'The checklist","if(false)return{error:'The checklist");
    s.ok('without the status guard a draft exit can be ticked',!M.hexitTickBuild(row({status:'draft'}),'store',true,'','afnan','A',1,ctx()).error&&!!HX.hexitTickBuild(row({status:'draft'}),'store',true,'','afnan','A',1,ctx()).error);
    M=loadMut("if(owes>0&&n.length<HEXIT_REASON_MIN)","if(false)");
    s.ok('without the balance guard loans can be ticked while 12000 is still owed',!M.hexitTickBuild(row({status:'notice'}),'loans',true,'','afnan','A',1,ctx({emp:Object.assign({},E1,{loanBalance:12000})})).error&&!!HX.hexitTickBuild(row({status:'notice'}),'loans',true,'','afnan','A',1,ctx({emp:Object.assign({},E1,{loanBalance:12000})})).error);
    M=loadMut("if(to==='void'&&n.length<HEXIT_NOTE_MIN)","if(false)");
    s.ok('without the void-reason check a void with no reason is accepted',!M.hexitStatusBuild(row(),'void','','afnan','A',1,ctx()).error&&!!HX.hexitStatusBuild(row(),'void','','afnan','A',1,ctx()).error);
    M=loadMut("if((HEXIT_NEXT[prev.status]||[]).indexOf(to)<0)","if(false)");
    s.ok('without the table check draft can jump to clearance',!M.hexitStatusBuild(row(),'clearance','','afnan','A',1,ctx()).error&&!!HX.hexitStatusBuild(row(),'clearance','','afnan','A',1,ctx()).error);
    M=loadMut("if(!pol.active)errors.push('Employee exit is switched off.","if(false)errors.push('Employee exit is switched off.");
    s.ok('without the switch check an exit can start while the policy is OFF',!M.hexitValidate(IN(),Object.assign({emp:E1},CTX({policy:HX.hexitPolicy({})}))).errors.some(e=>/switched off/.test(e))&&HX.hexitValidate(IN(),Object.assign({emp:E1},CTX({policy:HX.hexitPolicy({})}))).errors.some(e=>/switched off/.test(e)));
    M=loadMut("if(ctx.existing&&_hexitLive(ctx.existing))","if(false)");
    s.ok('without the one-open-exit check a second exit is accepted',!M.hexitValidate(IN(),Object.assign({emp:E1},CTX({existing:row()}))).errors.some(e=>/already has an exit/.test(e))&&HX.hexitValidate(IN(),Object.assign({emp:E1},CTX({existing:row()}))).errors.some(e=>/already has an exit/.test(e)));
    M=loadMut("if(old.length>=HEXIT_AUDIT_MAX)return null;","");
    s.ok('without the cap the audit grows past 80 rows',(()=>{const full=row({audit:new Array(80).fill({at:1,by:'afnan',byName:'A',action:'edited',note:''})});return!M.hexitStatusBuild(full,'notice','','afnan','A',1,ctx()).error&&!!HX.hexitStatusBuild(full,'notice','','afnan','A',1,ctx()).error;})());
    M=loadMut("function hexitCan(u){return HEXIT_USERS.indexOf(String(u==null?'':u))>=0;}","function hexitCan(u){return true;}");
    s.ok('without the who-check anyone (arfat) can start an exit',!M.hexitBuild(E1,IN(),'arfat','A',1,CTX()).error&&!!HX.hexitBuild(E1,IN(),'arfat','A',1,CTX()).error);
  }
  return s;
};

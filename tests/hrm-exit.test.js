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
    s.ok('the move table in JS is the rules\' table (phase 3 added settled -> closed and closed -> void)',J(HX.HEXIT_NEXT)===J({draft:['notice','void'],notice:['clearance','void'],clearance:['settled','void'],settled:['closed','void'],closed:['void'],void:['draft']}));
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
    s.ok('a write the rules refuse is reported as a plain permission message, not as success',rf.ok===false&&rf.code==='refused'&&/do not have permission/.test(rf.message));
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
    s.ok('the rules allow create and update only through isHrmExcuser, read for owners/managers/QA, delete for owners',/match \/employee_exits\/\{id\} \{[^}]*allow read:\s+if isQaRead\(\) \|\| isOM\(\) \|\| hasRole\('hra'\);[^}]*allow create: if isHrmExcuser\(\) && hexitCreateOk[^}]*allow update: if isHrmExcuser\(\) && hexitUpdateOk[^}]*allow delete: if isOwner\(\);/.test(rules));
    s.ok('the audit list is append-only in the rules (prefix equal, one row added, rev + 1)',/d\.audit\[0:n\] == r\.audit/.test(rules)&&/d\.audit\.size\(\) == n \+ 1/.test(rules)&&/d\.rev == r\.rev \+ 1/.test(rules));
    s.ok('hrm-exit.js loads right after hrm-leave.js and before staff-directory.js',idx.indexOf('hrm-leave.js')<idx.indexOf('hrm-exit.js')&&idx.indexOf('hrm-exit.js')<idx.indexOf('staff-directory.js'));
    s.ok('it is precached and the cache version moved past the branch (v420)',/'\/js\/hrm-exit\.js'/.test(sw)&&Number((sw.match(/CACHE_VERSION = 'v(\d+)'/)||[])[1])>420);
    s.ok('the Exits page is in the group map, the page title list and the router, each behind hexitCanManage',/'hrm-exits':'hrm'/.test(sh)&&/'hrm-exits':'HRM Exits'/.test(sh)&&/id==='hrm-exits'/.test(sh)&&/page==='hrm-exits'/.test(read('js/embellishments.js')));
    s.ok('a person who is not one of the three has no Exits entry in the sidebar',(()=>{const x=A({session:ARFAT});return x.F.hexitCanManage()===false;})());
  }

  // ═══════════════ PHASE 2 ═══════════════
  s.section('hexitSettle: the pending salary (part period, the existing daily-rate rule, no payslip can end on a last working day)');
  {
    const S=(o)=>HX.hexitSettle(Object.assign({basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',joinDate:'2024-03-01'},o||{}));
    // 20 Dec 2026 owner rule: WORKING days only (Mon-Sat, no public holidays). 1-16 Dec 2026 holds Sundays on the 6th and 13th, so 14 days (was 16 calendar days); every figure below that moved is marked CHANGED.
    s.ok('CHANGED (was 16 calendar days = 16000): 1-16 Dec is 14 WORKING days of a 30-day-rule month at 30000: 14 x 1000 = 14000, net 14000, no gratuity, no leave line at all',S().ok&&S().figures.pendingSalary===14000&&S().figures.net===14000&&S().figures.payableDays===14&&S().figures.dailyRate===1000&&S().figures.gratuity.amount===0&&S().figures.leave===undefined);
    s.ok('CHANGED (was capped at 30 calendar days = the basic): all of December 2026 is 27 working days (4 Sundays) = 27000; the cap still limits the paid days: a 20-day cap pays 20 days = 30000 at rate 1500',S({lastWorkingDay:'2026-12-31'}).figures.pendingSalary===27000&&S({lastWorkingDay:'2026-12-31'}).figures.payableDays===27&&S({lastWorkingDay:'2026-12-31',workingDays:20}).figures.payableDays===20&&S({lastWorkingDay:'2026-12-31',workingDays:20}).figures.pendingSalary===30000);
    s.ok('with a 26-day rule a full month is 26 days = the basic exactly, and a day costs basic/26 (CHANGED: 1-10 Dec has a Sunday on the 6th, so 9 days = 9000, was 10 calendar days = 10000)',S({basic:26000,workingDays:26,lastWorkingDay:'2026-12-31'}).figures.pendingSalary===26000&&S({basic:26000,workingDays:26,lastWorkingDay:'2026-12-10'}).figures.pendingSalary===9000);
    s.ok('a part period over two months adds each month\'s days (CHANGED, working days: 20 Nov to 10 Dec: 9 + 9 = 18 days, the Sundays 22 and 29 Nov and 6 Dec are not counted; was 11 + 10 = 21 calendar days)',S({payFrom:'2026-11-20',lastWorkingDay:'2026-12-10'}).figures.payableDays===18&&S({payFrom:'2026-11-20',lastWorkingDay:'2026-12-10'}).figures.pendingSalary===18000);
    s.ok('the daily rate is NOT rounded before it is multiplied (30000/26 x 13 = 15000 exactly; CHANGED input: last working day 15 Dec so there are still 13 working days, 1-13 Dec is now 11)',S({workingDays:26,payFrom:'2026-12-01',lastWorkingDay:'2026-12-15'}).figures.pendingSalary===15000);
    s.ok('unpaid days (halves) come off with a reason: 2 of 14 days = 12000 (CHANGED, was 2 of 16 = 14000); without a reason, in thirds, or more than the days is refused',S({unpaidDays:2,unpaidNote:'Absent on 8 and 9 Dec'}).figures.pendingSalary===12000&&!S({unpaidDays:2}).ok&&!S({unpaidDays:0.3,unpaidNote:'abcdef'}).ok&&!S({unpaidDays:20,unpaidNote:'abcdef'}).ok&&S({unpaidDays:1.5,unpaidNote:'abcdef'}).figures.pendingSalary===12500);
    s.ok('payFrom the day AFTER the last working day: nothing pending (0), still a valid settlement; two days after is refused',S({payFrom:'2026-12-17'}).ok&&S({payFrom:'2026-12-17'}).figures.pendingSalary===0&&!S({payFrom:'2026-12-18'}).ok);
    s.ok('no basic salary on the record = refused, never a guess',!S({basic:0}).ok&&/basic salary/.test(S({basic:undefined}).errors[0]));
    s.ok('bad days are refused',!S({payFrom:'2026-02-30'}).ok&&!S({lastWorkingDay:''}).ok);
    s.ok('PURE: the input is not mutated and two runs are equal',(()=>{const i={basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',gratuity:[{minYears:1,daysPerYear:10}],joinDate:'2020-01-01'};const c=J(i);const a=HX.hexitSettle(i),b=HX.hexitSettle(i);return J(i)===c&&J(a)===J(b);})());
    s.ok('hexitCountPayDays (CHANGED to working days: Feb 2028 is 25, December 2026 is 27; the week ending on its last working day pays 6 not 7; a holiday is excluded; a Sunday never counts): one day, a month end, a leap February, the cap',HX.hexitCountPayDays('2026-12-16','2026-12-16',30)===1&&HX.hexitCountPayDays('2028-02-01','2028-02-29',30)===25&&HX.hexitCountPayDays('2026-12-01','2026-12-31',30)===27&&HX.hexitCountPayDays('2026-12-01','2026-12-31',20)===20&&HX.hexitCountPayDays('2026-12-07','2026-12-12',26)===6&&HX.hexitCountPayDays('2026-12-07','2026-12-13',26)===6&&HX.hexitCountPayDays('2026-12-13','2026-12-13',26)===0&&HX.hexitCountPayDays('2026-12-07','2026-12-12',26,['2026-12-10'])===5&&HX.hexitCountPayDays('2026-12-07','2026-12-13',26,['2026-12-13'])===6&&HX.hexitCountPayDays('2026-12-14','2026-12-18',26)===5&&HX.hexitCountPayDays('2026-12-10','2026-12-01',30)===0);
  }

  s.section('hexitSettle: the ZERO-GRATUITY default, NO leave encashment, and the tables');
  {
    const S=(o)=>HX.hexitSettle(Object.assign({basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',joinDate:'2016-01-01'},o||{}));
    const dp=HX.hexitPolicy({exitActive:true});
    s.ok('the default policy has NO gratuity table and no leave-encashment setting at all',dp.gratuity.length===0&&dp.leaveEncash===undefined&&!/ncash/.test(J(dp)));
    s.ok('with the default policy a person of 10 years gets NO gratuity: 0, and the note says no rule is set',S({gratuity:dp.gratuity}).figures.gratuity.amount===0&&/No gratuity rule/.test(S({gratuity:dp.gratuity}).figures.gratuity.note)&&S({gratuity:dp.gratuity}).figures.net===14000);  // CHANGED 16000 -> 14000: 14 working days
    // OWNER RULE 20 Dec 2026: NO leave encashment at all. The three tests of the old OFF / ON / no-days switch are replaced by this one: whatever leave a caller offers, nothing is paid and nothing is shown.
    s.ok('NO leave encashment: 8 unused days offered (old input shape) are never paid, the figures have no leave block, gross is pending salary + gratuity only, and the printed lines have no leave line',(()=>{const f=S({leave:{on:true,available:8,days:5}}).figures;const l=HX.hexitSettlementLines(f);return f.leave===undefined&&f.gross===f.pendingSalary+f.gratuity.amount&&f.gross===14000&&!l.some(x=>/leave|encash/i.test(x.label));})());
    const rows=HX.hexitGratuityRule([{minYears:5,daysPerYear:15},{minYears:10,daysPerYear:30}]).rows;
    s.ok('a gratuity table pays from the policy only: 10 completed years hits the 10-year row: 30 x 10 x 1000 = 300000',S({gratuity:rows}).figures.gratuity.amount===300000&&S({gratuity:rows}).figures.gratuity.years===10&&/accountant/.test(S({gratuity:rows}).figures.gratuity.note));
    s.ok('the row with the highest minYears the person reaches applies (7 years: the 5-year row 15 x 7 x 1000 = 105000); under the first row pays nothing',S({gratuity:rows,joinDate:'2019-12-01'}).figures.gratuity.amount===105000&&S({gratuity:rows,joinDate:'2023-01-01'}).figures.gratuity.amount===0&&/below the first row/.test(S({gratuity:rows,joinDate:'2023-01-01'}).figures.gratuity.note));
    s.ok('completed years only: the day before the 10th anniversary pays the 9-year figure, the anniversary pays the 10-year one',HX.hexitYearsOfService('2016-12-17','2026-12-16')===9&&HX.hexitYearsOfService('2016-12-16','2026-12-16')===10&&HX.hexitYearsOfService('','2026-12-16')===0&&HX.hexitYearsOfService('2027-01-01','2026-12-16')===0);
    s.ok('a table but no join date: no gratuity and the note says so',S({gratuity:rows,joinDate:''}).figures.gratuity.amount===0&&/no join date/.test(S({gratuity:rows,joinDate:''}).figures.gratuity.note));
    s.ok('the gratuity table is validated as a whole: any bad row means NO table (a typo never pays a wrong figure)',[[{minYears:5,daysPerYear:0}],[{minYears:-1,daysPerYear:10}],[{minYears:5,daysPerYear:10},{minYears:5,daysPerYear:20}],[{minYears:'a',daysPerYear:10}],'x',[1],[{minYears:true,daysPerYear:10}],[{minYears:1,daysPerYear:366}],new Array(11).fill(0).map((_,i)=>({minYears:i,daysPerYear:1}))].every(v=>{const g=HX.hexitGratuityRule(v);return g.invalid===true&&g.rows.length===0;})&&HX.hexitPolicy({gratuityRule:[{minYears:5,daysPerYear:0}]}).invalid.indexOf('gratuityRule')>=0&&HX.hexitPolicy({gratuityRule:[{minYears:5,daysPerYear:0}]}).gratuity.length===0);
    s.ok('an empty, blank or missing table is valid and means none',['',null,undefined,[]].every(v=>{const g=HX.hexitGratuityRule(v);return g.invalid===false&&g.rows.length===0;}));
    s.ok('rows are sorted by years; the text editor round-trips ("5,30" per line) and refuses a bad line',J(HX.hexitGratuityRule([{minYears:10,daysPerYear:30},{minYears:5,daysPerYear:15}]).rows)===J([{minYears:5,daysPerYear:15},{minYears:10,daysPerYear:30}])&&HX.hexitGratuityText([{minYears:5,daysPerYear:15}])==='5,15'&&HX.hexitGratuityParse('5,15\n10 30').ok&&!HX.hexitGratuityParse('five,15').ok&&!HX.hexitGratuityParse('5,0').ok&&HX.hexitGratuityParse('').rows.length===0);
    s.ok('the leaveEncashOnExit policy entry is GONE (no switch, no key read), and the gratuity table is not a policy def either (it is edited on the Exits page)',(()=>{const a=SC.mkApp({exit:true});const d=a.app.run('POLICY_DEFS');return !d.some(x=>x.key==='leaveEncashOnExit')&&!d.some(x=>x.key==='gratuityRule')&&d.some(x=>x.key==='exitNoticeDays');})());
  }

  s.section('hexitSettle: advances and loans are recovered from the settlement, never past it');
  {
    const S=(o)=>HX.hexitSettle(Object.assign({basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',joinDate:'2024-03-01'},o||{}));
    const a=S({advanceBalance:2000,loanBalance:5000});
    s.ok('gross 14000 - advance 2000 - loan 5000 = net 7000; nothing outstanding (CHANGED from 16000 / 9000: 14 working days)',a.figures.gross===14000&&a.figures.advance.recovered===2000&&a.figures.loan.recovered===5000&&a.figures.net===7000&&a.figures.advance.outstanding===0&&a.figures.loan.outstanding===0&&a.warnings.length===0);
    const b=S({lastWorkingDay:'2026-12-03',advanceBalance:2000,loanBalance:5000});
    s.ok('a settlement of 3000 recovers the advance (2000) first and 1000 of the loan; 4000 of the loan stays OUTSTANDING and is warned about; net 0, never negative',b.figures.gross===3000&&b.figures.advance.recovered===2000&&b.figures.loan.recovered===1000&&b.figures.loan.outstanding===4000&&b.figures.net===0&&b.warnings.some(w=>/OUTSTANDING/.test(w)));
    s.ok('the recoveries never exceed the gross, whatever the balances',[[0,0],[100000,0],[0,100000],[100000,100000],[2000,5000]].every(x=>{const f=S({advanceBalance:x[0],loanBalance:x[1]}).figures;return f.advance.recovered+f.loan.recovered<=f.gross&&f.net>=0&&f.net===f.gross-f.deductions;}));
    s.ok('a person with nothing pending and a loan: recovers 0 and the whole loan is outstanding',(()=>{const f=S({payFrom:'2026-12-17',loanBalance:5000}).figures;return f.net===0&&f.loan.recovered===0&&f.loan.outstanding===5000;})());
    const c=S({otherDeduction:1500,otherNote:'Unreturned company phone'});
    s.ok('one manual deduction needs a reason, comes off after the advance and the loan, and cannot exceed what is left (CHANGED net 14500 -> 12500: 14 working days)',c.ok&&c.figures.net===12500&&!S({otherDeduction:1500}).ok&&!S({otherDeduction:99999,otherNote:'abcdef'}).ok&&!S({otherDeduction:-1,otherNote:'abcdef'}).ok);
    s.ok('the net is always gross - advance - loan - other',(()=>{const f=S({advanceBalance:1234,loanBalance:4321,otherDeduction:100,otherNote:'abcdef',leave:{on:true,available:3}}).figures;return f.net===f.gross-f.advance.recovered-f.loan.recovered-f.other.amount&&f.gross===f.pendingSalary+f.gratuity.amount;})());
    const lines=HX.hexitSettlementLines(S({advanceBalance:2000,loanBalance:5000,otherDeduction:1500,otherNote:'Unreturned company phone',leave:{on:true,available:2}}).figures);
    s.ok('the printable lines add up: earnings - deductions = the NET line, and the first line is the pending salary',lines[0].label==='Pending salary'&&lines[lines.length-1].kind==='total'&&lines.filter(l=>l.kind==='earn'||l.kind==='deduct').reduce((x,l)=>x+l.amount,0)===lines[lines.length-1].amount);
  }

  s.section('slip conflicts and the suggested first unpaid day');
  {
    const sl=[{_id:'a',status:'paid',periodStart:'2026-11-01',periodEnd:'2026-11-30'},{_id:'b',status:'draft',periodStart:'2026-12-01',periodEnd:'2026-12-31'},{_id:'c',status:'void',periodStart:'2026-12-01',periodEnd:'2026-12-31'}];
    s.ok('a payslip overlapping the settled days (any status but void) is a conflict; a paid November one does not conflict with a December settlement',HX.hexitSlipConflicts(sl,'2026-12-01','2026-12-16').length===1&&HX.hexitSlipConflicts(sl,'2026-12-01','2026-12-16')[0].id==='b'&&HX.hexitSlipConflicts(sl.slice(0,1),'2026-12-01','2026-12-16').length===0);
    s.ok('a PAID payslip that overlaps is a conflict too (days would be paid twice)',HX.hexitSlipConflicts([{_id:'p',status:'paid',periodStart:'2026-12-01',periodEnd:'2026-12-15'}],'2026-12-10','2026-12-24').length===1);
    s.ok('the suggested first unpaid day is the day after the latest PAID payslip; with none, the first of the last working day\'s month',HX.hexitDefaultPayFrom(sl,'','2026-12-16')==='2026-12-01'&&HX.hexitDefaultPayFrom([],'','2026-12-16')==='2026-12-01'&&HX.hexitDefaultPayFrom([{status:'paid',periodEnd:'2026-12-15'}],'','2026-12-24')==='2026-12-16');
  }

  s.section('hexitPrepareBuild / hexitApproveBuild: clearance only, a SECOND person when anything is paid');
  {
    const emp=Object.assign({},E1,{loanBalance:5000,advanceBalance:2000});
    const cctx=(o)=>Object.assign({policy:POL,emp,workingDays:30,holidays:[],slips:[]},o||{});
    const clear=row({status:'clearance',lastWorkingDay:'2026-12-16'});
    const pr=(prev,inp,by,o)=>HX.hexitPrepareBuild(prev,Object.assign({payFrom:'2026-12-01'},inp||{}),by||'afnan','Owner One',5000,cctx(o));
    const p1=pr(clear);
    s.ok('prepare builds a snapshot: state prepared, the figures, the preparer, nobody approved, the policy used, one audit row, rev+1 (CHANGED net 9000 -> 7000: 14 working days of 1-16 Dec 2026)',!p1.error&&p1.data.settlement.state==='prepared'&&p1.data.settlement.net===7000&&p1.data.settlement.preparedBy==='afnan'&&p1.data.settlement.approvedBy===''&&p1.data.settlement.approvedAt===0&&p1.data.settlement.policy.workingDays===30&&p1.data.audit[p1.data.audit.length-1].action==='settlement:prepare'&&p1.data.rev===clear.rev+1);
    s.ok('the snapshot has exactly the keys the rules allow',Object.keys(p1.data.settlement).sort().join()==='approvedAt,approvedBy,approvedByName,figures,input,net,policy,preparedAt,preparedBy,preparedByName,state,warnings');
    s.ok('the basic salary and the balances come from the employee RECORD, never from the typed input',pr(clear,{basic:1,loanBalance:0,advanceBalance:0}).settlement.figures.basic===30000&&pr(clear,{basic:1,loanBalance:0}).settlement.figures.loan.balance===5000);
    s.ok('only in clearance: a draft, notice, settled, closed or void exit is refused',['draft','notice','settled','closed','void'].every(st=>/in clearance/.test(pr(row({status:st})).error)));
    s.ok('an APPROVED settlement is final: it cannot be prepared again (void and reopen instead)',/already approved/.test(pr(row({status:'clearance',settlement:Object.assign({},p1.data.settlement,{state:'approved'})})).error));
    s.ok('a prepared (not approved) settlement CAN be prepared again',!pr(row({status:'clearance',settlement:p1.data.settlement}),{unpaidDays:1,unpaidNote:'Absent one day'}).error);
    s.ok('a payslip that covers the days blocks it (paid twice), and an unread slips list blocks it in the async path',/paid twice/.test(pr(clear,{},'afnan',{slips:[{_id:'x',status:'draft',periodStart:'2026-12-01',periodEnd:'2026-12-31'}]}).error));
    s.ok('switched off, an unknown person and a stranger are refused',/switched off/.test(pr(clear,{},'afnan',{policy:HX.hexitPolicy({})}).error)&&/not found/.test(pr(clear,{},'afnan',{emp:null}).error)&&/Only Afnan/.test(pr(clear,{},'arfat').error));
    s.ok('NO leave encashment, even if the stored policy has leaveEncashOnExit true and leave days are offered: no leave block, no leave key in the saved input or policy, gross = pending salary',(()=>{const x=pr(clear,{encashDays:5},'afnan',{leaveAvailable:8,policy:HX.hexitPolicy({exitActive:true,leaveEncashOnExit:true})}).settlement;return x.figures.leave===undefined&&x.input.encashDays===undefined&&x.policy.leaveEncash===undefined&&x.figures.gross===x.figures.pendingSalary&&x.figures.gross===14000;})());
    s.ok('public holidays in the context are not paid: 1-16 Dec with the 10th a holiday is 13 days',pr(clear,{},'afnan',{holidays:['2026-12-10']}).settlement.figures.payableDays===13);
    s.ok('a gratuity table in the policy is copied into the snapshot and used (5 completed years x 15 days x 1000)',(()=>{const g=HX.hexitPolicy({exitActive:true,gratuityRule:[{minYears:5,daysPerYear:15}]});const x=pr(clear,{},'afnan',{policy:g,emp:Object.assign({},emp,{joinDate:'2021-01-01'})});return x.settlement.figures.gratuity.amount===75000&&x.settlement.policy.gratuity.length===1;})());
    const prepared=Object.assign({_id:'e1'},p1.data);
    const ap=(prev,by,note)=>HX.hexitApproveBuild(prev,note||'',by,by.toUpperCase(),6000,{policy:POL});
    s.ok('a SECOND person approves: ammar and mustafa can after afnan prepared; the audit names them',['ammar','mustafa'].every(u=>{const x=ap(prepared,u);return!x.error&&x.data.settlement.state==='approved'&&x.data.settlement.approvedBy===u&&x.data.settlement.preparedBy==='afnan'&&x.data.audit[x.data.audit.length-1].by===u;}));
    s.ok('the PREPARER cannot approve when something is paid or recovered (net 7000, CHANGED from 9000): "a second person must approve"',/second person/.test(ap(prepared,'afnan').error));
    const zero=HX.hexitPrepareBuild(clear,{payFrom:'2026-12-17'},'afnan','A',5000,cctx({emp:Object.assign({},emp,{loanBalance:0,advanceBalance:0})}));
    s.ok('a settlement with a net of 0 can be approved by the preparer (nothing to pay)',!zero.error&&zero.settlement.net===0&&!ap(Object.assign({_id:'e1'},zero.data),'afnan').error);
    s.ok('approve needs a prepared settlement in clearance, and the three only; an already approved one is refused',/Prepare the settlement first/.test(ap(clear,'ammar').error)&&/already approved/.test(ap(row({status:'clearance',settlement:Object.assign({},p1.data.settlement,{state:'approved'})}),'ammar').error)&&/clearance/.test(ap(row({status:'notice',settlement:p1.data.settlement}),'ammar').error)&&/Only Afnan/.test(ap(prepared,'arfat').error));
    s.ok('approving changes only the approval fields: the figures and net are untouched',(()=>{const x=ap(prepared,'ammar').data.settlement;return J(x.figures)===J(prepared.settlement.figures)&&x.net===prepared.settlement.net&&x.preparedBy==='afnan';})());
    // settled
    const full=(over)=>row(Object.assign({status:'clearance',settlement:Object.assign({},p1.data.settlement,{state:'approved',approvedBy:'ammar',approvedByName:'A',approvedAt:1}),checklist:row().checklist.map(c=>Object.assign({},c,{done:true,by:'afnan',byName:'A',at:1}))},over||{}));
    const st=(prev,note,o)=>HX.hexitStatusBuild(prev,'settled',note===undefined?'Paid in cash on 18 Dec':note,'mustafa','M',9000,Object.assign({policy:POL,emp:E1},o||{}));
    s.ok('clearance -> settled needs an APPROVED settlement, every checklist item ticked, and a note on how it was paid',!st(full()).error&&/prepared and approved/.test(st(row({status:'clearance'})).error)&&/prepared and approved/.test(st(full({settlement:p1.data.settlement})).error)&&/checklist/.test(st(full({checklist:row().checklist})).error)&&/how and when/.test(st(full(),'').error));
    s.ok('settled can only be closed or voided afterwards (void with a reason)',(HX.HEXIT_NEXT.settled||[]).join()==='closed,void');
  }

  s.section('hexitPrepare / hexitApprove over the fake Firestore (two people, payslips and leave read from the server)');
  {
    const POLX=Object.assign({},SC.ON,POLICY,{workingDaysPerMonth:30,leaveActive:true,leaveDaysAnnual:14});
    const emps=()=>[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000,loanBalance:5000,advanceBalance:2000}),SC.EMP('e2','Employee B')];
    const PAID=[{_id:'ps-nov',employeeId:'e1',status:'paid',periodStart:'2026-11-01',periodEnd:'2026-11-30'}];
    const AX=(o)=>SC.mkApp(Object.assign({exit:true,leave:true,policies:POLX,employees:emps(),payslips:PAID,exits:[row({status:'clearance',lastWorkingDay:'2026-12-16'})]},o||{}));
    const IN2={payFrom:'2026-12-01'};
    const a=AX();
    const sug=await a.F.hexitSuggestPayFrom('e1');
    s.ok('the suggested first unpaid day is read from the server: the day after the paid November payslip',sug.ok===true&&sug.payFrom==='2026-12-01');
    const pv=await a.F.hexitPreview('e1',IN2);
    s.ok('a preview works out the figures and WRITES NOTHING (CHANGED net 9000 -> 6000: 1-16 Dec 2026 is 14 working days less the 3 Dec public holiday of the test scenario = 13 days; was 16 calendar days)',pv.ok===true&&pv.settlement.net===6000&&EXIT_W(a).length===0&&a.db.docs.get('employee_exits/e1').data.settlement&&Object.keys(a.db.docs.get('employee_exits/e1').data.settlement).length===0);
    const pr=await a.F.hexitPrepare('e1',IN2);
    const d=a.db.docs.get('employee_exits/e1').data;
    s.ok('prepare saves the snapshot into the exit document only (plus the activity row and notifications): net 6000 (CHANGED from 9000: 13 working days after the 3 Dec holiday), preparer afnan, state prepared',pr.ok===true&&d.settlement.state==='prepared'&&d.settlement.net===6000&&d.settlement.preparedBy==='afnan'&&WROTE(a).every(w=>/^(employee_exits|hrm_notifications|activity)/.test(String(w.path))),J([pr.message,WROTE(a).map(w=>w.path)]));
    s.ok('NOTHING else moved: the employee record, loans, advances and payslips are untouched (the balances are recovered on paper, not written)',a.db.docs.get('employees/e1').data.loanBalance===5000&&a.db.docs.get('employees/e1').data.advanceBalance===2000&&a.db.docs.get('employees/e1').data.status==='active'&&[...a.db.docs.keys()].filter(k=>/^payslips\//.test(k)).length===1);
    const n=NOTES(a).filter(x=>x.type==='exit'&&/Settlement/.test(x.title));
    s.ok('the others are told it needs approval (high priority)',n.length===2&&n.every(x=>x.priority==='high'&&x.actionUrl==='hrm-exits'));
    const self=await a.F.hexitApprove('e1','');
    s.ok('the preparer (afnan) cannot approve it: refused, still prepared',self.ok===false&&/second person/.test(self.message)&&a.db.docs.get('employee_exits/e1').data.settlement.state==='prepared');
    for(const [w,ch] of [['loan',{loanBalance:1000}],['advance',{advanceBalance:0}],['salary',{basicSalary:32000}]]){
      const x=AX({session:AMMAR,exits:[Object.assign({_id:'e1'},d)]});Object.assign(x.db.docs.get('employees/e1').data,ch);
      const r=await x.F.hexitApprove('e1','');
      s.ok('a '+w+' changed on the record since it was prepared: not approved, prepare it again',r.ok===false&&r.code==='changed'&&x.db.docs.get('employee_exits/e1').data.settlement.state==='prepared');
    }
    {const x=AX();Object.assign(x.db.docs.get('employees/e1').data,{loanBalance:4000});const r=await x.F.hexitPrepare('e1',IN2);
      s.ok('the balances are read from the server, not from an old page',r.ok===true&&x.db.docs.get('employee_exits/e1').data.settlement.figures.loan.balance===4000);}
    const b=AX({session:AMMAR,exits:[Object.assign({_id:'e1'},d)]});
    const ok=await b.F.hexitApprove('e1','Checked against the loan ledger');
    const d2=b.db.docs.get('employee_exits/e1').data;
    s.ok('a second person (ammar) approves: approved, who and when recorded, the figures untouched',ok.ok===true&&d2.settlement.state==='approved'&&d2.settlement.approvedBy==='ammar'&&d2.settlement.approvedAt>0&&J(d2.settlement.figures)===J(d.settlement.figures));
    const re=await b.F.hexitPrepare('e1',IN2);
    s.ok('an approved settlement cannot be prepared again',re.ok===false&&/already approved/.test(re.message));
    const mv0=await b.F.hexitMove('e1','settled','Paid in cash on 18 Dec');
    s.ok('settled is refused until every checklist item is ticked',mv0.ok===false&&/checklist/.test(mv0.message));
    // tick all (the loans and advances need a note because balances are on the record)
    for(const k of ['loans','advances','store','idcard','keys','other'])await b.F.hexitTick('e1',k,true,k==='store'||k==='idcard'||k==='keys'?'':'Recovered from the final settlement');
    // the exit is in clearance, so ticks are allowed
    const mv1=await b.F.hexitMove('e1','settled','Paid in cash on 18 Dec');
    s.ok('with an approved settlement and six ticks it moves to settled; the employee is STILL active (closing is phase 3)',mv1.ok===true&&b.db.docs.get('employee_exits/e1').data.status==='settled'&&b.db.docs.get('employees/e1').data.status==='active',J([mv1.message]));
    // conflicts and unread
    const c=AX({payslips:PAID.concat([{_id:'ps-dec',employeeId:'e1',status:'approved',periodStart:'2026-12-01',periodEnd:'2026-12-31'}])});
    const cr=await c.F.hexitPrepare('e1',IN2);
    s.ok('an APPROVED December payslip blocks the settlement (the days would be paid twice); nothing written',cr.ok===false&&/paid twice/.test(cr.message)&&Object.keys(c.db.docs.get('employee_exits/e1').data.settlement).length===0);
    const cu=AX({getDocsFail:p=>/^payslips/.test(p)?new Error('network'):null});
    const cru=await cu.F.hexitPrepare('e1',IN2);
    s.ok('payslips that cannot be read FAIL CLOSED: nothing written',cru.ok===false&&cru.code==='unread'&&Object.keys(cu.db.docs.get('employee_exits/e1').data.settlement).length===0);
    // NO leave encashment, through the real leave module: approved leave exists, the stored policy says true, nothing is paid and nothing is shown
    const LV=[{_id:'lv1',employeeId:'e1',employeeUsername:'e1',employeeName:'Employee A',type:'annual',from:'2026-03-02',to:'2026-03-05',halfDay:false,days:4,dates:['2026-03-02','2026-03-03','2026-03-04','2026-03-05'],reason:'Family',status:'approved',requestedBy:'afnan',requestedByName:'A',onBehalf:true,createdAt:1,decidedBy:'ammar',decidedByName:'A',decidedAt:2,note:'',rev:2,edits:[]}];
    for(const [label,pol] of [['default policy',POLX],['stored leaveEncashOnExit true',Object.assign({},POLX,{leaveEncashOnExit:true})],['stored true and leave off',Object.assign({},POLX,{leaveEncashOnExit:true,leaveActive:false})]]){
      const lx=AX({leaveRequests:LV,policies:pol});
      const plx=await lx.F.hexitPrepare('e1',Object.assign({encashDays:12},IN2));
      const sx=lx.db.docs.get('employee_exits/e1').data.settlement;
      s.ok('NO leave encashment ('+label+'): 10 unused annual days are never paid, no leave block, no encash input, gross = pending salary 13000 (13 working days, the 3 Dec holiday of the test scenario excluded), net 6000',plx.ok&&sx.figures.leave===undefined&&sx.input.encashDays===undefined&&sx.policy.leaveEncash===undefined&&sx.figures.gross===13000&&sx.net===6000,J([plx.message,sx.net,sx.figures.payableDays,sx.figures.gross]));
    }
    // public holidays come from the same policy list the shift engine reads (templates must be in force that day)
    const hol=AX({policies:Object.assign({},POLX,{shiftTemplatesActive:true,shiftTemplatesFrom:'2026-01-01',holidays:[{date:'2026-12-03',name:'Test holiday A'},{date:'2026-12-10',name:'Test holiday B'},{date:'2026-12-11',name:'Test holiday C'},{date:'2026-12-13',name:'Sunday holiday'}]})});
    const phol=await hol.F.hexitPreview('e1',IN2);
    s.ok('a public holiday on the policy list is not paid (1-16 Dec: 14 working days less the 3rd, 10th and 11th = 11; a holiday on a Sunday changes nothing)',phol.ok&&phol.settlement.figures.payableDays===11&&phol.settlement.net===4000,J(phol.message));
    // gratuity through the policy
    const gp=AX({policies:Object.assign({},POLX,{gratuityRule:[{minYears:2,daysPerYear:10}]})});
    const pg=await gp.F.hexitPrepare('e1',IN2);
    s.ok('a gratuity table in the policy pays: 2 completed years (join 2024-03-01, last day 2026-12-16) x 10 days x 1000 = 20000',pg.ok&&gp.db.docs.get('employee_exits/e1').data.settlement.figures.gratuity.amount===20000);
    const gdApp=AX();const gd=await gdApp.F.hexitPrepare('e1',IN2);
    s.ok('the DEFAULT policy pays no gratuity: 0, even for 2+ years of service',gd.ok&&gdApp.db.docs.get('employee_exits/e1').data.settlement.figures.gratuity.amount===0&&gdApp.db.docs.get('employee_exits/e1').data.settlement.figures.gratuity.enabled===false);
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
    M=loadMut("function hexitCan(u){return HEXIT_USERS.indexOf(String(u==null?'':u))>=0||typeof gvUserHasRole==='function'&&gvUserHasRole(u,'own','opm','hra');}","function hexitCan(u){return true;}");
    s.ok('without the who-check anyone (arfat) can start an exit',!M.hexitBuild(E1,IN(),'arfat','A',1,CTX()).error&&!!HX.hexitBuild(E1,IN(),'arfat','A',1,CTX()).error);
  }

  s.section('the Exits page and the settlement panel draw text only (a DOM walk), and show the switch');
  {
    const HOSTILE='<img src=x onerror=alert(1)>';
    const POLX=Object.assign({},SC.ON,POLICY,{workingDaysPerMonth:30});
    const emps=()=>[SC.EMP('e1',HOSTILE,{joinDate:'2024-03-01',basicSalary:30000,loanBalance:5000,advanceBalance:2000}),SC.EMP('e2','Employee B')];
    const clear=row({employeeName:HOSTILE,reason:HOSTILE,noticeNote:HOSTILE,status:'clearance',lastWorkingDay:'2026-12-16'});
    const pr=HX.hexitPrepareBuild(clear,{payFrom:'2026-12-01',otherDeduction:100,otherNote:HOSTILE},'afnan',HOSTILE,5000,{policy:POL,emp:Object.assign({},E1,{basicSalary:30000,loanBalance:5000,advanceBalance:2000}),workingDays:30,holidays:[],slips:[]});
    const open=async(o)=>{const a=SC.mkApp(Object.assign({exit:true,leave:true,policies:POLX,employees:emps(),exits:[Object.assign({_id:'e1'},pr.data)]},o||{}));const kit=domkit.install(a.app.ctx);const host=kit.mk('div');host.id='hexit-root';kit.main.appendChild(host);a.F.renderExitsPage();await a.F.hexitAfterRender();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));return{a,kit,host};};
    const x=await open();
    x.a.app.run('_hexitUi').open='e1';x.a.app.run('_hexitPaint')();
    s.ok('the card is drawn (status and the settlement figures) from the stored snapshot',/CLEARANCE/.test(x.host.textContent)&&/Final settlement/.test(x.host.textContent)&&/NET PAYABLE/.test(x.host.textContent)&&/Pending salary/.test(x.host.textContent));
    s.ok('hostile text in the name, reason, note, deduction note and approver name is TEXT: no element or attribute carries it as markup',x.kit.all(x.host,n=>n.tagName==='IMG'||Object.keys(n._attrs).some(k=>/^on/.test(k))).length===0&&domkit.toHtml(x.host).indexOf('<img')<0&&x.host.textContent.indexOf(HOSTILE)>=0);
    s.ok('the preparer sees "a second person must approve" and NO approve button; the checklist shows the loan and advance balances read-only',/second person/.test(x.host.textContent)&&x.kit.all(x.host,n=>n.tagName==='BUTTON'&&/Approve settlement/.test(n.textContent)).length===0&&/loan balance PKR 5,000/.test(x.host.textContent));
    const y=await open({session:AMMAR});
    y.a.app.run('_hexitUi').open='e1';y.a.app.run('_hexitPaint')();
    s.ok('a second person sees the Approve button',y.kit.all(y.host,n=>n.tagName==='BUTTON'&&/Approve settlement/.test(n.textContent)).length===1);
    const z=await open({policies:SC.ON});
    s.ok('switched OFF the page says so and shows no exit at all',/Employee exit is OFF/.test(z.host.textContent)&&z.host.textContent.indexOf('Final settlement')<0);
    const pt=await open();
    pt.a.app.run('_hexitUi').tab='policy';pt.a.app.run('_hexitPaint')();
    s.ok('the policy tab explains the gratuity table (empty = none, confirm with the accountant) and has NO leave encashment switch or text',/NO gratuity/.test(pt.host.textContent)&&/accountant/.test(pt.host.textContent)&&!/ncash/i.test(pt.host.textContent));
  }

  s.section('PHASE 2 breaks: each settlement guard fails when it is removed (mutated source)');
  {
    const emp=Object.assign({},E1,{loanBalance:5000,advanceBalance:2000});
    const cctx=(o)=>Object.assign({policy:POL,emp,workingDays:30,holidays:[],slips:[]},o||{});
    const clear=row({status:'clearance',lastWorkingDay:'2026-12-16'});
    const prep=HX.hexitPrepareBuild(clear,{payFrom:'2026-12-01'},'afnan','A',1,cctx());
    const prepared=Object.assign({_id:'e1'},prep.data);
    let M=loadMut("gratuity:g.rows};","gratuity:[{minYears:0,daysPerYear:30}]};");
    s.ok('the DEFAULT gratuity table is empty: a built-in table would pay (mutation) while the real default pays nothing',M.hexitPolicy({exitActive:true}).gratuity.length>0&&HX.hexitPolicy({exitActive:true}).gratuity.length===0&&M.hexitSettle({basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',joinDate:'2016-01-01',gratuity:M.hexitPolicy({exitActive:true}).gratuity}).figures.gratuity.amount>0);
    M=loadMut("const loanRec=Math.min(loan0,left);","const loanRec=loan0;");
    s.ok('the loan recovery cap: without it a 3000 settlement "recovers" 5000 of loan',(()=>{const i={basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-03',loanBalance:5000};return M.hexitSettle(i).figures.loan.recovered>M.hexitSettle(i).figures.gross&&HX.hexitSettle(i).figures.loan.recovered<=HX.hexitSettle(i).figures.gross;})());
    M=loadMut("const advRec=Math.min(adv0,left);","const advRec=adv0;");
    s.ok('the advance recovery cap: without it a 3000 settlement "recovers" 4000 of advance',(()=>{const i={basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-03',advanceBalance:4000};return M.hexitSettle(i).figures.advance.recovered>M.hexitSettle(i).figures.gross&&HX.hexitSettle(i).figures.advance.recovered<=HX.hexitSettle(i).figures.gross;})());
    M=loadMut("total+=Math.min(cap,","total+=Math.min(99999,");
    s.ok('the cap on paid days: without it a 20-day cap on all of December 2026 (27 working days) pays 27 x 1500 = 40500 instead of 30000',M.hexitSettle({basic:30000,workingDays:20,payFrom:'2026-12-01',lastWorkingDay:'2026-12-31'}).figures.pendingSalary===40500&&HX.hexitSettle({basic:30000,workingDays:20,payFrom:'2026-12-01',lastWorkingDay:'2026-12-31'}).figures.pendingSalary===30000);
    M=loadMut(".getUTCDay()!==0&&",".getUTCDay()>=0&&");
    s.ok('Sundays are never paid: undone, the week Mon 7 to Sun 13 Dec counts 7 days, not 6',M.hexitCountPayDays('2026-12-07','2026-12-13',26)===7&&HX.hexitCountPayDays('2026-12-07','2026-12-13',26)===6);
    M=loadMut("&&!hol[_hexitKey(d)])n++","&&true)n++");
    s.ok('public holidays are never paid: undone, a holiday on a Thursday still counts',M.hexitCountPayDays('2026-12-07','2026-12-12',26,['2026-12-10'])===6&&HX.hexitCountPayDays('2026-12-07','2026-12-12',26,['2026-12-10'])===5);
    M=loadMut("if(Number(st.net)>0&&String(st.preparedBy)===String(by))return","if(false)return");
    s.ok('the SECOND-APPROVER rule: undone, the preparer approves their own settlement',!M.hexitApproveBuild(prepared,'','afnan','A',1,{policy:POL}).error&&!!HX.hexitApproveBuild(prepared,'','afnan','A',1,{policy:POL}).error);
    M=loadMut("if(!prev.settlement||prev.settlement.state!=='approved')return{error:'The final settlement must","if(false)return{error:'The final settlement must");
    const fullC=row({status:'clearance',settlement:prep.data.settlement,checklist:row().checklist.map(c=>Object.assign({},c,{done:true,by:'afnan',byName:'A',at:1}))});
    s.ok('settled needs an APPROVED settlement: undone, an unapproved one is settled',!M.hexitStatusBuild(fullC,'settled','Paid in cash today','mustafa','M',1,{policy:POL,emp:E1}).error&&!!HX.hexitStatusBuild(fullC,'settled','Paid in cash today','mustafa','M',1,{policy:POL,emp:E1}).error);
    M=loadMut("if(conflicts.length){","if(false){");
    const slips=[{_id:'x',status:'approved',periodStart:'2026-12-01',periodEnd:'2026-12-31'}];
    s.ok('the double-payment guard: undone, a settlement over an approved December payslip is prepared',!M.hexitPrepareBuild(clear,{payFrom:'2026-12-01'},'afnan','A',1,cctx({slips})).error&&!!HX.hexitPrepareBuild(clear,{payFrom:'2026-12-01'},'afnan','A',1,cctx({slips})).error);
    M=loadMut("if(prev.settlement&&prev.settlement.state==='approved')return{error:'The settlement is already approved","if(false)return{error:'The settlement is already approved");
    const appr=row({status:'clearance',settlement:Object.assign({},prep.data.settlement,{state:'approved'})});
    s.ok('an approved settlement is final: undone, it can be prepared again',!M.hexitPrepareBuild(appr,{payFrom:'2026-12-01'},'afnan','A',1,cctx()).error&&!!HX.hexitPrepareBuild(appr,{payFrom:'2026-12-01'},'afnan','A',1,cctx()).error);
    M=loadMut("||seen[my])return{rows:[],invalid:true};",")return{rows:[],invalid:true};");
    s.ok('the gratuity table is validated: undone, a table with a repeated year is accepted',M.hexitGratuityRule([{minYears:5,daysPerYear:10},{minYears:5,daysPerYear:20}]).invalid===false&&HX.hexitGratuityRule([{minYears:5,daysPerYear:10},{minYears:5,daysPerYear:20}]).invalid===true);
    M=loadMut("if(unpaid>0&&unpaidNote.length<HEXIT_REASON_MIN)errors.push","if(false)errors.push");
    s.ok('unpaid days need a reason: undone, they are accepted without one',M.hexitSettle({basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',unpaidDays:2}).ok&&!HX.hexitSettle({basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',unpaidDays:2}).ok);
    // the rules and the JS agree on the snapshot's keys, the audit actions and the move table
    const rules=read('firestore.rules');
    s.ok('the rules list exactly the snapshot keys the JS writes',(()=>{const m=/function hexitSettlePrepOk[\s\S]*?n\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/.exec(rules);const keys=m[1].split(',').map(x=>x.trim().replace(/'/g,'')).sort().join();return keys===Object.keys(prep.data.settlement).sort().join();})());
    s.ok('the rules hold the second-approver rule, the settled gate and the move table the JS holds',/o\.net == 0 \|\| n\.approvedBy != o\.preparedBy/.test(rules)&&/d\.settlement\.state == 'approved'/.test(rules)&&/a == 'clearance' && b in \['settled','void'\]/.test(rules)&&/a == 'settled' && b in \['closed','void'\]/.test(rules));
  }
  // ═══════════════ PHASE 3 ═══════════════
  // a SETTLED exit (last working day 5 Dec, so 10 Dec has passed it), built with the real builders
  const empS=Object.assign({},E1,{basicSalary:30000,loanBalance:0,advanceBalance:0});
  function settledRow(emp,over){
    emp=emp||empS;
    const cl=row({status:'clearance',lastWorkingDay:'2026-12-05'});
    const pr=HX.hexitPrepareBuild(cl,{payFrom:'2026-12-01'},'afnan','Owner One',2000,{policy:POL,emp,workingDays:30,holidays:[],slips:[]});
    if(pr.error)throw new Error(pr.error);
    const p1=Object.assign({_id:'e1'},pr.data);
    const ap=HX.hexitApproveBuild(p1,'Checked','ammar','Owner Two',3000,{policy:POL});
    if(ap.error)throw new Error(ap.error);
    const done=Object.assign({_id:'e1'},ap.data,{checklist:ap.data.checklist.map(c=>Object.assign({},c,{done:true,by:'afnan',byName:'Owner One',at:4000,note:c.key==='loans'||c.key==='advances'||c.key==='other'?'Recovered from the settlement':''}))});
    const st=HX.hexitStatusBuild(done,'settled','Paid in cash on 6 Dec','mustafa','Mustafa',5000,{policy:POL,emp});
    if(st.error)throw new Error(st.error);
    return Object.assign({_id:'e1'},st.data,over||{});
  }
  const CC=(o)=>Object.assign({policy:POL,emp:empS,today:'2026-12-10'},o||{});

  s.section('hexitCloseBuild: settled -> closed, the person becomes inactive, only when everything is in place');
  {
    const r=settledRow();
    s.ok('the fixture is a settled exit with a net above 0',J([r.status,r.settlement.state,r.settlement.net>0])===J(['settled','approved',true]));
    const b=HX.hexitCloseBuild(r,'',  'afnan','Owner One',9000,CC());
    s.ok('a settled, approved, fully ticked exit past its last working day closes',!b.error&&b.data.status==='closed',b.error);
    s.ok('the employee patch makes them inactive, with the last working day as the exit date',J([b.empPatch.status,b.empPatch.exitDate,b.empPatch.deactivatedReason])===J(['inactive','2026-12-05','exit: resignation']));
    s.ok('the audit row names who and what, rev goes up by 1, the settlement and checklist are untouched',b.data.audit[b.data.audit.length-1].action==='status:closed'&&b.data.audit[b.data.audit.length-1].by==='afnan'&&b.data.rev===r.rev+1&&J(b.data.settlement)===J(r.settlement)&&J(b.data.checklist)===J(r.checklist));
    const no=(prev,by,ctx,note)=>HX.hexitCloseBuild(prev,note||'','afnan','O',1,ctx||CC());
    s.ok('switch OFF: refused',/switched off/.test(no(r,'afnan',CC({policy:HX.hexitPolicy({})})).error));
    s.ok('only afnan, ammar and mustafa close an exit',/Only Afnan/.test(HX.hexitCloseBuild(r,'','arfat','A',1,CC()).error)&&!HX.hexitCloseBuild(r,'','mustafa','M',1,CC()).error);
    for(const st of ['draft','notice','clearance','closed','void'])
      s.ok('a '+st+' exit cannot be closed',/Only a settled exit/.test(no(Object.assign({},r,{status:st})).error),st);
    s.ok('an unapproved settlement cannot be closed',/must be approved/.test(no(Object.assign({},r,{settlement:Object.assign({},r.settlement,{state:'prepared'})})).error));
    s.ok('a checklist with an unticked item cannot be closed',/checklist/.test(no(Object.assign({},r,{checklist:r.checklist.map((c,i)=>i===2?Object.assign({},c,{done:false}):c)})).error));
    s.ok('on the last working day itself it cannot be closed yet; the day after it can',/can be closed after/.test(no(r,'afnan',CC({today:'2026-12-05'})).error)&&!no(r,'afnan',CC({today:'2026-12-06'})).error);
    s.ok('a missing employee record refuses (the person could not be made inactive)',/employee record/.test(no(r,'afnan',CC({emp:null})).error));
    s.ok('no usable "today" refuses',/date could not be read/.test(no(r,'afnan',CC({today:''})).error));
    // outstanding balances need a note
    const empB=Object.assign({},E1,{basicSalary:3000,loanBalance:90000,advanceBalance:0});
    const rb=settledRow(empB);
    s.ok('fixture: a loan is still outstanding after the settlement',rb.settlement.figures.loan.outstanding>0);
    s.ok('an outstanding loan needs a note of 10+ characters saying what happens to it',/outstanding/.test(HX.hexitCloseBuild(rb,'','afnan','O',1,CC({emp:empB})).error)&&/outstanding/.test(HX.hexitCloseBuild(rb,'short','afnan','O',1,CC({emp:empB})).error)&&!HX.hexitCloseBuild(rb,'Written off by the owner','afnan','O',1,CC({emp:empB})).error);
    s.ok('closing does NOT zero the loan balance or touch the login (the patch carries only status, reason, time, exit date)',J(Object.keys(b.empPatch).sort())===J(['deactivatedAt','deactivatedReason','exitDate','status','updatedAt']));
    // the status table
    s.ok('hexitStatusBuild refuses "closed" (it has its own action)',/Close exit/.test(HX.hexitStatusBuild(r,'closed','','afnan','O',1,{policy:POL,emp:empS}).error));
    s.ok('the table: settled -> closed or void; closed -> void only',J([HX.HEXIT_NEXT.settled,HX.HEXIT_NEXT.closed])===J([['closed','void'],['void']]));
    const cl=Object.assign({_id:'e1'},b.data);
    s.ok('a closed exit can be voided only with a reason of 10+ characters',/why this exit is void/.test(HX.hexitStatusBuild(cl,'void','short','afnan','O',1,{policy:POL,emp:empS}).error)&&!HX.hexitStatusBuild(cl,'void','Closed by mistake, person stays','afnan','O',1,{policy:POL,emp:empS}).error);
    s.ok('a closed exit cannot be edited, ticked or moved back',!!HX.hexitEditBuild(cl,{reason:'Another reason here'},'afnan','O',1,{policy:POL,today:'2026-12-10'}).error&&!!HX.hexitTickBuild(cl,'keys',false,'','afnan','O',1,{policy:POL,emp:empS}).error&&!!HX.hexitStatusBuild(cl,'settled','Paid in cash today','afnan','O',1,{policy:POL,emp:empS}).error);
    const vd=HX.hexitStatusBuild(cl,'void','Closed by mistake, person stays','afnan','O',1,{policy:POL,emp:empS}).data;
    s.ok('reopening a voided closed exit needs the person made active first (they are still inactive)',/inactive/.test(HX.hexitStatusBuild(Object.assign({_id:'e1'},vd),'draft','','afnan','O',1,{policy:POL,emp:Object.assign({},empS,{status:'inactive'})}).error));
  }

  s.section('hexitClose over the fake Firestore: the exit and the person change in ONE transaction');
  {
    const POLX=Object.assign({},SC.ON,POLICY,{workingDaysPerMonth:30});
    const AX=(o)=>SC.mkApp(Object.assign({exit:true,policies:POLX,employees:[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000}),SC.EMP('e2','Employee B')],exits:[settledRow()]},o||{}));
    const a=AX();
    const r=await a.F.hexitClose('e1','');
    const ex=a.db.docs.get('employee_exits/e1').data,em=a.db.docs.get('employees/e1').data;
    s.ok('closed: the exit is closed AND the employee is inactive with the exit date',r.ok===true&&ex.status==='closed'&&em.status==='inactive'&&em.exitDate==='2026-12-05',J([r.message,ex.status,em.status]));
    const tx=a.db.log.writes.filter(w=>w.via==='tx'&&/^(employee_exits|employees)\//.test(String(w.path)));
    s.ok('both writes are in the SAME commit',tx.length===2&&tx[0].commit===tx[1].commit,J(tx.map(w=>[w.path,w.commit])));
    s.ok('the other employee, the loans and the payslips are untouched',a.db.docs.get('employees/e2').data.status==='active'&&WROTE(a).every(w=>/^(employee_exits|employees\/e1|hrm_notifications|activity)/.test(String(w.path))),J(WROTE(a).map(w=>w.path)));
    s.ok('the two others are told (high priority)',NOTES(a).some(x=>x.type==='exit'&&/closed/i.test(x.title)&&x.priority==='high')&&NOTES(a).length===2);
    // refused employee write: nothing changes (all or none)
    const b=AX({allow:(op,path)=>!/^employees\//.test(String(path))});
    const rb=await b.F.hexitClose('e1','');
    s.ok('when the employee write is refused, the exit is NOT closed either (all or none)',rb.ok===false&&b.db.docs.get('employee_exits/e1').data.status==='settled'&&b.db.docs.get('employees/e1').data.status==='active',J([rb.message]));
    // switch off
    const c=AX({policies:Object.assign({},POLX,{exitActive:false})});
    const rc=await c.F.hexitClose('e1','');
    s.ok('switch OFF: refused, nothing written',rc.ok===false&&c.db.docs.get('employee_exits/e1').data.status==='settled'&&WROTE(c).length===0);
    // unread
    const d=AX({globals:{getDoc:async()=>({exists:()=>true,data:()=>settledRow(),metadata:{fromCache:true}})}});
    const rd=await d.F.hexitClose('e1','');
    s.ok('an exit read from the device copy fails closed: nothing is closed',rd.ok===false&&rd.code==='unread'&&WROTE(d).length===0);
    // the other person (not an HR user) cannot
    const e=AX({session:{uid:'u9',name:'Worker',u:'emp-a',role:'worker',email:'w@groovy.op'}});
    s.ok('a worker cannot close an exit',(await e.F.hexitClose('e1','')).ok===false&&WROTE(e).length===0);
  }

  s.section('the rehire / payroll guard: hexitPayrollBlock (pure)');
  {
    const per=(a,b)=>({periodStart:a,periodEnd:b});
    const withS=(st)=>row({status:'clearance',lastWorkingDay:'2026-12-16',settlement:st});
    const stl={state:'prepared',figures:{payFrom:'2026-12-01'}};
    s.ok('switch OFF: nothing is ever blocked',HX.hexitPayrollBlock(row(),per('2027-01-01','2027-01-31'),HX.hexitPolicy({}))===null);
    s.ok('no exit, a void exit, no period: not blocked',HX.hexitPayrollBlock(null,per('2027-01-01','2027-01-31'),POL)===null&&HX.hexitPayrollBlock(row({status:'void',voidReason:'Withdrawn by the person'}),per('2027-01-01','2027-01-31'),POL)===null&&HX.hexitPayrollBlock(row(),null,POL)===null);
    const x=HX.hexitPayrollBlock(row(),per('2027-01-01','2027-01-31'),POL);
    s.ok('a period that starts AFTER the last working day is blocked, naming the day and the way out (void the exit)',!!x&&x.code==='exit-after-lwd'&&/2026-12-24/.test(x.message)&&/void the exit/.test(x.message));
    s.ok('the period that CONTAINS the last working day is not blocked while there is no settlement; the day-after-start edge: start == last day is allowed',HX.hexitPayrollBlock(row(),per('2026-12-01','2026-12-31'),POL)===null&&HX.hexitPayrollBlock(row(),per('2026-12-24','2026-12-31'),POL)===null&&HX.hexitPayrollBlock(row(),per('2026-12-25','2026-12-31'),POL).code==='exit-after-lwd');
    for(const st of ['draft','notice','clearance','settled','closed'])
      s.ok('a '+st+' exit blocks a later period',HX.hexitPayrollBlock(row({status:st}),per('2027-02-01','2027-02-28'),POL)!==null,st);
    const y=HX.hexitPayrollBlock(withS(stl),per('2026-12-01','2026-12-31'),POL);
    s.ok('a prepared or approved settlement blocks a payslip for the days it pays (paid twice otherwise)',!!y&&y.code==='exit-settlement'&&/twice/.test(y.message)&&HX.hexitPayrollBlock(withS(Object.assign({},stl,{state:'approved'})),per('2026-12-01','2026-12-31'),POL)!==null);
    s.ok('a period wholly BEFORE the settlement start is not blocked (November was paid by payroll)',HX.hexitPayrollBlock(withS(stl),per('2026-11-01','2026-11-30'),POL)===null);
    s.ok('a settlement that is only an empty object does not block',HX.hexitPayrollBlock(withS({}),per('2026-12-01','2026-12-31'),POL)===null);
  }

  s.section('the guard in the payroll code: one payslip (pindSaveSlip) and the whole period (_computePayrollForPeriod)');
  {
    const POLX=Object.assign({},SC.ON,POLICY,{workingDaysPerMonth:30});
    const emps=()=>[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000}),SC.EMP('e2','Employee B')];
    const AX=(o)=>SC.mkApp(Object.assign({exit:true,individual:true,policies:POLX,employees:emps(),page:'payroll'},o||{}));
    const jan=SC.PERIOD&&{cycle:'monthly',periodStart:'2027-01-01',periodEnd:'2027-01-31',month:'2027-01',label:'January 2027'};
    const dec={cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'December 2026'};
    // one payslip
    const a=AX({exits:[row({status:'notice'})]});
    const r=await a.F.pindSaveSlip('e1','2027-01-01',{},{cycle:'monthly'});
    s.ok('a payslip for a period after the last working day is refused with the exit code, and nothing is written',r.ok===false&&r.code==='exit-after-lwd'&&WROTE(a).filter(w=>/^payslips/.test(String(w.path))).length===0,J([r.code,r.message]));
    const v=AX({exits:[row({status:'void',voidReason:'Withdrawn by the person'})]});
    const rv=await v.F.pindSaveSlip('e1','2027-01-01',{},{cycle:'monthly'});
    s.ok('after the exit is VOIDED the same payslip is not refused by the guard (the way out)',rv.code!=='exit-after-lwd'&&rv.code!=='exit-settlement'&&rv.code!=='exit-unread',J([rv.code]));
    const o=AX({exits:[row({status:'notice'})],policies:Object.assign({},POLX,{exitActive:false})});
    const ro=await o.F.pindSaveSlip('e1','2027-01-01',{},{cycle:'monthly'});
    s.ok('switch OFF: the guard is silent',!/^exit-/.test(String(ro.code))&&ro.code!=='exit-unread',J([ro.code]));
    const u=AX({exits:[row({status:'notice'})],globals:{getDoc:(()=>{const g=SC.mkApp({exit:true}).F.getDoc;return async(ref)=>{if(/employee_exits/.test(String(ref.path)))return{exists:()=>true,data:()=>row(),metadata:{fromCache:true}};return g(ref);};})()}});
    const ru=await u.F.pindSaveSlip('e1','2027-01-01',{},{cycle:'monthly'});
    s.ok('an exit that cannot be read from the server blocks the payslip (fails closed)',ru.ok===false&&ru.code==='exit-unread',J([ru.code]));
    const q=AX({exits:[row({status:'clearance',lastWorkingDay:'2026-12-16',settlement:{state:'approved',figures:{payFrom:'2026-12-01'}}})]});
    const rq=await q.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'monthly'});
    s.ok('a payslip for December is refused while a settlement pays from 1 December',rq.ok===false&&rq.code==='exit-settlement',J([rq.code]));
    // the whole period
    const w=AX({exits:[row({status:'notice'})]});
    const pj=await w.F._computePayrollForPeriod(jan);
    s.ok('payroll for January leaves the person out and says why (a skipped row with reason exit); the other employee is still there',!pj.rows.some(x=>x.employeeId==='e1')&&pj.rows.some(x=>x.employeeId==='e2')&&pj.skipped.some(x=>x.employeeId==='e1'&&x.reason==='exit'&&/last working day/.test(x.message)),J([pj.rows.map(x=>x.employeeId),pj.skipped]));
    const pd=await w.F._computePayrollForPeriod(dec);
    s.ok('payroll for December (the month of the last working day, no settlement yet) still includes them',pd.rows.some(x=>x.employeeId==='e1'));
    const wl=w.F._payWarningLines(jan,{skipped:pj.skipped});
    s.ok('the warning says "employee exit", not "already paid"',wl.some(l=>/Skipped — employee exit: Employee A/.test(l))&&!wl.some(l=>/already paid/.test(l)));
    const wo=AX({exits:[row({status:'notice'})],policies:Object.assign({},POLX,{exitActive:false})});
    const pjo=await wo.F._computePayrollForPeriod(jan);
    s.ok('switch OFF: payroll for January includes them, reads no exit',pjo.rows.some(x=>x.employeeId==='e1')&&pjo.skipped.length===0);
    let threw='';try{const wu=AX({exits:[row({status:'notice'})],globals:{getDocs:async()=>{throw new Error('offline');}}});await wu.F._computePayrollForPeriod(jan);}catch(e){threw=e.message;}
    s.ok('exits unreadable while ON: payroll throws, nothing is calculated (fails closed)',/could not be read/.test(threw),threw);
  }

  s.section('the printed statement: print-engine variant exit-settlement (English only, a recording fake jsPDF)');
  {
    const FAKE=fs.readFileSync(path.join(__dirname,'job-print.test.js'),'utf8').match(/const FAKE=`([\s\S]*?)`;/)[1].replace(/\\\\n/g,'\\n');
    const e=harness.loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}}});
    e.run(FAKE);
    const ARABIC=/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
    const data=HX.hexitStatementData(settledRow(),Object.assign({},empS,{designation:'Tester',empCode:'E-001'}),'Owner One','2026-12-10');
    s.ok('the data is built from the stored snapshot: approved, lines from hexitSettlementLines, net text, names of preparer and approver',data.approved===true&&data.lines.length>=3&&data.netText===('PKR '+settledRow().settlement.net.toLocaleString('en-US'))&&data.preparedBy==='Owner One'&&data.approvedBy==='Owner Two'&&data.checklist.length===6&&/accountant/.test(data.accountantNote));
    const printIt=async(d)=>{const n=e.run('__docs.length');await e.run('window.printDocument('+J({type:'exit-settlement',filename:'x.pdf',deliver:'blob',data:d})+')');return e.run('__docs['+n+']');};
    const doc=await printIt(data);
    const T=doc.log.text.map(t=>t.t);
    s.ok('it prints: title, the employee, the last working day, every settlement line, the net, the checklist, the accountant note and three sign-off lines',T.includes('FINAL SETTLEMENT')&&T.some(t=>/Employee A/.test(t))&&T.includes('2026-12-05')&&data.lines.every(l=>T.some(t=>t===l.label||t.indexOf(l.label)>=0))&&T.includes(data.netText)&&T.some(t=>/\[x\]/.test(t))&&T.some(t=>/accountant/.test(t))&&['Prepared by','Approved by','Received by employee'].every(r=>T.some(t=>t===r||t.indexOf(r)>=0)),J(T.slice(0,40)));
    s.ok('English only: no Arabic-script letter is drawn and the Urdu font is never fetched',!T.some(t=>ARABIC.test(t))&&!e.state.fetches.some(f=>/Jameel|Nastaleeq/i.test(f.url)));
    s.ok('the footer names the document type',T.some(t=>/^GROOVY · Exit Settlement/.test(t)));
    s.ok('a normal statement is one page',doc.log.pages===1,String(doc.log.pages));
    const dr=await printIt(HX.hexitStatementData(Object.assign({},settledRow(),{settlement:Object.assign({},settledRow().settlement,{state:'prepared'})}),empS,'Owner One','2026-12-10'));
    s.ok('a settlement that is not approved is marked DRAFT, NOT APPROVED in the title',dr.log.text.some(t=>/DRAFT, NOT APPROVED/.test(t.t)));
    const many=Object.assign({},data,{lines:Array.from({length:40},(_,i)=>({label:'Line '+i,detail:'A long detail that wraps over several lines '.repeat(3),kind:'earn',amountText:'PKR '+i}))});
    const dm=await printIt(many);
    s.ok('a very long statement flows onto more pages instead of off the page; no text below the page',dm.log.pages>1&&dm.log.text.every(t=>t.y<842));
    s.ok('no settlement yet: there is nothing to print',HX.hexitStatementData(row({status:'clearance'}),empS,'x','y')===null);
    const a=SC.mkApp({exit:true,policies:Object.assign({},SC.ON,POLICY),employees:[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000})],exits:[settledRow()],globals:{}});
    const calls=[];a.app.ctx.window=a.app.ctx.window||{};a.app.ctx.window.printDocument=async x=>{calls.push(x);};
    const pr=await a.F.hexitPrintStatement('e1');
    s.ok('hexitPrintStatement hands the data to printDocument as type exit-settlement',pr.ok===true&&calls.length===1&&calls[0].type==='exit-settlement'&&calls[0].data.employeeName==='Employee A',J([pr.message,calls.length]));
    s.ok('and a worker cannot print it',(await SC.mkApp({exit:true,session:{uid:'u9',name:'W',u:'emp-a',role:'worker',email:'w@groovy.op'},policies:Object.assign({},SC.ON,POLICY),exits:[settledRow()]}).F.hexitPrintStatement('e1')).ok===false);
  }

  s.section('PHASE 3: the page offers Close exit and Print, as text; the switch-off golden still holds');
  {
    const POLX=Object.assign({},SC.ON,POLICY,{workingDaysPerMonth:30});
    const a=SC.mkApp({exit:true,policies:POLX,employees:[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000})],exits:[settledRow()],page:'hrm-exits'});
    const root=a.app.el('hexit-root')||a.app.el('main-content');
    const html=a.app.ctx.renderExitsPage();
    s.ok('renderExitsPage still returns only the empty root (the page is built with createElement)',/hexit-root/.test(html)&&!/<script|onerror/i.test(html));
    s.ok('the closed tab exists in the page code and the action labels carry the new wording',/Close exit \(make inactive\)/.test(read('js/hrm-exit.js'))&&/Print settlement statement/.test(read('js/hrm-exit.js')));
  }
  s.section('PHASE 3 wiring: rules, hooks, print registry, cache version');
  {
    const rules=read('firestore.rules'),eng=read('js/print-engine.js'),pind=read('js/payroll-individual.js'),hrm=read('js/hrm.js');
    s.ok('the rules hold closed: the status list, settled -> closed, closed -> void, and the frozen settlement and checklist',/'settled','closed','void'\]/.test(rules)&&/a == 'settled' && b in \['closed','void'\]/.test(rules)&&/a == 'closed' && b == 'void'/.test(rules)&&/d\.status != 'closed' \|\| \(r\.status == 'settled' && d\.settlement == r\.settlement && d\.checklist == r\.checklist && hexitSettledOk\(d\)\)/.test(rules));
    s.ok('every status the JS has is in the rules list',HX.HEXIT_STATUSES.every(x=>rules.indexOf("'"+x+"'")>=0));
    s.ok('the print engine registers exit-settlement: label, no Urdu, known list and variant table',/'exit-settlement': 'Exit Settlement'/.test(eng)&&/'exit-settlement': 'none'/.test(eng)&&/'exit-settlement': _renderExitSettlement/.test(eng)&&/stock-transfer', 'exit-settlement'/.test(eng));
    s.ok('pindSaveSlip asks the guard after the period check, behind typeof, and returns its code',/typeof hexitPayrollGuard==='function'\?await hexitPayrollGuard\(empId,period\):null;\s*\n\s*if\(xg\)return _pindNo\(xg\.code,xg\.message\)/.test(pind)&&pind.indexOf('hexitPayrollGuard')>pind.indexOf("'bad-period','That is not the start"));
    s.ok('_computePayrollForPeriod filters with the guard, behind typeof',/typeof hexitBlockedSet==='function'\?await hexitBlockedSet\(period\)/.test(hrm)&&/!exitBlocked\.ids\.has\(e\._id\)/.test(hrm));
  }

  s.section('PHASE 3 breaks: each guard fails when it is removed (mutated source)');
  {
    const r=settledRow();
    let M=loadMut("if(ctx.today<=prev.lastWorkingDay)return","if(false)return");
    s.ok('the last-working-day gate: undone, an exit closes on the last working day',!M.hexitCloseBuild(r,'','afnan','O',1,CC({today:'2026-12-05'})).error&&!!HX.hexitCloseBuild(r,'','afnan','O',1,CC({today:'2026-12-05'})).error);
    M=loadMut("if(!st||st.state!=='approved')return{error:'The final settlement must be approved before the exit is closed.'};","");
    const unap=Object.assign({},r,{settlement:Object.assign({},r.settlement,{state:'prepared'})});
    s.ok('close needs an APPROVED settlement: undone, an unapproved one closes',!M.hexitCloseBuild(unap,'','afnan','O',1,CC()).error&&!!HX.hexitCloseBuild(unap,'','afnan','O',1,CC()).error);
    M=loadMut("if(!hexitChecklistDone(prev))return{error:'Every checklist item must be ticked before the exit is closed.'};","");
    const part=Object.assign({},r,{checklist:r.checklist.map((c,i)=>i===1?Object.assign({},c,{done:false}):c)});
    s.ok('close needs six ticks: undone, a half-cleared exit closes',!M.hexitCloseBuild(part,'','afnan','O',1,CC()).error&&!!HX.hexitCloseBuild(part,'','afnan','O',1,CC()).error);
    M=loadMut("if(left>0&&n.length<HEXIT_NOTE_MIN)return","if(false)return");
    const empB=Object.assign({},E1,{basicSalary:3000,loanBalance:90000,advanceBalance:0});const rb=settledRow(empB);
    s.ok('the outstanding-balance note: undone, a loan left behind closes without a word',!M.hexitCloseBuild(rb,'','afnan','O',1,CC({emp:empB})).error&&!!HX.hexitCloseBuild(rb,'','afnan','O',1,CC({emp:empB})).error);
    M=loadMut("const empPatch={status:'inactive'","const empPatch={status:'active'");
    s.ok('the person becomes inactive: undone, the patch leaves them active',M.hexitCloseBuild(r,'','afnan','O',1,CC()).empPatch.status==='active'&&HX.hexitCloseBuild(r,'','afnan','O',1,CC()).empPatch.status==='inactive');
    // mutated source, run against the fake Firestore with the globals the module needs
    const runMutG=(from,to,g)=>{const src=read('js/hrm-exit.js');if(src.indexOf(from)<0)throw new Error('mutation target not found: '+from.slice(0,50));const sb=Object.assign({module:{exports:{}},console,hdb:g&&g.db},g);vm.runInNewContext(src.replace(from,to),sb,{filename:'hrm-exit.mut.js'});return sb.module.exports;};
    const mkG=()=>{const a=SC.mkApp({exit:true,policies:Object.assign({},SC.ON,POLICY,{workingDaysPerMonth:30}),employees:[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000})],exits:[settledRow()]});
      return{a,g:Object.assign({},a.db.api,{hrmEnsureServerClock:async()=>0,hrmServerNow:()=>Date.now(),session:{uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'},hrmPolicies:Object.assign({},SC.ON,POLICY),allEmployees:[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000})],db:{}})};};
    {const {a,g}=mkG();const Mx=runMutG("tx.update(doc(db,'employees',p.employeeId),b.empPatch);","/* removed */",g);const x=await Mx.hexitClose('e1','');
      s.ok('the SAME-transaction employee write: undone, the exit closes and the person stays ACTIVE (the real code makes them inactive)',x.ok===true&&a.db.docs.get('employee_exits/e1').data.status==='closed'&&a.db.docs.get('employees/e1').data.status==='active');}
    {const {a,g}=mkG();const Mx=runMutG("tx.update(doc(db,'employees',p.employeeId),b.empPatch);","/* removed */",g);void Mx;
      const real=SC.mkApp({exit:true,policies:Object.assign({},SC.ON,POLICY,{workingDaysPerMonth:30}),employees:[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000})],exits:[settledRow()]});await real.F.hexitClose('e1','');
      s.ok('(control) the real code makes them inactive in the same run',real.db.docs.get('employees/e1').data.status==='inactive');}
    M=loadMut("period.periodStart>exitRow.lastWorkingDay","false");
    s.ok('the rehire guard: undone, a January payslip for a person who left in December is allowed',M.hexitPayrollBlock(row(),{periodStart:'2027-01-01',periodEnd:'2027-01-31'},POL)===null&&HX.hexitPayrollBlock(row(),{periodStart:'2027-01-01',periodEnd:'2027-01-31'},POL)!==null);
    M=loadMut("period.periodEnd>=pf","false");
    s.ok('the double-payment guard: undone, a payslip over the settlement days is allowed',M.hexitPayrollBlock(row({status:'clearance',settlement:{state:'approved',figures:{payFrom:'2026-12-01'}}}),{periodStart:'2026-12-01',periodEnd:'2026-12-31'},POL)===null&&HX.hexitPayrollBlock(row({status:'clearance',settlement:{state:'approved',figures:{payFrom:'2026-12-01'}}}),{periodStart:'2026-12-01',periodEnd:'2026-12-31'},POL)!==null);
    M=loadMut("exitRow.status==='void'||","");
    s.ok('voiding lifts the guard: undone, a VOID exit still blocks payroll (a person who stays could never be paid)',M.hexitPayrollBlock(row({status:'void',voidReason:'Withdrawn by the person'}),{periodStart:'2027-01-01',periodEnd:'2027-01-31'},POL)!==null&&HX.hexitPayrollBlock(row({status:'void',voidReason:'Withdrawn by the person'}),{periodStart:'2027-01-01',periodEnd:'2027-01-31'},POL)===null);
    {const unreadG=()=>({getDoc:async()=>({exists:()=>true,data:()=>row(),metadata:{fromCache:true}}),doc:(a,...p)=>({path:p.join('/')}),db:{},hrmPolicies:{exitActive:true},session:{u:'afnan'}});
      const real=runMutG("const cur=await hexitLoadOne(empId);\n    if(cur.unread)return{code:'exit-unread'","const cur=await hexitLoadOne(empId);\n    if(cur.unread)return{code:'exit-unread'",unreadG());
      const mut=runMutG("if(cur.unread)return{code:'exit-unread'","if(false)return{code:'exit-unread'",unreadG());
      const P={periodStart:'2027-01-01',periodEnd:'2027-01-31'};
      const rr=await real.hexitPayrollGuard('e1',P),mm=await mut.hexitPayrollGuard('e1',P);
      s.ok('the unread case fails closed: undone, an exit read from the device copy still blocks only by its (stale) content; with the guard it is refused as unread',rr&&rr.code==='exit-unread'&&!(mm&&mm.code==='exit-unread'),J([rr,mm]));}
  }
  return s;
};

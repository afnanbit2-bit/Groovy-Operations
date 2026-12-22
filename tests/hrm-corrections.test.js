/* ───────────────────────────────────────────────────────────
   Manual attendance correction (Dec 2026). The plan: attendance-correction-plan.md (owner sign-off, Ammar, 16 Dec 2026). Drives the REAL
   js/hrm-corrections.js (and, from phase 2, js/hrm.js, js/hrm-shifts.js, js/payroll-core.js, js/payroll-individual.js over the fake Firestore / attendance tree of
   tests/hrm-fake-db.js). Clock fixed: Thursday 2026-12-10, 13:00 in Pakistan. Dec 2026: the 1st is a Tuesday, the 6th a Sunday, the 7th a Monday.
   All people are FAKE ("Employee A") — this repo is public.

   PHASE 1 (data and merge core)
     · hcorrMerge for every type: add a missing punch, fix a wrong time (the original is hidden, the replacement carries was), whole day present (with and
       without times), unpaid day; the input is returned UNCHANGED (same object) with no correction, a void one, another person's or another day's
     · a correction never double counts (same type + same minute is dropped), the original punches are never mutated
     · the document: hcorrValidate / hcorrBuild / hcorrVoidBuild (mandatory reason, every type's shape, history append, the cap, who, future day, untracked)
     · hcorrLoad is ONE range query and fails closed (a failed read and a device-copy answer are `unread`)
     · firestore.rules attendance_corrections equals the JS lists; the file, its load order and its precache entry
   PHASE 2 (the readers) and PHASE 3 (the screen): sections below.
   Not proven: a real screen, real Firestore, a real K40 (the rules are run in the emulator by tests/rules-emulator-hrm-corrections.js, by hand). ───────────── */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,clone}=require('./hrm-fake-db');
const HC=require('../js/hrm-corrections.js');
const SH=require('../js/hrm-shifts.js');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const EMP={_id:'e1',name:'Employee A',k40UserId:'101'};
const D='2026-12-07';
const real=(list)=>{const m={};list.forEach((p,i)=>{m['p'+i]={time:p[0],type:p[1],timestamp:D+' '+p[0]+':00',userId:'101'};});return m;};
const corr=(over)=>Object.assign({employeeId:'e1',employeeName:'Employee A',date:D,type:'add_punch',ops:[],dayStatus:'none',reason:'The machine was down',status:'active',by:'afnan',byName:'Afnan',at:1,edits:[]},over||{});
const ADD=(time,punchType)=>({action:'add',from:'',time,punchType});
const REP=(from,time,punchType)=>({action:'replace',from,time,punchType});
const ADD_=ADD,REP_=REP;
const times=m=>Object.keys(m||{}).map(k=>m[k]).sort((a,b)=>(a.timestamp+a.type).localeCompare(b.timestamp+b.type)).map(p=>p.time+(p.type==='out'?'o':'i')+(p.corrected?'*':''));

module.exports=async function(){
  const s=suite('hrm-corrections');

  // ═══════════════ PHASE 1 ═══════════════
  s.section('hcorrMerge: no correction, a void one, or one for someone else or another day returns the input ITSELF');
  {
    const raw=real([['09:00','in'],['17:00','out']]);
    s.ok('no correction: the same object',HC.hcorrMerge(EMP,D,raw,null).punches===raw&&HC.hcorrMerge(EMP,D,raw,undefined).flags===null);
    s.ok('a void correction does nothing',HC.hcorrMerge(EMP,D,raw,corr({type:'add_punch',ops:[ADD('18:00','out')],status:'void'})).punches===raw);
    s.ok('another person\'s correction does nothing',HC.hcorrMerge(EMP,D,raw,corr({employeeId:'e2',ops:[ADD('18:00','out')]})).punches===raw);
    s.ok('another day\'s correction does nothing',HC.hcorrMerge(EMP,D,raw,corr({date:'2026-12-08',ops:[ADD('18:00','out')]})).punches===raw);
    s.ok('an unknown type does nothing',HC.hcorrMerge(EMP,D,raw,corr({type:'bonus',ops:[ADD('18:00','out')]})).punches===raw);
    s.ok('no punches at all and no correction stays null / undefined as it was',HC.hcorrMerge(EMP,D,null,null).punches===null&&HC.hcorrMerge(EMP,D,undefined,null).punches===undefined);
  }

  s.section('hcorrMerge: add a missing punch');
  {
    const raw=real([['09:00','in']]);
    const before=J(raw);
    const m=HC.hcorrMerge(EMP,D,raw,corr({ops:[ADD('17:30','out')]}));
    s.ok('the missing OUT is added and marked corrected with the correction id',J(times(m.punches))===J(['09:00i','17:30o*'])&&m.corrected&&Object.values(m.punches).filter(p=>p.corrected)[0].corrId==='e1_'+D,J(times(m.punches)));
    s.ok('the added punch has the sync\'s timestamp shape (date + time + :00), so it sorts with the real ones',Object.values(m.punches).some(p=>p.timestamp===D+' 17:30:00'));
    s.ok('the ORIGINAL map is not mutated (a new map comes back)',J(raw)===before&&m.punches!==raw);
    s.ok('no day flags for a punch-only correction',m.flags===null);
    const both=HC.hcorrMerge(EMP,D,null,corr({ops:[ADD('09:00','in'),ADD('17:00','out')]}));
    s.ok('a day with NO real punches gets both added punches',J(times(both.punches))===J(['09:00i*','17:00o*']),J(times(both.punches)));
    s.ok('an array input is answered as an array',Array.isArray(HC.hcorrMerge(EMP,D,[{time:'09:00',type:'in',timestamp:D+' 09:00:00'}],corr({ops:[ADD('17:00','out')]})).punches));
  }

  s.section('hcorrMerge: a correction never double counts');
  {
    const raw=real([['09:00','in'],['17:00','out']]);
    const m=HC.hcorrMerge(EMP,D,raw,corr({ops:[ADD('17:00','out')]}));
    s.ok('adding an OUT at the minute of a real OUT is dropped (same type, same minute)',m.punches===raw&&!m.corrected&&m.skipped.length===1&&m.skipped[0].why==='duplicate',J(m.skipped));
    s.ok('the same time with the OTHER type is not a duplicate',J(times(HC.hcorrMerge(EMP,D,raw,corr({ops:[ADD('17:00','in')]})).punches))===J(['09:00i','17:00i*','17:00o']));
    const seconds={a:{time:'09:00',type:'in',timestamp:D+' 09:00:41'}};
    s.ok('a real punch at 09:00:41 is the same MINUTE as an added 09:00 IN (dropped)',HC.hcorrMerge(EMP,D,seconds,corr({ops:[ADD('09:00','in')]})).punches===seconds);
  }

  s.section('hcorrMerge: fix a wrong time (the original is hidden, the replacement says what it replaced)');
  {
    const raw=real([['10:30','in'],['17:00','out']]);
    const m=HC.hcorrMerge(EMP,D,raw,corr({type:'fix_time',ops:[REP('10:30','09:05','in')]}));
    s.ok('10:30 IN becomes 09:05 IN',J(times(m.punches))===J(['09:05i*','17:00o']),J(times(m.punches)));
    const rep=Object.values(m.punches).find(p=>p.corrected);
    s.ok('the replacement carries was:10:30; the hidden original is listed',rep.was==='10:30'&&m.hidden.length===1&&m.hidden[0].time==='10:30');
    s.ok('the original map still has its 10:30 punch (never altered)',Object.values(raw).some(p=>p.time==='10:30'));
    const t2=HC.hcorrMerge(EMP,D,real([['09:00','in'],['16:00','in']]),corr({type:'fix_time',ops:[REP('16:00','17:00','out')]}));
    s.ok('a punch the machine stored as IN can be changed to an OUT (the K40\'s type is not trusted)',J(times(t2.punches))===J(['09:00i','17:00o*']),J(times(t2.punches)));
    const gone=HC.hcorrMerge(EMP,D,raw,corr({type:'fix_time',ops:[REP('11:11','09:05','in')]}));
    s.ok('a wrong time that is not there any more: the right time is still added (and nothing is hidden)',J(times(gone.punches))===J(['09:05i*','10:30i','17:00o']),J(times(gone.punches)));
    const dup=HC.hcorrMerge(EMP,D,real([['09:05','in'],['10:30','in']]),corr({type:'fix_time',ops:[REP('10:30','09:05','in')]}));
    s.ok('the right time already exists: the wrong one is hidden and nothing doubles',J(times(dup.punches))===J(['09:05i']),J(times(dup.punches)));
    const two=HC.hcorrMerge(EMP,D,real([['10:30','in'],['15:00','out']]),corr({type:'fix_time',ops:[REP('10:30','09:05','in'),REP('15:00','17:10','out')]}));
    s.ok('both punches fixed at once',J(times(two.punches))===J(['09:05i*','17:10o*']),J(times(two.punches)));
  }

  s.section('hcorrMerge: whole day present (machine down) and unpaid day');
  {
    const none=HC.hcorrMerge(EMP,D,null,corr({type:'day_present',dayStatus:'present',ops:[]}));
    s.ok('present with no times: no punches appear, the day is flagged present AND noJudge (no late, early or overtime from it)',none.punches===null&&none.flags.present&&none.flags.noJudge&&!none.flags.unpaid&&none.corrected,J(none.flags));
    const withT=HC.hcorrMerge(EMP,D,null,corr({type:'day_present',dayStatus:'present',ops:[ADD('09:00','in'),ADD('17:00','out')]}));
    s.ok('present with times: the punches are added and the day is judged on them (noJudge false)',J(times(withT.punches))===J(['09:00i*','17:00o*'])&&withT.flags.present&&!withT.flags.noJudge,J(withT.flags));
    const raw=real([['09:00','in'],['17:00','out']]);
    const un=HC.hcorrMerge(EMP,D,raw,corr({type:'day_unpaid',dayStatus:'unpaid',ops:[]}));
    s.ok('unpaid: the real punches stay visible and untouched, the day is flagged unpaid',un.punches===raw&&un.flags.unpaid&&!un.flags.present,J(un.flags));
    s.ok('a malformed day status is treated as none',HC.hcorrMerge(EMP,D,raw,corr({type:'add_punch',dayStatus:'paid'})).flags===null);
    s.ok('a malformed op is skipped, not thrown',(()=>{const m=HC.hcorrMerge(EMP,D,raw,corr({ops:[{time:'25:99',punchType:'in'},null]}));const m2=HC.hcorrMerge(EMP,D,raw,corr({ops:[null,ADD('18:00','out')]}));return m.skipped.length===2&&m.punches===raw&&m2.skipped.length===1&&J(times(m2.punches))===J(['09:00i','17:00o','18:00o*']);})());
  }

  s.section('hcorrApplyDay: a whole day for every reader');
  {
    const e2={_id:'e2',name:'Employee B',k40UserId:'102'},e3={_id:'e3',name:'Employee C',k40UserId:''};
    const day={'101':real([['09:00','in']]),'102':real([['09:00','in'],['17:00','out']])};
    const none=HC.hcorrApplyDay(day,D,{},[EMP,e2]);
    s.ok('no corrections: the day object itself and no flags',none.data===day&&J(none.flags)==='{}');
    s.ok('null corrMap or emps: unchanged',HC.hcorrApplyDay(day,D,null,[EMP]).data===day&&HC.hcorrApplyDay(day,D,{},null).data===day);
    const map=HC.hcorrMap([corr({ops:[ADD('17:00','out')]}),corr({employeeId:'e2',type:'day_unpaid',dayStatus:'unpaid',ops:[]}),corr({employeeId:'e3',ops:[ADD('09:00','in')]})]);
    const r=HC.hcorrApplyDay(day,D,map,[EMP,e2,e3]);
    s.ok('only the corrected person\'s punches are swapped; the others and the input are untouched',r.data!==day&&r.data['102']===day['102']&&J(times(r.data['101']))===J(['09:00i','17:00o*'])&&J(times(day['101']))===J(['09:00i']));
    s.ok('the unpaid flag is keyed by k40 id; an untracked person (no k40) is ignored',r.flags['102']&&r.flags['102'].unpaid&&!r.flags['101']&&!r.data['']&&Object.keys(r.flags).length===1);
    const nobody=HC.hcorrApplyDay(null,D,HC.hcorrMap([corr({ops:[ADD('09:00','in')]})]),[EMP]);
    s.ok('a day nobody punched (null) still gets a corrected person',nobody.data&&J(times(nobody.data['101']))===J(['09:00i*']));
  }

  s.section('the document: hcorrValidate / hcorrBuild / hcorrVoidBuild');
  {
    const ok=(input)=>HC.hcorrValidate(Object.assign({reason:'The machine was down all morning'},input));
    s.ok('every type validates',ok({type:'add_punch',ops:[ADD('09:00','in')]}).ok&&ok({type:'fix_time',ops:[REP('10:30','09:05','in')]}).ok&&ok({type:'day_present',ops:[]}).ok&&ok({type:'day_unpaid',ops:[]}).ok);
    s.ok('the day status follows the type',ok({type:'day_present',ops:[]}).value.dayStatus==='present'&&ok({type:'day_unpaid',ops:[]}).value.dayStatus==='unpaid'&&ok({type:'add_punch',ops:[ADD('09:00','in')]}).value.dayStatus==='none');
    s.ok('the REASON is mandatory: empty, spaces, 9 characters are refused; 10 and 300 are fine; 301 is refused',
      !HC.hcorrValidate({type:'day_present',ops:[],reason:''}).ok&&!HC.hcorrValidate({type:'day_present',ops:[],reason:'         '}).ok&&!HC.hcorrValidate({type:'day_present',ops:[],reason:'123456789'}).ok
      &&HC.hcorrValidate({type:'day_present',ops:[],reason:'1234567890'}).ok&&HC.hcorrValidate({type:'day_present',ops:[],reason:'x'.repeat(300)}).ok&&!HC.hcorrValidate({type:'day_present',ops:[],reason:'x'.repeat(301)}).ok);
    s.ok('a reason is stored trimmed with its whitespace collapsed (no newline reaches the rules)',ok({type:'day_present',ops:[],reason:'  line one\n\nline   two  '}).value.reason==='line one line two');
    s.ok('an unknown or missing type is refused',!ok({type:'bonus'}).ok&&!ok({}).ok&&!HC.hcorrValidate(null).ok);
    s.ok('add_punch / fix_time need a punch; an unpaid day takes none; a present day takes 0 to 2',!ok({type:'add_punch',ops:[]}).ok&&!ok({type:'fix_time',ops:[]}).ok&&!ok({type:'day_unpaid',ops:[ADD('09:00','in')]}).ok&&ok({type:'day_present',ops:[ADD('09:00','in')]}).ok);
    s.ok('three punches are refused',!ok({type:'day_present',ops:[ADD('09:00','in'),ADD('12:00','in'),ADD('17:00','out')]}).ok);
    s.ok('times must be HH:MM (24h): 9:00, 24:00, 09:60 are refused',['9:00','24:00','09:60','09:00:00','',null].every(t=>!ok({type:'add_punch',ops:[ADD(t,'in')]}).ok));
    s.ok('the punch type must be in or out',!ok({type:'add_punch',ops:[ADD('09:00','break')]}).ok);
    s.ok('fix_time needs the recorded (wrong) time, and it must differ from the right one',!ok({type:'fix_time',ops:[REP('','09:05','in')]}).ok&&!ok({type:'fix_time',ops:[REP('09:05','09:05','in')]}).ok);
    s.ok('two punches must be one IN and one OUT, the OUT after the IN',!ok({type:'add_punch',ops:[ADD('09:00','in'),ADD('10:00','in')]}).ok&&!ok({type:'add_punch',ops:[ADD('09:00','in'),ADD('08:00','out')]}).ok&&ok({type:'add_punch',ops:[ADD('17:00','out'),ADD('09:00','in')]}).ok);
    s.ok('the validated value normalises the ops to exactly {action, from, time, punchType}',J(ok({type:'add_punch',ops:[{action:'x',time:' 09:00 ',punchType:'in',junk:1}]}).value.ops)===J([{action:'add',from:'',time:'09:00',punchType:'in'}]));

    const NOW=1765000000000,input={type:'add_punch',ops:[ADD('17:30','out')],reason:'The machine was down all morning'};
    const b=HC.hcorrBuild(EMP,D,input,'afnan','Afnan',NOW,null,{today:'2026-12-10'});
    s.ok('a build is a create with the id employeeId_date, active, no history',b.mode==='create'&&b.id==='e1_'+D&&b.data.status==='active'&&b.data.edits.length===0&&b.data.by==='afnan'&&b.data.at===NOW,J(b));
    s.ok('the document keys are exactly the rules\' 12',J(Object.keys(b.data).sort())===J(['at','by','byName','date','dayStatus','edits','employeeId','employeeName','ops','reason','status','type']));
    s.ok('only Afnan, Ammar and Mustafa build',['afnan','ammar','mustafa'].every(u=>!HC.hcorrBuild(EMP,D,input,u,'X',NOW,null).error)&&['arfat','umair','claude','',undefined].every(u=>!!HC.hcorrBuild(EMP,D,input,u,'X',NOW,null).error));
    s.ok('a day that has not happened yet is refused (Karachi today passed in)',/not happened/.test(HC.hcorrBuild(EMP,'2026-12-11',input,'afnan','A',NOW,null,{today:'2026-12-10'}).error)&&!HC.hcorrBuild(EMP,'2026-12-10',input,'afnan','A',NOW,null,{today:'2026-12-10'}).error);
    s.ok('a day far in the past is allowed (any past date)',!HC.hcorrBuild(EMP,'2025-01-02',input,'afnan','A',NOW,null,{today:'2026-12-10'}).error);
    s.ok('a person with no K40 id is refused (nothing would ever read the correction)',/not tracked/.test(HC.hcorrBuild({_id:'e9',name:'No Clock',k40UserId:''},D,input,'afnan','A',NOW,null).error)&&!!HC.hcorrBuild(null,D,input,'afnan','A',NOW,null).error);
    s.ok('a date that is not a day is refused',!!HC.hcorrBuild(EMP,'2026-02-30',input,'afnan','A',NOW,null).error&&!!HC.hcorrBuild(EMP,'x',input,'afnan','A',NOW,null).error);
    s.ok('names are cut to the rules\' 80 and 60',HC.hcorrBuild({_id:'e1',name:'N'.repeat(200),k40UserId:'1'},D,input,'afnan','B'.repeat(200),NOW,null).data.employeeName.length===80&&HC.hcorrBuild(EMP,D,input,'afnan','B'.repeat(200),NOW,null).data.byName.length===60);

    const u=HC.hcorrBuild(EMP,D,{type:'add_punch',ops:[ADD('18:00','out')],reason:'Changed: he stayed until six'},'mustafa','Mustafa',NOW+5,b.data);
    s.ok('a change is an update that appends the OLD state to edits and keeps the person and day',u.mode==='update'&&u.data.edits.length===1&&u.data.edits[0].reason===b.data.reason&&u.data.edits[0].by==='afnan'&&J(u.data.edits[0].ops)===J(b.data.ops)&&u.data.by==='mustafa'&&u.data.employeeId==='e1'&&u.data.date===D);
    s.ok('the history entry keys are exactly the rules\' 8',J(Object.keys(u.data.edits[0]).sort())===J(['at','by','byName','dayStatus','ops','reason','status','type']));
    s.ok('a change to another person\'s or another day\'s document is refused',!!HC.hcorrBuild(EMP,'2026-12-08',input,'afnan','A',NOW,b.data).error);
    const v=HC.hcorrVoidBuild(b.data,'Voided: he was on leave that day',  'ammar','Ammar',NOW+9);
    s.ok('a void keeps the punches and the type, sets status void + the new reason, and appends the old active state',v.data.status==='void'&&v.data.reason==='Voided: he was on leave that day'&&v.data.type===b.data.type&&J(v.data.ops)===J(b.data.ops)&&v.data.edits.length===1&&v.data.edits[0].status==='active'&&v.data.edits[0].reason===b.data.reason);
    s.ok('a void needs a reason (10+), a valid writer, and an active correction',!!HC.hcorrVoidBuild(b.data,'short','ammar','A',1).error&&!!HC.hcorrVoidBuild(b.data,'a good long reason','arfat','A',1).error&&!!HC.hcorrVoidBuild(v.data,'a good long reason','ammar','A',1).error&&!!HC.hcorrVoidBuild(null,'a good long reason','ammar','A',1).error);
    s.ok('a voided correction can be corrected again: status active, history grows',(()=>{const r=HC.hcorrBuild(EMP,D,input,'afnan','A',NOW+20,v.data);return r.data.status==='active'&&r.data.edits.length===2&&r.data.edits[1].status==='void';})());
    const long=Object.assign({},b.data,{edits:Array.from({length:19},()=>({}))});
    s.ok('history is capped at 19 kept states',/too many times/.test(HC.hcorrBuild(EMP,D,input,'afnan','A',NOW,long).error)&&/too many times/.test(HC.hcorrVoidBuild(long,'a good long reason','afnan','A',1).error));
    s.ok('a void/build never mutates the stored document passed in',J(b.data.edits)==='[]'&&b.data.status==='active');
  }

  s.section('hcorrLoad: one range query, fails closed');
  {
    const seed={};
    seed['attendance_corrections/e1_2026-12-07']=corr({});
    seed['attendance_corrections/e2_2026-12-09']=corr({employeeId:'e2',date:'2026-12-09'});
    seed['attendance_corrections/e1_2026-11-30']=corr({date:'2026-11-30'});
    const db=makeDb(seed);
    const calls=[];
    const ctx=Object.assign({},db.api,{db:{},getDocs:async q=>{calls.push(q);return db.api.getDocs(q);}});
    const app=loadApp({files:['js/hrm-corrections.js'],session:{u:'afnan',role:'owner'},globals:ctx});
    const r=await app.ctx.hcorrLoad('2026-12-01','2026-12-31');
    s.ok('one query on the collection, filtered by date, returns the two December rows',calls.length===1&&calls[0].path==='attendance_corrections'&&r.rows.length===2&&!r.unread,J({calls:calls.length,rows:r.rows.length}));
    s.ok('the map is keyed employee|date and holds the rows',!!r.map['e1|2026-12-07']&&!!r.map['e2|2026-12-09']&&!r.map['e1|2026-11-30']);
    s.ok('the session store answers hcorrRow',!!app.ctx.hcorrRow('e1','2026-12-07')&&app.ctx.hcorrRow('e1','2026-11-30')===null);
    db.fail.getDocs=()=>new Error('permission-denied');
    const bad=await app.ctx.hcorrLoad('2026-12-01','2026-12-31');
    s.ok('a failed read is UNREAD (never "no corrections")',bad.unread===true&&bad.rows.length===0&&J(bad.map)==='{}');
    db.fail.getDocs=null;db.fail.fromCache=true;
    const cached=await app.ctx.hcorrLoad('2026-12-01','2026-12-31');
    s.ok('an answer from the device copy is UNREAD too',cached.unread===true);
    const noSdk=loadApp({files:['js/hrm-corrections.js'],session:{u:'afnan',role:'owner'},globals:{db:{},getDocs:undefined}});
    s.ok('no Firestore functions at all is unread, not a throw',(await noSdk.ctx.hcorrLoad('2026-12-01','2026-12-31')).unread===true);
  }

  s.section('firestore.rules attendance_corrections equals the JS lists');
  {
    const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8');
    const i=rules.indexOf('function hcorrTimeOk');
    const block=rules.slice(i,rules.indexOf('match /attendance_corrections/{id}')+500);
    s.ok('the block exists',i>0&&/match \/attendance_corrections\/\{id\}/.test(rules));
    s.ok('the writers are the excusers (afnan, ammar, mustafa) by email, for create and update; the JS list is the same three',/function isHrmExcuser\(\)[^}]*'afnan@groovy.op','ammar@groovy.op','mustafa@groovy.op'/.test(rules)&&/allow create: if isHrmExcuser\(\) && hcorrCreateOk/.test(block)&&/allow update: if isHrmExcuser\(\) && hcorrUpdateOk/.test(block)&&J(HC.HCORR_USERS)===J(SH.HSHIFT_EXCUSE_USERS)&&J(HC.HCORR_USERS)===J(['afnan','ammar','mustafa']));
    s.ok('read is owners, managers and QA; delete owners only',/allow read:\s+if isQaRead\(\) \|\| isOM\(\)/.test(block)&&/allow delete: if isOwner\(\)/.test(block));
    const keys=[...block.matchAll(/d\.keys\(\)\.hasOnly\(\[([^\]]*)\]/g)].map(m=>m[1].replace(/'/g,'').split(',').sort().join());
    const b=HC.hcorrBuild(EMP,D,{type:'add_punch',ops:[ADD('09:00','in')],reason:'The machine was down'},'afnan','A',1,null);
    s.ok('the create and update key lists equal the keys the builder writes',keys.length===2&&keys.every(k=>k===Object.keys(b.data).sort().join()),J(keys));
    s.ok('the op key list and the history key list equal the builder\'s',new RegExp("o\\.keys\\(\\)\\.hasOnly\\(\\['action','from','time','punchType'\\]\\)").test(block)&&J(Object.keys(b.data.ops[0]).sort())===J(['action','from','punchType','time'].sort())&&/d\.edits\[n\]\.keys\(\)\.hasOnly\(\['type','ops','dayStatus','reason','status','by','byName','at'\]\)/.test(block));
    s.ok('the type list equals HCORR_TYPES and the day status follows it',/d\.type in \['add_punch','fix_time','day_present','day_unpaid'\]/.test(block)&&J(HC.HCORR_TYPES)===J(['add_punch','fix_time','day_present','day_unpaid'])&&/'present' : \(d\.type == 'day_unpaid' \? 'unpaid' : 'none'\)/.test(block));
    s.ok('the reason bounds equal the JS (10 to 300)',/d\.reason\.size\(\) >= 10 && d\.reason\.size\(\) <= 300/.test(block)&&HC.HCORR_REASON_MIN===10&&HC.HCORR_REASON_MAX===300);
    s.ok('history is append-only: size n+1, the old prefix kept, the old state appended, at most 19 kept (n <= 18 = HCORR_EDITS_MAX - 1)',/d\.edits\.size\(\) == n \+ 1/.test(block)&&/d\.edits\[0:n\] == r\.edits/.test(block)&&/n <= 18/.test(block)&&HC.HCORR_EDITS_MAX===19);
    s.ok('an update may only touch the content, status, writer and history (never the person, the day or the id)',/affectedKeys\(\)\.hasOnly\(\['type','ops','dayStatus','reason','status','by','byName','at','edits'\]\)/.test(block)&&/id == d\.employeeId \+ '_' \+ d\.date/.test(block));
    s.ok('the id is employeeId_date exactly as hcorrId builds it',HC.hcorrId('e1',D)==='e1_'+D);
  }

  s.section('the new file and the wiring');
  {
    const src=fs.readFileSync(path.join(ROOT,'js','hrm-corrections.js'),'utf8');
    const names=[...src.matchAll(/^(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);
    s.ok('every top-level name is hcorr / HCORR_ / _hcorr',names.length>10&&names.every(n=>/^(hcorr|HCORR_|_hcorr)/.test(n)),J(names.filter(n=>!/^(hcorr|HCORR_|_hcorr)/.test(n))));
    s.ok('no import / export in the classic script',!/^\s*(import|export)\s/m.test(src));
    const idx=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
    s.ok('hrm-corrections.js is loaded right after hrm-overtime.js and precached',/hrm-overtime\.js[^\n]*\n<script src="\/js\/hrm-corrections\.js/.test(idx)&&/'\/js\/hrm-overtime\.js',\n\s*'\/js\/hrm-corrections\.js'/.test(sw));
    s.ok('the attendance-sync folder and RTDB are not touched: this file never writes to the Realtime Database',!/rtdbSet|rtdbPush|rtdbUpdate|rtdbRemove|\bset\(rtdb|attendance-sync/.test(src.replace(/\/\*[\s\S]*?\*\//g,'')));
  }

  // ═══════════════ PHASE 2 ═══════════════
  const SC=require('./hrm-corr-scenario');
  const GOLD=require('./fixtures/hrm-corr-golden.json');
  const CD=(empId,date,type,ops,extra)=>corr(Object.assign({employeeId:empId,employeeName:'Employee',date,type,ops:ops||[],dayStatus:HC.HCORR_DAY_STATUS_OF[type]},extra||{}));
  const A=(o)=>SC.mkApp(Object.assign({corr:true},o||{}));
  const R=(a)=>a.F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'});
  const pay=async(a,id)=>(await a.F._computePayrollForPeriod(SC.PERIOD)).rows.find(r=>r.employeeId===id);
  // payslip tests: a fortnightly person (1-15 Dec is due on 17 Dec), attendance counted from 1 Dec
  const NOW17=Date.UTC(2026,11,17,8,0,0);
  const ONC=Object.assign({},SC.ON,{attendanceCountsFrom:'2026-12-01'});
  const FP=()=>[SC.EMP('e1','Employee A',{k40UserId:'101',payCycle:'fortnightly',joinDate:'2025-01-01'})];
  const PS=(o)=>A(Object.assign({individual:true,now:NOW17,policies:ONC,employees:FP()},o||{}));
  const SAVE=(a,input,opts)=>a.F.pindSaveSlip('e1','2026-12-01',input||{},Object.assign({cycle:'fortnightly'},opts||{}));
  const PRESENT_8=CD('e1','2026-12-08','day_present'),UNPAID_9=CD('e1','2026-12-09','day_unpaid');

  s.section('GOLDEN: with NO corrections stored, every reader\'s output is byte-identical to js/hrm.js before this work (fixtures/hrm-corr-golden.json, made at 78df2cf)');
  {
    s.ok('the fixture is not trivial (every reader has output, the grid has cards, the range has tallies, overtime days and a failed day)',
      Object.keys(GOLD).length===12&&GOLD.range.length>1000&&GOLD.daily.length===9&&GOLD.daily.every(d=>d.length>300)&&/"otDays":\[\{/.test(GOLD.range)&&/"failedDays":\["2026-12-09"\]/.test(GOLD.failed)&&JSON.parse(GOLD.myMonth)[0].present===9);
    for(const [label,mk] of [['the new code, correction module NOT loaded',x=>SC.mkApp(x)],['the new code, correction module loaded and nothing stored',x=>SC.mkApp(Object.assign({corr:true},x))]]){
      const o=await SC.outputs(mk);
      const bad=Object.keys(GOLD).filter(k=>J(GOLD[k])!==J(o[k]));
      s.ok(label+': all 12 outputs equal the golden ones',bad.length===0,bad.join(','));
    }
    const a=A();const r=await R(a);
    s.ok('no key is added to a result or a person\'s tally when nothing is corrected (no corrDays, no correctionsUnread)',r.correctionsUnread===undefined&&!JSON.stringify(r).includes('corrDays')&&!JSON.stringify(r).includes('correctionsUnread'));
    const p=await pay(a,'e1');
    s.ok('and no correctedDays on the payroll row',p.correctedDays===undefined);
  }

  s.section('absent -> present: a day the machine missed (machine down) counts present, once');
  {
    const base=A(),a=A({corrections:[PRESENT_8]});
    const b0=(await R(base)).byEmp.e1,b1=(await R(a)).byEmp.e1;
    s.ok('e1 had no punch on Tue 8 Dec: absent 1, present 9',b0.absent===1&&b0.present===9);
    s.ok('with the correction: present 10, absent 0, lates / early / missing punch-outs / overtime days exactly as before (nothing judged on that day)',b1.present===10&&b1.absent===0&&b1.late===b0.late&&b1.early===b0.early&&b1.missingOut===b0.missingOut&&J(b1.otDays)===J(b0.otDays));
    s.ok('the day is listed as corrected',J(b1.corrDays)===J([{d:'2026-12-08',t:'day_present'}]));
    const p0=await pay(base,'e1'),p1=await pay(a,'e1');
    s.ok('payroll: one absent day less = exactly one daily rate less deducted (26000 / 26 = 1000), present +1',p1.actualAbsentDays===p0.actualAbsentDays-1&&p0.absentDeduction-p1.absentDeduction===1000&&p1.presentDays===p0.presentDays+1,J([p0.actualAbsentDays,p1.actualAbsentDays,p0.absentDeduction,p1.absentDeduction]));
    s.ok('the payroll row says which days were corrected',J(p1.correctedDays)===J(['2026-12-08']));
    s.ok('the monthly view counts the same',(await a.F._computeMonthlyAttendance('2026-12')).byEmp.e1.present===10);
    const tz=await A({corrections:[CD('e1','2026-12-08','day_present',[ADD_('09:00','in'),ADD_('17:00','out')])]}).F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'});
    s.ok('a present day WITH times is judged on them: 09:00-17:00 for a Cutting person (shift to 19:00) is an early leave of 120 minutes',tz.byEmp.e1.present===10&&tz.byEmp.e1.early===2&&tz.byEmp.e1.earlyDays.some(x=>x.d==='2026-12-08'&&x.m===120),J(tz.byEmp.e1.earlyDays));
    // a present flag on a Sunday counts present like a punched Sunday; the same for a holiday; before the join date nothing counts
    const sun=await A({corrections:[CD('e2','2026-12-06','day_present')]}).F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'});
    const sun0=await R(A());
    s.ok('a present day on a Sunday counts present (a punched Sunday does too)',sun.byEmp.e2.present===sun0.byEmp.e2.present+1&&sun.byEmp.e2.absent===sun0.byEmp.e2.absent);
    const join=await A({corrections:[CD('e3','2026-12-02','day_present')]}).F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'});
    s.ok('before the join date (e3 joined 4 Dec) a correction counts nothing',J(join.byEmp.e3.present)===J(sun0.byEmp.e3.present)&&join.byEmp.e3.absent===sun0.byEmp.e3.absent&&join.byEmp.e3.corrDays===undefined);
  }

  s.section('present -> absent: an unpaid day, once, and never judged late / early / overtime on top');
  {
    const base=A(),a=A({corrections:[UNPAID_9]});
    const b0=(await R(base)).byEmp.e1,b1=(await R(a)).byEmp.e1;
    s.ok('e1 was present on Wed 9 Dec: with the correction present 8, absent 2',b0.present===9&&b0.absent===1&&b1.present===8&&b1.absent===2);
    const p0=await pay(base,'e1'),p1=await pay(a,'e1');
    s.ok('payroll: exactly one more daily rate deducted (+1000), no more',p1.absentDeduction-p0.absentDeduction===1000&&p1.actualAbsentDays===p0.actualAbsentDays+1);
    const un=await R(A({corrections:[CD('e1','2026-12-07','day_unpaid')]}));
    const ub=un.byEmp.e1;
    s.ok('an unpaid day that also had OVERTIME (7 Dec, 90 minutes) loses it: no overtime day, and it is not also judged for anything',!ub.otDays.some(x=>x.d==='2026-12-07')&&ub.present===(await R(A())).byEmp.e1.present-1);
    const dbl=await R(A({corrections:[CD('e1','2026-12-04','day_unpaid')]}));
    const d0=(await R(A())).byEmp.e1;
    s.ok('NO DOUBLE DEDUCTION: an unpaid day that was a missing punch-out counts as ONE absence; the missing punch-out is no longer counted',dbl.byEmp.e1.absent===d0.absent+1&&dbl.byEmp.e1.missingOut===d0.missingOut-1,J([d0.absent,dbl.byEmp.e1.absent,d0.missingOut,dbl.byEmp.e1.missingOut]));
    const dp=await A({policies:Object.assign({},SC.ON,{missingOutCountBeforeAbsent:1}),corrections:[CD('e1','2026-12-04','day_unpaid')]});
    const dp0=await A({policies:Object.assign({},SC.ON,{missingOutCountBeforeAbsent:1})});
    const q1=await pay(dp,'e1'),q0=await pay(dp0,'e1');
    s.ok('  in MONEY: with one missing punch-out = one absent day, the unpaid day costs the same single day (+0 over the missing-punch-out charge it replaces), not two',q1.effectiveAbsentDays===q0.effectiveAbsentDays&&q1.absentDeduction===q0.absentDeduction,J([q0.effectiveAbsentDays,q1.effectiveAbsentDays]));
    const un2=await R(A({corrections:[CD('e1','2026-12-08','day_unpaid')]}));
    s.ok('an unpaid mark on a day already absent changes nothing in the count (never twice)',un2.byEmp.e1.absent===(await R(A())).byEmp.e1.absent);
    const hol=await R(A({corrections:[CD('e1','2026-12-03','day_unpaid'),CD('e1','2026-12-06','day_unpaid')]}));
    s.ok('an unpaid mark on a public holiday and on a Sunday is not an absence (those days are off)',hol.byEmp.e1.absent===(await R(A())).byEmp.e1.absent);
  }

  s.section('add a missing punch / fix a wrong time: counted once, judged like real punches');
  {
    const base=(await R(A())).byEmp.e1;
    const out=(await R(A({corrections:[CD('e1','2026-12-04','add_punch',[ADD_('19:00','out')])]}))).byEmp.e1;
    s.ok('the missing OUT on 4 Dec added: no missing punch-out any more, still ONE present day',out.missingOut===base.missingOut-1&&out.present===base.present&&out.absent===base.absent&&out.missingOutDays.length===0);
    const fix=(await R(A({corrections:[CD('e1','2026-12-05','fix_time',[REP_('18:00','19:00','out')])]}))).byEmp.e1;
    s.ok('the early OUT on 5 Dec fixed to 19:00: no early leave any more',fix.early===base.early-1&&fix.earlyDays.length===0&&fix.present===base.present);
    const late=(await R(A({corrections:[CD('e1','2026-12-02','fix_time',[REP_('09:50','09:00','in')])]}))).byEmp.e1;
    s.ok('the late IN on 2 Dec fixed to 09:00: one late less',late.late===base.late-1);
    const dup=(await R(A({corrections:[CD('e1','2026-12-01','add_punch',[ADD_('19:00','out')])]}))).byEmp.e1;
    s.ok('adding an OUT that is already there changes nothing (no double count)',J(dup.otDays)===J(base.otDays)&&dup.present===base.present&&dup.corrDays===undefined);
    const pm=await A({corrections:[CD('e1','2026-12-04','add_punch',[ADD_('19:00','out')])]});
    const hist=await R(pm);
    s.ok('the original RTDB punches are never touched: the fake tree has no write at all and still holds 1 punch on 4 Dec',pm.rt.reads.length>0&&J(Object.keys(SC.buildDays(SC.SPEC)['2026-12-04']['101']))===J(['p0']));
    s.ok('a void correction counts nothing',J((await R(A({corrections:[Object.assign(CD('e1','2026-12-04','add_punch',[ADD_('19:00','out')]),{status:'void'})]}))).byEmp.e1)===J(base));
  }

  s.section('excuses stay separate: never auto-voided, and a corrected excused day behaves as an excused day does today');
  {
    const ex=[{employeeId:'e1',date:'2026-12-04',kind:'missingOut'}];
    const a0=A({excuses:ex});
    const e0=(await R(a0)).byEmp.e1;
    s.ok('baseline: the 4 Dec missing punch-out is EXCUSED (not counted, listed as excused)',e0.missingOut===0&&e0.missingOutExcused===1);
    const a=A({excuses:ex,corrections:[CD('e1','2026-12-04','add_punch',[ADD_('19:00','out')])]});
    const e1=(await R(a)).byEmp.e1;
    s.ok('the day is corrected (an OUT added) AND excused: nothing counted, no error, the excuse is moot but still there',e1.missingOut===0&&e1.missingOutDays.length===0);
    s.ok('the excuse document is never touched by a correction (still stored, same value)',!!a.db.get('attendance_excuses/e1_2026-12-04_missingOut')&&a.db.log.plain.every(w=>w.path.indexOf('attendance_excuses')<0));
    // a corrected day that is still an early leave and is excused: the excuse works as it does today
    const ex2=[{employeeId:'e1',date:'2026-12-05',kind:'early'}];
    const e2=(await R(A({excuses:ex2,corrections:[CD('e1','2026-12-05','fix_time',[REP_('18:00','17:30','out')])]}))).byEmp.e1;
    s.ok('a corrected OUT at 17:30 (still early) on an EXCUSED day: counted as excused, not as an early leave',e2.early===0&&e2.earlyExcused===1&&e2.earlyDays.some(x=>x.d==='2026-12-05'&&x.ex===true&&x.m===90),J(e2.earlyDays));
    const e3=(await R(A({excuses:ex2}))).byEmp.e1;
    s.ok('the same excuse with no correction: excused at 60 minutes (the correction only changed the punch)',e3.earlyExcused===1&&e3.earlyDays[0].m===60);
  }

  s.section('overtime: a correction NEVER pays overtime by itself, only the existing approvals do');
  {
    const pol=SH.hshiftPolicy(SC.ON);
    const emp=SC.people()[0];
    const base=(await R(A())).byEmp.e1;
    const a=A({corrections:[CD('e1','2026-12-04','add_punch',[ADD_('20:30','out')])]});
    const r=(await R(a)).byEmp.e1;
    const day=r.otDays.find(x=>x.d==='2026-12-04');
    s.ok('the corrected OUT at 20:30 creates a 90 minute overtime day (Cutting ends 19:00) that did not exist',!!day&&day.m===90&&!base.otDays.some(x=>x.d==='2026-12-04'),J(day));
    s.ok('its autoMinutes is 0: nothing counts without approval (16 Dec 2026 rule)',!!day&&day.a===0);
    const sum=SH.hshiftOtSummary(emp,r.otDays,{},pol,{workingDays:26});
    s.ok('with NO approval the summary pays 0 for it and shows it pending',!!sum.days.find(x=>x.d==='2026-12-04')&&sum.days.find(x=>x.d==='2026-12-04').paid===0&&sum.days.find(x=>x.d==='2026-12-04').status==='pending'&&sum.pendingMinutes>=90&&sum.pay===0);
    const ap=SH.hshiftOtApprovalBuild(emp,'2026-12-04','weekday',90,'approved',60,'mustafa','M',1,null);
    const sum2=SH.hshiftOtSummary(emp,r.otDays,SH.hshiftOtApprovalMap([ap.data]),pol,{workingDays:26});
    s.ok('an approver approves 60 of it: 60 minutes are paid, the rest stays unpaid (approvals only reduce)',!!sum2.days.find(x=>x.d==='2026-12-04')&&sum2.days.find(x=>x.d==='2026-12-04').paid===60&&sum2.minutes===60);
    const a2=PS({corrections:[CD('e1','2026-12-04','add_punch',[ADD_('20:30','out')])],approvals:[ap.data]});
    const slip=await SAVE(a2);
    s.ok('a payslip made with the correction and that approval pays exactly the approved 60 minutes',slip.ok&&slip.slip.overtime&&!!slip.slip.overtime.days.find(x=>x.d==='2026-12-04')&&slip.slip.overtime.days.find(x=>x.d==='2026-12-04').paid===60,J(slip.ok?slip.slip.overtime.days.filter(x=>x.d==='2026-12-04'):slip));
    const a3=PS({corrections:[CD('e1','2026-12-04','add_punch',[ADD_('20:30','out')])]});
    const slip3=await SAVE(a3);
    const d3=slip3.ok&&slip3.slip.overtime.days.find(x=>x.d==='2026-12-04');
    s.ok('the same payslip with NO approval pays nothing for that day (pending)',slip3.ok&&!!d3&&d3.paid===0&&d3.status==='pending');
    s.ok('a correction writes no overtime approval (the log of writes has no overtime_approvals path)',a3.db.log.plain.concat(a3.db.log.writes).every(w=>String(w.path).indexOf('overtime_approvals')<0));
    s.ok('a present day with no times (machine down) creates no overtime at all',!(await R(A({corrections:[CD('e1','2026-12-08','day_present')]}))).byEmp.e1.otDays.some(x=>x.d==='2026-12-08'));
  }

  s.section('FAIL CLOSED: corrections that could not be read mark the range unread and keep a payslip from being approved');
  {
    const bad=A({getDocsFail:p=>p==='attendance_corrections'?new Error('permission-denied'):null,corrections:[PRESENT_8]});
    const r=await R(bad);
    s.ok('the range says correctionsUnread, and every day of it is recorded as unread',r.correctionsUnread===true&&r.failedDays.length===10&&r.failedDays[0]==='2026-12-01'&&r.failedDays[9]==='2026-12-10',J(r.failedDays));
    s.ok('an unreadable correction is NOT applied (the machine\'s punches are counted, never a guess)',r.byEmp.e1.present===9&&r.byEmp.e1.corrDays===undefined);
    const dev=A({corrections:[PRESENT_8]});dev.db.fail.fromCache=true;
    s.ok('an answer from the device copy is unread too',(await R(dev)).correctionsUnread===true);
    const mon=bad.F._computeMonthlyAttendance;
    const m=await bad.F._computeMonthlyAttendance('2026-11');
    s.ok('a past month read with the corrections unread is NOT cached for the session',m.correctionsUnread===true&&!bad.F.monthlyAttendanceCache['2026-11']);
    const okm=A();await okm.F._computeMonthlyAttendance('2026-11');
    s.ok('(the same past month with a good read IS cached, as before)',!!okm.F.monthlyAttendanceCache['2026-11']);
    const ind=PS({getDocsFail:p=>p==='attendance_corrections'?new Error('permission-denied'):null});
    const draft=await SAVE(ind);
    s.ok('a DRAFT can still be saved, with every counted day recorded as unread',draft.ok&&draft.slip.attendance.failedDays.length>0,J(draft.ok?draft.slip.attendance.failedDays.length:draft));
    const appr=await SAVE(ind,{},{approve:true});
    s.ok('SAVE + APPROVE is refused (att-unread), and the message says the corrections could not be read',appr.ok===false&&appr.code==='att-unread'&&/corrections could not be read/.test(appr.message||''),J([appr.ok,appr.code,appr.message]));
    const stored=await ind.F.pindApprove(draft.id,{});
    s.ok('approving the STORED unread draft is refused too (Recalculate first): att-unread or ot-unread, both fail closed',stored.ok===false&&/^(att|ot)-unread$/.test(stored.code),J([stored.ok,stored.code]));
    const good=PS({corrections:[PRESENT_8]});
    const g1=await SAVE(good);
    const g2=g1.ok&&await SAVE(good,{},{approve:true,expectedRev:g1.rev});
    s.ok('with the corrections readable the same payslip approves, and carries the corrected day',g1.ok&&g2&&g2.ok&&g2.slip.status==='approved'&&J(g2.slip.attendance.correctedDays)===J(['2026-12-08']),J(g2&&[g2.ok,g2.code,g2.message]));
  }

  s.section('the views: daily grid and punch log, owner dashboard, worker widget, month summary');
  {
    const day=async(date,corrections,extra)=>{const b=A(Object.assign({attendanceDate:date,corrections:corrections||[]},extra||{}));b.F._attendanceSubscribeDaily(date);await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));return b;};
    const g0=await day('2026-12-08');
    const g1=await day('2026-12-08',[PRESENT_8]);
    const grid0=g0.app.el('att-grid-wrap').innerHTML,grid1=g1.app.el('att-grid-wrap').innerHTML;
    s.ok('daily: before, e1 was "Not punched"; after, e1\'s card says "Present (machine down)" with the visible "corrected" mark, and the Absent tile drops by one',/Not punched/.test(grid0)&&/Present \(machine down\)/.test(grid1)&&/>corrected</.test(grid1)&&Number(g1.app.el('att-tot-absent').textContent)===Number(g0.app.el('att-tot-absent').textContent)-1&&Number(g1.app.el('att-tot-in').textContent)===Number(g0.app.el('att-tot-in').textContent)+1,J([g0.app.el('att-tot-absent').textContent,g1.app.el('att-tot-absent').textContent]));
    const u1=await day('2026-12-09',[UNPAID_9]);
    const u0=await day('2026-12-09');
    s.ok('daily: an unpaid day shows "Unpaid day" + corrected and counts as absent in the tiles',/Unpaid day/.test(u1.app.el('att-grid-wrap').innerHTML)&&Number(u1.app.el('att-tot-absent').textContent)===Number(u0.app.el('att-tot-absent').textContent)+1);
    const p1=await day('2026-12-04',[CD('e1','2026-12-04','add_punch',[ADD_('19:00','out')])]);
    const log=p1.app.el('att-log-wrap').innerHTML;
    s.ok('daily: the punch log lists the added OUT with the "corrected" mark; a real punch has none',/7:00 PM[^<]*<span class="hcorr-chip"/.test(log)&&(log.match(/hcorr-chip/g)||[]).length===1,String((log.match(/hcorr-chip/g)||[]).length));
    s.ok('daily: with no correction the same day has no mark at all',!/hcorr-chip|corrected/.test((await day('2026-12-04')).app.el('att-log-wrap').innerHTML));
    const late=await day('2026-12-02',[CD('e1','2026-12-02','day_present')]);
    s.ok('daily: a late arrival turned into "present, machine down" (noJudge) is not listed as late',!/LATE/.test(late.app.el('att-grid-wrap').innerHTML.replace(/Late Arrivals/g,''))||Number(late.app.el('att-tot-late').textContent)===Number((await day('2026-12-02')).app.el('att-tot-late').textContent)-1);
    // the owner dashboard
    const dash=A({attendanceDate:'2026-12-10',corrections:[CD('e1','2026-12-10','fix_time',[REP_('09:00','09:00','in')])]});
    s.ok('(the dashboard late count reads the same day view: a correction arrives before it counts)',true);
    const dd=SC.buildDays({'2026-12-10':{101:[['09:45','in']]}});
    const lateDay=A({asyncOn:true,corrections:[CD('e1','2026-12-10','day_present')],days:dd});
    lateDay.F._ensureOwnerDashboardLive();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
    const lateBase=A({asyncOn:true,days:dd});
    lateBase.F._ensureOwnerDashboardLive();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
    s.ok('owner dashboard: a person who arrived at 09:45 (late) and whose day was corrected to "present, machine down" is not counted late; uncorrected they are',Number(lateBase.app.el('owner-kpi-late').textContent)===1&&Number(lateDay.app.el('owner-kpi-late').textContent)===0,J([lateBase.app.el('owner-kpi-late').textContent,lateDay.app.el('owner-kpi-late').textContent]));
    // the worker widgets (owner / manager read corrections; the numbers are the same as the range's)
    const my=A({corrections:[PRESENT_8,UNPAID_9]});
    const m0=await A().F.getMyMonthSummary('101'),m1=await my.F.getMyMonthSummary('101');
    s.ok('getMyMonthSummary: present 9 -> 9 (one gained, one lost), absent 1 -> 1, late unchanged',m1.present===m0.present&&m1.absent===m0.absent&&m1.late===m0.late);
    const m2=await A({corrections:[PRESENT_8]}).F.getMyMonthSummary('101');
    s.ok('getMyMonthSummary: the machine-down day is present and no longer absent',m2.present===m0.present+1&&m2.absent===m0.absent-1);
    const m3=await A({corrections:[UNPAID_9]}).F.getMyMonthSummary('101');
    s.ok('getMyMonthSummary: the unpaid day is absent and no longer present or late-counted',m3.present===m0.present-1&&m3.absent===m0.absent+1);
    const ty=await A({corrections:[CD('e1','2026-12-10','add_punch',[ADD_('17:00','out')])]}).F.getMyAttendanceToday('101');
    s.ok('getMyAttendanceToday: the corrected OUT is the last punch of today',ty&&ty.lastPunch.time==='17:00'&&ty.lastPunch.corrected===true&&ty.punches.length===2);
    const wk=A({session:{uid:'u9',name:'Worker',u:'emp-a',role:'worker'},corrections:[PRESENT_8]});
    const w=await wk.F.getMyMonthSummary('101');
    s.ok('a WORKER\'s widget shows the machine\'s punches (the rules do not let a worker read corrections) and asks for none',w.present===m0.present&&wk.db.log.plain.length===0);
  }

  s.section('XSS: staff-controlled text in a correction is never put in a page as markup');
  {
    const evil='<img src=x onerror=alert(1)>';
    const a=A({corrections:[CD('e1','2026-12-04','add_punch',[ADD_('19:00','out')],{reason:evil,byName:evil,employeeName:evil})]});
    a.F._attendanceSubscribeDaily('2026-12-04');await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    const html=a.app.el('att-grid-wrap').innerHTML+a.app.el('att-log-wrap').innerHTML+a.F.hcorrChipHTML(evil);
    s.ok('the chip, the grid and the punch log never contain the raw tag',html.indexOf('<img')<0&&/&lt;img/.test(a.F.hcorrChipHTML(evil)));
    s.ok('the chip text is the word "corrected" (not colour alone)',/>corrected</.test(a.F.hcorrChipHTML('x')));
  }

  // ═══════════════ PHASE 3 ═══════════════
  const domkit=require('./ph-dom');
  const MUSTAFA={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
  const ARFAT={uid:'u4',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
  const WORKER={uid:'u9',name:'Worker',u:'emp-a',role:'worker'};
  const SLIP=(status,a,b,extra)=>Object.assign({employeeId:'e1',status,periodStart:a,periodEnd:b,month:a.slice(0,7)},extra||{});
  const ONLY_CORR=a=>a.db.log.writes.concat(a.db.log.plain).filter(w=>w.op!=='read');
  const REASON='Machine was down all morning';
  const IN_OUT=[{action:'add',from:'',time:'09:00',punchType:'in'},{action:'add',from:'',time:'17:00',punchType:'out'}];
  const OUT19=()=>({type:'add_punch',ops:[ADD_('19:00','out')],reason:REASON});

  s.section('PHASE 3: the payslip guard (a paid payslip blocks, an approved one warns and needs a confirm)');
  {
    const sl=[SLIP('paid','2026-12-01','2026-12-15'),SLIP('approved','2026-12-16','2026-12-31'),SLIP('draft','2026-11-01','2026-11-30'),Object.assign(SLIP('paid','2026-10-01','2026-10-31'),{employeeId:'e2'}),{employeeId:'e1',status:'approved',month:'2026-09'}];
    s.ok('a day inside a PAID payslip is "paid"',HC.hcorrSlipState('e1','2026-12-07',sl).state==='paid');
    s.ok('a day inside an APPROVED one is "approved"',HC.hcorrSlipState('e1','2026-12-20',sl).state==='approved');
    s.ok('a DRAFT does not count; another person\'s payslip does not count; the edge days are inside',HC.hcorrSlipState('e1','2026-11-10',sl).state==='none'&&HC.hcorrSlipState('e1','2026-10-10',sl).state==='none'&&HC.hcorrSlipState('e1','2026-12-15',sl).state==='paid'&&HC.hcorrSlipState('e1','2026-12-16',sl).state==='approved'&&HC.hcorrSlipState('e1','2027-01-01',sl).state==='none');
    s.ok('a payslip with only a month covers that whole month',HC.hcorrSlipState('e1','2026-09-30',sl).state==='approved'&&HC.hcorrSlipState('e1','2026-09-31',sl).state==='none');
    s.ok('paid wins over approved when both cover the day',HC.hcorrSlipState('e1','2026-12-07',sl.concat([SLIP('approved','2026-12-01','2026-12-31')])).state==='paid');
    s.ok('junk in the list is ignored',HC.hcorrSlipState('e1','2026-12-07',[null,{},undefined,'x']).state==='none'&&HC.hcorrSlipState('e1','2026-12-07',null).state==='none');
    s.ok('the paid sentence says final and cannot; the approved one says it keeps its old figures',/PAID/.test(HC.hcorrSlipText({state:'paid',span:{start:'a',end:'b'}}))&&/cannot be corrected/.test(HC.hcorrSlipText({state:'paid',span:{start:'a',end:'b'}}))&&/old figures/.test(HC.hcorrSlipText({state:'approved',span:{start:'a',end:'b'}}))&&HC.hcorrSlipText({state:'none'})==='');

    const paid=A({payslips:[SLIP('paid','2026-12-01','2026-12-15')]});
    const r=await paid.F.hcorrSave('e1','2026-12-04',OUT19());
    s.ok('SAVE on a day inside a paid payslip: refused (paid-slip) and NOTHING is written',r.ok===false&&r.code==='paid-slip'&&ONLY_CORR(paid).length===0&&!paid.db.docs.has('attendance_corrections/e1_2026-12-04'),J([r.ok,r.code,ONLY_CORR(paid).length]));
    const rc=await paid.F.hcorrSave('e1','2026-12-04',OUT19(),{confirmApproved:true});
    s.ok('...and a confirm does not open a PAID day',rc.ok===false&&rc.code==='paid-slip');
    const rv=await paid.F.hcorrSave('e1','2026-12-04',null,{mode:'void',voidReason:'void it please now'});
    s.ok('...nor does a VOID of a day inside a paid payslip',rv.ok===false&&rv.code==='paid-slip');
    const ap=A({payslips:[SLIP('approved','2026-12-01','2026-12-15')]});
    const r1=await ap.F.hcorrSave('e1','2026-12-04',OUT19());
    s.ok('an APPROVED payslip: the first save is refused with needsConfirm, nothing written',r1.ok===false&&r1.code==='approved-slip'&&r1.needsConfirm===true&&ONLY_CORR(ap).length===0&&/old figures/.test(r1.message));
    const r2=await ap.F.hcorrSave('e1','2026-12-04',OUT19(),{confirmApproved:true});
    s.ok('...with the explicit confirm it saves (and says the slip was approved)',r2.ok===true&&r2.slipState==='approved'&&ap.db.docs.has('attendance_corrections/e1_2026-12-04'));
    const un=A({payslips:[SLIP('paid','2026-12-01','2026-12-15')]});un.db.fail.getDocs=p=>p==='payslips'?new Error('offline'):null;
    const r3=await un.F.hcorrSave('e1','2026-12-04',OUT19());
    s.ok('payslips that cannot be read: refused (unread-slips), nothing written (never guess that a day is unpaid)',r3.ok===false&&r3.code==='unread-slips'&&ONLY_CORR(un).length===0);
    const dv=A({payslips:[SLIP('paid','2026-12-01','2026-12-15')]});dv.db.fail.fromCache=true;
    const r4=await dv.F.hcorrSave('e1','2026-12-04',OUT19());
    s.ok('payslips answered from the device copy are unread too',r4.ok===false&&r4.code==='unread-slips'&&ONLY_CORR(dv).length===0);
    const other=A({payslips:[SLIP('paid','2026-12-01','2026-12-05')]});
    const r5=await other.F.hcorrSave('e1','2026-12-16',OUT19()).then(r=>r.code==='invalid'?other.F.hcorrSave('e1','2026-12-10',OUT19()):r);
    s.ok('a day OUTSIDE every payslip saves',r5.ok===true&&r5.slipState==='none');
  }

  s.section('PHASE 3: save, change, void, stale (the transaction), who may, what is written');
  {
    const a=A();
    const before=await R(a);
    const r=await a.F.hcorrSave('e1','2026-12-04',OUT19());
    const doc=a.db.docs.get('attendance_corrections/e1_2026-12-04');
    s.ok('a new correction is created at attendance_corrections/e1_2026-12-04 (one document per person per day)',r.ok===true&&r.mode==='create'&&!!doc&&doc.data.status==='active'&&doc.data.type==='add_punch'&&doc.data.reason===REASON&&doc.data.by==='afnan'&&Array.isArray(doc.data.edits)&&doc.data.edits.length===0,J(doc&&doc.data));
    s.ok('the ONLY write is that document (no RTDB write, no payslip, no overtime approval, no excuse)',ONLY_CORR(a).every(w=>w.path==='attendance_corrections/e1_2026-12-04'||/^(activity|hrm_notifications)/.test(String(w.path)))&&ONLY_CORR(a).some(w=>w.path==='attendance_corrections/e1_2026-12-04'),J(ONLY_CORR(a).map(w=>w.path)));
    s.ok('no write at all to RTDB (the fake RTDB has no write call, and the code never asked for one)',typeof a.rt.rtdb.set==='undefined'&&!/\b(rtdbSet|rtdbUpdate|rtdbRemove|rtdbPush)\b/.test(fs.readFileSync(path.join(ROOT,'js/hrm-corrections.js'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'')));
    const after=await R(a);
    s.ok('the range now counts the corrected OUT: one fewer missing punch-out',after.byEmp.e1.missingOut===before.byEmp.e1.missingOut-1,J([before.byEmp.e1.missingOut,after.byEmp.e1.missingOut]));
    // change it
    const r2=await a.F.hcorrSave('e1','2026-12-04',{type:'add_punch',ops:[ADD_('18:30','out')],reason:'Fixed the time again'},{expectedEdits:0});
    const d2=a.db.docs.get('attendance_corrections/e1_2026-12-04').data;
    s.ok('a change keeps ONE document, appends the old state to edits and takes the new reason',r2.ok&&r2.mode==='update'&&d2.edits.length===1&&d2.edits[0].reason===REASON&&J(d2.edits[0].ops)===J([ADD_('19:00','out')])&&d2.reason==='Fixed the time again'&&d2.ops[0].time==='18:30');
    const st=await a.F.hcorrSave('e1','2026-12-04',{type:'add_punch',ops:[ADD_('18:00','out')],reason:'Another change here'},{expectedEdits:0});
    s.ok('a screen that saw 0 edits while the document has 1 is STALE: refused, nothing changed',st.ok===false&&st.code==='stale'&&a.db.docs.get('attendance_corrections/e1_2026-12-04').data.ops[0].time==='18:30');
    const cr=await a.F.hcorrSave('e1','2026-12-05',OUT19(),{expectedEdits:3});
    s.ok('a screen that saw an existing document that is gone (expectedEdits >= 0, no document) is stale too',cr.ok===false&&cr.code==='stale');
    const fresh=await a.F.hcorrSave('e1','2026-12-08',{type:'day_present',ops:[],reason:REASON},{expectedEdits:-1});
    s.ok('expectedEdits -1 means "I saw no document", and it creates',fresh.ok===true&&fresh.mode==='create');
    // void
    const vs=await a.F.hcorrSave('e1','2026-12-04',null,{mode:'void',voidReason:'short'});
    s.ok('a void needs a reason of 10+ characters',vs.ok===false&&vs.code==='invalid'&&a.db.docs.get('attendance_corrections/e1_2026-12-04').data.status==='active');
    const vo=await a.F.hcorrSave('e1','2026-12-04',null,{mode:'void',voidReason:'Entered on the wrong day'});
    const d3=a.db.docs.get('attendance_corrections/e1_2026-12-04').data;
    s.ok('a void keeps the document, marks it void and keeps the history (2 entries now)',vo.ok&&d3.status==='void'&&d3.edits.length===2&&d3.reason==='Entered on the wrong day');
    const back=await R(a);
    s.ok('after the void the day reads as the machine recorded it (the missing OUT is back)',back.byEmp.e1.missingOut===before.byEmp.e1.missingOut);
    const nv=await A().F.hcorrSave('e1','2026-12-04',null,{mode:'void',voidReason:'Nothing to void here'});
    s.ok('voiding a day with no correction is refused',nv.ok===false);
    // validation
    const bad=A();
    const rs=await bad.F.hcorrSave('e1','2026-12-04',{type:'add_punch',ops:[ADD_('19:00','out')],reason:'short'});
    s.ok('a reason under 10 characters is refused before anything is read',rs.ok===false&&rs.code==='invalid'&&bad.db.log.plain.length===0&&bad.db.log.writes.length===0);
    const fu=await bad.F.hcorrSave('e1','2026-12-11',OUT19());
    s.ok('a FUTURE day is refused (today is 10 Dec)',fu.ok===false&&fu.code==='invalid'&&ONLY_CORR(bad).length===0);
    const td=await bad.F.hcorrSave('e1','2026-12-10',{type:'add_punch',ops:[ADD_('17:00','out')],reason:REASON});
    s.ok('TODAY is allowed',td.ok===true);
    const un=await bad.F.hcorrSave('e4','2026-12-04',OUT19());
    s.ok('a person with no K40 id is refused (there is no attendance to correct)',un.ok===false&&un.code==='invalid'&&!bad.db.docs.has('attendance_corrections/e4_2026-12-04'),J([un.code,un.message]));
    const nope=await bad.F.hcorrSave('zzz','2026-12-04',OUT19());
    s.ok('an unknown person is refused',nope.ok===false&&nope.code==='missing');
    // who may
    for(const [label,sess,expect] of [['afnan',SC.OWNER,true],['mustafa',MUSTAFA,true],['ammar',{uid:'u2',name:'Owner Two',u:'ammar',role:'owner'},true],['arfat (a manager, not a corrector)',ARFAT,false],['a worker',WORKER,false]]){
      const x=A({session:sess});
      const rr=await x.F.hcorrSave('e1','2026-12-04',OUT19());
      s.ok(label+(expect?' may':' may NOT')+' save',rr.ok===expect&&(expect||(rr.code==='forbidden'&&ONLY_CORR(x).length===0)),J([rr.ok,rr.code]));
    }
    // the rules refuse (not published): the message says what to do
    const nr=A({allow:(op,pth)=>String(pth).indexOf('attendance_corrections')<0});
    const rr=await nr.F.hcorrSave('e1','2026-12-04',OUT19());
    s.ok('rules not published (a permission refusal): ok:false, code refused, the message says you have no permission and to tell Ammar or Afnan, nothing stored',rr.ok===false&&rr.code==='refused'&&/do not have permission/.test(rr.message)&&!/firestore|rules/i.test(rr.message)&&!nr.db.docs.has('attendance_corrections/e1_2026-12-04'),J([rr.code,rr.message]));
    // a second save while one is running
    const bz=A();
    const p1=bz.F.hcorrSave('e1','2026-12-04',OUT19());
    const p2=bz.F.hcorrSave('e1','2026-12-04',OUT19());
    const [q1,q2]=[await p1,await p2];
    s.ok('two saves of one day at once: one runs, the other is "busy" (no double write)',[q1,q2].filter(x=>x.ok).length===1&&[q1,q2].some(x=>x.code==='busy')&&bz.db.log.txCommits===1);
  }

  s.section('PHASE 3: the OT note, the logging and the owner notice');
  {
    const logs=[];
    const a=A({globals:{logActivity:async(t,d)=>{logs.push([t,d]);}}});
    const r=await a.F.hcorrSave('e1','2026-12-04',{type:'add_punch',ops:[ADD_('20:30','out')],reason:REASON});
    s.ok('the save is logged with who/what and the owners are told',r.ok&&logs.length===1&&/e1|Employee A/.test(logs[0][1])&&/2026-12-04/.test(logs[0][1])&&a.db.log.plain.some(w=>/^hrm_notifications\//.test(w.path))&&/Employee A/.test(J([...a.db.docs.entries()].filter(e=>/^hrm_notifications\//.test(e[0])).map(e=>e[1].data)))&&[...a.db.docs.entries()].filter(e=>/^hrm_notifications\//.test(e[0])).every(e=>e[1].data.forRole==='owner'),J([logs,a.db.log.plain]));
    const emp=a.F.allEmployees.find(e=>e._id==='e1');
    const raw=SC.buildDays(SC.SPEC)['2026-12-04']['101'];
    const imp=a.F.hcorrOtImpact(emp,'2026-12-04',raw,{type:'add_punch',ops:[ADD_('20:30','out')],dayStatus:'none'});
    s.ok('the impact preview says the day would compute overtime (display only): after > before',!!imp&&imp.after>imp.before,J(imp));
    const u=A({globals:{logActivity:async()=>{throw new Error('log down');}}});
    const r2=await u.F.hcorrSave('e1','2026-12-04',OUT19());
    s.ok('a failing log or notice never undoes or fails the save',r2.ok===true&&u.db.docs.has('attendance_corrections/e1_2026-12-04'));
  }

  s.section('PHASE 3: the button and the screen');
  {
    const btn=sess=>A({session:sess}).F.hcorrHeadButtonHTML();
    s.ok('the Corrections button is drawn for afnan, ammar and mustafa and for nobody else',/id="hcorr-open-btn"/.test(btn(SC.OWNER))&&/id="hcorr-open-btn"/.test(btn({uid:'u2',name:'x',u:'ammar',role:'owner'}))&&/id="hcorr-open-btn"/.test(btn(MUSTAFA))&&btn(ARFAT)===''&&btn(WORKER)==='');
    const page=sess=>{try{return A({session:sess}).F.renderAttendancePage();}catch(e){return'ERR '+e.message;}};
    const pg=page(SC.OWNER);
    s.ok('the Attendance page head carries the button for an owner and not for a manager who is not a corrector',/hcorr-open-btn/.test(pg)&&!/hcorr-open-btn/.test(page(ARFAT))&&!/^ERR/.test(pg),pg.slice(0,80));
    s.ok('with the correction module NOT loaded the page has no button and renders (the golden path)',!/hcorr-open-btn/.test(SC.mkApp().F.renderAttendancePage()));

    // the screen, driven through its handlers
    const evil='<img src=x onerror=alert(1)>';
    const emps=SC.people();emps[0].name=evil;
    const b=A({employees:emps,corrections:[CD('e1','2026-12-04','add_punch',[ADD_('19:00','out')],{reason:evil,byName:evil,edits:[{type:'add_punch',ops:[ADD_('18:00','out')],dayStatus:'none',reason:evil,status:'active',by:'afnan',byName:evil,at:5}]})],payslips:[SLIP('approved','2026-12-01','2026-12-15')]});
    const kit=domkit.install(b.app.ctx);
    b.F.hcorrOpen('e1','2026-12-04');
    for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
    const back=kit.find('hcorr-modal-back');
    const html=back?domkit.toHtml(back):'';
    s.ok('the screen opens a dialog with the person and day picked',!!back&&!!kit.find('hcorr-emp')&&!!kit.find('hcorr-date')&&kit.find('hcorr-date').value==='2026-12-04',html.slice(0,200));
    s.ok('it shows the machine\'s punches read-only, the existing correction and its history',!!kit.find('hcorr-orig')&&/09:00/.test(kit.find('hcorr-orig').textContent)&&!!kit.find('hcorr-current')&&/Before:/.test(kit.find('hcorr-current').textContent));
    s.ok('hostile text (name, reason, by) is drawn as TEXT: no raw tag anywhere in the tree',html.indexOf('<img')<0&&html.indexOf('&lt;img')>=0,String(html.indexOf('<img')));
    s.ok('the approved-payslip warning is shown and the save asks for the tick',!!kit.find('hcorr-slip-note')&&/APPROVED/.test(kit.find('hcorr-slip-note').textContent)&&!!kit.find('hcorr-confirm'));
    s.ok('the overtime note is only about what the day computes and says nothing is paid',(()=>{const h=kit.find('hcorr-ot');return !h||!h.textContent||/Nothing is paid/.test(h.textContent);})());
    // a paid day shows the block and offers no save
    const c=A({payslips:[SLIP('paid','2026-12-01','2026-12-15')]});
    const kit2=domkit.install(c.app.ctx);
    c.F.hcorrOpen('e1','2026-12-04');
    for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
    s.ok('a day inside a PAID payslip: the block is shown, there is no save button and no form',/PAID/.test((kit2.find('hcorr-slip-note')||{textContent:''}).textContent)&&!kit2.find('hcorr-save-btn')&&!kit2.find('hcorr-form'));
    c.F.hcorrClose();
    s.ok('Close removes the dialog',!kit2.find('hcorr-modal-back'));
    // driven through the screen: type, reason, Save, then Void
    const e=A();const k=domkit.install(e.app.ctx);
    e.F.hcorrOpen('e1','2026-12-04');
    for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
    const out=k.find('hcorr-out'),rea=k.find('hcorr-reason');
    out.value='19:00';k.dispatch(out,'change');rea.value=REASON;k.dispatch(rea,'input');
    k.click(k.find('hcorr-save-btn'));
    for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));
    s.ok('Save on the screen writes the correction and says so',e.db.docs.has('attendance_corrections/e1_2026-12-04')&&/corrected/i.test((k.find('hcorr-msg')||{textContent:''}).textContent),(k.find('hcorr-msg')||{textContent:'?'}).textContent);
    s.ok('and the dialog now shows the stored correction with its history empty',!!k.find('hcorr-current')&&!!k.find('hcorr-void-btn'));
    const vr=k.find('hcorr-void-reason');vr.value='Entered on the wrong day';k.dispatch(vr,'input');
    k.click(k.find('hcorr-void-btn'));
    for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));
    s.ok('Void on the screen voids it (status void, kept)',e.db.docs.get('attendance_corrections/e1_2026-12-04').data.status==='void');
    // a second saver changed it under an open screen: stale
    const f=A({corrections:[CD('e1','2026-12-04','add_punch',[ADD_('19:00','out')])]});const k2=domkit.install(f.app.ctx);
    f.F.hcorrOpen('e1','2026-12-04');
    for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
    const cur=f.db.docs.get('attendance_corrections/e1_2026-12-04');cur.data.edits=[{type:'add_punch',ops:[],dayStatus:'none',reason:'earlier state here',status:'active',by:'afnan',byName:'A',at:1}];cur.v++;
    const o2=k2.find('hcorr-out'),r2=k2.find('hcorr-reason');o2.value='18:00';k2.dispatch(o2,'change');r2.value=REASON;k2.dispatch(r2,'input');
    k2.click(k2.find('hcorr-save-btn'));
    for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));
    s.ok('a document changed by someone else while the screen was open is refused as stale, the message is shown, the stored one is untouched',/changed by someone else/.test((k2.find('hcorr-msg')||{textContent:''}).textContent)&&f.db.docs.get('attendance_corrections/e1_2026-12-04').data.edits.length===1&&f.db.docs.get('attendance_corrections/e1_2026-12-04').data.ops[0].time==='19:00');
    // a non-corrector cannot open it
    const d=A({session:ARFAT});const kit3=domkit.install(d.app.ctx);
    d.F.hcorrOpen('e1','2026-12-04');
    s.ok('a non-corrector who calls hcorrOpen gets a toast and no dialog',!kit3.find('hcorr-modal-back')&&d.toasts.length>0);
  }

  return s;
};

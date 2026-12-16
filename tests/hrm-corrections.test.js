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
  // ═══════════════ PHASE 3 ═══════════════
  return s;
};

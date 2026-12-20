/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-leave-mirror.js — hrm_policy_public/leave (Dec 2026), in the REAL Firestore emulator.

   The worker-readable copy of the leave rules (v2: ten keys). READ: any signed-in HRM user (a worker too), QA read-only. WRITE: afnan and ammar only, doc id `leave` only, exactly the ten keys
   plus updatedAt with their types; nobody deletes. hrm_policies itself must STILL be closed to a worker. Documents are built by js/hrm-leave.js hleaveMirror, the same builder
   js/hrm.js and the portal use. Not a *.test.js on purpose (needs firebase-tools, the emulator and Java). Run by hand whenever these rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-leavemirror "node tests/rules-emulator-leave-mirror.js"

   Environment: RULES_FILE=<path> tests another ruleset (the delivery file in /mnt/project-files/hrm/leave-v2-rules/, or its ROLLBACK file: then the new-key tests must FAIL).
   All names are invented.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,updateDoc,deleteDoc}=dep('firebase/firestore');
const HL=require('../js/hrm-leave.js');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op'});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),WORKER=P('emp-a');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'};
let pass=0,fail=0;
async function t(name,fn){try{await fn();pass++;console.log('  ok   '+name);}catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-leavemirror',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const ref=(w,p)=>doc(as(w),...p.split('/'));
  const GOOD=()=>HL.hleaveMirror({leaveActive:true,leaveFrom:'2026-12-18',leaveYearStart:'01-01',leaveDaysAnnual:7,leaveDaysCasual:7,leaveDaysSick:7},Date.now());
  const P_='hrm_policy_public/leave';

  console.log('hrm_policy_public/leave: who reads');
  await env.clearFirestore();
  await seed(P_,GOOD());
  await seed('hrm_policies/main',{leaveActive:true,leaveDaysAnnual:7});
  await t('a worker reads the copy',()=>assertSucceeds(getDoc(ref(WORKER,P_))));
  await t('a manager reads the copy',()=>assertSucceeds(getDoc(ref(MUSTAFA,P_))));
  await t('an owner reads the copy',()=>assertSucceeds(getDoc(ref(AFNAN,P_))));
  await t('the QA account reads the copy (qa-read-guard)',()=>assertSucceeds(getDoc(ref(QA,P_))));
  await t('a signed-out visitor does not',()=>assertFails(getDoc(ref('anon',P_))));
  await t('hrm_policies is STILL closed to a worker',()=>assertFails(getDoc(ref(WORKER,'hrm_policies/main'))));
  await t('hrm_policies is still readable by a manager',()=>assertSucceeds(getDoc(ref(MUSTAFA,'hrm_policies/main'))));

  console.log('hrm_policy_public/leave: who writes');
  await env.clearFirestore();
  await t('afnan creates the copy',()=>assertSucceeds(setDoc(ref(AFNAN,P_),GOOD())));
  await t('ammar replaces it',()=>assertSucceeds(setDoc(ref(AMMAR,P_),Object.assign(GOOD(),{leaveDaysAnnual:10}))));
  await t('a manager (mustafa) cannot write it',()=>assertFails(setDoc(ref(MUSTAFA,P_),GOOD())));
  await t('a worker cannot write it',()=>assertFails(setDoc(ref(WORKER,P_),GOOD())));
  await t('the QA account cannot write it',()=>assertFails(setDoc(ref(QA,P_),GOOD())));
  await t('nobody deletes it, not even an owner',()=>assertFails(deleteDoc(ref(AFNAN,P_))));
  await t('another doc id is refused',()=>assertFails(setDoc(ref(AFNAN,'hrm_policy_public/other'),GOOD())));

  console.log('hrm_policy_public/leave: the shape');
  const bad=(name,mut)=>t(name,()=>{const d=GOOD();mut(d);return assertFails(setDoc(ref(AFNAN,P_),d));});
  await bad('an extra key is refused',d=>{d.holidays=[];});
  await bad('a missing key is refused',d=>{delete d.leaveYearStart;});
  await bad('leaveActive must be a boolean',d=>{d.leaveActive='true';});
  await bad('leaveFrom must be a string',d=>{d.leaveFrom=20261218;});
  await bad('leaveFrom longer than a day is refused',d=>{d.leaveFrom='2026-12-18T00:00';});
  await bad('leaveYearStart must be MM-DD sized',d=>{d.leaveYearStart='4-1';});
  await bad('days must be whole numbers',d=>{d.leaveDaysCasual=7.5;});
  await bad('days must not be negative',d=>{d.leaveDaysSick=-1;});
  await bad('days must be at most 366',d=>{d.leaveDaysAnnual=367;});
  await bad('days must be numbers, not strings',d=>{d.leaveDaysAnnual='7';});
  await bad('leaveHalfDayValue must be 0.5 or 1',d=>{d.leaveHalfDayValue=0.75;});
  await bad('leaveHalfDayMonthlyCap must be a whole number 0..31',d=>{d.leaveHalfDayMonthlyCap=32;});
  await bad('leaveHalfDayMonthlyCap must not be fractional',d=>{d.leaveHalfDayMonthlyCap=1.5;});
  await bad('leaveAutoDeduct must be a boolean',d=>{d.leaveAutoDeduct='yes';});
  await bad('leaveHolidays must be a list',d=>{d.leaveHolidays='2026-12-25';});
  await bad('leaveHolidays over 60 entries is refused',d=>{d.leaveHolidays=Array.from({length:61},(_,i)=>'2026-01-'+String(i%28+1).padStart(2,'0'));});
  await bad('the old six-key copy (no new keys) is refused: workers must press Update worker copy again',d=>{['leaveHalfDayValue','leaveHalfDayMonthlyCap','leaveAutoDeduct','leaveHolidays'].forEach(k=>delete d[k]);});
  await t('a half-day value of 1 and a cap of 0 are accepted',()=>assertSucceeds(setDoc(ref(AFNAN,P_),Object.assign(GOOD(),{leaveHalfDayValue:1,leaveHalfDayMonthlyCap:0}))));
  await bad('updatedAt must be a number',d=>{d.updatedAt='now';});
  await t('a blank start day and 0 days (nothing set) is accepted',()=>assertSucceeds(setDoc(ref(AFNAN,P_),HL.hleaveMirror({},1))));
  await t('a one-key update is judged on the WHOLE resulting document: a valid result passes, an invalid one is refused',async()=>{
    await assertSucceeds(updateDoc(ref(AFNAN,P_),{leaveDaysAnnual:9}));
    await assertFails(updateDoc(ref(AFNAN,P_),{leaveDaysAnnual:999}));
    await assertFails(updateDoc(ref(AFNAN,P_),{extra:1}));
  });

  await env.cleanup();
  console.log('\n'+(fail?fail+' failed, ':'')+pass+' passed');
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2);});

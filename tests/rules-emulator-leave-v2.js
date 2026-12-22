/* ─────────────────────────────────────────────────────────────────
   tests/rules-emulator-leave-v2.js — leave_adjustments (Dec 2026, leave rules v2), in the REAL Firestore emulator.

   A reversed auto-deducted absence: ONE document per person per day, id = employeeId_date. CREATE only (never edited, never deleted: a reversal is final, the log line).
   Written by afnan, ammar and mustafa (by email; the rules cannot know the portal's "who approves" list, that is enforced on screen). Read by owners/managers/QA and by the
   worker whose username is on it. Not a *.test.js on purpose (needs firebase-tools, the emulator and Java). Run by hand whenever these rules change:

     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-leavev2 "node tests/rules-emulator-leave-v2.js"

   Environment: RULES_FILE=<path> tests another ruleset (the delivery file in /mnt/project-files/hrm/leave-v2-rules/, or its ROLLBACK file: then every allow test here must FAIL).
   All names are invented.
   ───────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,updateDoc,deleteDoc,collection,query,where}=dep('firebase/firestore');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op'});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),ARFAT=P('arfat'),WORKER=P('emp-a'),OTHER=P('emp-b');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'};
let pass=0,fail=0;
async function t(name,fn){try{await fn();pass++;console.log('  ok   '+name);}catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-leavev2',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const ref=(w,p)=>doc(as(w),...p.split('/'));
  const ID='emp1_2027-03-08',PATH_='leave_adjustments/'+ID;
  const GOOD=(by)=>({employeeId:'emp1',employeeName:'Employee One',employeeUsername:'emp-a',date:'2027-03-08',type:'annual',days:1,reason:'It was approved by phone',by:by||'ammar',byName:'Ammar',createdAt:Date.now()});

  console.log('leave_adjustments: who creates');
  await env.clearFirestore();
  await t('ammar creates a reversal (by = himself)',()=>assertSucceeds(setDoc(ref(AMMAR,PATH_),GOOD('ammar'))));
  await env.clearFirestore();
  await t('afnan creates one',()=>assertSucceeds(setDoc(ref(AFNAN,PATH_),GOOD('afnan'))));
  await env.clearFirestore();
  await t('mustafa creates one (a listed approver)',()=>assertSucceeds(setDoc(ref(MUSTAFA,PATH_),GOOD('mustafa'))));
  await t('arfat (a manager, not one of the three) cannot',()=>assertFails(setDoc(ref(ARFAT,'leave_adjustments/emp2_2027-03-08'),Object.assign(GOOD('arfat'),{employeeId:'emp2'}))));
  await t('a worker cannot, not even for themselves',()=>assertFails(setDoc(ref(WORKER,'leave_adjustments/emp3_2027-03-08'),Object.assign(GOOD('emp-a'),{employeeId:'emp3'}))));
  await t('the QA account cannot',()=>assertFails(setDoc(ref(QA,'leave_adjustments/emp4_2027-03-08'),Object.assign(GOOD('claude'),{employeeId:'emp4'}))));
  await t('a signed-out visitor cannot',()=>assertFails(setDoc(ref('anon','leave_adjustments/emp5_2027-03-08'),Object.assign(GOOD('ammar'),{employeeId:'emp5'}))));

  console.log('leave_adjustments: the shape');
  const bad=(name,mut,id)=>t(name,async()=>{await env.clearFirestore();const d=GOOD('ammar');mut(d);return assertFails(setDoc(ref(AMMAR,'leave_adjustments/'+(id||ID)),d));});
  await bad('"by" must be the signed-in person (no putting a name on someone else)',d=>{d.by='afnan';});
  await bad('the id must be employeeId_date',d=>{},'emp1_2027-03-09');
  await bad('a bad date is refused',d=>{d.date='8 March';},'emp1_8 March');
  await bad('type must be annual or casual (sick and unpaid are never taken automatically)',d=>{d.type='sick';});
  await bad('unpaid is not a type',d=>{d.type='unpaid';});
  await bad('days must be above 0',d=>{d.days=0;});
  await bad('days must be at most 1',d=>{d.days=2;});
  await bad('days must be a number',d=>{d.days='1';});
  await bad('the reason is required (5+ characters)',d=>{d.reason='ok';});
  await bad('the reason is at most 300 characters',d=>{d.reason='x'.repeat(301);});
  await bad('an extra key is refused',d=>{d.note='x';});
  await bad('a missing key is refused',d=>{delete d.byName;});
  await bad('createdAt must be near now (no back-dating)',d=>{d.createdAt=Date.now()-3600000;});
  await t('half a day is accepted',async()=>{await env.clearFirestore();return assertSucceeds(setDoc(ref(AMMAR,PATH_),Object.assign(GOOD('ammar'),{days:0.5,type:'casual'})));});

  console.log('leave_adjustments: never edited, never deleted');
  await env.clearFirestore();
  await seed(PATH_,GOOD('ammar'));
  await t('a second write to the same day is an update and is refused (a reversal is final)',()=>assertFails(setDoc(ref(AMMAR,PATH_),GOOD('ammar'))));
  await t('an owner cannot update it',()=>assertFails(updateDoc(ref(AFNAN,PATH_),{reason:'changed my mind'})));
  await t('an owner cannot delete it',()=>assertFails(deleteDoc(ref(AFNAN,PATH_))));

  console.log('leave_adjustments: who reads');
  await t('an owner reads it',()=>assertSucceeds(getDoc(ref(AFNAN,PATH_))));
  await t('a manager reads it',()=>assertSucceeds(getDoc(ref(MUSTAFA,PATH_))));
  await t('QA reads it',()=>assertSucceeds(getDoc(ref(QA,PATH_))));
  await t('the worker named on it reads it',()=>assertSucceeds(getDoc(ref(WORKER,PATH_))));
  await t('another worker does not',()=>assertFails(getDoc(ref(OTHER,PATH_))));
  await t('a signed-out visitor does not',()=>assertFails(getDoc(ref('anon',PATH_))));
  await t('a worker queries only their own (where employeeUsername == self)',()=>assertSucceeds(getDocs(query(collection(as(WORKER),'leave_adjustments'),where('employeeUsername','==','emp-a')))));
  await t('a worker cannot list everyone\'s',()=>assertFails(getDocs(collection(as(WORKER),'leave_adjustments'))));

  // Annual leave starts after N months of service (Dec 2026): the worker copy carries leaveAnnualAfterMonths. The exact key list means the OLD rules refuse the new copy
  // (run this section against ROLLBACK-firestore.rules: every allow below must FAIL there), and the NEW rules refuse the old ten-key copy.
  console.log('hrm_policy_public/leave: leaveAnnualAfterMonths');
  const HP='hrm_policy_public/leave';
  const COPY=()=>({leaveActive:true,leaveFrom:'2027-01-01',leaveYearStart:'01-01',leaveDaysAnnual:7,leaveDaysCasual:5,leaveDaysSick:7,leaveHalfDayValue:0.5,leaveHalfDayMonthlyCap:1,leaveAutoDeduct:true,leaveAnnualAfterMonths:12,leaveHolidays:[],updatedAt:Date.now()});
  const badCopy=(name,mut)=>t(name,()=>{const d=COPY();mut(d);return assertFails(setDoc(ref(AFNAN,HP),d));});
  await env.clearFirestore();
  await t('an owner writes the copy with leaveAnnualAfterMonths 12',()=>assertSucceeds(setDoc(ref(AFNAN,HP),COPY())));
  await t('0 (from day one) and 36 (the most) are accepted',async()=>{await assertSucceeds(setDoc(ref(AMMAR,HP),Object.assign(COPY(),{leaveAnnualAfterMonths:0})));await assertSucceeds(setDoc(ref(AMMAR,HP),Object.assign(COPY(),{leaveAnnualAfterMonths:36})));});
  await badCopy('37 months is refused',d=>{d.leaveAnnualAfterMonths=37;});
  await badCopy('a negative number is refused',d=>{d.leaveAnnualAfterMonths=-1;});
  await badCopy('a fraction is refused',d=>{d.leaveAnnualAfterMonths=1.5;});
  await badCopy('a string is refused',d=>{d.leaveAnnualAfterMonths='12';});
  await badCopy('the old ten-key copy (no leaveAnnualAfterMonths) is refused: the owner presses Update worker copy again',d=>{delete d.leaveAnnualAfterMonths;});
  await t('a manager and a worker still cannot write it',async()=>{await assertFails(setDoc(ref(MUSTAFA,HP),COPY()));await assertFails(setDoc(ref(WORKER,HP),COPY()));});
  await t('a one-key update of the months is judged on the whole document',async()=>{await assertSucceeds(updateDoc(ref(AFNAN,HP),{leaveAnnualAfterMonths:6}));await assertFails(updateDoc(ref(AFNAN,HP),{leaveAnnualAfterMonths:99}));});
  await t('a worker reads the copy (so the portal can read the months)',()=>assertSucceeds(getDoc(ref(WORKER,HP))));

  await env.cleanup();
  console.log('\n'+(fail?fail+' failed, ':'')+pass+' passed');
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2);});

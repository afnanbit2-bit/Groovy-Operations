/* ─────────────────────────────────────────────────────────────────
   tests/rules-emulator-employees-hardening.js — 17 Dec 2026: a manager who is not an owner (Mustafa, Arfat) can no longer
   change the pay, grade, bank, CNIC, status or advance / loan figures of THEIR OWN employee record, create one for
   themselves, or re-point a record's username at themselves. Everything else a manager does to employees (every other
   person's record, and a harmless field on their own) stays allowed; owners are unrestricted.
   The record is "theirs" when its username (lower-cased, trimmed) equals the part of their email before the @.
   The allowed patches are the app's own: js/hrm.js:949 (edit form), :1095 (salary + grade), :4577 (advance), :4946 (loan),
   :4983 (loan pause), hrm-exit.js:1032 (exit), policy-engine-c.js:598 (grade move).

   Not a *.test.js on purpose (firebase-tools, emulator, Java; CI installs nothing). Run by hand:
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-emphard "node tests/rules-emulator-employees-hardening.js"
   RULES_FILE=<path> tests another ruleset (the denied cases must FAIL on origin/main's); T_ONLY=<regex>; D_FAILFAST=1.
   All names invented; demo- project id keeps the emulator offline. Checks the rules FILE, not what the Console has published.
   ─────────────────────────────────────────────────────────────────�*/
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,updateDoc,deleteDoc}=dep('firebase/firestore');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op',u});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),ARFAT=P('arfat'),RAEES=P('raees'),ZOHAIB=P('zohaib'),UMAIR=P('umair');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude'};

let pass=0,fail=0;
const T_ONLY=process.env.T_ONLY?new RegExp(process.env.T_ONLY,'i'):null;
async function t(name,fn){
  if(T_ONLY&&!T_ONLY.test(name))return;
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);if(process.env.D_FAILFAST){console.log('FAILFAST');process.exit(1);}}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-emphard',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  const EMP=(username,over)=>Object.assign({name:'Person '+username,username,designation:'Staff',department:'Ops',basicSalary:50000,joinDate:'2024-01-15',k40UserId:'7',shiftStart:'09:00',shiftEnd:'18:00',phone:'0300',cnic:'12345-1234567-1',bankAccount:'PK00TEST',status:'active',address:'x',notes:'',payType:'fixed',onPayroll:true,paygrade:'G2',advanceBalance:1000,loanBalance:1000,loanMonthlyDeduction:500,purchasingDeduction:100,updatedAt:1},over||{});
  const MANAGERS=[MUSTAFA,ARFAT];

  // Patches the app makes (file:line above).
  const SENSITIVE={
    'edit form: basicSalary':{basicSalary:90000,updatedAt:2},
    'salary + grade move (hrm.js:1095)':{basicSalary:90000,paygrade:'G5',paygradeBasis:'bands',paygradeFrom:'G2',paygradeSetAt:2,paygradeSetBy:'x',updatedAt:2},
    'grade move alone (policy-engine-c.js:598)':{paygrade:'G9',paygradeBasis:'bands',paygradeFrom:'G2',paygradeSetAt:2,paygradeSetBy:'x',updatedAt:2},
    'advance approved (hrm.js:4577)':{advanceBalance:100000,updatedAt:2},
    'advance cleared (hrm.js:4737)':{advanceBalance:0,advanceClears:[{at:2}],updatedAt:2},
    'loan added (hrm.js:4946)':{loanBalance:500000,loanMonthlyDeduction:20000,updatedAt:2},
    'loan paused (hrm.js:4983)':{loanMonthlyDeduction:0,updatedAt:2},
    'purchasing deduction':{purchasingDeduction:0,updatedAt:2},
    'bank account':{bankAccount:'PK99OTHER',updatedAt:2},
    'CNIC':{cnic:'99999-9999999-9',updatedAt:2},
    'status (exit / deactivate, hrm-exit.js:1032)':{status:'inactive',deactivatedReason:'exit: resignation',deactivatedAt:2,exitDate:'2026-12-31',updatedAt:2},
    'status alone':{status:'inactive',updatedAt:2},
    'payType / onPayroll':{payType:'piece',onPayroll:false,updatedAt:2},
    'pay cycle':{payCycle:'weekly',updatedAt:2},
    'username re-point':{username:'someone-else',updatedAt:2},
    'a harmless field AND the salary together':{phone:'0311',basicSalary:90000,updatedAt:2},
  };
  const HARMLESS={'phone':{phone:'0311',updatedAt:2},'address + notes':{address:'new street',notes:'moved',updatedAt:2},'designation / department':{designation:'Lead',department:'Store',updatedAt:2},'shift + K40':{shiftStart:'10:00',shiftEnd:'19:00',k40UserId:'8',updatedAt:2},'name':{name:'Renamed',updatedAt:2}};

  console.log('a manager and THEIR OWN record');
  for(const w of MANAGERS){
    for(const [k,patch] of Object.entries(SENSITIVE))
      await t(w.u+' cannot change own record: '+k,async()=>{await reset();await seed('employees/me',EMP(w.u));await assertFails(updateDoc(doc(as(w),'employees','me'),patch));
        const s=await read('employees/me');if(s.basicSalary!==50000||s.status!=='active')throw new Error('record changed');});
    for(const [k,patch] of Object.entries(HARMLESS))
      await t(w.u+' still edits a harmless field on own record: '+k,async()=>{await reset();await seed('employees/me',EMP(w.u));await assertSucceeds(updateDoc(doc(as(w),'employees','me'),patch));});
    await t(w.u+': a capitalised or padded username on the record is still caught',async()=>{await reset();await seed('employees/me',EMP(' '+w.u.toUpperCase()+' '));await assertFails(updateDoc(doc(as(w),'employees','me'),{basicSalary:90000}));});
    await t(w.u+' cannot create an employee record for themselves (any pay)',async()=>{await reset();await assertFails(setDoc(doc(as(w),'employees','n1'),EMP(w.u,{basicSalary:900000})));await assertFails(setDoc(doc(as(w),'employees','n2'),EMP(w.u.toUpperCase())));});
    await t(w.u+' cannot re-point someone else\'s record at themselves, then raise it',async()=>{await reset();await seed('employees/o1',EMP('emp-x'));
      await assertFails(updateDoc(doc(as(w),'employees','o1'),{username:w.u}));await assertFails(updateDoc(doc(as(w),'employees','o1'),{username:w.u,basicSalary:900000}));});
    await t(w.u+' cannot delete their own record (owners only, unchanged)',async()=>{await reset();await seed('employees/me',EMP(w.u));await assertFails(deleteDoc(doc(as(w),'employees','me')));});
  }

  console.log('a manager and EVERYONE ELSE\'S records (unchanged, still allowed)');
  for(const w of MANAGERS){
    for(const [k,patch] of Object.entries(SENSITIVE)){
      if(k==='username re-point'||k.startsWith('a harmless'))continue;
      await t(w.u+' still applies to another person: '+k,async()=>{await reset();await seed('employees/o1',EMP('emp-x'));await assertSucceeds(updateDoc(doc(as(w),'employees','o1'),patch));});
    }
    await t(w.u+' still creates an employee for someone else and edits their name/phone',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'employees','n1'),EMP('emp-new')));await assertSucceeds(updateDoc(doc(as(w),'employees','n1'),{phone:'1'}));});
  }
  await t('arfat may change mustafa\'s record and mustafa arfat\'s (it is not their own)',async()=>{await reset();await seed('employees/m',EMP('mustafa'));await seed('employees/a',EMP('arfat'));
    await assertSucceeds(updateDoc(doc(as(ARFAT),'employees','m'),{basicSalary:1}));await assertSucceeds(updateDoc(doc(as(MUSTAFA),'employees','a'),{basicSalary:1}));});

  console.log('owners are unrestricted');
  for(const w of [AFNAN,AMMAR]){
    for(const [k,patch] of Object.entries(SENSITIVE))
      await t(w.u+' changes own record: '+k,async()=>{await reset();await seed('employees/me',EMP(w.u));await assertSucceeds(updateDoc(doc(as(w),'employees','me'),patch));});
    await t(w.u+' changes a manager\'s salary and creates an own record and a piece-owner key',async()=>{await reset();await seed('employees/m',EMP('mustafa'));
      await assertSucceeds(updateDoc(doc(as(w),'employees','m'),{basicSalary:1,cutMasterAlias:'A'}));await assertSucceeds(setDoc(doc(as(w),'employees','n9'),EMP(w.u)));});
  }

  console.log('the existing rules still hold');
  await t('a manager still cannot write the owner-only piece keys, anywhere',async()=>{await reset();await seed('employees/o1',EMP('emp-x'));
    await assertFails(updateDoc(doc(as(MUSTAFA),'employees','o1'),{cutMasterAlias:'A'}));await assertFails(setDoc(doc(as(MUSTAFA),'employees','n1'),EMP('emp-n',{referenceIncome:5})));});
  for(const w of [RAEES,ZOHAIB,UMAIR,QA])
    await t(w.u+' (not owner / manager) cannot write employees',async()=>{await reset();await seed('employees/o1',EMP('emp-x'));
      await assertFails(updateDoc(doc(as(w),'employees','o1'),{phone:'1'}));await assertFails(setDoc(doc(as(w),'employees','n1'),EMP('emp-n')));await assertFails(deleteDoc(doc(as(w),'employees','o1')));});
  // 17 Dec 2026: the read is narrowed (tests/rules-emulator-employees.js covers every case); here only that managers and QA still read any record
  // (o1 has no username of its own, so a worker no longer reads it) and Umair still does not.
  await t('read: managers and QA read any record, a worker no longer reads a record that is not his, Umair does not',async()=>{await reset();await seed('employees/o1',EMP('emp-x'));
    for(const w of [MUSTAFA,ARFAT,QA])await assertSucceeds(getDoc(doc(as(w),'employees','o1')));for(const w of [ZOHAIB,RAEES,UMAIR])await assertFails(getDoc(doc(as(w),'employees','o1')));});

  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2);});

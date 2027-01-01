/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-excuse.js — Shift timings Phase 2 (Dec 2026): the attendance_excuses rules, in the REAL Firestore emulator.

   attendance_excuses/{employeeId}_{YYYY-MM-DD}_{early|missingOut}: a day excused from the early-leave / missing-punch-out count. Written by
   afnan, ammar and mustafa (by EMAIL, never by role: Arfat shares Mustafa's role and gets none), CREATE-ONLY (the document is the audit row,
   so no update by anyone), deleted only by an owner; read by owners, managers and QA. The allowed writes are built by the app's OWN
   hshiftExcuseBuild (js/hrm-shifts.js), so the rule and the client that has to satisfy it are tested together.

   Not a *.test.js on purpose: it needs firebase-tools, the emulator and Java, and CI installs nothing, so tests/run.js must not pick it
   up. Run it by hand whenever those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-excuse "node tests/rules-emulator-hrm-excuse.js"

   Environment: RULES_FILE=<path> tests a different ruleset (revert checks); T_ONLY=<regex> runs only the tests whose name matches;
   D_FAILFAST=1 stops at the first failure. The demo- project id keeps the emulator offline. All names are invented.
   This checks the rules FILE; what the Firebase Console has published is a separate question only the human can answer.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,deleteDoc,getDocs,collection}=dep('firebase/firestore');
const SH=require('../js/hrm-shifts.js');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op',u,name:u.toUpperCase()});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),ARFAT=P('arfat'),UMAIR=P('umair'),UZAIB=P('uzaib'),RAEES=P('raees'),WORKER=P('emp-a');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude',name:'Claude'};

let pass=0,fail=0;
const T_ONLY=process.env.T_ONLY?new RegExp(process.env.T_ONLY,'i'):null;
async function t(name,fn){
  if(T_ONLY&&!T_ONLY.test(name))return;
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);if(process.env.D_FAILFAST){console.log('FAILFAST: stopped at the first failure');process.exit(1);}}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-excuse',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  // the app's own builder: {id,data} for (employee, day, kind, reason, who)
  const build=(w,over)=>{
    const o=Object.assign({emp:{_id:'e1',name:'Employee A'},date:'2026-12-07',kind:'missingOut',reason:'machine_fault'},over||{});
    const b=SH.hshiftExcuseBuild(o.emp,o.date,o.kind,o.reason,w.u,w.name,Date.now());
    if(b.error)throw new Error('builder: '+b.error);
    return b;
  };
  const ID='e1_2026-12-07_missingOut';

  console.log('who may create (the app\'s own builder writes the document)');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' excuses a day: the document the app builds is accepted',async()=>{await reset();const b=build(w);await assertSucceeds(setDoc(doc(as(w),'attendance_excuses',b.id),b.data));
      const d=await read('attendance_excuses/'+b.id);if(!d||d.by!==w.u)throw new Error('not stored as written');});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot excuse a day',async()=>{await reset();const b=build(MUSTAFA);const d=Object.assign({},b.data,{by:w.u||'x'});
      await assertFails(setDoc(doc(as(w),'attendance_excuses',b.id),d));});
  await t('both kinds and both reasons are accepted',async()=>{await reset();
    for(const [i,[kind,reason]] of [['early','machine_fault'],['early','genuine_mistake'],['missingOut','genuine_mistake']].entries()){const b=build(AFNAN,{kind,reason,date:'2026-12-0'+(1+i)});   // a distinct day per write: the id is employee_day_kind and update is refused, so a repeated day made the 2nd write an update (was random: ~1 run in 8 flaked)
     await assertSucceeds(setDoc(doc(as(AFNAN),'attendance_excuses',b.id),b.data));}});

  console.log('the shape: exact keys, id, caller, time');
  const lie=(w,over,del)=>async()=>{await reset();const b=build(w);const d=Object.assign({},b.data,over||{});(del||[]).forEach(k=>delete d[k]);await assertFails(setDoc(doc(as(w),'attendance_excuses',b.id),d));};
  await t('an extra key is refused',lie(MUSTAFA,{extra:1}));
  for(const k of ['employeeId','employeeName','date','kind','reason','by','byName','at'])
    await t('a missing key ('+k+') is refused',lie(MUSTAFA,{},[k]));
  await t('a reason that is not machine_fault / genuine_mistake is refused',lie(MUSTAFA,{reason:'because'}));
  await t('a kind that is not early / missingOut is refused',lie(MUSTAFA,{kind:'late'}));
  await t('a date that is not a day is refused',lie(MUSTAFA,{date:'2026-12-7'}));
  await t('a document id that is not employeeId_date_kind is refused',async()=>{await reset();const b=build(MUSTAFA);await assertFails(setDoc(doc(as(MUSTAFA),'attendance_excuses','e1_2026-12-08_missingOut'),b.data));await assertFails(setDoc(doc(as(MUSTAFA),'attendance_excuses','whatever'),b.data));});
  await t('by someone else (Mustafa writing as Afnan) is refused',lie(MUSTAFA,{by:'afnan'}));
  await t('by the full email instead of the username is refused',lie(MUSTAFA,{by:'mustafa@groovy.op'}));
  await t('an at far from the server clock (a day off, and a string) is refused',async()=>{await lie(MUSTAFA,{at:Date.now()-86400000})();await lie(MUSTAFA,{at:String(Date.now())})();});
  await t('an employeeName over 80 characters or a byName over 60 is refused',async()=>{await lie(MUSTAFA,{employeeName:'x'.repeat(81)})();await lie(MUSTAFA,{byName:'x'.repeat(61)})();});
  await t('an empty employeeId is refused',async()=>{await reset();const b=build(MUSTAFA);const d=Object.assign({},b.data,{employeeId:''});await assertFails(setDoc(doc(as(MUSTAFA),'attendance_excuses','_2026-12-07_missingOut'),d));});

  console.log('create-only: nobody edits the audit row');
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])
    await t(w.u+' cannot update an excuse (not even to change the reason)',async()=>{await reset();const b=build(AFNAN);await seed('attendance_excuses/'+b.id,b.data);
      await assertFails(updateDoc(doc(as(w),'attendance_excuses',b.id),{reason:'genuine_mistake'}));});
  await t('a second set over an existing day is an update and is refused',async()=>{await reset();const b=build(AFNAN);await seed('attendance_excuses/'+b.id,b.data);
    const b2=build(MUSTAFA,{reason:'genuine_mistake'});await assertFails(setDoc(doc(as(MUSTAFA),'attendance_excuses',b2.id),b2.data));});

  console.log('delete: owners only');
  for(const w of [AFNAN,AMMAR])
    await t(w.u+' (owner) takes an excuse back',async()=>{await reset();const b=build(MUSTAFA);await seed('attendance_excuses/'+b.id,b.data);await assertSucceeds(deleteDoc(doc(as(w),'attendance_excuses',b.id)));if(await read('attendance_excuses/'+b.id))throw new Error('still there');});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete an excuse',async()=>{await reset();const b=build(AFNAN);await seed('attendance_excuses/'+b.id,b.data);await assertFails(deleteDoc(doc(as(w),'attendance_excuses',b.id)));});

  console.log('read: owners, managers (the HRM pages) and QA; nobody else');
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,QA])
    await t(w.u+' reads (get and the day-range list the app runs)',async()=>{await reset();const b=build(AFNAN);await seed('attendance_excuses/'+b.id,b.data);
      await assertSucceeds(getDoc(doc(as(w),'attendance_excuses',b.id)));
      const {query,where}=dep('firebase/firestore');
      await assertSucceeds(getDocs(query(collection(as(w),'attendance_excuses'),where('date','>=','2026-12-01'),where('date','<=','2026-12-31'))));});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot read',async()=>{await reset();const b=build(AFNAN);await seed('attendance_excuses/'+b.id,b.data);
      await assertFails(getDoc(doc(as(w),'attendance_excuses',b.id)));await assertFails(getDocs(collection(as(w),'attendance_excuses')));});

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{console.error('CRASH',e);process.exit(2);});

/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-ot.js — Shift timings Phase 3 (Dec 2026): the overtime_approvals rules, in the REAL Firestore emulator.

   overtime_approvals/{employeeId}_{YYYY-MM-DD}: an overtime day approved (for the minutes it computed or FEWER) or rejected. Written by afnan, ammar
   and mustafa (by EMAIL, never by role: Arfat shares Mustafa's role and gets none). A decision is changed by an UPDATE that appends the OLD decision
   to `edits` and touches nothing else but status, approvedMinutes, by, byName and at; deleted only by an owner; read by owners, managers and QA. The
   allowed writes are built by the app's OWN hshiftOtApprovalBuild (js/hrm-shifts.js), so the rule and the client that has to satisfy it are tested together.

   Not a *.test.js on purpose: it needs firebase-tools, the emulator and Java, and CI installs nothing, so tests/run.js must not pick it
   up. Run it by hand whenever those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-ot "node tests/rules-emulator-hrm-ot.js"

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
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-ot',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  const EMP={_id:'e1',name:'Employee A'};
  // the app's own builder: {id,data}. prev = the stored row (an update appends it to edits)
  const build=(w,over,prev)=>{
    const o=Object.assign({date:'2026-12-07',kind:'weekday',computed:75,status:'approved',minutes:60},over||{});
    const b=SH.hshiftOtApprovalBuild(EMP,o.date,o.kind,o.computed,o.status,o.minutes,w.u,w.name,Date.now(),prev||null);
    if(b.error)throw new Error('builder: '+b.error);
    return b;
  };
  const ID='e1_2026-12-07';
  const stored=async(w,over)=>{const b=build(w,over);await seed('overtime_approvals/'+b.id,b.data);return b;};

  console.log('who may create (the app\'s own builder writes the document)');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' approves a day: the document the app builds is accepted',async()=>{await reset();const b=build(w);await assertSucceeds(setDoc(doc(as(w),'overtime_approvals',b.id),b.data));
      const d=await read('overtime_approvals/'+b.id);if(!d||d.by!==w.u||d.approvedMinutes!==60)throw new Error('not stored as written');});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot approve a day',async()=>{await reset();const b=build(MUSTAFA);const d=Object.assign({},b.data,{by:w.u||'x'});
      await assertFails(setDoc(doc(as(w),'overtime_approvals',b.id),d));});
  await t('a rejection (0 minutes) and a Sunday and a holiday kind are accepted',async()=>{await reset();
    for(const [kind,status,minutes,date] of [['weekday','rejected',0,'2026-12-01'],['sunday','approved',120,'2026-12-06'],['holiday','approved',30,'2026-12-02']]){
      const b=build(AFNAN,{kind,status,minutes,date,computed:120});await assertSucceeds(setDoc(doc(as(AFNAN),'overtime_approvals',b.id),b.data));}});
  await t('approving fewer minutes than computed (down to 0) is accepted',async()=>{await reset();const b=build(AFNAN,{minutes:0});await assertSucceeds(setDoc(doc(as(AFNAN),'overtime_approvals',b.id),b.data));});

  console.log('the shape: exact keys, id, minutes, caller, time');
  const lie=(w,over,del)=>async()=>{await reset();const b=build(w);const d=Object.assign({},b.data,over||{});(del||[]).forEach(k=>delete d[k]);await assertFails(setDoc(doc(as(w),'overtime_approvals',b.id),d));};
  await t('an extra key is refused',lie(MUSTAFA,{extra:1}));
  for(const k of ['employeeId','employeeName','date','kind','status','computedMinutes','approvedMinutes','by','byName','at','edits'])
    await t('a missing key ('+k+') is refused',lie(MUSTAFA,{},[k]));
  await t('approved minutes ABOVE what the day computed are refused',lie(MUSTAFA,{approvedMinutes:76}));
  await t('a rejection that keeps minutes is refused',lie(MUSTAFA,{status:'rejected',approvedMinutes:30}));
  await t('minutes that are negative, fractional or text are refused',async()=>{await lie(MUSTAFA,{approvedMinutes:-1})();await lie(MUSTAFA,{approvedMinutes:10.5})();await lie(MUSTAFA,{approvedMinutes:'60'})();});
  await t('computedMinutes of 0, more than a day, or text is refused',async()=>{await lie(MUSTAFA,{computedMinutes:0,approvedMinutes:0})();await lie(MUSTAFA,{computedMinutes:1441,approvedMinutes:60})();await lie(MUSTAFA,{computedMinutes:'75'})();});
  await t('a status that is not approved / rejected is refused',lie(MUSTAFA,{status:'pending'}));
  await t('a kind that is not weekday / sunday / holiday is refused',lie(MUSTAFA,{kind:'night'}));
  await t('a date that is not a day is refused',lie(MUSTAFA,{date:'2026-12-7'}));
  await t('a document id that is not employeeId_date is refused',async()=>{await reset();const b=build(MUSTAFA);await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals','e1_2026-12-08'),b.data));await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals','whatever'),b.data));});
  await t('by someone else (Mustafa writing as Afnan) is refused',lie(MUSTAFA,{by:'afnan'}));
  await t('by the full email instead of the username is refused',lie(MUSTAFA,{by:'mustafa@groovy.op'}));
  await t('an at far from the server clock (a day off, and a string) is refused',async()=>{await lie(MUSTAFA,{at:Date.now()-86400000})();await lie(MUSTAFA,{at:String(Date.now())})();});
  await t('an employeeName over 80 characters or a byName over 60 is refused',async()=>{await lie(MUSTAFA,{employeeName:'x'.repeat(81)})();await lie(MUSTAFA,{byName:'x'.repeat(61)})();});
  await t('a new document that already carries edits is refused',lie(MUSTAFA,{edits:[{status:'approved',approvedMinutes:30,by:'afnan',byName:'x',at:1}]}));

  console.log('update: changing a decision keeps the old one in edits');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' changes a decision (the app builds the update, the old state goes into edits)',async()=>{await reset();const b0=await stored(AFNAN);
      const prev=await read('overtime_approvals/'+b0.id);const b=build(w,{minutes:30},prev);
      await assertSucceeds(setDoc(doc(as(w),'overtime_approvals',b.id),b.data));
      const d=await read('overtime_approvals/'+b.id);if(d.approvedMinutes!==30||d.edits.length!==1||d.edits[0].approvedMinutes!==60||d.edits[0].by!=='afnan')throw new Error('history not kept: '+JSON.stringify(d.edits));});
  await t('a second change keeps BOTH old decisions in order',async()=>{await reset();const b0=await stored(AFNAN);
    let prev=await read('overtime_approvals/'+b0.id);let b=build(MUSTAFA,{minutes:30},prev);await assertSucceeds(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),b.data));
    prev=await read('overtime_approvals/'+b.id);b=build(AMMAR,{status:'rejected',minutes:0},prev);await assertSucceeds(setDoc(doc(as(AMMAR),'overtime_approvals',b.id),b.data));
    const d=await read('overtime_approvals/'+b.id);if(d.edits.length!==2||d.edits[0].approvedMinutes!==60||d.edits[1].approvedMinutes!==30||d.status!=='rejected')throw new Error('bad history '+JSON.stringify(d.edits));});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot change a decision',async()=>{await reset();const b0=await stored(AFNAN);const prev=await read('overtime_approvals/'+b0.id);
      const b=build(MUSTAFA,{minutes:30},prev);const d=Object.assign({},b.data,{by:w.u||'x'});await assertFails(setDoc(doc(as(w),'overtime_approvals',b.id),d));});
  const upd=(over,label,del)=>t('an update that '+label+' is refused',async()=>{await reset();const b0=await stored(AFNAN);const prev=await read('overtime_approvals/'+b0.id);
    const b=build(MUSTAFA,{minutes:30},prev);const d=Object.assign({},b.data,over);(del||[]).forEach(k=>delete d[k]);await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),d));});
  await upd({edits:[]},'drops the history');
  await upd({edits:[{status:'approved',approvedMinutes:60,by:'afnan',byName:'x',at:1},{status:'approved',approvedMinutes:60,by:'afnan',byName:'x',at:2}]},'appends two rows at once');
  await t('an update whose history row does not match the old decision is refused',async()=>{await reset();const b0=await stored(AFNAN);const prev=await read('overtime_approvals/'+b0.id);
    const b=build(MUSTAFA,{minutes:30},prev);const d=JSON.parse(JSON.stringify(b.data));d.edits[0].approvedMinutes=75;await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),d));
    const d2=JSON.parse(JSON.stringify(b.data));d2.edits[0].by='mustafa';await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),d2));});
  await t('an update that raises computedMinutes (so more can be approved) is refused',async()=>{await reset();const b0=await stored(AFNAN);const prev=await read('overtime_approvals/'+b0.id);
    const b=build(MUSTAFA,{minutes:30},prev);const d=Object.assign({},b.data,{computedMinutes:120,approvedMinutes:100});await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),d));});
  await t('an update that changes the person, the day or the kind is refused',async()=>{await reset();const b0=await stored(AFNAN);const prev=await read('overtime_approvals/'+b0.id);
    const b=build(MUSTAFA,{minutes:30},prev);
    await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),Object.assign({},b.data,{employeeName:'Someone Else'})));
    await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),Object.assign({},b.data,{kind:'sunday'})));});
  await t('an update that raises the approved minutes above what the day computed is refused',async()=>{await reset();const b0=await stored(AFNAN);const prev=await read('overtime_approvals/'+b0.id);
    const b=build(MUSTAFA,{minutes:30},prev);await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),Object.assign({},b.data,{approvedMinutes:90})));});
  await t('an update stamped by someone else, or far from the clock, is refused',async()=>{await reset();const b0=await stored(AFNAN);const prev=await read('overtime_approvals/'+b0.id);
    const b=build(MUSTAFA,{minutes:30},prev);
    await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),Object.assign({},b.data,{by:'afnan'})));
    await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',b.id),Object.assign({},b.data,{at:Date.now()-86400000})));});
  await t('a builder refuses to raise above what the day computed and to change a day changed 20 times',async()=>{
    const r=SH.hshiftOtApprovalBuild(EMP,'2026-12-07','weekday',75,'approved',76,'afnan','A',1,null);if(!r.error)throw new Error('raised');
    const prev={status:'approved',approvedMinutes:60,computedMinutes:75,by:'afnan',byName:'A',at:1,edits:new Array(20).fill({status:'approved',approvedMinutes:1,by:'afnan',byName:'A',at:1})};
    if(!SH.hshiftOtApprovalBuild(EMP,'2026-12-07','weekday',75,'approved',30,'afnan','A',1,prev).error)throw new Error('21st change allowed');});

  await t('an update that rewrites an EARLIER history row (not only appends) is refused',async()=>{await reset();const b0=await stored(AFNAN);
    let prev=await read('overtime_approvals/'+b0.id);const b1=build(MUSTAFA,{minutes:30},prev);await seed('overtime_approvals/'+b1.id,b1.data);
    prev=await read('overtime_approvals/'+b1.id);const b2=build(AMMAR,{minutes:10},prev);
    const d=JSON.parse(JSON.stringify(b2.data));d.edits[0].approvedMinutes=1;d.edits[0].by='ammar';
    await assertFails(setDoc(doc(as(AMMAR),'overtime_approvals',b2.id),d));
    await assertSucceeds(setDoc(doc(as(AMMAR),'overtime_approvals',b2.id),b2.data));});
  await t('a day that already has 20 history rows takes no 21st (raw write, the builder refuses it too)',async()=>{await reset();
    const row=i=>({status:'approved',approvedMinutes:1,by:'afnan',byName:'A',at:i});
    const old=build(AFNAN,{minutes:60}).data;const d19=Object.assign({},old,{edits:Array.from({length:19},(_,i)=>row(i+1))});
    await seed('overtime_approvals/'+ID,d19);
    const ok19=Object.assign({},old,{approvedMinutes:30,at:Date.now(),by:'mustafa',byName:'Manager One',edits:d19.edits.concat([{status:d19.status,approvedMinutes:d19.approvedMinutes,by:d19.by,byName:d19.byName,at:d19.at}])});
    await assertSucceeds(setDoc(doc(as(MUSTAFA),'overtime_approvals',ID),ok19));
    const d20=await read('overtime_approvals/'+ID);
    const over=Object.assign({},d20,{approvedMinutes:10,at:Date.now(),by:'mustafa',byName:'Manager One',edits:d20.edits.concat([{status:d20.status,approvedMinutes:d20.approvedMinutes,by:d20.by,byName:d20.byName,at:d20.at}])});
    await assertFails(setDoc(doc(as(MUSTAFA),'overtime_approvals',ID),over));});

  console.log('delete: owners only');
  for(const w of [AFNAN,AMMAR])
    await t(w.u+' (owner) removes an approval',async()=>{await reset();const b=await stored(MUSTAFA);await assertSucceeds(deleteDoc(doc(as(w),'overtime_approvals',b.id)));if(await read('overtime_approvals/'+b.id))throw new Error('still there');});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete an approval',async()=>{await reset();const b=await stored(AFNAN);await assertFails(deleteDoc(doc(as(w),'overtime_approvals',b.id)));});

  console.log('read: owners, managers (the HRM pages) and QA; nobody else');
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,QA])
    await t(w.u+' reads (get and the day-range list the app runs)',async()=>{await reset();const b=await stored(AFNAN);
      await assertSucceeds(getDoc(doc(as(w),'overtime_approvals',b.id)));
      const {query,where}=dep('firebase/firestore');
      await assertSucceeds(getDocs(query(collection(as(w),'overtime_approvals'),where('date','>=','2026-12-01'),where('date','<=','2026-12-31'))));});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot read',async()=>{await reset();const b=await stored(AFNAN);
      await assertFails(getDoc(doc(as(w),'overtime_approvals',b.id)));await assertFails(getDocs(collection(as(w),'overtime_approvals')));});

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{console.error('CRASH',e);process.exit(2);});

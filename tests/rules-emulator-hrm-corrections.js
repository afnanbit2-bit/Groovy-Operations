/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-corrections.js — Manual attendance correction (Dec 2026): the attendance_corrections rules, in the REAL Firestore emulator.

   attendance_corrections/{employeeId}_{YYYY-MM-DD}: an overlay on the K40 punches (which stay in RTDB). Created by afnan, ammar and mustafa (by EMAIL, never by
   role: Arfat shares Mustafa's role and gets none), changed only by an UPDATE that appends the OLD state to `edits` (and may touch only type, ops, dayStatus,
   reason, status, by, byName, at, edits), voided (not deleted) with a new reason, deleted only by an owner; read by owners, managers and QA. Every allowed
   write is built by the app's OWN hcorrBuild / hcorrVoidBuild (js/hrm-corrections.js), so the rule and the client that has to satisfy it are tested together.

   Not a *.test.js on purpose: it needs firebase-tools, the emulator and Java, and CI installs nothing, so tests/run.js must not pick it
   up. Run it by hand whenever those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-corr "node tests/rules-emulator-hrm-corrections.js"

   Environment: RULES_FILE=<path> tests a different ruleset (revert checks); T_ONLY=<regex> runs only the tests whose name matches;
   D_FAILFAST=1 stops at the first failure. The demo- project id keeps the emulator offline. All names are invented.
   This checks the rules FILE; what the Firebase Console has published is a separate question only the human can answer.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,deleteDoc,getDocs,collection,query,where}=dep('firebase/firestore');
const HC=require('../js/hrm-corrections.js');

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
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-corr',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  const EMP={_id:'e1',name:'Employee A',k40UserId:'101'};
  const DATE='2026-12-07',ID='e1_2026-12-07';
  const IN9={action:'add',from:'',time:'09:00',punchType:'in'},OUT17={action:'add',from:'',time:'17:00',punchType:'out'};
  const REASON='The machine was down all morning';
  // the app's own builder: {id,data,mode} for a person, a day, an input, a writer and (for a change) the stored document
  const build=(w,input,prev)=>{
    const b=HC.hcorrBuild(EMP,DATE,Object.assign({type:'add_punch',ops:[IN9],reason:REASON},input||{}),w.u,w.name,Date.now(),prev||null);
    if(b.error)throw new Error('builder: '+b.error);
    return b;
  };
  const TYPES={
    add_punch:{type:'add_punch',ops:[IN9]},
    fix_time:{type:'fix_time',ops:[{action:'replace',from:'10:30',time:'09:05',punchType:'in'}]},
    day_present:{type:'day_present',ops:[]},
    day_unpaid:{type:'day_unpaid',ops:[]}
  };
  const put=(w,b)=>setDoc(doc(as(w),'attendance_corrections',b.id),b.data);
  const stored=async(w,input)=>{const b=build(w||AFNAN,input);await seed('attendance_corrections/'+b.id,b.data);return b.data;};

  console.log('who may create (the app\'s own builder writes the document)');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' corrects a day: the document the app builds is accepted',async()=>{await reset();const b=build(w);await assertSucceeds(put(w,b));
      const d=await read('attendance_corrections/'+b.id);if(!d||d.by!==w.u||d.status!=='active')throw new Error('not stored as written');});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot correct a day',async()=>{await reset();const b=build(MUSTAFA);const d=Object.assign({},b.data,{by:w.u||'x'});
      await assertFails(setDoc(doc(as(w),'attendance_corrections',b.id),d));});
  for(const k of Object.keys(TYPES))
    await t('type '+k+' is accepted',async()=>{await reset();const b=build(AFNAN,TYPES[k]);await assertSucceeds(put(AFNAN,b));});
  await t('both an IN and an OUT in one correction is accepted',async()=>{await reset();await assertSucceeds(put(AFNAN,build(AFNAN,{ops:[IN9,OUT17]})));});
  await t('day_present with its times is accepted',async()=>{await reset();await assertSucceeds(put(AFNAN,build(AFNAN,{type:'day_present',ops:[IN9,OUT17]})));});

  console.log('the shape: exact keys, id, caller, time, type, ops, reason');
  const lie=(w,over,del,idOver)=>async()=>{await reset();const b=build(w);const d=Object.assign({},b.data,over||{});(del||[]).forEach(k=>delete d[k]);await assertFails(setDoc(doc(as(w),'attendance_corrections',idOver||b.id),d));};
  const lieT=(w,type,over)=>async()=>{await reset();const b=build(w,TYPES[type]);await assertFails(setDoc(doc(as(w),'attendance_corrections',b.id),Object.assign({},b.data,over)));};
  await t('an extra key is refused',lie(MUSTAFA,{extra:1}));
  for(const k of ['employeeId','employeeName','date','type','ops','dayStatus','reason','status','by','byName','at','edits'])
    await t('a missing key ('+k+') is refused',lie(MUSTAFA,{},[k]));
  await t('a type that is not on the list is refused',lie(MUSTAFA,{type:'overtime'}));
  await t('a dayStatus that does not belong to the type is refused (add_punch with present)',lie(MUSTAFA,{dayStatus:'present'}));
  await t('day_present stored with dayStatus none is refused',lieT(MUSTAFA,'day_present',{dayStatus:'none'}));
  await t('day_unpaid stored with dayStatus present is refused',lieT(MUSTAFA,'day_unpaid',{dayStatus:'present'}));
  await t('add_punch with no punch at all is refused',lie(MUSTAFA,{ops:[]}));
  await t('day_unpaid with a punch is refused',lieT(MUSTAFA,'day_unpaid',{ops:[IN9]}));
  await t('three punches are refused',lie(MUSTAFA,{ops:[IN9,OUT17,{action:'add',from:'',time:'18:00',punchType:'out'}]}));
  await t('two punches of the same kind are refused',lie(MUSTAFA,{ops:[IN9,{action:'add',from:'',time:'10:00',punchType:'in'}]}));
  await t('a time that is not HH:MM is refused (9:00, 24:00, 09:60)',async()=>{for(const time of ['9:00','24:00','09:60','09:00:00']){await lie(MUSTAFA,{ops:[Object.assign({},IN9,{time})]})();}});
  await t('a punchType that is not in / out is refused',lie(MUSTAFA,{ops:[Object.assign({},IN9,{punchType:'break'})]}));
  await t('add_punch with a replace action is refused',lie(MUSTAFA,{ops:[{action:'replace',from:'10:00',time:'09:00',punchType:'in'}]}));
  await t('fix_time with an add action is refused',lieT(MUSTAFA,'fix_time',{ops:[IN9]}));
  await t('fix_time without a valid from is refused',lieT(MUSTAFA,'fix_time',{ops:[{action:'replace',from:'',time:'09:05',punchType:'in'}]}));
  await t('an add with a from is refused',lie(MUSTAFA,{ops:[Object.assign({},IN9,{from:'08:00'})]}));
  await t('an op with an extra key is refused',lie(MUSTAFA,{ops:[Object.assign({},IN9,{x:1})]}));
  await t('ops that is not a list is refused',lie(MUSTAFA,{ops:'09:00'}));
  await t('a reason under 10 characters, over 300, only spaces, or not a string is refused',async()=>{
    for(const reason of ['too short','x'.repeat(301),' '.repeat(20),12345678901])await lie(MUSTAFA,{reason})();});
  await t('a reason of exactly 10 and exactly 300 characters is accepted',async()=>{await reset();
    await assertSucceeds(setDoc(doc(as(MUSTAFA),'attendance_corrections',ID),Object.assign({},build(MUSTAFA).data,{reason:'x'.repeat(10)})));
    await reset();await assertSucceeds(setDoc(doc(as(MUSTAFA),'attendance_corrections',ID),Object.assign({},build(MUSTAFA).data,{reason:'y'.repeat(300)})));});
  await t('a status other than active on create (void, or anything) is refused',async()=>{await lie(MUSTAFA,{status:'void'})();await lie(MUSTAFA,{status:'x'})();});
  await t('a non-empty edits on create is refused',lie(MUSTAFA,{edits:[{type:'add_punch'}]}));
  await t('a date that is not a day is refused',async()=>{await lie(MUSTAFA,{date:'2026-12-7'},[],'e1_2026-12-7')();});
  await t('a document id that is not employeeId_date is refused',async()=>{await reset();const b=build(MUSTAFA);await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections','e1_2026-12-08'),b.data));await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections','whatever'),b.data));});
  await t('by someone else (Mustafa writing as Afnan) is refused',lie(MUSTAFA,{by:'afnan'}));
  await t('by the full email instead of the username is refused',lie(MUSTAFA,{by:'mustafa@groovy.op'}));
  await t('an at far from the server clock (a day off, and a string) is refused',async()=>{await lie(MUSTAFA,{at:Date.now()-86400000})();await lie(MUSTAFA,{at:String(Date.now())})();});
  await t('an employeeName over 80 characters or a byName over 60 is refused',async()=>{await lie(MUSTAFA,{employeeName:'x'.repeat(81)})();await lie(MUSTAFA,{byName:'x'.repeat(61)})();});
  await t('an empty employeeId is refused',async()=>{await reset();const b=build(MUSTAFA);await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections','_2026-12-07'),Object.assign({},b.data,{employeeId:''})));});

  console.log('update: only by appending the old state to edits');
  const prevOf=async(w,input)=>{const d=await stored(w,input);return Object.assign({},d);};
  const upd=(w,prev,input)=>{const b=HC.hcorrBuild(EMP,DATE,Object.assign({type:'add_punch',ops:[OUT17],reason:'Changed: the out punch was missing too'},input||{}),w.u,w.name,Date.now(),prev);if(b.error)throw new Error('builder: '+b.error);return b;};
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' changes a correction: the builder\'s update (old state appended to edits) is accepted',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(w,prev);
      await assertSucceeds(setDoc(doc(as(w),'attendance_corrections',b.id),b.data));
      const d=await read('attendance_corrections/'+ID);if(d.edits.length!==1||d.edits[0].reason!==REASON||d.edits[0].by!=='afnan'||d.reason.indexOf('Changed')!==0)throw new Error('history not kept');});
  for(const w of [ARFAT,UMAIR,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot change a correction',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(MUSTAFA,prev);const d=Object.assign({},b.data,{by:w.u||'x'});
      await assertFails(setDoc(doc(as(w),'attendance_corrections',b.id),d));});
  await t('a change that does not append the old state is refused',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(MUSTAFA,prev);
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),Object.assign({},b.data,{edits:[]})));});
  await t('a change that appends a FALSE old state is refused',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(MUSTAFA,prev);
    const e=Object.assign({},b.data.edits[0],{reason:'something else entirely'});await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),Object.assign({},b.data,{edits:[e]})));});
  for(const [field,val] of [['ops',[IN9,OUT17]],['type','day_unpaid'],['dayStatus','present'],['status','void'],['by','ammar'],['byName','Someone Else'],['at',12345]])
    await t('a change whose appended old state has a false '+field+' is refused',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(MUSTAFA,prev);
      const e=Object.assign({},b.data.edits[0],{[field]:val});await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),Object.assign({},b.data,{edits:[e]})));});
  await t('a change whose appended old state has an extra key is refused',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(MUSTAFA,prev);
    const e=Object.assign({},b.data.edits[0],{note:'x'});await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),Object.assign({},b.data,{edits:[e]})));});
  await t('a change that rewrites or drops an earlier edit is refused',async()=>{await reset();const p1=await prevOf(AFNAN);const b1=upd(AFNAN,p1);await seed('attendance_corrections/'+b1.id,b1.data);
    const b2=upd(MUSTAFA,Object.assign({},b1.data),{reason:'Third change to this day, kept'});
    await assertSucceeds(setDoc(doc(as(MUSTAFA),'attendance_corrections',b2.id),b2.data));
    await reset();await seed('attendance_corrections/'+b1.id,b1.data);
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b2.id),Object.assign({},b2.data,{edits:[b2.data.edits[1]]})));
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b2.id),Object.assign({},b2.data,{edits:[Object.assign({},b2.data.edits[0],{reason:'rewritten history'}),b2.data.edits[1]]})));});
  await t('a change that appends two entries at once is refused',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(MUSTAFA,prev);
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),Object.assign({},b.data,{edits:b.data.edits.concat(b.data.edits)})));});
  await t('a change that moves the person, the day or the name is refused',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(MUSTAFA,prev);
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),Object.assign({},b.data,{employeeName:'Someone Else'})));
    await reset();await seed('attendance_corrections/'+ID,prev);
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',ID),Object.assign({},b.data,{date:'2026-12-08'})));});
  await t('a change to a reason under 10 characters, or to an invalid shape, is refused',async()=>{await reset();const prev=await prevOf(AFNAN);const b=upd(MUSTAFA,prev);
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),Object.assign({},b.data,{reason:'short'})));
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),Object.assign({},b.data,{type:'day_unpaid'})));});
  await t('updateDoc with only a status field (no history) is refused',async()=>{await reset();await prevOf(AFNAN);
    await assertFails(updateDoc(doc(as(MUSTAFA),'attendance_corrections',ID),{status:'void'}));});
  await t('an edit made 20 times over is refused (history is capped at 19 kept states)',async()=>{await reset();const prev=await prevOf(AFNAN);
    const full=Object.assign({},prev,{edits:Array.from({length:19},()=>({type:'add_punch',ops:prev.ops,dayStatus:'none',reason:REASON,status:'active',by:'afnan',byName:'AFNAN',at:1}))});
    await reset();await seed('attendance_corrections/'+ID,full);
    const b=HC.hcorrBuild(EMP,DATE,{type:'add_punch',ops:[OUT17],reason:'One change too many for one day'},'mustafa','MUSTAFA',Date.now(),full);
    if(!b.error)throw new Error('builder should refuse');
    const d=Object.assign({},full,{type:'add_punch',ops:[OUT17],reason:'One change too many for one day',by:'mustafa',byName:'MUSTAFA',at:Date.now(),edits:full.edits.concat([{type:'add_punch',ops:full.ops,dayStatus:'none',reason:full.reason,status:'active',by:full.by,byName:full.byName,at:full.at}])});
    await assertFails(setDoc(doc(as(MUSTAFA),'attendance_corrections',ID),d));});

  console.log('void: a status change plus a new reason, old state kept');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' voids a correction (the builder\'s void)',async()=>{await reset();const prev=await prevOf(AFNAN);
      const v=HC.hcorrVoidBuild(prev,'Voided: the punches came in late',w.u,w.name,Date.now());if(v.error)throw new Error(v.error);
      await assertSucceeds(setDoc(doc(as(w),'attendance_corrections',v.id),v.data));
      const d=await read('attendance_corrections/'+ID);if(d.status!=='void'||d.edits.length!==1||d.edits[0].status!=='active')throw new Error('not voided with history');});
  await t('a voided correction can be corrected again (re-activated, history grows)',async()=>{await reset();const prev=await prevOf(AFNAN);
    const v=HC.hcorrVoidBuild(prev,'Voided: the punches came in late',AFNAN.u,AFNAN.name,Date.now());await seed('attendance_corrections/'+v.id,v.data);
    const b=upd(MUSTAFA,Object.assign({},v.data));await assertSucceeds(setDoc(doc(as(MUSTAFA),'attendance_corrections',b.id),b.data));
    const d=await read('attendance_corrections/'+ID);if(d.status!=='active'||d.edits.length!==2)throw new Error('not re-activated');});

  console.log('delete: owners only');
  for(const w of [AFNAN,AMMAR])
    await t(w.u+' (owner) deletes a correction',async()=>{await reset();await stored(MUSTAFA);await assertSucceeds(deleteDoc(doc(as(w),'attendance_corrections',ID)));if(await read('attendance_corrections/'+ID))throw new Error('still there');});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete a correction',async()=>{await reset();await stored(AFNAN);await assertFails(deleteDoc(doc(as(w),'attendance_corrections',ID)));});

  console.log('read: owners, managers (the HRM pages) and QA; nobody else');
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,QA])
    await t(w.u+' reads (get and the day-range list the app runs)',async()=>{await reset();await stored(AFNAN);
      await assertSucceeds(getDoc(doc(as(w),'attendance_corrections',ID)));
      await assertSucceeds(getDocs(query(collection(as(w),'attendance_corrections'),where('date','>=','2026-12-01'),where('date','<=','2026-12-31'))));});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot read',async()=>{await reset();await stored(AFNAN);
      await assertFails(getDoc(doc(as(w),'attendance_corrections',ID)));await assertFails(getDocs(collection(as(w),'attendance_corrections')));});
  await t('the rules do not open anything else: a write to attendance_excuses by this path is still its own rule (create-only)',async()=>{await reset();
    await assertFails(setDoc(doc(as(AFNAN),'attendance_excuses','e1_2026-12-07_early'),{employeeId:'e1'}));});

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{console.error('CRASH',e);process.exit(2);});

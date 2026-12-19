/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-leave.js — Leave management (Dec 2026): the leave_requests rules, in the REAL Firestore emulator.

   leave_requests/{auto id}: created by afnan, ammar and mustafa (by EMAIL, never by role: Arfat shares Mustafa's role and gets none) in a fixed shape (pending, rev 1,
   no decision, empty history, days == dates.size() or 0.5); decided only by an UPDATE that touches status / decidedBy / decidedByName / decidedAt / note / rev / edits, moves
   pending -> approved | rejected | cancelled or approved -> cancelled, appends the OLD state to `edits` and raises rev by 1; reject and cancel need a note; NOBODY approves their own
   request; a worker reads only their own; deleted only by an owner. Every allowed write is built by the app's OWN hleaveBuild / hleaveDecideBuild (js/hrm-leave.js).

   Not a *.test.js on purpose (needs firebase-tools, the emulator and Java; CI installs nothing). Run by hand whenever those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-leave "node tests/rules-emulator-hrm-leave.js"

   Environment: RULES_FILE=<path> tests a different ruleset (revert checks); T_ONLY=<regex> runs only the tests whose name matches; D_FAILFAST=1 stops at the first failure.
   The demo- project id keeps the emulator offline. All names are invented. This checks the rules FILE; what the Firebase Console has published is a separate question.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,deleteDoc,collection,query,where}=dep('firebase/firestore');
const HL=require('../js/hrm-leave.js');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op',u,name:u.toUpperCase()});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),ARFAT=P('arfat'),UMAIR=P('umair'),WORKER=P('emp-a'),OTHER=P('emp-b');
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
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-leave',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  // the employee the leave is for: username emp-a (the WORKER). An employees document is needed for the self-approval check.
  const EMP={_id:'e1',name:'Employee A',username:'emp-a'};
  const seedEmp=()=>seed('employees/e1',{name:'Employee A',username:'emp-a',status:'active'});
  const POLICY={leaveActive:true,leaveDaysAnnual:14,leaveDaysCasual:10,leaveDaysSick:8};
  const POL=HL.hleavePolicy(POLICY);
  const NOHOL=()=>'';
  const INPUT={type:'annual',from:'2026-12-14',to:'2026-12-16',reason:'Family wedding out of town'};   // Mon 14 to Wed 16 Dec 2026: 3 days
  const build=(w,input,o)=>{
    const b=HL.hleaveBuild(Object.assign({},EMP),Object.assign({},INPUT,input||{}),w.u,w.name,Date.now(),Object.assign({policy:POL,holidayOf:NOHOL,today:'2026-12-10',requests:[]},o||{}));
    if(b.error)throw new Error('builder: '+b.error);
    return b.data;
  };
  const put=(w,data,id)=>setDoc(doc(as(w),'leave_requests',id||'r1'),data);
  const stored=async(data,id)=>{await seedEmp();await seed('leave_requests/'+(id||'r1'),data);return Object.assign({_id:id||'r1'},data);};
  const decide=(w,prev,action,note,o)=>{
    const b=HL.hleaveDecideBuild(prev,action,note===undefined?'Not enough cover that week':note,w.u,w.name,Date.now(),Object.assign({emp:EMP,policy:POL,requests:[prev]},o||{}));
    if(b.error)throw new Error('builder: '+b.error);
    return b.data;
  };

  console.log('who may create (the app\'s own builder writes the document)');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' enters leave: the document the app builds is accepted',async()=>{await reset();await seedEmp();const d=build(w);await assertSucceeds(put(w,d));const s=await read('leave_requests/r1');if(!s||s.status!=='pending'||s.rev!==1)throw new Error('not stored as written');});
  for(const w of [ARFAT,UMAIR,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot enter leave',async()=>{await reset();await seedEmp();const d=Object.assign({},build(MUSTAFA),{requestedBy:w.u||'x'});await assertFails(put(w,d));});
  for(const ty of ['annual','casual','sick','unpaid'])
    await t('type '+ty+' is accepted',async()=>{await reset();await seedEmp();await assertSucceeds(put(AFNAN,build(AFNAN,{type:ty})));});
  await t('a half day is accepted (one day, days 0.5)',async()=>{await reset();await assertSucceeds(put(AFNAN,build(AFNAN,{from:'2026-12-14',to:'2026-12-14',halfDay:true})));});
  // Console compile fix (18 Dec 2026): the days check is d.days == (d.halfDay ? 0.5 : float(d.dates.size())) -- both branches float, the Console refuses int vs float.
  await t('a one-day full leave (days 1) is accepted after the float() fix',async()=>{await reset();await assertSucceeds(put(AFNAN,build(AFNAN,{from:'2026-12-14',to:'2026-12-14'})));});
  await t('a half day with days 1 is refused (halfDay true needs exactly 0.5)',async()=>{await reset();await seedEmp();const d=Object.assign({},build(AFNAN,{from:'2026-12-14',to:'2026-12-14',halfDay:true}),{days:1});await assertFails(put(AFNAN,d));});

  console.log('the shape');
  const lie=(over,del)=>async()=>{await reset();await seedEmp();const d=Object.assign({},build(MUSTAFA),over||{});(del||[]).forEach(k=>delete d[k]);await assertFails(put(MUSTAFA,d));};
  await t('an extra key is refused',lie({extra:1}));
  for(const k of ['employeeId','employeeName','employeeUsername','type','from','to','halfDay','days','dates','reason','status','requestedBy','requestedByName','onBehalf','createdAt','decidedBy','decidedByName','decidedAt','note','rev','edits'])
    await t('a missing key ('+k+') is refused',lie({},[k]));
  await t('a type that is not on the list is refused',lie({type:'maternity'}));
  await t('from after to is refused',lie({from:'2026-12-17'}));
  await t('a date that is not a day is refused',lie({from:'2026-12-1'}));
  await t('days that do not match the counted dates is refused (days 5 for 3 dates)',lie({days:5}));
  await t('days 0.5 on a full day is refused',lie({days:0.5}));
  await t('a half day over two days is refused',lie({halfDay:true,days:0.5}));
  await t('a half day with days 1 (the int the compiler-typed ternary compares) is refused',lie({from:'2026-12-14',to:'2026-12-14',dates:['2026-12-14'],halfDay:true,days:1}));
  await t('a one-day full day with days 1 is accepted, with days 0.5 refused (the half-day ternary branches are unchanged)',async()=>{await reset();await seedEmp();await assertSucceeds(put(AFNAN,build(AFNAN,{from:'2026-12-14',to:'2026-12-14',dates:['2026-12-14'],halfDay:false,days:1})));await lie({from:'2026-12-14',to:'2026-12-14',dates:['2026-12-14'],halfDay:false,days:0.5})();});
  await t('no dates is refused',lie({dates:[],days:0}));
  await t('more than 60 dates is refused',async()=>{const dates=[];for(let i=0;i<61;i++)dates.push('2026-12-14');await lie({dates,days:61,to:'2027-02-28'})();});
  await t('dates outside from..to is refused',lie({dates:['2026-12-13','2026-12-15','2026-12-16'],days:3}));
  await t('a reason under 5 characters, over 300, only spaces, or not a string is refused',async()=>{for(const reason of ['abcd','x'.repeat(301),' '.repeat(10),123456])await lie({reason})();});
  await t('a status other than pending on create (approved) is refused',lie({status:'approved'}));
  await t('a decision filled in on create is refused',async()=>{await lie({decidedBy:'afnan'})();await lie({note:'pre-approved'})();await lie({decidedAt:5})();});
  await t('rev other than 1, or a non-empty history, on create is refused',async()=>{await lie({rev:2})();await lie({edits:[{status:'pending'}]})();});
  await t('requestedBy someone else (Mustafa writing as Afnan) is refused',lie({requestedBy:'afnan'}));
  await t('a createdAt far from the server clock is refused',lie({createdAt:Date.now()-86400000}));
  await t('an employeeName over 80 characters or a requestedByName over 60 is refused',async()=>{await lie({employeeName:'x'.repeat(81)})();await lie({requestedByName:'x'.repeat(61)})();});

  console.log('decisions: approve');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' approves a pending request (employee is someone else): accepted, history appended',async()=>{await reset();const p=await stored(build(AFNAN));const d=decide(w,p,'approve','');
      await assertSucceeds(put(w,d));const s=await read('leave_requests/r1');if(s.status!=='approved'||s.rev!==2||s.edits.length!==1||s.edits[0].status!=='pending')throw new Error('history not kept');});
  for(const w of [ARFAT,UMAIR,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot decide a request',async()=>{await reset();const p=await stored(build(AFNAN));const d=Object.assign({},decide(AFNAN,p,'approve',''),{decidedBy:w.u||'x'});await assertFails(put(w,d));});
  await t('the EMPLOYEE cannot approve their own request: employeeUsername equal to the approver is refused',async()=>{await reset();
    const own=Object.assign(build(AFNAN),{employeeUsername:'afnan'});const p=await stored(own);
    const b=HL.hleaveDecideBuild(p,'approve','','mustafa','M',Date.now(),{emp:{username:'x'},policy:POL,requests:[p]});if(b.error)throw new Error(b.error);
    await assertFails(put(AFNAN,Object.assign({},b.data,{decidedBy:'afnan'})));});
  await t('the rules read the employees document too: a request whose stored employeeUsername was forged is still not approvable by the real employee (mustafa as employee)',async()=>{await reset();
    await seed('employees/e1',{name:'Employee A',username:'mustafa',status:'active'});const d0=build(AFNAN);await seed('leave_requests/r1',d0);
    const p=Object.assign({_id:'r1'},d0);const b=HL.hleaveDecideBuild(p,'approve','','mustafa','M',Date.now(),{emp:{username:'x'},policy:POL,requests:[p]});if(b.error)throw new Error(b.error);
    await assertFails(put(MUSTAFA,b.data));});
  await t('a reject of your own request is allowed (it is not an approval)',async()=>{await reset();const own=Object.assign(build(AFNAN),{employeeUsername:'afnan'});const p=await stored(own);
    const b=HL.hleaveDecideBuild(p,'reject','Entered by mistake today','afnan','A',Date.now(),{emp:{username:'x'},policy:POL,requests:[p]});if(b.error)throw new Error(b.error);
    await assertSucceeds(put(AFNAN,b.data));});

  console.log('decisions: reject and cancel need a note; the order of states');
  await t('reject with a note of 10 characters is accepted, with 9 is refused (rules)',async()=>{await reset();const p=await stored(build(AFNAN));
    const d=decide(AMMAR,p,'reject','x'.repeat(10));await assertSucceeds(put(AMMAR,d));
    await reset();const p2=await stored(build(AFNAN));const d2=Object.assign({},decide(AMMAR,p2,'reject','x'.repeat(10)),{note:'x'.repeat(9)});await assertFails(put(AMMAR,d2));});
  await t('reject with no note (rules) is refused',async()=>{await reset();const p=await stored(build(AFNAN));await assertFails(put(AMMAR,Object.assign({},decide(AMMAR,p,'reject','x'.repeat(10)),{note:''})));});
  await t('cancel a pending request with a note is accepted',async()=>{await reset();const p=await stored(build(AFNAN));await assertSucceeds(put(MUSTAFA,decide(MUSTAFA,p,'cancel','Person is no longer travelling')));});
  await t('cancel an approved request with a note is accepted (two history entries kept)',async()=>{await reset();const p=await stored(build(AFNAN));const a=decide(AMMAR,p,'approve','');await assertSucceeds(put(AMMAR,a));
    const ap=Object.assign({_id:'r1'},a);await assertSucceeds(put(MUSTAFA,decide(MUSTAFA,ap,'cancel','Leave was called off by the manager')));const s=await read('leave_requests/r1');if(s.edits.length!==2||s.rev!==3)throw new Error('history');});
  await t('a rejected request cannot be changed again (final)',async()=>{await reset();const p=await stored(build(AFNAN));const r=decide(AMMAR,p,'reject','Not enough cover that week');await seed('leave_requests/r1',r);
    const fake=Object.assign({},r,{status:'approved',decidedBy:'mustafa',decidedByName:'M',decidedAt:Date.now(),rev:3,edits:r.edits.concat([{status:r.status,decidedBy:r.decidedBy,decidedByName:r.decidedByName,decidedAt:r.decidedAt,note:r.note,rev:r.rev}])});
    await assertFails(put(MUSTAFA,fake));});
  await t('a cancelled request cannot be approved (final)',async()=>{await reset();const p=await stored(build(AFNAN));const r=decide(AMMAR,p,'cancel','Person is no longer travelling');await seed('leave_requests/r1',r);
    const fake=Object.assign({},r,{status:'approved',note:'',decidedBy:'mustafa',decidedByName:'M',decidedAt:Date.now(),rev:3,edits:r.edits.concat([{status:r.status,decidedBy:r.decidedBy,decidedByName:r.decidedByName,decidedAt:r.decidedAt,note:r.note,rev:r.rev}])});
    await assertFails(put(MUSTAFA,fake));});
  await t('an approved request cannot go back to pending or be rejected',async()=>{await reset();const p=await stored(build(AFNAN));const a=decide(AMMAR,p,'approve','');await seed('leave_requests/r1',a);
    for(const st of ['pending','rejected']){const fake=Object.assign({},a,{status:st,note:'x'.repeat(12),decidedBy:'mustafa',decidedByName:'M',decidedAt:Date.now(),rev:3,edits:a.edits.concat([{status:a.status,decidedBy:a.decidedBy,decidedByName:a.decidedByName,decidedAt:a.decidedAt,note:a.note,rev:a.rev}])});await assertFails(put(MUSTAFA,fake));}});

  console.log('decisions: the history is append-only and nothing else can change');
  await t('a decision that does not append the old state is refused',async()=>{await reset();const p=await stored(build(AFNAN));await assertFails(put(AMMAR,Object.assign({},decide(AMMAR,p,'approve',''),{edits:[]})));});
  await t('a decision that appends a FALSE old state is refused',async()=>{await reset();const p=await stored(build(AFNAN));const d=decide(AMMAR,p,'approve','');
    await assertFails(put(AMMAR,Object.assign({},d,{edits:[Object.assign({},d.edits[0],{status:'approved'})]})));});
  await t('a decision whose rev does not go up by 1 is refused',async()=>{await reset();const p=await stored(build(AFNAN));await assertFails(put(AMMAR,Object.assign({},decide(AMMAR,p,'approve',''),{rev:5})));});
  await t('a decision by someone else\'s name (Mustafa writing as Afnan) is refused',async()=>{await reset();const p=await stored(build(AFNAN));await assertFails(put(MUSTAFA,Object.assign({},decide(MUSTAFA,p,'approve',''),{decidedBy:'afnan'})));});
  for(const [field,val] of [['type','sick'],['from','2026-12-15'],['to','2026-12-18'],['days',2],['dates',['2026-12-14','2026-12-15']],['reason','A different reason entirely'],['employeeId','e2'],['employeeUsername','someone'],['requestedBy','ammar'],['createdAt',12345],['onBehalf',false],['halfDay',true]])
    await t('a decision that also changes '+field+' is refused',async()=>{await reset();const p=await stored(build(AFNAN));await assertFails(put(AMMAR,Object.assign({},decide(AMMAR,p,'approve',''),{[field]:val})));});
  await t('a decidedAt far from the server clock is refused',async()=>{await reset();const p=await stored(build(AFNAN));await assertFails(put(AMMAR,Object.assign({},decide(AMMAR,p,'approve',''),{decidedAt:Date.now()-86400000})));});

  console.log('read and delete');
  await t('owners and managers read every request',async()=>{await reset();await stored(build(AFNAN));for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])await assertSucceeds(getDoc(doc(as(w),'leave_requests','r1')));});
  await t('the employee reads their OWN request, by id and by a query on employeeUsername',async()=>{await reset();await stored(build(AFNAN));
    await assertSucceeds(getDoc(doc(as(WORKER),'leave_requests','r1')));
    await assertSucceeds(getDocs(query(collection(as(WORKER),'leave_requests'),where('employeeUsername','==','emp-a'))));});
  await t('another worker cannot read it, and a broad list is refused',async()=>{await reset();await stored(build(AFNAN));
    await assertFails(getDoc(doc(as(OTHER),'leave_requests','r1')));
    await assertFails(getDocs(collection(as(OTHER),'leave_requests')));
    await assertFails(getDocs(query(collection(as(OTHER),'leave_requests'),where('employeeUsername','==','emp-a'))));});
  await t('a signed-out visitor cannot read',async()=>{await reset();await stored(build(AFNAN));await assertFails(getDoc(doc(as('anon'),'leave_requests','r1')));});
  await t('QA reads (isQaRead)',async()=>{await reset();await stored(build(AFNAN));await assertSucceeds(getDoc(doc(as(QA),'leave_requests','r1')));});
  await t('a worker cannot write a request of their own (create, or approve it)',async()=>{await reset();await seedEmp();await assertFails(put(WORKER,Object.assign({},build(AFNAN),{requestedBy:'emp-a'})));
    const p=await stored(build(AFNAN));await assertFails(put(WORKER,Object.assign({},decide(AMMAR,p,'approve',''),{decidedBy:'emp-a'})));});
  await t('only an owner deletes a request',async()=>{await reset();await stored(build(AFNAN));await assertFails(deleteDoc(doc(as(MUSTAFA),'leave_requests','r1')));await assertFails(deleteDoc(doc(as(WORKER),'leave_requests','r1')));
    await assertSucceeds(deleteDoc(doc(as(AFNAN),'leave_requests','r1')));});

  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

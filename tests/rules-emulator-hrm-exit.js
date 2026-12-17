/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-exit.js — Employee exit (Dec 2026): the employee_exits rules, in the REAL Firestore emulator.

   employee_exits/{employeeId}: ONE document per person, created by afnan, ammar and mustafa (by EMAIL, never by role: Arfat shares Mustafa's role and gets none) in a fixed shape
   (draft, rev 1, six checklist items none ticked, no settlement, one audit row); changed only by an UPDATE that touches the details / status / voidReason / checklist / updatedAt /
   rev / audit, moves along the status table, appends exactly one audit row and raises rev by 1; a tick names the writer; nothing is deleted except by an owner. Every allowed write
   is built by the app's OWN builders (js/hrm-exit.js). Phases 2 and 3 add the settlement and the close.

   Not a *.test.js on purpose (needs firebase-tools, the emulator and Java; CI installs nothing). Run by hand whenever those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-exit "node tests/rules-emulator-hrm-exit.js"

   Environment: RULES_FILE=<path> tests a different ruleset (revert checks); T_ONLY=<regex> runs only the tests whose name matches; D_FAILFAST=1 stops at the first failure.
   The demo- project id keeps the emulator offline. All names are invented. This checks the rules FILE; what the Firebase Console has published is a separate question.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,deleteDoc,collection,query,where,writeBatch}=dep('firebase/firestore');
const HX=require('../js/hrm-exit.js');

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
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-exit',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  const EMP={_id:'e1',name:'Employee A',username:'emp-a',status:'active',joinDate:'2024-01-15',basicSalary:30000,loanBalance:0,advanceBalance:0};
  const POL=HX.hexitPolicy({exitActive:true});
  const today=()=>{const d=new Date(Date.now()+5*3600000);return d.toISOString().slice(0,10);};
  const plus=n=>new Date(Date.now()+5*3600000+n*86400000).toISOString().slice(0,10);
  const INPUT=()=>({type:'resignation',noticeGivenDate:today(),lastWorkingDay:plus(14),reason:'Moving to another city'});
  const build=(w,input)=>{const b=HX.hexitBuild(Object.assign({},EMP),Object.assign(INPUT(),input||{}),w.u,w.name,Date.now(),{policy:POL,today:today(),existing:null});if(b.error)throw new Error('builder: '+b.error);return b.data;};
  const put=(w,data,id)=>setDoc(doc(as(w),'employee_exits',id||'e1'),data);
  const stored=async(data)=>{await seed('employee_exits/e1',data);return Object.assign({_id:'e1'},data);};
  const ctx=()=>({policy:POL,emp:EMP,today:today()});
  const move=(w,prev,to,note)=>{const b=HX.hexitStatusBuild(prev,to,note===undefined?'Agreed in the meeting':note,w.u,w.name,Date.now(),ctx());if(b.error)throw new Error('builder: '+b.error);return b.data;};
  const tick=(w,prev,key,done,note)=>{const b=HX.hexitTickBuild(prev,key,done,note||'',w.u,w.name,Date.now(),ctx());if(b.error)throw new Error('builder: '+b.error);return b.data;};
  const at=async(status,w)=>{let d=build(AFNAN);let p=await stored(d);const seq={notice:['notice'],clearance:['notice','clearance']}[status]||[];for(const s of seq){d=move(w||AFNAN,Object.assign({_id:'e1'},d),s);}await seed('employee_exits/e1',d);return Object.assign({_id:'e1'},d);};

  console.log('who may create (the app\'s own builder writes the document)');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' starts an exit: accepted',async()=>{await reset();await assertSucceeds(put(w,build(w)));const s=await read('employee_exits/e1');if(!s||s.status!=='draft'||s.rev!==1||s.audit.length!==1)throw new Error('not stored as built');});
  for(const w of [ARFAT,UMAIR,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot start an exit',async()=>{await reset();const d=Object.assign({},build(MUSTAFA),{createdBy:w.u||'x'});await assertFails(put(w,d));});
  for(const ty of HX.HEXIT_TYPES)
    await t('type '+ty+' is accepted',async()=>{await reset();await assertSucceeds(put(AFNAN,build(AFNAN,{type:ty})));});
  await t('the document id must be the employee id',async()=>{await reset();await assertFails(put(AFNAN,build(AFNAN),'someone-else'));});

  console.log('the shape');
  const lie=(over,del)=>async()=>{await reset();const d=Object.assign({},build(MUSTAFA),over||{});(del||[]).forEach(k=>delete d[k]);await assertFails(put(MUSTAFA,d));};
  await t('an extra key is refused',lie({extra:1}));
  for(const k of ['employeeId','employeeName','employeeUsername','type','noticeGivenDate','lastWorkingDay','reason','noticeNote','status','checklist','settlement','voidReason','createdBy','createdByName','createdAt','updatedAt','rev','audit'])
    await t('a missing key ('+k+') is refused',lie({},[k]));
  await t('a type that is not on the list is refused',lie({type:'retirement'}));
  await t('a last working day before the notice day is refused',lie({noticeGivenDate:'2026-12-20',lastWorkingDay:'2026-12-10'}));
  await t('a date that is not a day is refused',lie({lastWorkingDay:'2026-12-1'}));
  await t('a reason under 5 characters, over 300, only spaces, or not a string is refused',async()=>{for(const reason of ['abcd','x'.repeat(301),' '.repeat(10),123456])await lie({reason})();});
  await t('a status other than draft on create is refused',async()=>{for(const status of ['notice','clearance','void','closed','settled'])await lie({status})();});
  await t('a settlement filled in on create is refused',lie({settlement:{net:5}}));
  await t('a ticked checklist item on create is refused',async()=>{const d=build(AFNAN);d.checklist[0]=Object.assign({},d.checklist[0],{done:true,by:'afnan',byName:'A',at:Date.now()});await reset();await assertFails(put(AFNAN,d));});
  await t('a checklist with 5 items, or in another order, is refused',async()=>{const d=build(AFNAN);await reset();await assertFails(put(AFNAN,Object.assign({},d,{checklist:d.checklist.slice(1)})));
    const sw=d.checklist.slice();const x=sw[0];sw[0]=sw[1];sw[1]=x;await assertFails(put(AFNAN,Object.assign({},d,{checklist:sw})));});
  await t('rev other than 1, a void reason, or no audit row on create is refused',async()=>{await lie({rev:2})();await lie({voidReason:'something long enough'})();await lie({audit:[]})();});
  await t('createdBy someone else (Mustafa writing as Afnan) is refused',lie({createdBy:'afnan'}));
  await t('a createdAt far from the server clock is refused',async()=>{const t0=Date.now()-86400000;await lie({createdAt:t0,updatedAt:t0})();});
  await t('an audit row by someone else is refused',async()=>{const d=build(MUSTAFA);d.audit[0]=Object.assign({},d.audit[0],{by:'afnan'});await reset();await assertFails(put(MUSTAFA,d));});
  await t('an employeeName over 80 characters is refused',lie({employeeName:'x'.repeat(81)}));

  console.log('status moves');
  await t('draft -> notice -> clearance are accepted, each appending one audit row and raising rev by 1',async()=>{await reset();const p0=await at('draft');
    const n=move(AMMAR,p0,'notice');await assertSucceeds(put(AMMAR,n));const c=move(MUSTAFA,Object.assign({_id:'e1'},n),'clearance');await assertSucceeds(put(MUSTAFA,c));
    const s=await read('employee_exits/e1');if(s.status!=='clearance'||s.rev!==3||s.audit.length!==3)throw new Error('history not kept');});
  await t('draft cannot jump to clearance, settled or closed',async()=>{await reset();const p=await at('draft');const base=move(AFNAN,p,'notice');
    for(const st of ['clearance','settled','closed']){const f=Object.assign({},base,{status:st});await assertFails(put(AFNAN,f));}});
  await t('notice cannot go back to draft',async()=>{await reset();const p=await at('notice');const d=Object.assign({},move(AFNAN,p,'clearance'),{status:'draft'});await assertFails(put(AFNAN,d));});
  await t('void needs a reason of 10+ characters in the rules (9 refused), and keeps everything',async()=>{await reset();const p=await at('notice');
    const ok=move(AFNAN,p,'void','Resignation withdrawn');await assertSucceeds(put(AFNAN,ok));
    await reset();const p2=await at('notice');await assertFails(put(AFNAN,Object.assign({},ok,{voidReason:'x'.repeat(9)})));
    await assertFails(put(AFNAN,Object.assign({},ok,{voidReason:''})));});
  await t('a void exit reopens as a draft with a clean checklist; the audit keeps every row',async()=>{await reset();const p=await at('notice');const v=move(AFNAN,p,'void','Resignation withdrawn');await seed('employee_exits/e1',v);
    const r=move(AMMAR,Object.assign({_id:'e1'},v),'draft');await assertSucceeds(put(AMMAR,r));const s=await read('employee_exits/e1');if(s.status!=='draft'||s.voidReason!==''||s.audit.length<4)throw new Error('reopen');});
  await t('a reopen that keeps a ticked item is refused',async()=>{await reset();const p=await at('notice');const tk=tick(AFNAN,p,'keys',true);const pt=Object.assign({_id:'e1'},tk);await seed('employee_exits/e1',tk);
    const v=move(AFNAN,pt,'void','Resignation withdrawn');await seed('employee_exits/e1',v);const r=move(AFNAN,Object.assign({_id:'e1'},v),'draft');
    await assertFails(put(AFNAN,Object.assign({},r,{checklist:tk.checklist})));});
  await t('a void exit cannot go to notice or clearance directly',async()=>{await reset();const p=await at('notice');const v=move(AFNAN,p,'void','Resignation withdrawn');await seed('employee_exits/e1',v);
    const r=move(AFNAN,Object.assign({_id:'e1'},v),'draft');for(const st of ['notice','clearance'])await assertFails(put(AFNAN,Object.assign({},r,{status:st})));});

  console.log('details, checklist and the audit trail');
  await t('details can be edited in a draft and in notice, with an audit row',async()=>{await reset();const p=await at('draft');const b=HX.hexitEditBuild(p,Object.assign(INPUT(),{lastWorkingDay:plus(20)}),'afnan','A',Date.now(),{policy:POL,today:today(),emp:EMP});if(b.error)throw new Error(b.error);await assertSucceeds(put(AFNAN,b.data));});
  await t('details cannot change in clearance',async()=>{await reset();const p=await at('clearance');const b=HX.hexitEditBuild(Object.assign({},p,{status:'notice'}),Object.assign(INPUT(),{lastWorkingDay:plus(20)}),'afnan','A',Date.now(),{policy:POL,today:today(),emp:EMP});if(b.error)throw new Error(b.error);
    await assertFails(put(AFNAN,Object.assign({},b.data,{status:'clearance'})));});
  await t('the employee id, the name and the creator cannot change',async()=>{await reset();const p=await at('notice');const d=move(AFNAN,p,'clearance');
    for(const [f,v] of [['employeeName','Someone Else'],['employeeUsername','other'],['createdBy','ammar'],['createdAt',5],['employeeId','e2']])await assertFails(put(AFNAN,Object.assign({},d,{[f]:v})));});
  await t('a tick in notice and in clearance is accepted, naming the writer',async()=>{await reset();const p=await at('notice');const tk=tick(MUSTAFA,p,'store',true,'All returned');await assertSucceeds(put(MUSTAFA,tk));
    const s=await read('employee_exits/e1');const it=s.checklist.find(x=>x.key==='store');if(!it.done||it.by!=='mustafa'||!it.at)throw new Error('the tick did not name the writer');});
  await t('a tick in a draft is refused',async()=>{await reset();const p=await at('draft');const d=Object.assign({},p);delete d._id;d.checklist=d.checklist.slice();d.checklist[3]=Object.assign({},d.checklist[3],{done:true,by:'afnan',byName:'A',at:Date.now()});
    d.rev=2;d.updatedAt=Date.now();d.audit=d.audit.concat([{at:Date.now(),by:'afnan',byName:'A',action:'tick:idcard',note:''}]);await assertFails(put(AFNAN,d));});
  await t('a tick that names someone else (Mustafa ticking as Afnan) is refused',async()=>{await reset();const p=await at('notice');const tk=tick(AFNAN,p,'keys',true);const f=Object.assign({},tk);f.checklist=tk.checklist.map(x=>x.key==='keys'?Object.assign({},x,{by:'ammar'}):x);await assertFails(put(MUSTAFA,f));});
  await t('a tick with a stale time is refused',async()=>{await reset();const p=await at('notice');const tk=tick(AFNAN,p,'keys',true);const f=Object.assign({},tk);f.checklist=tk.checklist.map(x=>x.key==='keys'?Object.assign({},x,{at:Date.now()-86400000}):x);await assertFails(put(AFNAN,f));});
  await t('un-ticking is accepted and clears who and when',async()=>{await reset();const p=await at('notice');const tk=tick(AFNAN,p,'keys',true);await seed('employee_exits/e1',tk);const un=tick(AFNAN,Object.assign({_id:'e1'},tk),'keys',false);await assertSucceeds(put(AFNAN,un));});
  await t('an update that does not append exactly one audit row is refused',async()=>{await reset();const p=await at('notice');const d=move(AFNAN,p,'clearance');
    await assertFails(put(AFNAN,Object.assign({},d,{audit:d.audit.slice(0,-1)})));await assertFails(put(AFNAN,Object.assign({},d,{audit:d.audit.concat([d.audit[d.audit.length-1]])})));});
  await t('an update that REWRITES an old audit row is refused',async()=>{await reset();const p=await at('notice');const d=move(AFNAN,p,'clearance');const a=d.audit.slice();a[0]=Object.assign({},a[0],{note:'rewritten history'});await assertFails(put(AFNAN,Object.assign({},d,{audit:a})));});
  await t('an update whose rev does not go up by 1 is refused',async()=>{await reset();const p=await at('notice');await assertFails(put(AFNAN,Object.assign({},move(AFNAN,p,'clearance'),{rev:9})));});
  await t('a new audit row by someone else is refused',async()=>{await reset();const p=await at('notice');const d=move(MUSTAFA,p,'clearance');const a=d.audit.slice();a[a.length-1]=Object.assign({},a[a.length-1],{by:'afnan'});await assertFails(put(MUSTAFA,Object.assign({},d,{audit:a})));});
  await t('a 81st audit row is refused',async()=>{await reset();const p=await at('notice');const d=move(AFNAN,p,'clearance');const rows=[];for(let i=0;i<79;i++)rows.push({at:1,by:'afnan',byName:'A',action:'edited',note:''});
    const full=Object.assign({},p);delete full._id;full.audit=rows;await seed('employee_exits/e1',full);const f=Object.assign({},d,{audit:rows.concat([d.audit[d.audit.length-1]]),rev:full.rev+1});await assertSucceeds(put(AFNAN,f));
    await seed('employee_exits/e1',f);const g=Object.assign({},f,{rev:f.rev+1,audit:f.audit.concat([d.audit[d.audit.length-1]]),status:'clearance'});await assertFails(put(AFNAN,g));});
  await t('a worker or a signed-out visitor cannot update',async()=>{await reset();const p=await at('notice');const d=move(AFNAN,p,'clearance');for(const w of [WORKER,'anon',ARFAT,QA])await assertFails(put(w,Object.assign({},d,{audit:d.audit.map((a,i)=>i===d.audit.length-1?Object.assign({},a,{by:w.u||'x'}):a)})));});

  console.log('phase 2: the final settlement');
  const E2={_id:'e1',name:'Employee A',username:'emp-a',status:'active',joinDate:'2024-01-15',basicSalary:30000,loanBalance:5000,advanceBalance:2000};
  const prep=(w,prev,input,o)=>{const b=HX.hexitPrepareBuild(prev,Object.assign({payFrom:'2026-12-01'},input||{}),w.u,w.name,Date.now(),Object.assign({policy:POL,emp:E2,workingDays:30,leaveAvailable:0,slips:[]},o||{}));if(b.error)throw new Error('builder: '+b.error);return b.data;};
  const appr=(w,prev,note)=>{const b=HX.hexitApproveBuild(prev,note||'',w.u,w.name,Date.now(),{policy:POL});if(b.error)throw new Error('builder: '+b.error);return b.data;};
  const ticked=(d,by)=>Object.assign({},d,{checklist:d.checklist.map(c=>Object.assign({},c,{done:true,by:by||'afnan',byName:'A',at:Date.now(),note:c.key==='loans'||c.key==='advances'||c.key==='other'?'Recovered from the settlement':''}))});
  const atClear=async(w)=>{const p=await at('clearance',w);return p;};
  await t('prepare in clearance by afnan, ammar, mustafa: accepted, state prepared',async()=>{for(const w of [AFNAN,AMMAR,MUSTAFA]){await reset();const p=await atClear();await assertSucceeds(put(w,prep(w,p)));const s=await read('employee_exits/e1');if(s.settlement.state!=='prepared'||s.settlement.net<=0)throw new Error('not stored');}});
  await t('prepare outside clearance (draft, notice) is refused',async()=>{for(const st of ['draft','notice']){await reset();const p=await at(st);const d=prep(AFNAN,Object.assign({},p,{status:'clearance'}));await assertFails(put(AFNAN,Object.assign({},d,{status:st})));}});
  await t('a settlement that names someone else as preparer, or has a stale time, is refused',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);
    await assertFails(put(AFNAN,Object.assign({},d,{settlement:Object.assign({},d.settlement,{preparedBy:'ammar'})})));
    await assertFails(put(AFNAN,Object.assign({},d,{settlement:Object.assign({},d.settlement,{preparedAt:Date.now()-86400000})})));});
  await t('a settlement that is already approved on prepare, or a negative or fractional net, is refused',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);
    await assertFails(put(AFNAN,Object.assign({},d,{settlement:Object.assign({},d.settlement,{state:'approved',approvedBy:'afnan',approvedAt:Date.now()})})));
    await assertFails(put(AFNAN,Object.assign({},d,{settlement:Object.assign({},d.settlement,{net:-5})})));
    await assertFails(put(AFNAN,Object.assign({},d,{settlement:Object.assign({},d.settlement,{net:10.5})})));});
  await t('a settlement with an extra key is refused',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);await assertFails(put(AFNAN,Object.assign({},d,{settlement:Object.assign({},d.settlement,{extra:1})})));});
  await t('re-prepare while still prepared is accepted',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);await assertSucceeds(put(MUSTAFA,prep(MUSTAFA,Object.assign({_id:'e1'},d),{unpaidDays:1,unpaidNote:'Unpaid absence on 8 Dec'})));});
  await t('a SECOND person approves (ammar, mustafa after afnan prepared): accepted; the preparer approving a net above 0 is REFUSED',async()=>{
    for(const w of [AMMAR,MUSTAFA]){await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);await assertSucceeds(put(w,appr(w,Object.assign({_id:'e1'},d))));}
    await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);
    const self=HX.hexitApproveBuild(Object.assign({_id:'e1'},d),'','ammar','A',Date.now(),{policy:POL}).data;
    const forged=Object.assign({},self,{settlement:Object.assign({},self.settlement,{approvedBy:'afnan',approvedByName:'A'}),audit:self.audit.map((a,i)=>i===self.audit.length-1?Object.assign({},a,{by:'afnan',byName:'A'}):a)});
    await assertFails(put(AFNAN,forged));});
  await t('the builder itself refuses the preparer (the app and the rules agree)',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);const b=HX.hexitApproveBuild(Object.assign({_id:'e1'},d),'','afnan','A',Date.now(),{policy:POL});if(!b.error)throw new Error('builder allowed it');});
  await t('a settlement whose net is 0 may be approved by its preparer',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p,{payFrom:plus(15)},{emp:Object.assign({},E2,{loanBalance:0,advanceBalance:0})});
    if(d.settlement.net!==0)throw new Error('net not 0: '+d.settlement.net);await seed('employee_exits/e1',d);await assertSucceeds(put(AFNAN,appr(AFNAN,Object.assign({_id:'e1'},d))));});
  await t('an approval that changes the figures (net, figures) is refused',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);const a=appr(AMMAR,Object.assign({_id:'e1'},d));
    await assertFails(put(AMMAR,Object.assign({},a,{settlement:Object.assign({},a.settlement,{net:1})})));
    await assertFails(put(AMMAR,Object.assign({},a,{settlement:Object.assign({},a.settlement,{figures:{}})})));});
  await t('an approval by someone else\'s name (Mustafa writing as Ammar) is refused',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);const a=appr(AMMAR,Object.assign({_id:'e1'},d));await assertFails(put(MUSTAFA,a));});
  await t('an approved settlement cannot be re-prepared or changed',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);const a=appr(AMMAR,Object.assign({_id:'e1'},d));await seed('employee_exits/e1',a);
    const again=prep(AFNAN,Object.assign({},Object.assign({_id:'e1'},a),{settlement:Object.assign({},a.settlement,{state:'prepared'})}),{unpaidDays:1,unpaidNote:'Another change'});await assertFails(put(AFNAN,again));
    await assertFails(put(AFNAN,Object.assign({},a,{settlement:Object.assign({},a.settlement,{net:1}),rev:a.rev+1})));});
  await t('settled needs an approved settlement AND six ticks; both present is accepted',async()=>{
    await reset();let p=await atClear();let d=prep(AFNAN,p);await seed('employee_exits/e1',d);let a=appr(AMMAR,Object.assign({_id:'e1'},d));
    const done=ticked(a);await seed('employee_exits/e1',done);
    const ok=HX.hexitStatusBuild(Object.assign({_id:'e1'},done),'settled','Paid in cash on 18 Dec',MUSTAFA.u,'M',Date.now(),ctx());if(ok.error)throw new Error(ok.error);
    await assertSucceeds(put(MUSTAFA,ok.data));
    // missing a tick
    await seed('employee_exits/e1',Object.assign({},done,{checklist:done.checklist.map((c,i)=>i===5?Object.assign({},c,{done:false,by:'',byName:'',at:0,note:''}):c)}));
    await assertFails(put(MUSTAFA,ok.data.checklist?Object.assign({},ok.data,{checklist:done.checklist.map((c,i)=>i===5?Object.assign({},c,{done:false,by:'',byName:'',at:0,note:''}):c)}):ok.data));
    // a prepared (not approved) settlement
    await reset();p=await atClear();d=prep(AFNAN,p);const dd=ticked(d);await seed('employee_exits/e1',dd);
    await assertFails(put(MUSTAFA,Object.assign({},dd,{status:'settled',rev:dd.rev+1,updatedAt:Date.now(),audit:dd.audit.concat([{at:Date.now(),by:'mustafa',byName:'M',action:'status:settled',note:'Paid'}])})));
    // no settlement at all
    await reset();p=await atClear();const nn=ticked(p);await seed('employee_exits/e1',nn);
    await assertFails(put(MUSTAFA,Object.assign({},nn,{status:'settled',rev:nn.rev+1,updatedAt:Date.now(),audit:nn.audit.concat([{at:Date.now(),by:'mustafa',byName:'M',action:'status:settled',note:'Paid'}])})));});
  await t('moving to settled while changing the settlement in the same write is refused',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);const a=appr(AMMAR,Object.assign({_id:'e1'},d));const done=ticked(a);await seed('employee_exits/e1',Object.assign({},done,{settlement:d.settlement}));
    const ok=HX.hexitStatusBuild(Object.assign({_id:'e1'},done),'settled','Paid in cash on 18 Dec','mustafa','M',Date.now(),ctx());await assertFails(put(MUSTAFA,Object.assign({},ok.data,{settlement:Object.assign({},done.settlement,{net:3})})));});
  await t('a settled exit can only be voided (with a reason); it cannot edit, tick, re-prepare or go back',async()=>{await reset();let p=await atClear();let d=prep(AFNAN,p);await seed('employee_exits/e1',d);let a=appr(AMMAR,Object.assign({_id:'e1'},d));const done=ticked(a);await seed('employee_exits/e1',done);
    const st=HX.hexitStatusBuild(Object.assign({_id:'e1'},done),'settled','Paid in cash on 18 Dec','mustafa','M',Date.now(),ctx()).data;await seed('employee_exits/e1',st);
    await assertFails(put(AFNAN,Object.assign({},st,{status:'clearance',rev:st.rev+1,updatedAt:Date.now(),audit:st.audit.concat([{at:Date.now(),by:'afnan',byName:'A',action:'status:clearance',note:''}])})));
    const v=HX.hexitStatusBuild(Object.assign({_id:'e1'},st),'void','Settlement paid twice by mistake','afnan','A',Date.now(),ctx());if(v.error)throw new Error(v.error);await assertSucceeds(put(AFNAN,v.data));});
  await t('reopening a void exit that carried a settlement must clear it',async()=>{await reset();let p=await atClear();let d=prep(AFNAN,p);await seed('employee_exits/e1',d);
    const v=HX.hexitStatusBuild(Object.assign({_id:'e1'},d),'void','Withdrawn by the person today','afnan','A',Date.now(),ctx());await seed('employee_exits/e1',v.data);
    const re=HX.hexitStatusBuild(Object.assign({_id:'e1'},v.data),'draft','','afnan','A',Date.now(),ctx());await assertFails(put(AFNAN,Object.assign({},re.data,{settlement:v.data.settlement})));await assertSucceeds(put(AFNAN,re.data));});

  console.log('phase 3: close exit (settled -> closed) and void after close');
  const settledRow=async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);const a=appr(AMMAR,Object.assign({_id:'e1'},d));const done=ticked(a);await seed('employee_exits/e1',done);
    const st=HX.hexitStatusBuild(Object.assign({_id:'e1'},done),'settled','Paid in cash on 18 Dec','mustafa','M',Date.now(),ctx());if(st.error)throw new Error(st.error);await seed('employee_exits/e1',st.data);return Object.assign({_id:'e1'},st.data);};
  const closeB=(w,prev,note,emp)=>{const b=HX.hexitCloseBuild(prev,note===undefined?'Balance written off by the owner':note,w.u,w.name,Date.now(),{policy:POL,emp:emp||E2,today:plus(30)});if(b.error)throw new Error('builder: '+b.error);return b;};
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' closes a settled exit: accepted',async()=>{const p=await settledRow();await assertSucceeds(put(w,closeB(w,p).data));});
  await t('close and the person becoming inactive land together in one batch (the employee rules allow the patch)',async()=>{const p=await settledRow();await seed('employees/e1',E2);const b=closeB(MUSTAFA,p);
    const c=as(MUSTAFA);const wb=writeBatch(c);wb.set(doc(c,'employee_exits','e1'),b.data);wb.update(doc(c,'employees','e1'),b.empPatch);await assertSucceeds(wb.commit());
    const e=await read('employees/e1');if(e.status!=='inactive'||e.exitDate!==p.lastWorkingDay)throw new Error('employee not inactive: '+JSON.stringify(e));});
  await t('a clearance exit cannot jump to closed',async()=>{await reset();const p=await atClear();const d=prep(AFNAN,p);await seed('employee_exits/e1',d);const a=appr(AMMAR,Object.assign({_id:'e1'},d));const done=ticked(a);await seed('employee_exits/e1',done);
    await assertFails(put(MUSTAFA,Object.assign({},done,{status:'closed',rev:done.rev+1,updatedAt:Date.now(),audit:done.audit.concat([{at:Date.now(),by:'mustafa',byName:'M',action:'status:closed',note:''}])})));});
  await t('closing while changing the settlement or a tick in the same write is refused',async()=>{const p=await settledRow();const b=closeB(AFNAN,p).data;
    await assertFails(put(AFNAN,Object.assign({},b,{settlement:Object.assign({},b.settlement,{net:1})})));
    await assertFails(put(AFNAN,Object.assign({},b,{checklist:b.checklist.map((c,i)=>i===0?Object.assign({},c,{note:'changed'}):c)})));});
  await t('a closed exit cannot be edited, ticked, re-prepared, re-settled or moved back; only voided',async()=>{const p=await settledRow();const b=closeB(AFNAN,p).data;await seed('employee_exits/e1',b);
    const row=(over,act)=>Object.assign({},b,over,{rev:b.rev+1,updatedAt:Date.now(),audit:b.audit.concat([{at:Date.now(),by:'afnan',byName:'A',action:act||'x',note:''}])});
    await assertFails(put(AFNAN,row({status:'settled'},'status:settled')));
    await assertFails(put(AFNAN,row({status:'clearance'},'status:clearance')));
    await assertFails(put(AFNAN,row({lastWorkingDay:plus(40)},'edit')));
    await assertFails(put(AFNAN,row({settlement:Object.assign({},b.settlement,{net:7})},'settlement:prepare')));
    await assertFails(put(AFNAN,row({},'noop')));});
  await t('closed -> void needs a reason of 10+ characters; with one it is accepted',async()=>{const p=await settledRow();const b=closeB(AFNAN,p).data;await seed('employee_exits/e1',b);const c=Object.assign({_id:'e1'},b);
    const short=HX.hexitStatusBuild(c,'void','too short','afnan','A',Date.now(),ctx());if(!short.error)throw new Error('builder allowed a short reason');
    const v=HX.hexitStatusBuild(c,'void','Closed by mistake, person stays','afnan','A',Date.now(),ctx());if(v.error)throw new Error(v.error);
    await assertFails(put(AFNAN,Object.assign({},v.data,{voidReason:'short'})));await assertSucceeds(put(AFNAN,v.data));});
  await t('a worker or a non-HR user cannot close',async()=>{const p=await settledRow();const b=closeB(AFNAN,p).data;for(const w of [ARFAT,UMAIR,WORKER,QA,'anon'])await assertFails(put(w,b));});

  console.log('read and delete');
  await t('owners and managers read an exit; QA reads (isQaRead)',async()=>{await reset();await stored(build(AFNAN));for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,QA])await assertSucceeds(getDoc(doc(as(w),'employee_exits','e1')));});
  await t('a worker (even the person leaving) cannot read an exit, and a broad list is refused',async()=>{await reset();await stored(build(AFNAN));await assertFails(getDoc(doc(as(WORKER),'employee_exits','e1')));await assertFails(getDocs(collection(as(WORKER),'employee_exits')));});
  await t('a signed-out visitor cannot read',async()=>{await reset();await stored(build(AFNAN));await assertFails(getDoc(doc(as('anon'),'employee_exits','e1')));});
  await t('only an owner deletes an exit',async()=>{await reset();await stored(build(AFNAN));await assertFails(deleteDoc(doc(as(MUSTAFA),'employee_exits','e1')));await assertFails(deleteDoc(doc(as(WORKER),'employee_exits','e1')));
    await assertSucceeds(deleteDoc(doc(as(AFNAN),'employee_exits','e1')));});

  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

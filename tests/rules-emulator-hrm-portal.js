/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-portal.js — HRM portal Phase 2 and 6: the PROPOSED rules for kiosk_requests, announcements, announcement_reads, recruitment and (Phase 6) user_accounts,
   in the REAL Firestore emulator. Nothing here is published: the proposals live in hrm-portal/rules/*.rules.txt. These rules are now MERGED into
   the repo's firestore.rules (18 Dec 2026, with the hrm_notifications lock and the paid-payslip delete block); this test runs against it and checks a
   principal matrix: owner, manager P4, manager P3, manager without the empId claim, worker, another worker, an unapproved sign-in
   (no claims), anonymous and QA, for read and write, plus shape, immutability and state-transition checks.

   Not a *.test.js on purpose (needs firebase-tools, the emulator and Java). Run by hand when those proposals or firestore.rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-portal "node tests/rules-emulator-hrm-portal.js"

   Environment: T_ONLY=<regex> runs only the tests whose name matches; D_FAILFAST=1 stops at the first failure.
   The demo- project id keeps the emulator offline. All names are invented. This checks the proposals, not what the Console has published.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,deleteDoc,updateDoc,collection,query,where,orderBy,runTransaction,addDoc}=dep('firebase/firestore');

let pass=0,fail=0;
const T_ONLY=process.env.T_ONLY?new RegExp(process.env.T_ONLY,'i'):null;
async function t(name,fn){
  if(T_ONLY&&!T_ONLY.test(name))return;
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);if(process.env.D_FAILFAST){console.log('FAILFAST: stopped at the first failure');process.exit(1);}}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

// principals: owner/manager are decided by EMAIL (as in the real rules); a worker is a signed-in person with custom claims {role, empId}.
const P=(u,claims)=>({uid:'u-'+u,email:u+'@groovy.op',u,claims:claims||{}});
const AFNAN=P('afnan'),AMMAR=P('ammar');
const MGR_P4=Object.assign(P('mustafa',{empId:'e-p4'}),{label:'manager P4'});
const MGR_P3=Object.assign(P('arfat',{empId:'e-p3'}),{label:'manager P3'});
const MGR_NOCLAIM={uid:'u-arfat-noclaim',email:'arfat@groovy.op',u:'arfat',claims:{}};
const WORKER=P('emp-a',{role:'worker',empId:'e1'}),OTHER=P('emp-b',{role:'worker',empId:'e2'});
const UNAPPROVED=P('newbie');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude',claims:{}};

(async()=>{
  const BASE=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const KIOSK=fs.readFileSync(path.join(REPO,'hrm-portal/rules/kiosk_requests.rules.txt'),'utf8');
  const ANN=fs.readFileSync(path.join(REPO,'hrm-portal/rules/announcements.rules.txt'),'utf8');
  const RECRUIT=fs.readFileSync(path.join(REPO,'hrm-portal/rules/recruitment.rules.txt'),'utf8');
  const USERACC=fs.readFileSync(path.join(REPO,'hrm-portal/rules/user_accounts.rules.txt'),'utf8');
  const SHIFTREQ=fs.readFileSync(path.join(REPO,'hrm-portal/rules/shift_requests.rules.txt'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-portal',firestore:Object.assign({rules:BASE},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,Object.assign({email:w.email},w.claims)).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const reset=()=>env.clearFirestore();
  const seedPeople=async()=>{await seed('employees/e-p4',{name:'Manager Four',username:'mustafa',paygrade:'P4'});await seed('employees/e-p3',{name:'Manager Three',username:'arfat',paygrade:'P3'});};

  // =================================================================== kiosk_requests
  const KR=(o)=>Object.assign({employeeId:'e9',employeeName:'Danish Raza',machineId:'0017',department:'Cutting',type:'Leave',
    details:[{label:'From',value:'2026-12-20'},{label:'To',value:'2026-12-21'},{label:'Leave type',value:'Casual'},{label:'Reason',value:'Family function'}],
    loggedBy:'afnan',loggedByName:'Afnan',via:'supervisor',sentTo:'HR',status:'Open',createdAt:1000,seenAt:0,doneAt:0,rev:1,
    history:[{at:1000,by:'afnan',byName:'Afnan',action:'Logged by supervisor'}]},o||{});
  const krPut=(w,data,id)=>setDoc(doc(as(w),'kiosk_requests',id||'k1'),data);
  const krBy=w=>({loggedBy:w.u,loggedByName:w.u});
  const MOVED=(o,to,extra)=>Object.assign({},o,{status:to,rev:o.rev+1,seenAt:to==='Open'?0:(o.seenAt||2000),doneAt:to==='Done'?2000:0,history:o.history.concat([{at:2000,by:'afnan',byName:'Afnan',action:'Moved to '+to}])},extra||{});

  for(const [w,label] of [[AFNAN,'owner afnan'],[AMMAR,'owner ammar'],[MGR_P4,'manager P4']]){
    await t('kiosk: '+label+' can create a well-formed request, read it back and list the collection',async()=>{
      await reset();await seedPeople();
      await assertSucceeds(krPut(w,KR(krBy(w))));
      await assertSucceeds(getDoc(doc(as(w),'kiosk_requests','k1')));
      await assertSucceeds(getDocs(collection(as(w),'kiosk_requests')));
    });
  }
  for(const [w,label] of [[MGR_P3,'manager P3'],[MGR_NOCLAIM,'manager without the empId claim'],[WORKER,'worker'],[OTHER,'another worker'],[UNAPPROVED,'unapproved sign-in (no claims)'],['anon','anonymous']]){
    await t('kiosk: '+label+' can neither read, list nor create',async()=>{
      await reset();await seedPeople();await seed('kiosk_requests/k1',KR());
      await assertFails(getDoc(doc(as(w),'kiosk_requests','k1')));
      await assertFails(getDocs(collection(as(w),'kiosk_requests')));
      await assertFails(krPut(w,KR(w==='anon'?{}:krBy(w)),'k2'));
    });
  }
  await t('kiosk: QA may read but never write',async()=>{
    await reset();await seedPeople();await seed('kiosk_requests/k1',KR());
    await assertSucceeds(getDoc(doc(as(QA),'kiosk_requests','k1')));
    await assertFails(krPut(QA,KR(krBy(QA)),'k2'));
  });
  await t('kiosk: a manager whose employee record does not exist is refused (no grade to read)',async()=>{
    await reset();
    await assertFails(krPut(MGR_P4,KR(krBy(MGR_P4))));
  });
  const bad=[['an extra key',{note:'x'}],['a missing key (no history)',{history:undefined}],['status already Done',{status:'Done'}],['rev 2',{rev:2}],['seenAt set',{seenAt:5}],
    ['loggedBy is somebody else',{loggedBy:'mustafa'}],['unknown via',{via:'phone'}],['unknown sentTo',{sentTo:'Payroll'}],['unknown type',{type:'Gift'}],
    ['machineId not 4 characters',{machineId:'17'}],['no details',{details:[]}],['two history lines',{history:[{at:1,by:'a',byName:'a',action:'x'},{at:2,by:'a',byName:'a',action:'y'}]}],['createdAt as text',{createdAt:'now'}]];
  for(const [name,patch] of bad){
    await t('kiosk: owner create refused when '+name,async()=>{
      await reset();
      const d=KR({loggedBy:'afnan'});for(const k of Object.keys(patch)){if(patch[k]===undefined)delete d[k];else d[k]=patch[k];}
      await assertFails(krPut(AFNAN,d));
    });
  }
  const ALLOWED=[['Open','In progress'],['Open','Done'],['In progress','Done'],['In progress','Open'],['Done','Open']];
  for(const [from,to] of ALLOWED){
    await t('kiosk: '+from+' -> '+to+' is allowed for staff (rev + 1, history appended)',async()=>{
      await reset();await seedPeople();
      const o=KR({status:from,seenAt:from==='Open'?0:1500,doneAt:from==='Done'?1800:0,rev:2});await seed('kiosk_requests/k1',o);
      await assertSucceeds(setDoc(doc(as(MGR_P4),'kiosk_requests','k1'),MOVED(o,to)));
    });
  }
  for(const [from,to] of [['Open','Open'],['Done','In progress'],['Done','Done'],['In progress','In progress']]){
    await t('kiosk: '+from+' -> '+to+' is refused',async()=>{
      await reset();await seedPeople();
      const o=KR({status:from,seenAt:from==='Open'?0:1500,doneAt:from==='Done'?1800:0,rev:2});await seed('kiosk_requests/k1',o);
      await assertFails(setDoc(doc(as(AFNAN),'kiosk_requests','k1'),MOVED(o,to)));
    });
  }
  for(const [name,mut] of [['changing the worker name',o=>MOVED(o,'In progress',{employeeName:'Someone Else'})],['changing the type',o=>MOVED(o,'In progress',{type:'Other'})],
    ['changing loggedBy',o=>MOVED(o,'In progress',{loggedBy:'mustafa'})],['changing the details',o=>MOVED(o,'In progress',{details:[{label:'Details',value:'x'}]})],
    ['skipping rev',o=>MOVED(o,'In progress',{rev:o.rev+2})],['not appending to history',o=>MOVED(o,'In progress',{history:o.history})],['adding a key',o=>MOVED(o,'In progress',{extra:1})]]){
    await t('kiosk: update refused when '+name,async()=>{
      await reset();await seedPeople();const o=KR();await seed('kiosk_requests/k1',o);
      await assertFails(setDoc(doc(as(AFNAN),'kiosk_requests','k1'),mut(o)));
    });
  }
  for(const w of [WORKER,MGR_P3,UNAPPROVED,'anon',QA]){
    await t('kiosk: update refused for '+(w==='anon'?'anonymous':(w.label||w.u)),async()=>{
      await reset();await seedPeople();const o=KR();await seed('kiosk_requests/k1',o);
      await assertFails(setDoc(doc(as(w),'kiosk_requests','k1'),MOVED(o,'In progress')));
    });
  }
  await t('kiosk: nobody deletes a request, not even an owner',async()=>{
    await reset();await seedPeople();await seed('kiosk_requests/k1',KR());
    await assertFails(deleteDoc(doc(as(AFNAN),'kiosk_requests','k1')));
    await assertFails(deleteDoc(doc(as(MGR_P4),'kiosk_requests','k1')));
  });

  // =================================================================== announcements
  const AN=(o)=>Object.assign({title:'Fire drill on Thursday',body:'A fire drill happens at 11 am.',audience:'Everyone',pinned:false,important:true,postedBy:'afnan',postedByName:'Afnan',createdAt:1000,expiresOn:'2026-12-31',expired:false,rev:1},o||{});
  const anPut=(w,data,id)=>setDoc(doc(as(w),'announcements',id||'a1'),data);
  for(const [w,label] of [[AFNAN,'owner afnan'],[AMMAR,'owner ammar'],[MGR_P4,'manager mustafa (HR for now)']]){
    await t('announcements: '+label+' can post a well-formed notice',async()=>{
      await reset();
      await assertSucceeds(anPut(w,AN({postedBy:w.u})));
    });
  }
  for(const [w,label] of [[AFNAN,'owner'],[MGR_P3,'manager'],[WORKER,'worker with a role claim'],[OTHER,'another worker'],[QA,'QA']]){
    await t('announcements: '+label+' can read one notice and list the feed',async()=>{
      await reset();await seed('announcements/a1',AN());
      await assertSucceeds(getDoc(doc(as(w),'announcements','a1')));
      await assertSucceeds(getDocs(collection(as(w),'announcements')));
    });
  }
  for(const [w,label] of [[UNAPPROVED,'unapproved sign-in (no claims)'],['anon','anonymous']]){
    await t('announcements: '+label+' reads nothing',async()=>{
      await reset();await seed('announcements/a1',AN());
      await assertFails(getDoc(doc(as(w),'announcements','a1')));
      await assertFails(getDocs(collection(as(w),'announcements')));
    });
  }
  for(const [w,label] of [[MGR_P3,'manager arfat'],[MGR_NOCLAIM,'manager arfat (no claims)'],[WORKER,'worker'],[OTHER,'another worker'],[UNAPPROVED,'unapproved sign-in'],['anon','anonymous'],[QA,'QA']]){
    await t('announcements: '+label+' cannot post, edit, pin or delete',async()=>{
      await reset();const o=AN();await seed('announcements/a1',o);
      await assertFails(anPut(w,AN({postedBy:w==='anon'?'x':w.u}),'a2'));
      await assertFails(setDoc(doc(as(w),'announcements','a1'),Object.assign({},o,{pinned:true,rev:2})));
      await assertFails(deleteDoc(doc(as(w),'announcements','a1')));
    });
  }
  for(const [name,patch] of [['an extra key',{x:1}],['an empty title',{title:''}],['a title over 120 characters',{title:'x'.repeat(121)}],['a body over 1000 characters',{body:'x'.repeat(1001)}],
    ['postedBy is somebody else',{postedBy:'ammar'}],['already expired',{expired:true}],['rev 2',{rev:2}],['pinned as text',{pinned:'yes'}],['createdAt as text',{createdAt:'now'}],['a missing key (no expiresOn)',{expiresOn:undefined}]]){
    await t('announcements: owner create refused when '+name,async()=>{
      await reset();
      const d=AN();for(const k of Object.keys(patch)){if(patch[k]===undefined)delete d[k];else d[k]=patch[k];}
      await assertFails(anPut(AFNAN,d));
    });
  }
  await t('announcements: Mustafa (HR for now) edits, pins, expires and reposts a notice an owner posted; Arfat cannot touch it but still reads it',async()=>{
    await reset();const o=AN();await seed('announcements/a1',o);
    const ref=doc(as(MGR_P4),'announcements','a1');
    await assertSucceeds(setDoc(ref,Object.assign({},o,{title:'Fire drill moved',rev:2})));
    await assertSucceeds(setDoc(ref,Object.assign({},o,{title:'Fire drill moved',pinned:true,rev:3})));
    await assertFails(setDoc(doc(as(MGR_P3),'announcements','a1'),Object.assign({},o,{title:'Fire drill moved',pinned:true,rev:4})));
    await assertSucceeds(getDoc(doc(as(MGR_P3),'announcements','a1')));
    await assertSucceeds(getDocs(collection(as(MGR_P3),'announcement_reads')));
  });
  await t('announcements: owner edit, pin, expire and repost are allowed (rev + 1)',async()=>{
    await reset();const o=AN();await seed('announcements/a1',o);
    const ref=doc(as(AFNAN),'announcements','a1');
    await assertSucceeds(setDoc(ref,Object.assign({},o,{title:'Fire drill moved',rev:2})));
    await assertSucceeds(setDoc(ref,Object.assign({},o,{title:'Fire drill moved',pinned:true,rev:3})));
    await assertSucceeds(setDoc(ref,Object.assign({},o,{title:'Fire drill moved',pinned:true,expired:true,rev:4})));
    await assertSucceeds(setDoc(ref,Object.assign({},o,{title:'Fire drill moved',pinned:true,expired:false,expiresOn:'2027-01-10',rev:5})));
  });
  for(const [name,patch] of [['changing postedBy',{postedBy:'ammar',rev:2}],['changing createdAt',{createdAt:5,rev:2}],['not raising rev',{title:'x'}],['skipping rev',{title:'x',rev:3}],['an empty body',{body:'',rev:2}],['adding a key',{extra:1,rev:2}]]){
    await t('announcements: owner edit refused when '+name,async()=>{
      await reset();const o=AN();await seed('announcements/a1',o);
      await assertFails(setDoc(doc(as(AFNAN),'announcements','a1'),Object.assign({},o,patch)));
    });
  }
  await t('announcements: nobody deletes a notice, not even an owner',async()=>{
    await reset();await seed('announcements/a1',AN());
    await assertFails(deleteDoc(doc(as(AFNAN),'announcements','a1')));
  });

  // =================================================================== announcement_reads ("Got it")
  const RD=(w,a)=>({announcementId:a||'a1',username:w.u,readAt:3000});
  const rid=(w,a)=>(a||'a1')+'_'+w.u;
  const rdPut=(w,data,id)=>setDoc(doc(as(w),'announcement_reads',id),data);
  for(const w of [WORKER,OTHER,AFNAN,MGR_P4]){
    await t('reads: '+(w.label||w.u)+' can create their OWN marker once',async()=>{
      await reset();
      await assertSucceeds(rdPut(w,RD(w),rid(w)));
      await assertSucceeds(getDoc(doc(as(w),'announcement_reads',rid(w))));
    });
  }
  await t('reads: a worker cannot mark a notice read for somebody else (field or document id)',async()=>{
    await reset();
    await assertFails(rdPut(WORKER,RD(OTHER),rid(OTHER)));
    await assertFails(rdPut(WORKER,RD(OTHER),rid(WORKER)));
    await assertFails(rdPut(WORKER,RD(WORKER),rid(OTHER)));
  });
  await t('reads: the document id must be announcementId_login',async()=>{
    await reset();
    await assertFails(rdPut(WORKER,RD(WORKER),'whatever'));
    await assertFails(rdPut(WORKER,RD(WORKER,'a2'),rid(WORKER,'a1')));
  });
  await t('reads: an unapproved sign-in and anonymous cannot create or read a marker',async()=>{
    await reset();await seed('announcement_reads/a1_newbie',RD(UNAPPROVED));
    await assertFails(rdPut(UNAPPROVED,RD(UNAPPROVED),rid(UNAPPROVED,'a2')));
    await assertFails(getDoc(doc(as(UNAPPROVED),'announcement_reads','a1_newbie')));
    await assertFails(setDoc(doc(as('anon'),'announcement_reads','a1_x'),{announcementId:'a1',username:'x',readAt:1}));
  });
  await t('reads: shape: extra key, missing readAt, text readAt are refused',async()=>{
    await reset();
    await assertFails(rdPut(WORKER,Object.assign(RD(WORKER),{extra:1}),rid(WORKER)));
    await assertFails(rdPut(WORKER,{announcementId:'a1',username:WORKER.u},rid(WORKER)));
    await assertFails(rdPut(WORKER,Object.assign(RD(WORKER),{readAt:'now'}),rid(WORKER)));
  });
  await t('reads: a marker is never rewritten or deleted, by its owner or an owner',async()=>{
    await reset();await seed('announcement_reads/'+rid(WORKER),RD(WORKER));
    await assertFails(rdPut(WORKER,Object.assign(RD(WORKER),{readAt:9999}),rid(WORKER)));
    await assertFails(deleteDoc(doc(as(WORKER),'announcement_reads',rid(WORKER))));
    await assertFails(deleteDoc(doc(as(AFNAN),'announcement_reads',rid(WORKER))));
  });
  await t('reads: a worker reads only their own markers (query by username works, another person\'s is refused)',async()=>{
    await reset();await seed('announcement_reads/'+rid(WORKER),RD(WORKER));await seed('announcement_reads/'+rid(OTHER),RD(OTHER));
    await assertSucceeds(getDocs(query(collection(as(WORKER),'announcement_reads'),where('username','==',WORKER.u))));
    await assertFails(getDocs(query(collection(as(WORKER),'announcement_reads'),where('username','==',OTHER.u))));
    await assertFails(getDocs(collection(as(WORKER),'announcement_reads')));
    await assertFails(getDoc(doc(as(WORKER),'announcement_reads',rid(OTHER))));
  });
  await t('reads: owners and managers read every marker (the seen count); QA reads',async()=>{
    await reset();await seed('announcement_reads/'+rid(WORKER),RD(WORKER));await seed('announcement_reads/'+rid(OTHER),RD(OTHER));
    for(const w of [AFNAN,MGR_P4,MGR_NOCLAIM,QA])await assertSucceeds(getDocs(collection(as(w),'announcement_reads')));
  });
  await t('reads: QA never writes a marker',async()=>{
    await reset();
    await assertFails(rdPut(QA,RD(QA),rid(QA)));
  });


  // =================================================================== Phase 5: recruitment
  const OWNERS=[[AFNAN,'owner afnan'],[AMMAR,'owner ammar']];
  const MANAGERS=[[MGR_P4,'manager mustafa'],[MGR_NOCLAIM,'manager arfat (no claims needed)']];
  const OUTSIDERS=[[WORKER,'worker'],[OTHER,'another worker'],[UNAPPROVED,'unapproved sign-in (no claims)'],['anon','anonymous']];
  const put=(w,p,data)=>setDoc(doc(as(w),...p.split('/')),data);
  const rd=(w,p)=>getDoc(doc(as(w),...p.split('/')));
  const by=w=>w==='anon'?{}:{createdBy:w.u};

  // ---- job_openings
  const OPEN=(o)=>Object.assign({ref:'OP-001',title:'Packer',dept:'Fulfilment',desig:'Packer',reportsTo:'',location:'Karachi factory',employmentType:'Full time',workplaceType:'On site',vacancies:3,shift:'',issueDate:'',closeDate:'',urgent:false,description:'Pack and label parcels.',responsibilities:['Pack'],education:'Matric',expMin:0,expMax:2,mustSkills:[],niceSkills:[],languages:['Urdu'],machines:[],physical:'',docsNeeded:['CNIC copy'],questions:[{t:'Can you join in 15 days?',type:'yn',must:false}],salaryMin:28000,salaryMax:32000,payType:'Fixed salary',overtime:false,benefits:[],probationMonths:3,sources:['Walk-in'],reviewer:'',rounds:['HR screen'],autoReject:false,status:'Open',posted:'2026-12-18',createdBy:'afnan',createdByName:'Afnan',createdAt:1000,updatedAt:1000,rev:1},o||{});
  const NEXT=(o,patch)=>Object.assign({},o,{rev:o.rev+1,updatedAt:2000},patch||{});
  for(const [w,label] of OWNERS){
    await t('openings: '+label+' can publish an opening and a draft, read them and list the collection',async()=>{
      await reset();
      await assertSucceeds(put(w,'job_openings/o1',OPEN(by(w))));
      await assertSucceeds(put(w,'job_openings/o2',OPEN(Object.assign(by(w),{status:'Draft',posted:'',dept:'',salaryMin:0,salaryMax:0,ref:'OP-002'}))));
      await assertSucceeds(rd(w,'job_openings/o1'));
      await assertSucceeds(getDocs(collection(as(w),'job_openings')));
    });
  }
  for(const [w,label] of MANAGERS){
    await t('openings: '+label+' reads and lists but cannot create, change or close',async()=>{
      await reset();await seed('job_openings/o1',OPEN());
      await assertSucceeds(rd(w,'job_openings/o1'));
      await assertSucceeds(getDocs(collection(as(w),'job_openings')));
      await assertFails(put(w,'job_openings/o2',OPEN(Object.assign(by(w),{ref:'OP-002'}))));
      await assertFails(put(w,'job_openings/o1',NEXT(OPEN(),{status:'On hold'})));
    });
  }
  for(const [w,label] of OUTSIDERS){
    await t('openings: '+label+' can neither read, list nor create',async()=>{
      await reset();await seed('job_openings/o1',OPEN());
      await assertFails(rd(w,'job_openings/o1'));
      await assertFails(getDocs(collection(as(w),'job_openings')));
      await assertFails(put(w,'job_openings/o2',OPEN(Object.assign(by(w),{ref:'OP-002'}))));
    });
  }
  await t('openings: QA may read but never write',async()=>{
    await reset();await seed('job_openings/o1',OPEN());
    await assertSucceeds(rd(QA,'job_openings/o1'));
    await assertFails(put(QA,'job_openings/o2',OPEN(Object.assign(by(QA),{ref:'OP-002'}))));
  });
  const badOpen=[['an extra key',{note:'x'}],['a missing key (no salaryMax)',{salaryMax:undefined}],['rev 2',{rev:2}],['status On hold at creation',{status:'On hold'}],['status Closed at creation',{status:'Closed'}],
    ['createdBy is somebody else',{createdBy:'ammar'}],['salary max below min',{salaryMin:50000,salaryMax:40000}],['published with no salary',{salaryMin:0,salaryMax:0}],['published with no department',{dept:''}],
    ['published with no posted date',{posted:''}],['0 vacancies',{vacancies:0}],['workplace Remote',{workplaceType:'Remote'}],['unknown location',{location:'Moon'}],['unknown pay type',{payType:'Barter'}],
    ['a grade band field',{gradeBand:'P2'}],['title empty',{title:''}],['title over 120 characters',{title:'x'.repeat(121)}],['vacancies as text',{vacancies:'3'}],['6 screening questions',{questions:[1,2,3,4,5,6]}],
    ['closing date before the issue date',{issueDate:'2027-01-04',closeDate:'2026-12-31'}],['issue date in the wrong shape',{issueDate:'4 Jan 2027'}],
    ['9 responsibilities',{responsibilities:['1','2','3','4','5','6','7','8','9']}],['probation 4 months',{probationMonths:4}],['max experience below min',{expMin:3,expMax:1}],['unknown education',{education:'PhD'}],['posted date in the wrong shape',{posted:'18/12/2026'}]];
  for(const [name,patch] of badOpen){
    await t('openings: owner create refused when '+name,async()=>{
      await reset();
      const doc=OPEN(Object.assign({createdBy:'afnan'},patch));
      for(const k of Object.keys(doc)) if(doc[k]===undefined) delete doc[k];
      await assertFails(put(AFNAN,'job_openings/o1',doc));
    });
  }
  await t('openings: closing date equal to the issue date is allowed, and a draft may leave both dates blank',async()=>{
    await reset();
    await assertSucceeds(put(AFNAN,'job_openings/o1',OPEN({createdBy:'afnan',issueDate:'2026-12-20',closeDate:'2026-12-20'})));
    await assertSucceeds(put(AFNAN,'job_openings/o2',OPEN({createdBy:'afnan',ref:'OP-002',issueDate:'',closeDate:'2026-12-31'})));
    await assertSucceeds(put(AFNAN,'job_openings/o3',OPEN({createdBy:'afnan',ref:'OP-003',issueDate:'2026-12-20',closeDate:''})));
  });
  await t('openings: a draft needs a title only; a draft may have no salary and no department',async()=>{
    await reset();
    await assertSucceeds(put(AFNAN,'job_openings/o1',OPEN({status:'Draft',posted:'',dept:'',salaryMin:0,salaryMax:0,title:'Night Guard'})));
  });
  const MOVES=[['Draft','Open',true],['Open','On hold',true],['Open','Closed',true],['On hold','Open',true],['On hold','Closed',true],['Closed','Open',true],
    ['Open','Draft',false],['Closed','On hold',false],['On hold','Draft',false],['Closed','Draft',false],['Draft','Closed',false],['Draft','On hold',false]];
  for(const [from,to,ok] of MOVES){
    await t('openings: owner moves '+from+' to '+to+(ok?' (allowed)':' (refused)'),async()=>{
      await reset();
      const base=OPEN(from==='Draft'?{status:'Draft',posted:''}:{status:from});
      await seed('job_openings/o1',base);
      const n=NEXT(base,{status:to,posted:to==='Open'||from!=='Draft'?'2026-12-18':''});
      await (ok?assertSucceeds:assertFails)(put(AFNAN,'job_openings/o1',n));
    });
  }
  await t('openings: a draft can be edited and published in one save (same document, rev + 1)',async()=>{
    await reset();
    const d=OPEN({status:'Draft',posted:'',salaryMin:0,salaryMax:0});await seed('job_openings/o1',d);
    await assertSucceeds(put(AFNAN,'job_openings/o1',NEXT(d,{status:'Open',posted:'2026-12-18',salaryMin:30000,salaryMax:35000,title:'Packer, night shift'})));
  });
  await t('openings: a published opening cannot have its content edited, only its status',async()=>{
    await reset();await seed('job_openings/o1',OPEN());
    await assertFails(put(AFNAN,'job_openings/o1',NEXT(OPEN(),{status:'On hold',title:'Something else'})));
    await assertFails(put(AFNAN,'job_openings/o1',NEXT(OPEN(),{status:'On hold',salaryMax:99000})));
  });
  await t('openings: ref, createdBy and createdAt never change; rev must go up by exactly one',async()=>{
    await reset();const d=OPEN({status:'Draft',posted:''});await seed('job_openings/o1',d);
    await assertFails(put(AFNAN,'job_openings/o1',NEXT(d,{ref:'OP-999'})));
    await assertFails(put(AFNAN,'job_openings/o1',NEXT(d,{createdBy:'ammar'})));
    await assertFails(put(AFNAN,'job_openings/o1',NEXT(d,{createdAt:5})));
    await assertFails(put(AFNAN,'job_openings/o1',Object.assign({},d,{rev:1,updatedAt:2000})));
    await assertFails(put(AFNAN,'job_openings/o1',Object.assign({},d,{rev:3,updatedAt:2000})));
    await assertSucceeds(put(AFNAN,'job_openings/o1',NEXT(d,{title:'Packer, evening'})));
  });
  await t('openings: nobody deletes one, owners included',async()=>{
    await reset();await seed('job_openings/o1',OPEN());
    for(const w of [AFNAN,AMMAR,MGR_P4])await assertFails(deleteDoc(doc(as(w),'job_openings','o1')));
  });

  // ---- job_applicants
  const CAND=(o)=>Object.assign({ref:'CA-001',fullName:'Hassan Raza',opening:'o1',stage:'Applied',stageAt:1000,source:'Walk-in',phone:'0312-4455012',cnicLast6:'482913',expectedSalary:38000,applied:'2026-12-18',docs:['CNIC copy'],notes:[{at:1000,by:'afnan',text:'Added to the candidate book.'}],createdBy:'afnan',createdAt:1000,updatedAt:1000,rev:1},o||{});
  const seedOpen=async(st)=>seed('job_openings/o1',OPEN(st?{status:st}:{}));
  for(const [w,label] of OWNERS.concat(MANAGERS)){
    await t('candidates: '+label+' can add one (for an open opening), read and list',async()=>{
      await reset();await seedOpen();
      await assertSucceeds(put(w,'job_applicants/c1',CAND(by(w))));
      await assertSucceeds(rd(w,'job_applicants/c1'));
      await assertSucceeds(getDocs(collection(as(w),'job_applicants')));
    });
  }
  for(const [w,label] of OUTSIDERS){
    await t('candidates: '+label+' cannot read, list or add (personal data stays with owners and managers)',async()=>{
      await reset();await seedOpen();await seed('job_applicants/c1',CAND());
      await assertFails(rd(w,'job_applicants/c1'));
      await assertFails(getDocs(collection(as(w),'job_applicants')));
      await assertFails(put(w,'job_applicants/c2',CAND(Object.assign(by(w),{ref:'CA-002'}))));
    });
  }
  await t('candidates: QA reads, never writes',async()=>{
    await reset();await seedOpen();await seed('job_applicants/c1',CAND());
    await assertSucceeds(rd(QA,'job_applicants/c1'));
    await assertFails(put(QA,'job_applicants/c2',CAND(Object.assign(by(QA),{ref:'CA-002'}))));
  });
  const badCand=[['an extra key',{cnic:'3520112345671'}],['a full 13 digit CNIC in cnicLast6',{cnicLast6:'3520112345671'}],['a 5 digit CNIC',{cnicLast6:'12345'}],['CNIC letters',{cnicLast6:'12345a'}],
    ['a stage other than Applied',{stage:'Hired'}],['rev 2',{rev:2}],['two notes',{notes:[{at:1,by:'a',text:'x'},{at:2,by:'a',text:'y'}]}],['no notes',{notes:[]}],['createdBy is somebody else',{createdBy:'ammar'}],
    ['an empty name',{fullName:''}],['a name over 80 characters',{fullName:'x'.repeat(81)}],['an unknown source',{source:'Telepathy'}],['negative expected salary',{expectedSalary:-1}],['phone over 20 characters',{phone:'0'.repeat(21)}],
    ['applied date in the wrong shape',{applied:'today'}],['the opening id empty',{opening:''}]];
  for(const [name,patch] of badCand){
    await t('candidates: create refused when '+name,async()=>{
      await reset();await seedOpen();
      await assertFails(put(AFNAN,'job_applicants/c1',CAND(Object.assign({createdBy:'afnan'},patch))));
    });
  }
  for(const st of ['On hold','Closed','Draft']){
    await t('candidates: cannot be added to an opening that is '+st,async()=>{
      await reset();await seed('job_openings/o1',OPEN({status:st,posted:st==='Draft'?'':'2026-12-18'}));
      await assertFails(put(AFNAN,'job_applicants/c1',CAND({createdBy:'afnan'})));
    });
  }
  await t('candidates: cannot be added to an opening that does not exist',async()=>{
    await reset();
    await assertFails(put(AFNAN,'job_applicants/c1',CAND({createdBy:'afnan'})));
  });
  const NOTE2={at:2000,by:'mustafa',text:'Moved from Applied to Screening.'};
  const CNEXT=(o,patch)=>Object.assign({},o,{rev:o.rev+1,updatedAt:2000},patch||{});
  for(const [w,label] of OWNERS.concat(MANAGERS)){
    await t('candidates: '+label+' moves a stage with one note appended, and adds a note on its own',async()=>{
      await reset();await seedOpen();const c=CAND();await seed('job_applicants/c1',c);
      await assertSucceeds(put(w,'job_applicants/c1',CNEXT(c,{stage:'Screening',stageAt:2000,notes:c.notes.concat([NOTE2])})));
      const c2=CNEXT(c,{stage:'Screening',stageAt:2000,notes:c.notes.concat([NOTE2])});
      await assertSucceeds(put(w,'job_applicants/c1',CNEXT(c2,{notes:c2.notes.concat([{at:3000,by:'x',text:'Called, will come Monday.'}])})));
    });
  }
  await t('candidates: a worker cannot change one',async()=>{
    await reset();await seedOpen();const c=CAND();await seed('job_applicants/c1',c);
    await assertFails(put(WORKER,'job_applicants/c1',CNEXT(c,{stage:'Hired',stageAt:2000,notes:c.notes.concat([NOTE2])})));
  });
  const badCandUpd=[['an old note is rewritten',(c)=>({notes:[{at:1000,by:'afnan',text:'Changed'},NOTE2]})],['old notes are removed',(c)=>({notes:[NOTE2]})],['the name changes',(c)=>({fullName:'Someone Else'})],
    ['the phone changes',(c)=>({phone:'0300-0000000'})],['the CNIC changes',(c)=>({cnicLast6:'111111'})],['the opening changes',(c)=>({opening:'o2'})],['the ref changes',(c)=>({ref:'CA-999'})],
    ['an unknown stage',(c)=>({stage:'Maybe',notes:c.notes.concat([NOTE2])})],['three notes at once',(c)=>({notes:c.notes.concat([NOTE2,NOTE2,NOTE2])})],['createdBy changes',(c)=>({createdBy:'ammar'})],['expected salary changes',(c)=>({expectedSalary:99999})]];
  for(const [name,fn] of badCandUpd){
    await t('candidates: update refused when '+name,async()=>{
      await reset();await seedOpen();const c=CAND();await seed('job_applicants/c1',c);
      await assertFails(put(AFNAN,'job_applicants/c1',CNEXT(c,fn(c))));
    });
  }
  await t('candidates: rev must go up by exactly one (a stale screen is refused)',async()=>{
    await reset();await seedOpen();const c=CAND();await seed('job_applicants/c1',c);
    const m={stage:'Screening',stageAt:2000,notes:c.notes.concat([NOTE2])};
    await assertFails(put(AFNAN,'job_applicants/c1',Object.assign({},c,m,{updatedAt:2000})));
    await assertFails(put(AFNAN,'job_applicants/c1',Object.assign({},c,m,{updatedAt:2000,rev:3})));
    await assertSucceeds(put(AFNAN,'job_applicants/c1',CNEXT(c,m)));
  });
  await t('candidates: nobody deletes one',async()=>{
    await reset();await seedOpen();await seed('job_applicants/c1',CAND());
    for(const w of [AFNAN,AMMAR,MGR_P4])await assertFails(deleteDoc(doc(as(w),'job_applicants','c1')));
  });

  // ---- interviews
  const IV=(o)=>Object.assign({ref:'IV-001',applicant:'c1',opening:'o1',round:'Round 1',interviewer:'Hira Siddiqui',mode:'In person',date:'2026-12-19',time:'11:00',status:'Scheduled',rating:0,recommendation:'',feedback:'',createdBy:'afnan',createdAt:1000,doneAt:0,rev:1},o||{});
  for(const [w,label] of OWNERS.concat(MANAGERS)){
    await t('interviews: '+label+' books one, reads and lists',async()=>{
      await reset();
      await assertSucceeds(put(w,'interviews/i1',IV(by(w))));
      await assertSucceeds(rd(w,'interviews/i1'));
      await assertSucceeds(getDocs(collection(as(w),'interviews')));
    });
  }
  for(const [w,label] of OUTSIDERS){
    await t('interviews: '+label+' cannot read, list or book',async()=>{
      await reset();await seed('interviews/i1',IV());
      await assertFails(rd(w,'interviews/i1'));
      await assertFails(getDocs(collection(as(w),'interviews')));
      await assertFails(put(w,'interviews/i2',IV(Object.assign(by(w),{ref:'IV-002'}))));
    });
  }
  await t('interviews: QA reads, never writes',async()=>{
    await reset();await seed('interviews/i1',IV());
    await assertSucceeds(rd(QA,'interviews/i1'));
    await assertFails(put(QA,'interviews/i2',IV(Object.assign(by(QA),{ref:'IV-002'}))));
  });
  const badIv=[['an extra key',{score:9}],['already Done',{status:'Done',rating:4,recommendation:'Hire',doneAt:5}],['a rating at booking',{rating:3}],['feedback at booking',{feedback:'good'}],['rev 2',{rev:2}],
    ['an unknown round',{round:'Round 9'}],['an unknown mode',{mode:'Video'}],['no interviewer',{interviewer:''}],['a date in the wrong shape',{date:'19/12/2026'}],['a time in the wrong shape',{time:'3pm'}],['createdBy is somebody else',{createdBy:'ammar'}]];
  for(const [name,patch] of badIv){
    await t('interviews: booking refused when '+name,async()=>{
      await reset();
      await assertFails(put(AFNAN,'interviews/i1',IV(Object.assign({createdBy:'afnan'},patch))));
    });
  }
  const DONE=(o)=>Object.assign({},o,{rev:o.rev+1,status:'Done',rating:4,recommendation:'Hire',feedback:'Calm and quick.',doneAt:2000});
  for(const [w,label] of OWNERS.concat(MANAGERS)){
    await t('interviews: '+label+' saves feedback (Scheduled to Done) and may update it later',async()=>{
      await reset();const i=IV();await seed('interviews/i1',i);
      await assertSucceeds(put(w,'interviews/i1',DONE(i)));
      const d=DONE(i);
      await assertSucceeds(put(w,'interviews/i1',Object.assign({},d,{rev:d.rev+1,rating:5,feedback:'Even better.'})));
    });
  }
  const badFb=[['no rating',{rating:0}],['rating 6',{rating:6}],['no recommendation',{recommendation:''}],['an unknown recommendation',{recommendation:'Maybe'}],['the date changes',{date:'2026-12-25'}],['the interviewer changes',{interviewer:'Someone Else'}],
    ['the candidate changes',{applicant:'c2'}],['feedback over 1000 characters',{feedback:'x'.repeat(1001)}],['still Scheduled',{status:'Scheduled'}]];
  for(const [name,patch] of badFb){
    await t('interviews: feedback refused when '+name,async()=>{
      await reset();const i=IV();await seed('interviews/i1',i);
      await assertFails(put(AFNAN,'interviews/i1',Object.assign(DONE(i),patch)));
    });
  }
  await t('interviews: doneAt is kept when feedback is updated, and rev goes up by exactly one',async()=>{
    await reset();const i=IV();await seed('interviews/i1',i);const d=DONE(i);await seed('interviews/i1',d);
    await assertFails(put(AFNAN,'interviews/i1',Object.assign({},d,{rev:d.rev+1,doneAt:9999})));
    await assertFails(put(AFNAN,'interviews/i1',Object.assign({},d,{rating:5})));
    await assertFails(put(AFNAN,'interviews/i1',Object.assign({},d,{rev:d.rev+2,rating:5})));
  });
  await t('interviews: a worker cannot give feedback; nobody deletes one',async()=>{
    await reset();const i=IV();await seed('interviews/i1',i);
    await assertFails(put(WORKER,'interviews/i1',DONE(i)));
    for(const w of [AFNAN,AMMAR,MGR_P4])await assertFails(deleteDoc(doc(as(w),'interviews','i1')));
  });

  // ---- onboarding_tasks
  const ITEMS=(n)=>Array.from({length:n||13},(_,i)=>({label:'Step '+(i+1),owner:'HR',done:false,doneAt:0,doneBy:''}));
  const HIRE=(o)=>Object.assign({kind:'hire',employee:'e1',employeeName:'Danish Raza',designation:'Packer',joined:'2026-12-21',items:ITEMS(),startedBy:'afnan',startedAt:1000,updatedAt:1000,rev:1},o||{});
  const TPL=(o)=>Object.assign({kind:'template',items:ITEMS().map(x=>({label:x.label,owner:x.owner})),updatedBy:'afnan',updatedAt:1000,rev:1},o||{});
  for(const [w,label] of OWNERS.concat(MANAGERS)){
    await t('onboarding: '+label+' starts a checklist for a person, reads and lists',async()=>{
      await reset();
      await assertSucceeds(put(w,'onboarding_tasks/e1',HIRE({startedBy:w.u})));
      await assertSucceeds(rd(w,'onboarding_tasks/e1'));
      await assertSucceeds(getDocs(collection(as(w),'onboarding_tasks')));
    });
  }
  for(const [w,label] of OUTSIDERS){
    await t('onboarding: '+label+' cannot read, list or start one',async()=>{
      await reset();await seed('onboarding_tasks/e1',HIRE());
      await assertFails(rd(w,'onboarding_tasks/e1'));
      await assertFails(getDocs(collection(as(w),'onboarding_tasks')));
      await assertFails(put(w,'onboarding_tasks/e2',HIRE({employee:'e2',startedBy:w==='anon'?'':w.u})));
    });
  }
  await t('onboarding: QA reads, never writes',async()=>{
    await reset();await seed('onboarding_tasks/e1',HIRE());
    await assertSucceeds(rd(QA,'onboarding_tasks/e1'));
    await assertFails(put(QA,'onboarding_tasks/e2',HIRE({employee:'e2',startedBy:'claude'})));
  });
  const badHire=[['the employee field is not the document id',{employee:'e9'}],['an extra key',{salary:1}],['kind is template',{kind:'template'}],['no steps',{items:[]}],['41 steps',{items:ITEMS(41)}],['rev 2',{rev:2}],
    ['startedBy is somebody else',{startedBy:'ammar'}],['no name',{employeeName:''}]];
  for(const [name,patch] of badHire){
    await t('onboarding: start refused when '+name,async()=>{
      await reset();
      await assertFails(put(AFNAN,'onboarding_tasks/e1',HIRE(Object.assign({startedBy:'afnan'},patch))));
    });
  }
  const TICK=(h,i)=>Object.assign({},h,{rev:h.rev+1,updatedAt:2000,items:h.items.map((x,j)=>j===i?Object.assign({},x,{done:true,doneAt:2000,doneBy:'mustafa'}):x)});
  for(const [w,label] of OWNERS.concat(MANAGERS)){
    await t('onboarding: '+label+' ticks a step',async()=>{
      await reset();const h=HIRE();await seed('onboarding_tasks/e1',h);
      await assertSucceeds(put(w,'onboarding_tasks/e1',TICK(h,8)));
    });
  }
  await t('onboarding: a worker cannot tick, even their own checklist',async()=>{
    await reset();const h=HIRE({employee:'e1'});await seed('onboarding_tasks/e1',h);await seed('employees/e1',{name:'Danish Raza',username:WORKER.u});
    await assertFails(put(WORKER,'onboarding_tasks/e1',TICK(h,10)));
  });
  await t('onboarding: a tick cannot add or drop steps, rename the person, or skip the rev',async()=>{
    await reset();const h=HIRE();await seed('onboarding_tasks/e1',h);
    await assertFails(put(AFNAN,'onboarding_tasks/e1',Object.assign(TICK(h,0),{items:TICK(h,0).items.concat([{label:'Extra',owner:'HR',done:false,doneAt:0,doneBy:''}])})));
    await assertFails(put(AFNAN,'onboarding_tasks/e1',Object.assign(TICK(h,0),{items:TICK(h,0).items.slice(1)})));
    await assertFails(put(AFNAN,'onboarding_tasks/e1',Object.assign(TICK(h,0),{employeeName:'Somebody Else'})));
    await assertFails(put(AFNAN,'onboarding_tasks/e1',Object.assign({},TICK(h,0),{rev:1})));
    await assertFails(put(AFNAN,'onboarding_tasks/e1',Object.assign({},TICK(h,0),{rev:3})));
  });
  await t('onboarding template: owners create and change it; a manager reads it but cannot write it',async()=>{
    await reset();
    await assertFails(put(MGR_P4,'onboarding_tasks/template',TPL({updatedBy:'mustafa'})));
    await assertSucceeds(put(AFNAN,'onboarding_tasks/template',TPL()));
    await assertSucceeds(rd(MGR_P4,'onboarding_tasks/template'));
    const t1=TPL();
    await assertSucceeds(put(AMMAR,'onboarding_tasks/template',Object.assign({},t1,{rev:2,items:t1.items.concat([{label:'Tea with the team',owner:'HR'}])})));
    await assertFails(put(MGR_P4,'onboarding_tasks/template',Object.assign({},t1,{rev:3})));
    await assertFails(put(AFNAN,'onboarding_tasks/template',Object.assign({},t1,{rev:2})));
    await assertFails(put(AFNAN,'onboarding_tasks/template',TPL({items:[]})));
    await assertFails(put(AFNAN,'onboarding_tasks/template',TPL({kind:'hire'})));
  });
  await t('onboarding: nobody deletes a checklist or the template',async()=>{
    await reset();await seed('onboarding_tasks/e1',HIRE());await seed('onboarding_tasks/template',TPL());
    for(const w of [AFNAN,AMMAR,MGR_P4])for(const id of ['e1','template'])await assertFails(deleteDoc(doc(as(w),'onboarding_tasks',id)));
  });

  // =================================================================== Phase 6: user_accounts (proposed) and the real rules the Phase 6 writes meet
  const UA=(o)=>Object.assign({username:'emp-a',email:'emp-a@groovy.op',role:'worker',status:'active',employeeId:'e1',fingerprintAllowed:false},o||{});
  await t('user_accounts: owners and Mustafa read (Login column), the person reads their own; Arfat, another worker, an unapproved sign-in and anonymous do not',async()=>{
    await reset();await seed('user_accounts/u-emp-a',UA());
    for(const w of [AFNAN,AMMAR,MGR_P4,WORKER,QA])await assertSucceeds(rd(w,'user_accounts/u-emp-a'));
    for(const w of [MGR_P3,MGR_NOCLAIM,OTHER])await assertFails(rd(w,'user_accounts/u-emp-a'));
    await assertFails(rd(UNAPPROVED,'user_accounts/u-emp-a'));
    await assertFails(rd('anon','user_accounts/u-emp-a'));
  });
  await t('user_accounts: an owner changes ONLY fingerprintAllowed (true or false); nobody else, nothing else',async()=>{
    await reset();await seed('user_accounts/u-emp-a',UA());
    await assertSucceeds(put(AFNAN,'user_accounts/u-emp-a',UA({fingerprintAllowed:true})));
    await assertSucceeds(put(AMMAR,'user_accounts/u-emp-a',UA({fingerprintAllowed:false})));
    await assertFails(put(MGR_P4,'user_accounts/u-emp-a',UA({fingerprintAllowed:true})));
    await assertFails(put(MGR_P3,'user_accounts/u-emp-a',UA({fingerprintAllowed:true})));
    await assertFails(put(MGR_NOCLAIM,'user_accounts/u-emp-a',UA({fingerprintAllowed:true})));
    await assertFails(put('anon','user_accounts/u-emp-a',UA({fingerprintAllowed:true})));
    await assertFails(put(WORKER,'user_accounts/u-emp-a',UA({fingerprintAllowed:true})));
    await assertFails(put(OTHER,'user_accounts/u-emp-a',UA({fingerprintAllowed:true})));
    await assertFails(put(AFNAN,'user_accounts/u-emp-a',UA({fingerprintAllowed:'yes'})));
    await assertFails(put(AFNAN,'user_accounts/u-emp-a',UA({role:'manager'})));
    await assertFails(put(AFNAN,'user_accounts/u-emp-a',UA({status:'disabled',fingerprintAllowed:true})));
    await assertFails(put(AFNAN,'user_accounts/u-emp-a',UA({email:'x@y.z'})));
  });
  await t('user_accounts: no browser creates or deletes one, not even an owner',async()=>{
    await reset();
    await assertFails(put(AFNAN,'user_accounts/u-new',UA()));
    await seed('user_accounts/u-emp-a',UA());
    for(const w of [AFNAN,AMMAR,MGR_P4,WORKER])await assertFails(deleteDoc(doc(as(w),'user_accounts','u-emp-a')));
  });
  // The real rules, unchanged, for the writes the portal makes (hand-built shapes: the TypeScript builders are not run here).
  const upd=(w,p,patch)=>updateDoc(doc(as(w),...p.split('/')),patch);
  await t('real rules: an owner approves an advance (request + balance), a worker may not',async()=>{
    await reset();await seed('advance_requests/a1',{employeeId:'e1',status:'pending',amount:5000});await seed('employees/e1',{name:'Danish',advanceBalance:0});
    await assertSucceeds(upd(AFNAN,'advance_requests/a1',{status:'approved',approvedBy:'Afnan',approvedAt:1,paidVia:'cash'}));
    await assertSucceeds(upd(AFNAN,'employees/e1',{advanceBalance:5000,updatedAt:2}));
    await assertFails(upd(WORKER,'advance_requests/a1',{status:'paid'}));
  });
  await t('real rules: a policy save is a single-key owner update; a manager is refused; the log is owner only',async()=>{
    await reset();await seed('hrm_policies/main',{workingDaysPerMonth:30,gratuityRule:[]});
    await assertSucceeds(upd(AFNAN,'hrm_policies/main',{workingDaysPerMonth:26,lastUpdatedBy:'Afnan',lastUpdatedAt:1}));
    await assertFails(upd(MGR_P4,'hrm_policies/main',{workingDaysPerMonth:27}));
    await assertSucceeds(put(AFNAN,'policy_change_log/l1',{id:'l1',policyKey:'workingDaysPerMonth',oldValue:30,newValue:26,changedBy:'Afnan',changedAt:1,reason:'x',affectedEmployees:3,notificationsSent:[]}));
    await assertFails(put(MGR_P4,'policy_change_log/l2',{id:'l2',policyKey:'x'}));
  });
  await t('real rules: pay_rates are read by owners and Mustafa only; Arfat and a worker read nothing',async()=>{
    await reset();await seed('pay_rates/r1',{operation:'cutting',status:'active'});
    for(const w of [AFNAN,AMMAR,MGR_P4])await assertSucceeds(rd(w,'pay_rates/r1'));
    for(const w of [MGR_P3,WORKER])await assertFails(rd(w,'pay_rates/r1'));
    for(const w of [AFNAN,AMMAR,MGR_P4])await assertFails(deleteDoc(doc(as(w),'pay_rates','r1')));
  });
  await t('real rules: exits are written only by afnan, ammar and mustafa; Arfat and a worker are refused',async()=>{
    await reset();
    for(const w of [MGR_P3,WORKER])await assertFails(put(w,'employee_exits/e1',{employeeId:'e1',status:'draft'}));
    await assertFails(put(AFNAN,'employee_exits/e1',{employeeId:'e1',status:'draft'}));
  });

  // =================================================================== Phase 7: payroll writes against the REAL rules (no new rules proposed)
  const SLIP=(o)=>Object.assign({employeeId:'e1',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',status:'approved',netPayable:20000,purchaseIds:[],appliedLoans:[],appliedAdvances:[]},o||{});
  const PAY_FIELDS={status:'paid',paidAt:1,paidBy:'x',paidVia:'cash'};
  const payTx=(w,withBilling)=>{const db=as(w);return runTransaction(db,async tx=>{
    const sRef=doc(db,'payslips','s1');
    await tx.get(sRef);
    tx.update(sRef,Object.assign({},PAY_FIELDS,{paidAt:Date.now(),paidBy:w.u}));
    tx.update(doc(db,'employees','e1'),{advanceBalance:0,updatedAt:Date.now()});
    if(withBilling){
      tx.update(doc(db,'employee_purchases','p1'),{status:'billed',billedOnPayslip:'s1',billedAt:Date.now()});
      tx.set(doc(db,'piece_paid','gp1'),{gpId:'gp1',slipId:'s1',employeeId:'e1',qty:10,paidAt:Date.now(),by:w.u});
    }
  });};
  const seedPay=async()=>{
    await reset();
    await seed('payslips/s1',SLIP({purchaseIds:['p1']}));
    await seed('employees/e1',{name:'Danish',advanceBalance:500});
    await seed('employee_purchases/p1',{employeeId:'e1',status:'recorded',date:'2026-11-10',amount:900});
  };
  await t('real rules: mark paid (slip, balances, purchase billing, piece lock in one transaction) works for afnan, ammar and mustafa',async()=>{
    for(const w of [AFNAN,AMMAR,MGR_P4]){await seedPay();await assertSucceeds(payTx(w,true));}
  });
  await t('real rules: the same mark paid is refused for Arfat, a worker and the QA account',async()=>{
    for(const w of [MGR_P3,WORKER,QA]){await seedPay();await assertFails(payTx(w,true));}
  });
  await t('real rules: a purchase cannot be billed to a slip that does not list it',async()=>{
    await seedPay();await seed('payslips/s1',SLIP({purchaseIds:[]}));
    await assertFails(payTx(AFNAN,true));
  });
  await t('real rules: approve and unapprove are plain slip updates for an owner and Mustafa; a worker and Arfat are refused',async()=>{
    for(const w of [AFNAN,AMMAR,MGR_P4]){
      await reset();await seed('payslips/s1',SLIP({status:'draft'}));
      await assertSucceeds(upd(w,'payslips/s1',{status:'approved',approvedBy:w.u,approvedAt:1}));
      await assertSucceeds(upd(w,'payslips/s1',{status:'draft',approvedBy:null,approvedAt:null}));
    }
    for(const w of [MGR_P3,WORKER]){await reset();await seed('payslips/s1',SLIP({status:'draft'}));await assertFails(upd(w,'payslips/s1',{status:'approved'}));}
  });
  await t('real rules: a paid slip is never updated again, not even by an owner',async()=>{
    await reset();await seed('payslips/s1',SLIP({status:'paid',paidAt:1}));
    await assertFails(upd(AFNAN,'payslips/s1',{status:'approved'}));
    await assertFails(upd(MGR_P4,'payslips/s1',{netPayable:1}));
  });
  await t('real rules: a second piece lock for the same pass is refused, and a lock cannot be deleted',async()=>{
    await seedPay();await assertSucceeds(payTx(AFNAN,true));
    await assertFails(put(AFNAN,'piece_paid/gp1',{gpId:'gp1',slipId:'s2',employeeId:'e1',qty:10,paidAt:Date.now(),by:'afnan'}));
    await assertFails(deleteDoc(doc(as(AFNAN),'piece_paid','gp1')));
  });
  await t('real rules: a lock written under another name, or with a stale clock, is refused',async()=>{
    await reset();
    await assertFails(put(AFNAN,'piece_paid/gp2',{gpId:'gp2',slipId:'s1',employeeId:'e1',qty:1,paidAt:Date.now(),by:'ammar'}));
    await assertFails(put(AFNAN,'piece_paid/gp3',{gpId:'gp3',slipId:'s1',employeeId:'e1',qty:1,paidAt:Date.now()-3600000,by:'afnan'}));
  });
  await t('real rules: payroll runs are read by owners and Mustafa and written only by an owner',async()=>{
    await reset();await seed('payroll_runs/r1',{cycle:'monthly',periodStart:'2026-11-01'});
    for(const w of [AFNAN,AMMAR,MGR_P4])await assertSucceeds(rd(w,'payroll_runs/r1'));
    await assertFails(upd(MGR_P4,'payroll_runs/r1',{status:'x'}));
  });

  // =================================================================== shift_requests (proposed, Shift Requests screen)
  // An approver (afnan, ammar, mustafa) creates a request for a person and answers it; Arfat only reads; the person reads their own; QA reads.
  const NOW=()=>Date.now();
  const SQ=(o)=>Object.assign({employeeId:'e1',employeeName:'Employee A',department:'Stitching',shift:'office',fromDate:'2026-12-21',toDate:'2026-12-23',reason:'Covering the delivery desk.',
    status:'waiting',requestedBy:'mustafa',requestedByName:'Mustafa',createdAt:NOW(),decidedBy:'',decidedByName:'',decidedAt:0,decisionNote:''},o||{});
  const sqBy=w=>({requestedBy:w.u,requestedByName:w.u});
  const sqPut=(w,data,id)=>setDoc(doc(as(w),'shift_requests',id||'s1'),data);
  const sqDecide=(w,to,extra,id)=>updateDoc(doc(as(w),'shift_requests',id||'s1'),Object.assign({status:to,decidedBy:w.u||'anon',decidedByName:w.u||'anon',decidedAt:NOW(),decisionNote:''},extra||{}));

  for(const [w,label] of [[AFNAN,'owner afnan'],[AMMAR,'owner ammar'],[MGR_P4,'Mustafa']]){
    await t('shift_requests: '+label+' can create a well-formed request, read it back, list the collection and answer it',async()=>{
      await reset();
      await assertSucceeds(sqPut(w,SQ(sqBy(w))));
      await assertSucceeds(getDoc(doc(as(w),'shift_requests','s1')));
      await assertSucceeds(getDocs(collection(as(w),'shift_requests')));
      await assertSucceeds(sqDecide(w,'approved',{decisionNote:'Fine for those days.'}));
    });
    await t('shift_requests: '+label+' can reject, and can cancel a waiting one',async()=>{
      await reset();await seed('shift_requests/s1',SQ());await seed('shift_requests/s2',SQ());
      await assertSucceeds(sqDecide(w,'rejected',{},'s1'));
      await assertSucceeds(sqDecide(w,'cancelled',{},'s2'));
    });
  }
  await t('shift_requests: Arfat (a manager) reads and lists but cannot create, answer or delete',async()=>{
    await reset();await seed('shift_requests/s1',SQ());
    await assertSucceeds(getDoc(doc(as(MGR_P3),'shift_requests','s1')));
    await assertSucceeds(getDocs(collection(as(MGR_P3),'shift_requests')));
    await assertFails(sqPut(MGR_P3,SQ(sqBy(MGR_P3)),'s2'));
    await assertFails(sqDecide(MGR_P3,'approved'));
    await assertFails(deleteDoc(doc(as(MGR_P3),'shift_requests','s1')));
  });
  for(const [w,label] of [[WORKER,'a worker'],[UNAPPROVED,'an unapproved sign-in (no claims)'],['anon','an anonymous caller']]){
    await t('shift_requests: '+label+' cannot create, answer or list the collection',async()=>{
      await reset();await seed('shift_requests/s1',SQ({employeeId:'someone-else'}));
      await assertFails(sqPut(w,SQ(w==='anon'?{}:sqBy(w)),'s2'));
      await assertFails(sqDecide(w,'approved'));
      await assertFails(getDocs(collection(as(w),'shift_requests')));
      await assertFails(getDoc(doc(as(w),'shift_requests','s1')));
    });
  }
  await t('shift_requests: a worker reads only their OWN request (empId claim = employeeId), never another person\'s; a worker query must name the person',async()=>{
    await reset();await seed('shift_requests/mine',SQ({employeeId:'e1'}));await seed('shift_requests/theirs',SQ({employeeId:'e2'}));
    await assertSucceeds(getDoc(doc(as(WORKER),'shift_requests','mine')));
    await assertFails(getDoc(doc(as(WORKER),'shift_requests','theirs')));
    await assertSucceeds(getDocs(query(collection(as(WORKER),'shift_requests'),where('employeeId','==','e1'))));
    await assertFails(getDocs(query(collection(as(WORKER),'shift_requests'),where('employeeId','==','e2'))));
    await assertFails(sqDecide(WORKER,'approved','mine'));
  });
  await t('shift_requests: QA may read and list but never write',async()=>{
    await reset();await seed('shift_requests/s1',SQ());
    await assertSucceeds(getDoc(doc(as(QA),'shift_requests','s1')));
    await assertSucceeds(getDocs(collection(as(QA),'shift_requests')));
    await assertFails(sqPut(QA,SQ({requestedBy:'claude'}),'s2'));
    await assertFails(sqDecide(QA,'approved'));
    await assertFails(deleteDoc(doc(as(QA),'shift_requests','s1')));
  });
  await t('shift_requests: nobody deletes, not even an owner',async()=>{
    await reset();await seed('shift_requests/s1',SQ());
    for(const w of [AFNAN,AMMAR,MGR_P4])await assertFails(deleteDoc(doc(as(w),'shift_requests','s1')));
  });
  await t('shift_requests: a new request must start waiting with nothing decided',async()=>{
    await reset();
    for(const bad of [{status:'approved'},{decidedBy:'afnan'},{decidedAt:5},{decisionNote:'x'},{decidedByName:'x'}])await assertFails(sqPut(AFNAN,SQ(Object.assign(sqBy(AFNAN),bad)),'b1'));
  });
  await t('shift_requests: the shape is checked on create (keys, reason length, shift key, days, requestedBy, clock)',async()=>{
    await reset();
    const base=sqBy(AFNAN);
    await assertSucceeds(sqPut(AFNAN,SQ(Object.assign({},base,{reason:'abcde'})),'ok1'));
    await assertSucceeds(sqPut(AFNAN,SQ(Object.assign({},base,{reason:'x'.repeat(300),fromDate:'2026-12-21',toDate:'2026-12-21',shift:'cleaning'})),'ok2'));
    const bads=[{reason:'abcd'},{reason:'x'.repeat(301)},{reason:7},{shift:'night'},{shift:''},{shift:'Office'},{fromDate:'21-12-2026'},{toDate:'2026-12-20'},{fromDate:'x'},{employeeId:''},{employeeId:'x'.repeat(65)},
      {employeeName:''},{department:'x'.repeat(61)},{requestedBy:'mustafa'},{requestedByName:'x'.repeat(61)},{createdAt:1000},{createdAt:'now'},{extra:1}];
    for(const b of bads)await assertFails(sqPut(AFNAN,Object.assign(SQ(base),b),'bad'));
    const missing=SQ(base);delete missing.decisionNote;await assertFails(sqPut(AFNAN,missing,'bad'));
  });
  // 19 Dec 2026: custom shifts and department scope (customStart / customEnd / customLunch / scope keys are optional; shift 'custom' needs the three custom fields)
  const SQC=(o)=>SQ(Object.assign({shift:'custom',customStart:'08:00',customEnd:'17:00',customLunch:45},sqBy(AFNAN),o||{}));
  const sqNo=(o,ks)=>{const r=SQC(o);ks.forEach(k=>delete r[k]);return r;};
  await t('shift_requests: a custom shift 08:00-17:00 with a 45 or 60 minute lunch is accepted',async()=>{
    await reset();
    await assertSucceeds(sqPut(AFNAN,SQC(),'c1'));
    await assertSucceeds(sqPut(AFNAN,SQC({customLunch:60}),'c2'));
  });
  await t('shift_requests: a custom shift with a bad lunch, bad times, end not after start, or missing custom fields is refused',async()=>{
    await reset();
    for(const bad of [{customLunch:30},{customLunch:0},{customStart:'8:00'},{customEnd:'24:00'},{customStart:'08:60'},{customEnd:'08:00'},{customStart:'17:00',customEnd:'08:00'}])
      await assertFails(sqPut(AFNAN,SQC(bad),'bad'));
    await assertFails(sqPut(AFNAN,SQ(Object.assign({shift:'custom'},sqBy(AFNAN))),'bad'));           // custom with no custom keys at all
    await assertFails(sqPut(AFNAN,sqNo({},['customLunch']),'bad'));                                    // custom without lunch
  });
  await t('shift_requests: a non-custom shift may carry the custom keys only when they are empty; unknown shifts stay refused',async()=>{
    await reset();
    await assertSucceeds(sqPut(AFNAN,SQ(Object.assign({customStart:'',customEnd:'',customLunch:0},sqBy(AFNAN))),'n1'));
    for(const bad of [{customStart:'08:00'},{customEnd:'17:00'},{customLunch:45}])await assertFails(sqPut(AFNAN,SQ(Object.assign({},sqBy(AFNAN),bad)),'bad'));
    await assertFails(sqPut(AFNAN,SQ(Object.assign({shift:'night'},sqBy(AFNAN))),'bad'));
  });
  await t('shift_requests: department scope may have empty dates (person scope may not); scope must be person or department',async()=>{
    await reset();
    await assertSucceeds(sqPut(AFNAN,SQ(Object.assign({scope:'department',fromDate:'',toDate:''},sqBy(AFNAN))),'d1'));
    await assertSucceeds(sqPut(AFNAN,SQC({scope:'department',fromDate:'',toDate:''}),'d2'));
    await assertSucceeds(sqPut(AFNAN,SQ(Object.assign({scope:'department'},sqBy(AFNAN))),'d3'));
    await assertSucceeds(sqPut(AFNAN,SQ(Object.assign({scope:'person'},sqBy(AFNAN))),'d4'));
    await assertFails(sqPut(AFNAN,SQ(Object.assign({fromDate:'',toDate:''},sqBy(AFNAN))),'bad'));
    await assertFails(sqPut(AFNAN,SQ(Object.assign({scope:'person',fromDate:'',toDate:''},sqBy(AFNAN))),'bad'));
    await assertFails(sqPut(AFNAN,SQ(Object.assign({scope:'zzz'},sqBy(AFNAN))),'bad'));
  });
  await t('shift_requests: only an approver creates a custom shift (Arfat is refused, Mustafa may)',async()=>{
    await reset();await seedPeople();
    await assertFails(sqPut(MGR_P3,SQC(sqBy(MGR_P3)),'x1'));
    await assertSucceeds(sqPut(MGR_P4,SQC(sqBy(MGR_P4)),'x2'));
  });
  await t('shift_requests: a waiting request can only move to approved, rejected or cancelled, and answered ones are final (except an approval can be cancelled)',async()=>{
    await reset();
    await seed('shift_requests/w',SQ());await seed('shift_requests/a',SQ({status:'approved',decidedBy:'afnan',decidedByName:'Afnan',decidedAt:1}));
    await seed('shift_requests/r',SQ({status:'rejected',decidedBy:'afnan',decidedByName:'Afnan',decidedAt:1}));await seed('shift_requests/c',SQ({status:'cancelled',decidedBy:'afnan',decidedByName:'Afnan',decidedAt:1}));
    await assertFails(sqDecide(AFNAN,'waiting',{},'w'));
    await assertFails(sqDecide(AFNAN,'bogus',{},'w'));
    await assertFails(sqDecide(AFNAN,'rejected',{},'a'));     // an approval is not turned into a rejection, only cancelled
    await assertFails(sqDecide(AFNAN,'approved',{},'r'));
    await assertFails(sqDecide(AFNAN,'approved',{},'c'));
    await assertFails(sqDecide(AFNAN,'waiting',{},'a'));
    await assertSucceeds(sqDecide(AFNAN,'cancelled',{},'a'));
  });
  await t('shift_requests: a decision is signed in the approver\'s own name, on the server clock, with a note of at most 200 characters',async()=>{
    await reset();await seed('shift_requests/s1',SQ());
    await assertFails(sqDecide(AFNAN,'approved',{decidedBy:'ammar'}));
    await assertFails(sqDecide(AFNAN,'approved',{decidedAt:1}));
    await assertFails(sqDecide(AFNAN,'approved',{decidedAt:'now'}));
    await assertFails(sqDecide(AFNAN,'approved',{decidedByName:'x'.repeat(61)}));
    await assertFails(sqDecide(AFNAN,'approved',{decisionNote:'x'.repeat(201)}));
    await assertFails(sqDecide(AFNAN,'approved',{decisionNote:5}));
    await assertSucceeds(sqDecide(AFNAN,'approved',{decisionNote:'x'.repeat(200)}));
  });
  await t('shift_requests: every other field is immutable (person, shift, days, reason, who asked, when)',async()=>{
    await reset();
    for(const ch of [{employeeId:'e9'},{employeeName:'Other'},{department:'Cutting'},{shift:'cutting'},{fromDate:'2026-12-01'},{toDate:'2026-12-31'},{reason:'A new reason.'},{requestedBy:'afnan'},{requestedByName:'Z'},{createdAt:NOW()},{extra:1}]){
      await seed('shift_requests/s1',SQ());
      await assertFails(sqDecide(AFNAN,'approved',ch));
    }
    await seed('shift_requests/s1',SQ());
    await assertFails(updateDoc(doc(as(AFNAN),'shift_requests','s1'),{reason:'Changed after the fact.'}));
    await assertFails(updateDoc(doc(as(AFNAN),'shift_requests','s1'),{shift:'cutting'}));
    await assertFails(setDoc(doc(as(AFNAN),'shift_requests','s1'),SQ({shift:'cutting',requestedBy:'afnan'})));
  });
  await t('shift_requests: the rules proposal touches no other collection',async()=>{
    const names=[...SHIFTREQ.matchAll(/^\s*match\s+\/([a-z_]+)\//gm)].map(m=>m[1]);
    if(names.join(',')!=='shift_requests')throw new Error('matches: '+names.join(','));
  });

  // ---- QA (claude@groovy.op): reads every collection the portal reads, writes none. The portal itself refuses every write for QA before any
  // network call (hrm-portal/src/data/readOnly.ts); this is the second fence, the rules, against the REAL firestore.rules (the portal blocks are merged in).
  // The portal's collections are read from registry.ts so a new one cannot be forgotten. The check is a DIFFERENTIAL: wherever an owner or Mustafa can
  // read a document, QA must too (list and get); and QA must be refused create, merge-set, update and delete everywhere. ma_* stays refused.
  const portalCollections=[...new Set([...fs.readFileSync(path.join(REPO,'hrm-portal/src/data/registry.ts'),'utf8').matchAll(/collection:\s*'([a-z_]+)'/g)].map(m=>m[1]))];
  await t('QA: the registry names the portal collections (guard against an empty list)',async()=>{
    if(portalCollections.length<28)throw new Error('only '+portalCollections.length+' collections found in registry.ts');
    for(const c of ['employees','payslips','payroll_runs','loans','advance_requests','job_openings','kiosk_requests','announcements','user_accounts','hrm_policies'])if(!portalCollections.includes(c))throw new Error('missing '+c);
  });
  let qaReadable=0;const qaNobody=[];
  for(const col of portalCollections){
    await t('QA reads '+col+' wherever an owner or Mustafa can, and writes nothing there',async()=>{
      await reset();
      await seed(col+'/q1',{name:'x',status:'active',createdAt:1,username:'someone',employeeId:'e1'});
      const refs=[];
      for(const w of [AFNAN,AMMAR,MGR_P4]){
        let g=true,l=true;
        try{await assertSucceeds(rd(w,col+'/q1'));}catch(e){g=false;}
        try{await assertSucceeds(getDocs(collection(as(w),col)));}catch(e){l=false;}
        refs.push({g,l});
      }
      const refGet=refs.some(r=>r.g),refList=refs.some(r=>r.l);
      if(refGet)await assertSucceeds(rd(QA,col+'/q1'));
      if(refList)await assertSucceeds(getDocs(collection(as(QA),col)));
      if(refGet||refList)qaReadable++;else qaNobody.push(col);
      await assertFails(put(QA,col+'/q-new',{name:'y',status:'active',createdAt:2}));
      await assertFails(setDoc(doc(as(QA),col,'q1'),{name:'z'},{merge:true}));
      await assertFails(updateDoc(doc(as(QA),col,'q1'),{name:'z'}));
      await assertFails(deleteDoc(doc(as(QA),col,'q1')));
      await assertFails(addDoc(collection(as(QA),col),{name:'w',status:'active'}));
    });
  }
  await t('QA: at least 28 of the portal\'s collections are readable by QA (the rest are refused to every role and are listed)',async()=>{
    if(qaReadable<28)throw new Error('only '+qaReadable+' readable; nobody can read: '+qaNobody.join(', '));
    console.log('       QA-readable: '+qaReadable+' of '+portalCollections.length+'; no role can read (no rule yet): '+(qaNobody.join(', ')||'none'));
  });
  await t('QA: a transaction that writes (mark paid shape) is refused too',async()=>{
    await reset();await seed('employees/e1',{name:'x',username:'x',advanceBalance:0});
    {const db=as(QA);await assertFails(runTransaction(db,async tx=>{tx.update(doc(db,'employees','e1'),{advanceBalance:5});}));}
  });
  await t('QA: the Master Accounts family stays refused (ma_*, owner-only by design)',async()=>{
    await reset();await seed('ma_accounts/m1',{name:'x'});
    await assertFails(rd(QA,'ma_accounts/m1'));await assertFails(getDocs(collection(as(QA),'ma_accounts')));
    await assertSucceeds(rd(AFNAN,'ma_accounts/m1'));
  });
  await t('QA: every proposed rules file starts each read rule with isQaRead()',async()=>{
    for(const [name,txt] of [['kiosk',KIOSK],['announcements',ANN],['recruitment',RECRUIT],['user_accounts',USERACC],['shift_requests',SHIFTREQ]]){
      const reads=txt.split('\n').filter(l=>/^\s*allow\s+(read|get|list)\b/.test(l)||/^\s*allow\s+(get|list|read)\s*,/.test(l));
      if(!reads.length)throw new Error(name+': no read rule found');
      for(const l of reads)if(!/:\s*if\s+isQaRead\(\)\s*\|\|/.test(l))throw new Error(name+': read rule without isQaRead(): '+l.trim());
    }
  });

  // =================================================================== hrm_notifications (locked 18 Dec 2026)
  const NOTE=(o)=>Object.assign({id:'n1',type:'info',title:'t',message:'m',forUser:'emp-a',forRole:'',relatedTo:'',createdAt:1,readBy:[],priority:'normal',actionRequired:false,actionUrl:''},o||{});
  const SARA=P('daniyal'); // a board user: staff, not an owner, not Mustafa
  for(const [w,label] of [[AFNAN,'owner'],[AMMAR,'owner ammar'],[MGR_P4,'Mustafa'],[SARA,'other staff (board user)']])
    await t('hrm_notifications: '+label+' can create a notice',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'hrm_notifications','n1'),NOTE()));});
  for(const [w,label] of [[WORKER,'a worker'],[OTHER,'another worker'],[UNAPPROVED,'an unapproved sign-in'],['anon','anonymous']])
    await t('hrm_notifications: '+label+' cannot create a notice',async()=>{await reset();await assertFails(setDoc(doc(as(w),'hrm_notifications','n1'),NOTE()));});
  await t('hrm_notifications: QA can still create its own notice only',async()=>{
    await reset();await assertSucceeds(setDoc(doc(as(QA),'hrm_notifications','q1'),NOTE({forUser:'claude'})));
    await assertFails(setDoc(doc(as(QA),'hrm_notifications','q2'),NOTE({forUser:'emp-a'})));
  });
  await t('hrm_notifications: the person it targets reads it (get and a forUser query)',async()=>{
    await reset();await seed('hrm_notifications/n1',NOTE());
    await assertSucceeds(getDoc(doc(as(WORKER),'hrm_notifications','n1')));
    await assertSucceeds(getDocs(query(collection(as(WORKER),'hrm_notifications'),where('forUser','==','emp-a'))));
  });
  await t('hrm_notifications: forRole all reaches every signed-in person; forRole worker only workers',async()=>{
    await reset();await seed('hrm_notifications/all',NOTE({id:'all',forUser:'',forRole:'all'}));await seed('hrm_notifications/wk',NOTE({id:'wk',forUser:'',forRole:'worker'}));
    await assertSucceeds(getDoc(doc(as(OTHER),'hrm_notifications','all')));await assertSucceeds(getDoc(doc(as(OTHER),'hrm_notifications','wk')));
    await assertFails(getDoc(doc(as(MGR_P3),'hrm_notifications','wk')));
    await assertSucceeds(getDocs(query(collection(as(OTHER),'hrm_notifications'),where('forRole','==','all'))));
  });
  await t('hrm_notifications: another employee cannot read it, get or list',async()=>{
    await reset();await seed('hrm_notifications/n1',NOTE());
    await assertFails(getDoc(doc(as(OTHER),'hrm_notifications','n1')));
    await assertFails(getDocs(collection(as(OTHER),'hrm_notifications')));
    await assertFails(getDocs(query(collection(as(OTHER),'hrm_notifications'),where('forUser','==','emp-a'))));
  });
  await t('hrm_notifications: owners read any notice and list the collection; anonymous cannot',async()=>{
    await reset();await seed('hrm_notifications/n1',NOTE());
    for(const w of [AFNAN,AMMAR]){await assertSucceeds(getDoc(doc(as(w),'hrm_notifications','n1')));await assertSucceeds(getDocs(collection(as(w),'hrm_notifications')));}
    await assertFails(getDoc(doc(as('anon'),'hrm_notifications','n1')));
  });
  await t('hrm_notifications: QA reads any notice and lists',async()=>{
    await reset();await seed('hrm_notifications/n1',NOTE());
    await assertSucceeds(getDoc(doc(as(QA),'hrm_notifications','n1')));await assertSucceeds(getDocs(collection(as(QA),'hrm_notifications')));
  });
  await t('hrm_notifications: the target can add themself to readBy and nothing else; others cannot',async()=>{
    await reset();await seed('hrm_notifications/n1',NOTE());
    await assertSucceeds(updateDoc(doc(as(WORKER),'hrm_notifications','n1'),{readBy:['emp-a']}));
    await assertFails(updateDoc(doc(as(WORKER),'hrm_notifications','n1'),{title:'changed'}));
    await assertFails(updateDoc(doc(as(OTHER),'hrm_notifications','n1'),{readBy:['emp-b']}));
  });
  await t('hrm_notifications: owner can update and delete; Mustafa and workers cannot delete',async()=>{
    await reset();await seed('hrm_notifications/n1',NOTE());
    await assertSucceeds(updateDoc(doc(as(AFNAN),'hrm_notifications','n1'),{title:'edited'}));
    await assertFails(deleteDoc(doc(as(MGR_P4),'hrm_notifications','n1')));
    await assertFails(deleteDoc(doc(as(WORKER),'hrm_notifications','n1')));
    await assertSucceeds(deleteDoc(doc(as(AFNAN),'hrm_notifications','n1')));
  });
  // The query shapes js/hrm.js _hrmLoadNotifs issues (one per forUser / forRole value, never combined with orderBy).
  await t('hrm_notifications: constrained bell queries are allowed (worker, manager); the old unfiltered orderBy query is refused',async()=>{
    await reset();await seed('hrm_notifications/n1',NOTE());await seed('hrm_notifications/all',NOTE({id:'all',forUser:'',forRole:'all'}));
    await seed('hrm_notifications/wk',NOTE({id:'wk',forUser:'',forRole:'worker'}));await seed('hrm_notifications/mg',NOTE({id:'mg',forUser:'',forRole:'manager'}));
    await seed('hrm_notifications/om',NOTE({id:'om',forUser:'',forRole:'owner_manager'}));
    const q=(w,f,v)=>getDocs(query(collection(as(w),'hrm_notifications'),where(f,'==',v)));
    await assertSucceeds(q(WORKER,'forUser','emp-a'));await assertSucceeds(q(WORKER,'forRole','all'));await assertSucceeds(q(WORKER,'forRole','worker'));
    for(const m of [MGR_P4,MGR_P3]){
      await assertSucceeds(q(m,'forUser',m.u));await assertSucceeds(q(m,'forRole','all'));await assertSucceeds(q(m,'forRole','manager'));await assertSucceeds(q(m,'forRole','owner_manager'));
    }
    await assertFails(getDocs(query(collection(as(WORKER),'hrm_notifications'),orderBy('createdAt','desc'))));
    await assertFails(getDocs(query(collection(as(MGR_P4),'hrm_notifications'),orderBy('createdAt','desc'))));
    await assertFails(q(WORKER,'forRole','manager'));await assertFails(q(WORKER,'forRole','owner_manager'));await assertFails(q(MGR_P4,'forRole','worker'));
    await assertSucceeds(getDocs(query(collection(as(AFNAN),'hrm_notifications'),orderBy('createdAt','desc'))));
  });
  await t('payslips: a paid payslip cannot be deleted, even by an owner; an unpaid one can',async()=>{
    await reset();await seed('payslips/p1',{status:'paid',employeeId:'e1'});await seed('payslips/p2',{status:'draft',employeeId:'e1'});
    await assertFails(deleteDoc(doc(as(AFNAN),'payslips','p1')));await assertFails(deleteDoc(doc(as(MGR_P4),'payslips','p1')));
    await assertSucceeds(deleteDoc(doc(as(AFNAN),'payslips','p2')));
  });

  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

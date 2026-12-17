/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-portal.js — HRM portal Phase 2: the PROPOSED rules for kiosk_requests, announcements and announcement_reads,
   in the REAL Firestore emulator. Nothing here is published: the proposals live in hrm-portal/rules/*.rules.txt. This test splices them
   into a COPY of the repo's real firestore.rules (so signedIn / isOwner / isManager / isOM / isQaRead are the real ones) and checks a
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
const {doc,setDoc,getDoc,getDocs,deleteDoc,collection,query,where}=dep('firebase/firestore');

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

/** Splice a proposal into a copy of the real rules, before the two closing braces (match /documents and service). */
function splice(base,snippets){
  const trimmed=base.replace(/\s+$/,'');
  const last=trimmed.lastIndexOf('}'),prev=trimmed.lastIndexOf('}',last-1);
  return trimmed.slice(0,prev)+'\n'+snippets.join('\n')+'\n'+trimmed.slice(prev);
}

(async()=>{
  const BASE=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const KIOSK=fs.readFileSync(path.join(REPO,'hrm-portal/rules/kiosk_requests.rules.txt'),'utf8');
  const ANN=fs.readFileSync(path.join(REPO,'hrm-portal/rules/announcements.rules.txt'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-portal',firestore:Object.assign({rules:splice(BASE,[KIOSK,ANN])},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,Object.assign({email:w.email},w.claims)).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const reset=()=>env.clearFirestore();
  const seedPeople=async()=>{await seed('employees/e-p4',{name:'Manager Four',username:'mustafa',paygrade:'P4'});await seed('employees/e-p3',{name:'Manager Three',username:'arfat',paygrade:'P3'});};

  // ---- the status quo, so the proposals are known to be what changes it
  await t('status quo: the real firestore.rules (no proposal) has no rule for kiosk_requests or announcements: even the owner is refused',async()=>{
    const e2=await initializeTestEnvironment({projectId:'demo-portal-base',firestore:Object.assign({rules:BASE},hostOpt())});
    const db=e2.authenticatedContext(AFNAN.uid,{email:AFNAN.email}).firestore();
    await assertFails(getDoc(doc(db,'kiosk_requests','x')));
    await assertFails(getDoc(doc(db,'announcements','x')));
    await assertFails(setDoc(doc(db,'announcement_reads','a_afnan'),{announcementId:'a',username:'afnan',readAt:1}));
    await e2.cleanup();
  });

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
  for(const [w,label] of [[AFNAN,'owner afnan'],[AMMAR,'owner ammar'],[MGR_P4,'manager mustafa'],[MGR_NOCLAIM,'manager arfat (no claims)']]){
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
  for(const [w,label] of [[WORKER,'worker'],[UNAPPROVED,'unapproved sign-in'],['anon','anonymous'],[QA,'QA']]){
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

  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

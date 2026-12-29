/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-openings.js — Hiring requests need a yes from BOTH owners (Dec 2026): the job_openings rules of firestore.hrm.rules in the REAL Firestore emulator.

   Proves: a manager can file a pending request and cannot approve; an owner who files has their own yes; owner A cannot write owner B's slot; one yes alone cannot open;
   both yes opens (status Open + approved in the same write); one no (with a reason) declines for good; an edit of a main detail must clear the yeses and a note edit must not;
   the requester can withdraw; old documents (no apprState) behave exactly as before and cannot join the approval step.
   Not published anywhere: this checks the rules FILE (firestore.hrm.rules and the same text in hrm-portal/rules/hiring-approval.patch.txt's source). All names are invented.

   Not a *.test.js on purpose (needs firebase-tools, the emulator and Java; CI installs nothing). Run by hand when those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-openings "node tests/rules-emulator-hrm-openings.js"

   Environment: RULES_FILE=<path> tests a different ruleset (for example the live text with the patch applied); T_ONLY=<regex> runs only matching tests; D_FAILFAST=1 stops at the first failure.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,deleteDoc}=dep('firebase/firestore');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op',u});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),ARFAT=P('arfat'),WORKER=P('emp-a');
let pass=0,fail=0;
const T_ONLY=process.env.T_ONLY?new RegExp(process.env.T_ONLY,'i'):null;
async function t(name,fn){
  if(T_ONLY&&!T_ONLY.test(name))return;
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);if(process.env.D_FAILFAST){console.log('FAILFAST: stopped at the first failure');process.exit(1);}}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

// a request as the portal writes it (a Draft waiting for approval), and an old one (no approval keys, Open)
const OLD=(o)=>Object.assign({ref:'OP-001',title:'Packer',dept:'Fulfilment',desig:'Packer',reportsTo:'',location:'Karachi factory',employmentType:'Full time',workplaceType:'On site',vacancies:3,shift:'',issueDate:'',closeDate:'',urgent:false,description:'',responsibilities:[],education:'Matric',expMin:0,expMax:2,mustSkills:['Packing'],niceSkills:[],languages:[],machines:[],physical:'',docsNeeded:[],salaryMin:28000,salaryMax:32000,payType:'Fixed salary',overtime:false,benefits:[],probationMonths:0,status:'Open',posted:'2026-12-18',createdBy:'afnan',createdByName:'Afnan',createdAt:1000,updatedAt:1000,rev:1,grade:2,notes:'',neededBy:''},o||{});
const YES=(at)=>({v:'yes',at:at||'2026-12-27T10:00:00.000Z'});
const NO=(reason)=>({v:'no',at:'2026-12-27T11:00:00.000Z',reason});
const PEND=(o)=>Object.assign(OLD({status:'Draft',createdBy:'mustafa',createdByName:'Mustafa',apprState:'pending',appr:{},apprHist:[{at:1000,t:'Mustafa sent it for approval.'}]}),o||{});
const NEXT=(o,patch)=>Object.assign({},o,{rev:o.rev+1,updatedAt:2000},patch||{});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.hrm.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-openings',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const reset=()=>env.clearFirestore();
  const put=(w,p,data)=>setDoc(doc(as(w),...p.split('/')),data);
  const A='job_openings/o1';

  // ---- creating
  await t('a manager files a pending request (no answers) and reads it',async()=>{
    await reset();
    for(const m of [MUSTAFA,ARFAT]){await assertSucceeds(put(m,'job_openings/'+m.u,PEND({createdBy:m.u})));await assertSucceeds(getDoc(doc(as(m),'job_openings',m.u)));}
  });
  await t('a manager cannot file it open, approved, with an answer in any slot, or as somebody else',async()=>{
    await reset();
    await assertFails(put(MUSTAFA,A,OLD({createdBy:'mustafa'})));
    await assertFails(put(MUSTAFA,A,PEND({status:'Open',apprState:'approved'})));
    await assertFails(put(MUSTAFA,A,PEND({appr:{mustafa:YES()}})));
    await assertFails(put(MUSTAFA,A,PEND({appr:{ammar:YES()}})));
    await assertFails(put(MUSTAFA,A,PEND({createdBy:'ammar'})));
    await assertFails(put(MUSTAFA,A,PEND({apprState:'declined'})));
  });
  await t('an owner files with their own yes only (or with none)',async()=>{
    await reset();
    await assertSucceeds(put(AMMAR,'job_openings/a',PEND({createdBy:'ammar',appr:{ammar:YES()}})));
    await assertSucceeds(put(AFNAN,'job_openings/b',PEND({createdBy:'afnan',appr:{afnan:YES()}})));
    await assertSucceeds(put(AFNAN,'job_openings/c',PEND({createdBy:'afnan',appr:{}})));
  });
  await t('an owner cannot file with the other owner\'s yes, with both yeses, with a no, or straight to Open (the old way)',async()=>{
    await reset();
    await assertFails(put(AFNAN,A,PEND({createdBy:'afnan',appr:{ammar:YES()}})));
    await assertFails(put(AFNAN,A,PEND({createdBy:'afnan',appr:{afnan:YES(),ammar:YES()}})));
    await assertFails(put(AFNAN,A,PEND({createdBy:'afnan',appr:{afnan:NO('x')}})));
    await assertFails(put(AFNAN,A,OLD({createdBy:'afnan'})));
    await assertFails(put(AFNAN,A,PEND({createdBy:'afnan',status:'Open'})));
    await assertFails(put(AFNAN,A,PEND({createdBy:'afnan',channels:[{channel:'Rozee',postedOn:'2026-12-20',link:'',responses:0,postedBy:'x',status:'Live'}]})));
  });
  await t('a worker, an unapproved sign-in and nobody cannot file',async()=>{
    await reset();
    await assertFails(put(WORKER,A,PEND({createdBy:'emp-a'})));
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(),'job_openings','o1'),PEND()));
  });

  // ---- answering
  await t('a manager cannot approve or decline, in either slot, nor change the status',async()=>{
    await reset();await seed(A,PEND({appr:{ammar:YES()}}));
    const o=PEND({appr:{ammar:YES()}});
    for(const m of [MUSTAFA,ARFAT]){
      await assertFails(put(m,A,NEXT(o,{appr:{ammar:YES(),afnan:YES()},apprState:'approved',status:'Open'})));
      await assertFails(put(m,A,NEXT(o,{appr:{ammar:YES(),afnan:YES()}})));
      await assertFails(put(m,A,NEXT(o,{appr:{ammar:YES(),mustafa:YES()}})));
      await assertFails(put(m,A,NEXT(o,{apprState:'declined',appr:{ammar:NO('x')}})));
      await assertFails(put(m,A,NEXT(o,{status:'Open'})));
    }
  });
  await t('one owner cannot write the other owner\'s slot',async()=>{
    await reset();const o=PEND();await seed(A,o);
    await assertFails(put(AFNAN,A,NEXT(o,{appr:{ammar:YES()}})));
    await assertFails(put(AMMAR,A,NEXT(o,{appr:{afnan:YES()}})));
    await assertFails(put(AFNAN,A,NEXT(o,{appr:{ammar:YES(),afnan:YES()},apprState:'approved',status:'Open'})));
    await assertSucceeds(put(AFNAN,A,NEXT(o,{appr:{afnan:YES()}})));
  });
  await t('a first yes keeps it pending; the slot cannot be written again with the other owner\'s answer overwritten',async()=>{
    await reset();const o=PEND({appr:{ammar:YES()}});await seed(A,o);
    await assertFails(put(AFNAN,A,NEXT(o,{appr:{ammar:NO('x'),afnan:YES()}})));
  });
  await t('one yes alone cannot open: Open or approved with one yes is refused, the second yes opens in the same write',async()=>{
    await reset();const o=PEND();await seed(A,o);
    await assertFails(put(AMMAR,A,NEXT(o,{appr:{ammar:YES()},status:'Open'})));
    await assertFails(put(AMMAR,A,NEXT(o,{appr:{ammar:YES()},apprState:'approved'})));
    await assertFails(put(AMMAR,A,NEXT(o,{appr:{ammar:YES()},apprState:'approved',status:'Open'})));
    await assertSucceeds(put(AMMAR,A,NEXT(o,{appr:{ammar:YES()}})));
    const one=NEXT(o,{appr:{ammar:YES()}});
    await assertFails(put(AFNAN,A,NEXT(one,{appr:{ammar:YES(),afnan:YES()}})));                     // both yes but still Draft and pending
    await assertFails(put(AFNAN,A,NEXT(one,{appr:{ammar:YES(),afnan:YES()},status:'Open'})));        // Open but not approved
    await assertFails(put(AFNAN,A,NEXT(one,{appr:{ammar:YES(),afnan:YES()},apprState:'approved'}))); // approved but not Open
    await assertSucceeds(put(AFNAN,A,NEXT(one,{appr:{ammar:YES(),afnan:YES()},apprState:'approved',status:'Open'})));
  });
  await t('a yes cannot declare the request approved while the other owner has not answered, whoever writes it',async()=>{
    await reset();const o=PEND({appr:{ammar:YES()}});await seed(A,o);
    await assertFails(put(AMMAR,A,NEXT(o,{apprState:'approved',status:'Open'})));
    await assertFails(put(AFNAN,A,NEXT(o,{appr:{ammar:YES(),afnan:{v:'no',at:'2026-12-27T11:00:00.000Z'}},apprState:'approved',status:'Open'})));
  });
  await t('one no declines for good: it needs a reason, keeps the other owner\'s yes, and the request is then closed',async()=>{
    await reset();const o=PEND({appr:{ammar:YES()}});await seed(A,o);
    await assertFails(put(AFNAN,A,NEXT(o,{appr:{ammar:YES(),afnan:{v:'no',at:'2026-12-27T11:00:00.000Z'}},apprState:'declined'})));     // no reason
    await assertFails(put(AFNAN,A,NEXT(o,{appr:{ammar:YES(),afnan:{v:'no',at:'2026-12-27T11:00:00.000Z',reason:''}},apprState:'declined'})));
    await assertSucceeds(put(AFNAN,A,NEXT(o,{appr:{ammar:YES(),afnan:NO('Headcount is full until March.')},apprState:'declined'})));
    const dec=NEXT(o,{appr:{ammar:YES(),afnan:NO('Headcount is full until March.')},apprState:'declined'});
    await seed(A,dec);
    await assertFails(put(AMMAR,A,NEXT(dec,{status:'Open',apprState:'approved',appr:{ammar:YES(),afnan:YES()}})));
    await assertFails(put(AFNAN,A,NEXT(dec,{appr:{ammar:YES(),afnan:YES()},apprState:'approved',status:'Open'})));
    await assertFails(put(AFNAN,A,NEXT(dec,{title:'Packer, night'})));
    await assertFails(put(MUSTAFA,A,NEXT(dec,{apprState:'pending'})));
    await assertFails(put(AFNAN,A,NEXT(dec,{status:'Open'})));
  });
  await t('an owner may change their own answer while the other has not answered (yes to no), and the first no declines',async()=>{
    await reset();const o=PEND({appr:{afnan:YES()}});await seed(A,o);
    await assertSucceeds(put(AFNAN,A,NEXT(o,{appr:{afnan:NO('Changed my mind')},apprState:'declined'})));
  });

  // ---- editing
  const main=[['title',{title:'Packer, night'}],['dept',{dept:'Stitching'}],['vacancies',{vacancies:4}],['grade',{grade:3}],['salaryMin',{salaryMin:27000}],['salaryMax',{salaryMax:33000}],['neededBy',{neededBy:'2027-01-05'}]];
  for(const [name,patch] of main){
    await t('editing '+name+' clears both yeses: kept yeses are refused, cleared ones accepted (requester and owners)',async()=>{
      const o=PEND({appr:{ammar:YES()}});
      for(const w of [MUSTAFA,AFNAN,AMMAR]){
        await reset();await seed(A,o);
        await assertFails(put(w,A,NEXT(o,patch)));
        await assertFails(put(w,A,NEXT(o,Object.assign({appr:{ammar:YES(),afnan:YES()}},patch))));
        await assertSucceeds(put(w,A,NEXT(o,Object.assign({appr:{}},patch))));
      }
    });
  }
  await t('editing only notes, skills or experience keeps the yeses (and clearing them is refused)',async()=>{
    const o=PEND({appr:{ammar:YES()}});
    for(const patch of [{notes:'Replacing Ali.'},{mustSkills:['Packing','Labelling']},{expMin:1,expMax:3}]){
      await reset();await seed(A,o);
      await assertFails(put(MUSTAFA,A,NEXT(o,Object.assign({appr:{}},patch))));
      await assertSucceeds(put(MUSTAFA,A,NEXT(o,patch)));
      await reset();await seed(A,o);
      await assertSucceeds(put(AFNAN,A,NEXT(o,patch)));
    }
  });
  await t('an edit cannot slip an answer in, open the request, or add channels; another manager cannot edit',async()=>{
    await reset();const o=PEND({appr:{ammar:YES()}});await seed(A,o);
    await assertFails(put(MUSTAFA,A,NEXT(o,{notes:'x',appr:{ammar:YES(),afnan:YES()}})));
    await assertFails(put(MUSTAFA,A,NEXT(o,{notes:'x',status:'Open'})));
    await assertFails(put(AFNAN,A,NEXT(o,{notes:'x',status:'Open',apprState:'approved'})));
    await assertFails(put(MUSTAFA,A,NEXT(o,{notes:'x',channels:[{channel:'Rozee',postedOn:'2026-12-20',link:'',responses:0,postedBy:'x',status:'Live'}]})));
    await assertFails(put(ARFAT,A,NEXT(o,{notes:'x'})));
    await assertFails(put(MUSTAFA,A,NEXT(o,{notes:'x',createdBy:'afnan'})));
    await assertFails(put(MUSTAFA,A,NEXT(o,{notes:'x',rev:5})));
  });

  // ---- withdrawing
  await t('the requester withdraws a pending request (declined, answers untouched); nobody else but an owner\'s no can close it',async()=>{
    await reset();const o=PEND({appr:{ammar:YES()}});await seed(A,o);
    await assertFails(put(ARFAT,A,NEXT(o,{apprState:'declined'})));
    await assertFails(put(MUSTAFA,A,NEXT(o,{apprState:'declined',appr:{}})));
    await assertFails(put(MUSTAFA,A,NEXT(o,{apprState:'declined',status:'Open'})));
    await assertSucceeds(put(MUSTAFA,A,NEXT(o,{apprState:'declined'})));
  });

  // ---- old documents and approved ones
  await t('an old document (no apprState) behaves as before: owners move it, add channels, nobody else touches it, nothing is deleted',async()=>{
    await reset();const o=OLD();await seed(A,o);
    await assertSucceeds(put(AFNAN,A,NEXT(o,{status:'On hold'})));
    await reset();await seed(A,o);
    await assertSucceeds(put(AMMAR,A,NEXT(o,{channels:[{channel:'Rozee',postedOn:'2026-12-20',link:'',responses:0,postedBy:'x',status:'Live'}]})));
    await assertFails(put(AFNAN,A,NEXT(o,{title:'Changed'})));
    await assertFails(put(MUSTAFA,A,NEXT(o,{status:'On hold'})));
    await assertFails(put(AFNAN,A,NEXT(o,{status:'On hold',apprState:'approved'})));
    await assertFails(put(AFNAN,A,NEXT(o,{apprState:'pending'})));
    await assertFails(deleteDoc(doc(as(AFNAN),'job_openings','o1')));
  });
  await t('an old Draft can still be edited and opened by one owner (it never had the approval step), but cannot be edited by a manager',async()=>{
    await reset();const o=OLD({status:'Draft',posted:''});await seed(A,o);
    await assertSucceeds(put(AFNAN,A,NEXT(o,{title:'Packer 2'})));
    await reset();await seed(A,o);
    await assertSucceeds(put(AFNAN,A,NEXT(o,{status:'Open',posted:'2026-12-27'})));
    await assertFails(put(MUSTAFA,A,NEXT(o,{title:'Packer 2'})));
  });
  await t('an approved request (both yes, Open) is moved by owners exactly like an old one: channels and status only, managers never',async()=>{
    const cur=Object.assign(PEND({appr:{ammar:YES(),afnan:YES()}}),{status:'Open',apprState:'approved',rev:3});
    await reset();await seed(A,cur);
    await assertSucceeds(put(AFNAN,A,NEXT(cur,{status:'On hold'})));
    await reset();await seed(A,cur);
    await assertSucceeds(put(AMMAR,A,NEXT(cur,{channels:[{channel:'Rozee',postedOn:'2026-12-20',link:'',responses:0,postedBy:'x',status:'Live'}]})));
    await assertFails(put(AFNAN,A,NEXT(cur,{title:'Changed'})));
    await assertFails(put(AFNAN,A,NEXT(cur,{appr:{}})));
    await assertFails(put(AFNAN,A,NEXT(cur,{apprState:'pending',status:'Draft'})));
    await assertFails(put(MUSTAFA,A,NEXT(cur,{status:'On hold'})));
    await assertFails(put(MUSTAFA,A,NEXT(cur,{channels:[{channel:'Rozee',postedOn:'2026-12-20',link:'',responses:0,postedBy:'x',status:'Live'}]})));
  });
  await t('the job_applicants create rule still needs an Open request: a pending one takes no applicant',async()=>{
    await reset();await seed(A,PEND());await seed('job_openings/o2',OLD());
    const cand=(o)=>({ref:'CA-001',fullName:'Hassan Raza',opening:o,stage:'Applied',stageAt:1000,source:'Walk-in',phone:'',cnicLast6:'',expectedSalary:0,applied:'2026-12-27',docs:[],notes:[{at:1000,by:'mustafa',text:'Added.'}],createdBy:'mustafa',createdAt:1000,updatedAt:1000,rev:1});
    await assertFails(put(MUSTAFA,'job_applicants/c1',cand('o1')));
    await assertSucceeds(put(MUSTAFA,'job_applicants/c2',cand('o2')));
  });

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

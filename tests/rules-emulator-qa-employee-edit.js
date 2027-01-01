/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-qa-employee-edit.js: the test login is look-only everywhere EXCEPT one narrow write: it may update the
   listed detail fields of an employee record, provided the same batch creates a fresh activity row (id carried in
   qaEditLog, row written as 'claude'). Creating or deleting an employee, its own record, owner-only keys, status / pay-type /
   bank / CNIC keys, and every other collection stay refused; every other role keeps its existing behaviour.

   Not a *.test.js on purpose (firebase-tools, emulator, Java; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-qaemp "node tests/rules-emulator-qa-employee-edit.js"
   RULES_FILE=<path> tests another ruleset (default: the repo firestore.rules). All names invented; demo- project id keeps the
   emulator offline. Checks the rules FILE, not what the Firebase Console has published.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const RULES_FILE=process.env.RULES_FILE||path.join(__dirname,'..','firestore.rules');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,collection,updateDoc,writeBatch,deleteDoc}=dep('firebase/firestore');
const P=u=>({uid:'u-'+u,email:u+'@groovy.op'});
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'};
let pass=0,fail=0;
async function t(n,f){try{await f();pass++;}catch(e){fail++;console.log('  FAIL '+n+' :: '+String(e.message||e).split('\n')[0]);}}
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-qaemp',firestore:{rules:fs.readFileSync(RULES_FILE,'utf8'),host:'127.0.0.1',port:+(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':')[1]}});
 const as=w=>env.authenticatedContext(w.uid,{email:w.email}).firestore();
 const seed=async()=>env.withSecurityRulesDisabled(async c=>{const db=c.firestore();
  await setDoc(doc(db,'employees/e1'),{name:'Demo One',username:'demo.one',basicSalary:50000,joinDate:'',status:'active',payType:'monthly',onPayroll:true,bankAccount:'x',cnic:'y',designation:'Tailor',qaEditLog:'old-log-0001'});
  await setDoc(doc(db,'employees/e3'),{name:'Demo Three',username:'demo.three',basicSalary:5,qaEditLog:'old-log-0001'});
  await setDoc(doc(db,'employees/e2'),{name:'Demo Claude',username:'claude',basicSalary:1,status:'active'});
 });
 await seed();
 let n=0; const id=()=>'qalog-'+(++n)+'-abcdef';
 const act=(db,lid,u)=>({ref:doc(db,'activity/'+lid),data:{user:'QA',u:u||'claude',role:'qa',action:'Employee salary changed',detail:'demo',ts:1,date:'2027-01-01'}});
 const edit=async(w,emp,patch,opt)=>{opt=opt||{};const db=as(w);const lid=opt.lid||id();const b=writeBatch(db);
  if(!opt.noAct){const a=act(db,lid,opt.actU);b.set(a.ref,a.data);}
  b.update(doc(db,'employees/'+emp),Object.assign({qaEditLog:lid},patch));return b.commit();};
 await t('QA salary+joinDate with a fresh activity row',()=>assertSucceeds(edit(QA,'e1',{basicSalary:60000,joinDate:'2025-03-01'})));
 await t('QA name/designation/phone',()=>assertSucceeds(edit(QA,'e1',{name:'Demo Uno',designation:'Cutter',phone:'0300'})));
 await t('QA grade keys with salary',()=>assertSucceeds(edit(QA,'e1',{basicSalary:70000,paygrade:'P3',paygradeBasis:'salary',paygradeFrom:'2027-01',paygradeSetAt:1,paygradeSetBy:'claude'})));
 await t('no activity row: refused',()=>assertFails(edit(QA,'e1',{basicSalary:1},{noAct:true})));
 await t('activity row in another name: refused',()=>assertFails(edit(QA,'e1',{basicSalary:1},{actU:'afnan'})));
 await t('log id not fresh (row already exists): refused',async()=>{await assertSucceeds(edit(QA,'e1',{basicSalary:2},{lid:'fixed-log-0001'}));await assertFails(edit(QA,'e1',{basicSalary:3},{lid:'fixed-log-0001'}));});
 await t('same log id as the one on the record: refused',()=>assertFails(edit(QA,'e3',{basicSalary:4},{lid:'old-log-0001'})));
 await t('short log id: refused',()=>assertFails(edit(QA,'e1',{basicSalary:4},{lid:'x'})));
 await t('update with no log field: refused',()=>assertFails(updateDoc(doc(as(QA),'employees/e1'),{basicSalary:5})));
 for(const k of ['status','payType','onPayroll','bankAccount','cnic','username','advanceBalance','loanBalance','cutMasterAlias','referenceIncome','exitDate','role','permissions','deactivatedReason','payCycle','loanMonthlyDeduction'])
  await t('QA cannot change '+k,()=>assertFails(edit(QA,'e1',{[k]:k==='onPayroll'?false:'zz'})));
 await t('QA cannot add an unknown key',()=>assertFails(edit(QA,'e1',{zzNew:1})));
 await t('QA cannot edit the record whose username is its own',()=>assertFails(edit(QA,'e2',{basicSalary:99})));
 await t('QA cannot create an employee',()=>assertFails(setDoc(doc(as(QA),'employees/e9'),{name:'New',qaEditLog:'abcdefghij1'})));
 await t('QA cannot delete an employee',()=>assertFails(deleteDoc(doc(as(QA),'employees/e1'))));
 await t('QA cannot write payslips',()=>assertFails(setDoc(doc(as(QA),'payslips/p1'),{status:'paid'})));
 await t('QA cannot write loans',()=>assertFails(setDoc(doc(as(QA),'loans/l1'),{status:'approved'})));
 await t('QA cannot write hrm_policies',()=>assertFails(setDoc(doc(as(QA),'hrm_policies/x'),{a:1})));
 await t('QA cannot write user_accounts',()=>assertFails(setDoc(doc(as(QA),'user_accounts/x'),{role:'owner'})));
 await t('QA still reads employees',()=>assertSucceeds(getDoc(doc(as(QA),'employees/e1'))));
 await t('QA can write an activity row in its own name',()=>assertSucceeds(setDoc(doc(as(QA),'activity/solo-row-0001'),{u:'claude',action:'x'})));
 await t('QA cannot write an activity row in another name',()=>assertFails(setDoc(doc(as(QA),'activity/solo-row-0002'),{u:'afnan',action:'x'})));
 await t('QA cannot update or delete an activity row',async()=>{await assertFails(updateDoc(doc(as(QA),'activity/solo-row-0001'),{action:'y'}));await assertFails(deleteDoc(doc(as(QA),'activity/solo-row-0001')));});
 for(const [w,nm,ok] of [[P('afnan'),'afnan',1],[P('ammar'),'ammar',1],[P('mustafa'),'mustafa',1],[P('arfat'),'arfat',1],[P('sara.khan'),'worker',0],[P('umair'),'umair',0]])
  await t(nm+' plain update '+(ok?'allowed':'refused'),()=>(ok?assertSucceeds:assertFails)(updateDoc(doc(as(w),'employees/e1'),{designation:'Lead'})));
 await t('mustafa still cannot set a piece owner key',()=>assertFails(updateDoc(doc(as(P('mustafa')),'employees/e1'),{cutMasterAlias:'q'})));
 await t('anonymous refused',()=>assertFails(updateDoc(doc(env.unauthenticatedContext().firestore(),'employees/e1'),{designation:'x'})));
 console.log(pass+' passed, '+fail+' failed');await env.cleanup();process.exit(fail?1:0);
})();

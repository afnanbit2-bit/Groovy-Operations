/* tests/rules-emulator-loan-terms.js: the loans rule patch that lets Mustafa correct an approved loan's installment, months and balance
   (hrm/loan-terms-rules/edits.json). Allowed and refused cases in the REAL Firestore emulator, on the live text with the patch applied (RULES_FILE).
   Run by hand (needs firebase-tools, Java):
     EMU_DEPS=/tmp/emu/node_modules RULES_FILE=<patched rules> /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-loans "node tests/rules-emulator-loan-terms.js"
   Invented names only. */
const fs=require('fs');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,runTransaction}=dep('firebase/firestore');
const P=u=>({uid:'u-'+u,email:u+'@groovy.op'});
const AFNAN=P('afnan'),MUSTAFA=P('mustafa'),ARFAT=P('arfat'),EMPA=P('emp-a');
let pass=0,fail=0;
async function t(n,f){try{await f();pass++;console.log('  ok   '+n);}catch(e){fail++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
const CALC={id:'l1',employeeId:'e1',employeeName:'Employee A',principal:30000,interestAmount:0,totalAmount:30000,calcInstallment:5000,calcMonths:6,gradeAtApproval:'P2',monthlyDeduction:5000,startMonth:'2026-12',endMonth:'2027-05',totalMonths:6,reason:'Sample',approvedBy:'AFNAN',approvedByU:'afnan',approvedAt:1790000100000,status:'active',paidVia:'',paidOn:'',remainingBalance:30000,paymentHistory:[],notes:'',requestedBy:'mustafa'};
const LEG={id:'l2',employeeId:'e1',employeeName:'Employee A',totalAmount:50000,monthlyDeduction:0,startMonth:'',endMonth:'',totalMonths:1,reason:'Opening balance',approvedBy:'AFNAN',approvedAt:1780000000000,status:'active',paidVia:'',paidOn:'',remainingBalance:50000,paymentHistory:[],notes:''};
const ED={editedAt:1790000500000,editedBy:'mustafa',editedByName:'MUSTAFA'};
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-loans',firestore:{rules:fs.readFileSync(process.env.RULES_FILE,'utf8'),host:'127.0.0.1',port:Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1])}});
  const as=w=>env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const reset=async(selfUser)=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();
    await setDoc(doc(d,'employees','e1'),{name:'Employee A',username:selfUser||'emp-a',status:'active'});
    await setDoc(doc(d,'employees','e2'),{name:'Employee M',username:'mustafa',status:'active'});
    await setDoc(doc(d,'loans','l1'),CALC);await setDoc(doc(d,'loans','l2'),LEG);
    await setDoc(doc(d,'loans','l3'),Object.assign({},CALC,{id:'l3',employeeId:'e2'}));
    await setDoc(doc(d,'loans','l4'),Object.assign({},CALC,{id:'l4',status:'completed',remainingBalance:0}));});};
  const U=(w,id,p)=>updateDoc(doc(as(w),'loans',id),p);
  const TERMS={monthlyDeduction:4000,calcInstallment:4000,calcMonths:8,remainingBalance:28000,termsHistory:[{at:1,by:'mustafa'}]};
  await t('Mustafa corrects installment, months, balance of another person\'s active calculated loan',async()=>{await reset();await assertSucceeds(U(MUSTAFA,'l1',Object.assign({},TERMS,ED)));});
  await t('Mustafa corrects a PAUSED loan too',async()=>{await reset();await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'loans','l1'),Object.assign({},CALC,{status:'paused'})));await assertSucceeds(U(MUSTAFA,'l1',Object.assign({},TERMS,ED)));});
  await t('Mustafa corrects a legacy opening-balance loan (installment 0 -> 4000, balance down)',async()=>{await reset();await assertSucceeds(U(MUSTAFA,'l2',Object.assign({monthlyDeduction:4000,remainingBalance:30000,termsHistory:[{at:1}]},ED)));});
  await t('REFUSED: his own loan',async()=>{await reset();await assertFails(U(MUSTAFA,'l3',Object.assign({},TERMS,ED)));});
  await t('REFUSED: without editedBy = himself',async()=>{await reset();await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{editedBy:'afnan'})));});
  await t('REFUSED: changing the principal / total / payment history',async()=>{await reset();
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{totalAmount:99999})));
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{principal:99999})));
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{paymentHistory:[{x:1}]})));
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{status:'completed'})));});
  await t('REFUSED: balance above the total, installment above the balance, months 0 or 61, balance 0, mismatched calcInstallment',async()=>{await reset();
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{remainingBalance:30001})));
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{monthlyDeduction:29000,calcInstallment:29000,remainingBalance:28000})));
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{calcMonths:0})));
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{calcMonths:61})));
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{remainingBalance:0,monthlyDeduction:0,calcInstallment:0})));
    await assertFails(U(MUSTAFA,'l1',Object.assign({},TERMS,ED,{calcInstallment:3999})));});
  await t('REFUSED: a completed loan',async()=>{await reset();await assertFails(U(MUSTAFA,'l4',Object.assign({},TERMS,ED)));});
  await t('REFUSED: Arfat (manager, not Mustafa), and a worker',async()=>{await reset();await assertFails(U(ARFAT,'l1',Object.assign({},TERMS,ED)));await assertFails(U(EMPA,'l1',Object.assign({},TERMS,ED)));});
  await t('still allowed: Mustafa reason and notes edit, and a payment write (unchanged rules)',async()=>{await reset();
    await assertSucceeds(U(MUSTAFA,'l1',Object.assign({reason:'x',notes:'y'},ED)));
    await assertSucceeds(U(MUSTAFA,'l1',{remainingBalance:25000,paymentHistory:[{month:'2026-12'}]}));});
  await t('an owner can still correct an active loan (live rule, unchanged)',async()=>{await reset();await assertSucceeds(U(AFNAN,'l1',Object.assign({},TERMS,{editedAt:1,editedBy:'afnan',editedByName:'AFNAN'})));});
  // The app's COMPLETE save (stores/loans.ts edit, terms): ONE transaction that reads the loan and the person, then updates the loan and the person's two loan figures.
  const SAVE=(w,loanId,empId,loanPatch)=>{const db=as(w);return runTransaction(db,async tx=>{
    const l=await tx.get(doc(db,'loans',loanId));const e=await tx.get(doc(db,'employees',empId));
    if(!l.exists()||!e.exists())throw new Error('missing');
    tx.update(doc(db,'loans',loanId),loanPatch);
    tx.update(doc(db,'employees',empId),{loanBalance:(e.data().loanBalance||0)-2000,loanMonthlyDeduction:4000,updatedAt:1790000500000});});};
  await t('the complete save as Mustafa (loan + the person\'s balance and monthly figure in one transaction) is allowed',async()=>{await reset();
    await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'employees','e1'),{name:'Employee A',username:'emp-a',status:'active',loanBalance:30000,loanMonthlyDeduction:5000}));
    await assertSucceeds(SAVE(MUSTAFA,'l1','e1',Object.assign({},TERMS,ED)));
    await env.withSecurityRulesDisabled(async c=>{const e=(await getDoc(doc(c.firestore(),'employees','e1'))).data();if(e.loanBalance!==28000||e.loanMonthlyDeduction!==4000)throw new Error('person not updated');});});
  await t('the complete save is refused as a whole on his own loan (nothing written)',async()=>{await reset();
    await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'employees','e2'),{name:'Employee M',username:'mustafa',status:'active',loanBalance:30000,loanMonthlyDeduction:5000}));
    await assertFails(SAVE(MUSTAFA,'l3','e2',Object.assign({},TERMS,ED)));
    await env.withSecurityRulesDisabled(async c=>{const e=(await getDoc(doc(c.firestore(),'employees','e2'))).data();if(e.loanBalance!==30000)throw new Error('person changed');});});
  await t('the complete save is refused as a whole when the loan part is not allowed (amount changed): the person is not touched either',async()=>{await reset();
    await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'employees','e1'),{name:'Employee A',username:'emp-a',status:'active',loanBalance:30000,loanMonthlyDeduction:5000}));
    await assertFails(SAVE(MUSTAFA,'l1','e1',Object.assign({},TERMS,ED,{totalAmount:1})));
    await env.withSecurityRulesDisabled(async c=>{const e=(await getDoc(doc(c.firestore(),'employees','e1'))).data();if(e.loanBalance!==30000)throw new Error('person changed');});});
  console.log('\n'+pass+' passed, '+fail+' failed');await env.cleanup();process.exit(fail?1:0);
})();

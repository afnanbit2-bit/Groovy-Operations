/* tests/rules-emulator-qc-claims.js: the QC supplier claims rules (rules-candidates/qc-claims.rules.txt) on the v2 candidate text, and the vendor book's own rule against the deduction row a claim writes, in the real Firestore emulator.
   Not a *.test.js: it needs firebase-tools, Java and @firebase/rules-unit-testing. From a scratch directory with its own firebase.json ({"emulators":{"firestore":{"port":8089}}}):
     EMU_DEPS=/tmp/emu/node_modules RULES_BASE=<candidate-final-v2.readable.rules> /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-qcl "node <repo>/tests/rules-emulator-qc-claims.js"
   Every vendor book document is built by the app (js/vendor-accounts-core.js, js/qc-claims-core.js). */
'use strict';
const fs=require('fs'),path=require('path');
const REPO=path.join(__dirname,'..'),BASE=process.env.RULES_BASE||'/mnt/project-files/qc-rules/release-package/v2/candidate-final-v2.readable.rules';
const blk=fs.readFileSync(path.join(REPO,'rules-candidates/qc-claims.rules.txt'),'utf8').split('\n').filter(l=>!l.startsWith('//')).join('\n');
const cand=fs.readFileSync(BASE,'utf8').replace('function isGpManager() {',blk+'function isGpManager() {');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),{doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,writeBatch}=dep('firebase/firestore');
const core=require('./harness.js').loadApp({files:['js/store-accounts.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js','js/qc-claims-core.js']}),J=JSON.stringify;
const V=(fn,...a)=>JSON.parse(core.run(`JSON.stringify(${fn}(${a.map(x=>J(x)).join(',')}))`));   // through JSON: a harness object belongs to another realm

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-qcl',firestore:{rules:cand}});
  const as=u=>env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore(),now=()=>Date.now(),me=u=>({by:u,at:now()}),day=V('vacToday',now());
  const F={};['afnan','ammar','mustafa','shahmeer','faizan','raees','claude'].forEach(u=>{F[u]=as(u);});
  const vr=(no,name)=>({kind:'vendor',no,vendor:no,date:'2026-01-01',amount:0,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],name,names:[],stores:[]}),VS=[vr('V-nisa01','Nisa Embroidery')];
  await env.withSecurityRulesDisabled(async x=>{for(const v of VS)await setDoc(doc(x.firestore(),'vendor_book',v.no),v);});
  let bad=0,n=0;
  const t=async(name,want,f)=>{let ok=true;try{await f();}catch(e){ok=false;if(!/permission|denied/i.test(e.code+' '+e.message)){console.log('  ERR',e.message);ok=null;}}n++;if(ok!==want)bad++;console.log((ok===want?'  ok   ':'  FAIL ')+name+(ok===want?'':' -> '+(ok?'allowed':'refused')));};
  const vb=(f,id)=>doc(f,'vendor_book',id),got=async(c,id)=>{let d;await env.withSecurityRulesDisabled(async x=>{const s=await getDoc(doc(x.firestore(),c,id));d=s.exists()?s.data():null;});return d;};
  const batch=(f,ws)=>()=>{const b=writeBatch(f);ws.forEach(w=>b.set(vb(f,w.id),w.data));return b.commit();};
  const pos=[{id:'PO-1404',flow:2,code:'T1',name:'Tee',qty:120,createdAt:day,jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]}];
  const seed=await V('vacSetPrice',V('vacLines',{pos,book:VS})[0],50,me('afnan'));
  await env.withSecurityRulesDisabled(async x=>setDoc(vb(x.firestore(),seed.id),seed.data));
  const billRow=await got('vendor_book',seed.id),lineNow=()=>V('vacLines',{pos,book:VS.concat(billRow)})[0];

  console.log('the deduction row in the vendor book');
  const mk=(id,o)=>{const b=V('qclaimBuild',[{id:'PO-1404-W-1',poId:'PO-1404',size:'M',total:4,outcome:'failed',fault:'stitch',vendorId:'V-nisa01',vendorName:'Nisa Embroidery',job:'embroidery'}],Object.assign({id,by:'shahmeer',at:now()},o||{}));return b.claim;};
  const claim=Object.assign(mk('CL-12'),{rate:10,amount:40,adjAmount:null,adjReason:'',status:'waiting'});   // priced by hand: the owner test of the core is a function, which a JSON copy cannot carry, so approve runs inside the app
  const run=(c,x)=>JSON.parse(core.run(`(()=>{const o=u=>u==='afnan';return JSON.stringify(qclaimApprove(${J(c)},Object.assign({isOwner:o},${J(x)})));})()`));
  const a=run(claim,{user:'afnan',at:now(),date:day,bill:{id:seed.id,total:lineNow().total},billPaid:false});
  if(!a.ok)throw new Error('the core refused: '+a.error);
  const touch=Object.assign({},billRow,{rev:billRow.rev+1}),row=a.row,put=(u,r,tc)=>batch(F[u],[r].concat(tc===null?[]:[{id:seed.id,data:tc||touch}]));
  console.log('  row id '+row.id+', keys '+Object.keys(row.data).sort().join(','));
  await t('Afnan writes the claim deduction row with the bill touched',true,put('afnan',row));
  await env.withSecurityRulesDisabled(async x=>{await deleteDoc(vb(x.firestore(),row.id));await setDoc(vb(x.firestore(),seed.id),billRow);});
  await t('the same row without the bill touch',false,put('afnan',row,null));
  await t('the old id VA-CL-12',false,put('afnan',Object.assign({},row,{id:'VA-CL-12',data:Object.assign({},row.data,{no:'VA-CL-12'})})));
  await t('the row with an extra claimId field (id as it should be)',false,put('afnan',Object.assign({},row,{data:Object.assign({},row.data,{claimId:'CL-12'})})));
  await t('a note of 201 characters',false,put('afnan',Object.assign({},row,{data:Object.assign({},row.data,{note:'x'.repeat(201)})})));
  await t('Mustafa (Accounts) writes the same row as himself',true,put('mustafa',Object.assign({},row,{data:Object.assign({},row.data,{by:'mustafa'})})));
  await env.withSecurityRulesDisabled(async x=>{await deleteDoc(vb(x.firestore(),row.id));await setDoc(vb(x.firestore(),seed.id),billRow);});
  await t('the shahmeer login writes it',false,put('shahmeer',row));
  await t('the row of another bill (po and job of a different bill)',false,put('afnan',Object.assign({},row,{data:Object.assign({},row.data,{po:'PO-9'})})));
  await t('the reversal row R1 after the deduction',true,()=>(async()=>{await put('afnan',row)();const b2=await got('vendor_book',seed.id),r=V('qclaimReverse',Object.assign({},claim,{status:'deducted',deducted:40,billId:seed.id,adjustNo:row.id}),['PO-1404-W-1'],{by:'afnan',at:now(),date:day}).row;await batch(F.afnan,[r,{id:seed.id,data:Object.assign({},b2,{rev:b2.rev+1})}])();})());

  console.log('qc_claims and qc_claim_money');
  const pub=Object.assign({},mk('CL-7'),{status:'draft'}),cl=(id,o)=>Object.assign({},pub,{id},o||{}),cref=(f,id)=>doc(f,'qc_claims',id),mref=(f,id)=>doc(f,'qc_claim_money',id);
  await t('QC manager opens a claim (no money)',true,()=>setDoc(cref(F.shahmeer,'CL-7'),pub));
  await t('… with a rate on it',false,()=>setDoc(cref(F.shahmeer,'CL-8'),cl('CL-8',{rate:10})));
  await t('… with an amount on it',false,()=>setDoc(cref(F.shahmeer,'CL-8'),cl('CL-8',{amount:40})));
  await t('… already approved',false,()=>setDoc(cref(F.shahmeer,'CL-8'),cl('CL-8',{status:'approved'})));
  await t('… with rev 2',false,()=>setDoc(cref(F.shahmeer,'CL-8'),cl('CL-8',{rev:2})));
  await t('… under another id',false,()=>setDoc(cref(F.shahmeer,'CL-9'),cl('CL-8')));
  await t('… one key short',false,()=>{const d=cl('CL-8');delete d.billId;return setDoc(cref(F.shahmeer,'CL-8'),d);});
  await t('… sent at once as waiting',true,()=>setDoc(cref(F.shahmeer,'CL-10'),cl('CL-10',{status:'waiting'})));
  for(const u of ['faizan','afnan','mustafa','claude'])await t(u+' reads the claims',true,()=>getDocs(collection(F[u],'qc_claims')));
  await t('Raees reads the claims',false,()=>getDocs(collection(F.raees,'qc_claims')));
  await t('Faizan opens a claim',false,()=>setDoc(cref(F.faizan,'CL-11'),cl('CL-11')));
  await t('Afnan opens a claim',false,()=>setDoc(cref(F.afnan,'CL-11'),cl('CL-11')));
  await t('QC manager cuts a draft and sends it (rev + 1)',true,()=>updateDoc(cref(F.shahmeer,'CL-7'),{status:'waiting',rev:2}));
  await t('QC manager sends a draft as unlinked (no vendor id yet)',true,()=>setDoc(cref(F.shahmeer,'CL-13'),cl('CL-13',{status:'draft'})).then(()=>updateDoc(cref(F.shahmeer,'CL-13'),{status:'unlinked',rev:2})));
  await t('QC manager sets a draft to approved',false,()=>setDoc(cref(F.shahmeer,'CL-14'),cl('CL-14',{status:'draft'})).then(()=>updateDoc(cref(F.shahmeer,'CL-14'),{status:'approved',rev:2})));
  await t('QC manager changes a sent claim',false,()=>updateDoc(cref(F.shahmeer,'CL-7'),{proofRef:'x',rev:3}));
  await t('QC manager puts money on a draft (new key)',false,()=>updateDoc(cref(F.shahmeer,'CL-10'),{rate:10,rev:2}));
  await t('QC manager updates a draft without rev + 1',false,()=>updateDoc(cref(F.shahmeer,'CL-10'),{proofRef:'x'}));
  await t('Afnan decides a claim (status, adjustNo, rev + 1)',true,()=>updateDoc(cref(F.afnan,'CL-7'),{status:'deducted',adjustNo:'VA-CL-0000007-A0',billId:'PO-1404-embroidery',rev:3}));
  await t('Mustafa decides a claim',false,()=>updateDoc(cref(F.mustafa,'CL-10'),{status:'rejected',rev:3}));
  await t('Afnan puts a rate key on the claim document',false,()=>updateDoc(cref(F.afnan,'CL-10'),{rate:10,rev:3}));
  for(const u of ['shahmeer','faizan','mustafa','claude','raees']){await t(u+' reads the money',false,()=>getDoc(mref(F[u],'CL-7')));await t(u+' writes the money',false,()=>setDoc(mref(F[u],'CL-7'),{id:'CL-7',rate:10,rev:1}));}
  await t('Afnan writes the money',true,()=>setDoc(mref(F.afnan,'CL-7'),{id:'CL-7',rate:10,amount:40,rev:3}));
  await t('Ammar reads the money',true,()=>getDoc(mref(F.ammar,'CL-7')));
  await t('Afnan changes the money',true,()=>updateDoc(mref(F.afnan,'CL-7'),{adjAmount:30,rev:4}));
  await t('Afnan deletes the money',false,()=>deleteDoc(mref(F.afnan,'CL-7')));
  for(const u of ['shahmeer','afnan'])await t(u+' deletes a claim',false,()=>deleteDoc(cref(F[u],'CL-7')));
  console.log(bad?`${bad} of ${n} NOT as expected`:`all ${n} as expected`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.log(e);process.exit(1);});

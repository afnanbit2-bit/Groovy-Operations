/* tests/rules-emulator-vendor-book.js: the DRAFT rule of the vendor accounts (rules-candidates/vendor-book.edits.json) on the text that is live, in the real Firestore emulator.
   Not a *.test.js: it needs firebase-tools, Java and branch rules-live-log (set-up: head of tests/rules-emulator-ma.js). From a scratch directory with its own firebase.json:
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-vb "node <repo>/tests/rules-emulator-vendor-book.js"
   The text tested is the one the publish workflow would release: the patch on the readable live text, names shortened again. Every document is built by the app (js/vendor-accounts-core.js).
   Without an emulator, `node tests/rules-emulator-vendor-book.js --size` prints the compiled size only. */
'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');
const REPO=path.join(__dirname,'..'),L=require('../tools/rules/publish/lib.js'),P=require('../tools/rules/publish/patch.js');
const git=f=>cp.execFileSync('git',['show','origin/rules-live-log:live/'+f],{cwd:REPO,encoding:'utf8',maxBuffer:1<<26});
const live=git('LATEST.rules'),edits=JSON.parse(fs.readFileSync(path.join(REPO,'rules-candidates/vendor-book.edits.json'),'utf8'));
const cand=P.apply(live,{edits,transform:[]},{readable:git('READABLE-'+L.md5(live)+'.rules')}).text;
const size=t=>P.compiledSize(t).bytes;
console.log(`live ${L.md5(live)}: ${size(live)} B compiled, with the vendor book ${size(cand)} B, free ${L.SIZE_CAP-size(cand)} B`);
if(process.argv.includes('--size'))return;

const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),{doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,query,where,runTransaction}=dep('firebase/firestore');
const core=require('./harness.js').loadApp({files:['js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js']}),J=JSON.stringify;
const V=(fn,...a)=>JSON.parse(core.run(`JSON.stringify(${fn}(${a.map(x=>J(x)).join(',')}))`));   // through JSON: a harness object belongs to another realm

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-vb',firestore:{rules:cand}});
  const as=u=>env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore(),M=as('mustafa'),A=as('afnan'),AM=as('ammar');
  const MA=['ma_accounts','ma_sv_accounts','ma_items','ma_settings','ma_commitments','ma_counters','ma_feedback','ma_std_costs','ma_std_base','ma_journal','ma_transfer','ma_counts','ma_cpr','ma_collection','ma_claims','ma_closes','ma_audit','ma_backups','ma_runs','ma_shares'];
  const now=()=>Date.now(),me=u=>({by:u,at:now()}),day=V('vacToday',now()),lockedDay='2026-07-05',parties=[{id:'nisa',name:'Nisa Embroidery',desk:true},{id:'febknit',name:'Febknit',desk:true}];
  await env.withSecurityRulesDisabled(async x=>{const f=x.firestore();
    for(const p of parties)await setDoc(doc(f,'ma_parties',p.id),Object.assign({kind:'vendor'},p));
    await setDoc(doc(f,'ma_parties','lender'),{name:'L',kind:'bank'});await setDoc(doc(f,'ma_parties','off'),{name:'X',desk:false});
    for(const c of MA)await setDoc(doc(f,c,'a'),{x:1});await setDoc(doc(f,'ma_closes','2027-Q1'),{quarter:'2027-Q1',locked:true,reopenedAt:null});});
  let bad=0,n=0;
  const t=async(name,want,f)=>{let ok=true;try{await f();}catch(e){ok=false;if(!/permission|denied/i.test(e.code+' '+e.message)){console.log('  ERR',e.message);ok=null;}}n++;if(ok!==want)bad++;console.log((ok===want?'  ok   ':'  FAIL ')+name+(ok===want?'':' -> '+(ok?'allowed':'refused')));};
  const ref=(f,id)=>doc(f,'ma_vendor_book',id),put=(f,w)=>()=>{if(w.error)throw new Error('the core refused: '+w.error);return setDoc(ref(f,w.id),w.data);},raw=(f,id,d)=>()=>setDoc(ref(f,id),d);
  const got=async id=>{let d;await env.withSecurityRulesDisabled(async x=>{d=(await getDoc(ref(x.firestore(),id))).data();});return d;};
  const seed=async d=>env.withSecurityRulesDisabled(x=>setDoc(ref(x.firestore(),d.no),d));
  const pos=[{id:'PO-1404',flow:2,code:'T1',name:'Tee',qty:120,createdAt:day,jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]}];
  const line=async()=>V('vacLines',{pos,parties,book:[await got('PO-1404-embroidery')].filter(Boolean)})[0];
  const pay=(u,x)=>V('vacPayment',Object.assign({party:'nisa',amount:500,holder:'1020'},x),me(u),{parties,book:[]});

  console.log('reading');
  await t('Mustafa lists the marked vendors',true,async()=>{const s=await getDocs(query(collection(M,'ma_parties'),where('desk','==',true)));if(s.size!==2)throw new Error('size '+s.size);});
  await t('Mustafa lists every party',false,()=>getDocs(collection(M,'ma_parties')));
  for(const id of ['lender','off'])await t('Mustafa opens the unmarked party '+id,false,()=>getDoc(doc(M,'ma_parties',id)));
  await t('Mustafa changes a party',false,()=>updateDoc(doc(M,'ma_parties','nisa'),{name:'z'}));
  for(const c of MA){await t('Mustafa lists '+c,false,()=>getDocs(collection(M,c)));await t('Mustafa writes '+c,false,()=>setDoc(doc(M,c,'b'),{x:1,by:'mustafa',at:now()}));}
  for(const u of ['mustafa','afnan','ammar','claude'])await t(u+' lists the book',true,()=>getDocs(collection(as(u),'ma_vendor_book')));
  for(const u of ['raees','arfat','umair','uzaib','abbas']){await t(u+' lists the book',false,()=>getDocs(collection(as(u),'ma_vendor_book')));await t(u+' lists marked vendors',false,()=>getDocs(query(collection(as(u),'ma_parties'),where('desk','==',true))));}
  await t('nobody signed in lists the book',false,()=>getDocs(collection(env.unauthenticatedContext().firestore(),'ma_vendor_book')));

  console.log('bills');
  const bill=V('vacSetPrice',await line(),'82.50',me('mustafa')),b=bill.data,mod=o=>Object.assign({},b,{ts:now()},o);
  for(const [name,o,id] of [['as Afnan',{by:'afnan'}],['with a phone clock an hour off',{ts:now()-3600000}],['minus',{amount:-9900}],['0 rupees',{amount:0,rate:0}],['half a rupee',{amount:9900.5}],['amount is not pieces x price',{amount:9901}],
    ['a price of three decimals',{rate:82.505}],['half a piece',{pieces:1.5}],['an unmarked vendor',{party:'lender'}],['a vendor that is not there',{party:'nope'}],['no such job',{job:'washing',no:'PO-1404-washing'},'PO-1404-washing'],
    ['another id',{no:'PO-1404-embroidery-2'},'PO-1404-embroidery-2'],['a bare number as PO',{po:'1404',no:'1404-embroidery'},'1404-embroidery'],['PO-01404',{po:'PO-01404',no:'PO-01404-embroidery'},'PO-01404-embroidery'],['PO1404',{po:'PO1404',no:'PO1404-embroidery'},'PO1404-embroidery'],
    ['born void',{status:'void'}],['born with a history',{edits:[{by:'mustafa'}]}],['one more field',{approved:true}],['the wrong month',{month:'2026-01'}],['a locked quarter',Object.assign({date:lockedDay},V('maPeriodLabels',lockedDay))]])
    await t('bill refused: '+name,false,raw(M,id||bill.id,mod(o)));
  await t('Raees makes a bill',false,raw(as('raees'),bill.id,mod({by:'raees'})));
  await t('the test login makes a bill',false,raw(as('claude'),bill.id,mod({by:'claude'})));
  await t('Mustafa makes the bill, 82.50 x 120',true,put(M,bill));
  await t('the same PO and job again',false,raw(AM,bill.id,Object.assign(mod(),{by:'ammar'})));
  const up=async(f,name,want,o)=>t(name,want,async()=>updateDoc(ref(f,bill.id),o));
  await up(M,'only the price is changed, without a history row',false,{rate:90,amount:10800});
  const e1=V('vacSetPrice',await line(),90,me('ammar'),{reason:'Bigger logo'});
  const twist=f=>{const d=JSON.parse(J(e1.data));f(d,d.edits[0]);return d;};
  await t('the history row hides the old price',false,raw(AM,bill.id,twist((d,e)=>{e.before.rate=85;})));
  await t('the month does not follow the new day',false,raw(AM,bill.id,twist(d=>{d.month='2026-01';})));
  await t('no reason',false,raw(AM,bill.id,twist((d,e)=>{e.reason=' ';})));
  await t('in somebody else\'s name',false,raw(AM,bill.id,twist((d,e)=>{e.by='mustafa';})));
  await t('the product is changed with it',false,raw(AM,bill.id,twist(d=>{d.article='T9';})));
  await t('Ammar changes the price, traced',true,put(AM,e1));
  const cut=[Object.assign({},pos[0],{cutAt:'x',cutQty:{S:118}})],p1=V('vacPieceEdits',V('vacLines',{pos:cut,parties,book:[await got(bill.id)]}),me('mustafa')).save[0];
  await t('the first history row is rewritten',false,raw(M,bill.id,(()=>{const d=JSON.parse(J(p1.data));d.edits[0].reason='x';return d;})()));
  await t('the cut is final: 118 pieces, traced',true,put(M,p1));

  console.log('payments');
  for(const [name,o] of [['from the store drawer',{holder:'1010'}],['from the TCS wallet',{holder:'1060'}],['minus',{amount:-5}],['part of a rupee',{amount:5.5}],['pending',{status:'pending'}],['for a bill that is not there',{bill:'PO-9-printing'}],['for a bill of another vendor',{party:'febknit',bill:bill.id}],
    ['proof given at once',{attachments:[{publicId:'x'}]}],['a locked quarter',Object.assign({date:lockedDay},V('maPeriodLabels',lockedDay))]]){const w=pay('mustafa');await t('payment refused: '+name,false,raw(M,w.id,Object.assign(w.data,o)));}
  const w1=pay('mustafa'),w2=Object.assign(pay('mustafa'));w2.data.bill=bill.id;w2.data.amount=10620;
  await t('Mustafa pays, it counts at once',true,put(M,w1));
  await t('Mustafa pays that one bill',true,put(M,w2));
  await t('the same payment sent twice',false,put(M,w1));
  const w3=pay('afnan');await t('Afnan pays',true,put(A,w3));
  await t('a payment is made bigger',false,()=>updateDoc(ref(M,w1.id),{amount:900}));
  const att=u=>({publicId:'ma/'+'a'.repeat(64),format:'jpg',type:'authenticated',version:1,bytes:9,name:'r.jpg',mime:'image/jpeg',by:u,at:now()}),pr=V('vacProof',w1.data,att('mustafa'));
  await t('proof and a new amount together',false,raw(M,w1.id,Object.assign({},pr.data,{amount:900})));
  await t('proof in another name',false,raw(M,w1.id,V('vacProof',w1.data,att('afnan')).data));
  await t('proof that is not one of our files',false,raw(M,w1.id,Object.assign({},w1.data,{attachments:[Object.assign({},pr.data.attachments[0],{publicId:'https://x.test/a.jpg'})]})));
  await t('Mustafa adds the proof later',true,put(M,pr));
  await t('the proof is taken away',false,raw(M,w1.id,w1.data));
  const pr2=V('vacProof',pr.data,Object.assign(att('ammar'),{publicId:'ma/'+'b'.repeat(64)}));
  await t('a second proof, by Ammar',true,put(AM,pr2));
  await t('proof on a bill',false,()=>updateDoc(ref(M,bill.id),{attachments:pr.data.attachments}));

  console.log('adjustments');
  const ln=async()=>V('vacLines',{pos:cut,parties,book:[await got(bill.id)]})[0],adj=async(u,amount)=>V('vacAdjust',{line:await ln(),amount,note:'Ten spoiled'},me(u)),a1=await adj('mustafa','-500');
  for(const [name,o] of [['0',{amount:0}],['half a rupee',{amount:-1.5}],['more off than the bill',{amount:-10621}],['no reason',{note:' '}],['no such bill',{bill:'PO-9-printing'}],['a payment as its bill',{bill:w1.id}],['another vendor',{party:'febknit'}],['another PO',{po:'PO-9'}],['as Afnan',{by:'afnan'}],['born void',{status:'void'}],['a holder',{holder:'1011'}]])
    await t('adjustment refused: '+name,false,raw(M,a1.id,Object.assign({},a1.data,o)));
  await t('Raees adjusts a bill',false,raw(as('raees'),a1.id,Object.assign({},a1.data,{by:'raees'})));
  await t('Mustafa takes 500 off',true,put(M,a1));
  await t('… and changes it afterwards',false,()=>updateDoc(ref(M,a1.id),{amount:-400}));
  const a2=await adj('ammar','700');await t('Ammar adds 700',true,put(AM,a2));
  await t('Mustafa cancels it, with a reason',true,put(M,V('vacVoid',a2.data,'Agreed otherwise',me('mustafa'),[await got(bill.id),a1.data,a2.data])));

  console.log('set up, and the store vendor');
  const sv=(f,id)=>doc(f,'acct_vendors',id);
  await env.withSecurityRulesDisabled(async x=>{await setDoc(sv(x.firestore(),'s1'),{name:'Aqib Prints',kind:'service'});await setDoc(sv(x.firestore(),'s2'),{name:'Thread',kind:'goods'});});
  const plan={pos:[{id:'PO-9',flow:2,createdAt:day,jobs:[{kind:'sublimation',vendor:'Aqib'}]}],parties:[],book:[],docs:[],stores:[{id:'s1',name:'Aqib Prints',moved:null,balance:300}],today:day};
  const su=u=>V('vacSetup',{row:V('vacSetupPlan',plan).find(r=>r.job==='sublimation'),party:'new',day,opening:300,stores:['s1']},Object.assign(me(u),{byName:u}),plan);
  const all=(f,l)=>()=>runTransaction(f,async tx=>{l.forEach(w=>w.merge?tx.set(doc(f,w.col,w.id),w.data,{merge:true}):tx.set(doc(f,w.col,w.id),w.data));});
  const s1=su('afnan');if(s1.error)throw new Error(s1.error);
  await t('Mustafa sets a vendor up',false,all(M,s1.writes));
  await t('the opening alone, before the vendor is marked',false,all(A,s1.writes.filter(w=>w.col==='ma_vendor_book')));
  await t('Afnan sets a vendor up, all in one save',true,all(A,s1.writes));
  const R=as('raees');
  await t('Raees changes a store vendor',true,()=>setDoc(sv(R,'s2'),{name:'Thread house',kind:'goods'}));
  await t('Raees marks one as moved',false,()=>updateDoc(sv(R,'s2'),{moved:{day,at:now(),by:'raees'}}));
  await t('Raees makes one already moved',false,()=>setDoc(sv(R,'s3'),{name:'X',moved:{day,at:now(),by:'raees'}}));
  await t('Raees\'s old page saves over a moved one',false,()=>setDoc(sv(R,'s1'),{name:'Aqib Prints',kind:'service'}));
  await t('an owner\'s old page too',false,()=>setDoc(sv(A,'s1'),{name:'Aqib Prints',kind:'service'}));

  console.log('by hand, opening, void');
  const o={parties,book:[],pos:[]},hand=V('vacAddPo',{po:'po 1390',job:'dye',party:'febknit',articleName:'Hoodie',pieces:'60'},me('mustafa'),o);
  await t('Mustafa adds a PO by hand without a price',true,put(M,hand));
  await t('a line without a price that is not by hand',false,raw(M,'PO-1391-dye',Object.assign({},hand.data,{no:'PO-1391-dye',po:'PO-1391',hand:false})));
  const priced=V('vacSetPrice',V('vacLines',{pos:[],parties,book:[hand.data]})[0],95,me('ammar'));
  await t('its price comes later',true,put(AM,priced));
  await t('a posted bill becomes open again',false,raw(AM,hand.id,Object.assign({},V('vacEdit',priced.data,{pieces:61},me('ammar'),'x').data,{status:'open',rate:0,amount:0})));
  await t('another number, X-77, by hand',true,put(M,V('vacAddPo',{po:'x-77',job:'printing',party:'nisa',articleName:'Cap',pieces:10,rate:5},me('mustafa'),o)));
  await t('Mustafa enters an opening balance',false,put(M,V('vacOpening',{party:'nisa',amount:700},me('mustafa'),[])));
  const op=V('vacOpening',{party:'nisa',amount:-700},me('afnan'),[]);
  await t('Afnan enters one, minus',true,put(A,op));
  await t('a second opening of the vendor',false,raw(A,'OPEN-nisa-2',Object.assign({},op.data,{no:'OPEN-nisa-2'})));
  await t('Mustafa changes the opening',false,put(M,V('vacEdit',op.data,{amount:900},me('mustafa'),'x')));
  await t('Ammar corrects it, traced',true,put(AM,V('vacEdit',op.data,{amount:900},me('ammar'),'counted again')));
  const vd=(d,u,why)=>Object.assign({},d,{status:'void',voidedAt:now(),voidedBy:u,voidReason:why});
  await t('Mustafa voids a payment of Afnan',false,raw(M,w3.id,vd(w3.data,'mustafa','x')));
  await t('Mustafa voids the opening',false,raw(M,op.id,vd(await got(op.id),'mustafa','x')));
  await t('void without a reason',false,raw(M,w1.id,vd(pr2.data,'mustafa','')));
  await t('void that also changes the amount',false,raw(M,w1.id,Object.assign(vd(pr2.data,'mustafa','x'),{amount:1})));
  await t('Mustafa voids his own payment',true,put(M,V('vacVoid',pr2.data,'Typed twice',me('mustafa'),[])));
  await t('proof on a void payment',false,put(M,{id:w1.id,data:Object.assign({},await got(w1.id),{attachments:pr2.data.attachments.concat(att('mustafa'))})}));
  await t('Mustafa voids the bill',true,put(M,V('vacVoid',await got(bill.id),'Wrong vendor',me('mustafa'),[])));
  const back=V('vacEdit',await got(bill.id),{party:'febknit'},me('mustafa'),'It was Febknit');
  await t('a void bill entered again keeps its void in the history',back.data.edits[2].before.voidReason==='Wrong vendor',put(M,back));
  await t('delete, by Mustafa',false,()=>deleteDoc(ref(M,bill.id)));await t('delete, by Afnan',false,()=>deleteDoc(ref(A,bill.id)));
  const old=Object.assign({},b,{no:'PO-300-embroidery',po:'PO-300',date:lockedDay},V('maPeriodLabels',lockedDay));await seed(old);
  await t('a bill in a locked quarter is moved out of it',false,put(A,V('vacEdit',old,{date:day},me('afnan'),'x')));
  await t('a bill in a locked quarter is voided',false,put(A,V('vacVoid',old,'x',me('afnan'),[])));
  console.log(bad?`${bad} of ${n} NOT as expected`:`all ${n} as expected`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.log(e);process.exit(1);});

/* tests/rules-emulator-fabric-book.js: the DRAFT rule of the fabric suppliers (rules-candidates/fabric-book.edits.json) on the live text with the vendor book, in the real Firestore emulator.
   Not a *.test.js. How to run it, and why: head of tests/rules-emulator-vendor-book.js. `--size` prints the compiled size only. Every document is built by the app (js/fabric-suppliers-core.js). */
'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
const REPO=path.join(__dirname,'..'),L=require('../tools/rules/publish/lib.js'),P=require('../tools/rules/publish/patch.js');
const git=f=>cp.execFileSync('git',['show','origin/rules-live-log:live/'+f],{cwd:REPO,encoding:'utf8',maxBuffer:1<<26}),read=f=>JSON.parse(fs.readFileSync(path.join(REPO,'rules-candidates',f+'.edits.json'),'utf8'));
const live=git('LATEST.rules'),readable=git('READABLE-'+L.md5(live)+'.rules'),make=edits=>P.apply(live,{edits,transform:[]},{readable}).text,size=t=>P.compiledSize(t).bytes;
const first=/match \/vendor_book\//.test(readable)?[]:read('vendor-book'),cand=make(first.concat(read('fabric-book')));   // the vendor rule, until it is live
console.log(`live ${L.md5(live)}: ${size(live)} B compiled, with the vendor book ${size(make(first))} B, with the fabric book too ${size(cand)} B, free ${L.SIZE_CAP-size(cand)} B`);
if(process.argv.includes('--size'))return;

const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),{doc,setDoc,getDoc,getDocs,deleteDoc,collection}=dep('firebase/firestore');
const mk=require('./fabric-suppliers-seed'),{V}=mk('afnan'),J=JSON.stringify,copy=(d,o)=>Object.assign(JSON.parse(J(d)),o);

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-fb',firestore:{rules:cand}}),as=u=>env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore(),A=as('afnan'),AM=as('ammar');
  const me=u=>({by:u||'afnan',at:Date.now()}),day=mk.day(0),w=mk.world();let bad=0,n=0;
  const t=async(name,want,f)=>{let ok=true;try{await f();}catch(e){ok=false;if(!/permission|denied/i.test(e.code+' '+e.message)){console.log('  ERR',e.message);ok=null;}}n++;if(ok!==want)bad++;console.log((ok===want?'  ok   ':'  FAIL ')+name+(ok===want?'':' -> '+(ok?'allowed':'refused')));};
  const ref=(f,id)=>doc(f,'fabric_book',id),put=(f,x)=>()=>{if(x.error)throw new Error('the core refused: '+x.error);return setDoc(ref(f,x.id),x.data);},raw=(f,d)=>()=>setDoc(ref(f,d.no),d);

  const sup=V('fscSupplier',{name:'JR Traders',names:['JR Trader'],date:mk.day(60),amount:'5000'},me(),[]),S=sup.data;
  console.log('suppliers');
  for(const u of ['ammar','mustafa','claude','raees'])await t(u+' makes a supplier',false,raw(as(u),copy(S,{by:u})));
  await t('one that points to another supplier',false,raw(A,copy(S,{vendor:'S-other1'})));await t('Afnan makes a supplier',true,put(A,sup));
  const S2=V('fscSupplier',{name:'JR Traders',names:['JR Trader','jr'],date:S.date,amount:'-300',reason:'Slip'},me(),[S],S);
  await t('corrected without a history row',false,raw(A,copy(S,{amount:1,rev:2})));await t('corrected, traced, paid ahead',true,put(A,S2));const book=[S2.data];
  console.log('reading');
  for(const [u,ok] of [['afnan',true],['ammar',true],['mustafa',false],['claude',false],['raees',false],['uzaib',false]]){await t(u+' lists the book',ok,()=>getDocs(collection(as(u),'fabric_book')));await t(u+' reads one row',ok,()=>getDoc(ref(as(u),S.no)));}

  console.log('prices');
  const o={book,receipts:w.fabricin.map(f=>V('fscReceipt',f)),stocks:w.fabric_inventory,moves:w.fabric_movements,passes:w.gatepasses,today:day},r=V('fscToPrice',o).find(x=>x.id==='FAB-002'),p=V('fscPurchase',r,{qty:50,unit:'kg',rate:'512.35'},me(),book),d=p.data;
  await t('Ammar enters a price',false,raw(AM,copy(d,{by:'ammar'})));await t('in the name of Ammar',false,raw(A,copy(d,{by:'ammar'})));await t('an amount that is not quantity x price',false,raw(A,copy(d,{amount:d.amount+5})));
  await t('a supplier that is not there',false,raw(A,copy(d,{vendor:'S-nobody'})));await t('under the id of another receipt',false,raw(A,copy(d,{no:'P-FAB-009'})));await t('born void',false,raw(A,copy(d,{status:'void'})));
  await t('Afnan enters a price',true,put(A,p));await t('the same receipt again',false,raw(A,copy(d,{ts:Date.now()})));
  const e=V('fscPurchase',V('fscOfRow',d,book),{qty:50,unit:'kg',rate:'500',reason:'Discount'},me(),book.concat(d),d);
  await t('changed, the old price hidden',false,raw(A,(x=>{x.edits[0].before.rate=1;return x;})(copy(e.data))));await t('changed, the old price left out',false,raw(A,(x=>{delete x.edits[0].before.rate;return x;})(copy(e.data))));
  await t('changed, no reason',false,raw(A,(x=>{x.edits[0].reason=' ';return x;})(copy(e.data))));await t('changed to another receipt',false,raw(A,copy(e.data,{fab:'FAB-009'})));await t('changed by Ammar',false,raw(AM,(x=>{x.edits[0].by='ammar';return x;})(copy(e.data))));
  await t('changed, traced',true,put(A,e));await t('an old page saves over it',false,put(A,e));
  const typed=V('fscRate',{key:'jersey__220gsm__black',name:'Jersey',unit:'kg'},{rate:'480'},me(),book);await t('a typed price',true,put(A,typed));await t('... by Ammar',false,raw(AM,copy(typed.data,{no:'RT-x-kg',by:'ammar'})));
  const bk=V('fscBack',V('fscReturns',o).find(x=>x.src==='mv1'),{vendor:S.no,qty:'60',rate:'400'},me(),[copy(S2.data,{date:mk.day(90)})]);await t('a credit for a return',true,put(A,bk));await t('the same return twice',false,raw(A,copy(bk.data,{ts:Date.now()})));
  const adj=V('fscAdjust',{vendor:S.no,amount:'-625',note:'Short weight',date:day},me(),book);await t('an adjustment by Ammar',false,raw(AM,copy(adj.data,{by:'ammar'})));await t('without why',false,raw(A,copy(adj.data,{note:''})));await t('by Afnan',true,put(A,adj));

  console.log('payments');
  const file=u=>({publicId:'ma/'+'a'.repeat(64),format:'jpg',type:'authenticated',version:1,bytes:9,name:'r.jpg',mime:'image/jpeg'}),pay=(u,x)=>V('fscPayment',Object.assign({vendor:S.no,amount:'1000',date:day,method:'cash'},x),me(u),book);
  const c=pay('ammar'),b=pay('afnan',{method:'bank',proof:file()});await t('Ammar pays in cash',true,put(AM,c));await t('Afnan by bank with proof',true,put(A,b));
  await t('by bank without proof',false,raw(AM,copy(pay('ammar').data,{method:'bank'})));await t('Mustafa pays',false,raw(as('mustafa'),copy(pay('ammar').data,{by:'mustafa'})));await t('0 rupees',false,raw(AM,copy(pay('ammar').data,{amount:0})));
  await t('a payment under the id of a price',false,raw(AM,copy(pay('ammar').data,{no:'P-FAB-004'})));
  const c2=V('fscPayment',{vendor:S.no,amount:'1200',date:day,method:'bank',proof:file(),reason:'It was by bank'},me('ammar'),book.concat(c.data),c.data);await t('Ammar edits it, with a proof now',true,put(AM,c2));
  await t('proof added to a payment',true,put(AM,V('vacProof',b.data,Object.assign(file(),{publicId:'ma/'+'b'.repeat(64)}),me('ammar'))));

  console.log('void');
  await t('Ammar voids a price',false,raw(AM,copy(e.data,{status:'void',voidedAt:Date.now(),voidedBy:'ammar',voidReason:'x'})));await t('without a reason',false,raw(A,copy(e.data,{status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidReason:''})));
  await t('the amount changed with it',false,raw(A,copy(e.data,{amount:1,status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidReason:'x'})));await t('a supplier',false,raw(A,copy(S2.data,{status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidReason:'x'})));
  const v=V('fscVoid',e.data,'Wrong bill',me());await t('Afnan voids a price',true,put(A,v));await t('void stays void',false,raw(A,e.data));await t('priced again under the next id',true,put(A,V('fscPurchase',r,{qty:50,unit:'kg',rate:500},me(),book.concat(v.data))));
  await t('Ammar voids his payment',true,put(AM,V('fscVoid',c2.data,'Twice',me('ammar'))));await t('delete',false,()=>deleteDoc(ref(A,d.no)));
  console.log(bad?`${bad} of ${n} NOT as expected`:`all ${n} as expected`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.log(e);process.exit(1);});

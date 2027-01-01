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
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),{doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,query,where,runTransaction,writeBatch}=dep('firebase/firestore');
const core=require('./harness.js').loadApp({files:['js/store-accounts.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js']}),J=JSON.stringify;
const V=(fn,...a)=>JSON.parse(core.run(`JSON.stringify(${fn}(${a.map(x=>J(x)).join(',')}))`));   // through JSON: a harness object belongs to another realm

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-vb',firestore:{rules:cand}});
  const as=u=>env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore(),M=as('mustafa'),A=as('afnan'),AM=as('ammar');
  const now=()=>Date.now(),me=u=>({by:u,at:now()}),day=V('vacToday',now());
  const vr=(no,name,x)=>Object.assign({kind:'vendor',no,vendor:no,date:'2026-01-01',amount:0,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],name,names:[],stores:[]},x),VS=[vr('V-nisa01','Nisa Embroidery'),vr('V-febk01','Febknit')];
  await env.withSecurityRulesDisabled(async x=>{const f=x.firestore();for(const v of VS)await setDoc(doc(f,'vendor_book',v.no),v);await setDoc(doc(f,'ma_parties','a'),{name:'Nisa',kind:'vendor'});});
  let bad=0,n=0;
  const t=async(name,want,f)=>{let ok=true;try{await f();}catch(e){ok=false;if(!/permission|denied/i.test(e.code+' '+e.message)){console.log('  ERR',e.message);ok=null;}}n++;if(ok!==want)bad++;console.log((ok===want?'  ok   ':'  FAIL ')+name+(ok===want?'':' -> '+(ok?'allowed':'refused')));};
  const ref=(f,id)=>doc(f,'vendor_book',id),put=(f,w)=>()=>{if(w.error)throw new Error('the core refused: '+w.error);const b=writeBatch(f);[].concat(w,w.touch||[]).forEach(x=>b.set(ref(f,x.id),x.data));return b.commit();},raw=(f,id,d)=>()=>setDoc(ref(f,id),d);
  const got=async id=>{let d;await env.withSecurityRulesDisabled(async x=>{d=(await getDoc(ref(x.firestore(),id))).data();});return d;};
  const seed=async d=>env.withSecurityRulesDisabled(x=>setDoc(ref(x.firestore(),d.no),d));
  const pos=[{id:'PO-1404',flow:2,code:'T1',name:'Tee',qty:120,createdAt:day,jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]}];
  const line=async()=>V('vacLines',{pos,book:VS.concat(await got('PO-1404-embroidery')||[])})[0];
  const file=c=>({publicId:'ma/'+c.repeat(64),format:'jpg',type:'authenticated',version:1,bytes:9,name:'r.jpg',mime:'image/jpeg'});
  const pay=(u,x)=>V('vacPayment',Object.assign({vendor:'V-nisa01',amount:500,method:'cash'},x),me(u),VS);

  console.log('reading');
  await t('Mustafa still reads no Master Accounts record',false,()=>getDoc(doc(M,'ma_parties','a')));
  for(const u of ['mustafa','afnan','ammar','claude'])await t(u+' lists the book',true,()=>getDocs(collection(as(u),'vendor_book')));
  for(const u of ['raees','arfat','umair','uzaib','abbas'])await t(u+' lists the book',false,()=>getDocs(collection(as(u),'vendor_book')));
  await t('nobody signed in lists the book',false,()=>getDocs(collection(env.unauthenticatedContext().firestore(),'vendor_book')));

  const all=(f,l)=>()=>runTransaction(f,async tx=>{l.forEach(w=>w.merge?tx.set(doc(f,w.col||'vendor_book',w.id),w.data,{merge:true}):tx.set(doc(f,w.col||'vendor_book',w.id),w.data));});
  console.log('bills');
  const bill=V('vacSetPrice',await line(),'82.50',me('mustafa')),b=bill.data,mod=o=>Object.assign({},b,{ts:now()},o);
  for(const [name,o,id] of [['as Afnan',{by:'afnan'}],['with a phone clock an hour off',{ts:now()-3600000}],['minus',{amount:-9900}],['0 rupees',{amount:0,rate:0}],['half a rupee',{amount:9900.5}],['amount is not pieces x price',{amount:9901}],
    ['a price of three decimals',{rate:82.505}],['half a piece',{pieces:1.5}],['a row that is no vendor',{vendor:'PO-1404-embroidery'}],['a vendor that is not there',{vendor:'V-nobody1'}],['no such job',{job:'washing',no:'PO-1404-washing'},'PO-1404-washing'],
    ['another id',{no:'PO-1404-embroidery-2'},'PO-1404-embroidery-2'],['a bare number as PO',{po:'1404',no:'1404-embroidery'},'1404-embroidery'],['PO-01404',{po:'PO-01404',no:'PO-01404-embroidery'},'PO-01404-embroidery'],['PO1404',{po:'PO1404',no:'PO1404-embroidery'},'PO1404-embroidery'],
    ['born void',{status:'void'}],['born with a history',{edits:[{by:'mustafa'}]}],['one more field',{approved:true}],['no real day',{date:'2026-13-01'}]])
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
  await t('no reason',false,raw(AM,bill.id,twist((d,e)=>{e.reason=' ';})));
  await t('in somebody else\'s name',false,raw(AM,bill.id,twist((d,e)=>{e.by='mustafa';})));
  await t('the product is changed with it',false,raw(AM,bill.id,twist(d=>{d.article='T9';})));
  await t('Ammar changes the price, traced',true,put(AM,e1));
  const dayW=V('vacEdit',await got(bill.id),{date:'2026-01-02'},me('mustafa'),'Came late');
  await t('another day, traced',true,put(M,dayW));
  await t('… a day before the vendor starts',false,raw(M,bill.id,(w=>Object.assign(w.data,{date:'2025-12-31'}))(V('vacEdit',await got(bill.id),{date:'2026-01-03'},me('mustafa'),'x'))));
  const mv=V('vacMove',await line(),'V-febk01','He did it',me('mustafa'),VS);await t('another vendor did it, traced',true,put(M,mv));await env.withSecurityRulesDisabled(x=>setDoc(ref(x.firestore(),bill.id),dayW.data));
  const fr=V('vacFree',await line(),'Done again for free',me('mustafa'));await t('no charge, but with an amount',false,raw(M,bill.id,Object.assign(JSON.parse(J(fr.data)),{amount:5})));await t('no charge, traced',true,put(M,fr));
  await t('… and a price again',true,put(M,V('vacSetPrice',await line(),90,me('mustafa'),{reason:'x'})));
  await env.withSecurityRulesDisabled(x=>setDoc(ref(x.firestore(),bill.id),e1.data));
  const fresh=n=>V('vacLines',{pos:[Object.assign({},pos[0],{id:n})],book:VS})[0],n1=V('vacFree',fresh('PO-1501'),'Sample',me('mustafa'));
  await t('a new line without charge and without a reason',false,raw(M,n1.id,Object.assign({},n1.data,{note:' '})));await t('… with a reason',true,put(M,n1));
  await t('a new bill of a day before the vendor starts',false,raw(M,'PO-1502-embroidery',Object.assign(V('vacSetPrice',fresh('PO-1502'),5,me('mustafa')).data,{date:'2025-12-31'})));
  await t('a price kept for one bill only must say so as yes or no',false,raw(M,'PO-1502-embroidery',Object.assign(V('vacSetPrice',fresh('PO-1502'),5,me('mustafa')).data,{once:1})));
  const cut=[Object.assign({},pos[0],{cutAt:'x',cutQty:{S:118}})],p1=V('vacPieceEdits',V('vacLines',{pos:cut,book:VS.concat(await got(bill.id))}),me('mustafa'))[0];
  await t('the first history row is rewritten',false,raw(M,bill.id,(()=>{const d=JSON.parse(J(p1.data));d.edits[0].reason='x';return d;})()));
  await t('the cut is final: 118 pieces, traced',true,put(M,p1));

  console.log('payments');
  for(const [name,o] of [['no way of paying',{method:'cheque'}],['bank transfer without proof',{method:'bank'}],['another way without proof',{method:'other'}],['minus',{amount:-5}],['part of a rupee',{amount:5.5}],['pending',{status:'pending'}],['for a bill that is not there',{bill:'PO-9-printing'}],
    ['for a bill of another vendor',{vendor:'V-febk01',bill:bill.id}],['to a vendor that is not there',{vendor:'V-nobody1'}]]){const w=pay('mustafa');await t('payment refused: '+name,false,raw(M,w.id,Object.assign(w.data,o)));}
  for(const [name,o] of [['in another name',{by:'afnan'}],['not one of our files',{publicId:'https://x.test/a.jpg'}],['a public file',{type:'upload'}],['over 10 MB',{bytes:10485761}],['a Word file',{format:'doc'}],['a file from an hour ago',{at:now()-3600000}],['one more field',{x:1}]])
    {const w=pay('mustafa',{method:'bank',proof:file('a')});Object.assign(w.data.proof,o);await t('proof refused: '+name,false,raw(M,w.id,w.data));}
  await t('Mustafa pays by bank, with proof',true,put(M,pay('mustafa',{method:'bank',proof:file('a')})));
  await t('Ammar pays another way, with proof',true,put(AM,pay('ammar',{method:'other',proof:file('a')})));
  await t('the test login pays',false,raw(as('claude'),'VP-261230-CLAUDE',Object.assign(pay('claude').data,{no:'VP-261230-CLAUDE'})));
  const w1=pay('mustafa'),w2=pay('mustafa');w2.data.bill=bill.id;w2.data.amount=10620;w2.touch=(b=>({id:b.no,data:Object.assign({},b,{rev:b.rev+1})}))(await got(bill.id));
  await t('Mustafa pays, it counts at once',true,put(M,w1));
  await t('Mustafa pays that one bill',true,put(M,w2));
  await t('the same payment sent twice',false,put(M,w1));
  const w3=pay('afnan');await t('Afnan pays',true,put(A,w3));
  const b0=await got(bill.id);
  const mk1=amount=>{const w=V('vacPayment',{vendor:'V-nisa01',amount,method:'cash',bill:bill.id,line:{id:bill.id,vendor:'V-nisa01',left:99999,row:b0}},me('mustafa'),VS);return w;},x1=mk1(5),x2=mk1(6);
  await t('for one bill, without raising the bill',false,raw(M,x1.id,x1.data));
  await t('… and the bill is changed with it',false,put(M,Object.assign({},x1,{touch:Object.assign({},x1.touch,{data:Object.assign({},x1.touch.data,{amount:1})})})));
  await t('for one bill, which goes up by one',true,put(M,x1));
  await t('two at the same moment on one bill: the second is refused',false,put(M,x2));
  await t('… and the bill is as it was',J(Object.assign({},await got(bill.id),{rev:0}))===J(Object.assign({},b0,{rev:0})),async()=>{});
  await t('a payment is made bigger',false,()=>updateDoc(ref(M,w1.id),{amount:900}));
  const pr=V('vacProof',w1.data,file('a'),me('mustafa')),tw=f=>{const d=JSON.parse(J(pr.data));f(d,d.edits[0]);return d;};
  await t('proof and a new amount together',false,raw(M,w1.id,tw(d=>{d.amount=900;})));
  await t('proof and a new method together',false,raw(M,w1.id,tw(d=>{d.method='bank';})));
  await t('proof without its history row',false,raw(M,w1.id,tw(d=>{d.edits=[];})));
  await t('Mustafa adds the proof later',true,put(M,pr));
  await t('the proof is taken away',false,raw(M,w1.id,V('vacProof',pr.data,file('b'),me('mustafa')).data&&Object.assign(V('vacProof',pr.data,file('b'),me('mustafa')).data,{proof:null})));
  await t('another proof that hides the first',false,raw(M,w1.id,(d=>{d.edits[1].before.proof=null;return d;})(V('vacProof',pr.data,file('b'),me('mustafa')).data)));
  const pr2=V('vacProof',pr.data,file('b'),me('ammar'));
  await t('another proof, by Ammar; the first stays in the history',pr2.data.edits[1].before.proof.publicId===file('a').publicId,put(AM,pr2));
  await t('proof on a bill',false,()=>updateDoc(ref(M,bill.id),{proof:pr.data.proof}));

  console.log('adjustments');
  const ln=async()=>V('vacLines',{pos:cut,book:VS.concat(await got(bill.id))})[0],adj=async(u,amount)=>V('vacAdjust',{line:await ln(),amount,note:'Ten spoiled'},me(u)),a1=await adj('mustafa','-500');
  for(const [name,o] of [['0',{amount:0}],['half a rupee',{amount:-1.5}],['more off than the bill',{amount:-10621}],['no reason',{note:' '}],['no such bill',{bill:'PO-9-printing'}],['a payment as its bill',{bill:w1.id}],['another vendor',{vendor:'V-febk01'}],['another PO',{po:'PO-9'}],['as Afnan',{by:'afnan'}],['born void',{status:'void'}],['one more field',{method:'cash'}]])
    await t('adjustment refused: '+name,false,put(M,Object.assign({},a1,{data:Object.assign({},a1.data,o)})));
  await t('Raees adjusts a bill',false,raw(as('raees'),a1.id,Object.assign({},a1.data,{by:'raees'})));
  const H=V('vacAddPo',{po:'1600',job:'embroidery',vendor:'V-nisa01',articleName:'Canvas bag',pieces:50,rate:20},me('mustafa'),{pos:[],book:VS});await t('a line typed by hand',true,put(M,H));
  const app={id:'PO-1600',flow:2,code:'T6',name:'Cap',qty:70,createdAt:day,ts:now()+9e5,jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]},cl=V('vacLines',{pos:[app],book:VS.concat(await got('PO-1600-embroidery'))})[0];
  const CO={pos:[app],book:VS.concat(cl.row)},apart=V('vacClash',cl,{how:'other',no:'1600-A'},me('mustafa'),CO);
  await t('it is another PO: a number of its own and the old row void, in one save',true,all(M,apart.writes));await env.withSecurityRulesDisabled(x=>setDoc(ref(x.firestore(),H.id),cl.row));
  await t('… or it is the PO of the app: its product and pieces, traced',cl.warn==='clash',put(M,V('vacClash',cl,{how:'same'},me('mustafa'),CO)));
  await t('half a damaged piece',false,put(M,Object.assign({},a1,{data:Object.assign({},a1.data,{pieces:1.5})})));
  await t('Mustafa takes 500 off, but the bill is not raised',false,raw(M,a1.id,a1.data));
  await t('Mustafa takes 500 off',true,put(M,a1));
  await t('… and changes it afterwards',false,()=>updateDoc(ref(M,a1.id),{amount:-400}));
  const a2=await adj('ammar','700');await t('Ammar adds 700',true,put(AM,a2));
  await t('Mustafa cancels it, with a reason',true,put(M,V('vacVoid',a2.data,'Agreed otherwise',me('mustafa'),[await got(bill.id),a1.data,a2.data])));

  console.log('set up, and the store vendor');
  const sv=(f,id)=>doc(f,'acct_vendors',id);
  await env.withSecurityRulesDisabled(async x=>{await setDoc(sv(x.firestore(),'s1'),{name:'Aqib Prints',kind:'service'});await setDoc(sv(x.firestore(),'s2'),{name:'Thread',kind:'goods'});});
  const plan={pos:[{id:'PO-9',flow:2,createdAt:day,jobs:[{kind:'sublimation',vendor:'Aqib'}]}],book:[],stores:[{id:'s1',name:'Aqib Prints',moved:null,balance:300}],today:day};
  const su=(u,x)=>V('vacSetup',Object.assign({row:V('vacSetupPlan',plan).find(r=>r.job==='sublimation'),day,opening:300,stores:['s1']},x),me(u),plan);
  const s1=su('afnan');if(s1.error)throw new Error(s1.error);
  await t('Mustafa sets a vendor up',false,raw(M,s1.vendor.no,Object.assign({},s1.vendor,{by:'mustafa'})));
  await t('a vendor under another id',false,raw(A,'V-other01',Object.assign({},s1.vendor,{no:'V-other01'})));
  await t('Afnan sets a vendor up, all in one save',true,all(A,s1.writes));
  plan.book=[s1.vendor];
  const s2=su('ammar',{opening:-700,reason:'Counted again'});
  await t('the opening is changed without a history row',false,()=>updateDoc(ref(A,s1.vendor.no),{amount:5}));
  await t('Mustafa corrects it',false,raw(M,s1.vendor.no,(d=>{d.edits[0].by='mustafa';return d;})(JSON.parse(J(s2.vendor)))));
  await t('Ammar corrects it, traced',true,all(AM,s2.writes));
  await t('an owner voids a vendor',false,()=>updateDoc(ref(A,s1.vendor.no),{status:'void',voidedAt:now(),voidedBy:'afnan',voidReason:'x'}));
  const R=as('raees');
  await t('Raees changes a store vendor',true,()=>setDoc(sv(R,'s2'),{name:'Thread house',kind:'goods'}));
  await t('Raees marks one as moved',false,()=>updateDoc(sv(R,'s2'),{moved:{day,at:now(),by:'raees'}}));
  await t('Raees makes one already moved',false,()=>setDoc(sv(R,'s3'),{name:'X',moved:{day,at:now(),by:'raees'}}));
  await t('Raees\'s old page saves over a moved one',false,()=>setDoc(sv(R,'s1'),{name:'Aqib Prints',kind:'service'}));
  await t('an owner\'s old page too',false,()=>setDoc(sv(A,'s1'),{name:'Aqib Prints',kind:'service'}));

  console.log('by hand, void');
  const o={book:VS,pos:[]},hand=V('vacAddPo',{po:'po 1390',job:'dye',vendor:'V-febk01',articleName:'Hoodie',pieces:'60'},me('mustafa'),o);
  await t('Mustafa adds a PO by hand without a price',true,put(M,hand));
  await t('a line without a price that is not by hand',false,raw(M,'PO-1391-dye',Object.assign({},hand.data,{no:'PO-1391-dye',po:'PO-1391',hand:false})));
  const priced=V('vacSetPrice',V('vacLines',{pos:[],book:VS.concat(hand.data)})[0],95,me('ammar'));
  await t('its price comes later',true,put(AM,priced));
  await t('a posted bill becomes open again',false,raw(AM,hand.id,Object.assign({},V('vacEdit',priced.data,{pieces:61},me('ammar'),'x').data,{status:'open',rate:0,amount:0})));
  await t('another number, X-77, by hand',true,put(M,V('vacAddPo',{po:'x-77',job:'printing',vendor:'V-nisa01',articleName:'Cap',pieces:10,rate:5},me('mustafa'),o)));
  const vd=(d,u,why)=>Object.assign({},d,{status:'void',voidedAt:now(),voidedBy:u,voidReason:why});
  await t('Mustafa voids a payment of Afnan',false,raw(M,w3.id,vd(w3.data,'mustafa','x')));
  await t('void without a reason',false,raw(M,w1.id,vd(pr2.data,'mustafa','')));
  await t('void that also changes the amount',false,raw(M,w1.id,Object.assign(vd(pr2.data,'mustafa','x'),{amount:1})));
  await t('Mustafa voids his own payment',true,put(M,V('vacVoid',pr2.data,'Typed twice',me('mustafa'),[])));
  await t('proof on a void payment',false,raw(M,w1.id,Object.assign({},await got(w1.id),V('vacProof',pr2.data,file('c'),me('mustafa')).data,{status:'void'})));
  await t('Mustafa voids the bill',true,put(M,V('vacVoid',await got(bill.id),'Wrong vendor',me('mustafa'),[])));
  const back=V('vacEdit',await got(bill.id),{vendor:'V-febk01'},me('mustafa'),'It was Febknit');
  await t('a void bill entered again keeps its void in the history',back.data.edits[2].before.voidReason==='Wrong vendor',put(M,back));
  console.log('invoices, and the lock of a paid one');
  const N=60,ipos=Array.from({length:N},(_,i)=>({id:'PO-'+(3000+i),flow:2,code:'I'+i,name:'Tee '+i,qty:10,createdAt:day,jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]})),ibook=async()=>{let l;await env.withSecurityRulesDisabled(async x=>{l=(await getDocs(collection(x.firestore(),'vendor_book'))).docs.map(d=>d.data());});return l.filter(d=>d.kind==='vendor'||/^(PO-3|NE-|VP-I|VA-I)/.test(d.no)||String(d.bill).startsWith('PO-3')||String(d.bill).startsWith('NE-'));};
  for(const l of V('vacLines',{pos:ipos,book:VS}))await seed(V('vacSetPrice',l,10,me('mustafa')).data);
  const io=async()=>{const book=await ibook();return{book,lines:V('vacLines',{pos:ipos,book})};},il=async n=>(await io()).lines.find(l=>l.po==='PO-'+n);
  const mkI=async(u,ids)=>{const o=await io();return V('vinMake',{vendor:'V-nisa01',range:{from:'',to:''},ids:ids||o.lines.filter(l=>l.left>0&&!l.inv&&l.po<'PO-3055').map(l=>l.id)},me(u),o);};
  const early=await V('vacAdjust',{line:await il(3000),amount:-5,note:'x'},me('mustafa'));await t('an adjustment before',true,put(M,early));
  const i1=await mkI('mustafa'),twin=await mkI('ammar',['PO-3000-embroidery']);if(i1.error)throw new Error(i1.error);
  await t('an invoice in the name of another',false,put(M,Object.assign({},i1,{data:Object.assign({},i1.data,{by:'afnan'})})));
  await t('born paid',false,put(M,Object.assign({},i1,{data:Object.assign({},i1.data,{status:'paid'})})));
  await t('a bill that is not on it takes its number',false,put(M,Object.assign({},i1,{touch:i1.touch.concat(V('vinMake',{vendor:'V-nisa01',range:{from:'',to:''},ids:['PO-3056-embroidery']},me('mustafa'),await io()).touch)})));
  await t('Mustafa makes one of 55 bills, all in one save',true,put(M,i1));
  await t('one of its bills on a second invoice',false,put(AM,Object.assign({},twin,{id:'NE-9912-900',data:Object.assign({},twin.data,{no:'NE-9912-900'}),touch:[{id:'PO-3000-embroidery',data:Object.assign({},await got('PO-3000-embroidery'),{inv:'NE-9912-900',rev:9})}]})));
  await t('Raees reads it',false,()=>getDoc(ref(as('raees'),i1.id)));
  await t('its amount is changed without a history row',false,()=>updateDoc(ref(M,i1.id),{amount:1}));
  await t('marked paid without a payment',false,()=>updateDoc(ref(M,i1.id),{status:'paid',payment:w1.id,rev:2}));
  await t('Mustafa changes a bill of an open invoice',true,put(M,V('vacSetPrice',await il(3001),11,me('mustafa'),{reason:'x'})));
  const iu=V('vinUpdate',await got(i1.id),me('mustafa'),await io());await t('the new figures, traced',true,put(M,iu));
  const ip=async(u,x)=>{const o=await io();return V('vacPayment',Object.assign({vendor:'V-nisa01',bill:i1.id,inv:await got(i1.id),lines:o.lines,method:'cash'},x),me(u),o.book);},p0=await ip('mustafa');if(p0.error)throw new Error(p0.error);
  await t('paid with less than is due',false,put(M,Object.assign({},p0,{data:Object.assign({},p0.data,{amount:5})})));
  await t('a payment that leaves the invoice open',false,raw(M,p0.id,p0.data));
  await t('Mustafa pays it, payment and invoice in one save',true,put(M,p0));
  await t('… and once more',false,put(M,Object.assign({},p0,{id:'VP-260101-AAAAAA',data:Object.assign({},p0.data,{no:'VP-260101-AAAAAA'})})));
  const lk=async(name,w)=>{const mus=w(me('mustafa')),own=w(me('afnan'));await t('locked for Mustafa: '+name,false,put(M,mus));return own;};
  const L0=await il(3000),free=f=>Object.assign({},L0,{locked:false,inv:''}),B=(await ibook()).map(d=>d.no===i1.id?Object.assign({},d,{status:'open'}):d);   // the core refuses these itself: it is told that nothing is locked, so the rule has to
  const price=await lk('price',m=>V('vacSetPrice',free(),12,m,{reason:'x'}));
  await lk('date',m=>V('vacEdit',L0.row,{date:'2026-01-03'},m,'x'));await lk('another vendor',m=>V('vacEdit',L0.row,{vendor:'V-febk01'},m,'x'));await lk('no charge',m=>V('vacEdit',L0.row,{status:'free'},m,'x'));
  const adj2=await lk('adjustment',m=>V('vacAdjust',{line:free(),amount:-1,note:'x'},m));await lk('cancel its adjustment',m=>V('vacVoid',early.data,'x',m,B.filter(d=>d.kind!=='invoice')));
  await lk('void',m=>V('vacVoid',Object.assign({},L0.row),'x',m,B.filter(d=>d.kind==='vendor')));await lk('its payment void',m=>Object.assign(V('vacVoid',p0.data,'x',m,[]),{touch:null}));
  await lk('another proof',m=>V('vacProof',p0.data,file('d'),m,[]));await lk('one more payment on it',m=>Object.assign(V('vacPayment',{vendor:'V-nisa01',amount:1,method:'cash',bill:L0.id,line:Object.assign(free(),{left:5})},m,B)));
  await t('locked for Mustafa: the bill leaves the invoice',false,()=>updateDoc(ref(M,L0.id),{inv:null,rev:L0.row.rev+1}));
  await t('locked for Mustafa: the paid invoice cancelled',false,raw(M,i1.id,vd(await got(i1.id),'mustafa','x')));
  await t('a bill that is not on it stays free',true,put(M,V('vacSetPrice',await il(3057),12,me('mustafa'),{reason:'x'})));
  await t('Afnan changes the price, traced',true,put(A,price));const a3=V('vacAdjust',{line:await il(3000),amount:-1,note:'x'},me('afnan'));await t('Afnan adjusts it',true,put(A,a3));
  await t('the figures of a paid invoice are changed, by Afnan',false,put(A,V('_vacTrace',await got(i1.id),Object.assign({},await got(i1.id),{amount:1}),me('afnan'),'x')));
  const pv=V('vacVoid',p0.data,'Bounced',me('afnan'),await ibook());await t('Afnan voids its payment, and the invoice with it',true,put(A,pv));
  const i2=await mkI('mustafa',['PO-3000-embroidery']);await t('its bills can go on a new invoice',true,put(M,i2));await t('Mustafa cancels an open one',true,put(M,V('vacVoid',i2.data,'Wrong',me('mustafa'),await ibook())));
  await t('delete, by Mustafa',false,()=>deleteDoc(ref(M,bill.id)));await t('delete, by Afnan',false,()=>deleteDoc(ref(A,bill.id)));
  console.log(bad?`${bad} of ${n} NOT as expected`:`all ${n} as expected`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.log(e);process.exit(1);});

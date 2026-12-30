/* tests/rules-emulator-qc-bstock.js - every document js/qc-bstock.js and its hooks in js/production.js write, through the REAL Firestore emulator. Not a *.test.js; run by hand as
   tests/rules-emulator-qc-m3.js says, on the LIVE rules:  git show origin/rules-live-log:live/LATEST.rules > /tmp/live.rules ; RULES_FILE=/tmp/live.rules ... node tests/rules-emulator-qc-bstock.js
   The app's own writers run over the in-memory store of tests/qc-m0-fs.js; each commit they make is then replayed as ONE batch, as that person. */
'use strict';
const fs=require('fs'),path=require('path');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,writeBatch,getDocs,collection}=dep('firebase/firestore');
const {makeStore}=require('./qc-m0-fs'),{makeDevice,mkPO,CLOCK}=require('./qc-m0-kit');
let pass=0,fail=0;
const t=async(n,f)=>{try{await f();pass++;console.log('  ok   '+n);}catch(e){fail++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}};
const J=JSON.stringify;
(async()=>{
  const [host,port]=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':');
  const env=await initializeTestEnvironment({projectId:'demo-qc',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(__dirname,'..','firestore.rules'),'utf8'),host,port:Number(port)}});
  await env.clearFirestore();CLOCK.t=Date.now();
  const S=makeStore(),put=async(p,d)=>{S.put(p,d);await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),...p.split('/')),d));};
  await put('counters/main',{bstock_carton:5});
  await put('pos/PO-404',Object.assign(mkPO('PO-404',{M:40}),{packingReceipts:[{size:'M',qty:40,ts:'2026-12-19T05:00:00.000Z',by:'Faizan'}],qcDispositions:[{id:'D1-rafu',dispId:'D1',size:'M',kind:'rafu',qty:10,ts:'2026-12-19T05:00:00.000Z',by:'Haris'},{id:'D1-b',dispId:'D1',size:'M',kind:'bstock',qty:4,ts:'2026-12-19T05:00:00.000Z',by:'Haris',faults:[{f:'Hole',n:4}]}]}));
  const as=u=>env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore();
  let cur=[];const apply=S.apply;S.apply=w=>{cur.push(w);return apply(w);};
  const batch=(u,ws)=>{const me=as(u),b=writeBatch(me);ws.forEach(w=>{const r=doc(me,...w.path.split('/'));if(w.op==='update')b.update(r,w.data);else b.set(r,w.data);});return b.commit();};
  const step=async(u,name,f,no)=>{
    const d=makeDevice(S,u);await d.refresh();cur=[];const r=await f(d);const ws=cur.filter(w=>!/^activity/.test(w.path));cur=[];
    if(!ws.length){fail++;console.log('  FAIL '+name+': the app wrote nothing: '+r.msg);return;}
    for(const x of no||[])await t(name+': '+x+' is refused',()=>assertFails(batch(x,ws)));
    await t(name+' ('+u+': '+ws.map(w=>w.path).join(', ')+')',()=>assertSucceeds(batch(u,ws)));
  };
  const back=(d,o)=>d._classic('b','window.qcResolveRework("PO-404",null,'+J(Object.assign({size:'M',src:'D1-rafu',round:1},o))+')');
  const NO=['claude','raees','umair','waqas'];
  await step('haris','repair back: fixed, B-stock with a fault, again',d=>back(d,{fixed:2,failed:2,again:4,faults:[{f:'Hole',n:2}],opId:'RWR-1'}),['claude']);
  await step('faizan','repair back: again only',d=>back(d,{again:1,opId:'RWR-2'}));
  await step('mustafa','an "again" taken back',d=>d._classic('u','window.qcbAgainUndo("PO-404","RWR-2")'));
  await step('haris','boxed with faults, new box',d=>d.box('PO-404','M',3),NO);
  const old=(d,o,f)=>{d.app.run('Object.assign(_qcbDr(),{old:'+J(Object.assign({code:'GST088',name:'Orbit Tee',size:'M',qty:'4'},o))+'});'+(f?'_qcbSetFaults("o",'+J(f)+');':''));return d._classic('o','window.qcbOldSave()');};
  await step('haris','old stock: good',d=>old(d,{result:'good'}),NO);
  await step('faizan','old stock: B grade, new box',d=>old(d,{result:'bgrade',carton:'__new__'},[{f:'Hole',n:4}]),NO);
  await step('haris','old stock: B grade, into the open box',d=>old(d,{result:'bgrade',carton:'CTN-007'},[{f:'Stain',n:1}]));
  await step('arfat','old stock: repair',d=>old(d,{result:'repair'},[{f:'Open seam',n:4}]));
  const rp=()=>S.colKeys('bstock_items').map(k=>S.get(k)).find(x=>x.result==='repair').id;
  await step('haris','old stock: back from repair, good + B grade + again',d=>{d.app.run('_qcbDr().oback['+J(rp()+'|1')+']={good:"1",bgrade:"1",again:"1",carton:"CTN-007"};1');return d._classic('r','window.qcbOldBack('+J(rp())+',1)');},NO);
  await step('mustafa','old stock: a record taken back',d=>d._classic('u','window.qcbOldUndo('+J(S.colKeys('bstock_items').map(k=>S.get(k)).find(x=>x.of&&x.result==='good').id)+')'),NO);
  await step('faizan','the box goes out',d=>d.cartonOut('CTN-007'));
  await t('the test login reads both lists',async()=>{await assertSucceeds(getDocs(collection(as('claude'),'bstock_items')));await assertSucceeds(getDocs(collection(as('claude'),'bstock_cartons')));});
  await env.cleanup();console.log(pass+' passed, '+fail+' failed');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

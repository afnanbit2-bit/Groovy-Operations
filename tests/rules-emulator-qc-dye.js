/* tests/rules-emulator-qc-dye.js: every save of the garment dye (js/qc-steps.js, js/vendor-pass.js, js/ph-qc-write.js, window.qcRecord) against the rules in the REAL Firestore emulator.
   Not a *.test.js (needs firebase-tools, Java and the emulator). Run by hand like tests/rules-emulator-qc.js:
     EMU_DEPS=/tmp/emu/node_modules RULES_FILE=<the live rules> firebase emulators:exec --only firestore --project demo-qc "node tests/rules-emulator-qc-dye.js"
   The real writers run over the in-memory store of tests/qc-dye-kit.js; each commit is kept with the state before it and is sent as one batch as the person who made it (must be accepted) and as
   the test login and a signed-out visitor (must be refused). */
'use strict';
const fs=require('fs'),path=require('path');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),{doc,setDoc,writeBatch}=dep('firebase/firestore');
const {world,person,PO,J,CLOCK}=require('./qc-dye-kit'),{USERS}=require('./qc-m0-kit');
let ok=0,bad=0;const t=(n,v,d)=>{v?ok++:bad++;console.log((v?'  ok   ':'  FAIL ')+n+(v?'':'\n       '+d));},clone=x=>JSON.parse(JSON.stringify(x));
(async()=>{
  CLOCK.t=Date.now()-60000;   // the rules compare with the server's clock
  const [host,port]=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':');
  const env=await initializeTestEnvironment({projectId:'demo-qc',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(__dirname,'../firestore.rules'),'utf8'),host,port:Number(port)}});
  const S=world({name:'Washed Hoodie'}),kept=[];let mark='';
  const dev=async u=>{const d=await person(S,u),c=d.app.ctx,run=c.runTransaction,set=c.setDoc;
    c.runTransaction=async(db,fn)=>{let buf,pre;const r=await run(db,async tx=>{buf=[];pre=Object.fromEntries([...S.docs].map(([k,v])=>[k,clone(v)]));const w=Object.assign({},tx,{get:r=>tx.get(r)});['set','update'].forEach(op=>{w[op]=(r,x)=>{buf.push({op,path:r.path,data:clone(x)});tx[op](r,x);return w;};});return fn(w);});if(buf.length)kept.push({mark,u,pre,writes:buf});return r;};
    c.setDoc=async(r,x)=>{kept.push({mark,u,pre:Object.fromEntries([...S.docs].map(([k,v])=>[k,clone(v)])),writes:[{op:'set',path:r.path,data:clone(x)}]});return set(r,x);};return d;};
  const h=await dev('haris'),f=await dev('faizan'),m=await dev('mustafa'),sync=()=>Promise.all([h.sync(),f.sync(),m.sync()]);
  const go=async(n,p)=>{mark=n;const r=await p();if(!r||!r.ok)throw new Error(n+': '+J(r).slice(0,300));await sync();return r;},log=()=>S.get('pos/'+PO).qcLog;
  await go('count of a batch with its link',()=>h.lot({S:80,M:20},['ST-1']));await go('second batch',()=>f.lot({M:59,L:40},['ST-2']));
  await go('repair before the dye',()=>h.dispose(PO,'S',{rafu:2}));const g=h.dye().reps[0];
  await go('repaired, joins the lot',()=>h.save({what:'mended',src:g.id,size:'S',qty:1}));await go('second repair',()=>f.save({what:'again',src:g.id,size:'S',qty:1}));
  await go('lot complete',()=>h.save({what:'lotdone',have:h.dye().haveN,want:200,why:'one is lost'}));
  const p=await go('gate pass to the dyer',()=>h.makePass({S:'79',M:'79',L:'40'})),id=p.pass.id;
  await go('late piece, asked by QC',()=>h.go('qcsAddLate('+J(PO)+',allPasses[0],{S:1},"Repaired late",qcsNewId())'));m.app.ctx.__rq=S.colKeys('gatepass_edit_requests').map(k=>S.get(k));m.app.run('allGPEditRequests=__rq;');
  await go('late piece approved by a manager: pass, request and line in one save',()=>m.go('gpeApprove(allGPEditRequests[0].id)'));
  await go('back, part, with a wrong shade and a damaged one',()=>h.back({passId:id,good:{S:70,M:60},bad:{M:1},shade:{L:5},faults:[{f:'Hole',n:1}]}));
  await go('only a wrong shade',()=>f.back({passId:id,shade:{L:1}}));await go('next work',()=>h.save({what:'route',to:'labels'}));await go('counted again',()=>f.save({what:'after',sizes:{S:70}}));
  await go('passed after the dye',()=>h.dispose(PO,'S',{passed:60}));await go('the rest back',()=>h.back({passId:id,good:{S:10,M:17,L:39}}));await go('missing',()=>h.save({what:'miss',passId:id,qty:2}));
  await go('closed short by a manager',()=>m.go('window.gpCloseShort('+J(id)+',"lost at the dyer",{damaged:"",missing:"2"})'));
  await go('counted again, all',()=>h.save({what:'after',sizes:{S:10,M:77,L:39}}));await go('one taken back',()=>f.save({what:'undo',undo:log().filter(x=>x.what==='after').pop().id,why:'wrong count'}));
  const send=async(k,who)=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();for(const x of Object.keys(k.pre))await setDoc(doc(d,...x.split('/')),k.pre[x]);});
    const c=who?env.authenticatedContext(who.uid,{email:who.email}):env.unauthenticatedContext(),d=c.firestore(),b=writeBatch(d);k.writes.forEach(w=>b[w.op](doc(d,...w.path.split('/')),w.data));
    try{await b.commit();return'';}catch(e){return String(e.message||e).split('\n').slice(0,2).join(' ');}};
  for(const k of kept){const n=k.u+': '+k.mark+' ('+[...new Set(k.writes.map(w=>w.path.split('/')[0]))].join('+')+')',e=await send(k,USERS[k.u]);t(n+' accepted',!e,e);}
  for(const k of kept.filter(k=>k.writes.some(w=>w.path==='pos/'+PO)))for(const [n,w] of [['the test login',USERS.claude],['signed out',null]])t(n+': '+k.mark+' refused',!!await send(k,w),'accepted');
  console.log(ok+' ok, '+bad+' failed');await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.log(e);process.exit(1);});

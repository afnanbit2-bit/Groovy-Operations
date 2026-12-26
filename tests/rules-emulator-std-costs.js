/* tests/rules-emulator-std-costs.js: the PROPOSED rules of Money's two owner-only places (ma_std_costs, ma_std_base), in the real Firestore emulator.
   The rule text is docs/claude/pending/ma_std_costs.rules.txt (not published, not in firestore.rules yet); this file puts it into the LIVE text,
   LIVE_RULES=<file> = live/LATEST.rules of branch rules-live-log (needed: the repo's firestore.rules is not live yet and lacks the helpers rqd, rsd, kOnly), after the ma_feedback block, with the publisher's code and its `lists` transform,
   and loads the result into the emulator, so the helpers it leans on (isMasterAccounts, maUser) are the real ones.
   Not a *.test.js: it needs firebase-tools, the emulator and Java (same recipe as tests/rules-emulator-ma.js):
     LIVE_RULES=<live/LATEST.rules> EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-stdcosts "node <repo>/tests/rules-emulator-std-costs.js"
   run from a scratch folder that holds {"firestore":{"rules":"<any copy of firestore.rules>"}} as firebase.json. Every figure is invented. */
'use strict';
const fs=require('fs'),path=require('path'),REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,deleteDoc,collection}=dep('firebase/firestore');
const P=require(path.join(REPO,'tools/rules/publish/patch.js'));   // the publisher's own code makes the text under test: edit + the `lists` transform, as in the request
const add=fs.readFileSync(process.env.STD_RULE||path.join(REPO,'docs/claude/pending/ma_std_costs.rules.txt'),'utf8').trim(),FB='match /ma_feedback/{id}    { allow read, create, update: if isMasterAccounts(); }';
const rules=P.apply(fs.readFileSync(process.env.LIVE_RULES||path.join(REPO,'firestore.rules'),'utf8'),{edits:[{old_text:FB,new_text:FB+'\n'+add,label:'ma_std'}],transform:['lists']}).text;
console.log('text under test: '+P.compiledSize(rules).bytes+' B compiled');
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-stdcosts',firestore:{rules,host:'127.0.0.1',port:Number((process.env.FIRESTORE_EMULATOR_HOST||':8080').split(':')[1])}});
  const as=u=>env.authenticatedContext('uid-'+u,{email:u+'@groovy.op'}).firestore(),anon=()=>env.unauthenticatedContext().firestore();
  let pass=0,fail=0;const ok=async(label,p)=>{try{await p;pass++;console.log('  ok   '+label);}catch(e){fail++;console.log('  FAIL '+label+'   -> '+(e&&e.message||e).toString().slice(0,160));}};
  const E=(by,val,x)=>Object.assign({from:'',val,by,at:new Date().toISOString()},x),C=(k,leg,v,n)=>({k,leg,n:n||'Row',v});
  const A=as('afnan'),B=as('ammar'),M=as('mustafa'),R=(d,id)=>doc(d,'ma_std_costs',id);
  const e1=E('afnan',300),e2=E('ammar',310),e3=E('afnan',null);
  await ok('Afnan creates a cell with one signed entry',assertSucceeds(setDoc(R(A,'GH901~sti'),C('GH901','sti',[e1]))));
  await ok('Ammar adds one entry to the end of its history',assertSucceeds(setDoc(R(B,'GH901~sti'),C('GH901','sti',[e1,e2]))));
  await ok('a cleared value (null) is one more entry',assertSucceeds(setDoc(R(A,'GH901~sti'),C('GH901','sti',[e1,e2,e3]))));
  await ok('both owners read the cells',Promise.all([assertSucceeds(getDoc(R(B,'GH901~sti'))),assertSucceeds(getDocs(collection(A,'ma_std_costs')))]));
  await ok('Mustafa reads nothing: one cell',assertFails(getDoc(R(M,'GH901~sti'))));
  await ok('Mustafa reads nothing: the list',assertFails(getDocs(collection(M,'ma_std_costs'))));
  await ok('nobody signed out reads',assertFails(getDoc(R(anon(),'GH901~sti'))));
  await ok('Mustafa writes nothing',assertFails(setDoc(R(M,'GH902~sti'),C('GH902','sti',[E('mustafa',5)]))));
  await ok('an entry signed with the other owner\u2019s name is refused',assertFails(setDoc(R(B,'GH902~sti'),C('GH902','sti',[E('afnan',5)]))));
  await ok('the history cannot be replaced',assertFails(setDoc(R(A,'GH901~sti'),C('GH901','sti',[E('afnan',1)]))));
  await ok('an old entry cannot be changed',assertFails(setDoc(R(A,'GH901~sti'),C('GH901','sti',[Object.assign({},e1,{val:1}),e2,e3,E('afnan',2)]))));
  await ok('an entry cannot be dropped from the middle',assertFails(setDoc(R(A,'GH901~sti'),C('GH901','sti',[e1,e3,E('afnan',2)]))));
  await ok('two entries at once are refused',assertFails(setDoc(R(A,'GH901~sti'),C('GH901','sti',[e1,e2,e3,E('afnan',2),E('afnan',3)]))));
  await ok('a cell cannot be created with a ready-made history',assertFails(setDoc(R(A,'GH903~sti'),C('GH903','sti',[E('afnan',1),E('afnan',2)]))));
  await ok('a cell cannot be written over with an empty or broken history',Promise.all([[],null,'x',{a:1}].map(v=>assertFails(setDoc(R(A,'GH901~sti'),C('GH901','sti',v))))));
  await ok('a cell cannot be created without a history',Promise.all([[],null,'x',{a:1}].map(v=>assertFails(setDoc(R(A,'GH907~sti'),C('GH907','sti',v))))));
  await ok('nobody deletes a cell',Promise.all([assertFails(deleteDoc(R(A,'GH901~sti'))),assertFails(deleteDoc(R(B,'GH901~sti')))]));
  await ok('fabric: Afnan types it, also as kg x price',assertSucceeds(setDoc(R(A,'shop~fab'),C('shop','fab',[E('afnan',{q:0.62,u:'kg',r:850})]))));
  await ok('fabric: Ammar reads it',assertSucceeds(getDoc(R(B,'shop~fab'))));
  await ok('fabric: Ammar cannot add to it',assertFails(setDoc(R(B,'shop~fab'),C('shop','fab',[E('afnan',{q:0.62,u:'kg',r:850}),E('ammar',500)]))));
  await ok('fabric: Ammar cannot create one',assertFails(setDoc(R(B,'GH904~fab'),C('GH904','fab',[E('ammar',500)]))));
  await ok('the id must be the row and the leg',assertFails(setDoc(R(A,'GH905~sti'),C('GH906','sti',[E('afnan',5)]))));
  await ok('an unknown leg is refused',assertFails(setDoc(R(A,'GH905~xyz'),C('GH905','xyz',[E('afnan',5)]))));
  await ok('an extra field on the cell is refused',assertFails(setDoc(R(A,'GH905~sti'),Object.assign(C('GH905','sti',[E('afnan',5)]),{note:'x'}))));
  await ok('an extra field on an entry is refused',assertFails(setDoc(R(A,'GH905~sti'),C('GH905','sti',[E('afnan',5,{secret:1})]))));
  await ok('a cost below nothing is refused',assertFails(setDoc(R(A,'GH905~sti'),C('GH905','sti',[E('afnan',-5)]))));
  await ok('a cost as text is refused',assertFails(setDoc(R(A,'GH905~sti'),C('GH905','sti',[E('afnan','5')]))));
  await ok('ad spend carries its period; "none" is 0',Promise.all([assertSucceeds(setDoc(R(B,'shop~ads'),C('shop','ads',[E('ammar',600000,{from:'2026-11-25',to:'2026-12-24'})]))),assertSucceeds(setDoc(R(B,'shop~pkg'),C('shop','pkg',[E('ammar',0)])))]));
  const F=by=>({type:'groovy-shopify-costs',v:1,made:'2026-12-25',from:'2026-11-25',to:'2026-12-24',shop:{orders:100},p:{GT901:[450,null,null]},n:1,by,at:new Date().toISOString()}),S=(d,id)=>doc(d,'ma_std_base',id||'shopify');
  await ok('Shopify costs: an owner loads the file, and loads a newer one over it',Promise.all([assertSucceeds(setDoc(S(A),F('afnan'))),assertSucceeds(setDoc(S(B),F('ammar')))]));
  await ok('Shopify costs: both owners read it',Promise.all([assertSucceeds(getDoc(S(A))),assertSucceeds(getDoc(S(B)))]));
  await ok('Shopify costs: Mustafa neither reads nor writes',Promise.all([assertFails(getDoc(S(M))),assertFails(setDoc(S(M),F('mustafa')))]));
  await ok('Shopify costs: signed with another name, another id, or an extra field: refused',Promise.all([assertFails(setDoc(S(A),F('ammar'))),assertFails(setDoc(S(A,'other'),F('afnan'))),assertFails(setDoc(S(A),Object.assign(F('afnan'),{x:1})))]));
  await ok('Shopify costs: nobody deletes it',assertFails(deleteDoc(S(A))));
  await env.cleanup();
  console.log('\nma_std_costs + ma_std_base rules: '+pass+' passed, '+fail+' failed');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

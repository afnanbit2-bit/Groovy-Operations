/* tests/rules-emulator-gatepass.js - the gp_parties and gp_settings rules (Gate Pass Phase 6, "Publish A") AND, from Phase 9, the gatepasses / returns /
   gatepass_edit_requests rules ("Publish B", tests/rules-emulator-gatepass-b.js) in the REAL Firestore emulator.
   Not a *.test.js (needs firebase-tools, the emulator and Java; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd /tmp/emu && echo '{"emulators":{"firestore":{"port":8091},"ui":{"enabled":false}}}' > firebase.json
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-gp "node <repo>/tests/rules-emulator-gatepass.js"
   RULES_FILE=<path> checks another rules file (for example the previous one, to show which cases need the new rules).
   The ALLOWED paths run the app's OWN writers (gppSaveParty / gppSaveSettings from js/gp-parties.js over js/gp-core.js's builders), with the SDK's
   transaction underneath; the REFUSED paths are raw writes. This checks the rules FILE, not what the Console holds. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const FS=dep('firebase/firestore');
const {doc,setDoc,getDoc,getDocs,deleteDoc,collection,runTransaction}=FS;
const P={abbas:{uid:'u0',email:'abbas@groovy.op'},afnan:{uid:'u1',email:'afnan@groovy.op'},ammar:{uid:'u2',email:'ammar@groovy.op'},mustafa:{uid:'u3',email:'mustafa@groovy.op'},
  arfat:{uid:'u4',email:'arfat@groovy.op'},raees:{uid:'u5',email:'raees@groovy.op'},umair:{uid:'u7',email:'umair@groovy.op'},uzaib:{uid:'u6',email:'uzaib@groovy.op'},
  qa:{uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'}};
const clone=x=>JSON.parse(JSON.stringify(x));
let pass=0,fail=0;
async function t(n,fn){try{await fn();pass++;console.log('  ok   '+n);}catch(e){fail++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-gp',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),host:'127.0.0.1',port:Number((process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8091').split(':')[1])}});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const C=require(path.join(REPO,'js/gp-core.js'));
  // the app's own writers, run in a vm with the real SDK under them (payloads cloned out of the vm realm: the SDK refuses foreign-realm objects)
  function appFor(user,db){
    const ctx=vm.createContext({setTimeout,clearTimeout,console,Date,Math,JSON,Object,Array,String,Number,RegExp,Set,Map,Promise,isFinite,navigator:{onLine:true}});
    ctx.window=ctx;Object.assign(ctx,{db,session:user?{u:user,name:user}:null,
      doc:(d,...s)=>doc(d,...s),collection:(d,n)=>collection(d,n),getDocs:q=>getDocs(q),getDoc:r=>getDoc(r),logActivity:()=>{},
      runTransaction:(d,fn)=>runTransaction(d,tx=>fn({get:r=>tx.get(r),set:(r,v)=>tx.set(r,clone(v)),update:(r,v)=>tx.update(r,clone(v))}))});
    vm.runInContext(fs.readFileSync(path.join(REPO,'js/gp-core.js'),'utf8')+fs.readFileSync(path.join(REPO,'js/gp-parties.js'),'utf8')+';this.W={saveParty:gppSaveParty,saveSettings:gppSaveSettings,load:gppLoad,P:_gpp};',ctx);
    return ctx.W;
  }
  const peek=async f=>{let out;await env.withSecurityRulesDisabled(async c=>{out=(await getDoc(f(c.firestore()))).data();});return out;};
  const now=()=>Date.now();
  const party=(u,o)=>Object.assign(clone(C.gpcPartyBuild('mill_a',C.gpcPartyClean({name:'Mill A',aliases:'Mill A Stitching',expectedBackDays:'14'},'mill_a').value,{user:u,now:now()},null)),o||{});
  const sdoc=(u,o,prev)=>{const d=clone(C.gpcSettingsBuild(prev||null,{expectedBackDays:30},{user:'mustafa',userName:u,now:now(),reason:'longer jobs'}).doc);d.updatedBy=u;d.log[0].by=u;return Object.assign(d,o||{});};
  const seedP=(o,key)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'gp_parties',key||'mill_a'),party('abbas',Object.assign({key:key||'mill_a'},o||{})));});
  const seedS=(prev)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'gp_settings','main'),prev||sdoc('mustafa'));});
  const PR=(db,k)=>doc(db,'gp_parties',k||'mill_a'),SR=db=>doc(db,'gp_settings','main');

  // ── gp_parties: who
  for(const u of ['abbas','mustafa','afnan','ammar'])await t(u+' creates a party with the app\'s own writer (gppSaveParty)',async()=>{await env.clearFirestore();const w=appFor(u,as(P[u]));await w.load(true);const r=await w.saveParty('mill_a',{name:'Mill A',aliases:'Mill A Stitching',phone:'0300 1234567',expectedBackDays:'14'},{create:true});if(!r.ok)throw new Error('writer said '+JSON.stringify(r));});
  for(const u of ['arfat','raees','umair','uzaib','qa'])await t(u+' cannot create a party (raw write)',async()=>{await env.clearFirestore();await assertFails(setDoc(PR(as(P[u])),party(u)));});
  await t('signed-out cannot create',async()=>{await env.clearFirestore();await assertFails(setDoc(PR(as('anon')),party('abbas')));});
  for(const u of ['abbas','mustafa','afnan','ammar','arfat','raees','umair','uzaib','qa'])await t(u+' can read a party and list the collection',async()=>{await env.clearFirestore();await seedP();await assertSucceeds(getDoc(PR(as(P[u]))));await assertSucceeds(getDocs(collection(as(P[u]),'gp_parties')));});
  await t('signed-out cannot read',async()=>{await env.clearFirestore();await seedP();await assertFails(getDoc(PR(as('anon'))));});
  // shape
  const bad=[['an extra field',{vendor:'x'}],['key != id',{key:'other'}],['an empty name',{name:''}],['a name over 80',{name:'x'.repeat(81)}],['a non-string name',{name:5}],['21 aliases',{aliases:Array.from({length:21},(_,i)=>'a'+i)}],['aliases not a list',{aliases:'x'}],
    ['a phone over 30',{phone:'1'.repeat(31)}],['an address over 200',{address:'x'.repeat(201)}],['notes over 500',{notes:'x'.repeat(501)}],['13 process types',{processTypes:Array.from({length:13},(_,i)=>'p'+i)}],
    ['days 0',{expectedBackDays:0}],['days 366',{expectedBackDays:366}],['days 1.5',{expectedBackDays:1.5}],['days as text',{expectedBackDays:'7'}],['active as text',{active:'yes'}],
    ['updatedBy spoofed',{updatedBy:'afnan'}],['createdBy spoofed',{createdBy:'afnan'}],['updatedAt a week old',{updatedAt:now()-7*86400000}],['createdAt in the future',{createdAt:now()+86400000}],['rev 2 on create',{rev:2}]];
  for(const [n,x] of bad)await t('create refused: '+n,async()=>{await env.clearFirestore();await assertFails(setDoc(PR(as(P.abbas)),party('abbas',x)));});
  for(const f of C.GPC_PARTY_FIELDS)await t('create refused: missing '+f,async()=>{await env.clearFirestore();const d=party('abbas');delete d[f];await assertFails(setDoc(PR(as(P.abbas)),d));});
  await t('create refused: an id outside the pattern (upper case, a space, over 60)',async()=>{await env.clearFirestore();for(const k of ['Mill_A','mill a','x'.repeat(61)])await assertFails(setDoc(PR(as(P.abbas),k),party('abbas',{key:k})));});
  await t('create accepted: expectedBackDays null (use the setting) and an empty alias list',async()=>{await env.clearFirestore();await assertSucceeds(setDoc(PR(as(P.abbas)),party('abbas',{expectedBackDays:null,aliases:[]})));});
  // update
  for(const u of ['abbas','mustafa','afnan','ammar'])await t(u+' updates a party with the app\'s own writer (rev + 1)',async()=>{await env.clearFirestore();await seedP();const w=appFor(u,as(P[u]));await w.load(true);const r=await w.saveParty('mill_a',{name:'Mill A Ltd',notes:'n'},{expectedRev:1});if(!r.ok)throw new Error(JSON.stringify(r));const s=await peek(PR);if(s.rev!==2||s.createdBy!=='abbas'||s.updatedBy!==u)throw new Error('stored '+JSON.stringify(s));});
  for(const u of ['arfat','raees','umair','qa'])await t(u+' cannot update a party',async()=>{await env.clearFirestore();await seedP();await assertFails(setDoc(PR(as(P[u])),party(u,{rev:2,createdBy:'abbas',createdAt:1})));});
  await t('update refused: createdBy / createdAt changed, rev not +1, key changed, updatedBy spoofed',async()=>{await env.clearFirestore();await seedP({createdAt:1000});const db=as(P.abbas);
    const base=()=>party('abbas',{createdAt:1000,rev:2});
    await assertSucceeds(setDoc(PR(db),base()));await env.clearFirestore();await seedP({createdAt:1000});
    for(const x of [{createdBy:'afnan'},{createdAt:2000},{rev:3},{rev:1},{key:'x'},{updatedBy:'afnan'}])await assertFails(setDoc(PR(db),Object.assign(base(),x)));});
  await t('no party is ever deleted, by anyone',async()=>{await env.clearFirestore();await seedP();for(const u of ['afnan','ammar','mustafa','abbas'])await assertFails(deleteDoc(PR(as(P[u]))));});
  await t('two edits from the same revision: the second is refused by the app\'s writer (stale) and by the rules',async()=>{await env.clearFirestore();await seedP();const w=appFor('abbas',as(P.abbas));await w.load(true);
    const a=await w.saveParty('mill_a',{name:'One'},{expectedRev:1});const b=await w.saveParty('mill_a',{name:'Two'},{expectedRev:1});if(!a.ok||b.code!=='stale')throw new Error(JSON.stringify([a,b]));
    await assertFails(setDoc(PR(as(P.abbas)),party('abbas',{rev:2,createdBy:'abbas'})));});

  // ── gp_settings
  for(const u of ['mustafa','afnan','ammar'])await t(u+' saves settings with the app\'s own writer',async()=>{await env.clearFirestore();const w=appFor(u,as(P[u]));await w.load(true);const r=await w.saveSettings({expectedBackDays:30,pdfOnePageLines:12,units:['pcs','m']},'longer jobs');if(!r.ok)throw new Error(JSON.stringify(r));});
  await t('...and a second save, rev 2, keeps the log',async()=>{await env.clearFirestore();const w=appFor('mustafa',as(P.mustafa));await w.load(true);await w.saveSettings({expectedBackDays:30},'first');const r=await w.saveSettings({expectedBackDays:31},'second');if(!r.ok)throw new Error(JSON.stringify(r));const s=await peek(SR);if(s.rev!==2||s.log.length!==2)throw new Error(JSON.stringify(s));});
  await t('...and "back to default" for everything stores no value keys',async()=>{await env.clearFirestore();const w=appFor('afnan',as(P.afnan));await w.load(true);await w.saveSettings({expectedBackDays:30},'first');const r=await w.saveSettings({},'reset');if(!r.ok)throw new Error(JSON.stringify(r));});
  for(const u of ['abbas','arfat','raees','umair','uzaib','qa'])await t(u+' cannot write settings (raw)',async()=>{await env.clearFirestore();await assertFails(setDoc(SR(as(P[u])),sdoc(u==='qa'?'claude':u)));});
  await t('signed-out cannot write or read settings',async()=>{await env.clearFirestore();await seedS();await assertFails(setDoc(SR(as('anon')),sdoc('mustafa')));await assertFails(getDoc(SR(as('anon'))));});
  for(const u of ['abbas','mustafa','afnan','ammar','arfat','raees','umair','uzaib','qa'])await t(u+' can read settings',async()=>{await env.clearFirestore();await seedS();await assertSucceeds(getDoc(SR(as(P[u]))));});
  await t('only the id "main" exists',async()=>{await env.clearFirestore();await assertFails(setDoc(doc(as(P.mustafa),'gp_settings','other'),sdoc('mustafa')));});
  const sbad=[['an unknown key',{nope:1}],['schema 2',{schema:2}],['rev 2 on create',{rev:2}],['days 0',{expectedBackDays:0}],['days 366',{expectedBackDays:366}],['backdate 366',{backdateDays:366}],['backdate -1',{backdateDays:-1}],['lines 0',{pdfOnePageLines:0}],['lines 51',{pdfOnePageLines:51}],
    ['an empty units list',{units:[]}],['9 units',{units:Array.from({length:9},(_,i)=>'u'+i)}],['21 purposes',{purposes:Array.from({length:21},(_,i)=>'p'+i)}],['3 reason labels',{reasonLabels:{process:'a',sale:'b',other:'c'}}],
    ['an empty log',{log:[]}],['31 log rows',{log:Array.from({length:31},()=>({by:'mustafa',rev:1,reason:'abc',fields:[]}))}],['updatedBy spoofed',{updatedBy:'afnan'}],['updatedAt a week old',{updatedAt:now()-7*86400000}],
    ['log[0].by not the caller',{log:[{at:1,by:'afnan',byName:'x',reason:'abc',fields:['x'],rev:1}]}],['log[0].rev not rev',{log:[{at:1,by:'mustafa',byName:'x',reason:'abc',fields:['x'],rev:5}]}],
    ['log[0].reason of 2 characters',{log:[{at:1,by:'mustafa',byName:'x',reason:'ab',fields:['x'],rev:1}]}],['log[0].reason only spaces',{log:[{at:1,by:'mustafa',byName:'x',reason:'    ',fields:['x'],rev:1}]}],
    ['log[0].reason over 500',{log:[{at:1,by:'mustafa',byName:'x',reason:'x'.repeat(501),fields:['x'],rev:1}]}],['log[0] with no fields list',{log:[{at:1,by:'mustafa',byName:'x',reason:'abc',rev:1}]}]];
  for(const [n,x] of sbad)await t('settings create refused: '+n,async()=>{await env.clearFirestore();await assertFails(setDoc(SR(as(P.mustafa)),sdoc('mustafa',x)));});
  for(const f of ['schema','rev','updatedAt','updatedBy','log'])await t('settings create refused: missing '+f,async()=>{await env.clearFirestore();const d=sdoc('mustafa');delete d[f];await assertFails(setDoc(SR(as(P.mustafa)),d));});
  await t('settings update: rev must be exactly old + 1',async()=>{await env.clearFirestore();await seedS();const db=as(P.mustafa);
    for(const r of [1,3])await assertFails(setDoc(SR(db),sdoc('mustafa',{rev:r,log:[{at:1,by:'mustafa',byName:'x',reason:'abc',fields:['x'],rev:r}]})));
    await assertSucceeds(setDoc(SR(db),sdoc('mustafa',{rev:2,log:[{at:1,by:'mustafa',byName:'x',reason:'abc',fields:['x'],rev:2}]})));});
  await t('settings are never deleted',async()=>{await env.clearFirestore();await seedS();for(const u of ['afnan','ammar','mustafa'])await assertFails(deleteDoc(SR(as(P[u]))));});
  await t('no other collection was opened: gp_other is denied',async()=>{await env.clearFirestore();await assertFails(setDoc(doc(as(P.afnan),'gp_other','x'),{a:1}));});

  // Phase 9 (Publish B): gatepasses / returns / gatepass_edit_requests, with the app's own writers replayed (tests/rules-emulator-gatepass-b.js)
  await require('./rules-emulator-gatepass-b.js')({env,as,P,t,assertSucceeds,assertFails,FS});

  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();process.exit(fail?1:0);
})();

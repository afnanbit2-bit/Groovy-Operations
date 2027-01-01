/* tests/rules-emulator-stitch-book.js: the DRAFT rule of the stitching accounts (rules-candidates/stitch-book.edits.json) on the text that is live, in the real Firestore emulator. Not a *.test.js:
   it needs firebase-tools, Java and branch rules-live-log (set-up: head of tests/rules-emulator-ma.js). From a directory with its own firebase.json:
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-sb "node <repo>/tests/rules-emulator-stitch-book.js"
   The text tested is the one the publish workflow would release. The accepted saves are those of the app (js/stitch-book.js runs on the in-memory Firestore, what it wrote is sent to the emulator as that
   person). --size: only the compiled size, without an emulator. RULES_FILE=<path>: another text that has the rule already. */
'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process'),REPO=path.join(__dirname,'..'),L=require('../tools/rules/publish/lib.js'),P=require('../tools/rules/publish/patch.js');
const git=f=>cp.execFileSync('git',['show','origin/rules-live-log:live/'+f],{cwd:REPO,encoding:'utf8',maxBuffer:1<<26}),size=t=>P.compiledSize(t).bytes;
let rules;
if(process.env.RULES_FILE)rules=fs.readFileSync(process.env.RULES_FILE,'utf8');
else{
  const live=git('LATEST.rules');rules=P.apply(live,{edits:JSON.parse(fs.readFileSync(path.join(REPO,'rules-candidates/stitch-book.edits.json'),'utf8')),transform:[]},{readable:git('READABLE-'+L.md5(live)+'.rules')}).text;
  console.log(`live ${L.md5(live)}: ${size(live)} B compiled, with the stitching accounts ${size(rules)} B, free ${L.SIZE_CAP-size(rules)} B`);
}
if(process.argv.includes('--size'))return;
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),F=dep('firebase/firestore'),{kit,NOW,OWNER}=require('./stitch-kit'),J=JSON.stringify,C='stitch_book';
const WHO={waqas:{uid:'u12',u:'waqas',name:'Waqas',role:'worker',email:'waqas@groovy.op',stages:['stitching']},mustafa:{uid:'u1',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op',stages:null},afnan:OWNER,ammar:Object.assign({},OWNER,{uid:'o2',u:'ammar',name:'Ammar',email:'ammar@groovy.op'})};
const OPS={overlock:1000,singer:500,kansai:0,flatlock:0,labels:200},DAY='2026-12-14';
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-sb',firestore:{rules}}),now=()=>Date.now(),as=u=>env.authenticatedContext('u-'+u,{email:/@/.test(u)?u:u+'@groovy.op'}).firestore(),ref=(f,id)=>F.doc(f,C,id);
  let n=0,bad=0;
  const t=async(name,want,f)=>{let ok=true;try{await f();}catch(e){ok=false;if(!/permission|denied/i.test(e.code+' '+e.message)){console.log('  ERR',e.message);ok=null;}}n++;if(ok!==want)bad++;console.log((ok===want?'  ok   ':'  FAIL ')+name+(ok===want?'':' -> '+(ok?'allowed':'refused')));};
  const admin=f=>env.withSecurityRulesDisabled(x=>f(x.firestore())),seed=(id,d)=>admin(f=>F.setDoc(ref(f,id),d)),got=async id=>{let d;await admin(async f=>{d=(await F.getDoc(ref(f,id))).data();});return d;};
  const put=(u,id,d)=>()=>F.setDoc(ref(as(u),id),d),up=(u,id,d)=>()=>F.updateDoc(ref(as(u),id),d);
  /* The app's own save as u: run in memory on what the emulator holds, then what it wrote is sent as one batch. The test clock is set to the real one. */
  const app=async(u,fn,...args)=>{
    const d=await kit([],{who:'waqas'});d.a.ctx.session=WHO[u];
    await admin(async f=>(await F.getDocs(F.collection(f,C))).forEach(x=>d.f.put(C+'/'+x.id,x.data())));
    const was=new Map(d.f.keys(C+'/').map(k=>[k,J(d.f.store.get(k))]));d.a.run('function __lock(id){return stbLock(stbBook().groups.find(g=>g.id===id));}');await d.later('stbLoad');
    const r=await d.later(fn,...args);if(!r.ok)throw new Error('the app refused: '+J(r));
    const f=as(u),b=F.writeBatch(f);d.f.keys(C+'/').forEach(k=>{const x=J(d.f.store.get(k));if(x!==was.get(k))b.set(ref(f,k.split('/')[1]),JSON.parse(x.split(String(NOW)).join(String(now()))));});return b.commit();
  };
  const grp=x=>Object.assign({id:'g-1',rev:0,name:'Tees',ops:OPS,add:{},drop:[]},x),pay=x=>Object.assign({id:'pay-1',t:'pay',day:DAY,paisa:500000,how:'cash',note:''},x);
  const G=(u,x)=>Object.assign({t:'group',name:'x',draft:{ops:OPS,by:u,byName:u,at:now()},locked:[],rev:1,byName:u},x),PAY=(u,x)=>Object.assign({t:'pay',day:DAY,paisa:5,how:'cash',note:'',by:u,byName:u,at:now()},x),ADJ=(u,x)=>Object.assign({t:'adj',day:DAY,paisa:-5,note:'x',by:u,byName:u,at:now()},x),V=(u,x)=>Object.assign({ops:OPS,codes:['GP001'],by:u,byName:u,at:now()},x);
  const OUT=['uzaib','haris','faizan','umair','raees','abbas','asghar','arfat','shahmeer','sami','pkg','waqas@evil.test','nobody@gmail.com'];

  console.log('reading');
  await seed('g-0',G('waqas'));
  for(const u of ['waqas','mustafa','afnan','ammar','claude'])await t(u+' reads the book',true,()=>F.getDocs(F.collection(as(u),C)));
  for(const u of OUT){await t(u+' reads nothing',false,()=>F.getDocs(F.collection(as(u),C)));await t(u+' reads no single one',false,()=>F.getDoc(ref(as(u),'g-0')));}
  await t('signed out reads nothing',false,()=>F.getDoc(ref(env.unauthenticatedContext().firestore(),'g-0')));

  console.log('the saves of the app');
  await env.clearFirestore();
  await t('Waqas makes a group with two articles',true,()=>app('waqas','stbSaveGroup',grp({add:{GP001:'',GP002:''}})));
  await t('Ammar locks it',true,()=>app('ammar','__lock','g-1'));
  await t('Mustafa changes a rate, takes an article out',true,()=>app('mustafa','stbSaveGroup',grp({rev:2,ops:Object.assign({},OPS,{singer:700}),drop:['GP002']})));
  await t('Afnan locks the second version',true,()=>app('afnan','__lock','g-1'));
  await t('Waqas puts the article in another group',true,()=>app('waqas','stbSaveGroup',grp({id:'g-2',name:'Own',add:{GP002:''}})));
  await t('Mustafa pays',true,()=>app('mustafa','stbEntry',pay()));await t('Afnan pays',true,()=>app('afnan','stbEntry',pay({id:'pay-2',how:'bank'})));
  await t('Mustafa takes a payment back',true,()=>app('mustafa','stbBack',pay({id:'pay-2'}),'twice'));
  await t('Ammar corrects',true,()=>app('ammar','stbEntry',{id:'adj-1',t:'adj',day:DAY,paisa:-500,note:'x'}));await t('Afnan sets the opening balance, paid ahead',true,()=>app('afnan','stbEntry',{id:'adj-2',t:'adj',open:true,day:DAY,paisa:-9000,note:''}));
  await t('Afnan takes a correction of Ammar back',true,()=>app('afnan','stbBack',{id:'adj-1',t:'adj'},'no'));
  await t('two versions and their articles are there',true,async()=>{const g=await got('g-1');if(g.locked.length!==2||g.locked[1].codes.join()!=='GP001')throw new Error(J(g));});

  console.log('everybody else');
  for(const u of OUT.concat('claude')){
    await t(u+' makes a group',false,put(u,'g-9',G(u)));await t(u+' changes a group',false,up(u,'g-2',{name:'y',rev:2}));await t(u+' moves an article',false,up(u,'codes',{of:{},open:'',rev:5}));
    await t(u+' pays',false,put(u,'pay-9',PAY(u)));await t(u+' takes a payment back',false,up(u,'pay-1',{back:{by:u,at:now(),why:'x'}}));
  }

  console.log('groups');
  for(const[name,x]of[['born locked',{locked:[V('waqas')]}],['born at rev 2',{rev:2}],['one more field',{x:1}],['another kind',{t:'rate'}]])await t('a new group refused: '+name,false,put('waqas','g-9',G('waqas',x)));
  await t('a group under the name of the list',false,async()=>{await admin(f=>F.deleteDoc(ref(f,'codes')));await put('waqas','codes',G('waqas'))();});await t('a list under another name',false,put('waqas','codes2',{t:'codes',of:{},open:'',rev:1}));
  await t('the list again, as new',true,put('waqas','codes',{t:'codes',of:{GP001:[{g:'g-1',at:1}]},open:'',rev:1}));await t('a new list that names an opening balance, by Waqas',false,async()=>{await admin(f=>F.deleteDoc(ref(f,'codes')));await put('waqas','codes',{t:'codes',of:{},open:'adj-2',rev:1})();});
  await t('the same by Afnan',true,put('afnan','codes',{t:'codes',of:{GP001:[{g:'g-1',at:1}]},open:'adj-2',rev:1}));for(const u of['waqas','mustafa'])await t(u+' names another opening balance',false,up(u,'codes',{open:'',rev:2}));
 await t('the list without going up by one',false,up('waqas','codes',{of:{}}));await t('the list is no list',false,up('waqas','codes',{of:'x',rev:2}));
  const g=await got('g-1'),add=(u,v,x)=>up(u,'g-1',Object.assign({locked:g.locked.concat(v||V(u)),draft:null,rev:g.rev+1},x));
  for(const u of['waqas','mustafa'])await t(u+' locks',false,add(u));
  await t('a lock in the name of the other owner',false,add('afnan',V('ammar')));await t('a lock dated last week',false,add('afnan',V('afnan',{at:now()-6048e5})));await t('two at once',false,up('afnan','g-1',{locked:g.locked.concat(V('afnan'),V('afnan')),rev:g.rev+1}));
  for(const[name,l]of[['changed',[Object.assign({},g.locked[0],{ops:{overlock:1}}),g.locked[1]]],['taken away',[g.locked[0]]],['all gone',[]],['changed while one is added',[Object.assign({},g.locked[0],{ops:{overlock:1}}),g.locked[1],V('afnan')]],['replaced',[g.locked[0],V('afnan')]]])
    for(const u of['waqas','afnan'])await t('a locked version '+name+', by '+u,false,up(u,'g-1',{locked:l,rev:g.rev+1}));
  await t('a group saved on an old copy',false,up('mustafa','g-1',{name:'y',rev:g.rev}));await t('… two steps up',false,up('mustafa','g-1',{name:'y',rev:g.rev+2}));await t('a group turned into a payment',false,up('afnan','g-1',{t:'pay',rev:g.rev+1}));await t('a field added to a group',false,up('afnan','g-1',{x:1,rev:g.rev+1}));
  await t('only the name, by Mustafa',true,up('mustafa','g-1',{name:'y',rev:g.rev+1}));

  console.log('payments and corrections');
  await t('Waqas pays',false,put('waqas','pay-9',PAY('waqas')));await t('Waqas takes a payment back',false,up('waqas','pay-1',{back:{by:'waqas',at:now(),why:'x'}}));
  for(const u of['waqas','mustafa']){await t(u+' corrects',false,put(u,'adj-9',ADJ(u)));await t(u+' takes a correction back',false,up(u,'adj-2',{back:{by:u,at:now(),why:'x'}}));}
  for(const[name,x]of[['in another name',{by:'afnan'}],['dated last week',{at:now()-6048e5}],['zero',{paisa:0}],['a minus',{paisa:-5}],['part of a paisa',{paisa:5.5}],['a text',{paisa:'5'}],['no real day',{day:'2026-13-01'}],['born taken back',{back:{by:'mustafa',at:now(),why:'x'}}]])await t('a payment refused: '+name,false,put('mustafa','pay-9',PAY('mustafa',x)));
  await t('a payment is changed',false,up('afnan','pay-1',{paisa:1}));await t('a payment is written over',false,put('mustafa','pay-1',PAY('mustafa')));
  for(const[name,x]of[['without a reason',{why:' '}],['in another name',{by:'afnan'}],['dated last week',{at:now()-6048e5}]])await t('taken back '+name,false,up('mustafa','pay-1',{back:Object.assign({by:'mustafa',at:now(),why:'x'},x)}));
  await t('taken back and changed in one',false,up('mustafa','pay-1',{paisa:1,back:{by:'mustafa',at:now(),why:'x'}}));await t('taken back twice',false,up('mustafa','pay-2',{back:{by:'mustafa',at:now(),why:'y'}}));await t('put back again',false,up('afnan','pay-2',{back:F.deleteField()}));
  for(const u of['waqas','mustafa','afnan','ammar'])for(const id of['g-1','codes','pay-1','adj-2'])await t(u+' deletes '+id,false,()=>F.deleteDoc(ref(as(u),id)));
  console.log(`\n${n-bad} of ${n} as they should be`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

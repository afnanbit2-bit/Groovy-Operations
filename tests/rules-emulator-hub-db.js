/* tests/rules-emulator-hub-db.js: the CANDIDATE rules for the named database `hub-db` (rules-candidates/hub-db/firestore.hub.rules), in the real
   Firestore emulator. Same harness as the other rules-emulator-*.js suites (not a *.test.js: it needs the emulator, so tests/run.js never picks it up).
   Like tests/rules-emulator-hrm-db.js it loads the rules file into the emulator's database under a demo- project: the NAME `hub-db` only matters when
   the rules are published (nothing here does that), the rule text is identical. All names and tokens are invented.

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-hubdb "node tests/rules-emulator-hub-db.js"
   (or, with an emulator already on 8080: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 EMU_DEPS=... node tests/rules-emulator-hub-db.js)
   Environment: RULES_FILE=<path> tests another file; T_ONLY=<regex> runs the matching tests; D_FAILFAST=1 stops at the first failure. */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,deleteDoc,getDocs,collection,query,where,serverTimestamp,Timestamp}=dep('firebase/firestore');

const P=u=>({uid:'u-'+u,email:u+'@groovy.op',u});
const AFNAN=P('afnan'),AMMAR=P('ammar'),SAMI=P('sami'),UMAIR=P('umair'),RAEES=P('raees'),WAQAS=P('waqas'),NOBODY=P('nobody');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude'};
const DENIM={uid:'u-denim',email:'baberb26@gmail.com',u:'babar'};
const OUTSIDE={uid:'u-out',email:'someone@gmail.com',u:'someone'};

let pass=0,fail=0;
const T_ONLY=process.env.T_ONLY?new RegExp(process.env.T_ONLY,'i'):null;
async function t(name,fn){
  if(T_ONLY&&!T_ONLY.test(name))return;
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);if(process.env.D_FAILFAST){console.log('FAILFAST: stopped at the first failure');process.exit(1);}}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'rules-candidates/hub-db/firestore.hub.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-hubrules',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const D=(w,p)=>doc(as(w),...p.split('/'));
  const ok=(w,p,data)=>assertSucceeds(setDoc(D(w,p),data));
  const no=(w,p,data)=>assertFails(setDoc(D(w,p),data));
  const upOk=(w,p,data)=>assertSucceeds(updateDoc(D(w,p),data));
  const upNo=(w,p,data)=>assertFails(updateDoc(D(w,p),data));
  const rdOk=(w,p)=>assertSucceeds(getDoc(D(w,p)));
  const rdNo=(w,p)=>assertFails(getDoc(D(w,p)));
  const ago=min=>Timestamp.fromMillis(Date.now()-min*60000);
  const msg=(over)=>Object.assign({author:'sami',text:'Order 48213 is packed',createdAt:serverTimestamp(),kind:'text'},over||{});

  const reset=async()=>{
    await env.clearFirestore();
    for(const u of ['afnan','ammar','sami','umair','raees','waqas'])await seed('hub_members/'+u,{profile:'employees/'+u,role:u==='afnan'||u==='ammar'?'owner':'staff',groups:[]});
    await seed('hub_groups/csr',{name:'CSR',members:['sami','umair'],createdAt:ago(500),createdBy:'afnan'});
    await seed('hub_groups/ops',{name:'Operations',members:['raees','waqas'],createdAt:ago(500),createdBy:'afnan'});
    await seed('hub_groups/csr/messages/m1',{author:'sami',text:'hello',createdAt:ago(2),kind:'text',reactions:{}});
    await seed('hub_groups/csr/messages/old',{author:'sami',text:'old one',createdAt:ago(20),kind:'text'});
    await seed('hub_cards/c1',{gid:'csr',title:'Exchange 48213',status:'pending',createdBy:'sami',createdAt:ago(30)});
  };

  console.log('default deny and who is "signed in"');
  await reset();
  await t('anonymous reads nothing',()=>rdNo('anon','hub_groups/csr'));
  await t('a collection that is not in the file is closed even to an owner (read)',()=>rdNo(AFNAN,'other_stuff/x'));
  await t('a collection that is not in the file is closed even to an owner (write)',()=>no(AFNAN,'other_stuff/x',{a:1}));
  await t('the QA login may read a group (read only)',()=>rdOk(QA,'hub_groups/csr'));
  await t('the QA login is refused message creation',()=>no(QA,'hub_groups/csr/messages/q1',msg({author:'claude'})));
  await t('an external Project Denim login is refused a group read',()=>rdNo(DENIM,'hub_groups/csr'));
  await t('an address outside groovy.op is refused a group read',()=>rdNo(OUTSIDE,'hub_groups/csr'));

  console.log('groups and members');
  await t('a member reads their own group',()=>rdOk(SAMI,'hub_groups/csr'));
  await t('a non-member staff person cannot read the group',()=>rdNo(RAEES,'hub_groups/csr'));
  await t('a member lists the groups they are in (members array-contains me): the Groups screen query',async()=>{const r=await assertSucceeds(getDocs(query(collection(as(SAMI),'hub_groups'),where('members','array-contains','sami'))));if(r.size!==1)throw new Error('got '+r.size+' groups');});
  await t('a member cannot list every group (the unconstrained query is refused)',()=>assertFails(getDocs(collection(as(SAMI),'hub_groups'))));
  await t('asking for another person\'s groups is refused',()=>assertFails(getDocs(query(collection(as(SAMI),'hub_groups'),where('members','array-contains','raees')))));
  await t('a non-member lists their own groups: none, not an error',async()=>{const r=await assertSucceeds(getDocs(query(collection(as(NOBODY),'hub_groups'),where('members','array-contains','nobody'))));if(r.size!==0)throw new Error('got '+r.size);});
  await t('an owner lists every group',async()=>{const r=await assertSucceeds(getDocs(collection(as(AFNAN),'hub_groups')));if(r.size<2)throw new Error('got '+r.size);});
  await t('an owner reads any group',()=>rdOk(AFNAN,'hub_groups/ops'));
  await t('a member cannot add themselves to a group',()=>upNo(RAEES,'hub_groups/csr',{members:['sami','umair','raees']}));
  await t('a member cannot add another person to their group either',()=>upNo(SAMI,'hub_groups/csr',{members:['sami','umair','raees']}));
  await t('a member cannot create a group',()=>no(SAMI,'hub_groups/mine',{name:'Mine',members:['sami']}));
  await t('an owner creates a group',()=>ok(AFNAN,'hub_groups/new',{name:'New',members:['sami'],createdAt:ago(0),createdBy:'afnan'}));
  await t('an owner adds a member',()=>upOk(AMMAR,'hub_groups/csr',{members:['sami','umair','raees']}));
  await t('a group with an extra field is refused',()=>no(AFNAN,'hub_groups/x1',{name:'X',members:[],phone:'0300'}));
  await t('a person reads their own hub_members doc',()=>rdOk(SAMI,'hub_members/sami'));
  await t('a person cannot read another hub_members doc',()=>rdNo(SAMI,'hub_members/umair'));
  await t('an owner reads any hub_members doc',()=>rdOk(AFNAN,'hub_members/umair'));
  await t('a person cannot change their own groups list',()=>upNo(SAMI,'hub_members/sami',{groups:['csr','ops']}));
  await t('a person cannot make themselves an owner role',()=>upNo(SAMI,'hub_members/sami',{role:'owner'}));
  await t('an owner writes a hub_members doc',()=>ok(AFNAN,'hub_members/zed',{profile:'employees/zed',role:'staff',groups:['csr']}));
  await t('a hub_members doc with an email field is refused',()=>no(AFNAN,'hub_members/zed2',{profile:'employees/zed',role:'staff',groups:[],email:'a@b.c'}));
  await reset();

  console.log('messages: read');
  await t('a member reads a message',()=>rdOk(UMAIR,'hub_groups/csr/messages/m1'));
  await t('a non-member cannot read a message',()=>rdNo(RAEES,'hub_groups/csr/messages/m1'));
  await t('an owner who is not a member reads a message',()=>rdOk(AFNAN,'hub_groups/csr/messages/m1'));
  await t('a member lists the group messages',()=>assertSucceeds(getDocs(query(collection(as(SAMI),'hub_groups/csr/messages')))));
  await t('a non-member cannot list the group messages',()=>assertFails(getDocs(query(collection(as(RAEES),'hub_groups/csr/messages')))));
  await t('an owner lists any group messages',()=>assertSucceeds(getDocs(query(collection(as(AMMAR),'hub_groups/ops/messages')))));

  console.log('messages: create');
  await t('a member posts a text message',()=>ok(SAMI,'hub_groups/csr/messages/n1',msg()));
  await t('a member posts with replyTo, a photo with metadata attachments',()=>ok(UMAIR,'hub_groups/csr/messages/n2',msg({author:'umair',kind:'photo',replyTo:'m1',attachments:[{name:'a.jpg',type:'image/jpeg',size:1234,url:'https://example.test/a.jpg',w:800,h:600}]})));
  await t('a member forwards a message: fwd is a short label',()=>ok(UMAIR,'hub_groups/csr/messages/n2f',msg({author:'umair',fwd:'Forwarded from Operations'})));
  await t('fwd longer than 80 characters is refused',()=>no(UMAIR,'hub_groups/csr/messages/n2g',msg({author:'umair',fwd:'x'.repeat(81)})));
  await t('fwd must be a string',()=>no(UMAIR,'hub_groups/csr/messages/n2h',msg({author:'umair',fwd:{a:1}})));
  await t('a voice note with a duration is fine',()=>ok(SAMI,'hub_groups/csr/messages/n3',msg({kind:'voice',text:'',attachments:[{name:'v.m4a',type:'audio/mp4',size:900,url:'https://example.test/v.m4a',dur:12}]})));
  await t('a text of exactly 4000 characters is fine',()=>ok(SAMI,'hub_groups/csr/messages/n4',msg({text:'x'.repeat(4000)})));
  await t('a text of 4001 characters is refused',()=>no(SAMI,'hub_groups/csr/messages/n5',msg({text:'x'.repeat(4001)})));
  await t('author must be the caller',()=>no(SAMI,'hub_groups/csr/messages/n6',msg({author:'umair'})));
  await t('createdAt must be the server time (a client clock is refused)',()=>no(SAMI,'hub_groups/csr/messages/n7',msg({createdAt:ago(0)})));
  await t('createdAt in the past is refused',()=>no(SAMI,'hub_groups/csr/messages/n8',msg({createdAt:ago(60)})));
  await t('a kind outside the list is refused',()=>no(SAMI,'hub_groups/csr/messages/n9',msg({kind:'video'})));
  await t('a missing kind is refused',()=>{const m=msg();delete m.kind;return no(SAMI,'hub_groups/csr/messages/n10',m);});
  await t('a phone field is refused',()=>no(SAMI,'hub_groups/csr/messages/n11',msg({phone:'03001234567'})));
  await t('an address field is refused',()=>no(SAMI,'hub_groups/csr/messages/n12',msg({address:'House 1, Street 2'})));
  await t('an email field is refused',()=>no(SAMI,'hub_groups/csr/messages/n13',msg({email:'a@b.c'})));
  await t('a customer field hidden inside an attachment is refused',()=>no(SAMI,'hub_groups/csr/messages/n14',msg({kind:'photo',attachments:[{name:'a.jpg',type:'image/jpeg',url:'https://example.test/a.jpg',phone:'0300'}]})));
  await t('more than 10 attachments are refused',()=>no(SAMI,'hub_groups/csr/messages/n15',msg({kind:'photo',attachments:Array.from({length:11},(_,i)=>({name:'f'+i,type:'image/jpeg',url:'https://example.test/'+i}))})));
  await t('a bad entry as the tenth attachment is still checked',()=>no(SAMI,'hub_groups/csr/messages/n16',msg({kind:'photo',attachments:Array.from({length:10},(_,i)=>i===9?{name:'f',address:'x'}:{name:'f'+i,type:'image/jpeg',url:'https://example.test/'+i})})));
  await t('a new message cannot arrive with reactions already on it',()=>no(SAMI,'hub_groups/csr/messages/n17',msg({reactions:{sami:'+1'}})));
  await t('a member cannot post a system message',()=>no(SAMI,'hub_groups/csr/messages/n18',msg({kind:'system'})));
  await t('a member who is not an owner cannot post an agent message',()=>no(SAMI,'hub_groups/csr/messages/n19',msg({kind:'agent'})));
  await t('a non-member cannot post',()=>no(RAEES,'hub_groups/csr/messages/n20',msg({author:'raees'})));
  await t('a signed-in person with no hub_members doc cannot post',()=>no(NOBODY,'hub_groups/csr/messages/n21',msg({author:'nobody'})));
  await t('an owner who is not a member cannot post plain text',()=>no(AFNAN,'hub_groups/csr/messages/n22',msg({author:'afnan'})));
  await t('an owner agent posts kind agent into any group',()=>ok(AFNAN,'hub_groups/csr/messages/n23',msg({author:'afnan',kind:'agent'})));
  await t('an owner who is a member posts a system message',async()=>{await seed('hub_groups/csr',{name:'CSR',members:['sami','umair','afnan'],createdAt:ago(500),createdBy:'afnan'});await ok(AFNAN,'hub_groups/csr/messages/n24',msg({author:'afnan',kind:'system'}));});
  await reset();

  console.log('messages: update');
  await t('the author edits their own text',()=>upOk(SAMI,'hub_groups/csr/messages/m1',{text:'hello again',editedAt:serverTimestamp()}));
  await t('an edit to over 4000 characters is refused',()=>upNo(SAMI,'hub_groups/csr/messages/m1',{text:'x'.repeat(4001)}));
  await t('the author cannot change the author field',()=>upNo(SAMI,'hub_groups/csr/messages/m1',{author:'umair'}));
  await t('the author cannot change createdAt',()=>upNo(SAMI,'hub_groups/csr/messages/m1',{createdAt:serverTimestamp()}));
  await t('the author cannot change the kind',()=>upNo(SAMI,'hub_groups/csr/messages/m1',{kind:'agent'}));
  await t('the author cannot add a phone field',()=>upNo(SAMI,'hub_groups/csr/messages/m1',{phone:'0300'}));
  await t('editedAt must be the server time',()=>upNo(SAMI,'hub_groups/csr/messages/m1',{text:'x',editedAt:ago(100)}));
  await t('another member reacts with their own key',()=>upOk(UMAIR,'hub_groups/csr/messages/m1',{'reactions.umair':'+1'}));
  await t('another member cannot edit the text',()=>upNo(UMAIR,'hub_groups/csr/messages/m1',{text:'changed'}));
  await t('another member cannot react as somebody else',()=>upNo(UMAIR,'hub_groups/csr/messages/m1',{'reactions.sami':'+1'}));
  await t('another member cannot replace the whole reactions map',()=>upNo(UMAIR,'hub_groups/csr/messages/m1',{reactions:{sami:'x',umair:'y'}}));
  await t('a reaction value longer than 16 characters is refused',()=>upNo(UMAIR,'hub_groups/csr/messages/m1',{'reactions.umair':'x'.repeat(17)}));
  await t('a reaction value that is not text is refused',()=>upNo(UMAIR,'hub_groups/csr/messages/m1',{'reactions.umair':5}));
  await t('the author reacts on their own message with their key',()=>upOk(SAMI,'hub_groups/csr/messages/m1',{'reactions.sami':'ok'}));
  await t('the author cannot write another person\'s reaction',()=>upNo(SAMI,'hub_groups/csr/messages/m1',{'reactions.umair':'ok'}));
  await t('a non-member cannot react',()=>upNo(RAEES,'hub_groups/csr/messages/m1',{'reactions.raees':'+1'}));
  await t('an owner who is not a member cannot edit',()=>upNo(AFNAN,'hub_groups/csr/messages/m1',{text:'owner edit'}));
  await t('a member removes their own reaction',async()=>{await upOk(UMAIR,'hub_groups/csr/messages/m1',{'reactions.umair':'+1'});await upOk(UMAIR,'hub_groups/csr/messages/m1',{'reactions.umair':''});});
  await reset();

  console.log('messages: delete');
  await t('the author deletes their own message within 15 minutes',()=>assertSucceeds(deleteDoc(D(SAMI,'hub_groups/csr/messages/m1'))));
  await t('the author cannot delete after 15 minutes',()=>assertFails(deleteDoc(D(SAMI,'hub_groups/csr/messages/old'))));
  await t('another member cannot delete it',()=>assertFails(deleteDoc(D(UMAIR,'hub_groups/csr/messages/m1'))));
  await t('a non-member cannot delete it',()=>assertFails(deleteDoc(D(RAEES,'hub_groups/csr/messages/m1'))));
  await t('an owner deletes an old message',()=>assertSucceeds(deleteDoc(D(AFNAN,'hub_groups/csr/messages/old'))));
  await t('the QA harness cannot delete',()=>assertFails(deleteDoc(D(QA,'hub_groups/csr/messages/m1'))));
  await reset();

  console.log('read position (reads)');
  await t('a member writes their own lastRead',()=>ok(SAMI,'hub_groups/csr/reads/sami',{lastRead:serverTimestamp()}));
  await t('a member reads their own lastRead',async()=>{await seed('hub_groups/csr/reads/sami',{lastRead:ago(1)});await rdOk(SAMI,'hub_groups/csr/reads/sami');});
  await t('a member cannot read another member\'s lastRead',async()=>{await seed('hub_groups/csr/reads/umair',{lastRead:ago(1)});await rdNo(SAMI,'hub_groups/csr/reads/umair');});
  await t('a member cannot write another member\'s lastRead',()=>no(SAMI,'hub_groups/csr/reads/umair',{lastRead:serverTimestamp()}));
  await t('lastRead with an extra field is refused',()=>no(SAMI,'hub_groups/csr/reads/sami',{lastRead:serverTimestamp(),note:'x'}));
  await t('lastRead that is not a timestamp is refused',()=>no(SAMI,'hub_groups/csr/reads/sami',{lastRead:'yesterday'}));
  await t('a non-member cannot write a lastRead in that group',()=>no(RAEES,'hub_groups/csr/reads/raees',{lastRead:serverTimestamp()}));
  await t('an owner who is not a member cannot read someone\'s lastRead',()=>rdNo(AFNAN,'hub_groups/csr/reads/umair'));
  // mute per group (same document: keys lastRead and muted)
  await t('mute: a member writes muted:true on their own marker',()=>ok(SAMI,'hub_groups/csr/reads/sami',{muted:true}));
  await t('mute: the merged write js/hub-data.js makes (lastRead + muted together) is allowed',()=>ok(SAMI,'hub_groups/csr/reads/sami',{lastRead:serverTimestamp(),muted:false}));
  await t('mute: a member reads their own muted flag',async()=>{await seed('hub_groups/csr/reads/sami',{lastRead:ago(1),muted:true});await rdOk(SAMI,'hub_groups/csr/reads/sami');});
  await t('mute: nobody else can read it (another member)',async()=>{await seed('hub_groups/csr/reads/umair',{muted:true});await rdNo(SAMI,'hub_groups/csr/reads/umair');});
  await t('mute: an owner cannot read it',()=>rdNo(AFNAN,'hub_groups/csr/reads/umair'));
  await t('mute: nobody else can write it (another member, an owner)',async()=>{await no(SAMI,'hub_groups/csr/reads/umair',{muted:true});await no(AFNAN,'hub_groups/csr/reads/umair',{muted:true});});
  await t('mute: a non-member cannot write it',()=>no(RAEES,'hub_groups/csr/reads/raees',{muted:true}));
  await t('mute: muted that is not a boolean is refused',async()=>{await no(SAMI,'hub_groups/csr/reads/sami',{muted:'yes'});await no(SAMI,'hub_groups/csr/reads/sami',{muted:1});});
  await t('mute: an extra field next to muted is refused',()=>no(SAMI,'hub_groups/csr/reads/sami',{muted:true,note:'x'}));
  await t('mute: an empty marker is refused',()=>no(SAMI,'hub_groups/csr/reads/sami',{}));
  await t('mute: the QA harness cannot read or write it',async()=>{await seed('hub_groups/csr/reads/sami',{muted:true});await rdNo(QA,'hub_groups/csr/reads/sami');await no(QA,'hub_groups/csr/reads/claude',{muted:true});});

  console.log('cards and their thread');
  const card=(over)=>Object.assign({gid:'csr',title:'Courier refresh',status:'not_started',createdBy:'sami',createdAt:serverTimestamp()},over||{});
  await t('a member reads a card of their group',()=>rdOk(UMAIR,'hub_cards/c1'));
  await t('a non-member cannot read it',()=>rdNo(RAEES,'hub_cards/c1'));
  await t('an owner reads any card',()=>rdOk(AMMAR,'hub_cards/c1'));
  await t('a member creates a card in their group',()=>ok(SAMI,'hub_cards/c2',card()));
  await t('a card in a group the person is not in is refused',()=>no(SAMI,'hub_cards/c3',card({gid:'ops'})));
  await t('createdBy must be the caller',()=>no(SAMI,'hub_cards/c4',card({createdBy:'umair'})));
  await t('a card status outside the list is refused',()=>no(SAMI,'hub_cards/c5',card({status:'done'})));
  await t('a card with a phone field is refused',()=>no(SAMI,'hub_cards/c6',card({phone:'0300'})));
  await t('a card with an address field is refused',()=>no(SAMI,'hub_cards/c7',card({address:'x'})));
  await t('a card title over 200 characters is refused',()=>no(SAMI,'hub_cards/c8',card({title:'x'.repeat(201)})));
  await t('a member moves a card on (status, updatedAt)',()=>upOk(UMAIR,'hub_cards/c1',{status:'cleared',updatedAt:serverTimestamp()}));
  await t('a card update needs the server time',()=>upNo(UMAIR,'hub_cards/c1',{status:'cleared',updatedAt:ago(0)}));
  await t('a card cannot move to another group',()=>upNo(SAMI,'hub_cards/c1',{gid:'ops',updatedAt:serverTimestamp()}));
  await t('a card creator cannot be changed',()=>upNo(SAMI,'hub_cards/c1',{createdBy:'umair',updatedAt:serverTimestamp()}));
  await t('a non-member cannot update a card',()=>upNo(RAEES,'hub_cards/c1',{status:'cleared',updatedAt:serverTimestamp()}));
  await t('a member cannot delete a card',()=>assertFails(deleteDoc(D(SAMI,'hub_cards/c1'))));
  await t('an owner deletes a card',()=>assertSucceeds(deleteDoc(D(AFNAN,'hub_cards/c1'))));
  await reset();
  await t('a member posts in a card thread',()=>ok(SAMI,'hub_cards/c1/thread/t1',msg()));
  await t('a non-member cannot post in the card thread',()=>no(RAEES,'hub_cards/c1/thread/t2',msg({author:'raees'})));
  await t('a thread message with a phone field is refused',()=>no(SAMI,'hub_cards/c1/thread/t3',msg({phone:'0300'})));
  await t('a member reads the card thread',async()=>{await seed('hub_cards/c1/thread/t9',{author:'sami',text:'x',createdAt:ago(1),kind:'text'});await rdOk(UMAIR,'hub_cards/c1/thread/t9');});
  await t('a non-member cannot read the card thread',()=>rdNo(RAEES,'hub_cards/c1/thread/t9'));
  await t('an owner reads the card thread',()=>rdOk(AFNAN,'hub_cards/c1/thread/t9'));
  await t('a member reacts in a card thread with their own key',()=>upOk(UMAIR,'hub_cards/c1/thread/t9',{'reactions.umair':'+1'}));
  await t('the author deletes their thread message within 15 minutes',()=>assertSucceeds(deleteDoc(D(SAMI,'hub_cards/c1/thread/t9'))));

  console.log('objectives');
  await t('an owner writes an objective',()=>ok(AFNAN,'hub_objectives/o1',{title:'Ship on time',status:'open',createdAt:ago(0)}));
  await t('a member cannot write an objective',()=>no(SAMI,'hub_objectives/o2',{title:'Mine',status:'open'}));
  await t('a Hub member reads objectives',async()=>{await seed('hub_objectives/o1',{title:'Ship on time',status:'open'});await rdOk(SAMI,'hub_objectives/o1');});
  await t('a signed-in person with no hub_members doc cannot read objectives',()=>rdNo(NOBODY,'hub_objectives/o1'));
  await t('the QA login may read objectives (read only)',()=>rdOk(QA,'hub_objectives/o1'));
  await t('an objective with a phone field is refused',()=>no(AFNAN,'hub_objectives/o3',{title:'x',status:'open',phone:'1'}));

  console.log('device tokens');
  const tok=(over)=>Object.assign({token:'t'.repeat(40),platform:'android',createdAt:serverTimestamp()},over||{});
  await t('a person writes their own token',()=>ok(SAMI,'hub_devices/sami/tokens/d1',tok()));
  await t('a person reads their own token',async()=>{await seed('hub_devices/sami/tokens/d1',tok({createdAt:ago(1)}));await rdOk(SAMI,'hub_devices/sami/tokens/d1');});
  await t('a person cannot write another person\'s token',()=>no(SAMI,'hub_devices/umair/tokens/d2',tok()));
  await t('a person cannot read another person\'s token',()=>rdNo(UMAIR,'hub_devices/sami/tokens/d1'));
  await t('an owner cannot read someone else\'s token',()=>rdNo(AFNAN,'hub_devices/sami/tokens/d1'));
  await t('a token with an unknown platform is refused',()=>no(SAMI,'hub_devices/sami/tokens/d3',tok({platform:'palm'})));
  await t('a too-short token is refused',()=>no(SAMI,'hub_devices/sami/tokens/d4',tok({token:'abc'})));
  await t('a token with an extra field is refused',()=>no(SAMI,'hub_devices/sami/tokens/d5',tok({phone:'0300'})));
  await t('a person deletes their own token',()=>assertSucceeds(deleteDoc(D(SAMI,'hub_devices/sami/tokens/d1'))));
  await t('the QA harness cannot write a token',()=>no(QA,'hub_devices/claude/tokens/d6',tok()));
  // expired sessions: seenAt on the person's OWN device document only
  await t('seenAt: the document putDevice writes now (with seenAt) is allowed',()=>ok(SAMI,'hub_devices/sami/tokens/dev12345678',{token:'f'.repeat(60),platform:'ios',createdAt:serverTimestamp(),lastSeen:serverTimestamp(),seenAt:serverTimestamp()}));
  await t('seenAt: the person refreshes seenAt on their own document (touchDevice)',async()=>{await seed('hub_devices/sami/tokens/dev12345678',{token:'f'.repeat(60),platform:'ios',createdAt:ago(5000)});await upOk(SAMI,'hub_devices/sami/tokens/dev12345678',{seenAt:serverTimestamp()});});
  await t('seenAt: nobody can refresh it on another person\'s document',async()=>{await upNo(UMAIR,'hub_devices/sami/tokens/dev12345678',{seenAt:serverTimestamp()});await upNo(AFNAN,'hub_devices/sami/tokens/dev12345678',{seenAt:serverTimestamp()});});
  await t('seenAt: not a timestamp is refused',()=>upNo(SAMI,'hub_devices/sami/tokens/dev12345678',{seenAt:'today'}));
  await t('seenAt: the QA harness cannot write it',()=>upNo(QA,'hub_devices/sami/tokens/dev12345678',{seenAt:serverTimestamp()}));
  // phase 2: the exact document js/hub-data.js putDevice writes, token rotation, sign out
  const dev=(over)=>Object.assign({token:'f'.repeat(60),platform:'ios',createdAt:serverTimestamp(),lastSeen:serverTimestamp()},over||{});
  await t('the document putDevice writes (token, platform, createdAt, lastSeen) is allowed',()=>ok(SAMI,'hub_devices/sami/tokens/dev12345678',dev()));
  await t('token rotation: the same device document is overwritten with the new token',()=>ok(SAMI,'hub_devices/sami/tokens/dev12345678',dev({token:'r'.repeat(60)})));
  await t('a second phone is a second document, the first is untouched',async()=>{await ok(SAMI,'hub_devices/sami/tokens/phone2222222',dev());const a=await read('hub_devices/sami/tokens/dev12345678');if(!a||a.token!=='r'.repeat(60))throw new Error('first device changed');});
  await t('owners (afnan, ammar) cannot read a person\'s device token',async()=>{await rdNo(AFNAN,'hub_devices/sami/tokens/dev12345678');await rdNo(AMMAR,'hub_devices/sami/tokens/dev12345678');});
  await t('nobody can list another person\'s tokens',()=>assertFails(getDocs(collection(as(AFNAN),'hub_devices','sami','tokens'))));
  await t('another person cannot delete or overwrite my device document',async()=>{await assertFails(deleteDoc(D(UMAIR,'hub_devices/sami/tokens/dev12345678')));await no(UMAIR,'hub_devices/sami/tokens/dev12345678',dev());});
  await t('SIGN OUT: a person deletes their own device document (deleting a missing one also succeeds)',async()=>{await assertSucceeds(deleteDoc(D(SAMI,'hub_devices/sami/tokens/dev12345678')));await assertSucceeds(deleteDoc(D(SAMI,'hub_devices/sami/tokens/dev12345678')));});
  await t('...and only that device: the other phone is still registered',async()=>{if(!(await read('hub_devices/sami/tokens/phone2222222')))throw new Error('other phone gone');if(await read('hub_devices/sami/tokens/dev12345678'))throw new Error('still there');});
  await t('the sender\'s one-send marker collection (hub_notified, server only) is closed to every client, owners and QA included',async()=>{for(const w of [SAMI,AFNAN,QA]){await no(w,'hub_notified/csr__m1',{at:1});await rdNo(w,'hub_notified/csr__m1');}});

  console.log('audit (append only)');
  const aud=(over)=>Object.assign({actor:'sami',action:'message.delete',target:'csr/m1',at:serverTimestamp()},over||{});
  await t('a Hub member appends an audit row',()=>ok(SAMI,'hub_audit/a1',aud()));
  await t('the actor must be the caller',()=>no(SAMI,'hub_audit/a2',aud({actor:'umair'})));
  await t('the time must be the server time',()=>no(SAMI,'hub_audit/a3',aud({at:ago(5)})));
  await t('an audit row cannot be updated',async()=>{await seed('hub_audit/a9',{actor:'sami',action:'x',at:ago(1)});await upNo(SAMI,'hub_audit/a9',{action:'y'});});
  await t('an audit row cannot be deleted, not even by an owner',()=>assertFails(deleteDoc(D(AFNAN,'hub_audit/a9'))));
  await t('an audit row cannot be overwritten by an owner',()=>upNo(AFNAN,'hub_audit/a9',{action:'y'}));
  await t('an owner reads audit rows',()=>rdOk(AFNAN,'hub_audit/a9'));
  await t('a member cannot read audit rows',()=>rdNo(SAMI,'hub_audit/a9'));
  await t('a person with no hub_members doc cannot append',()=>no(NOBODY,'hub_audit/a4',aud({actor:'nobody'})));
  await t('an audit row with an email field is refused',()=>no(SAMI,'hub_audit/a5',aud({email:'a@b.c'})));

  console.log('QA login: reads, never writes');
  await reset();
  await seed('hub_objectives/oq',{title:'Calm launch',body:'',status:'open'});
  await seed('hub_groups/csr/reads/sami',{lastRead:ago(5)});
  await seed('hub_devices/sami/tokens/dq',tok({createdAt:ago(1)}));
  await seed('hub_audit/aq',{actor:'sami',action:'x',at:ago(1)});
  const QAW={uid:'someone-else',email:'claude@groovy.op',u:'claude'};   // the QA email on a different uid is the same identity to the rules
  await t('QA reads a message',()=>rdOk(QA,'hub_groups/csr/messages/m1'));
  await t('QA lists a group\'s messages',()=>assertSucceeds(getDocs(collection(as(QA),'hub_groups/csr/messages'))));
  await t('QA reads a card and a card thread',async()=>{await seed('hub_cards/c1/thread/t1',{author:'sami',text:'hi',createdAt:ago(3),kind:'text'});await rdOk(QA,'hub_cards/c1');await rdOk(QA,'hub_cards/c1/thread/t1');});
  await t('QA by email alone (other uid) reads a group',()=>rdOk(QAW,'hub_groups/csr'));
  await t('QA cannot read a push token',()=>rdNo(QA,'hub_devices/sami/tokens/dq'));
  await t('QA cannot read audit rows',()=>rdNo(QA,'hub_audit/aq'));
  await t('QA cannot read a read marker',()=>rdNo(QA,'hub_groups/csr/reads/sami'));
  await t('QA cannot create a message (own name)',()=>no(QA,'hub_groups/csr/messages/q2',msg({author:'claude'})));
  await t('QA cannot create a message as someone else',()=>no(QA,'hub_groups/csr/messages/q3',msg({author:'sami'})));
  await t('QA cannot create a system or agent message',async()=>{await no(QA,'hub_groups/csr/messages/q4',msg({author:'claude',kind:'system'}));await no(QA,'hub_groups/csr/messages/q5',msg({author:'claude',kind:'agent'}));});
  await t('QA cannot react to a message',()=>upNo(QA,'hub_groups/csr/messages/m1',{reactions:{claude:'👍'}}));
  await t('QA cannot edit a message',()=>upNo(QA,'hub_groups/csr/messages/m1',{text:'changed',editedAt:serverTimestamp()}));
  await t('QA cannot delete a message',()=>assertFails(deleteDoc(D(QA,'hub_groups/csr/messages/m1'))));
  await t('QA cannot mark a group read',()=>no(QA,'hub_groups/csr/reads/claude',{lastRead:serverTimestamp()}));
  await t('QA cannot create a card',()=>no(QA,'hub_cards/qc1',{gid:'csr',title:'Check',status:'pending',createdBy:'claude',createdAt:serverTimestamp()}));
  await t('QA cannot update a card',()=>upNo(QA,'hub_cards/c1',{status:'cleared',updatedAt:serverTimestamp()}));
  await t('QA cannot delete a card',()=>assertFails(deleteDoc(D(QA,'hub_cards/c1'))));
  await t('QA cannot write a card thread message',()=>no(QA,'hub_cards/c1/thread/q9',msg({author:'claude'})));
  await t('QA cannot create or change a group',async()=>{await no(QA,'hub_groups/qg',{name:'QA',members:['claude'],createdAt:serverTimestamp(),createdBy:'claude'});await upNo(QA,'hub_groups/csr',{members:['sami','umair','claude']});});
  await t('QA cannot write hub_members, objectives or audit',async()=>{await no(QA,'hub_members/claude',{profile:'p',role:'owner',groups:[],displayName:'QA'});await upNo(QA,'hub_objectives/oq',{status:'done'});await no(QA,'hub_audit/qa9',{actor:'claude',action:'x',at:serverTimestamp()});});
  await t('QA cannot write a device token (own or another)',async()=>{await no(QA,'hub_devices/claude/tokens/d7',tok());await no(QA,'hub_devices/sami/tokens/d8',tok());});
  await t('QA cannot write on the QA email with an owner-looking name',()=>no({uid:QA.uid,email:'claude@groovy.op',u:'afnan'},'hub_groups/csr/messages/q6',msg({author:'afnan'})));

  console.log('order threads (hub_order_threads/{ORDERKEY}/messages)');
  await reset();
  const om=(over)=>Object.assign({author:'sami',text:'Customer asked to wait',createdAt:serverTimestamp(),kind:'text',attachments:[]},over||{});
  await seed('hub_order_threads/48190/messages/om1',{author:'sami',text:'first',createdAt:ago(2),kind:'text',attachments:[]});
  await seed('hub_order_threads/48190/messages/omold',{author:'sami',text:'older',createdAt:ago(20),kind:'text',attachments:[]});
  await t('hub staff (Sami) posts about an order as themselves',()=>ok(SAMI,'hub_order_threads/48190/messages/o1',om()));
  await t('hub staff (Umair) posts about an order, and the stored attachments list may be absent',()=>ok(UMAIR,'hub_order_threads/48190/messages/o2',{author:'umair',text:'Holding',createdAt:serverTimestamp(),kind:'text'}));
  await t('an owner posts about an order',()=>ok(AFNAN,'hub_order_threads/EX224118/messages/o3',om({author:'afnan'})));
  await t('staff who are in no group still read and post (hub staff is the test, not group membership)',()=>ok(RAEES,'hub_order_threads/48190/messages/o4',om({author:'raees'})));
  await t('an owner with no hub_members doc still reads and posts (owners are staff here)',async()=>{await env.withSecurityRulesDisabled(async c=>{await deleteDoc(doc(c.firestore(),'hub_members','ammar'));});await rdOk(AMMAR,'hub_order_threads/48190/messages/om1');await ok(AMMAR,'hub_order_threads/48190/messages/o3b',om({author:'ammar'}));await seed('hub_members/ammar',{profile:'employees/ammar',role:'owner',groups:[]});});
  await t('Sami reads the thread of an order',()=>rdOk(SAMI,'hub_order_threads/48190/messages/om1'));
  await t('Umair lists the thread',()=>assertSucceeds(getDocs(collection(as(UMAIR),'hub_order_threads/48190/messages'))));
  await t('a person cannot post as somebody else',()=>no(SAMI,'hub_order_threads/48190/messages/o5',om({author:'umair'})));
  await t('a person with no hub_members doc cannot read',()=>rdNo(NOBODY,'hub_order_threads/48190/messages/om1'));
  await t('a person with no hub_members doc cannot post',()=>no(NOBODY,'hub_order_threads/48190/messages/o6',om({author:'nobody'})));
  await t('anonymous reads and writes nothing',async()=>{await rdNo('anon','hub_order_threads/48190/messages/om1');await no('anon','hub_order_threads/48190/messages/o7',om());});
  await t('the Project Denim external login and an outside account are refused',async()=>{await rdNo(DENIM,'hub_order_threads/48190/messages/om1');await no(OUTSIDE,'hub_order_threads/48190/messages/o8',om({author:'someone'}));});
  await t('createdAt must be the server time',()=>no(SAMI,'hub_order_threads/48190/messages/o9',om({createdAt:ago(60)})));
  await t('an empty message is refused',()=>no(SAMI,'hub_order_threads/48190/messages/o10',om({text:''})));
  await t('4000 characters are fine, 4001 are refused',async()=>{await ok(SAMI,'hub_order_threads/48190/messages/o11',om({text:'x'.repeat(4000)}));await no(SAMI,'hub_order_threads/48190/messages/o12',om({text:'x'.repeat(4001)}));});
  await t('only kind text',async()=>{await no(SAMI,'hub_order_threads/48190/messages/o13',om({kind:'system'}));await no(SAMI,'hub_order_threads/48190/messages/o14',om({kind:'agent'}));});
  await t('no attachments, no replyTo, no reactions, no extra keys',async()=>{await no(SAMI,'hub_order_threads/48190/messages/o15',om({attachments:[{name:'a.jpg',type:'image/jpeg',size:5,url:'hubmedia:hub/x.jpg'}]}));await no(SAMI,'hub_order_threads/48190/messages/o16',om({replyTo:'o1'}));await no(SAMI,'hub_order_threads/48190/messages/o17',om({reactions:{sami:'x'}}));await no(SAMI,'hub_order_threads/48190/messages/o18',om({phone:'0300'}));});
  await t('a bad order key is refused (lower case, a hash, too long, a slash-free odd character)',async()=>{await no(SAMI,'hub_order_threads/ab12/messages/o19',om());await no(SAMI,'hub_order_threads/%2348190/messages/o20',om());await no(SAMI,'hub_order_threads/'+'1'.repeat(25)+'/messages/o21',om());await no(SAMI,'hub_order_threads/48-190/messages/o22',om());});
  await t('a repeat of the same id is refused (no second message)',async()=>{await ok(SAMI,'hub_order_threads/48190/messages/o23',om());await no(SAMI,'hub_order_threads/48190/messages/o23',om({text:'again'}));});
  await t('nobody edits a message, not even the author or an owner',async()=>{await upNo(SAMI,'hub_order_threads/48190/messages/om1',{text:'changed',editedAt:serverTimestamp()});await upNo(AFNAN,'hub_order_threads/48190/messages/om1',{text:'changed'});});
  await t('nobody reacts',()=>upNo(UMAIR,'hub_order_threads/48190/messages/om1',{reactions:{umair:'x'}}));
  await t('the author deletes their own message inside 15 minutes',()=>assertSucceeds(deleteDoc(D(SAMI,'hub_order_threads/48190/messages/om1'))));
  await t('the author cannot delete after 15 minutes',()=>assertFails(deleteDoc(D(SAMI,'hub_order_threads/48190/messages/omold'))));
  await t('another person cannot delete it',async()=>{await seed('hub_order_threads/48190/messages/om2',{author:'sami',text:'mine',createdAt:ago(1),kind:'text',attachments:[]});await assertFails(deleteDoc(D(UMAIR,'hub_order_threads/48190/messages/om2')));});
  await t('an owner cannot delete somebody else\'s message either (own, within 15 minutes only)',()=>assertFails(deleteDoc(D(AFNAN,'hub_order_threads/48190/messages/om2'))));
  await t('QA reads an order thread',async()=>{await rdOk(QA,'hub_order_threads/48190/messages/om2');await assertSucceeds(getDocs(collection(as(QA),'hub_order_threads/48190/messages')));});
  await t('QA cannot post (own name or somebody else\'s)',async()=>{await no(QA,'hub_order_threads/48190/messages/q1',om({author:'claude'}));await no(QA,'hub_order_threads/48190/messages/q2',om({author:'sami'}));});
  await t('QA cannot delete an order message',()=>assertFails(deleteDoc(D(QA,'hub_order_threads/48190/messages/om2'))));
  await t('the order-thread collection does not open anything else (a card thread still follows its group)',()=>rdNo(RAEES,'hub_cards/c1/thread/none'));

  await env.cleanup();
  console.log('\n'+(fail?fail+' FAILED, ':'')+pass+' passed'+(fail?'':', 0 failed'));
  process.exit(fail?1:0);
})().catch(e=>{console.error('ERROR',e);process.exit(1);});

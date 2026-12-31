/* Mustafa's bills and payments of outside work vendors, in the real Firestore emulator (setup: tests/rules-emulator.js).
   RULES_FILE = the text WITH the patch, BASE_RULES = the live text without it. The writes are the app's own (js/store.js and
   js/store-accounts.js). Everyone else must get the same answer from both texts.
     FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 EMU_DEPS=/tmp/emu/node_modules RULES_FILE=... BASE_RULES=... node tests/rules-emulator-acct-outside.js */
'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),harness=require('./harness.js');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),{doc,setDoc,updateDoc,deleteDoc,getDoc,getDocs,collection}=dep('firebase/firestore');
const EMU=process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080',J=JSON.stringify,P2=n=>String(n).padStart(2,'0'),D=new Date();
const MO=D.getFullYear()+'-'+P2(D.getMonth()+1),DAY=MO+'-'+P2(D.getDate()),PM=(()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return d.getFullYear()+'-'+P2(d.getMonth()+1);})();
let pass=0,fail=0;const t=(name,ok,info)=>{if(ok)pass++;else fail++;console.log((ok?'  ok   ':'  FAIL ')+name+(ok?'':'  '+(info||'')));};
const ROLE={mustafa:'manager',raees:'store',arfat:'manager',afnan:'owner',ammar:'owner'};
const W=u=>({uid:'u-'+u,u,name:u,email:u+'@groovy.op',role:ROLE[u]||'other'});
const VEN=[{_id:'asg',name:'Asghar Printing',active:true,outside:true,terms:{mode:'credit'}},{_id:'nisa',name:'Al-Nisa Embroidery',active:true,outside:true,terms:{mode:'credit'}},{_id:'aqib',name:'Aqib Sublimation',active:true,terms:{mode:'credit'}},{_id:'thread',name:'Thread House',active:true,terms:{mode:'credit'}},{_id:'no',name:'Moon',active:true,outside:false,terms:{mode:'credit'}}];
const ENT=(u,o)=>Object.assign({type:'payment',date:DAY,month:MO,ts:1790000000000,by:u,byName:u,vendorId:'asg',vendorName:'Asghar Printing',person:'',account:'cash',toAccount:null,source:null,floatId:null,amount:1200,lines:[],category:'',ref:'',note:'',photo:null,status:'posted',needsReview:false,reviewFlags:[]},o||{});
const EDIT=(u,o,h)=>Object.assign({amount:1500,edits:[Object.assign({at:1,by:u,byName:u,reason:'typo',fields:['amount'],before:{amount:1200},after:{amount:1500}},h||{})],editedAt:1,editedBy:u,needsReview:true,reviewFlags:['edited']},o||{});
const VOID=u=>({status:'void',voidedAt:1,voidedBy:u,voidReason:'x'});
async function world(pid,file){
  const env=await initializeTestEnvironment({projectId:pid,firestore:{rules:fs.readFileSync(file,'utf8'),host:EMU.split(':')[0],port:Number(EMU.split(':')[1])}});
  const tmp=path.join(os.tmpdir(),pid+'-'+process.pid+'.js');
  fs.writeFileSync(tmp,fs.readFileSync(path.join(harness.ROOT,'js/store.js'),'utf8').split('https://firestore.googleapis.com/v1/projects/groovy-gatepass/').join('http://'+EMU+'/v1/projects/'+pid+'/').replace(/const _FS_DOCS=[^\n]*/,`const _FS_DOCS='projects/${pid}/databases/(default)/documents';`));
  const b=o=>Buffer.from(J(o)).toString('base64url'),tok=w=>b({alg:'none',typ:'JWT'})+'.'+b({iss:'https://securetoken.google.com/'+pid,aud:pid,auth_time:1790000000,user_id:w.uid,sub:w.uid,iat:1790000000,exp:1826000000,email:w.email,email_verified:true,firebase:{identities:{email:[w.email]},sign_in_provider:'password'}})+'.';
  const w={env,as:u=>env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore(),
    seed:async(c,i,d)=>env.withSecurityRulesDisabled(async x=>{await setDoc(doc(x.firestore(),c,i),d);}),
    read:async(c,i)=>{let v=null;await env.withSecurityRulesDisabled(async x=>{const s=await getDoc(doc(x.firestore(),c,i));v=s.exists()?s.data():null;});return v;},
    all:async c=>{let v;await env.withSecurityRulesDisabled(async x=>{v=(await getDocs(collection(x.firestore(),c))).docs.map(d=>Object.assign({_id:d.id},d.data()));});return v;},
    reset:async()=>{await env.clearFirestore();for(const v of VEN){const d=Object.assign({},v);delete d._id;await w.seed('acct_vendors',v._id,d);}await w.seed('acct_closes',PM,{month:PM});},
    app:(u,entries)=>{const s=W(u),a=harness.loadApp({files:['js/store-stock-core.js',path.relative(harness.ROOT,tmp),'js/store-accounts.js'],session:s,currentPage:'acct-ledger',globals:{fetch:globalThis.fetch,auth:{currentUser:{getIdToken:async()=>tok(s)}},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},allItems:[],allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],allStoreCategories:[],allPoIssueRequests:[],allPoEditRequests:[],allPoShortfalls:[],prompt:()=>'entered twice',confirm:()=>true}});
      a.run(`acctEntries=${J(entries||[])};acctVendors=${J(VEN)};acctCloses=[];acctSettings=null;_acctLoaded=true;_storeLoadAttempted=true;allItems=[{code:'TH1',name:'Thread',unit:'cone',balance:5}];1`);return a;}};
  return w;
}
const can=async f=>{try{await f();return true;}catch(e){if(!/permission|denied/i.test(String(e.code)+e.message))throw e;return false;}};
(async()=>{
  const N=await world('demo-acct-new',process.env.RULES_FILE),O=await world('demo-acct-old',process.env.BASE_RULES);
  const last=a=>J(a.state.toasts.slice(-1));
  const rec=(a,type,o)=>a.run(`_acctWrite(Object.assign(_acctBase('${type}'),${J(o)})).then(r=>r&&r._id)`);
  const BILL={vendorId:'asg',vendorName:'Asghar Printing',source:'credit',amount:900,expense:true,lines:[{itemCode:'',desc:'Print',qty:1,unit:'',rate:900,total:900}]},PAY={vendorId:'asg',vendorName:'Asghar Printing',account:'cash',amount:400};
  console.log('the live text today');
  await O.reset();let a=O.app('mustafa');
  t('refuses his bill',!await rec(a,'purchase',BILL)&&/^Save failed|^Not saved/.test(JSON.parse(last(a))[0].msg||JSON.parse(last(a))[0]),last(a));
  t('refuses his payment',!await rec(a,'payment',PAY)&&!(await O.all('acct_entries')).length);
  console.log('with the patch: the app\'s own writes');
  await N.reset();a=N.app('mustafa');
  const b=await rec(a,'purchase',BILL),p=await rec(a,'payment',PAY);t('records a bill and a payment',b&&p&&(await N.all('acct_entries')).length===2,last(a));
  const st=await rec(a,'purchase',{vendorId:'nisa',vendorName:'Al-Nisa',source:'cash',account:'cash',amount:60,lines:[{itemCode:'TH1',desc:'Thread',qty:2,unit:'cone',rate:30,total:60}]});
  await N.seed('store_items','TH1',{code:'TH1',name:'Thread',unit:'cone',balance:5});await a.run(`_acctStockSync(_acctById('${st}'),{fresh:true})`);
  t('a store item on his bill goes into inventory',(await N.read('acct_entries',st)).stockPosted===true&&(await N.read('store_items','TH1')).balance===7,last(a));
  a.el('f-edit-reason').value='typo';t('changes his own, also to the other marked vendor',await a.run(`_acctSaveEdit(_acctById('${p}'),Object.assign({},_acctById('${p}'),{amount:450,vendorId:'nisa'})).then(r=>!!r)`)&&(await N.read('acct_entries',p)).vendorName==='Al-Nisa Embroidery',last(a));
  a.el('f-edit-reason').value='again';t('a second change, of nearly every field',await a.run(`_acctSaveEdit(_acctById('${b}'),Object.assign({},_acctById('${b}'),{date:'${MO}-01',amount:950,vendorId:'nisa',source:'cash',account:'cash',category:'Other',ref:'7',note:'n',photo:'https://x/y',lines:[{itemCode:'',desc:'Print 2',qty:1,unit:'',rate:950,total:950}]})).then(async r=>r&&!!await _acctSaveEdit(_acctById('${b}'),Object.assign({},_acctById('${b}'),{amount:975,vendorId:'asg',ref:'8',note:'m'})))`)&&(await N.read('acct_entries',b)).edits.length===2,last(a));
  await a.run(`window.acctVoid('${b}')`);t('voids his own',(await N.read('acct_entries',b)).status==='void',last(a));
  console.log('with the patch: what stays refused, the app bypassed');
  const put=async(n,o,id)=>{await N.reset();t(n,!await can(()=>setDoc(doc(N.as('mustafa'),'acct_entries',id||'x'),ENT('mustafa',o))),'allowed');};
  await N.reset();t('control: the same raw write passes',await can(()=>setDoc(doc(N.as('mustafa'),'acct_entries','x'),ENT('mustafa'))));
  await put('a shop vendor',{vendorId:'thread'});await put('a vendor with no mark, though its name is one of the four',{vendorId:'aqib'});await put('a vendor marked No',{vendorId:'no'});await put('no vendor',{vendorId:null,payee:'Asghar'});await put('a vendor that does not exist',{vendorId:'zzz'});
  for(const x of ['cash_in','transfer','float_out','float_in','runner_pay','adjust','opening'])await put('type '+x,{type:x});
  await put('in Raees\'s name',{by:'raees'});await put('a minus amount',{amount:-5});await put('a closed month',{date:PM+'-10',month:PM});await put('a month that is not the date\'s',{date:PM+'-10'});await put('already void',{status:'void'});await put('already reviewed',{reviewedAt:1});await put('as a warehouse sale',{src:'wh'},'whs_SO1_0');
  const upd=async(n,e,d,ok)=>{await N.reset();await N.seed('acct_entries','x',e);const r=await can(()=>updateDoc(doc(N.as('mustafa'),'acct_entries','x'),d));t(n,r===!!ok,r?'allowed':'refused');};
  await upd('control: his own edit',ENT('mustafa'),EDIT('mustafa'),true);
  await upd('edit of Raees\'s payment',ENT('raees'),EDIT('mustafa'));await upd('void of Raees\'s payment',ENT('raees'),VOID('mustafa'));await upd('void of Afnan\'s payment to the same vendor',ENT('afnan'),VOID('mustafa'));
  await upd('void of his own after a review',ENT('mustafa',{reviewedAt:1}),VOID('mustafa'));await upd('edit after a review',ENT('mustafa',{reviewedAt:1}),EDIT('mustafa'));await upd('void in a closed month',ENT('mustafa',{date:PM+'-10',month:PM}),VOID('mustafa'));
  await upd('moving it to a shop vendor',ENT('mustafa'),EDIT('mustafa',{vendorId:'thread',vendorName:'Thread House'},{fields:['amount','vendorId']}));await upd('clearing his own review',ENT('mustafa',{needsReview:true}),{needsReview:false,reviewFlags:[],reviewedAt:1,reviewedBy:'mustafa'});await upd('making it a minus',ENT('mustafa'),EDIT('mustafa',{amount:-9}));
  await N.reset();await N.seed('acct_entries','x',ENT('mustafa'));const m=N.as('mustafa');
  t('deleting it',!await can(()=>deleteDoc(doc(m,'acct_entries','x'))));t('marking a vendor himself',!await can(()=>updateDoc(doc(m,'acct_vendors','aqib'),{outside:true})));t('a category, a meter log, a month close',!await can(()=>setDoc(doc(m,'acct_settings','main'),{categories:['x']}))&&!await can(()=>setDoc(doc(m,'acct_meter_logs','x'),{a:1}))&&!await can(()=>setDoc(doc(m,'acct_closes',MO),{month:MO})));
  console.log('everyone else: the same answer from both texts');
  const vendors=['asg','thread',null],sigs={};
  const OPS=[];
  for(const v of vendors){for(const type of ['purchase','payment','cash_in','transfer','adjust'])OPS.push(['create '+type+' '+v,null,(d,u)=>setDoc(d,ENT(u,{type,vendorId:v}))]);
    for(const by of ['self','raees','mustafa'])OPS.push([`edit ${v} by ${by}`,u=>ENT(by==='self'?u:by,{vendorId:v}),(d,u)=>updateDoc(d,EDIT(u))],[`void ${v} by ${by}`,u=>ENT(by==='self'?u:by,{vendorId:v}),(d,u)=>updateDoc(d,VOID(u))]);}
  OPS.push(['reviewed edit',u=>ENT(u,{reviewedAt:1}),(d,u)=>updateDoc(d,EDIT(u))],['reviewed void',u=>ENT(u,{reviewedAt:1}),(d,u)=>updateDoc(d,VOID(u))],['closed void',u=>ENT(u,{date:PM+'-10',month:PM}),(d,u)=>updateDoc(d,VOID(u))],['stock stamp',u=>ENT('raees'),d=>updateDoc(d,{stockPosted:true})],['confirm',u=>ENT('afnan',{type:'cash_in',status:'pending'}),(d,u)=>updateDoc(d,{status:'posted',confirmedAt:1,confirmedBy:u})],['review',u=>ENT('raees',{needsReview:true}),(d,u)=>updateDoc(d,{needsReview:false,reviewedAt:1,reviewedBy:u})],['delete',u=>ENT('raees'),d=>deleteDoc(d)],['raw change',u=>ENT('raees'),d=>updateDoc(d,{type:'adjust'})]);
  for(const [k,w] of [['O',O],['N',N]])for(const u of ['raees','afnan','ammar','arfat','umair','uzaib','daniyal','claude']){let s='';await w.reset();const db=w.as(u);
    for(const [i,[,seed,go]] of OPS.entries()){if(seed)await w.seed('acct_entries','o'+i,seed(u));s+=await can(()=>go(doc(db,'acct_entries','o'+i),u))?'1':'0';}sigs[k+u]=s;}
  for(const u of ['raees','afnan','ammar','arfat','umair','uzaib','daniyal','claude'])t(`${u}: ${OPS.length} writes, ${sigs['O'+u].replace(/0/g,'').length} allowed`,sigs['O'+u]===sigs['N'+u],sigs['O'+u]+' / '+sigs['N'+u]);
  t('Raees records, and Arfat nothing',/1/.test(sigs.Nraees)&&!/1/.test(sigs.Narfat));
  console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2);});

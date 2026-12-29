/* ─────────────────────────────────────────────────────────────────
   tests/rules-emulator-store-stock.js — Store stock S1 (js/store-stock-core.js, store-accounts.js) against the Firestore rules.
   Asks: are these writes ACCEPTED by the rules, sent the way the app sends them (REST, not the SDK)?
     1. a purchase entry created in acct_entries with stockPosted:false + stockV:2          (store-accounts.js _acctWrite -> fsAdd -> fsSet, PATCH)
     2. stockPosted/stockError/stockTx updated afterwards, masked                          (_acctPatch -> _acctFsMask, PATCH + updateMask + exists=true)
     3. the log row + item balance in ONE :commit, row with currentDocument.exists=false   (_acctStockCommit)
     4. the same row id sent again is REFUSED (the retry-safety of ids acct-<entry>-<item>-<n>) and nothing else in the commit lands
   Not a *.test.js (needs firebase-tools, the emulator and Java). Run by hand:
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-storestock "node tests/rules-emulator-store-stock.js"
   RULES_FILE=<path> tests another ruleset (default: this repo's firestore.rules, which can differ from LIVE: pass the live text
   kept by the test copy, tools/testcopy/rules-live/default.rules, to judge what is published). Requests carry an unsigned
   emulator token (what @firebase/rules-unit-testing sends); the emulator is offline (demo- project id). Names invented.
   ─────────────────────────────────────────────────────────────────*/
const fs=require('fs');
const path=require('path');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing');
const {doc,setDoc}=dep('firebase/firestore');

const PROJECT=process.env.EMU_PROJECT||'demo-storestock';
const HP=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':');
const BASE=`http://${HP[0]}:${HP[1]}/v1/projects/${PROJECT}/databases/(default)/documents`;
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const token=u=>[b64({alg:'none',typ:'JWT'}),b64({iss:'https://securetoken.google.com/'+PROJECT,aud:PROJECT,sub:'u-'+u,user_id:'u-'+u,email:u+'@groovy.op',email_verified:true,auth_time:1,iat:1,exp:99999999999,firebase:{identities:{},sign_in_provider:'password'}}),''].join('.');
// the app's toFsFields, reduced to what these documents hold
const fv=v=>v===null?{nullValue:null}:typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?(Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v}):typeof v==='string'?{stringValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(fv)}}:{mapValue:{fields:ff(v)}};
const ff=o=>{const f={};for(const k of Object.keys(o))if(o[k]!==undefined)f[k]=fv(o[k]);return f;};
const H=u=>({Authorization:'Bearer '+(u==='admin'?'owner':token(u)),'Content-Type':'application/json'});
async function call(u,method,url,body){const r=await fetch(url,{method,headers:H(u),body:body?JSON.stringify(body):undefined});let j={};try{j=await r.json();}catch(_){}return {ok:r.ok,status:r.status,j};}

let pass=0,fail=0;
async function t(name,fn){try{await fn();pass++;console.log('  ok   '+name);}catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
const must=(r,why)=>{if(!r.ok)throw new Error((why||'expected accepted')+' — HTTP '+r.status+' '+((r.j.error&&r.j.error.message)||'').slice(0,160));};
const mustNot=(r,why)=>{if(r.ok)throw new Error((why||'expected refused')+' — but HTTP '+r.status+' accepted it');};

const ENTRY=over=>Object.assign({type:'purchase',date:'2026-12-28',month:'2026-12',ts:1,by:'raees',byName:'Raees',vendorId:null,vendorName:'',person:'',account:'cash',toAccount:null,source:'cash',floatId:null,amount:4000,
  lines:[{itemCode:'TH-01',qty:40,rate:100}],category:'',ref:'',note:'',photo:null,status:'posted',needsReview:false,reviewFlags:[],stockPosted:false,stockV:2},over||{});
const TX=over=>Object.assign({type:'received',itemCode:'TH-01',itemName:'Thread white',supplier:'Vendor',date:'2026-12-28',notes:'',by:'Raees',ts:1,qty:40,unit:'cone',acctEntryId:'E1'},over||{});
const ITEM=bal=>({code:'TH-01',name:'Thread white',category:'thread',unit:'cone',lowStockThreshold:50,sizeSpecific:false,balance:bal});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(__dirname,'..','firestore.rules'),'utf8');
  console.log('rules file: '+(process.env.RULES_FILE||'repo firestore.rules')+' ('+RULES.length+' chars)');
  const env=await initializeTestEnvironment({projectId:PROJECT,firestore:{rules:RULES,host:HP[0],port:Number(HP[1])}});
  const seed=(p,d)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),d);});
  const getTime=async p=>{const r=await call('admin','GET',`${BASE}/${p}`);return r.j.updateTime;};

  // who records a purchase today: aA() = owners/managers + raees. Anyone else must stay refused.
  for(const u of ['raees','afnan','ammar']){
    await t(u+': creates the purchase entry with stockPosted:false, stockV:2 (PATCH, no mask)',async()=>{await env.clearFirestore();
      must(await call(u,'PATCH',`${BASE}/acct_entries/E1`,{fields:ff(ENTRY({by:u}))}));});
    await t(u+': then sets stockPosted:true + stockError + stockTx (masked PATCH, exists=true)',async()=>{await env.clearFirestore();
      await seed('acct_entries/E1',ENTRY({by:u}));
      const mask=['stockPosted','stockError','stockTx'].map(f=>'updateMask.fieldPaths='+f).join('&');
      must(await call(u,'PATCH',`${BASE}/acct_entries/E1?${mask}&currentDocument.exists=true`,{fields:ff({stockPosted:true,stockError:'',stockTx:['acct-E1-TH-01-0']})}));});
  }
  await t('raees: setting stockV after create is NOT allowed (so S1 must not write it later) — documents the allowlist',async()=>{await env.clearFirestore();
    {const e=ENTRY();delete e.stockV;await seed('acct_entries/E1',e);}
    mustNot(await call('raees','PATCH',`${BASE}/acct_entries/E1?updateMask.fieldPaths=stockV&currentDocument.exists=true`,{fields:ff({stockV:2})}));});
  for(const u of ['zohaib','haris','faizan']){
    await t(u+' (not a store role): cannot create the entry',async()=>{await env.clearFirestore();
      mustNot(await call(u,'PATCH',`${BASE}/acct_entries/E1`,{fields:ff(ENTRY({by:u}))}));});
  }

  // the stock commit exactly as _acctStockCommit sends it
  const commit=(u,txId,tx,bal,at)=>call(u,'POST',`${BASE.replace(/\/documents$/,'')}/documents:commit`,{writes:[
    {update:{name:`projects/${PROJECT}/databases/(default)/documents/store_transactions/${txId}`,fields:ff(tx)},currentDocument:{exists:false}},
    {update:{name:`projects/${PROJECT}/databases/(default)/documents/store_items/TH-01`,fields:ff(ITEM(bal))},...(at?{currentDocument:{updateTime:at}}:{})}]});
  for(const u of ['raees','afnan']){
    await t(u+': one :commit = new log row acct-E1-TH-01-0 (exists:false) + item balance (updateTime check) lands',async()=>{await env.clearFirestore();
      await seed('store_items/TH-01',ITEM(100));
      const at=await getTime('store_items/TH-01');
      must(await commit(u,'acct-E1-TH-01-0',TX({by:u}),140,at));
      const r=await call('admin','GET',`${BASE}/store_items/TH-01`);
      if(!r.j.fields||r.j.fields.balance.integerValue!=='140')throw new Error('item balance not 140');});
    await t(u+': the SAME row id sent again (a retry) is refused, and the item balance is NOT written a second time',async()=>{await env.clearFirestore();
      await seed('store_items/TH-01',ITEM(100));
      let at=await getTime('store_items/TH-01');
      must(await commit(u,'acct-E1-TH-01-0',TX({by:u}),140,at));
      at=await getTime('store_items/TH-01');
      const r=await commit(u,'acct-E1-TH-01-0',TX({by:u}),180,at);
      mustNot(r,'a second create of an existing log row id');
      const b=await call('admin','GET',`${BASE}/store_items/TH-01`);
      if(b.j.fields.balance.integerValue!=='140')throw new Error('balance changed to '+b.j.fields.balance.integerValue+' after the refused retry');
      console.log('         refusal: HTTP '+r.status+' '+(r.j.error&&r.j.error.status));});
  }
  await t('raees: a stale item (updateTime moved) is refused, row not created',async()=>{await env.clearFirestore();
    await seed('store_items/TH-01',ITEM(100));
    const at=await getTime('store_items/TH-01');
    await seed('store_items/TH-01',ITEM(90));
    mustNot(await commit('raees','acct-E1-TH-01-0',TX(),140,at));
    const r=await call('admin','GET',`${BASE}/store_transactions/acct-E1-TH-01-0`);
    if(r.ok)throw new Error('row was created although the item write was refused');});

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

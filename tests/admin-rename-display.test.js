/* admin-rename-display (Dec 2026): netlify/functions/admin-rename-display.js against an
   in-memory Firestore + Auth behind a stubbed firebase-admin. NOT run against live Firebase. */
'use strict';
const path=require('path');
const {suite}=require('./harness');

const J=JSON.stringify;
function getPath(o,p){return p.split('.').reduce((a,k)=>a==null?undefined:a[k],o);}
function setPath(o,p,v){const ks=p.split('.');let c=o;ks.slice(0,-1).forEach(k=>{c=c[k]=c[k]||{};});c[ks[ks.length-1]]=v;}

function makeEnv(){
  const cols={},writes=[];
  const mkDoc=(col,id)=>({ref:{col,id},id,get exists(){return !!(cols[col]&&cols[col][id]);},data:()=>cols[col]&&cols[col][id]});
  const db={
    collection:(col)=>({
      where:(f,op,v)=>({get:async()=>{const ids=Object.keys(cols[col]||{}).filter(id=>getPath(cols[col][id],f)===v);return{docs:ids.map(id=>mkDoc(col,id)),size:ids.length};}}),
      doc:(id)=>({get:async()=>mkDoc(col,id),update:async(u)=>{writes.push([col,id,u]);Object.keys(u).forEach(k=>setPath(cols[col][id],k,u[k]));}}),
      add:async(d)=>{const id='a'+Math.random();(cols[col]=cols[col]||{})[id]=d;writes.push([col,id,d]);}
    }),
    batch:()=>{const ops=[];return{update:(ref,u)=>ops.push([ref,u]),commit:async()=>ops.forEach(([r,u])=>{writes.push([r.col,r.id,u]);Object.keys(u).forEach(k=>setPath(cols[r.col][r.id],k,u[k]));})};}
  };
  const tokens={afnan:{email:'afnan@groovy.op'},ammar:{email:'Ammar@groovy.op'},mustafa:{email:'mustafa@groovy.op'},uzaib:{email:'uzaib@groovy.op'}};
  const auth={verifyIdToken:async(t)=>{if(!tokens[t])throw new Error('bad');return tokens[t];},getUserByEmail:async(e)=>{if(e==='uzaib@groovy.op')return{uid:'UID-K'};const x=new Error('nf');x.code='auth/user-not-found';throw x;}};
  return{cols,writes,db,auth};
}
function seed(env){
  env.cols.activity={a1:{user:'Uzaib',u:'uzaib'},a2:{user:'Uzaib'},a3:{user:'Afnan',u:'afnan'},a4:{user:'Uzaib Khan'}};
  env.cols.pos={p1:{cutBy:'Uzaib',stages:{cutting:{doneBy:'Uzaib'}},owner:'uzaib'},p2:{cutBy:'Haris',stages:{cutting:{doneBy:'Haris'}}},p3:{cutBy:'uzaib'}};
  env.cols.po_qc_recon={r1:{cutLock:{cutBy:'Uzaib',lockedBy:'faizan'}}};
  env.cols.gatepasses={g1:{name:'Uzaib',issuer:'Uzaib',createdBy:'uzaib'},g2:{name:'Umair',issuer:'Umair'}};
  env.cols.po_drafts={d1:{createdBy:'uzaib',createdByName:'Uzaib',updatedBy:'uzaib'}};
  env.cols.user_profiles={'UID-K':{uid:'UID-K',username:'uzaib',displayName:'Uzaib'}};
}

module.exports=async function(){
  const s=suite('admin-rename-display');
  const env=makeEnv();
  const Module=require('module'),orig=Module._load;
  const fake={apps:[{}],initializeApp(){},credential:{cert:()=>({})},auth:()=>env.auth,firestore:()=>env.db};
  Module._load=function(req){return req==='firebase-admin'?fake:orig.apply(this,arguments);};
  let h;
  try{h=require('../netlify/functions/admin-rename-display.js').handler;}finally{Module._load=orig;}
  const call=async(tok,extra)=>{const r=await h({httpMethod:'POST',body:JSON.stringify(Object.assign({idToken:tok},extra||{}))});return{code:r.statusCode,body:JSON.parse(r.body)};};

  seed(env);
  s.section('who may run it');
  let r=await call('mustafa');
  s.eq('a manager (mustafa) is refused',r.code,403);
  r=await call('uzaib');s.eq('Kashif himself is refused',r.code,403);
  r=await call('nobody');s.eq('an unverifiable token is 401',r.code,401);
  r=await call('');s.eq('no token is 400',r.code,400);
  r=await h({httpMethod:'GET',body:''});s.eq('GET is 405',r.statusCode,405);
  s.eq('refusals wrote nothing',env.writes.length,0);

  s.section('dry run');
  r=await call('afnan');
  s.eq('owner dry run is 200',r.code,200);
  s.ok('reports dryRun',r.body.dryRun===true);
  s.eq('activity count',r.body.counts['activity.user'],2);
  s.eq('pos cutBy count',r.body.counts['pos.cutBy'],1);
  s.eq('pos stage doneBy count',r.body.counts['pos.stages.cutting.doneBy'],1);
  s.eq('qc lock count',r.body.counts['po_qc_recon.cutLock.cutBy'],1);
  s.eq('gatepass name and issuer',r.body.counts['gatepasses.name']+r.body.counts['gatepasses.issuer'],2);
  s.eq('draft createdByName',r.body.counts['po_drafts.createdByName'],1);
  s.eq('profile is counted',r.body.counts['user_profiles.displayName'],1);
  s.eq('dry run wrote nothing',env.writes.length,0);
  s.eq('data untouched',env.cols.activity.a1.user,'Uzaib');

  s.section('apply');
  r=await call('ammar',{apply:true});
  s.eq('owner apply is 200 and not a dry run',J([r.code,r.body.dryRun,r.body.success]),J([200,false,true]));
  s.eq('activity rewritten',J([env.cols.activity.a1.user,env.cols.activity.a2.user]),J(['Kashif','Kashif']));
  s.eq('pos rewritten (flat and nested)',J([env.cols.pos.p1.cutBy,env.cols.pos.p1.stages.cutting.doneBy]),J(['Kashif','Kashif']));
  s.eq('qc lock rewritten, lockedBy untouched',J([env.cols.po_qc_recon.r1.cutLock.cutBy,env.cols.po_qc_recon.r1.cutLock.lockedBy]),J(['Kashif','faizan']));
  s.eq('gate pass name and issuer',J([env.cols.gatepasses.g1.name,env.cols.gatepasses.g1.issuer]),J(['Kashif','Kashif']));
  s.eq('profile displayName',env.cols.user_profiles['UID-K'].displayName,'Kashif');
  s.eq('profile username and uid untouched',J([env.cols.user_profiles['UID-K'].username,env.cols.user_profiles['UID-K'].uid]),J(['uzaib','UID-K']));
  s.eq('other people untouched',J([env.cols.activity.a3.user,env.cols.pos.p2.cutBy,env.cols.gatepasses.g2.name]),J(['Afnan','Haris','Umair']));
  s.eq('near-matches untouched (Uzaib Khan, lowercase uzaib)',J([env.cols.activity.a4.user,env.cols.pos.p3.cutBy]),J(['Uzaib Khan','uzaib']));
  s.eq('username-like fields untouched',J([env.cols.pos.p1.owner,env.cols.gatepasses.g1.createdBy,env.cols.po_drafts.d1.createdBy,env.cols.po_drafts.d1.updatedBy,env.cols.activity.a1.u]),J(['uzaib','uzaib','uzaib','uzaib','uzaib']));
  const keys=env.writes.filter(w=>w[0]!=='activity'||w[2].action===undefined).map(w=>Object.keys(w[2]).join());
  s.ok('every rewrite sets only a display-name field',keys.every(k=>/^(user|cutBy|stages\.cutting\.doneBy|cutLock\.cutBy|name|issuer|createdByName|displayName,updatedAt)$/.test(k)),keys.join('|'));
  const logs=Object.values(env.cols.activity).filter(a=>a.action==='Display name migration');
  s.eq('one activity entry logged',logs.length,1);

  s.section('rerun');
  const before=env.writes.length;
  r=await call('afnan',{apply:true});
  s.eq('rerun total is 0',r.body.total,0);
  s.eq('rerun writes nothing (no second log entry either)',env.writes.length,before);
  s.eq('profile reported already ok',r.body.profile,'already-ok');
  return s;
};

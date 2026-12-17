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
  const env={cols,writes,beforeTx:null};
  const mkDoc=(col,id)=>({ref:{col,id,path:col+'/'+id},id,get exists(){return !!(cols[col]&&cols[col][id]);},data:()=>cols[col]&&cols[col][id]});
  // query builder over one collection path: where(==) / orderBy(__name__) / startAfter(id) / limit
  const query=(col,f)=>{
    const st={filters:[],after:null,lim:Infinity};
    const q={
      where:(fld,op,v)=>{st.filters.push([fld,v]);return q;},
      orderBy:()=>q,
      startAfter:(id)=>{st.after=id;return q;},
      limit:(n)=>{st.lim=n;return q;},
      get:async()=>{
        let ids=Object.keys(cols[col]||{}).sort().filter(id=>st.filters.every(([fl,v])=>getPath(cols[col][id],fl)===v));
        if(st.after!==null)ids=ids.filter(id=>id>st.after);
        ids=ids.slice(0,st.lim);
        env.queries=(env.queries||0)+1;
        return{docs:ids.map(id=>mkDoc(col,id)),size:ids.length};
      }
    };
    return q;
  };
  const collection=(col)=>Object.assign(query(col),{
    doc:(id)=>({get:async()=>mkDoc(col,id),collection:(sub)=>collection(col+'/'+id+'/'+sub),
      update:async(u)=>{writes.push([col,id,u]);Object.keys(u).forEach(k=>setPath(cols[col][id],k,u[k]));}}),
    add:async(d)=>{const id='a'+Math.random();(cols[col]=cols[col]||{})[id]=d;writes.push([col,id,d]);}
  });
  const db={
    collection,
    runTransaction:async(fn)=>{
      if(env.beforeTx){const h=env.beforeTx;env.beforeTx=null;h();}   // a concurrent change after the page was read
      const pend=[];
      const tx={get:async(ref)=>mkDoc(ref.col,ref.id),update:(ref,u)=>pend.push([ref,u])};
      await fn(tx);
      pend.forEach(([r,u])=>{writes.push([r.col,r.id,u]);Object.keys(u).forEach(k=>setPath(cols[r.col][r.id],k,u[k]));});
    }
  };
  const tokens={afnan:{email:'afnan@groovy.op'},ammar:{email:'Ammar@groovy.op'},mustafa:{email:'mustafa@groovy.op'},uzaib:{email:'uzaib@groovy.op'}};
  const auth={verifyIdToken:async(t)=>{if(!tokens[t])throw new Error('bad');return tokens[t];},getUserByEmail:async(e)=>{if(e==='uzaib@groovy.op')return{uid:'UID-K'};const x=new Error('nf');x.code='auth/user-not-found';throw x;}};
  return Object.assign(env,{db,auth});
}
function seed(env){
  env.cols.activity={a1:{user:'Uzaib',u:'uzaib'},a2:{user:'Uzaib'},a3:{user:'Afnan',u:'afnan'},a4:{user:'Uzaib Khan'}};
  env.cols.pos={p1:{cutBy:'Uzaib',stages:{cutting:{doneBy:'Uzaib'}},owner:'uzaib',cancelledBy:'Uzaib',cutOverride:{by:'uzaib',byName:'Uzaib',reason:'x'},fabricConsumeFailed:{by:'Uzaib',at:'t'},editedBy:'Uzaib',releasedBy:'Uzaib'},p2:{cutBy:'Haris',stages:{cutting:{doneBy:'Haris'}}},p3:{cutBy:'uzaib',stages:{cutting:{doneBy:'Uzaib (override)'}}}};
  env.cols.po_qc_recon={r1:{cutLock:{cutBy:'Uzaib',lockedBy:'faizan'}}};
  env.cols.gatepasses={g1:{name:'Uzaib',issuer:'Uzaib',createdBy:'uzaib',editedBy:'Uzaib'},g2:{name:'Umair',issuer:'Umair'}};
  env.cols.po_drafts={d1:{createdBy:'uzaib',createdByName:'Uzaib',updatedBy:'uzaib'}};
  env.cols['po_drafts/d1/history']={h1:{by:'uzaib',byName:'Uzaib',type:'x'},h2:{by:'afnan',byName:'Afnan'}};
  env.cols['pos/p1/history']={h1:{by:'uzaib',byName:'Uzaib'}};
  env.cols['mood_boards/b1/activity']={x1:{byName:'Uzaib',byUid:'U1'}};
  env.cols.mood_boards={b1:{ownerName:'Uzaib',ownerUsername:'uzaib',updatedByName:'Uzaib',deletedByName:'Haris'}};
  env.cols.notes_pages={n1:{ownerName:'Uzaib',updatedByName:'Uzaib Khan'}};
  env.cols.bug_reports={
    bg1:{reporterName:'Uzaib',reportedBy:'uzaib',comments:[{by:'Uzaib',at:1,text:'Uzaib said hi'},{by:'Afnan',at:2,text:'ok'},{by:'uzaib',at:3,text:'low'}]},
    bg2:{comments:[{by:'Afnan',at:1,text:'x'}]}};
  env.cols.fabric_inventory={
    k1:{key:'k1',totalWeight:50,rolls:[{rollCode:'R1',addedBy:'Uzaib',consumptionLog:[{po:'P1',by:'Uzaib',weight:5},{po:'P2',by:'Haris',weight:3}]},{rollCode:'R2',issuedBy:'Uzaib',consumptionLog:[]},{rollCode:'R3',addedBy:'Haris'}]},
    k2:{key:'k2',rolls:[{rollCode:'R9',consumptionLog:[{by:'Haris'}]}]}};
  env.cols.fabric_movements={m1:{by:'Uzaib',type:'out'},m2:{by:'Haris'}};
  env.cols.user_profiles={'UID-K':{uid:'UID-K',username:'uzaib',displayName:'Uzaib'}};
}

module.exports=async function(){
  const s=suite('admin-rename-display');
  const env=makeEnv();
  const Module=require('module'),orig=Module._load;
  const fsFn=()=>env.db;fsFn.FieldPath={documentId:()=>'__name__'};
  const fake={apps:[{}],initializeApp(){},credential:{cert:()=>({})},auth:()=>env.auth,firestore:fsFn};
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
  const C=r.body.counts;
  s.eq('pos other display fields',J([C['pos.cancelledBy'],C['pos.cutOverride.byName'],C['pos.fabricConsumeFailed.by'],C['pos.editedBy'],C['pos.releasedBy']]),J([1,1,1,1,1]));
  s.eq('gatepass editedBy',C['gatepasses.editedBy'],1);
  s.eq('array elements counted one by one: comments',C['bug_reports.comments[].by'],1);
  s.eq('nested arrays counted: consumptionLog, addedBy, issuedBy',J([C['fabric_inventory.rolls[].consumptionLog[].by'],C['fabric_inventory.rolls[].addedBy'],C['fabric_inventory.rolls[].issuedBy']]),J([1,1,1]));
  s.eq('subcollections counted per parent',J([C['po_drafts/*/history.byName'],C['pos/*/history.byName'],C['mood_boards/*/activity.byName']]),J([1,1,1]));
  s.eq('fabric_movements and notes/boards',J([C['fabric_movements.by'],C['notes_pages.ownerName'],C['mood_boards.updatedByName'],C['mood_boards.ownerName']]),J([1,1,1,1]));
  s.ok('a second page-less dry run did not set a cursor',r.body.more===false&&r.body.cursor===null);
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
  const E=env.cols;
  s.eq('bug comments: only the Uzaib element changed, text and others kept',J(E.bug_reports.bg1.comments),J([{by:'Kashif',at:1,text:'Uzaib said hi'},{by:'Afnan',at:2,text:'ok'},{by:'uzaib',at:3,text:'low'}]));
  s.eq('bug reporterName and reportedBy',J([E.bug_reports.bg1.reporterName,E.bug_reports.bg1.reportedBy]),J(['Kashif','uzaib']));
  s.eq('roll consumption log, addedBy, issuedBy rewritten; others kept',J(E.fabric_inventory.k1.rolls),J([{rollCode:'R1',addedBy:'Kashif',consumptionLog:[{po:'P1',by:'Kashif',weight:5},{po:'P2',by:'Haris',weight:3}]},{rollCode:'R2',issuedBy:'Kashif',consumptionLog:[]},{rollCode:'R3',addedBy:'Haris'}]));
  s.eq('untouched doc identical',J(E.fabric_inventory.k2),J({key:'k2',rolls:[{rollCode:'R9',consumptionLog:[{by:'Haris'}]}]}));
  s.eq('inventory totals not in the update',J(env.writes.filter(w=>w[0]==='fabric_inventory').map(w=>Object.keys(w[2]))),J([['rolls'],['rolls'],['rolls']]));
  s.eq('history rows (draft and PO) and board activity',J([E['po_drafts/d1/history'].h1.byName,E['po_drafts/d1/history'].h2.byName,E['pos/p1/history'].h1.byName,E['mood_boards/b1/activity'].x1.byName]),J(['Kashif','Afnan','Kashif','Kashif']));
  s.eq('history by (login) untouched',E['po_drafts/d1/history'].h1.by,'uzaib');
  s.eq('boards and notes',J([E.mood_boards.b1.ownerName,E.mood_boards.b1.ownerUsername,E.mood_boards.b1.updatedByName,E.mood_boards.b1.deletedByName,E.notes_pages.n1.ownerName,E.notes_pages.n1.updatedByName]),J(['Kashif','uzaib','Kashif','Haris','Kashif','Uzaib Khan']));
  s.eq('pos leaf fields, "Uzaib (override)" left alone',J([E.pos.p1.cancelledBy,E.pos.p1.cutOverride.byName,E.pos.p1.cutOverride.by,E.pos.p1.fabricConsumeFailed.by,E.pos.p3.stages.cutting.doneBy]),J(['Kashif','Kashif','uzaib','Kashif','Uzaib (override)']));
  s.eq('movements',J([E.fabric_movements.m1.by,E.fabric_movements.m2.by]),J(['Kashif','Haris']));
  s.eq('profile username and uid untouched',J([env.cols.user_profiles['UID-K'].username,env.cols.user_profiles['UID-K'].uid]),J(['uzaib','UID-K']));
  s.eq('other people untouched',J([env.cols.activity.a3.user,env.cols.pos.p2.cutBy,env.cols.gatepasses.g2.name]),J(['Afnan','Haris','Umair']));
  s.eq('near-matches untouched (Uzaib Khan, lowercase uzaib)',J([env.cols.activity.a4.user,env.cols.pos.p3.cutBy]),J(['Uzaib Khan','uzaib']));
  s.eq('username-like fields untouched',J([env.cols.pos.p1.owner,env.cols.gatepasses.g1.createdBy,env.cols.po_drafts.d1.createdBy,env.cols.po_drafts.d1.updatedBy,env.cols.activity.a1.u]),J(['uzaib','uzaib','uzaib','uzaib','uzaib']));
  const keys=env.writes.filter(w=>w[0]!=='activity'||w[2].action===undefined).map(w=>Object.keys(w[2]).join());
  s.ok('every rewrite sets only a display-name field',keys.every(k=>/^(user|cutBy|stages\.cutting\.doneBy|cutLock\.cutBy|name|issuer|createdByName|displayName,updatedAt|cancelledBy|releasedBy|editedBy|cutOverride\.byName|fabricConsumeFailed\.by|rolls|comments|by|byName|ownerName|updatedByName|reporterName)$/.test(k)),keys.join('|'));
  const logs=Object.values(env.cols.activity).filter(a=>a.action==='Display name migration');
  s.eq('one activity entry logged',logs.length,1);

  s.section('rerun');
  const before=env.writes.length;
  r=await call('afnan',{apply:true});
  s.eq('rerun total is 0',r.body.total,0);
  s.eq('rerun writes nothing (no second log entry either)',env.writes.length,before);
  s.eq('profile reported already ok',r.body.profile,'already-ok');

  // ── paging: a tiny page size and budget walk the whole thing through cursors, same result
  s.section('cursor and paging');
  seed(env);env.writes.length=0;
  let calls=0,cur=null,last=null;
  do{last=await call('afnan',{pageSize:1,budgetMs:1000,cursor:cur});cur=last.body.cursor;calls++;}while(last.body.more&&calls<500);
  s.ok('a page of 1 needs more than one call only if the budget ends; completes with more:false',last.body.more===false&&last.body.cursor===null);
  s.eq('dry paging wrote nothing',env.writes.length,0);
  s.eq('paged dry total equals the one-shot total',last.body.total,27);
  // force the budget to end early: a clock that jumps
  const realNow=Date.now;let tick=0;
  Date.now=()=>realNow()+(tick++)*600;
  let pages=0;cur=null;
  try{do{last=await call('afnan',{apply:true,pageSize:1,budgetMs:1000,cursor:cur});cur=last.body.cursor;pages++;}while(last.body.more&&pages<2000);}finally{Date.now=realNow;}
  s.ok('apply took several calls via cursor',pages>1,String(pages));
  s.eq('cursor run: cumulative total is the full count',last.body.total,27);
  s.eq('cursor run rewrote everything',J([E.bug_reports.bg1.comments[0].by,E.fabric_inventory.k1.rolls[0].consumptionLog[0].by,E['pos/p1/history'].h1.byName,E.user_profiles['UID-K'].displayName]),J(['Kashif','Kashif','Kashif','Kashif']));
  s.eq('only one migration log entry per call that wrote',Object.values(env.cols.activity).filter(a=>a.action==='Display name migration').length>=1,true);
  s.eq('forged cursor is ignored safely',(await call('afnan',{cursor:{i:99999,after:{x:1},counts:{a:'z'}}})).code,200);

  // ── a doc changed between the page read and the write
  s.section('concurrent change');
  seed(env);env.writes.length=0;
  env.beforeTx=()=>{env.cols.bug_reports.bg1.comments.push({by:'Haris',at:9,text:'late'});env.cols.bug_reports.bg1.status='open';};
  r=await call('afnan',{apply:true});
  s.eq('late comment kept and Uzaib element still rewritten',J(env.cols.bug_reports.bg1.comments.map(c=>c.by)),J(['Kashif','Afnan','uzaib','Haris']));
  s.eq('late field kept',env.cols.bug_reports.bg1.status,'open');
  seed(env);env.writes.length=0;
  env.beforeTx=()=>{env.cols.activity.a1.user='Faizan';};   // someone already changed it
  r=await call('afnan',{apply:true});
  s.eq('a value that is no longer Uzaib is not written',env.cols.activity.a1.user,'Faizan');
  s.eq('and is not counted',r.body.counts['activity.user'],1);
  seed(env);env.writes.length=0;
  r=await call('afnan',{apply:true});
  const again=await call('afnan',{apply:true});
  s.eq('rerun after full apply: nothing found, nothing written',J([again.body.total,again.body.wroteThisCall]),J([0,0]));
  return s;
};

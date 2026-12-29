/* tests/rules-emulator-qc.js — QC Department phase 3 (16 Dec 2026): the receiving / close / void / reopen commits of the REAL writers
   (js/ph-qc-write.js: phQcStartReceiving, phQcAddLot with bundles, phQcVoidLot, phQcClose, phQcReopen), replayed as ONE BATCH each
   through the REAL Firestore emulator and the repo's firestore.rules.

   Not a *.test.js (needs firebase-tools, Java and the emulator; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-qc "node tests/rules-emulator-qc.js"      (a firebase.json with {"firestore":{"rules":"firestore.rules"}} must exist)

   How: each scenario runs the real writers against an in-memory Firestore (transactions buffered, applied on commit) that records, for
   every commit, the state BEFORE it and the writes it made (dotted update keys kept). The emulator is seeded with that state and the
   same writes are sent as a batch as each person: the writer's own account must be ACCEPTED; every other account REFUSED. For a
   refusal to prove permission and not just a name mismatch, the identity strings in the commit (the generating username) are
   rewritten to the replaying person's username first.  What it does NOT prove: what the Console has published, real SDK contention. */
const fs=require('fs'),path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,writeBatch}=dep('firebase/firestore');
const harness=require('./harness.js');
const PEOPLE={
  afnan:{uid:'u-afnan',email:'afnan@groovy.op',u:'afnan',name:'Afnan'},ammar:{uid:'u-ammar',email:'ammar@groovy.op',u:'ammar',name:'Ammar'},
  mustafa:{uid:'u-mustafa',email:'mustafa@groovy.op',u:'mustafa',name:'Mustafa'},faizan:{uid:'u-faizan',email:'faizan@groovy.op',u:'faizan',name:'Faizan'},
  haris:{uid:'u-haris',email:'haris@groovy.op',u:'haris',name:'Haris'},shahmeer:{uid:'u-shahmeer',email:'shahmeer@groovy.op',u:'shahmeer',name:'Shahmeer'},arfat:{uid:'u-arfat',email:'arfat@groovy.op',u:'arfat',name:'Arfat'},
  uzaib:{uid:'u-uzaib',email:'uzaib@groovy.op',u:'uzaib',name:'Kashif'},raees:{uid:'u-raees',email:'raees@groovy.op',u:'raees',name:'Raees'},
  umair:{uid:'u-umair',email:'umair@groovy.op',u:'umair',name:'Umair'},qa:{uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude',name:'Claude QA'}
};
const QC5=['faizan','haris','afnan','ammar','mustafa'];
let pass=0,fail=0;
async function t(name,fn){try{await fn();pass++;console.log('  ok   '+name);}catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
const clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));

/* an in-memory Firestore that records commits: {pre (store before), writes [{op,path,data}]} */
function mkFake(){
  const store={},commits=[];
  const has=p=>Object.prototype.hasOwnProperty.call(store,p);
  const upd=(p,d)=>{const cur=clone(store[p])||{};Object.keys(d).forEach(k=>{const parts=k.split('.');let x=cur;for(let i=0;i<parts.length-1;i++){if(!x[parts[i]]||typeof x[parts[i]]!=='object')x[parts[i]]={};x=x[parts[i]];}x[parts[parts.length-1]]=clone(d[k]);});store[p]=cur;};
  const snap=p=>({id:p.split('/').pop(),exists:()=>has(p),data:()=>clone(store[p]),metadata:{fromCache:false}});
  const api={db:{},doc:(db,...s)=>({path:s.join('/'),id:s[s.length-1]}),collection:(db,...s)=>({path:s.join('/')}),
    where:(f,op,v)=>({where:[f,op,v]}),limit:n=>({limit:n}),orderBy:()=>({}),
    query:(c,...cons)=>({path:c.path,wheres:cons.filter(x=>x&&x.where).map(x=>x.where)}),
    getDoc:async r=>snap(r.path),
    getDocs:async q=>{let docs=Object.keys(store).filter(k=>k.indexOf(q.path+'/')===0&&k.slice(q.path.length+1).indexOf('/')===-1).sort();
      (q.wheres||[]).forEach(w=>{docs=docs.filter(k=>store[k][w[0]]===w[2]);});return{docs:docs.map(snap),metadata:{fromCache:false}};},
    setDoc:async(r,d)=>{store[r.path]=clone(d);},updateDoc:async(r,d)=>{upd(r.path,d);},
    runTransaction:async(db,fn)=>{
      const pre=clone(store),buf=[];
      const tx={get:async r=>snap(r.path),set:(r,d)=>{buf.push({op:'set',path:r.path,data:clone(d)});return tx;},
        update:(r,d)=>{if(!has(r.path)&&!buf.some(b=>b.path===r.path))throw new Error('not-found');buf.push({op:'update',path:r.path,data:clone(d)});return tx;}};
      const res=await fn(tx);
      commits.push({pre:pre,writes:buf});
      buf.forEach(b=>{if(b.op==='set')store[b.path]=b.data;else upd(b.path,b.data);});
      return res;}};
  return{store,commits,api};
}
const PO='PO-366';
function seedPo(fk,total){
  const half=Math.floor(total/2),cut={M:half,L:total-half};
  fk.store['pos/'+PO]={id:PO,fbKey:PO,flow:2,poStatus:'in_production',currentStage:'qc',name:'Black Copper Hoodie',code:'GBH366',qty:total,sizes:cut,cutQty:cut,cutBySize:cut,
    cutAt:'2026-12-14T10:00:00.000Z',cutDate:'2026-12-14',cutMaster:'Alam',stages:{cutting:{done:true,doneAt:'2026-12-14T10:00:00.000Z',doneBy:'uzaib'}},
    cutEntry:{committedAt:Date.now()-86400000,passId:'GP-412'},ts:Date.now()-9*86400000,packingReceipts:[]};
  return cut;
}
async function main(){
  const env=await initializeTestEnvironment({projectId:'demo-qc',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),
    host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080}});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seedAll=async state=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();for(const p of Object.keys(state))await setDoc(doc(d,...p.split('/')),state[p]);});};
  // rewrite the generating username (and its display name) to the replaying person's
  const retarget=(x,from,to)=>{if(Array.isArray(x))return x.map(v=>retarget(v,from,to));if(x&&typeof x==='object'){const o={};Object.keys(x).forEach(k=>{o[k]=retarget(x[k],from,to);});return o;}
    if(x===from.u)return to.u;if(x===from.name)return to.name;return x;};
  const run=async(commit,who,from)=>{
    await seedAll(commit.pre);
    const db=as(who),b=writeBatch(db);
    commit.writes.forEach(w=>{const ref=doc(db,...w.path.split('/'));const d=from&&who!=='anon'?retarget(w.data,from,who):w.data;if(w.op==='set')b.set(ref,clone(d));else b.update(ref,clone(d));});
    return b.commit();
  };
  // run the real writers as `actor` through a scenario; returns the commits
  async function scenario(actor,fn,total){
    const fk=mkFake();seedPo(fk,total||70);
    [['329','M',15],['330','M',19],['331','L',18],['332','L',18]].forEach(b=>{fk.store['bundles/B'+b[0]]={bundleId:'B'+b[0],bundleNumber:+b[0],poId:PO,size:b[1],units:b[2]};});
    const app=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js','js/vendor-pass.js'],session:{uid:actor.uid,u:actor.u,name:actor.name,email:actor.email,role:'owner'},globals:Object.assign({},fk.api,{navigator:{onLine:true},auth:{currentUser:null},console:{warn(){},log(){},error(){}}})});
    const call=async e=>{app.ctx.session={uid:actor.uid,u:actor.u,name:actor.name,email:actor.email,role:'owner'};return app.run('(async()=>{return await '+e+';})()');};
    const bad=await fn(call,fk);
    return{fk,commits:fk.commits,bad};
  }
  const lot=(call,id,b,s,n,rev)=>call('phQcAddLot("'+PO+'",{sizes:{'+s+':'+n+'},bundles:[{id:"'+b+'",size:"'+s+'",qty:'+n+'}]},{expectedRev:'+rev+'})');
  const flow=async(call,fk)=>{
    const out=[];
    out.push(await call('phQcStartReceiving("'+PO+'")'));
    out.push(await lot(call,0,'329','M',15,0));
    out.push(await lot(call,0,'330','M',19,1));
    const l19=Object.keys(fk.store).filter(k=>k.indexOf('po_qc_lots/')===0&&fk.store[k].total===19)[0];
    out.push(await call('phQcVoidLot("'+l19.split('/')[1]+'","wrong bundle",{expectedRev:2})'));
    out.push(await lot(call,0,'330','M',19,3));
    out.push(await lot(call,0,'331','L',17,4));
    out.push(await lot(call,0,'332','L',18,5));
    out.push(await call('phQcClose("'+PO+'",{expectedRev:6})'));
    return out.filter(r=>!r||r.ok!==true);
  };
  console.log('the real writers, each allowed person: every commit accepted by the rules as that person');
  const byActor={};
  for(const w of ['faizan','haris','shahmeer','afnan','ammar','mustafa']){   // haris = faizan since M2, shahmeer since 27 Dec 2026
    const sc=await scenario(PEOPLE[w],flow);byActor[w]=sc;
    await t(w+': the scenario ran clean through the writers (start, 4 receipts with bundles, a void, close ready) with '+sc.commits.length+' commits',async()=>{if(sc.bad.length)throw new Error(JSON.stringify(sc.bad.map(b=>b&&(b.error||b.code))));if(sc.commits.length<8)throw new Error('only '+sc.commits.length+' commits');});
    for(let i=0;i<sc.commits.length;i++){
      const kind=sc.commits[i].writes.map(x=>x.path.split('/')[0]).filter((v,j,a)=>a.indexOf(v)===j).join('+');
      await t(w+': commit '+(i+1)+' ('+kind+') accepted',async()=>{await assertSucceeds(run(sc.commits[i],PEOPLE[w],PEOPLE[w]));});
    }
  }
  console.log('the same commits as everyone else: refused (the identity in the commit is rewritten to the replaying person)');
  const base=byActor.faizan;
  for(const w of ['arfat','uzaib','raees','umair','qa','anon']){
    const who=w==='anon'?'anon':PEOPLE[w];
    for(let i=0;i<base.commits.length;i++)await t((who.u||'signed-out')+': commit '+(i+1)+' refused',async()=>{await assertFails(run(base.commits[i],who,PEOPLE.faizan));});
  }
  console.log('close short (a manager), reopen (an owner), and the steps the floor may not take');
  // a manager closing short: 100 pcs, 94 received
  const mkShort=async(w)=>scenario(PEOPLE[w],async(call,fk)=>{
    fk.store['pos/'+PO]=Object.assign(fk.store['pos/'+PO],{qty:100,sizes:{M:50,L:50},cutQty:{M:50,L:50},cutBySize:{M:50,L:50}});
    fk.store['bundles/B329'].units=50;fk.store['bundles/B330']={bundleId:'B330',bundleNumber:330,poId:PO,size:'L',units:50};
    const out=[];
    out.push(await lot(call,0,'329','M',50,0));out.push(await lot(call,0,'330','L',44,1));
    out.push(await call('phQcClose("'+PO+'",{expectedRev:2,reason:"the rest of the lot will never arrive",cause:"lost_in_line"})'));
    if(PEOPLE[w].u==='afnan'||PEOPLE[w].u==='ammar')out.push(await call('phQcReopen("'+PO+'",{expectedRev:3,reason:"counted wrong"})'));
    return out.filter(r=>!r||r.ok!==true);
  });
  const shorts={};
  for(const w of ['mustafa','afnan','ammar']){
    const sc=await mkShort(w);shorts[w]=sc;
    await t(w+': short-close scenario ran through the writers'+(w==='mustafa'?'':' and reopened'),async()=>{if(sc.bad.length)throw new Error(JSON.stringify(sc.bad.map(b=>b&&(b.error||b.code))));});
    const n=sc.commits.length;
    for(let i=0;i<n;i++)await t(w+': commit '+(i+1)+' accepted',async()=>{await assertSucceeds(run(sc.commits[i],PEOPLE[w],PEOPLE[w]));});
  }
  const closeIdx=2,reopenIdx=3;
  for(const w of ['faizan','haris','shahmeer','arfat','uzaib'])   // haris stays refused: close SHORT is a manager step (isProdOpsManager), and haris is floor, like faizan
    await t(w+' cannot close SHORT (the same commit, identity rewritten)',async()=>{await assertFails(run(shorts.afnan.commits[closeIdx],PEOPLE[w],PEOPLE.afnan));});
  await t('Mustafa cannot REOPEN (an owner step)',async()=>{await assertFails(run(shorts.afnan.commits[reopenIdx],PEOPLE.mustafa,PEOPLE.afnan));});
  await t('Faizan cannot REOPEN',async()=>{await assertFails(run(shorts.afnan.commits[reopenIdx],PEOPLE.faizan,PEOPLE.afnan));});
  await t('Faizan cannot void a lot Afnan received (the own-lot rule), the same commit as afnan is accepted',async()=>{
    const sc=byActor.afnan,vi=sc.commits.findIndex(c=>c.writes.some(w=>w.data&&w.data.status==='void'));
    if(vi<0)throw new Error('no void commit');
    await assertSucceeds(run(sc.commits[vi],PEOPLE.afnan,PEOPLE.afnan));
    await assertFails(run(sc.commits[vi],PEOPLE.faizan,PEOPLE.afnan));});
  console.log('OVER-receiving (16 Dec 2026): a lot above the cut is not refused by the rules; the close is judged as before');
  // 70 cut; 71 received (inside the 1 pc tolerance): a plain close; 75 received (beyond): only a manager, with a reason
  const mkOver=async(w,extra,close)=>scenario(PEOPLE[w],async(call,fk)=>{
    const out=[];
    out.push(await lot(call,0,'329','M',15,0));out.push(await lot(call,0,'330','M',19,1));out.push(await lot(call,0,'331','L',18,2));out.push(await lot(call,0,'332','L',18,3));
    out.push(await lot(call,0,'329','M',extra,4));
    out.push(await call('phQcClose("'+PO+'",{expectedRev:5'+close+'})'));
    return out.filter(r=>!r||r.ok!==true);
  });
  const ov1={};
  for(const w of ['faizan','haris','shahmeer','mustafa','afnan']){
    const sc=await mkOver(w,1,'');ov1[w]=sc;
    await t(w+': 71 of 70 ran clean through the writers',async()=>{if(sc.bad.length)throw new Error(JSON.stringify(sc.bad.map(b=>b&&(b.error||b.code))));});
    for(let i=0;i<sc.commits.length;i++)await t(w+': over-by-1 commit '+(i+1)+' accepted (the over lot is commit 5, the ready close commit 6)',async()=>{await assertSucceeds(run(sc.commits[i],PEOPLE[w],PEOPLE[w]));});
  }
  for(const w of ['arfat','uzaib','qa'])
    await t(w+': the over-lot commit refused (identity rewritten)',async()=>{await assertFails(run(ov1.faizan.commits[4],PEOPLE[w],PEOPLE.faizan));});
  const ov5={};
  for(const w of ['mustafa','afnan','ammar']){
    const sc=await mkOver(w,5,',reason:"bundle 329 counted twice by cutting",cause:"cutting_miscount"');ov5[w]=sc;
    await t(w+': 75 of 70 ran clean through the writers (a manager close with reason and cause)',async()=>{if(sc.bad.length)throw new Error(JSON.stringify(sc.bad.map(b=>b&&(b.error||b.code))));});
    for(let i=0;i<sc.commits.length;i++)await t(w+': over-by-5 commit '+(i+1)+' accepted (lot 5 is over the tolerance, commit 6 the over close)',async()=>{await assertSucceeds(run(sc.commits[i],PEOPLE[w],PEOPLE[w]));});
  }
  for(const w of ['faizan','haris','shahmeer','arfat','uzaib'])
    await t(w+' cannot close an over-beyond-tolerance PO (the same commit, identity rewritten)',async()=>{await assertFails(run(ov5.afnan.commits[5],PEOPLE[w],PEOPLE.afnan));});
  console.log('pieces lost at a vendor, and garment dye');
  // 200 cut. The verdict keeps the true cut and carries the loss beside it: that is the total these rules judge
  const mkLost=async(w,lost,ask)=>scenario(PEOPLE[w],async(call,fk)=>{
    Object.assign(fk.store['pos/'+PO],{qty:200,sizes:{M:100,L:100},cutQty:{M:100,L:100},cutBySize:{M:100,L:100}},ask&&ask.dye?{work:{dye:true}}:{});
    if(lost)fk.store['gatepasses/GP-1274']={id:'GP-1274',poId:PO,gpType:'garments',gpReason:'process',purpose:'Printing',dest:'Asghar Printing',closedShort:true,expectReturn:false,totalUnits:200,returnedQty:200-lost};
    return[await call('phQcAddLot("'+PO+'",{sizes:{M:100,L:'+(100-lost)+'}},{expectedRev:0})'),await call('phQcClose("'+PO+'",{expectedRev:1'+(ask&&ask.x||'')+'})')].filter(r=>!r||r.ok!==true);
  });
  for(const w of QC5){
    const sc=await mkLost(w,3);
    await t(w+': 3 of 200 lost at the printer, inside the tolerance: received and closed plain, by the writers and by the rules',async()=>{if(sc.bad.length||sc.commits.length!==2)throw new Error(JSON.stringify(sc.bad));for(const c of sc.commits)await assertSucceeds(run(c,PEOPLE[w],PEOPLE[w]));
      const v=sc.commits[1].writes.find(x=>x.path==='po_qc_recon/'+PO).data.closeVerdict.total;if(v.cut!==200||v.lost!==3||v.expected!==197)throw new Error(JSON.stringify(v));});
  }
  const L10={};
  for(const w of ['mustafa','afnan','ammar']){
    const sc=L10[w]=await mkLost(w,10);
    await t(w+': 10 of 200 lost: a manager closes, the reason is written by itself, the rules accept it',async()=>{if(sc.bad.length)throw new Error(JSON.stringify(sc.bad));for(const c of sc.commits)await assertSucceeds(run(c,PEOPLE[w],PEOPLE[w]));
      const o=sc.commits[1].writes.find(x=>x.path==='po_qc_recon/'+PO).data.overrides[0];if(o.reason!=='10 lost at Asghar Printing, GP-1274'||o.cause!=='other')throw new Error(JSON.stringify(o));});
  }
  for(const w of ['faizan','haris']){
    const sc=await mkLost(w,10);
    await t(w+': 10 of 200 lost: the writer sends him to a manager, and the rules refuse the same close',async()=>{if(sc.bad.length!==1||sc.bad[0].code!=='forbidden'||!/10 lost at Asghar Printing, GP-1274/.test(sc.bad[0].error))throw new Error(JSON.stringify(sc.bad));await assertFails(run(L10.afnan.commits[1],PEOPLE[w],PEOPLE.afnan));});
  }
  for(const w of ['mustafa','afnan']){
    const sc=await mkLost(w,0,{dye:true,x:',drop:["dye"],reason:"dyed at Febknit before the passes"'});
    await t(w+': a garment dye PO closed without its pass, with a reason',async()=>{if(sc.bad.length)throw new Error(JSON.stringify(sc.bad));for(const c of sc.commits)await assertSucceeds(run(c,PEOPLE[w],PEOPLE[w]));});
  }
  console.log('QC asks the managers to close (po.qcAsk)');
  for(const w of ['faizan','haris']){
    const sc=await scenario(PEOPLE[w],async(call,fk)=>{
      const l=await call('phQcAddLot("'+PO+'",{sizes:{M:30}},{expectedRev:0})'),q=await call('phQcAsk("'+PO+'",{recv:30,want:70})'),again=await call('phQcAsk("'+PO+'",{recv:30,want:70})');
      return[l,q,again].filter(r=>!r||r.ok!==true).concat(again.already?[]:['asked twice']);
    });
    await t(w+': the question is one commit on the PO, accepted; the second press adds none',async()=>{if(sc.bad.length||sc.commits.filter(c=>c.writes.length).length!==2)throw new Error(JSON.stringify(sc.bad)+sc.commits.length);await assertSucceeds(run(sc.commits[1],PEOPLE[w],PEOPLE[w]));});
    if(w==='faizan')await t('a manager dismisses it for himself',async()=>{const c=sc.commits[1],po=clone(c.pre['pos/'+PO]),q=c.writes[0].data.qcAsk;po.qcAsk=q;
      await assertSucceeds(run({pre:Object.assign({},c.pre,{['pos/'+PO]:po}),writes:[{op:'update',path:'pos/'+PO,data:{qcAsk:Object.assign({},q,{readBy:['ammar']})}}]},PEOPLE.ammar,PEOPLE.ammar));});
  }
  await env.cleanup();
  console.log('\n'+pass+' passed, '+fail+' failed');
  process.exit(fail?1:0);
}
main().catch(e=>{console.error(e);process.exit(2);});

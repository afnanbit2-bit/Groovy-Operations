/* QC flow v1: STRESS of the booking / sorting / boxing / counting transactions, 2 to 6 simulated PCs on ONE PO (1 Jan 2027, review of "two one-off failures" of the screens builder).
   Real writers (phQcAddLot, qcRecord, bookTransfer, packRecord, bstockAssign) in the simulated devices of tests/qc-m0-kit.js, over the fake Firestore of tests/qc-m0-fs.js (optimistic
   transactions, the callback re-run up to 5 times, then 'aborted'); the switch is turned on in a test COPY of the sources (QCV1_ALL mutated), as in qc-v1-review2.
   Every iteration: a random number of PCs (2-6), a random start order, and TRANSIENT FAILURES injected on the first transaction of a press: 'pre' (error escapes, nothing saved),
   'post' (the commit reached the server, the answer was lost and the call ends in an error), 'lost' (the SDK re-runs the callback after a commit); codes aborted / unavailable /
   deadline-exceeded. The person presses again after an error (up to 4 times) as the screens let them; a refusal is final.
   Asserted per iteration: no press THREW (no raw rejection); every press that said OK has EXACTLY ONE record (no lost, no double); a press that was refused has NONE; an error press has at
   most one; the totals never exceed what passed QC / was received; STN and carton numbers are unique; the counters equal the documents.
   STRESS_ITER=n (default 200) and STRESS_SEED=n change the run; a failure prints its seed and iteration. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],basit:['23emq8kecqo1G7P7eO68','Basit','packing'],shahmeer:['qtfh2MUMV0n0L8elTr4f','Shahmeer','qc_manager']};
const stampFor=(who,station)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+300000})+'.sig'};};
const HQ=()=>stampFor('haris','qcteam'),BP=()=>stampFor('basit','packing');
const ITER=Number(process.env.STRESS_ITER)||200,SEED=Number(process.env.STRESS_SEED)||20270101;
function prng(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const P=process.env.STRESS_P===undefined?0.55:Number(process.env.STRESS_P);
const tick=()=>new Promise(r=>setImmediate(r));
const CODES=['aborted','unavailable','deadline-exceeded'];
const err=code=>Object.assign(new Error(code==='aborted'?'Transaction failed all retries.':code==='unavailable'?'The service is currently unavailable.':'Deadline exceeded'),{code});
/* the transaction of a device: the next call may fail the way a bad connection fails (see the header) */
function hook(dev,S){
  const orig=dev.app.ctx.runTransaction;dev.plan=[];dev.seen={};
  dev.app.ctx.runTransaction=async(db,fn)=>{
    const m=dev.plan.shift();
    if(m)dev.seen[m.mode+':'+m.code]=(dev.seen[m.mode+':'+m.code]||0)+1;
    if(m&&m.mode==='pre'){await tick();throw err(m.code);}
    if(m&&m.mode==='post'){await orig(db,fn);throw err(m.code);}
    if(m&&m.mode==='lost')S.hooks.lostAck=true;
    return orig(db,fn);
  };
}
const REFUSAL=/Only \d+ pcs|Nothing was (booked|saved|boxed)|already counted|is closed|changed by someone|Reload|new-style|no longer exists|not on the list|refused|Not allowed/i;
const isErr=m=>/^Error:|Could not save|No connection|unavailable|Deadline|all retries|not certain this was saved/i.test(m);
async function press(rng,dev,fn,stats,o){
  o=o||{};const out={tries:0,log:[]};
  if(rng()<P){const n=rng()<0.3?2:1;for(let i=0;i<n;i++)dev.plan.push({mode:['pre','post','lost'][Math.floor(rng()*3)],code:CODES[Math.floor(rng()*3)]});}
  for(let t=0;t<4;t++){
    out.tries++;const r=await fn();out.log.push(r.msg);stats.msgs[String(r.msg).slice(0,(process.env.MSGLEN|0)||40).replace(/[0-9]+/g,'#')]=(stats.msgs[String(r.msg).slice(0,(process.env.MSGLEN|0)||40).replace(/[0-9]+/g,'#')]||0)+1;
    if(/THREW/.test(r.msg)){out.outcome='threw';return out;}
    if(r.ok){out.outcome='ok';return out;}
    if(!isErr(r.msg)&&REFUSAL.test(r.msg)){out.outcome='refused';return out;}
    if(!isErr(r.msg)&&!o.retryAll){out.outcome='refused';return out;}
  }
  out.outcome='error';return out;
}
async function race(rng,devs,fns,stats,o){
  if(process.env.STRESS_SERIAL){const out=[];for(let k=0;k<devs.length;k++)out.push(await press(rng,devs[k],fns[k],stats,o));return out;}   // one after the other (a control run)
  return Promise.all(devs.map(async(d,k)=>{for(let i=Math.floor(rng()*6);i>0;i--)await tick();return press(rng,d,fns[k],stats,o);}));
}
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);return S;};
const mk=(S,u,l)=>{const d=makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});hook(d,S);return d;};
const SZ=['S','M','L'];
function readyPo(S,o){   // PO-404: 40 of each size received; passed (o.passed) / bstock (o.bstock) per size
  const p=S.get('pos/PO-404');p.packingReceipts=[];p.qcDispositions=[];
  SZ.forEach(z=>{p.packingReceipts.push({id:'RCV-1-'+z,receiptId:'RCV-1',size:z,qty:40,ts:'2026-12-17T01:00:00.000Z',by:'Haris'});
    if(o.passed)p.qcDispositions.push({id:'QCD-1-'+z+'-p',dispId:'QCD-1-'+z,size:z,kind:'passed',qty:o.passed,ts:'2026-12-17T01:00:00.000Z',by:'Haris'});
    if(o.bstock)p.qcDispositions.push({id:'QCD-1-'+z+'-b',dispId:'QCD-1-'+z,size:z,kind:'bstock',qty:o.bstock,ts:'2026-12-17T01:00:00.000Z',by:'Haris'});});
  S.put('pos/PO-404',p);
}
const sum=a=>a.reduce((x,y)=>x+y,0);
/* the five scenarios: setup(S) seeds the PO, claim(k) = what PC k asks for (its number is DISTINCT, so a record can be told to its press), run(d,c,k) the real writer call, check(...) the invariants */
const SC=[
 {key:'A',name:'A transfers (bookTransfer)',user:()=> 'packing',min:0,
  setup:S=>readyPo(S,{passed:40}),claim:k=>({k,qty:5+2*k}),pick:(c,rng)=>{c.size=SZ[Math.floor(rng()*3)];},
  run:(d,c)=>d.transfer('PO-404',{[c.size]:c.qty},{pin:BP()}),
  check(S,res,cl,note,it){
    const po=S.get('pos/PO-404'),rows=po.stockTransfers||[],docs=S.colKeys('stock_transfers').map(k=>S.get(k)),ids=[...new Set(rows.map(r=>r.transferId))];
    res.forEach((r,k)=>{const mine=ids.filter(id=>rows.filter(x=>x.transferId===id).every(x=>x.qty===cl[k].qty&&x.size===cl[k].size));
      note(it,'transfer: press '+k+' '+r.outcome+' but '+mine.length+' booking(s)',r.outcome!=='threw'&&(r.outcome==='ok'?mine.length===1:r.outcome==='refused'?mine.length===0:mine.length<=1),{claim:cl[k],log:r.log});});
    SZ.forEach(z=>note(it,'transfer: size '+z+' over the passed 40',sum(rows.filter(r=>r.size===z).map(r=>r.qty))<=40));
    note(it,'transfer: documents = rows',docs.length===ids.length&&docs.every(d=>ids.includes(d.id)&&d.total===sum(rows.filter(r=>r.transferId===d.id).map(r=>r.qty))),{docs:docs.length,ids:ids.length});
    const nums=ids.map(i=>+i.slice(4)).sort((a,b)=>a-b);
    note(it,'transfer: numbers unique, in a row, counter = last',new Set(ids).size===ids.length&&nums.every((v,i)=>v===21+i)&&(S.get('counters/main').stock_transfer===(nums.length?nums[nums.length-1]:20)),{nums,counter:S.get('counters/main').stock_transfer});
  }},
 {key:'B',name:'B sorts (qcRecord)',user:()=> 'qcteam',setup:async S=>{const q=mk(S,'qcteam','setup');await q.refresh();const r=await q.receive('PO-404',{S:40},{bundles:[{id:'521',size:'S',qty:20},{id:'522',size:'S',qty:20}],pin:HQ()});if(!r.ok)throw new Error('setup: '+r.msg);},   // 40 S counted by the real lot writer (recon + lots + entries exist, as the rules expect)
  claim:k=>({k,qty:4+3*k}),
  run:(d,c)=>d.dispose('PO-404','S',{passed:c.qty},{pin:HQ()}),
  check(S,res,cl,note,it){
    const po=S.get('pos/PO-404'),rows=(po.qcDispositions||[]).filter(r=>r.kind==='passed'),entries=S.colKeys('po_qc_entries').map(k=>S.get(k));
    res.forEach((r,k)=>{const mine=rows.filter(x=>x.qty===cl[k].qty);
      note(it,'sort: press '+k+' '+r.outcome+' but '+mine.length+' row(s)',r.outcome!=='threw'&&(r.outcome==='ok'?mine.length===1:r.outcome==='refused'?mine.length===0:mine.length<=1),{claim:cl[k],log:r.log});});
    note(it,'sort: never more than the 40 waiting',sum(rows.map(r=>r.qty))<=40,sum(rows.map(r=>r.qty)));
    note(it,'sort: one entry per sort (plus the setup lot) and qcEntryCount = entries',entries.filter(e=>e.type==='disp').length===rows.length&&(po.qcEntryCount||0)===entries.length,{e:entries.length,r:rows.length,c:po.qcEntryCount});
  }},
 {key:'C',name:'C older receipts (packRecord)',user:()=> 'packing',setup:()=>{},claim:k=>({k,qty:k+1}),
  run:(d,c)=>d.legacyReceive('PO-300',{S:c.qty},{pin:BP()}),
  check(S,res,cl,note,it){
    const rows=(S.get('pos/PO-300').packingReceipts||[]);
    res.forEach((r,k)=>{const mine=rows.filter(x=>x.qty===cl[k].qty);
      note(it,'older receipt: press '+k+' '+r.outcome+' but '+mine.length+' row(s)',r.outcome!=='threw'&&(r.outcome==='ok'?mine.length===1:r.outcome==='refused'?mine.length===0:mine.length<=1),{claim:cl[k],log:r.log});});
  }},
 {key:'D',name:'D boxing (bstockAssign)',user:()=> 'packing',setup:S=>readyPo(S,{bstock:10}),claim:k=>({k,qty:k+1}),
  run:(d,c)=>d.box('PO-404','L',c.qty,'__new__',{pin:BP()}),
  check(S,res,cl,note,it){
    const items=S.colKeys('bstock_items').map(k=>S.get(k)),cartons=S.colKeys('bstock_cartons').map(k=>S.get(k));
    res.forEach((r,k)=>{const mine=items.filter(x=>x.qty===cl[k].qty);
      note(it,'box: press '+k+' '+r.outcome+' but '+mine.length+' item(s)',r.outcome!=='threw'&&(r.outcome==='ok'?mine.length===1:r.outcome==='refused'?mine.length===0:mine.length<=1),{claim:cl[k],log:r.log});});
    note(it,'box: never more than the 10 waiting',sum(items.map(x=>x.qty))<=10,sum(items.map(x=>x.qty)));
    note(it,'box: one carton per item, numbers unique, PO bsBoxed = items',cartons.length===items.length&&new Set(items.map(x=>x.cartonId)).size===items.length&&((S.get('pos/PO-404').bsBoxed||{}).L||0)===sum(items.map(x=>x.qty)),{c:cartons.length,i:items.length});
  }},
 {key:'E',name:'E lots (phQcAddLot)',user:()=> 'qcteam',setup:()=>{},claim:k=>({k,qty:20,bundle:BUN[k],now:CLOCK.t+1000*(k+1)}),   // now + rand fixed per form open, as the QC Department does
  run:(d,c)=>d.receive('PO-404',{[c.bundle[1]]:20},{bundles:[{id:c.bundle[0],size:c.bundle[1],qty:20}],pin:HQ(),now:c.now,rand:'r'+c.k+'aa',rev:d.view.rev['PO-404']||0}),
  check(S,res,cl,note,it){
    const lots=S.colKeys('po_qc_lots').map(k=>S.get(k)).filter(l=>l.status==='live'),rec=S.get('po_qc_recon/PO-404')||{},po=S.get('pos/PO-404');
    const counted=id=>lots.filter(l=>JSON.stringify(l.bundles||[]).indexOf('"'+id+'"')>-1);
    res.forEach((r,k)=>{const c=counted(cl[k].bundle[0]);
      note(it,'lot: press '+k+' '+r.outcome+' but bundle in '+c.length+' lot(s)',r.outcome!=='threw'&&(r.outcome==='ok'?c.length===1:r.outcome==='refused'?c.length===0:c.length<=1),{log:r.log});});
    note(it,'lot: recon lotCount = lots, receipts = lot pieces',(rec.lotCount||0)===lots.length&&sum((po.packingReceipts||[]).map(x=>x.qty))===sum(lots.map(l=>l.total)),{lc:rec.lotCount,lots:lots.length});
  }}
];
const BUN=[['521','S'],['522','S'],['523','M'],['524','M'],['525','L'],['526','L']];
/* one iteration of one scenario on an already seeded store; devs are made by mkDev(k) (fake or real SDK); returns nothing, calls note() */
async function iterate(sc,S,devs,rng,stats,note,it,read){
  const cl=devs.map((d,k)=>{const c=sc.claim(k);if(sc.pick)sc.pick(c,rng);return c;});
  const res=await race(rng,devs,devs.map((d,k)=>()=>sc.run(d,cl[k])),stats);
  res.forEach(r=>stats.outcome[r.outcome]=(stats.outcome[r.outcome]||0)+1);devs.forEach(d=>Object.keys(d.seen||{}).forEach(k=>stats.inj[k]=(stats.inj[k]||0)+d.seen[k]));
  sc.check(read?await read():S,res,cl,note,it);
}
module.exports=async function(){
  const s=suite('qc-v1-stress');
  const bad=[],stats={msgs:{},outcome:{},inj:{}};
  const note=(it,what,ok,more)=>{if(!ok&&bad.length<12)bad.push('iter '+it+' (seed '+SEED+'): '+what+(more!==undefined?' -> '+(typeof more==='string'?more:J(more)).slice(0,300):''));};
  const rng=prng(SEED);
  for(const sc of SC){
    for(let it=0;it<ITER;it++){
      const S=fresh(),n=2+Math.floor(rng()*5);await sc.setup(S);
      const devs=[];for(let k=0;k<n;k++){const d=mk(S,sc.user(k),sc.key.toLowerCase()+k);await d.refresh();devs.push(d);}
      await iterate(sc,S,devs,rng,stats,note,it);
    }
    s.ok(sc.name+': '+ITER+' iterations, 2-6 PCs, injected failures: all invariants hold (no press threw, none twice, none lost)',bad.length===0,bad.join('\n'));
    bad.length=0;
  }
  console.log('  stress ('+ITER+' iterations, seed '+SEED+', failure chance '+P+'): outcomes '+J(stats.outcome)+'  injected '+J(stats.inj));
  console.log('  message classes: '+J(stats.msgs).slice(0,1500));
  return s;
};
module.exports.lib={SC,iterate,prng,fresh,mk,hook,race,press,ITER,SEED,P,HQ,BP,J,CLOCK,readyPo,EXTRA,ON};

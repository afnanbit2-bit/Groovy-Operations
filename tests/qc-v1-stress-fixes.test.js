/* QC flow v1: the real defects the STRESS run (tests/qc-v1-stress.test.js) found, each with a test that FAILED before its fix (1 Jan 2027).
   1  two PCs book / box at the same moment: one of them got "Error: STN-022 already exists ... Reload the page" (a counter read that another save moved a moment later was taken for a
      real clash) instead of a clean retry. Cause: mintNextIdInTx (js/shared.js) throws a plain Error when the target id exists; _qcMint (js/production.js) only retried 'aborted'.
   2  packRecord (an older PO, switch on): a lost answer or an error after the save, then Save again, recorded the receipt twice (no id per press, unlike bookTransfer and qcRecord).
   3  bstockAssign (switch on): the same, the pieces were boxed twice (two items, two cartons).
   4  a transient error (aborted / unavailable / deadline-exceeded) reached the screen as "Error: Deadline exceeded": now one plain sentence (switch on); switch off keeps the old text.
   Simulated devices of tests/qc-m0-kit.js over one shared store; the switch is turned on in a test COPY of the sources (QCV1_ALL mutated). */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const BP=()=>{const now=CLOCK.t;return{employeeId:'23emq8kecqo1G7P7eO68',stamp:b64({employeeId:'23emq8kecqo1G7P7eO68',name:'Basit',role:'packing',station:'packing',iat:now,exp:now+300000})+'.sig'};};
const HQ2=()=>{const now=CLOCK.t;return{employeeId:'zCuTdnXxgp0LfQbWZ2d8',stamp:b64({employeeId:'zCuTdnXxgp0LfQbWZ2d8',name:'Haris',role:'qc_checker',station:'qcteam',iat:now,exp:now+300000})+'.sig'};};
const BP2=HQ2;
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);return S;};
const mk=(S,u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});
const unavailable=()=>Object.assign(new Error('The service is currently unavailable.'),{code:'unavailable'});
const tick=()=>new Promise(r=>setImmediate(r));
function ready(S,o){const p=S.get('pos/PO-404');p.packingReceipts=[];p.qcDispositions=[];
  ['S','M','L'].forEach(z=>{p.packingReceipts.push({id:'R-'+z,receiptId:'R',size:z,qty:40,ts:'2026-12-17T01:00:00.000Z',by:'Haris'});
    if(o.passed)p.qcDispositions.push({id:'D-'+z+'p',dispId:'D-'+z,size:z,kind:'passed',qty:o.passed,ts:'2026-12-17T01:00:00.000Z',by:'Haris'});
    if(o.bstock)p.qcDispositions.push({id:'D-'+z+'b',dispId:'D-'+z,size:z,kind:'bstock',qty:o.bstock,ts:'2026-12-17T01:00:00.000Z',by:'Haris'});});
  S.put('pos/PO-404',p);}
module.exports=async function(){
  const s=suite('qc-v1-stress-fixes');

  s.section('1: two PCs at the same moment never see "already exists" (transfer and box)');
  {
    let firstErrors=0,wrong=0,runs=0;
    for(let it=0;it<40;it++){
      const S=fresh();ready(S,{passed:40,bstock:10});
      const n=2+it%3,devs=[];for(let k=0;k<n;k++){const d=mk(S,'packing','p'+k);await d.refresh();devs.push(d);}
      const tr=await Promise.all(devs.map(async(d,k)=>{for(let i=(k*3+it)%5;i>0;i--)await tick();return d.transfer('PO-404',{S:3+k},{pin:BP()});}));
      const bx=await Promise.all(devs.map(async(d,k)=>{for(let i=(k*2+it)%4;i>0;i--)await tick();return d.box('PO-404','L',1+k,'__new__',{pin:BP()});}));
      tr.concat(bx).forEach(r=>{runs++;if(/Error:|already exists/i.test(r.msg))firstErrors++;if(!r.ok)wrong++;});
      const rows=S.get('pos/PO-404').stockTransfers||[];
      if(new Set(rows.map(r=>r.transferId)).size!==n||S.colKeys('bstock_items').length!==n)wrong++;
    }
    s.eq('no first press ended in an "Error: ... already exists" message (240 presses)',firstErrors,0);
    s.eq('every press booked / boxed, one STN and one carton each',wrong,0);
  }

  s.section('2: packRecord (older PO) after a lost answer books the receipt once');
  {
    const S=fresh(),p=mk(S,'packing');await p.refresh();
    const n=()=>(S.get('pos/PO-300').packingReceipts||[]).length;
    S.hooks.lostAck=true;let r=await p.legacyReceive('PO-300',{S:4},{pin:BP()});
    s.ok('lost answer + SDK re-run: the press says saved',r.ok,r.msg);s.eq('ONE receipt row after the SDK re-ran the save',n(),1);
    await p.refresh();S.hooks.ackError=unavailable();
    r=await p.legacyReceive('PO-300',{S:2},{pin:BP()});s.ok('error after the save: the screen shows an error',!r.ok,r.msg);
    const c=n();r=await p.legacyReceive('PO-300',{S:2},{pin:BP()});
    s.eq('Save again records nothing more',n(),c);s.ok('and says it was already saved',r.ok&&/already/i.test(r.msg),r.msg);
    await p.refresh();r=await p.legacyReceive('PO-300',{S:2},{pin:BP()});
    s.ok('after a success the same numbers are a NEW receipt',r.ok&&!/already/i.test(r.msg)&&n()===c+1,r.msg);
  }

  s.section('3: bstockAssign after a lost answer boxes once (new carton and open carton)');
  {
    const S=fresh();ready(S,{bstock:10});const q=mk(S,'packing');await q.refresh();
    const items=()=>S.colKeys('bstock_items').map(k=>S.get(k)),boxed=()=>(S.get('pos/PO-404').bsBoxed||{}).L||0;
    S.hooks.lostAck=true;let r=await q.box('PO-404','L',3,'__new__',{pin:BP()});
    s.ok('lost answer + SDK re-run: the press says boxed',r.ok,r.msg);s.eq('ONE item, 3 pcs, after the SDK re-ran the save',items().length+'/'+boxed(),'1/3');
    await q.refresh();S.hooks.ackError=unavailable();
    r=await q.box('PO-404','L',2,'__new__',{pin:BP()});s.ok('new carton, error after the save: error shown',!r.ok,r.msg);
    const n=items().length;r=await q.box('PO-404','L',2,'__new__',{pin:BP()});
    s.eq('Save again boxes nothing more (no second item, no second carton)',items().length+'/'+S.colKeys('bstock_cartons').length+'/'+boxed(),n+'/'+n+'/5');
    s.ok('and it is answered as done',r.ok,r.msg);
    const cid=items()[0].cartonId;await q.refresh();S.hooks.ackError=unavailable();
    r=await q.box('PO-404','L',1,cid,{pin:BP()});s.ok('open carton, error after the save: error shown',!r.ok,r.msg);
    const m=items().length;r=await q.box('PO-404','L',1,cid,{pin:BP()});
    s.eq('open carton: Save again boxes nothing more',items().length+'/'+boxed(),m+'/6');
  }

  s.section('5: a commit judged by the rules against the CURRENT count is retried, not refused (two PCs sorting / counting at the same moment)');
  {
    const entryRule=(buf,S)=>{const e=buf.find(w=>/^po_qc_entries\//.test(w.path)&&w.op==='set');if(!e)return false;
      const pid=e.data.poId,w=buf.find(x=>x.path==='pos/'+pid&&x.op==='update');const cur=(S.get('pos/'+pid)||{}).qcEntryCount||0;return !w||w.data.qcEntryCount!==cur+1;};
    let denied=0,lost=0,runs=0;
    for(let it=0;it<30;it++){
      const S=fresh();const q0=mk(S,'qcteam','setup');await q0.refresh();
      const r0=await q0.receive('PO-404',{S:40},{bundles:[{id:'521',size:'S',qty:20},{id:'522',size:'S',qty:20}],pin:BP2()});if(!r0.ok)throw new Error('setup '+r0.msg);
      S.hooks.commitRule=entryRule;
      const n=2+it%3,devs=[];for(let k=0;k<n;k++){const d=mk(S,'qcteam','q'+k);await d.refresh();devs.push(d);}
      const res=await Promise.all(devs.map(async(d,k)=>{for(let i=(k+it)%3;i>0;i--)await tick();return d.dispose('PO-404','S',{passed:3+k},{pin:BP2()});}));
      res.forEach(r=>{runs++;if(/Not allowed|permission/i.test(r.msg))denied++;if(!r.ok)lost++;});
      const rows=(S.get('pos/PO-404').qcDispositions||[]).filter(x=>x.kind==='passed');
      if(rows.length!==n)lost++;
      // the same two PCs counting two bundles at the same moment
      const S2=fresh();S2.hooks.commitRule=entryRule;const l=[];for(let k=0;k<n;k++){const d=mk(S2,'qcteam','l'+k);await d.refresh();l.push(d);}
      const bn=[['521','S'],['522','S'],['523','M'],['524','M'],['525','L']];
      const lr=await Promise.all(l.map(async(d,k)=>{for(let i=(k+it)%3;i>0;i--)await tick();return d.receive('PO-404',{[bn[k][1]]:20},{bundles:[{id:bn[k][0],size:bn[k][1],qty:20}],pin:BP2(),now:CLOCK.t+1000*(k+1),rand:'r'+k+'aa',rev:d.view.rev['PO-404']||0});}));
      lr.forEach(r=>{runs++;if(/permission|Refused by the database/i.test(r.msg))denied++;});
    }
    s.eq('no press answered "Not allowed" / "Refused by the database rules" because another PC saved a moment before ('+runs+' presses)',denied,0);
    s.eq('every sort was saved, once',lost,0);
  }

  s.section('4: a transient error is one plain sentence with the switch on, the old text with it off');
  {
    const S=fresh();ready(S,{passed:40});const q=mk(S,'packing');await q.refresh();
    const dead=()=>Object.assign(new Error('Deadline exceeded'),{code:'deadline-exceeded'});
    S.hooks.ackError=dead();let r=await q.transfer('PO-404',{S:2},{pin:BP()});
    s.ok('switch on: no "Error: Deadline exceeded"; says it may or may not be saved and to press again',!/^Error:/.test(r.msg)&&/not (sure|certain)|may/i.test(r.msg)&&/again/i.test(r.msg),r.msg);
    const off=makeDevice(S,'faizan','off',{});await off.refresh();S.hooks.ackError=dead();
    r=await off.transfer('PO-404',{S:1});
    s.ok('switch off: the old text, unchanged',/^Error: Deadline exceeded/.test(r.msg),r.msg);
  }
  return s;
};

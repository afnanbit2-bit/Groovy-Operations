/* ─────────────────────────────────────────────────────────────────────────
   Cancelling a PO closes its embellishment jobs (js/pos.js cancelPO,
   js/embellishments.js) — Oct 2026.

   WAS: cancelPO marked the PO cancelled and left every printing_jobs record
   for it open: live on the printing floor, in the Observer tower, running SLA
   clocks. NOW the PO's cancel and its jobs' cancel are ONE transaction and
   every write only ADDS fields (cancelled, cancelledAt/By/Reason,
   cancelledFromStage, cancelledByPO); nothing is deleted or rewritten.
   js/embellishments.js keeps the cancelled ones out of its lists and never
   re-creates a job for a cancelled PO.

   Also here: the fabric rolls HELD for the PO (25 Dec 2026). They go back in
   stock only when the person says they are all uncut, checked on live stock.

   DRIVES window.cancelPO against the real js/shared.js, js/pos.js and
   js/embellishments.js (the rolls part: js/gatepass.js and js/fabric.js too)
   and an in-memory Firestore whose transactions are
   all-or-nothing and enforce "every read before every write". It proves the
   logic, not what the live Firestore does and not how it looks on a screen.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {moreOnly}=require('./prs-app');

const FILES=['js/shared.js','js/auth.js','js/pos.js','js/embellishments.js'];
const J=v=>JSON.stringify(v);
const OWNER={uid:'u1',u:'afnan',name:'Afnan',role:'owner',canPO:true};
const ESC_SRC=fs.readFileSync(path.join(ROOT,'js/gatepass.js'),'utf8').match(/function _gpEsc\(s\)\{[^\n]*\}/)[0];

function fakeFirestore(seed){
  const store=new Map(Object.entries(seed||{}).map(([k,v])=>[k,JSON.parse(J(v))]));
  const fail={commit:null,read:null,cached:null};let auto=0;
  const log={commits:[],attempts:0,deleted:[],updates:[],afterJobQuery:null,jobQueries:0};
  const snap=p=>({exists:()=>store.has(p),data:()=>store.has(p)?JSON.parse(J(store.get(p))):undefined});
  const apply=w=>{
    if(w.op==='set')store.set(w.ref.path,JSON.parse(J(w.data)));
    else if(w.op==='update'){
      if(!store.has(w.ref.path))throw new Error('NOT_FOUND: no document to update: '+w.ref.path);
      store.set(w.ref.path,Object.assign({},store.get(w.ref.path),JSON.parse(J(w.data))));
    }else if(w.op==='delete')store.delete(w.ref.path);
  };
  const globals={
    db:{},
    doc:(db,col,id)=>col===undefined?{path:db.col+'/auto'+(++auto),col:db.col,id:'auto'+auto}:{path:col+'/'+id,col,id},
    collection:(db,col)=>({col}),
    where:(f,op,v)=>({f,op,v}),orderBy:()=>({}),limit:()=>({}),
    query:(c,...cs)=>({col:c.col,cs}),
    getDocs:async q=>{
      if(fail.read&&fail.read(q.col))throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
      const docs=[];
      store.forEach((v,k)=>{
        const i=k.indexOf('/');if(k.slice(0,i)!==q.col)return;
        if((q.cs||[]).every(w=>w.op!=='=='||v[w.f]===w.v))docs.push({id:k.slice(i+1),data:()=>JSON.parse(J(v))});
      });
      const res={docs,empty:docs.length===0,size:docs.length,metadata:{fromCache:!!(fail.cached&&fail.cached(q.col))}};
      if(q.col==='printing_jobs'&&(q.cs||[]).some(w=>w.op==='==')){log.jobQueries++;if(log.afterJobQuery&&log.jobQueries===1)log.afterJobQuery();}
      return res;
    },
    getDoc:async ref=>snap(ref.path),
    setDoc:async(ref,data)=>{apply({op:'set',ref,data});},
    updateDoc:async(ref,data)=>{log.updates.push(ref.path);apply({op:'update',ref,data});},
    deleteDoc:async ref=>{log.deleted.push(ref.path);apply({op:'delete',ref});},
    runTransaction:async(db,fn)=>{
      log.attempts++;
      const pending=[];
      const tx={
        get:async ref=>{
          if(pending.length)throw new Error('Firestore transactions require all reads to be executed before all writes.');
          return snap(ref.path);
        },
        set(ref,data){pending.push({op:'set',ref,data});return tx;},
        update(ref,data){pending.push({op:'update',ref,data});return tx;},
        delete(ref){pending.push({op:'delete',ref});return tx;}
      };
      const r=await fn(tx);
      if(fail.commit&&fail.commit(pending))throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
      pending.forEach(w=>{if(w.op==='update'&&!store.has(w.ref.path))throw new Error('NOT_FOUND: no document to update: '+w.ref.path);});
      pending.forEach(apply);
      if(pending.length)log.commits.push(pending.map(w=>w.op+':'+w.ref.path));
      return r;
    }
  };
  return{store,fail,log,globals,get:p=>store.has(p)?JSON.parse(J(store.get(p))):undefined,put:(p,v)=>store.set(p,JSON.parse(J(v)))};
}

const po=(n,extra)=>Object.assign({id:'PO-'+String(n).padStart(3,'0'),fbKey:'PO-'+String(n).padStart(3,'0'),name:'PO '+n,qty:100,fabric:'Terry',createdAt:'2026-09-01',poStatus:'in_production',currentStage:'cutting',stages:{cutting:{done:false}}},extra||{});
const job=(id,poNumber,extra)=>Object.assign({poId:id,poNumber,articleCode:'GD007',articleName:'Live In Pants',currentStage:'bulk_printing',status:'active',totalQty:100,
  stageHistory:[{stage:'po_received',by:'System',at:'2026-10-01T00:00:00.000Z',note:'x'}],createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-02T00:00:00.000Z',slaCurrentDue:'2026-10-20T00:00:00.000Z'},extra||{});

function mkApp(seed,opts){
  opts=opts||{};
  const db=fakeFirestore(seed);
  const a=loadApp({files:opts.files||FILES,currentPage:'dashboard',globals:Object.assign({},db.globals,{povPapers:()=>[],
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    confirm:()=>true,
    prompt:()=>opts.prompt===undefined?'Buyer pulled the order':opts.prompt
  },opts.globals||{})});
  moreOnly(a);
  a.run('session='+J(opts.session||OWNER));
  a.run(ESC_SRC);
  a.run('globalThis.__toasts=[];showToast=function(m,e){__toasts.push(String(m));};');
  a.run('globalThis.__acts=[];logActivity=async function(x,d){__acts.push(x+" | "+d);};');
  a.run('loadData=async function(){};');
  a.run('allPasses=[];allFabricInventory=[];allSLAEvents=[];allRecipes=[];');
  return Object.assign(a,{db,toasts:()=>a.run('__toasts'),acts:()=>a.run('__acts')});
}
const seedFor=(extra)=>Object.assign({
  'pos/PO-010':po(10),
  'pos/PO-011':po(11),
  'printing_jobs/jA':job('jA','PO-010'),
  'printing_jobs/jB':job('jB','PO-010',{currentStage:'final_qc'}),
  'printing_jobs/jC':job('jC','PO-010',{currentStage:'closed',status:'closed'}),
  'printing_jobs/jD':job('jD','PO-011'),
  'printing_jobs/jE':job('jE','PO-010',{cancelled:true,cancelledAt:'2026-09-30T00:00:00.000Z',cancelledBy:'Someone',cancelledReason:'earlier',cancelledFromStage:'po_received'})
},extra||{});
const load=(a,n)=>a.run('allPOs='+J([po(n)]));
const JOB_FIELDS=['cancelled','cancelledAt','cancelledBy','cancelledByPO','cancelledFromStage','cancelledReason'];

module.exports=async function(){
  const s=suite('po-cancel-jobs');

  s.section('cancelling a PO cancels its open embellishment jobs in the SAME transaction');
  {
    const a=mkApp(seedFor());load(a,10);
    const before={};['jA','jB','jC','jD','jE'].forEach(k=>{before[k]=a.db.get('printing_jobs/'+k);});
    await a.run('window.cancelPO("PO-010","PO-010")');
    const jobAfter=k=>a.db.get('printing_jobs/'+k);
    s.eq('the PO is cancelled',(a.db.get('pos/PO-010')||{}).poStatus,'cancelled');
    s.eq('ONE commit carries the PO and both open jobs',J(a.db.log.commits),J([['update:pos/PO-010','update:printing_jobs/jA','update:printing_jobs/jB']]));
    ['jA','jB'].forEach(k=>{
      const j=jobAfter(k);
      s.eq(k+': flagged cancelled',j.cancelled,true);
      s.eq(k+': who',j.cancelledBy,'Afnan');
      s.eq(k+': the reason as typed',j.cancelledReason,'Buyer pulled the order');
      s.eq(k+': the stage it was at, kept',j.cancelledFromStage,before[k].currentStage);
      s.eq(k+': and which PO closed it',j.cancelledByPO,'PO-010');
      s.ok(k+': when (ISO)',/^\d{4}-\d{2}-\d{2}T/.test(j.cancelledAt||''),j.cancelledAt);
      const changed=Object.keys(j).filter(f=>J(j[f])!==J(before[k][f])).sort();
      s.eq(k+': ONLY those six fields were added — nothing rewritten',J(changed),J(JOB_FIELDS));
      s.eq(k+': stage, history, updatedAt and the SLA clock are untouched',J([j.currentStage,j.stageHistory,j.updatedAt,j.slaCurrentDue]),J([before[k].currentStage,before[k].stageHistory,before[k].updatedAt,before[k].slaCurrentDue]));
    });
    s.eq('a job already closed is left exactly as it was',J(jobAfter('jC')),J(before.jC));
    s.eq('a job already cancelled keeps its first cancel record',J(jobAfter('jE')),J(before.jE));
    s.eq('another PO\'s job is not touched',J(jobAfter('jD')),J(before.jD));
    s.eq('nothing was deleted',a.db.log.deleted.length,0);
    s.ok('the toast says how many jobs went with it',/2 embellishment jobs cancelled with it/.test(a.toasts().join('|')),a.toasts().join('|'));
    s.ok('the activity row says so',a.acts().some(x=>/^PO cancelled \| PO-010 cancelled by Afnan — Buyer pulled the order · 2 embellishment jobs cancelled with it/.test(x)),J(a.acts()));
    s.eq('no second pass was needed: nothing was written outside the transaction',a.db.log.updates.length,0);
  }

  s.section('the bells of a PO of the New PO form (js/po-new.js ponTellCancel) never stand in the way');
  {
    const run=async tell=>{const a=mkApp(seedFor({'pos/PO-010':po(10,{flow:2,sheetVersion:1,oversell:true,qty:77})}));load(a,10);a.run('globalThis.__told=[];ponTellCancel='+tell);await a.run('window.cancelPO("PO-010","PO-010")');return a;};
    let a=await run('async p=>{__told.push([p.id,p.qty,p.oversell]);return"";}');s.eq('told once, with the PO as it was saved',J(a.run('__told')),J([['PO-010',77,true]]));
    a=await run('async()=>"Mustafa could not be told. Tell him yourself."');s.ok('a bell that failed: the PO is cancelled and it is said',a.db.get('pos/PO-010').poStatus==='cancelled'&&/PO-010 cancelled.*Mustafa could not be told/.test(a.toasts().join('|')),a.toasts().join('|'));
    a=await run('async()=>{throw new Error("x");}');s.ok('one that throws: cancelled too',a.db.get('pos/PO-010').poStatus==='cancelled'&&/PO-010 cancelled/.test(a.toasts().join('|')));
  }

  s.section('a failed commit leaves the PO AND its jobs exactly as they were');
  {
    const a=mkApp(seedFor());load(a,10);
    a.db.fail.commit=()=>true;
    const pb=a.db.get('pos/PO-010'),jb=a.db.get('printing_jobs/jA');
    await a.run('window.cancelPO("PO-010","PO-010")');
    s.eq('the PO is not cancelled',J(a.db.get('pos/PO-010')),J(pb));
    s.eq('the job is not cancelled',J(a.db.get('printing_jobs/jA')),J(jb));
    s.eq('no sweep ran after a failed cancel',a.db.log.updates.length,0);
    s.ok('the error is shown',/^Error: Missing or insufficient permissions/.test(a.toasts().join('|')),a.toasts().join('|'));
    s.eq('nothing logged',a.acts().length,0);
  }

  s.section('the PO is judged on the LIVE document: a second owner who got there first');
  {
    const first=po(10,{poStatus:'cancelled',currentStage:null,cancelledBy:'Ammar',cancelledReason:'first',cancelledFromStatus:'in_production',cancelledFromStage:'cutting',cancelledAt:'2026-10-11T00:00:00.000Z'});
    const a=mkApp(seedFor({'pos/PO-010':first}));load(a,10);          // this screen still shows it in production
    const jb=a.db.get('printing_jobs/jA');
    await a.run('window.cancelPO("PO-010","PO-010")');
    s.eq('the first cancel record is not overwritten',J(a.db.get('pos/PO-010')),J(first));
    s.eq('the job is not written by the loser',J(a.db.get('printing_jobs/jA')),J(jb));
    s.eq('no commit',a.db.log.commits.length,0);
    s.ok('and it says it is already cancelled',/already cancelled/.test(a.toasts().join('|')),a.toasts().join('|'));
    const b=mkApp(seedFor({'pos/PO-010':po(10,{poStatus:'complete',currentStage:'completed'})}));load(b,10);
    await b.run('window.cancelPO("PO-010","PO-010")');
    s.ok('a PO completed meanwhile is not cancelled',b.db.log.commits.length===0&&/completed and cannot be cancelled/.test(b.toasts().join('|'))&&!b.db.get('printing_jobs/jA').cancelled,b.toasts().join('|'));
  }

  s.section('a PO that is cut cannot be cancelled: old-style and new, judged on the live document');
  for(const [what,x] of [['old-style, cutAt',{cutAt:'2026-10-01T06:00:00.000Z',currentStage:'stitching'}],['old-style, only the stage done',{currentStage:'bundling',stages:{cutting:{done:true}}}],['new, cutAt',{flow:2,currentStage:'qc',cutAt:'2026-10-01T06:00:00.000Z'}],['new, the cut entry is saved',{flow:2,cutEntry:{committedAt:1}}],['new, cut in part, not live yet',{flow:2,currentStage:'cutting',cutEntry:{rev:2,sizes:{S:0,M:12}}}]]){
    const say=/^PO-010 (is already cut, so it cannot be cancelled|cannot be cancelled: its cut is saved \(12 pieces, 0 rolls\)).* Nothing was changed\.$/m,cut=po(10,x);
    const a=mkApp(seedFor({'pos/PO-010':cut}));a.run('allPOs='+J([cut]));
    a.run('globalThis.__asked=0;{const k=poAsk;poAsk=function(){__asked++;return k.apply(null,arguments);};}');
    await a.run('window.cancelPO("PO-010","PO-010")');
    s.ok(what+': refused before any question',a.run('__asked')===0&&say.test(a.toasts().join('|'))&&a.db.log.attempts===0,[a.toasts(),a.run('__asked')]);
    const b=mkApp(seedFor({'pos/PO-010':cut}));load(b,10);          // this screen has not seen the cut
    await b.run('window.cancelPO("PO-010","PO-010")');
    s.ok(what+': cut on another computer meanwhile, refused in the write',b.db.log.commits.length===0&&say.test(b.toasts().join('|'))&&J(b.db.get('pos/PO-010'))===J(cut)&&!b.db.get('printing_jobs/jA').cancelled,b.toasts());
    a.run('viewingPO="PO-010";renderDetailPage()');s.ok(what+': no Cancel button on its page',!/cancelPO\(/.test(a.el('main-content').innerHTML)&&/PO-010/.test(a.el('main-content').innerHTML));
  }
  // a cut that Kashif saved, on a PO that is not live yet (tester, 28 Dec: PO-450 and PO-452 were cancelled)
  for(const [what,e,t] of [['pieces and a roll',{sizes:{S:30,M:20},rolls:[{rollCode:'TD06'}]},/50 pieces, 1 roll\)/],['only a roll',{sizes:{},rolls:[{rollCode:'TD06'}]},/0 pieces, 1 roll\)/]]){
    const cut=po(10,{flow:2,poStatus:'in_production',currentStage:'cutting',cutEntry:Object.assign({rev:2},e)}),say=/cannot be cancelled: its cut is saved .* Kashif takes the rolls and pieces out in Cutting and saves; then it can be cancelled/;
    const a=mkApp(seedFor({'pos/PO-010':cut}));a.run('allPOs='+J([cut]));await a.run('window.cancelPO("PO-010","PO-010")');
    s.ok('saved cut, '+what+': refused, with what to do instead',say.test(a.toasts().join('|'))&&t.test(a.toasts().join('|'))&&a.db.log.attempts===0,a.toasts());
    await a.run('window.deletePO("PO-010","PO-010")');s.ok('saved cut, '+what+': not deleted either',!!a.db.get('pos/PO-010')&&/cannot be deleted/.test(a.toasts().join('|')),a.toasts());
    a.run('viewingPO="PO-010";renderDetailPage()');const h=a.el('main-content').innerHTML;
    s.ok('saved cut, '+what+': no Cancel or Delete button, one line says why',!/cancelPO\(|deletePO\(/.test(h)&&/The cut is saved, so this PO cannot be cancelled/.test(h));
    const b=mkApp(seedFor({'pos/PO-010':cut}));b.run('allPOs='+J([Object.assign({},cut,{cutEntry:null})]));await b.run('window.cancelPO("PO-010","PO-010")');
    s.ok('saved cut, '+what+': saved meanwhile on Kashif\'s computer, refused in the write',b.db.log.commits.length===0&&say.test(b.toasts().join('|'))&&J(b.db.get('pos/PO-010'))===J(cut),b.toasts());
  }
  {
    const open=po(10,{flow:2,poStatus:'in_production',currentStage:'cutting',cutEntry:{rev:3,sizes:{},rolls:[],master:''}}),a=mkApp(seedFor({'pos/PO-010':open}));a.run('allPOs='+J([open]));
    a.run('viewingPO="PO-010";renderDetailPage()');const h=a.el('main-content').innerHTML;await a.run('window.cancelPO("PO-010","PO-010")');
    s.ok('opened, or cleared again: the buttons are there and it cancels',/cancelPO\(/.test(h)&&/deletePO\(/.test(h)&&a.db.get('pos/PO-010').poStatus==='cancelled');
    const lv=po(10,{flow:2,currentStage:'qc',cutAt:'2026-12-20T06:00:00.000Z'}),l=mkApp(seedFor({'pos/PO-010':lv}));l.run('allPOs='+J([lv])+';viewingPO="PO-010";renderDetailPage()');
    const o=mkApp(seedFor({'pos/PO-010':po(10,{cutAt:'2026-10-01T06:00:00.000Z'})}));o.run('allPOs='+J([po(10,{cutAt:'2026-10-01T06:00:00.000Z'})])+';viewingPO="PO-010";renderDetailPage()');
    s.ok('a live new-style PO has no Delete button; an old-style one is as before',!/deletePO\(/.test(l.el('main-content').innerHTML)&&/deletePO\(/.test(o.el('main-content').innerHTML));
  }
  {
    const a=mkApp(seedFor());load(a,10);a.run('viewingPO="PO-010";renderDetailPage()');s.ok('a PO that is not cut keeps the button',/cancelPO\(/.test(a.el('main-content').innerHTML));
    // Delete: refused for a cut in part, and Cancel is not offered instead. Nothing typed, or zeros: no cut.
    const p=po(10,{flow:2,poStatus:'reserved',currentStage:null,cutEntry:{rev:1,sizes:{M:12}}}),e=mkApp({'pos/PO-010':p});e.run('allPOs='+J([p])+';globalThis.__ask=0;poAsk=async()=>{__ask++;return true;};');
    await e.run('window.deletePO("PO-010","PO-010")');s.ok('a PO cut in part cannot be deleted either',e.run('__ask')===0&&/cannot be deleted/.test(e.toasts().join('|'))&&J(e.db.get('pos/PO-010'))===J(p),e.toasts());
    s.eq('zeros and an empty entry are no cut',J([{sizes:{M:0}},{sizes:{}},{},null].map(x=>a.run('_poCutDone('+J({cutEntry:x})+')'))),'[false,false,false,false]');
    const d=mkApp(seedFor({'pos/PO-010':po(10,{flow:2,poStatus:'reserved',currentStage:null})}));d.run('allPOs='+J([po(10,{flow:2,poStatus:'reserved',currentStage:null})]));
    await d.run('window.cancelPO("PO-010","PO-010")');s.eq('a draft cancels as before',d.db.get('pos/PO-010').poStatus,'cancelled');
  }

  s.section('a job the lookup missed is caught by the sweep right after the commit');
  {
    const a=mkApp(seedFor());load(a,10);
    // A new job appears for the PO after the lookup has been answered, before the commit.
    a.db.log.afterJobQuery=()=>a.db.put('printing_jobs/jNew',job('jNew','PO-010',{currentStage:'po_received'}));
    await a.run('window.cancelPO("PO-010","PO-010")');
    const n=a.db.get('printing_jobs/jNew')||{};
    s.eq('the late job is cancelled too',n.cancelled,true);
    s.eq('with the same record',n.cancelledByPO+':'+n.cancelledFromStage,'PO-010:po_received');
    s.eq('(by a write after the transaction, not inside it)',J(a.db.log.updates),J(['printing_jobs/jNew']));
    s.ok('the toast counts all three',/3 embellishment jobs cancelled with it/.test(a.toasts().join('|')),a.toasts().join('|'));
  }

  s.section('a job lookup that fails cannot block the cancel, and says so');
  {
    const a=mkApp(seedFor());load(a,10);
    a.db.fail.read=col=>col==='printing_jobs';
    await a.run('window.cancelPO("PO-010","PO-010")');
    s.eq('the PO is cancelled',(a.db.get('pos/PO-010')||{}).poStatus,'cancelled');
    s.eq('no job was touched on a guess',a.db.get('printing_jobs/jA').cancelled,undefined);
    s.ok('and the toast says the jobs could not be checked',/embellishment jobs could NOT be checked/.test(a.toasts().join('|')),a.toasts().join('|'));
    // An answer from the offline cache is not an answer — but the app's own list still names the job.
    const b=mkApp(seedFor());load(b,10);
    b.db.fail.cached=col=>col==='printing_jobs';
    b.run('printingDataLoaded=true;allPrintingJobs='+J([Object.assign({_id:'jA'},job('jA','PO-010'))]));
    await b.run('window.cancelPO("PO-010","PO-010")');
    s.eq('a cached answer is not trusted, but the job the app holds in memory is still cancelled',b.db.get('printing_jobs/jA').cancelled,true);
    s.eq('(and only that one — the cache told us nothing else)',b.db.get('printing_jobs/jB').cancelled,undefined);
  }

  s.section('poCancelJobPatch: who is never touched');
  {
    const a=mkApp({});
    const run=(j,p)=>a.run('poCancelJobPatch('+J(j)+','+J(p||po(10))+',{at:"T",by:"B",reason:"R"})');
    s.eq('an active job of this PO gets the six fields',J(Object.keys(run(job('x','PO-010'))||{}).sort()),J(JOB_FIELDS));
    s.eq('a job of another PO gets nothing',run(job('x','PO-011')),null);
    s.eq('a job with no PO number gets nothing',run(job('x',undefined)),null);
    s.eq('a closed job gets nothing',run(job('x','PO-010',{currentStage:'closed'})),null);
    s.eq('a cancelled job gets nothing',run(job('x','PO-010',{cancelled:true})),null);
    s.eq('a missing job gets nothing',run(null),null);
  }

  s.section('js/embellishments.js: cancelled jobs are not live jobs');
  {
    const a=mkApp(seedFor());
    a.run('printingDataLoaded=false');
    await a.run('loadPrintingData()');
    s.eq('the loader keeps the cancelled job out of the live list (every list and count reads it)',a.run('allPrintingJobs.map(j=>j._id).sort().join()'),'jA,jB,jC,jD');
    s.eq('and holds it apart',a.run('allCancelledPrintingJobs.map(j=>j._id).join()'),'jE');
    s.ok('the jobs page header counts only live jobs',/4 total jobs/.test(String(a.run('renderPrintingJobsPage()'))),'');
    // cancelPO moves the ones it cancelled out of the loaded list at once (the loader runs once a session).
    load(a,10);
    await a.run('window.cancelPO("PO-010","PO-010")');
    s.eq('after a cancel, the live list in memory has lost the two',a.run('allPrintingJobs.map(j=>j._id).sort().join()'),'jC,jD');
    s.eq('and the cancelled list gained them with the record',a.run('allCancelledPrintingJobs.map(j=>j._id).sort().join()'),'jA,jB,jE');
    s.eq('the moved job carries what was written',a.run('allCancelledPrintingJobs.find(j=>j._id==="jA").cancelledByPO'),'PO-010');
    // No job is made or topped up for a cancelled PO — not even from a stale copy of the PO on another screen.
    const before=a.db.store.size;
    const emb={required:true,articleCode:'GD007',articleName:'Live In Pants',processType:'rubber'};
    a.run('window.__stale='+J(po(10,{embellishment:emb}))+';window.__dead='+J(po(12,{poStatus:'cancelled',embellishment:emb})));
    const r1=await a.run('embOnCuttingDone(window.__stale,{S:50})');
    const r2=await a.run('embOnCuttingDone(window.__dead,{S:50})');
    s.eq('a stale copy of a PO that has a cancelled job gets no new job',r1,null);
    s.eq('a PO marked cancelled gets none either',r2,null);
    s.eq('nothing was written',a.db.store.size+':'+a.db.log.updates.length,before+':0');
    // An ordinary PO is unaffected.
    a.run('window.__ok='+J(po(77,{embellishment:emb})));
    const r3=await a.run('embOnCuttingDone(window.__ok,{S:50})');
    s.ok('a live PO still gets its job',!!r3&&r3.ok&&r3.jobs[0].poNumber==='PO-077');
  }

  /* ── The fabric rolls held for the PO: real js/gatepass.js engine + js/fabric.js fabReleaseForPO ── */
  const K1='jersey__220gsm__black',K2='rib__250gsm__black';
  const roll=(rollCode,weight,x)=>Object.assign({rollCode,weight,unit:'kg',status:'in_stock'},x||{});
  const held=(c,w,id)=>roll(c,w,{status:'reserved',reservedPO:id||'PO-010'});
  const STOCK=()=>({
    [K1]:{key:K1,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rolls:[held('A1',20),held('A2',15),held('A3',9,'PO-011'),roll('A4',30,{status:'issued',issuedPO:'PO-010',issuedTo:'GP-1'}),roll('A5',7,{partiallyConsumed:true,originalWeight:20,consumptionLog:[{po:'PO-010',weight:13}]})]},
    [K2]:{key:K2,fabType:'Rib',gsm:250,color:'Black',unit:'kg',rolls:[held('RB1',4)]}
  });
  // yes: the answer to the uncut question. live: what the server holds when it differs from this page's memory.
  const mkRolls=(yes,o)=>{
    o=o||{};
    const mem=o.mem||STOCK(),live=o.live||mem,seed=seedFor(o.po?{'pos/PO-010':o.po}:{});
    Object.keys(live).forEach(k=>{seed['fabric_inventory/'+k]=live[k];});
    const asked=[];
    const a=mkApp(seed,{files:FILES.slice(0,3).concat('js/gatepass.js','js/fabric.js','js/embellishments.js'),session:o.session,globals:{confirm:m=>{asked.push(String(m));return yes;}}});
    a.run('globalThis.fabReleaseForPO=window.fabReleaseForPO');   // in a browser window.X IS the global
    a.run('allPOs='+J([o.po||po(10)])+';allFabricMovements=[];allFabricInventory='+J(Object.keys(mem).map(k=>Object.assign({_id:k},mem[k]))));
    a.asked=asked;
    a.r=c=>{let x;[K1,K2].forEach(k=>{x=x||a.db.get('fabric_inventory/'+k).rolls.find(r=>r.rollCode===c);});return x;};
    a.stock=()=>J([K1,K2].map(k=>a.db.get('fabric_inventory/'+k)));
    a.moves=()=>[...a.db.store.keys()].filter(k=>k.indexOf('fabric_movements/')===0).map(k=>a.db.get(k));
    a.page=()=>{a.run('currentPage="po-detail";viewingPO="PO-010";renderDetailPage()');return a.el('main-content').innerHTML;};
    a.said=()=>a.toasts().join('|');
    return a;
  };
  const cancel=a=>a.run('window.cancelPO("PO-010","PO-010")');
  const CANCELLED=po(10,{poStatus:'cancelled',currentStage:null,cancelledBy:'Afnan',cancelledReason:'old'});

  s.section('held rolls: "Yes" puts them back in stock, after the cancel, in one transaction');
  {
    const a=mkRolls(true),before=STOCK();
    await cancel(a);
    s.eq('the PO is cancelled',a.db.get('pos/PO-010').poStatus,'cancelled');
    s.eq('asked once',a.asked.length,1);
    s.ok('the question names exactly this PO\'s held rolls',/3 fabric roll\(s\).*\nA1, A2, RB1\n/.test(a.asked[0]),a.asked[0]);
    s.eq('all three (two fabrics) are in stock at the saved weight, no longer held',J(['A1','A2','RB1'].map(c=>[a.r(c).status,a.r(c).reservedPO||null,a.r(c).weight])),J([['in_stock',null,20],['in_stock',null,15],['in_stock',null,4]]));
    s.eq('another PO\'s held roll, an issued roll and a partly used roll are not touched',J(['A3','A4','A5'].map(a.r)),J(before[K1].rolls.slice(2)));
    s.ok('one commit holds both fabrics, after the cancel commit',a.db.log.commits.length===2&&a.db.log.commits[1].filter(x=>/^set:fabric_inventory/.test(x)).length===2,J(a.db.log.commits));
    s.ok('the stock log says cancelled, not deleted',a.moves().length===2&&a.moves().every(m=>m.type==='release'&&m.note==='Put back in stock — PO PO-010 cancelled'),J(a.moves()));
    s.ok('the toast says so',/PO-010 cancelled ✓.*3 fabric roll\(s\) put back in stock\./.test(a.said()),a.said());
    s.ok('the PO page has no button any more',a.page().indexOf('poPutRollsBack')<0);
  }

  s.section('held rolls: "No / not sure" keeps them held; none held = not asked');
  {
    const a=mkRolls(false),b0=a.stock();
    await cancel(a);
    s.eq('the PO is cancelled',a.db.get('pos/PO-010').poStatus,'cancelled');
    s.ok('no stock change, no stock log row',a.stock()===b0&&a.moves().length===0);
    s.ok('the toast says they are held and where to free them',/3 fabric roll\(s\) are still held for it\..*open this PO and press "Put held rolls back in stock"/.test(a.said()),a.said());
    const only=STOCK();only[K1].rolls=only[K1].rolls.slice(2);only[K2].rolls=[];
    const n=mkRolls(true,{mem:only}),n0=n.stock();
    await cancel(n);
    s.ok('a PO with only issued / used rolls: cancelled, no question, stock untouched',n.db.get('pos/PO-010').poStatus==='cancelled'&&n.asked.length===0&&n.stock()===n0&&!/fabric roll/.test(n.said()),n.said());
  }

  s.section('held rolls: the page is stale, or the release fails: the cancel stands and nothing is claimed');
  {
    const live=STOCK();live[K1].rolls[0]=roll('A1',20,{status:'issued',issuedPO:'PO-010',issuedTo:'GP-2'});live[K1].rolls[1].reservedPO='PO-011';
    const a=mkRolls(true,{live}),b0=a.stock();
    await cancel(a);
    s.eq('stale: the PO is cancelled',a.db.get('pos/PO-010').poStatus,'cancelled');
    s.ok('stale: no roll is moved, not even the one still held in the other fabric',a.stock()===b0&&a.moves().length===0);
    s.ok('stale: the toast names the rolls and claims nothing',/PO-010 cancelled ✓.*NOT put back in stock \(no longer held for this PO: A1, A2\)/.test(a.said())&&!/roll\(s\) put back/.test(a.said()),a.said());
    s.ok('no "put back" row in the activity log',!a.acts().some(x=>/put back/.test(x)),J(a.acts()));
    const f=mkRolls(true),f0=f.stock();
    f.db.fail.commit=p=>p.some(w=>/^fabric_inventory/.test(w.ref.path));
    await cancel(f);
    s.ok('refused by the database: cancelled, stock untouched, told plainly',f.db.get('pos/PO-010').poStatus==='cancelled'&&f.stock()===f0&&/cancelled ✓.*NOT put back in stock \(Missing or insufficient permissions\.\)/.test(f.said()),f.said());
    f.run('allPOs[0]='+J(Object.assign({fbKey:'PO-010'},f.db.get('pos/PO-010'))));
    s.ok('the button is on the page to try again',f.page().indexOf("window.poPutRollsBack('PO-010')")>0);
    f.db.fail.commit=null;
    await f.run('window.poPutRollsBack("PO-010")');
    s.eq('and the second try frees them',J(['A1','A2','RB1'].map(c=>f.r(c).status)),J(['in_stock','in_stock','in_stock']));
    const c=mkRolls(true),c0=c.stock();
    c.db.fail.commit=()=>true;
    await cancel(c);
    s.ok('a cancel that FAILS frees nothing',c.db.get('pos/PO-010').poStatus!=='cancelled'&&c.stock()===c0,c.said());
  }

  s.section('held rolls: the button on a PO that was cancelled before');
  {
    const a=mkRolls(true,{po:CANCELLED}),h=a.page();
    s.ok('the page names the rolls and has the button',/3 fabric roll\(s\) are still held for this PO: A1, A2, RB1/.test(h)&&h.indexOf('Put held rolls back in stock</button>')>0);
    await a.run('window.poPutRollsBack("PO-010")');
    s.ok('the same question, then only this PO\'s rolls are freed',a.asked.length===1&&/still uncut/.test(a.asked[0])&&a.r('A1').status==='in_stock'&&a.r('A3').status==='reserved'&&a.r('A4').status==='issued');
    s.eq('the PO itself is not rewritten',J(a.db.get('pos/PO-010')),J(CANCELLED));
    s.ok('the redrawn page has no button',a.el('main-content').innerHTML.indexOf('poPutRollsBack')<0);
    const n=mkRolls(false,{po:CANCELLED}),n0=n.stock();
    await n.run('window.poPutRollsBack("PO-010")');
    s.eq('"No" changes nothing',n.stock(),n0);
    const m=mkRolls(true,{po:CANCELLED,session:{uid:'u3',u:'arfat',name:'Arfat',role:'manager'}}),m0=m.stock();
    s.ok('someone who cannot cancel sees no button',m.page().indexOf('poPutRollsBack')<0);
    await m.run('window.poPutRollsBack("PO-010")');
    s.ok('and calling it is refused',m.stock()===m0&&/Not authorized/.test(m.said()));
    const l=mkRolls(true),l0=l.stock();
    s.ok('a PO that is not cancelled has no button',l.page().indexOf('poPutRollsBack')<0);
    await l.run('window.poPutRollsBack("PO-010")');
    s.ok('and calling it does nothing',l.stock()===l0&&l.asked.length===0);
  }

  return s;
};

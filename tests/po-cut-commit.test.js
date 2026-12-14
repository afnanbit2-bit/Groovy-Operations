/* ─────────────────────────────────────────────────────────────────────────
   tests/po-cut-commit.test.js — poCutCommit (js/pos.js), extracted from markCuttingDone.

   PO flow redesign, Phase 1: the transaction at the heart of "Mark cutting done" (fabric
   deduction, bundles, bundle counter, the PO update) became a function, poCutCommit, so a
   later flow:2 caller can reuse it. For every legacy PO it must be a pure move.

   Evidence that it IS a pure move: tests/po-legacy-golden.test.js (Phase 0, captured from the
   code before the extraction) and tests/po-cutting.test.js (1,000+ assertions) pass UNMODIFIED.
   This suite adds (a) markCuttingDone's complete write set for a matrix of scenarios, with the
   exact expected documents written out by hand, and (b) the new paths only a flow:2 caller uses
   (consume.mode 'recorded', extraPo, history, reuse), which legacy never passes.
   module.exports.snapshot(posFile) runs the same scenarios against any copy of js/pos.js, which
   is how the extraction was compared with the original side by side (see CLAUDE.md).

   Not covered: a real Firestore or SDK, a browser, a phone.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');

const NOW=Date.UTC(2026,9,10,22,30,0);              // 11 Oct 03:30 PKT
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
const OWNER={uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op',stages:null};
const ST=['cutting','bundling','stitching','printing','washing','qc'];
function po1(o){
  const stages={};ST.forEach(k=>stages[k]={done:false,doneAt:null,doneBy:null,dueDate:'',notes:''});
  return Object.assign({id:'PO-001',fbKey:'PO-001',name:'Live In Pants',code:'GD007',qty:100,sizes:{S:50,M:50},poStatus:'in_production',currentStage:'cutting',stages,totalRoll:'12',createdAt:'2026-10-01'},o||{});
}
function store(seed){
  const docs=new Map(),ver=new Map();const rec={commits:[],plain:[],txRuns:0};
  const put=(p,v)=>{docs.set(p,clone(v));ver.set(p,(ver.get(p)||0)+1);};
  Object.keys(seed).forEach(p=>put(p,seed[p]));
  const dref=(c,i)=>({_p:c+'/'+i,_c:c});
  const setPath=(obj,p,val)=>{const ks=p.split('.');let o=obj;for(let i=0;i<ks.length-1;i++){if(typeof o[ks[i]]!=='object'||o[ks[i]]===null)o[ks[i]]={};o=o[ks[i]];}o[ks[ks.length-1]]=val;};
  const snap=p=>({id:p.split('/').pop(),exists:()=>docs.has(p),data:()=>clone(docs.get(p))});
  const api={
    doc:(_a,...parts)=>dref(parts[0],parts.slice(1).join('/')),collection:(_d,n)=>({_c:n}),
    query:(c,...cons)=>({_c:c._c,cons:cons.filter(Boolean)}),where:(f,op,v)=>({k:'where',f,op,v}),orderBy:()=>({k:'o'}),limit:()=>({k:'l'}),
    getDocs:async q=>({docs:[...docs.keys()].filter(p=>p.indexOf(q._c+'/')===0&&p.split('/').length===2).filter(p=>(q.cons||[]).every(c=>c.k!=='where'||docs.get(p)[c.f]===c.v)).map(p=>({id:p.split('/')[1],data:()=>clone(docs.get(p))}))}),
    getDoc:async r=>snap(r._p),
    updateDoc:async(r,patch)=>{rec.plain.push({op:'update',path:r._p,data:clone(patch)});},
    setDoc:async(r,data)=>{rec.plain.push({op:'set',path:r._p,data:clone(data)});},
    addDoc:async()=>({id:'new'}),deleteDoc:async()=>{},
    runTransaction:async(_d,fn)=>{
      for(let attempt=0;attempt<4;attempt++){
        rec.txRuns++;
        const reads={},ws=[];let wrote=false;
        const tx={
          async get(r){if(wrote)throw new Error('reads before writes');reads[r._p]=ver.get(r._p)||0;return snap(r._p);},
          set(r,data,o){wrote=true;ws.push({op:'set',path:r._p,data:clone(data),merge:!!(o&&o.merge)});return tx;},
          update(r,patch){wrote=true;ws.push({op:'update',path:r._p,data:clone(patch)});return tx;},
          delete(r){wrote=true;ws.push({op:'delete',path:r._p});return tx;}
        };
        const res=await fn(tx);
        if(rec.failCommit){const m=rec.failCommit;rec.failCommit=null;throw new Error(m);}
        if(Object.keys(reads).some(p=>(ver.get(p)||0)!==reads[p]))continue;
        ws.forEach(w=>{if(w.op==='update'&&!docs.has(w.path))throw new Error('No document to update: '+w.path);});
        ws.forEach(w=>{
          if(w.op==='set'){if(w.merge&&docs.has(w.path))put(w.path,Object.assign(clone(docs.get(w.path)),w.data));else put(w.path,w.data);}
          else if(w.op==='update'){const cur=clone(docs.get(w.path));Object.keys(w.data).forEach(k=>setPath(cur,k,clone(w.data[k])));put(w.path,cur);}
          else docs.delete(w.path);
        });
        if(ws.length)rec.commits.push(ws);
        return res;
      }
      throw new Error('contention');
    }
  };
  return{docs,rec,api,get:p=>clone(docs.get(p)),ids:col=>[...docs.keys()].filter(p=>p.indexOf(col+'/')===0&&p.split('/').length===2).map(p=>p.split('/')[1]).sort()};
}
const INV=[{_id:'k',fabType:'Denim',gsm:300,color:'Blue',unit:'kg',totalWeight:100,rolls:[{rollCode:'R1',weight:20,status:'in_stock'},{rollCode:'R2',weight:30,status:'in_stock'}]}];
// One device. o.engine: 'ok' | 'skip' (R2 skipped) | 'throw'.
function boot(o){
  o=o||{};
  const st=store(o.seed||{'pos/PO-001':po1(o.po),'counters/main':{bundles:40}});
  if(o.stale){const real=st.api.getDoc;st.api.getDoc=async r=>(o.stale[r._p]?{id:r._p.split('/').pop(),exists:()=>true,data:()=>clone(o.stale[r._p])}:real(r));}   // the early read sees an OLD copy; the transaction sees the truth
  const calls={fab:[],emb:[],pages:[]};
  const q=o.qty||{S:50,M:50};
  const app=loadApp({files:[o.posFile||'js/pos.js'],session:OWNER,globals:Object.assign({},st.api,{
    Date:FixedDate,currentPage:'stage-work',allPOs:[],allPasses:[],allReturns:[],allFabricIn:[],allGPEditRequests:[],allFabricMovements:[],
    allFabricInventory:clone(o.inv||[]),currentBundles:[],viewingPO:null,stageWorkPO:null,
    cutState:{poId:'PO-001',actualQty:Object.assign({XS:0,S:0,M:0,L:0,XL:0,'2XL':0},q),pendingBundles:o.pend||[{tempId:1,size:'S',units:30},{tempId:2,size:'S',units:q.S-30},{tempId:3,size:'M',units:q.M}]},
    _fabInvUpsert:async x=>{
      calls.fab.push(clone(x));
      if(o.engine==='throw'){const e=new Error('roll R1 is not issuable');e.code='fabric/rolls-unavailable';throw e;}
      return{movCodes:x.removeRollCodes,movQty:0,skipped:o.engine==='skip'?['R2']:[]};
    },
    embOnCuttingDone:async(p,s)=>{calls.emb.push(clone({po:p,sizes:s}));}
  })});
  const sh=fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8');
  app.run(/const STAGES=\[[\s\S]*?\n\];/.exec(sh)[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
  app.ctx.window.showPage=p=>calls.pages.push(p);
  app.run('allPOs=['+JSON.stringify(Object.assign(po1(o.po)))+']');
  if(o.fab){app.el('cut-fab-stock').value='k';app.run("_cutFabRolls=[{rollCode:'R1',weight:20},{rollCode:'R2',weight:30}]");}
  if(o.wt)app.el('cut-weight').value=o.wt;
  if(o.rolls!==undefined)app.el('cut-rolls').value=o.rolls;
  return{app,st,calls};
}
const SCENARIOS={
  plain:{},
  fabric_deducted:{fab:true,inv:INV,wt:'50',rolls:'2'},
  fabric_one_skipped:{fab:true,inv:INV,wt:'50',rolls:'2',engine:'skip'},
  fabric_engine_throws:{fab:true,inv:INV,wt:'50',rolls:'2',engine:'throw'},
  override_used:{po:{cutOverride:{by:'afnan',at:'2026-10-09T10:00:00.000Z',reason:'extra'}},qty:{S:100,M:100}},
  weight_without_rolls:{wt:'41.5'},
  counter_missing:{seed:{'pos/PO-001':po1()}},
  blocked_at_bundling:{po:{currentStage:'bundling'}},
  blocked_in_the_transaction:{po:{currentStage:'bundling'},stale:{'pos/PO-001':po1()}}
};
// The write set of markCuttingDone for every scenario, as plain data (also used to compare two copies of js/pos.js).
async function snapshot(posFile){
  const out={};
  for(const name of Object.keys(SCENARIOS)){
    const d=boot(Object.assign({},SCENARIOS[name],{posFile}));
    await d.app.run("window.markCuttingDone('PO-001')");
    out[name]={commits:d.st.rec.commits,plain:d.st.rec.plain,fab:d.calls.fab,emb:d.calls.emb,toasts:d.app.state.toasts.slice(),activity:(d.app.state.activity||[]).slice(),pages:d.calls.pages,
      docs:[...d.st.docs.keys()].sort().map(p=>[p,d.st.get(p)])};
  }
  return out;
}
const run=(d,input)=>d.app.run('poCutCommit('+JSON.stringify(input)+')');
const base=(o)=>Object.assign({fbKey:'PO-001',po:{id:'PO-001'},actual:{XS:0,S:50,M:50,L:0,XL:0,'2XL':0},pend:[{size:'S',units:30},{size:'S',units:20},{size:'M',units:50}],cutWt:0,cutRolls:'',reuse:null,consume:{mode:'inventory',stockKey:'',rolls:[]}},o||{});

module.exports=async function(){
  const s=suite('po-cut-commit');

  s.section('markCuttingDone still writes exactly what it wrote: the plain cut, written out by hand');
  {
    const d=boot();await d.app.run("window.markCuttingDone('PO-001')");
    s.eq('one commit',d.st.rec.commits.length,1);
    s.eq('no write outside the transaction',d.st.rec.plain.length,0);
    s.eq('paths in order: three bundles, the counter, the PO',d.st.rec.commits[0].map(w=>w.op+':'+w.path).join(','),'set:bundles/B-0041,set:bundles/B-0042,set:bundles/B-0043,update:counters/main,update:pos/PO-001');
    const b=d.st.get('bundles/B-0041');
    s.eq('bundle B-0041',JSON.stringify(b),JSON.stringify({bundleId:'B-0041',bundleNumber:41,poId:'PO-001',size:'S',units:30,stage:'cutting',bundlingDone:false,stitchingDone:false,qcStatus:null,qcReason:'',createdBy:'Afnan',createdAt:'2026-10-11',ts:NOW}));
    s.eq('counter',JSON.stringify(d.st.rec.commits[0][3].data),JSON.stringify({bundles:43}));
    const p=d.st.rec.commits[0][4].data;
    s.eq('the PO update, key for key',JSON.stringify(p),JSON.stringify({currentStage:'bundling',cutQty:{XS:0,S:50,M:50,L:0,XL:0,'2XL':0},cutBySize:{XS:0,S:50,M:50,L:0,XL:0,'2XL':0},cutBy:'Afnan',cutAt:new Date(NOW).toISOString(),cutDate:'2026-10-11',bundleIds:['B-0041','B-0042','B-0043'],totalWeight:'',avgPerUnit:'','stages.cutting.done':true,'stages.cutting.doneAt':new Date(NOW).toISOString(),'stages.cutting.doneBy':'Afnan'}));
    s.eq('the embellishment top-up still runs with the new bundle ids',JSON.stringify(d.calls.emb[0]&&d.calls.emb[0].po.bundleIds),JSON.stringify(['B-0041','B-0042','B-0043']));
    s.eq('it goes to My Work',d.calls.pages.join(),'my-work');
  }
  {
    const d=boot(SCENARIOS.fabric_deducted);await d.app.run("window.markCuttingDone('PO-001')");
    s.eq('with rolls: the engine is called ONCE with tolerateMissing and the rolls, BEFORE the commit',JSON.stringify(d.calls.fab.map(x=>[x.removeRollCodes,x.tolerateMissing,x.sourceCol,x.sourceId])),JSON.stringify([[['R1','R2'],true,'pos','PO-001']]));
    const p=d.st.get('pos/PO-001');
    s.ok('the PO records what was consumed, the cut weight, the rolls and the average',JSON.stringify([p.fabricConsumed,p.totalWeight,p.totalRoll,p.avgPerUnit])===JSON.stringify([{fabType:'Denim',gsm:300,color:'Blue',rollCodes:['R1','R2'],qty:50},50,'2','500g']),JSON.stringify([p.fabricConsumed,p.totalWeight,p.totalRoll,p.avgPerUnit]));
    s.ok('no failure is recorded',p.fabricConsumeFailed===undefined);
  }
  {
    const d=boot(SCENARIOS.fabric_one_skipped);await d.app.run("window.markCuttingDone('PO-001')");
    const p=d.st.get('pos/PO-001');
    s.eq('a skipped roll: only the taken one is consumed',JSON.stringify(p.fabricConsumed.rollCodes),JSON.stringify(['R1']));
    s.ok('and the failure is recorded with its code, partial:true',p.fabricConsumeFailed&&p.fabricConsumeFailed.code==='fabric/rolls-skipped'&&p.fabricConsumeFailed.partial===true&&p.fabricConsumeFailed.rollCodes[0]==='R2',JSON.stringify(p.fabricConsumeFailed));
    s.ok('the cut is saved regardless',p.cutAt!=null);
  }
  {
    const d=boot(SCENARIOS.fabric_engine_throws);await d.app.run("window.markCuttingDone('PO-001')");
    const p=d.st.get('pos/PO-001');
    s.ok('the engine throws: the cut is still saved, the failure recorded',p.cutAt!=null&&p.fabricConsumeFailed&&p.fabricConsumeFailed.code==='fabric/rolls-unavailable'&&p.fabricConsumed===undefined,JSON.stringify(p.fabricConsumeFailed));
  }
  {
    const d=boot(SCENARIOS.override_used);await d.app.run("window.markCuttingDone('PO-001')");
    const p=d.st.get('pos/PO-001');
    s.ok('an owner-approved variance is stamped on the override',p.cutOverride.usedAt===new Date(NOW).toISOString()&&p.cutOverride.actualTotal===200&&p.cutOverride.pct===200&&p.cutOverride.by==='afnan');
  }
  {
    const d=boot(SCENARIOS.blocked_at_bundling);await d.app.run("window.markCuttingDone('PO-001')");
    s.eq('a PO no longer at cutting: nothing is written',d.st.rec.commits.length+d.st.rec.plain.length,0);
    s.ok('and it says so',/no longer at cutting/.test(d.app.state.toasts.join('|')),d.app.state.toasts.join('|'));
  }
  {
    const d=boot(SCENARIOS.blocked_in_the_transaction);await d.app.run("window.markCuttingDone('PO-001')");
    s.eq('moved on another device between the early read and the commit: nothing is written',d.st.rec.commits.length+d.st.rec.plain.length,0);
    s.ok('the screen is told, from the transaction\'s own answer',/no longer at cutting/.test(d.app.state.toasts.join('|')),d.app.state.toasts.join('|'));
  }
  {
    const d=boot(SCENARIOS.counter_missing);await d.app.run("window.markCuttingDone('PO-001')");
    s.ok('no counter document: it is created with the last bundle number',JSON.stringify(d.st.rec.commits[0].filter(w=>w.path==='counters/main').map(w=>[w.op,w.merge,w.data]))===JSON.stringify([['set',true,{bundles:3}]]));
  }

  s.section('poCutCommit directly: the result shape and the blocked path');
  {
    const d=boot();
    const r=await run(d,base());
    s.ok('ok result: ids, total, usedOverride, no fabric failure',r.ok===true&&JSON.stringify(r.ids)===JSON.stringify(['B-0041','B-0042','B-0043'])&&r.total===100&&r.usedOverride===false&&r.fabricFail===null&&r.consumedFromInv===null,JSON.stringify(r));
    const e=boot({po:{currentStage:'bundling'}});
    const r2=await run(e,base());
    s.ok('blocked: {blocked, live}, nothing written',r2.ok===undefined&&r2.blocked&&r2.blocked.state==='wrongStage'&&r2.live&&r2.live.currentStage==='bundling'&&e.st.rec.commits.length===0,JSON.stringify(r2).slice(0,200));
    const f=boot();
    const r3=await run(f,base({actual:{XS:0,S:10,M:10,L:0,XL:0,'2XL':0},pend:[{size:'S',units:10},{size:'M',units:10}]}));
    s.ok('outside the gate: blocked as a range, nothing written',r3.blocked&&r3.blocked.state==='range'&&f.st.rec.commits.length===0);
    const g=boot();g.st.rec.failCommit='Missing or insufficient permissions';
    let threw=null;try{await run(g,base());}catch(x){threw=x.message;}
    s.eq('a commit failure propagates (the caller words it)',threw,'Missing or insufficient permissions');
    s.eq('and nothing was written',g.st.rec.commits.length,0);
  }

  s.section('consume modes');
  {
    const d=boot({inv:INV});
    const r=await run(d,base({cutWt:50,consume:{mode:'inventory',stockKey:'k',rolls:[{rollCode:'R1',weight:20},{rollCode:'R2',weight:30}]}}));
    s.ok('inventory: engine once, consumed reported',d.calls.fab.length===1&&r.consumedFromInv&&r.consumedFromInv.qty===50,JSON.stringify(r));
    const again=await run(d,base({cutWt:50,reuse:r.ids,consume:{mode:'inventory',stockKey:'k',rolls:[{rollCode:'R1',weight:20},{rollCode:'R2',weight:30}]}}));
    s.ok('a repeat for the same rolls is not deducted twice (the signature remembers it)',d.calls.fab.length===1&&again.blocked&&again.blocked.state==='done',JSON.stringify(again).slice(0,160));
    const e=boot({inv:INV});
    const r2=await run(e,base({consume:{mode:'inventory',stockKey:'',rolls:[{rollCode:'R1',weight:20}]}}));
    s.ok('inventory mode with no stock picked: no engine call',e.calls.fab.length===0&&r2.consumedFromInv===null);
    const g=boot({inv:INV});
    const r3=await run(g,base({consume:{mode:'recorded',consumed:{fabType:'Denim',gsm:300,color:'Blue',rollCodes:['R1','R2'],qty:50}}}));
    s.eq('recorded: the engine is NEVER called',g.calls.fab.length,0);
    s.eq('recorded: the consumption is stamped as given',JSON.stringify(g.st.get('pos/PO-001').fabricConsumed),JSON.stringify({fabType:'Denim',gsm:300,color:'Blue',rollCodes:['R1','R2'],qty:50}));
    s.ok('recorded: no failure recorded and the result carries the consumption',g.st.get('pos/PO-001').fabricConsumeFailed===undefined&&r3.consumedFromInv.qty===50&&r3.fabricFail===null);
    const h=boot({inv:INV});
    await run(h,base({consume:{mode:'recorded',consumed:{rollCodes:['R1']},stockKey:'k',rolls:[{rollCode:'R1',weight:20}]}}));
    s.eq('recorded ignores a stock key and rolls even if passed',h.calls.fab.length,0);
    const i=boot();
    await run(i,base({consume:{mode:'recorded'}}));
    s.ok('recorded with nothing: no fabricConsumed key at all',!('fabricConsumed' in i.st.get('pos/PO-001')));
  }

  s.section('extraPo and history (flow:2 callers only)');
  {
    const d=boot();
    await run(d,base({extraPo:{cutEntry:{rev:3,sizes:{S:50,M:50}},entryDone:true},history:{id:'1791000000000-ab12',data:{at:NOW,by:'uzaib',type:'cut_committed',reason:'data complete'}}}));
    s.eq('ONE commit holds bundles, counter, PO and the history row',d.st.rec.commits.length,1);
    s.eq('history is the last write, at pos/PO-001/history/<id>',d.st.rec.commits[0].map(w=>w.path).slice(-2).join(),'pos/PO-001,pos/PO-001/history/1791000000000-ab12');
    s.eq('the history row is stored as given',JSON.stringify(d.st.get('pos/PO-001/history/1791000000000-ab12')),JSON.stringify({at:NOW,by:'uzaib',type:'cut_committed',reason:'data complete'}));
    const p=d.st.get('pos/PO-001');
    s.ok('extraPo keys are merged into the PO update',p.entryDone===true&&p.cutEntry.rev===3);
    s.ok('and the standard cut keys are still all there',p.cutAt&&p.currentStage==='bundling'&&p.stages.cutting.done===true&&p.bundleIds.length===3);
    const e=boot();e.st.rec.failCommit='denied';
    try{await run(e,base({history:{id:'x1',data:{a:1}}}));}catch(x){}
    s.ok('a failed commit leaves no history row and no PO change',!e.st.docs.has('pos/PO-001/history/x1')&&e.st.get('pos/PO-001').cutAt===undefined);
    const f=boot();
    await run(f,base());
    s.ok('legacy passes neither: five writes, no extra keys',f.st.rec.commits[0].length===5&&!('cutEntry' in f.st.get('pos/PO-001')));
    const g=boot();
    await run(g,base({history:{id:'',data:{a:1}}}));
    s.ok('a history with no id is not written (never a document at pos/PO-001/history/)',g.st.rec.commits[0].length===5);
  }

  s.section('bundles already on file are reused, not minted again');
  {
    const d=boot({seed:{'pos/PO-001':po1(),'counters/main':{bundles:40}}});
    const r=await run(d,base({reuse:['B-0007','B-0008','B-0009']}));
    s.eq('no bundle documents and no counter write',d.st.rec.commits[0].map(w=>w.path).join(),'pos/PO-001');
    s.eq('the PO points at the existing ids',JSON.stringify(d.st.get('pos/PO-001').bundleIds),JSON.stringify(['B-0007','B-0008','B-0009']));
    s.eq('and the result says so',JSON.stringify(r.ids),JSON.stringify(['B-0007','B-0008','B-0009']));
  }

  s.section('source: the move, not a rewrite');
  {
    const src=fs.readFileSync(path.join(ROOT,'js/pos.js'),'utf8');
    const mcd=src.slice(src.indexOf('window.markCuttingDone=async function'),src.indexOf('// ── Bundling stage (damage tracking'));
    s.ok('markCuttingDone no longer holds the transaction or the engine call',!/runTransaction\(|_fabInvUpsert\(/.test(mcd));
    s.ok('markCuttingDone calls poCutCommit once',(mcd.match(/poCutCommit\(/g)||[]).length===1);
    s.ok('it still reads the DOM, keeps the busy flag and the toasts',/cut-weight/.test(mcd)&&/_poCutBusy\[fbKey\]=true/.test(mcd)&&/showToast\(/.test(mcd)&&/logActivity\('Stage done'/.test(mcd));
    const fn=src.slice(src.indexOf('async function poCutCommit'),src.indexOf('window.markCuttingDone=async function'));
    s.ok('poCutCommit does not touch the DOM or the toasts',!/document\.|showToast|window\.showPage|logActivity/.test(fn));
    s.ok('the fabric engine is called with tolerateMissing:true and OUTSIDE the transaction (before runTransaction)',fn.indexOf('tolerateMissing:true')>0&&fn.indexOf('tolerateMissing:true')<fn.indexOf('runTransaction('));
  }
  return s;
};
module.exports.snapshot=snapshot;

/* QC Department phases 0 and 1 (16 Dec 2026): the lifecycle of a NEW-STYLE (flow:2) PO after make-live.
     Draft -> In progress -> Live (make-live now lands at currentStage 'qc') -> QC (receiving started: pos.qcStartedAt/By)
       -> Done (every unit received or the close accepted: currentStage 'completed', qcReconClosedAt/By; poStatus stays in_production)
   Held here by driving the REAL js/ph-core.js, js/ph-write.js and js/ph-qc-write.js (and, for the classic refusals, js/pos.js and
   js/production.js) over an in-memory Firestore with real transaction semantics that records every read and write:
     - phQcTolerance: 2 % of the PO total, nearest piece, half up; NO tolerance under 40 units (the edges 39/40/49/50/70/100/124/125);
     - total-basis verdicts: per-size differences are flagged, never block; a legacy recon keeps its 2 %-per-size rule;
     - phStageOf self-heal: a LIVE flow:2 PO still at 'bundling' reads as 'qc'; a legacy PO at bundling is untouched;
     - the first lot of a flow:2 PO creates a recon with tolPct 2 / tolBasis 'total', stamps qcStartedAt/By and heals the stage;
     - the optional lot `bundles` list (cleaned, at most 60); the close completes a flow:2 PO WITHOUT bundle pass/fail;
     - a short close (below the tolerance) is a manager's, with a reason; reopen (owners) returns Done to QC;
     - phQcStartReceiving: stamped once (idempotent), flow:2 and live only, QC ops only, offline refused;
     - the classic Final QC button and classic packing receiving refuse a flow:2 PO and write nothing.
   Each important guard is reverted once in a scratch copy of the source and a named check must FAIL.
   NOT proved here: the rules engine (tests/rules-emulator-ph.js runs the writers against the real emulator), real Firestore, a screen. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const FILES=['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js','js/vendor-pass.js'];
const T0=Date.UTC(2026,11,16,6,0,0);
const P='PO-366';
const PEOPLE={faizan:{u:'faizan',name:'Faizan'},afnan:{u:'afnan',name:'Afnan'},ammar:{u:'ammar',name:'Ammar'},mustafa:{u:'mustafa',name:'Mustafa'},
  uzaib:{u:'uzaib',name:'Kashif'},arfat:{u:'arfat',name:'Arfat'},raees:{u:'raees',name:'Raees'},haris:{u:'haris',name:'Haris'},shahmeer:{u:'shahmeer',name:'Shahmeer'}};

function makeFake(o){
  o=o||{};
  const store={};const log={reads:[],writes:[],queries:[],tx:0};
  const clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
  const has=p=>Object.prototype.hasOwnProperty.call(store,p);
  // update() with dotted keys ('stages.qc.done') sets the nested path, like Firestore
  const upd=(p,d)=>{const cur=clone(store[p])||{};Object.keys(d).forEach(k=>{const parts=k.split('.');let o=cur;for(let i=0;i<parts.length-1;i++){if(!o[parts[i]]||typeof o[parts[i]]!=='object')o[parts[i]]={};o=o[parts[i]];}o[parts[parts.length-1]]=clone(d[k]);});store[p]=cur;};
  const snapDoc=p=>({id:p.split('/').pop(),exists:()=>has(p),data:()=>clone(store[p]),metadata:{fromCache:false}});
  const api={db:{},
    doc:(db,...s)=>({path:s.join('/'),id:s[s.length-1]}),collection:(db,...s)=>({path:s.join('/'),isCol:true}),
    where:(f,op,v)=>({where:[f,op,v]}),limit:n=>({limit:n}),orderBy:(f,d)=>({orderBy:[f,d]}),
    query:(c,...cons)=>({path:c.path,wheres:cons.filter(x=>x&&x.where).map(x=>x.where),limit:(cons.filter(x=>x&&x.limit!==undefined)[0]||{}).limit}),
    getDoc:async r=>{log.reads.push(r.path);return snapDoc(r.path);},
    getDocs:async q=>{
      log.queries.push({path:q.path,wheres:q.wheres});
      let docs=Object.keys(store).filter(k=>k.indexOf(q.path+'/')===0&&k.slice(q.path.length+1).indexOf('/')===-1).sort();
      (q.wheres||[]).forEach(w=>{docs=docs.filter(k=>w[1]==='=='&&store[k][w[0]]===w[2]);});
      return{docs:docs.map(p=>snapDoc(p)),metadata:{fromCache:false}};
    },
    setDoc:async(r,d)=>{log.writes.push({op:'set',path:r.path,tx:0,data:clone(d)});store[r.path]=clone(d);},
    updateDoc:async(r,d)=>{log.writes.push({op:'update',path:r.path,tx:0,data:clone(d)});upd(r.path,d);},
    deleteDoc:async r=>{delete store[r.path];},
    runTransaction:async(db,fn)=>{
      const id=++log.tx;const buf=[];
      const tx={get:async r=>{log.reads.push(r.path);return snapDoc(r.path);},
        set:(r,d)=>{buf.push({op:'set',path:r.path,data:clone(d)});return tx;},
        update:(r,d)=>{if(!has(r.path)&&!buf.some(b=>b.path===r.path))throw new Error('not-found');buf.push({op:'update',path:r.path,data:clone(d)});return tx;},
        delete:r=>{buf.push({op:'delete',path:r.path});return tx;}};
      const res=await fn(tx);
      buf.forEach(b=>{log.writes.push({op:b.op,path:b.path,tx:id,data:b.data});
        if(b.op==='set')store[b.path]=b.data;else if(b.op==='update')upd(b.path,b.data);else delete store[b.path];});
      return res;}};
  return{store,log,api};
}
function mk(o){
  o=o||{};
  const fk=makeFake(o);
  const globals=Object.assign({},fk.api,{navigator:{onLine:!o.offline},auth:{currentUser:null},console:{warn(){},log(){},error(){}}},o.globals||{});
  const app=harness.loadApp({files:[],session:{u:'faizan',name:'Faizan',role:'packing'},globals});
  const mut=o.mut||{};
  for(const f of FILES){
    let src=read(f);
    (mut[f]||[]).forEach(([a,b])=>{if(src.indexOf(a)<0)throw new Error('break target missing in '+f+': '+a.slice(0,70));src=src.split(a).join(b);});
    vm.runInContext(src,app.ctx,{filename:f});
  }
  const call=async(who,expr)=>{const p=PEOPLE[who];app.ctx.session={u:p.u,name:p.name,role:'x'};return app.run('(async()=>{return await '+expr+';})()');};
  return{app,fk,store:fk.store,log:fk.log,call,run:c=>app.run(c)};
}
let tick=0;const nx=()=>T0+(++tick)*1000;
const A=(who,extra)=>J(Object.assign({actor:PEOPLE[who],now:nx()},extra||{}));
// a flow:2 PO that is LIVE: cut recorded by make-live
const f2=(over,total)=>{
  const half=total?Math.floor(total/2):50,cut=total?{S:half,M:total-half}:{S:50,M:50};
  return Object.assign({id:P,flow:2,qty:total||100,code:'GAT012',name:'Effortless Tee',poStatus:'in_production',currentStage:'qc',
    stages:{cutting:{done:true}},cutQty:cut,cutBySize:cut,cutDate:'2026-12-14',cutAt:'2026-12-14T10:00:00.000Z',cutBy:'Kashif',
    cutEntry:{rev:2,committedAt:T0-86400000,committedBy:'uzaib',passId:'GP-500'},liveAt:T0-86400000,liveBy:'uzaib',packingReceipts:[]},over||{});
};
const seed=(m,over,total)=>{m.store['pos/'+P]=f2(over,total);};
const hist=m=>Object.keys(m.store).filter(k=>k.indexOf('pos/'+P+'/history/')===0).map(k=>m.store[k]);
const add=(m,who,sizes,rev,extra)=>m.call(who,'phQcAddLot("'+P+'",'+J(Object.assign({sizes:sizes},extra||{}))+','+A(who,{expectedRev:rev,rand:'r'+String(tick+1).padStart(3,'0').slice(-3)})+')');
const close=(m,who,rev,extra)=>m.call(who,'phQcClose("'+P+'",'+A(who,Object.assign({expectedRev:rev},extra||{}))+')');
const pos=m=>m.store['pos/'+P];

async function checks(mut){
  const R={};const K=(k,v)=>{R[k]=!!v;};
  const base=mk({mut});
  const c=name=>base.run(name);
  // ── pure: the tolerance ──
  const tol=n=>base.run('phQcTolerance('+n+')');
  const T=[[0,0,true],[1,0,true],[25,0,true],[39,0,true],[40,1,false],[49,1,false],[50,1,false],[70,1,false],[74,1,false],[75,2,false],[100,2,false],[124,2,false],[125,3,false],[200,4,false]];
  K('phQcTolerance: under 40 units no tolerance at all (0, 1, 25, 39 are exact)',T.filter(t=>t[0]<40).every(t=>tol(t[0]).pieces===0&&tol(t[0]).exact===true));
  K('phQcTolerance: 40 and up is 2 % of the total, nearest piece, half up (40->1, 49->1, 50->1, 70->1, 74->1, 75->2, 100->2, 124->2, 125->3, 200->4)',T.filter(t=>t[0]>=40).every(t=>tol(t[0]).pieces===t[1]&&tol(t[0]).exact===false));
  K('phQcTolerance: junk (text, a fraction, negative, nothing) is exact, never a throw',[null,undefined,'x',-5,1.5,NaN].every(v=>{const r=base.run('phQcTolerance('+J(v===undefined?null:v)+')');return r.pieces===0&&r.exact===true;}));
  // ── pieces at an outside vendor (js/vendor-pass.js), judged on the server's passes ──
  { const m=mk({mut}),gp=x=>{m.store['gatepasses/GP-7']=Object.assign({id:'GP-7',poId:P,gpType:'garments',gpReason:'process',purpose:'Sublimation',dest:'Aqib',expectReturn:true,totalUnits:100,returnedQty:90},x);};
    seed(m);gp();
    const over=await add(m,'faizan',{S:50,M:41},0),r=await add(m,'faizan',{S:50,M:40},0),held=await close(m,'faizan',1);
    K('vendor: 91 of the 90 that are back is refused and nothing is saved; 90 is received; the close is refused while 10 are out',!over.ok&&over.code==='at_vendor'&&/Only 90 more pieces/.test(over.error)&&r.ok&&r.rev===1&&!held.ok&&held.code==='at_vendor'&&/GP-7: 10 pieces are still at Aqib/.test(held.error));
    gp({expectReturn:false,closedShort:true});
    const no=await close(m,'faizan',1),c=await close(m,'mustafa',1),v=c.ok&&c.recon.closeVerdict;
    K('vendor: 10 confirmed lost there, 90 received: QC is sent to a manager in words; a manager closes with no reason to type, the reason names the pass, the verdict keeps the cut 100, lost 10, expected 90',!no.ok&&/Afnan, Ammar or Mustafa/.test(no.error)&&c.ok&&v.total.cut===100&&v.total.lost===10&&v.total.expected===90&&v.total.diff===-10&&c.recon.cutLock.total===100&&/10 lost at Aqib, GP-7/.test(J(c.recon)));
    const w=mk({mut});seed(w);w.store['gatepasses/GP-7']={id:'GP-7',poId:P,gpType:'garments',gpReason:'process',purpose:'Sublimation',dest:'Aqib',closedShort:true,expectReturn:false,totalUnits:100,returnedQty:98};
    await add(w,'faizan',{S:50,M:48},0);const wc=await close(w,'faizan',1);
    K('vendor: 2 lost of 100 is inside the tolerance: QC closes it plain, the cut stays 100 and the loss is written apart',wc.ok&&wc.recon.closeVerdict.total.cut===100&&wc.recon.closeVerdict.total.recv===98&&wc.recon.closeVerdict.total.lost===2);
    // garment dye: QC counts once, the dye pass is made after it
    const y=mk({mut}),dp=x=>{y.store['gatepasses/GP-8']=Object.assign({id:'GP-8',poId:P,gpType:'garments',gpReason:'process',purpose:'Garment dye',dest:'Febknit',expectReturn:true,totalUnits:100,returnedQty:0},x);};
    seed(y,{work:{dye:true}});await add(y,'faizan',{S:50,M:50},0);const y1=await close(y,'faizan',1),y1m=await close(y,'mustafa',1);dp();const y2=await close(y,'faizan',1);dp({expectReturn:false,returnedQty:100});const y3=await close(y,'faizan',1);
    K('garment dye: no close while its pass was never made (QC and manager alike), none while it is out; when it is back, QC closes with the count of the one receipt',!y1.ok&&/Make the gate pass for Febknit/.test(y1.error)&&!y1m.ok&&!y2.ok&&/GP-8: 100 pieces are still at Febknit/.test(y2.error)&&y3.ok&&y3.recon.closeVerdict.total.recv===100);
    const z=mk({mut});seed(z,{work:{dye:true}});await add(z,'faizan',{S:50,M:50},0);const z1=await close(z,'faizan',1,{drop:['dye'],reason:'Dyed in October'}),z2=await close(z,'mustafa',1,{drop:['dye'],reason:'Dyed in October'});
    K('garment dye: a manager may close without the pass, with a reason; QC may not',!z1.ok&&z2.ok&&/Dyed in October/.test(J(z.store)));
    // an outside job that never got its gate pass (tester, 28 Dec: PO-413, PO-427)
    const JB=[{kind:'printing',vendor:'Asghar Printing'},{kind:'embroidery',vendor:'Nisa Embroidery'}],back={expectReturn:false,returnedQty:100,purpose:'Printing',dest:'Asghar Printing'};
    const e=mk({mut});seed(e,{jobs:JB});e.store['gatepasses/GP-9']=Object.assign({id:'GP-9',poId:P,gpType:'garments',gpReason:'process',totalUnits:100,items:[{size:'S',units:50},{size:'M',units:50}]},back);
    await add(e,'faizan',{S:50,M:50},0);
    const e1=await close(e,'faizan',1),e2=await close(e,'mustafa',1),e3=await close(e,'mustafa',1,{drop:['embroidery']}),e4=await close(e,'mustafa',1,{drop:['printing'],reason:'Customer took it plain'}),n0=J(e.store);
    K('an outside job without a gate pass: QC and a manager are refused, the job and the next step are named, nothing is saved; a manager needs a reason and must have seen that job',[e1,e2,e4].every(x=>!x.ok&&x.code==='job_undone')&&/^Embroidery is not done\. Make the gate pass for Nisa Embroidery and record the return first\./.test(e1.error)&&!e3.ok&&/Write why Embroidery is not done/.test(e3.error)&&!/closed/.test(J(e.store['po_qc_recon/'+P].status))&&n0.indexOf('dropReason')<0);
    const e5=await close(e,'mustafa',1,{drop:['embroidery'],reason:'Customer took it plain'}),rc=e.store['po_qc_recon/'+P];
    K('a manager closes with the reason: it is on the close, on the PO, in the history, and the other two get a bell; no overrides row, so the live rules take it as a plain close',e5.ok&&rc.status==='closed'&&rc.closeVerdict.dropReason==='Customer took it plain'&&rc.closeVerdict.dropped[0].kind==='embroidery'&&!(rc.overrides||[]).length&&/closed without Embroidery: Customer took it plain/.test(J(pos(e)))&&hist(e).some(h=>h.type==='qc_closed'&&h.data.dropped==='Embroidery'&&h.reason==='Customer took it plain')&&Object.keys(e.store).filter(k=>k.startsWith('hrm_notifications/')).length===2);
    const e6=await e.call('afnan','phQcReopen("'+P+'",'+A('afnan',{expectedRev:2,reason:'Embroidery is needed after all'})+')'),due=e.run('vgpDue('+J(pos(e))+',"embroidery",'+J([e.store['gatepasses/GP-9']])+')');
    K('not a dead end: an owner reopens it, the PO is back at QC and the gate pass for the job can be made',e6.ok&&pos(e).currentStage==='qc'&&!!due&&due.max===100);
    const h2=mk({mut});seed(h2,{jobs:JB});h2.store['gatepasses/GP-9']=Object.assign({},e.store['gatepasses/GP-9'],{expectReturn:true,returnedQty:0});
    K('the next step is told while the job before is still out, and for both jobs when none was sent',/^Embroidery is not done\. Printing has to come back first\. Then make the gate pass for Nisa Embroidery/.test(h2.run('vgpUndoneWhy('+J(pos(h2))+','+J([h2.store['gatepasses/GP-9']])+')'))&&/^Printing and Embroidery are not done\. Make the gate pass for Asghar Printing/.test(h2.run('vgpUndoneWhy('+J(pos(h2))+',[])')));
    // QC asks the managers: on the PO, once per count
    const q=mk({mut});seed(q);await add(q,'faizan',{S:50,M:40},0);
    const ask=(w,n)=>q.call(w,'phQcAsk("'+P+'",'+J(n)+','+A(w)+')'),q1=await ask('faizan',{recv:90,want:100}),q2=await ask('haris',{recv:90,want:100}),bells=()=>['afnan','ammar','mustafa','faizan'].map(u=>q.run('phQcAskBells('+J([pos(q)])+',"'+u+'")'));
    const b1=bells();
    K('QC asks once: the second press writes nothing; each manager gets one bell that opens the PO, QC none; no hrm_notifications row is written (the live rules refuse it from QC)',q1.ok&&!q1.already&&q2.ok&&q2.already&&pos(q).qcAsk.by==='faizan'&&b1.slice(0,3).every(l=>l.length===1&&l[0].actionUrl==='qc-dept:'+P&&/90 of 100/.test(l[0].message))&&b1[3].length===0&&!Object.keys(q.store).some(k=>k.startsWith('hrm_notifications/')));
    q.run('session={u:"ammar",name:"Ammar",role:"owner"}');await q.run('phQcAskRead("'+P+'")');const b2=bells();const q0=await ask('arfat',{recv:90,want:100});
    await add(q,'faizan',{M:5},1);const b3=bells(),q3=await ask('faizan',{recv:95,want:100});
    K('one manager dismisses it for himself only; after another receipt the question is gone and can be asked again; a person outside QC cannot ask',b2.map(l=>l.length).join()==='1,0,1,0'&&!q0.ok&&b3.every(l=>!l.length)&&q3.ok&&!q3.already);
    const o=mk({mut});o.store['pos/'+P]=f2({flow:undefined});delete o.store['pos/'+P].flow;o.store['gatepasses/GP-7']=Object.assign({},m.store['gatepasses/GP-7'],{expectReturn:true,closedShort:false});
    K('vendor: an old-style PO never looks at the passes',(await add(o,'faizan',{S:50,M:50},0)).ok&&!o.log.queries.includes('gatepasses')); }
  // ── pure: the stage self-heal ──
  const stg=po=>base.run('phStageOf('+J(po)+')');
  K('phStageOf: a LIVE flow:2 PO still at bundling reads as qc (PO-366\'s shape)',stg(f2({currentStage:'bundling'}))==='qc');
  K('phStageOf: a flow:2 PO made live with only cutAt (no cutEntry stamp) at bundling also reads qc',stg(f2({currentStage:'bundling',cutEntry:{rev:1}}))==='qc');
  K('phStageOf: a flow:2 PO at bundling that is NOT live stays bundling; a legacy PO at bundling stays bundling',stg({flow:2,poStatus:'in_production',currentStage:'bundling'})==='bundling'&&stg({poStatus:'in_production',currentStage:'bundling',cutAt:'2026-12-14T00:00:00Z'})==='bundling');
  K('phStageOf: qc stays qc, completed stays completed, a draft stays reserved',stg(f2())==='qc'&&stg(f2({currentStage:'completed'}))==='completed'&&stg({flow:2,poStatus:'reserved'})==='reserved');
  K('phNextAction: a live flow:2 PO at qc -> receive_qc; a legacy PO at qc -> complete_qc',base.run('phNextAction('+J(f2())+').action')==='receive_qc'&&base.run('phNextAction('+J({poStatus:'in_production',currentStage:'qc'})+').action')==='complete_qc');
  // ── monitoring: a live flow:2 PO sits in the QC lane and is not "stuck at cutting" ──
  { const NOW=Date.parse('2026-12-20T06:00:00Z');
    const live=o=>f2(Object.assign({releasedAt:Date.parse('2026-12-01T05:00:00Z')},o||{}));
    const pl=base.run('phPipeline('+J([live(),live({id:'PO-367',currentStage:'bundling'}),live({id:'PO-368',currentStage:'completed'})])+',{})');
    K('phPipeline: a live flow:2 PO at qc AND one still at bundling both count in the QC lane (2), none in bundling or cutting',pl.counts.qc===2&&pl.counts.bundling===0&&pl.counts.cutting===0&&pl.counts.completed===1);
    K('phLeadTime: a live flow:2 PO at qc is not stuck at cutting (its cut is done)',base.run('phLeadTime('+J(live())+',{now:'+NOW+'}).status')!=='stuck'&&base.run('phLeadTime('+J(live())+',{now:'+NOW+'}).state')==='cut');
    K('phQcGroup: a flow:2 PO healed from bundling falls in the Afloat "finishing" group, not "line"',base.run('phQcGroup({stage:phStageOf('+J(live({currentStage:'bundling'}))+'),phase:"awaiting_qc"})')==='finishing'); }
  // ── pure: total-basis verdicts ──
  const rec=(po,recon,lots)=>base.run('phQcReconcile('+J(po)+','+J(recon)+','+J(lots)+')');
  const lot=(sizes,id)=>({id:id||'L1',status:'live',sizes:sizes,total:Object.values(sizes).reduce((a,b)=>a+b,0)});
  const lock=(cut)=>({cutLock:{sizes:cut,total:Object.values(cut).reduce((a,b)=>a+b,0)},status:'locked'});
  { const r=rec(f2(),Object.assign(lock({S:50,M:50}),{tolBasis:'total',tolPct:2}),[lot({S:49,M:49})]);
    K('total basis: 98 of 100 is within (allowance 2 on the total) and ready, although each size is short by 1',r.ok&&r.verdict.state==='within'&&r.phase==='ready'&&r.canClose.floor===true&&r.verdict.total.allow===2);
    K('total basis: the per-size differences are FLAGGED (listed), never the verdict',r.verdict.flagged.length===2&&r.verdict.sizes.S.allow===0&&r.verdict.sizes.S.diff===-1);
    K('the verdict carries tolBasis total so the close can store it',r.verdict.tolBasis==='total'&&r.tolBasis==='total'); }
  { const r=rec(f2(),Object.assign(lock({S:50,M:50}),{tolBasis:'total',tolPct:2}),[lot({S:55,M:45})]);
    K('total basis: 55 + 45 = exactly the total is EXACT even though S is 5 over and M 5 under (flagged only)',r.verdict.state==='exact'&&r.phase==='ready'&&r.verdict.flagged.length===2); }
  { const r=rec(f2({qty:30},30),Object.assign(lock({S:15,M:15}),{tolBasis:'total',tolPct:2}),[lot({S:14,M:15})]);
    K('under 40 units NO tolerance: 29 of 30 is short, phase receiving, the floor cannot close it',r.verdict.state==='short'&&r.phase==='receiving'&&r.canClose.floor===false&&r.canClose.manager===true); }
  { const r=rec(f2({qty:40},40),Object.assign(lock({S:20,M:20}),{tolBasis:'total',tolPct:2}),[lot({S:19,M:20})]);
    K('exactly 40 units: one piece of tolerance (39 of 40 is within, ready)',r.verdict.state==='within'&&r.phase==='ready'); }
  { const r=rec(f2({qty:40},40),Object.assign(lock({S:20,M:20}),{tolBasis:'total',tolPct:2}),[lot({S:20,M:21,})]);
    K('41 of 40 is over inside the allowance (flagged), 42 of 40 is over_refused',r.verdict.state==='over');
    const r2=rec(f2({qty:40},40),Object.assign(lock({S:20,M:20}),{tolBasis:'total',tolPct:2}),[lot({S:21,M:21})]);
    K('42 of 40 is over beyond the allowance (short phase: a manager decides)',r2.verdict.state==='over_refused'&&r2.phase==='short'); }
  { const r=rec(f2(),lock({S:50,M:50}),[lot({S:49,M:49})]);
    K('an OLDER recon (no tolBasis) on a flow:2 PO keeps the 2 %-per-size rule (1 per size is within)',r.verdict.state==='within'&&r.verdict.sizes.S.allow===1&&r.tolBasis==='size'); }
  { const r=rec({id:P,qty:100,code:'GAT012',poStatus:'in_production',currentStage:'qc',stages:{cutting:{done:true}},cutQty:{S:50,M:50}},lock({S:50,M:50}),[lot({S:47,M:50})]);
    K('a LEGACY PO: size S short by 3 is short beyond its allowance (per-size basis, unchanged)',r.verdict.state==='short'&&r.tolBasis==='size'); }
  { const r=rec(f2(),null,[]);
    K('a flow:2 PO with no recon yet is previewed on the total (that is what its first lot will create)',r.ok&&r.tolBasis==='total'); }
  const lp=(cut,recv,lotS,o)=>base.run('phQcLotProblem('+J(cut)+','+J(recv)+','+J(lotS)+','+J(o||{})+')');
  K('phQcLotProblem total basis: a lot of 60 on size S (cut 50) is NOT refused while the total stays inside (flagged only)',lp({S:50,M:50},{},{S:60},{tolBasis:'total'})===null);
  K('phQcLotProblem total basis: a size that was not cut is accepted; per-size basis refuses it',lp({S:50,M:50},{},{L:2},{tolBasis:'total'})===null&&/not cut/.test(lp({S:50,M:50},{},{L:2})||''));
  // CHANGED 16 Dec 2026 (owner: "if you receive more it should not be hard"): a total-basis lot over cut + tolerance is ACCEPTED; the close decides.
  K('phQcLotProblem total basis: the total beyond cut + tolerance (103 of 100) is NOT refused any more (the close decides)',lp({S:50,M:50},{S:50,M:50},{S:3},{tolBasis:'total'})===null);
  K('phQcLotProblem size basis (older recon / legacy) still refuses the total beyond cut + allowance',/more than was cut in total.*allowance is 2/.test(lp({S:50,M:50},{S:50,M:50},{S:3},{})||'')||/more than was cut/.test(lp({S:50,M:50},{S:50,M:50},{S:3},{})||''));
  K('phQcLotProblem total basis, under 40 units: one over is accepted too (the close then needs a manager: exact match)',lp({S:15,M:15},{S:15,M:15},{S:1},{tolBasis:'total'})===null);

  // ── writers ──
  { const m=mk({mut});seed(m);
    const r=await add(m,'faizan',{S:49,M:49},0,{day:'2026-12-16'});
    const rc=m.store['po_qc_recon/'+P];
    K('first lot of a flow:2 PO: ok, the recon carries tolPct 2 and tolBasis total',r.ok&&rc&&rc.tolPct===2&&rc.tolBasis==='total'&&rc.status==='locked'&&rc.lotCount===1);
    K('first lot of a flow:2 PO: pos.qcStartedAt/By stamped in the same transaction',pos(m).qcStartedAt>0&&pos(m).qcStartedBy==='faizan'&&m.log.writes.filter(w=>w.path==='pos/'+P).every(w=>w.tx===1));
    K('first lot: per-size S 49 of 50 is accepted (the total is judged)',r.ok&&pos(m).packingReceipts.length===2); }
  { const m=mk({mut});seed(m,{currentStage:'bundling'});
    const r=await add(m,'faizan',{S:50,M:50},0);
    K('PO-366 shape (live, still at bundling): the first lot is accepted and the stage is healed to qc',r.ok&&pos(m).currentStage==='qc'); }
  { const m=mk({mut});seed(m);
    const r=await add(m,'faizan',{S:60,M:40},0);
    K('a lot with S over its size cut but the total exact is ACCEPTED (flagged only)',r.ok===true);
    const r2=await add(m,'faizan',{S:3},1);
    K('a second lot taking the total over cut + tolerance is ACCEPTED (16 Dec 2026: over-receiving is not a hard block)',r2.ok===true&&r2.recon&&r2.recon.lotCount===2); }
  { const m=mk({mut});seed(m);
    const r=await add(m,'faizan',{S:20,M:20},0,{bundles:[{id:'B-0001',size:'S',qty:20},{id:'B-0002',size:'M',qty:20}]});
    const lots=Object.keys(m.store).filter(k=>k.indexOf('po_qc_lots/')===0).map(k=>m.store[k]);
    K('a lot may carry bundles [{id,size,qty}] (stored cleaned)',r.ok&&lots.length===1&&J(lots[0].bundles)===J([{id:'B-0001',size:'S',qty:20},{id:'B-0002',size:'M',qty:20}]));
    const m2=mk({mut});seed(m2);const r2=await add(m2,'faizan',{S:20},0);
    K('a lot with no bundles has no bundles key (the rules treat it as optional)',r2.ok&&!('bundles' in Object.keys(m2.store).filter(k=>k.indexOf('po_qc_lots/')===0).map(k=>m2.store[k])[0]));
    const m3=mk({mut});seed(m3);
    const bad=[{bundles:[{id:'B1',size:'S',qty:0}]},{bundles:[{id:'B1',size:'S',qty:1.5}]},{bundles:[{size:'S',qty:1}]},{bundles:'x'},{bundles:new Array(61).fill(0).map((_,i)=>({id:'B'+i,size:'S',qty:1}))}];
    let allRefused=true;for(const b of bad){const x=await add(m3,'faizan',{S:1},0,b);if(x.ok||x.code!=='invalid')allRefused=false;}
    K('bad bundles (qty 0, a fraction, no id, not a list, 61 of them) are refused before anything is written',allRefused&&!m3.store['po_qc_recon/'+P]);
    const m4=mk({mut});seed(m4);const x60=await add(m4,'faizan',{S:60},0,{bundles:new Array(60).fill(0).map((_,i)=>({id:'B'+i,size:'S',qty:1}))});
    K('exactly 60 bundles are accepted',x60.ok===true); }
  { // legacy PO: unchanged
    const m=mk({mut});m.store['pos/'+P]={id:P,qty:100,code:'GAT012',poStatus:'in_production',currentStage:'qc',stages:{cutting:{done:true}},cutQty:{S:50,M:50},cutDate:'2026-12-14',cutAt:'2026-12-14T10:00:00.000Z',packingReceipts:[]};
    const r=await add(m,'faizan',{S:49,M:50},0);const rc=m.store['po_qc_recon/'+P];
    K('a LEGACY PO: the recon has NO tolPct / tolBasis and its pos gets no qcStartedAt (nothing new written)',r.ok&&rc&&!('tolBasis' in rc)&&!('tolPct' in rc)&&!('qcStartedAt' in pos(m)));
    const r2=await add(m,'faizan',{S:5},1);
    K('a LEGACY PO keeps the per-size refusal (S 49 + 5 of 50 refused)',r2.ok===false&&r2.code==='refused'); }
  { // close
    const m=mk({mut});seed(m);m.store['bundles/B1']={bundleId:'B1',poId:P,size:'S',units:50,qcStatus:null};m.store['bundles/B2']={bundleId:'B2',poId:P,size:'M',units:50,qcStatus:null};
    await add(m,'faizan',{S:49,M:49},0);
    const c1=await close(m,'faizan',1);
    const p=pos(m),rc=m.store['po_qc_recon/'+P];
    K('close of a flow:2 PO within the total tolerance (98 of 100) by the QC floor: ok, closed',c1.ok&&c1.action==='close'&&rc.status==='closed');
    K('the close completes the PO WITHOUT bundle pass/fail: stage completed, stages.qc.done, qcReconClosedAt/By (bundles were not dispositioned)',p.currentStage==='completed'&&p.stages.qc.done===true&&p.qcReconClosedBy==='faizan'&&p.qcReconClosedAt>0&&c1.classic&&c1.classic.written===true);
    K('the close leaves poStatus in_production (QC Disposition and Barcode key on it)',p.poStatus==='in_production');
    K('the stored closeVerdict carries tolBasis total',rc.closeVerdict.tolBasis==='total'&&rc.closeVerdict.tolPct===2);
    K('the close wrote a qc_closed history row',hist(m).some(h=>h.type==='qc_closed')); }
  { // short: under 40
    const m=mk({mut});seed(m,{qty:30},30);
    await add(m,'faizan',{S:14,M:15},0);
    const f=await close(m,'faizan',1,{reason:'one piece lost in the line',cause:'lost_in_line'});
    K('under 40 units a short PO (29 of 30) is refused to the QC floor (forbidden), nothing changes',f.ok===false&&f.code==='forbidden'&&m.store['po_qc_recon/'+P].status==='locked'&&pos(m).currentStage==='qc');
    const nr=await close(m,'mustafa',1,{cause:'lost_in_line'});
    K('a manager needs a reason (at least 5 characters) to close it short',nr.ok===false&&nr.code==='invalid');
    const mc=await close(m,'mustafa',1,{reason:'one piece lost in the line',cause:'lost_in_line'});
    K('a manager closes it short with a reason and a cause: closed, completed, an overrides row, qc_closed_short history',mc.ok&&mc.action==='close_short'&&pos(m).currentStage==='completed'&&m.store['po_qc_recon/'+P].overrides.length===1&&hist(m).some(h=>h.type==='qc_closed_short'));
    const m2=mk({mut});seed(m2,{qty:30},30);await add(m2,'faizan',{S:15,M:15},0);
    const ex=await close(m2,'faizan',1);
    K('under 40 units, exactly matching: the floor closes it',ex.ok&&pos(m2).currentStage==='completed'); }
  { // Shahmeer and Haris (the QC floor) close inside the tolerance like Faizan; close short and reopen stay with a manager / owner
    for(const w of ['shahmeer','haris']){
      const m=mk({mut});seed(m);m.store['bundles/B1']={bundleId:'B1',poId:P,size:'S',units:50,qcStatus:null};m.store['bundles/B2']={bundleId:'B2',poId:P,size:'M',units:50,qcStatus:null};
      await add(m,'faizan',{S:49,M:49},0);
      const c=await close(m,w,1);
      K(w+' (QC floor) closes a flow:2 PO within the total tolerance: ok, closed by '+w,c.ok&&c.action==='close'&&m.store['po_qc_recon/'+P].status==='closed'&&m.store['po_qc_recon/'+P].closedBy===w);
      const m2=mk({mut});seed(m2);await add(m2,'faizan',{S:30,M:30},0);
      const f=await close(m2,w,1,{reason:'two pieces lost in the line',cause:'lost_in_line'});
      K(w+' cannot close short: forbidden, nothing changes',f.ok===false&&f.code==='forbidden'&&m2.store['po_qc_recon/'+P].status==='locked');
    }
  }
  { const m=mk({mut});seed(m,{qty:50},50);await add(m,'faizan',{S:24,M:25},0);
    const c1=await close(m,'faizan',1);
    K('50 units, 49 received: within the one-piece tolerance, the floor closes it',c1.ok&&c1.action==='close');
    const m2=mk({mut});seed(m2,{qty:50},50);await add(m2,'faizan',{S:24,M:24},0);
    const c2=await close(m2,'faizan',1);
    K('50 units, 48 received: short, the floor is refused',c2.ok===false&&c2.code==='forbidden'); }
  { // reopen
    const m=mk({mut});seed(m);await add(m,'faizan',{S:50,M:50},0);await close(m,'faizan',1);
    const bad=await m.call('mustafa','phQcReopen("'+P+'",'+A('mustafa',{expectedRev:2,reason:'recount needed'})+')');
    K('reopen is an OWNER\'s: Mustafa and Faizan are refused, the PO stays completed',bad.ok===false&&bad.code==='forbidden'&&pos(m).currentStage==='completed');
    const fz=await m.call('faizan','phQcReopen("'+P+'",'+A('faizan',{expectedRev:2,reason:'recount needed'})+')');
    const ok=await m.call('afnan','phQcReopen("'+P+'",'+A('afnan',{expectedRev:2,reason:'recount needed'})+')');
    K('an owner reopens: the recon is reopened and the flow:2 PO returns from Done to QC (stage qc, stages.qc.done false, qcReopenedAt/By)',fz.ok===false&&ok.ok&&m.store['po_qc_recon/'+P].status==='reopened'&&pos(m).currentStage==='qc'&&pos(m).stages.qc.done===false&&pos(m).qcReopenedBy==='afnan'&&pos(m).qcReopenedAt>0);
    const again=await close(m,'faizan',3);
    K('after a reopen the PO can be closed again (completed once more)',again.ok&&pos(m).currentStage==='completed');
    const ml=mk({mut});ml.store['pos/'+P]={id:P,qty:100,code:'GAT012',poStatus:'in_production',currentStage:'completed',stages:{cutting:{done:true},qc:{done:true}},cutQty:{S:50,M:50},cutDate:'2026-12-14',cutAt:'2026-12-14T10:00:00.000Z',packingReceipts:[]};
    ml.store['po_qc_recon/'+P]={poId:P,status:'closed',rev:2,cutLock:{sizes:{S:50,M:50},total:100,cutAt:'x',cutBy:'x',lockedAt:1,lockedBy:'faizan',source:'first_lot'},lotCount:0,voidCount:0,lastLotAt:0,overrides:[],legacyIds:[],closedAt:1,closedBy:'faizan',closedByName:'Faizan',closeVerdict:{state:'exact',phase:'ready'},createdAt:1,createdBy:'faizan',updatedAt:1,updatedBy:'faizan',updatedByName:'Faizan'};
    const lr=await ml.call('afnan','phQcReopen("'+P+'",'+A('afnan',{expectedRev:2,reason:'recount needed'})+')');
    K('reopening a LEGACY PO does not touch its pos document (completed stays completed)',lr.ok&&ml.store['pos/'+P].currentStage==='completed'&&!('qcReopenedAt' in ml.store['pos/'+P])); }
  { // start receiving
    const m=mk({mut});seed(m);
    const s1=await m.call('faizan','phQcStartReceiving("'+P+'",'+A('faizan',{rand:'sr01'})+')');
    const at1=pos(m).qcStartedAt;const writes1=m.log.writes.length;
    K('phQcStartReceiving stamps qcStartedAt/By and writes a qc_receiving_started history row, in ONE transaction',s1.ok&&s1.already===false&&at1>0&&pos(m).qcStartedBy==='faizan'&&hist(m).length===1&&hist(m)[0].type==='qc_receiving_started'&&m.log.tx===1);
    const s2=await m.call('mustafa','phQcStartReceiving("'+P+'",'+A('mustafa',{rand:'sr02'})+')');
    K('a second press (by anyone) is idempotent: ok, already, NOTHING written, the first stamp kept',s2.ok&&s2.already===true&&m.log.writes.length===writes1&&pos(m).qcStartedAt===at1&&pos(m).qcStartedBy==='faizan');
    const m2=mk({mut});seed(m2,{currentStage:'bundling'});await m2.call('faizan','phQcStartReceiving("'+P+'",'+A('faizan')+')');
    K('start receiving heals a live PO still at bundling to qc',pos(m2).currentStage==='qc'&&pos(m2).qcStartedAt>0);
    const m3=mk({mut});seed(m3);await add(m3,'faizan',{S:10},0);const t3=pos(m3).qcStartedAt;
    const s3=await m3.call('faizan','phQcStartReceiving("'+P+'",'+A('faizan')+')');
    K('the first lot already stamped it: start receiving then writes nothing',s3.already===true&&pos(m3).qcStartedAt===t3);
    const mf=mk({mut});mf.store['pos/'+P]={id:P,qty:100,poStatus:'in_production',currentStage:'qc',stages:{cutting:{done:true}},cutQty:{S:100}};
    const rl=await mf.call('faizan','phQcStartReceiving("'+P+'",'+A('faizan')+')');
    K('a LEGACY PO is refused (no flow key), nothing written',rl.ok===false&&rl.code==='refused'&&!('qcStartedAt' in mf.store['pos/'+P]));
    const md=mk({mut});md.store['pos/'+P]={id:P,flow:2,poStatus:'reserved',qty:100};
    const mp=mk({mut});mp.store['pos/'+P]={id:P,flow:2,poStatus:'in_production',currentStage:'cutting',qty:100,stages:{cutting:{done:false}}};
    const rd=await md.call('faizan','phQcStartReceiving("'+P+'",'+A('faizan')+')'),rp=await mp.call('faizan','phQcStartReceiving("'+P+'",'+A('faizan')+')');
    K('a draft and an in-progress flow:2 PO are refused (not live), nothing written',rd.ok===false&&rp.ok===false&&!('qcStartedAt' in md.store['pos/'+P])&&!('qcStartedAt' in mp.store['pos/'+P]));
    const mc=mk({mut});seed(mc,{currentStage:'completed'});const rc=await mc.call('faizan','phQcStartReceiving("'+P+'",'+A('faizan')+')');
    K('a completed PO is refused',rc.ok===false&&rc.code==='refused');
    let allNo=true;for(const w of ['arfat','uzaib','raees']){const mm=mk({mut});seed(mm);const x=await mm.call(w,'phQcStartReceiving("'+P+'",'+A(w)+')');if(x.ok||x.code!=='forbidden'||mm.log.writes.length)allNo=false;}
    K('Arfat, Kashif (uzaib) and Raees are refused before any read or write (forbidden)',allNo);
    const mo=mk({mut,offline:true});seed(mo);const ro=await mo.call('faizan','phQcStartReceiving("'+P+'",'+A('faizan')+')');
    K('offline: refused out loud, nothing written',ro.ok===false&&ro.code==='offline'&&mo.log.writes.length===0);
    const mx=mk({mut});const rx=await mx.call('faizan','phQcStartReceiving("PO-999",'+A('faizan')+')');
    K('a PO that does not exist: missing',rx.ok===false&&rx.code==='missing'); }
  { // Arfat / Kashif cannot write the QC lots or close either (no new right)
    const m=mk({mut});seed(m);let no=true;
    for(const w of ['arfat','uzaib','raees']){const x=await add(m,w,{S:1},0);if(x.ok||x.code!=='forbidden')no=false;}
    K('Arfat, Kashif and Raees cannot add a lot (forbidden); nothing written',no&&!m.store['po_qc_recon/'+P]); }
  { // flow:2 draft / in progress cannot take a lot or a lock
    const m=mk({mut});m.store['pos/'+P]={id:P,flow:2,poStatus:'reserved',qty:100,cutQty:{S:50,M:50}};
    const r=await add(m,'faizan',{S:1},0);
    const m2=mk({mut});m2.store['pos/'+P]={id:P,flow:2,poStatus:'in_production',currentStage:'cutting',qty:100,stages:{cutting:{done:false}}};
    const r2=await add(m2,'faizan',{S:1},0);
    K('a flow:2 draft and an in-progress PO cannot take a QC lot (refused, nothing written)',r.ok===false&&r2.ok===false&&!m.store['po_qc_recon/'+P]&&!m2.store['po_qc_recon/'+P]); }
  return R;
}

// ── classic refusals: js/pos.js completeQC / completeBundling and js/production.js packRecord / _packOpenPOs ──
async function classic(posMut,prodMut){
  const R={};const K=(k,v)=>{R[k]=!!v;};
  const n={update:0,tx:0};
  const a=harness.loadApp({files:['js/shared.js','js/ph-core.js'],currentPage:'dashboard',session:{uid:'u1',u:'haris',name:'Haris',role:'worker'},globals:{
    updateDoc:async()=>{n.update++;},runTransaction:async()=>{n.tx++;throw new Error('no');},confirm:()=>true,prompt:()=>'',
    getDocs:async()=>({docs:[],metadata:{fromCache:false}})}});
  let ps=read('js/pos.js'),pr=read('js/production.js');
  (posMut||[]).forEach(([x,y])=>{if(ps.indexOf(x)<0)throw new Error('break target missing in pos.js: '+x.slice(0,60));ps=ps.split(x).join(y);});
  (prodMut||[]).forEach(([x,y])=>{if(pr.indexOf(x)<0)throw new Error('break target missing in production.js: '+x.slice(0,60));pr=pr.split(x).join(y);});
  vm.runInContext(ps,a.ctx,{filename:'pos.js'});vm.runInContext(pr,a.ctx,{filename:'production.js'});
  vm.runInContext(read('js/qc-dept.js'),a.ctx,{filename:'qc-dept.js'});   // 24 Dec 2026: the classic writers ask qcdCan('disposition-record') for who may write Packing (Haris is a department recorder)
  a.run("session={uid:'u1',u:'haris',name:'Haris',role:'worker'};globalThis.__t=[];showToast=function(m){__t.push(String(m));};loadData=async function(){};renderPage=function(){};");
  const F2={id:'PO-366',fbKey:'PO-366',flow:2,poStatus:'in_production',currentStage:'qc',name:'Tee',code:'GST1',qty:100,stages:{cutting:{done:true}},cutQty:{S:100},cutAt:'2026-12-14T00:00:00Z',cutEntry:{committedAt:1},packingReceipts:[]};
  const F2B=Object.assign({},F2,{id:'PO-367',fbKey:'PO-367',currentStage:'bundling'});
  const LEG={id:'PO-010',fbKey:'PO-010',poStatus:'in_production',currentStage:'qc',name:'Old',code:'GST2',qty:100,stages:{cutting:{done:true}},cutQty:{S:100},cutAt:'2026-12-01T00:00:00Z',packingReceipts:[]};
  a.run('allPOs='+J([F2,F2B,LEG])+';currentBundles=[];');
  await a.run("window.completeQC('PO-366')");
  const t=a.run('__t.slice()');
  K('completeQC on a flow:2 PO: refused with the QC Department words, no write, no confirm',t.some(x=>/new-style PO.*QC Department/.test(x))&&n.update===0&&n.tx===0);
  a.run('__t.length=0');
  await a.run("window.completeBundling('PO-367')");
  K('completeBundling on a LIVE flow:2 PO at bundling: refused, nothing written',a.run('__t.slice()').some(x=>/new-style PO/.test(x))&&n.update===0);
  a.run('__t.length=0');
  await a.run("window.packRecord('PO-366')");
  K('packRecord (classic packing receiving) on a flow:2 PO: refused, nothing written',a.run('__t.slice()').some(x=>/new-style PO.*QC Department/.test(x))&&n.update===0);
  K('_packOpenPOs leaves a flow:2 PO out and keeps a legacy cut PO',(()=>{const ids=a.run('_packOpenPOs().map(p=>p.id)');return ids.indexOf('PO-366')<0&&ids.indexOf('PO-367')<0&&ids.indexOf('PO-010')>=0;})());
  a.run('__t.length=0');
  await a.run("window.completeQC('PO-010')");
  K('completeQC on a LEGACY PO still goes ahead (it asks, then writes)',n.update===1||a.run('__t.slice()').every(x=>!/new-style PO/.test(x)));
  return R;
}

module.exports=async function(){
  const s=suite('qc-dept-lifecycle');
  s.section('the lifecycle of a flow:2 PO after make-live: tolerance, stage self-heal, total-basis recon, close, reopen, start receiving');
  const base=await checks();
  Object.keys(base).forEach(k=>s.ok(k,base[k]===true));
  s.section('the classic Final QC, classic bundling and classic packing receiving refuse a flow:2 PO');
  const cl=await classic();
  Object.keys(cl).forEach(k=>s.ok(k,cl[k]===true));
  s.section('breaks: each guard, undone, fails its named check');
  const W='js/ph-write.js',Q='js/ph-qc-write.js',C='js/ph-core.js';
  const brk=async(label,mut,names)=>{
    let res;
    try{res=await checks(mut);}catch(e){res=null;}
    names.forEach(n=>s.ok('break "'+label+'" fails: '+n,res===null||res[n]!==true));
  };
  const N=pre=>{const k=Object.keys(base).filter(x=>x.indexOf(pre)===0);if(k.length!==1)throw new Error('check not found/unique: '+pre+' -> '+k.length);return k[0];};
  await brk('the under-40 exactness removed',{[C]:[["  if(n<PHQC_TOTAL_EXACT_BELOW)return{pieces:0,exact:true,pct:p,total:n};\n",""]]},[N('phQcTolerance: under 40'),N('under 40 units NO tolerance')]);
  await brk('the total basis ignored (per size again)',{[C]:[["const tAllow=totalBasis?phQcTolerance(c.total,pct).pieces:phQcAllowance(c.total,pct);","const tAllow=phQcAllowance(c.total,pct);"],["const allow=totalBasis?0:phQcAllowance(cu,pct);","const allow=phQcAllowance(cu,pct);"],["out.state=totalBasis?out.total.state:","out.state="]]},[N('total basis: the per-size differences'),N('total basis: 55 + 45')]);
  await brk('the lot check keeps its per-size refusal on the total basis',{[C]:[["    if(totalBasis)continue;                                // total basis: a size is flagged on the screen, never refused\n",""]]},[N('phQcLotProblem total basis: a lot of 60'),N('a lot with S over its size cut')]);
  await brk('the stage self-heal removed',{[C]:[["  if(cs==='bundling'&&po.flow===2&&_phFlow2Live(po))return'qc';\n",""]]},[N('phStageOf: a LIVE flow:2 PO still at bundling'),N('start receiving heals a live PO still at bundling')]);
  await brk('the recon is created without the tolerance fields',{[W]:[["function phQcTolFor(po){return _phIsObj(po)&&po.flow===2?{tolPct:PHQC_TOL_PCT,tolBasis:'total'}:{};}","function phQcTolFor(po){return {};}"]]},[N('first lot of a flow:2 PO: ok, the recon carries')]);
  await brk('a legacy PO also gets the total basis',{[W]:[["function phQcTolFor(po){return _phIsObj(po)&&po.flow===2?","function phQcTolFor(po){return true?"]]},[N('a LEGACY PO: the recon has NO tolPct')]);
  await brk('the first lot no longer stamps qcStartedAt',{[Q]:[["if(typeof po.qcStartedAt!=='number'){ppatch.qcStartedAt=now;ppatch.qcStartedBy=a.u;}",""]]},[N('first lot of a flow:2 PO: pos.qcStartedAt/By stamped')]);
  await brk('the first lot no longer heals the stage',{[Q]:[["          if(po.currentStage==='bundling')ppatch.currentStage='qc';\n",""]]},[N('PO-366 shape (live, still at bundling)')]);
  await brk('the bundle pass/fail is asked of a flow:2 PO again',{[Q]:[["  if(po&&po.flow===2)return{write:true,flow2:true,","  if(false)return{write:true,flow2:true,"]]},[N('the close completes the PO WITHOUT bundle pass/fail')]);
  await brk('the close does not carry the basis on the verdict',{[Q]:[["  if(v&&v.tolBasis==='total'){snap.tolBasis='total';snap.tolPct=typeof v.tolPct==='number'?v.tolPct:PHQC_TOL_PCT;}","  if(false){}"]]},[N('the stored closeVerdict carries tolBasis total')]);
  await brk('every phase closes as a plain close (the floor may close a short PO)',{[Q]:[["if(rc.phase==='ready'){action='close';}","if(true){action='close';}"]]},[N('under 40 units a short PO (29 of 30)')]);
  await brk('reopen leaves the flow:2 PO completed',{[Q]:[["if(po.flow===2&&po.currentStage==='completed'){pp=","if(false){pp="]]},[N('an owner reopens')]);
  await brk('reopen also rewrites a legacy PO',{[Q]:[["if(po.flow===2&&po.currentStage==='completed'){pp=","if(po.currentStage==='completed'){pp="]]},[N('reopening a LEGACY PO')]);
  await brk('start receiving is not idempotent',{[Q]:[["if(typeof po.qcStartedAt==='number'){out={already:true,","if(false){out={already:true,"]]},[N('a second press (by anyone) is idempotent')]);
  await brk('start receiving accepts a legacy PO',{[Q]:[["if(po.flow!==2)throw _phRefuse('refused','PO '+poId+' is not a new-style PO; its QC is not started here.');",""]]},[N('a LEGACY PO is refused (no flow key)')]);
  await brk('start receiving accepts a draft / in-progress PO',{[Q]:[["if(st!=='qc')throw _phRefuse('refused','PO '+poId+' is '+st+', not live yet, so QC cannot start receiving it.');",""]]},[N('a draft and an in-progress flow:2 PO are refused')]);
  await brk('start receiving does not heal bundling',{[Q]:[["        if(po.currentStage==='bundling')patch.currentStage='qc';\n",""]]},[N('start receiving heals a live PO still at bundling')]);
  await brk('the bundles list is not cleaned',{[W]:[["    if(typeof q!=='number'||!isFinite(q)||Math.floor(q)!==q||q<1||q>100000)return{error:'Bundle '+id+': the quantity must be a whole number of at least 1.'};\n",""]]},[N('bad bundles')]);
  await brk('the 60-bundle cap removed',{[W]:[["  if(list.length>PHQC_LOT_BUNDLES_MAX)return{error:'A lot lists at most '+PHQC_LOT_BUNDLES_MAX+' bundles.'};\n",""]]},[N('bad bundles')]);
  await brk('phNextAction offers the classic complete_qc to a flow:2 PO',{[C]:[["  if(po.flow===2&&st==='qc'){res.action='receive_qc';","  if(false&&st==='qc'){res.action='receive_qc';"]]},[N('phNextAction: a live flow:2 PO at qc')]);
  // the classic guards (js/pos.js, js/production.js)
  const brkC=async(label,pm,rm,names)=>{let res;try{res=await classic(pm,rm);}catch(e){res=null;}names.forEach(n=>s.ok('break "'+label+'" fails: '+n,res===null||res[n]!==true));};
  const CN=pre=>{const k=Object.keys(cl).filter(x=>x.indexOf(pre)===0);if(k.length!==1)throw new Error('classic check not found: '+pre);return k[0];};
  await brkC('completeQC guard removed',[["  if(po.flow===2){showToast(`${po.id} is a new-style PO: QC receives and closes it in the QC Department, not with this button. Nothing was saved.`,true);return;}   // QC Department Phase 1: no classic Final QC for flow:2\n",""]],null,[CN('completeQC on a flow:2 PO')]);
  await brkC('completeBundling / completeStage / bundlingOverride guards removed',[["  {const p0=allPOs.find(p=>p.fbKey===fbKey);if(p0&&p0.flow===2){showToast(`${p0.id} is a new-style PO: it goes from data entry straight to QC, so there is no stage to complete here. Nothing was saved.`,true);return;}}   // QC Department Phase 1\n",""]],null,[CN('completeBundling on a LIVE')]);
  await brkC('packRecord guard removed',null,[["  if(po.flow===2){showToast(po.id+' is a new-style PO: QC receives it in the QC Department, not here. Nothing was saved.',true);return;}   // QC Department Phase 1\n",""]],[CN('packRecord (classic packing receiving)')]);
  await brkC('the packing list keeps a flow:2 PO',null,[["    && p.flow!==2   // QC Department Phase 1: a new-style PO is received by QC (po_qc_lots), never by classic packing\n",""]],[CN('_packOpenPOs leaves a flow:2')]);
  return s;
};

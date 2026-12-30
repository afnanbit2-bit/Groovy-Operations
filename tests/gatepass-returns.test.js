/* Gate Pass Stage 4: returns correctness (js/gatepass.js).
   A wrong figure must never reach the books or the stock. What this drives, each time
   through the real entry point (window.submitReturn, _gpReturnOp, window.gpRetEdit /
   gpRetVoid / gpRetModalGo, gpApproveRequest, the Returns tab renderers):
     1 GOLDEN    a normal return writes what the old code wrote (fixture captured from
                 the UNCHANGED code: tests/fixtures/gatepass-returns-golden.json); the
                 only difference is the fabric roll code, now derived from the RET id
     2 RACES     two returns on one pass: the live pass and returns decide, not the page
     3 ATOMIC    return + pass + stock + number commit together or not at all
     4 ROLL CODE derived from the unique return id; a duplicate code is impossible
     5 TOLERANCE one function decides "fully back" in every place
     6 VOID/EDIT owners only; recount; reopen; stock reversed or refused by name
     7 OLD SHAPE the 25 old returns are tolerated, never rewritten, never counted
     8 LOADERS   a failed read shows an error and Retry, never an empty list
   Plain node, an in-memory Firestore with OPTIMISTIC transactions (tests/gp-fs.js).
   It proves the LOGIC, not what a phone shows and not real Firestore. */
'use strict';
const fsmod=require('fs');
const path=require('path');
const {loadApp,suite}=require('./harness');
const {installMint}=require('./mint-helper');
const {makeFs,clone}=require('./gp-fs');

const J=JSON.stringify;
const SRC=fsmod.readFileSync(path.join(__dirname,'..','js','gatepass.js'),'utf8');
const GOLD=JSON.parse(fsmod.readFileSync(path.join(__dirname,'fixtures','gatepass-returns-golden.json'),'utf8'));
const FIXED=Date.UTC(2026,9,11,9,0,0);
class FixedDate extends Date{constructor(...a){if(a.length===0)super(FIXED);else super(...a);}static now(){return FIXED;}}
const U=(u,role)=>({uid:'x-'+u,name:u[0].toUpperCase()+u.slice(1),u,role:role||'worker',email:u+'@groovy.op'});
const OWNER=()=>U('afnan','owner');

const GARM=()=>({id:'GP-004',ts:1,gpType:'garments',dest:'Vendor X',article:'Tee',totalUnits:100,expectReturn:true,date:'2026-10-01'});
const FAB=()=>({id:'GP-010',ts:1,gpType:'fabric',fabricType:'Jersey',fabricGsm:220,fabricColor:'Black',fabricUnit:'kg',fabricQty:50,dest:'Dyer',article:'Jersey',gpReason:'process',expectReturn:true,date:'2026-10-01'});
const KEY='jersey__220gsm__black';
// a new-style return as the app writes it
const ret=(id,gp,qty,o)=>Object.assign({id,ts:Number(id.slice(4))*10,gpNum:gp.id,vendor:gp.dest,article:gp.article,unit:gp.gpType==='fabric'?'kg':'pcs',sentQty:gp.gpType==='fabric'?gp.fabricQty:gp.totalUnits,returnedQty:qty,cumulative:qty,shortage:0,status:'Partial',date:'2026-10-05',receivedBy:'Abbas',notes:''},o||{});

function app(user,o){
  o=o||{};
  const f=makeFs();
  f.put('counters/main',o.rawCounters||Object.assign({pos:3,gatepasses:5,bundles:2,fabricin:5,returns:11,stock_transfer:6,bstock_carton:2},o.counters||{}));
  const passes=(o.passes||[GARM()]).map(clone);
  passes.forEach(p=>f.put('gatepasses/'+p.id,p));
  const rets=(o.returns||[]).map(clone);
  rets.forEach(r=>f.put('returns/'+r.id,r));
  (o.inventory||[]).forEach(b=>f.put('fabric_inventory/'+b.key,b));
  const acts=[];
  const a=loadApp({files:['js/gatepass.js'],session:user===undefined?OWNER():user,globals:Object.assign({},f.api,{
    Date:o.fixed===false?Date:FixedDate,
    allPasses:o.pagePasses?o.pagePasses.map(clone):passes.map(clone),allReturns:o.pageReturns?o.pageReturns.map(clone):rets.map(clone),
    allFabricInventory:[],allFabricMovements:[],allGPEditRequests:o.requests||[],allFabricIn:[],
    gpActiveTab:'returns',gpPage:1,gpRowIdx:0,loadData:async()=>{},
    logActivity:async(act,detail)=>{acts.push({act,detail});}
  },o.globals||{})});
  a.fs=f;a.acts=acts;installMint(a);
  const gebi=a.ctx.document.getElementById.bind(a.ctx.document);
  a.ctx.document.getElementById=id=>{const n=gebi(id);if(n&&!n.scrollIntoView)n.scrollIntoView=()=>{};return n;};
  return a;
}
// records every element the page creates, so a test can read the modal it built
function spy(a){const made=[];const ce=a.ctx.document.createElement.bind(a.ctx.document);a.ctx.document.createElement=t=>{const n=ce(t);made.push(n);return n;};return made;}
const op=async(a,kind,gp,input)=>{const r=await a.run('_gpReturnOp('+J(kind)+','+J(gp)+','+J(input)+')');if(r&&r.ok)a.ctx._gpApplyReturnOp(r.plan,r);return r;};   // like the UI: the page lists follow a commit
const rec=async(a,gp,qty,o)=>{const r=await op(a,'record',gp,Object.assign({qty,date:'2026-10-11',notes:''},o||{}));if(r&&r.ok)a.ctx._gpApplyReturnOp(r.plan,r);return r;};   // like submitReturn: the page lists follow the commit
const lastToast=a=>a.state.toasts[a.state.toasts.length-1]||'';
const store=(a,p)=>a.fs.store.get(p);
const counter=a=>a.fs.store.get('counters/main').returns;
const rollsOf=(a,key)=>((a.fs.store.get('fabric_inventory/'+(key||KEY))||{}).rolls||[]);

module.exports=async function(){
  const s=suite('gatepass-returns');

  s.section('pieces come back whole; kg may be a fraction');
  {
    const a=app(OWNER(),{passes:[GARM(),FAB()]}),half=await rec(a,'GP-004',1.5),kg=await rec(a,'GP-010',1.5);
    s.ok('1.5 pieces is refused in words and nothing is saved',!half.ok&&half.code==='whole'&&/whole number/.test(half.error)&&!store(a,'gatepasses/GP-004').returnedQty,J(half));
    s.ok('1.5 kg is saved as before',kg.ok===true,J(kg));
    const one=await rec(a,'GP-004',2),ed=await op(a,'edit','GP-004',{retId:a.ctx.allReturns.find(r=>r.gpNum==='GP-004').id,qty:2.5,date:'2026-10-11',notes:'',reason:'typing mistake'});
    s.ok('changing a return to 2.5 pieces is refused too',!ed.ok&&ed.code==='whole',J(ed));
  }

  /* ═══ 1 — GOLDEN ═══════════════════════════════════════════════════════════ */
  s.section('1 — golden: a normal return writes what the old code wrote');
  for(const kind of ['garments','fabric']){
    const a=app(OWNER(),{passes:[kind==='fabric'?FAB():GARM()],rawCounters:{pos:3,gatepasses:5,bundles:2,fabricin:5,returns:11}});
    const pid=kind==='fabric'?'GP-010':'GP-004';
    a.run('_gpRetSelGp='+J(pid));
    a.el('ret2-qty').value=kind==='fabric'?'20':'40';a.el('ret2-date').value='2026-10-11';a.el('ret2-notes').value='first';
    await a.run('window.submitReturn()');
    const gold=JSON.parse(J(GOLD[kind]).split('RET-GP-010-R1').join('RET-012-GP-010'));   // the ONE intended difference: the roll code
    const got=a.fs.dump();
    s.eq(kind+': the same set of documents',Object.keys(got).join(),Object.keys(gold).join());
    Object.keys(gold).forEach(k=>s.eq(kind+': '+k+' is byte-identical to the old code\'s',J(got[k]),J(gold[k])));
    s.eq(kind+': the toast is the old one',lastToast(a),GOLD[kind+'_toasts'][0]);
  }
  {
    const a=app(OWNER(),{passes:[FAB()]});
    s.eq('the golden fixture itself still carries the OLD roll code (captured from unchanged code)',GOLD.fabric['fabric_inventory/'+KEY].rolls[0].rollCode,'RET-GP-010-R1');
    await rec(a,'GP-010',20);
    s.eq('new roll code = RET id + pass id',rollsOf(a)[0].rollCode,'RET-012-GP-010');
  }

  /* ═══ 1b — a lost answer is never a second return ══════════════════════════ */
  s.section('1b — the save landed but its answer got lost');
  for(const kind of ['garments','fabric'])for(const how of ['again','fails']){
    const G=kind==='fabric'?FAB():GARM(),a=app(OWNER(),{passes:[G]}),real=a.ctx.runTransaction;let n=0;
    a.ctx.runTransaction=async(db,fn)=>{if(n++)return real(db,fn);await real(db,fn);if(how==='again')return real(db,fn);throw new Error('network lost');};   // Firestore runs the callback again, or gives up
    const r=await rec(a,G.id,20);
    s.ok(kind+', '+how+': one return, reported as saved with its number',r.ok&&r.id==='RET-012'&&a.fs.keys('returns/').length===1&&store(a,'gatepasses/'+G.id).returnedQty===20&&counter(a)===12,J(r));
    s.ok('the page follows',a.run('allReturns.length')===1&&a.run('allPasses[0].returnedQty')===20);
    if(kind==='fabric')s.eq('one roll in stock',rollsOf(a).length,1);
    n=1;const r2=await rec(a,G.id,20);s.ok('the same amount recorded again on purpose is a second return',r2.ok&&r2.id==='RET-013'&&store(a,'gatepasses/'+G.id).returnedQty===40,J(r2.error||r2.id));
  }
  {
    const a=app(OWNER()),real=a.ctx.runTransaction,read=a.ctx.getDoc;
    a.ctx.runTransaction=async(db,fn)=>{await real(db,fn);a.ctx.getDoc=async()=>{throw new Error('offline');};throw new Error('network lost');};
    const r=await rec(a,'GP-004',20);
    s.ok('it cannot look afterwards: says so, never "nothing was saved"',!r.ok&&r.code==='unsure'&&!/Nothing was saved/.test(r.error),J(r));
    a.ctx.getDoc=read;
    a.ctx.runTransaction=async(db,fn)=>{await real(db,fn);throw new Error('network lost');};
    const v=await op(a,'void','GP-004',{retId:'RET-012',reason:'wrong count'});
    s.ok('a void whose answer got lost is reported as done',v.ok&&!!store(a,'returns/RET-012').voided&&store(a,'gatepasses/GP-004').returnedQty===0,J(v));
  }

  /* ═══ 2 — RACES: the live data decides, not the page ═══════════════════════ */
  s.section('2 — two returns on one pass');
  {
    // "someone else" saves 60 after this tab read the pass but before it commits
    const a=app(OWNER());
    a.fs.st.beforeCommit=attempt=>{
      if(attempt!==0)return;
      a.fs.put('returns/RET-020',ret('RET-020',GARM(),60,{ts:900}));
      a.fs.put('gatepasses/GP-004',Object.assign(GARM(),{returnedQty:60,returnStatus:'Partial',closedAt:null}));
      a.fs.put('counters/main',Object.assign(a.fs.counters(),{returns:20}));
    };
    const r=await rec(a,'GP-004',60);
    s.ok('the second 60 is refused (it would be 120 of 100)',r.ok===false&&r.code==='over',J(r));
    s.ok('the refusal shows the LIVE figures (60 back, 40 outstanding)',/back 60 pcs/.test(r.error)&&/outstanding 40 pcs/.test(r.error)&&/Nothing was saved/.test(r.error),r.error);
    s.eq('only the other return exists; this one wrote nothing',a.fs.keys('returns/').join(),'returns/RET-020');
    s.eq('the pass shows the other return only',store(a,'gatepasses/GP-004').returnedQty,60);
    s.eq('the counter was not spent by the refused one',counter(a),20);
  }
  {
    const a=app(OWNER());
    a.fs.st.beforeCommit=attempt=>{
      if(attempt!==0)return;
      a.fs.put('returns/RET-020',ret('RET-020',GARM(),30,{ts:900}));
      a.fs.put('gatepasses/GP-004',Object.assign(GARM(),{returnedQty:30,returnStatus:'Partial',closedAt:null}));
      a.fs.put('counters/main',Object.assign(a.fs.counters(),{returns:20}));
    };
    const r=await rec(a,'GP-004',30);
    s.ok('a return that still fits after the other one is saved, on a retry',r.ok===true&&r.id==='RET-021',J(r.error||r.id));
    const doc=store(a,'returns/RET-021');
    s.ok('its cumulative is the LIVE total (60), not the page\'s 30',doc.cumulative===60&&doc.shortage===40,J(doc));
    s.eq('the pass total is 60 and stays open',store(a,'gatepasses/GP-004').returnedQty+'|'+store(a,'gatepasses/GP-004').expectReturn,'60|true');
    s.ok('the SDK re-ran the callback (contention), no number was spent twice',a.fs.st.runs>=2&&counter(a)===21,a.fs.st.runs+'|'+counter(a));
  }
  {
    // the page is stale: it believes nothing is back, the server has 60
    const a=app(OWNER(),{returns:[ret('RET-020',GARM(),60)],pageReturns:[],pagePasses:[GARM()]});
    s.ok('the page list is stale (empty)',a.run('_gpReturnedSoFar("GP-004")')===0);
    const r=await rec(a,'GP-004',60);
    s.ok('a stale page cannot push a return over what is outstanding',r.ok===false&&r.code==='over'&&/back 60 pcs/.test(r.error),J(r));
    const r2=await rec(a,'GP-004',40);
    s.ok('and the right quantity from the same stale page is accepted and totals correctly',r2.ok===true&&store(a,'returns/'+r2.id).cumulative===100&&store(a,'gatepasses/GP-004').returnStatus==='Complete',J(r2.error||''));
  }
  {
    // double press on one page: one return, the second told to wait
    const a=app(OWNER());
    const p1=rec(a,'GP-004',40),p2=rec(a,'GP-004',40);
    const [x,y]=await Promise.all([p1,p2]);
    s.ok('exactly one of two simultaneous presses saved',[x.ok,y.ok].filter(Boolean).length===1,J([x.ok,y.ok]));
    s.ok('the other is told it is busy',[x,y].some(r=>!r.ok&&r.code==='busy'),J([x.code,y.code]));
    s.eq('one return on file',a.fs.keys('returns/').length,1);
    s.eq('the pass total is 40, not 80',store(a,'gatepasses/GP-004').returnedQty,40);
  }
  {
    // an exhausted retry budget names the live figures
    const a=app(OWNER());
    a.fs.st.beforeCommit=null;
    let n=0;
    const orig=a.fs.api.runTransaction;
    a.ctx.runTransaction=async(d,fn)=>{
      return orig(d,async tx=>{await fn(tx);n++;a.fs.put('gatepasses/GP-004',Object.assign(clone(store(a,'gatepasses/GP-004')),{rev:100+n}));});
    };
    const r=await rec(a,'GP-004',10);
    s.ok('a pass that keeps changing is not saved over: refused after the retries with the live figures',r.ok===false&&r.code==='moved'&&/keeps changing/.test(r.error)&&/Nothing was saved/.test(r.error),J(r));
    s.eq('nothing written',a.fs.keys('returns/').length,0);
  }
  {
    const a=app(OWNER());
    const r1=await rec(a,'GP-004',100);
    s.ok('a closed pass (fully back) is no longer waiting: a late return is refused',r1.ok&&(await rec(a,'GP-004',5)).code==='not-outstanding');
    const b=app(OWNER(),{passes:[Object.assign(GARM(),{expectReturn:false,closedShort:true})]});
    const r=await rec(b,'GP-004',5);
    s.ok('a pass closed short refuses a return and says why',r.ok===false&&r.code==='not-outstanding'&&/closed|tracking/.test(r.error),J(r));
  }

  /* ═══ 3 — ATOMIC ═══════════════════════════════════════════════════════════ */
  s.section('3 — return, pass, stock and number commit together or not at all');
  {
    const a=app(OWNER(),{passes:[FAB()]});
    const before=J(a.fs.dump());
    a.fs.st.failCommit='the commit failed';
    const r=await rec(a,'GP-010',20);
    s.ok('a failed commit is reported',r.ok===false&&/the commit failed/.test(r.error)&&/Nothing was saved/.test(r.error),J(r));
    s.eq('counter, return, pass, inventory and movements are all untouched',J(a.fs.dump()),before);
    const r2=await rec(a,'GP-010',20);
    s.ok('and the retry gets the number the failure did not spend',r2.ok&&r2.id==='RET-012',J(r2.error||r2.id));
  }
  {
    const a=app(OWNER(),{passes:[FAB()]});
    a.fs.st.rejectPaths=['gatepasses/GP-010'];
    const before=J(a.fs.dump());
    const r=await rec(a,'GP-010',20);
    s.ok('the pass update refused by the rules: the return and the stock roll are not left behind',r.ok===false&&/insufficient permissions/.test(r.error),J(r));
    s.eq('store untouched',J(a.fs.dump()),before);
  }
  {
    const a=app(OWNER(),{passes:[FAB()]});
    const before=J(a.fs.dump());
    a.fs.st.offline=true;
    const r=await rec(a,'GP-010',20);
    s.ok('offline: refused, says so, nothing written',r.ok===false&&r.code==='unread'&&/offline|server/.test(r.error)&&J(a.fs.dump())===before,J(r));
    a.fs.st.offline=false;a.fs.st.cacheOnly=true;
    const r2=await rec(a,'GP-010',20);
    s.ok('an answer served from the device copy is not trusted',r2.ok===false&&r2.code==='unread'&&J(a.fs.dump())===before,J(r2));
  }
  {
    const a=app(OWNER(),{passes:[FAB()]});
    await rec(a,'GP-010',20);
    s.eq('one roll added, one movement, in the same commit as the return',rollsOf(a).length+'|'+a.fs.keys('fabric_movements/').length+'|'+a.fs.keys('returns/').length,'1|1|1');
    const mv=store(a,'fabric_movements/auto1');
    s.ok('the movement is still stamped with the GATE PASS (not the return) like before',mv.sourceId==='GP-010'&&mv.sourceCollection==='gatepasses'&&mv.rollCodes[0]==='RET-012-GP-010',J(mv));
  }
  {
    // a failure in the pass write undoes the roll: the stock never moves alone
    const a=app(OWNER(),{passes:[FAB()]});
    a.fs.st.rejectPaths=['counters/main'];
    const before=J(a.fs.dump());
    const r=await rec(a,'GP-010',20);
    s.ok('a refused counter write leaves no roll either',r.ok===false&&J(a.fs.dump())===before,J(r));
  }

  /* ═══ 4 — ROLL CODE ════════════════════════════════════════════════════════ */
  s.section('4 — the roll code comes from the return id, and a duplicate is impossible');
  {
    const a=app(OWNER(),{passes:[FAB()]});
    // the page lies about how many returns exist: the old code counted them
    a.run('allReturns.push({id:"RET-001",gpNum:"GP-010",unit:"kg",returnedQty:1},{id:"RET-002",gpNum:"GP-010",unit:"kg",returnedQty:1},{id:"RET-003",gpNum:"GP-010",unit:"kg",returnedQty:1})');
    const r1=await rec(a,'GP-010',10);const r2=await rec(a,'GP-010',10);
    s.eq('two returns, two different codes made from their RET ids',rollsOf(a).map(x=>x.rollCode).join(),'RET-012-GP-010,RET-013-GP-010');
    s.ok('independent of the page count',r1.ok&&r2.ok);
  }
  {
    // the roll code is already taken (a stray roll with exactly that code)
    const stray={rollCode:'RET-012-GP-010',weight:1,gsm:220,unit:'kg',status:'in_stock'};
    const a=app(OWNER(),{passes:[FAB()],inventory:[{key:KEY,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rolls:[stray],totalWeight:1,rollsCount:1}]});
    const before=J(a.fs.dump());
    const r=await rec(a,'GP-010',20);
    s.ok('a code that already exists is refused by name',r.ok===false&&/RET-012-GP-010/.test(r.error)&&/already/.test(r.error),J(r));
    s.eq('nothing written: no return, no counter move, no second roll',J(a.fs.dump()),before);
  }
  {
    // the engine itself, any caller
    const a=app(OWNER(),{passes:[FAB()]});
    const e=async code=>{try{await a.run("_fabInvUpsert({fabType:'Jersey',gsm:220,color:'Black',unit:'kg',addRolls:[{rollCode:'"+code+"',weight:5,gsm:220}],note:'x',sourceCol:'t',sourceId:'t'})");return null;}catch(x){return x;}};
    s.eq('a new code is added',await e('A-1'),null);
    const x=await e('A-1');
    s.ok('the engine refuses an existing roll code (fabric/rolls-unavailable, code named)',x&&x.code==='fabric/rolls-unavailable'&&x.rollCodes.join()==='A-1',x&&x.message);
    s.eq('and the bucket still holds one roll',rollsOf(a).length,1);
    const y=async()=>{try{await a.run("_fabInvUpsert({fabType:'Jersey',gsm:220,color:'Black',unit:'kg',addRolls:[{rollCode:'B-1',weight:5},{rollCode:'B-1',weight:5}],note:'x',sourceCol:'t',sourceId:'t'})");return null;}catch(z){return z;}};
    const z=await y();
    s.ok('the same code twice in ONE call is refused too',z&&z.code==='fabric/rolls-unavailable'&&rollsOf(a).length===1,z&&z.message);
  }

  /* ═══ 5 — ONE TOLERANCE ════════════════════════════════════════════════════ */
  s.section('5 — one tolerance everywhere');
  {
    // garments 100 pcs, 1% = 1 pc; back 98/99/100/101/102 judged in six places
    const cases=[[98,false,false],[99,true,false],[100,true,false],[101,true,false],[102,true,true]];
    for(const [back,full,over] of cases){
      const p=Object.assign(GARM(),{id:'GP-700'});
      const a=app(OWNER(),{passes:[p],returns:back?[ret('RET-050',p,back)]:[]});
      const st=a.run('_gpBackState(allPasses[0],_gpReturnedSoFar("GP-700"))');
      const outstanding=a.run('_gpIsOutstanding(allPasses[0])');
      const status=a.run('_gpReturnStatus(allPasses[0])');
      const why=a.run('gpWhyNotOutstanding(allPasses[0]).code');
      const judge=a.run("(function(){try{_gpJudgeManage('close',Object.assign({id:'GP-700'},allPasses[0]),"+back+",1,{u:'u',name:'U'},'r');return false;}catch(e){return e.gpCode==='full';}})()");
      a.run('_gpRetSelGp="GP-700"');a.el('ret2-qty').value='0.01';a.run('window.gpRetPreview()');
      const prev=a.el('ret2-preview').innerHTML;
      s.eq('back '+back+': _gpBackState full',st.full,full);
      s.eq('back '+back+': outstanding agrees (the opposite of full)',outstanding,!full);
      s.eq('back '+back+': the registry/list status agrees',status==='Complete'||status==='Overage',full);
      s.eq('back '+back+': the why-not card agrees',why==='returned',full);
      s.eq('back '+back+': Close short refuses exactly when it is full',judge,full);
      s.ok('back '+back+': the preview agrees (adding 0.01)',full?/Will complete|Too much/.test(prev):/Stays open|Will complete/.test(prev),prev.slice(0,80));
      s.eq('back '+back+': over = the status says Overage',status==='Overage',over);
    }
    // a float edge: 10.3 kg with a 2% (0.21 kg after rounding) tolerance: 10.09 is full, 10.08 is not
    const f=Object.assign(FAB(),{id:'GP-701',fabricQty:10.3});
    const b=app(OWNER(),{passes:[f]});
    s.eq('10.09 of 10.3 kg is fully back (the line is rounded to 2 places, no float drift)',b.run('_gpBackState(allPasses[0],10.09).full'),true);
    s.eq('10.08 of 10.3 kg is not',b.run('_gpBackState(allPasses[0],10.08).full'),false);
    // the old edit form's private 1% tolerance is gone
    s.ok('no second tolerance rule in the file (the old Math.ceil(sent*0.01) edit form is gone)',!/Math\.ceil\(sent\*0\.01\)/.test(SRC));
    s.ok('no hand-written "sent - tol" comparison remains outside _gpBackState',(SRC.match(/sent-tol|sent\+tol/g)||[]).length===2);
  }
  {
    // over-tolerance is refused on RECORD, by the same rule
    const a=app(OWNER(),{returns:[ret('RET-050',GARM(),98)]});
    const r=await rec(a,'GP-004',4);
    s.ok('98 + 4 = 102 of 100: refused',r.ok===false&&r.code==='over',J(r));
    const r2=await rec(a,'GP-004',3);
    s.ok('98 + 3 = 101 is inside the tolerance and closes the pass',r2.ok&&store(a,'gatepasses/GP-004').returnStatus==='Complete'&&store(a,'gatepasses/GP-004').expectReturn===false,J(r2.error||''));
  }

  /* ═══ 6 — VOID AND EDIT ════════════════════════════════════════════════════ */
  s.section('6 — void and edit: owners only');
  const goodApp=async(who,o)=>{
    const a=app(who,Object.assign({passes:[GARM()]},o||{}));
    await rec(a,'GP-004',100);
    return a;
  };
  {
    for(const u of ['mustafa','abbas','arfat','raees']){
      const a=await goodApp(OWNER());
      a.ctx.session=U(u,u==='mustafa'||u==='arfat'?'manager':'worker');
      a.run("session="+J(U(u,u==='mustafa'||u==='arfat'?'manager':'worker')));
      const before=J(a.fs.dump());
      const v=await op(a,'void','GP-004',{retId:'RET-012',reason:'wrong'});
      const e=await op(a,'edit','GP-004',{retId:'RET-012',reason:'wrong',qty:50});
      s.ok(u+': void and edit are refused with the ask-an-owner message',v.ok===false&&v.code==='forbidden'&&/Ask an owner/.test(v.error)&&e.code==='forbidden',J([v.code,e.code]));
      s.eq(u+': nothing written',J(a.fs.dump()),before);
      const made0=spy(a);
      a.run('window.gpRetVoid("RET-012")');a.run('window.gpRetEdit("RET-012")');
      s.ok(u+': the Void and Edit handlers build no dialog',made0.length===0&&/Ask an owner/.test(lastToast(a)));
    }
    const a=await goodApp(OWNER());
    a.run("session=null");
    const v=await op(a,'void','GP-004',{retId:'RET-012',reason:'wrong'});
    s.ok('no session: refused',v.ok===false&&v.code==='forbidden');
    for(const u of ['afnan','ammar']){
      const b=await goodApp(OWNER());
      b.run("session="+J(U(u,'owner')));
      const v2=await op(b,'void','GP-004',{retId:'RET-012',reason:'entered twice'});
      s.ok(u+' may void',v2.ok===true,J(v2.error||''));
    }
    // role is not the gate: an "owner" role under another username is refused
    const c=await goodApp(OWNER());
    c.run("session="+J(U('someone','owner')));
    s.ok('a third account with role owner is refused (by username, never role)',(await op(c,'void','GP-004',{retId:'RET-012',reason:'wrong'})).code==='forbidden');
  }
  {
    // void: recount, reopen, audit, struck through, excluded from sums
    const a=await goodApp(OWNER());
    s.eq('before: the pass is closed by completion',store(a,'gatepasses/GP-004').returnStatus+'|'+store(a,'gatepasses/GP-004').expectReturn,'Complete|false');
    const short=await op(a,'void','GP-004',{retId:'RET-012',reason:'ab'});
    s.ok('a reason under 3 characters is refused',short.ok===false&&short.code==='reason'&&a.fs.st.plain.length===0);
    const v=await op(a,'void','GP-004',{retId:'RET-012',reason:'entered twice by mistake'});
    const p=store(a,'gatepasses/GP-004'),r=store(a,'returns/RET-012');
    s.ok('voided',v.ok===true&&v.reopened===true,J(v.error||''));
    s.ok('the return document is KEPT, marked voided with who / when / why',r&&r.voided&&r.voided.by==='afnan'&&r.voided.reason==='entered twice by mistake'&&typeof r.voided.at==='number'&&r.returnedQty===100,J(r));
    s.ok('the pass is recounted to 0 and REOPENED (waiting again, closedAt cleared)',p.returnedQty===0&&p.expectReturn===true&&p.closedAt===null&&p.returnStatus==='Open',J(p));
    s.ok('an append-only audit entry on the pass AND on the return',p.log.length===1&&p.log[0].action==='return-void'&&p.log[0].reopened===true&&p.log[0].ret==='RET-012'&&r.log.length===1&&r.log[0].action==='void'&&p.rev===1&&r.rev===1,J([p.log,r.log]));
    s.ok('the pass is outstanding again and the void return counts for nothing',a.run('_gpIsOutstanding(allPasses[0])')===true&&a.run('_gpReturnedSoFar("GP-004")')===0);
    const again=await op(a,'void','GP-004',{retId:'RET-012',reason:'again'});
    s.ok('voiding twice is refused, nothing written',again.ok===false&&again.code==='void'&&store(a,'gatepasses/GP-004').rev===1);
    s.ok('the toast says the pass is open again',/open again/.test(a.run("_gpRetDoneText('void',{legacy:false,reopened:true,gpId:'GP-004',state:{back:0,sent:100}},'RET-012')")));
    // a new return can be recorded afterwards, totalling correctly
    const n=await rec(a,'GP-004',40);
    s.ok('and a corrected return afterwards totals only live returns (40, not 140)',n.ok&&store(a,'returns/'+n.id).cumulative===40&&store(a,'gatepasses/GP-004').returnedQty===40,J(n.error||''));
  }
  {
    // void when the pass stays full or never was closed
    const a=app(OWNER(),{passes:[GARM()]});
    await rec(a,'GP-004',60);await rec(a,'GP-004',40);
    const v=await op(a,'void','GP-004',{retId:'RET-012',reason:'wrong qty'});
    const p=store(a,'gatepasses/GP-004');
    s.ok('voiding the first of two returns on a closed pass reopens it at 40',v.ok&&p.returnedQty===40&&p.expectReturn===true&&p.returnStatus==='Partial',J(p));
    const b=app(OWNER(),{passes:[GARM()]});
    await rec(b,'GP-004',30);
    const v2=await op(b,'void','GP-004',{retId:'RET-012',reason:'mistake'});
    s.ok('voiding the only return of an OPEN pass leaves it open at 0 (nothing to reopen)',v2.ok&&!v2.reopened&&store(b,'gatepasses/GP-004').returnedQty===0&&store(b,'gatepasses/GP-004').expectReturn===true);
    // closed short stays closed short
    const c=app(OWNER(),{passes:[Object.assign(GARM(),{expectReturn:false,closedShort:true,closedAt:5,returnStatus:'Closed short',returnedQty:30})],returns:[ret('RET-012',GARM(),30)]});
    const v3=await op(c,'void','GP-004',{retId:'RET-012',reason:'wrong'});
    const pc=store(c,'gatepasses/GP-004');
    s.ok('a pass closed short stays closed short after a void (only the total moves)',v3.ok&&pc.closedShort===true&&pc.expectReturn===false&&pc.returnStatus==='Closed short'&&pc.returnedQty===0,J(pc));
  }
  {
    // edit
    const a=app(OWNER(),{passes:[GARM()]});
    await rec(a,'GP-004',40);await rec(a,'GP-004',50);
    const noReason=await op(a,'edit','GP-004',{retId:'RET-012',reason:'',qty:45});
    s.ok('edit needs a reason',noReason.code==='reason');
    const same=await op(a,'edit','GP-004',{retId:'RET-012',reason:'check',qty:40,date:'2026-10-11',notes:''});
    s.ok('editing nothing is refused',same.ok===false&&same.code==='nochange');
    const over=await op(a,'edit','GP-004',{retId:'RET-012',reason:'typo',qty:60,date:'2026-10-11',notes:''});
    s.ok('an edit that would exceed what was sent is refused with the live figures',over.ok===false&&over.code==='over'&&/back 50 pcs/.test(over.error),J(over));
    const ok=await op(a,'edit','GP-004',{retId:'RET-012',reason:'counted wrong',qty:45,date:'2026-10-12',notes:'recount'});
    const r=store(a,'returns/RET-012'),p=store(a,'gatepasses/GP-004');
    s.ok('edit saved',ok.ok===true,J(ok.error||''));
    s.ok('the return carries the new figures, its running total and a log with the old/new values',r.returnedQty===45&&r.cumulative===45&&r.date==='2026-10-12'&&r.notes==='recount'&&r.rev===1&&r.log[0].action==='edit'&&r.log[0].changes.some(c=>c.f==='returnedQty'&&c.from===40&&c.to===45),J(r));
    s.ok('the pass is recounted: 45 + 50 = 95, open',p.returnedQty===95&&p.expectReturn===true&&p.returnStatus==='Partial'&&p.rev===1&&p.log[0].action==='return-edit',J(p));
    s.ok('the later return keeps its own record untouched (never rewritten)',store(a,'returns/RET-013').cumulative===90&&!('rev' in store(a,'returns/RET-013')));
    const up=await op(a,'edit','GP-004',{retId:'RET-012',reason:'it was 50',qty:50,date:'2026-10-12',notes:'recount'});
    s.ok('editing up to the full amount closes the pass',up.ok&&store(a,'gatepasses/GP-004').returnStatus==='Complete'&&store(a,'gatepasses/GP-004').expectReturn===false&&store(a,'gatepasses/GP-004').closedAt!==null,J(store(a,'gatepasses/GP-004')));
    const down=await op(a,'edit','GP-004',{retId:'RET-012',reason:'back to 20',qty:20,date:'2026-10-12',notes:'recount'});
    s.ok('editing down reopens it and says so',down.ok&&down.reopened===true&&store(a,'gatepasses/GP-004').expectReturn===true&&store(a,'gatepasses/GP-004').closedAt===null,J(store(a,'gatepasses/GP-004')));
    const vv=await op(a,'void','GP-004',{retId:'RET-013',reason:'gone'});
    const ve=await op(a,'edit','GP-004',{retId:'RET-013',reason:'xxx',qty:5});
    s.ok('a voided return cannot be edited',vv.ok&&ve.code==='void',J([vv.error,ve.code,ve.error]));
  }
  {
    // fabric: stock follows void and edit
    const a=app(OWNER(),{passes:[FAB()]});
    await rec(a,'GP-010',20);
    const inv0=rollsOf(a)[0].weight;
    const ed=await op(a,'edit','GP-010',{retId:'RET-012',reason:'scale was wrong',qty:18.5,date:'2026-10-11',notes:''});
    s.ok('edit of a fabric return changes the stock roll to the new weight in the same transaction',ed.ok&&rollsOf(a)[0].weight===18.5&&store(a,'fabric_inventory/'+KEY).totalWeight===18.5,J(ed.error||rollsOf(a)));
    s.ok('and writes a stock movement for it',a.fs.keys('fabric_movements/').length===2);
    const vd=await op(a,'void','GP-010',{retId:'RET-012',reason:'entered on the wrong pass'});
    s.ok('void of a fabric return removes the roll it put into stock',vd.ok&&rollsOf(a).length===0&&store(a,'fabric_inventory/'+KEY).totalWeight===0,J(vd.error||''));
    s.ok('the pass is recounted to 0',store(a,'gatepasses/GP-010').returnedQty===0);
  }
  {
    // the roll has moved on: refuse, name it, write nothing
    for(const [why,mut] of [['issued',r=>{r.status='issued';r.issuedTo='GP-090';}],['partly used',r=>{r.partiallyConsumed=true;r.consumptionLog=[{weight:3,po:'PO-1',ts:1}];r.weight=17;}],['reserved',r=>{r.status='reserved';}]]){
      const a=app(OWNER(),{passes:[FAB()]});
      await rec(a,'GP-010',20);
      const b=clone(store(a,'fabric_inventory/'+KEY));mut(b.rolls[0]);a.fs.put('fabric_inventory/'+KEY,b);
      const before=J(a.fs.dump());
      const v=await op(a,'void','GP-010',{retId:'RET-012',reason:'wrong'});
      s.ok('void refused when the returned roll is '+why+', and the roll code is named',v.ok===false&&/RET-012-GP-010/.test(v.error)&&/Nothing was saved/.test(v.error),J(v.error));
      s.eq('void refused ('+why+'): return, pass, stock all untouched',J(a.fs.dump()),before);
      const e=await op(a,'edit','GP-010',{retId:'RET-012',reason:'wrong',qty:10});
      s.ok('edit refused too ('+why+')',e.ok===false&&/RET-012-GP-010/.test(e.error)&&J(a.fs.dump())===before,J(e.error));
    }
    const a=app(OWNER(),{passes:[FAB()]});
    await rec(a,'GP-010',20);
    const b=clone(store(a,'fabric_inventory/'+KEY));b.rolls=[];a.fs.put('fabric_inventory/'+KEY,b);
    const before=J(a.fs.dump());
    const v=await op(a,'void','GP-010',{retId:'RET-012',reason:'wrong'});
    s.ok('a roll that is not in inventory at all is refused, never silently skipped',v.ok===false&&/RET-012-GP-010/.test(v.error)&&J(a.fs.dump())===before,J(v.error));
  }
  {
    // the UI path: modal -> go
    const a=await goodApp(OWNER());
    const made=spy(a);
    a.run('window.gpRetVoid("RET-012")');
    const modal=made.find(n=>n.id==='hrm-modal-back');
    s.ok('the void modal is built with a reason field and TEXT labels on its buttons',modal&&/id="retv-reason"/.test(modal.innerHTML)&&/>Void this return</.test(modal.innerHTML)&&/>Cancel</.test(modal.innerHTML)&&/aria-label="Close"/.test(modal.innerHTML),modal&&modal.innerHTML.slice(0,120));
    a.run('window.gpRetEdit("RET-012")');
    const em=made.filter(n=>n.id==='hrm-modal-back').pop();
    s.ok('the edit modal has qty, date, notes, reason and a text Save button',em&&/id="rete-qty"/.test(em.innerHTML)&&/id="rete-date"/.test(em.innerHTML)&&/id="rete-notes"/.test(em.innerHTML)&&/id="rete-reason"/.test(em.innerHTML)&&/>Save changes</.test(em.innerHTML));
    a.run('window.gpRetVoid("RET-012")');
    a.el('retv-reason').value='entered twice';
    await a.run('window.gpRetModalGo("void","RET-012")');
    s.ok('the modal path voids, patches the page list and toasts',store(a,'returns/RET-012').voided&&a.run('allReturns[0].voided')&&/voided/.test(lastToast(a)),lastToast(a));
    s.ok('and logs the activity with the Monitor "Delete" bucket verb',a.acts.some(x=>x.act==='Return removed (voided)'));
  }

  {
    // two owners void the SAME old-shape return at once: the second sees it voided (the return itself is stamped, not only the pass)
    const old=[{id:'RET-001',gpNum:'GP-004',returnedQty:5,sentQty:100,status:'Partial',date:'2026-04-20',receivedBy:'Abbas',ts:1,vendor:'V',article:'A'}];
    const a=app(OWNER(),{passes:[GARM()],returns:old});
    a.fs.st.beforeCommit=attempt=>{
      if(attempt!==0)return;
      const r=clone(store(a,'returns/RET-001'));r.voided={at:5,by:'ammar',byName:'Ammar',reason:'first owner'};r.rev=1;r.log=[{at:5,by:'ammar',action:'void',reason:'first owner'}];
      a.fs.put('returns/RET-001',r);
    };
    const r=await op(a,'void','GP-004',{retId:'RET-001',reason:'second owner'});
    s.ok('the second void of the same return is refused, the first one stands (one log entry, its reason kept)',r.ok===false&&r.code==='void'&&store(a,'returns/RET-001').log.length===1&&store(a,'returns/RET-001').voided.reason==='first owner',J(r));
  }
  {
    // deleting a pass: a LIVE return blocks it (its stock would be counted twice); a voided one does not (its stock was reversed)
    const mkPass=()=>Object.assign(FAB(),{rollCodes:['R1']});   // an outward process pass (a pass with fabrics[] / poId is an ISSUE and is never returned)
    const inv=()=>[{key:KEY,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rolls:[{rollCode:'R1',weight:50,gsm:220,unit:'kg',status:'issued',issuedTo:'GP-010'}],totalWeight:0,rollsCount:0}];
    const a=app(OWNER(),{passes:[mkPass()],inventory:inv()});
    await rec(a,'GP-010',20);
    let err=null;try{await a.run("_gpDeleteGatePass('GP-010')");}catch(e){err=e;}
    s.ok('a pass with a live return cannot be deleted (the returned fabric is already in stock as new rolls)',err&&/returns recorded/.test(err.message)&&a.fs.store.has('gatepasses/GP-010'),err&&err.message);
    const v=await op(a,'void','GP-010',{retId:'RET-012',reason:'entered on the wrong pass'});
    err=null;try{await a.run("_gpDeleteGatePass('GP-010')");}catch(e){err=e;}
    s.ok('once the return is voided (stock reversed) the pass can be deleted and its original rolls restocked',v.ok&&!err&&!a.fs.store.has('gatepasses/GP-010')&&rollsOf(a).find(x=>x.rollCode==='R1').status==='in_stock',err&&err.message);
  }

  /* ═══ 7 — OLD-SHAPE RETURNS ════════════════════════════════════════════════ */
  s.section('7 — the 25 old-shape returns are tolerated, never rewritten, never counted');
  {
    const gp026={id:'GP-026',ts:5,gpType:'garments',dest:'Old Dyer',article:'Tee',totalUnits:50,expectReturn:false,date:'2026-04-02'};
    const gp081={id:'GP-081',ts:6,gpType:'garments',dest:'Old Dyer',article:'Hoodie',totalUnits:0,expectReturn:false,date:'2026-05-02'};
    const gp090={id:'GP-090',ts:7,gpType:'garments',dest:'Old Dyer',article:'Cap',totalUnits:40,expectReturn:false,date:'2026-05-09'};
    const old=[
      {id:'RET-001',gpNum:'GP-026',returnedQty:80,sentQty:50,status:'Complete',date:'2026-04-20',receivedBy:'Abbas',ts:10,vendor:'Old Dyer',article:'Tee'},
      {id:'RET-002',gpNum:'GP-081',returnedQty:207,sentQty:0,status:'Overage',date:'2026-05-20',receivedBy:'Abbas',ts:11,vendor:'Old Dyer',article:'Hoodie'},
      {id:'RET-003',gpNum:'GP-999',returnedQty:5,sentQty:5,status:'Complete',date:'2026-05-21',receivedBy:'Abbas',ts:12,vendor:'Ghost',article:'?'},
      {id:'RET-004',gpNum:'GP-090',returnedQty:40,sentQty:40,status:'Complete',date:'2026-05-22',receivedBy:'Abbas',ts:13,vendor:'Old Dyer',article:'Cap'}
    ];
    const a=app(OWNER(),{passes:[gp026,gp081,gp090],returns:old,globals:{}});
    const before=J(a.fs.dump());
    let threw=null;
    try{a.run('renderReturnsList()');a.run('_gpRenderOutstanding()');a.run('allPasses.forEach(p=>{_gpPassRowHtml(p);gpWhyNotOutstanding(p);_gpReturnStatus(p);_gpIsOutstanding(p);})');}catch(e){threw=e;}
    s.ok('nothing throws on any old shape',!threw,threw&&threw.stack);
    const html=a.el('ret-list-body').innerHTML;
    s.eq('old entries are never counted (a pass is not made "fully back" by one)',a.run('_gpReturnedSoFar("GP-026")')+'|'+a.run('_gpReturnedSoFar("GP-090")'),'0|0');
    s.ok('the old entry that returned more than was sent is marked unverified, with the reason',/Unverified old entry/.test(html)&&/more came back than was sent/.test(html));
    s.ok('so is the one on a pass that shows nothing sent',/the pass shows nothing sent/.test(html));
    s.ok('so is the one naming a pass that is not on file',/names a pass that is not on file/.test(html));
    s.ok('the old entry that fits its pass carries the muted "not counted" note and no unverified marker',a.run('_gpLegacyProblem(allReturns[3])')===''&&/Old entry, not counted/.test(html));
    s.eq('every row is rendered (4 rows)',(html.match(/class="gp-ret-row"/g)||[]).length,4);
    s.eq('the store is byte-identical: nothing is rewritten on load',J(a.fs.dump()),before);
    s.eq('GP-090 (old record says all back) is not in the Not tracked list, as before',a.run('gpNotTrackedList(allPasses).map(p=>p.id).join()'),'');
    s.ok('and its why-not card says it is an unverified old record',/unverified old entry/.test(a.run('gpWhyNotOutstanding(allPasses[2]).text')));
    const e=await op(a,'edit','GP-090',{retId:'RET-004',reason:'xxx',qty:5});
    s.ok('an old entry is not edited',e.ok===false&&e.code==='legacy'&&J(a.fs.dump())===before,J(e.error));
    const v=await op(a,'void','GP-090',{retId:'RET-004',reason:'wrong entry'});
    const pass=store(a,'gatepasses/GP-090');
    s.ok('voiding an old entry only marks it (the pass is not written, no stock, no reopening)',v.ok&&store(a,'returns/RET-004').voided&&J(pass)===J(JSON.parse(before)['gatepasses/GP-090']),J(v.error||''));
    const v2=await op(a,'void','GP-999',{retId:'RET-003',reason:'names no pass'});
    s.ok('an old entry that names no pass can be voided as a mark (the pass is not there to touch)',v2.ok&&store(a,'returns/RET-003').voided,J(v2.error||''));
    // a NEW-shape return on a pass that also has an old entry: the old one adds nothing
    const b=app(OWNER(),{passes:[Object.assign(GARM(),{expectReturn:true})],returns:[{id:'RET-001',gpNum:'GP-004',returnedQty:100,sentQty:100,status:'Complete',date:'2026-04-20',receivedBy:'Abbas',ts:10}]});
    s.ok('an old entry does not close an open pass: it is still outstanding',b.run('_gpIsOutstanding(allPasses[0])')===true);
    const r=await rec(b,'GP-004',100);
    s.ok('a new return on it counts from 0 (100 of 100 closes it)',r.ok&&store(b,'returns/'+r.id).cumulative===100&&store(b,'gatepasses/GP-004').returnStatus==='Complete',J(r.error||''));
    s.ok('the old entry is untouched',J(store(b,'returns/RET-001'))===J({id:'RET-001',gpNum:'GP-004',returnedQty:100,sentQty:100,status:'Complete',date:'2026-04-20',receivedBy:'Abbas',ts:10}));
  }

  /* ═══ 8 — LOADERS: a failed read is an error, not an empty list ════════════ */
  s.section('8 — a failed read shows an error and Retry, never an empty list');
  {
    const a=app(OWNER(),{globals:{_posLoadFailed:['returns'],allReturns:[]}});
    a.run('allReturns.length=0');
    a.run('renderReturnsList()');
    const h=a.el('ret-list-body').innerHTML;
    s.ok('the returns list says it could not load, with Retry',/Could not load returns/.test(h)&&/Retry/.test(h)&&!/No returns yet/.test(h),h.slice(0,200));
    a.run('_gpRenderOutstanding()');
    const o=a.el('gp-outstanding').innerHTML;
    s.ok('Outstanding says so too, and never "Nothing outstanding"',/Could not load returns/.test(o)&&!/Nothing outstanding/.test(o)&&/gp-retry-btn/.test(o),o.slice(0,200));
    let n=0;a.run('loadData=async()=>{globalThis.__retried=(globalThis.__retried||0)+1;_posLoadFailed=[];}');
    await a.run('window.gpRetryLoad()');
    s.ok('Retry runs the loader again and repaints',a.run('globalThis.__retried')===1&&/No returns yet/.test(a.el('ret-list-body').innerHTML));
    const b=app(OWNER(),{globals:{_posLoadFailed:['gatepasses']}});
    b.run('renderGPPage()');
    s.ok('the Outward list too (passes failed)',/Could not load gatepasses/.test(b.el('gp-list-body').innerHTML)&&!/No gate passes yet/.test(b.el('gp-list-body').innerHTML));
  }

  /* ═══ 9 — UI: who sees what, escaping, owner-only gate ═════════════════════ */
  s.section('9 — the Returns tab: owner buttons, ask-an-owner note, escaping');
  {
    const hostile='<img src=x onerror=alert(1)>';
    const p=Object.assign(GARM(),{dest:hostile,article:hostile});
    const mkRet=ret('RET-012',p,40,{vendor:hostile,article:hostile,receivedBy:hostile,notes:hostile});
    const rv=ret('RET-013',p,10,{voided:{at:1790000000000,by:'afnan',byName:hostile,reason:hostile}});
    const o=app(OWNER(),{passes:[p],returns:[mkRet,rv]});
    o.run('renderReturnsList()');
    const oh=o.el('ret-list-body').innerHTML;
    s.ok('an owner sees Edit and Void on a live return and none on the voided one',(oh.match(/class="gp-ret-void"/g)||[]).length===1&&(oh.match(/class="gp-ret-edit"/g)||[]).length===1);
    s.ok('the voided one is struck through and says who, when, why',/line-through/.test(oh)&&/Voided by/.test(oh));
    s.ok('hostile text is escaped everywhere (no raw tag survives)',!/<img/.test(oh)&&/&lt;img/.test(oh));
    for(const u of ['mustafa','abbas','arfat']){
      const m=app(U(u,u==='abbas'?'worker':'manager'),{passes:[p],returns:[mkRet]});
      m.run('renderReturnsList()');
      const mh=m.el('ret-list-body').innerHTML;
      s.ok(u+': no Edit / Void button, and the plain "ask an owner" note',!/class="gp-ret-(void|edit)"/.test(mh)&&/Only Afnan and Ammar can edit or void one: ask an owner/.test(mh));
    }
    const m=app(U('mustafa','manager'),{passes:[p],returns:[mkRet]});
    m.run('window.gpRetEdit("RET-012")');
    s.ok('the handler itself refuses a non-owner (no dialog)',/Ask an owner/.test(lastToast(m))&&!(m.ctx.document.getElementById('hrm-modal-back')&&m.ctx.document.getElementById('hrm-modal-back').innerHTML));
    // legacy rows for an owner: Void only
    const lg=app(OWNER(),{passes:[GARM()],returns:[{id:'RET-001',gpNum:'GP-004',returnedQty:5,sentQty:100,status:'Partial',date:'2026-04-20',receivedBy:'Abbas',ts:1}]});
    lg.run('renderReturnsList()');
    const lh=lg.el('ret-list-body').innerHTML;
    s.ok('an old entry offers Void but not Edit',/class="gp-ret-void"/.test(lh)&&!/class="gp-ret-edit"/.test(lh));
  }

  /* ═══ 10 — the old request flow no longer bypasses the new maths ═══════════ */
  s.section('10 — an old pending request for a return goes through the same transaction');
  {
    const req={id:'rq1',ts:5,type:'return',targetId:'RET-012',action:'delete',status:'pending',reason:'duplicate entry',requestedBy:'abbas',requestedByName:'Abbas',currentData:{gpNum:'GP-004'}};
    const a=app(OWNER(),{passes:[GARM()],requests:[clone(req)]});
    await rec(a,'GP-004',100);
    a.fs.put('gatepass_edit_requests/rq1',req);
    await a.run('window.gpApproveRequest("rq1")');
    s.ok('approving the old delete request VOIDS the return (kept on file) and reopens the pass, not a blind deleteDoc',store(a,'returns/RET-012')&&store(a,'returns/RET-012').voided&&store(a,'gatepasses/GP-004').expectReturn===true&&!a.fs.st.plain.some(x=>/^delete returns/.test(x)),J(a.fs.st.plain));
    const b=app(U('mustafa','manager'),{passes:[GARM()],requests:[clone(req)]});
    await rec(b,'GP-004',100);
    const before=J(b.fs.dump());
    await b.run('window.gpApproveRequest("rq1")');
    s.ok('a manager who is not an owner cannot approve it',J(b.fs.dump())===before&&/Ask an owner|Afnan and Ammar/.test(lastToast(b)),lastToast(b));
  }

  /* ═══ 11 — the other writers keep working with the new recount ═════════════ */
  s.section('11 — Close short / Reopen / Track still work (Abbas, Mustafa, owners)');
  {
    const p=Object.assign(GARM(),{id:'GP-500'});
    for(const u of ['abbas','mustafa','afnan']){
      const a=app(U(u,u==='afnan'?'owner':'worker'),{passes:[p],returns:[ret('RET-012',p,30)]});
      const c=await a.run("window.gpCloseShort('GP-500','vendor lost 70')");
      const q=store(a,'gatepasses/GP-500');
      s.ok(u+': close short on a pass with 30 of 100 back',c.ok&&q.closedShort===true&&q.log[0].back===30,J(c.error||q));
      const ro=await a.run("window.gpReopen('GP-500','found them')");
      s.ok(u+': reopen',ro.ok&&store(a,'gatepasses/GP-500').expectReturn===true&&store(a,'gatepasses/GP-500').returnStatus==='Partial');
    }
    const a=app(U('arfat','manager'),{passes:[p]});
    s.ok('arfat still refused',(await a.run("window.gpCloseShort('GP-500','x')")).code==='forbidden');
    // a return after a reopen
    const b=app(U('abbas','worker'),{passes:[p],returns:[ret('RET-012',p,30)]});
    await b.run("window.gpCloseShort('GP-500','lost')");await b.run("window.gpReopen('GP-500','back')");
    b.fs.put('gatepasses/GP-500',store(b,'gatepasses/GP-500'));
    const r=await op(b,'record','GP-500',{qty:70,date:'2026-10-11',notes:''});
    s.ok('and a return can be recorded on the reopened pass by anyone',r.ok&&store(b,'returns/'+r.id).cumulative===100,J(r.error||''));
  }

  /* ═══ 12 — source guards ═══════════════════════════════════════════════════ */
  s.section('12 — source: no native dialogs, no Urdu, text labels');
  {
    const a=SRC.indexOf('// ── Returns: record, edit, void (Stage 4');
    const a2=SRC.indexOf('// Fabric inventory engine — one operation per call.');
    const c=SRC.indexOf('// ── Edit / Void a return (Stage 4)');
    const b=SRC.indexOf('// ── Pending Approvals UI');
    const blk=SRC.slice(a,a2)+SRC.slice(c,b);
    s.ok('the blocks are found',a>0&&a2>a&&c>a2&&b>c);
    s.ok('no confirm( / prompt( / alert( in the return record / edit / void code',!/(^|[^A-Za-z_.])(confirm|prompt|alert)\s*\(/m.test(blk),(blk.match(/(confirm|prompt|alert)\s*\(/)||[])[0]);
    s.ok('no Urdu in the block',!/[؀-ۿ]/.test(blk));
    s.ok('every button in the new UI carries a text label',/Save changes/.test(blk)&&/Void this return/.test(blk)&&/>Cancel</.test(blk));
    s.ok('the return write never calls getNextId (the number is minted in the transaction)',!/getNextId\(/.test(blk));
    s.ok('the page lists are not the source of the cumulative in the write path (no _gpReturnedSoFar in the block)',!/_gpReturnedSoFar/.test(blk.slice(blk.indexOf('function _gpPlanReturn'),blk.indexOf('window.submitReturn'))));
    s.ok('no emoji in the new code',!/[\u{1F300}-\u{1FAFF}]/u.test(blk));
    s.ok('no loadData after a return (the lists are patched from the commit)',!/loadData/.test(SRC.slice(SRC.indexOf('window.submitReturn=async'),SRC.indexOf('// A failed read of passes or returns must never read'))));
  }
  return s;
};

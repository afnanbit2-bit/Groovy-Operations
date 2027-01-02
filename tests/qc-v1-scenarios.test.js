/* QC v1 scenarios: nine scripted made-up POs (EX-...) a future writer will execute. Every step asserts the state from the PURE
   functions in js/qc-flow.js (and, for the legacy PO, ph-core.js), with explicit expected values. Nothing is wired. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto');
const harness=require('./harness');
const {suite}=harness;
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
module.exports=async function(){
  const s=suite('qc-v1-scenarios');
  const a=harness.loadApp({files:[]});
  for(const f of ['js/ph-core.js','js/qc-flow.js'])vm.runInContext(read(f),a.ctx,{filename:f});
  const J=x=>JSON.parse(a.run('JSON.stringify('+x+')'));
  const close=o=>J('qcfCloseAuthority('+JSON.stringify(o)+')');
  const SALT='0123456789abcdef0123';
  const kdf=(pin,salt,iter)=>new Promise((res,rej)=>crypto.pbkdf2(pin,salt,iter,32,'sha256',(e,k)=>e?rej(e):res(k.toString('hex'))));
  a.ctx.kdf=kdf;
  const arun=code=>vm.runInContext('(async()=>{'+code+'})()',a.ctx);

  // 1 ─ full count
  s.section('1. EX-1001 full count: cut 150, received 150 in two lots, two checkers');
  {
    const lots=[{lot:1,by:'faizan',qty:90},{lot:2,by:'haris',qty:60}];
    const recv=lots.reduce((n,l)=>n+l.qty,0);
    s.eq('step 1-2: two lots add up to 150',recv,150);
    s.eq('two different people recorded the lots',new Set(lots.map(l=>l.by)).size,2);
    s.ok('both are checkers who may record',lots.every(l=>J('qcfCanRecord("'+l.by+'")')===true&&J('qcfRoleOf("'+l.by+'")')==='qc_checker'));
    const v=J('phQcVerdict({M:150},{M:150})');
    s.eq('received vs cut state is exact',v.total.state,'exact');
    const ask=close({flow:2,user:'faizan',total:150,received:recv});
    s.ok('step 3: checker ASKS, cannot close',ask.action==='ask'&&ask.allowed===false&&ask.kind==='exact');
    s.eq('the ask tells the QC manager',ask.notify.join(),'qc_manager');
    const c=close({flow:2,user:'shahmeer',total:150,received:recv});
    s.ok('step 4: QC manager closes exact, no reason needed',c.allowed===true&&c.action==='close'&&c.kind==='exact'&&c.fallback===false);
    s.eq('bell: QC manager role + owners copy',c.notify.join(),'qc_manager,owner');
  }

  // 2 ─ short
  s.section('2. EX-1002 short: cut 120, received 117');
  {
    s.ok('old 2% rule is NOT used: 120 cut, 117 is short',close({flow:2,user:'shahmeer',total:120,received:117,reason:'Lost in the line',cause:'lost_in_line'}).kind==='short');
    const chk=close({flow:2,user:'haris',total:120,received:117,reason:'Lost in the line',cause:'lost_in_line'});
    s.ok('checker cannot close short, only asks',chk.allowed===false&&chk.action==='ask'&&chk.kind==='short');
    const noReason=close({flow:2,user:'shahmeer',total:120,received:117,cause:'lost_in_line'});
    s.ok('no reason refused',noReason.allowed===false&&noReason.action==='refuse');
    s.ok('reason of 4 chars refused',close({flow:2,user:'shahmeer',total:120,received:117,reason:'lost',cause:'lost_in_line'}).allowed===false);
    const noCause=close({flow:2,user:'shahmeer',total:120,received:117,reason:'Lost in the line'});
    s.ok('no cause refused',noCause.allowed===false&&noCause.action==='refuse');
    s.ok('a cause outside the four refused',close({flow:2,user:'shahmeer',total:120,received:117,reason:'Lost in the line',cause:'bad_luck'}).allowed===false);
    s.eq('the four causes',J('QCF_CLOSE_CAUSES').join(),'cutting_miscount,lost_in_line,damaged_before_qc,other');
    for(const c of ['cutting_miscount','lost_in_line','damaged_before_qc','other'])
      s.ok('QC manager closes short with cause '+c,close({flow:2,user:'shahmeer',total:120,received:117,reason:'Lost in the line',cause:c}).allowed===true);
    const ok=close({flow:2,user:'shahmeer',total:120,received:117,reason:'Lost in the line',cause:'lost_in_line'});
    s.ok('QC manager closes: allowed, not fallback, notify manager+owners',ok.allowed&&ok.fallback===false&&ok.notify.join()==='qc_manager,owner');
    s.eq('who asks next: QC manager present',J('qcfNextCloser(["qc_manager","ops_manager","owner"])'),'qc_manager');
    s.eq('QC manager away: Mustafa (ops_manager)',J('qcfNextCloser(["ops_manager","owner"])'),'ops_manager');
    s.eq('both away: owners',J('qcfNextCloser(["owner"])'),'owner');
    s.eq('nobody: null',J('qcfNextCloser([])'),null);
    const m=close({flow:2,user:'mustafa',total:120,received:117,reason:'Lost in the line',cause:'lost_in_line'});
    s.ok('Mustafa closes with fallback flag',m.allowed&&m.fallback===true);
    for(const u of ['afnan','ammar'])s.ok(u+' (owner) closes with fallback flag',close({flow:2,user:u,total:120,received:117,reason:'Lost in the line',cause:'lost_in_line'}).fallback===true);
    s.ok('QA account cannot close',close({flow:2,user:'claude',total:120,received:117,reason:'Lost in the line',cause:'lost_in_line'}).action==='refuse');
  }

  // 3 ─ over
  s.section('3. EX-1003 over count: cut 100, received 104');
  {
    const base={flow:2,total:100,received:104};
    s.eq('kind is over',close(Object.assign({user:'shahmeer',reason:'Cutting sheet miscounted',cause:'cutting_miscount'},base)).kind,'over');
    s.ok('checker only asks',close(Object.assign({user:'faizan'},base)).action==='ask');
    s.ok('no reason refused',close(Object.assign({user:'shahmeer',cause:'cutting_miscount'},base)).allowed===false);
    s.ok('no cause refused',close(Object.assign({user:'shahmeer',reason:'Cutting sheet miscounted'},base)).allowed===false);
    const c=close(Object.assign({user:'shahmeer',reason:'Cutting sheet miscounted',cause:'cutting_miscount'},base));
    s.ok('QC manager closes over with reason + cause',c.allowed&&c.kind==='over'&&c.fallback===false);
    s.ok('Mustafa falls back for over',close(Object.assign({user:'mustafa',reason:'Cutting sheet miscounted',cause:'cutting_miscount'},base)).fallback===true);
    s.ok('1 piece over is also over (no allowance)',close({flow:2,user:'faizan',total:100,received:101}).kind==='over');
  }

  // 4 ─ rework
  s.section('4. PO-1004 rework: 10 pieces, 7 fixed, 3 failed, one undo');
  {
    const T=1767225600000;
    const R=o=>J('qcfReworkEntry('+JSON.stringify(o)+')');
    const base={poId:'PO-1004',size:'M',by:'faizan',byName:'Faizan',byUid:'uid-f'};
    const e1=R(Object.assign({rand:'r1r1',total:7,outcome:'fixed',at:T+1},base));
    s.ok('7 fixed entry ok, goes back to barcode',e1.ok&&e1.destination==='barcode'&&!('fault' in e1.entry)&&e1.entry.by==='faizan'&&e1.entry.type==='rework');
    const bad=R(Object.assign({rand:'r2r2',total:3,outcome:'failed',at:T+2},base));
    s.ok('3 failed WITHOUT fault type refused',bad.ok===false);
    s.ok('fault outside the list refused',R(Object.assign({rand:'r2r2',total:3,outcome:'failed',fault:'vibes',at:T+2},base)).ok===false);
    const e2=R(Object.assign({rand:'r2r2',total:3,outcome:'failed',fault:'stitching',at:T+2},base));
    s.ok('3 failed with fault goes to B-stock',e2.ok&&e2.destination==='bstock'&&e2.entry.fault==='stitching');
    s.ok('zero qty / fraction refused',R(Object.assign({rand:'r3r3',total:0,outcome:'fixed',at:T+3},base)).ok===false&&R(Object.assign({rand:'r3r3',total:1.5,outcome:'fixed',at:T+3},base)).ok===false);
    s.ok('QA account cannot record rework',R({poId:'PO-1004',size:'M',total:1,outcome:'fixed',at:T+3,rand:'r3r3',by:'claude',byUid:'u'}).ok===false);
    let log=[Object.assign({id:e1.id},e1.entry),Object.assign({id:e2.id},e2.entry)];
    const net=l=>J('qcfReworkNet('+JSON.stringify(l)+')');
    s.eq('net after both: fixed 7, failed 3',JSON.stringify(net(log).net['PO-1004|M']),'{"fixed":7,"failed":3}');
    const U=(l,o)=>J('qcfReworkUndo('+JSON.stringify(l)+','+JSON.stringify(o)+')');
    const ub={by:'faizan',byName:'Faizan',byUid:'uid-f'};
    s.ok('undo without reason refused',U(log,Object.assign({target:e1.id,at:T+4},ub)).ok===false);
    s.ok('undo of unknown entry refused',U(log,Object.assign({target:'nope',at:T+4,reason:'Counted wrong'},ub)).ok===false);
    const u=U(log,Object.assign({target:e1.id,at:T+4,reason:'Counted wrong'},ub));
    s.ok('undo ok, points at original, id has -U-',u.ok&&u.entry.undoes===e1.id&&u.entry.type==='rework_undo'&&u.entry.reason==='Counted wrong'&&u.entry.total===7&&u.id===e1.id.replace('-W-','-U-'));
    s.eq('returned log has 3 entries (original retained)',u.log.length,3);
    s.ok('original entry still in the log unchanged',JSON.stringify(u.log[0])===JSON.stringify(log[0]));
    s.eq('input log not mutated',log.length,2);
    log=u.log;
    s.eq('net after undo: fixed 0, failed 3',JSON.stringify(net(log).net['PO-1004|M']),'{"fixed":0,"failed":3}');
    const again=U(log,Object.assign({target:e1.id,at:T+5,reason:'Counted wrong again'},ub));
    s.ok('second undo of the same entry refused',again.ok===false&&/already undone/.test(again.error));
    s.ok('undoing an undo is not allowed',U(log,Object.assign({target:u.id,at:T+6,reason:'Changed my mind'},ub)).ok===false);
    s.eq('no orphans',net(log).orphans.length,0);
  }

  // 5 ─ missing bundles
  s.section('5. PO-1005 missing bundle: tickets 1-10, sheet has 9');
  {
    const tickets=[1,2,3,4,5,6,7,8,9,10],sheet=[1,2,3,4,5,6,7,8,10];
    const missing=J('qcfMissingBundles('+JSON.stringify(tickets)+','+JSON.stringify(sheet)+')');
    s.eq('the missing bundle is 9',missing.join(),'9');
    const D=o=>J('qcfMissingBundleDecision('+JSON.stringify(o)+')');
    const o={po:'PO-1005',bundle:9,reason:'Found in the stitching hall, returned',at:10};
    s.ok('checker refused',D(Object.assign({by:'faizan'},o)).ok===false&&D(Object.assign({by:'haris'},o)).ok===false);
    s.ok('QA account refused',D(Object.assign({by:'claude'},o)).ok===false);
    const d=D(Object.assign({by:'shahmeer'},o));
    s.ok('QC manager records it',d.ok&&d.record.type==='missing_bundle_decision'&&d.record.bundle===9&&d.record.byRole==='qc_manager'&&d.record.by==='shahmeer');
    s.ok('Mustafa and owners as fallback',['mustafa','afnan','ammar'].every(u=>D(Object.assign({by:u},o)).ok));
    s.ok('short reason refused',D({po:'PO-1005',bundle:9,reason:'no',at:10,by:'shahmeer'}).ok===false);
    s.ok('no PO refused',D({bundle:9,reason:'Found in the hall',at:10,by:'shahmeer'}).ok===false);
    s.ok('no time refused',D({po:'PO-1005',bundle:9,reason:'Found in the hall',by:'shahmeer'}).ok===false);
  }

  // 6 ─ measurement
  s.section('6. EX-1006 measurement: chart 32 in');
  {
    const M=(sp,ac)=>J('qcfMeasureCheck('+sp+','+ac+')');
    s.ok('+1 inch passes',M(32,33).pass===true&&M(32,33).diff===1);
    s.ok('-1 inch passes',M(32,31).pass===true&&M(32,31).diff===-1);
    s.ok('exact passes',M(32,32).pass===true);
    s.ok('+1.01 fails',M(32,33.01).pass===false&&/Over/.test(M(32,33.01).reason));
    s.ok('-1.01 fails',M(32,30.99).pass===false&&/Under/.test(M(32,30.99).reason));
    s.ok('decimals: 32.1 vs 31.1 is exactly 1 and passes',M(32.1,31.1).pass===true);
    s.eq('tolerance setting is 1 inch',J('QCF_POLICY_DEFAULTS.tolInch'),1);
    const checks=(ms,okFlag)=>{const c={};J('QCF_CHECK_IDS').forEach(id=>{c[id]={ok:true};});c.measured_pieces={ok:okFlag,measures:ms};if(!okFlag)c.measured_pieces.note='Chest too wide';return{bundle:1,checks:c};};
    const V=r=>J('qcfBundleValidate('+JSON.stringify(r)+')');
    s.ok('a bundle with pieces at +1 and -1 passes',V(checks([{spec:32,actual:33},{spec:32,actual:31}],true)).passed===true);
    s.ok('claiming ok with +1.01 is caught',V(checks([{spec:32,actual:33.01}],true)).ok===false);
    const f=V(checks([{spec:32,actual:33.01}],false));
    s.ok('+1.01 recorded as failed with a note is valid but not passed',f.ok===true&&f.passed===false&&f.failed.join()==='measured_pieces');
    s.ok('no measurement refused',V(checks([],true)).ok===false);
    // 2% no longer closes: 120 cut, 117 (2.5% short), and 100 cut 98 (exactly 2%) both short; no tolerance function is consulted
    s.ok('100 cut / 98 received (exactly 2%) is short, not closable by a checker',close({flow:2,user:'faizan',total:100,received:98}).kind==='short'&&close({flow:2,user:'faizan',total:100,received:98}).action==='ask');
    s.ok('qc-flow.js does not reference the 2% helpers',!/phQcTolerance|phQcAllowance|PHQC_TOL_PCT|PHQC_TOTAL_EXACT_BELOW/.test(read('js/qc-flow.js').replace(/\/\*[\s\S]*?\*\//,'').replace(/\/\/.*$/gm,'')));
  }

  // 7 ─ PIN lock
  s.section('7. EX-1007 two people, a locked PIN');
  {
    const out=JSON.parse(await arun(`
      let A=await qcfPinSet("EgngetnoSn4o5lX0o6sa","4821","${SALT}",kdf),B=await qcfPinSet("zCuTdnXxgp0LfQbWZ2d8","7350","${SALT}",kdf);
      const res=[];
      for(let i=0;i<6;i++){const c=await qcfPinCheck(A,"0000",kdf,100+i);A=c.record;res.push(c.result+c.record.fails);}
      const a6=await qcfPinCheck(A,"4821",kdf,200);
      const b1=await qcfPinCheck(B,"7350",kdf,201);
      const reset=qcfPinReset(A,"shahmeer",300);
      const afterReset=await qcfPinCheck(reset.record,"4821",kdf,301);
      const re=await qcfPinSet("EgngetnoSn4o5lX0o6sa","9911","${SALT}",kdf);
      const again=await qcfPinCheck(re,"9911",kdf,302);
      const chkReset=qcfPinReset(A,"haris",300);
      return JSON.stringify({res,aLocked:A.lockedAt,a6:a6.result,a6ok:a6.ok,bRes:b1.result,bOk:b1.ok,bFails:B.fails,bLocked:B.lockedAt,resetOk:reset.ok,afterReset:afterReset.result,again:again.result,chkReset:chkReset.ok});`));
    s.eq('6 wrong tries inside 15 minutes: wrong1..5 then locked6',out.res.join(),'wrong1,wrong2,wrong3,wrong4,wrong5,locked6');
    s.eq('A locked at the 6th try time',out.aLocked,105);
    s.ok('A refused even with the right PIN',out.a6==='locked'&&out.a6ok===false);
    s.ok('B unaffected: right PIN ok, no fails, not locked',out.bRes==='ok'&&out.bOk===true&&out.bFails===0&&out.bLocked===null);
    s.ok('a checker cannot reset A',out.chkReset===false);
    s.ok('QC manager resets A; PIN blank until A sets a new one',out.resetOk===true&&out.afterReset==='no_pin');
    s.eq('new PIN works after reset',out.again,'ok');
  }

  // 8 ─ due date
  s.section('8. EX-1008 due date: first lot Thursday 7 Jan 2027');
  {
    const st=(live,today)=>J('qcfDueStatus("'+live+'","'+today+'")');
    s.eq('7 Jan 2027 is a Thursday',new Date('2027-01-07T00:00:00Z').getUTCDay(),4);
    s.eq('due = Mon 11 Jan (Fri, Sat, Mon; Sunday skipped)',st('2027-01-07','2027-01-07').due,'2027-01-11');
    const expect=[['2027-01-07','ok',0,0],['2027-01-08','ok',1,1],['2027-01-09','ok',2,2],['2027-01-10','ok',2,3],['2027-01-11','amber',3,4],['2027-01-13','amber',5,6],['2027-01-14','red',6,7],['2027-01-20','red',11,13]];
    for(const [d,status,wd,cd] of expect){const r=st('2027-01-07',d);s.ok(d+': '+status+' (workdays '+wd+', calendar '+cd+')',r.status===status&&r.workdays===wd&&r.days===cd);}
    s.ok('stuckDays passed through: stuckDays 4 makes 11 Jan red',J('qcfDueStatus("2027-01-07","2027-01-11",{stuckDays:4})').status==='red');
    s.ok('no first lot: not_started, no due date, never late',(r=>r.status==='not_started'&&r.due===null&&r.daysLeft===null&&r.label==='Starts when the first lot arrives')(J('qcfDueStatus(null,"2027-03-01")')));
    s.ok('default policy stuckDays is 7, delay target 3',J('QCF_POLICY_DEFAULTS.stuckDays')===7&&J('QCF_POLICY_DEFAULTS.delayTargetDays')===3);
  }

  // 9 ─ legacy regression
  s.section('9. EX-0009 old PO (no flow) keeps the legacy 2% per-size rule');
  {
    const ca=close({user:'shahmeer',total:100,received:98});
    s.ok('qcfCloseAuthority says legacy for a PO without flow',ca.legacy===true&&ca.allowed===false&&ca.action==='refuse'&&ca.notify.length===0);
    s.ok('flow:1 is also legacy',close({flow:1,user:'shahmeer',total:100,received:98}).legacy===true);
    s.eq('PHQC_TOL_PCT unchanged',J('PHQC_TOL_PCT'),2);
    s.eq('allowance for 100 is 2 pieces',J('phQcAllowance(100)'),2);
    const w=J('phQcVerdict({M:100},{M:98})');
    s.ok('98 of 100 is within tolerance (legacy still allows 2%)',w.state==='within'&&w.sizes.M.allow===2);
    s.eq('97 of 100 is short',J('phQcVerdict({M:100},{M:97})').state,'short');
    s.eq('exact 100 is exact',J('phQcVerdict({M:100},{M:100})').state,'exact');
    s.eq('102 of 100 is over (accepted and flagged, inside 2%)',J('phQcVerdict({M:100},{M:102})').state,'over');s.eq('103 of 100 is over_refused',J('phQcVerdict({M:100},{M:103})').state,'over_refused');
    s.eq('flow-2 total rule untouched: 120 allows 2',J('phQcTolerance(120).pieces'),2);
    s.ok('below 40 units must match exactly',J('phQcTolerance(39)').exact===true&&J('PHQC_TOTAL_EXACT_BELOW')===40);
  }
  return s;
};

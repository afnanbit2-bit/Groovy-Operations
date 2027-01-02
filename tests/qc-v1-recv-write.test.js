/* QC flow v1: the receiving-count WRITER (js/qc-recv-write.js): Fulfilment's count of a booked STN, its close and its void. Behind the switch, no screen.
   The count is a warehouse_receipts document in the EXISTING receive-stock shape, so the rules' own regex and key list are read from firestore.rules and applied to what is written (zero new rules bytes);
   close and void are map fields on stock_transfers/{stn}. The fake Firestore (tests/qc-m0-fs.js) does not enforce rules: the shape check below does. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js','js/qc-flow-recv.js','js/receive-core.js','js/qc-recv-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']]};
const RULES=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
const SRC=fs.readFileSync(path.join(__dirname,'..','js/qc-recv-write.js'),'utf8');
// the rule of warehouse_receipts create, read from the rules file: the lines regex, the key list, the countedBy names
const rx=/\(d\.lines\.join\('\\n'\) \+ '\\n'\)\.matches\('([^']+)'\)/.exec(RULES.slice(RULES.indexOf('match /warehouse_receipts/')));
const LINES_RE=new RegExp(rx[1].replace(/\\n/g,'\n'));
const KEYS=/hasOnly\(\[([^\]]+)\]\)/.exec(RULES.slice(RULES.indexOf('match /warehouse_receipts/')))[1].split(',').map(x=>x.trim().replace(/'/g,''));
const ruleOk=(d)=>{const e=[];
  if(!Object.keys(d).filter(k=>k!=='_id').every(k=>KEYS.indexOf(k)>-1))e.push('keys '+Object.keys(d));
  if(!(Array.isArray(d.lines)&&d.lines.length>=1&&d.lines.length<=200&&LINES_RE.test(d.lines.join('\n')+'\n')))e.push('lines '+J(d.lines));
  if(!(Number.isInteger(d.total)&&d.total>=1))e.push('total');
  if(['Umair','Fawad'].indexOf(d.countedBy)<0)e.push('countedBy');
  if(!(typeof d.note==='string'&&d.note.length<300))e.push('note');
  if(!(typeof d.byName==='string'&&d.byName.length<=60))e.push('byName');
  if(!(typeof d.poRef==='string'&&d.poRef.length<=60))e.push('poRef');
  if(!(Array.isArray(d.edits)&&d.edits.length===0))e.push('edits');
  if(!d.uid)e.push('uid');
  if(!d.at||!d.at.__ts)e.push('at is not the server time');
  return e;};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const STN={id:'STN-001',poId:'PO-404',poName:'Sand Linen Shirt',productCode:'GLS404',items:[{size:'S',qty:10},{size:'M',qty:20}],total:30,by:'Haris',ts:'2026-12-17T04:00:00.000Z',status:'booked'};
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);S.put('stock_transfers/STN-001',JSON.parse(J(STN)));return S;};
const mk=(S,u,mut)=>{const d=makeDevice(S,u,u,{extraFiles:EXTRA,mut:mut===null?undefined:(mut||ON)});d.app.run('globalThis.serverTimestamp=function(){return {__ts:true,ms:Date.now()};};');return d;};
const call=(d,fn,args)=>d.app.run(fn+'('+args.map(a=>J(a)).join(',')+')');
const receipts=S=>S.colKeys('warehouse_receipts').map(k=>Object.assign({_id:k.split('/').pop()},S.get(k)));
const stn=S=>S.get('stock_transfers/STN-001');

module.exports=async function(){
  const s=suite('qc-v1-recv-write');
  s.section('1. load: prefixes, no side effects, switch off writes nothing');
  {
    const S=fresh(),u=mk(S,'umair',null);
    const before=J([...S.docs.keys()].sort());
    let r=await call(u,'qcrwCount',['STN-001',{S:10,M:20},'']);
    s.ok('switch OFF: refused, "not switched on"',r.ok===false&&r.code==='forbidden'&&/not switched on/.test(r.error),J(r));
    s.eq('(nothing written)',J([...S.docs.keys()].sort()),before);
    const names=[...SRC.matchAll(/^(?:async\s+)?(?:function\s+([A-Za-z0-9_$]+)|(?:const|let|var)\s+([A-Za-z0-9_$]+))/gm)].map(x=>x[1]||x[2]);
    s.ok('every global of js/qc-recv-write.js is qcrw / _qcrw / QCRW_ prefixed',names.length>5&&names.every(n=>/^(qcrw|_qcrw|QCRW_)/.test(n)),names.join());
    s.ok('no Math.random outside the id helper, no native confirm, no loadData',!/confirm\(|loadData\(/.test(SRC)&&(SRC.match(/Math\.random/g)||[]).length===1);
    s.ok('the script is in index.html after qc-flow-recv.js and in the precache',/qc-flow-recv\.js[^\n]*\n<script src="\/js\/qc-recv-write\.js/.test(fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'))&&/qc-recv-write\.js/.test(fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8')));
  }

  s.section('2. count: the existing warehouse_receipts shape, stock_transfers untouched');
  {
    const S=fresh(),u=mk(S,'umair'),stnBefore=J(stn(S));
    let r=await call(u,'qcrwCount',['STN-001',{S:10,M:20},'']);
    s.ok('Umair counts exactly what was booked: saved, state received',r.ok===true&&r.state==='received'&&r.total===30,J(r));
    const d=receipts(S)[0];
    s.ok('the document passes the rules\' own checks (keys, lines regex, total, countedBy, note, at = server time)',!!d&&ruleOk(d).length===0,J(d&&ruleOk(d)));
    s.ok('poRef = the STN, lines = article|size|0|typed, countedBy Umair',d.poRef==='STN-001'&&J(d.lines)===J(['GLS404|M|0|20','GLS404|S|0|10'])&&d.countedBy==='Umair'&&d.total===30,J(d));
    s.eq('stock_transfers/STN-001 is byte for byte the same (status booked, no field added)',J(stn(S)),stnBefore);
    s.eq('exactly one document was written',S.colKeys('warehouse_receipts').length,1);
    r=await call(u,'qcrwCount',['STN-001',{S:10,M:20},'']);
    s.ok('counting an STN that already matched is refused',r.ok===false&&/already counted/i.test(r.error),J(r));
    s.ok('qcrwRead says received',(await call(u,'qcrwRead',['STN-001'])).state==='received');
  }
  {
    const S=fresh(),u=mk(S,'umair');
    let r=await call(u,'qcrwCount',['STN-001',{S:10,M:18},'']);
    s.ok('short without a reason: refused, plain words',r.ok===false&&r.code==='invalid'&&/reason/.test(r.error),J(r));
    r=await call(u,'qcrwCount',['STN-001',{S:10,M:18},'two shirts torn in the carton']);
    s.ok('short with a reason: saved, state received_short',r.ok===true&&r.state==='received_short',J(r));
    const d=receipts(S)[0];
    s.ok('the reason is the note; the shape is the rules\'',d.note==='two shirts torn in the carton'&&ruleOk(d).length===0,J(ruleOk(d)));
    const S2=fresh(),u2=mk(S2,'umair');
    r=await call(u2,'qcrwCount',['STN-001',{S:10},'M did not come at all']);
    s.ok('a booked size left out: no line for it (the rule wants 1+ pieces per line), counted as 0 (short 20)',r.ok===true&&J(receipts(S2)[0].lines)===J(['GLS404|S|0|10'])&&r.result.diff===-20,J(r));
    const S3=fresh(),u3=mk(S3,'umair');
    r=await call(u3,'qcrwCount',['STN-001',{S:12,M:20},'two extra S in the carton']);
    s.ok('over: state received_over',r.ok===true&&r.state==='received_over',J(r));
    r=await call(u3,'qcrwCount',['STN-001',{S:0,M:0},'nothing']);
    s.ok('all zeros: refused in plain words (the rule needs 1+ pieces)',r.ok===false&&/Nothing was counted/.test(r.error),J(r));
    r=await call(u3,'qcrwCount',['STN-001',{S:1.5},'half a shirt']);
    s.ok('a fraction is refused',r.ok===false&&/whole number/.test(r.error),J(r));
    r=await call(u3,'qcrwCount',['STN-001',{S:20000},'too many']);
    s.ok('more than 9999 on a line is refused',r.ok===false,J(r));
  }

  s.section('3. one id per press');
  {
    const S=fresh(),u=mk(S,'umair');
    let r=await call(u,'qcrwCount',['STN-001',{S:10,M:18},'two shirts torn in the carton',{opId:'QCR-STN-001-press1'}]);
    s.ok('first press',r.ok===true&&r.id==='QCR-STN-001-press1',J(r));
    const again=await call(u,'qcrwCount',['STN-001',{S:10,M:18},'two shirts torn in the carton',{opId:'QCR-STN-001-press1'}]);
    s.ok('the same press again (a double click, a lost answer): {already:true}, nothing more written',again.ok===true&&again.already===true&&S.colKeys('warehouse_receipts').length===1,J(again));
    const lost=fresh(),ul=mk(lost,'umair');lost.hooks.lostAck=true;
    r=await call(ul,'qcrwCount',['STN-001',{S:10,M:20},'',{opId:'QCR-STN-001-lost'}]);
    s.ok('the SDK re-runs the callback after a lost answer: still ONE receipt',r.ok===true&&lost.colKeys('warehouse_receipts').length===1,J(r));
  }

  s.section('4. who may count');
  {
    const S=fresh();
    for(const who of ['haris','faizan','shahmeer','qcteam','packing']){
      const d=mk(S,who);const r=await call(d,'qcrwCount',['STN-001',{S:10,M:20},'']);
      s.ok(who+' may not count: refused',r.ok===false&&r.code==='forbidden'&&/Fulfilment and the owners/.test(r.error),J(r));
    }
    const a=mk(S,'afnan');
    let r=await call(a,'qcrwCount',['STN-001',{S:10,M:20},'']);
    s.ok('an owner must say WHO counted (Umair or Fawad): refused',r.ok===false&&/Umair or Fawad/.test(r.error),J(r));
    r=await call(a,'qcrwCount',['STN-001',{S:10,M:20},'',{counter:'Fawad'}]);
    s.ok('an owner naming Fawad: saved; byName is the owner, countedBy Fawad',r.ok===true&&receipts(S)[0].countedBy==='Fawad'&&receipts(S)[0].byName==='Afnan',J(r));
    const S2=fresh(),u=mk(S2,'umair');
    r=await call(u,'qcrwCount',['STN-999',{S:1},'x y z w v']);
    s.ok('an STN that does not exist: refused',r.ok===false&&r.code==='missing',J(r));
    r=await call(u,'qcrwCount',['nonsense',{S:1},'x y z w v']);
    s.ok('a bad transfer number is refused',r.ok===false&&r.code==='invalid',J(r));
    S2.put('stock_transfers/STN-002',Object.assign(JSON.parse(J(STN)),{id:'STN-002',status:'cancelled'}));
    r=await call(u,'qcrwCount',['STN-002',{S:1},'x y z w v']);
    s.ok('a transfer that is not booked is refused',r.ok===false&&/not booked/.test(r.error),J(r));
    r=await call(u,'qcrwCount',['STN-001',{S:10,M:20},'',{pin:{employeeId:'x',stamp:'bad'}}]);
    s.ok('a PIN stamp that does not fit the login is refused (code pin)',r.ok===false&&r.code==='pin',J(r));
  }

  s.section('5. close: the QC manager chain only, a map field on the transfer');
  {
    const S=fresh(),u=mk(S,'umair'),m=mk(S,'shahmeer'),h=mk(S,'haris'),o=mk(S,'afnan');
    let r=await call(u,'qcrwCount',['STN-001',{S:10,M:18},'two shirts torn in the carton']);const cid=r.id;
    r=await call(u,'qcrwClose',['STN-001',cid,'accepted short, two torn']);
    s.ok('Umair cannot close',r.ok===false&&r.code==='forbidden'&&/QC manager/.test(r.error),J(r));
    r=await call(h,'qcrwClose',['STN-001',cid,'accepted short, two torn',null,{pin:{employeeId:'zCuTdnXxgp0LfQbWZ2d8',stamp:b64({employeeId:'zCuTdnXxgp0LfQbWZ2d8',name:'Haris',role:'qc_checker',station:'haris',iat:CLOCK.t,exp:CLOCK.t+300000})+'.sig'}}]);
    s.ok('a checker cannot close (haris)',r.ok===false&&/QC manager/.test(r.error||''),J(r));
    r=await call(m,'qcrwClose',['STN-001',cid,'oops']);
    s.ok('a reason under 5 characters is refused',r.ok===false&&/reason/i.test(r.error),J(r));
    const bad=await call(m,'qcrwClose',['STN-001','QCR-STN-001-nothing','accepted short, two torn']);
    s.ok('a count id that is not a count of this STN is refused',bad.ok===false&&/not a count of/.test(bad.error),J(bad));
    r=await call(m,'qcrwClose',['STN-001',cid,'accepted short, two torn','torn in transit']);
    s.ok('the QC manager closes: saved, state closed',r.ok===true&&r.state==='closed'&&r.role==='qc_manager',J(r));
    const row=stn(S).recvClose&&stn(S).recvClose[cid];
    s.ok('recvClose.<count id> holds {of, by, byName, role, reason, cause, at} (a map, no array)',!!row&&row.of===cid&&row.by==='shahmeer'&&row.role==='qc_manager'&&row.cause==='torn in transit'&&/accepted short/.test(row.reason)&&!Array.isArray(stn(S).recvClose),J(row));
    s.ok('stock_transfers.status is still booked; items and total are untouched',stn(S).status==='booked'&&J(stn(S).items)===J(STN.items)&&stn(S).total===30,J(stn(S)));
    s.ok('the time is the synced clock (within a minute of the fake server time)',Math.abs(row.at-CLOCK.t)<120000,J([row.at,CLOCK.t]));
    s.eq('qcrwRead: state closed',(await call(o,'qcrwRead',['STN-001'])).state,'closed');
    r=await call(m,'qcrwClose',['STN-001',cid,'accepted short, two torn']);
    s.ok('pressing close again: {already:true}',r.ok===true&&r.already===true,J(r));
    r=await call(m,'qcrwVoid',['STN-001',cid,'wrong transfer counted']);
    s.ok('a closed count cannot be voided',r.ok===false&&/already closed/.test(r.error),J(r));
    r=await call(u,'qcrwCount',['STN-001',{S:10,M:20},'']);
    s.ok('a closed STN cannot be counted again',r.ok===false&&/closed/.test(r.error),J(r));
    // an exact count needs no close
    const S2=fresh(),u2=mk(S2,'umair'),m2=mk(S2,'shahmeer');
    const ex=await call(u2,'qcrwCount',['STN-001',{S:10,M:20},'']);
    r=await call(m2,'qcrwClose',['STN-001',ex.id,'nothing to close here']);
    s.ok('an exact count has nothing to close',r.ok===false&&/exact/.test(r.error),J(r));
    // an owner closes too
    const S3=fresh(),u3=mk(S3,'umair'),o3=mk(S3,'afnan');
    const c3=await call(u3,'qcrwCount',['STN-001',{S:12,M:20},'two extra in the carton']);
    r=await call(o3,'qcrwClose',['STN-001',c3.id,'extra accepted, stock it','counted over']);
    s.ok('an owner closes an over count',r.ok===true&&stn(S3).recvClose[c3.id].role==='owner',J(r));
  }

  s.section('6. void: takes a count back; the count stays on record');
  {
    const S=fresh(),u=mk(S,'umair'),m=mk(S,'shahmeer');
    let r=await call(u,'qcrwCount',['STN-001',{S:10,M:18},'two shirts torn in the carton']);const c1=r.id;
    r=await call(u,'qcrwVoid',['STN-001',c1,'counted the wrong carton']);
    s.ok('Umair cannot void',r.ok===false&&r.code==='forbidden',J(r));
    r=await call(m,'qcrwVoid',['STN-001',c1,'x']);
    s.ok('a short reason is refused',r.ok===false&&/reason/.test(r.error),J(r));
    r=await call(m,'qcrwVoid',['STN-001',c1,'counted the wrong carton']);
    s.ok('the QC manager voids it',r.ok===true,J(r));
    s.ok('recvVoid.<count id> is a map entry; the receipt document is untouched',!!stn(S).recvVoid&&!!stn(S).recvVoid[c1]&&stn(S).recvVoid[c1].by==='shahmeer'&&S.colKeys('warehouse_receipts').length===1,J(stn(S).recvVoid));
    s.eq('state is void',(await call(m,'qcrwRead',['STN-001'])).state,'void');
    r=await call(m,'qcrwVoid',['STN-001',c1,'counted the wrong carton']);
    s.ok('voiding twice: {already:true}',r.ok===true&&r.already===true,J(r));
    r=await call(m,'qcrwClose',['STN-001',c1,'accepted short, two torn']);
    s.ok('a voided count cannot be closed',r.ok===false&&/voided/.test(r.error),J(r));
    r=await call(u,'qcrwCount',['STN-001',{S:10,M:20},'']);
    s.ok('after the void, Umair counts again: exact, received',r.ok===true&&r.state==='received',J(r));
    const info=await call(m,'qcrwRead',['STN-001']);
    s.ok('the state follows the NEW count (void counts are ignored), two counts on record',info.state==='received'&&info.records.length===2,J([info.state,info.records&&info.records.length]));
  }

  s.section('7. the QC manager cannot read the counts under today\'s rules: plain refusal, nothing written');
  {
    const S=fresh(),u=mk(S,'umair'),m=mk(S,'shahmeer');
    const c=await call(u,'qcrwCount',['STN-001',{S:10,M:18},'two shirts torn in the carton']);
    m.app.ctx.getDocs=async()=>{throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});};
    const before=J(stn(S));
    let r=await call(m,'qcrwClose',['STN-001',c.id,'accepted short, two torn']);
    s.ok('close: code permission, says the counts cannot be read and to ask an owner',r.ok===false&&r.code==='permission'&&/cannot read the receiving counts/.test(r.error)&&/owner/.test(r.error),J(r));
    r=await call(m,'qcrwVoid',['STN-001',c.id,'counted the wrong carton']);
    s.ok('void: the same',r.ok===false&&r.code==='permission',J(r));
    s.eq('(nothing written on the transfer)',J(stn(S)),before);
  }

  s.section('8. the clock: a PC 10 minutes fast still writes server time');
  {
    const S=fresh();CLOCK.t=Date.UTC(2026,11,17,4,0,0)+600000;
    const srv=()=>CLOCK.t-600000;
    const mkc=u=>{const d=makeDevice(S,u,u,{extraFiles:EXTRA.concat(['js/hrm.js']),mut:ON});d.app.run('globalThis.serverTimestamp=function(){return {__ts:true};};');d.app.ctx.fetch=async()=>({ok:true,headers:{get:()=>new Date(srv()).toUTCString()}});return d;};
    const u=mkc('umair'),m=mkc('shahmeer');
    const c=await call(u,'qcrwCount',['STN-001',{S:10,M:18},'two shirts torn in the carton']);
    const r=await call(m,'qcrwClose',['STN-001',c.id,'accepted short, two torn']);
    s.ok('the close time is within a minute of the SERVER clock, not the PC\'s',r.ok===true&&Math.abs(stn(S).recvClose[c.id].at-srv())<=60000,J([r,stn(S).recvClose&&stn(S).recvClose[c.id]&&stn(S).recvClose[c.id].at-srv()]));
  }
  return s;
};

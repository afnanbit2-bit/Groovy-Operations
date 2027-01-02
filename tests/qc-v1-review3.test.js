/* QC flow v1: the THIRD outside review (commit ccc4d53d), findings 6, 7 and 8. Each is PROVEN by a test that failed on the code before its fix.
   6  a wrong PIN passed for ~4.5 minutes after a right one (a cached stamp was reused without asking the server)
   7  three saves needed no PIN (void a lot, void a sort, box B-stock) and the sort void used the PC clock
   8  the PIN lock could be stretched (a right PIN cleared the count of wrong tries) and 0000 / 1234 were allowed as PINs
   Switch OFF is untouched (tests/qc-v1-off-vs-main.test.js). Ammar's rule: the PIN is typed at EVERY save. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const core=require('../netlify/lib/qc-pin-core.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],basit:['23emq8kecqo1G7P7eO68','Basit','packing'],shahmeer:['qtfh2MUMV0n0L8elTr4f','Shahmeer','qc_manager']};
const stampAt=(who,station,now)=>{const r=ROS[who];return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+300000})+'.sig'};};
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);return S;};

module.exports=async function(){
  const s=suite('qc-v1-review3');

  /* ───────── finding 6: the PIN is checked by the server at EVERY save ───────── */
  s.section('finding 6: a typed PIN always goes to the server; nothing is reused');
  {
    const a=harness.loadApp({files:[],session:{u:'qcteam',name:'qcteam',uid:'u9'},globals:{console:{log(){},warn(){},error(){},info(){}},_phQcwEsc:x=>String(x),_phNowOf:o=>(o&&o.now)||Date.now()}});
    for(const f of ['js/ph-core.js','js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js']){let src=read(f);if(f==='js/qc-v1-write.js')src=src.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');vm.runInContext(src,a.ctx,{filename:f});}
    const calls=[],T0=1800000000000,EMP='zCuTdnXxgp0LfQbWZ2d8';
    // a fake server: only 4821 is right
    a.ctx.__f=async(url,init)=>{const b=JSON.parse(init.body);calls.push(b.pin);const good=b.pin==='4821';
      return good?{ok:true,status:200,json:async()=>({ok:true,stamp:'eyJ4IjoxfQ.sig'+calls.length,expiresAt:T0+300000})}:{ok:false,status:401,json:async()=>({ok:false,error:'Wrong PIN.',code:'wrong'})};};
    let typed='4821';
    a.ctx.__ask=async()=>({employeeId:EMP,pin:typed});
    const get=(extra)=>a.run('qcv1GetPin(Object.assign({askPin:__ask,fetch:__f,idToken:"tok",employeeId:"'+EMP+'",now:'+T0+'},'+(extra||'{}')+'))');
    let r=await get();
    s.ok('the right PIN gives a stamp',r.ok===true&&r.pin.employeeId===EMP,J(r));
    typed='000000';
    r=await get('{now:'+(T0+60000)+'}');
    s.ok('Haris entered the right PIN; a minute later someone types 000000 for Haris: REFUSED (wrong)',r.ok===false&&r.code==='wrong',J(r));
    s.eq('the server was asked both times',calls.length,2);
    typed='4821';
    r=await get('{now:'+(T0+120000)+'}');
    s.ok('the right PIN typed again is asked of the server again (no reuse)',r.ok===true&&calls.length===3,J([r,calls.length]));
    r=await get('{now:'+(T0+125000)+'}');
    s.eq('...and again, every time',calls.length,4);
    s.ok('qcv1ForgetPins still exists and can be called',a.run('typeof qcv1ForgetPins')==='function'&&a.run('qcv1ForgetPins()')===undefined);
    s.ok('no stamp cache is left in the source (nothing kept between saves)',!/_qcv1PinCache|QCV1_PIN_MARGIN_MS/.test(read('js/qc-v1-pin.js')));
  }
  /* ───────── finding 7: void a lot, void a sort, box B-stock: each needs the PIN stamp; the sort void is on server time ───────── */
  s.section('finding 7: the three saves that needed no PIN (switch ON, shared QC Team / Packing Team logins)');
  {
    const mk=(S,u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});
    const entryOf=(S,type)=>S.colKeys('po_qc_entries').map(k=>Object.assign({_k:k},S.get(k))).filter(e=>e.type===type&&e.status==='live');
    const at=(who,station)=>stampAt(who,station,CLOCK.t);
    // --- void a lot
    {
      const S=fresh(),q=mk(S,'qcteam');await q.refresh();
      let r=await q.receive('PO-404',{S:20},{pin:at('haris','qcteam'),bundles:[{id:'521',size:'S',qty:20}]});
      s.ok('setup: a lot of 20 S',r.ok,r.msg);
      const lotId=r.detail.lotId;
      await q.refresh();
      r=await q.voidLot(lotId,'counted twice',{});
      s.ok('void a lot with NO PIN: refused, asks for the PIN',!r.ok&&/PIN/.test(r.msg),r.msg);
      s.eq('(the lot is still live)',S.get('po_qc_lots/'+lotId).status,'live');
      r=await q.voidLot(lotId,'counted twice',{pin:at('basit','qcteam')});
      s.ok('a stamp of a PACKER under the QC Team login is refused (not his login / not his work)',!r.ok,r.msg);
      r=await q.voidLot(lotId,'counted twice',{pin:at('haris','qcteam')});
      s.ok('void a lot WITH the PIN of Haris: saved',r.ok,r.msg);
      s.eq('(now void)',S.get('po_qc_lots/'+lotId).status,'void');
      const h=S.colKeys('pos/PO-404/history').map(k=>S.get(k)).filter(x=>x.type==='qc_lot_voided')[0];
      s.ok('the history row names the person (Haris), not only the shared login',!!h&&J(h).indexOf('zCuTdnXxgp0LfQbWZ2d8')>-1&&/Haris/.test(J(h)),J(h));
    }
    // --- void a sort, and the clock
    for(const [label,sk] of [['on time',0],['PC 10 minutes FAST',600000]]){
      const HRM=EXTRA.concat(['js/hrm.js']);
      let skew=sk;const srv=()=>CLOCK.t-skew;
      const S=fresh();CLOCK.t=Date.UTC(2026,11,17,4,0,0)+sk;
      const q=makeDevice(S,'qcteam','pc',{extraFiles:HRM,mut:ON});
      q.app.ctx.fetch=async()=>({ok:true,headers:{get:()=>new Date(srv()).toUTCString()}});
      await q.refresh();
      let r=await q.receive('PO-404',{S:20},{pin:stampAt('haris','qcteam',srv()),bundles:[{id:'521',size:'S',qty:20}]});
      s.ok('('+label+') setup: a lot',r.ok,r.msg);await q.refresh();
      r=await q.dispose('PO-404','S',{passed:10},{pin:stampAt('haris','qcteam',srv())});
      s.ok('('+label+') setup: a sort of 10 passed',r.ok,r.msg);await q.refresh();
      const eid=entryOf(S,'disp')[0]._k.split('/').pop();
      const call=(pin)=>q.app.run('qcwVoidEntry('+J(eid)+',"wrong count"'+(pin?','+J({pin}):'')+')');
      r=await call(null);
      s.ok('('+label+') void a sort with NO PIN: refused, asks for the PIN',r.ok===false&&/PIN/.test(r.error||''),J(r));
      s.eq('('+label+') (the sort is still live)',entryOf(S,'disp').length,1);
      r=await call(stampAt('haris','qcteam',srv()));
      s.ok('('+label+') void a sort WITH the PIN: saved',r.ok===true,J(r));
      const e=S.get('po_qc_entries/'+eid);
      s.ok('('+label+') voidedAt is within a minute of the SERVER clock (the rules allow 5)',e.status==='void'&&Math.abs(e.voidedAt-srv())<=60000,J([e.voidedAt-srv(),e.status]));
      const rows=(S.get('pos/PO-404').qcDispositions||[]).filter(x=>x.voidOf);
      s.ok('('+label+') the compensating rows name the person',rows.length>0&&rows.every(x=>x.emp==='zCuTdnXxgp0LfQbWZ2d8'),J(rows));
    }
    // --- box B-stock
    {
      const S=fresh(),q=mk(S,'qcteam'),p=mk(S,'packing');await q.refresh();
      let r=await q.receive('PO-404',{S:20},{pin:at('haris','qcteam'),bundles:[{id:'521',size:'S',qty:20}]});await q.refresh();
      r=await q.dispose('PO-404','S',{passed:10,bstock:10},{pin:at('haris','qcteam'),fault:'stitching'});
      s.ok('setup: 10 B-stock pieces',r.ok,r.msg);
      await p.refresh();
      r=await p.box('PO-404','S',10,'__new__');
      s.ok('box B-stock with NO PIN: refused, asks for the PIN',!r.ok&&/PIN/.test(r.msg),r.msg);
      s.eq('(nothing was boxed)',S.colKeys('bstock_items').length,0);
      r=await p.box('PO-404','S',10,'__new__',{pin:at('haris','packing')});
      s.ok('a QC checker\'s stamp under the Packing Team login is refused',!r.ok,r.msg);
      r=await p.box('PO-404','S',10,'__new__',{pin:at('basit','packing')});
      s.ok('box B-stock WITH the packer\'s PIN: saved',r.ok,r.msg);
      const it=S.colKeys('bstock_items').map(k=>S.get(k))[0];
      s.ok('the box names the person (Basit), not only "Packing Team"',!!it&&/Basit/.test(it.assignedBy),J(it));
    }
    // --- switch OFF: as before (no PIN asked; the writers are the old ones)
    {
      const S=fresh(),q=makeDevice(S,'faizan','faizan',{extraFiles:EXTRA});await q.refresh();
      let r=await q.receive('PO-300',{S:10});
      s.ok('switch OFF: a lot saves with no PIN, as before',r.ok,r.msg);
    }
  }
  /* ───────── finding 8: the PIN lock cannot be stretched; obvious PINs are refused ───────── */
  s.section('finding 8: a right PIN does not wipe the wrong tries; obvious PINs cannot be set');
  {
    const SALT='0123456789abcdef0123456789abcdef',EMPL='zCuTdnXxgp0LfQbWZ2d8',DAY=24*3600000,T=1800000000000;
    const run=async(pins,at0,step)=>{let rec=await core.newRecord(EMPL,'4821'),res=[];for(let i=0;i<pins.length;i++){const c=await core.checkPin(rec,pins[i],at0+i*(step||1000));res.push(c.result);rec=c.record;}return{res,rec};};
    // the attack: five wrong, the real person signs in, five more wrong, signs in, ... With the first rule (a count cleared by a right PIN) that was unlimited.
    let x=await run(['0001','0002','0003','0004','0005','4821','0006','0007','0008','0009','0010','4821','0011'],T);
    s.ok('the attack (5 wrong, the real person signs in, 5 more wrong, signs in, ...): locked at the 6th wrong try overall, not 15 free guesses',x.res.indexOf('locked')===6&&x.res.slice(0,6).join()==='wrong,wrong,wrong,wrong,wrong,ok',x.res.join());
    x=await run(['0001','0002','0003','0004','0005','4821','0006'],T);
    s.eq('exactly: 5 wrong + right + 1 wrong = locked',x.res.join(),'wrong,wrong,wrong,wrong,wrong,ok,locked');
    s.ok('a locked record refuses even the right PIN',(await core.checkPin(x.rec,'4821',T+99)).result==='locked');
    // a normal day: a typo now and then is forgiven (the full proof, 1000 simulated days, is tests/qc-pin-sim.test.js)
    x=await run(['0001','0002','0003','0004','0005'],T);
    let c=await core.checkPin(x.rec,'0006',T+16*60000);
    s.ok('wrong tries more than 15 minutes apart do not lock (they still count towards the 24-hour limit of 25)',c.result==='wrong'&&c.record.fails===6,J(c.record));
    c=await core.checkPin(x.rec,'0006',T+5000);
    s.eq('...but the 6th inside 15 minutes locks',c.result,'locked');
    c=await core.checkPin(x.rec,'4821',T+99);
    s.ok('a right PIN is still accepted and changes nothing else',c.ok===true&&c.record.fails===5&&c.record.tries.length===5,J(c.record));
    // the browser mirror (js/qc-flow.js qcfPinCheck) gives the same answers
    const a=harness.loadApp({files:[]});
    for(const f of ['js/ph-core.js','js/qc-flow.js'])vm.runInContext(read(f),a.ctx,{filename:f});
    a.ctx.kdf=core.kdf;
    let rb=await core.newRecord(EMPL,'4821'),rs=rb;const seq=['0001','0002','0003','0004','0005','4821','0006','4821'],ob=[],os=[];
    for(let i=0;i<seq.length;i++){a.ctx.__rec=rb;a.ctx.__pin=seq[i];
      const cb=JSON.parse(await a.run('(async()=>JSON.stringify(await qcfPinCheck(__rec,__pin,kdf,'+(T+i)+')))()'));
      const cs=await core.checkPin(rs,seq[i],T+i);ob.push(J([cb.result,cb.record,cb.log]));os.push(J([cs.result,cs.record,cs.log]));rb=cb.record;rs=cs.record;}
    s.ok('the browser code and the server agree on the whole sequence (result, record, log)',J(ob)===J(os)&&/locked/.test(os[6]),os.slice(5,7).join(' | '));
    // obvious PINs
    const bad=['0000','1111','9999','000000','111111','123456','1234','4321','654321','2345','0123','7890','8901','9012','3210','1212','121212','123123','4545','987654','5432'];
    const good=['4821','5599','907314','246801','135792','1357','2580','1379','7391','102938','1235','1243','6677'];
    s.ok('server: every obvious PIN is refused',bad.every(p=>typeof core.obviousPin==='function'&&core.obviousPin(p)===true),bad.filter(p=>typeof core.obviousPin!=='function'||core.obviousPin(p)!==true).join(' '));
    s.ok('server: ordinary PINs are not',good.every(p=>typeof core.obviousPin==='function'&&core.obviousPin(p)===false),good.filter(p=>typeof core.obviousPin!=='function'||core.obviousPin(p)!==false).join(' '));
    s.ok('browser: the same answer for every one of them',bad.concat(good).every(p=>a.run('typeof qcfPinObvious==="function"&&qcfPinObvious('+J(p)+')')===core.obviousPin(p)&&typeof core.obviousPin==='function'));
    // the PINs screen's call refuses it before any request
    const cl=harness.loadApp({files:[],session:{u:'shahmeer',name:'Shahmeer',uid:'u6'},globals:{console:{log(){},warn(){},error(){},info(){}}}});
    for(const f of ['js/ph-core.js','js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js'])vm.runInContext(read(f),cl.ctx,{filename:f});
    let hits=0;cl.ctx.__f=async()=>{hits++;return{ok:true,status:200,json:async()=>({ok:true})};};
    let r=await cl.run('qcv1PinAdmin.set("zCuTdnXxgp0LfQbWZ2d8","1234",{fetch:__f,idToken:"t"})');
    s.ok('PINs screen: set 1234 is refused in plain English, no request sent',r.ok===false&&r.code==='invalid'&&/easy to guess/i.test(r.error)&&hits===0,J(r));
    r=await cl.run('qcv1PinAdmin.set("zCuTdnXxgp0LfQbWZ2d8","4821",{fetch:__f,idToken:"t"})');
    s.ok('...and 4821 goes through',r.ok===true&&hits===1,J(r));
  }
  return s;
};

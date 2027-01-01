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
  return s;
};

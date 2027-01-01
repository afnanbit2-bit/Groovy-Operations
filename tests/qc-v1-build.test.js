/* QC flow v1, the writer/helper layer built on 2 Jan 2027 (no screen): the PIN client (js/qc-v1-pin.js), the missing-bundle decisions found / remake,
   the fault type on a sort (qcv1SortFault), the eight checks + measurement stored inside the bundle item (qcfBundleCheckEncode / Decode, qcv1LotBundles),
   the due date reader (qcv1DueInfo) and the packing-side stamp (qcv1PackWho). Pure or with a fake fetch; the handover run is tests/qc-v1-handover.test.js. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const J=JSON.stringify;
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
module.exports=async function(){
  const s=suite('qc-v1-build');
  const load=(user,on)=>{
    const logs=[];
    const a=harness.loadApp({files:[],session:{u:user,name:user,uid:'u9'},globals:{console:{log:(...x)=>logs.push(x.join(' ')),warn:(...x)=>logs.push(x.join(' ')),error:(...x)=>logs.push(x.join(' ')),info(){}},
      _phQcwEsc:x=>String(x),_phNowOf:o=>(o&&o.now)||Date.now()}});
    a.logs=logs;
    for(const f of ['js/ph-core.js','js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js']){let src=read(f);if(on!==false&&f==='js/qc-v1-write.js')src=src.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');vm.runInContext(src,a.ctx,{filename:f});}
    return a;
  };
  const PO={id:'PO-404',flow:2,cutAt:'2026-12-29T05:00:00.000Z'};

  s.section('1. the PIN client: a stamp, cached 5 minutes, plain errors, the PIN never kept');
  {
    const a=load('qcteam');
    const calls=[],ls=[];
    a.ctx.localStorage={setItem:(k,v)=>ls.push(k+'='+v),getItem:()=>null,removeItem(){}};
    const T0=1800000000000;
    const fake=(status,body)=>async(url,init)=>{calls.push({url,body:JSON.parse(init.body),method:init.method});return{ok:status>=200&&status<300,status,json:async()=>body};};
    a.ctx.__f=fake(200,{ok:true,stamp:'eyJ4IjoxfQ.sig',expiresAt:T0+300000});
    const ans={employeeId:'EMP-PLACEHOLDER-haris',pin:'4821'};let asked=0;
    a.ctx.__ask=async()=>{asked++;return ans;};
    let r=await a.run('qcv1GetPin({askPin:__ask,fetch:__f,idToken:"tok",now:'+T0+'})');
    s.ok('a right PIN gives {employeeId, stamp}',r.ok&&r.pin.employeeId==='EMP-PLACEHOLDER-haris'&&r.pin.stamp==='eyJ4IjoxfQ.sig'&&r.cached===false,J(r));
    s.ok('POSTed to the qc-pin function with action verify and the ID token',calls.length===1&&calls[0].url==='/.netlify/functions/qc-pin'&&calls[0].method==='POST'&&calls[0].body.action==='verify'&&calls[0].body.idToken==='tok'&&calls[0].body.employeeId==='EMP-PLACEHOLDER-haris'&&calls[0].body.pin==='4821');
    s.eq('the askPin answer is blanked after the call',ans.pin,'');
    s.ok('the PIN is nowhere in the cache, the result, localStorage or the console',!/4821/.test(J(r))&&!/4821/.test(a.run('JSON.stringify(_qcv1PinCache)'))&&!ls.length&&!a.logs.some(x=>/4821/.test(x)));
    r=await a.run('qcv1GetPin({askPin:__ask,fetch:__f,idToken:"tok",employeeId:"EMP-PLACEHOLDER-haris",now:'+(T0+60000)+'})');
    s.ok('a second save within 5 minutes reuses the stamp: no new call, the keypad is not asked',r.ok&&r.cached===true&&calls.length===1&&asked===1);
    ans.pin='4821';
    r=await a.run('qcv1GetPin({askPin:__ask,fetch:__f,idToken:"tok",employeeId:"EMP-PLACEHOLDER-haris",now:'+(T0+290000)+'})');
    s.ok('with under 30 seconds left the PIN is asked again',r.ok&&r.cached===false&&calls.length===2&&asked===2);
    const bad=async(status,body,label,re,code)=>{a.ctx.__f=fake(status,body);a.run('qcv1ForgetPins()');ans.pin='4821';const x=await a.run('qcv1GetPin({askPin:__ask,fetch:__f,idToken:"tok",now:'+T0+'})');s.ok(label,!x.ok&&x.code===code&&re.test(x.error)&&!/4821/.test(J(x)),J(x));};
    await bad(401,{ok:false,error:'Wrong PIN.',code:'wrong'},'wrong PIN: a plain sentence',/Wrong PIN/,'wrong');
    await bad(423,{ok:false,error:'locked',code:'locked'},'locked out: says who to ask',/locked.*QC manager/,'locked');
    await bad(409,{ok:false,error:'no pin',code:'no_pin'},'no PIN set yet',/No PIN is set/,'no_pin');
    await bad(429,{ok:false,error:'x'},'too many tries in a minute',/Wait a minute/,'throttled');
    await bad(401,{ok:false,error:'Sign in again and retry.'},'expired sign-in',/Sign in again/,'signin');
    await bad(403,{ok:false,error:'This person does not work under this login.'},'another login: the server\'s sentence',/does not work under this login/,'forbidden');
    a.ctx.__f=async()=>{throw new Error('boom 4821');};a.run('qcv1ForgetPins()');ans.pin='4821';
    r=await a.run('qcv1GetPin({askPin:__ask,fetch:__f,idToken:"tok",now:'+T0+'})');
    s.ok('no network: a plain sentence, the thrown text (which could hold anything) is not passed on',!r.ok&&r.code==='network'&&!/boom|4821/.test(r.error),J(r));
    r=await a.run('qcv1GetPin({askPin:async()=>null,fetch:__f,idToken:"tok",now:'+T0+'})');
    s.ok('the keypad cancelled: nothing is sent',!r.ok&&r.code==='cancelled');
    const n=calls.length;
    r=await a.run('qcv1GetPin({askPin:async()=>({employeeId:"EMP-PLACEHOLDER-haris",pin:"12"}),fetch:__f,idToken:"tok",now:'+T0+'})');
    s.ok('a PIN that is not 4 to 6 digits is refused before any call',!r.ok&&r.code==='invalid'&&calls.length===n);
    r=await a.run('qcv1GetPin({fetch:__f,idToken:"tok"})');
    s.ok('no keypad connected: refused',!r.ok&&r.code==='invalid');
    s.ok('qcv1PinNeeded: true on a station login with the switch on',a.run('qcv1PinNeeded()')===true&&load('qcteam',false).run('qcv1PinNeeded()')===false&&load('shahmeer').run('qcv1PinNeeded("shahmeer")')===false);
  }
  s.section('1b. the PINs screen wrappers');
  {
    const calls=[];
    const fake=(body)=>async(url,init)=>{calls.push(JSON.parse(init.body));return{ok:true,status:200,json:async()=>body};};
    const m=load('shahmeer');m.ctx.__f=fake({ok:true,people:[{employeeId:'EMP-PLACEHOLDER-haris',name:'Haris',role:'qc_checker',hasPin:true,locked:false}]});
    let r=await m.run('qcv1PinAdmin.status({fetch:__f,idToken:"t"})');
    s.ok('status lists the people (no hash, no count)',r.ok&&r.people.length===1&&calls[0].action==='status');
    r=await m.run('qcv1PinAdmin.set("EMP-PLACEHOLDER-haris","5599",{fetch:__f,idToken:"t"})');
    s.ok('the QC manager sets a checker\'s PIN',r.ok&&calls[1].action==='set'&&calls[1].pin==='5599'&&!/5599/.test(J(r)));
    r=await m.run('qcv1PinAdmin.set("EMP-PLACEHOLDER-shahmeer","5599",{fetch:__f,idToken:"t"})');
    s.ok('the QC manager cannot set the QC manager\'s own PIN (not even a call is made)',!r.ok&&r.code==='forbidden'&&calls.length===2);
    r=await m.run('qcv1PinAdmin.set("EMP-PLACEHOLDER-haris","12",{fetch:__f,idToken:"t"})');
    s.ok('a bad PIN format is refused without a call',!r.ok&&r.code==='invalid'&&calls.length===2);
    r=await m.run('qcv1PinAdmin.reset("EMP-PLACEHOLDER-haris",{fetch:__f,idToken:"t"})');
    s.ok('reset calls the server',r.ok&&calls[2].action==='reset'&&calls[2].employeeId==='EMP-PLACEHOLDER-haris');
    const q=load('qcteam');q.ctx.__f=fake({ok:true});
    r=await q.run('qcv1PinAdmin.reset("EMP-PLACEHOLDER-haris",{fetch:__f,idToken:"t"})');
    s.ok('the QC Team login is not a manager: refused, no call',!r.ok&&r.code==='forbidden');
    r=await q.run('qcv1PinAdmin.status({fetch:__f,idToken:"t"})');
    s.ok('status for the QC Team login is refused',!r.ok&&r.code==='forbidden');
  }

  s.section('2. missing-bundle decisions found and remake (pure record + writer)');
  {
    const a=load('shahmeer');
    const x=o=>a.run('JSON.parse(JSON.stringify(qcfMissingBundleDecision('+J(Object.assign({po:'PO-404',bundle:7,reason:'not on the floor',at:1,by:'shahmeer'},o))+')))');
    s.eq('the five decisions',J(a.run('QCF_BUNDLE_DECISIONS')),J(['hold','ask_production','close_short','found','remake']));
    s.ok('found is accepted and kept in the record',x({decision:'found'}).ok&&x({decision:'found'}).record.decision==='found');
    s.ok('remake is accepted',x({decision:'remake'}).record.decision==='remake');
    s.ok('no decision (older callers): the record has no decision key, as before',x({}).ok&&!('decision' in x({}).record));
    s.ok('an unknown decision is refused',!x({decision:'burn'}).ok);
    s.ok('the writer list is the same list',a.run('QCV1_BUNDLE_DECISIONS===QCF_BUNDLE_DECISIONS'));
  }

  s.section('3. a fault type on every bucket that is not plain QC Passed');
  {
    const a=load('qcteam');
    const F=(e,f,po)=>a.run('qcv1SortFault('+J(po||PO)+',"qcteam",'+J(e)+','+J(f)+')');
    s.ok('only passed: no fault needed',J(F([{kind:'passed',qty:5}],undefined))===J({faults:{},summary:'',single:''}));
    s.ok('rafu with no fault: refused with a clear message',/fault type \(rafu\)/.test(F([{kind:'passed',qty:5},{kind:'rafu',qty:2}],undefined).error));
    s.ok('one fault type for every bucket',J(F([{kind:'rafu',qty:2},{kind:'bstock',qty:1}],'fabric'))===J({faults:{rafu:'fabric',bstock:'fabric'},summary:'rafu:fabric bstock:fabric',single:'fabric'}));
    s.ok('a map: one type per bucket -> mixed',F([{kind:'rafu',qty:2},{kind:'washing',qty:1}],{rafu:'stitching',washing:'shade'}).single==='mixed');
    s.ok('a map that misses a bucket is refused',!!F([{kind:'rafu',qty:2},{kind:'washing',qty:1}],{rafu:'stitching'}).error);
    s.ok('an unknown fault type is refused',!!F([{kind:'rafu',qty:2}],'sloppy').error);
    s.ok('an older PO (no flow): null, nothing asked',F([{kind:'rafu',qty:2}],undefined,{id:'PO-300'})===null);
    s.ok('switch off: null',load('qcteam',false).run('qcv1SortFault('+J(PO)+',"qcteam",[{kind:"rafu",qty:1}],undefined)')===null);
  }

  s.section('4. the eight checks + the measurement, stored inside the bundle item');
  {
    const a=load('qcteam');
    const ids=['count','size_article','shade','stitching','fabric','shape','measured_pieces','print'];
    const sheet=(o)=>{const c={};ids.forEach(i=>c[i]={ok:true});c.measured_pieces.measures=(o&&o.measures)||[{spec:30,actual:30.9}];Object.assign(c,(o&&o.patch)||{});return Object.assign({bundle:'B1',checks:c},(o&&o.rest)||{});};
    const E=(x)=>a.run('JSON.parse(JSON.stringify(qcfBundleCheckEncode('+J(x)+')))');
    let e=E(sheet());
    s.ok('a clean bundle: k 11111111, the measurement kept, passed',e.ok&&e.passed&&e.value.k==='11111111'&&J(e.value.m)===J([30,30.9])&&!('f' in e.value));
    s.ok('the stored measurements are a FLAT list (Firestore refuses arrays inside arrays; found by the emulator run) and decode back to the same pairs',e.value.m.every(x=>typeof x==='number')&&J(a.run('JSON.parse(JSON.stringify(qcfBundleCheckDecode('+J(Object.assign({id:'B1',size:'S',qty:20},e.value))+').checks.measured_pieces.measures))'))===J([{spec:30,actual:30.9}]));
    s.ok('the whole value is small (under 60 bytes for a clean bundle)',J(e.value).length<60,String(J(e.value).length));
    s.ok('1 inch over passes, 1.5 over fails the measurement',E(sheet({measures:[{spec:30,actual:31}]})).passed===true&&E(sheet({measures:[{spec:30,actual:31.5}],patch:{}})).ok===false);
    e=E(sheet({measures:[{spec:30,actual:31.5}],patch:{measured_pieces:{ok:false,note:'chest 1.5 in over',measures:[{spec:30,actual:31.5}]}}}));
    s.ok('a failed measurement with no fault type is refused',!e.ok&&/fault type/.test(e.errors[0]),J(e));
    e=E(sheet({measures:[{spec:30,actual:31.5}],patch:{measured_pieces:{ok:false,note:'chest 1.5 in over',measures:[{spec:30,actual:31.5}]}},rest:{fault:'measured_pieces'}}));
    s.ok('with a fault type it is stored as failed: k ...01, f, n, passed false',e.ok&&!e.passed&&e.value.k==='11111101'&&e.value.f==='measured_pieces'&&/chest/.test(e.value.n.measured_pieces));
    e=E(sheet({patch:{fabric:{ok:false}},rest:{fault:'fabric'}}));
    s.ok('a failed check needs its note (5 characters)',!e.ok&&/note/.test(e.errors[0]));
    e=E(sheet({rest:{doubt:true}}));
    s.ok('a doubtful bundle needs a fault type too',!e.ok&&/fault type/.test(e.errors[0]));
    e=E(sheet({rest:{doubt:true,fault:'shade'}}));
    s.ok('doubtful with a fault type: stored with d 1, not passed',e.ok&&!e.passed&&e.value.d===1&&e.value.f==='shade');
    e=E(sheet({rest:{fault:'shade'}}));
    s.ok('a clean bundle must not carry a fault type',!e.ok);
    const bad=sheet();delete bad.checks.print;
    s.ok('a check left unanswered is refused',!E(bad).ok&&/print/.test(E(bad).errors.join(' ')));
    // the round trip
    const f=E(sheet({patch:{fabric:{ok:false,note:'oil mark on the back'}},rest:{fault:'fabric'}}));
    const d=a.run('JSON.parse(JSON.stringify(qcfBundleCheckDecode('+J(Object.assign({id:'B1',size:'S',qty:20},f.value))+')))');
    s.ok('decode gives the answers back and they validate again',d.ok&&d.bundle==='B1'&&d.checks.fabric.ok===false&&d.checks.fabric.note==='oil mark on the back'&&d.checks.measured_pieces.measures[0].actual===30.9&&d.fault==='fabric'&&d.passed===false,J(d));
    s.ok('a bundle item without checks decodes as "no checks"',a.run('qcfBundleCheckDecode({id:"B1",size:"S",qty:20}).ok')===false);
    // qcv1LotBundles
    const L=(checks,bundles)=>a.run('JSON.parse(JSON.stringify(qcv1LotBundles('+J(PO)+',"qcteam",'+J(bundles||[{id:'B1',size:'S',qty:20},{id:'B2',size:'S',qty:10}])+','+J(checks)+')))');
    s.ok('no checks given: null (the lot saves as before)',a.run('qcv1LotBundles('+J(PO)+',"qcteam",[{id:"B1",size:"S",qty:1}],undefined)')===null);
    let l=L([sheet({rest:{bundle:'B1'}}),Object.assign(sheet({patch:{shade:{ok:false,note:'darker collar'}},rest:{fault:'shade'}}),{bundle:'B2'})]);
    s.ok('every bundle of the lot gets its checks; the failed one is named',l.bundles&&l.bundles[0].k==='11111111'&&l.bundles[1].k==='11011111'&&l.bundles[0].id==='B1'&&l.bundles[1].qty===10&&J(l.failed)==='["B2"]',J(l));
    s.ok('a bundle without an answer sheet is refused by number',/Bundle B2 has no checks/.test(L([sheet({rest:{bundle:'B1'}})]).error));
    s.ok('a sheet for a bundle that is not in the lot is refused',/B9/.test(L([sheet({rest:{bundle:'B1'}}),Object.assign(sheet(),{bundle:'B2'}),Object.assign(sheet(),{bundle:'B9'})]).error));
    s.ok('a bad sheet names its bundle',/^Bundle B2:/.test(L([sheet({rest:{bundle:'B1'}}),Object.assign(sheet({patch:{fabric:{ok:false}}}),{bundle:'B2'})]).error));
    s.ok('the value of 60 bundles stays small (under 12 KB)',J(Array.from({length:60},(x,i)=>Object.assign({id:'B'+i,size:'S',qty:20},E(sheet()).value))).length<12000);
  }

  s.section('5. due date reader: first lot + 3 working days; no lot = no due date, nothing late');
  {
    const a=load('qcteam');
    const I=(po,recon,lots,today,policy)=>a.run('JSON.parse(JSON.stringify(qcv1DueInfo('+J(po)+','+J(recon)+','+J(lots)+','+J(policy)+','+J(today)+')))');
    const recon={status:'locked',cutLock:{lockedAt:Date.UTC(2026,11,30,5,0)}};
    let r=I(PO,recon,[{day:'2027-01-04',status:'live'},{day:'2027-01-06',status:'live'}],'2027-01-05');
    s.ok('first lot Mon 4 Jan -> due Thu 7 Jan; ok (1 working day since the first lot); 2 days left',r.due==='2027-01-07'&&r.status==='ok'&&r.daysLeft===2&&r.from==='first_lot',J(r));
    r=I(PO,recon,[{day:'2027-01-04',status:'live'}],'2027-01-07');
    s.ok('amber at 3 working days after the first lot (Thu 7 Jan), 0 days left',r.status==='amber'&&r.daysLeft===0,J(r));
    r=I(PO,recon,[{day:'2027-01-02',status:'void'},{day:'2027-01-05',status:'live'}],'2027-01-05');
    s.eq('a void lot is not the first lot',r.due,'2027-01-08');
    r=I(PO,recon,[{at:Date.UTC(2027,0,4,3,0),status:'live'}],'2027-01-05');
    s.eq('a lot with only `at` (ms) counts from that day',r.due,'2027-01-07');
    r=I(PO,recon,[],'2027-01-06');
    s.ok('no lot yet: NO due date, not late, whatever the cut-lock says',r.due===null&&r.status==='not_started'&&r.daysLeft===null&&r.from===''&&r.label==='Starts when the first lot arrives',J(r));
    r=I(PO,null,[],'2027-03-01');
    s.ok('no lot, no recon, months later: still not started',r.due===null&&r.status==='not_started',J(r));
    r=I(PO,recon,[{day:'2027-01-04',status:'live'}],'2027-01-11');
    s.ok('seven days after the first lot (Mon 11 Jan): red, 4 days late',r.status==='red'&&r.daysLeft===-4,J(r));
    r=I(PO,Object.assign({},recon,{status:'closed'}),[{day:'2027-01-04'}],'2027-01-05');
    s.ok('a closed recon: status closed, no days left',r.status==='closed'&&r.daysLeft===null&&r.due==='2027-01-07');
    r=I(null,null,[],'2027-01-05');
    s.ok('no PO: all null',r.due===null&&r.status===null&&r.daysLeft===null);
    r=I(PO,recon,[{data:{day:'2027-01-04',status:'live'}}],'2027-01-05',{delayTargetDays:1});
    s.eq('lots may come as {data}; the policy delay counts',r.due,'2027-01-05');
  }

  s.section('6. the packing stamp (STN: new-style PO; Older POs: older PO; switch on only)');
  {
    const a=load('packing');const now=Date.UTC(2026,11,17,4,0,0);
    const st=(who,station,exp)=>({employeeId:who,stamp:b64({employeeId:who,name:'Basit',role:'packing',station:station,iat:now,exp:exp||now+3600000})+'.sig'});
    const W=(po,pin,where)=>a.run('qcv1PackWho('+J(po)+',"packing",'+J(pin)+','+now+','+J(where)+')');
    s.ok('STN, new-style PO, no stamp: refused',/PIN/.test(W(PO,undefined,'stn').error));
    s.ok('STN, new-style PO, a packer\'s stamp: the person and the employee id',W(PO,st('EMP-PLACEHOLDER-basit','packing'),'stn').employeeId==='EMP-PLACEHOLDER-basit'&&W(PO,st('EMP-PLACEHOLDER-basit','packing'),'stn').byName==='Basit (Packing Team)');
    s.ok('STN, an older PO: null (nothing asked)',W({id:'PO-300'},undefined,'stn')===null);
    s.ok('Older POs, an older PO, no stamp: refused',/PIN/.test(W({id:'PO-300'},undefined,'older').error));
    s.ok('Older POs receipt for a new-style PO: null (the writer refuses it on its own)',W(PO,undefined,'older')===null);
    s.ok('an expired stamp is refused',!!W(PO,st('EMP-PLACEHOLDER-basit','packing',now-1),'stn').error);
    s.ok('a stamp made on another login is refused',/another login/.test(W(PO,st('EMP-PLACEHOLDER-basit','qcteam'),'stn').error));
    s.ok('switch off: null',load('packing',false).run('qcv1PackWho('+J(PO)+',"packing",undefined,'+now+',"stn")')===null);
  }
  return s;
};

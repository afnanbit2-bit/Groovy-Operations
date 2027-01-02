/* QC flow v1: the outside reviewer's four leads (branch at 4b90256d), each PROVEN by a test that failed on the code before the fix.
   1  the same bundle number in two lots (two devices, also at the same moment)          2  bundle pieces against the lot's sizes and against the tickets
   3  day-one login lockout (personal logins under the real login names)                4  the operation time of a save is taken at the write, not at the first press
   Simulated devices of tests/qc-m0-kit.js over one shared store; the switch is turned on in a test COPY of the sources (QCV1_ALL mutated), as in qc-v1-writers. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],rida:['rYUYvHOW5d99nCQUTFYI','Rida','qc_checker'],faizan:['EgngetnoSn4o5lX0o6sa','Faizan','packing']};
const stampFor=(who,station,o)=>{o=o||{};const r=ROS[who],now=o.iat||CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:o.exp||now+300000})+'.sig'};};
const fresh=keep=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);if(!keep)dropTickets(S);return S;};   // made-up bundle numbers: no tickets (review 2: a PO WITH tickets refuses numbers that are on none); keep = lead 2's ticket tests

module.exports=async function(){
  const s=suite('qc-v1-review-leads');

  /* ───────── lead 1: the same bundle number in two lots ───────── */
  s.section('lead 1: one bundle number counted twice on one PO');
  {
    const S=fresh();
    const q1=makeDevice(S,'qcteam','pc1',{extraFiles:EXTRA,mut:ON}),q2=makeDevice(S,'qcteam','pc2',{extraFiles:EXTRA,mut:ON});
    await q1.refresh();await q2.refresh();
    const HQ=()=>stampFor('haris','qcteam');
    const lot=(dev,po,sz,id,qty,extra)=>dev.receive(po,sz,Object.assign({bundles:[{id:id,size:Object.keys(sz)[0],qty:qty}],pin:HQ()},extra||{}));
    let r=await lot(q1,'PO-404',{S:20},'501',20);
    s.ok('PC 1 counts bundle 501 (20 pcs): saves',r.ok,r.msg);
    await q2.refresh();
    r=await lot(q2,'PO-404',{S:20},'501',20);
    s.ok('PC 2 counts bundle 501 again (after a reload): REFUSED, naming the bundle',!r.ok&&/501/.test(r.msg)&&/already/i.test(r.msg),r.msg);
    s.eq('only ONE live lot holds bundle 501',S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k)&&S.get(k).status==='live'&&(S.get(k).bundles||[]).some(b=>b.id==='501')).length,1);
    // a stale PC (no reload, old revision): the writer merges with the live revision and STILL refuses
    const q3=makeDevice(S,'qcteam','pc3',{extraFiles:EXTRA,mut:ON});
    r=await lot(q3,'PO-404',{S:20},'501',20,{rev:0});
    s.ok('a PC that never reloaded (revision 0) is refused too (merge, then the bundle check)',!r.ok,r.msg);
    s.ok('the same bundle with a typed number 501 vs " 501 " vs 0501-style spacing is the same bundle',!(await lot(q2,'PO-404',{S:20},' 501 ',20)).ok);
    r=await lot(q2,'PO-404',{S:20},'502',20);
    s.ok('a different bundle on the same PO saves',r.ok,r.msg);
    // correction: void the lot, the number is free again
    const lk=S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k)&&(S.get(k).bundles||[]).some(b=>b.id==='501'))[0].split('/')[1];
    await q1.refresh();
    r=await q1.voidLot(lk,'counted on the wrong PC',{pin:HQ()});
    s.ok('correction path: the lot is voided (phQcVoidLot)',r.ok,r.msg);
    await q1.refresh();await q2.refresh();
    r=await lot(q2,'PO-404',{S:20},'501',20);
    s.ok('after the void, bundle 501 can be recounted (void + recount = the explicit correction)',r.ok,r.msg);
    // over the cut stays reachable (design): a total-basis lot is never refused for going over
    const cut=S.get('pos/PO-404').cutQty;
    await q2.refresh();
    r=await q2.receive('PO-404',{S:60,M:60,L:60},{bundles:[{id:'601',size:'S',qty:60},{id:'602',size:'M',qty:60},{id:'603',size:'L',qty:60}],pin:HQ()});
    s.ok('over-count stays reachable: a lot that takes the PO over the cut saves (QC manager decides at close)',r.ok,r.msg);
  }
  s.section('lead 1: two PCs at the same moment');
  {
    const S=fresh();
    const a=makeDevice(S,'qcteam','pcA',{extraFiles:EXTRA,mut:ON}),b=makeDevice(S,'qcteam','pcB',{extraFiles:EXTRA,mut:ON});
    await a.refresh();await b.refresh();
    const HQ=()=>stampFor('haris','qcteam');
    const [r1,r2]=await Promise.all([
      a.receive('PO-404',{S:20},{bundles:[{id:'701',size:'S',qty:20}],pin:HQ()}),
      b.receive('PO-404',{S:20},{bundles:[{id:'701',size:'S',qty:20}],pin:HQ()})]);
    s.ok('exactly one of two simultaneous counts of bundle 701 is saved',(r1.ok?1:0)+(r2.ok?1:0)===1,r1.msg+' | '+r2.msg);
    const live=S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k)&&S.get(k).status==='live');
    s.eq('one live lot, one entry document for the bundle',live.length,1);
    const [r3,r4]=await Promise.all([
      a.receive('PO-404',{M:20},{bundles:[{id:'702',size:'M',qty:20}],pin:HQ()}),
      b.receive('PO-404',{M:20},{bundles:[{id:'703',size:'M',qty:20}],pin:HQ()})]);
    s.ok('two different bundles at the same moment both save (the second merges with the live revision)',r3.ok&&r4.ok,r3.msg+' | '+r4.msg);
  }

  /* ───────── lead 2: bundle pieces against the lot's sizes and the tickets ───────── */
  s.section('lead 2: bundle quantities');
  {
    const S=fresh(true);
    const q=makeDevice(S,'qcteam','pc',{extraFiles:EXTRA,mut:ON});await q.refresh();
    const HQ=()=>stampFor('haris','qcteam');
    // the seed tickets of PO-404: numbers from the seed (bundles/B...), units 20 each, sizes S/M/L x 2
    const tk=S.colKeys('bundles').map(k=>S.get(k)).filter(b=>b.poId==='PO-404').sort((x,y)=>x.bundleNumber-y.bundleNumber);
    const t0=tk[0],t1=tk[1];
    let r=await q.receive('PO-404',{S:30},{bundles:[{id:String(t0.bundleNumber),size:'S',qty:20}],pin:HQ()});
    s.ok('bundle pieces (20) that do not add up to the lot size total (S 30): REFUSED',!r.ok&&/30/.test(r.msg)&&/20/.test(r.msg),r.msg);
    r=await q.receive('PO-404',{S:20},{bundles:[{id:String(t0.bundleNumber),size:'S',qty:20},{id:String(t1.bundleNumber),size:'S',qty:5}],pin:HQ()});
    s.ok('bundle pieces (25) above the lot size total (S 20): REFUSED',!r.ok,r.msg);
    r=await q.receive('PO-404',{S:20,M:10},{bundles:[{id:String(t0.bundleNumber),size:'S',qty:20}],pin:HQ()});
    s.ok('a lot size (M 10) that no bundle covers: REFUSED',!r.ok&&/M/.test(r.msg),r.msg);
    r=await q.receive('PO-404',{S:25},{bundles:[{id:String(t0.bundleNumber),size:'S',qty:25}],pin:HQ()});
    s.ok('typed 25 pcs for a ticket of '+t0.units+': REFUSED (more than the ticket)',!r.ok&&/ticket/i.test(r.msg),r.msg);
    r=await q.receive('PO-404',{M:20},{bundles:[{id:String(t0.bundleNumber),size:'M',qty:20}],pin:HQ()});
    s.ok('the ticket is size '+t0.size+': counting it as M is REFUSED',!r.ok&&/ticket/i.test(r.msg),r.msg);
    r=await q.receive('PO-404',{S:18},{bundles:[{id:String(t0.bundleNumber),size:'S',qty:18}],pin:HQ()});
    s.ok('typed 18 of a ticket of '+t0.units+' (a short bundle) saves',r.ok,r.msg);
    await q.refresh();
    r=await q.receive('PO-404',{S:20},{bundles:[{id:String(t1.bundleNumber),size:'S',qty:20}],pin:HQ()});
    s.ok('an exact bundle saves',r.ok,r.msg);
    r=await q.receive('PO-404',{M:20},{bundles:[{id:'B-free-text',size:'M',qty:20}],pin:HQ()});
    s.ok('a number that is not a ticket of the PO is REFUSED (review 2, finding 2; it was left lenient before)',!r.ok&&/ticket/i.test(r.msg),r.msg);
  }

  /* ───────── lead 3: day-one login lockout ───────── */
  s.section('lead 3: the real login names through the real gates (lists as they are on day one: no station logins in them)');
  {
    const ON0={'js/qc-v1-write.js':ON['js/qc-v1-write.js']};   // the switch only: _PH_QC_USERS / QCD_USERS / USER_DEFS exactly as committed
    const fs=require('fs'),path=require('path'),vm=require('vm'),harness=require('./harness');
    const ROOT=path.join(__dirname,'..');
    const gatesOf=(mutation)=>{
      const g={};
      for(const u of ['haris','faizan','shahmeer','qcteam','packing']){
        const a=harness.loadApp({files:[],session:{u:u,name:u,role:'worker'},globals:{currentPage:'qc-dept',allPOs:[],localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
        ['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-flow.js','js/qc-v1-write.js','js/qc-dept.js','js/production.js'].forEach(f=>{
          let src=fs.readFileSync(path.join(ROOT,f),'utf8');((mutation[f])||[]).forEach(([x,y])=>{src=src.split(x).join(y);});vm.runInContext(src,a.ctx,{filename:f});});
        a.run('session='+J({u:u,name:u,role:'worker'}));
        g[u]=JSON.parse(a.run('JSON.stringify({qc:phCanQc('+J(u)+'),ops:phCanQcOps('+J(u)+'),recv:qcdCan("receive"),disp:qcdCan("disposition-record"),rec:_qcCanRecord(),on:qcv1On('+J(u)+'),off:authStationOff('+J(u)+'),def:USER_DEFS.some(function(d){return d.u==='+J(u)+';})})'));
      }
      return g;
    };
    const gates=gatesOf(ON0),gatesOff=gatesOf({});
    s.ok('haris, faizan, shahmeer pass every old gate and the switch is on for them',['haris','faizan','shahmeer'].every(u=>gates[u].qc&&gates[u].ops&&gates[u].recv&&gates[u].disp&&gates[u].rec&&gates[u].on),J(gates));
    s.ok('the two station logins have a USER_DEFS row, and with the switch ON pass every old gate (phCanQc, qcdCan, _qcCanRecord) and are not off',['qcteam','packing'].every(u=>gates[u].def&&gates[u].qc&&gates[u].ops&&gates[u].recv&&gates[u].disp&&gates[u].rec&&gates[u].on&&!gates[u].off),J(gates));
    s.ok('with the switch OFF the two station logins pass NO old gate (phCanQc, qcdCan, _qcCanRecord) and are off (refused sign-in): today\'s app gives them nothing',['qcteam','packing'].every(u=>gatesOff[u].def&&!gatesOff[u].qc&&!gatesOff[u].ops&&!gatesOff[u].recv&&!gatesOff[u].disp&&!gatesOff[u].on&&gatesOff[u].off),J(gatesOff));
    s.ok('with the switch OFF haris, faizan and shahmeer keep exactly their old rights and are never off',['haris','faizan','shahmeer'].every(u=>gatesOff[u].qc&&gatesOff[u].recv&&!gatesOff[u].on&&!gatesOff[u].off),J(gatesOff));
    const S=fresh();
    const mk=u=>makeDevice(S,u,u,{extraFiles:EXTRA,mut:ON0});
    const devs={haris:mk('haris'),faizan:mk('faizan'),shahmeer:mk('shahmeer'),qcteam:mk('qcteam')};
    for(const k of Object.keys(devs))await devs[k].refresh();
    const own=(who,station)=>stampFor(who,station);
    // real names, the stamp of the person at the keypad of their OWN login
    let r=await devs.haris.receive('PO-404',{S:20},{bundles:[{id:'501',size:'S',qty:20}],pin:own('haris','haris')});
    s.ok('haris, own login, Haris\'s own stamp: the lot SAVES',r.ok,r.msg);
    r=await devs.faizan.receive('PO-404',{M:20},{bundles:[{id:'503',size:'M',qty:20}],pin:own('faizan','faizan')});
    s.ok('faizan, own login, Faizan\'s own stamp: the lot SAVES',r.ok,r.msg);
    r=await devs.shahmeer.receive('PO-404',{L:20},{bundles:[{id:'505',size:'L',qty:20}]});
    s.ok('shahmeer (QC manager) needs no stamp: saves',r.ok,r.msg);
    // no new rights
    await devs.haris.refresh();
    r=await devs.haris.receive('PO-404',{S:20},{bundles:[{id:'502',size:'S',qty:20}],pin:own('haris','qcteam')});
    s.ok('a stamp made on the QC Team login is still refused on login haris (another login)',!r.ok&&/another login/.test(r.msg),r.msg);
    r=await devs.haris.receive('PO-404',{S:20},{bundles:[{id:'502',size:'S',qty:20}],pin:own('rida','haris')});
    s.ok('Rida\'s stamp on login haris is refused (Rida does not work under it): no new rights',!r.ok&&/does not work under|another login/.test(r.msg),r.msg);
    r=await devs.haris.receive('PO-404',{S:20},{bundles:[{id:'502',size:'S',qty:20}],pin:own('faizan','haris')});
    s.ok('Faizan\'s stamp on login haris is refused',!r.ok,r.msg);
    r=await devs.faizan.receive('PO-404',{S:20},{bundles:[{id:'502',size:'S',qty:20}],pin:own('haris','faizan')});
    s.ok('Haris\'s stamp on login faizan is refused',!r.ok,r.msg);
    r=await devs.qcteam.receive('PO-404',{S:20},{bundles:[{id:'502',size:'S',qty:20}],pin:own('faizan','qcteam')});
    s.ok('switch ON: the QC Team login refuses a packer\'s stamp (Faizan is on the packing roster, not the QC Team one)',!r.ok,r.msg);
    r=await devs.qcteam.receive('PO-404',{S:20},{bundles:[{id:'507',size:'S',qty:20}],pin:own('rida','qcteam')});
    s.ok('switch ON: the QC Team login saves a lot with the stamp of Rida (QC checker on its roster)',r.ok,r.msg);
    const Soff=fresh(),dOff=makeDevice(Soff,'qcteam','qcteam',{extraFiles:EXTRA,mut:{}});await dOff.refresh();
    r=await dOff.receive('PO-404',{S:20},{bundles:[{id:'508',size:'S',qty:20}],pin:own('rida','qcteam')});
    s.ok('switch OFF: the QC Team login is refused by the old lists (not the QC floor) even with Rida\'s stamp: nothing is written',!r.ok&&Object.keys(Soff.colKeys?Soff.colKeys('po_qc_lots'):[]).length===0,r.msg);
    // the roster mirror: browser and server say the same about the transition rows
    const core=require('../netlify/lib/qc-pin-core');
    const a=devs.haris.app;
    s.ok('server and browser roster agree (stations incl. the transition rows)',J(a.run('QCF_ROSTER'))===J(core.ROSTER));
    s.ok('the server lets Haris verify under login haris and Faizan under faizan, nobody else',core.mayActUnder('zCuTdnXxgp0LfQbWZ2d8','haris')&&core.mayActUnder('EgngetnoSn4o5lX0o6sa','faizan')&&!core.mayActUnder('rYUYvHOW5d99nCQUTFYI','haris')&&!core.mayActUnder('23emq8kecqo1G7P7eO68','faizan')&&!core.mayActUnder('zCuTdnXxgp0LfQbWZ2d8','faizan'));
    s.ok('one constant marks the transition (QCF_TRANSITION_PERSONAL), set to {} it removes the rows',a.run('Object.keys(QCF_TRANSITION_PERSONAL).length')===2);
  }

  /* ───────── lead 4: the time of a save is taken at the write, on the server-synced clock ───────── */
  s.section('lead 4: a slow typist (PIN typed 2 and 5 minutes after the first Save press) and PC clocks 10 minutes fast / slow');
  {
    // the real js/hrm.js clock (hrmServerNow / hrmEnsureServerClock) over a fake same-origin HEAD whose Date header is the SERVER time; the PC clock is SimDate (CLOCK.t)
    let skew=0;const srv=()=>CLOCK.t-skew,HRM=EXTRA.concat(['js/hrm.js']);
    const mk=(S,u,l,syncOk)=>{const d=makeDevice(S,u,l,{extraFiles:HRM,mut:ON});
      d.app.ctx.fetch=async()=>{if(syncOk===false)throw new Error('offline');return{ok:true,headers:{get:()=>new Date(srv()).toUTCString()}};};return d;};
    const stampSrv=(who,station)=>{const r=ROS[who],now=srv();return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+300000})+'.sig'};};
    const entryAts=S=>S.colKeys('po_qc_entries').map(k=>S.get(k).at);
    for(const [label,mins] of [['2 minutes',2],['5 minutes',5]]){
      skew=0;const S=fresh();const q=mk(S,'qcteam','pc');await q.refresh();
      const T0=CLOCK.t;   // the first Save press: the screen fixes opNow and opRand here
      const fix={now:T0,rand:'ab12'};
      let r=await q.receive('PO-404',{S:20},Object.assign({bundles:[{id:'501',size:'S',qty:20}]},fix));
      s.ok('('+label+') first press with no PIN yet: refused, the keypad is shown',!r.ok&&/PIN/.test(r.msg),r.msg);
      CLOCK.t+=mins*60000;   // the person types the PIN
      r=await q.receive('PO-404',{S:20},Object.assign({bundles:[{id:'501',size:'S',qty:20}],pin:stampSrv('haris','qcteam')},fix));
      s.ok('('+label+') the retry with the SAME opNow and a PIN typed later SAVES',r.ok,r.msg);
      const ats=entryAts(S);
      s.ok('('+label+') the entry\'s `at` is the time of the write (within the rules\' 5 minutes of the server clock), not the first press',ats.length===1&&Math.abs(ats[0]-srv())<=60000&&ats[0]>T0+(mins-1)*60000,J([ats,srv(),T0]));
      s.ok('('+label+') the lot id keeps the first press (a double press still finds the same lot)',S.colKeys('po_qc_lots').length===1&&S.colKeys('po_qc_lots')[0].indexOf('-'+T0+'-ab12')>-1,J(S.colKeys('po_qc_lots')));
    }
    for(const [label,sk] of [['10 minutes FAST',600000],['10 minutes SLOW',-600000]]){
      skew=sk;const S=fresh();CLOCK.t=Date.UTC(2026,11,17,4,0,0)+sk;
      const q=mk(S,'qcteam','pc'),q2=mk(S,'qcteam','pc2');await q.refresh();await q2.refresh();
      let r=await q.receive('PO-404',{S:20,M:20},{bundles:[{id:'501',size:'S',qty:20},{id:'502',size:'M',qty:20}],pin:stampSrv('haris','qcteam')});
      s.ok('(PC '+label+') a lot with a fresh stamp (server iat / exp) SAVES',r.ok,r.msg);
      let ats=entryAts(S);
      s.ok('(PC '+label+') the entry\'s `at` is within a minute of the SERVER clock (the rules allow 5)',ats.length===1&&Math.abs(ats[0]-srv())<=60000,J([ats,srv(),CLOCK.t]));
      await q.refresh();
      r=await q.dispose('PO-404','S',{passed:10,rafu:10},{pin:stampSrv('haris','qcteam'),fault:'stitching'});
      s.ok('(PC '+label+') a sort SAVES',r.ok,r.msg);
      await q.refresh();
      r=await q.reworkFrom('PO-404','S','rafu',{fixed:4},{opId:'RWR-'+srv()+'-ab12'});
      // the rework needs a stamp too: pass it through the opts of qcResolveRework
      const rw=await q._classic('rework','window.qcResolveRework("PO-404",null,'+J({size:'S',from:'rafu',fixed:3,pin:stampSrv('haris','qcteam')})+')',{});
      s.ok('(PC '+label+') a rework outcome SAVES',rw.ok,rw.msg);
      ats=entryAts(S);
      s.ok('(PC '+label+') every entry of the three saves is stamped within a minute of the SERVER clock',ats.length===3&&ats.every(t=>Math.abs(t-srv())<=60000),J([ats.map(t=>t-srv())]));
      const hist=S.colKeys('pos/PO-404/history').map(k=>S.get(k));
      s.ok('(PC '+label+') the history rows too',hist.length>0&&hist.every(h=>Math.abs(h.at-srv())<=120000),J(hist.map(h=>h.at-srv())));
    }
    {
      skew=0;const S=fresh();const q=mk(S,'qcteam','pc');await q.refresh();
      q.app.run('_hrmClockOffset=-693.5;_hrmClockAt=Date.now();_hrmClockRtt=1;');   // the offset of a real sync has half-milliseconds
      const r=await q.receive('PO-404',{S:20},{bundles:[{id:'501',size:'S',qty:20}],pin:stampSrv('haris','qcteam')});
      const at=S.get(S.colKeys('po_qc_entries')[0]||'x');
      s.ok('a synced clock with a half-millisecond offset still gives whole-number times (the lot saves, at is an integer)',r.ok&&at&&Number.isInteger(at.at),r.msg+' '+J(at&&at.at));
    }
    skew=600000;{
      const S=fresh();CLOCK.t=Date.UTC(2026,11,17,4,0,0)+skew;
      const q=mk(S,'qcteam','pc',false);await q.refresh();
      const r=await q.receive('PO-404',{S:20},{bundles:[{id:'501',size:'S',qty:20}],pin:stampSrv('haris','qcteam')});
      s.ok('REPORT: when the clock sync itself fails (offline HEAD) and the PC is 10 minutes fast, the stamp is judged on the PC clock and refused (the rules would refuse the entry `at` too)',!r.ok,r.msg);
    }
    skew=0;
    // the stamp window is judged on the server-synced time: a stamp older than 5 minutes on the SERVER clock is refused even when the PC clock says otherwise
    {
      skew=-600000;const S=fresh();CLOCK.t=Date.UTC(2026,11,17,4,0,0)+skew;   // PC 10 minutes slow: the PC clock alone would accept a 14-minute-old stamp
      const q=mk(S,'qcteam','pc');await q.refresh();
      const old=(()=>{const r=ROS.haris,iat=srv()-14*60000;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:'qcteam',iat:iat,exp:iat+300000})+'.sig'};})();
      const r=await q.receive('PO-404',{S:20},{bundles:[{id:'501',size:'S',qty:20}],pin:old});
      s.ok('a stamp that ran out 9 minutes ago on the SERVER clock is refused even on a PC that is 10 minutes slow (judged on the server-synced clock)',!r.ok&&/PIN/.test(r.msg),r.msg);
      skew=0;
    }
  }
  return s;
};

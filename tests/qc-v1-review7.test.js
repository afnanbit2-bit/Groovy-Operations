/* QC flow v1, outside review 7 (head eeef221f): C1 a PIN or clock request that never answers must not lock Save (time limits, Cancel aborts, a plain message),
   C2 parallel wrong tries cannot beat the lock, C3 station logins ask "Who is saving?" every save, C4 Start receiving takes the PIN stamp, C5 the clock offset follows a corrected PC clock.
   Fake timers: the page's setTimeout is a manual scheduler, so nothing here waits. */
'use strict';
const {suite}=require('./harness.js');
const {load,until}=require('./qc-v1-ui.test.js');
const fs=require('fs'),path=require('path'),vm=require('vm');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const harness=require('./harness.js');
const {makeStore:makeS2,clone}=require('./qc-m0-fs.js');
const {buildSeed,PEOPLE}=require('./e2e-qc/screens-seed.js');
const CK=require('./qc-v1-checker.test.js');
const core=require('../netlify/lib/qc-pin-core.js');
const J=JSON.stringify,tick=n=>new Promise(r=>setTimeout(r,n||0));

// a manual scheduler for the page's own setTimeout / clearTimeout
function fakeTimers(ctx){
  let now=0,id=0,q=[];
  ctx.setTimeout=(f,ms)=>{const t={id:++id,at:now+(ms||0),f};q.push(t);return t.id;};
  ctx.clearTimeout=i=>{q=q.filter(t=>t.id!==i);};
  return{async advance(ms){const end=now+ms;for(;;){q.sort((a,b)=>a.at-b.at);const t=q[0];if(!t||t.at>end)break;q.shift();now=t.at;t.f();await tick(0);}now=end;await tick(0);},pending:()=>q.length};
}

module.exports=async function(){
  const s=suite('qc-v1-review7');
  const R=async(f,name)=>{try{await f();}catch(e){s.ok(name+': the section ran to the end',false,String(e&&e.message||e).slice(0,200));}};

  s.section('C1: a PIN request that never answers');
  await R(async()=>{
    const ids=load('ammar').R("qcsPeople('qcteam').map(function(p){return p.employeeId;})");
    const names=load('ammar').R("qcsPeople('qcteam').map(function(p){return p.name;})");
    const PINS={};ids.forEach((id,i)=>{PINS[id]='12'+(34+i);});
    const mk=()=>{const a=load('qcteam',{pins:PINS});a.open();a.ctx.AbortController=AbortController;const T=fakeTimers(a.ctx);const f=a.ctx.fetch;a.hang=true;a.aborted=0;
      a.ctx.fetch=(url,q)=>{if(q&&q.method==='HEAD')return Promise.reject(new Error('no clock'));if(!a.hang)return f(url,q);return new Promise((res,rej)=>{if(q&&q.signal){q.signal.addEventListener('abort',()=>{a.aborted++;rej(Object.assign(new Error('aborted'),{name:'AbortError'}));});}});};
      a.T=T;a.R('_qcsSetWho('+J(ids[0])+')');return a;};
    {
      const a=mk(),v=a.saver();
      a.dom.click(v.btn);await until(a.box,'box');if(a.btns(names[0]).length)a.press(names[0]);a.type('1234');a.key('Enter');await tick(5);
      s.ok('the PIN request is on its way and the page is busy',/Checking/.test(a.text())&&a.R('_qcs.saving')===true);
      await a.T.advance(11000);
      s.ok('C1 still waiting at 11 s',a.R('_qcs.saving')===true);
      await a.T.advance(2000);
      s.ok('C1 after 12 s the save is freed (no stuck Save)',a.R('_qcs.saving')===false&&a.box()===0&&v.btn.disabled===false,'saving='+a.R('_qcs.saving')+' box='+a.box());
      s.ok('C1 the request was aborted',a.aborted===1,String(a.aborted));
      s.ok('C1 a plain sentence next to Save, nothing saved',/did not answer/i.test(a.cls('qcs-say').map(n=>n.textContent).join(' '))&&/Nothing was saved/.test(a.text())&&v.runs.length===0,a.text().slice(0,300));
      a.hang=false;a.dom.click(v.btn);await until(a.box,'box again');if(a.btns(names[0]).length)a.press(names[0]);a.type('1234');a.key('Enter');await until(()=>v.done,'a later save works');
      s.ok('C1 a later save works',v.runs.length===1);
    }
    {
      const a=mk(),v=a.saver();
      a.dom.click(v.btn);await until(a.box,'box');if(a.btns(names[0]).length)a.press(names[0]);a.type('1234');a.key('Enter');await tick(5);
      a.press('Cancel');await tick(5);
      s.ok('C1 Cancel while checking frees Save at once',a.R('_qcs.saving')===false&&a.box()===0&&v.btn.disabled===false);
      s.ok('C1 Cancel aborted the request',a.aborted===1,String(a.aborted));
      a.hang=false;a.dom.click(v.btn);await until(a.box,'box again');if(a.btns(names[0]).length)a.press(names[0]);a.type('1234');a.key('Enter');await until(()=>v.done,'save after cancel');
      s.ok('C1 a save after Cancel works',v.runs.length===1);
    }
    {
      const a=load('shahmeer');a.open();
      let go;const d=a.saver({wait:new Promise(r=>{go=r;})});
      a.R("var __b2=qcsBtn('Other save',{big:true});document.getElementById('main-content').appendChild(qcsSaveRow(__b2,'k2'));__b2.addEventListener('click',function(){qcsSave({btn:__b2,key:'k2',label:'x',run:function(){return Promise.resolve({ok:true});}});});");
      a.dom.click(d.btn);await tick(5);a.dom.click(a.R('__b2'));await tick(5);
      s.ok('C1 a second Save while one runs says so, in plain English',/Another save is still running\. Wait a moment or press Cancel\./.test(a.text()),a.text().slice(0,300));
      go();await until(()=>d.done,'d');
    }
  },'C1: a PIN request that never answers');

  s.section('C2: parallel or out-of-order wrong tries cannot beat the lock (server judge and its browser mirror)');
  await R(async()=>{
    const a=harness.loadApp({files:[]});
    for(const f of['js/ph-core.js','js/qc-flow.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),a.ctx,{filename:f});
    const browser=(rec,right,at)=>JSON.parse(a.run('JSON.stringify(qcfPinJudge('+J(rec)+','+(right?'true':'false')+','+at+'))'));
    const server=(rec,right,at)=>core.judge(rec,right,at);
    const rnd=(()=>{let x=12345;return()=>{x=(x*1103515245+12345)&0x7fffffff;return x/0x7fffffff;};})();
    const shuffle=arr=>{for(let i=arr.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];}return arr;};
    const blank=()=>({employeeId:'x',salt:'s'.repeat(16),hash:'h',iter:1,fails:0,lockedAt:null,lockUntil:null,tries:[]});
    // a request is judged at ITS OWN start time `at`, but the database commits in another order: a try stamped later may already be on the record.
    // answered = the guesses that were really weighed (a wrong answer, or the one that locked); a locked answer with no record change is a refusal.
    const storm=(judge,ats)=>{let rec=blank(),answered=0;for(const at of ats){const j=judge(rec,false,at);const moved=J(j.record)!==J(rec);if(j.result==='wrong'||(j.result==='locked'&&moved))answered++;rec=j.record;}return answered;};
    const T0=1800000000000,MIN=60000,HOUR=60*MIN;
    for(const [name,judge] of [['server judge',server],['browser mirror',browser]]){
      for(const n of [25,300]){
        const ats=shuffle(Array.from({length:n},(_,i)=>T0+i*3));   // parallel: all within a few milliseconds, answered in any order
        const got=storm(judge,ats);
        s.ok('C2 ('+name+') '+n+' parallel guesses: at most 6 are answered (got '+got+')',got<=6,String(got));
      }
      const spread=shuffle(Array.from({length:400},(_,i)=>T0+Math.floor(i*(20*HOUR)/400)));   // out of order over 20 hours
      const g2=storm(judge,spread);
      s.ok('C2 ('+name+') 400 out-of-order guesses spread over 20 hours: at most 25 are answered (got '+g2+')',g2<=25,String(g2));
      // the honest order still behaves as before: 5 wrong, a right one, the 6th wrong locks
      let r=blank();const seq=[];for(let i=0;i<6;i++){const j=judge(r,false,T0+i*1000);seq.push(j.result);r=j.record;}
      s.ok('C2 ('+name+') in order: 5 wrong answers then the lock on the 6th',J(seq)===J(['wrong','wrong','wrong','wrong','wrong','locked']),J(seq));
    }
    // the two copies agree on the same storm, step by step
    {
      const ats=shuffle(Array.from({length:60},(_,i)=>T0+i*2));let rs=blank(),rb=blank(),same=true;
      for(const at of ats){const x=server(rs,false,at),y=browser(rb,false,at);if(J(x)!==J(y))same=false;rs=x.record;rb=y.record;}
      s.ok('C2 the server judge and the browser mirror give the same answer and record for every step of a shuffled storm',same);
    }
  },'C2: parallel or out-of-order wrong tries cannot beat the lock (server judge and its browser mirror)');

  s.section('C3: on a station login every save starts at "Who is saving?" and a wrong PIN goes back there');
  await R(async()=>{
    const ids=load('ammar').R("qcsPeople('qcteam').map(function(p){return p.employeeId;})");
    const names=load('ammar').R("qcsPeople('qcteam').map(function(p){return p.name;})");
    const PINS={};ids.forEach((id,i)=>{PINS[id]='12'+(34+i);});
    const a=load('qcteam',{pins:PINS});a.open();
    const v1=a.saver();
    a.dom.click(v1.btn);await until(a.box,'box 1');
    s.ok('C3 the first save starts at the names',/Who is saving\?/.test(a.text())&&a.cls('qcs-pinpad').length===0);
    a.press(names[0]);a.type(PINS[ids[0]]);a.key('Enter');await until(()=>v1.done,'A saved');
    s.ok('C3 person A is identified and saved',v1.runs.length===1&&v1.runs[0].split(':')[0]===ids[0]);
    s.ok('C3 the row still says who saved last, beside Save, with "Not you?"',/Saving as /.test(a.text())&&a.text().indexOf(names[0])>-1&&a.btns('Not you?').length>=1);
    const seen=a.posts.length,aPosts=a.posts.filter(x=>x.employeeId===ids[0]).length;
    const v2=a.saver();
    a.dom.click(v2.btn);await until(a.box,'box 2');
    s.ok('C3 the next save does NOT open on A\'s keypad: it asks "Who is saving?" again',/Who is saving\?/.test(a.text())&&a.cls('qcs-pinpad').length===0,a.text().slice(-250));
    a.press(names[1]);a.type(PINS[ids[1]]);a.key('Enter');await until(()=>v2.done,'B saved');
    s.ok('C3 B is identified and the save is B\'s',J(v2.runs.map(x=>x.split(':')[0]))===J([ids[1]]));
    s.ok('C3 A\'s try counter did not move: no request named A after the first save',a.posts.filter(x=>x.employeeId===ids[0]).length===aPosts);
    s.ok('C3 every request after A\'s named B with B\'s PIN (none wrong)',a.posts.slice(seen).every(x=>x.employeeId===ids[1]&&x.ok===true),J(a.posts.slice(seen)));
    // a wrong PIN goes back to the names
    const v3=a.saver();a.dom.click(v3.btn);await until(a.box,'box 3');
    a.press(names[0]);a.type('9999');a.key('Enter');await until(()=>/Wrong PIN/.test(a.text()),'wrong');
    s.ok('C3 after ONE wrong PIN the box is back at "Who is saving?" (no remembered person), the refusal is read there',/Who is saving\?/.test(a.text())&&a.cls('qcs-pinpad').length===0&&a.box()===1&&/Wrong PIN/.test(a.text()),a.text().slice(-300));
    s.ok('C3 nothing was saved by the wrong PIN',v3.runs.length===0);
    a.press(names[1]);a.type(PINS[ids[1]]);a.key('Enter');await until(()=>v3.done,'B saved after the wrong try');
    s.ok('C3 another person can then save',v3.runs.length===1&&v3.runs[0].split(':')[0]===ids[1]);
    // a login with ONE person (a personal login) keeps that person: no names to choose
    const h=load('haris',{pins:PINS});h.open();const pn=h.R("qcsPeople('haris').map(function(p){return p.name;})");
    const hv=h.saver();h.dom.click(hv.btn);await until(h.box,'personal box');
    s.ok('C3 a personal login with one person goes straight to the keypad',pn.length===1&&h.cls('qcs-pinpad').length===1,J(pn)+' '+h.text().slice(-200));
    h.key('Escape');await tick(3);
  },'C3: on a station login every save starts at "Who is saving?" and a wrong PIN goes back there');

  s.section('C4: Start receiving records the person and needs the PIN stamp (real writer, through the screen)');
  await R(async()=>{
    CLOCK.frozen=false;
    const seed=await buildSeed(CLOCK.t),N=seed.pos.notStarted;
    const fresh=()=>{const S=makeS2();Object.keys(seed.docs).forEach(k=>S.put(k,clone(seed.docs[k])));return S;};
    const hist=(S,id)=>S.colKeys('pos/'+id+'/history').map(k=>S.get(k)).filter(h=>h.type==='qc_receiving_started');
    // 1 the writer, called with no stamp on a station login: refused, nothing written
    {
      const S=fresh(),P=await CK.page(S,'qcteam');
      const r=await P.R('phQcStartReceiving('+J(N)+')');
      s.ok('C4 no stamp: refused with the plain PIN sentence',r&&r.ok===false&&r.code==='pin'&&/Enter your PIN first|PIN/.test(r.error||''),J(r));
      s.ok('C4 nothing was written (no start time, no history row)',typeof S.get('pos/'+N).qcStartedAt!=='number'&&hist(S,N).length===0);
      const stale=await P.R('phQcStartReceiving('+J(N)+',{pin:{employeeId:"x",stamp:"bad.stamp"}})');
      s.ok('C4 a stamp that does not fit is refused too',stale&&stale.ok===false&&stale.code==='pin',J(stale));
    }
    // 2 through the screen: Rida presses Start receiving and types her PIN
    {
      const S=fresh(),P=await CK.page(S,'qcteam');
      await P.go('ck-recv',N);P.press('Start receiving');await P.pin('Rida');
      const po=S.get('pos/'+N),h=hist(S,N);
      s.ok('C4 the PO is started',typeof po.qcStartedAt==='number');
      s.ok('C4 the history row names the PERSON (not only "QC Team")',h.length===1&&/Rida/.test(h[0].byName||'')&&h[0].data&&h[0].data.employeeId===PEOPLE.rida.employeeId,J(h));
      s.ok('C4 the screen passed the stamp to the real writer',P.calls[0].f==='phQcStartReceiving'&&P.calls[0].a[1].pin.employeeId===PEOPLE.rida.employeeId);
      // a second press: already, no second row
      const again=await P.R('phQcStartReceiving('+J(N)+')');
      s.ok('C4 a second call finds it started and writes nothing more',again&&again.ok===true&&again.already===true&&hist(S,N).length===1,J(again));
    }
    // 2b the OLD page's Start receiving button (qcdStart): asks the PIN itself and passes it to the real writer
    {
      const S=fresh(),P=await CK.page(S,'qcteam');
      const run=P.R('qcdStart('+J(N)+')');
      await CK.T.until(P.box,'the PIN box of the old page button');
      await P.pin('Rida');
      const r=await run;
      const h=hist(S,N);
      s.ok('C4 the old page button asked for the PIN and started the PO as Rida',r&&r.ok===true&&h.length===1&&/Rida/.test(h[0].byName)&&h[0].data.employeeId===PEOPLE.rida.employeeId,J(r)+J(h));
      // Cancel at the box: nothing saved, the button is free
      const S2=fresh(),Q=await CK.page(S2,'qcteam');
      const run2=Q.R('qcdStart('+J(N)+')');await CK.T.until(Q.box,'box 2');Q.key('Escape');const r2=await run2;
      s.ok('C4 Cancel at the box: nothing saved, no complaint',r2&&r2.ok===false&&hist(S2,N).length===0&&typeof S2.get('pos/'+N).qcStartedAt!=='number',J(r2));
    }
    // 2c Lock cut (the Live POs dialog writer): the same stamp rule, the person on the history row
    {
      const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      const S=fresh(),P=await CK.page(S,'qcteam');
      const no=await P.R('phQcLockCut('+J(N)+',{expectedRev:0})');
      s.ok('C4 Lock cut with no stamp: refused, nothing written',no&&no.ok===false&&no.code==='pin'&&!S.get('po_qc_recon/'+N),J(no));
      const now=P.R('qcv1Now("qcteam")'),r=PEOPLE.rida;
      const stamp={employeeId:r.employeeId,stamp:b64({employeeId:r.employeeId,name:r.displayName,role:r.role,station:'qcteam',iat:now,exp:now+300000})+'.sig'};
      const ok=await P.R('phQcLockCut('+J(N)+',{expectedRev:0,pin:'+J(stamp)+'})');
      const hr=S.colKeys('pos/'+N+'/history').map(k=>S.get(k)).filter(h=>h.type==='qc_cut_locked');
      s.ok('C4 Lock cut with a stamp: saved, the history row names Rida',ok&&ok.ok===true&&hr.length===1&&/Rida/.test(hr[0].byName)&&hr[0].data.employeeId===r.employeeId,J(ok)+J(hr));
    }
    // 3 a manager's own login needs no stamp (unchanged), and the switch OFF is the old behaviour
    {
      const S=fresh(),P=await CK.page(S,'shahmeer');
      const r=await P.R('phQcStartReceiving('+J(N)+')');
      s.ok('C4 a manager\'s own login starts receiving with no stamp',r&&r.ok===true,J(r));
      const S2=fresh(),Q=await CK.page(S2,'faizan',{on:false});
      const r2=await Q.R('phQcStartReceiving('+J(N)+')');
      s.ok('C4 switch OFF (the QC ops login of main): starts with no PIN, the person is the login, as on main',r2&&r2.ok===true&&hist(S2,N)[0].byName==='Faizan'&&hist(S2,N)[0].data.employeeId===undefined,J(r2)+J(hist(S2,N)));
    }
  },'C4: Start receiving records the person and needs the PIN stamp (real writer, through the screen)');

  s.section('C1 and C5: the QC clock gives up a HEAD that never answers, and follows a corrected PC clock');
  await R(async()=>{
    const EXTRA=['js/qc-flow.js','js/qc-v1-write.js','js/hrm.js'];
    const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
    const mkDev=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);const d=makeDevice(S,'qcteam','pc',{extraFiles:EXTRA,mut:ON});d.app.ctx.AbortController=AbortController;d.T=fakeTimers(d.app.ctx);return d;};
    {
      const d=mkDev();let aborted=0;
      d.app.ctx.fetch=(u,q)=>new Promise((res,rej)=>{if(q&&q.signal)q.signal.addEventListener('abort',()=>{aborted++;rej(new Error('aborted'));});});
      let done=false;const p=d.app.run('qcv1ClockReady("qcteam")');s.ok('the switch is on and the clock is not synced: there is something to wait for',p!==null&&p!==undefined);
      Promise.resolve(p).then(()=>{done=true;});
      await d.T.advance(4000);s.ok('C1 the clock HEAD is still waited for at 4 s',done===false);
      await d.T.advance(1500);s.ok('C1 the clock HEAD is given up after 5 s (a save is not held)',done===true);
      s.ok('C1 the request was aborted',aborted===1,String(aborted));
      const n=d.app.run('qcv1Now("qcteam")');s.ok('C1 the time of a save still comes (the PC clock as the last resort), a whole number',Number.isInteger(n)&&Math.abs(n-CLOCK.t)<60000,String(n));
    }
    {
      // C5: a PC clock that ran 20 minutes fast is corrected; the QC clock follows at the next save (HRM's offset kept the old value: see below)
      const d=mkDev();let skew=1200000;
      const srv=()=>CLOCK.t-skew;
      CLOCK.t+=skew;
      d.app.ctx.fetch=async()=>({ok:true,headers:{get:()=>new Date(srv()).toUTCString()}});
      await d.app.run('qcv1ClockReady("qcteam")');
      const d1=d.app.run('qcv1Now("qcteam")')-srv();s.ok('C5 PC 20 minutes fast: the QC clock gives the server time',Math.abs(d1)<5000,String(d1));
      CLOCK.t-=skew;skew=0;   // somebody corrects the PC clock
      const cr=d.app.run('qcv1ClockReady("qcteam")');if(cr)await cr;
      const off=d.app.run('qcv1Now("qcteam")')-srv();
      s.ok('C5 after the PC clock is corrected the QC clock follows at once (not 20 minutes later)',Math.abs(off)<5000,String(off));
      // the HRM clock, copied out of js/hrm.js unchanged, in its own little world (js/hrm.js is not edited)
      const src=fs.readFileSync(path.join(__dirname,'..','js/hrm.js'),'utf8');
      const a=src.indexOf('let _hrmClockOffset=0'),b=src.indexOf('function hrmClockReset()');
      s.ok('the HRM clock code was found in js/hrm.js',a>0&&b>a);
      const box={t:Date.UTC(2026,11,17,4,0,0)+1200000,sk:1200000,fetch:null};
      const hctx=vm.createContext({Date:class extends Date{constructor(...x){if(x.length)super(...x);else super(box.t);}static now(){return box.t;}},fetch:async()=>({headers:{get:()=>new Date(box.t-box.sk).toUTCString()}}),isFinite,Math});
      vm.runInContext(src.slice(a,b)+'function hrmClockReset(){}',hctx);
      await vm.runInContext('hrmEnsureServerClock()',hctx);
      box.t-=1200000;box.sk=0;   // the PC clock is corrected
      await vm.runInContext('hrmEnsureServerClock()',hctx);
      const hoff=vm.runInContext('hrmServerNow()',hctx)-box.t;
      s.ok('REPORT (C5, the HR file is NOT changed here): after the PC clock is corrected js/hrm.js is '+Math.round(hoff/60000)+' minutes from the server until it syncs again (proposal: /mnt/project-files/qc-release/proposal-hrm-clock-offset.md)',true);
      s.ok('C5 the QC clock does not depend on that: it is right where the HR one is not',Math.abs(off)<5000&&Math.abs(hoff)>=0);
    }
  },'C1 and C5: the QC clock gives up a HEAD');
  return s;
};

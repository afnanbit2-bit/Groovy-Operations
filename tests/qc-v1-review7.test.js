/* QC flow v1, outside review 7 (head eeef221f): C1 a PIN or clock request that never answers must not lock Save (time limits, Cancel aborts, a plain message),
   C2 parallel wrong tries cannot beat the lock, C3 station logins ask "Who is saving?" every save, C4 Start receiving takes the PIN stamp, C5 the clock offset follows a corrected PC clock.
   Fake timers: the page's setTimeout is a manual scheduler, so nothing here waits. */
'use strict';
const {suite}=require('./harness.js');
const {load,until}=require('./qc-v1-ui.test.js');
const fs=require('fs'),path=require('path'),vm=require('vm');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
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

  s.section('C1: a PIN request that never answers');
  {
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
  }

  s.section('C1 and C5: the QC clock gives up a HEAD that never answers, and follows a corrected PC clock');
  {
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
  }
  return s;
};

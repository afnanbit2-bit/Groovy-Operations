/* ─────────────────────────────────────────────
   HRM server clock (Dec 2026) — js/hrm.js: hrmServerNow / hrmSyncServerClock / hrmEnsureServerClock.
   The rules refuse a write whose integer client timestamp is not within 5 minutes of server time; factory PCs drift. The helper reads the Date
   header of a same-origin HEAD, less half the round trip, keeps the smallest round trip, and stays at offset 0 on any failure.
   FAKE data only. No network: fetch and the clock are mocked.
   ───────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};

function rig(opts){
  const clock={t:Date.UTC(2026,11,22,10,0,0)};
  class MockDate extends Date{constructor(...a){if(a.length===0)super(clock.t);else super(...a);}static now(){return clock.t;}}
  const calls=[];
  // each answer: {serverMs, rtt} (the server stamps its Date header mid-flight, 1 s resolution), or 'fail' / 'nohdr'
  const answers=(opts.answers||[]).slice();
  const fetch=async(url,init)=>{
    calls.push({url,init});
    const a=answers.shift();
    if(a==='fail'){clock.t+=50;throw new Error('network down');}
    if(a==='nohdr'){clock.t+=50;return{headers:{get:()=>null}};}
    clock.t+=a.rtt;
    const hdr=new Date(Math.floor(a.serverMs/1000)*1000).toUTCString();
    return{headers:{get:k=>String(k).toLowerCase()==='date'?hdr:null}};
  };
  const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-advances',globals:{Date:MockDate,fetch,console:{log(){},warn(){},error(){},info(){}}}});
  return{app,clock,calls};
}

module.exports=async function(){
  const s=suite('hrm-server-clock');

  s.section('offset from the Date header');
  try{
    // the PC is 20 minutes SLOW: server is at 10:20:00.000 when the PC says 10:00:00.000; rtt 200 ms
    const slow=Date.UTC(2026,11,22,10,0,0)+20*60000+100;
    const x=rig({answers:[{serverMs:slow,rtt:200}]});
    s.eq('before any sync the offset is 0',x.app.run('hrmServerNow()'),x.clock.t);
    await x.app.run('hrmSyncServerClock()');
    const off=x.app.run('hrmServerNow()')-x.clock.t;
    s.ok('a PC 20 minutes slow is corrected to within 1.2 s (Date header has 1 s resolution)',Math.abs(off-20*60000)<1200,String(off));
    s.eq('the request is a same-origin HEAD that skips the cache',[x.calls[0].url,x.calls[0].init.method,x.calls[0].init.cache].join(' '),'/version.json HEAD no-store');
    const fast=rig({answers:[{serverMs:Date.UTC(2026,11,22,10,0,0)-30*60000,rtt:100}]});
    await fast.app.run('hrmSyncServerClock()');
    const off2=fast.app.run('hrmServerNow()')-fast.clock.t;
    s.ok('a PC 30 minutes fast is corrected the other way',Math.abs(off2+30*60000)<1200,String(off2));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('failure and smallest round trip');
  try{
    const f=rig({answers:['fail']});
    await f.app.run('hrmSyncServerClock()');
    s.eq('a failed fetch leaves the offset at 0, silently',f.app.run('hrmServerNow()'),f.clock.t);
    const h=rig({answers:['nohdr']});
    await h.app.run('hrmSyncServerClock()');
    s.eq('an answer without a Date header leaves the offset at 0',h.app.run('hrmServerNow()'),h.clock.t);
    const base=Date.UTC(2026,11,22,10,0,0);
    const g=rig({answers:[{serverMs:base+600000,rtt:2000},{serverMs:base+600000+2100,rtt:100}]});
    await g.app.run('hrmSyncServerClock()');
    await g.app.run('hrmSyncServerClock()');
    const off=g.app.run('hrmServerNow()')-g.clock.t;
    s.ok('the sample with the smaller round trip wins and the offset is about +10 minutes',Math.abs(off-600000)<1200,String(off));
    const k=rig({answers:[{serverMs:base+600000,rtt:100},'fail',{serverMs:base+600000,rtt:5000}]});
    await k.app.run('hrmSyncServerClock()');
    await k.app.run('hrmSyncServerClock()');
    await k.app.run('hrmSyncServerClock()');
    const off3=k.app.run('hrmServerNow()')-k.clock.t;
    s.ok('a later failure or a slower round trip does not replace a good sample',Math.abs(off3-600000)<1200,String(off3));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('lazy sync before a save');
  try{
    const base=Date.UTC(2026,11,22,10,0,0);
    const x=rig({answers:[{serverMs:base+60000,rtt:100},{serverMs:base+60000+700000,rtt:100}]});
    await x.app.run('hrmEnsureServerClock()');
    s.eq('never synced: the first call fetches',x.calls.length,1);
    await x.app.run('hrmEnsureServerClock()');
    s.eq('synced a moment ago: no second fetch',x.calls.length,1);
    x.clock.t+=11*60000;
    await x.app.run('hrmEnsureServerClock()');
    s.eq('older than 10 minutes: fetches again',x.calls.length,2);
    const src=require('fs').readFileSync(require('path').join(__dirname,'..','js','hrm-corrections.js'),'utf8');
    s.ok('the corrections save stamps with hrmServerNow, not Date.now',/hrmServerNow\(\)/.test(src)&&!/const now=Date\.now\(\)/.test(src));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s.done?s.done():s;
};

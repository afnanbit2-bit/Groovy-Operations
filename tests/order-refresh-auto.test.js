/* ─────────────────────────────────────────────────────────────────────────
   netlify/functions/shopify-order-refresh-auto-background.js — the scheduled catch-up for the owners' on-demand 365-day refresh.
   Nothing here touches Shopify or Firestore: the lib's refreshOrders is a scripted stand-in and Firestore an in-memory fake with
   transactions. What the suite proves is the DECISION (pure) and the wiring (lease, counters, stop, kill switch).
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {suite,ROOT}=require('./harness');
const mod=require(path.join(ROOT,'netlify','functions','shopify-order-refresh-auto-background.js'));
const {decide,run,LIMITS}=mod;
const J=v=>JSON.stringify(v);
const MIN=60000;
const at=(iso)=>Date.parse(iso);
const IN_WIN=at('2027-01-02T18:00:00Z'), OUT_WIN=at('2027-01-02T10:00:00Z');

const partial=(o)=>Object.assign({status:'partial',resume_url:'https://x/next',window_start:'2026-01-01T00:00:00Z',days:365,last_run_at:IN_WIN-20*MIN,stopped_because:'time_budget'},o||{});
const D=(o)=>decide(Object.assign({nowMs:IN_WIN,env:{},exists:true,doc:partial(),auto:{}},o));

function fakeDb(docs){
  let q=Promise.resolve();
  const ref=(id)=>({id,path:'shopify_sync_meta/'+id,
    async get(){const d=docs[id];return{id,exists:!!d,data:()=>d&&JSON.parse(J(d))};},
    async set(data,opt){docs[id]=Object.assign(opt&&opt.merge?(docs[id]||{}):{},JSON.parse(J(data)));}});
  return{collection(c){if(c!=='shopify_sync_meta')throw new Error('unexpected collection '+c);return{doc:ref};},
    // Real Firestore retries a transaction whose reads changed; the fake gets the same result by running them one after another.
    runTransaction(fn){const run=q.then(async()=>{const tx={get:r=>r.get(),set:(r,d,o)=>{tx.ops.push([r,d,o]);},ops:[]};const v=await fn(tx);for(const [r,d,o] of tx.ops)await r.set(d,o);return v;});q=run.catch(()=>{});return run;}};
}

module.exports=async function(){
  const s=suite('order-refresh-auto: scheduled catch-up of the on-demand 365-day refresh');

  s.section('decide(): what the tick does');
  s.eq('complete does nothing',J(D({doc:{status:'complete',resume_url:null,days:365}})),J({action:'skip',why:'complete'}));
  s.eq('complete_short does nothing, with its own reason',J(D({doc:{status:'complete_short',resume_url:null,days:365}})),J({action:'skip',why:'complete_short'}));
  s.eq('complete_short does nothing even if it carries a stale resume_url and is out of window',D({doc:{status:'complete_short',resume_url:'https://x',window_start:'2026-01-01T00:00:00Z',days:365},nowMs:OUT_WIN}).why,'complete_short');
  s.eq('kill switch still wins over complete_short',D({doc:{status:'complete_short'},env:{ORDER_REFRESH_AUTO:'off'}}).why,'kill_switch');
  s.eq('complete does nothing even inside the window',D({doc:{status:'complete'},nowMs:IN_WIN}).action,'skip');
  s.eq('absent inside the window starts 365 days',J(D({exists:false,doc:null})),J({action:'start',days:365}));
  s.eq('absent outside the window does nothing',J(D({exists:false,doc:null,nowMs:OUT_WIN})),J({action:'skip',why:'outside_window'}));
  s.eq('window opens 16:00 UTC',D({exists:false,doc:null,nowMs:at('2027-01-02T16:00:00Z')}).action,'start');
  s.eq('window closed from 22:00 UTC',D({exists:false,doc:null,nowMs:at('2027-01-02T22:00:00Z')}).action,'skip');
  s.eq('15:59 UTC is outside',D({exists:false,doc:null,nowMs:at('2027-01-02T15:59:00Z')}).action,'skip');
  s.eq('partial continues inside the window',D().action,'continue');
  s.eq('partial continues at any hour (10:00 UTC)',D({nowMs:OUT_WIN,doc:partial({last_run_at:OUT_WIN-20*MIN})}).action,'continue');
  s.eq('continue passes the STORED days (a different number restarts the run)',D({doc:partial({days:180})}).days,180);
  s.eq('continue days equal 365 when stored 365',D().days,365);
  s.eq('stored days that are not a whole number 1..365 are never continued',D({doc:partial({days:0})}).why,'bad_days');
  s.eq('…nor a string',D({doc:partial({days:'365'})}).why,'bad_days');
  s.eq('partial without resume_url does nothing',D({doc:partial({resume_url:null})}).why,'status_partial');
  s.eq('error status without a checkpoint does nothing',D({doc:{status:'error',last_error:'x'}}).why,'status_error');
  s.eq('a doc with no status does nothing',D({doc:{last_error:'x'}}).why,'status_none');
  s.eq('checkpoint 2 min ago is skipped',D({doc:partial({last_run_at:IN_WIN-2*MIN})}).why,'recent_checkpoint');
  s.eq('checkpoint 3 min ago is allowed',D({doc:partial({last_run_at:IN_WIN-3*MIN})}).action,'continue');
  s.eq('a Firestore Timestamp (toMillis) works',D({doc:partial({last_run_at:{toMillis:()=>IN_WIN-1*MIN}})}).why,'recent_checkpoint');
  s.eq('a live lease is skipped',D({auto:{lease_until:IN_WIN+5*MIN}}).why,'lease');
  s.eq('an expired lease is not',D({auto:{lease_until:IN_WIN-1}}).action,'continue');
  s.eq('rate_limited: skipped 5 min after the checkpoint',D({doc:partial({stopped_because:'rate_limited',last_run_at:IN_WIN-5*MIN})}).why,'rate_limit_cooldown');
  s.eq('rate_limited: allowed after 10 min',D({doc:partial({stopped_because:'rate_limited',last_run_at:IN_WIN-10*MIN})}).action,'continue');
  s.eq('time_budget stop is not a cool-down',D({doc:partial({stopped_because:'time_budget',last_run_at:IN_WIN-4*MIN})}).action,'continue');
  s.eq('stopped_errors stays stopped',D({auto:{status:'stopped_errors',stopped_at:IN_WIN-10*MIN}}).why,'stopped_errors');
  s.eq('…until a later checkpoint (the button) clears it',D({auto:{status:'stopped_errors',stopped_at:IN_WIN-60*MIN},doc:partial({last_run_at:IN_WIN-30*MIN})}).action,'continue');
  s.eq('daily cap: 12 runs today stops',D({auto:{attempts_day:'2027-01-02',attempts_today:12}}).why,'daily_cap');
  s.eq('11 runs today is fine',D({auto:{attempts_day:'2027-01-02',attempts_today:11}}).action,'continue');
  s.eq("yesterday's count does not count",D({auto:{attempts_day:'2027-01-01',attempts_today:12}}).action,'continue');
  s.eq('kill switch off',D({env:{ORDER_REFRESH_AUTO:'off'}}).why,'kill_switch');
  s.eq('kill switch wins over an absent doc in the window',D({exists:false,doc:null,env:{ORDER_REFRESH_AUTO:'OFF'}}).why,'kill_switch');
  s.eq('any other value leaves it on',D({env:{ORDER_REFRESH_AUTO:'on'}}).action,'continue');
  s.eq('limits pinned',J([LIMITS.LEASE_MS,LIMITS.QUIET_AFTER_CHECKPOINT_MS,LIMITS.RATE_LIMIT_COOLDOWN_MS,LIMITS.MAX_CONSECUTIVE_ERRORS,LIMITS.MAX_RUNS_PER_DAY]),J([14*MIN,3*MIN,10*MIN,3,12]));

  s.section('run(): wiring against a fake Firestore');
  const mk=(docs,over)=>{const calls=[];const logs=[];const deps=Object.assign({db:fakeDb(docs),nowMs:()=>IN_WIN,env:{},log:m=>logs.push(m),
    refreshOrders:async(o)=>{calls.push(o);return{status:'partial',stopped_because:'time_budget'};}},over);return{deps,calls,logs};};
  {
    const docs={shopify_sync_meta:0};delete docs.shopify_sync_meta;
    const {deps,calls}=mk({});
    const r=await run(deps);
    s.eq('absent in window: lib called once',calls.length,1);
    s.eq('…as the button does: metaDoc order_refresh_now, mode manual, days 365',J([calls[0].metaDoc,calls[0].mode,calls[0].days]),J(['order_refresh_now','manual',365]));
    s.eq('…reports started',r.action,'start');
  }
  {
    const docs={order_refresh_now:partial({days:120})};
    const {deps,calls}=mk(docs);
    await run(deps);
    s.eq('partial: days passed equal the stored days',calls[0].days,120);
    const a=docs.order_refresh_auto;
    s.eq('auto doc: last_action continued',a.last_action,'continued');
    s.eq('auto doc: attempts 1 on today',J([a.attempts_today,a.attempts_day]),J([1,'2027-01-02']));
    s.eq('auto doc: lease released, errors 0, status idle',J([a.lease_until,a.consecutive_errors,a.status]),J([0,0,'idle']));
    s.ok('auto doc: last_tick_at written',/^2027-01-02T18:00:00/.test(a.last_tick_at));
    s.eq('the order_refresh_now doc is not written by the tick',J(docs.order_refresh_now),J(partial({days:120})));
  }
  {
    const docs={order_refresh_now:{status:'complete',resume_url:null,days:365}};
    const {deps,calls}=mk(docs);
    const r=await run(deps);
    s.eq('complete: lib not called',calls.length,0);
    s.eq('complete: recorded as skipped:complete',docs.order_refresh_auto.last_action,'skipped:complete');
    s.eq('…and returned',r.why,'complete');
  }
  {
    const docs={order_refresh_now:{status:'complete_short',resume_url:null,days:365,short_reason:'window_cut_short'}};
    const {deps,calls}=mk(docs);
    const r=await run(deps);
    s.eq('complete_short: lib not called (no loop)',calls.length,0);
    s.eq('complete_short: recorded as skipped:complete_short',docs.order_refresh_auto.last_action,'skipped:complete_short');
    s.eq('…and returned',r.why,'complete_short');
    s.eq('the doc is left as it was',J(docs.order_refresh_now),J({status:'complete_short',resume_url:null,days:365,short_reason:'window_cut_short'}));
  }
  {
    const {deps,calls}=mk({},{nowMs:()=>OUT_WIN});
    await run(deps);
    s.eq('absent outside the window: no call',calls.length,0);
  }
  {
    const docs={order_refresh_now:partial(),order_refresh_auto:{lease_until:IN_WIN+MIN}};
    const {deps,calls}=mk(docs);
    await run(deps);
    s.eq('live lease: no call',calls.length,0);
  }
  {
    const docs={order_refresh_now:partial()};
    let inside=0,max=0;
    const {deps,calls}=mk(docs,{refreshOrders:async()=>{inside++;max=Math.max(max,inside);await new Promise(r=>setTimeout(r,20));inside--;return{status:'partial'};}});
    await Promise.all([run(deps),run(deps)]);
    s.ok('two ticks at the same moment: the lease lets one run (fake transaction is serial)',max===1);
    s.eq('…and the second is recorded as skipped:lease',docs.order_refresh_auto.last_action,'skipped:lease');
    void calls;
  }
  {
    const docs={order_refresh_now:partial()};
    const {deps,calls,logs}=mk(docs,{env:{ORDER_REFRESH_AUTO:'off'}});
    const r=await run(deps);
    s.eq('kill switch: no call, nothing written',J([calls.length,docs.order_refresh_auto===undefined,r.why]),J([0,true,'kill_switch']));
    s.eq('kill switch: logged once',logs.length,1);
  }
  {
    const docs={order_refresh_now:partial()};
    const err=async()=>{throw new Error('Shopify 500: boom');};
    let t=IN_WIN;
    const {deps}=mk(docs,{refreshOrders:err,nowMs:()=>t});
    await run(deps);
    s.eq('1 error: counted, still idle',J([docs.order_refresh_auto.consecutive_errors,docs.order_refresh_auto.status]),J([1,'idle']));
    s.eq('…lease released so the next tick may try',docs.order_refresh_auto.lease_until,0);
    t+=15*MIN;await run(deps);
    s.eq('2 errors: counted',docs.order_refresh_auto.consecutive_errors,2);
    t+=15*MIN;await run(deps);
    s.eq('3 in a row: stopped_errors, visible in the doc',J([docs.order_refresh_auto.consecutive_errors,docs.order_refresh_auto.status]),J([3,'stopped_errors']));
    let called=0;deps.refreshOrders=async()=>{called++;return{status:'partial'};};
    t+=15*MIN;await run(deps);
    s.eq('stopped: the next tick does not call the lib',called,0);
    s.eq('…and says so',docs.order_refresh_auto.last_action,'skipped:stopped_errors');
    docs.order_refresh_now.last_run_at=t+MIN;   // an owner pressed the button later
    t+=10*MIN;await run(deps);
    s.eq('a later checkpoint from the button clears the stop',called,1);
    s.eq('…and the error count restarts',docs.order_refresh_auto.consecutive_errors,0);
  }
  {
    const docs={order_refresh_now:partial()};
    let t=IN_WIN,n=0;
    const {deps}=mk(docs,{nowMs:()=>t,refreshOrders:async()=>{n++;return{status:'partial'};}});
    for(let i=0;i<15;i++){t+=15*MIN;if(new Date(t).getUTCDate()!==2)break;docs.order_refresh_now.last_run_at=t-20*MIN;await run(deps);}
    s.eq('daily cap: 12 runs in one UTC day, no more',n,12);
    s.eq('…then skipped:daily_cap',docs.order_refresh_auto.last_action,'skipped:daily_cap');
  }
  {
    const docs={order_refresh_now:partial({stopped_because:'rate_limited',last_run_at:IN_WIN-4*MIN})};
    const {deps,calls}=mk(docs);
    await run(deps);
    s.eq('rate_limited cool-down honoured by run()',calls.length,0);
  }

  s.section('file shape, schedule, rules, names');
  const src=fs.readFileSync(path.join(ROOT,'netlify','functions','shopify-order-refresh-auto-background.js'),'utf8');
  const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  s.ok('no exports.handler =',!/exports\s*\.\s*handler\s*=/.test(code));
  s.ok('handler is the const async function and the two fn-modern lines end the file',/const handler = async function \(/.test(code)&&/const \{ modern \} = require\("\.\.\/lib\/fn-modern\.js"\);\s*exports\.default = modern\(exports, handler\);\s*$/.test(code));
  const toml=fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8');
  s.ok('scheduled every 15 minutes',/\[functions\."shopify-order-refresh-auto-background"\]\s*\n\s*schedule = "\*\/15 \* \* \* \*"/.test(toml));
  s.ok('the 4-hourly scheduled twin is unchanged',/\[functions\."shopify-order-refresh-background"\]\s*\n\s*schedule = "20 \*\/4 \* \* \*"/.test(toml));
  const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8');
  s.ok('shopify_sync_meta stays write:false for clients (no rules change needed)',/match \/shopify_sync_meta\/\{doc\} \{\s*allow read:[^\n]*\n\s*allow write: if false;/.test(rules));
  s.ok('it writes only shopify_sync_meta',!/collection\(\s*["'](?!shopify_sync_meta)/.test(code));
  s.ok('no login or person names hard-coded (no @groovy.op address, no OWNER list)',!/@groovy\.op|OWNER_EMAILS|idToken/.test(code));
  s.ok('it reads the same doc and mode as the button',/order_refresh_now/.test(code)&&/mode: "manual"/.test(code));
  return s;
};

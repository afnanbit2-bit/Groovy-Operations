/* ───────────────────────────────────────────────────────────
   attendance-sync/sync.js punchFromCheckType (Dec 2026): the K40 punch state is carried as a new `state`
   field while `type` stays 'in'|'out' and unchanged for anything that is not an explicit out.
   Pure function only; nothing here talks to a device, Access or Firebase.
   ─────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness');

module.exports=async function(){
  const s=suite('attendance-sync-state');
  const file=path.join(__dirname,'..','attendance-sync','sync.js');
  const src=fs.readFileSync(file,'utf8');
  const {punchFromCheckType:f}=require(file);   // must NOT start the sync loop or need node-adodb
  s.ok('requiring sync.js exports the helper without running it',typeof f==='function');

  s.section('type and state per raw value');
  const cases=[
    ['O','out','O'],['I','in','I'],['','in',''],[null,'in',''],[undefined,'in',''],
    [0,'in','0'],[1,'out','1'],[2,'out','2'],[3,'in','3'],[4,'in','4'],[5,'out','5'],
    ['1','out','1'],['0','in','0'],['o','out','o'],[' O ','out','O'],['i','in','i'],
    ['X','in','X'],[9,'in','9'],['6','in','6']
  ];
  cases.forEach(([raw,type,state])=>{
    const r=f(raw);
    s.eq('type for '+JSON.stringify(raw)+' (typeof '+typeof raw+')',r.type,type);
    s.eq('state for '+JSON.stringify(raw),r.state,state);
  });

  s.section('backward compatibility');
  s.ok('type is only ever in/out',cases.every(([raw])=>['in','out'].includes(f(raw).type)));
  // the old rule: (CHECKTYPE||'I').toUpperCase()==='O' ? 'out':'in'  — identical on every string it could handle
  const old=v=>(v||'I').toUpperCase()==='O'?'out':'in';
  s.ok('same type as the old rule for every old-supported string except the new numeric outs',
    ['O','o','I','i','','X','0'].every(v=>f(v).type===old(v)));
  s.ok('a numeric CHECKTYPE no longer throws (the old code did)',(()=>{try{f(1);f(0);return true;}catch(e){return false;}})());
  s.ok('record key does not use type or state',/safets = String\(timestamp\)/.test(src)&&/\/attendance\/\$\{date\}\/\$\{userId\}\/\$\{safets\}\.json/.test(src));
  s.ok('live presence still gets the strict type',/pushLivePresence\(userId, name, type, time, date\)/.test(src));
  s.ok('record carries state beside type',/type, state, timestamp: tsStr, synced: true/.test(src));
  s.ok('sync loop only starts when run directly',/if \(require\.main === module\) \{\s*sync\(\);\s*setInterval\(sync, 60000\);/.test(src));
  return s.done?s.done():s;
};

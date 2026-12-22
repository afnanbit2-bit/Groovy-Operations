/* ───────────────────────────────────────────────────────────
   netlify/functions/iclock.js (Dec 2026): ATTLOG status → `state` string + strict in/out `type`
   (same mapping as attendance-sync/sync.js punchFromCheckType). firebase-admin is stubbed; nothing
   touches the network or a device.
   ─────────────────────────────────────────────────────────── */
'use strict';
const path=require('path'),Module=require('module');
const {suite}=require('./harness');

module.exports=async function(){
  const s=suite('iclock-state');
  const writes={};
  const fake={apps:[1],initializeApp(){},credential:{cert:x=>x},
    database:()=>({ref:p=>({set:async v=>{writes[p]=v;},update:async v=>{writes[p]=v;}})})};
  const orig=Module._load;
  Module._load=function(req){return req==='firebase-admin'?fake:orig.apply(this,arguments);};
  process.env.FIREBASE_SERVICE_ACCOUNT='{}';
  const file=path.join(__dirname,'..','netlify','functions','iclock.js');
  const m=require(file);
  const J=JSON.stringify;
  const {punchFromStatus:f,buildAttRecord:b}=m;
  s.ok('exports helpers',typeof f==='function'&&typeof b==='function'&&typeof m.handler==='function');

  s.section('type and state per raw status');
  [['0','in','0'],['1','out','1'],['2','out','2'],['3','in','3'],['4','in','4'],['5','out','5'],
   ['O','out','O'],['o','out','o'],['I','in','I'],['','in',''],[undefined,'in',''],[null,'in',''],
   [0,'in','0'],[1,'out','1'],[' 1 ','out','1'],['X','in','X'],['6','in','6'],['255','in','255']]
  .forEach(([raw,type,state])=>{
    const r=f(raw);
    s.eq('type '+JSON.stringify(raw),r.type,type);
    s.eq('state '+JSON.stringify(raw),r.state,state);
  });
  s.ok('type is only in/out',['0','1','2','3','4','5','O','I','',undefined,'Z'].every(v=>['in','out'].includes(f(v).type)));

  s.section('record building');
  const ts='2026-12-22 09:05:33';
  const r1=b(['12',ts,'1','1','0','0']);
  s.eq('key parts unchanged',J([r1.date,r1.userId,r1.safeTs]),J(['2026-12-22','12','2026-12-22-09-05-33']));
  s.eq('full record',J(r1.record),J({userId:'12',name:'User12',date:'2026-12-22',time:'09:05',type:'out',state:'1',timestamp:ts,synced:true,source:'push'}));
  ['0','1','2','3','4','5','O','I','',undefined].forEach(v=>{
    const x=b(['12',ts,v]);
    s.eq('key independent of status '+JSON.stringify(v),x.safeTs,r1.safeTs);
  });
  const old=b(['12',ts]);                       // device that sends no status column
  s.eq('no status: type in',old.record.type,'in');
  s.eq('no status: state blank',old.record.state,'');
  const o2=Object.assign({},old.record);delete o2.state;
  s.eq('no status: rest identical to the pre-change record',J(o2),J({userId:'12',name:'User12',date:'2026-12-22',time:'09:05',type:'in',timestamp:ts,synced:true,source:'push'}));
  s.ok('bad line skipped',b(['12','garbage','1'])===null);
  s.ok('short line skipped',b(['12'])===null);
  s.eq('T separator normalised',b(['5','2026-12-22T09:05:33','0']).record.timestamp,ts);

  s.section('handler writes');
  const today=new Date(Date.now()+5*3600*1000).toISOString().slice(0,10);
  const t2=today+' 10:00:00',t3=today+' 18:30:00';
  const res=await m.handler({httpMethod:'POST',path:'/iclock/cdata',queryStringParameters:{table:'ATTLOG',SN:'T'},
    body:`7\t${t2}\t0\t1\t0\t0\n7\t${t3}\t1\t1\t0\t0\n8\t${t3}`});
  s.eq('reply',res.body,'OK: 3');
  const k=t=>`attendance/${today}/7/${t.replace(/[:\s]/g,'-')}`;
  s.eq('in stored with state 0',J([writes[k(t2)].type,writes[k(t2)].state]),J(['in','0']));
  s.eq('out stored with state 1',J([writes[k(t3)].type,writes[k(t3)].state]),J(['out','1']));
  const w8=writes[`attendance/${today}/8/${t3.replace(/[:\s]/g,'-')}`];
  s.eq('no-status punch stored in/blank',J([w8.type,w8.state]),J(['in','']));
  s.eq('live presence follows last out',writes['attendance/live/7'].status,'out');
  s.eq('source still push',writes[k(t3)].source,'push');

  Module._load=orig;
  return s.done?s.done():s;
};

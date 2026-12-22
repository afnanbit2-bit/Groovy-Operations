/* attendance-sync/pull.js: punch-state byte (offset 31) decoding from hand-built 40-byte K40 records.
   No device, no network, node-zklib not required. */
'use strict';
const path=require('path');
const {suite}=require('./harness');

module.exports=async function(){
  const s=suite('attendance-pull-state');
  const m=require(path.join(__dirname,'..','attendance-sync','pull.js'));
  s.ok('exports without connecting',typeof m.decodeState==='function'&&typeof m.decodeStates==='function');

  const rec=(state,verify)=>{const b=Buffer.alloc(40);b.writeUInt8(verify||0,26);b.writeUInt8(state,31);return b;};

  s.section('decodeState');
  [0,1,2,5,255].forEach(n=>s.eq('state '+n,m.decodeState(rec(n)),String(n)));
  s.eq('short buffer','',m.decodeState(Buffer.alloc(31)));
  s.eq('empty buffer','',m.decodeState(Buffer.alloc(0)));
  s.eq('null','',m.decodeState(null));
  s.eq('undefined','',m.decodeState(undefined));
  s.eq('verify byte 26',15,m.decodeVerify(rec(1,15)));
  s.eq('verify short',null,m.decodeVerify(Buffer.alloc(10)));

  s.section('decodeStates (4-byte header + records)');
  const raw=Buffer.concat([Buffer.alloc(4),rec(0),rec(1),rec(5)]);
  s.eq('three records',JSON.stringify(m.decodeStates(raw)),JSON.stringify(['0','1','5']));
  s.eq('trailing partial ignored',JSON.stringify(m.decodeStates(Buffer.concat([raw,Buffer.alloc(7)]))),JSON.stringify(['0','1','5']));
  s.eq('null raw',JSON.stringify(m.decodeStates(null)),'[]');
  s.eq('header only',JSON.stringify(m.decodeStates(Buffer.alloc(4))),'[]');

  s.section('captureRaw keeps library result untouched');
  const lib={data:raw,err:null};
  const zk={zklibTcp:{readWithBuffer:async()=>lib}};
  const box=m.captureRaw(zk);
  const r=await zk.zklibTcp.readWithBuffer();
  s.ok('same result object',r===lib);
  s.eq('raw captured',JSON.stringify(m.decodeStates(box.raw)),JSON.stringify(['0','1','5']));
  const box2=m.captureRaw({});
  s.eq('no tcp: no raw',box2.raw,null);
  const bad={zklibTcp:{readWithBuffer:async()=>({data:null})}};
  const box3=m.captureRaw(bad);
  await bad.zklibTcp.readWithBuffer();
  s.eq('null data: no crash',box3.raw,null);
  return s.done?s.done():s;
};

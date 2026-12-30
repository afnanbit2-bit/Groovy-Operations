/* The owner reset dialog's Generate button (_genPassword in js/auth.js) must always give a password that today's
   new-password policy (authCheckNewPassword) accepts. Found by the Users browser test: a plain 12-letter draw has
   fewer than 3 character types about 1 time in 20 and the dialog then refused its own password. No browser. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness');
const src=fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8');
function slice(start,end){const a=src.indexOf(start);const b=src.indexOf(end,a);return src.slice(a,b);}
function load(random){
  const sb={window:{},crypto:{getRandomValues:random},Uint32Array,Array};
  vm.runInNewContext(slice('window.authCheckNewPassword=function','\n};\n')+'\n};\n'+slice('function _genPassword(){','window.openOwnerResetModal')+'window._g=_genPassword;',sb);
  return sb.window;
}
module.exports=function(){
  const s=suite('auth generated password');
  let calls=0;
  const w=load(a=>{calls++;const first=[0,30,5,40,2,25,9,44,13,33,7,28];const second=[0,30,5,50,2,25,57,44,13,33,7,28];(calls===1?first:second).forEach((v,i)=>{a[i]=v;});});
  const pw=w._g();
  s.eq('a first draw of letters only (2 types) is thrown away: drew twice',calls,2);
  s.ok('the result passes the new-password policy ('+pw+')',w.authCheckNewPassword(pw,{})===null);
  const nodeCrypto=require('crypto');
  const r=load(a=>nodeCrypto.randomFillSync(a));
  let bad=0;for(let i=0;i<2000;i++){const x=r._g();if(x.length!==12||r.authCheckNewPassword(x,{})!==null)bad++;}
  s.eq('2000 real draws: none refused by the policy',bad,0);
  return s;
};

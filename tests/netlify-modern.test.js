/* ------------------------------------------------------------------
   Every Netlify function runs on Netlify's CURRENT functions runtime (Dec 2026).
   One file left in the old "Lambda compatibility mode" fails the WHOLE deploy: "Your environment variables exceed the 4KB
   limit imposed by AWS Lambda". Production was stuck on an old version from 23 Dec 2026 because of it.
     M1  the shape of every file in netlify/functions, read the way Netlify's bundler reads it (it parses, it never runs)
     M2  the shape check itself refuses the shapes that would ship in the old mode
     M3  netlify/lib/fn-modern.js: Request -> event, result -> Response
     M4  the attendance clock through the modern entry: its exact answers
   Proof with the real bundler (@netlify/zip-it-and-ship-it) is not run here (no dependencies in CI): see
   docs/claude/architecture.md, "Netlify functions".
   ------------------------------------------------------------------ */
'use strict';
const fs=require('fs');
const path=require('path');
const {suite,ROOT}=require('./harness');
const {modern}=require('../netlify/lib/fn-modern.js');

const DIR=path.join(ROOT,'netlify/functions');
const LINE='exports.default = modern(exports, handler);';
const HOWTO='write `const handler = async function (event) {...}` and end the file with the two fn-modern.js lines (docs/claude/architecture.md, "Netlify functions")';
// → '' when Netlify will treat the file as current, else why not. Lines that are only a comment do not count.
function shapeProblem(name,src){
  const code=src.replace(/^\s*(\/\/.*|\/?\*.*)$/gm,'');
  if(name.endsWith('.mjs')){ // a natively modern function
    if(!/^export default /m.test(code))return 'an .mjs function needs `export default`';
    return /^export .*\bhandler\b/m.test(code.replace(/^export default .*$/gm,''))?'a named export `handler` puts it in the old mode':'';
  }
  if(!name.endsWith('.js'))return 'only .js (or .mjs) files belong in netlify/functions';
  if(/\bexports\s*\.\s*handler\s*=(?!=)|\bmodule\s*\.\s*exports\s*=(?!=)|\bexports\s*\[/.test(code))return 'it assigns exports.handler or module.exports, which is the old mode; '+HOWTO;
  if(/^\s*export\b/m.test(code))return 'an `export` statement makes it an ES module, where a `handler` export is the old mode; '+HOWTO;
  if(!/^const \{ modern \} = require\("\.\.\/lib\/fn-modern\.js"\);$/m.test(code))return 'it does not load ../lib/fn-modern.js; '+HOWTO;
  if(code.split('\n').filter(l=>l===LINE).length!==1)return 'it needs exactly one line `'+LINE+'`; '+HOWTO;
  if(!/^const handler = /m.test(code))return 'it has no top-level `const handler = `; '+HOWTO;
  return '';
}

module.exports=async function(){
  const s=suite('netlify-modern');
  s.section('M1 every function has the current shape');
  const files=fs.readdirSync(DIR,{withFileTypes:true});
  s.ok('there are functions to check',files.length>40,files.length);
  for(const f of files){
    const why=f.isFile()?shapeProblem(f.name,fs.readFileSync(path.join(DIR,f.name),'utf8')):'folders are not used here; one file per function';
    s.ok(f.name+' is on the current runtime',!why,why||undefined);
  }
  const names=new Set(files.map(f=>f.name.replace(/\.m?js$/,'')));
  for(const m of fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8').matchAll(/^\[functions\."([^"]+)"\]/gm))s.ok('netlify.toml schedules a function that exists: '+m[1],names.has(m[1]));

  s.section('M2 the check refuses the old shapes');
  const good='const handler = async function (event) {};\nconst { modern } = require("../lib/fn-modern.js");\n'+LINE+'\n';
  s.eq('the current shape passes',shapeProblem('a.js',good),'');
  s.eq('a comment that names the old shape is not code',shapeProblem('a.js','// exports.handler = x\n'+good),'');
  s.ok('exports.handler alone',!!shapeProblem('a.js','exports.handler = async () => {};\n'));
  s.ok('exports.handler next to the new lines',!!shapeProblem('a.js','exports.handler = 1;\n'+good));
  // each of these four was bundled in the old mode by zip-it-and-ship-it 16.9.2
  s.ok('exports.handler later on a line',!!shapeProblem('a.js',good.replace('{};','{}; exports.handler = handler;')));
  s.ok('exports . handler with spaces',!!shapeProblem('a.js','exports . handler = 1;\n'+good));
  s.ok('export { handler } in a .js file',!!shapeProblem('a.js','export { handler };\n'+good));
  s.ok('export const handler in a .js file',!!shapeProblem('a.js',good.replace('const handler','export const handler')));
  s.ok('module.exports.handler',!!shapeProblem('a.js','module.exports.handler = 1;\n'+good));
  s.ok('module.exports = {handler}',!!shapeProblem('a.js',good+'module.exports = { handler };\n'));
  s.ok('the one-line form the bundler does not recognise',!!shapeProblem('a.js','const handler = 1;\nexports.default = require("../lib/fn-modern.js").modern(exports, handler);\n'));
  s.ok('no default export',!!shapeProblem('a.js','const handler = 1;\n'));
  s.ok('.mjs with a named handler',!!shapeProblem('a.mjs','export const handler = 1;\nexport default x;\n'));
  s.eq('.mjs with a default export passes',shapeProblem('a.mjs','export default async (req) => new Response("ok")\n'),'');
  s.ok('.ts',!!shapeProblem('a.ts',good));

  s.section('M3 the adapter');
  const U='https://site.test/.netlify/functions/x';
  const event=async(url,init,ctx)=>{let ev,c;const m={};await modern(m,async(e,x)=>{ev=e;c=x;return {statusCode:200};})(new Request(url,init),ctx||{});return Object.assign(ev,{_ctx:c});};
  const answer=async r=>{const m={};return modern(m,async()=>r)(new Request(U),{});};
  let e=await event(U+'/a%20b?q=a%20b%2Bc+d&x=1&x=2&u=%D8%B3',{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':'sha256=ab',Cookie:'a=1; b=2'},body:'{"a": 1}\n'},{ip:'9.9.9.9',requestId:'R1'});
  s.eq('method',e.httpMethod,'POST');
  s.eq('path keeps its URL encoding',e.path,'/.netlify/functions/x/a%20b');
  s.eq('rawQuery is untouched',e.rawQuery,'q=a%20b%2Bc+d&x=1&x=2&u=%D8%B3');
  s.eq('query is decoded, last one wins',JSON.stringify(e.queryStringParameters),JSON.stringify({q:'a b+c d',x:'2',u:'س'}));
  s.eq('multi query',JSON.stringify(e.multiValueQueryStringParameters.x),'["1","2"]');
  s.eq('header names in lower case',e.headers['x-hub-signature-256'],'sha256=ab');
  s.eq('cookie header whole',e.headers.cookie,'a=1; b=2');
  s.eq('caller address from the context',e.headers['x-nf-client-connection-ip'],'9.9.9.9');
  s.eq('host is there',e.headers.host,'site.test');
  s.eq('body text exact',e.body,'{"a": 1}\n');
  s.eq('not base64',e.isBase64Encoded,false);
  s.eq('request id',e._ctx.awsRequestId,'R1');
  e=await event(U,{headers:{'x-nf-client-connection-ip':'1.1.1.1',host:'other.test'}},{ip:'9.9.9.9'});
  s.eq('a real address header is not replaced',e.headers['x-nf-client-connection-ip'],'1.1.1.1');
  s.eq('a real host header is not replaced',e.headers.host,'other.test');
  s.eq('no query is {}',JSON.stringify(e.queryStringParameters),'{}');
  s.eq('no body is null',e.body,null);
  e=await event(U,{method:'POST',body:Buffer.from('\ufeffسلام\t1\r\n','utf8')});
  s.eq('UTF-8 without a content type stays text, BOM and CRLF kept',e.body+'|'+e.isBase64Encoded,'\ufeffسلام\t1\r\n|false');
  const bin=Buffer.from([0,255,254,128,65]);
  e=await event(U,{method:'POST',headers:{'content-type':'text/plain'},body:bin});
  s.ok('bytes that are not UTF-8 arrive as base64, exact',e.isBase64Encoded===true&&Buffer.from(e.body,'base64').equals(bin));

  let r=await answer(undefined);
  s.eq('a job that returns nothing is a success (no retry)',r.status,204);
  r=await answer({statusCode:200});
  s.eq('no body','200|'+await r.text(),r.status+'|');
  for(const st of [204,304]){r=await answer({statusCode:st,headers:{'X-A':'1'},body:''});s.eq(st+' with an empty body',r.status+'|'+r.body+'|'+r.headers.get('x-a'),st+'|null|1');}
  r=await answer({statusCode:302,headers:{Location:'https://a.test/x',N:5,U:undefined},body:''});
  s.eq('redirect',r.status+' '+r.headers.get('location')+' '+r.headers.get('n')+' '+r.headers.has('u'),'302 https://a.test/x 5 false');
  r=await answer({statusCode:200,headers:{'Content-Type':'application/json','set-cookie':'z=0'},multiValueHeaders:{'Set-Cookie':['a=1; Expires=Thu, 01 Jan 1970 00:00:00 GMT','b=2']},body:'{"س":1}'});
  s.eq('several cookies stay separate',JSON.stringify(r.headers.getSetCookie()),JSON.stringify(['a=1; Expires=Thu, 01 Jan 1970 00:00:00 GMT','b=2']));
  s.eq('content type and body',r.headers.get('content-type')+await r.text(),'application/json{"س":1}');
  r=await answer({statusCode:200,isBase64Encoded:true,headers:{'content-type':'application/pdf'},body:bin.toString('base64')});
  s.ok('base64 body is sent as bytes',Buffer.from(await r.arrayBuffer()).equals(bin));
  let threw='';try{await modern({},async()=>{throw new Error('boom');})(new Request(U),{});}catch(x){threw=x.message;}
  s.eq('a throw still throws, so the platform retries a background job',threw,'boom');
  const m={};const h=()=>{};modern(m,h);
  s.ok('require(file).handler is the untouched handler',m.handler===h);

  s.section('M4 the attendance clock');
  const Module=require('module'),orig=Module._load,writes=[];
  let clock;
  const ref=p=>({set:async v=>{writes.push([p,v]);},update:async v=>{writes.push([p,v]);}});
  const admin={apps:[],initializeApp(){},credential:{cert:x=>x},database:()=>({ref})};
  const file=require.resolve('../netlify/functions/iclock.js');
  delete require.cache[file];
  Module._load=function(n){return n==='firebase-admin'?admin:orig.apply(this,arguments);};
  try{clock=require(file);}finally{Module._load=orig;delete require.cache[file];}
  const saved=process.env.FIREBASE_SERVICE_ACCOUNT;process.env.FIREBASE_SERVICE_ACCOUNT='{}';
  try{
    const call=async(p,init)=>{const x=await clock.default(new Request('https://site.test/iclock/'+p,init),{});return x.status+'|'+x.headers.get('content-type')+'|'+await x.text();};
    const P='200|text/plain;charset=utf-8|';
    s.eq('handshake',await call('cdata?SN=ABC123&options=all'),P+'GET OPTION FROM: ABC123\nStamp=9999\nOpStamp=9999\nErrorDelay=30\nDelay=30\nTransTimes=00:00;23:59\nTransInterval=1\nTransFlag=1111000000\nTimeZone=5\nRealtime=1\nEncrypt=0\n');
    s.eq('command poll',await call('getrequest?SN=ABC123'),P+'OK');
    // netlify.toml rewrites /iclock/* to the function; Netlify does not document which of the two addresses Request.url holds
    const x=await clock.default(new Request('https://site.test/.netlify/functions/iclock/getrequest?SN=ABC123'),{});
    s.eq('command poll, by the function address',x.status+'|'+x.headers.get('content-type')+'|'+await x.text(),P+'OK');
    s.eq('other table',await call('cdata?SN=A&table=OPERLOG',{method:'POST',body:'OPLOG 4'}),P+'OK');
    for(const ct of ['text/plain','application/octet-stream','application/push;charset=UTF-8']){
      writes.length=0;
      s.eq('two punches, '+ct,await call('cdata?SN=A&table=ATTLOG&Stamp=9999',{method:'POST',headers:{'content-type':ct},body:'7\t2026-01-02 09:00:00\t0\t1\r\n8\t2026-01-02 18:00:00\t1\t1\r\n'}),P+'OK: 2');
      s.eq('written where they were before, '+ct,writes.map(w=>w[0]+(w[1].type?'='+w[1].type:'')).join(' '),'attendance/2026-01-02/7/2026-01-02-09-00-00=in attendance/2026-01-02/8/2026-01-02-18-00-00=out attendance/_meta');
    }
  }finally{if(saved===undefined)delete process.env.FIREBASE_SERVICE_ACCOUNT;else process.env.FIREBASE_SERVICE_ACCOUNT=saved;}
  return s;
};

'use strict';
/* firestore.rules uses short helper calls (rqd(), rsd(), rtk(), rqg/rsg, kOnly/kAll, dk, strB, nearMs) to stay under the
   compiled-size cap. Tests that assert on the literal expressions read the rules through this expander, which turns every
   helper call back into the long form it stands for, so those assertions are unchanged.
   19 Dec 2026: the live text also folds repeated checks into strM / intB / numB / kEq / dko / qin / ruid (to pay for Denim under the
   256,000 B compiled cap); they are expanded here too, by a balanced-parenthesis scan so list arguments survive. */
function callArgs(src,at){ // src[at] is the '(' of a call; returns {args:[...], end:index after ')'} or null
  let depth=0,start=at+1,args=[],q=null;
  for(let i=at;i<src.length;i++){
    const c=src[i];
    if(q){ if(c==='\\')i++; else if(c===q)q=null; continue; }
    if(c==="'"||c==='"'){q=c;continue;}
    if(c==='('||c==='['||c==='{')depth++;
    else if(c===')'||c===']'||c==='}'){depth--; if(depth===0){const a=src.slice(start,i).trim(); if(a!==''||args.length)args.push(a); return {args,end:i+1};}}
    else if(c===','&&depth===1){args.push(src.slice(start,i).trim());start=i+1;}
  }
  return null;
}
const FOLDED={
  strM:(a)=>a[0]+' is string && '+a[0]+'.size() <= '+a[1],
  intB:(a)=>a[0]+' is int && '+a[0]+' >= '+a[1]+' && '+a[0]+' <= '+a[2],
  numB:(a)=>a[0]+' is number && '+a[0]+' >= '+a[1]+' && '+a[0]+' <= '+a[2],
  kEq:(a)=>a[0]+'.keys().hasOnly('+a[1]+')\n&& '+a[0]+'.keys().hasAll('+a[1]+')',
  dko:(a)=>'dk(rqd(), rsd()).hasOnly('+a[0]+')',
  qin:()=>'isQaRead() || signedIn()',
  qom:()=>'isQaRead() || isOM()',                 /* 20 Dec 2026 (leave rules v2, live 9c24dd5c): the helpers Ammar added */
  qdn:()=>'isQaRead() || isDenimReader()',
  ruid:()=>'request.auth.uid',
  /* Rules diet (Dec 2026, docs/claude/rules-and-credentials.md): sp('a,b') is the list ['a','b'] (a helper over String.split), and the
     helpers below are each exactly the one expression written here (the definitions in firestore.rules say the same). */
  sp:(a)=>'['+a[0].slice(1,-1).split(',').map(x=>"'"+x+"'").join(',')+']',
  nul:(a)=>a[0]+'.get('+a[1]+', null) == null',
  rqNul:(a)=>'rqg('+a[0]+', null) == null',
  rqNum:(a)=>'rqg('+a[0]+', null) is number',
  gInt:(a)=>a[0]+'.get('+a[1]+', null) is int',
  gNum:(a)=>a[0]+'.get('+a[1]+', null) is number',
  szB:(a)=>a[0]+'.size() >= '+a[1]+' && '+a[0]+'.size() <= '+a[2],
  dkOnly:(a)=>'dk('+a[0]+', '+a[1]+').hasOnly('+a[2]+')',
  rqOnly:(a)=>'kOnly(rqd(), '+a[0]+')',
  revInc:(a)=>a[0]+'.rev == '+a[1]+'.rev + 1',
  stIn:(a)=>a[0]+'.status in '+a[1],
  signedEmailIn:(a)=>'signedIn() && userEmail() in '+a[0],
  emUser:()=>"userEmail().split('@')[0]",
  rqVoid:()=>"rqd().status == 'void'",
  lsM:(a)=>a[0]+' is list && '+a[0]+'.size() <= '+a[1],
  dateStr:(a)=>a[0]+" is string && "+a[0]+".matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')"
};
function expandFolded(src){
  const re=new RegExp('(?<![\\w.])(?<!function )('+Object.keys(FOLDED).join('|')+')\\(','g');
  let out='',last=0,m;
  while((m=re.exec(src))){
    const call=callArgs(src,m.index+m[1].length-0+0);
    if(!call)continue;
    out+=src.slice(last,m.index)+FOLDED[m[1]](call.args.map(expandFolded));
    last=call.end; re.lastIndex=call.end;
  }
  return out+src.slice(last);
}
/* The live text is published with leading whitespace trimmed (the crude strip), and the repo file is that text byte-exact, so the
   tests' block regexes that end a block at a 4-space `}` find nothing. Put the indentation back by brace depth (service 0, match
   /databases 2, each collection block 4, as the commented file had it). Only for a file with no indented line at all. */
function reindent(src){
  if(/^[ \t]/m.test(src))return src;
  let depth=0;
  return src.split('\n').map(l=>{
    if(l==='')return l;
    const t=l.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\/\/.*$/g,'');
    const opens=(t.match(/[{(\[]/g)||[]).length,closes=(t.match(/[})\]]/g)||[]).length;
    const lead=(t.match(/^[})\]]+/)||[''])[0].length;
    const d=Math.max(0,depth-lead);
    depth=Math.max(0,depth+opens-closes);
    return ' '.repeat(d*2+(/^(&&|\|\|)/.test(l)?2:0))+l;   // a continuation line sat two spaces in from its statement
  }).join('\n');
}
/* 19 Dec 2026: to pay for Denim under the compiled cap the live text dropped `allow ...: if false;` lines (default deny already
   refuses the same operations). Many text guards pin those lines ("delete is refused for everyone"). Put each dropped line back,
   from tests/fixtures/rules-dropped-denies.json (the lines the compaction removed, per match block), but ONLY when no allow in
   that block of the file grants any operation the line denies. So a guard still fails if someone adds a grant to that operation. */
const OPS={read:['get','list'],write:['create','update','delete']};
const opsOf=a=>{const m=/^allow\s+([^:]+):/.exec(a);const r=new Set();if(m)m[1].split(',').map(x=>x.trim()).forEach(o=>(OPS[o]||[o]).forEach(x=>r.add(x)));return r;};
let DROPPED=null;
function restoreDenies(src){
  if(DROPPED===null){try{DROPPED=JSON.parse(require('fs').readFileSync(require('path').join(__dirname,'fixtures','rules-dropped-denies.json'),'utf8'));}catch(e){DROPPED={};}}
  const stack=[],allows={},out=[];let lastEnd=0;
  for(const l of src.split('\n')){
    const t=l.trim();
    if(t.startsWith('//')||t===''){out.push(l);continue;}
    const m=/^match\s+(\S+)\s*\{$/.exec(t);
    if(m){stack.push(m[1]);allows[stack.join('|')]=[];
      // the commented file wrapped each top-level collection block in `// <path>` ... `// END <collection>` marker lines that some text guards slice on
      // (the helper functions written just before a block belonged to it, so the marker goes right after the previous block's end)
      if(stack.length===3&&stack[0]==='#svc')out.splice(Math.min(lastEnd,out.length),0,'// '+m[1].replace(/^\//,''));
      if(stack.length===2)lastEnd=out.length+1;
      out.push(l);continue;}
    if(/^service\s/.test(t)){stack.push('#svc');out.push(l);continue;}
    const fnDepth=stack.filter(x=>x==='#fn').length;
    if(t.startsWith('allow ')&&stack.length&&fnDepth===0)allows[stack.join('|')].push(t);
    const o=(t.match(/\{/g)||[]).length-(t.match(/\}/g)||[]).length;
    if(o<0&&t==='}'&&stack.length&&stack[stack.length-1]!=='#fn'){
      const key=stack.join('|'),drop=DROPPED[key];
      if(drop){const have=new Set();(allows[key]||[]).forEach(a=>opsOf(a).forEach(x=>have.add(x)));
        drop.forEach(d=>{if(![...opsOf(d)].some(x=>have.has(x)))out.push(d);});}
    }
    out.push(l);
    if(o<0&&t==='}'&&stack.length===3&&stack[0]==='#svc'&&stack[2]!=='#fn'){out.push('// END '+stack[2].replace(/^\//,'').split('/')[0]);lastEnd=out.length;}
    if(o>0)for(let i=0;i<o;i++)stack.push('#fn');
    else if(o<0)for(let i=0;i<-o;i++)stack.pop();
  }
  return out.join('\n');
}
const SENTINEL='// [rules-expand applied]\n';
module.exports=function expandRules(src){
  if(src.startsWith(SENTINEL))return src;   // run.js expands on read and some tests expand again: stay idempotent
  src=SENTINEL+reindent(restoreDenies(expandFolded(src)));
  const X='([A-Za-z_]\\w*(?:\\(\\))?(?:\\.[A-Za-z_]\\w*)*|(?:[A-Za-z_]\\w*\\.get|rqg|rsg)\\(\'\\w+\', (?:\'\'|null|0)\\))';
  return src
    .replace(new RegExp('strB\\('+X+', (\\d+), (\\d+)\\)','g'),(m,x,a,b)=>x+' is string'+(a==='0'?'':' && '+x+'.size() >= '+a)+' && '+x+'.size() <= '+b)
    .replace(new RegExp('nearMs\\('+X+', (\\d+)\\)','g'),(m,x,n)=>'math.abs('+x+' - request.time.toMillis()) <= '+n)
    .replace(new RegExp('kOnly\\('+X+', ','g'),(m,x)=>x+'.keys().hasOnly(')
    .replace(new RegExp('kAll\\('+X+', ','g'),(m,x)=>x+'.keys().hasAll(')
    .replace(new RegExp('dk\\('+X+', '+X+'\\)','g'),(m,a,b)=>a+'.diff('+b+').affectedKeys()')
    .replace(/\brqg\(/g,'rqd().get(').replace(/\brsg\(/g,'rsd().get(')
    .replace(/\brqd\(\)/g,'request.resource.data').replace(/\brsd\(\)/g,'resource.data').replace(/\brtk\(\)/g,'request.auth.token');
};

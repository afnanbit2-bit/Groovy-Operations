// tier A: all-string list literals (>=2 items, simple charset) -> sp('a,b,c'); adds helper sp. Emits a JSON log of every conversion.
// usage: node tierA.js in out log.json [--no-helper]      env LONG=8: only lists of 8 or more items, and none with an e-mail address (who-may-do-it lists stay as they are)
const fs=require('fs');const [inp,out,logf,flag]=process.argv.slice(2);let s=fs.readFileSync(inp,'utf8');
const conv=[],LONG=Number(process.env.LONG)||0;const re=/\[\s*'[^'\n]*'(?:\s*,\s*'[^'\n]*')*\s*,?\s*\]/g;
// skip anything on a // comment line
let nskip=0;
s=s.replace(re,(m,off,whole)=>{const ls=whole.lastIndexOf('\n',off-1)+1;const before=whole.slice(ls,off);if(before.includes('//')){nskip++;return m;}
  const it=[...m.matchAll(/'([^'\n]*)'/g)].map(x=>x[1]);
  if(it.length<2||!it.every(x=>/^[A-Za-z0-9_@.\- ]+$/.test(x))||/', '/.test(m))return m;   // lists written with ", " stay literal: unit tests match their exact text
  if(LONG&&(it.length<LONG||m.includes('@')))return m;
  conv.push({orig:m,items:it});return "sp('"+it.join(',')+"')";});
console.log('skipped (in comment)',nskip);
if(flag!=='--no-helper'){ // insert helper after the first "match /databases/{database}/documents {" line
  const marker=/^(\s*)match \/databases\/\{database\}\/documents \{\s*$/m; if(!marker.test(s))throw new Error('marker');
  s=s.replace(marker,(m,ind)=>m+'\n'+ind+'function sp(s) { return s.split(\',\'); }'); }
fs.writeFileSync(out,s);fs.writeFileSync(logf,JSON.stringify(conv,null,0));
console.log('converted lists',conv.length,'items',conv.reduce((a,c)=>a+c.items.length,0));

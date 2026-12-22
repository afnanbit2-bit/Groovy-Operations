const {parse}=require('./parse'); const E=require('./expr'); const fs=require('fs');
function load(file){ const src=fs.readFileSync(file,'utf8'); const root=parse(src); const doc=root.kids[0];
  const fnNodes=[]; const matches=[]; // all fns and matches
  (function walk(node,pathAcc,scopeNode){ for(const k of node.kids){ if(k.t==='fn'){ k.scope=node; fnNodes.push(k);} else if(k.t==='match'){ k.fullPath=pathAcc+k.path; k.scopeParent=node; matches.push(k); walk(k,k.fullPath,k); } } })(doc,'',doc);
  doc.fullPath=''; 
  const names=new Map(); for(const f of fnNodes){ if(names.has(f.name)) throw new Error('duplicate fn '+f.name); names.set(f.name,f); }
  const fns=new Map(); for(const f of fnNodes){ const b=E.parseBody(f.body); fns.set(f.name,{params:f.params,lets:b.lets,ret:b.ret,node:f}); }
  return {src,root,doc,fnNodes,matches,fns,names}; }
function allowsOf(m){ return m.kids.filter(k=>k.t==='allow'); }
module.exports={load,allowsOf};

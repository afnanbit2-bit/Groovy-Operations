// parse firestore.rules into a tree with spans. usage: require('./parse').parse(text)
function parse(src){
  const n=src.length; let i=0;
  function skipWs(){ for(;;){ while(i<n&&/\s/.test(src[i]))i++; if(src[i]==='/'&&src[i+1]==='/'){ while(i<n&&src[i]!=='\n')i++; } else break; } }
  // scan to matching close brace from just after '{'; returns index of '}' ; honours strings/comments
  function matchBrace(j){ let d=1; while(j<n){ const c=src[j];
      if(c==='/'&&src[j+1]==='/'){ while(j<n&&src[j]!=='\n')j++; continue; }
      if(c==="'"||c==='"'){ const q=c; j++; while(j<n&&src[j]!==q){ if(src[j]==='\\')j++; j++; } j++; continue; }
      if(c==='{')d++; else if(c==='}'){ d--; if(d===0)return j; } j++; }
    throw new Error('unbalanced'); }
  function scanStmtEnd(j){ // to ';' at depth 0 w/ strings
    let d=0; while(j<n){ const c=src[j];
      if(c==='/'&&src[j+1]==='/'){ while(j<n&&src[j]!=='\n')j++; continue; }
      if(c==="'"||c==='"'){ const q=c; j++; while(j<n&&src[j]!==q){ if(src[j]==='\\')j++; j++; } j++; continue; }
      if(c==='('||c==='['||c==='{')d++; else if(c===')'||c===']'||c==='}')d--; else if(c===';'&&d===0)return j; j++; }
    throw new Error('no ;'); }
  function block(start,end,parent){ // parse children in src[start,end)
    const kids=[]; i=start;
    for(;;){ skipWs(); if(i>=end)break;
      const st=i;
      if(src.startsWith('function',i)&&/\s/.test(src[i+8])){
        const m=/^function\s+(\w+)\s*\(([^)]*)\)\s*\{/.exec(src.slice(i,i+400)); if(!m)throw new Error('fn parse @'+i);
        const bo=i+m[0].length-1; const bc=matchBrace(bo+1);
        kids.push({t:'fn',name:m[1],params:m[2].split(',').map(s=>s.trim()).filter(Boolean),start:st,end:bc+1,body:src.slice(bo+1,bc),parent}); i=bc+1;
      } else if(src.startsWith('match',i)&&/\s/.test(src[i+5])){
        const mm=/^match\s+(\S+)\s*\{/.exec(src.slice(i,i+300)); const path=mm[1]; const bo=i+mm[0].length-1; const bc=matchBrace(bo+1);
        const node={t:'match',path,start:st,end:bc+1,bodyStart:bo+1,bodyEnd:bc,parent,kids:null};
        node.kids=block(bo+1,bc,node); kids.push(node); i=bc+1;
      } else if(src.startsWith('allow',i)){
        const e=scanStmtEnd(i); const txt=src.slice(i,e+1); const m=/^allow\s+([\w,\s]+?)\s*(?::\s*if\s+([\s\S]*))?;$/.exec(txt);
        if(!m)throw new Error('allow parse @'+i+' '+txt.slice(0,80));
        kids.push({t:'allow',methods:m[1].split(',').map(s=>s.trim()).sort().join(','),cond:m[2]===undefined?null:m[2],start:st,end:e+1,parent}); i=e+1;
      } else throw new Error('unexpected @'+i+': '+src.slice(i,i+60));
    }
    return kids; }
  // header: rules_version, service {  match /databases/... {
  skipWs(); const sv=src.indexOf('service'); const so=src.indexOf('{',sv); const sc=matchBrace(so+1);
  const root={t:'match',path:'service',start:0,end:n,bodyStart:so+1,bodyEnd:sc,parent:null};
  root.kids=block(so+1,sc,root);
  return root; }
module.exports={parse};

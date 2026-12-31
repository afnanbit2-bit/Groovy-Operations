// Expression parser + canonical printer + inliner for Firestore rules expressions.
function parseExpr(src){
  let i=0; const n=src.length;
  function ws(){ for(;;){ while(i<n&&/\s/.test(src[i]))i++; if(src[i]==='/'&&src[i+1]==='/'){ while(i<n&&src[i]!=='\n')i++; } else break; } }
  function err(m){ throw new Error(m+' @'+i+' in: '+src.slice(Math.max(0,i-40),i+40)); }
  function eat(s){ ws(); if(src.startsWith(s,i)){ i+=s.length; return true;} return false; }
  function peekIs(s){ ws(); return src.startsWith(s,i); }
  function expr(){ const c=or(); ws(); if(src[i]==='?'){ i++; const a=expr(); ws(); if(src[i]!==':')err('expected :'); i++; const b=expr(); return {k:'tern',c,a,b}; } return c; }
  function nary(op,sub){ let first=sub(); const args=[first]; while(true){ ws(); if(src.startsWith(op,i)){ i+=2; args.push(sub()); } else break; }
    if(args.length===1) return first; const flat=[]; for(const a of args){ if(a.k===op) flat.push(...a.args); else flat.push(a);} return {k:op,args:flat}; }
  function or(){ return nary('||',and); }
  function and(){ return nary('&&',rel); }
  function rel(){ let l=add(); for(;;){ ws(); let op=null;
      for(const o of ['==','!=','<=','>=']) if(src.startsWith(o,i)){op=o;break;}
      if(!op&&(src[i]==='<'||src[i]==='>')) op=src[i];
      if(!op&&/^in\b/.test(src.slice(i,i+3))&&!/\w/.test(src[i+2]||'')) op='in';
      if(!op&&/^is\b/.test(src.slice(i,i+3))&&!/\w/.test(src[i+2]||'')) op='is';
      if(!op)break; i+=op.length; const r=add(); l={k:'bin',op,l,r}; } return l; }
  function add(){ let l=mul(); for(;;){ ws(); if(src[i]==='+'||src[i]==='-'){ const op=src[i++]; const r=mul(); l={k:'bin',op,l,r}; } else break;} return l; }
  function mul(){ let l=unary(); for(;;){ ws(); if(src[i]==='*'||src[i]==='/'||src[i]==='%'){ const op=src[i++]; const r=unary(); l={k:'bin',op,l,r}; } else break;} return l; }
  function unary(){ ws(); if(src[i]==='!'&&src[i+1]!=='='){ i++; return {k:'un',op:'!',a:unary()}; } if(src[i]==='-'){ i++; return {k:'un',op:'-',a:unary()}; } return post(); }
  function args(close){ const a=[]; ws(); if(src[i]===close){i++;return a;} for(;;){ a.push(expr()); ws(); if(src[i]===','){i++; ws(); if(src[i]===close){i++;return a;} continue;} if(src[i]===close){i++;return a;} err('args'); } }
  function post(){ let e=primary(); for(;;){ ws();
      if(src[i]==='.'){ i++; ws(); const m=/^\w+/.exec(src.slice(i)); if(!m)err('member'); i+=m[0].length; ws(); if(src[i]==='('){ i++; e={k:'mcall',o:e,name:m[0],args:args(')')}; } else e={k:'mem',o:e,name:m[0]}; }
      else if(src[i]==='['){ i++; const x=expr(); ws(); if(src[i]===':'){ i++; const y=expr(); ws(); i++; e={k:'slice',o:e,a:x,b:y}; } else { if(src[i]!==']')err(']'); i++; e={k:'idx',o:e,x}; } }
      else break; } return e; }
  function str(q){ i++; let s=''; while(i<n&&src[i]!==q){ if(src[i]==='\\'){ s+=src[i]+src[i+1]; i+=2; } else s+=src[i++]; } i++; return {k:'str',v:s}; }
  function pathLit(){ // starts at '/'
    const segs=[]; let cur=''; 
    while(i<n){ const c=src[i];
      if(c==='$'&&src[i+1]==='('){ if(cur){segs.push(cur);cur='';} i+=2; const e=expr(); ws(); if(src[i]!==')')err('path )'); i++; segs.push(e); }
      else if(/[\s),\]};:?&|=!<>+*%]/.test(c)) break; // terminates path
      else { cur+=c; i++; } }
    if(cur)segs.push(cur); return {k:'path',segs}; }
  function primary(){ ws(); const c=src[i];
    if(c==='('){ i++; const e=expr(); ws(); if(src[i]!==')')err(')'); i++; return e; }
    if(c==='['){ i++; return {k:'list',items:args(']')}; }
    if(c==='{'){ i++; const ent=[]; ws(); if(src[i]==='}'){i++; return {k:'map',ent};} for(;;){ const key=expr(); ws(); if(src[i]!==':')err('map :'); i++; const v=expr(); ent.push([key,v]); ws(); if(src[i]===','){i++; ws(); if(src[i]==='}'){i++;break;} continue;} if(src[i]==='}'){i++;break;} err('map'); } return {k:'map',ent}; }
    if(c==="'"||c==='"') return str(c);
    if(c==='/') return pathLit();
    let m=/^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(src.slice(i)); if(m){ i+=m[0].length; return {k:'num',v:m[0]}; }
    m=/^[A-Za-z_]\w*/.exec(src.slice(i)); if(m){ i+=m[0].length; ws(); if(src[i]==='('){ i++; return {k:'call',name:m[0],args:args(')')}; } return {k:'id',name:m[0]}; }
    err('primary'); }
  const e=expr(); ws(); if(i<n) err('trailing'); return e; }
function stripC(s){ let o='',j=0; while(j<s.length){ const c=s[j];
    if(c==='/'&&s[j+1]==='/'){ while(j<s.length&&s[j]!=='\n')j++; continue; }
    if(c==="'"||c==='"'){ o+=c; j++; while(j<s.length&&s[j]!==c){ if(s[j]==='\\'){o+=s[j++];} o+=s[j++]; } o+=s[j++]; continue; }
    o+=c; j++; } return o; }
function parseBody(body){ // let x = e; ... return e;
  const lets=[]; let s=body; 
  // statement splitter respecting strings/brackets
  const stmts=[]; let d=0,st=0,j=0; while(j<s.length){ const c=s[j];
    if(c==='/'&&s[j+1]==='/'){ while(j<s.length&&s[j]!=='\n')j++; continue; }
    if(c==="'"||c==='"'){ j++; while(j<s.length&&s[j]!==c){ if(s[j]==='\\')j++; j++; } j++; continue; }
    if('([{'.includes(c))d++; else if(')]}'.includes(c))d--; else if(c===';'&&d===0){ stmts.push(s.slice(st,j)); st=j+1; } j++; }
  if(stripC(s.slice(st)).trim()) throw new Error('trailing stmt '+s.slice(st));
  let ret=null; for(const raw of stmts){ const t=stripC(raw).trim(); let m;
    if((m=/^let\s+(\w+)\s*=\s*([\s\S]*)$/.exec(t))) lets.push([m[1],parseExpr(m[2])]);
    else if((m=/^return\s+([\s\S]*)$/.exec(t))) ret=parseExpr(m[1]); else throw new Error('stmt '+t.slice(0,60)); }
  return {lets,ret}; }
const PREC={tern:1,'||':2,'&&':3,bin:4,add:5,mul:6,un:7,post:8,atom:9};
function prec(e){ switch(e.k){ case 'tern':return 1; case '||':return 2; case '&&':return 3; case 'bin': return ('+-'.includes(e.op)?5:'*/%'.includes(e.op)?6:4); case 'un':return 7; default:return 9;} }
// a comparison inside a comparison always gets brackets: Google's grammar does not read `a in b == c` from left to right
function print(e){ const P=(x,min)=>{ const s=print(x); return prec(x)<min?'('+s+')':s; };
  switch(e.k){
    case 'tern': return P(e.c,2)+' ? '+P(e.a,1)+' : '+P(e.b,1);
    case '||': case '&&': return e.args.map(a=>P(a,prec(e)+1)).join(' '+e.k+' ');
    case 'bin': { const p=prec(e); return P(e.l,p===4?5:p)+' '+e.op+' '+P(e.r,p+1); }
    case 'un': return e.op+P(e.a,7);
    case 'mem': return P(e.o,9)+'.'+e.name;
    case 'mcall': return P(e.o,9)+'.'+e.name+'('+e.args.map(print).join(', ')+')';
    case 'idx': return P(e.o,9)+'['+print(e.x)+']';
    case 'slice': return P(e.o,9)+'['+print(e.a)+':'+print(e.b)+']';
    case 'call': return e.name+'('+e.args.map(print).join(', ')+')';
    case 'id': return e.name; case 'num': return e.v; case 'str': return "'"+e.v.replace(/\\'/g,"'").replace(/'/g,"\\'")+"'";
    case 'list': return '['+e.items.map(print).join(', ')+']';
    case 'map': return '{'+e.ent.map(([k,v])=>print(k)+': '+print(v)).join(', ')+'}';
    case 'path': return e.segs.map(s=>typeof s==='string'?s:'$('+print(s)+')').join('');
  } throw new Error('print '+e.k); }
function mk(k,props){ return Object.assign({k},props); }
function flat(op,args){ const f=[]; for(const a of args){ if(a.k===op)f.push(...a.args); else f.push(a);} return f.length===1?f[0]:{k:op,args:f}; }
// map over children
function mapKids(e,f){ switch(e.k){
  case 'tern': return {k:'tern',c:f(e.c),a:f(e.a),b:f(e.b)};
  case '||': case '&&': return flat(e.k,e.args.map(f));
  case 'bin': return {k:'bin',op:e.op,l:f(e.l),r:e.op==='is'?e.r:f(e.r)};
  case 'un': return {k:'un',op:e.op,a:f(e.a)};
  case 'mem': return {k:'mem',o:f(e.o),name:e.name};
  case 'mcall': return {k:'mcall',o:f(e.o),name:e.name,args:e.args.map(f)};
  case 'idx': return {k:'idx',o:f(e.o),x:f(e.x)};
  case 'slice': return {k:'slice',o:f(e.o),a:f(e.a),b:f(e.b)};
  case 'call': return {k:'call',name:e.name,args:e.args.map(f)};
  case 'list': return {k:'list',items:e.items.map(f)};
  case 'map': return {k:'map',ent:e.ent.map(([a,b])=>[f(a),f(b)])};
  case 'path': return {k:'path',segs:e.segs.map(s=>typeof s==='string'?s:f(s))};
  default: return e; } }
// inliner: fns = Map name -> {params, lets, ret}; returns expanded AST
function makeInliner(fns){ const cache=new Map();
  function expand(e,env,depth){ if(depth>60)throw new Error('recursion');
    if(e.k==='id'){ return env&&Object.prototype.hasOwnProperty.call(env,e.name)?env[e.name]:e; }
    if(e.k==='call'){ const args=e.args.map(a=>expand(a,env,depth)); const f=fns.get(e.name);
      if(!f) return {k:'call',name:e.name,args}; // builtin
      if(f.params.length!==args.length)throw new Error('arity '+e.name);
      const penv={}; f.params.forEach((p,j)=>penv[p]=args[j]);
      let cur=penv; for(const [nm,le] of f.lets){ const v=expand(le,cur,depth+1); cur=Object.assign({},cur,{[nm]:v}); }
      return expand(f.ret,cur,depth+1); }
    return mapKids(e,x=>expand(x,env,depth)); }
  return {expand:(e)=>expand(e,null,0)}; }
// size of AST in printed bytes
module.exports={parseExpr,parseBody,print,makeInliner,mapKids};

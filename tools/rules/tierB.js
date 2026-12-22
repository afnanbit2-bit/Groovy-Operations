// tier B: pure helper extraction. Each rewrite replaces a textual pattern by a call to a new service-scope helper whose body IS that pattern.
// usage: node tierB.js in out report.json   (applies only outside hexit* functions and outside the new helpers themselves)
const fs=require('fs');const [inp,outf,rep]=process.argv.slice(2);const src=fs.readFileSync(inp,'utf8');const lines=src.split('\n');
const ID='[A-Za-z_]\\w*';const CH=ID+'(?:\\.\\w+)*';const CALLCH=ID+'(?:\\(\\))?(?:\\.\\w+)*';
// balanced-arg reader: s[i] is just after '(' ; returns index of matching ')'
function close(s,i){let d=1,q=null;for(;i<s.length;i++){const c=s[i];if(q){if(c===q)q=null;continue;}if(c==="'"||c==='"'){q=c;continue;}if('([{'.includes(c))d++;else if(')]}'.includes(c)){d--;if(d===0)return i;}}return -1;}
const H=[]; // helpers in order: {name,def,count}
const OFF=new Set((process.env.OFF||'').split(',').filter(Boolean));
function helper(name,def){H.push({name,def,count:0,off:OFF.has(name)});return H[H.length-1];}
const hNul=helper('nul',"function nul(d, k) { return d.get(k, null) == null; }");
const hRqNul=helper('rqNul',"function rqNul(k) { return rqg(k, null) == null; }");
const hRqNum=helper('rqNum',"function rqNum(k) { return rqg(k, null) is number; }");
const hGInt=helper('gInt',"function gInt(d, k) { return d.get(k, null) is int; }");
const hGNum=helper('gNum',"function gNum(d, k) { return d.get(k, null) is number; }");
const hSzB=helper('szB',"function szB(v, lo, hi) { return v.size() >= lo && v.size() <= hi; }");
const hDkOnly=helper('dkOnly',"function dkOnly(a, b, l) { return dk(a, b).hasOnly(l); }");
const hRqOnly=helper('rqOnly',"function rqOnly(l) { return kOnly(rqd(), l); }");
const hRevInc=helper('revInc',"function revInc(d, r) { return d.rev == r.rev + 1; }");
const hStIn=helper('stIn',"function stIn(r, l) { return r.status in l; }");
const hSignedIn=helper('signedEmailIn',"function signedEmailIn(l) { return signedIn() && userEmail() in l; }");
const hEmUser=helper('emUser',"function emUser() { return userEmail().split('@')[0]; }");
const hRqVoid=helper('rqVoid',"function rqVoid() { return rqd().status == 'void'; }");
const hRsActive=helper('rsActive',"function rsActive() { return rsd().status == 'active'; }");
const hLocked=helper('lockedByMe',"function lockedByMe(d) { return d.get('lockedBy', null) == ruid(); }");
const hLsM=helper('lsM',"function lsM(v, hi) { return v is list && v.size() <= hi; }");
const hWhOrd=helper('whOrdStr',"function whOrdStr(v) { return v is string && v.matches('^[A-Z0-9][A-Z0-9._-]{1,39}$'); }");
const hDateStr=helper('dateStr',"function dateStr(v) { return v is string && v.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$'); }");
function rewrite(l){
  // simple regex patterns
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CH+')\\.get\\(\'(\\w+)\', null\\) == null','g'),(m,x,k)=>{if(/^(request|resource)\b/.test(x)&&false)return m;hNul.count++;return "nul("+x+", '"+k+"')";});
  l=l.replace(/\brqg\('(\w+)', null\) == null/g,(m,k)=>{if(hRqNul.off)return m;hRqNul.count++;return "rqNul('"+k+"')";});
  l=l.replace(/\brqg\('(\w+)', null\) is number/g,(m,k)=>{if(hRqNum.off)return m;hRqNum.count++;return "rqNum('"+k+"')";});
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CH+')\\.get\\(\'(\\w+)\', null\\) is (int|number)\\b','g'),(m,x,k,t)=>{const hh=(t==='int'?hGInt:hGNum);if(hh.off)return m;hh.count++;return (t==='int'?'gInt':'gNum')+"("+x+", '"+k+"')";});
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CH+')\\.size\\(\\) >= (\\d+) && \\1\\.size\\(\\) <= (\\d+)\\b','g'),(m,x,lo,hi)=>{if(hSzB.off)return m;hSzB.count++;return "szB("+x+", "+lo+", "+hi+")";});
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CALLCH+')\\.rev == ('+CALLCH+')\\.rev \\+ 1\\b','g'),(m,a,b)=>{if(hRevInc.off)return m;hRevInc.count++;return "revInc("+a+", "+b+")";});
  l=l.replace(/\brqd\(\)\.status == 'void'/g,(m)=>{if(hRqVoid.off)return m;hRqVoid.count++;return 'rqVoid()';});
  l=l.replace(/\brsd\(\)\.status == 'active'/g,(m)=>{if(hRsActive.off)return m;hRsActive.count++;return 'rsActive()';});
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CH+')\\.get\\(\'lockedBy\', null\\) == ruid\\(\\)','g'),(m,x)=>{if(hLocked.off)return m;hLocked.count++;return 'lockedByMe('+x+')';});
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CH+') is list && \\1\\.size\\(\\) <= (\\d+)\\b','g'),(m,x,n)=>{if(hLsM.off)return m;hLsM.count++;return 'lsM('+x+', '+n+')';});
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CH+') is string && \\1\\.matches\\(\'\\^\\[A-Z0-9\\]\\[A-Z0-9\\._-\\]\\{1,39\\}\\$\'\\)','g'),(m,x)=>{if(hWhOrd.off)return m;hWhOrd.count++;return 'whOrdStr('+x+')';});
  l=l.replace(new RegExp('\\buserEmail\\(\\)\\.split\\(\'@\'\\)\\[0\\]','g'),(m)=>{if(hEmUser.off)return m;hEmUser.count++;return "emUser()";});
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CH+') is string && \\1\\.matches\\(\'\\^\\[0-9\\]\\{4\\}-\\[0-9\\]\\{2\\}-\\[0-9\\]\\{2\\}\\$\'\\)','g'),(m,x)=>{if(hDateStr.off)return m;hDateStr.count++;return "dateStr("+x+")";});
  // balanced patterns
  const bal=(pre,fn)=>{let o='',i=0;for(;;){const j=l.indexOf(pre,i);if(j<0){o+=l.slice(i);break;}if(j>0&&/[\w.]/.test(l[j-1])){o+=l.slice(i,j+pre.length);i=j+pre.length;continue;}const r=fn(j+pre.length);if(!r){o+=l.slice(i,j+pre.length);i=j+pre.length;continue;}o+=l.slice(i,j)+r.text;i=r.end;}l=o;};
  bal('dk(',(p)=>{const m=new RegExp('^('+CALLCH+'), ('+CALLCH+')\\)\\.hasOnly\\(').exec(l.slice(p));if(!m)return null;const a=p+m[0].length;const c=close(l,a);if(c<0)return null;if(hDkOnly.off)return null;hDkOnly.count++;return {text:'dkOnly('+m[1]+', '+m[2]+', '+l.slice(a,c)+')',end:c+1};});
  bal('kOnly(',(p)=>{if(!l.startsWith('rqd(), ',p))return null;const a=p+7;const c=close(l,p);if(c<0)return null;if(hRqOnly.off)return null;hRqOnly.count++;return {text:'rqOnly('+l.slice(a,c)+')',end:c+1};});
  bal('signedIn() && userEmail() in ',(p)=>{ // list arg: sp('..') or [..]
    let m=/^sp\('[^'\n]*'\)/.exec(l.slice(p)); if(m){if(hSignedIn.off)return null;hSignedIn.count++;return {text:'signedEmailIn('+m[0]+')',end:p+m[0].length};}
    if(l[p]==='['){const c=close(l,p+1);if(c<0||hSignedIn.off)return null;hSignedIn.count++;return {text:'signedEmailIn('+l.slice(p,c+1)+')',end:c+1};}return null;});
  // status in <list>   (list = sp('..') or [..] literal)
  l=l.replace(new RegExp('(?<![\\w.)\\]$])('+CH+')\\.status in (sp\\(\'[^\'\\n]*\'\\)|\\[[^\\]\\n]*\\])','g'),(m,x,L)=>{if(hStIn.off)return m;hStIn.count++;return 'stIn('+x+', '+L+')';});
  return l;}
const out=[];let cur=null;let inHelperDef=false;
for(const ln of lines){const fm=/^function (\w+)\(/.exec(ln);if(fm)cur=fm[1];else if(/^match /.test(ln))cur=null;
  if(cur&&/^hexit/.test(cur)&&fm!==null||(cur&&/^hexit/.test(cur))){out.push(ln);continue;}
  out.push(rewrite(ln));}
// drop helpers that were not used (or not worth it) later; here: insert all used helpers after the sp helper or after the documents match line
let s=out.join('\n');
const used=H.filter(h=>h.count>0);
const ins=used.map(h=>h.def).join('\n');
const mk=/^function sp\(s\) \{ return s\.split\(','\); \}$/m;
if(mk.test(s))s=s.replace(mk,m=>m+'\n'+ins);else s=s.replace(/^(\s*)match \/databases\/\{database\}\/documents \{\s*$/m,m=>m+'\n'+ins);
fs.writeFileSync(outf,s);
fs.writeFileSync(rep,JSON.stringify(H.map(h=>({name:h.name,count:h.count})),null,1));
console.log(H.map(h=>h.name+':'+h.count).join(' '));

/* ─────────────────────────────────────────────────────────────────────────
   Name guard: no NEW login or person's name hard-coded in code.
   `node tests/run.js name-guard`          the check (also in the full run and CI)
   `node tests/name-guard.test.js --list`   every hit today, file:line name (how)
   `node tests/name-guard.test.js --shrink` lower or drop allow-list entries; it can never add or raise one

   Access should follow what a person does, not who they are. The names already in the code are counted in
   tests/name-guard-allow.json; this suite fails when a file holds MORE than its count (a new one) and also when it
   holds FEWER (one was retired: take it off the list in the same change), so the list only ever gets shorter.

   SCANNED  firestore.rules, firestore.hrm.rules, js/, netlify/, hrm-portal/src/ (every file but css and pictures).
   NAMES    every `u` in USER_DEFS (js/auth.js), the test login included; a person's display name where it differs from
            the login (full, and its first word); EXTRA below; every name still in the allow-list, so taking a login
            out of USER_DEFS does not hide what is left of it. The outside addresses in USER_DEFS count as their login.
            NAME_GUARD_EXTRA=a,b,c adds more names for one run on your own computer. It is for names that are not in
            this public repository: never write such a name in a file, a commit or a CI setting.
   A HIT    comments are removed first, upper and lower case are the same, then one of the names as:
              quoted   a whole string in ' " or ` (also escaped, as &quot;, or inside a longer string such as an
                       onclick), or a string that is nothing but such names: 'a,b'
              address  name@ anywhere, or an outside address from USER_DEFS
              joined   a string put together with + from plain pieces: 'na'+'me'
              regex    a whole word in a regular expression
              word     a bare word of code: an object key, x.name, a variable. In a .vue template: the same, in {{ }}
                       and in v- : @ # attributes
            In the two rules files every whole word outside a comment is a hit.
            One exception, a login that is also a money column: WORD_IS_A_COLUMN below.
            The kind of use (gate, bell, default, label) is NOT judged: a name is a hit wherever it is code.
   NOT      a name inside a sentence or label ("Ask the store, Name"), or as part of a longer word (name_id, nameList).

   CANNOT CATCH, so read the diff as well:
     - one name moved from one check to another in the same file, or one taken out and one put in: only counts are kept;
     - a person reached some other way: an employee id, an index into USER_DEFS, a job title, startsWith('na'), a name
       from Firestore or an environment variable, letters built at run time or written as escapes (\x61), pieces joined
       with variables, extra brackets, .concat() or [].join();
     - code inside a string that uses the name as a bare word (onclick="x.name"): only its quoted names are seen;
     - a person who is not on the name list. Someone who signed up is not in USER_DEFS, and an outside address stops being
       looked for once it is taken out of USER_DEFS;
     - files outside the list above (ui-kit/, index.html, database.rules.json, scripts/, tests/).
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {suite,ROOT}=require('./harness');

const ALLOW_FILE=path.join(__dirname,'name-guard-allow.json');
const AREAS=['firestore.rules','firestore.hrm.rules','js','netlify','hrm-portal/src'];
const SKIP_EXT=/\.(css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf)$/i;
const SECTIONS=['nameTables','inCode'];
// Names the code uses that are not a USER_DEFS login. Only names this repository's code already holds.
const EXTRA=['fawad','shahmeer'];
// Display names in USER_DEFS that name a desk, not a person: everyday words that would hit everywhere.
// 'qc' and 'packing' (1 Jan 2027): the display names of the two shared QC-flow station logins ("QC Team", "Packing Team") name a desk. Their LOGINS (qcteam, packing) are still counted names, in the allow-list.
const NOT_A_PERSON=['accounts','restock','qc','packing'];
// One login is also the name of a money column (the partner's share) in these two files. There its bare word is arithmetic
// and is not counted; in quotes, as an address or in a regex it still is.
const WORD_IS_A_COLUMN={babar:['js/project-denim.js','js/pdv2-ledger.js']};

const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const posix=p=>p.split(path.sep).join('/').split('\\').join('/');
const byText=(a,b)=>a<b?-1:a>b?1:0;   // not localeCompare: the same order on every computer

/* ── Comment remover ──────────────────────────────────────────────────────
   Finds where comments, strings and regular expressions are. It must never take code for a comment (that would hide a
   hit), so anything it cannot follow (a string, comment or regex with no end) throws, and the suite fails. */
const KEYWORD_BEFORE_REGEX=/^(return|typeof|case|in|of|delete|void|throw|new|else|do|instanceof|await|yield)$/;
const WORD=/[\w$\u0080-\uffff]/;
function lexJs(src,from,to,out,rules){
  const fail=(why,at)=>{throw new Error(why+' (line '+src.slice(0,at).split('\n').length+')');};
  const parens=[],braces=[];
  let i=from,value=false,word='';          // value: the last token ends a value, so a / after it divides
  const template=start=>{                  // from just after ` or the } of ${}; stops after the closing ` or at ${
    let j=start;
    for(;;){
      if(j>=to)fail('template string with no end',start);
      if(src[j]==='\\'){j+=2;continue;}
      if(src[j]==='`'){out.strings.push([start,j]);value=true;return j+1;}
      if(src[j]==='$'&&src[j+1]==='{'){out.strings.push([start,j]);braces.push('${');value=false;return j+2;}
      j++;
    }
  };
  if(!rules&&from===0&&src.startsWith('#!')){i=src.indexOf('\n');if(i<0)i=to;out.comments.push([0,i]);}
  while(i<to){
    const c=src[i],d=src[i+1];
    if(/\s/.test(c)){i++;continue;}
    if(c==='/'&&d==='/'){let j=i;while(j<to&&src[j]!=='\n'&&src[j]!=='\r')j++;out.comments.push([i,j]);i=j;continue;}
    if(c==='/'&&d==='*'){const j=src.indexOf('*/',i+2);if(j<0||j+2>to)fail('comment with no end',i);out.comments.push([i,j+2]);i=j+2;continue;}
    const before=word;word='';
    if(c==='"'||c==="'"){
      let j=i+1;
      while(j<to&&src[j]!==c){
        if(src[j]==='\n')fail('string with no end',i);
        if(src[j]==='\\')j+=src[j+1]==='\r'&&src[j+2]==='\n'?3:2;else j++;
      }
      if(j>=to)fail('string with no end',i);
      out.strings.push([i+1,j]);i=j+1;value=true;continue;
    }
    if(c==='`'&&!rules){i=template(i+1);continue;}
    if(c==='/'&&!rules&&!value){
      let j=i+1,cls=false;
      for(;;j++){
        if(j>=to||src[j]==='\n')fail('regular expression with no end',i);
        if(src[j]==='\\'){j++;continue;}
        if(src[j]==='[')cls=true;else if(src[j]===']')cls=false;else if(src[j]==='/'&&!cls)break;
      }
      out.regexes.push([i+1,j]);i=j+1;while(i<to&&WORD.test(src[i]))i++;
      value=true;continue;
    }
    if(WORD.test(c)){
      let j=i;while(j<to&&WORD.test(src[j]))j++;
      const w=src.slice(i,j);
      if(src[i-1]==='.')value=true;        // x.in / 2: a property, not the keyword
      else{word=w;value=!KEYWORD_BEFORE_REGEX.test(w);}
      i=j;continue;
    }
    if(c==='('){parens.push(/^(if|while|for|with)$/.test(before));value=false;}
    else if(c===')')value=!parens.pop();
    else if(c===']')value=true;
    else if(c==='{'){braces.push(value||/^(else|do)$/.test(before)||/(^|[;{})]|=>)\s*$/.test(src.slice(Math.max(from,i-40),i))?'block':'object');value=false;}
    else if(c==='}'){const b=braces.pop();if(b==='${'){i=template(i+1);continue;}value=b==='object';}
    else if((c==='+'||c==='-')&&d===c){i+=2;continue;}                 // x++ / 2 and ++x: value stays as it was
    else if(c==='!'&&value&&d!=='='&&!/\s/.test(src[i-1])){i++;continue;}   // TypeScript's x! / 2
    else value=false;
    i++;
  }
  if(braces.includes('${'))fail('template string with no end',from);
}
/* .vue and .html: comments only where HTML has them, scripts read as code, and in the template the parts Vue runs. */
function lexVue(src,out){
  let i=0;
  const n=src.length,end=(s,at,why)=>{const j=src.indexOf(s,at);if(j<0)throw new Error(why+' (line '+src.slice(0,at).split('\n').length+')');return j;};
  const prose=(a,b)=>{if(b>a)out.strings.push([a,b]);};
  while(i<n){
    if(src.startsWith('<!--',i)){const j=end('-->',i+4,'HTML comment with no end')+3;out.comments.push([i,j]);i=j;continue;}
    if(src.startsWith('{{',i)){const j=end('}}',i+2,'{{ with no end');lexJs(src,i+2,j,out);i=j+2;continue;}
    const m=/^<([A-Za-z][\w.-]*)/.exec(src.slice(i,i+80));
    if(!m){prose(i,i+1);i++;continue;}
    prose(i,i+m[0].length);i+=m[0].length;
    while(i<n&&src[i]!=='>'){              // attributes, up to the > that is not inside a value
      const a=/^([^\s=>"']+)\s*=\s*(["'])/.exec(src.slice(i,i+300));
      if(!a){prose(i,i+1);i++;continue;}
      const s=i+a[0].length,e=end(a[2],s,'attribute with no end');
      prose(i,s);
      if(/^(v-|[:@#])/.test(a[1]))lexJs(src,s,e,out);else prose(s,e);
      i=e+1;
    }
    i++;
    if(/^(script|style)$/i.test(m[1])&&src[i-2]!=='/'){
      const e=end('</'+m[1],i,m[1]+' with no end');
      if(m[1].toLowerCase()==='script')lexJs(src,i,e,out);else out.comments.push([i,e]);   // css holds no code
      i=e;
    }
  }
}
// Same length and same line breaks as the source, so a position still gives the right line.
function blank(src,ranges){
  let r='',at=0;
  ranges.slice().sort((a,b)=>a[0]-b[0]).forEach(([a,b])=>{r+=src.slice(at,a)+src.slice(a,b).replace(/[^\r\n]/g,' ');at=b;});
  return r+src.slice(at);
}
function strip(file,src){
  const out={comments:[],strings:[],regexes:[]};
  if(/\.(vue|html)$/i.test(file))lexVue(src,out);
  else if(/\.rules$/.test(file))lexJs(src,0,src.length,out,true);
  else if(/\.(js|mjs|cjs|ts|tsx|jsx|json)$/i.test(file))lexJs(src,0,src.length,out);
  // any other kind of file is scanned as it is, comments included
  return{code:blank(src,out.comments),bare:blank(src,out.comments.concat(out.strings,out.regexes)),regexes:out.regexes};
}

/* ── Names ─────────────────────────────────────────────────────────────── */
function userDefsRange(src){
  const a=src.search(/^const USER_DEFS=\[/m),b=a<0?-1:src.indexOf('\n];',a);
  if(b<0)throw new Error('name-guard: USER_DEFS not found in js/auth.js');
  return[a,b];
}
// -> Map of a lower-case spelling -> the name it is counted under
function namesFrom(defs,extra){
  const m=new Map(),put=(k,v)=>{k=String(k||'').trim().toLowerCase();if(k&&!m.has(k))m.set(k,v);};
  defs.forEach(d=>put(d.u,d.u));
  extra.forEach(x=>put(x,String(x).trim().toLowerCase()));
  defs.forEach(d=>{
    const full=String(d.name||'').toLowerCase(),first=full.split(/\s+/)[0];
    if(!NOT_A_PERSON.includes(first)){put(first,first);put(full,m.get(first));}
    const mail=String(d.email||'').toLowerCase();
    if(mail&&!mail.endsWith('@groovy.op'))put(mail,d.u);
  });
  return m;
}
function repoNames(allow,env){
  const src=fs.readFileSync(path.join(ROOT,'js/auth.js'),'utf8'),[a,b]=userDefsRange(src);
  const defs=new Function(src.slice(a,b)+'\n];return USER_DEFS;')();
  const listed=SECTIONS.flatMap(s=>Object.values(allow[s]||{}).flatMap(Object.keys));
  return namesFrom(defs,EXTRA.concat(listed,String(env||'').split(',').filter(x=>x.trim())));
}

/* ── Scan ──────────────────────────────────────────────────────────────── */
function makeScanner(names){
  const all=[...names.keys()].sort((a,b)=>b.length-a.length||byText(a,b));
  const N='(?:'+all.map(esc).join('|')+')',Q='(?:[\'"`]|&quot;|&apos;|&#0?39;|&#0?34;)';
  const L='(?<!\\w)',R='(?!\\w)';   // $ is no part of a word here: /^name$/ must hit
  const quoted=new RegExp(Q+'\\s*('+N+'(?:[\\s,;|/]+'+N+')*)\\s*\\\\*'+Q,'gi');
  const word=new RegExp(L+N+R,'gi');
  const mails=all.filter(k=>k.includes('@'));
  const address=new RegExp(L+'(?:'+N+'(?=@)'+(mails.length?'|(?:'+mails.map(esc).join('|')+')'+R:'')+')','gi');
  const piece='([\'"`])[\\w@. ]*\\1',joined=new RegExp(piece+'(?:\\s*\\+\\s*'+piece.replace('\\1','\\2')+')+','g');
  const whole=new RegExp('^\\s*('+N+')\\s*(?:@.*)?$','i');
  return(file,src)=>{
    const v=strip(file,src),hits=new Map();
    const add=(at,text,how)=>{if(!hits.has(at))hits.set(at,{at,name:names.get(text.toLowerCase()),how});};
    const words=(text,offset,how)=>{for(const m of text.matchAll(word))add(offset+m.index,m[0],how);};
    for(const m of v.code.matchAll(address))add(m.index,m[0],'address');
    for(const m of v.code.matchAll(quoted))words(m[1],m.index+m[0].indexOf(m[1]),'quoted');
    if(/\.rules$/.test(file))words(v.code,0,'word');
    else{
      for(const m of v.bare.matchAll(word))if(!(WORD_IS_A_COLUMN[m[0].toLowerCase()]||[]).includes(file))add(m.index,m[0],'word');
      v.regexes.forEach(([a,b])=>words(src.slice(a,b),a,'regex'));
    }
    for(const m of v.code.matchAll(joined)){
      const w=whole.exec(m[0].replace(/['"`]\s*\+\s*['"`]/g,'').slice(1,-1));
      if(w&&![...hits.keys()].some(at=>at>=m.index&&at<m.index+m[0].length))add(m.index,w[1],'joined');
    }
    const [ua,ub]=file==='js/auth.js'&&/^const USER_DEFS=\[/m.test(src)?userDefsRange(src):[-1,-1];
    let line=1,seen=0;
    return[...hits.values()].sort((a,b)=>a.at-b.at).map(h=>{
      for(;seen<h.at;seen++)if(src[seen]==='\n')line++;
      return{file:h.at>=ua&&h.at<ub?file+'#USER_DEFS':file,line,name:h.name,how:h.how};
    });
  };
}
function listFiles(root){
  const out=[];
  const walk=rel=>{
    const abs=path.join(root,rel);
    if(fs.statSync(abs).isDirectory())fs.readdirSync(abs).forEach(f=>walk(rel+'/'+f));
    else if(!SKIP_EXT.test(rel))out.push(posix(rel));
  };
  AREAS.forEach(walk);
  return out.sort(byText);
}
function scanRepo(names){
  const scan=makeScanner(names);
  return listFiles(ROOT).flatMap(f=>{
    try{return scan(f,fs.readFileSync(path.join(ROOT,f),'utf8'));}
    catch(e){throw new Error('name-guard could not read '+f+': '+e.message);}
  });
}

/* ── Compare with the allow-list, and shrink it ────────────────────────── */
function countHits(hits){
  const c={};
  hits.forEach(h=>{const f=c[h.file]=c[h.file]||{};(f[h.name]=f[h.name]||[]).push(h.line);});
  return c;
}
const WHAT_TO_DO='Do not add a person by name. Use a check that goes by role: session.role, or the helper that already guards this kind of page or save (in the rules, one of the is...() functions at the top). '
  +'If a name truly belongs there (a new login in USER_DEFS), change tests/name-guard-allow.json by hand in the same pull request and say why in it.';
function compare(hits,allow){
  const now=countHits(hits),more=[],fewer=[],allowed={};
  SECTIONS.forEach(s=>Object.entries(allow[s]||{}).forEach(([f,o])=>{allowed[f]=Object.assign(allowed[f]||{},o);}));
  [...new Set(Object.keys(now).concat(Object.keys(allowed)))].sort(byText).forEach(f=>{
    const a=allowed[f]||{},n=now[f]||{};
    [...new Set(Object.keys(a).concat(Object.keys(n)))].sort(byText).forEach(name=>{
      const lines=n[name]||[],max=a[name]||0;
      if(lines.length>max)more.push(f+': "'+name+'" is hard-coded '+lines.length+' time(s), '+max+' allowed. Line(s) '+lines.join(', '));
      if(lines.length<max)fewer.push(f+': "'+name+'" is hard-coded '+lines.length+' time(s), the list still says '+max);
    });
  });
  return{more,fewer};
}
function shrink(allow,hits){
  const now=countHits(hits),out={};
  SECTIONS.forEach(s=>{
    out[s]={};
    Object.entries(allow[s]||{}).forEach(([f,o])=>Object.entries(o).forEach(([name,max])=>{
      const n=Math.min(max,((now[f]||{})[name]||[]).length);
      if(n>0)(out[s][f]=out[s][f]||{})[name]=n;
    }));
  });
  return out;
}
function format(allow){
  const sec=s=>{
    const files=Object.keys(allow[s]||{}).sort(byText);
    return '  '+JSON.stringify(s)+': {'+files.map(f=>'\n    '+JSON.stringify(f)+': {'
      +Object.keys(allow[s][f]).sort(byText).map(n=>JSON.stringify(n)+': '+allow[s][f][n]).join(', ')+'}').join(',')+(files.length?'\n  ':'')+'}';
  };
  return '{\n'+SECTIONS.map(sec).join(',\n')+'\n}\n';
}
const readAllow=()=>fs.readFileSync(ALLOW_FILE,'utf8').replace(/\r\n/g,'\n');

module.exports=function(){
  const s=suite('name-guard');
  // Made-up people, so these tests put no real name anywhere.
  const T=namesFrom([{u:'testa',name:'Testa',email:'testa@groovy.op'},{u:'testb',name:'Testc Longname',email:'testb@groovy.op'},
    {u:'desk_one',name:'Accounts',email:'desk@partner.example'}],['testd']);
  const scan=makeScanner(T);
  const got=(file,src)=>scan(file,src).map(h=>h.line+':'+h.name+':'+h.how).join(' ');
  const is=(label,file,src,want)=>s.eq(label,got(file,src),want);

  s.section('a name is caught in every scanned area');
  is('rules: an email list',"firestore.rules","function f() {\n  return userEmail() in ['x@groovy.op','testa@groovy.op'];\n}",'2:testa:address');
  is('rules: a key and a path word','firestore.hrm.rules',"let y = a.testa.v == 'yes';\nmatch /p/testb { }",'1:testa:word 2:testb:word');
  is('rules: a pattern','firestore.rules',"e.matches('^(testa|testb)@.*')||u.matches('^testd$')",'1:testa:word 1:testb:word 1:testd:word');
  is('js: ===','js/x.js',"if(session.u==='testa')go();",'1:testa:quoted');
  is('js: .includes list','js/x.js',"const L=['testa',\r\n  'testb'].includes(session.u);",'1:testa:quoted 2:testb:quoted');
  is('netlify: @groovy.op address','netlify/functions/x.js',"const A='testa@groovy.op';",'1:testa:address');
  is('an outside address counts as its login','netlify/lib/x.mjs',"const A=['desk@partner.example'];",'1:desk_one:address');
  is('portal .ts','hrm-portal/src/x.ts',"export const A = ['testa'] as const",'1:testa:quoted');
  is('portal .vue script and template','hrm-portal/src/X.vue',
    '<script setup lang="ts">\nconst a = u === \'testa\'\n</script>\n<template>\n  <p v-if="u === \'testb\'">{{ m.testd }}</p>\n</template>\n',
    '2:testa:quoted 5:testb:quoted 5:testd:word');

  s.section('ways around it that are caught');
  is('double quotes, backticks, capitals','js/x.js','a("testa",`testb`,\'TESTA\');','1:testa:quoted 1:testb:quoted 1:testa:quoted');
  is('spread over lines','js/x.js',"u===\n  'testa'\n||u==='testb'",'2:testa:quoted 3:testb:quoted');
  is('spaces inside, and a list in one string','js/x.js',"' testa '; 'testa,testb'.split(',')",'1:testa:quoted 1:testa:quoted 1:testb:quoted');
  is('pieces joined with +','js/x.js',"u==='tes'+'ta'||e==='tes' +\n \"tb@groovy.op\"",'1:testa:joined 1:testb:joined');
  is('name + domain','js/x.js',"'testa'+D;`testb@${D}`",'1:testa:quoted 1:testb:address');
  is('object key, dot key, bracket key','js/x.js',"({testa:1,'testb':2});m.testa;m['testb']",'1:testa:word 1:testb:quoted 1:testa:word 1:testb:quoted');
  is('regular expression','js/x.js','/^(testa|testb)$/.test(u)||/^testd$/.test(u)','1:testa:regex 1:testb:regex 1:testd:regex');
  is('inside an onclick, escaped or &quot;','js/x.js',"h='<b onclick=\"go(\\'testa\\')\">';k=`<b onclick=\"go(&quot;testb&quot;)\">`",'1:testa:quoted 1:testb:quoted');
  is('inside ${} in a template string','js/x.js',"`a ${u==='testa'?`b ${m.testb}`:''} // c`;x='testd'",'1:testa:quoted 1:testb:word 1:testd:quoted');
  is('a display name, first and full','js/x.js',"n==='Testc'||n==='Testc Longname'",'1:testc:quoted 1:testc:quoted');

  s.section('not a hit');
  is('comments','js/x.js',"// 'testa'\n/* testb\n 'testa' */ go();\n",'');
  is('comments in rules','firestore.rules',"// testa@groovy.op\nallow read: if true; /* 'testb' */",'');
  is('comments in .vue','hrm-portal/src/X.vue',"<!-- 'testa' -->\n<template><p>{{ a /* testb */ }}</p></template>\n<script>\n// 'testa'\n</script>\n<style>\n/* 'testa' */\n</style>",'');
  is('a sentence, a label, part of a longer word','js/x.js',"'Ask Testa about it';`<b>Testa</b>`;testa_id;atesta;'testabc';'Accounts'",'');
  is('a sentence in a .vue template','hrm-portal/src/X.vue',"<template><p title=\"Ask Testa\">Testa isn't here</p></template>",'');

  s.section('the comment remover does not eat code');
  const after=(label,src)=>is(label,'js/x.js',src+"\nu==='testa'",(src.split('\n').length+1)+':testa:quoted');
  after('// in a URL string',"const a='https://x.y//z',b=\"//\";");
  after('/* in strings and templates',"const a='/*',b=`/* ${'//'} http://`;");
  after('// and /* in a regex',"const a=/[/*]\\/\\/'/,b=x.replace(/\\/*\"/g,'');");
  after('a quote in a regex after ) of an if',"if(x)/'/.test(y);");
  after('regex after return and =>',"const f=()=>/['\"`]/;function g(){return /'/;}");
  after('regex after a block',"if(a){b();}\n/'/.test(c);");
  after('division is not a regex',"const a=b/c,d=(e)/f/g,h=i[0]/2,j=k++/2,l={m:1}.m/2;");
  is('same line as the string','js/x.js',"a='//';u==='testa' // 'testb'",'1:testa:quoted');
  is("TypeScript's ! before a division",'hrm-portal/src/x.ts',"const a = b! / c; const d = u === 'testa' // it's",'1:testa:quoted');
  is('rules: ** in a path','firestore.rules',"match /a/{d=**} { allow read: if e == 'testa'; }\nmatch /b/{x=**}/c { }",'1:testa:quoted');
  is('.vue: <!-- in an attribute and an apostrophe in text','hrm-portal/src/X.vue',"<template><p title=\"<!--\">it's</p><i :a=\"u==='testa'\"/></template>",'1:testa:quoted');
  ["a='testa","/* testa","`testa ${b","x=/testa"].forEach(src=>{
    let threw=false;try{scan('js/x.js',src);}catch(e){threw=true;}
    s.ok('no end, so it stops: '+src,threw);
  });

  s.section('counts and the shrink command');
  const hits=scan('js/x.js',"['testa','testa'];'testb'");
  const allow=(a,b)=>({nameTables:{},inCode:{'js/x.js':Object.assign({testa:a},b?{testb:b}:{})}});
  const none=r=>r.more.length+r.fewer.length;
  s.eq('equal counts pass',none(compare(hits,allow(2,1))),0);
  s.eq('one more fails, with file, name and line',compare(hits,allow(1,1)).more.join(),'js/x.js: "testa" is hard-coded 2 time(s), 1 allowed. Line(s) 1, 1');
  s.eq('a name not on the list fails',compare(hits,allow(2)).more.length,1);
  s.eq('one fewer fails too',compare(hits,allow(3,1)).fewer.join(),'js/x.js: "testa" is hard-coded 2 time(s), the list still says 3');
  s.eq('a file that is gone fails too',compare([],allow(2,1)).fewer.length,2);
  s.eq('shrink lowers',JSON.stringify(shrink(allow(3,1),hits).inCode),'{"js/x.js":{"testa":2,"testb":1}}');
  s.eq('shrink never raises and never adds',JSON.stringify(shrink(allow(1),hits)),JSON.stringify(allow(1)));
  s.eq('shrink drops what is gone',JSON.stringify(shrink(allow(2,1),[])),'{"nameTables":{},"inCode":{}}');

  s.section('this repository');
  const text=readAllow(),list=JSON.parse(text),names=repoNames(list,process.env.NAME_GUARD_EXTRA),real=scanRepo(names);
  AREAS.forEach(a=>s.ok('scanned: '+a,real.some(h=>h.file===a||h.file.startsWith(a+'/'))||listFiles(ROOT).some(f=>f===a||f.startsWith(a+'/'))));
  // Holds the shape (two sections, file, name, count and nothing else) and catches a key left twice by a merge.
  s.ok('the allow-list is in its own format (if not, run node tests/name-guard.test.js --shrink)',format(list)===text&&Object.keys(list).join()===SECTIONS.join());
  s.ok('every count is a whole number above 0',SECTIONS.every(k=>Object.values(list[k]).every(o=>Object.values(o).every(n=>Number.isInteger(n)&&n>0))));
  s.ok('no file is in both sections',Object.keys(list.nameTables).every(f=>!(f in list.inCode)));
  const r=compare(real,list);
  s.ok('no new hard-coded name',!r.more.length,r.more.length?'\n      '+r.more.join('\n      ')+'\n      '+WHAT_TO_DO:real.length+' known places');
  s.ok('nothing on the list that is already gone',!r.fewer.length,r.fewer.length?'\n      '+r.fewer.join('\n      ')+'\n      Good: now run node tests/name-guard.test.js --shrink and commit tests/name-guard-allow.json with this change.':undefined);
  return s;
};

if(require.main===module){
  const arg=process.argv[2],list=JSON.parse(readAllow());
  if(arg==='--list')scanRepo(repoNames(list,process.env.NAME_GUARD_EXTRA)).forEach(h=>console.log(h.file+':'+h.line+' '+h.name+' ('+h.how+')'));
  else if(arg==='--shrink'){
    const hits=scanRepo(repoNames(list)),next=shrink(list,hits);
    fs.writeFileSync(ALLOW_FILE,format(next));
    const left=compare(hits,next).more;
    console.log(format(next)===format(list)?'Nothing to take off the list.':'tests/name-guard-allow.json is shorter now. Commit it with your change.');
    if(left.length){console.log('Still not allowed (this command never adds):\n  '+left.join('\n  ')+'\n'+WHAT_TO_DO);process.exitCode=1;}
  }else{console.error('usage: node tests/run.js name-guard | node tests/name-guard.test.js --list | --shrink');process.exitCode=2;}
}

/* The deploy-only shrink step (scripts/minify-site.mjs). The netlify.toml checks always run. The rest needs the esbuild
   and typescript of hrm-portal/node_modules (CI: the hrm-portal job) and says so when they are not there. */
'use strict';
const fs=require('fs');
const os=require('os');
const path=require('path');
const {pathToFileURL}=require('url');
const {spawnSync}=require('child_process');
const {SourceMap}=require('module');
const {suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const script=path.join(ROOT,'scripts','minify-site.mjs');

module.exports=async function(){
  const s=suite('site-minify');

  s.section('netlify.toml and the guard');
  const cmd=/^\s*command = "([^"]+)"/m.exec(read('netlify.toml'))[1];
  const at=['npm ci','npm run build','minify-site.mjs','rm -rf node_modules'].map(x=>cmd.indexOf(x));
  s.ok('after the portal build, before node_modules goes',at.every((x,i)=>x>(i?at[i-1]:-1)),cmd);
  s.ok('it cannot stop the deploy',/&& \(node \.\.\/scripts\/minify-site\.mjs \|\| echo '[^']+'\) &&/.test(cmd));
  const env=Object.assign({},process.env);delete env.NETLIFY;
  const plain=spawnSync(process.execPath,[script],{env,encoding:'utf8'});
  s.ok('run by hand without --out it refuses',plain.status===1&&/only on Netlify/.test(plain.stderr),plain.stderr);
  s.ok('no map is precached',!/\.map'/.test(read('sw.js')));

  const M=await import(pathToFileURL(script));
  let tools;
  try{tools=M.loadTools();}catch(e){
    console.log('    SKIPPED: hrm-portal/node_modules has no esbuild (npm ci in hrm-portal/ first)');
    return s;
  }

  s.section('one file');
  const code="'use strict';\n// note\nconst {a, b: [c]} = window.x || {};\nlet é = 'اردو';\nfunction longName(first, second) {\n  if (first) { var hoisted = second ?? 1; }\n  const inner = 1;\n  return `a\n  b ${inner}`;\n}\nclass K { m() {} }\nfor (var i = 0; i < 1; i++) {}\n";
  const one=M.shrink(tools,'js/t.js',code);
  s.eq('the shared-scope names',M.topLevelNames(tools.ts,one.code),['K','a','c','i','longName','é'].sort().join());
  s.ok('no name is changed, no syntax lowered, Urdu as written, template text kept',
    ['function longName(first,second)','const inner=1','second??1','اردو','`a\n  b ${inner}`'].every(x=>one.code.includes(x)),one.code);
  s.ok('comments are gone',!one.code.includes('note'));
  s.ok('it names its map',one.code.endsWith('\n//# sourceMappingURL=t.js.map\n'));
  s.eq('the same input gives the same bytes',M.shrink(tools,'js/t.js',code).code,one.code);
  const throws=(name,fn)=>{let m='';try{fn();}catch(e){m=e.message;}s.ok(name,!!m,m);};
  throws('a file that does not parse is refused',()=>M.shrink(tools,'js/t.js','function ('));
  throws('css with a mistake is refused',()=>M.shrink(tools,'css/t.css','a{color:red}}'));
  const renames={ts:tools.ts,esbuild:{transformSync:()=>({code:'function other(){}',map:'{}',warnings:[]})}};
  throws('a changed top-level name is refused',()=>M.shrink(renames,'js/t.js','function longName(){}'));

  s.section('the whole site, in a copy');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'site-minify-'));
  try{
    for(const d of ['js','css'])fs.cpSync(path.join(ROOT,d),path.join(dir,d),{recursive:true});
    fs.writeFileSync(path.join(dir,'js','broken.js'),'let x = ;\n');
    const warn=console.warn,said=[];
    console.warn=m=>said.push(m);
    let kept;
    try{kept=M.minifySite(dir,tools);}finally{console.warn=warn;}
    s.eq('only the broken file is left out',kept.join(),path.join('js','broken.js'));
    s.eq('and it is still the original',fs.readFileSync(path.join(dir,'js','broken.js'),'utf8'),'let x = ;\n');
    s.ok('with a loud line in the log',said.length===1&&/!!! minify-site: js.broken\.js is served as it is/.test(said[0]),said.join());
    const names=['js','css'].flatMap(d=>fs.readdirSync(path.join(dir,d)));
    s.ok('no half-written file is left',!names.some(f=>f.endsWith('.tmp')));
    const min=fs.readFileSync(path.join(dir,'js','shared.js'),'utf8'),src=read('js/shared.js');
    s.ok('shared.js is at least a fifth smaller',min.length<src.length*0.8,src.length+' -> '+min.length);
    const lines=min.split('\n'),line=lines.findIndex(l=>l.includes('function showToast(')),map=new SourceMap(JSON.parse(fs.readFileSync(path.join(dir,'js','shared.js.map'),'utf8')));
    const from=map.findEntry(line,lines[line].indexOf('function showToast('));
    s.ok('the map leads an error line back to the source line',src.split('\n')[from.originalLine].includes('function showToast('),from.originalLine);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
  return s;
};

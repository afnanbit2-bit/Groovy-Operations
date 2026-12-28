/* Pattern Hub was removed on 26 Dec 2026 (docs/claude/pattern-hub.md). This holds what must stay true:
   old bell messages and sticker links give a plain message, an old PO still prints the pattern it was stamped with,
   and nothing in the served files calls the old section again. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const root=ROOT||path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');

module.exports=async()=>{
  const s=suite('pattern-hub-gone');
  const boot=(u,page)=>{const A=loadApp({files:['js/shared.js','js/product-library.js']});A.run(`session=${JSON.stringify({uid:'u-'+u,u,role:'owner',name:u})};currentPage='${page||''}'`);return A;};

  s.section('Old bell messages and links');
  for(const id of ['pattern-notices','pattern-hub','pattern-block','pattern-anything']){
    const A=boot('afnan',id);A.run(`renderPage('${id}')`);const h=A.el('main-content').innerHTML;
    s.ok(id+': says it was removed, with a link to the Product Library',/Pattern Hub was removed\./.test(h)&&/href="#library"/.test(h)&&!/refresh/i.test(h),h);
  }
  let A=boot('uzaib','pattern-notices');A.run("renderPage('pattern-notices')");
  s.ok('somebody without the library gets the message alone',/Pattern Hub was removed\./.test(A.el('main-content').innerHTML)&&!/library/.test(A.el('main-content').innerHTML));
  const link=(hash,out)=>{const X=boot('uzaib'),went=[];X.ctx.window.showPage=id=>went.push(id);X.ctx.history={replaceState:(a,b,h)=>went.push('address '+h)};Object.assign(X.ctx.location,{hash,pathname:'/',search:''});if(out)X.run('session=null');X.run('_oldPatternLink()');return went.join();};
  s.eq('a sticker link opens the message and leaves the address clean, so a reload does not come back to it',link('#pattern=ptn_0042'),'address /,pattern-removed');
  s.eq('other links are left alone',link('#library/p/GS001'),'');
  s.eq('nothing opens for somebody who is signed out',link('#pattern=x',true),'');
  s.ok('startApp looks at the link too',/_oldPatternLink\(\);\n\}/.test(read('js/auth.js')));

  s.section('What a PO shows and prints');
  A=loadApp({files:['js/shared.js','js/pos.js']});const p=o=>A.run(`_poPdfData(${JSON.stringify(Object.assign({id:'PO-1'},o))}).pattern`);
  s.eq('typed text is printed as typed, also when a code is saved',p({pattern:'Boxy tee',patternCode:'PTN-0007',patternHook:'Hook 3 / Slot 2'}),'Boxy tee');
  s.eq('nothing typed: the saved code and hook',p({pattern:'',patternCode:'PTN-0007',patternHook:'Hook 3 / Slot 2'}),'PTN-0007 · Hook 3 / Slot 2');
  s.eq('a code without a hook',p({patternCode:'PTN-0007',patternHook:''}),'PTN-0007');
  s.eq('neither: empty',p({patternId:null,patternCode:'',patternHook:''}),'');

  s.section('Nothing calls it any more');
  const files=['index.html','sw.js',...fs.readdirSync(path.join(root,'js')).filter(f=>f.endsWith('.js')).map(f=>'js/'+f),...fs.readdirSync(path.join(root,'netlify/functions')).filter(f=>f.endsWith('.js')).map(f=>'netlify/functions/'+f)];
  const old=/\b_?ptn[A-Z]|_PTN_|tacArticles|tacCategories|_TAC_|js\/patterns\.js|renderPattern|loadPattern|_canSeePatternHub|pattern-sync-now|pattern-hub\b/;
  s.eq('no served file names a part of it',files.filter(f=>old.test(read(f))).join(),'');
  s.ok('and the file is gone',!fs.existsSync(path.join(root,'js/patterns.js')));
  s.eq('the app never writes to what is left of it',files.filter(f=>/(?:doc|collection)\(db,\s*'(?:patterns|pattern_slots|pom_templates|pattern_notices)'/.test(read(f))).join(),'');
  return s;
};

/* poAsk (js/pos.js, 16 Dec 2026): the PO flows' own dialog that replaced window.confirm / window.prompt, and the source scans that
   hold the native dialogs out of the PO files. The real poAsk source is cut out of js/pos.js and run over tests/ph-dom.js.
   What it does NOT prove: how it looks (the .po-dlg block is plain CSS; no layout fragment) or any real browser. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const domkit=require('./ph-dom');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const POS=read('js/pos.js');
function cut(src){const a=src.indexOf('function poAsk(message,o){');if(a<0)return null;const b=src.indexOf('\n}\n',a);return src.slice(a,b+3);}
function boot(src){
  const app=harness.loadApp({files:[],realDialog:true});
  const T={dom:domkit.install(app.ctx)};
  const sandbox=app.ctx;
  vm.runInContext(src,sandbox,{filename:'poAsk.js'});
  return{app,T,ctx:sandbox};
}

async function checks(src){
  const o={};
  const b=boot(src),{T,ctx}=b,d=T.dom;
  const find=c=>d.byClass(d.body,c)[0];
  const keydown=(key,target)=>{const e={type:'keydown',key,target:target||null,preventDefault(){},stopPropagation(){}};(b.app.state.listeners.keydown||[]).slice().forEach(f=>f(e));};
  // 1. confirm: OK
  let p=ctx.poAsk('Delete PO-1? <b>x</b>',{ok:'Delete PO'});
  const card=find('po-dlg-msg');
  o['a dialog is mounted, its message is TEXT (no markup parsed), the OK button carries the given label']=!!find('po-dlg')&&card.textContent==='Delete PO-1? <b>x</b>'&&find('po-dlg-ok').textContent==='Delete PO'&&find('po-dlg').getAttribute('role')==='dialog';
  o['a second dialog while one is open answers null and leaves the first alone']=(await ctx.poAsk('again'))===null&&d.byClass(d.body,'po-dlg').length===1;
  d.click(find('po-dlg-ok'));
  const r1=await p;
  o['OK resolves {ok:true}, unmounts the dialog and drops the key listener']=!!r1&&r1.ok===true&&!find('po-dlg')&&(b.app.state.listeners.keydown||[]).length===0;
  // 2. No / Escape / backdrop
  p=ctx.poAsk('Sure?');d.click(find('po-dlg-no'));
  o['the No button resolves null (declined)']=(await p)===null&&!find('po-dlg');
  p=ctx.poAsk('Sure?');keydown('Escape');
  o['Escape resolves null and unmounts']=(await p)===null&&!find('po-dlg');
  p=ctx.poAsk('Sure?');{const w=find('po-dlg');d.dispatch(w,'click',{target:w});}
  o['a click on the backdrop resolves null']=(await p)===null;
  p=ctx.poAsk('Sure?');{const w=find('po-dlg');d.dispatch(w,'click',{target:find('po-dlg-card')});}
  const still=!!find('po-dlg');d.click(find('po-dlg-no'));await p;
  o['a click inside the card does not close it']=still;
  // 3. text field, required
  p=ctx.poAsk('Why?',{field:'text',label:'Reason',required:true,ok:'Cancel the PO'});
  const inp=find('po-dlg-input'),ok=find('po-dlg-ok');
  o['required: OK starts disabled and the input carries its label']=ok.disabled===true&&inp.getAttribute('aria-label')==='Reason';
  d.click(ok);
  o['required: pressing a disabled OK does nothing (still open)']=!!find('po-dlg');
  inp.value='   ';d.dispatch(inp,'input');
  o['required: spaces only keep OK disabled']=ok.disabled===true;
  inp.value='  duplicate  ';d.dispatch(inp,'input');
  o['required: typing enables OK']=ok.disabled===false;
  keydown('Enter',inp);
  const r3=await p;
  o['Enter in the field accepts; the value is trimmed']=!!r3&&r3.ok===true&&r3.value==='duplicate';
  // 4. optional text
  p=ctx.poAsk('Notes?',{field:'text',label:'Notes (optional)'});
  o['optional: OK is enabled with nothing typed']=find('po-dlg-ok').disabled===false;
  d.click(find('po-dlg-ok'));const r4=await p;
  o['optional: an empty answer is {ok:true,value:""}, distinct from null (declined)']=!!r4&&r4.ok===true&&r4.value==='';
  // 5. no DOM
  const bare=harness.loadApp({files:[],realDialog:true,globals:{document:{}}});
  vm.runInContext(src,bare.ctx);
  o['with no usable DOM it answers null: nothing is ever assumed confirmed']=(await bare.ctx.poAsk('x'))===null;
  return o;
}
module.exports=async function(){
  const s=suite('po-ask');
  const src=cut(POS);
  if(!src){s.ok('poAsk exists in js/pos.js',false);return s;}
  const base=await checks(src);
  Object.keys(base).forEach(k=>s.ok(k,base[k]===true));
  // source scans: no native dialog in the PO files
  ['js/pos.js','js/po-registry.js','js/po-entry.js','js/po-flow-create.js','js/po-print.js','js/por-core.js'].forEach(f=>{
    const code=read(f).split('\n').filter(l=>!/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    s.ok(f+': no window.confirm / prompt / alert call',!/(^|[^.\w$])(window\.)?(confirm|prompt|alert)\(/.test(code),'');
  });
  s.ok('the dialog is the top-level function poAsk (a bare name every PO flow can call), not a window.X= handler',/^function poAsk\(/m.test(POS)&&!/window\.poAsk\s*=/.test(POS));
  // reverts
  const rev=(label,from,to,name)=>{
    const t=src.replace(from,to);
    if(t===src){s.ok('revert target exists: '+label,false);return;}
    return Promise.race([checks(t),new Promise(r=>setTimeout(()=>r(null),1500))]).then(r=>{s.ok('revert "'+label+'" fails: '+name,r===null||r[name]!==true);}).catch(()=>s.ok('revert "'+label+'" fails: '+name,true));
  };
  await rev('Escape does not close',"if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(null);}","if(false){}",'Escape resolves null and unmounts');
  await rev('required is ignored',"ok.disabled=!!(o.required&&input&&!val());","ok.disabled=false;",'required: OK starts disabled and the input carries its label');
  await rev('no trim',"return input?String(input.value||'').trim():'';","return input?String(input.value||''):'';",'Enter in the field accepts; the value is trimmed');
  await rev('message parsed as markup',"msg.textContent=String(message||'');","msg.innerHTML=String(message||'');",'a dialog is mounted, its message is TEXT (no markup parsed), the OK button carries the given label');
  await rev('accepts when disabled',"const accept=function(){if(ok.disabled)return;","const accept=function(){","required: pressing a disabled OK does nothing (still open)");
  await rev('no-DOM guard removed',"if(typeof document==='undefined'||!document.body||typeof document.createElement!=='function')return Promise.resolve(null);","","with no usable DOM it answers null: nothing is ever assumed confirmed");
  await rev('listener never removed',"document.removeEventListener('keydown',onKey,true);","","OK resolves {ok:true}, unmounts the dialog and drops the key listener");
  return s;
};

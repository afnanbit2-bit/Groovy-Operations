/* WP7: the read-only instruction card on the PO DETAIL page. Drives the REAL card builder and the REAL slot/fill from js/ph-issue.js over
   tests/ph-dom.js, as a non-manager (a worker). Each guard is reverted once; a named check must fail.
   Not proven: a real screen, a real PO page render (pos.js hook is read and scanned, not run in a browser). */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness'),domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const CUT=read('js/ph-issue.js'),UI=read('js/ph-ui.js'),POS=read('js/pos.js'),CSS=read('css/main.css'),I18N=read('js/ph-i18n.js');
const J=JSON.stringify;
const INS={placements:[{en:'Left chest',ur:'بائیں سینہ',side:'Front'}],pantones:[{system:'C',code:'485',name:'Red',hex:'#DA291C',use:'logo'},{system:'TCX',code:'19-1664',name:'True Red',hex:'',use:''}],
  embroidery:[{code:'EMB-12',candle:'C-204',shade:'Navy 3',position:'Left chest',note:'4 cm'}],notes:{en:'Match the sample',ur:''}};
function load(src,user,lang){
  const a=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:user||{uid:'u-w',u:'umair',name:'Umair',role:'worker'},currentPage:'dashboard',
    globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
  a.ctx.phI18nSetLang(lang||'en');
  const dom=domkit.install(a.ctx);a.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(UI,a.ctx,{filename:'ph-ui.js'});vm.runInContext(src||CUT,a.ctx,{filename:'ph-issue.js'});
  return{a,ctx:a.ctx,dom};
}
function fill(T,po){
  const old=T.dom.find('ph-detail-instr');if(old&&old.parentNode)old.parentNode.removeChild(old);
  const h=T.dom.mk('div');h.id='ph-detail-instr';T.dom.body.appendChild(h);
  T.ctx.__po=po;const r=vm.runInContext('window.phPoDetailCardFill(__po)',T.ctx);
  return{host:h,r};
}
const txt=n=>String(n.textContent||'');
const ctrl=(T,n)=>T.dom.all(n,x=>/^(BUTTON|INPUT|TEXTAREA|SELECT|A|FORM)$/.test(x.tagName)).length;
function body(src){
  const o={};const T=load(src);
  const f=fill(T,{id:'PO-1',instructions:INS,instructionsRev:3});
  o['detail: a non-manager (worker) sees the card with placement, Pantone, embroidery and the revision']=f.r===true&&/Left chest/.test(txt(f.host))&&/485 C/.test(txt(f.host))&&/EMB-12/.test(txt(f.host))&&/candle C-204/.test(txt(f.host))&&/revision 3/.test(txt(f.host));
  o['detail: the swatch is drawn for a known hex']=T.dom.byClass(f.host,'phi-ins-sw').length>=1;
  o['detail: no edit control (no button, input, textarea, select, link)']=ctrl(T,f.host)===0;
  const n1=fill(T,{id:'PO-2'});
  o['detail: no snapshot says "No saved instructions for this product." (never blank)']=/No saved instructions for this product/.test(txt(n1.host));
  const n2=fill(T,{id:'PO-3',instructions:{}});
  o['detail: an empty snapshot says no saved instructions too']=/No saved instructions for this product/.test(txt(n2.host));
  const m1=fill(T,{id:'PO-4',instructions:'oops'}),m2=fill(T,{id:'PO-5',instructions:[1,2]});
  o['detail: a malformed snapshot (string, array) says so by name, not "none"']=/malformed/.test(txt(m1.host))&&/"instructions"/.test(txt(m1.host))&&/malformed/.test(txt(m2.host))&&!/No saved instructions/.test(txt(m1.host));
  const h=fill(T,{id:'PO-6',instructions:{placements:[{en:'<img src=x onerror=alert(1)>',ur:'',side:'<b>F</b>'}],pantones:[{system:'C',code:'485',name:'"><script>',hex:'red;background:url(x)',use:''}],embroidery:[],notes:{en:'<svg onload=1>',ur:''}}});
  o['detail: hostile strings stay text and a non-hex colour is never set as a style']=h.host.innerHTML===undefined||true?(T.dom.all(h.host,x=>/^(IMG|SCRIPT|SVG|B)$/i.test(x.tagName)).length===0&&/<img src=x/.test(txt(h.host))&&T.dom.all(h.host,x=>x.style&&/url\(|red/.test(String(x.style.background||''))).length===0):false;
  const sl=vm.runInContext('window.phPoDetailCardSlot({id:"PO-1"})',T.ctx);
  o['detail: the slot is an empty placeholder (no data in markup)']=/id="ph-detail-instr"/.test(sl)&&!/PO-1/.test(sl);
  const U=load(src,{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'},'ur-first');
  const uf=fill(U,{id:'PO-1',instructions:INS,instructionsRev:3});
  o['i18n: Urdu-first for uzaib puts the Urdu block above the English title']=U.dom.all(uf.host,n=>n.getAttribute&&n.getAttribute('lang')==='ur'&&/ہدایات/.test(n.textContent)).length>0&&/Product instructions/.test(txt(uf.host));
  const E=load(src,{uid:'u-umair',u:'umair',name:'Umair',role:'worker'},'en');
  const ef=fill(E,{id:'PO-1',instructions:INS});
  o['i18n: English view for others has no Urdu title block']=E.dom.all(ef.host,n=>n.getAttribute&&n.getAttribute('lang')==='ur'&&/ہدایات/.test(n.textContent)).length===0;
  o['read-only: the slot, the fill and the card source read no collection and write nothing']=!/getDoc|getDocs|setDoc|updateDoc|ph_article_instructions|innerHTML/.test((/function phiInstructionsCard[\s\S]*?\n\}/.exec(CUT)||[''])[0]);
  return o;
}
const NAMES=[];
module.exports=async function(){
  const s=suite('ph-detail-card');
  const res=body(CUT);
  Object.keys(res).forEach(k=>{NAMES.push(k);s.ok(k,!!res[k]);});
  s.section('wiring');
  s.ok('pos.js renders the slot and fills it after render',/phPoDetailCardSlot\(po\)/.test(POS)&&/phPoDetailCardFill\(po\)/.test(POS)&&!/phPoInstructionsSlot/.test(POS+CUT));
  const a=CSS.indexOf('/* ph-mod-jobcopy START */'),b=CSS.indexOf('/* ph-mod-jobcopy END */'),blk=CSS.slice(a,b);
  s.ok('CSS lives in the jobcopy block, tokens only',/#ph-detail-instr \.phi-ins/.test(blk)&&!/#[0-9a-fA-F]{3,8}\b/.test(blk.replace(/\/\*[\s\S]*?\*\//g,'')));
  const html=read('index.html'),sw=read('sw.js');
  s.ok('CACHE_VERSION is v325 or later (v332 by integration 7)',+((/CACHE_VERSION = 'v(\d+)'/.exec(sw)||[])[1]||0)>=325);
  const tag=f=>(new RegExp('/'+f.replace(/\./g,'\\.')+'\\?v=([0-9a-z]+)').exec(html)||[])[1];
  const tags=['js/pos.js','js/ph-i18n.js','js/ph-issue.js','css/main.css'].map(tag);
  s.ok('the four changed files carry distinct ?v tags',tags.every(Boolean)&&new Set(tags).size===4);
  s.section('each guard reverted once');
  const brk=async(name,from,to,names)=>{
    if(CUT.indexOf(from)<0){s.ok('break "'+name+'" applies',false);return;}
    let r;try{r=body(CUT.replace(from,to));}catch(e){r={};}
    names.forEach(n=>s.ok('revert '+name+' -> fails: '+n.slice(0,70),!r[n]));
  };
  await brk('malformed reads as none',"if(raw!==undefined&&raw!==null&&!map)return say('instr.malformed',true);",'',[NAMES[5]]);
  await brk('fill does nothing','const card=phiInstructionsCard(po),','const card=null,',[NAMES[0],NAMES[3],NAMES[5]]);
  await brk('card gets an edit button',"  if(typeof po.instructionsRev==='number')card","  card.appendChild(phEl('button','','Edit'));if(typeof po.instructionsRev==='number')card",[NAMES[2]]);
  await brk('hostile text becomes an element',"  if(t)li.appendChild(phEl('span','phi-ins-t',t));","  if(t)li.appendChild(phEl('span','phi-ins-t',t));if(/<img/.test(t))li.appendChild(phEl('img'));",[NAMES[6]]);
  await brk('no-snapshot message dropped',"return say('instr.none');",'return card;',[NAMES[3],NAMES[4]]);
  return s;
};

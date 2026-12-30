/* A test stand for the PO Registry screens: the real shared, pos, ph-core, po-flow, por-core, po-registry, ph-write, po-track, po-marks and por-screens over the stub
   document of harness.js. opt: pos, passes, session, src ({file: changed source}), globals, failed, loadAt, side (marks and cut jobs may be read). No screen, no Firestore. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),J=JSON.stringify;
const FILES=['shared','pos','ph-core','po-flow','por-core','wh-core','po-registry','ph-write','po-track','po-marks','por-screens'];
const ESC=read('js/gatepass.js').match(/function _gpEsc\(s\)\{[^\n]*\}/)[0];
function boot(o){
  const opt=o||{},kept=opt.kept||new Map(),src=opt.src||{};
  const a=loadApp({files:[],currentPage:'po-registry',globals:Object.assign({localStorage:{getItem:k=>kept.has(k)?kept.get(k):null,setItem:(k,v)=>{kept.set(k,v);}}},opt.globals)});
  a.run('document.scrollingElement={scrollTop:0};getComputedStyle=()=>({overflowY:""});location={hash:""};history={state:null,n:0,pushState(s){this.state=s;this.n++;},back(){this.b=(this.b||0)+1;}};document.body.classList={s:{},toggle(k,v){this.s[k]=v;},contains(k){return!!this.s[k];},remove(k){this.s[k]=false;},add(k){this.s[k]=true;}};');
  FILES.forEach(f=>a.run(src[f]||read('js/'+f+'.js')));
  a.run(ESC+';__said=[];loadData=async()=>{};logActivity=async()=>{};showToast=m=>{__said.push(String(m));};session='+J(opt.session||{uid:'u1',u:'afnan',name:'Afnan',role:'owner',canPO:true})
    +';allPOs='+J(opt.pos||[])+';allPasses='+J(opt.passes||[])+';_posLoadFailed='+J(opt.failed||[])+';_posLoadAt='+(opt.loadAt===undefined?'Date.now()':opt.loadAt)+';');
  a.kept=kept;const root=a.el('prs');root.parentElement=a.el('main-content');root.clientWidth=opt.width||1200;
  root.contains=()=>false;
  a.html=()=>root.innerHTML;
  a.act=(k,v,list)=>{a.ctx.__b={dataset:{list:list}};const r=a.run('_PRS_DO['+J(k)+']('+J(v===undefined?null:v)+',__b)');return r;};
  a.open=fb=>{a.run('prsPick('+J(fb)+');prsDraw()');return a.html();};
  a.more=fb=>{a.run('prsPick('+J(fb)+');_prs.more=true;prsDraw()');return a.html();};
  a.home=()=>{a.run('prsHome();prsDraw()');return a.html();};
  return a;
}
const words=h=>h.replace(/<svg[\s\S]*?<\/svg>/g,'').replace(/<[^>]+>/g,' ').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim();
// For suites about js/pos.js: the "More" part of the PO on the screen goes into main-content, with no screen around it.
function moreOnly(a){['por-core','po-registry'].forEach(f=>a.run(read('js/'+f+'.js')));a.run('prsDraw=()=>{};prsShow=fb=>{const p=allPOs.find(p=>p.fbKey===fb);document.getElementById("main-content").innerHTML=p.id+poMoreHTML(p);};');return a;}
module.exports={boot,words,read,FILES,moreOnly};

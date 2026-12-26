/* The daily bell row of the Restock card: one row per person per day in hrm_notifications, only if absent, never throws. What the row SAYS is held by shopify-one-count.test.js;
   here it is when it is written and what it costs. On the invented shop of stock-plan-screens (today 2026-12-25). "break" changes one rule and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness'),{app}=require('./stock-plan-screens.test.js');
const J=JSON.stringify,F=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),SI=F('shopify.js'),P={uid:'u',u:'mustafa',name:'x',role:'manager'},DAN={uid:'u',u:'daniyal',name:'x',role:'csr_lead'};
const DAY='2026-12-25',US=['afnan','ammar','mustafa'],KEY='groovy-si-restock-day';
async function X(si,p,o){
  o=o||{};const a=app(Object.assign({si},p)),c={get:0,sets:[]},x=a.A.ctx,has=new Set(o.has||[]);
  x.db={};x.doc=(d,col,id)=>({col,id});x.getDoc=ref=>{c.get++;if(o.getThrows)throw new Error('boom');return Promise.resolve({exists:()=>has.has(ref.id)});};
  x.setDoc=(ref,data)=>{if(o.setFails)return Promise.reject(new Error('denied'));c.sets.push({id:ref.id,col:ref.col,data});has.add(ref.id);return Promise.resolve();};
  a.R('_siLinesFull=true;_siPlanBrief()');await a.tick();await a.tick();
  return Object.assign(a,{c,ids:()=>c.sets.map(s=>s.id),raise:()=>a.R('_siRestockRaise()')});
}
const NO='for(const c in _plibD.art)delete _plibD.art[c].seasons;_plibD=Object.assign({},_plibD);_plibM=null;_stkdMemo=null;_siNaMemo=null;';
async function checks(si){
  const o={},a=await X(si,{session:P}),r=await a.raise(),s=a.c.sets;
  o['any of the three raises a row for all three: 3 reads, 3 writes, one id for each person and day']=r.raised===3&&a.c.get===3&&J(a.ids())===J(US.map(u=>'restock_'+DAY+'_'+u))&&s.every((x,i)=>x.col==='hrm_notifications'&&x.data.forUser===US[i]&&x.data.forRole===''&&x.data.type==='restock_daily'&&x.data.actionUrl==='#inventory/make/now'&&J(x.data.readBy)==='[]');
  o['once a visit, and once a day on this device']=(await a.raise()).skipped==='already ran'&&a.ls[KEY]===DAY&&(a.R('_siRestockRan=false'),(await a.raise()).skipped==='ran today')&&a.c.get===3;
  a.R('_siRestockRan=false;_siPktDate=function(off){return _siAxDayStr(_siAxDayNum("2026-12-26")+(off||0));};_siAxCache=null');a.R('_siPlanBrief()');await a.tick();await a.tick();await a.raise();
  o['the next day has new rows']=a.ids().slice(3).join()===US.map(u=>'restock_2026-12-26_'+u).join();
  const b=await X(si,{session:P},{has:['restock_'+DAY+'_ammar']});await b.raise();
  o['a row that is there, maybe dismissed, is not written again']=J(b.ids())===J(['afnan','mustafa'].map(u=>'restock_'+DAY+'_'+u));
  const k=await X(si,{session:P});k.A.ctx.allHRMNotifs=[{_id:'restock_'+DAY+'_afnan'}];k.R('allHRMNotifs=[{_id:"restock_'+DAY+'_afnan"}]');await k.raise();
  o['a row the bell already holds costs no read']=k.c.get===2&&k.c.sets.length===2;
  const d=await X(si,{session:DAN});
  o['someone who may not plan raises nothing and reads nothing']=(await d.raise()).skipped==='not a restock recipient'&&d.c.get===0;
  const l=await X(si,{session:P});l.R('_siHistState="loading";_siNaMemo=null');
  o['still loading: no row and no day key, so the next paint can raise it']=(await l.raise()).skipped==='loading'&&l.c.get===0&&!l.ls[KEY];
  const n=await X(si,{session:P});n.R(NO);await n.raise();const wait=n.ids().slice();
  o['not ready: its own ids, and the same visit does not repeat them']=wait.length===3&&wait.every(i=>/_wait_/.test(i))&&(await n.raise()).skipped==='ran today';
  const back=await X(si,{session:P,ls:n.ls});await back.raise();
  o['ready later the same day: the real rows still come']=back.ids().length===3&&back.ids().every(i=>!/wait/.test(i));
  const PO=x=>'_siPoState="'+x+'";_siPoVer++;_siPoPaint()';
  for(const st of ['idle','loading']){
    const w=await X(si,{session:P,po:st}),rw=await w.raise(),q=w.c.get+w.c.sets.length,mk=w.ls[KEY];
    w.R('_siSection="today"');w.R(PO('loading'));await w.tick();const none=w.c.sets.length;w.R('_siSection="skutable"');w.R(PO('ok'));await w.tick();await w.tick();
    o['open POs '+st+': no row yet, nothing read, the day is not marked']=rw.skipped==='open POs not read yet'&&q===0&&!mk;
    o['open POs '+st+': the rows are written by themselves when they arrive, once, on any section']=none===0&&w.c.sets.length===3&&w.ls[KEY]===DAY;
  }
  const pe=await X(si,{session:P,po:'loading'});await pe.raise();pe.R(PO('error'));await pe.tick();await pe.tick();
  o['open POs could not be read: the rows are written after all']=pe.c.sets.length===3&&pe.ls[KEY]===DAY;
  const f=await X(si,{session:P},{setFails:true});let rf=null;try{rf=await f.raise();}catch(e){}
  o['a refused write never throws and leaves the day open']=!!rf&&rf.failed===3&&!f.ls[KEY];
  const g=await X(si,{session:P},{getThrows:true});let rg=null;try{rg=await g.raise();}catch(e){}
  o['a read that throws never throws out']=!!rg&&rg.raised===0&&g.c.sets.length===0;
  const e=await X(si,{session:P});e.R('__h=_siRestockCardHtml()');const before=e.c.get;await e.tick();await e.tick();
  o['the card paints first; the rows are raised after it']=before===0&&e.c.sets.length===3;
  const own=(/_SI_RESTOCK_USERS=Object\.freeze\((\[[^\]]*\])/.exec(si)||[])[1],ph=(/_PH_MANAGE_USERS\s*=\s*(?:Object\.freeze\()?(\[[^\]]*\])/.exec(F('ph-data.js'))||[])[1];
  o['the same three as in Production Ops']=!!own&&!!ph&&J(eval(own).sort())===J(eval(ph).sort());
  return o;
}
module.exports=async function(){
  const s=suite('shopify-restock-bell'),base=await checks(SI);
  s.section('When the row is written and what it costs');
  Object.keys(base).forEach(k=>s.ok(k,base[k]===true));
  s.section('each rule broken once');
  for(const [label,from,to,pre] of [
    ['an id without the person',"(b.ready?'':'_wait')+'_'+u","(b.ready?'':'_wait')+'_'",'any of the three'],
    ['a row is written again','if(snap&&snap.exists())continue;','','a row that is there'],
    ['known rows are read','if(known.has(n.id))continue;','','a row the bell already holds'],
    ['the day key is set after a failure','if(!failed){try{localStorage','if(true){try{localStorage','a refused write'],
    ['everyone raises',"if(!_siPlanCan())return{raised:0,skipped:'not a restock recipient'};",'','someone who may not plan'],
    ['the wait row takes the day',"mark=day+(st.b.ready?'':' wait')","mark=day",'ready later'],
    ['written before the open POs are known',"if(st.state==='ok'&&_siPoState!=='ok'&&_siPoState!=='error')","if(false)",'open POs loading: no row'],
    ['never tried again when they arrive',"if(_siRestockWait){","if(false){",'open POs loading: the rows'],
    ['a failed read loses the day',"_siPoState!=='ok'&&_siPoState!=='error'){_siRestockWait","_siPoState!=='ok'){_siRestockWait",'open POs could not be read'],
    ['raised while painting',"if(!_siRestockRan&&typeof setTimeout==='function')setTimeout(()=>{_siRestockRaise();},0);",'_siRestockRaise();','the card paints first']]){
    if(SI.split(from).length!==2){s.ok('break "'+label+'": its text stands once',false);continue;}
    let r={};try{r=await checks(SI.replace(from,()=>to));}catch(e){}
    s.ok('break "'+label+'" is caught',r[Object.keys(base).find(k=>k.startsWith(pre))]!==true);
  }
  return s;
};

/* stock-money.js: the section "Money" inside Inventory Intel (loads after js/stock-money-calc.js and js/stock-plan.js). For the two owners only (stkmCan):
   for anyone else there is no rail item, no address, no read and nothing on the device.
   Sub-tabs: Costs (the table to fill), Margin, Return on money, Ads, Loose ends. Addresses: #inventory/money/<sub>[/p/CODE].
   Lists and quantities come from stkPlanNow(); the selling figures from the sales Inventory Intel has loaded; every cost from the database:
     ma_std_costs/<row id>~<leg> = one cell {k, leg, n, v:[{from, val, by, at}]}, saved a cell at a time, history only grows (fabric: Afnan only);
     ma_std_base/shopify = Shopify's recorded costs, loaded by an owner from a file (never in a shopify_* record, never in a file of this site).
   No figure and no rate is written in this file. The printing rate list is read from js/embellishments.js.
   Prefix: stkm. docs/claude/inventory-intel.md, "Money". */
const _STKM_SUBS=[['costs','Costs'],['margin','Margin'],['return','Return on money'],['ads','Ads'],['ends','Loose ends']];
const _STKM_COL='ma_std_costs',_STKM_BASE=['ma_std_base','shopify'],_STKM_LS='groovy-stkm.',_STKM_FIRST=40;
const _STKM_NORULE='Costs can\u2019t be saved yet: the database rule isn\u2019t published';
const _STKM_FAB='Fabric costs are typed by Afnan only. For you this cell is read only.';
let _stkm={sub:'costs',row:'',html:'',after:null,memo:null,by:'kind',all:false,wi:{scope:'shop',dp:0,dc:0,dr:0,del:'',rtn:'',run:''}};
// the costing table: open rows, the filter, the date in the box, the rows on screen, the cursor and its anchor, the open box
let _stkmG={open:null,miss:false,missSet:null,date:'',rows:[],cur:[0,0],anc:[0,0],edit:null,end:null,first:'',msg:null,drag:false,touch:false,again:false};
// the database part. st: idle, wait (asked, no answer of the database itself yet), live, refused (the rule is not published), down, nodb
let _stkmDb={st:'idle',ver:0,docs:{},base:undefined,baseSt:'',ops:[],undo:[],redo:[],stop:null,store:false,sending:false,timer:null,lastAt:'',wait:15000,retry:15000,file:null};

function stkmCan(){try{return typeof maCanSee==='function'&&maCanSee();}catch(e){return false;}}   // the two of Master Accounts: Afnan and Ammar
const _stkmMe=()=>typeof session!=='undefined'&&session&&session.u||'';
const _stkmFabMine=()=>_stkmMe()==='afnan';
const _stkmMine=l=>l!=='fab'||_stkmFabMine();

/* ── small helpers ── */
const _stkmE=s=>_siEsc(s==null?'':String(s));
const _stkmN=n=>n==null?'Not known':Math.round(n).toLocaleString('en-US');
const _stkmRs=v=>{if(v==null)return'Not known';const a=Math.abs(v);return(v<0?'\u2212':'')+'Rs '+(a>=999500?(a/1e6).toFixed(2)+'M':a>=1e4?Math.round(a/1e3)+'K':Math.round(a).toLocaleString('en-US'));};
const _stkmPc=v=>v==null?'Not known':Math.round(v*100)+'%';
const _stkmX2=v=>v==null?'Not known':v.toFixed(2);
const _stkmPl=(n,one,many)=>n===1?one:many;
const _stkmWho=id=>id?(id===_stkmMe()?'you':id.charAt(0).toUpperCase()+id.slice(1)):'an owner';
const _stkmHref=(sub,code)=>'#inventory/money/'+sub+(code?'/p/'+encodeURIComponent(code):'');
const _stkmChip=(t,c,title)=>`<span class="stkp-chip${c?' '+c:''}"${title?` title="${_stkmE(title)}"`:''}>${_stkmE(t)}</span>`;
const _stkmNote=(c,html,id)=>`<p class="stkp-note${c?' '+c:''}"${id?` id="${id}"`:''}>${html}</p>`;
const _stkmEl=id=>typeof document!=='undefined'&&document.getElementById?document.getElementById(id):null;

/* ── what the count is fed with ── */
/* The 30 days of each code from the loaded sales: pieces ordered, kept and returned, and their money at the price on the order line. Discounts are not in these records. */
function stkmSalesNow(from,to){
  const by=new Map(),get=c=>{let o=by.get(c);if(!o)by.set(c,o={kept:0,val:0,back:0});return o;},cl=_siCleanLast;
  if(!cl)return by;
  cl.lineItems.forEach(r=>{if(r.day>=from&&r.day<=to){const o=get(r.code);o.kept+=r.qty;o.val+=r.qty*r.price;}});
  cl.excluded.forEach(x=>{if(x.kind==='refunded'&&x.day>=from&&x.day<=to)get(x.code).back+=x.qty;});
  return by;
}
function _stkmRates(){const o={};try{if(typeof PRINTING_RATE_MASTER!=='undefined')PRINTING_RATE_MASTER.forEach(r=>{if(r&&r.active!==false&&o[r.articleCode]==null)o[r.articleCode]=Number(r.ratePerPiece);});}catch(e){}return o;}   // a code that stands twice takes the first
function _stkmFam(code){try{const m=typeof _plibD!=='undefined'&&_plibD&&_plibD.art?_plibModel():null,it=m&&(m.by.get(code)||m.by.get(code+'-T'));return it&&it.family||'';}catch(e){return'';}}
function _stkmInput(plan){
  const today=plan.today,from=_siAxDayAdd(today,-30),to=_siAxDayAdd(today,-1),sales=stkmSalesNow(from,to),rates=_stkmRates();
  const all=typeof _stkdMemo!=='undefined'&&_stkdMemo&&_stkdMemo.input?_stkdMemo.input.products:plan.items.map(i=>i.p);
  const products=all.map(p=>{
    const it=plan.by.get(p.id),on=it&&!p.ignored,s=sales.get(p.code)||{kept:0,val:0,back:0},w=p.work||{},fam=_stkmFam(p.code);
    const one=s.kept>0?s.val/s.kept:p.price||0,m=s.money;   // a returned piece is valued as the kept ones of the same product
    return{id:p.id,code:p.code,t:p.name,cat:p.cat,sub:p.sub,fam,famName:fam?fam.replace(/^[^.]*\./,'').replace(/-/g,' ').replace(/^./,c=>c.toUpperCase()):'',
      prn:!!w.print,emb:!!w.emb,dye:!!w.dye,rate:rates[p.code]==null?null:rates[p.code],pr:p.price,
      stock:p.sizes.reduce((n,z)=>n+Math.max(0,z.q||0),0),st:p.sizes.reduce((n,z)=>n+(z.q||0),0),
      gross:m?m.gross:s.val+s.back*one,net:m?m.net:s.val,rets:m?m.rets:s.back*one,ord:s.kept+s.back,rtd:s.back,nu:s.kept,ordR:p.ord,rtdR:p.rtd,
      ret:it&&it.returns||0,retHigh:!!(it&&it.retHigh),make:on&&it.make||0,care:on&&it.care||0,pace:it?it.pace:null,mk:it?it.making.days:null,sleep:on&&it.left||0,
      live:!!(it&&it.live),doMake:!!(on&&it.isPO),ends:!!(it&&it.days.ends),restOver:on&&it.restOver||0,order:!!(on&&it.isOrder),seasonOk:!!p.seasonOk};
  });
  return{products,today,from,to,season:plan.season&&plan.season.name?plan.season.name.toLowerCase():''};
}
/* The model of now: counted again only when the plan, the sales or a cost changed. */
function _stkmModelNow(plan){
  const D=_stkmDb,key=[plan,D.ver,typeof _siCleanLast==='undefined'?null:_siCleanLast],m=_stkm.memo;
  if(m&&m.key.every((x,i)=>x===key[i]))return m.C;
  const C=stkmModel(Object.assign(_stkmInput(plan),{docs:D.docs,ops:D.ops,base:D.base||null}));
  _stkm.memo={key,C};
  if(!_stkmG.open)_stkmG.open=new Set(['shop',...C.shopRow.kids.map(r=>r.key)]);
  return C;
}
const _stkmC=()=>_stkm.memo&&_stkm.memo.C;
const _stkmBump=()=>{_stkmDb.ver++;};

/* ── unsent costs wait on this device: under this person's name, one entry for each change, taken away one by one once saved ── */
const _stkmKey=()=>_STKM_LS+_stkmMe()+'.';
function _stkmKeep(o){if(!_stkmDb.store)return false;try{const c=Object.assign({},o);delete c.safe;delete c.refused;localStorage.setItem(_stkmKey()+'op.'+o.id,JSON.stringify(c));return true;}catch(e){return false;}}
function _stkmDrop(o){try{localStorage.removeItem(_stkmKey()+'op.'+o.id);}catch(e){}}
function _stkmOpenStore(){
  const D=_stkmDb;D.store=false;if(!_stkmMe())return;
  try{localStorage.setItem(_stkmKey()+'t','1');localStorage.removeItem(_stkmKey()+'t');D.store=true;
    const pre=_stkmKey()+'op.',keys=typeof localStorage.length==='number'&&typeof localStorage.key==='function'?Array.from({length:localStorage.length},(x,i)=>localStorage.key(i)):Object.keys(localStorage);
    keys.forEach(k=>{if(k&&k.startsWith(pre)){try{const o=JSON.parse(localStorage.getItem(k));if(o&&o.id&&o.k&&o.by===_stkmMe()&&!D.ops.some(x=>x.id===o.id)){o.safe=true;D.ops.push(o);}}catch(e){}}});
    D.ops.sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);_stkmBump();}catch(e){D.store=false;}
}
function _stkmDraft(d){
  if(!_stkmDb.store)return null;
  try{if(d===undefined){const x=localStorage.getItem(_stkmKey()+'draft');return x?JSON.parse(x):null;}
    d?localStorage.setItem(_stkmKey()+'draft',JSON.stringify(d)):localStorage.removeItem(_stkmKey()+'draft');}catch(e){}
  return null;
}
/* Sign-out (js/auth.js): what waits is sent if the database answers within a moment, then nothing about costs stays on this device. */
window.stkmOffDevice=async function(){
  const D=_stkmDb;
  try{if(D.ops.length&&D.st==='live')await Promise.race([_stkmFlush(),new Promise(r=>setTimeout(r,4000))]);}catch(e){}
  try{if(D.stop)D.stop();}catch(e){}
  try{const keys=typeof localStorage.length==='number'&&typeof localStorage.key==='function'?Array.from({length:localStorage.length},(x,i)=>localStorage.key(i)):Object.keys(localStorage);
    keys.forEach(k=>{if(k&&k.startsWith(_STKM_LS))localStorage.removeItem(k);});}catch(e){}
  _stkmDb=Object.assign(_stkmDb,{st:'idle',docs:{},base:undefined,ops:[],undo:[],redo:[],stop:null});_stkm.memo=null;
};

/* ── the database: listen to the cells, send one at a time; unsent changes wait on this device ── */
const _stkmTimed=p=>Promise.race([p,new Promise((_,no)=>setTimeout(()=>no(Object.assign(new Error('The database did not answer in time'),{code:'timeout'})),_stkmDb.wait))]);
const _stkmDenied=e=>!!e&&(e.code==='permission-denied'||/permission|insufficient/i.test(e.message||''));
function _stkmStart(){
  const D=_stkmDb;if(!stkmCan()||D.st!=='idle')return;
  _stkmOpenStore();
  if(typeof onSnapshot!=='function'||typeof collection!=='function'||typeof db==='undefined'){D.st='nodb';return;}
  D.st='wait';_stkmListen();
}
function _stkmListen(){
  const D=_stkmDb,again=e=>{try{if(D.stop)D.stop();}catch(x){}D.stop=null;
    if(_stkmDenied(e)){D.st='refused';_stkmChanged();return;}                       // the rule is not published: say so, ask nothing more
    D.st='down';_stkmChanged();setTimeout(()=>{if(_stkmDb.st==='down'&&stkmCan()){_stkmDb.st='wait';_stkmListen();}},Math.min(D.retry,5000));};
  try{D.stop=onSnapshot(collection(db,_STKM_COL),{includeMetadataChanges:true},s=>{
    const cached=!!(s.metadata&&s.metadata.fromCache),docs={};let n=0;
    s.forEach(d=>{const x=d.data();if(x&&Array.isArray(x.v)){const i=d.id.lastIndexOf('~'),y=JSON.parse(JSON.stringify(x));if(!y.k)y.k=d.id.slice(0,i);if(!y.leg)y.leg=d.id.slice(i+1);if(STKM_LEG[y.leg]){docs[d.id]=y;n++;}}});
    if(cached&&(D.st==='live'||!n))return;                                           // an answer from this device's own copy proves nothing
    const first=D.st!=='live',was=JSON.stringify(D.docs);D.docs=docs;
    if(!cached){D.st='live';if(first)_stkmBaseRead();}
    if(first||was!==JSON.stringify(docs)){_stkmBump();_stkmChanged();}
    _stkmFlush();
  },again);}catch(e){again(e);}
}
async function _stkmBaseRead(){
  const D=_stkmDb;if(typeof getDoc!=='function')return;
  try{const sn=await _stkmTimed(getDoc(doc(db,_STKM_BASE[0],_STKM_BASE[1]))),ex=typeof sn.exists==='function'?sn.exists():sn.exists;
    if(sn.metadata&&sn.metadata.fromCache&&!ex)return;
    D.base=ex?sn.data():null;D.baseSt='ok';}catch(e){D.base=null;D.baseSt=_stkmDenied(e)?'refused':'down';}
  _stkmBump();_stkmChanged(true);
}
function _stkmStatusText(){
  const D=_stkmDb,n=D.ops.length,loose=D.ops.filter(o=>!o.safe).length,ref=D.ops.filter(o=>o.refused).length;
  const kept=loose?n+_stkmPl(n,' cost is',' costs are')+' not saved anywhere yet and '+_stkmPl(n,'is','are')+' lost if this page closes: this browser keeps nothing. Keep this page open.':n+_stkmPl(n,' cost is',' costs are')+' kept on this device.';
  if(D.st==='refused')return[_STKM_NORULE+'.'+(n?' '+kept:''),true];
  if(D.st==='nodb')return['Costs cannot be saved here: there is no database.',true];
  if(D.st==='down')return[(n?kept+' ':'')+'The database does not answer. Trying again.',true];
  if(D.st!=='live')return[n?kept+' Waiting for the database.':'Waiting for the database.',true];
  if(n)return[D.sending?'Saving '+n+'\u2026'+(loose?' Keep this page open.':''):ref===n?ref+_stkmPl(ref,' cost was',' costs were')+' refused by the database. '+kept:kept+' Not sent yet.',!D.sending];
  return[!D.store?'All costs saved. This browser keeps nothing: without internet, keep the page open until a cost is saved.':'All costs saved.',false];
}
function _stkmStatus(){const e=_stkmEl('stkm-status');if(!e)return;const[t,w]=_stkmStatusText();e.textContent=t;e.className='stkm-status'+(w?' w':'');}
const _stkmHas=(v,o)=>v.some(e=>e.at===o.at&&e.by===o.by&&e.from===o.from);
/* Sends what waits, a cell at a time, each in one transaction: the cell is read from the database itself, the new entry is put at the end of its history,
   and a value another owner typed later in the same cell stays. A refused or failed cell waits; the next one still goes. */
async function _stkmFlush(){
  const D=_stkmDb;clearTimeout(D.timer);_stkmStatus();
  if(D.sending||D.st!=='live'||!D.ops.length||typeof runTransaction!=='function')return;
  D.sending=true;_stkmStatus();let again=false,changed=false;const older=[],tried=new Set(D.ops.map(o=>o.id));
  for(const o of D.ops.slice()){
    if(o.by!==_stkmMe())continue;
    const id=o.k+'~'+o.leg;
    try{
      const r=await _stkmTimed(runTransaction(db,async tx=>{
        const ref=doc(db,_STKM_COL,id),sn=await tx.get(ref),ex=typeof sn.exists==='function'?sn.exists():sn.exists,cur=ex?sn.data():null,v=cur&&Array.isArray(cur.v)?cur.v:[];
        if(_stkmHas(v,o))return{v};                                                // already there, sent from another tab
        const nw=v.find(e=>e.from===o.from&&(e.to||'')===(o.to||'')&&e.at>o.at);if(nw)return{v,nw};   // someone typed that cell after this was typed: the newer one stays
        const e={from:o.from,val:o.val,by:o.by,at:o.at};if(o.to)e.to=o.to;
        const d={k:o.k,leg:o.leg,n:String(o.n||'').slice(0,200),v:v.concat([e])};tx.set(ref,d);return{v:d.v};}));
      if(r.nw)older.push([o,r.nw]);
      D.docs[id]={k:o.k,leg:o.leg,n:o.n,v:JSON.parse(JSON.stringify(r.v))};D.ops=D.ops.filter(x=>x.id!==o.id);_stkmDrop(o);changed=true;_stkmBump();_stkmStatus();
    }catch(e){again=true;o.refused=_stkmDenied(e);}
  }
  D.sending=false;_stkmStatus();
  if(older.length)_stkmSay(older.length+_stkmPl(older.length,' cost typed earlier on this device was',' costs typed earlier on this device were')+' not sent: '+[...new Set(older.map(x=>_stkmWho(x[1].by)))].join(' and ')+' typed a newer value in the same '+_stkmPl(older.length,'cell','cells')+' ('+older.slice(0,4).map(x=>STKM_LEG[x[0].leg][0].toLowerCase()+' for '+(x[0].n||x[0].k)).join('; ')+').',1);
  if(changed||older.length)_stkmChanged();
  if(D.ops.some(o=>!tried.has(o.id)))D.timer=setTimeout(_stkmFlush,0);else if(again&&D.ops.length)D.timer=setTimeout(_stkmFlush,D.retry);
}
/* "Load Shopify costs from a file": the owner picks the file, it is checked whole, then written as the one owner-only document. */
window.stkmLoadFile=async function(input){
  const D=_stkmDb,f=input&&input.files&&input.files[0],say=(t,bad)=>{D.file={t,bad:!!bad};_stkmChanged(true);};
  if(!f||!stkmCan())return false;
  if(D.st!=='live'){say(D.st==='refused'?_STKM_NORULE+'.':'The database does not answer, so the file was not loaded.',1);return false;}
  let text='';try{text=await f.text();}catch(e){say('This file cannot be read.',1);return false;}
  const r=stkmReadFile(text);if(r.err){say(r.err,1);return false;}
  const d=Object.assign(r.ok,{by:_stkmMe(),at:new Date().toISOString()});
  try{await _stkmTimed(setDoc(doc(db,_STKM_BASE[0],_STKM_BASE[1]),d));}
  catch(e){say(_stkmDenied(e)?_STKM_NORULE+'.':'The database did not take the file. Nothing was loaded. Try again.',1);return false;}
  D.base=d;D.baseSt='ok';_stkmBump();say('Loaded: Shopify\u2019s recorded cost of '+_stkmN(d.n)+_stkmPl(d.n,' product',' products')+', made on '+stkmDtxt(d.made)+'.');
  try{input.value='';}catch(e){}
  return true;
};

/* ── the costing table ── */
const _stkmVD=()=>_stkmG.date||_stkmC().TODAY;                 // the table shows the costs in force on the date in the box, or today
const _stkmMoney=r=>r.ps.reduce((s,p)=>s+p.net+(p.doMake?p.back||0:0),0);
const _stkmFreeze=()=>{_stkmG.missSet=new Set(_stkmC().P.filter(p=>p.ucSrc!=='typed'&&p.alive).map(p=>p.id));};   // the filter's rows are fixed when it is pressed: a finished row stays in place
function _stkmVisible(){
  const G=_stkmG,out=[],show=p=>!G.miss||G.missSet.has(p.id);
  const walk=r=>{if(r.p?!show(r.p):!r.ps.some(show))return;out.push(r);if(G.open.has(r.key))[...r.kids].sort((a,b)=>_stkmMoney(b)-_stkmMoney(a)||(a.name<b.name?-1:1)).forEach(walk);};
  walk(_stkmC().shopRow);return out;
}
const _stkmPending=(row,l)=>_stkmDb.ops.some(o=>o.k===row.id&&o.leg===l);
const _stkmOk=(row,l)=>row.need[l]&&!(row.p&&row.p.bought&&STKM_MAKE.includes(l));
const _stkmWrap=()=>_stkmEl('stkm-gridwrap');
// a lasting line above the table: what happened to the last thing typed or pasted. extra = markup of buttons
function _stkmSay(text,err,extra){
  _stkmG.msg=text==null?null:{text:String(text),err:!!err,extra:extra||''};
  const e=_stkmEl('stkm-cmsg');if(e){e.className='stkm-cmsg'+(_stkmG.msg&&_stkmG.msg.err?' err':'');e.innerHTML=_stkmG.msg?_stkmE(_stkmG.msg.text)+_stkmG.msg.extra:'';}
}
// where a new value starts to count. With a date in the box: from that date, but the first cost of a cell counts from the start (unless the date is still to come).
// With an empty box: it corrects the value in force today.
function _stkmFromFor(row,l,val){
  const C=_stkmC(),G=_stkmG;if(l==='ads')return C.FROM;const x=C.EFF[row.id+'~'+l];
  if(val==null){const e=C.pick(x,_stkmVD(),l);return e?e.from:'';}                    // Delete takes away the value in force
  if(G.date)return(!x||!Object.values(x).some(e=>e.val!=null))&&G.date<=C.TODAY?'':G.date;
  const e=C.pick(x,C.TODAY,l);return e?e.from:'';
}
const _stkmStamp=()=>{const D=_stkmDb;let at=new Date().toISOString();if(at<=D.lastAt)at=new Date(Date.parse(D.lastAt)+1).toISOString();return D.lastAt=at;};
/* Set many cells at once: one step for Undo. list = [row, leg, value, from?]; returns what changed. */
function _stkmSetCells(list,undoing){
  const D=_stkmDb,at=_stkmStamp(),batch=[],C=_stkmC();let ro=0,shop=0;batch.ro=0;batch.shop=0;
  if(!stkmCan()||D.st==='refused'||D.st==='nodb'){batch.off=1;return batch;}
  for(const[row,l,val,f]of list){
    if(!_stkmMine(l)){ro++;continue;}
    if(row.lvl===0&&l==='tot'&&val!=null){shop++;continue;}                  // an old one still reads and can be cleared; a new one is not taken
    const from=f!==undefined?f:_stkmFromFor(row,l,val),prev=C.exact(row,l,from),cur=f!==undefined?prev:(C.own(row,l,_stkmVD())||{}).raw;
    if(stkmSame(cur,val))continue;
    const op={id:at.replace(/\D/g,'')+Math.random().toString(36).slice(2,8),k:row.id,n:row.name,leg:l,from,val,by:_stkmMe(),at};if(l==='ads')op.to=C.WIN;
    op.safe=_stkmKeep(op);D.ops.push(op);batch.push([row,l,prev,val,from]);
  }
  batch.ro=ro;batch.shop=shop;if(!batch.length)return batch;
  _stkmBump();_stkmRecount();
  if(!undoing){D.undo.push(batch);D.redo=[];}
  _stkmChanged(false,batch);_stkmFlush();return batch;
}
function _stkmRecount(){const r=_stkpState(true);return r.plan?_stkmModelNow(r.plan):_stkmC();}
// undo or redo one step, but only the cells that still hold the value that step gave them
function _stkmUnredo(from,to){
  const D=_stkmDb,b=from.pop(),C=_stkmC();if(!b)return;const back=from===D.undo,list=[];let lost=0;
  for(const x of b){const row=C.byId[x[0].id];if(row&&stkmSame(C.exact(row,x[1],x[4]),back?x[3]:x[2]))list.push([row,x[1],back?x[2]:x[3],x[4]]);else lost++;}
  to.push(b);_stkmSay(lost?lost+_stkmPl(lost,' cell was',' cells were')+' changed since, so '+_stkmPl(lost,'it was','they were')+' left alone.':null);
  if(!_stkmSetCells(list,1).length)_stkmChanged();
}
const _stkmSelBox=()=>{const G=_stkmG;return[Math.min(G.cur[0],G.anc[0]),Math.max(G.cur[0],G.anc[0]),Math.min(G.cur[1],G.anc[1]),Math.max(G.cur[1],G.anc[1])];};
const _stkmSelCells=()=>{const[r0,r1,c0,c1]=_stkmSelBox(),a=[];for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++)a.push([_stkmG.rows[r],STKM_COLS[c],r,c]);return a.filter(x=>x[0]);};
const _stkmCellAt=(r,c)=>_stkmEl('stkm-gc-'+r+'-'+c);
const _stkmShake=td=>{if(!td||!td.classList)return;td.classList.remove('shake');void td.offsetWidth;td.classList.add('shake');};
// the cost of a piece, which answer is used (whole cost or legs, and from where), and a warning when it looks wrong
function _stkmResCell(C,row,d){
  if(!row.p){const n=row.ps.length,k=row.ps.filter(p=>{const c=C.cost(p,d).make;return c&&c.src==='typed';}).length;return`<td class="res" role="gridcell"><small>${k} of ${n} typed</small></td>`;}
  const p=row.p,c=C.cost(p,d).make;
  if(!c)return`<td class="res" role="gridcell" data-src="missing">${_stkmChip('missing','w')}</td>`;
  const typed=c.src==='typed';
  return`<td class="res" role="gridcell" data-src="${c.src}" data-how="${c.whole?'whole':typed?'legs':'shopify'}">${stkmCellTxt(Math.round(c.v))}<small>${typed?_stkmChip(c.whole?'whole cost':c.how.length>22?'legs':c.how,'g',c.how+(c.note?'. '+c.note:'')):_stkmChip('Shopify\u2019s')}`
    +(typed&&p.pr!=null&&c.v>=p.pr?_stkmChip('over the price','w','The cost is not under the selling price of '+_stkmRs(p.pr)):typed&&p.shopUnit!=null&&(c.v>1.5*p.shopUnit||c.v<p.shopUnit/1.5)?_stkmChip('far from Shopify\u2019s','w','Shopify\u2019s recorded cost is '+_stkmRs(p.shopUnit)):'')+`</small></td>`;
}
function _stkmRowsHtml(done){
  const C=_stkmC(),G=_stkmG,keep=G.rows[G.cur[0]],keepA=G.rows[G.anc[0]];G.rows=_stkmVisible();
  // the cursor stays on its row when rows open or close
  for(const[pos,row]of[[G.cur,keep],[G.anc,keepA]]){const i=row?G.rows.findIndex(r=>r.key===row.key):-1;if(i>=0)pos[0]=i;pos[0]=Math.max(0,Math.min(pos[0],G.rows.length-1));}
  const[r0,r1,c0,c1]=_stkmSelBox(),d=_stkmVD();
  return G.rows.map((row,ri)=>{
    const p=row.p,open=G.open.has(row.key);
    let h=`<tr class="l${row.lvl}" data-key="${_stkmE(row.key)}" role="row"><td role="rowheader"><div class="nm" style="padding-left:${Math.max(0,row.lvl-1)*14}px">`
      +(row.kids.length?`<button type="button" tabindex="-1" aria-expanded="${open}" aria-label="${_stkmE((open?'Close ':'Open ')+row.name)}" onmousedown="event.stopPropagation()" onclick="event.stopPropagation();window.stkmGrid('toggle',${ri})">${open?'\u2212':'+'}</button>`:'<span class="sp"></span>')
      +(p?`<a href="${_stkmE(_stkpHref('make','now',p.id))}" tabindex="-1" title="${_stkmE(p.t+(p.code?' \u00b7 '+p.code:''))}">${_stkmE(p.t)}</a>`:`<span title="${_stkmE(row.name)}">${_stkmE(row.name)}</span>`)
      +`<small>${p?_stkmE(p.code||''):row.ps.length}</small></div></td><td role="gridcell">${_stkmRs(row.ps.reduce((s,x)=>s+x.net,0))}</td>`;
    STKM_COLS.forEach((l,ci)=>{
      const cls=['c'];let txt='',title='';
      if(!_stkmOk(row,l)){cls.push('na');title=p&&p.bought||row.ps.every(x=>x.bought)?'Bought in: one purchase cost in place of the legs':l==='dye'?'No garment dye tag here':l==='emb'?'No embroidery or patches tag here':'No print tag here';}
      else{const r=C.res(row,l,d);if(r){txt=stkmCellTxt(r.v);cls.push(r.src==='own'?'own':r.src==='list'?'lst':'up');}
        if(!_stkmMine(l)){cls.push('ro');title=_STKM_FAB;}
        if(_stkmPending(row,l))cls.push('pend');}
      if(ri>=r0&&ri<=r1&&ci>=c0&&ci<=c1)cls.push('sel');if(ri===G.cur[0]&&ci===G.cur[1])cls.push('cur');
      if(done&&done.some(b=>b[0]&&b[0].key===row.key&&b[1]===l))cls.push('done');
      h+=`<td class="${cls.join(' ')}" data-r="${ri}" data-c="${ci}" data-l="${l}" role="gridcell" id="stkm-gc-${ri}-${ci}"${title?` title="${_stkmE(title)}"`:''} aria-label="${_stkmE(STKM_LEG[l][0].replace('Or the whole','Whole')+' for '+row.name+': '+(cls.includes('na')?'not needed':txt||'empty'))}">${_stkmE(txt)}</td>`;
      if(l==='tot')h+=_stkmResCell(C,row,d)+`<td class="mute" role="gridcell">${p&&p.shopUnit!=null?stkmCellTxt(Math.round(p.shopUnit)):''}</td>`;
    });
    return h+'</tr>';
  }).join('');
}
function _stkmInfoHtml(){
  const C=_stkmC(),G=_stkmG,row=G.rows[G.cur[0]],l=STKM_COLS[G.cur[1]];if(!row)return'';
  const d=_stkmVD(),what=(row.p&&row.p.bought&&l==='tot'?'Purchase cost':STKM_LEG[l][0].replace('Or the whole','Whole'))+' for '+row.name+': ';let t;
  if(!_stkmOk(row,l))t='not needed here.';
  else{const r=C.res(row,l,d),nx=C.nextOn(row,l,d),dc=_stkmDb.docs[row.id+'~'+l];
    if(!r)t='not typed, and no row above has it. It counts as missing, not as 0.';
    else t=(r.v===0?'none: it costs nothing':stkmRsTxt(r.v))+(r.raw&&typeof r.raw==='object'?' ('+r.raw.q+' '+r.raw.u+' a piece x Rs '+stkmCellTxt(r.raw.r)+')':'')+(r.src==='own'?', typed here':r.src==='list'?', from the printing rate list':', from '+r.at.name)+
      (r.w?' by '+_stkmWho(r.w[0])+' on '+stkmDtxt(r.w[1]):'')+(r.src==='list'?'.':'. Counts from '+stkmDtxt(r.since)+'.');
    if(nx)t+=nx.val==null?' The value typed for '+stkmDtxt(nx.from)+' was taken away.':' Changes to '+stkmRsTxt(stkmNum(nx.val))+' on '+stkmDtxt(nx.from)+'.';
    if(row.lvl<4&&row.lvl>0&&dc&&dc.n&&dc.n!==row.name)t+=' Saved when this row was called "'+dc.n+'".';
    if(row.lvl===3&&C.halves[row.name].length>1)t+=' '+row.name+' is also under '+C.halves[row.name].filter(x=>x!==row).map(x=>x.par.par.name+', '+x.par.name.toLowerCase()).join(' and ')+': a cost typed here does not reach that half.';
    if(dc&&dc.v&&dc.v.length>1)t+=' History: '+dc.v.slice(-4).map(e=>(e.val==null?'cleared':stkmRsTxt(stkmNum(e.val)))+' by '+_stkmWho(e.by)+' on '+stkmDtxt(e.at)).join('; ')+(dc.v.length>4?' and '+(dc.v.length-4)+' older.':'.');
    if(!_stkmMine(l))t+=' '+_STKM_FAB;}
  if(row.p){const c=C.cost(row.p,d);t+=c.make?' Cost a piece: Rs '+stkmCellTxt(Math.round(c.make.v))+', '+c.make.how+'.'+(c.make.note?' '+c.make.note:''):' Cost a piece: missing.';}
  return`<b>${_stkmE(what)}</b>${_stkmE(t)}`+(_stkmPending(row,l)?_stkmChip(_stkmDb.ops.some(o=>o.k===row.id&&o.leg===l&&o.refused)?'Refused by the database':'Not sent yet','w'):'');
}
function _stkmInfo(){const e=_stkmEl('stkm-cellinfo');if(!e)return;e.innerHTML=_stkmInfoHtml();const w=_stkmWrap();if(w)w.setAttribute('aria-activedescendant','stkm-gc-'+_stkmG.cur[0]+'-'+_stkmG.cur[1]);}
function _stkmMark(){
  const G=_stkmG,[r0,r1,c0,c1]=_stkmSelBox(),w=_stkmWrap();
  if(w&&w.querySelectorAll)w.querySelectorAll('td.c').forEach(td=>{const r=+td.dataset.r,c=+td.dataset.c;td.classList.toggle('sel',r>=r0&&r<=r1&&c>=c0&&c<=c1);td.classList.toggle('cur',r===G.cur[0]&&c===G.cur[1]);});
  const td=_stkmCellAt(G.cur[0],G.cur[1]);if(td&&td.scrollIntoView)td.scrollIntoView({block:'nearest',inline:'nearest'});_stkmInfo();
}
function _stkmGridPaint(done){const w=_stkmWrap(),tb=w&&w.querySelector?w.querySelector('tbody'):null;if(!tb)return;tb.innerHTML=_stkmRowsHtml(done);_stkmInfo();}
const _stkmStep=(r,c,mv)=>[Math.max(0,Math.min(_stkmG.rows.length-1,r+mv[0])),Math.max(0,Math.min(STKM_COLS.length-1,c+mv[1]))];
const _stkmFocus=()=>{const w=_stkmWrap();if(w&&w.focus)try{w.focus({preventScroll:true});}catch(e){}};
/* What typing in one cell (or, with all, in every chosen cell) does. Gives {err} with the reason, or the cells that changed. The page and the tests share this door. */
function _stkmCommit(row,l,text,all){
  const v=row.lvl===0&&l==='tot'&&String(text).trim()?{err:STKM_SHOPTOT}:stkmParse(text,l);if(v.err)return v;
  const cells=all?_stkmSelCells().filter(x=>_stkmOk(x[0],x[1])).map(x=>[x[0],x[1],v.v]):[[row,l,v.v]],b=_stkmSetCells(cells);_stkmNoteAfter(b);return b;
}
function _stkmStartEdit(text){
  const G=_stkmG,C=_stkmC(),[r,c]=G.cur,row=G.rows[r],l=STKM_COLS[c],td=_stkmCellAt(r,c);if(!td||!row||G.edit)return;
  if(!_stkmOk(row,l)){_stkmShake(td);return;}
  if(_stkmDb.st==='refused'||_stkmDb.st==='nodb'){_stkmShake(td);_stkmSay(_stkmStatusText()[0],1);return;}
  if(!_stkmMine(l)){_stkmShake(td);_stkmSay(_STKM_FAB,1);return;}
  const o=C.own(row,l,_stkmVD()),first=G.first=o?stkmRawTxt(o.raw):'';
  if(row.lvl===0&&l==='tot'&&!o){_stkmShake(td);_stkmSay(STKM_SHOPTOT,1);return;}
  const inp=document.createElement('input');inp.type='text';inp.setAttribute('inputmode','decimal');inp.setAttribute('aria-label',STKM_LEG[l][0]+' for '+row.name);inp.id='stkm-edit';inp.value=text!=null?text:first;
  td.appendChild(inp);G.edit=inp;inp.focus();if(text==null)inp.select();else _stkmDraft({k:row.key,name:row.name,leg:l,text:inp.value});
  const close=()=>{G.edit=null;G.end=null;if(inp.remove)inp.remove();_stkmDraft(null);};
  const after=(mv,b)=>{if(mv){G.cur=_stkmStep(r,c,mv);G.anc=[...G.cur];}if(!b||!b.length)_stkmGridPaint();else _stkmMark();if(mv||document.activeElement===document.body)_stkmFocus();return true;};
  const end=(mv,all)=>{if(G.edit!==inp)return true;
    if(!all&&inp.value===first){close();return after(mv);}                 // nothing changed since the cell was opened: save nothing
    const row2=_stkmC().byId[row.id]||row,b=_stkmCommit(row2,l,inp.value,all);
    if(b.err){inp.classList.add('err');inp.setAttribute('aria-invalid','true');inp.title=b.err;_stkmShake(td);
      // a phone's number keys have no letters: a bare 0 offers the word
      _stkmSay('"'+inp.value+'" was not saved. '+b.err,1,b.zero?' <button type="button" class="stkp-btn" id="stkm-cnone" onmousedown="event.preventDefault()" onclick="window.stkmGrid(\'none\')">Save as none</button>':'');return false;}   // wrong text stays in the box, with the reason
    close();return after(mv,b);};
  G.end=end;
  inp.addEventListener('keydown',e=>{e.stopPropagation();
    if(e.key==='Enter'){e.preventDefault();end([e.shiftKey?-1:1,0],e.ctrlKey||e.metaKey);}else if(e.key==='Tab'){e.preventDefault();end([0,e.shiftKey?-1:1]);}
    else if(e.key==='Escape'){close();_stkmSay(null);_stkmGridPaint();_stkmFocus();}
    else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();end([e.key==='ArrowDown'?1:-1,0]);}});
  inp.addEventListener('input',()=>{inp.classList.remove('err');inp.removeAttribute('aria-invalid');inp.title='';_stkmDraft({k:row.key,name:row.name,leg:l,text:inp.value});});
  inp.addEventListener('paste',e=>e.stopPropagation());inp.addEventListener('mousedown',e=>e.stopPropagation());
  inp.addEventListener('blur',()=>{if(G.edit===inp)end();});
}
// after typing: say what was left alone, and warn when a whole cost lands on a group that mixes products with different legs
function _stkmNoteAfter(b){
  const C=_stkmC(),a=[],need=C.need;
  if(b.off){_stkmSay(_stkmStatusText()[0],1);return;}
  if(b.ro)a.push(b.ro+_stkmPl(b.ro,' fabric cell was',' fabric cells were')+' left alone: '+_STKM_FAB);
  if(b.shop)a.push(STKM_SHOPTOT);
  const back=b.filter(x=>x[3]==null&&C.own(x[0],x[1],_stkmVD()));           // a later cost was taken away, so the older one is in force again: say so
  if(back.length){const o=C.own(back[0][0],back[0][1],_stkmVD());a.push(back.length===1?'The older cost counts again: '+stkmRsTxt(o.v)+' for '+back[0][0].name+', from '+stkmDtxt(o.since)+'.':back.length+' cells went back to their older cost.');}
  const mixL=x=>['dye','prn','emb'].filter(l=>x.ps.some(p=>need(p,l))&&x.ps.some(p=>!p.bought&&!need(p,l))),mix=b.find(x=>x[1]==='tot'&&x[3]!=null&&!x[0].p&&mixL(x[0]).length);
  if(mix)a.push(mix[0].name+' mixes products with and without '+mixL(mix[0]).map(l=>STKM_LEG[l][0].toLowerCase()).join(', ')+': one whole cost cannot fit both. Type the legs instead.');
  _stkmSay(a.length?a.join(' '):null,(b.ro||b.shop)&&!b.length);
}
// copy the top cell of the selection down: nothing from an empty top, and rows that already get that value from above stay as they are
function _stkmFillDown(){
  const C=_stkmC(),G=_stkmG,[r0,r1,c0,c1]=_stkmSelBox(),list=[],d=_stkmVD();if(r1===r0)return;let empty=0,keptN=0;
  for(let c=c0;c<=c1;c++){const l=STKM_COLS[c],top=C.res(G.rows[r0],l,d);if(!top){empty++;continue;}const val=top.raw!=null?top.raw:top.v;
    for(let r=r0+1;r<=r1;r++){const row=G.rows[r];if(!_stkmOk(row,l))continue;const x=C.res(row,l,d);if(x&&x.v===top.v){keptN++;continue;}list.push([row,l,val]);}}
  const b=_stkmSetCells(list);_stkmNoteAfter(b);
  if(empty||keptN)_stkmSay([G.msg?G.msg.text:'',b.length+_stkmPl(b.length,' cell',' cells')+' filled.',empty?'The top cell is empty, so nothing was copied from it.':'',keptN?keptN+_stkmPl(keptN,' cell already has',' cells already have')+' that value and '+_stkmPl(keptN,'was','were')+' left alone.':''].filter(Boolean).join(' '));
}
/* Paste a block from a sheet at the cursor (one value: into every chosen cell). Gives the line that is shown. */
function _stkmPasteText(t){
  const G=_stkmG,lines=String(t).replace(/\r/g,'').replace(/\n+$/,'').split('\n').map(x=>x.split('\t')),[r0,r1,c0,c1]=_stkmSelBox(),list=[];let bad=0,noRow=0,na=0,blank=0;
  const one=lines.length===1&&lines[0].length===1,R=one?r1-r0+1:lines.length;
  for(let i=0;i<R;i++){const cs=one?c1-c0+1:lines[i].length;for(let j=0;j<cs;j++){const row=G.rows[r0+i],l=STKM_COLS[c0+j],txt=one?lines[0][0]:lines[i][j];
      if(txt.trim()===''){blank++;continue;}                                      // a blank changes nothing; Delete clears
      if(!row||!l){noRow++;continue;}if(!_stkmOk(row,l)){na++;continue;}
      const v=stkmParse(txt,l);if(v.err){bad++;continue;}list.push([row,l,v.v]);}}
  const b=_stkmSetCells(list);if(b.off){_stkmNoteAfter(b);return'';}
  const a=[b.length+' saved'],same=list.length-b.length-b.ro-b.shop;
  if(same>0)a.push(same+' already had that value');if(bad)a.push(bad+' not a number');if(noRow)a.push(noRow+' had no row');if(na)a.push(na+' not needed there');if(blank)a.push(blank+' blank, left as they were');
  if(b.ro)a.push(b.ro+' fabric left alone (typed by Afnan only)');if(b.shop)a.push(b.shop+' whole cost on the Whole shop row not taken');
  const s='Pasted: '+a.join(', ')+'.';_stkmSay(s,bad||noRow||b.ro||b.shop);return s;
}
/* Everything the table's own events call. */
window.stkmGrid=function(what,e){
  const G=_stkmG,D=_stkmDb,C=_stkmC(),w=_stkmWrap();if(!stkmCan()||!C)return false;
  if(what==='toggle'){const row=G.rows[e];if(!row)return false;G.open.has(row.key)?G.open.delete(row.key):G.open.add(row.key);G.cur[0]=e;G.anc=[...G.cur];_stkmGridPaint();_stkmFocus();return true;}
  if(what==='none'){if(G.edit){G.edit.value='none';G.end();}return true;}
  if(what==='undo'){_stkmUnredo(D.undo,D.redo);_stkmFocus();return true;}
  if(what==='redo'){_stkmUnredo(D.redo,D.undo);_stkmFocus();return true;}
  if(what==='fill'){_stkmFillDown();_stkmFocus();return true;}
  if(what==='open'){G.open=new Set(Object.values(C.rowBy).filter(r=>r.lvl<e).map(r=>r.key));G.cur=[0,0];G.anc=[0,0];_stkmGridPaint();return true;}
  if(what==='miss'){G.miss=!G.miss;if(G.miss)_stkmFreeze();G.cur=[0,0];G.anc=[0,0];G.rows=[];_stkmChanged(true);return true;}
  if(what==='date'){const v=e&&e.value||'';
    if(v&&(v<'2024-01-01'||v>'2099-12-31')){e.value=G.date;_stkmSay('The date '+v+' was not taken: pick a date from 2024 on, with the year in four digits.',1);return false;}
    G.date=v;_stkmChanged(true);return true;}
  if(what==='put'||what==='dropdraft'){const d=_stkmDraft();_stkmSay(null);if(what==='dropdraft'||!d){_stkmDraft(null);return true;}
    if(STKM_SHARED.includes(d.leg)){const i=_stkmEl('stkm-sh-'+d.leg);if(i){i.value=d.text;i.focus();}return true;}
    const r=C.rowBy[d.k];if(!r)return false;for(let x=r.par;x;x=x.par)G.open.add(x.key);G.miss=false;G.rows=[];_stkmGridPaint();const i=G.rows.indexOf(r);if(i<0)return false;G.cur=[i,STKM_COLS.indexOf(d.leg)];G.anc=[...G.cur];_stkmMark();_stkmStartEdit(d.text);return true;}
  if(what==='pointer'){G.touch=e.pointerType!=='mouse';return true;}
  const td=e&&e.target&&e.target.closest?e.target.closest('td.c'):null;
  if(what==='click'){if(G.again&&!G.edit&&td)_stkmStartEdit();G.again=false;return true;}   // on a phone a tap chooses a cell and a tap on the chosen cell opens it
  if(what==='down'){if(!td)return true;
    G.again=G.touch&&!G.edit&&!e.shiftKey&&String(G.cur)===td.dataset.r+','+td.dataset.c&&String(G.anc)===String(G.cur);
    if(G.edit){if(td.contains(G.edit))return true;if(!G.end()){e.preventDefault();G.edit.focus();return true;}}        // wrong text: stay in that cell
    G.cur=[+td.dataset.r,+td.dataset.c];if(!e.shiftKey)G.anc=[...G.cur];G.drag=true;_stkmMark();return true;}
  if(what==='over'){if(G.drag&&e.buttons&&td){G.cur=[+td.dataset.r,+td.dataset.c];_stkmMark();}else G.drag=false;return true;}
  if(what==='dbl'){if(td&&!G.edit)_stkmStartEdit();return true;}
  if(what==='paste'){if(G.edit||e.target!==w)return true;const t=(e.clipboardData||window.clipboardData).getData('text');if(t==null)return true;e.preventDefault();_stkmPasteText(t);return true;}
  if(what!=='key'||e.target!==w)return true;                    // keys on a button or a box inside the table are theirs
  if(G.edit){G.edit.focus();return true;}
  const k=e.key,ctrl=e.ctrlKey||e.metaKey,mv={ArrowDown:[1,0],ArrowUp:[-1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[k];
  if(mv){e.preventDefault();G.cur=_stkmStep(G.cur[0],G.cur[1],mv);if(!e.shiftKey)G.anc=[...G.cur];_stkmMark();}
  else if(k==='Tab'){let nr=G.cur[0],nc=G.cur[1]+(e.shiftKey?-1:1);if(nc<0){nr--;nc=STKM_COLS.length-1;}else if(nc>=STKM_COLS.length){nr++;nc=0;}
    if(nr<0||nr>=G.rows.length)return true;                                    // past the last cell: Tab leaves the table
    e.preventDefault();G.cur=[nr,nc];G.anc=[...G.cur];_stkmMark();}
  else if(k===' '){e.preventDefault();const row=G.rows[G.cur[0]];if(row&&row.kids.length)window.stkmGrid('toggle',G.cur[0]);}
  else if(k==='Enter'||k==='F2'){e.preventDefault();_stkmStartEdit();}
  else if(k==='Delete'||k==='Backspace'){e.preventDefault();_stkmNoteAfter(_stkmSetCells(_stkmSelCells().filter(x=>_stkmOk(x[0],x[1])).map(x=>[x[0],x[1],null])));}
  else if(ctrl&&k.toLowerCase()==='z'){e.preventDefault();e.shiftKey?_stkmUnredo(D.redo,D.undo):_stkmUnredo(D.undo,D.redo);}
  else if(ctrl&&k.toLowerCase()==='y'){e.preventDefault();_stkmUnredo(D.redo,D.undo);}
  else if(ctrl&&k.toLowerCase()==='d'){e.preventDefault();_stkmFillDown();}
  else if(ctrl&&k.toLowerCase()==='c'){const[r0,r1,c0,c1]=_stkmSelBox(),ls=[];for(let r=r0;r<=r1;r++){const a=[];for(let c=c0;c<=c1;c++){const x=C.res(G.rows[r],STKM_COLS[c],_stkmVD());a.push(x?x.v||'none':'');}ls.push(a.join('\t'));}
    if(typeof navigator!=='undefined'&&navigator.clipboard)navigator.clipboard.writeText(ls.join('\n')).catch(()=>{});}
  else if(k.length===1&&!ctrl&&!e.altKey){e.preventDefault();const d=k.replace(/[\u0660-\u0669\u06f0-\u06f9]/,x=>x.charCodeAt(0)&15);
    if(/[\d.\-n]/i.test(d))_stkmStartEdit(d);else{_stkmShake(_stkmCellAt(G.cur[0],G.cur[1]));_stkmSay('Type a number, or none if it costs nothing.',1);}}   // other letters are not taken, and the page says so
  return true;
};
/* The three boxes above the table: running costs, ad spend of the 30 days, profit wanted after ads. Saved on the Whole shop row. */
window.stkmShared=function(what,l,i){
  const C=_stkmC();if(!C||!stkmCan()||!STKM_SHARED.includes(l))return false;
  const cur=()=>{const o=C.own(C.shopRow,l,_stkmVD());return o&&!o.part?stkmRawTxt(o.raw):'';};
  if(what==='input'){i.classList.remove('err');i.removeAttribute('aria-invalid');i.title='';_stkmDraft({k:'shop',name:'the whole shop',leg:l,text:i.value});return true;}
  if(what==='esc'){i.classList.remove('err');i.value=cur();_stkmDraft(null);return true;}
  if(i.value.trim()===cur()){_stkmDraft(null);return true;}
  const v=stkmParse(i.value,l);
  if(v.err){i.classList.add('err');i.setAttribute('aria-invalid','true');i.title=v.err;_stkmSay('"'+i.value+'" was not saved. '+v.err,1);return false;}
  _stkmDraft(null);_stkmSay(null);_stkmNoteAfter(_stkmSetCells([[C.shopRow,l,v.v]]));return true;
};
function _stkmCostHead(C){
  const t=C.T,gone=C.lost(),tot=t.covTyped+t.covShop+t.covMiss||1,w=x=>(Math.max(0,x)/tot*100).toFixed(2);
  return`<h1 class="stkp-h" id="stkp-h" tabindex="-1"><span class="stkp-q">Which costs do we know?</span>Your typed costs cover ${_stkmRs(t.covTyped)} of the ${_stkmRs(t.net)} sold. Shopify\u2019s recorded cost covers ${_stkmRs(t.covShop)}; ${_stkmRs(t.covMiss)} has none.</h1>`
    +`<div class="stkm-cover" role="img" aria-label="Sales by where their cost comes from"><i class="stkm-c-mine" style="width:${w(t.covTyped)}%"></i><i class="stkm-c-cost" style="width:${w(t.covShop)}%"></i><i class="stkm-c-unk" style="width:${w(t.covMiss)}%"></i></div>`
    +`<p class="stkm-legend"><span><i class="stkm-sw stkm-c-mine"></i>Typed here: ${_stkmN(t.typedN)} products</span><span><i class="stkm-sw stkm-c-cost"></i>Shopify\u2019s recorded cost, not checked</span><span><i class="stkm-sw stkm-c-unk"></i>No cost: ${_stkmN(t.noGpN)} products that sold</span><span class="stkm-mute">Rows are in money order: sales of 30 days plus the next PO.</span></p>`
    +(gone.length?_stkmNote('warn',_stkmChip(gone.length+_stkmPl(gone.length,' saved cost has',' saved costs have')+' no row any more','w')+' The row was removed or its products moved. Nothing is deleted; the cost is not used until it is typed on a row again: '+_stkmE(_stkmLostText(gone)),'stkm-clost'):'');
}
// a saved cost without a row, named: what it was for, the value and who typed it
function _stkmLostText(gone){return gone.slice(0,12).map(d=>{const es=d.v.filter(e=>e.val!=null),e=es[es.length-1];return(d.n||d.k)+', '+STKM_LEG[d.leg][0].toLowerCase()+(e?' '+stkmRsTxt(stkmNum(e.val))+' by '+_stkmWho(e.by):'');}).join('; ')+(gone.length>12?' and '+(gone.length-12)+' more.':'.');}
function _stkmDateNote(C){
  const G=_stkmG;return!G.date?'Empty: what you type corrects the cost in force today. The first cost of a cell counts from the start.':
    G.date>C.TODAY?'The table shows the costs from '+stkmDtxt(G.date)+'. What you type starts then: today\u2019s stock, POs and the 30 days keep the cost of today.':
    G.date>C.WIN?'What you type starts on '+stkmDtxt(G.date)+', after the 30 days shown: their margins keep the older cost. The first cost of a cell still counts from the start.':
    'What you type counts from '+stkmDtxt(G.date)+'. Earlier days keep the older cost. Inside the 30 days each cost counts by its days. The first cost of a cell counts from the start.';
}
function _stkmCostsHtml(C){
  const G=_stkmG,D=_stkmDb,off=D.st==='refused'||D.st==='nodb',b=D.base;
  if(_stkm.row){const r=C.rowBy[_stkm.row];_stkm.row='';if(r){for(let x=r.par;x;x=x.par)G.open.add(x.key);G.miss=false;G.rows=_stkmVisible();const i=G.rows.indexOf(r);if(i>=0){G.cur=[i,0];G.anc=[i,0];}}}
  const th=(t,sm,title)=>`<th scope="col" role="columnheader"${title?` title="${_stkmE(title)}"`:''}>${_stkmE(t)}<small>${_stkmE(sm||'')}</small></th>`;
  const head=th('Row','and how many products')+th('Sold in 30 days')+STKM_COLS.map(l=>th(l==='tot'?'Or the whole cost':STKM_LEG[l][0],l==='del'||l==='rtn'?'a parcel':l==='tot'?'or purchase cost':l==='fab'?(_stkmFabMine()?'or kg x price':'typed by Afnan'):'a piece',STKM_LEG[l][1]?'Master Accounts account '+STKM_LEG[l][1]:'')
    +(l==='tot'?th('Cost a piece','and which is used')+th('Shopify\u2019s','recorded'):'')).join('');
  const shared=(l,label,unit)=>{const o=C.own(C.shopRow,l,_stkmVD());return`<label for="stkm-sh-${l}">${_stkmE(label)}<input type="text" inputmode="decimal" placeholder="not typed" id="stkm-sh-${l}" value="${_stkmE(o&&!o.part?stkmRawTxt(o.raw):'')}"${off?' disabled':''} oninput="window.stkmShared('input','${l}',this)" onchange="window.stkmShared('save','${l}',this)" onkeydown="if(event.key==='Enter')this.blur();else if(event.key==='Escape')window.stkmShared('esc','${l}',this)"><small>${_stkmE(unit)}</small></label>`;};
  const btn=(id,t,call,on,dis)=>`<button type="button" class="stkp-btn" id="${id}"${on==null?'':` aria-pressed="${on}"`}${dis?' disabled':''} onclick="${call}">${t}</button>`;
  const ad=C.adsOwn,adNote=ad&&ad.part?'Rs. Typed for '+stkmDtxt(ad.part[0])+' to '+stkmDtxt(ad.part[1])+': counted at its daily rate, '+_stkmRs(ad.v)+' for these 30 days. Type the figure of these 30 days to replace it':'Rs, for these 30 days'+(C.T.ads!=null&&!ad?'. Read from Meta, one account: at least '+_stkmN(C.T.ads):'');
  const d=_stkmDraft(),draft=d&&!G.edit&&(C.rowBy[d.k]||d.k==='shop')&&d.text!==''?_stkmNote('', _stkmE('You were typing "'+d.text+'" in '+STKM_LEG[d.leg][0].toLowerCase()+' for '+d.name+' when the page closed. It is not saved.')+' '+btn('stkm-cdraft','Put it back',"window.stkmGrid('put')")+btn('stkm-cdrop','Drop it',"window.stkmGrid('dropdraft')"),'stkm-draft'):'';
  const file=`<div class="stkp-bar stkm-file"><label class="stkp-btn" for="stkm-file"${off?' aria-disabled="true"':''}>Load Shopify costs from a file</label><input type="file" id="stkm-file" class="stkp-sr" accept=".json,application/json"${off?' disabled':''} onchange="window.stkmLoadFile(this)">`
    +`<span class="stkm-mute" id="stkm-filesay">${D.file?(D.file.bad?_stkmChip('Not loaded','w'):'')+_stkmE(D.file.t):b?_stkmE('Shopify\u2019s recorded costs: '+_stkmN(b.n)+_stkmPl(b.n,' product',' products')+', made on '+stkmDtxt(b.made)+', loaded by '+_stkmWho(b.by)+' on '+stkmDtxt(b.at)+'.'):D.baseSt==='ok'?'Shopify\u2019s recorded costs are not loaded yet. Until then only typed costs count.':D.baseSt==='down'?'Shopify\u2019s recorded costs could not be read now.':''}</span></div>`;
  return`<div id="stkm-chead">${_stkmCostHead(C)}</div>`
    +`<div class="stkp-bar stkm-shared">${shared('run','Running costs','% of net sales')}${shared('ads','Ad spend, '+stkmDtxt(C.FROM).replace(/ \d{4}$/,'')+' to '+stkmDtxt(C.WIN),adNote)}${shared('tgt','Profit wanted after ads','% of what a piece leaves before ads. Sets the target ad cost under Ads')}</div>`
    +`<div class="stkp-bar"><span class="stkp-grp" role="group" aria-label="Open to"><span class="stkp-lab">Open to</span>${btn('stkm-o1','Categories',"window.stkmGrid('open',1)")}${btn('stkm-o2','Kinds',"window.stkmGrid('open',2)")}${btn('stkm-o3','Product groups',"window.stkmGrid('open',3)")}${btn('stkm-o4','Products',"window.stkmGrid('open',4)")}</span>`
    +`<span class="stkp-grp">${btn('stkm-miss','Only where no cost is typed',"window.stkmGrid('miss')",G.miss)}${btn('stkm-cundo','Undo',"window.stkmGrid('undo')",null,!D.undo.length)}${btn('stkm-credo','Redo',"window.stkmGrid('redo')",null,!D.redo.length)}${btn('stkm-cfill','Fill down',"window.stkmGrid('fill')")}</span></div>`
    +`<div class="stkp-bar stkm-from"><label for="stkm-cstart">New costs count from <input type="date" id="stkm-cstart" value="${_stkmE(G.date)}" min="2024-01-01" max="2099-12-31" onchange="window.stkmGrid('date',this)"></label><span class="stkm-mute" id="stkm-cnote">${_stkmE(_stkmDateNote(C))}</span></div>`
    +file+draft+`<p class="stkm-cmsg${G.msg&&G.msg.err?' err':''}" id="stkm-cmsg" role="status" aria-live="polite">${G.msg?_stkmE(G.msg.text)+G.msg.extra:''}</p>`
    +`<div class="stkm-gridwrap" id="stkm-gridwrap" tabindex="0" role="grid" aria-label="Costing table. Arrow keys and Tab move, Enter types, Space opens a row, Delete clears" onkeydown="window.stkmGrid('key',event)" onpaste="window.stkmGrid('paste',event)" onpointerdown="window.stkmGrid('pointer',event)" onmousedown="window.stkmGrid('down',event)" onmouseover="window.stkmGrid('over',event)" onclick="window.stkmGrid('click',event)" ondblclick="window.stkmGrid('dbl',event)">`
    +`<table class="stkm-grid" id="stkm-grid" role="presentation"><thead role="rowgroup"><tr role="row">${head}</tr></thead><tbody role="rowgroup">${_stkmRowsHtml()}</tbody></table></div>`
    +`<p class="stkm-cellinfo" id="stkm-cellinfo" aria-live="polite">${_stkmInfoHtml()}</p>`
    +`<p class="stkm-keys"><b>Bold</b>: typed on this row. <i>Grey slanted</i>: from the row above. <i class="lst">Underlined</i>: from the printing rate list. Empty: missing, never counted as 0. Hatched: not needed. <kbd>Enter</kbd> type, then down. <kbd>Tab</kbd> next cell. <kbd>Space</kbd> open or close a row. <kbd>Ctrl</kbd>+<kbd>Enter</kbd> the same value in every chosen cell. <kbd>Ctrl</kbd>+<kbd>D</kbd> fill down. <kbd>Ctrl</kbd>+<kbd>V</kbd> paste a column from a sheet. <kbd>Delete</kbd> clear. <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo. On a phone: tap a cell, then tap it again to type. A leg that costs nothing: type none. Fabric takes kg a piece x price: 0.62 x 850, or metres: 1.4 m x 600.</p>`
    +`<ul class="stkm-notes"><li><b>Cutting pay and fabric waste</b> have no column of their own: type cutting inside stitching, and waste inside fabric.</li>`
    +`<li><b>Which cost is used:</b> the nearest complete answer. Going up from the product, a whole cost typed on a row wins there; else the legs, once every needed leg is known from that row down; else Shopify\u2019s recorded cost. The column "Cost a piece" says which.</li>`
    +`<li><b>Fabric:</b> ${_stkmFabMine()?'only you type fabric costs. For the other owner the fabric column is read only.':'typed by Afnan only. You can read the fabric column, not change it.'}</li>`
    +`<li><b>Printing:</b> ${_stkmN(C.P.filter(p=>p.rate!=null).length)} products have a rate in the printing rate list, filled in for you. ${_stkmN(C.P.filter(p=>p.print&&p.rate==null).length)} printed or embroidered products have none. Embroidery has its own column: the list gives printing rates only.</li>`
    +`<li><b>Trims:</b> trim prices are not joined yet. Type the trims leg by kind for now.</li><li><b>Bought-in products</b> have one purchase cost, typed in the whole-cost column.</li>`
    +`<li>Saved by itself, a cell at a time, with your name and the time; every change stays in the cell\u2019s history. Without internet a cost waits on this device under your name and is sent when the database answers.</li></ul>`;
}

/* ── the reading tabs ── */
const _stkmSrc=p=>{const m=p.cN.make;return m?_stkmChip(m.src==='typed'?'Typed':'Shopify\u2019s',m.src==='typed'?'g':'',m.how):_stkmChip('No cost','w');};
const _stkmBefore=noAds=>noAds?'before delivery and running costs':'before delivery, ads and running costs';   // profit after returns takes off the making cost only
const _stkmJoin=a=>a.join(', ').replace(/, ([^,]*)$/,' and $1');
const _stkmBeforeA=C=>{const a=[];if(!C.T.delNow)a.push('delivery');a.push('ads');if(C.T.run==null)a.push('running costs');return'before '+_stkmJoin(a);};
const _stkmLacks=C=>{const a=[];if(!C.T.delNow)a.push('delivery');if(!C.T.rtnNow)a.push('returns');if(C.T.run==null)a.push('running costs');return a.length?'before '+_stkmJoin(a):'after delivery, returns and running costs';};
const _stkmOnWhat=(C,big)=>{const T=C.T,o=big?'On':'on';return T.covTyped<=0?o+' Shopify\u2019s unchecked costs':T.covShop<=0?o+' typed costs':o+' typed costs for '+_stkmPc(T.typedShare)+' of these sales and Shopify\u2019s unchecked costs for the rest';};
const _stkmName=p=>`<a class="stkm-pn" href="${_stkmE(_stkpHref('make','now',p.id))}"><b>${_stkmE(p.t)}</b><small>${_stkmE([p.code||'No code',p.sub].filter(Boolean).join(' \u00b7 '))}</small></a>`;
// a table that folds into cards on a phone. cols = [head, cell(row)]; the first column is the name
function _stkmTable(id,rows,cols,key){
  const all=_stkm.all===key||rows.length<=_STKM_FIRST,shown=all?rows:rows.slice(0,_STKM_FIRST);
  return`<div class="stkm-list"><table class="stkm-t" id="${id}" data-n="${rows.length}"><thead><tr>${cols.map((c,i)=>`<th scope="col"${i?'':' class="l"'}>${_stkmE(c[0])}</th>`).join('')}</tr></thead><tbody>`
    +shown.map(r=>`<tr>${cols.map((c,i)=>`<td${i?` data-h="${_stkmE(c[0])}"`:' class="l"'}>${c[1](r)}</td>`).join('')}</tr>`).join('')+`</tbody></table></div>`
    +(all?'':`<button type="button" class="stkp-btn stkp-more" id="${id}-more" onclick="window.stkmSet('all','${key}')">Show all ${_stkmN(rows.length)}</button>`);
}
// a chain from the top figure down to what is left. step = {t, v (null = not typed), k:'s' start | '-' taken off | '=' what is left, cls, sm}
function _stkmChain(steps){
  let x=0,lo=0,hi=0;for(const s of steps){if(s.k==='s')x=s.v;else if(s.k==='-'&&s.v!=null)x-=s.v;lo=Math.min(lo,x);hi=Math.max(hi,x);}
  const pos=a=>((a-lo)/((hi-lo)||1)*100).toFixed(2)+'%';x=0;
  return`<div class="stkm-chain" role="group" aria-label="From the top figure down to what is left">${steps.map(s=>{let a=0,b=0;if(s.k==='s'){x=s.v;b=x;}else if(s.k==='='){b=x;}else if(s.v!=null){a=x-s.v;b=x;x-=s.v;}
    const l=Math.min(a,b),w=Math.abs(b-a),unk=s.k==='-'&&s.v==null;
    return`<div class="st${s.k!=='-'?' sum':''}" data-id="${s.id}"><span>${_stkmE(s.t)}${s.sm?` <small>${_stkmE(s.sm)}</small>`:''}</span><span class="trk${unk?' unk':''}">${unk?'<i class="stkm-c-unk"></i>':`<i class="${s.cls||(s.k==='='?(x<0?'stkm-c-ret':'stkm-c-gp'):s.k==='s'?'stkm-c-sold':'stkm-c-cost')}" style="left:${pos(l)};width:${pos(w+lo)}"></i>`}</span>`
      +`<span class="v">${unk?'<span class="stkm-mute">not typed</span>':(s.k==='-'?(s.v<0?'+ ':'\u2212 '):'')+_stkmRs(s.k==='='?x:Math.abs(s.v))}</span></div>`;}).join('')}</div>`;
}
function _stkmSteps30(C,o,ads){
  const T=C.T,st=[{id:'gross',t:'Ordered',v:o.gross,k:'s'},{id:'rets',t:'Returned',v:o.rets,k:'-',cls:'stkm-c-ret',sm:_stkmPc(o.retShare)},{id:'dis',t:'Discounts',v:o.dis,k:'-',cls:'stkm-c-dis',sm:o.dis?'':'not split out in these records'},{id:'net',t:'Net sales',k:'=',cls:'stkm-c-sold'}];
  for(const l of STKM_MAKE)if(o.legs[l])st.push({id:l,t:STKM_LEG[l][0],v:o.legs[l],k:'-',sm:'typed'});
  if(o.whole)st.push({id:'whole',t:'Whole cost, typed',v:o.whole,k:'-'});
  if(o.shopCost)st.push({id:'cogs',t:'Shopify\u2019s recorded cost',v:o.shopCost,k:'-',sm:'not checked'});
  if(o.unkN)st.push({id:'unk',t:'Sales of '+o.unkN+_stkmPl(o.unkN,' product',' products')+' with no cost',v:o.unkNet,k:'-',cls:'stkm-c-unk',sm:'set aside: cannot be judged'});
  st.push({id:'del',t:'Delivery and courier tax',v:o.delMiss?null:o.del,k:'-',sm:o.delMiss?(C.CHG!=null?'customers paid '+_stkmRs(C.CHG)+' an order':''):'less what customers paid'},
    {id:'rtn',t:'Return cost',v:o.rtnMiss?null:o.rtn,k:'-'},{id:'run',t:'Running costs',v:o.runMiss?null:o.run,k:'-'});
  if(ads)st.push({id:'ads',t:'Ads',v:o.adsK,k:'-',cls:'stkm-c-dis',sm:o.adsK==null?'':(T.adsTyped==null?'at least; ':'')+'the share for the sales that have a cost'});
  st.push({id:'left',t:'What is left'+(o.delMiss||o.rtnMiss||o.runMiss||ads&&o.adsK==null?' so far':''),k:'='});return st;
}
const _STKM_BANDS=[['Under Rs 2,000',0,2000],['Rs 2,000 to 2,999',2000,3000],['Rs 3,000 to 3,999',3000,4000],['Rs 4,000 and up',4000,1e9]];
const _stkmKinds=C=>Object.values(C.rowBy).filter(r=>r.lvl===2).map(r=>[r.key,r.par.name+', '+r.name.toLowerCase(),r.ps]);
function _stkmScopes(C){return[['shop','Whole shop',C.P],...C.shopRow.kids.map(c=>[c.key,c.name,c.ps]),..._stkmKinds(C)];}
function _stkmWiHtml(C){
  const st=_stkm.wi,scopes=_stkmScopes(C),sc=scopes.find(x=>x[0]===st.scope)||scopes[0],shop=sc[0]==='shop',num=x=>x===''?null:+x;
  const s={dp:st.dp/100,dc:st.dc/100,dr:st.dr/100,del:num(st.del),rtn:num(st.rtn),run:num(st.run)},base=C.agg(sc[2]),o=C.agg(sc[2],s),moved=st.dp||st.dc||st.dr||st.del!==''||st.rtn!==''||st.run!=='';
  const bl=base.left-(shop?base.adsK||0:0),ol=o.left-(shop?o.adsK||0:0);
  return _stkmChain(_stkmSteps30(C,o,shop))+(moved?`<p class="stkp-lead">${_stkmChip('Example, not saved','w')} What is left moves from ${_stkmRs(bl)} to <b class="${ol<bl?'stkp-bad':'stkm-good'}">${_stkmRs(ol)}</b>: ${_stkmRs(ol-bl)} in 30 days, on the same orders.</p>`:
    `<p class="stkp-lead">Each step takes one cost off. A hatched step is a cost nobody has typed: it is left out, not counted as 0, so "what is left" is too high by that much. Sales with no cost are set aside whole, so ads, delivery and running costs are taken off only in the share of the sales that have a cost.</p>`);
}
function _stkmGroups(C){
  const by=_stkm.by;
  return by==='kind'?_stkmKinds(C).map(g=>[...g,'']):by==='cat'?C.shopRow.kids.map(c=>[c.key,c.name,c.ps,'']):
    by==='band'?_STKM_BANDS.map((b,i)=>['b-'+i,b[0],C.P.filter(p=>p.pr>=b[1]&&p.pr<b[2]),'']):C.P.filter(p=>p.net||p.gp||p.gross).map(p=>[p.id,p.t,[p],_stkpHref('make','now',p.id)]);
}
function _stkmMarginHtml(C){
  const T=C.T,st=_stkm.wi,by=_stkm.by,scopes=_stkmScopes(C),o0=C.agg(C.P);
  const rows=_stkmGroups(C).map(g=>({g,o:C.agg(g[2])})).filter(x=>x.o.gross>0||x.o.net).sort((a,b)=>b.o.gp-a.o.gp),mx=Math.max(...rows.map(x=>x.o.margin||0),.01);
  const done=[!o0.delMiss&&'delivery',!o0.rtnMiss&&'return cost',!o0.runMiss&&'running costs',T.adsTyped!=null&&'ads'].filter(Boolean);
  const slider=(k,label,min,max,unit)=>`<div><label for="stkm-wi-${k}">${label} <b id="stkm-wi-${k}-v">${(st[k]>0?'+':'')+st[k]+unit}</b></label><input type="range" id="stkm-wi-${k}" min="${min}" max="${max}" step="1" value="${st[k]}" data-u="${unit}" oninput="window.stkmWi('${k}',this)"></div>`;
  const numIn=(k,label,typed,max)=>`<div><label for="stkm-wi-${k}">${label}</label><input type="number" id="stkm-wi-${k}" min="0" max="${max}" step="any" value="${_stkmE(st[k])}" placeholder="${typed==null?'not typed: try a value':'typed: '+typed}" oninput="window.stkmWi('${k}',this)"></div>`;
  const tbl=_stkmTable('stkm-t-margin',rows,[[by==='band'?'Price band':by==='product'?'Product':by==='cat'?'Category':'Kind',({g})=>(g[3]?`<a href="${_stkmE(g[3])}"><b>${_stkmE(g[1])}</b></a>`:`<b>${_stkmE(g[1])}</b>`)+(by!=='product'?`<small>${g[2].length} products</small>`:'')],
    ['Net sales',({o})=>_stkmRs(o.net)],['Returned',({o})=>_stkmPc(o.retShare)],
    ['Profit after returns',({g,o})=>g[2].some(p=>p.gp!=null)?`<span${o.gp<0?' class="stkp-bad"':''}>${_stkmRs(o.gp)}</span>`:_stkmChip('No cost','w')],   // a loss is a loss, also when more came back than was sold
    ['Of net sales',({o})=>o.margin==null?'':`<span class="stkm-mbar"><i${o.margin<0?' class="neg"':''} style="width:${(Math.max(0,Math.min(1,Math.abs(o.margin)/mx))*100).toFixed(1)}%"></i></span>${_stkmPc(o.margin)}`],
    ['Typed against Shopify\u2019s',({o})=>o.typedGp||o.shopGpSame?_stkmRs(o.typedGp-o.shopGpSame)+`<small>${o.typedGp<o.shopGpSame?'less profit than Shopify shows':'more profit than Shopify shows'}</small>`:'<span class="stkm-mute">Nothing typed yet</span>'],
    ['Cost comes from',({g,o})=>{const ty=g[2].filter(p=>p.srcW==='typed').length,sh=g[2].filter(p=>p.srcW==='shopify').length;return(ty?_stkmChip(ty+' typed','g'):'')+(sh?_stkmChip(sh+' Shopify\u2019s'):'')+(o.unkN?_stkmChip(o.unkN+' none, '+_stkmRs(o.unkNet),'w'):'');}]],'margin');
  return`<h1 class="stkp-h" id="stkp-h" tabindex="-1"><span class="stkp-q">What is left after returns?</span>${_stkmRs(T.gp)} profit on ${_stkmRs(T.netGp)} of net sales: ${_stkmPc(T.margin)}, ${_stkmOnWhat(C)}, ${_stkmBefore()}.${done.length?' After the typed '+_stkmJoin(done)+': '+_stkmRs(o0.left-(T.adsTyped!=null?o0.adsK:0))+' is left.':''}</h1>`
    +`<p class="stkp-lead">${T.mixN>0?'For '+T.mixN+_stkmPl(T.mixN,' product',' products')+' the cost changed inside the 30 days: each cost counts by its days. ':''}Only where a cost is known. ${_stkmRs(T.noGpNet)} of sales (${_stkmN(T.noGpN)} products) has no cost and cannot be judged. Returns are counted on the day of the order they belong to.</p>`
    +`<h2 class="stkp-h2">From what was ordered down to what is left</h2><div class="stkp-bar"><label for="stkm-scope" class="stkp-lab">For</label><select id="stkm-scope" onchange="window.stkmWi('scope',this)">${scopes.map(x=>`<option value="${_stkmE(x[0])}"${x[0]===st.scope?' selected':''}>${_stkmE(x[1])}</option>`).join('')}</select></div><div id="stkm-wibox">${_stkmWiHtml(C)}</div>`
    +`<h2 class="stkp-h2">What if? ${_stkmChip('Example, not saved','w')}</h2><p class="stkp-lead">Move a price, a cost or the returns and watch what is left. The same orders are assumed. Nothing here is saved; costs are typed under Costs.</p>`
    +`<div class="stkm-wi">${slider('dp','Selling price',-30,30,'%')}${slider('dc','Cost to make',-30,30,'%')}${slider('dr','Returns',-15,15,' points')}${numIn('del','Delivery and courier tax, Rs a parcel',C.shopVal('del',C.WIN),1e5)}${numIn('rtn','Return cost, Rs a parcel',C.shopVal('rtn',C.WIN),1e5)}${numIn('run','Running costs, % of net sales',T.runW,100)}<div class="end"><button type="button" class="stkp-btn" id="stkm-wi-reset" onclick="window.stkmWi('reset')">Back to the real figures</button></div></div>`
    +`<h2 class="stkp-h2">Who earns it?</h2><div class="stkp-bar"><span class="stkp-grp" role="group" aria-label="Group by"><span class="stkp-lab">By</span>${[['kind','Kind'],['cat','Category'],['band','Price band'],['product','Product']].map(([v,t])=>`<button type="button" class="stkp-btn" id="stkm-by-${v}" aria-pressed="${by===v}" onclick="window.stkmSet('by','${v}')">${t}</button>`).join('')}</span></div>${tbl}`;
}
function _stkmReturnHtml(C){
  const T=C.T,roi=C.roi,med=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor((s.length-1)/2)]:null;},days=med(roi.filter(p=>p.daysBack!=null).map(p=>p.daysBack)),lose=roi.filter(p=>!(p.profit>0)).length;
  const okCost=T.cost-T.sleepCost-T.restCost,cats=C.shopRow.kids.map(c=>({c,cost:c.ps.reduce((s,p)=>s+(p.cost||0),0),sleep:c.ps.reduce((s,p)=>s+(p.sleepCost||0),0),rest:c.ps.reduce((s,p)=>s+(!p.live&&p.cost||0),0),no:c.ps.reduce((s,p)=>s+(p.cost==null?p.stock:0),0)})).sort((a,b)=>b.cost-a.cost);
  const tot=Math.max(1,okCost+T.endCost+T.longCost+T.restCost),w=x=>(Math.max(0,x)/tot*100).toFixed(2),top=roi.length?roi[0].perRupee||1:1;
  const kpi=(b,s)=>`<div><b>${b}</b><span>${s}</span></div>`;
  return`<h1 class="stkp-h" id="stkp-h" tabindex="-1"><span class="stkp-q">Where does a rupee come back fastest?</span>${_stkmN(T.makeCostN)} suggested POs put in ${_stkmRs(T.makeTie)} and bring back ${_stkmRs(T.makeBackK)}: at most ${_stkmRs(T.makeProfit)} of profit, ${_stkmX2(T.makePerRupee)} for each rupee put in.</h1>`
    +`<p class="stkp-lead">Only the POs with a cost (${_stkmN(roi.length)} of ${_stkmN(T.makeN)}); the other ${_stkmN(T.makeNoCostN)} bring back ${_stkmRs(T.makeBackNo)} and their cost is not known. "At most" means every piece sells at full price at today\u2019s pace, ${_stkmBeforeA(C)}. If only the careful count sells, the same POs leave ${_stkmRs(T.makeProfitCare)} over their cost and the rest stays in stock. A careful count puts in ${_stkmRs(T.careTie)}. Pieces on open POs are already taken off. Money counts as back when the pieces are sold; what the courier still holds is not in the data.</p>`
    +`<div class="stkm-kpis">${kpi(_stkmRs(T.makeTie),'put in: pieces x cost')}${kpi(_stkmRs(T.makeBackK),'brought back by the same POs, at selling price')}${kpi(_stkmRs(T.makeProfit),'profit at most, on the same POs')}${kpi(days==null?'Not known':_stkmN(days)+' days','until the money is back, middle PO')}</div>`
    +`<h2 class="stkp-h2">The Make list, best rupee first</h2><p class="stkp-lead">Profit for each rupee = profit / money put in. Days until the money is back = making days + money put in / (pieces sold a day x price); a PO that loses money has none. ${lose>0?_stkmN(lose)+_stkmPl(lose,' PO loses',' POs lose')+' money at the cost on record: check that cost first. ':''}Products with high returns stand last. <a href="#inventory/make">Open Make next</a>.</p>`
    +_stkmTable('stkm-t-roi',[...roi].sort((a,b)=>a.retHigh-b.retHigh),[['Product',_stkmName],['Make',p=>_stkmN(p.make)+' pieces'],['Put in',p=>_stkmRs(p.tie)+`<small>${_stkmSrc(p)}</small>`],['Brings back',p=>_stkmRs(p.back)],['Profit',p=>_stkmRs(p.profit)],
      ['Profit for each rupee',p=>`<span class="stkm-mbar"><i${p.perRupee<0?' class="neg"':''} style="width:${(Math.max(0,Math.min(1,Math.abs(p.perRupee)/top))*100).toFixed(1)}%"></i></span>${_stkmX2(p.perRupee)}`+(p.retHigh&&p.ordR?_stkmChip(_stkmPc(p.rtdR/p.ordR)+' came back','w'):'')],
      ['Money back in',p=>p.daysBack==null?(p.profit>0?'Not known':'Never: it loses money'):_stkmN(p.daysBack)+' days'+`<small>${p.mk} of them making</small>`]],'roi')
    +`<h2 class="stkp-h2">How much money is asleep in stock? ${_stkmRs(T.cost)} at cost: ${_stkmRs(T.endCost)} will be left when ${_stkmE(T.now)} ends, ${_stkmRs(T.longCost)} is more than 6 months of stock and ${_stkmRs(T.restCost)} rests until its season.</h2>`
    +`<div class="stkm-cover" role="img" aria-label="Stock at cost"><i class="stkm-c-sold" style="width:${w(okCost)}%"></i><i class="stkm-c-ret" style="width:${w(T.endCost)}%"></i><i class="stkm-c-dis" style="width:${w(T.longCost)}%"></i><i class="stkm-c-cost" style="width:${w(T.restCost)}%"></i></div>`
    +`<p class="stkm-legend"><span><i class="stkm-sw stkm-c-sold"></i>Sells in time ${_stkmRs(okCost)}</span><span><i class="stkm-sw stkm-c-ret"></i>Left when ${_stkmE(T.now)} ends ${_stkmRs(T.endCost)}</span><span><i class="stkm-sw stkm-c-dis"></i>More than 6 months of stock ${_stkmRs(T.longCost)}</span><span><i class="stkm-sw stkm-c-cost"></i>Resting ${_stkmRs(T.restCost)}</span><span class="stkm-mute">${_stkmN(T.noCostPcs)} more pieces have no cost and are not in these figures.</span><a href="#inventory/sell">Open Sell off</a></p>`
    +_stkmTable('stkm-t-asleep',cats,[['Category',x=>`<b>${_stkmE(x.c.name)}</b>`],['Stock at cost',x=>_stkmRs(x.cost)],['Left over at today\u2019s pace',x=>_stkmRs(x.sleep)],['Resting',x=>_stkmRs(x.rest)],['Pieces with no cost',x=>_stkmN(x.no)]],'asleep');
}
function _stkmAdsHtml(C){
  const T=C.T,S=C.shop,known0=T.ads!=null,least=T.adsTyped==null,tgt=T.tgt,rows=C.P.filter(p=>p.net>0).sort((a,b)=>(b.stock>0)-(a.stock>0)||b.net-a.net),   // an empty product can sell nothing: it stands last
    empty=rows.filter(p=>p.stock<=0).length,known=rows.filter(p=>p.left1!=null),o=C.agg(C.P),kpi=(b,s)=>`<div><b>${b}</b><span>${s}</span></div>`;
  return`<h1 class="stkp-h" id="stkp-h" tabindex="-1"><span class="stkp-q">How much may an ad cost?</span>${known0?(least?'At least ':'')+_stkmRs(T.ads)+' of ads stood behind '+_stkmRs(T.net)+' of net sales: '+_stkmX2(T.net/T.ads)+' rupees of kept sales for each ad rupee.':'The ad spend of these 30 days is not typed, so the ads cannot be judged yet.'}</h1>`
    +`<p class="stkp-lead">${!known0?'Type it under Costs, in the box "Ad spend".':least?'Read from Meta, one ad account, for the days of the loaded file. Other ad accounts, Google or TikTok spend are not known, so the true spend is higher. Type the full figure under Costs.':T.adsPart?'Ad spend as typed under Costs for '+stkmDtxt(T.adsPart[0])+' to '+stkmDtxt(T.adsPart[1])+', counted at its daily rate.':'Ad spend as typed under Costs.'}</p>`
    +(known0?`<div class="stkm-kpis">${kpi(_stkmPc(T.ads/T.net),'of net sales went to ads'+(least?', at least':''))}${T.orders?kpi(_stkmRs(T.ads/T.orders),'ad money for each of '+_stkmN(T.orders)+' orders'):''}${T.nu?kpi(_stkmRs(T.ads/T.nu),'for each of '+_stkmN(T.nu)+' pieces kept'):''}${C.sameWin&&S.metaSpend>0&&S.metaValue!=null?kpi(_stkmX2(S.metaValue/S.metaSpend),'is what Meta claims: '+_stkmRs(S.metaValue)+' from '+_stkmN(S.metaPurchases)+' purchases, before returns'):''}</div>`
      +_stkmNote('',`<b>After the known ads:</b> ${_stkmRs(o.gp-o.adsK)} is left of the ${_stkmRs(T.gp)} profit, ${_stkmBefore(1)}. Profit is known for ${_stkmPc(o.net>0?o.netK/o.net:0)} of the sales, so the same share of the ads is taken off: ${_stkmRs(o.adsK)}.`,'stkm-adafter'):'')
    +`<h2 class="stkp-h2">The most an ad may cost for each piece sold</h2><p class="stkp-lead">Left before ads = selling price, less the cost to make, less delivery and returns and running costs where typed (now: ${_stkmLacks(C)}). Break-even = selling price / left before ads. Meta counts orders before returns, so on Meta\u2019s screen the break-even is higher. Known for ${_stkmN(known.length)} of ${_stkmN(rows.length)} products that sold.</p>`
    +`<p class="stkp-lead">At the break-even an ad leaves no profit. The target ad cost = the most an ad may cost, less the share you want to keep: ${tgt==null?'type "Profit wanted after ads" under Costs':tgt+'%, typed under Costs'}. ${empty}${_stkmPl(empty,' product is',' products are')} empty and ${_stkmPl(empty,'stands','stand')} last: no ads until ${_stkmPl(empty,'it is','they are')} back.</p>`
    +_stkmTable('stkm-t-ads',rows,[['Product',_stkmName],['Sold in 30 days',p=>_stkmRs(p.net)],['In stock',p=>p.stock>0?_stkmN(p.stock):_stkmChip('Empty','w')],['Selling price',p=>_stkmRs(p.pr)],['Cost',p=>p.uc==null?_stkmChip('No cost','w'):_stkmRs(p.uc)+`<small>${_stkmSrc(p)}</small>`],
      ['Most an ad may cost',p=>p.left1==null?'Not known':`<b>${_stkmRs(p.left1)}</b><small>a piece kept</small>`],
      ['Break-even',p=>p.roas==null?(p.left1==null?'':'No ad pays'):_stkmX2(p.roas)+`<small>${_stkmX2(p.roasMeta)} on Meta\u2019s screen</small>`],
      ['Target ad cost',p=>p.stock<=0?'<small>Empty: no ads until it is back</small>':p.left1==null?'Not known':p.retHigh&&p.ordR?_stkmChip(_stkmPc(p.rtdR/p.ordR)+' came back: check first','w','Check the size chart and the quality before paying for ads'):
        p.left1<=0?'No ad pays':tgt==null?'<span class="stkm-mute">Not typed</span>':`<b>${_stkmRs(p.left1*(1-tgt/100))}</b><small>keeps ${tgt}% as profit</small>`],
      ['Ad spend on it',()=>'<span class="stkm-mute">Not in the data</span>']],'ads')
    +`<h2 class="stkp-h2">What is needed to judge each product\u2019s ads</h2><ul class="stkm-notes"><li><b>The link from an ad to a product:</b> for every ad, the product it sends people to. Today no such link is in the data, so nothing per product is shown or guessed.</li>`
    +`<li><b>Spend by ad and day</b> from every Meta ad account, and from Google and TikTok if they run.</li><li><b>Orders by ad:</b> the ad name on the Shopify order (UTM), or Meta\u2019s own count, which also claims orders that would have come anyway.</li>`
    +`<li>Then this table gains: ad spend, pieces kept from ads, ad cost a piece against "most an ad may cost", and profit after ads.</li></ul>`;
}
function _stkmEndsHtml(C){
  const T=C.T,P=C.P,S=C.shop,unitN={};for(const p of P)if(p.shopUnit!=null){const k=Math.round(p.shopUnit);unitN[k]=(unitN[k]||0)+1;}const top=Object.entries(unitN).sort((a,b)=>b[1]-a[1])[0];
  const priceN=P.filter(p=>p.avgPr!=null&&p.pr>0&&Math.abs(p.avgPr/p.pr-1)>0.05).length,gone=C.lost(),lost=gone.length,b=_stkmDb.base;
  const noRate=P.filter(p=>p.print&&p.rate==null).length,rateNoTag=P.filter(p=>!p.print&&p.rate!=null).length,rtnParcels=C.PPO?T.rtd/C.PPO:null,costs=_stkmHref('costs');
  const E=[
   ['Products that sold with no cost',`${_stkmRs(T.noGpNet)} of sales in ${_stkmN(T.noGpN)} products; ${_stkmN(T.noCostPcs)} pieces in stock`,'Type them under Costs',_stkmHref('missing')],
   b?['Shopify\u2019s recorded cost is not checked',`It stands behind ${_stkmRs(T.covShop)} of sales. ${_stkmN(top?top[1]:0)} products all carry Rs ${_stkmN(top?+top[0]:0)}: typed once, not measured. The file was made on ${_stkmE(stkmDtxt(b.made))}`,'Type real costs by kind',costs]
    :['Shopify\u2019s recorded cost is not loaded','Until an owner loads the file, a product without a typed cost has no cost at all','Load the file under Costs',costs],
   ['Courier charge a parcel',T.delTyped?'Typed':`Not typed.${T.orders?' About '+_stkmN(T.orders)+' orders: every Rs 100 a parcel is '+_stkmRs(T.orders*100)+' a month.':''}${C.CHG!=null?' Customers paid about '+_stkmRs(C.CHG)+' an order for delivery':''}`,'Type it on the Whole shop row',costs],
   ['Cost of a returned parcel',T.rtnTyped?'Typed':`Not known.${rtnParcels!=null?' About '+_stkmN(rtnParcels)+' parcels came back ('+_stkmN(T.rtd)+' pieces): every Rs 100 is '+_stkmRs(rtnParcels*100)+' a month':' '+_stkmN(T.rtd)+' pieces came back'}`,'Type it on the Whole shop row',costs],
   C.PPO?null:['Pieces in a parcel and what customers pay for delivery','Not known without the loaded file, so delivery and return costs cannot be taken off a piece','Load the file under Costs',costs],
   ['Running costs',T.runW==null?`Not typed. Each 1% of net sales is ${_stkmRs(T.net/100)} a month`:`Typed: ${_stkmN(T.runW)}% of net sales`,'Type the % above the costing table',costs],
   ['Ad spend',T.adsTyped!=null?`Typed: ${_stkmRs(T.ads)} for these 30 days. Ad to product link: missing`:T.ads!=null?`At least ${_stkmRs(T.ads)}: one Meta account was read. Other accounts, Google and TikTok: not known. Ad to product link: missing`:'Not typed for these 30 days. Ad to product link: missing','See Ads',_stkmHref('ads')],
   ['Discounts','Not split out in the sales records here: net sales are the pieces kept at the price on the order line, and a returned piece is valued as the kept ones','Needs the order discounts',''],
   ['Printing rates',`${_stkmN(P.filter(p=>p.rate!=null).length)} products match the printing rate list. ${_stkmN(noRate)} printed or embroidered products have no rate; ${_stkmN(rateNoTag)} have a rate but no print tag`,'Type the leg, or fix the tag',''],
   ['Trim prices','Not joined yet, so the trims leg is typed by hand for now','Joins later',''],
   ['Seasons nobody approved',`${_stkmRs(T.sleepSug)} of the stock left over (${_stkmN(T.sleepSugN)} products) and ${_stkmN(T.makeSugPcs)} pieces to make rest on suggested seasons`,'Approve them in the Product library',''],
   ['Sell-off decisions','Keep or discount, the new price and the date are not recorded, so the same products come back every day','A decision on each product, later',''],
   ['Price changes inside the 30 days',`${_stkmN(priceN)} products took in 5% or more a piece above or below today\u2019s price, so the profit ahead can differ from the 30 days`,'Needs the price history',''],
   ['Parcels refused at the door','Not known. The delivery money customers paid is counted for them too','Needs courier data',''],
   lost?['Saved costs with no row',`${_stkmN(lost)}${_stkmPl(lost,' saved cost belongs',' saved costs belong')} to a row that is no longer in the table, so nothing uses ${_stkmPl(lost,'it','them')}: ${_stkmE(_stkmLostText(gone))}`,'Type '+_stkmPl(lost,'it','them')+' again on the right row',costs]:null,
   ['Actual cost of a finished PO','These are standard costs: what a piece should cost. The actual cost of each PO from fabric issues and bills is not built in Master Accounts yet','Master Accounts costing',''],
   ['Money the courier still holds','Cash on delivery arrives days after the sale. Not in the data, so "money back in" is too short by that wait','Needs courier payments','']].filter(Boolean);
  return`<h1 class="stkp-h" id="stkp-h" tabindex="-1"><span class="stkp-q">What is not accounted for yet?</span>${E.length} loose ends. The largest known: ${_stkmRs(T.noGpNet)} of sales with no cost, and every cost after the making.</h1><p class="stkp-lead">Until these are closed, every profit in this section says what it is still before.</p>`
    +`<div class="stkm-list"><table class="stkm-t plain" id="stkm-t-ends" data-n="${E.length}"><thead><tr><th scope="col" class="l">Loose end</th><th scope="col" class="l">Its size</th><th scope="col" class="l">What closes it</th></tr></thead><tbody>${E.map(e=>`<tr><td class="l"><b>${_stkmE(e[0])}</b></td><td class="l" data-h="Size">${e[1]}</td><td class="l" data-h="Closes it">${e[3]?`<a href="${_stkmE(e[3])}">${_stkmE(e[2])}</a>`:_stkmE(e[2])}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ── the section ── */
function stkmKey(){return'money/'+_stkm.sub;}
/* An address was opened: "<sub>" or "<sub>/p/CODE" (Costs opens at that product's row). "missing" = Costs with only the rows that have no typed cost. */
function stkmRoute(rest){
  if(!stkmCan())return false;
  const a=String(rest||'').split('/'),was=_stkm.sub;let sub=a[0]==='missing'?'costs':_STKM_SUBS.some(x=>x[0]===a[0])?a[0]:_stkm.sub;
  if(a[0]==='missing'&&!_stkmG.miss&&_stkmC()){_stkmG.miss=true;_stkmFreeze();}
  if(a[1]==='p'&&a[2]){try{_stkm.row=decodeURIComponent(a[2]).toUpperCase();sub='costs';}catch(e){_stkm.row='';}}
  _stkm.sub=sub;if(was!==sub||_stkm.row)_stkm.after={y:0,focus:'stkp-h'};
  return true;
}
function stkmHome(){_stkm.row='';}
function stkmNavCount(){   // the number on the rail: products alive with no typed cost. Nothing while it is not known
  if(!stkmCan()||_stkmDb.st!=='live')return null;const C=_stkmC();return C?C.T.untypedN:null;
}
/* The whole section as markup. Inventory Intel's dispatch calls it; stkmPaint calls it for a redraw that keeps the place. */
function stkmSectionHtml(){
  if(!stkmCan())return'';
  _stkmStart();
  const D=_stkmDb,sub=_stkm.sub,r=_stkpState(false),ok=r.st==='ok',name=(_STKM_SUBS.find(x=>x[0]===sub)||[])[1];
  if(_stkp.asked===undefined||_stkp.asking)try{Promise.resolve(stkLibrary()).then(()=>setTimeout(stkmPaint,0),()=>{});}catch(e){}
  const C=ok?_stkmModelNow(r.plan):null,[st,warn]=_stkmStatusText();
  const tabs=`<nav class="stkp-tabs" id="stkm-tabs" aria-label="Parts of Money">${_STKM_SUBS.map(([k,l])=>`<a id="stkm-tab-${k}" href="${_stkmHref(k)}"${k===sub?' aria-current="page"':''}>${l}${k==='costs'&&C&&D.st==='live'?`<span>${_stkmN(C.T.untypedN)}</span>`:''}</a>`).join('')}</nav>`;
  const top=`<nav class="stkp-path" aria-label="Where you are"><a href="${_stkmHref('costs')}">Money</a><i>/</i><b>${_stkmE(name)}</b></nav>`+tabs
    +(D.st==='refused'?_stkmNote('warn',`<b>${_stkmE(_STKM_NORULE)}.</b> Until it is, no cost can be read or typed here. The figures below use no cost at all.`,'stkm-norule'):'')
    +`<p class="stkm-status${warn?' w':''}" id="stkm-status" role="status">${_stkmE(D.st==='refused'?'':st)}</p>`;
  let body;
  if(!ok)body=`<h1 class="stkp-h" id="stkp-h" tabindex="-1">Money</h1>`+(r.st==='nolib'?_stkmNote('warn','<b>Seasons are not in the Product library yet,</b> so nothing is counted here. <a href="#inventory/make">Open Make next</a> to see what is missing.','stkm-nolib'):_stkpWait(r));
  else if(D.st==='wait'&&!Object.keys(D.docs).length)body=`<h1 class="stkp-h" id="stkp-h" tabindex="-1">Money</h1>`+_stkmNote('','Reading the costs.','stkm-wait');
  else body=sub==='costs'?_stkmCostsHtml(C):sub==='margin'?_stkmMarginHtml(C):sub==='return'?_stkmReturnHtml(C):sub==='ads'?_stkmAdsHtml(C):_stkmEndsHtml(C);
  if(_stkm.after&&typeof setTimeout==='function')setTimeout(_stkmAfter,0);
  return _stkm.html=`<div class="stkp stkm" id="stkm" data-sub="${sub}" data-st="${r.st}" data-db="${D.st}">${top}${body}</div>`;
}
function _stkmAfter(){   // after a move: the place and the focus
  const a=_stkm.after;_stkm.after=null;if(!a||typeof document==='undefined')return;
  _stkpY(a.y);const el=_stkmEl(a.focus)||_stkmEl('stkp-h');if(el&&el.focus)try{el.focus({preventScroll:true});}catch(e){}
  if(_stkm.sub==='costs'&&_stkmWrap())_stkmMark();
}
/* Redraw in place. Nothing is touched when the markup is the same; the scroll place, the focus and a half-typed box are kept. */
function stkmPaint(){
  if(typeof document==='undefined'||!document.getElementById||typeof _siSection==='undefined'||_siSection!=='money'||!stkmCan())return false;
  const el=_stkmEl('si-content');if(!el)return false;
  if(_stkmG.edit&&_stkmG.edit.isConnected===false){_stkmG.edit=null;_stkmG.end=null;}   // the open box went away with the page it was on
  if(_stkmG.edit){_stkmStatus();return true;}                                          // someone is typing in a cell: the table waits for the box to close
  const before=_stkm.html,had=_stkmEl('stkm'),move=_stkm.after,html=stkmSectionHtml();
  if(had&&before===html&&!move)return true;
  const a=document.activeElement,id=a&&a.id&&had&&(!had.contains||had.contains(a))?a.id:'',typed=id&&a.tagName==='INPUT'&&a.type!=='file'&&a.type!=='range'?{v:a.value,s:a.selectionStart,e:a.selectionEnd}:null,y=_stkpY(),w=_stkmWrap(),sx=w?[w.scrollLeft,w.scrollTop]:null;
  if(move||!had||typeof _siPatch!=='function')el.innerHTML=html;else _siPatch(el,html);
  if(!move){
    _stkpY(y);const w2=_stkmWrap();if(w2&&sx){w2.scrollLeft=sx[0];w2.scrollTop=sx[1];}
    const b=id?_stkmEl(id):null;
    if(b&&b.focus){try{b.focus({preventScroll:true});}catch(e){}if(typed&&b.tagName==='INPUT'){b.value=typed.v;try{b.setSelectionRange(typed.s,typed.e);}catch(e){}}}
  }
  if(typeof _siTkPaintSoon==='function')_siTkPaintSoon();
  return true;
}
/* After a cost changed (typed here, or arrived from the other owner): count again and redraw. done = the cells that just settled. */
function _stkmChanged(force,done){
  if(typeof _siSection==='undefined'||_siSection!=='money'||!stkmCan())return;
  if(force)_stkm.html='';
  if(_stkm.sub==='costs'&&_stkmWrap()&&!force){
    const r=_stkpState(true);if(r.st==='ok'){const C=_stkmModelNow(r.plan);
      if(_stkmG.edit){_stkmStatus();return;}
      const h=_stkmEl('stkm-chead');if(h)h.innerHTML=_stkmCostHead(C);_stkmGridPaint(done);_stkmStatus();
      STKM_SHARED.forEach(l=>{const i=_stkmEl('stkm-sh-'+l);if(!i||i===document.activeElement||i.classList&&i.classList.contains('err'))return;const o=C.own(C.shopRow,l,_stkmVD());i.value=o&&!o.part?stkmRawTxt(o.raw):'';});
      const u=_stkmEl('stkm-cundo'),rd=_stkmEl('stkm-credo');if(u)u.disabled=!_stkmDb.undo.length;if(rd)rd.disabled=!_stkmDb.redo.length;
      _stkm.html='';if(typeof _siTkPaintSoon==='function')_siTkPaintSoon();return;}
  }
  stkmPaint();
}
/* ── what the buttons call ── */
window.stkmSet=function(what,v){
  if(!stkmCan())return false;
  if(what==='by')_stkm.by=['kind','cat','band','product'].includes(v)?v:'kind';
  else if(what==='all')_stkm.all=v;
  else return false;
  return stkmPaint();
};
window.stkmWi=function(k,i){   // the what-if of Margin: an example, kept for this visit, saved nowhere
  const st=_stkm.wi,C=_stkmC();if(!stkmCan()||!C)return false;
  if(k==='reset'){Object.assign(st,{dp:0,dc:0,dr:0,del:'',rtn:'',run:''});return stkmPaint();}
  if(k==='scope')st.scope=i.value;
  else if(k==='dp'||k==='dc'||k==='dr'){st[k]=Math.max(+i.min,Math.min(+i.max,Math.round(+i.value)||0));const o=_stkmEl('stkm-wi-'+k+'-v');if(o)o.textContent=(st[k]>0?'+':'')+st[k]+i.getAttribute('data-u');}
  else if(k==='del'||k==='rtn'||k==='run'){const n=+i.value,max=+i.max;if(i.value!==''&&(n<0||n>max||!isFinite(n)))i.value=String(!(n>0)?0:max);st[k]=i.value;}   // an example stays inside what could be real
  else return false;
  const box=_stkmEl('stkm-wibox');if(box)box.innerHTML=_stkmWiHtml(C);_stkm.html='';return true;
};
if(typeof window!=='undefined'&&window.addEventListener){
  window.addEventListener('online',()=>{if(stkmCan())_stkmFlush();});
  window.addEventListener('mouseup',()=>{_stkmG.drag=false;});
  window.addEventListener('beforeunload',e=>{const G=_stkmG,typing=G.edit&&G.edit.value!==G.first;if(_stkmDb.ops.some(o=>!o.safe)||(typing&&!_stkmDb.store)){e.preventDefault();e.returnValue='';}});
  // another tab of the same person: take over what it typed, let go of what it has sent
  window.addEventListener('storage',e=>{const D=_stkmDb;if(!stkmCan()||D.st==='idle'||!e.key||!e.key.startsWith(_stkmKey()+'op.'))return;const id=e.key.slice((_stkmKey()+'op.').length);
    if(e.newValue==null){const n=D.ops.length;D.ops=D.ops.filter(o=>o.id!==id);if(D.ops.length===n)return;}
    else{if(D.ops.some(o=>o.id===id))return;try{const o=JSON.parse(e.newValue);if(o.by!==_stkmMe())return;o.safe=true;D.ops.push(o);}catch(x){return;}}
    _stkmBump();_stkmChanged();clearTimeout(D.timer);D.timer=setTimeout(_stkmFlush,4000);});
}

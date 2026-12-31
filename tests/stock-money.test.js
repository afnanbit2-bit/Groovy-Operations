/* js/stock-money-calc.js + js/stock-money.js: the section "Money" inside Inventory Intel, on the real shopify.js, calculator and plan screens, with the invented shop of
   tests/stock-plan-screens.test.js (today 2026-12-25) and a stand-in database that keeps the proposed rule: owners only, fabric by afnan, a cell's history grows by one signed entry.
   Every figure here is invented. Checked: the rules of cost lookup, dates, none and missing, two owners, who gets in, a refused database, escaping, the file of Shopify costs,
   what stays on the device. "break" changes one rule in the source and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness'),{app}=require('./stock-plan-screens.test.js');
const J=JSON.stringify,F=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),SRC={si:F('shopify.js'),calc:F('stock-money-calc.js'),ui:F('stock-money.js')};
const NORULE='Costs can\u2019t be saved yet: the database rule isn\u2019t published';
const denied=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
/* The stand-in database. store = {docs, mode:'ok'|'refuse', offline} is shared by the people of one test. */
function fakeDb(A,store,log){
  const u=()=>A.run('session&&session.u'),may=()=>store.mode!=='refuse'&&['afnan','ammar'].includes(u()),subs=[];
  const snap=()=>{const l=Object.entries(store.docs).filter(([k])=>k.startsWith('ma_std_costs/'));return{metadata:{fromCache:false},forEach(f){l.forEach(([k,d])=>f({id:k.slice(13),data:()=>JSON.parse(J(d))}));}};};
  const write=(p,d)=>{log.writes.push(p);
    if(!may())throw denied();
    if(p.startsWith('ma_std_costs/')){const old=store.docs[p],n=old?old.v.length:0,e=d.v[d.v.length-1];
      if(Object.keys(d).some(k=>!['k','leg','n','v'].includes(k))||p!=='ma_std_costs/'+d.k+'~'+d.leg||d.leg==='fab'&&u()!=='afnan'||d.v.length!==n+1||e.by!==u()||J(d.v.slice(0,n))!==J(old?old.v:[]))throw denied();}
    else if(p!=='ma_std_base/shopify'||d.by!==u())throw denied();
    store.docs[p]=JSON.parse(J(d));store.tell();};
  (store.tells=store.tells||[]).push(()=>subs.forEach(s=>s.on&&s.next(snap())));store.tell=()=>store.tells.forEach(f=>f());
  const one=p=>{const d=store.docs[p];return{exists:()=>d!=null,data:()=>d==null?undefined:JSON.parse(J(d)),metadata:{fromCache:false}};},on0=A.ctx.onSnapshot,get0=A.ctx.getDoc,mine=ref=>!!ref&&typeof ref.path==='string'&&ref.path.startsWith('ma_std_');
  Object.assign(A.ctx,{db:{},collection:(d,c)=>({col:c}),doc:(d,c,id)=>({path:c+'/'+id}),
    onSnapshot:(ref,o,next,err)=>{if(!ref||ref.col!=='ma_std_costs')return on0(ref,o,next,err);log.listens++;const s={next,on:true};
      Promise.resolve().then(()=>{if(!may()){s.on=false;err(denied());return;}subs.push(s);next(snap());});return()=>{s.on=false;};},
    getDoc:async ref=>{if(!mine(ref))return get0(ref);log.reads++;if(!may())throw denied();return one(ref.path);},
    setDoc:async(ref,d)=>{if(store.offline)throw Object.assign(new Error('offline'),{code:'unavailable'});write(ref.path,d);},
    runTransaction:async(d,fn)=>{if(store.offline)throw Object.assign(new Error('offline'),{code:'unavailable'});const w=[];
      const r=await fn({get:async ref=>{log.reads++;if(!may())throw denied();return one(ref.path);},set:(ref,x)=>w.push([ref.path,x])});w.forEach(([p,x])=>write(p,x));return r;}});
}
function money(o){
  o=o||{};const a=app({session:o.session,si:o.si,ls:o.ls}),A=a.A,store=o.store||{docs:{},mode:'ok'},log={listens:0,reads:0,writes:[]};
  A.run('function maCanSee(){return !!session&&["afnan","ammar"].indexOf(session.u)>-1;}var PRINTING_RATE_MASTER=[{articleCode:"GH901",ratePerPiece:55},{articleCode:"GH901",ratePerPiece:99},{articleCode:"GH902",ratePerPiece:40}];');
  fakeDb(A,store,log);
  A.ctx.localStorage.key=i=>Object.keys(a.ls)[i];Object.defineProperty(A.ctx.localStorage,'length',{get:()=>Object.keys(a.ls).length,configurable:true});   // the harness's stand-in has no list of its keys
  vm.runInContext(o.calc||SRC.calc,A.ctx,{filename:'stock-money-calc.js'});vm.runInContext(o.ui||SRC.ui,A.ctx,{filename:'stock-money.js'});
  A.run('_stkmDb.wait=300;_stkmDb.retry=20;');
  const R=a.R,tick=(n)=>new Promise(r=>setTimeout(r,n||15));
  const open=async sub=>{await a.go('#inventory/money/'+(sub||'costs'));R('stkmSectionHtml()');await tick();await tick();return R('stkmSectionHtml()');};
  const type=(row,leg,text)=>R('(()=>{const C=_stkmC(),r=C.rowBy['+J(row)+']||C.byId['+J(row)+'];const b=_stkmCommit(r,'+J(leg)+','+J(text)+');return b.err?{err:b.err}:{n:b.length,ro:b.ro,off:!!b.off,say:_stkmG.msg&&_stkmG.msg.text};})()');
  const P=(code,f)=>R('(()=>{const p=_stkmC().P.find(p=>p.id==='+J(code)+');return '+f+';})()');
  return{a,A,R,tick,open,type,P,store,log,ls:a.ls,html:()=>R('stkmSectionHtml()')};
}
const mustafa={uid:'u3',name:'Mustafa',u:'mustafa',title:'Manager',role:'manager',email:'mustafa@groovy.op'},ammar={uid:'u2',name:'Ammar',u:'ammar',title:'Co-Founder',role:'owner',email:'ammar@groovy.op'};
async function checks(S){
  const o={},X=p=>money(Object.assign({si:S.si,calc:S.calc,ui:S.ui},p));
  // ── who gets in ──
  let m=X({session:mustafa});await m.a.ready();await m.a.go('#inventory/money/costs');await m.tick();
  o['for everyone else: no rail item, no address, no markup, no read, nothing on the device']=!m.R('_siNavItems().some(t=>t.id==="money")')&&m.R('_siSection')!=='money'&&m.R('stkmSectionHtml()')===''&&m.R('stkmPaint()')===false
    &&m.log.listens===0&&m.log.reads===0&&!Object.keys(m.ls).some(k=>/stkm/.test(k))&&m.R('window.stkmGrid("undo")')===false&&m.R('_stkmDb.st')==='idle';
  m=X();await m.a.ready();let h=await m.open('costs');
  o['owners: Money stands last on the rail, with five parts and a path on top']=J(m.R('_siNavItems().map(t=>t.id)'))===J(['today','make','sell','attention','articles','skutable','money'])&&['costs','margin','return','ads','ends'].every(k=>h.includes('id="stkm-tab-'+k+'" href="#inventory/money/'+k+'"'))&&/<nav class="stkp-path"/.test(h)&&/id="stkm-tab-costs"[^>]*aria-current="page"/.test(h)&&m.R('_siSecKey()')==='money/costs';
  o['one listener, and the cells are read from ma_std_costs only']=m.log.listens===1&&m.R('_stkmDb.st')==='live';
  // ── missing is never 0 ──
  const hood=m.R('_stkmC().rowBy.GH901.par.key'),cat=m.R('_stkmC().rowBy.GH901.par.par.key');
  o['missing: with no cost a product has none, its profit is not known and it is in no total']=m.P('GH901','p.uc===null&&p.gp===null&&p.left1===null&&p.tie===null')&&m.R('_stkmC().T.gp')===0&&m.R('_stkmC().T.noGpN')>0&&/data-src="missing"/.test(m.R('(window.stkmGrid("open",4),_stkmRowsHtml())'))&&!/data-src="typed"/.test(m.R('_stkmRowsHtml()'));
  // ── nearest row wins ──
  m.type(cat,'tot','900');await m.tick();
  o['the pieces to make are those of Make next, whole layers, also the careful ones']=m.R('(()=>{const l=_stkmC().P.filter(p=>p.doMake),I=p=>stkpPcs(stkPlanNow().by.get(p.id));return l.length>0&&l.every(p=>I(p).fit&&p.make===I(p).n&&p.care===I(p).care);})()');
  const whole=m.P('GH901','[p.uc,p.cN.make.whole,p.ucSrc]');
  for(const[l,v]of[['sti','300'],['trm','40'],['pkg','20']])m.type(hood,l,v);await m.tick();
  const part=m.P('GH901','[p.uc,p.cN.make.whole,p.cN.k,p.cN.n]');          // fabric is still missing on the kind: the legs are not complete, the whole cost above stays
  m.type(hood,'fab','0.5 x 800');await m.tick();
  const legs=m.P('GH901','[p.uc,p.cN.make.whole||0,p.cN.legs.prn.src,p.cN.legs.prn.v,p.cN.legs.fab.v]'),other=m.P('GT901','p.uc');
  m.type('GH901','tot','1234');await m.tick();
  o['nearest row wins: a whole cost above; then the legs once every needed leg is known nearer; then the product\u2019s own whole cost']=J(whole)===J([900,1,'typed'])&&part[0]===900&&part[1]===1&&part[2]<part[3]
    &&J(legs)===J([300+40+20+400+55,0,'list',55,400])&&m.P('GH901','p.uc')===1234&&m.P('GH903','p.uc')===300+40+20+400&&other===null;
  o['printing rate list: read from the app\u2019s list, the first of a double, never copied here']=legs[3]===55&&!/ratePerPiece\s*:\s*\d/.test(SRC.calc+SRC.ui);
  o['Whole shop takes no whole cost']=/Whole shop row takes no whole cost/.test(m.type('shop','tot','500').err||'');
  // ── none and 0 ──
  const zero=m.type(hood,'pkg','0'),none=m.type(hood,'pkg','none');await m.tick();
  o['none: 0 is refused with the reason, "none" is saved as a cost of nothing and still counts as known']=/0 is not a cost/.test(zero.err||'')&&none.n===1&&m.P('GH903','p.uc')===300+40+400&&m.store.docs['ma_std_costs/'+m.R('_stkmC().rowBy['+J(hood)+'].id')+'~pkg'].v.slice(-1)[0].val===0;
  o['what may be typed: a comma only as thousands, no minus, no %, Urdu digits']=J(m.R('[stkmParse("1,350","sti").v,stkmParse("1,5","sti").err?1:0,stkmParse("-5","sti").err?1:0,stkmParse("5%","sti").err?1:0,stkmParse("\u06f1\u06f2","sti").v,stkmParse("12%","run").v,stkmParse("2.5M","ads").v,stkmParse("none","tot").err?1:0]'))===J([1350,1,1,1,12,12,2500000,1]);
  // ── history ──
  const hid='ma_std_costs/'+m.R('_stkmC().rowBy['+J(hood)+'].id')+'~sti';
  m.type(hood,'sti','310');await m.tick();m.R('window.stkmGrid("undo")');await m.tick();
  m.R('(()=>{const C=_stkmC(),r=C.rowBy['+J(hood)+'];_stkmSetCells([[r,"trm",null]]);})()');await m.tick();
  const hv=m.store.docs[hid].v,tv=m.store.docs[hid.replace('~sti','~trm')].v;
  o['history: every change stays in its cell with who and when; undo and clear add an entry, nothing is removed']=J(hv.map(e=>e.val))===J([300,310,300])&&hv.every(e=>e.by==='afnan'&&/^\d{4}-/.test(e.at))&&J(tv.map(e=>e.val))===J([40,null])&&m.P('GH903','p.uc')===900&&m.R('_stkmDb.ops.length')===0;
  m.type(hood,'trm','40');await m.tick();
  // ── dates ──
  m.R('_stkmG.date="2026-12-10"');m.type(hood,'sti','500');await m.tick();m.R('_stkmG.date="2027-02-01"');m.type(hood,'sti','700');await m.tick();m.R('_stkmG.date=""');
  const days=m.P('GH903','[p.uc,p.cW.mix,Math.round(p.cW.make.v*1000)/1000,p.cN.make.next]'),want=((300*15+500*15)/30)+40+400;   // 30 days 25 Nov to 24 Dec: 15 days at 300, 15 at 500
  o['dates: a later cost starts on its date; the 30 days weigh each cost by its days, today uses the newest in force, never a future one']=J(days)===J([940,2,want,'2027-02-01'])&&m.R('_stkmC().cost(_stkmC().P.find(p=>p.id==="GH903"),"2027-02-02").make.v')===1140&&m.R('_stkmC().cost(_stkmC().P.find(p=>p.id==="GH903"),"2026-12-01").make.v')===740;
  o['margin: profit of the 30 days = net sales less pieces kept x the cost of those days']=m.P('GH903','Math.abs(p.gp-(p.net-p.nu*p.cW.make.v))<1e-6&&p.net>0&&p.srcW==="typed"')&&m.P('GH903','Math.abs(p.tie-p.make*p.uc)<1e-9&&(p.profit===null||Math.abs(p.profit-p.make*p.left1)<1e-9)');
  // ── the reading tabs ──
  let ok=true;for(const s of ['margin','return','ads','ends']){const x=await m.open(s);if(!x.includes('id="stkp-h"')||/undefined|NaN|\[object/.test(x.replace(/<[^>]*>/g,' ')))ok=false;}
  o['the four reading parts draw without a hole (no undefined, no NaN)']=ok;
  h=await m.open('ads');
  o['ads: with no ad spend typed and no file it says so, and judges nothing']=/ad spend of these 30 days is not typed/.test(h)&&m.R('_stkmC().T.ads')===null;
  m.type('shop','ads','600000');m.type('shop','tgt','25');await m.tick();h=await m.open('ads');
  o['ads: the typed spend of the 30 days and the profit wanted give a target ad cost']=m.R('_stkmC().T.ads')===600000&&/keeps 25% as profit/.test(h)&&m.store.docs['ma_std_costs/shop~ads'].v[0].to===m.R('_stkmC().WIN');
  // ── escaping ──
  h=await m.open('costs');m.R('window.stkmGrid("open",4)');const rows=m.R('_stkmRowsHtml()');
  m.store.docs['ma_std_costs/GONE~sti']={k:'GONE',leg:'sti',n:'<img src=x onerror=1>',v:[{from:'',val:5,by:'afnan',at:'2026-12-01T00:00:00.000Z'}]};m.store.tell();await m.tick();h=m.html();
  o['escaping: a hostile product name or a saved row name is never markup']=rows.includes('GH901')&&!/<img src=x/.test(rows)&&/&lt;img src=x onerror=1&gt;/.test(rows)&&!/<img src=x/.test(h)&&/saved cost has no row any more/.test(h);
  // ── fabric, and two owners at once ──
  const am=X({session:ammar,store:m.store});await am.a.ready();await am.open('costs');
  const live=am.P('GH903','p.uc'),fab=am.type(hood,'fab','0.6 x 800');await am.tick();
  am.R('(()=>{const C=_stkmC(),r=C.rowBy['+J(hood)+'];_stkmDb.ops.push({id:"x1",k:r.id,n:r.name,leg:"fab",from:"",val:9,by:"ammar",at:new Date().toISOString(),safe:true});_stkmFlush();})()');await am.tick(40);
  o['fabric: Ammar reads it and cannot type it; a forced write is refused by the database and changes nothing']=live===940&&fab.n===0&&fab.ro===1&&/typed by Afnan only/.test(fab.say||'')&&am.R('_stkmDb.ops.length===1&&_stkmDb.ops[0].refused===true')&&m.store.docs[hid.replace('~sti','~fab')].v.length===1&&/Fabric|fabric/.test(am.html());
  am.R('_stkmDb.ops=[];_stkmBump()');
  m.store.offline=true;m.type(hood,'pkg','22');await m.tick(30);m.store.offline=false;          // Afnan types without internet; meanwhile Ammar types the same cell
  am.type(hood,'pkg','33');await am.tick(30);m.R('_stkmFlush()');await m.tick(60);
  const pv=m.store.docs[hid.replace('~sti','~pkg')].v;
  o['two owners: the value typed last stays, the older one waiting on a device is not sent over it, and both see the same']=pv[pv.length-1].val===33&&pv[pv.length-1].by==='ammar'&&!pv.some(e=>e.val===22)&&m.R('_stkmDb.ops.length')===0&&/Ammar typed a newer value/.test(m.R('_stkmG.msg&&_stkmG.msg.text')||'')&&m.P('GH903','p.cN.legs.pkg.v')===33&&am.P('GH903','p.cN.legs.pkg.v')===33;
  // ── nothing typed is lost; what waits belongs to its person; sign-out ──
  m.store.offline=true;m.type(hood,'pkg','27');await m.tick(30);
  const kept=Object.keys(m.ls).filter(k=>k.startsWith('groovy-stkm.afnan.op.')),st=m.R('_stkmStatusText()[0]');
  const am2=X({session:ammar,store:m.store,ls:Object.assign({},m.ls,{'groovy-stkm.ammar.op.zz':J({id:'zz',k:'shop',leg:'run',from:'',val:5,by:'afnan',at:'2026-12-01T00:00:00.000Z'})})});   // Afnan's waiting cost, and one of his put under Ammar's name by hand
  await am2.a.ready();await am2.open('costs');const leak=am2.R('_stkmDb.ops.length');
  const m2=X({store:m.store,ls:m.ls});await m2.a.ready();await m2.open('costs');const back=m2.R('_stkmDb.ops.length'),shown=m2.P('GH903','p.cN.legs.pkg.v');
  m.store.offline=false;m2.R('_stkmFlush()');await m2.tick(60);
  o['no internet: a cost waits on this device under its person, is there after a reload, is sent later, and is not another person\u2019s']=kept.length===1&&/kept on this device/.test(st)&&leak===0&&back===1&&shown===27&&m2.R('_stkmDb.ops.length')===0&&m.store.docs[hid.replace('~sti','~pkg')].v.slice(-1)[0].val===27&&!Object.keys(m.ls).some(k=>k.includes('.op.'));
  m2.R('_stkmDraft({k:"shop",name:"x",leg:"run",text:"1"})');const hadDraft=Object.keys(m2.ls).some(k=>k==='groovy-stkm.afnan.draft');await m2.R('window.stkmOffDevice()');
  o['sign-out: nothing about costs stays on the device']=hadDraft&&!Object.keys(m2.ls).some(k=>k.startsWith('groovy-stkm.'))&&m2.R('Object.keys(_stkmDb.docs).length')===0;
  // ── the file of Shopify costs ──
  const file=x=>J(Object.assign({type:'groovy-shopify-costs',v:1,made:'2026-12-25',from:'2026-11-25',to:'2026-12-24',shop:{orders:100,pieces:150,deliveryCharged:20000},p:{GT901:[450,null,null],GH904:[800,1,2]}},x));
  const rd=t=>m.R('stkmReadFile('+J(t)+')'),load=(x,t)=>x.R('window.stkmLoadFile({files:[{text:async()=>'+J(t)+'}],value:""})');
  const before=m.P('GT901','p.uc');await load(m,file({type:'groovy-product-tags'}));const badSay=m.R('_stkmDb.file.t');await load(m,file());await m.tick();
  o['load file: only a whole, well-formed cost file is taken; it goes to the one owner-only document and gives the products their Shopify cost']=!!rd('{').err&&!!rd(file({v:2})).err&&!!rd(file({p:{GT901:[-5,null,null]}})).err&&!!rd(file({p:{'<b>':[5,null,null]}})).err&&/not a file of Shopify costs/.test(badSay)
    &&before===null&&m.P('GT901','[p.uc,p.ucSrc].join()')==='450,shopify'&&m.store.docs['ma_std_base/shopify'].by==='afnan'&&m.store.docs['ma_std_base/shopify'].n===2&&m.P('GH903','p.ucSrc')==='typed'&&/2 products, made on 25 Dec 2026/.test(m.html());
  o['nothing is written outside the two owner-only places']=m.log.writes.length>5&&m.log.writes.concat(am.log.writes).every(p=>/^ma_std_costs\/[^/]+~[a-z]{3}$|^ma_std_base\/shopify$/.test(p))&&m.a.A.state.writes.length===0;
  const mu=X({session:mustafa,store:m.store});await mu.a.ready();
  o['load file: nobody else can load one']=await load(mu,file())===false&&mu.log.writes.length===0;
  // ── a refused database ──
  const r=X({store:{docs:{},mode:'refuse'}});await r.a.ready();h=await r.open('costs');const t=r.type('GH901','tot','900');let all=true;
  for(const s of ['margin','return','ads','ends']){const x=await r.open(s);if(!x.includes(NORULE)||!x.includes('id="stkp-h"'))all=false;}
  o['refused database: the section says that the rule is not published, takes no cost, asks once, and every part still draws']=h.includes(NORULE)&&/data-db="refused"/.test(h)&&t.off===true&&r.R('_stkmDb.ops.length')===0&&r.log.listens===1&&all&&!Object.keys(r.ls).some(k=>k.includes('.op.'));
  // ── the table itself ──
  const g=X();await g.a.ready();await g.open('costs');g.R('window.stkmGrid("open",3)');
  const i=g.R('_stkmG.rows.findIndex(r=>r.key==='+J(hood)+')');g.R('_stkmG.cur=['+i+',1];_stkmG.anc=['+(i+0)+',3]');
  const paste=g.R('_stkmPasteText("7")');await g.tick();g.R('window.stkmGrid("undo")');await g.tick();const un=g.P('GH903','[p.cN.legs.sti,p.cN.legs.prn,p.cN.legs.emb].filter(Boolean).length');g.R('window.stkmGrid("redo")');await g.tick();
  o['table: one pasted value fills the chosen cells, one Undo takes the whole step back, Redo puts it again']=/^Pasted: \d saved/.test(paste)&&un===0&&g.P('GH903','p.cN.legs.sti.v')===7&&g.R('_stkmDb.undo.length')===1;
  return o;
}
module.exports=async function(){
  const s=suite('stock money');s.section('Money inside Inventory Intel');
  const o=await checks(SRC);Object.keys(o).forEach(k=>s.ok(k,o[k]===true));
  s.section('each rule broken once');
  const brk=async(name,from,to,label)=>{
    const f=['ui','calc','si'].find(k=>SRC[k].split(from).length===2);if(!f){s.ok('break "'+name+'": its text stands once',false);return;}
    let r;try{r=await checks(Object.assign({},SRC,{[f]:SRC[f].replace(from,to)}));}catch(e){s.ok('break "'+name+'" is caught',true,'threw: '+e.message);return;}
    const k=Object.keys(r).find(x=>x.startsWith(label));s.ok('break "'+name+'" is caught',!!k&&r[k]!==true,label);
  };
  await brk('everyone may open Money',"return typeof maCanSee==='function'&&maCanSee();","return true;",'for everyone else');
  await brk('the rail shows Money to all',"return _SI_SECTIONS.filter(x=>(p||!x.plan)&&(m||!x.money));}","return _SI_SECTIONS.filter(x=>(p||!x.plan));}",'for everyone else');
  await brk('a missing cost counts as 0',"p.uc=cn.make?cn.make.v:null;","p.uc=cn.make?cn.make.v:0;",'missing');
  await brk('a whole cost above is not looked at',"const t=own(r,'tot',date);","const t=r===row?own(r,'tot',date):null;",'nearest row wins');
  await brk('a future cost counts today',"if(e.to||e.val==null||f>date)continue;","if(e.to||e.val==null)continue;",'dates');
  await brk('the 30 days take one cost',"if(segs.length===1)return last;","if(segs.length)return last;",'dates');
  await brk('none is read as empty',"return whole?{err:'Only a single cost can be none. Press Delete to clear this one.'}:{v:0};","return{v:null};",'none');
  await brk('anyone types fabric',"const _stkmMine=l=>l!=='fab'||_stkmFabMine();","const _stkmMine=l=>true;",'fabric');
  await brk('an older value is sent over a newer one',"if(nw)return{v,nw};","",'two owners');
  await brk('a write replaces the history',"v:v.concat([e])};","v:[e]};",'history');
  await brk('a refused database is asked again and again',"if(_stkmDenied(e)){D.st='refused';_stkmChanged();return;}","",'refused database');
  await brk('typing goes on when the rule is not published',"if(!stkmCan()||D.st==='refused'||D.st==='nodb'){batch.off=1;return batch;}","",'refused database');
  await brk('a name is put in as markup',"\">${_stkmE(p.t)}</a>`:`<span title","\">${p.t}</a>`:`<span title",'escaping');
  await brk('any file is taken',"d.type!=='groovy-shopify-costs'||","",'load file: only');
  await brk('unsent costs are kept for anyone',"o.by===_stkmMe()&&!D.ops.some(x=>x.id===o.id)","!D.ops.some(x=>x.id===o.id)",'no internet');
  await brk('sign-out leaves the costs',"keys.forEach(k=>{if(k&&k.startsWith(_STKM_LS))localStorage.removeItem(k);});","",'sign-out');
  return s;
};
module.exports.money=money;   // tests/smoke-layout.js draws the same invented shop

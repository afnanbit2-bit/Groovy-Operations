/* js/stock-plan.js: the screens of Make next and Sell off inside Inventory Intel, on the real shopify.js, calculator and data door with invented products.
   Today is 2026-12-25 (Pakistan). The harness has no layout: what is checked here is the markup, the states, who gets in, the addresses and what a redraw keeps.
   The look is held by the smoke-layout fragments. "break" changes one rule in the source and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {loadApp,suite}=require('./harness'),fakeSnapshot=require('./fake-snapshot');
const J=JSON.stringify,F=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),SI=F('shopify.js'),AD=F('stock-plan-data.js'),SP=F('stock-plan.js');
const TODAY='2026-12-25',N0=Date.parse(TODAY)/864e5,D=n=>new Date((N0+n)*864e5).toISOString().slice(0,10);
const BAD='Hoodie <img src=x onerror=1> "A" & \'B\'';
/* GH901 hoodie, winter: S sold out early, M empty all month, L 200 left. GH902..GH905: four more winter hoodies, in stock, selling 2 a day (kin for the estimate).
   GT901 tee, all year, 9 left, 2 a day. GP901 ignored. GP902 no season. */
function app(o){
  o=o||{};let reads=0;const pos=fakeSnapshot(),ls=Object.assign({},o.ls),names=[];
  const A=loadApp({files:['js/ph-core.js','js/por-core.js','js/trims.js','js/product-library.js','js/product-library-edit.js','js/product-library-new.js','js/product-library-trims.js','js/stock-calc.js'],session:o.session,currentPage:'shopify-intel',
    globals:{onSnapshot:pos.onSnapshot,collection:(d,n)=>({name:n}),query:q=>q,getDocs:async q=>{reads++;names.push(q&&q.name||'');if(o.slow)await new Promise(r=>setTimeout(r,40));if(o.fail)throw new Error('offline');const l=o.server&&q&&q.name==='articles'?Object.values(Object.assign({},art,o.server)):[];return{docs:l.map(d=>({id:d.code,data:()=>d})),forEach(){}};},getDoc:async()=>{reads++;if(o.fail)throw new Error('offline');return{exists:()=>false};},allPOs:[],
      history:{replaceState(s,t,u){const i=String(u).indexOf('#');A.ctx.location.hash=i<0?'':String(u).slice(i);}},
      localStorage:{getItem:k=>ls[k]==null?null:ls[k],setItem:(k,v)=>{ls[k]=String(v);},removeItem:k=>{delete ls[k];}}}});
  vm.runInContext(o.si||SI,A.ctx,{filename:'shopify.js'});vm.runInContext(o.ad||AD,A.ctx,{filename:'stock-plan-data.js'});vm.runInContext(o.sp||SP,A.ctx,{filename:'stock-plan.js'});
  ['po-flow.js','po-work-core.js','po-suggest.js'].forEach(f=>vm.runInContext(F(f),A.ctx,{filename:f}));   // New PO's rules lay the pieces to make
  const R=c=>A.run(c),lines=[],prods=[],snaps=[];let id=0;
  const li=(sku,q,n)=>lines.push({order_id:++id,line_item_id:id,sku,quantity:q,price:3000,order_created_at:D(n)+'T12:00:00+05:00',financial_status:'paid',status_synced_at:'x'});
  const pr=(c,z,t)=>prods.push({_id:c+z,sku:c+'-'+z,product_title:'Name of '+c,product_type:t||'Hoodie',size:z,color:'Black',price:'3000',status:'active',published_at:'2025-10-01T10:00:00+05:00'});
  const KIN=['GH902','GH903','GH904','GH905'];
  ['S','M','L'].forEach(z=>{pr('GH901',z);KIN.forEach(c=>pr(c,z));});pr('GT901','M','Graphic Tee');pr('GP901','M','Graphic Tee');pr('GP902','M','Graphic Tee');
  for(let n=-70;n<0;n++){
    const s=n>=-30&&n<-20?1:0;if(s)li('GH901-S',4,n);li('GH901-L',1,n);li('GT901-M',2,n);li('GP901-M',2,n);
    const items={1:{sku:'GH901-S',available:s?20:0},2:{sku:'GH901-M',available:0},3:{sku:'GH901-L',available:200},4:{sku:'GT901-M',available:9},5:{sku:'GP901-M',available:9},6:{sku:'GP902-M',available:6}};
    KIN.forEach((c,k)=>['S','M','L'].forEach((z,j)=>{li(c+'-'+z,2,n);items[10+k*3+j]={sku:c+'-'+z,available:40};}));
    snaps.push({date:D(n),snapshot_at:D(n)+'T17:00:00Z',items});
  }
  li('GP902-M',1,-400);
  A.ctx.__s={lines,prods,snaps};
  R('_siPktDate=function(off){return _siAxDayStr(_siAxDayNum("'+TODAY+'")+(off||0));};_siNow=function(){return Date.parse("'+TODAY+'T10:00:00Z");}');
  R('_siProducts=__s.prods;_siLineItems=__s.lines;_siOrders=[];_siSnapshot={date:"'+TODAY+'",items:Object.assign({},__s.snaps[__s.snaps.length-1].items)};_siLoaded=true;_siAxCache=null;'
    +(o.hist==='idle'?'':'{const ins=new Map();_siHist=_siAxHistoryFromFolds(__s.snaps.map(_siAxFoldDoc)'+(o.hist==='old'?'.map(f=>Object.assign({},f,{ins:undefined}))':'')+',ins);_siHistIn=ins;}_siHistState="ok";')
    +'_siMetaState="'+(o.meta||'ok')+'";_siMeta=new Map([["GP901",{code:"GP901",ignoreForever:true}]]);_siPoState="'+(o.po||'ok')+'";_siPoVer++;_siSection="make";_siSecTouched=true;');
  const art={GP901:{code:'GP901',name:'Name of GP901',active:true,seasons:['spring','summer','autumn','winter']},GP902:{code:'GP902',name:'Name of GP902',active:true},
    GT901:{code:'GT901',name:'Tee',active:true,approved:{by:'x'},seasons:['spring','summer','autumn','winter'],tags:{design:['Basic']}},
    GH901:{code:'GH901',name:BAD,active:true,approved:{by:'x'},seasons:['winter'],work:{printing:{vendor:'V'}},tags:{design:['Printed']}}};
  KIN.forEach(c=>{art[c]={code:c,name:'Kin '+c,active:true,seasons:['winter'],tags:{design:['Basic']}};});
  const LIB={P:{},shop:{},season:{},sea:{list:null},tg:{lists:{}},art};if(o.copy){let kept={value:JSON.parse(J(LIB))};A.ctx.window.siCache={get:async k=>k==='plib2'?kept:null,put:(k,v)=>{kept={value:v};},del(){}};}
  if(o.lib!==false)R('_plibRan=Date.now();_plibD='+J(LIB)+';_plibM=null');
  const html=()=>R('stkpSectionHtml(_siSection)'),tick=()=>new Promise(r=>setTimeout(r,5));
  const go=async h=>{A.ctx.location.hash=h;const r=R('_siTkConsumeHash()');await tick();return r;};
  const ready=async()=>{html();await tick();};
  return{A,R,html,tick,go,ready,pos,reads:()=>reads,names,ls,el:i=>A.ctx.document.getElementById(i),shown:()=>R('stkpSectionHtml(_siSection)')};
}
const tabs=h=>{const m={};h.replace(/id="stkp-t-(\w+)"[^>]*>[^<]*<span>([\d,]+)<\/span>/g,(x,k,n)=>{m[k]=Number(n.replace(/,/g,''));});return m;};
async function checks(si,sp){
  const o={},X=p=>app(Object.assign({si,sp},p));
  // ── first paint, the lists ──
  let a=X();const first=a.html();
  o['loading: the first paint says the library copy is being read, with no number']=/Reading the Product library/.test(first)&&!/stkp-list/.test(first)&&/role="status"/.test(first);
  await a.tick();let h=a.html();const plan=a.R('stkPlanNow()');
  o['headline: a question, then a sentence with the numbers of the plan']=/What should we make next\?/.test(h)&&(t=>t.pcs>0&&h.includes('Up to '+t.pcs+' pieces in '+plan.T.now.n+' product')&&h.includes('A careful count is '+t.care+'.'))(a.R('stkpSum(stkPlanNow().make.now)'));
  const SUBS={make:['now','next','small','empty','order'],sell:['end','long','rest','dead']};let same=true,seen=0;
  for(const sec of ['make','sell'])for(const sub of SUBS[sec]){await a.go('#inventory/'+sec+'/'+sub);const x=a.html(),t=tabs(x),n=plan[sec][sub].length,m=/data-n="(\d+)"/.exec(x),rows=(x.match(/<li class="stkp-row"/g)||[]).length;
    seen+=n;if(Object.keys(t).length!==SUBS[sec].length||t[sub]!==n||(m?Number(m[1]):0)!==n||rows!==n||(!n&&!/Nothing here\./.test(x)))same=false;}
  o['counts: the number on every tab is the length of its list, and the rows drawn']=same&&seen>3;
  await a.go('#inventory/make/now');h=a.html();
  o['tabs are links with a path on top, not on/off buttons; the open one is marked']=/<nav class="stkp-path"/.test(h)&&/id="stkp-t-now" href="#inventory\/make\/now" aria-current="page"/.test(h)&&!/id="stkp-t-\w+"[^>]*aria-pressed/.test(h);
  o['rail: Make next and Sell off stand after Today, with the counts of their lists']=J(a.R('_siNavItems().map(t=>[t.id,t.count])').slice(0,3))===J([['today',null],['make',plan.make.now.length],['sell',plan.sell.end.length+plan.sell.long.length]]);
  await a.go('#inventory/sell/end');h=a.html();
  o['row: picture place, name, code, size boxes, numbers and a reason in words']=/<li class="stkp-row"/.test(h)&&/class="stkp-pic"/.test(h)&&/GH901 · Hoodies/.test(h)&&/class="stkp-szs"/.test(h)&&/Left when its season ends/.test(h)&&/class="stkp-why"/.test(h);
  o['escaping: a name with markup is text everywhere, in the list and on its page']=!h.includes('<img src=x')&&h.includes('Hoodie &lt;img src=x onerror=1&gt; &quot;A&quot; &amp; &#39;B&#39;');
  o['size boxes: an empty size that was selling is red and says so in words too']=/<span class="out" title="S: 0 in stock\. Empty, and it was selling"><b>S<\/b>0<i class="stkp-sr">, Empty, and it was selling<\/i>/.test(h);
  o['no cost, margin or profit anywhere on the screens']=!/cost|margin|profit/i.test(first+h+a.R('stkpSectionHtml("make")'));
  await a.go('#inventory/sell/end');
  // ── a product, Back ──
  a.el('main-content').classList.add('si-takeover');a.el('main-content').scrollTop=730;
  await a.go('#inventory/sell/end/p/GH901');h=a.html();
  o['product: its own address, the table by size with every count, and the three links']=a.R('stkpKey()')==='sell/end/p/GH901'&&/class="stkp-t"/.test(h)&&/Days in stock, of 30/.test(h)&&/id="stkp-sales"[^>]*onclick="window\._siSkuOpen\(this\.dataset\.code\)"/.test(h)&&/id="stkp-details" href="#library\/p\/GH901"/.test(h)&&/id="stkp-ignore"/.test(h)&&!h.includes('<img src=x');
  o['product: opens at its top; Previous and Next walk the list it came from']=a.el('main-content').scrollTop===0&&/id="stkp-prev"/.test(h)&&/id="stkp-next"/.test(h)&&/1 of \d+ in Left at season end/.test(h);
  const L=a.R('stkpPcs(stkPlanNow().by.get("GH901"))');
  o['product: the counted pieces beside the laid ones of every size, an empty size as an estimate, and the ratio']=L.fit.est.join()==='M'&&(e=>e>0&&h.includes('data-h="Counted">about '+e+'<')&&h.includes('data-h="Make"><b>'+L.sizes.M+'</b><'))(plan.by.get('GH901').sizes.find(z=>z.z==='M').estMake)&&/its count is an estimate/.test(h)&&h.includes('Make '+L.n+' pieces')&&h.includes(a.R('powFitSay(stkpPcs(stkPlanNow().by.get("GH901")).fit).join(". ")'));
  {const u=X();u.R('for(const c of ["GH902","GH903","GH904","GH905"])delete _plibD.art[c].seasons;_plibM=null');await u.ready();await u.go('#inventory/make/now/p/GH901');o['product: a size that is not known says "Not known", never 0']=/data-h="Counted">Not known</.test(u.html());}
  o['Escape on a product goes back to its list, not out of Inventory Intel']=a.R('stkpEsc()')===true&&a.A.ctx.location.hash==='#inventory/sell/end';
  await a.go('#inventory/sell/end');
  o['Back: the list again, at the same place, with the focus on the row that was open']=a.R('stkpKey()')==='sell/end'&&a.el('main-content').scrollTop===730&&a.A.state.activeElement===a.el('stkp-r-GH901');
  await a.go('#inventory/make/nonsense');
  o['an address with a list that does not exist lands on a list, never a blank page']=/^make\/\w+$/.test(a.R('stkpKey()'))&&/stkp-tabs/.test(a.html());
  // ── ignore and undo, through the existing writer ──
  await a.go('#inventory/sell/end');const w0=a.A.state.writes.length;
  await a.R('window._siIgApply("GH901","1m")');await a.tick();h=a.html();
  o['ignore: one write by Inventory Intel\'s writer, and the product leaves the lists and the counts']=a.A.state.writes.length===w0+1&&!/stkp-r-GH901/.test(h)&&!a.R('stkPlanNow()').sell.end.some(i=>i.code==='GH901');
  await a.go('#inventory/sell/end/p/GH901');h=a.html();
  o['ignore: its page says so and offers Undo']=/id="stkp-ig"/.test(h)&&/id="stkp-undo"[^>]*onclick="window\._siIgRestore\(this\.dataset\.code\)"/.test(h)&&!/id="stkp-ignore"/.test(h);
  await a.R('window._siIgRestore("GH901")');await a.go('#inventory/sell/end');
  o['undo: it is back in the list']=/stkp-r-GH901/.test(a.html());
  // ── a redraw keeps the place, the focus and typed text ──
  await a.go('#inventory/make/now');a.el('si-content').innerHTML=a.html();
  const box=a.el('stkp-slow');box.tagName='INPUT';let typed='4',puts=0;Object.defineProperty(box,'value',{get:()=>typed,set:v=>{typed=v;puts++;}});box.focus();a.el('main-content').scrollTop=410;
  a.R('_siPoVer++;_siPoState="error"');a.R('stkpPaint()');
  o['redraw (a part landed): scroll, focus and the half-typed number are kept']=a.el('main-content').scrollTop===410&&a.A.state.activeElement===box&&box.value==='4'&&puts===1&&/id="stkp-nopo"/.test(a.el('si-content').innerHTML);
  const before=a.el('si-content').innerHTML;a.el('si-content').innerHTML='KEPT';a.R('stkpPaint()');
  o['redraw with nothing new touches nothing']=a.el('si-content').innerHTML==='KEPT'&&before.length>0;
  a.R('window.stkpNum("slow","40")');h=a.html();
  o['careful count: another pace is a what-if, said as not saved, with a way back']=/What if: not saved/.test(h)&&/id="stkp-own"/.test(h)&&a.R('stkPlanNow({slow:.4,late:undefined})').slow===.4&&a.A.state.writes.length===w0+2;
  a.R('window.stkpSet("part","must")');h=a.html();
  o['filter "must sell by": only products whose season ends inside the cover']=/id="stkp-p-must" aria-pressed="true"/.test(h)&&/Must sell by 31 Jan/.test(h);
  // ── who gets in ──
  let who=true;
  for(const u of ['afnan','ammar','mustafa']){const b=X({session:{uid:'u',u,name:'x',role:u==='mustafa'?'manager':'owner'}});await b.ready();
    if(!b.R('_siNavItems().some(t=>t.id==="make")&&_siNavItems().some(t=>t.id==="sell")')||!/stkp-tabs/.test(b.html())||!/href="#inventory\/make\/now"/.test(b.R('_siSkuPlanLine()')))who=false;}
  o['the three who plan production get both sections and the link above the SKU Table']=who;
  let none=true;
  for(const s of [{uid:'u',u:'daniyal',name:'x',role:'csr_lead'},{uid:'u',u:'umair',name:'x',role:'fulfillment'},{uid:'u',u:'sami',name:'x',role:'creator_content_ops_lead'},{uid:'u',u:'raees',name:'x',role:'production_manager'}]){
    const b=X({session:s});b.R('_siSection="today"');await b.go('#inventory/make/now/p/GH901');
    if(b.R('_siNavItems().some(t=>t.id==="make"||t.id==="sell")')||b.R('_siSection')!=='today'||b.R('stkpSectionHtml("make")')!==''||b.R('stkpSectionHtml("sell")')!==''||/href=/.test(b.R('_siSkuPlanLine()'))||b.R('stkpNavCount("make")')!==null||b.R('stkpRoute("make","now")')!==false)none=false;}
  o['for everyone else there is no rail item, the address lands on Today and nothing is drawn']=none;
  // ── honest states ──
  {const c=X();await c.ready();const was=c.R('[stkpNavCount("make"),stkpNavCount("sell")]');c.R('for(const k in _plibD.art)delete _plibD.art[k].seasons;_plibD=Object.assign({},_plibD);_plibM=null;_stkdMemo=null');
  o['the rail has no number while most products have no season, never a 0']=was.every(n=>n!==null)&&c.R('stkPlanNow().sell.end.length')===0&&c.R('stkpNavCount("sell")')===null&&c.R('stkpNavCount("make")')===null&&!/>0<\/span>/.test(c.R('_siTkRailHtml()'));}
  const page=b=>b.el('si-content').innerHTML,later=()=>new Promise(r=>setTimeout(r,90)),LISTS=/stkp-lead/,W={GP902:{code:'GP902',name:'Name of GP902',active:true,seasons:['winter']}},NOSEA=/Seasons are not in the library yet/;
  const libIdle=async x=>{for(let i=0;i<2000&&x.R('!!_plibRun||!!_stkp.fresh');i++)await x.tick();};
  let b=X({lib:false,copy:true,server:W,slow:true});await b.ready();const c1=page(b);await later();
  for(let i=0;i<2000&&b.R('!!_plibRun||!!_stkp.fresh');i++)await b.tick();   // the check has ended, however slow this computer is
  const c2=page(b),cr=b.reads(),once=b.names.filter(n=>n==='articles').length;b.R('_plibRan-=_PLIB_CHECK_MS-60000;stkpPaint()');await b.tick();   // a redraw 4 minutes after the check: still inside the library's 5
  o['an old library copy is shown at once, then checked: a season set elsewhere shows by itself']=LISTS.test(c1)&&NOSEA.test(c1)&&LISTS.test(c2)&&!NOSEA.test(c2);
  o['the check is the library\'s own: not again on every redraw, its fresh copy is kept, its closed page is not drawn, nothing is written']=once===1&&b.reads()===cr&&(await b.A.ctx.window.siCache.get('plib2')).value.art.GP902.seasons[0]==='winter'&&!b.el('plib-body').innerHTML&&b.A.state.writes.length===0;
  b=X({lib:false,server:W,slow:true});await b.ready();h=page(b);const n0=b.R('stkpNavCount("make")');await libIdle(b);
  o['a device with no copy: "Loading the Product Library", no number, then the lists by themselves']=/Loading the Product Library/.test(h)&&!LISTS.test(h)&&n0===null&&LISTS.test(page(b));
  const P={si,sp,lib:false,server:W,fail:true};b=app(P);await b.ready();await b.tick();h=page(b);const f0=b.reads();b.R('stkpPaint()');await b.tick();const f1=b.reads();P.fail=false;b.R('window.stkpAgain("lib")');const f2=page(b);await libIdle(b);
  o['no copy and the library cannot be read: said, no number, no loop; Retry loads it']=/The Product Library could not be loaded/.test(h)&&/role="alert"/.test(h)&&!LISTS.test(h)&&!NOSEA.test(h)&&f0>0&&f1===f0&&/Loading the Product Library/.test(f2)&&LISTS.test(page(b));
  b=X({lib:false,copy:true,fail:true});await b.ready();await b.tick();h=page(b);
  o['a copy that could not be checked: the lists stay, and it says a season may be old, with Retry']=LISTS.test(h)&&/could not be checked for changes/.test(h)&&/id="stkp-retry-lib"/.test(h);
  b=X({lib:false,copy:true});b.R('_siSection="today";_siNavItems()');await b.tick();const q1=b.R('stkpNavCount("make")');await b.tick();const lib=()=>b.names.includes('articles'),q2=lib();b.R('_siSection="make";currentPage="dashboard";stkpPaint()');await b.tick();const q3=lib();
  const no=X({lib:false,copy:true,session:{uid:'u',u:'raees',name:'x',role:'production_manager'}});await no.ready();no.R('stkpPaint()');await no.tick();
  o['the library is read for these sections only: not for the rail, not from another page, not for other people']=q1>0&&!q2&&!q3&&no.reads()===0;
  b=X({lib:false});await b.ready();await b.tick();h=b.html();const all=b.R('stkPlanNow().T.all-stkPlanNow().T.ignored');
  o['a library without any season: says how many products have no season, lists them, links to the library, shows no list']=h.includes('Seasons are not in the library yet: '+all+' of '+all+' products have none, so they are not counted.')&&/href="#library\/tags\/load"/.test(h)&&/GH901/.test(h)&&!/stkp-list/.test(h);
  b=X();await b.ready();h=b.html();
  o['one product without a season: said on top with its old mark place, the lists still stand']=/Seasons are not in the library yet: 1 of \d+ products/.test(h)&&/<b>GP902<\/b>/.test(h)&&/stkp-h/.test(h);
  b=X({session:{uid:'u',u:'mustafa',name:'x',role:'manager'},lib:false});await b.ready();await b.tick();
  o['the library link for the one who cannot load tags opens the library itself']=/id="stkp-lib" href="#library"/.test(b.html());
  b=X({hist:'idle',slow:true});await b.ready();h=b.html();
  o['stock history still loading: "Counting days in stock", no number']=/Counting days in stock/.test(h)&&!/stkp-list/.test(h)&&!/Up to/.test(h);
  b=X({hist:'old',slow:true});const r0=b.reads();await b.ready();h=b.html();const r1=b.reads();b.html();b.R('stkpNavCount("make")');
  o['a device copy without sizes: ONE automatic full read starts, and the page says it is counting']=r1===r0+1&&b.reads()===r1&&/Counting days in stock/.test(h);const k0=b.ls['groovy-stkp-fullread'];
  await later();h=b.html();
  o['the device remembers its full read only when it is done']=k0===undefined&&b.ls['groovy-stkp-fullread']===TODAY;
  o['after that one read it is never started again by itself: the page says what is missing, with a button']=b.reads()===r1&&/The days in stock are not known yet/.test(h)&&/id="stkp-retry-hist"/.test(h)&&!/stkp-list/.test(h);
  b=X({hist:'old',slow:true,fail:true});await b.ready();await later();h=b.html();b.R('stkpPaint()');await later();
  o['a full read that failed is not remembered, and is not started again in this visit']=b.ls['groovy-stkp-fullread']===undefined&&b.reads()===1&&/The stock history could not be read/.test(h);
  b=X({hist:'old',ls:{'groovy-stkp-fullread':'2026-12-20'}});await b.ready();const q0=b.reads();b.html();
  o['a device that already did its full read does not do another']=b.reads()===q0;
  b=X({hist:'idle',fail:true});await b.ready();b.html();await b.tick();await b.tick();h=b.html();const e0=b.reads();
  o['a failed read: said plainly, with Retry, and no number']=/The stock history could not be read/.test(h)&&/role="alert"/.test(h)&&/id="stkp-retry-hist"/.test(h)&&!/stkp-list/.test(h);
  b.R('window.stkpAgain("hist")');
  o['Retry reads only the stock history again']=b.reads()===e0+1;
  b=X({po:'error'});await b.ready();h=b.html();const p0=b.reads(),l0=b.pos.subs.length;b.R('window.stkpAgain("po")');
  o['open POs unreadable: said, none taken off, the lists stay, Retry reads only the POs']=/Open POs could not be read, so none are taken off/.test(h)&&/stkp-list|stkp-none/.test(h)&&b.reads()===p0&&l0===0&&b.pos.open()===1;
  b=X({meta:'error'});await b.ready();h=b.html();
  o['ignore list unreadable: said, with Retry']=/The ignore list could not be read/.test(h)&&/id="stkp-retry-ignore"/.test(h);
  b=X();await b.ready();b.R('_siSnapshot=null');h=b.html();
  o['no stock count: said, never 0']=/stock count from Shopify is not here yet/.test(h)&&!/stkp-list/.test(h);
  b=X();await b.ready();b.html();
  o['the screens read nothing from the database and write nothing by themselves']=b.reads()===0&&b.pos.subs.length===0&&b.A.state.writes.length===0;
  return o;
}
module.exports=async function(){
  const s=suite('stock plan screens');s.section('Make next and Sell off');
  const o=await checks(SI,SP);Object.keys(o).forEach(k=>s.ok(k,o[k]===true));
  s.section('each rule broken once');
  const brk=async(name,from,to,label)=>{
    const inSp=SP.split(from).length===2;if(!inSp&&SI.split(from).length!==2){s.ok('break "'+name+'": its text stands once',false);return;}
    let r;try{r=await checks(inSp?SI:SI.replace(from,to),inSp?SP.replace(from,to):SP);}catch(e){s.ok('break "'+name+'" is caught',true,'threw: '+e.message);return;}
    const k=Object.keys(r).find(x=>x.startsWith(label));s.ok('break "'+name+'" is caught',!!k&&r[k]!==true,label);
  };
  await brk('everyone may open the sections',"return typeof plibCanEdit==='function'&&plibCanEdit();","return true;",'for everyone else');
  await brk('the rail shows the sections to all',"return _SI_SECTIONS.filter(x=>(p||!x.plan)&&(m||!x.money));}","return _SI_SECTIONS.filter(x=>!x.money);}",'for everyone else');
  await brk('a name is put in as markup',"<span><b>${_siEsc(it.name)}</b>","<span><b>${it.name}</b>",'escaping');
  await brk('a tab counts something else',"const count=k=>ok?`<span>${_stkpN(plan[sec][k].length)}</span>`:'';","const count=k=>ok?`<span>${_stkpN(plan[sec][k].length+1)}</span>`:'';",'counts');
  await brk('the rail says 0 while the count is not ready',"if(!b.ready)return null;","if(!p)return null;",'the rail has no number');
  await brk('Back forgets the place',"_stkp.after={y:_stkp.y[key]||0,focus:'stkp-r-'+was,row:was};","_stkp.after={y:0,focus:''};",'Back:');
  await brk('a redraw drops the typed text',"b.value=typed.v;","",'redraw (a part landed)');
  await brk('the device does not remember its full read',"if(_siHistState==='ok')try{localStorage.setItem(_STKP_FULL_KEY,plan.today);}catch(e){}","",'the device remembers');
  await brk('a failed full read is remembered',"if(_siHistState==='ok')try{","try{",'a full read that failed');
  await brk('the copy is never checked',"  if(!quiet)_stkpFresh();","",'an old library copy');
  await brk('the check does not redraw',"_stkp.fresh=false;_siPlanRepaint();","_stkp.fresh=false;",'a device with no copy');
  await brk('the check has no limit of its own',"  if(!quiet)_stkpFresh();","  if(!quiet){if(Date.now()-_plibRan>_PLIB_CHECK_MS/2)_plibRan=0;_stkpFresh();}",'the check is');
  await brk('Retry of the library does nothing',"_plibLoad('failed');","",'no copy and the library');
  await brk('a failed check is not said',"if(!_plibRun&&['art','sea']","if(false&&['art','sea']",'a copy that could not');
  await brk('the rail reads the library too',"if(!quiet)_stkpFresh","_stkpFresh",'the library is read for');
  await brk('another page reads the library',"_stkp.fresh||!_siLoadAlive()||","_stkp.fresh||",'the library is read for');
  await brk('missing library shows lists anyway',"if(!s.library)return{st:'nolib',plan};","",'a device with no copy');
  await brk('not known is drawn as 0',":n(z[k]);",":_stkpN(z[k]||0);",'product: a size that is not known');
  await brk('the address ignores the product',"if(a[1]==='p'&&a[2])","if(false)",'product: its own address');
  return s;
};
module.exports.app=app;   // tests/smoke-layout.js draws the same invented shop

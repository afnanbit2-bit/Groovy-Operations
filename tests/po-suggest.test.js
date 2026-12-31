/* The suggestions of New PO without a page: the rules (js/po-work-core.js, required in node as it is), then the real screen over the real Inventory Intel, calculator and "Make next" with the invented
   shop of tests/stock-plan-screens.test.js: the same products and quantities as "Make next", drafts, old numbers, a phone, who gets in. The page itself: tests/e2e/po-new.e2e.js. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite,ROOT}=require('./harness'),{app}=require('./stock-plan-screens.test'),J=JSON.stringify;
const SRC=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8'),CORE=SRC('po-work-core.js');
const core=src=>{const m={exports:{}};new Function('module','require',src)(m,f=>require(path.join(ROOT,'js',f)));return m.exports;};
const C0={console};vm.createContext(C0);vm.runInContext(SRC('stock-calc.js')+';this.stkPlan=stkPlan;',C0);
const T='2026-12-26',P=o=>Object.assign({id:o.code,name:o.code,cat:'Winter tops',sub:'Hoodies',seasons:['winter','spring'],seasonOk:true,price:1000,launched:'2024-01-01',salesFrom:'2024-01-01',months:{},ord:0,rtd:0,lastSale:'2026-12-25',work:{},pos:[],sizes:[]},o);
const Z=(z,q,sold)=>({z,q,on:sold==null?0:30,sold:sold||0,all:sold||0});   // sold in 30 days in stock
const F=(code,x)=>Object.assign({code,name:code,miss:[],open:[],oldies:[]},x),draft=n=>({id:'PO-'+n,flow:2,poStatus:'reserved',qty:50});
function checks(X){
  const o={},one=p=>C0.stkPlan([P(Object.assign({code:'A1'},p))],T).items[0],lv=p=>X.powLate(one(p)),G=(l,f,skip)=>X.powSuggest(C0.stkPlan(l.map(P),T),f||(c=>F(c)),skip||(()=>false));
  // ── late: making takes 10 days ──   60 sold in 30 days = 2 a day
  o['late: a size is empty, also when the others are full']=(l=>l.level==='late'&&l.head==='Size M is empty'&&l.out)(lv({sizes:[Z('S',900,60),Z('M',0,60)]}));
  o['late: all sold out']=lv({sizes:[Z('M',0,60)]}).head==='Sold out now';
  o['late: 18 pieces at 2 a day end in 9 days, before the 10 of making']=(l=>l.level==='late'&&l.head==='Size M ends in 9 days'&&!l.out)(lv({sizes:[Z('S',900,60),Z('M',18,60)]}));
  o['soon: 10 days is not late, 23 days is soon, 24 days (10 + 14) is not']=[20,46,48].map(q=>lv({sizes:[Z('M',q,60)]}).level).join()==='soon,soon,ok';
  o['late: work makes it longer: 20 pieces are late when it is printed']=lv({work:{print:1},sizes:[Z('M',20,60)]}).level==='late';
  o['next: its season has not started']=lv({seasons:['summer'],sizes:[Z('M',0,60)],months:{}}).level==='next';
  o['a size that is not made here says nothing']=lv({sizes:[Z('M',900,60),Z('30',0,60)]}).level==='ok';
  o['a product with only a pace of its own (last year) is judged as a whole']=(l=>l.level==='late'&&l.head==='The stock ends in 5 days')(X.powLate({making:{days:10},days:{live:true},stock:10,pace:2,sizes:[{z:'M',q:10,lasts:null}]}));
  // ── the order: the plan puts what loses most first ──
  const L=[{code:'B',sizes:[Z('M',60,60)]},{code:'C',price:5000,sizes:[Z('M',46,60)]},{code:'D',sizes:[Z('M',18,60)]},{code:'E',price:9000,sizes:[Z('M',0,60)]},{code:'N',seasons:['spring'],sizes:[Z('M',0)],months:{'2026-02':600,'2026-03':600,'2026-04':600}},{code:'S',sizes:[Z('M',0,6)]}];
  let g=G(L);const plan=C0.stkPlan(L.map(P),T),codes=l=>l.map(r=>r.code).join();
  o['order: late, soon, enough, next season, small top-ups; inside a group the order of the plan']=codes(g.rows)==='E,D,C,B,N,S'&&g.rows.map(r=>r.late.level).join()==='late,late,soon,ok,next,late'&&g.rows.map(r=>r.rank).join()==='1,2,3,4,5,6';
  o['the plan itself had another order, so this was tested']=plan.make.now.map(i=>i.code).join()!=='E,D,C,B';
  o['the counts are the lists']=J(g.n)===J({all:6,late:2,soon:1,ok:2,small:1,draft:0,none:0})&&['all','late','soon','ok','small','draft','none'].every(k=>X.powShow(g,k).length===g.n[k]);
  o['a small top-up is in its own group only: not late, not soon, not counted as late']=codes(X.powShow(g,'small'))==='S'&&!codes(X.powShow(g,'late')).includes('S')&&!codes(X.powShow(g,'ok')).includes('S');
  o['train: late ones, without a top-up that is too small for a PO']=codes(g.train)==='E,D';
  o['train: 12 at most']=G(Array.from({length:20},(x,i)=>({code:'K'+(10+i),sizes:[Z('M',0,60)]}))).train.length===12;
  // ── what New PO opens with ──
  o['prefill: the pieces of the plan, by size, and the priority']=g.rows.every(r=>{const p=X.powPrefill(r,T),f=X.powFit(plan.by.get(r.code),r.F,0);return p.qty===f.total&&J(p.sizes)===J(f.sizes)&&Object.values(p.sizes).reduce((a,b)=>a+b,0)===p.qty&&X.powLay(p.sizes,{near:0}).off===0&&p.from.rank===r.rank&&p.from.date===T;})&&g.rows.map(r=>X.powPrefill(r,T).priority).join()==='high,high,normal,normal,normal,normal';
  // ── every product has a row, also when nothing is suggested ──
  {const q=G([...L,{code:'FULL',sizes:[Z('M',900,60)]},{code:'NOS',seasons:null,sizes:[Z('M',5,60)]}]),p=C0.stkPlan([...L,{code:'FULL',sizes:[Z('M',900,60)]},{code:'NOS',seasons:null,sizes:[Z('M',5,60)]}].map(P),T),w=(c,x)=>X.powRowOf(q,p,F(c,x)),D={open:[draft(7)]};
   o['a searched product: the row of the list when it is on it']=w('E')===q.rows[0]&&w('NOS')===q.none.find(r=>r.code==='NOS');
   o['enough stock: its numbers, no rank, and nothing filled in']=(r=>r.it.make===0&&r.late.level==='ok'&&!r.rank&&J(X.powPrefill(r,T))===J({code:'FULL'}))(w('FULL'));
   o['a product Shopify does not have: said']=(r=>!r.it&&/not in the stock list/.test(X.powWhy(r)[0]))(w('ZZ'));o['a new code (-T) finds the numbers of the old one']=w('FULL-T').it===p.by.get('FULL')&&w('FULL-T').code==='FULL-T';
   o['no numbers at all: a row that can still be picked, with its draft']=(r=>r.code==='E'&&!r.it&&X.powWhy(r)[0]===''&&r.d.length===1&&J(X.powPrefill(r,T))===J({code:'E'}))(X.powRowOf(null,null,F('E',D)));}
  // ── left out ──
  g=G([...L,{code:'CAP',cat:'Accessories',sizes:[Z('M',0,60)]},{code:'JEAN',cat:'Not made here',sizes:[Z('30',0,60)]},{code:'RET',retired:true,sizes:[Z('M',0,60)]},{code:'IGN',ignored:true,sizes:[Z('M',0,60)]},{code:'FULL',sizes:[Z('M',900,60)]}]);
  o['left out: caps, jeans, retired, ignored, and nothing to make']=codes(g.rows)==='E,D,C,B,N,S';
  // ── drafts ──
  const f=c=>F(c,{D:{open:[draft(7)]},E:{open:[{id:'PO-8',flow:2,poStatus:'in_production',currentStage:'cutting',qty:5}]},C:{miss:['fab','chart'],oldies:[{id:'PO-3'}]},Q:{open:[draft(9)]}}[c]);
  g=G([...L,{code:'Q',seasons:null,sizes:[Z('M',5,60)]},{code:'R',seasons:[],sizes:[Z('M',5,60)]},{code:'CAP2',seasons:null,sizes:[]}],f,c=>c==='CAP2');
  o['a draft takes its product off the list and the train; a PO that is being cut does not']=codes(g.rows)==='E,C,B,N,S'&&codes(g.train)==='E'&&codes(g.drafts)==='D,Q'&&g.drafts[0].d[0].id==='PO-7'&&g.rows.map(r=>r.rank).join()==='1,2,3,4,5';
  o['no season: counted apart, a cap is not among them']=codes(g.none)==='R'&&g.noSeason===1&&X.powWhy(g.none[0])[0]==='No season yet';
  o['a product with missing details, and one with an old PO, stay on the list']=g.rows.some(r=>r.code==='C'&&r.F.oldies.length===1);
  o['nothing to make: an empty list, no train']=(e=>!e.rows.length&&!e.train.length&&e.n.all===0)(G([{code:'FULL',sizes:[Z('M',900,60)]}]));
  // ── words, changes, age ──
  o['only 90 days of sales are read: "no sales last year" is not said']=X.powNoWhy('No sales in its season last year to go on',true)==='Its older sales are not read yet'&&X.powNoWhy('No season yet',true)==='No season yet'&&/last year/.test(X.powNoWhy('No sales in its season last year to go on',false));
  const a=draft(1),sig=X.powPoSig([a]);
  o['a PO that is new, started, cancelled, or has another quantity is a change; a note is not']=[[a,draft(2)],[Object.assign({},a,{entryStartedAt:5})],[Object.assign({},a,{poStatus:'cancelled'})],[Object.assign({},a,{qty:9})]].every(l=>X.powPoSig(l)!==sig)&&X.powPoSig([Object.assign({},a,{notes:'x'})])===sig;
  o['old: more than 24 hours']=!X.powOld(0,864e5)&&X.powOld(0,864e5+1)&&!X.powOld(null,1e12);
  // ── any shop ──   invented shops, always the same ones
  let r=7,same=true;const rnd=n=>(r=r*16807%2147483647)%n;
  for(let t=0;t<150;t++){
    const l=Array.from({length:12},(x,i)=>({code:'X'+(10+i),price:500*(1+rnd(9)),seasons:[['winter'],['winter','spring'],['spring'],null][rnd(4)],ignored:!rnd(9),retired:!rnd(9),cat:rnd(8)?'Winter tops':'Accessories',months:{'2026-02':rnd(400),'2025-12':rnd(400)},sizes:['S','M','L'].map(z=>Z(z,rnd(90),rnd(5)?rnd(90):null))}));
    const p=C0.stkPlan(l.map(P),T),d='X'+(10+rnd(12)),q=X.powSuggest(p,c=>F(c,c===d?{open:[draft(1)]}:{}),()=>false),all=[...q.rows,...q.drafts.filter(x=>x.it)];
    for(const k of ['now','small','next']){const want=p.make[k].map(i=>i.code+':'+i.make),got=all.filter(x=>x.list===k).map(x=>x.code+':'+x.it.make);if(J([...want].sort())!==J([...got].sort()))same=false;
      ['late','soon','ok','next'].forEach(v=>{const w=q.rows.filter(x=>x.list===k&&x.late.level===v).map(x=>x.code);if(J(w)!==J(p.make[k].map(i=>i.code).filter(c=>w.includes(c))))same=false;});}
  }
  o['150 invented shops: every product of the plan once, with the pieces of the plan, in its order']=same;
  return o;
}
async function screen(o){   // the real screen; the page is the harness's stand-in
  const b=app(Object.assign({hist:'ok'},o));await b.ready();
  b.R('var _posLoadAt=1,_posLoadFailed=[];window.runTransaction=function(){};');
  vm.runInContext(SRC('po-new.js'),b.A.ctx,{filename:'po-new.js'});
  b.R('poFlowIsPc=()=>'+(o&&o.phone?'false':'true')+';_siPoState="idle";');
  if(o&&o.pos)b.R('allPOs='+J(o.pos)+';_plibM=null');
  b.r=await b.R('ponSellLoad()');b.g=()=>b.R('powSuggest(_ponSellR.plan,_spoFact,_spoSkip)');
  b.rowsHtml=()=>b.R('(()=>{const G=powSuggest(_ponSellR.plan,_spoFact,_spoSkip);return[...G.rows,...G.drafts,...G.none].map(x=>_spoRow(_ponSellR.plan,x)).join("");})()');
  b.R('spoPaint=()=>{}');return b;
}
module.exports=async function(){
  const s=suite('po-suggest');s.section('the rules');
  const o=checks(core(CORE));Object.keys(o).forEach(k=>s.ok(k,o[k]===true));
  s.section('each rule broken once');
  const brk=(name,from,to,label)=>{
    if(CORE.split(from).length!==2){s.ok('break "'+name+'": its text stands once',false);return;}
    let r;try{r=checks(core(CORE.replace(from,to)));}catch(e){s.ok('break "'+name+'" is caught',true,'threw: '+e.message);return;}
    const k=Object.keys(r).find(x=>x.startsWith(label));s.ok('break "'+name+'" is caught',!!k&&r[k]!==true,label);
  };
  brk('late counts the soon days',"low[1]<mk?'late'","low[1]<mk+POW_SOON?'late'",'soon:');
  brk('drafts stay on the list',"if(d.length)drafts.push(Object.assign(r,{d}));else rows.push(r);","rows.push(r);",'a draft takes');
  brk('late ones are not first',"at(a[0])-at(b[0])||","",'order:');
  brk('the small top-ups ride',"&&r.list!=='next'&&!powSmall(r)).slice",").slice",'train: late ones');
  brk('small top-ups count as late',"G.rows.filter(r=>!powSmall(r)&&(","G.rows.filter(r=>(",'a small top-up');
  brk('a cap is asked for its season',"if(skip(m.code))return;","",'no season:');

  s.section('the same as "Make next" on the same data');
  let b=await screen();s.ok('the numbers are there',b.r.st==='ok',J([b.r.st,b.r.why]));
  const next=b.R('stkpState().plan'),rows=k=>b.R('_stkpRows(stkpState().plan,"make","'+k+'").map(i=>i.code+":"+stkpPcs(i).n+":"+JSON.stringify(stkpPcs(i).sizes))'),mine=k=>b.g().rows.filter(r=>r.list===k).map(r=>r.code+':'+r.fit.total+':'+J(r.fit.sizes));
  s.ok('it is the same plan',next===b.r.plan);let n=0;
  for(const k of ['now','small','next']){n+=rows(k).length;s.eq('the products and pieces of "'+k+'"',J(mine(k).sort()),J(rows(k).sort()));}s.ok('and there were some',n>1,n);
  const html=b.html();s.ok('"Make next" draws the same pieces',b.g().rows.filter(r=>r.list==='now').every(r=>html.includes('>'+r.fit.total.toLocaleString('en-US')+' piece')));
  {const G=b.g(),all=G.rows,L=r=>{b.A.ctx.__r=r;return b.R('({p:stkpPcs(__r.it),pre:powPrefill(__r,"2026-12-25"),slim:_stkpRow(_ponSellR.plan,__r.it,"make",__r.list)})');};
   s.ok('what the form opens with is what the row of "Make next" says, by size, in all, and as ratio x layers',all.length>1&&all.every(r=>{const x=L(r),f=x.p.fit;return x.pre.qty===x.p.n&&J(x.pre.sizes)===J(x.p.sizes)&&Object.keys(f.ratio).every(z=>f.ratio[z]*f.layers===x.p.sizes[z])&&x.slim.includes(b.R('powRatioText(stkpPcs(__r.it).fit.ratio)')+', '+f.layers+' layer');}));
   s.eq('the headline adds up the same pieces',b.R('stkpSum(_ponSellR.plan.make.now).pcs'),all.filter(r=>r.list==='now').reduce((n,r)=>n+r.fit.total,0));}
  s.ok('a name is never markup',!/<img src=x/.test(b.rowsHtml())&&/&#60;img src=x/.test(b.rowsHtml()));
  s.ok('no season: with a way to the library',b.g().noSeason>=1&&/No season yet/.test(b.rowsHtml()));
  s.ok('money is the selling price only, as "Make next" shows it',!/cost|margin|profit/i.test(b.rowsHtml()));
  {const g=b.g(),all=[...g.rows,...g.drafts,...g.none].filter(r=>r.F&&r.F.code&&!r.F.retired&&r.F.miss.length);s.ok('a product with missing details says how many',all.length>0&&all.length===(b.rowsHtml().match(/\d+ details? missing</g)||[]).length,all.length+' '+(b.rowsHtml().match(/\d+ details? missing/g)||[]).length);s.ok('no word of approving is left',!/approve/i.test(b.rowsHtml()));}

  s.section('a first PO, an estimate, too small');
  {const c=await screen({pos:[]});c.R('_posLoadAt=1;_plibM=null;var __mk=(q,x)=>{const it=stkPlan([{id:"GH902",code:"GH902",name:"n",cat:"Winter tops",sub:"Hoodies",seasons:["winter"],seasonOk:true,price:1000,launched:"2024-01-01",salesFrom:"2024-01-01",months:{},ord:0,rtd:0,lastSale:"2026-12-24",work:{},pos:[],sizes:q}],"2026-12-25").items[0];return Object.assign(it,x);}');
   const z=(k,q,sold,x)=>Object.assign({z:k,q,on:30,sold,all:sold},x),P=(q,x)=>{c.A.ctx.__q=q;c.A.ctx.__x=x||{};return c.R('(()=>{const it=__mk(__q,__x),p=stkpPcs(it);return{it,p,say:stkpMakeSay(it),same:powRowOf(null,{by:new Map([["GH902",it]]),missing:[]},_spoFact("GH902")).fit};})()');};
   let r=P([z('S',0,300),z('M',0,600)]);s.ok('a first PO stops at 150 in both, and "Make next" says why',r.p.n===150&&r.p.cap===150&&r.same.total===150&&/150 at most, because it is its first PO/.test(r.say)&&r.p.care<=150,J([r.p,r.say]));
   r=P([z('S',0,30),z('M',0,60)]);r.it.sizes.push({z:'L',q:0,empty:true,estMake:40,make:null,care:null});c.A.ctx.__i=Object.assign({},r.it);const e=c.R('stkpPcs(__i)');
   s.ok('a size that was empty all month is laid too, named as an estimate',e.sizes.L>0&&e.fit.est.join()==='L'&&e.fit.raw===r.it.make+40&&e.care<=e.n,J(e));
   r=P([z('S',0,6),z('M',0,6)]);s.ok('too small: a top-up, compared with the count and not with the laid pieces',r.it.isSmall&&!r.it.isPO&&r.p.n>0&&r.same.total===r.p.n,J(r.p));
   r=P([z('M',0,60)],{ignored:true});s.ok('ignored: no pieces in either',r.p.n===null&&r.same===null);
   r=P([z('M',0,60)],{made:false,buy:true});s.ok('bought in: the count as it is, no ratio',r.p.n===r.it.make&&r.p.fit===null&&r.same===null);}

  s.section('a PO is made');
  {const c=b.g().rows[0],reads=b.reads(),pre=b.R('_spoKey()');b.R('allPOs.unshift('+J({id:'PO-50',fbKey:'PO-50',code:c.code,name:c.F.name,qty:40,flow:2,poStatus:'reserved',stages:{},ts:Date.parse('2026-12-25'),createdAt:'2026-12-25'})+')');
   b.R('allPOs[0].name=_plibModel().by.get('+J(c.code)+').name');s.ok('the change is seen without a read',b.R('_spoKey()')!==pre);
   await b.R('ponSellLoad()');s.eq('its product is a draft now',J(b.g().drafts.map(r=>r.code)),J([c.code]));s.ok('and off the list and the train',![...b.g().rows,...b.g().train].some(r=>r.code===c.code));s.ok('the row shows the PO and opens it',/data-po="PO-50"/.test(b.rowsHtml())&&/Draft PO-50/.test(b.rowsHtml()));s.eq('no read of the database',b.reads(),reads);
   b.R('allPOs[0].poStatus="cancelled"');await b.R('ponSellLoad()');s.ok('cancelled: the product is back',b.g().rows.some(r=>r.code===c.code)&&!b.g().drafts.length);
   b.R('Object.assign(allPOs[0],{poStatus:"in_production",currentStage:"cutting",flow:undefined})');await b.R('ponSellLoad()');s.ok('an old PO is only a note',b.g().rows.some(r=>r.code===c.code)&&/Old PO still moving: PO-50/.test(b.rowsHtml()));}

  s.section('numbers that are missing or old');
  b=await screen({lib:false,fail:true});s.ok('no library copy: no list, and a reason',b.r.st==='nolib'&&!!b.r.why,J(b.r));
  b=await screen();const at=x=>b.R('_siSnapshot.snapshot_at='+J(x)+';ponFreshHtml(Date.parse("2026-12-26T07:00:00Z"))');
  s.ok('two hours old: the time, no warning',/26 Dec 10:00 PKT/.test(at('2026-12-26T05:00:00Z'))&&!/24 hours/.test(at('2026-12-26T05:00:00Z')));s.ok('26 hours old: a warning',/more than 24 hours old/.test(at('2026-12-25T05:00:00Z')));
  s.ok('no time on the count: its day, and old after a day more',/25\/12\/2026/.test(at(null))&&!/24 hours/.test(at(null)));
  b.R('_siLinesScope="window"');const w=await b.R('ponSellLoad()');s.ok('only the last 90 days are read: said',w.part===true);b.R('_siFullFromCopy=async()=>{_siLinesScope="full";return true;}');s.ok('the older sales are on this device: used without asking',(await b.R('ponSellLoad()')).part===false);

  s.section('Refresh');
  {b=await screen();const calls=[];b.A.ctx.__calls=calls;b.R('currentPage="po-create";_ponDraw=_ponSell=()=>{};siRefresh=async o=>{__calls.push(o);return{read:[]};}');await Promise.all([b.R('ponRefresh()'),b.R('ponRefresh()')]);
   s.eq('one refresh of Inventory Intel for two presses, allowed on this page',J(calls),J([{anywhere:true}]));s.ok('nothing newer is said',/nothing newer/.test(b.R('_ponFresh.say')));
   b.R('siRefresh=async()=>({error:"meta"})');await b.R('ponRefresh()');s.ok('a refresh that fails is said, and the plan stays',b.R('_ponFresh.bad')&&b.R('_ponSellR.st')==='ok');}
  {const c=app({hist:'ok'});await c.ready();c.R('currentPage="po-create"');s.eq('without that, the refresh stays Inventory Intel\'s own',J(await c.R('siRefresh()')),J({skipped:'not-ready'}));}

  s.section('the search, and the list beside the form');
  {b=await screen();b.R('poFlowIsPc=()=>true');const by=q=>b.R('_spoHits('+J(q)+').map(i=>i.code)'),all=b.R('_ponPool().map(i=>i.code)'),c=all[0];
   s.eq('the exact code comes first',by(c.toLowerCase())[0],c);s.ok('every word must be there',by(c.toLowerCase()+' zzzz').length===0);s.ok('it looks through the whole library, not only what is suggested',by('').length===all.length&&all.length>b.g().rows.filter(r=>r.F).length);
   s.ok('a searched product opens the form, also one with a draft; on the list its PO opens',b.R('_spo.q="x";_spoTo({code:"A",d:[{id:"PO-1"}]})')==='data-go="A"'&&b.R('_spo.q="";_spoTo({code:"A",d:[{id:"PO-1"}]})')==='data-po="PO-1"'&&b.R('_spo.mode="sample";_spoTo({code:"A",d:[{id:"PO-1"}]})')==='data-go="A"');b.R('_spo.mode=""');
   const r=b.g().rows[0],slim=b.R('_ponS={code:'+J(r.F.code)+'};(()=>{const G=powSuggest(_ponSellR.plan,_spoFact,_spoSkip);return G.rows.map(x=>_spoSlim(_ponSellR.plan,x)).join("");})()');
   s.ok('the narrow row: pieces, and the open one is marked once',slim.includes('<span class="q">'+r.fit.total.toLocaleString('en-US')+'<')&&(slim.match(/aria-current/g)||[]).length===1);
   const h=b.rowsHtml();s.ok('the wide row: stock and pieces by size, and the total of the plan',(h.match(/<table class="spo-z"/g)||[]).length===b.g().rows.length&&h.includes('<td>'+r.fit.total.toLocaleString('en-US')+'</td></tr></tbody><caption>'));s.ok('and sells a day, lasts, making time, on order',['Sells a day','Lasts','Making','On order'].every(t=>h.includes('<small>'+t+'</small>')));}

  s.section('the new look: the model that the kit draws');
  {b=await screen();b.R('currentPage="po-create";_spo.G=powSuggest(_ponSellR.plan,_spoFact,_spoSkip);_ponS={code:"",on:false,dirty:false,owe:[],edit:""}');const vm=(set)=>b.R('('+(set||'0')+',_spoKitVm())'),G=b.g(),v=vm();
   s.eq('the same products in the same order, 30 at a time',J(v.rows.map(r=>r.code)),J(G.rows.slice(0,30).map(r=>r.code)));s.eq('the filters of today, with their numbers',J(v.shows.map(x=>[x.k,x.n])),J(['all','late','soon','ok','small','draft','none'].map(k=>[k,G.n[k]])));
   let same=true;for(const k of ['late','soon','ok','small','draft','none']){const got=vm('_spo.show="'+k+'"').rows.map(r=>r.code),want=b.R('powShow(_spo.G,"'+k+'").slice(0,30).map(r=>r.code)');if(J(got)!==J(want))same=false;}s.ok('each filter shows its rows',same);b.R('_spo.show="all"');
   s.ok('the button says the pieces of the plan',v.rows.every((r,i)=>r.go===(G.rows[i].fit?'Make '+G.rows[i].fit.total.toLocaleString('en-US'):'Make a PO')));
   s.ok('Late is late and Soon is soon; what comes next season counts as Enough, as in the filter; a small top-up is none of them',v.rows.every((r,i)=>r.level===(G.rows[i].list==='small'?'small':G.rows[i].late.level==='next'?'ok':G.rows[i].late.level)));
   const h=b.rowsHtml();s.ok('sells a day, lasts, making, on order and the stock by size are the ones of today\'s row',v.rows.every(r=>h.includes('</small> '+r.n.pace+'</div>')&&h.includes(r.n.making)&&r.n.sizes.every(z=>h.includes('>'+z.q+'</td>'))));
   const one=G.rows[0].code,f=vm('_spo.q='+J(one.toLowerCase()));s.eq('the search: the exact code first, and no filters are needed',J([f.state,f.rows[0].code]),J(['found',one]));
   s.eq('nothing found, and a new product can be made',J([vm('_spo.q="zzzz"').found,vm().add]),J(['No product found',true]));b.R('_spo.q=""');
   s.eq('for a sample a press picks the product',vm('_spo.mode="sample"').rows[0].go,'Pick it');b.R('_spo.mode="";_spo.G=null');s.eq('no numbers: said, and the search still works',J([vm('_ponSellR={st:"err",why:"x",again:true}').state,vm().again]),J(['fail',true]));}

  s.section('phone, and who');
  b=await screen({phone:true});{const h=b.rowsHtml(),G=b.g();s.ok('phone: it says to make it on a PC, and nothing opens the form',(h.match(/Make it on a PC/g)||[]).length===G.rows.length+G.none.length&&!/data-go/.test(h));
   b.R('currentPage="po-create";_spo.G=powSuggest(_ponSellR.plan,_spoFact,_spoSkip)');s.ok('the new look on a phone: no button makes a PO',b.R('_spoKitVm()').rows.length>0&&b.R('_spoKitVm()').rows.every(r=>!r.go));}
  {const src=SRC('po-suggest.js');s.ok('no browser dialogs, no listener on the database, no writing',!/\b(alert|confirm|prompt)\(|onSnapshot|setDoc|updateDoc|runTransaction|getDocs/.test(src));
   s.ok('it never works out a quantity',!/stkMake|\bmake\s*[*+-]/.test(src));s.ok('"Garment dye" is the only word for it',!/wash/i.test(src));}
  b.R('session.u="arfat"');s.ok('for nobody else',/Not authorized/.test(b.R('renderPOCreate()')));
  return s;
};

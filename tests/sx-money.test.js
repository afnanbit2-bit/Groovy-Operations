/* Money and week of the Shopify live sync (netlify/lib/sx-money.js, not switched in; docs/claude/shopify-live-sync.md).
   The 12 orders and their answers were worked out by hand and written here BEFORE the money code. Order texts are written out as
   saved (format 2), not made by the counting code. All orders are made up. */
'use strict';
const path=require('path'),fs=require('fs'),Module=require('module');
const {suite,ROOT}=require('./harness');
const C=require('../netlify/lib/sx-count.js');
const FILE=path.join(ROOT,'netlify/lib/sx-money.js'),J=JSON.stringify;
const at=s=>Date.parse(s+'+05:00')/1000; // PKT
const A='101',B='102',X='103',SUN='2026-12-20';
const t0=at('2026-12-20T12:00:00'),d1=at('2026-12-21T12:00:00'),d2=at('2026-12-22T12:00:00'),d3=at('2026-12-23T12:00:00'),d4=at('2026-12-24T12:00:00');

// line = [variant, qty, price, refunds, paid, adds]; answer = {size: [gross, discount, returned, net, pieces, unknown]}
const ORDERS=[
  ['1 plain, 2 pieces',             0,[[A,2,2000,[],2000,[]]],                                              {[A]:[4000,0,0,4000,2,0]}],
  ['2 discount 10%',                0,[[B,1,3000,[],2700,[]]],                                              {[B]:[3000,300,0,2700,1,0]}],
  ['3 edit: B added a day later',   8,[[A,1,2000,[],2000,[]],[B,1,3000,[],3000,[[1,d1]]]],                  {[A]:[2000,0,0,2000,1,0],[B]:[3000,0,0,3000,1,0]}],
  ['4 swap A to B the same day',    8,[[A,1,2000,[['C',1,t0+600]],2000,[]],[B,1,3000,[],3000,[[1,t0+600]]]],{[A]:[2000,0,2000,0,1,0],[B]:[3000,0,0,3000,1,0]}],
  ['5 part refund, discounted',     0,[[X,3,1500,[['R',1,d4]],1200,[]]],                                    {[X]:[4500,900,1200,2400,3,0]}],
  ['6 refund of money, no piece',   0,[[X,1,1500,[],1500,[]]],                                              {[X]:[1500,0,0,1500,1,0]}],
  ['7 cancelled after a return',    1,[[A,2,2000,[['R',1,d1],['C',1,d2]],2000,[]]],                         {}],
  ['8 exchange order',              2,[[B,1,3000,[],3000,[]]],                                              {}],
  ['9 discount 100%',               0,[[X,1,1500,[],0,[]]],                                                 {[X]:[1500,1500,0,0,1,0]}],
  ['10 a deleted size beside A',    0,[[null,1,1800,[],1800,[]],[A,1,2000,[],2000,[]]],                     {[A]:[2000,0,0,2000,1,0]}],
  ['11 returned, not put back',     0,[[B,1,3000,[['N',1,d3]],3000,[]]],                                    {[B]:[3000,0,3000,0,1,0]}],
  ['12 format 1: price unknown',    0,[[X,2,1500,[['R',1,d2]]]],                                            {[X]:[0,0,0,0,0,2]}],
];
const DAY_ANSWER={[A]:[10000,0,2000,8000,5,0],[B]:[12000,300,3000,8700,4,0],[X]:[7500,2400,1200,3900,5,2]};
const BACK={ // by the day it came back: [returned, pieces, unknown]
  '2026-12-20':{[A]:[2000,1,0]},'2026-12-21':{},'2026-12-22':{[X]:[0,0,1]},'2026-12-23':{[B]:[3000,1,0]},'2026-12-24':{[X]:[1200,1,0]},'2026-12-25':{},'2026-12-26':{}};
const WEEK_TOTAL={gross:29500,discount:2700,returned:6200,net:20600,pieces:14,unknown:2,back:3,back_unknown:1};
const R={ // field r of the days, by hand
  '2026-12-20':{o4:[[A,1,'C',t0+600,SUN],[B,1,'A',t0+600,SUN]]},
  '2026-12-21':{o3:[[B,1,'A',d1,SUN]],o7:[[A,1,'R',d1,SUN]]},
  '2026-12-22':{o7:[[A,1,'C',d2,SUN]],o12:[[X,1,'R',d2,SUN]]},
  '2026-12-23':{o11:[[B,1,'N',d3,SUN]]},'2026-12-24':{o5:[[X,1,'R',d4,SUN]]}};

const text=(flags,lines,made=t0)=>J([made,made,flags,lines]);
const flat=(m,f)=>Object.fromEntries(Object.keys(m).sort().map(v=>[v,f.map(k=>m[v][k])]));
const ALL=['gross','discount','returned','net','pieces','unknown'],RET=['returned','pieces','unknown'];
const clone=o=>JSON.parse(J(o));
function weekDocs(){
  const days=Object.keys(BACK).map(d=>({d,doc:{o:{},r:{}}}));
  ORDERS.forEach(([,f,l],i)=>{days[0].doc.o['o'+(i+1)]=text(f,l);});
  for(const x of days)for(const id in R[x.d]||{})x.doc.r[id]=J(R[x.d][id]);
  return days;
}
const close=(cut,stock)=>({cut,z:C.pack(C.text(stock))});
const CUT0=at('2026-12-20T00:05:00'),CUT1=at('2026-12-27T00:10:00');

// every check returns the names of what is wrong; run on the shipped code (must be none) and on the broken copies (must be some)
function check(M){
  const bad=[],eq=(name,a,b)=>{if(J(a)!==J(b))bad.push(name+': '+J(a)+' is not '+J(b));};
  ORDERS.forEach(([name,f,l,want])=>eq(name,flat(M.moneyOfDay({o:{x:text(f,l)}}),ALL),want));
  const days=weekDocs(),docs=Object.fromEntries(days.map(x=>[x.d,x.doc]));
  eq('whole day',flat(M.moneyOfDay(days[0].doc),ALL),DAY_ANSWER);
  for(const d in BACK)eq('came back '+d,flat(M.returnsOfDay(d,docs),RET),BACK[d]);
  eq('week total',M.week(days).total,WEEK_TOTAL);

  // Saturday evening belongs to the week: 5 sales at Sat 23:30, 5 at Sun 00:30. Stock read at 00:05 and 00:10
  const sat=at('2026-12-26T23:30:00'),sun=at('2026-12-27T00:30:00'),early=at('2026-12-20T00:02:00'),after=at('2026-12-27T00:07:00');
  eq('week of Sat 23:30',M.weekOf(sat).days,Object.keys(BACK));
  eq('week of Sun 00:30',M.weekOf(sun).days[0],'2026-12-27');
  const put={};
  const sell=(id,t,n)=>{const d=M.weekOf(t).days[0]===SUN?C.dayOf(t):'next';(put[d]=put[d]||{o:{},r:{}}).o[id]=text(0,[[A,n,2000,[],2000,[]]],t);};
  for(let i=0;i<5;i++){sell('s'+i,sat+i,1);sell('n'+i,sun+i,1);}
  sell('e',early,1);sell('f',after,2);
  const wk=Object.keys(BACK).map(d=>({d,doc:put[d]||{}}));
  // start 100 (the 00:02 sale is already out), 5 sold on Saturday, 2 sold at 00:07 before the closing, 3 taken out by hand: 90
  const w=M.week(wk,close(CUT0,{[A]:100,[B]:7}),close(CUT1,{[A]:90,[B]:7}),{'2026-12-27':put.next});
  eq('6 sold in the week',w.total.pieces,6);
  eq('stock: start + moves + other = end',w.stock,{[A]:{start:100,end:90,moves:-7,other:-3},[B]:{start:7,end:7,moves:0,other:0}});
  // unknown is never 0
  const x=M.week(wk,null,close(CUT1,{[A]:90}),{'2026-12-27':put.next});
  eq('closing before the week missing',[x.stock[A],x.stock_from],[{start:null,end:90,moves:null,other:null},null]);
  eq('closing at the end missing',M.week(wk,close(CUT0,{[A]:100})).stock[A],{start:100,end:null,moves:null,other:null});
  eq('closing read 26 h late is not that midnight',M.week(wk,close(CUT0,{[A]:100}),close(CUT1+26*3600,{[A]:80})).stock[A],{start:100,end:null,moves:null,other:null});
  eq('the day after not given: moves unknown',M.week(wk,close(CUT0,{[A]:100}),close(CUT1,{[A]:90})).stock[A],{start:100,end:90,moves:null,other:null});
  const hole=clone(wk);hole[3].doc=null;const h=M.week(hole,close(CUT0,{[A]:100}),close(CUT1,{[A]:90}),{'2026-12-27':put.next});
  eq('a day record missing: money and moves unknown',[h.missing,h.money,h.total,h.stock[A].other],[['2026-12-23'],null,null,null]);
  return bad;
}
function load(src){const m=new Module(FILE);m.filename=FILE;m.paths=[];m._compile(src,FILE);return m.exports;}

module.exports=async function(){
  const s=suite('sx-money');
  const src=fs.readFileSync(FILE,'utf8'),M=load(src);
  s.section('12 orders, the day, the week, against the answers by hand');
  s.eq('nothing is wrong',J(check(M)),'[]');

  s.section('exchanges');
  const paidA=[[A,1,2000,[],2000,[]]],gift=[[A,1,0,[],0,[]]];
  const exDay={o:{o1:text(0,paidA),o2:text(16,paidA),o3:text(24,paidA),r1:text(2,gift),r2:text(6,paidA),c1:text(1,paidA),c2:text(3,gift),c3:text(17,paidA)}};
  const exchange=M1=>J([flat(M1.moneyOfDay(exDay),ALL),M1.ordersOfDay(exDay),M1.returnsOfDay(SUN,{[SUN]:{o:{a:text(16,[[A,1,2000,[['N',1,t0]],2000,[]]]),b:text(2,[[B,1,0,[['R',1,t0]],0,[]]])},r:{a:J([[A,1,'N',t0,SUN]]),b:J([[B,1,'R',t0,SUN]])}}})]);
  const exWant=J([{[A]:[6000,0,0,6000,3,0]},{fresh:3,replacements:2,cancelled:3},{[A]:{returned:2000,pieces:1,unknown:0}}]);
  s.eq('the original order counts, the replacement is no new order and no money, cancelled is its own group',exchange(M),exWant);
  for(const[n1,a1,b1]of[['originals left out','flags & 3','flags & 19'],['replacements counted','flags & 3','flags & 1'],['a replacement is a new order','flags & 2 ? "replacements"','flags & 32 ? "replacements"'],['an original is a replacement','flags & 2 ? "replacements"','flags & 18 ? "replacements"']])
    s.ok('planted: '+n1+': caught',src.split(a1).length===2&&exchange(load(src.replace(a1,b1)))!==exWant);

  s.section('planted breaks are caught');
  const plant=(name,from,to)=>{
    s.ok(name+': the line is there',src.includes(from));
    let bad;try{bad=check(load(src.replace(from,to)));}catch(e){bad=['threw '+e.message];}
    s.ok(name+': caught ('+bad.length+')',bad.length>0&&!/^threw/.test(bad[0]));
  };
  plant('price before discount used as paid','paidOf = (l) => l[4]','paidOf = (l) => l[2]');
  plant('old line read with its price','paidOf = (l) => l[4]','paidOf = (l) => (l.length < 5 ? l[2] : l[4])');
  plant('week ends Saturday 07:00','const n = dayNo(t)','const n = dayNo(t + 17 * 3600)');
  plant('missing closing counted as 0','start = a && (a[v] || 0)','start = (a || {})[v] || 0');
  plant('cancelled orders counted','flags & 3','flags & 2');
  plant('a return booked on the order day','dayOf(at) === d','dayOf(order[0]) === d');

  s.section('sums');
  const docs=weekDocs(),w=M.week(docs),article=v=>(v===X?'8002':'8001');
  const sumOf=(o,k)=>Object.values(o).reduce((n,x)=>n+x[k],0);
  const byArticle=M.addUp([w.money],article);
  for(const k in WEEK_TOTAL)s.eq('sizes, articles and store agree: '+k,J([sumOf(w.money,k),sumOf(byArticle,k)]),J([w.total[k],w.total[k]]));
  let cents={o:{}};for(let i=0;i<1000;i++)cents.o[i]=text(0,[[A,3,33.35,[['R',1,d1]],0.1,[]]]);
  s.eq('1,000 orders with paisa: no drift',J(flat(M.moneyOfDay(cents),ALL)),J({[A]:[100050,99750,100,200,3000,0]}));

  s.section('a return of an order from before the week');
  const old={d:'2026-12-10',o:{q:text(0,[[B,1,3000,[['R',1,d1]],2500,[]]],at('2026-12-10T10:00:00'))}},late=weekDocs();
  late[1].doc.r.q=J([[B,1,'R',d1,old.d]]);
  s.eq('its day is given: price paid',M.week(late,null,null,{[old.d]:old}).total.returned,8700);
  s.eq('not given: unknown, not 0 and not guessed',J([M.week(late).total.returned,M.week(late).total.back_unknown]),J([6200,2]));

  s.section('order of the records, New Year, wrong week');
  const turned=clone(docs);turned[0].doc.o=Object.fromEntries(Object.entries(turned[0].doc.o).reverse());
  s.eq('same records, other order: same bytes',C.text(M.week(turned).money),C.text(w.money));
  s.eq('week over New Year',J(M.weekOf(at('2027-01-01T00:00:00')).days),J(['2026-12-27','2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02']));
  s.eq('from Sunday 00:00 to Saturday 24:00',J([M.weekOf(t0).from,M.weekOf(t0).to]),J([at('2026-12-20T00:00:00'),at('2026-12-27T00:00:00')]));
  const thrown=f=>{try{f();return false;}catch(e){return /Sunday to Saturday/.test(e.message);}};
  s.ok('6 days, or Monday to Sunday: refused',thrown(()=>M.week(docs.slice(0,6)))&&thrown(()=>M.week([...docs.slice(1),{d:'2026-12-27',doc:{}}])));

  s.section('not switched in');
  const dirs=['netlify/functions','netlify/lib'].flatMap(d=>fs.readdirSync(path.join(ROOT,d)).filter(f=>f.endsWith('.js')).map(f=>d+'/'+f));
  s.eq('no function and no other library loads it',J(dirs.filter(f=>f!=='netlify/lib/sx-money.js'&&/sx-money/.test(fs.readFileSync(path.join(ROOT,f),'utf8')))),'[]');
  s.ok('looked at the functions and sx-sync.js',dirs.length>40&&dirs.includes('netlify/lib/sx-sync.js'));
  return s;
};

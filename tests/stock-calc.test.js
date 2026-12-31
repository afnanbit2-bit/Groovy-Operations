/* js/stock-calc.js: seasons, making time, pace, pieces to make, left over, dead, the lists and the sums. Every product here is invented and every expected
   number is worked out by hand in the comment beside it. "break" changes one rule in the source and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness');
const SRC=fs.readFileSync(path.join(__dirname,'../js/stock-calc.js'),'utf8'),J=JSON.stringify;
const ALL=['spring','summer','autumn','winter'],W=['winter'];
// A product: hoodie, winter only, nothing sold back, 30 days in stock, 60 sold = 2 a day.
const P=o=>Object.assign({id:o.code||'T1',code:'T1',name:'Test product',cat:'Winter tops',sub:'Hoodies',seasons:W,seasonOk:true,price:1000,launched:'2024-01-01',salesFrom:'2024-01-01',months:{},ord:0,rtd:0,lastSale:'2026-12-24',
  work:{},pos:[],sizes:[{z:'M',q:0,on:30,sold:60,all:60}]},o);
const Z=(z,q,on,sold,all)=>({z,q,on,sold,all:all==null?sold:all});
function checks(src){
  const c={console};vm.createContext(c);vm.runInContext(src+';this.X={STK,stkSeason,stkCal,stkDays,stkMaking,stkMake,stkLeft,stkDead,stkPlan,stkSizeName};',c);
  const X=c.X,o={},T='2026-12-25',plan=(l,op,t)=>X.stkPlan(l,t||T,op),one=(p,op,t)=>{const r=plan([P(p)],op,t);return r.items[0];};
  // ── seasons ──
  o['seasons: 31 Jan winter, 1 Feb spring, 30 Apr spring, 1 May summer, 31 Aug summer, 1 Sep autumn, 31 Oct autumn, 1 Nov winter']=['01-31','02-01','04-30','05-01','08-31','09-01','10-31','11-01'].map(d=>X.stkSeason('2026-'+d)).join()==='winter,spring,spring,summer,summer,autumn,autumn,winter';
  o['seasons: the owner can move a start (winter from 15 Oct)']=X.stkSeason('2026-10-20',[{id:'spring',start:'02-01'},{id:'winter',start:'10-15'}])==='winter';
  const d=X.stkDays(W,X.stkCal(T),13);
  o['days: a PO of 13 making days must last 73; 37 of them are winter (6 in December, 31 in January); it sells again in 311 days (1 Nov)']=d.cover===73&&d.sell===37&&d.run===37&&d.must&&d.ends&&d.again===311&&X.stkCal(T).day(311)==='2027-11-01';
  const y=X.stkDays(ALL,X.stkCal(T),13);
  o['days: an all-year product counts every day and has no season end']=y.sell===73&&!y.must&&!y.ends&&y.run===180;
  o['days: a spring product on 25 Dec waits 38 days (1 Feb)']=X.stkDays(['spring'],X.stkCal(T),13).wait===38;
  // ── making ──
  const mk=q=>X.stkMaking(Object.assign({cat:'Tops'},q)).days;
  o['making: 10 plain, 13 printed, 13 embroidered, 16 both, 14 dyed, 20 all three']=[{},{print:1},{emb:1},{print:1,emb:1},{dye:1},{print:1,emb:1,dye:1}].map(w=>mk({work:w})).join()==='10,13,13,16,14,20';
  o['making: typed days win over the last POs, and the last POs over the rule']=mk({typedDays:8,avgDays:17,work:{print:1}})===8&&mk({avgDays:17,work:{print:1}})===17;
  o['making: a product bought in takes 10 days whatever its tags say']=mk({cat:'Not made here',work:{print:1,dye:1}})===10;
  o['making: work that is not known is said, not guessed']=X.stkMaking({cat:'Tops',work:null}).sure===false&&one({work:null}).why.some(w=>/Print and dye not known/.test(w.t));
  // ── one size ──  2 a day, 37 days, 10 making: an empty size sells 27 of them = 54. Decided formula: 74.
  o['make: empty size, days before the PO arrives are not made for: 2 x (37 - 10) = 54, not 74']=one({}).make===54;
  o['make: 30 in stock: they last 15 days, longer than making: 74 - 30 = 44']=one({sizes:[Z('M',30,30,60)]}).make===44;
  o['make: 12 in stock run out before the PO: still 54']=one({sizes:[Z('M',12,30,60)]}).make===54;
  o['make: 5 sold and not delivered are added once: 59']=one({sizes:[Z('M',-5,30,60)]}).make===59&&one({sizes:[Z('M',-5,30,60)]}).owed===5;
  o['pace: 40 sold in 10 days in stock is 4 a day, not 40 / 30']=one({sizes:[Z('M',0,10,40)]}).pace===4;
  o['pace: 2 days in stock count as 7 (14 sold = 2 a day)']=one({sizes:[Z('M',0,2,14)]}).pace===2;
  // returns: the shop 20 of 100 = 0.2; this product (20 + 20 x 0.2) / (100 + 20) = 0.2 -> 2 x 0.8 = 1.6 a day -> 1.6 x 27 = 43.2 -> 44
  o['returns come off the pace: 20 of 100 came back: 1.6 a day, 44 to make']=(i=>Math.abs(i.pace-1.6)<1e-9&&i.make===44)(one({ord:100,rtd:20}));
  o['returns that are not known leave the pace alone and are null, not 0']=(i=>i.returns===null&&i.pace===2)(one({ord:null,rtd:null}));
  o['returns: 7 of 20 (35%) is high, 6 of 20 is not, 7 of 19 is too few']=one({ord:20,rtd:7}).retHigh&&!one({ord:20,rtd:6}).retHigh&&!one({ord:19,rtd:7}).retHigh;
  // careful: pace 1.5, PO arrives day 15: 1.5 x 22 = 33. All year: 85 - 10 days... 73->70 cover (45+10+15): 1.5 x 60 = 90
  o['careful count: a quarter slower and 5 days late: 1.5 x (37 - 15) = 33']=one({}).care===33;
  o['careful count: the 5 days late count only when the season ends: all year 1.5 x (70 - 10) = 90, against 120']=(i=>i.care===90&&i.make===120)(one({seasons:ALL}));
  o['careful count: the settings can be changed for one look']=plan([P({})],{slow:0,late:0}).items[0].care===54;
  o['losing a day: an empty size loses pace x price (2,000), a size in stock 0']=one({}).lostDay===2000&&one({sizes:[Z('M',30,30,60)]}).lostDay===0;
  // ── season end inside making ──  20 Jan: 11 days left. Making 13.
  const late=one({work:{print:1}},{},'2027-01-20');
  o['season ends inside the making time: nothing to make, and it says so only when pieces are owed']=late.make===0&&late.days.run===11&&one({work:{print:1},sizes:[Z('M',-3,30,60)]},{},'2027-01-20').make===3;
  o['season ends inside the making time: the reason names it']=one({work:{print:1},sizes:[Z('M',-3,30,60)]},{},'2027-01-20').why.some(w=>/Its season ends before a PO today arrives/.test(w.t));
  // ── open POs ──
  o['open PO: 100 pieces that arrive today cover 74: make 0, and the reason says the PO covers it']=(i=>i.make===0&&i.onOrder===100&&i.why.some(w=>/open PO of 100 pieces covers it/.test(w.t)))(one({pos:[{q:100,age:30}]}));
  o['open PO: 40 that arrive today are stock: 74 - 40 = 34']=one({pos:[{q:40,age:10}]}).make===34;
  o['open PO: 40 raised today arrive with the new PO: 54 - 40 = 14']=one({pos:[{q:40,age:0}]}).make===14;
  o['open PO put up early for overselling: its 40 pieces are already in the stock of 40 and are not taken off twice: 74 - 40 = 34']=(i=>i.make===34&&i.onOrder===0)(one({sizes:[Z('M',40,30,60)],pos:[{q:40,up:40,age:0}]}));
  o['open PO: the 5 owed pieces are paid from it once: 54 + 5 - 40 = 19']=one({sizes:[Z('M',-5,30,60)],pos:[{q:40,age:0}]}).make===19;
  const two=one({sizes:[Z('S',0,30,30),Z('M',0,30,60)],pos:[{q:30,age:0,sizes:{M:30}}]});   // S 27, M 54 - 30 = 24
  o['open PO with sizes: M 30 comes off M only (S 27, M 24)']=two.sizes.map(z=>z.make).join()==='27,24'&&two.make===51;
  o['open PO without sizes is shared out by pace: 30 = 10 S and 20 M (S 17, M 34)']=one({sizes:[Z('S',0,30,30),Z('M',0,30,60)],pos:[{q:30,age:0}]}).sizes.map(z=>z.make).join()==='17,34';
  o['open POs that could not be read are said, not counted as none']=one({pos:null}).why.some(w=>/could not be read/.test(w.t));
  // ── empty all month ──  A: M 60 and L 30 sold. B: S empty all month, M 60 (2 a day). S : M in A = 1 : 2 -> 1 a day x 27 = 27.
  const kin=[P({id:'A',code:'A',sizes:[Z('S',50,30,30),Z('M',50,30,60)]}),P({id:'B',code:'B',sizes:[Z('S',0,0,0),Z('M',50,30,60)]})],kp=plan(kin),B=kp.by.get('B');
  o['empty all month: never 0: an estimate of 27 beside the count (M: 74 - 50 = 24)']=B.sizes[0].make===null&&B.sizes[0].pace===null&&B.sizes[0].estMake===27&&B.est===27&&B.make===24;
  o['empty all month: the estimate is in its own list and not in any total']=kp.make.empty.length===1&&kp.T.empty.pcs===27&&kp.T.now.pcs+kp.T.small.pcs===24+plan([kin[0]]).items[0].make;
  o['empty all month: 24 is under the smallest PO, 24 + 27 is not: a PO of its own']=B.isPO&&!B.isSmall&&kp.make.now.includes(B);
  o['empty all month: an estimate alone makes no PO']=(i=>i.make===0&&i.est>=30&&!i.isPO&&!i.isSmall)(plan([kin[0],P({id:'B',code:'B',sizes:[Z('S',0,0,0),Z('M',900,30,90)]})]).by.get('B'));
  o['empty all month with too few sold pieces to go on: not known']=(i=>i.est===null&&i.estNo===1)(plan([kin[0],P({id:'B',code:'B',sizes:[Z('S',0,0,0),Z('M',5,30,9)]})]).by.get('B'));
  // ── last year ──  winter 25/26: Nov 30, Dec 62, Jan 0 = 92 in 92 days = 1 a day -> 27
  const ret={sizes:[Z('S',0,0,0,10),Z('M',0,0,0,30)],months:{'2025-11':30,'2025-12':62}},ry=one(ret);
  o['returning product, empty all month: last winter 92 in 92 days = 1 a day, 27 to make, marked as an estimate']=ry.mode==='last'&&ry.pace===1&&ry.make===27&&ry.estimate&&ry.why.some(w=>/last year, an estimate/.test(w.t));
  o['returning product: its 27 are shared out by the sizes it has sold (S 7, M 20)']=ry.sizes.map(z=>z.make).join()==='7,20';
  o['returning product launched in December: only December and January count (62 / 62)']=one(Object.assign({},ret,{launched:'2025-12-10'})).pace===1;
  o['records that start in the middle of November leave November out (62 / 62)']=one(Object.assign({},ret,{salesFrom:'2025-11-20',months:{'2025-11':5,'2025-12':62}})).pace===1&&one(Object.assign({},ret,{salesFrom:'2025-11-01',months:{'2025-11':0,'2025-12':62}})).pace<0.7;
  const nw=plan([P({launched:'2026-12-01',sizes:[Z('M',0,0,0)]})]);
  o['new product with no day in stock and no last year: in Missing, not 0']=nw.items[0].make===null&&nw.missing.length===1&&nw.T.now.pcs===0;
  o['days in stock not known: in Missing with that reason']=(r=>r.items[0].make===null&&/days in stock are not known/.test(r.missing[0].why))(plan([P({sizes:[{z:'M',q:4,on:null,sold:null,all:9}]})]));
  o['stock not known: nothing is counted and it is in Missing']=(r=>r.items[0].stock===null&&r.items[0].make===null&&r.missing.length===1)(plan([P({sizes:[{z:'M',q:null,on:30,sold:60,all:60}]})]));
  o['no season: in Missing with its stock and the old mark as a hint, in no list']=(r=>r.missing[0].why==='No season yet'&&r.missing[0].hint==='Winter'&&r.missing[0].stock===9&&r.items.length===0)(plan([P({seasons:null,oldSeason:'Winter',sizes:[Z('M',9,30,60)]})]));
  o['season nobody approved: counted, and marked as suggested']=(r=>r.items[0].make===54&&r.T.now.sug===54&&r.items[0].why.some(w=>/Season suggested/.test(w.t)))(plan([P({seasonOk:false})]));
  // ── next season ──  spring product: last spring Feb 28, Mar 31, Apr 30 = 89 in 89 days = 1 a day. Cover 70 from 25 Dec: 1 Feb to 5 Mar = 33 days.
  const sp={seasons:['spring'],months:{'2026-02':28,'2026-03':31,'2026-04':30},sizes:[Z('M',3,0,0,89)]},sr=plan([P(sp)]);
  o['next season: 1 a day x 33 days - 3 in stock = 30, in "next", not in "now"']=sr.items[0].make===30&&sr.make.next.length===1&&sr.make.now.length===0&&sr.T.next.pcs===30;
  o['next season: starts 1 Feb, so start by 22 Jan']=sr.items[0].startIn===28&&sr.items[0].why.some(w=>/starts 1 Feb, so start by 22 Jan/.test(w.t));
  o['resting: its stock is on the rest list, with nothing called left over']=sr.sell.rest.length===1&&sr.items[0].left===null&&sr.sell.end.length===0;
  o['resting: 100 pieces against 89 sold in all of last spring: 11 over']=one(Object.assign({},sp,{sizes:[Z('M',100,0,0,89)]})).restOver===11;
  // ── what is made here ──
  o['sizes: only XS to 2XL are made; XXS and 3XL get no number']=(i=>i.make===54&&i.sizes[1].off&&i.sizes[1].make===null&&i.sizes[2].make===null)(one({sizes:[Z('M',0,30,60),Z('XXS',0,30,60),Z('3XL',0,30,60)]}));
  o['sizes: odd names are the same size (XXL, medium, one size)']=['XXL',' medium ','ONE SIZE','32','xs'].map(X.stkSizeName).join()==='2XL,M,One size,32,XS';
  o['jeans are never a PO: they are on the supplier list, any quantity, waist sizes too']=(r=>r.make.now.length===0&&r.make.order.length===1&&r.make.order[0].make===54&&r.T.order.pcs===54)(plan([P({cat:'Not made here',sub:'Denim',sizes:[Z('32',0,30,60)]})]));
  o['caps are never made and never ordered']=(r=>r.make.now.length+r.make.small.length+r.make.order.length+r.make.empty.length===0)(plan([P({cat:'Accessories',sub:'Headwear',sizes:[Z('One size',0,30,60)]})]));
  o['a retired product is not made']=plan([P({retired:true})]).make.now.length===0;
  o['smallest PO: 30 is a PO, 29 waits as a small top-up']=(r=>r.make.now.length===1&&r.make.small.length===1&&r.T.small.pcs===29)(plan([P({id:'A',code:'A',sizes:[Z('M',44,30,60)]}),P({id:'B',code:'B',sizes:[Z('M',45,30,60)]})]));
  o['high returns stand last on the make list']=plan([P({id:'A',code:'A',price:9000,ord:20,rtd:8}),P({id:'B',code:'B'})]).make.now.map(i=>i.code).join()==='B,A';
  o['ignored: in no list and no total, but it can be found']=(r=>r.make.now.length===0&&r.T.now.n===0&&r.ignored.length===1&&r.T.ignored===1)(plan([P({ignored:true})]));
  o['no price: money is not known (null), the pieces stay, and the sum says how many have none']=(r=>r.items[0].back===null&&r.items[0].lostDay===null&&r.T.now.pcs===54&&r.T.now.noPrice===1)(plan([P({price:null})]));
  // ── sell off ──  200 in stock, 2 a day, 37 days: 126 left. All year 500 in stock: 180 days: 140 over.
  o['left at season end: 200 - 2 x 37 = 126, on the season list']=(r=>r.sell.end.length===1&&r.T.end.pcs===126&&r.T.end.value===126000&&r.sell.long.length===0)(plan([P({sizes:[Z('M',200,30,60)]})]));
  o['more than six months: 500 - 2 x 180 = 140, on the other list']=(r=>r.sell.long.length===1&&r.T.long.pcs===140&&r.sell.end.length===0)(plan([P({seasons:ALL,sizes:[Z('M',500,30,60)]})]));
  o['needed pace: 200 in 37 days']=Math.abs(one({sizes:[Z('M',200,30,60)]}).needPace-200/37)<1e-9&&one({seasons:ALL,sizes:[Z('M',500,30,60)]}).needPace===null;
  // ── dead ──  all year, last sale 24 Oct: 25 Oct to 24 Dec = 61 days; 25 Oct: 60; 26 Oct: 59
  const dd=(l,x)=>one(Object.assign({seasons:ALL,lastSale:l,sizes:[Z('M',5,30,0)]},x)).dead;
  o['dead: 60 days without a sale is dead, 59 is not']=dd('2026-10-25')===true&&dd('2026-10-26')===false;
  o['dead: days out of season do not count (winter product, last sale in January: 54 winter days)']=dd('2026-01-31',{seasons:W})===false&&dd('2026-01-31',{seasons:W},0)===false&&one({lastSale:'2026-01-31',sizes:[Z('M',5,30,0)]}).idle===54;
  o['dead: days with no stock do not count']=dd('2026-10-25',{outDays:['2026-11-10']})===false;
  o['dead: never sold counts from its launch; an empty product is not dead']=dd(null,{launched:'2026-10-26'})===true&&dd(null,{launched:'2026-10-27'})===false&&dd('2026-06-01',{sizes:[Z('M',0,30,0)]})===false;
  const mix=plan([P({id:'A',code:'A',sizes:[Z('M',0,30,60)]}),P({id:'B',code:'B',seasons:ALL,sizes:[Z('M',500,30,60)]}),P({id:'C',code:'C',seasons:null})]);
  o['the input is not changed and the same input gives the same plan']=(()=>{const l=[P({})],b=J(l),a=J(plan(l).T);return J(plan(l).T)===a&&J(l)===b;})();
  o['the plan: season, days left, every product counted once']=mix.season.id==='winter'&&mix.season.left===37&&mix.season.ends==='2027-01-31'&&mix.items.length===2&&mix.T.missing===1&&mix.T.all===3;
  return o;
}
async function run(){
  const s=suite('stock calculator');s.section('rules');
  const o=checks(SRC);Object.keys(o).forEach(k=>s.ok(k,o[k]===true));
  s.section('each rule broken once');
  const brk=(name,from,to,label)=>{
    if(SRC.split(from).length!==2){s.ok('break "'+name+'": its text stands once in the source',false);return;}
    let r;try{r=checks(SRC.replace(from,to));}catch(e){s.ok('break "'+name+'" runs',false,e.message);return;}
    const hit=Object.keys(r).filter(k=>k.startsWith(label));s.ok('break "'+name+'" is caught',hit.length>0&&hit.some(k=>r[k]!==true),label);
  };
  brk('winter starts 1 Dec',"start:'11-01'","start:'12-01'",'seasons: 31 Jan');
  brk('dye takes 3 days','dyeDays:4','dyeDays:3','making: 10 plain');
  brk('typed days ignored','if(p.typedDays>0)','if(false)','making: typed');
  brk('45 becomes 40','sell:45','sell:40','careful count: the 5 days late count only');
  brk('an empty size is paid for twice','emptyOnce:true','emptyOnce:false','make: empty size');
  brk('oversold pieces forgotten','owed=Math.max(0,-q);','owed=0;','make: 5 sold');
  brk('oversold pieces paid twice from a PO','owed-=pay;t=at;','t=at;','open PO: the 5 owed');
  brk('days in stock ignored','z.sold/Math.max(z.on||0,STK.floor)','z.sold/30','pace: 40 sold');
  brk('returns ignored','const keep=1-(it.returns||0)','const keep=1','returns come off');
  brk('open PO ignored','(p.pos||[]).forEach(o=>{','[].forEach(o=>{','open PO: 100');
  brk('pieces put up early taken off twice','o.q-(o.up||0)','o.q','open PO put up early');
  brk('PO sizes ignored',"o.sizes?_stkSum(",'false?_stkSum(','open PO with sizes');
  brk('empty all month is 0','if(z.off||z.pace==null&&z.q>=0)return;','if(z.off)return;','empty all month: never 0');
  brk('estimate added to the count','it.est+=e.estMake;','it.est+=e.estMake;it.make+=e.estMake;','empty all month: never 0');
  brk('the careful count is not slower','slow:0.25','slow:0','careful count: a quarter');
  brk('the PO is never late','late:5','late:0','careful count: a quarter');
  brk('smallest PO 31','minPO:30','minPO:31','smallest PO');
  brk('high returns at 30%','retHigh:0.35','retHigh:0.30','returns: 7 of 20');
  brk('high returns first','desc(i=>!i.retHigh,lost,back)','desc(i=>i.retHigh,lost,back)','high returns stand last');
  brk('ignored products counted','items.filter(i=>!i.ignored)','items.filter(i=>true)','ignored:');
  brk('waist sizes made here',"!STK.sizes.includes(z.z)",'false','sizes: only XS');
  brk('jeans made here',"noMake:['Not made here',","noMake:[",'jeans are never');
  brk('dead after 30 days','dead:60','dead:30','dead: 60 days');
  brk('dead counts days out of season','if(p.seasons.includes(cal.at(i))&&','if(','dead: days out of season');
  brk('dead counts empty days','&&!out.has(cal.day(i))','','dead: days with no stock');
  brk('no season counted as all year','ready=products.filter(p=>p.seasons&&p.seasons.length)','ready=products.map(p=>Object.assign({},p,{seasons:p.seasons||["winter"]}))','no season: in Missing');
  brk('not known is 0','it.make=it.care=it.left=it.lostDay=null;\n  if','it.make=it.care=it.left=it.lostDay=0;\n  if','new product with');
  brk('last year from half a month','key>=from.la&&key>=from.sf','key>=from.la','records that start in the middle');
  brk('left over ignores the pace','Math.floor(q-pace*run','Math.floor(q-0*run','left at season end');
  return s;
}
module.exports=run;

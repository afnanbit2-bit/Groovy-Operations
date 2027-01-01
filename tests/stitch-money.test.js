/* tests/stitch-money.test.js: the money rules of Stitching > Accounts (js/stitch-money.js): which locked rate a PO gets, what is counted, the ledger and its weeks. Made-up rates only. */
'use strict';
const {suite}=require('./harness');
const {kit,live,J}=require('./stitch-kit');

const at=(day,h)=>Date.parse(day+'T'+String(h===undefined?12:h).padStart(2,'0')+':00:00+05:00');       // a moment in Pakistan
let seq=0;
const ev=(what,day,n,x)=>Object.assign({id:'m'+(++seq),what,lot:'sew',sizes:{S:n},day,at:at(day),by:'waqas',byName:'Waqas'},x);
const undo=(e,day)=>({id:'m'+(++seq),what:'undo',lot:e.lot,undo:e.id,why:'x',day,at:at(day),by:'waqas',byName:'Waqas'});
const ops=(a,b,c,d,l)=>({overlock:a,singer:b,kansai:c,flatlock:d,labels:l});
const ver=(day,codes,o,h)=>({ops:o,codes,at:at(day,h),by:'afnan',byName:'Afnan'});
const group=(id,locked,x)=>Object.assign({id,t:'group',name:id,draft:null,locked,rev:1},x);
// of: {CODE: group, or [[day, group, hour], ...]}; open: the id of the opening balance
const codes=(of,open)=>({id:'codes',t:'codes',of:Object.fromEntries(Object.entries(of).map(([c,l])=>[c,(Array.isArray(l)?l:[['2026-01-01',l]]).map(x=>({g:x[1],at:at(x[0],x[2])}))])),open:open||'',rev:1});
const pay=(day,paisa,x)=>Object.assign({id:'p'+(++seq),t:'pay',day,paisa,how:'cash',note:'',at:at(day),by:'mustafa',byName:'Mustafa'},x);
const adj=(day,paisa,x)=>Object.assign({id:'a'+(++seq),t:'adj',day,paisa,note:'x',at:at(day),by:'afnan',byName:'Afnan'},x);
const po=(id,stitch,x)=>live(id,Object.assign({code:'GP001',stitch},x));

module.exports=async function(){
  const s=suite('stitch-money');
  const d=await kit([]);
  d.a.run(`function __rate(pos,rows){return stmLines(pos,stmBook(rows)).map(l=>l.v&&stmSum(l.v.ops,l.lot));}
    function __led(pos,rows,span){const b=stmBook(rows),L=stmLedger(stmLines(pos,b),b,span);return Object.assign({},L,{rows:L.rows.map(r=>[r.day,r.k==='work'?r.po.id+' '+r.lot+' '+r.n+(r.bad?' ('+r.bad+')':''):r.k,r.paisa,r.bal]),late:L.late.map(r=>[r.k==='work'?r.po.id+' '+r.n:r.k,r.week,r.paisa])});}
    function __weeks(pos,rows,now){const b=stmBook(rows);return stmWeeks(stmLines(pos,b),b,now).map(w=>[w.from,w.to,w.earned,w.paid,w.corr+w.open,w.bal,w.none]);}
    function __by(pos,rows,span){const b=stmBook(rows);return stmByPo(stmLines(pos,b),span||null).map(r=>({po:r.po.id,lot:r.lot,n:r.n,bad:r.bad,ops:r.ops,paisa:r.paisa,per:r.per}));}
    function __states(rows){const b=stmBook(rows);return b.groups.map(g=>[g.id,g.state,g.codes.join(),g.codes.map(c=>stmStateOf(b,c)).join()]);}
    function __state(c,rows){return stmStateOf(stmBook(rows),c);}
    function __why(r,rows,now){return stmEntryWhy(r,stmBook(rows),now);}
    function __before(rows){return stmBook(rows).before;}
    function __suggest(arts,rows){return stmSuggest(arts,stmBook(rows));}`);
  const rate=(pos,rows)=>J(d.call('__rate',pos,rows)),led=(pos,rows,a,b)=>d.call('__led',pos,rows,[a,b]),R=ops(1000,500,300,0,200);

  s.section('rupees typed and shown');
  {
    const p=t=>d.call('stmPaisa',t);
    s.eq('what is a number',J(['12','12.5','12.50','0.05','1,250.75','1,00,000',' 7 ','0'].map(p)),J([1200,1250,1250,5,125075,10000000,700,0]));
    s.eq('what is not',J(['','-5','1.234','1,2','1e3','12 rs','.5','12.','99999999999',null].map(p)),J(Array(10).fill(null)));
    s.eq('shown',J([0,5,1250,125000000,-123456].map(p=>d.call('stmRs',p))),J(['Rs 0','Rs 0.05','Rs 12.50','Rs 1,250,000','-Rs 1,234.56']));
    s.eq('typed and shown is the same amount',J([1,99,100,101,123456789].map(x=>p(d.call('stmNum',x)))),J([1,99,100,101,123456789]));
  }

  s.section('which locked version a PO gets');
  {
    const A=codes({GP001:'g1'}),one=(rec,versions,x)=>rate([po('PO-1',[ev('in',rec,10),ev('made','2026-12-20',10)],x)],[A,group('g1',versions)]);
    const v1=ver('2026-12-01',['GP001'],R),v2=ver('2026-12-10',['GP001'],ops(2000,500,300,0,200)),v3=ver('2026-12-20',['GP001'],ops(3000,500,300,0,200));
    s.eq('locked before the receipt',one('2026-12-05',[v1]),'[1800]');
    s.eq('of several the newest one before the receipt, not a later one',one('2026-12-15',[v1,v2,v3]),'[2800]');
    s.eq('locked between the first receipt and now: the older one stays',one('2026-12-05',[v1,v2]),'[1800]');
    s.eq('nothing was locked then: the first one after it',one('2026-11-20',[v1,v2]),'[1800]');
    s.eq('locked an hour after the receipt of the same day: not this one',one('2026-12-10',[v1,ver('2026-12-10',['GP001'],ops(2000,0,0,0,0),13)]),'[1800]');
    s.eq('an hour before it: this one',one('2026-12-10',[v1,ver('2026-12-10',['GP001'],ops(2000,0,0,0,0),11)]),'[2000]');
    s.eq('at the very moment: this one',one('2026-12-10',[v1,ver('2026-12-10',['GP001'],ops(2000,0,0,0,0),12)]),'[2000]');
    s.eq('no version, another article, no code: no rate yet',J([one('2026-12-05',[]),one('2026-12-05',[v1],{code:'GP002'}),one('2026-12-05',[v1],{code:''})]),J(['[null]','[null]','[null]']));
    s.eq('a code in small letters',one('2026-12-05',[v1],{code:' gp001 '}),'[1800]');
    s.eq('a draft does not count',rate([po('PO-1',[ev('in','2026-12-05',10),ev('made','2026-12-20',10)])],[A,group('g1',[],{draft:{ops:R,by:'waqas',at:1}})]),'[null]');
    const late=ev('in','2026-12-05',10,{at:at('2026-12-12')});
    s.eq('a receipt typed in late: the moment it was written counts, not the day it is for',rate([po('PO-1',[late,ev('made','2026-12-20',10)])],[A,group('g1',[v1,v2])]),'[2800]');
    const base=[ev('in','2026-12-15',10),ev('made','2026-12-20',10)],old=ev('in','2026-12-05',1,{at:at('2026-12-21')});
    s.eq('one more receipt for an earlier day, typed in later, changes no rate',rate([po('PO-1',base.concat(old))],[A,group('g1',[v1,v2])]),'[2800]');
    const first=ev('in','2026-12-05',10);
    s.eq('several receipts: the first one decides',rate([po('PO-1',[first,ev('in','2026-12-15',10),ev('made','2026-12-20',10)])],[A,group('g1',[v1,v2])]),'[1800]');
    s.eq('the first receipt is taken back after pieces were stitched: the rate stays',rate([po('PO-1',[first,ev('in','2026-12-15',10),ev('made','2026-12-16',10),undo(first,'2026-12-17')])],[A,group('g1',[v1,v2])]),'[1800]');
    s.eq('taken back before anything was stitched, and received again: the new receipt decides',rate([po('PO-1',[first,undo(first,'2026-12-11'),ev('in','2026-12-15',10),ev('made','2026-12-20',10)])],[A,group('g1',[v1,v2])]),'[2800]');
  }
  {
    const old=ver('2026-12-01',['GP001','GP002'],R),own=ver('2026-12-10',['GP001'],ops(5000,0,0,0,0)),A=codes({GP001:[['2026-01-01','g1'],['2026-12-10','g2',11]],GP002:'g1'});
    const mk=(rec,x)=>po('PO-1',[ev('in',rec,10),ev('made','2026-12-20',10)],x);
    s.eq('the article got its own rate: a PO from before keeps the group\'s, a new one gets its own',rate([mk('2026-12-05'),mk('2026-12-15')],[A,group('g1',[old]),group('g2',[own])]),'[1800,5000]');
    s.eq('its old group locks again without it: still its own',rate([mk('2026-12-15'),mk('2026-12-15',{code:'GP002'})],[A,group('g1',[old,ver('2026-12-12',['GP002'],ops(1,0,0,0,0))]),group('g2',[own])]),'[5000,1]');
    const g2=group('g2',[],{draft:{ops:R,by:'x',at:1}}),both=[mk('2026-12-05'),mk('2026-12-15')];
    s.eq('moved to a group that is not locked: a PO from before keeps the old rate, a new one has none yet, and the screen says the same',J([rate(both,[A,group('g1',[old]),g2]),d.call('__state','GP001',[A,group('g1',[old]),g2])]),J(['[1800,null]','wait']));
    s.eq('once that group is locked, its rate fills it in',rate(both,[A,group('g1',[old]),group('g2',[own])].map(x=>x.id==='g2'?group('g2',[Object.assign({},own,{at:at('2026-12-18')})]):x)),'[1800,5000]');
    const out=codes({GP001:[['2026-01-01','g1'],['2026-12-10','']],GP002:'g1'});
    s.eq('taken out of its group: an old PO keeps its rate, a new one has none, and the screen says so',J([rate(both,[out,group('g1',[old])]),d.call('__state','GP001',[out,group('g1',[old])])]),J(['[1800,null]','none']));
    const again=codes({GP001:[['2026-01-01','g1'],['2026-12-10',''],['2026-12-13','g1']],GP002:'g1'}),two=[old,ver('2026-12-11',['GP002'],ops(7,0,0,0,0))];
    s.eq('back in a group that was locked without it meanwhile: it waits for the next lock',J([rate([mk('2026-12-15')],[again,group('g1',two)]),d.call('__state','GP001',[again,group('g1',two)])]),J(['[null]','wait']));
  }

  s.section('labels have their own rate and their own first receipt');
  {
    const A=codes({GP001:'g1'}),L=(w,day,n)=>ev(w,day,n,{lot:'labels'});
    const p=po('PO-1',[ev('in','2026-12-02',10),ev('made','2026-12-03',10),L('in','2026-12-15',10),L('made','2026-12-16',10)]),v1=ver('2026-12-01',['GP001'],R),v2=ver('2026-12-10',['GP001'],ops(2000,0,0,0,700));
    s.eq('sewing by its receipt, labels by theirs',rate([p],[A,group('g1',[v1,v2])]),'[1800,700]');
    s.eq('apart in the cost of a PO',J(d.call('__by',[p],[A,group('g1',[v1,v2])])),J([{po:'PO-1',lot:'labels',n:10,bad:0,ops:{labels:7000},paisa:7000,per:700},{po:'PO-1',lot:'sew',n:10,bad:0,ops:{overlock:10000,singer:5000,kansai:3000},paisa:18000,per:1800}]));
    const none=ver('2026-12-01',['GP001'],ops(1000,0,0,0,0));
    s.eq('labels were stitched but have no rate: said, not zero; a later lock fills it in',J([rate([p],[A,group('g1',[none])]),rate([p],[A,group('g1',[none,ver('2026-12-20',['GP001'],ops(2000,0,0,0,300))])])]),J(['[1000,null]','[1000,300]']));
  }

  s.section('what is counted');
  {
    const A=codes({GP001:'g1',GP009:'g1'}),G=group('g1',[ver('2026-12-01',['GP001'],R)]),bad=ev('made','2026-12-08',10,{bad:{S:2,M:1}}),gone=ev('made','2026-12-09',50);
    const pos=[po('PO-1',[ev('in','2026-12-07',100),bad,gone,undo(gone,'2026-12-09'),ev('out','2026-12-09',10)]),po('PO-2',[ev('in','2026-12-07',100),ev('made','2026-12-08',40)],{code:'GP009'}),po('PO-3',[ev('in','2026-12-07',5)])];
    const r=led(pos,[A,G],'2026-12-07','2026-12-13');
    s.eq('damaged ones count; taken back, only received and handed over do not',J(r.rows),J([['2026-12-08','PO-1 sew 13 (3)',23400,23400],['2026-12-08','PO-2 sew 40',null,23400]]));
    s.eq('without a rate: apart, never as zero',J([r.none,r.earned,r.closing]),J([{n:40,codes:['GP009']},23400,23400]));
    s.eq('in the cost of a PO too',J(d.call('__by',pos,[A,G]).map(x=>[x.po,x.n,x.bad,x.paisa])),J([['PO-2',40,0,null],['PO-1',13,3,23400]]));
    s.eq('only the days asked for',J(d.call('__by',pos,[A,G],['2026-12-09','2026-12-10'])),'[]');
    s.eq('a cancelled PO: what was stitched is owed',led([po('PO-1',[ev('in','2026-12-07',9),ev('made','2026-12-08',9)],{poStatus:'cancelled'})],[A,G],'2026-12-07','2026-12-13').earned,16200);
  }

  s.section('weeks run from Monday to Sunday in Pakistan');
  {
    const A=codes({GP001:'g1'}),G=group('g1',[ver('2026-11-01',['GP001'],ops(100,0,0,0,0))]),I=ev('in','2026-12-01',100);
    const pos=[po('PO-1',[I,ev('made','2026-12-13',3,{at:Date.parse('2026-12-13T18:59:00Z')}),ev('made','2026-12-14',4,{at:Date.parse('2026-12-13T19:01:00Z')})])];   // Sunday 23:59 and Monday 00:01 there, both Sunday in UTC
    s.eq('Sunday night belongs to the old week, one minute after midnight to the new one',J(d.call('__weeks',pos,[A,G],at('2026-12-16'))),J([['2026-12-14','2026-12-20',400,0,0,700,0],['2026-12-07','2026-12-13',300,0,0,300,0]]));
    s.eq('the opening balance is in the balance of its week, and is not called a correction',J((d.a.ctx.__r=[{id:'adj-o',t:'adj',open:true,day:'2026-12-21',paisa:50000,at:at('2026-12-21')},{id:'codes',t:'codes',of:{},rev:1,open:'adj-o'}],d.a.run("(()=>{const b=stmBook(__r),w=stmWeeks(stmLines([],b),b,"+at('2026-12-22')+").pop();return [w.open,w.corr,w.bal]})()"))),J([50000,0,50000]));
    s.eq('an entry of a day ahead (the clock of a device) does not become this week',J((d.a.ctx.__w=[[po('PO-1',[I,ev('made','2026-12-24',5)])],[A,G]],d.a.run("(()=>{const b=stmBook(__w[1]);return JSON.stringify(stmWeeks(stmLines(__w[0],b),b,"+at('2026-12-16')+").map(w=>[w.from,w.now]))})()"))),J(J([['2026-12-21',false],['2026-12-14',true]])));
    s.eq('this week is there without work',d.call('__weeks',[],[],Date.parse('2026-12-20T19:30:00Z'))[0][0],'2026-12-21');
    s.eq('two weeks of one PO are two lines in a longer range',J(led(pos,[A,G],'2026-12-07','2026-12-20').rows.map(r=>r[1])),J(['PO-1 sew 3','PO-1 sew 4']));
    s.eq('the year goes over in the middle of a week',J(d.call('__weeks',[po('PO-1',[I,ev('made','2026-12-31',1),ev('made','2027-01-03',1)])],[A,G],at('2027-01-03'))),J([['2026-12-28','2027-01-03',200,0,0,200,0]]));
  }

  s.section('payments, corrections, the opening balance');
  {
    const A=codes({GP001:'g1'}),G=group('g1',[ver('2026-11-01',['GP001'],ops(100,0,0,0,0))]),I=ev('in','2026-12-01',100);
    const pos=[po('PO-1',[I,ev('made','2026-12-02',10),ev('made','2026-12-08',20),ev('made','2026-12-15',30)])];
    const back=pay('2026-12-09',9999,{back:{at:at('2026-12-10'),by:'mustafa',byName:'Mustafa',why:'twice'}}),B=[codes({GP001:'g1'},'open'),G,adj('2026-12-07',50000,{id:'open',open:true}),pay('2026-12-03',777),pay('2026-12-09',20000),pay('2026-12-11',30000),back,adj('2026-12-10',-700),adj('2026-12-16',1500),pay('2026-12-17',60000)];
    const r=led(pos,B,'2026-12-07','2026-12-13');
    s.eq('the line of each day, in order, with the balance after it',J(r.rows),J([['2026-12-08','PO-1 sew 20',2000,52000],['2026-12-09','pay',-20000,32000],['2026-12-10','adj',-700,31300],['2026-12-11','pay',-30000,1300]]));
    s.eq('opening, earned, paid, corrected, closing',J([r.opening,r.earned,r.paid,r.corr,r.closing]),J([50000,2000,50000,-700,1300]));
    s.eq('work from before the opening balance is in it, not counted again',J(led(pos,B,'2026-11-30','2026-12-06').rows),'[]');
    const n=led(pos,B,'2026-12-14','2026-12-20');s.eq('paid ahead is a minus',J([n.opening,n.closing]),J([1300,-54200]));
    s.eq('without an opening balance all work counts',led(pos,[A,G],'2026-12-07','2026-12-13').opening,1000);
    s.eq('only the opening balance that the book names counts',led(pos,B.concat(adj('2026-12-07',1,{open:true,at:at('2026-12-08')})),'2026-12-07','2026-12-13').opening,50000);
    s.eq('a payment from before the start is named as not counted',J(d.call('__before',B).map(x=>x.paisa)),'[777]');
    const gone=B.map(x=>x.t==='adj'&&x.open?Object.assign({},x,{back:{at:at('2026-12-12'),by:'afnan',byName:'Afnan',why:'x'}}):x);s.eq('the opening balance was taken back: everything counts again',led(pos,gone,'2026-12-07','2026-12-13').opening,1000-777);
  }

  s.section('what comes in later for a closed week');
  {
    const A=codes({GP001:'g1',GP002:'g2'}),G=group('g1',[ver('2026-11-01',['GP001'],ops(100,0,0,0,0))]),G2=group('g2',[ver('2026-12-16',['GP002'],ops(1000,0,0,0,0))]);
    const wrong=ev('made','2026-12-09',5),pos=[po('PO-1',[ev('in','2026-12-01',100),ev('made','2026-12-08',20),wrong,ev('made','2026-12-11',7,{at:at('2026-12-15')}),undo(wrong,'2026-12-16')]),po('PO-2',[ev('in','2026-12-01',50),ev('made','2026-12-09',50)],{code:'GP002'})],book=[A,G,G2,pay('2026-12-12',1000,{at:at('2026-12-14')})];
    const r=led(pos,book,'2026-12-14','2026-12-20');
    s.eq('each line with the week it belongs to: pieces typed late, taken back late, a rate locked late, a payment written late',J(r.late),J([['PO-1 2','2026-12-07',200],['PO-2 50','2026-12-07',50000],['pay','2026-12-07',-1000]]));
    s.eq('the old closing balance and these lines are the opening balance',J([r.known,r.opening]),J([2500,2500+49200]));
    s.eq('what was typed late and taken back again is no line',J(led([po('PO-1',[ev('in','2026-12-01',100),Object.assign(wrong,{at:at('2026-12-15')}),undo(wrong,'2026-12-16')])],book,'2026-12-14','2026-12-20').late.map(x=>x[0])),'["pay"]');
  }

  s.section('the sums agree, whatever is in the book');
  {
    let x=7;const rnd=n=>{x=(x+0x6D2B79F5)|0;let t=Math.imul(x^(x>>>15),1|x);t^=t+Math.imul(t^(t>>>7),61|t);return((t^(t>>>14))>>>0)%n;},day=i=>new Date(Date.UTC(2026,9,1+i)).toISOString().slice(0,10);
    const cs=Array.from({length:12},(_,i)=>'GP'+(100+i)),of={},groups=[0,1,2,3].map(g=>{const mine=cs.filter((c,i)=>i%4===g&&i<10);mine.forEach(c=>{of[c]='g'+g;});return group('g'+g,[ver(day(rnd(60)),mine,ops(1+rnd(2000),rnd(900),rnd(900),0,1+rnd(300))),ver(day(61+rnd(20)),mine,ops(1+rnd(2000),rnd(900),0,33,1+rnd(300)))]);});
    const pos=Array.from({length:300},(_,i)=>{
      const a=rnd(70),l=[ev('in',day(a),500),ev('in',day(a+5),500,{lot:'labels'})];
      for(let k=0;k<8;k++){const e=ev('made',day(a+1+rnd(20)),1+rnd(60),{lot:k%3?'sew':'labels',bad:rnd(3)?{}:{S:rnd(4)}});l.push(e);if(!rnd(7))l.push(undo(e,day(a+21)));}
      return po('PO-'+(1000+i),l,{code:cs[rnd(12)]});
    });
    const book=[codes(of,'open'),...groups,...Array.from({length:30},()=>pay(day(rnd(92)),1+rnd(900000),rnd(5)?{}:{back:{at:at(day(95)),by:'x',byName:'x',why:'x'}})),...Array.from({length:10},()=>adj(day(rnd(92)),1+rnd(9000)-4500)),adj(day(20),123456,{id:'open',open:true})];
    const t0=Date.now(),weeks=d.call('__weeks',pos,book,at(day(98)));
    let bal=0,ok=true,why='';
    weeks.slice().reverse().forEach(w=>{
      const r=led(pos,book,w[0],w[1]),sum=r.rows.reduce((a,l)=>a+(l[2]||0),0);bal+=w[2]-w[3]+w[4];
      const inOpen=r.open?r.open.paisa:0;
      if(r.opening+sum!==r.closing||r.closing!==w[5]||bal!==w[5]||r.opening+r.earned-r.paid+r.corr!==r.closing||r.earned!==w[2]||r.paid!==w[3]||r.corr+inOpen!==w[4]||r.known+r.late.reduce((a,l)=>a+l[2],0)+inOpen!==r.opening||!Number.isInteger(bal)){ok=false;why+=J([w,r.opening,r.closing,bal]);}
    });
    s.ok('every week: lines = totals = balance, and the old balance + the late lines = the opening one',ok&&weeks.length>10,why.slice(0,400));
    const all=led(pos,book,weeks[weeks.length-1][0],weeks[0][1]);s.ok('the whole time at once gives the same balance, and there is work without a rate',all.closing===weeks[0][5]&&all.none.n>0&&J(all.none.codes)==='["GP110","GP111"]',J([all.closing,weeks[0][5],all.none]));
    const by=d.call('__by',pos,book);s.ok('the operations of each PO add up to its cost',by.length>300&&by.every(r=>r.paisa===null||Object.values(r.ops).reduce((a,n)=>a+n,0)===r.paisa&&r.per*r.n===r.paisa));
    d.a.ctx.__p3=pos;d.a.ctx.__b3=book;
    const ms=d.a.run("(()=>{const t=performance&&performance.now?()=>performance.now():Date.now,a=t(),b=stmBook(__b3),l=stmLines(__p3,b);stmWeeks(l,b,"+at(day(98))+");stmLedger(l,b,['"+day(70)+"','"+day(76)+"']);stmByPo(l,null);return t()-a;})()");
    s.ok('300 POs are worked out at once ('+Math.round(ms)+' ms)',ms<400,ms+' ms, suite part '+(Date.now()-t0));
  }

  s.section('groups');
  {
    const full=R,rows=[codes({A1:'g1',A2:'g1',B1:'g2',C1:'g3',D1:'g4'}),group('g1',[ver('2026-12-01',['A1'],full)]),group('g2',[],{draft:{ops:{overlock:5},by:'w',at:1}}),group('g3',[ver('2026-12-01',['C1'],full)],{draft:{ops:ops(9,0,0,0,0),by:'w',at:1}}),group('g4',[ver('2026-12-01',['D1','A2'],full)])];
    s.eq('states: an article joined after the lock waits, the others stay locked; a rate is missing; changed rates wait; one that left changes nothing',J(d.call('__states',rows)),J([['g1','wait','A1,A2','locked,wait'],['g2','none','B1','none'],['g3','wait','C1','wait'],['g4','locked','D1','locked']]));
    s.eq('full: every operation has a rate or "Not used", and one has a rate',J([full,ops(0,0,0,0,0),{overlock:5},Object.assign({Buttons:0},full),Object.assign({Zip:null},full)].map(o=>d.call('stmFull',o))),'[true,false,false,true,false]');
    const q=d.call('stmReadOps',{overlock:'12.50',singer:0,kansai:'',flatlock:'x',Buttons:'0',labels:'10001',Zip:' '});
    s.eq('the boxes: a rate, not used, empty, wrong, a typed 0 and too much',J(q),J({ops:{overlock:1250,singer:0,Zip:null},bad:['flatlock','Buttons','labels'],empty:['kansai','Zip']}));
    s.eq('an operation by name',J(['Button hole','flat lock','OVERLOCK','  ','Buttons','__x__'].map(n=>d.call('stmOpWhy',n,['Buttons']))),J(['','sta.no_op_twice','sta.no_op_twice','sta.no_op_name','sta.no_op_twice','sta.no_op_twice']));
    const arts=[{code:'A1',group:'Tops',kind:'T-shirts'},{code:'E1',group:'Tops',kind:'T-shirts'},{code:'E2',group:'Tops',kind:'T-shirts'},{code:'E3',group:'Tops',kind:'Hoodies'},{code:'E4'}];
    s.eq('suggested by category and sub-category, the largest first, those without one last',J(d.call('__suggest',arts,rows)),J([{name:'Tops, T-shirts',codes:['E1','E2']},{name:'Tops, Hoodies',codes:['E3']},{name:'',codes:['E4']}]));
  }

  s.section('is a payment or a correction right');
  {
    const now=at('2026-12-16'),B=[codes({},'open'),adj('2026-12-07',100,{id:'open',open:true})],why=(r,b)=>(d.call('__why',Object.assign({t:'pay',day:'2026-12-16',paisa:100,how:'cash',note:''},r),b||[],now)||{}).key||'';
    s.eq('right ones',J([why({}),why({how:'bank'}),why({t:'adj',paisa:-5,note:'x'}),why({t:'adj',paisa:0,open:true})]),J(['','','','']));
    s.eq('wrong ones',J([why({paisa:null}),why({paisa:0}),why({paisa:-5}),why({paisa:1.5}),why({paisa:2e10}),why({day:'2026-12-17'}),why({day:''}),why({how:'card'}),why({t:'adj'}),why({day:'2026-12-06'},B),why({t:'adj',open:true},B)]),
      J(['sta.no_amount','sta.no_amount','sta.no_amount','sta.no_amount','sta.no_amount','sta.no_day','sta.no_day','sta.no_how','sta.no_note','sta.no_before_open','sta.no_open_twice']));
  }
  return s;
};

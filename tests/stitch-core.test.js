/* tests/stitch-core.test.js: the counting rules of Stitching (js/stitch-core.js): what can come, what is being sewn, what is short, in which list a PO is, what is refused and what is asked.
   Logic only: the saves are in tests/stitch-save.test.js, the screen in tests/ph-mod-stitching.test.js. */
'use strict';
const {suite}=require('./harness');
const {kit,live,pass,back,ev,both,T,DAY,NOW,J}=require('./stitch-kit');

module.exports=async function(){
  const s=suite('stitch-core'),d=await kit([]),st=d.st;
  const nums=(po,lot,passes)=>{const x=st(po,lot,passes);return[x.come.n,x.rec,x.fin,x.dam,x.sewing,x.short,x.list].join(' ');};
  const PR=[{kind:'printing',vendor:'Asghar Printing'}],TWO=[{kind:'embroidery',vendor:'Nisa Embroidery'},{kind:'printing',vendor:'Asghar Printing'}],DYE={work:{dye:true}};
  const judge=(po,e,passes)=>{const r=d.call('stcJudge',po,Object.assign({lot:'sew'},e),passes||[]);return r?r.code+' '+r.key:'ok';};
  const row=(pos,lot,o)=>{const a=Object.assign({q:'',passes:[],marks:{}},o);d.a.ctx.__r=[pos,lot,a];return JSON.parse(d.a.run('JSON.stringify((l=>({here:l.here.map(r=>r.po.id),coming:l.coming.map(r=>r.po.id)}))(stcRows(__r[0],__r[1],{q:__r[2].q,passes:__r[2].passes,mark:id=>__r[2].marks[id]})))'));};

  s.section('what can come: come, received, finished, damaged, still sewing, short, list');
  s.eq('a normal PO: all that was cut, on its own',nums(live('PO-1')),'120 0 0 0 0 0 here');
  s.eq('the sizes of the cut are filled in',J(d.call('stcFill',st(live('PO-1')))),'{"S":60,"M":60}');
  const V=live('PO-2',{jobs:PR});
  s.eq('a vendor before, no pass yet: nothing came',nums(V),'0 0 0 0 0 0 coming');
  s.eq('at the vendor',nums(V,'sew',[pass('G1','PO-2','Printing')])+J(st(V,'sew',[pass('G1','PO-2','Printing')]).come.wait),'0 0 0 0 0 0 coming[{"kind":"printing","vendor":"Asghar Printing","left":120}]');
  s.eq('part back: those can be received, the rest is named',nums(V,'sew',[pass('G1','PO-2','Printing',{returnedQty:50})]),'50 0 0 0 0 0 here');
  s.eq('part back: the sizes are not known, the boxes stay empty',J(d.call('stcFill',st(V,'sew',[pass('G1','PO-2','Printing',{returnedQty:50})]))),'{}');
  s.eq('all back: with the sizes of the pass',J(d.call('stcFill',st(V,'sew',[pass('G1','PO-2','Printing',back())]))),'{"S":60,"M":60}');
  const lost=st(V,'sew',[pass('G1','PO-2','Printing',back(118))]);
  s.eq('2 lost at the vendor and closed short',J([lost.come.n,lost.come.sure,lost.come.lost,lost.come.wait]),'[118,false,2,[]]');
  s.eq('a removed pass is no pass',nums(V,'sew',[pass('G1','PO-2','Printing',Object.assign(back(),{voided:true}))]),'0 0 0 0 0 0 coming');
  const W=live('PO-3',{jobs:TWO}),e1=pass('G1','PO-3','Embroidery',back());
  s.eq('two vendors: the first is back, the second has not begun: nothing came',nums(W,'sew',[e1]),'0 0 0 0 0 0 coming');
  s.eq('two vendors: what the LAST one gave back counts',nums(W,'sew',[e1,pass('G2','PO-3','Printing',{returnedQty:70,totalUnits:120})]),'70 0 0 0 0 0 here');
  s.eq('said to be back before the app made passes: the cut counts',nums(live('PO-4',{jobs:PR,jobsBefore:{printing:{was:'back',at:T}}})),'120 0 0 0 0 0 here');
  s.eq('said to be back, a job before it has a pass: that one counts',nums(live('PO-4',{jobs:TWO,jobsBefore:{printing:{was:'back',at:T}}}),'sew',[pass('G1','PO-4','Embroidery',back(110))]),'110 0 0 0 0 0 here');
  s.eq('said to be out: nothing came',nums(live('PO-4',{jobs:PR,jobsBefore:{printing:{was:'out',at:T}}})),'0 0 0 0 0 0 coming');

  {
    const T2=(n,x)=>[pass('E','PO-3','Embroidery',Object.assign({dest:'Nisa Embroidery'},back())),pass('P','PO-3','Printing',Object.assign(back(n),{totalUnits:n,closedShort:false,items:[{size:'S',units:n/2},{size:'M',units:n/2}]},x))];
    const X=Object.assign({},W,{stitch:[ev('in','sew',{S:50,M:50}),...both('sew',{S:50,M:50})]}),x=st(X,'sew',T2(100));
    s.eq('20 pieces lie between two vendors: said, and the PO is not done',J([x.come.wait.map(w=>[w.kind,w.left,w.n]),x.list]),'[[["printing",0,20]],"here"]');
    s.eq('all of it went on: done',J((y=>[y.come.wait,y.list])(st(Object.assign({},W,{stitch:[ev('in','sew',{S:60,M:60}),...both('sew',{S:60,M:60})]}),'sew',T2(120)))),'[[],"done"]');
    s.eq('the first vendor got less than the cut',J(st(V,'sew',[pass('P','PO-2','Printing',{totalUnits:90,returnedQty:90,expectReturn:false})]).come.wait.map(w=>[w.kind,w.n])),'[["printing",30]]');
    s.eq('lost at the first vendor: nobody waits for those',J(st(W,'sew',[pass('E','PO-3','Embroidery',back(100)),pass('P','PO-3','Printing',Object.assign(back(),{totalUnits:100,returnedQty:100}))]).come.wait),'[]');
  }

  s.section('part deliveries, more than came, short, damaged');
  const got=(...l)=>live('PO-5',{stitch:l});
  s.eq('a part received: the rest is short at once',nums(got(ev('in','sew',{S:60}))),'120 60 0 0 60 60 here');
  s.eq('two receipts add up',nums(got(ev('in','sew',{S:60}),ev('in','sew',{M:58}))),'120 118 0 0 118 2 here');
  s.eq('two batches and damaged ones',nums(got(ev('in','sew',{S:60,M:60}),...both('sew',{S:40}),...both('sew',{S:18,M:20},{S:2}))),'120 120 78 2 40 0 here');
  s.eq('all came and all is finished: done',nums(got(ev('in','sew',{S:60,M:60}),...both('sew',{S:60,M:59},{M:1}))),'120 120 119 1 0 0 done');
  s.eq('finished but short: it stays, so the difference is seen',nums(got(ev('in','sew',{S:60,M:58}),...both('sew',{S:60,M:58}))),'120 118 118 0 0 2 here');
  s.eq('more than came, said twice: shown',J([st(got(ev('in','sew',{S:60,M:63},{extra:true}))).over,st(got(ev('in','sew',{S:60,M:63},{extra:true}))).short]),'[3,0]');

  s.section('two steps: stitched, then handed over');
  {
    const w=(...l)=>{const x=st(got(...l));return[x.sewing,x.wait,x.sent,x.fin,x.dam,x.list].join(' ');},I=ev('in','sew',{S:60,M:60});
    s.eq('stitched, nothing handed over: it waits here',w(I,ev('made','sew',{S:10,M:5},{bad:{S:2}})),'103 17 0 15 2 here');
    s.eq('a part handed over, one damaged piece with it',w(I,ev('made','sew',{S:10,M:5},{bad:{S:2}}),ev('out','sew',{S:4},{bad:{S:1}})),'103 12 5 15 2 here');
    s.eq('all stitched is not done: the last piece has to go to QC',J([w(I,ev('made','sew',{S:60,M:60})),w(I,...both('sew',{S:60,M:60}))]),'["0 120 0 120 0 here","0 0 120 120 0 done"]');
    s.eq('the boxes of the hand-over: what waits, damaged apart',J(d.call('stcFillOut',st(got(I,ev('made','sew',{S:10,M:5},{bad:{S:2}}),ev('out','sew',{S:4,M:5},{bad:{S:1}}))))),'{"sizes":{"S":6},"bad":{"S":1}}');
  }

  s.section('garment dye: the same PO again for labels');
  const G=live('PO-6',DYE),dye=x=>pass('G9','PO-6','Garment dye',Object.assign({dest:'Febknit'},x));
  s.eq('the lots',J([d.call('stcLots',live('PO-1')),d.call('stcLots',G)]),'[["sew"],["sew","labels"]]');
  s.eq('before the dye: it is not in Labels',nums(G,'labels'),'0 0 0 0 0 0 ');
  s.eq('at the dyer: coming',nums(G,'labels',[dye()]),'0 0 0 0 0 0 coming');
  s.eq('back from the dyer: here, on its own count',nums(Object.assign({},G,{stitch:[ev('in','sew',{S:60,M:60}),...both('sew',{S:60,M:60})]}),'labels',[dye(back(118))]),'118 0 0 0 0 0 here');
  const L=live('PO-6',Object.assign({jobs:[{kind:'printing',vendor:'Asghar Printing'}]},DYE)),late=x=>pass('G10','PO-6','Printing',x);
  {
    const B=(l,n)=>{const c=st(Object.assign({},G,{qcLog:l}),'labels',[Object.assign(dye(back(n)),{id:'GP-D'})]).come;return[c.n,c.sizes,c.sure];},b=(x,o)=>Object.assign({id:'q'+J(x),what:'dyeback',passId:'GP-D'},x,o);
    s.eq('damaged at the dyer: they stay with QC and are not waited for here; every piece counted by size: the real sizes',J(B([b({good:{S:59,M:56},bad:{M:3}})],118)),'[115,{"S":59,"M":56},true]');
    s.eq('counted in part: the total goes down, the sizes are the most there can be',J(B([b({good:{S:20},bad:{M:3}})],118)),'[115,{"S":60,"M":57},false]');
    s.eq('an entry that was taken back does not count',J(B([b({good:{S:59,M:56},bad:{M:3}},{id:'q1'}),{id:'u',what:'undo',undo:'q1'}],118)),'[118,{"S":60,"M":60},false]');
  }
  s.eq('with a late print job: printing is also due, in any order',J([nums(L,'labels',[dye(back())]),st(L,'labels',[dye(back())]).come.also]),'["120 0 0 0 0 0 here",[{"kind":"printing","vendor":"Asghar Printing"}]]');
  s.eq('40 of them out at the printer: less can come here now',nums(L,'labels',[dye(back()),late({totalUnits:40,items:[{size:'S',units:40}]})])+J(st(L,'labels',[dye(back()),late({totalUnits:40,items:[{size:'S',units:40}]})]).come.sizes),'80 0 0 0 0 0 here{"S":20,"M":60}');
  s.eq('a late job does not hold the sewing',nums(L),'120 0 0 0 0 0 here');
  s.eq('which one opens: labels when they are here and the sewing is done',J([d.call('stcLotNow',G,[]),d.call('stcLotNow',Object.assign({},G,{stitch:[ev('in','sew',{S:60,M:60}),...both('sew',{S:60,M:60})]}),[dye(back())])]),'["sew","labels"]');

  s.section('which POs are not here');
  s.eq('old-style, draft, cancelled, closed',J([live('PO-1',{flow:undefined}),live('PO-1',{cutAt:null,cutEntry:null,cutQty:null,poStatus:'reserved'}),live('PO-1',{poStatus:'cancelled'}),live('PO-1',{poStatus:'completed',currentStage:'completed'})].map(p=>d.call('stcWhyNot',p)+' '+st(p).list)),J(['stc.no_old ','stc.no_cut ','stc.no_cancelled ','stc.no_closed ']));
  const qc=n=>({packingReceipts:[{receiptId:'r1',size:'S',qty:n,ts:T+5*DAY,by:'faizan'}]});
  s.eq('QC counted pieces and nothing was ever written here: not in the list',st(live('PO-1',qc(60))).list,'');
  s.eq('QC counted a part, but it was received here: it stays',st(live('PO-1',Object.assign({stitch:[ev('in','sew',{S:60,M:60})]},qc(20)))).list,'here');
  s.eq('a person said it is at QC: not in the list; at printing: it is',J(['qc','printing'].map(to=>st(live('PO-1',{moves:[{to,at:T+DAY,day:'2026-12-05',by:'afnan'}]})).list)),'["","here"]');

  s.section('the order of the list');
  {
    const P=(id,x)=>live(id,x),started={stitch:[ev('in','sew',{S:60})]};
    const l=[P('PO-11',{liveAt:T+2*DAY}),P('PO-12',{liveAt:T}),P('PO-13',{priority:'high'}),P('PO-14',{liveAt:T+DAY}),P('PO-15',started),P('PO-16',{jobs:PR})];
    s.eq('urgent on top, then started, high, the rest, each with the oldest first; what has not come is apart',J(row(l,'sew',{marks:{'PO-14':{priority:'urgent'}}})),J({here:['PO-14','PO-15','PO-13','PO-12','PO-11'],coming:['PO-16']}));
    s.eq('urgent and started, urgent and not: the oldest first',J(row([P('PO-17',Object.assign({priority:'urgent',liveAt:T+3*DAY},started)),P('PO-18',{priority:'urgent'})],'sew').here),'["PO-18","PO-17"]');
    s.eq('a PO on hold stays in the list',row([P('PO-11')],'sew',{marks:{'PO-11':{hold:{reason:'x'}}}}).here.length,1);
    s.eq('the box narrows by number, code, name',J([row(l,'sew',{q:'po-12'}).here,row(l,'sew',{q:'ghd012 hoodie'}).here.length,row(l,'sew',{q:'zebra'}).here]),J([['PO-12'],5,[]]));
    s.eq('Labels has garment dye POs only',J(row(l,'labels').here),'[]');
  }

  s.section('is it right: receiving');
  const A=live('PO-1');
  s.eq('all of it, a part',J([judge(A,{what:'in',sizes:{S:60,M:60}}),judge(A,{what:'in',sizes:{S:5}})]),'["ok","ok"]');
  s.eq('nothing typed',judge(A,{what:'in',sizes:{}}),'refused stc.no_pieces');
  s.eq('more than came: asked, by total, by size, and when nothing came',J([judge(A,{what:'in',sizes:{S:61,M:60}}),judge(A,{what:'in',sizes:{S:61}}),judge(V,{what:'in',sizes:{S:1}})]),'["ask stc.ask_more","ask stc.ask_size","ask stc.ask_none"]');
  s.eq('more than came, after a yes',judge(A,{what:'in',sizes:{S:61,M:60},extra:true}),'ok');
  s.eq('labels on a PO without garment dye',judge(A,{what:'in',lot:'labels',sizes:{S:1}}),'refused stc.no_labels');
  s.eq('an old-style PO, a cancelled one, a PO that is not there',J([judge(live('PO-1',{flow:undefined}),{what:'in',sizes:{S:1}}),judge(live('PO-1',{poStatus:'cancelled'}),{what:'in',sizes:{S:1}}),judge(null,{what:'in',sizes:{S:1}})]),'["refused stc.no_old","refused stc.no_cancelled","refused stc.no_po"]');

  s.section('is it right: finished, damaged');
  const R=live('PO-1',{stitch:[ev('in','sew',{S:10,M:10},{id:'i1'}),ev('made','sew',{S:6},{id:'m1',bad:{S:1}}),ev('out','sew',{S:6},{id:'o1',bad:{S:1}})]});
  s.eq('what is being sewn, finished and damaged together, not one more',J([judge(R,{what:'made',sizes:{S:2,M:10},bad:{S:1}}),judge(R,{what:'made',sizes:{S:3},bad:{S:1}}),judge(R,{what:'made',sizes:{},bad:{M:11}})]),'["ok","refused stc.no_more","refused stc.no_more"]');
  s.eq('it says how many',J(d.call('stcJudge',R,{what:'made',lot:'sew',sizes:{S:4}},[]).p),'{"size":"S","n":3}');
  s.eq('only damaged ones',judge(R,{what:'made',sizes:{},bad:{M:1}}),'ok');
  s.eq('a size that was never received',judge(R,{what:'made',sizes:{XL:1}}),'refused stc.no_more');

  {
    const P=live('PO-1',{stitch:[ev('in','sew',{S:10,M:10}),ev('made','sew',{S:1},{id:'m1'})]}),Q=live('PO-1',{stitch:[ev('in','sew',{S:10}),ev('made','sew',{S:3},{id:'m1',bad:{S:2}})]});
    s.eq('1 stitched piece in one size can be handed over, 2 cannot',J([judge(P,{what:'out',sizes:{S:1}}),judge(P,{what:'out',sizes:{S:2}})]),'["ok","refused stc.no_more_out"]');
    s.eq('received but not stitched: not to QC',judge(P,{what:'out',sizes:{M:1}}),'refused stc.no_more_out');
    s.eq('nothing stitched: no hand-over',judge(got(ev('in','sew',{S:10})),{what:'out',sizes:{S:1}}),'refused stc.no_more_out');
    s.eq('damaged: only those written as damaged, never in place of a good one',J([judge(Q,{what:'out',sizes:{S:3},bad:{S:2}}),judge(Q,{what:'out',sizes:{},bad:{S:3}}),judge(Q,{what:'out',sizes:{S:4}})]),'["ok","refused stc.no_more_bad","refused stc.no_more_out"]');
    s.eq('it says how many wait',J([d.call('stcJudge',Q,{what:'out',lot:'sew',sizes:{S:4}},[]).p,d.call('stcJudge',Q,{what:'out',lot:'sew',sizes:{},bad:{S:3}},[]).p]),'[{"size":"S","n":3},{"size":"S","n":2}]');
  }

  s.section('work typed in late: the day it was done');
  {
    const day=n=>new Date(NOW+n*DAY+5*36e5).toISOString().slice(0,10),at=(po,what,n,x)=>judge(po,Object.assign({what,sizes:{S:1},day:day(n),at:NOW},x));
    const P=live('PO-1',{stitch:[ev('in','sew',{S:10},{day:day(-5),id:'i1'}),ev('made','sew',{S:5},{day:day(-3),id:'m1'})]});
    s.eq('a receipt: today, the day of the cut, the day before it',J([at(P,'in',0),at(P,'in',-10),at(P,'in',-11)]),'["ok","ok","refused stc.day_before_in"]');
    s.eq('the day typed for the cut counts when it is earlier',at(Object.assign({},P,{cutDate:day(-12)}),'in',-12),'ok');
    s.eq('stitched: from the first receipt on',J([at(P,'made',-5),at(P,'made',-6)]),'["ok","refused stc.day_before_made"]');
    s.eq('handed over: from the first stitched piece on',J([at(P,'out',-3),at(P,'out',-4)]),'["ok","refused stc.day_before_out"]');
    s.eq('never in the future',J(['in','made','out'].map(w=>at(P,w,1))),J(Array(3).fill('refused stc.day_future')));
    const O=live('PO-1',{cutAt:new Date(NOW-30*DAY).toISOString()});
    s.eq('14 days back at most',J([at(O,'in',-14),at(O,'in',-15)]),'["ok","refused stc.day_old"]');
    s.eq('it says the day',J(d.call('stcJudge',P,{what:'out',lot:'sew',sizes:{S:1},day:day(-4),at:NOW},[]).p),'{"day":"11 Dec"}');
    s.eq('a day is judged by when it was written, not by when it is sent',at(P,'made',-5,{at:NOW-DAY}),'ok');
    s.eq('the day ends in Pakistan: 23:59 is still that day, one minute later is the next',J([-60000,0].map(ms=>judge(P,{what:'in',sizes:{S:1},day:'2026-12-15',at:Date.parse('2026-12-14T19:00:00Z')+ms}))),'["refused stc.day_future","ok"]');
    s.eq('labels have their own first day',judge(live('PO-6',Object.assign({},DYE,{stitch:[ev('in','sew',{S:10},{day:day(-5)}),ev('in','labels',{S:10},{day:day(-1)})]})),{what:'made',lot:'labels',sizes:{S:1},day:day(-2),at:NOW}),'refused stc.day_before_made');
  }

  s.section('start, drop, and how long it takes');
  {
    const at=(n,what,sizes,x)=>ev(what,(x&&x.lot)||'sew',sizes,Object.assign({day:'2026-12-'+n},x)),P=(...l)=>live('PO-5',{stitch:l}),when=(po,lot)=>{const x=st(po,lot);return[x.start,x.first,x.last].map(v=>v.slice(8)||'-').join(' ');};
    const time=(po,lot,now)=>{const x=d.call('stcTimes',po,st(po,lot),now||NOW);return[x.days,Math.round(x.pace*10)/10,x.more].join(' ');};
    const A=[at('04','in',{S:60},{id:'i1'}),at('05','in',{M:60},{id:'i2'}),at('06','made',{S:60}),at('06','out',{S:60},{id:'o1'}),at('08','made',{M:60}),at('09','out',{M:60},{id:'o2'})];
    s.eq('start, first and last batch; 6 working days, 20 a day (they stitched on Sunday the 6th)',when(P(...A))+' | '+time(P(...A)),'04 06 09 | 6 20 0');
    s.eq('one batch short: there is a first drop and no last one',when(P(...A.slice(0,5))),'04 06 -');
    s.eq('the last batch taken back: open again',when(P(...A,ev('undo','sew',null,{undo:'o2',why:'x'}))),'04 06 -');
    s.eq('the first batch taken back: the other one is the first',when(P(...A,ev('undo','sew',null,{undo:'o1',why:'x'}))),'04 09 -');
    s.eq('the first receipt taken back: the start moves to the next',when(P(at('04','in',{S:60},{id:'i1'}),at('05','in',{M:60}),ev('undo','sew',null,{undo:'i1',why:'x'}))),'05 - -');
    s.eq('pieces received after the last drop: open again, and done again later',J([when(P(...A,at('10','in',{M:2},{extra:true}))),when(P(...A,at('10','in',{M:2},{extra:true}),at('11','made',{M:2}),at('11','out',{M:2})))]),'["04 06 -","04 06 11"]');
    s.eq('a batch written in late counts for its day, not for when it was typed',when(P(at('04','in',{S:10}),at('08','made',{S:10}),at('10','out',{S:5}),at('08','out',{S:5}))),'04 08 10');
    const stop=(a,b)=>[at(a,'stop',null,{why:'power'})].concat(b?at(b,'go'):[]);
    s.eq('stopped on the 6th, going on on the 9th: the 7th and 8th do not count, nor Sunday the 6th',time(P(at('04','in',{S:60}),...stop('06','09'),at('10','made',{S:60}),at('10','out',{S:60}))),'4 15 0');
    s.eq('stopped and going on the same day, or the next: nothing is lost',J(['06','07'].map(x=>time(P(at('04','in',{S:60}),...stop('06',x),at('10','made',{S:60}),at('10','out',{S:60}))))),'["6 10 0","6 10 0"]');
    s.eq('a day with stitched pieces counts, also when nobody wrote that the work goes on',time(P(at('04','in',{S:60}),...stop('05'),at('07','made',{S:60}),at('08','out',{S:60}))),'4 15 0');
    s.eq('still stopped today: the days stand still',J([time(P(at('04','in',{S:60}),...stop('06'))),time(P(at('04','in',{S:60})))]),'["2 0 0","9 0 0"]');
    const open=(...l)=>P(at('12','in',{S:60,M:60}),...l);
    s.eq('open, one day with stitched pieces: no pace yet; Sunday the 13th is off',time(open(at('14','made',{S:15}))),'2 0 0');
    s.eq('from the second day: day 3, 15 a day, 6 days more',time(open(at('13','made',{S:15}),at('14','made',{S:15}))),'3 15 6');
    s.eq('nothing stitched yet today: today does not slow the pace down',time(open(at('12','made',{S:15}),at('13','made',{S:15}))),'3 15 6');
    s.eq('what was not received yet is still to do too',time(P(at('12','in',{S:60}),at('13','made',{S:15}),at('14','made',{S:15}))),'3 15 6');
    s.eq('start and last drop on one day',time(P(at('14','in',{S:60}),at('14','made',{S:60}),at('14','out',{S:60}))),'1 60 0');
    const L=live('PO-6',Object.assign({},DYE,{stitch:[at('04','in',{S:60,M:60}),at('05','made',{S:60,M:60}),at('06','out',{S:60,M:60}),at('12','in',{S:60},{lot:'labels'}),at('13','made',{S:60},{lot:'labels'}),at('13','out',{S:20},{lot:'labels'})]}));
    s.eq('labels have their own start and drop',J([when(L,'sew'),when(L,'labels')]),'["04 06 06","12 13 -"]');
    s.eq('no receipt: nothing',time(P()),'0 0 0');
    const W=P(at('04','in',{S:60}),at('05','made',{S:30}),at('07','made',{S:30}),at('08','out',{S:60})),week=w=>{const x=d.call('stcTimes',W,st(W,'sew'),NOW,w);return[x.days,x.pace].join(' ');};
    s.eq('Friday to Tuesday: the Sunday between is off',time(W),'4 15 0');
    s.eq('other work days from the HR settings: Friday off, Sunday on; all seven',J([week([0,1,2,3,4,6]),week([0,1,2,3,4,5,6])]),'["4 15","5 12"]');
    s.eq('received on a Sunday, stitched on Monday: one day',time(P(at('06','in',{S:60}),at('07','made',{S:60}),at('07','out',{S:60}))),'1 60 0');
    const hr=(on,w)=>d.call('stcWeek',{shiftTemplatesActive:on,shiftTemplates:{stitching:{workDays:w}}});
    s.eq('the HR settings count once the shift timings are on there, and only when they make sense',J([hr(true,[0,1,2]),hr(false,[0,1,2]),hr(true,[]),hr(true,[9]),d.call('stcWeek',null)]),J([[0,1,2],[1,2,3,4,5,6],[1,2,3,4,5,6],[1,2,3,4,5,6],[1,2,3,4,5,6]]));
  }

  s.section('the days of a list, in Pakistan time');
  {
    const at=Date.parse('2026-12-14T18:59:00Z'),next=at+120000,span=(p,now,x)=>d.call('stcSpan',Object.assign({p},x),now);
    s.eq('two minutes around midnight',J([span('today',at),span('today',next),span('week',next),span('month',Date.parse('2026-12-31T19:00:00Z')),span('all',at)]),J([['2026-12-14','2026-12-14'],['2026-12-15','2026-12-15'],['2026-12-09','2026-12-15'],['2027-01-01','2027-01-01'],null]));
    const on=(id,day,x)=>live(id,Object.assign({stitch:[ev('in','sew',{S:60,M:60},{day})]},x)),l=[on('PO-20','2026-12-08'),on('PO-21','2026-12-09'),on('PO-22','2026-12-15'),on('PO-23','2026-12-16'),live('PO-24'),live('PO-25',{jobs:PR})];
    d.a.ctx.__l=[l,['2026-12-09','2026-12-15']];
    s.eq('To sew by start date, both ends in; not received yet: hidden and counted',d.a.run("(r=>JSON.stringify([r.here.map(x=>x.po.id).sort(),r.coming.length,r.hidden]))(stcRows(__l[0],'sew',{q:'',passes:[],mark:()=>null,span:__l[1]}))"),'[["PO-21","PO-22"],0,2]');
    const full=(id,day,x)=>live(id,Object.assign({stitch:[ev('in','sew',{S:60,M:60},{day:'2026-12-07'}),...both('sew',{S:60,M:60},{},{day})]},x)),qc=(l,span)=>d.call('stcAtQc',l,{q:'',passes:[],span}).map(r=>r.po.id);
    const F=[full('PO-30','2026-12-08'),full('PO-31','2026-12-09'),full('PO-32','2026-12-15'),full('PO-33','2026-12-16'),full('PO-34','2026-12-12',{poStatus:'completed',currentStage:'completed'}),full('PO-35','2026-12-12',{poStatus:'cancelled'}),on('PO-36','2026-12-10')];
    s.eq('At QC by the last drop, the newest first, closed ones too, never cancelled or open ones',J([qc(F,['2026-12-09','2026-12-15']),qc(F,null)]),J([['PO-32','PO-34','PO-31'],['PO-33','PO-32','PO-34','PO-31','PO-30']]));
    s.eq('short: it stays in To sew',J(qc([live('PO-37',{stitch:[ev('in','sew',{S:60}),...both('sew',{S:60})]})],null)),'[]');
  }

  s.section('bundles by size');
  s.eq('with their numbers; not read: the pieces of the cut',J([d.call('stcBundles',A,[{no:7,size:'S',units:20},{no:8,size:'S',units:40}]),d.call('stcBundles',A,null),d.call('stcBundles',live('PO-1',{cutEntry:null}),null)]),J([{S:[{no:7,n:20},{no:8,n:40}]},{S:[{no:null,n:60}],M:[{no:null,n:60}]},{}]));

  s.section('stop, go on, take back');
  s.eq('a stop needs a reason; going on does not',J([judge(A,{what:'stop'}),judge(A,{what:'stop',why:'machine'}),judge(A,{what:'go'})]),'["refused stc.no_why","ok","ok"]');
  const stopped=live('PO-1',{stitch:[ev('stop','sew',null,{why:'power'})]});
  s.eq('stopped, then going on',J([st(stopped).stop.why,st(Object.assign({},stopped,{stitch:stopped.stitch.concat(ev('go','sew'))})).stop]),'["power",null]');
  s.eq('a finished batch can be taken back, with a reason',J([judge(R,{what:'undo',undo:'o1',why:'wrong PO'}),judge(R,{what:'undo',undo:'o1',why:''})]),'["ok","refused stc.no_why"]');
  s.eq('stitched pieces cannot, while they are at QC; damaged ones neither',J([judge(R,{what:'undo',undo:'m1',why:'x'}),judge(live('PO-1',{stitch:[ev('in','sew',{S:10}),ev('made','sew',{},{id:'m2',bad:{S:2}}),ev('out','sew',{},{bad:{S:1}})]}),{what:'undo',undo:'m2',why:'x'})]),'["refused stc.no_undo_made","refused stc.no_undo_made"]');
  s.eq('a receipt cannot, while its pieces are finished',judge(R,{what:'undo',undo:'i1',why:'x'}),'refused stc.no_undo_in');
  const undone=Object.assign({},R,{stitch:R.stitch.concat(ev('undo','sew',null,{undo:'o1',why:'x'}))});
  const out2=Object.assign({},undone,{stitch:undone.stitch.concat(ev('undo','sew',null,{undo:'m1',why:'x'}))});
  s.eq('taken back, the batch and then the stitched ones: they count no more, and then the receipt can go too; not twice',J([nums(out2),judge(undone,{what:'undo',undo:'m1',why:'x'}),judge(undone,{what:'undo',undo:'i1',why:'x'}),judge(out2,{what:'undo',undo:'i1',why:'x'}),judge(undone,{what:'undo',undo:'o1',why:'x'})]),'["120 20 0 0 20 100 here","ok","refused stc.no_undo_in","ok","refused stc.no_undo"]');
  s.eq('not below what QC counted',J([5,0].map(n=>judge(Object.assign({},R,n?qc(n):{}),{what:'undo',undo:'o1',why:'x'}))),'["refused stc.no_undo_out","ok"]');
  s.eq('QC is ahead of the finished pieces already: a wrong batch can go',judge(Object.assign({},R,qc(8)),{what:'undo',undo:'o1',why:'x'}),'ok');
  s.eq('a stop, and an entry that does not exist',J([judge(stopped,{what:'undo',undo:stopped.stitch[0].id,why:'x'}),judge(R,{what:'undo',undo:'nope',why:'x'})]),'["refused stc.no_undo","refused stc.no_undo"]');
  s.eq('400 entries are the end',judge(live('PO-1',{stitch:Array.from({length:400},()=>ev('go','sew'))}),{what:'go'}),'refused stc.no_full');

  s.section('typed boxes');
  s.eq('empty ones drop out, a word or a minus is no number',J([{S:' 12 ',M:''},{S:'x'},{S:'-3'},{S:'1.5'},{S:'0'}].map(q=>d.call('stcRead',q))),J([{S:12},null,null,null,{}]));

  s.section('repairs: what QC marked and has not got back');
  {
    const q=(id,kind,size,qty,x)=>Object.assign({id,kind,size,qty,ts:T+4*DAY},x),P=live('PO-7',{qcDispositions:[q('a','rafu','S',5),q('b','alteration','M',2),q('c','washing','S',9),q('d','rework_to_barcode','S',3,{src:'a'}),q('e','passed','S',20)]});
    s.eq('rafu and alteration that are still open; washing is cleaned at QC',J(d.call('stcRepairs',[P,live('PO-8')],'').map(r=>[r.po.id,r.kind,r.sizes,r.n])),J([['PO-7','rafu',{S:2},2],['PO-7','alteration',{M:2},2]]));
  }

  s.section('output');
  {
    const P=live('PO-1',{stitch:[ev('in','sew',{S:60},{day:'2026-12-10',id:'x1'}),ev('made','sew',{S:25},{day:'2026-12-11',bad:{S:1}}),ev('out','sew',{S:20},{day:'2026-12-12',bad:{S:1}}),ev('made','sew',{S:5},{day:'2026-12-12',id:'x2'}),ev('undo','sew',null,{undo:'x2',why:'x',day:'2026-12-12'})]});
    const o=d.call('stcOutput',[P,live('PO-9')],['2026-12-10','2026-12-12'],'');
    s.eq('each day, the newest first: stitched and handed over are two things; what was taken back is not there',J(o.days),J([{in:0,made:0,bad:0,out:21,day:'2026-12-12',lot:'sew'},{in:0,made:25,bad:1,out:0,day:'2026-12-11',lot:'sew'},{in:60,made:0,bad:0,out:0,day:'2026-12-10',lot:'sew'}]));
    s.eq('by PO, the sum, both end days count, and all days',J([o.pos.map(x=>[x.po.id,x.in,x.made,x.bad,x.out]),o.sum.sew.made,d.call('stcOutput',[P],['2026-12-11','2026-12-11'],'').sum.sew.in,d.call('stcOutput',[P],null,'').sum.sew.in]),J([[['PO-1',60,25,1,21]],25,0,60]));
  }

  s.section('for QC');
  s.eq('what stitching sent, damaged ones included',J([d.call('stcSentWords',R),d.call('stcSentWords',A)]),'["sent 7 pieces, 1 of them damaged",""]');
  return s;
};

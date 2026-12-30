/* tests/stitch-core.test.js: the counting rules of Stitching (js/stitch-core.js): what can come, what is being sewn, what is short, in which list a PO is, what is refused and what is asked.
   Logic only: the saves are in tests/stitch-save.test.js, the screen in tests/ph-mod-stitching.test.js. */
'use strict';
const {suite}=require('./harness');
const {kit,live,pass,back,ev,T,DAY,J}=require('./stitch-kit');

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
    const X=Object.assign({},W,{stitch:[ev('in','sew',{S:50,M:50}),ev('out','sew',{S:50,M:50})]}),x=st(X,'sew',T2(100));
    s.eq('20 pieces lie between two vendors: said, and the PO is not done',J([x.come.wait.map(w=>[w.kind,w.left,w.n]),x.list]),'[[["printing",0,20]],"here"]');
    s.eq('all of it went on: done',J((y=>[y.come.wait,y.list])(st(Object.assign({},W,{stitch:[ev('in','sew',{S:60,M:60}),ev('out','sew',{S:60,M:60})]}),'sew',T2(120)))),'[[],"done"]');
    s.eq('the first vendor got less than the cut',J(st(V,'sew',[pass('P','PO-2','Printing',{totalUnits:90,returnedQty:90,expectReturn:false})]).come.wait.map(w=>[w.kind,w.n])),'[["printing",30]]');
    s.eq('lost at the first vendor: nobody waits for those',J(st(W,'sew',[pass('E','PO-3','Embroidery',back(100)),pass('P','PO-3','Printing',Object.assign(back(),{totalUnits:100,returnedQty:100}))]).come.wait),'[]');
  }

  s.section('part deliveries, more than came, short, damaged');
  const got=(...l)=>live('PO-5',{stitch:l});
  s.eq('a part received: the rest is short at once',nums(got(ev('in','sew',{S:60}))),'120 60 0 0 60 60 here');
  s.eq('two receipts add up',nums(got(ev('in','sew',{S:60}),ev('in','sew',{M:58}))),'120 118 0 0 118 2 here');
  s.eq('two batches and damaged ones',nums(got(ev('in','sew',{S:60,M:60}),ev('out','sew',{S:40},{bad:{}}),ev('out','sew',{S:18,M:20},{bad:{S:2}}))),'120 120 78 2 40 0 here');
  s.eq('all came and all is finished: done',nums(got(ev('in','sew',{S:60,M:60}),ev('out','sew',{S:60,M:59},{bad:{M:1}}))),'120 120 119 1 0 0 done');
  s.eq('finished but short: it stays, so the difference is seen',nums(got(ev('in','sew',{S:60,M:58}),ev('out','sew',{S:60,M:58}))),'120 118 118 0 0 2 here');
  s.eq('more than came, said twice: shown',J([st(got(ev('in','sew',{S:60,M:63},{extra:true}))).over,st(got(ev('in','sew',{S:60,M:63},{extra:true}))).short]),'[3,0]');

  s.section('garment dye: the same PO again for labels');
  const G=live('PO-6',DYE),dye=x=>pass('G9','PO-6','Garment dye',Object.assign({dest:'Febknit'},x));
  s.eq('the lots',J([d.call('stcLots',live('PO-1')),d.call('stcLots',G)]),'[["sew"],["sew","labels"]]');
  s.eq('before the dye: it is not in Labels',nums(G,'labels'),'0 0 0 0 0 0 ');
  s.eq('at the dyer: coming',nums(G,'labels',[dye()]),'0 0 0 0 0 0 coming');
  s.eq('back from the dyer: here, on its own count',nums(Object.assign({},G,{stitch:[ev('in','sew',{S:60,M:60}),ev('out','sew',{S:60,M:60})]}),'labels',[dye(back(118))]),'118 0 0 0 0 0 here');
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
  s.eq('which one opens: labels when they are here and the sewing is done',J([d.call('stcLotNow',G,[]),d.call('stcLotNow',Object.assign({},G,{stitch:[ev('in','sew',{S:60,M:60}),ev('out','sew',{S:60,M:60})]}),[dye(back())])]),'["sew","labels"]');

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
  const R=live('PO-1',{stitch:[ev('in','sew',{S:10,M:10},{id:'i1'}),ev('out','sew',{S:6},{id:'o1',bad:{S:1}})]});
  s.eq('what is being sewn, finished and damaged together, not one more',J([judge(R,{what:'out',sizes:{S:2,M:10},bad:{S:1}}),judge(R,{what:'out',sizes:{S:3},bad:{S:1}}),judge(R,{what:'out',sizes:{},bad:{M:11}})]),'["ok","refused stc.no_more","refused stc.no_more"]');
  s.eq('it says how many',J(d.call('stcJudge',R,{what:'out',lot:'sew',sizes:{S:4}},[]).p),'{"size":"S","n":3}');
  s.eq('only damaged ones',judge(R,{what:'out',sizes:{},bad:{M:1}}),'ok');
  s.eq('a size that was never received',judge(R,{what:'out',sizes:{XL:1}}),'refused stc.no_more');

  s.section('stop, go on, take back');
  s.eq('a stop needs a reason; going on does not',J([judge(A,{what:'stop'}),judge(A,{what:'stop',why:'machine'}),judge(A,{what:'go'})]),'["refused stc.no_why","ok","ok"]');
  const stopped=live('PO-1',{stitch:[ev('stop','sew',null,{why:'power'})]});
  s.eq('stopped, then going on',J([st(stopped).stop.why,st(Object.assign({},stopped,{stitch:stopped.stitch.concat(ev('go','sew'))})).stop]),'["power",null]');
  s.eq('a finished batch can be taken back, with a reason',J([judge(R,{what:'undo',undo:'o1',why:'wrong PO'}),judge(R,{what:'undo',undo:'o1',why:''})]),'["ok","refused stc.no_why"]');
  s.eq('a receipt cannot, while its pieces are finished',judge(R,{what:'undo',undo:'i1',why:'x'}),'refused stc.no_undo_in');
  const undone=Object.assign({},R,{stitch:R.stitch.concat(ev('undo','sew',null,{undo:'o1',why:'x'}))});
  s.eq('taken back: it counts no more, and then the receipt can go too; not twice',J([nums(undone),judge(undone,{what:'undo',undo:'i1',why:'x'}),judge(undone,{what:'undo',undo:'o1',why:'x'})]),'["120 20 0 0 20 100 here","ok","refused stc.no_undo"]');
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
    const P=live('PO-1',{stitch:[ev('in','sew',{S:60},{day:'2026-12-10',id:'x1'}),ev('out','sew',{S:20},{day:'2026-12-11',bad:{S:1}}),ev('out','sew',{S:5},{day:'2026-12-12',id:'x2'}),ev('undo','sew',null,{undo:'x2',why:'x',day:'2026-12-12'})]});
    const o=d.call('stcOutput',[P,live('PO-9')],'2026-12-10','2026-12-12','');
    s.eq('each day, the newest first; what was taken back is not there',J(o.days),J([{in:0,out:20,bad:1,day:'2026-12-11',lot:'sew'},{in:60,out:0,bad:0,day:'2026-12-10',lot:'sew'}]));
    s.eq('by PO, the sum, and both end days count',J([o.pos.map(x=>[x.po.id,x.in,x.out,x.bad]),o.sum.sew.out,d.call('stcOutput',[P],'2026-12-11','2026-12-11','').sum.sew.in]),J([[['PO-1',60,20,1]],20,0]));
  }

  s.section('for QC');
  s.eq('what stitching sent, damaged ones included',J([d.call('stcSentWords',R),d.call('stcSentWords',A)]),'["sent 7 pieces, 1 of them damaged",""]');
  return s;
};

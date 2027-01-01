/* tests/qc-steps.test.js: js/qc-steps.js. First the pure rules, then the REAL writers (qcsSave, qcsSaveBack, qcsAddLate, phQcAddLot with a batch, vgpMake, window.qcRecord, gpCloseShort) over the
   shared in-memory Firestore, with several people on one PO. Proves logic only, never the live rules (tests/rules-emulator-qc-dye.js does those). */
'use strict';
const {suite}=require('./harness');
const Q=require('../js/qc-steps.js');
const {world,person,PO,DAY,CLOCK,J}=require('./qc-dye-kit');
const T=Date.UTC(2026,11,20,5,0,0);
const out=(id,sizes,at,x)=>Object.assign({id,what:'out',lot:'sew',sizes,at,byName:'Raees'},x||{});
const rec=(id,size,qty,x)=>Object.assign({receiptId:id,size,qty,ts:new Date(T-DAY).toISOString()},x||{});
const po=x=>Object.assign({id:'PO-1',flow:2,poStatus:'in_production',currentStage:'qc',cutQty:{S:10,M:10},work:{dye:{vendor:'Febknit'}}},x||{});
const gp=x=>Object.assign({id:'GP-1',poId:'PO-1',ts:T-2*DAY,gpType:'garments',gpReason:'process',purpose:'Garment dye',dest:'Febknit',expectReturn:true,items:[{size:'S',units:10},{size:'M',units:10}],totalUnits:20},x||{});
const e=(what,x)=>Object.assign({id:'QF-'+what,what,at:T,by:'haris',byName:'Haris'},x);
const full={packingReceipts:[rec('R1','S',10),rec('R1','M',10)]};

module.exports=async function(){
  const s=suite('qc-steps'),step=(p,l,now)=>Q.qcsDye(p,l||[],now||T).step;

  s.section('stitching batches and what QC counted');
  {
    const p=po({stitch:[out('A',{S:10},T-DAY),out('B',{M:8},T-DAY,{bad:{M:2}}),out('C',{M:1},T-DAY),{id:'u',what:'undo',undo:'C'},out('D',{S:3},T,{lot:'labels'})],packingReceipts:[rec('R1','S',10),rec('R2','M',9)],qcLog:[e('batch',{id:'1',lotId:'R1',stitchIds:['A']}),e('batch',{id:'2',lotId:'R2',stitchIds:['B']})]});
    const b=Q.qcsBatches(p);
    s.eq('taken-back and label batches are not listed; damaged pieces are part of the batch',J(b.map(x=>[x.id,x.total,x.linked,x.diff])),J([['A',10,true,0],['B',10,true,-1]]));
    s.eq('the difference is named by size',J(b[1].sizes),'{"M":-1}');
    s.eq('one piece short',Q.qcsHandover(p).short,1);
    s.eq('a piece found later settles it',Q.qcsHandover(Object.assign({},p,{packingReceipts:p.packingReceipts.concat(rec('R3','M',1))})).short,0);
    const v=Object.assign({},p,{packingReceipts:p.packingReceipts.concat(rec('V','M',-9,{voidOf:'R2'}))});
    s.eq('a cancelled receipt opens the batch again',J([Q.qcsBatches(v)[1].linked,Q.qcsHandover(v).open.length]),'[false,1]');
    s.eq('two batches counted together: one difference for both',J(Q.qcsBatches(po({stitch:[out('A',{S:5},T),out('B',{S:5},T)],packingReceipts:[rec('R1','S',9)],qcLog:[e('batch',{lotId:'R1',stitchIds:['A','B']})]})).map(x=>[x.diff,x.with.length])),'[[-1,2],[-1,2]]');
    s.ok('the same batch twice is refused, and it says who',/^Haris counted this batch already/.test(Q.qcsCheck(p,e('batch',{id:'9',lotId:'R1',stitchIds:['A']}),[],T)));
  }

  s.section('the ten steps');
  {
    s.eq('draft, cut, counting',J([step(po({cutQty:null,poStatus:'reserved'})),step(po()),step(po({packingReceipts:[rec('R','S',4)]}))]),'[1,2,3]');
    s.eq('the lot is full',step(po(full)),5);
    s.eq('at the dyer, then part back, then all back',J([step(po(full),[gp()]),step(po(Object.assign({qcLog:[e('dyeback',{passId:'GP-1',good:{S:5}})]},full)),[gp({returnedQty:5})]),step(po(Object.assign({qcLog:[e('dyeback',{passId:'GP-1',good:{S:10,M:10}})]},full)),[gp({returnedQty:20,expectReturn:false,returnStatus:'Complete'})])]),'[6,7,8]');
    s.eq('a return written on the pass without a count: count it first',step(po(full),[gp({returnedQty:20,expectReturn:false,returnStatus:'Complete'})]),7);
    const done=[e('dyeback',{passId:'GP-1',good:{S:10,M:9},bad:{M:1}}),e('route',{to:'labels'})],all=[gp({returnedQty:20,expectReturn:false,returnStatus:'Complete'})];
    s.eq('given on, then counted again',J([step(po(Object.assign({qcLog:done},full)),all),step(po(Object.assign({qcLog:done.concat(e('after',{sizes:{S:10,M:9}}))},full)),all)]),'[9,10]');
    s.eq('a dye that went out before the app made passes',J([step(po(Object.assign({jobsBefore:{dye:{was:'out'}}},full)))]),'[6]');
    s.ok('no garment dye, an old-style PO, no PO: nothing',Q.qcsDye(po({work:{}}),[],T)===null&&Q.qcsDye(po({flow:undefined}),[],T)===null&&Q.qcsDye(null)===null);
  }

  s.section('the clocks');
  {
    const p=d=>po({packingReceipts:[rec('R','S',10),rec('R','M',8)],stitch:[out('A',{S:10,M:8},T-d*DAY,{bad:{M:2}}),out('B',{},T,{bad:{M:0}})]}),w=d=>Q.qcsDye(p(d),[],T);
    s.eq('it may go forward from the third day after the last good piece, not before',J([w(2).wait.over,w(3).wait.over,w(3).step]),'[false,true,4]');
    s.ok('pieces still at stitching: no wait has begun',!Q.qcsDye(po({packingReceipts:[rec('R','S',10)],stitch:[out('A',{S:10},T-9*DAY)]}),[],T).wait.over);
    s.eq('at the dyer: 4 days are normal, 10 is the end',J([4,5,10,11].map(n=>Q.qcsDye(po(full),[gp({ts:T-n*DAY})],T).late)),'["","due","due","late"]');
    s.eq('all back: no clock',Q.qcsDye(po(full),[gp({ts:T-30*DAY,returnedQty:20,expectReturn:false,returnStatus:'Complete'})],T).late,'');
  }

  s.section('what may be passed');
  {
    const p=po(Object.assign({qcLog:[e('after',{sizes:{S:6}})],qcDispositions:[{id:'a',size:'S',kind:'passed',qty:4},{id:'b',size:'S',kind:'rafu',qty:1},{id:'c',size:'S',kind:'rework_to_barcode',qty:1,src:'b'}]},full));
    s.eq('the count after the dye, less what passed and what was repaired and passed',J([Q.qcsPassRoom(p,'S'),Q.qcsPassRoom(p,'M')]),'[1,0]');
    s.ok('one more passes, two do not, none of a size not counted',Q.qcsPassStop(p,'S',1)===''&&/Only 1 piece of size S/.test(Q.qcsPassStop(p,'S',2))&&/No piece of size M/.test(Q.qcsPassStop(p,'M',1)));
    s.ok('no limit without a garment dye, and on an old-style PO',Q.qcsPassStop(po({work:{printing:true}}),'S',99)===''&&Q.qcsPassStop({id:'x',work:{dye:true}},'S',99)==='');
  }

  s.section('repairs: twice at most');
  {
    const row=(id,kind,qty,x)=>Object.assign({id,size:'S',kind,qty},x||{}),again=(src,qty)=>e('again',{id:'g'+src+qty,src,size:'S',qty});
    const r=(rows,l)=>Q.qcsRepairs(po({qcDispositions:rows,qcLog:l||[]}));
    s.eq('the first repair: all may go again',J(r([row('a','rafu',5)]).map(g=>[g.open,g.more,g.round])),'[[5,5,1]]');
    s.eq('three went again: two are left that may',J(r([row('a','rafu',5)],[again('a',3)]).map(g=>[g.open,g.second,g.more])),'[[5,3,2]]');
    s.eq('all in the second repair: no third',J(r([row('a','rafu',5)],[again('a',5)]).map(g=>[g.more,g.round])),'[[0,2]]');
    s.eq('one fixed in the first repair: four may still go again',J(r([row('a','rafu',5),row('x','rework_to_barcode',1,{src:'a'})]).map(g=>[g.open,g.more])),'[[4,4]]');
    s.eq('a result row with round:2 is taken off the second repair (rows of js/qc-bstock.js)',J(r([row('a','rafu',5),row('x','rework_to_barcode',2,{src:'a',round:2})],[again('a',3)]).map(g=>[g.open,g.second,g.more])),'[[3,1,2]]');
    s.eq('an old result without a group is taken off the oldest',J(r([row('a','rafu',2),row('b','washing',2),row('x','rework_to_bstock',3)]).map(g=>g.open)),'[0,1]');
    s.ok('the check says so',/at most twice/.test(Q.qcsCheck(po({qcDispositions:[row('a','rafu',5)],qcLog:[again('a',5)]}),e('again',{id:'n',src:'a',size:'S',qty:1}),[],T)));
  }

  s.section('lost at a vendor after QC counted: off the waiting count, a size only when it is certain');
  {
    const shut=x=>gp(Object.assign({expectReturn:false,closedShort:true},x)),L=(l,a,x)=>{const r=Q.qcsLost(po(Object.assign({},full,{qcLog:l},x)),a);return[r.n,r.sizes,r.open];};
    s.eq('QC counted all that came back by size: the missing sizes are known',J(L([e('dyeback',{passId:'GP-1',good:{S:9,M:7},bad:{M:1}})],[shut({returnedQty:17})])),'[3,{"S":1,"M":2},0]');
    s.eq('some were written back without sizes: a total, no size',J(L([e('dyeback',{passId:'GP-1',good:{S:9}})],[shut({returnedQty:17})])),'[3,{},3]');
    s.eq('a count that was taken back does not name sizes',J(L([e('dyeback',{id:'q',passId:'GP-1',good:{S:9,M:8}}),e('undo',{undo:'q'})],[shut({returnedQty:17})])),'[3,{},3]');
    s.eq('nothing came back: everything on the pass',J(L([],[shut({returnedQty:0})])),'[20,{"S":10,"M":10},0]');
    s.eq('still open, a job before QC, an old-style PO: nothing',J([L([],[gp({returnedQty:5})]),L([],[shut({purpose:'Printing',returnedQty:5})],{work:{printing:true},jobs:[{kind:'printing',vendor:'X'}]}),L([],[shut({returnedQty:5})],{flow:undefined})]),'[[0,{},0],[0,{},0],[0,{},0]]');
  }

  s.section('short, and fewer than on Shopify');
  {
    s.eq('short at the dye lot: cut less what went and less B-stock',Q.qcsShort(po(full),[gp({items:[{size:'S',units:10},{size:'M',units:8}],totalUnits:18})],T),2);
    s.eq('settled when the PO is closed; an old-style PO has none',J([Q.qcsShort(po(Object.assign({},full,{currentStage:'completed'})),[gp({totalUnits:18})],T),Q.qcsShort({id:'x',cutQty:{S:9}},[],T)]),'[0,0]');
    const o=x=>po(Object.assign({oversell:true,qty:20,work:{},currentStage:'completed',qcDispositions:[{id:'a',size:'S',kind:'passed',qty:10},{id:'b',size:'M',kind:'passed',qty:7},{id:'c',size:'M',kind:'bstock',qty:3}]},full,x||{}));
    s.eq('an oversell PO with 17 of 20 passed',J(Q.qcsFewer(o(),[])),'{"ordered":20,"passed":17,"fewer":3}');
    s.ok('not before all of it is sorted, not while a repair is open, never without oversell',Q.qcsFewer(o({qcDispositions:[{id:'a',size:'S',kind:'passed',qty:10}]}),[])===null&&Q.qcsFewer(o({qcDispositions:[{id:'a',size:'S',kind:'passed',qty:10},{id:'b',size:'M',kind:'rafu',qty:10}]}),[])===null&&Q.qcsFewer(o({oversell:false}),[])===null);
  }

  s.section('a dye PO from the count to ready for barcode, in parts, with a wrong shade, a late piece and a shortfall');
  {
    const S=world(),h=await person(S,'haris'),f=await person(S,'faizan'),m=await person(S,'mustafa');
    const sync=()=>Promise.all([h.sync(),f.sync(),m.sync()]),log=()=>S.get('pos/'+PO).qcLog||[];
    let r=await h.lot({S:80,M:20},['ST-1']);await sync();
    s.ok('the count of a batch and its link are one save',r.ok&&log().length===1&&log()[0].lotId===r.lotId&&S.log.some(l=>l.paths.includes('po_qc_lots/'+r.lotId)&&l.paths.includes('pos/'+PO)));
    r=await f.lot({S:80,M:20},['ST-1']);
    s.ok('a second person cannot count the same batch: no receipt either',!r.ok&&/Haris counted this batch already/.test(r.error)&&S.colKeys('po_qc_lots').length===1,J(r));
    r=await f.lot({M:59,L:40},['ST-2']);await sync();
    s.eq('one piece of the second batch is not there',J([r.ok,h.dye().hand.short,h.dye().step]),'[true,1,3]');
    r=await h.dispose(PO,'S',{passed:5});s.ok('nothing passes before the dye',!r.ok&&/garment dye PO/.test(r.msg),r.msg);
    r=await h.dispose(PO,'S',{rafu:2});s.ok('a repair can be saved before the dye',r.ok,r.msg);await sync();
    const g=h.dye().reps[0];r=await h.save({what:'mended',src:g.id,size:'S',qty:1});await sync();
    s.ok('one repaired piece joins the lot, one still waits',r.ok&&h.dye().have.S===79&&h.dye().repair.S===1);
    r=await h.save({what:'lotdone',have:190,want:200,why:'one is lost'});s.ok('marked complete on an old count: refused',!r.ok&&/count changed/.test(r.error));
    r=await h.save({what:'lotdone',have:198,want:200,why:'one is lost'});await sync();s.eq('marked complete, 2 short',J([r.ok,h.dye().step,h.dye().short]),'[true,5,2]');
    r=await h.makePass({S:'79',M:'79',L:'40'});await sync();const id=r.pass&&r.pass.id;
    s.ok('one gate pass to the dyer',r.ok&&r.pass.dest==='Febknit'&&r.pass.totalUnits===198&&h.dye().step===6,J(r).slice(0,300));
    s.eq('short beside the PO: what did not go',h.app.run('qcsShort(allPOs.find(p=>p.id==="'+PO+'"),allPasses,Date.now())'),2);
    r=await h.go('qcsAddLate('+J(PO)+',allPasses[0],{S:1},"Repaired late",qcsNewId())');
    s.ok('a late piece by QC goes to the managers as a request; the pass and the list stay',r.ok&&r.asked&&S.get('gatepasses/'+id).totalUnits===198&&!log().some(x=>x.what==='late')&&S.colKeys('gatepass_edit_requests').length===1,J(r));
    const n=S.log.length;r=await m.go('qcsAddLate('+J(PO)+',allPasses[0],{S:1},"Repaired late",qcsNewId())');await sync();
    const last=log().slice(-1)[0];
    s.ok('by a manager: the same pass, 198 before, 199 now, in one save with the line on the PO',r.ok&&S.get('gatepasses/'+id).totalUnits===199&&S.colKeys('gatepasses').length===1&&last.what==='late'&&last.from===198&&last.to===199&&S.log.slice(n).some(l=>l.paths.includes('gatepasses/'+id)&&l.paths.includes('pos/'+PO)),J(r));
    const ch=S.get('gatepasses/'+id).log.slice(-1)[0].changes.find(c=>c.f==='items');s.ok('the log of the pass shows before and after',!!ch&&/198|S/.test(J(ch.from))&&J(ch.from)!==J(ch.to),J(ch));
    const k=S.log.length;r=await h.back({passId:id,good:{S:70,M:60},bad:{M:1},shade:{L:5},faults:[{f:'Hole',n:1}]});await sync();
    s.ok('part back: one return and the count by size in one save',r.ok&&S.colKeys('returns').length===1&&S.get('gatepasses/'+id).returnedQty===131&&S.log.slice(k).some(l=>l.paths.some(p=>p.startsWith('returns/'))&&l.paths.includes('pos/'+PO)&&l.paths.includes('gatepasses/'+id)),J(r).slice(0,300));
    s.eq('the wrong shade stays at the dyer on the same pass',J([h.dye().out,h.dye().shadeN,S.get('gatepasses/'+id).expectReturn]),'[68,5,true]');
    r=await h.back({passId:id,good:{S:20}});s.ok('more of a size than can come is refused, nothing written',!r.ok&&/Size S: only 10/.test(r.error)&&S.colKeys('returns').length===1,r.error);
    r=await h.save({what:'route',to:'labels'});await sync();s.ok('the pieces that are back may go on while the rest is out',r.ok&&h.dye().step===7);
    r=await h.save({what:'after',sizes:{S:70}});await sync();
    r=await h.dispose(PO,'S',{passed:70});s.ok('70 counted again: 70 pass',r.ok,r.msg);await sync();
    r=await h.dispose(PO,'S',{passed:1});s.ok('the next one does not',!r.ok&&/garment dye PO/.test(r.msg),r.msg);
    r=await h.save({what:'undo',undo:log().find(x=>x.what==='after').id,why:'wrong count'});s.ok('a count that was used cannot be taken back',!r.ok&&/passed already/.test(r.error));
    r=await h.back({passId:id,good:{S:10,M:17,L:39}});await sync();s.ok('the wrong shade comes back good; two did not come',r.ok&&h.dye().out===2,J(h.dye().out));
    r=await h.save({what:'miss',passId:id,qty:2});await sync();s.ok('QC says 2 are missing',r.ok&&h.dye().miss.qty===2);
    r=await m.go('window.gpCloseShort('+J(id)+',"lost at the dyer",{damaged:"",missing:"2"})');await sync();
    s.ok('a manager closes the pass short: nobody waits any more',r&&r.ok&&h.dye().out===0&&h.dye().lost===2&&h.dye().step===9,J(r)+h.dye().step);
    r=await h.save({what:'after',sizes:{S:10,M:77,L:39}});await sync();s.eq('everything counted again: ready to be sorted',J([r.ok,h.dye().step,h.dye().afterN]),'[true,10,196]');
    for(const [z,q] of [['S',{passed:8}],['M',{passed:77,bstock:1}],['L',{passed:39}]]){r=await h.dispose(PO,z,q);s.ok('sorted '+z,r.ok,r.msg);await h.sync();}
    r=await h.rework(PO,'S',2,'barcode');s.ok('the two repaired pieces are passed too',r.ok,r.msg);await h.sync();
    s.eq('ready for the barcode: 70+8+2, 77, 39',h.dye().readyN,196);
    s.ok('the list only grew: every entry has who, when and its own id',log().every(x=>x.id&&x.by&&x.byName&&x.at&&x.day)&&new Set(log().map(x=>x.id)).size===log().length);
    s.ok('no number of the money kind on any entry',!/cost|rate|price|amount/i.test(J(log())));
  }

  s.section('double press, two people at once, a lost answer, no internet, the test login');
  {
    const S=world(),h=await person(S,'haris'),f=await person(S,'faizan'),q=await person(S,'claude'),L=()=>S.get('pos/'+PO).qcLog||[];
    const id=h.id(),d=await Promise.all([1,2].map(()=>h.go('phQcAddLot('+J(PO)+',{sizes:{S:80,M:20}},{expectedRev:0,batch:{id:'+J(id)+',stitchIds:["ST-1"]}})')));
    s.ok('two presses on "save the count": one receipt, one line',d.filter(x=>x.ok).length>=1&&S.colKeys('po_qc_lots').length===1&&L().length===1,J(d.map(x=>x.ok||x.error)));
    await h.lot({M:60,L:40},['ST-2']);await Promise.all([h.sync(),f.sync(),q.sync()]);
    const gp1=await Promise.all([h.makePass({S:'80',M:'80',L:'40'}),f.makePass({S:'80',M:'80',L:'40'})]);
    s.ok('two people make the pass at once: one pass',gp1.filter(x=>x.ok).length===1&&S.colKeys('gatepasses').length===1,J(gp1.map(x=>x.error||'ok')));
    await Promise.all([h.sync(),f.sync(),q.sync()]);const pid=S.colKeys('gatepasses')[0].split('/')[1],e1={id:h.id(),passId:pid,good:{S:50}};
    const two=await Promise.all([h.back(e1),h.back(e1)]),again=await h.back(e1);
    s.ok('two presses on what came back: one return of 50, one line; a third press later says it is saved',S.colKeys('returns').length===1&&S.get('gatepasses/'+pid).returnedQty===50&&L().filter(x=>x.what==='dyeback').length===1&&again.ok&&again.already===true,J(two.map(x=>x.error||'ok'))+J(again).slice(0,120));
    const both=await Promise.all([h.back({passId:pid,good:{S:20}}),f.back({passId:pid,good:{S:20}})]);
    s.ok('two people count the last 30 of a size as 20 and 20 at once: one is refused, nothing is counted twice',both.filter(x=>x.ok).length===1&&S.get('gatepasses/'+pid).returnedQty===70&&S.colKeys('returns').length===2,J(both.map(x=>x.error||'ok')));
    const mix=await Promise.all([h.back({passId:pid,good:{M:30}}),f.back({passId:pid,good:{L:30}})]);
    const n=L().filter(x=>x.what==='dyeback').reduce((a,x)=>a+x.back,0);
    s.ok('different sizes at once: what the pass says and what the lines say agree',S.get('gatepasses/'+pid).returnedQty===n&&n===70+30*mix.filter(x=>x.ok).length,n+' '+J(mix.map(x=>x.error||'ok')));
    const c0=S.commits;h.offline(true);let r=await h.back({passId:pid,good:{M:1}});s.ok('no internet: refused at once, nothing waits on the device',!r.ok&&r.code==='offline'&&S.commits===c0&&!(h.fsst.parked>0));
    r=await h.save({what:'route',to:'labels'});s.ok('the same for every entry',!r.ok&&r.code==='offline');h.offline(false);
    for(const x of ['save','back']){r=await q[x](x==='save'?{what:'route',to:'labels'}:{passId:pid,good:{M:1}});s.ok('the test login is refused: '+x,!r.ok&&r.code==='forbidden');}
    r=await q.go('qcsAddLate('+J(PO)+',allPasses[0],{S:1},"Late piece",qcsNewId())');s.ok('the test login is refused: a late piece',!r.ok&&S.commits===c0);
    const p2=S.get('pos/'+PO);S.hooks.beforeCommit=async()=>{S.put('pos/'+PO,Object.assign({},p2,{qcLog:p2.qcLog.concat({id:'QF-other',what:'route',to:'labels',at:1,by:'faizan'})}));};
    r=await h.save({what:'after',sizes:{S:10}});
    s.ok('an entry of somebody else between the read and the save is kept',r.ok&&L().some(x=>x.id==='QF-other')&&L().some(x=>x.what==='after'));
    r=await h.save({what:'route',to:'labels'});s.ok('and one that is said already is refused on the live PO',!r.ok&&/already/.test(r.error));
  }

  s.section('a PO without garment dye, and an old-style PO, are as before');
  {
    const S=world({work:{printing:true},jobs:[]}),h=await person(S,'haris');await h.lot({S:80,M:20});await h.sync();
    let r=await h.dispose(PO,'S',{passed:80});s.ok('new style without dye: passes at once',r.ok,r.msg);
    s.ok('no qcLog is written by a count without a batch',S.get('pos/'+PO).qcLog===undefined);
    r=await h.save({what:'after',sizes:{S:1}});s.ok('a dye entry on it is refused',!r.ok&&/no garment dye/.test(r.error));
    const O=world({flow:undefined,cutEntry:undefined,packingReceipts:[{receiptId:'R',size:'S',qty:20,ts:'2026-12-16T00:00:00Z'}]}),o=await person(O,'haris');
    const b=J(O.get('pos/'+PO));r=await o.save({what:'route',to:'labels'});s.ok('an old-style PO takes no entry',!r.ok&&J(O.get('pos/'+PO))===b);
    r=await o.dispose(PO,'S',{passed:20});s.ok('and its pieces pass as always, dye or not',r.ok,r.msg);
  }

  s.section('each guard taken out once: a check must fail');
  {
    const S=world(),bad=await person(S,'haris',{mut:{'js/production.js':[["if(dyeNo)throw _qcRefusal(dyeNo);",""]]}});await bad.lot({S:80,M:20},['ST-1']);await bad.sync();
    s.ok('without the stop in qcRecord a piece would pass before the dye',(await bad.dispose(PO,'S',{passed:5})).ok);
    const S2=world(),b2=await person(S2,'haris',{mut:{'js/gatepass.js':[['if(plan.also)plan.also.writes(tx);','']]}});await b2.lot({S:80,M:80,L:40},['ST-1','ST-2']);const p=await b2.makePass({S:'80',M:'80',L:'40'});await b2.sync();await b2.back({passId:p.pass.id,good:{S:5}}).catch(()=>{});
    s.ok('without the shared save the return would stand alone',S2.colKeys('returns').length===1&&!S2.get('pos/'+PO).qcLog.some(x=>x.what==='dyeback'));
  }
  return s;
};

/* js/qc-bstock.js and its hooks in js/production.js: fault labels, repair rounds (a piece is repaired at most twice), the B-stock dashboard, the old stock check, the carton sheet.
   The writers are the app's own, over the shared in-memory Firestore of tests/qc-m0-fs.js (optimistic transactions: a read that moved runs the callback again); one makeDevice = one person's page.
   Not proved here: the database rules (tests/rules-emulator-qc-bstock.js), a phone, a scanner, a printer. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite,ROOT}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,mkPO,CLOCK,USERS}=require('./qc-m0-kit');
const J=JSON.stringify,read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
USERS.claude=USERS.claude||{uid:'u9',u:'claude',name:'Claude',role:'owner',email:'claude@groovy.op'};
const R=(id,size,kind,qty,o)=>Object.assign({id,dispId:id,size,kind,qty,ts:'2026-12-20T05:00:00.000Z',by:'Haris',u:'haris',at:Date.UTC(2026,11,20,5)},o||{});
const REC=(o)=>[Object.assign({id:'RCV-1',ts:'2026-12-19T05:00:00.000Z',by:'Faizan'},o)];
async function world(po){
  const S=makeStore();S.put('counters/main',{bstock_carton:5});S.put('pos/'+po.id,po);
  const h=makeDevice(S,'haris'),f=makeDevice(S,'faizan');await h.refresh();await f.refresh();
  return{S,h,f,po:()=>S.get('pos/'+po.id)};
}
const P=(o)=>Object.assign(mkPO('PO-404',{S:40,M:40},{name:'Sand Tee',code:'GST404'}),{packingReceipts:[{size:'M',qty:40,ts:'2026-12-19T05:00:00.000Z',by:'Faizan'}]},o||{});
const back=(d,o)=>d._classic('back','window.qcResolveRework("PO-404",null,'+J(Object.assign({size:'M',src:'D1-rafu',round:1},o))+')',o);
const items=(S)=>S.colKeys('bstock_items').map(k=>S.get(k));

module.exports=async function(){
  const s=suite('qc-bstock');
  const S0=makeStore(),a=makeDevice(S0,'haris').app;   // pure functions

  s.section('fault labels: spelling, near matches, the list, the numbers');
  {
    const L=a.run('qcbFaultLabels([],[])');
    s.ok('the starting list has at least 12 labels, no two alike',L.length>=12&&new Set(L.map(x=>a.run('qcbFaultKey('+J(x)+')'))).size===L.length);
    const near=w=>a.run('qcbFaultNear('+J(w)+',qcbFaultLabels([],[]))');
    s.ok('another spelling of a label IS that label',['hole','HOLES',' Hole ','oil-mark','Oil marks','oilmark'].every(w=>near(w).same)&&near('oilmark').same==='Oil mark');
    s.ok('a slip is offered the label',near('Stian').near[0]==='Stain'&&near('Hoel').near[0]==='Hole'&&near('Skiped stich').near[0]==='Skipped stitch'&&near('fault print').near[0]==='Print fault');
    s.ok('part of a label is offered the label',near('oil').near.includes('Oil mark')&&near('zip').near.includes('Zip or button'));
    s.ok('a really new word is offered nothing',J(near('Burn'))===J({same:'',near:[]})&&near('Pocket upside down').near.length===0);
    const used=a.run('qcbFaultLabels('+J([{qcDispositions:[R('x','M','rafu',2,{faults:[{f:'Burn',n:1},{f:'Holes',n:1}]})]}])+','+J([{src:'old',faults:[{f:'Burn',n:1}]},{faults:[{f:'Pocket low',n:1}]}])+')');
    s.eq('a label typed once is offered again, from PO rows and from B-stock rows; "Holes" is not a second Hole',J(used.slice(L.length)),J(['Burn','Pocket low']));
    const C=(l,q)=>a.run('qcbFaultsClean('+J(l)+','+q+')');
    s.eq('faults need not add up to the pieces',J(C([{f:'hole',n:5},{f:'Stain',n:4}],5)),J({faults:[{f:'Hole',n:5},{f:'Stain',n:4}]}));
    s.ok('one label on more pieces than there are is refused',/"Hole" is on 6 pieces, but there are only 5/.test(C([{f:'Hole',n:6}],5).error||''));
    s.ok('two spellings are one label, and count together',/on 6 pieces/.test(C([{f:'Hole',n:3},{f:'holes',n:3}],5).error||''));
    s.ok('no number, a half, a minus: refused',[0,1.5,-2,'x'].every(n=>C([{f:'Hole',n}],5).error));
  }

  s.section('sorting: faults on the rows of a new-style PO only');
  {
    const w=await world(P()),{h}=w;
    h.app.run("_qcbSetFaults('s|PO-404|M|rafu',[{f:'Hole',n:4,auto:true},{f:'Stain',n:1}]);_qcbSetFaults('s|PO-404|M|bstock',[{f:'Burn',n:2}]);");
    const r=await h.dispose('PO-404','M',{passed:10,rafu:5,bstock:2});
    const rows=w.po().qcDispositions;
    s.ok('saved',r.ok,r.msg);
    s.eq('rafu carries its faults; the untouched number follows the pieces (4 -> 5)',J(rows.find(x=>x.kind==='rafu').faults),J([{f:'Hole',n:5},{f:'Stain',n:1}]));
    s.eq('b-stock too',J(rows.find(x=>x.kind==='bstock').faults),J([{f:'Burn',n:2}]));
    s.ok('passed has no such key',!('faults'in rows.find(x=>x.kind==='passed')));
    s.eq('the typed faults are cleared after the save',J(h.app.run('Object.keys(_qcbDr().f)')),'[]');
    h.app.run("_qcbSetFaults('s|PO-404|M|rafu',[{f:'Hole',n:9}]);");
    const bad=await h.dispose('PO-404','M',{rafu:3});
    s.ok('more of one fault than pieces: refused, nothing saved',!bad.ok&&w.po().qcDispositions.length===rows.length,bad.msg);
    const old=mkPO('PO-404',{M:40},{legacy:true});old.packingReceipts=[{size:'M',qty:40}];
    const l=await world(old);l.h.app.run("_qcbSetFaults('s|PO-404|M|rafu',[{f:'Hole',n:1}]);");
    await l.h.dispose('PO-404','M',{passed:10,rafu:5});
    s.eq('an old-style PO: today\'s exact keys',J(Object.keys(l.po().qcDispositions[1])),J(['id','dispId','size','kind','qty','ts','by']));
  }

  s.section('repairs: at most twice, judged on the live PO');
  {
    const base=()=>P({qcDispositions:[R('D1-rafu','M','rafu',10,{dispId:'D1',faults:[{f:'Hole',n:10}]}),R('D1-wash','M','washing',4,{dispId:'D1'})]});
    const w=await world(base()),{h,f}=w,G=()=>h.app.run('qcbRounds('+J(w.po())+',"M")'),g=()=>G().find(x=>x.id==='D1-rafu');
    s.ok('before: 10 out for the first repair',g().first===10&&g().second===0&&g().faults[0].n===10);
    const r=await back(h,{fixed:3,failed:2,again:4,faults:[{f:'Hole',n:2}],opId:'RWR-A'});
    s.ok('one save: 3 fixed, 2 B-stock, 4 again',r.ok,r.msg);
    s.ok('1 left of the first repair, 4 of the second',g().open===5&&g().first===1&&g().second===4,J(g()));
    s.eq('today\'s sums see only the 5 that came back for good',J(h.app.run('qcInReworkBySize('+J(w.po())+')')),J({M:9}));
    const e=w.po().qcLog[0];
    s.eq('the entry in qcLog',J([e.what,e.src,e.size,e.qty,e.by,e.byName,Object.keys(e).sort().join()]),J(['again','D1-rafu','M',4,'haris','Haris','at,by,byName,day,id,qty,size,src,what']));
    s.eq('the B-stock row keeps its fault, its group and its round',J((({kind,qty,from,src,round,faults})=>[kind,qty,from,src,round,faults])(w.po().qcDispositions.find(x=>x.kind==='rework_to_bstock'))),J(['rework_to_bstock',2,'rafu','D1-rafu',1,[{f:'Hole',n:2}]]));
    const n0=J(w.po()),dbl=await back(h,{fixed:3,failed:2,again:4,opId:'RWR-A'});
    s.ok('the same save again (lost answer, second press): already saved, nothing twice',dbl.already&&J(w.po())===n0);
    const third=await back(f,{round:2,again:1});
    s.ok('A THIRD REPAIR IS REFUSED',!third.ok&&/already repaired twice/.test(third.msg)&&J(w.po())===n0,third.msg);
    const sneak=await back(f,{round:1,again:2});
    s.ok('and cannot be reached by calling them first-repair pieces: only 1 is',!sneak.ok&&/Only 1 pcs/.test(sneak.msg)&&/4 are out for their second/.test(sneak.msg),sneak.msg);
    await f.refresh();
    const [x,y]=await Promise.all([back(h,{round:2,fixed:3}),back(f,{round:2,failed:3})]);
    s.ok('two people bring back 3 of the same 4: one saves, one is told',[x,y].filter(z=>z.ok).length===1&&/Only 1 pcs/.test((x.ok?y:x).msg),x.msg+' | '+y.msg);
    const press=await Promise.all([back(h,{round:1,again:1}),back(h,{round:1,again:1})]);
    s.ok('a double press sends one piece again, not two',g().second===2&&g().first===0&&w.po().qcLog.length===2,J([press.map(p=>p.msg),g()]));
    const n1=J(w.po());h.offline(true);const o=await back(h,{round:2,fixed:1});h.offline(false);
    s.ok('no internet: said out loud, nothing saved or queued',!o.ok&&/No connection/.test(o.msg)&&J(w.po())===n1,o.msg);
    s.ok('cleaning has its own rounds',G().find(x=>x.id==='D1-wash').first===4);
  }
  {
    const w=await world(P({qcDispositions:[R('D1-rafu','M','rafu',10,{dispId:'D1'})]})),{h,f}=w,g=()=>h.app.run('qcbRounds('+J(w.po())+',"M")')[0];
    await back(h,{again:4,opId:'RWR-B'});
    s.ok('only "again": no row in qcDispositions',w.po().qcDispositions.length===1&&g().second===4);
    await f.refresh();const no=await f._classic('u','window.qcbAgainUndo("PO-404","RWR-B")');
    s.ok('taking back: not somebody else\'s',!no.ok&&g().second===4,no.msg);
    await back(h,{round:2,fixed:2});await h.refresh();
    const late=await h._classic('u','window.qcbAgainUndo("PO-404","RWR-B")');
    s.ok('nor when some of them came back from the second repair',!late.ok&&/already came back/.test(late.msg),late.msg);
    const v=await world(P({qcDispositions:[R('D1-rafu','M','rafu',10,{dispId:'D1'})]}));
    await back(v.h,{again:4,opId:'RWR-C'});await v.h._classic('u','window.qcbAgainUndo("PO-404","RWR-C")');await v.h._classic('u','window.qcbAgainUndo("PO-404","RWR-C")');
    const q=v.h.app.run('qcbRounds('+J(v.po())+',"M")')[0];
    s.ok('the person, the same day: all are first-repair pieces again; the log keeps both entries, once',q.first===10&&q.second===0&&v.po().qcLog.length===2&&v.po().qcLog[1].undo==='RWR-C',J(v.po().qcLog));
    s.ok('a next-day undo is for the three',v.h.app.run('qcbMayUndo({by:"haris",day:"2026-12-16"},"haris",Date.UTC(2026,11,17,5))')===false&&v.h.app.run('qcbMayUndo({by:"haris",day:"2026-12-16"},"mustafa",Date.UTC(2026,11,17,5))')===true);
  }
  {
    // an older page resolves without a round: it is taken off the first repair, so nobody gains a third one
    const rows=[R('D1-rafu','M','rafu',10,{dispId:'D1'}),R('RW1','M','rework_to_barcode',7,{src:'D1-rafu',from:'rafu'})],log=[{id:'a',what:'again',src:'D1-rafu',size:'M',qty:4}];
    const q=a.run('qcbRounds('+J({flow:2,qcDispositions:rows,qcLog:log})+',"M")')[0];
    s.ok('a return without a round counts against the first repair, then the second',q.open===3&&q.first===0&&q.second===3,J(q));
    const v=a.run('qcbRounds('+J({flow:2,qcDispositions:[rows[0],R('QCV','M','rafu',-10,{src:'D1-rafu',voidOf:'D1'})],qcLog:log})+')');
    s.eq('a cancelled sorting leaves no group, whatever the log says',J(v),'[]');
    s.eq('another size of the log does not count',a.run('qcbRounds('+J({flow:2,qcDispositions:[rows[0]],qcLog:[Object.assign({},log[0],{size:'S'})]})+',"M")')[0].second,0);
  }

  s.section('boxing: the faults go along, each counted once');
  {
    const w=await world(P({qcDispositions:[R('D1-b','M','bstock',10,{faults:[{f:'Hole',n:3},{f:'Stain',n:8}]})]})),{h,S}=w;
    const wait=()=>h.app.run('qcbWaiting('+J(w.po())+','+J(items(S))+')');
    await h.box('PO-404','M',4);const it=items(S)[0];
    s.eq('4 pieces take at most 4 of each fault',J(it.faults),J([{f:'Hole',n:3},{f:'Stain',n:4}]));
    s.eq('6 wait with what is left',J(wait().map(x=>[x.size,x.qty,x.faults])),J([['M',6,[{f:'Stain',n:4}]]]));
    h.app.run("_qcbSetFaults('x|PO-404|M',[{f:'Oil mark',n:2}]);");await h.box('PO-404','M',6,it.cartonId);
    s.ok('faults corrected by hand are what is saved',J(items(S).find(x=>x.qty===6).faults)===J([{f:'Oil mark',n:2}])&&wait().length===0,J(items(S)));
    const l=await world(Object.assign(mkPO('PO-404',{M:40},{legacy:true}),{qcDispositions:[{id:'q',size:'M',kind:'bstock',qty:5,ts:'2026-12-01T05:00:00.000Z',by:'Haris'}]}));
    await l.h.box('PO-404','M',5);
    s.ok('an old-style PO\'s line has no new key',items(l.S).length===1&&!('faults'in items(l.S)[0])&&!('src'in items(l.S)[0]));
  }

  s.section('old stock: what was scanned');
  {
    const arts=J({GST088:'Orbit Tee Black',GST089:'Orbit Tee White',GBH010:'Copper Hoodie','GX-12':'Odd code'}),p=t=>a.run('qcbOldParse('+J(t)+','+arts+')');
    s.eq('the barcode of a piece',J(p('GST088-M')),J({code:'GST088',name:'Orbit Tee Black',size:'M',known:true}));
    s.ok('small letters, spaces, a scanner\'s wrapping, XXL',p('gst088 - m').size==='M'&&p(']C0GST088-L\r').size==='L'&&p('GST088-XXL').size==='2XL'&&p('GST088 s').size==='S'&&p('GST088-32').size==='32');
    s.ok('only the code: the size is still to pick',p('GST088').code==='GST088'&&p('GST088').size==='');
    s.ok('a code with a dash in it',p('GX-12').code==='GX-12'&&p('GX-12-M').size==='M');
    s.ok('a name: one hit is taken, more are offered',p('copper hoodie L').code==='GBH010'&&p('copper hoodie L').size==='L'&&p('orbit tee').choices.length===2);
    s.ok('a code nobody knows is taken and marked; nonsense is not',p('GZZ777-M').known===false&&/No article/.test(p('something else').error));
  }

  s.section('old stock: check, repair, boxes, undo');
  {
    const w=await world(P()),{h,f,S}=w,day=h.app.run('_qcbDay(Date.now())');
    const fill=(d,o)=>d.app.run('Object.assign(_qcbDr(),{old:'+J(Object.assign({code:'GST088',name:'Orbit Tee',size:'M',qty:'1'},o))+'});_qcbKeep();1');
    const save=(d,o,fl)=>{fill(d,o);if(fl)d.app.run('_qcbSetFaults("o",'+J(fl)+')');return d._classic('old','window.qcbOldSave()');};
    const sums=()=>h.app.run('qcbOldSums('+J(items(S))+','+J(day)+')');
    s.ok('nothing picked: refused in words',!(await save(h,{result:''})).ok&&items(S).length===0);
    const g=await save(h,{result:'good',qty:'3'});
    const doc0=items(S)[0];
    s.ok('good: saved',g.ok,g.msg);
    s.eq('the record of a good piece, key by key',J(Object.keys(doc0)),J(['id','src','result','article','productCode','poName','size','qty','day','at','u','assignedBy','assignedAt','ts','transferred']));
    s.ok('there is no poId and nothing in Shopify is written',!('poId'in doc0)&&S.log.every(c=>c.paths.every(x=>/^(bstock_|counters\/|pos\/)/.test(x))));
    const b=await save(h,{result:'bgrade',qty:'2',carton:'__new__'},[{f:'Hole',n:2}]),box=items(S).find(x=>x.result==='bgrade');
    s.ok('B grade: into a new box, with its fault',b.ok&&box.cartonId==='CTN-006'&&box.cartonNo==='CTN-006'&&S.get('bstock_cartons/CTN-006').itemCount===1&&box.faults[0].f==='Hole',b.msg);
    await f.refresh();
    const both=await Promise.all([save(h,{result:'bgrade',qty:'1',carton:'CTN-006'}),save(f,{result:'bgrade',qty:'1',carton:'CTN-006',code:'GST089'})]);
    s.ok('two people into one box at once: both lines, the count is right',both.every(x=>x.ok)&&S.get('bstock_cartons/CTN-006').itemCount===3&&items(S).filter(x=>x.cartonId==='CTN-006').length===3,both.map(x=>x.msg).join(' | '));
    fill(h,{result:'good',qty:'1'});const n=items(S).length;
    await Promise.all([h._classic('old','window.qcbOldSave()'),h._classic('old','window.qcbOldSave()')]);
    s.eq('a double press is one record',items(S).length,n+1);
    fill(h,{result:'good',qty:'1',op:'BSO-1-aaa1'});await h._classic('old','window.qcbOldSave()');fill(h,{result:'good',qty:'1',op:'BSO-1-aaa1'});const again=await h._classic('old','window.qcbOldSave()');
    s.ok('the same record sent twice is one record',again.already&&items(S).length===n+2,again.msg);
    h.offline(true);const off=await save(h,{result:'good',qty:'5'});h.offline(false);
    s.ok('no internet: nothing saved, and what was typed is still there',!off.ok&&/No connection/.test(off.msg)&&h.app.run('_qcbDr().old.qty')==='5',off.msg);

    const rp=await save(h,{result:'repair',qty:'6'},[{f:'Open seam',n:6}]),rep=()=>items(S).find(x=>x.result==='repair');
    s.ok('repair: open',rp.ok&&sums().repair===6,rp.msg);
    const T=sums();
    s.ok('today: every piece counted once (3+2+1+1+1+1+6)',T.today.checked===15&&T.checked===15&&T.good===5&&T.bgrade===4,J(T));
    const ob=(d,round,o)=>{d.app.run('_qcbDr().oback['+J(rep().id+'|'+round)+']='+J(o)+';1');return d._classic('ob','window.qcbOldBack('+J(rep().id)+','+round+')');};
    const b1=await ob(h,1,{good:'2',bgrade:'1',again:'2',carton:'CTN-006'});
    s.ok('back: 2 good, 1 B grade, 2 again',b1.ok&&J(rep().rep)===J({again:2,done1:3,done2:0}),b1.msg);
    s.ok('the pieces are not counted again for the 100',sums().today.checked===15&&sums().repair===3&&sums().good===7&&sums().bgrade===5,J(sums()));
    s.ok('the returned pieces name the repair and the round',items(S).filter(x=>x.of===rep().id).every(x=>x.round===1)&&items(S).filter(x=>x.of).length===3);
    await f.refresh();const t3=await ob(f,2,{again:'1'});
    s.ok('A THIRD REPAIR IS REFUSED',!t3.ok&&/already repaired twice/.test(t3.msg)&&J(rep().rep)===J({again:2,done1:3,done2:0}),t3.msg);
    const race=await Promise.all([ob(h,2,{good:'2'}),ob(f,2,{bgrade:'2',carton:'__new__'})]);
    s.ok('two people bring the same 2 back: one saves',race.filter(x=>x.ok).length===1&&rep().rep.done2===2&&sums().repair===1,race.map(x=>x.msg).join(' | '));

    await h.refresh();await f.refresh();const undo=(d,id)=>d._classic('undo','window.qcbOldUndo('+J(id)+')');
    s.ok('a repair with returns is not taken back',!(await undo(h,rep().id)).ok&&!rep().voided);
    const ag=items(S).find(x=>x.result==='again');
    s.ok('nor the second round once it came back',!(await undo(h,ag.id)).ok);
    s.ok('somebody else may not',!(await undo(f,doc0.id)).ok&&!S.get('bstock_items/'+doc0.id).voided);
    const u1=await undo(h,doc0.id),d0=S.get('bstock_items/'+doc0.id);
    s.ok('the person, the same day: marked, not deleted, out of the sums',u1.ok&&d0.voided===true&&d0.voidedBy==='haris'&&d0.qty===3&&sums().today.checked===12,u1.msg);
    const g2=items(S).find(x=>x.of&&x.result==='good'&&x.round===1),was=rep().rep.done1;await undo(h,g2.id);
    s.ok('a return taken back is out for repair again',rep().rep.done1===was-g2.qty);
    CLOCK.t+=86400000;const late=await undo(h,box.id);
    s.ok('the next day: not any more',!late.ok&&/same day/.test(late.msg),late.msg);
    const m=makeDevice(S,'mustafa');await m.refresh();
    s.ok('Mustafa may, any time',(await undo(m,box.id)).ok&&S.get('bstock_items/'+box.id).voided);
    CLOCK.t-=86400000;
    const out=await m.cartonOut('CTN-006');
    s.ok('the box goes out: a taken-back line does not go with it, and does not stop it',out.ok&&S.get('bstock_cartons/CTN-006').status==='transferred'&&S.get('bstock_items/'+box.id).transferred===false&&items(S).filter(x=>x.cartonId==='CTN-006'&&!x.voided).every(x=>x.transferred),out.msg);
    const gone=await undo(m,items(S).find(x=>x.cartonId==='CTN-006'&&!x.voided).id);
    s.ok('a piece in a box that left cannot be taken back',!gone.ok&&/already sent out/.test(gone.msg),gone.msg);
    await h.refresh();h.app.run('allBstockCartons.forEach(c=>{c.status="open";});');const shut=await save(h,{result:'bgrade',qty:'1',carton:'CTN-006'});
    s.ok('a page that did not hear that the box left: refused, nothing saved',!shut.ok&&/already sent out/.test(shut.msg),shut.msg);

    // the readers
    const G=h.app.run('qcbOldGood('+J(items(S))+')');
    s.ok('the list for the warehouse: by article and size, without the taken-back one',G.reduce((x,r)=>x+r.qty,0)===sums().good&&G[0].sizes.M===G[0].qty,J(G));
    s.eq('a PO without an id does not take the old stock as its own',J(h.app.run('qcbLines([{fbKey:"x",qcDispositions:[{size:"M",kind:"bstock",qty:2}]}],'+J(items(S))+',[],Date.now()).filter(l=>l.where==="wait").map(l=>l.qty)')),'[2]');
    const QA=makeDevice(S,'claude',null,{});QA.app.ctx.isQaSession=()=>true;await QA.refresh();const before=S.commits;
    fill(QA,{result:'good'});await QA._classic('x','window.qcbOldSave()');await undo(QA,items(S)[1].id);QA.app.run('_bstockTab="old"');
    const html=QA.app.run('renderBstock()');
    s.ok('the test login sees the page and saves nothing',S.commits===before&&/You can look, but not save here/.test(html)&&!/data-qcb="(oldsave|oldundo|oldback)"/.test(html)&&/of 100 pieces/.test(html));
  }

  s.section('the dashboard, from the lists already loaded');
  {
    const now=Date.UTC(2026,11,30,6),D=n=>new Date(now-n*86400000).toISOString();
    const pos=[{id:'PO-1',fbKey:'PO-1',flow:2,code:'GST1',name:'Tee <b>',qcDispositions:[R('b1','M','bstock',5,{at:now-9*86400000,faults:[{f:'Hole',n:5}]}),R('b2','M','bstock',2,{at:now})]}];
    const its=[{_id:'i1',poId:'PO-1',productCode:'GST1',poName:'Tee',size:'M',qty:3,cartonId:'C1',assignedAt:D(2),faults:[{f:'Hole',n:3}]},{_id:'i2',src:'old',article:'GX',productCode:'GX',size:'L',qty:4,cartonId:'C2',at:now-40*86400000},{_id:'i3',src:'old',article:'GX',size:'L',qty:9,result:'good'},{_id:'i4',src:'old',article:'GX',size:'L',qty:7,cartonId:'C1',voided:true}];
    const cs=[{_id:'C1',id:'C1',status:'open'},{_id:'C2',id:'C2',status:'transferred'}];
    const L=a.run('qcbLines('+[pos,its,cs].map(J).join()+','+now+')');
    s.eq('waiting, in open boxes, sent; good and taken-back pieces are in none',J(L.map(l=>[l.where,l.code,l.size,l.qty,l.days]).sort()),J([['open','GST1','M',3,2],['sent','GX','L',4,40],['wait','GST1','M',4,9]]));
    const T=by=>a.run('qcbTotals('+J(L)+','+J(by)+')').map(r=>[r.name,r.wait,r.open,r.sent]);
    s.eq('by article',J(T('article')),J([['GST1',4,3,0],['GX',0,0,4]]));s.eq('by size',J(T('size')),J([['M',4,3,0],['L',0,0,4]]));
    s.eq('by fault',J(T('fault')),J([['Hole',2,3,0],['No fault written',0,0,4]]));s.eq('by age',J(T('age')),J([['1 to 3 days',0,3,0],['8 to 30 days',4,0,0],['Over 30 days',0,0,4]]));
    const M=F=>L.filter(l=>a.run('qcbMatch('+J(l)+','+J(F)+')')).map(l=>l.where).join();
    s.ok('search: code, piece barcode, box, fault, old stock; filters: size, age, fault',M({q:'gst1'})==='open,wait'&&M({q:'GST1-M'})==='open,wait'&&M({q:'c2'})==='sent'&&M({q:'hole'})==='open,wait'&&M({q:'old stock'})==='sent'&&M({age:'8'})==='wait'&&M({size:'L'})==='sent'&&M({fault:'-'})==='sent'&&M({fault:'Hole',size:'L'})==='');
    a.run('allPOs='+J(pos)+';allBstockItems='+J(its)+';allBstockCartons='+J(cs)+';_bstockTab="unassigned";1');
    a.ctx._gpEsc=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
    const h=a.run('renderBstock()');
    s.ok('names are text, never markup',/Tee &#60;b&#62;/.test(h)&&!/Tee <b>/.test(h));
    s.ok('no price or cost anywhere',!/(₨|Rs\b|price|cost)/i.test(h.replace(/data-[a-z]+="[^"]*"/g,'')));
    const big=[];for(let i=0;i<2500;i++)big.push({_id:'z'+i,src:'old',result:'good',article:'G'+(i%90),size:'M',qty:1,day:'2026-12-30',at:now-i,assignedBy:'Haris'});
    a.run('allBstockItems='+J(big)+';_bstockTab="old";_qcbS.list="all";1');const t0=Date.now(),h2=a.run('renderBstock()');
    s.ok('2,500 records: drawn 25 at a time, fast',(h2.match(/<li/g)||[]).length===25&&Date.now()-t0<1500,String(Date.now()-t0));
  }

  s.section('the other readers of B-stock cope with a missing poId');
  {
    const old=[{_id:'BSO-1',src:'old',result:'good',article:'GX',size:'M',qty:3,at:Date.UTC(2026,11,30,6)}];
    const c={console,Date,Math,JSON,document:undefined};vm.createContext(c);vm.runInContext(read('js/qc-datacheck.js'),c);
    c.I=old;const r=vm.runInContext('qcdcCompare([{action:"Old stock checked",detail:"GX M×3 back to stock by Haris",ts:"2026-12-30T06:00:00Z"},{action:"QC repair again",detail:"PO-1 M×2 by Haris",ts:"2026-12-30T06:00:00Z"},{action:"B-stock boxed",detail:"PO-1 M×3 → CTN-001 by Haris",ts:"2026-12-30T06:00:00Z"}],[{id:"PO-1"}],I)',c);
    s.ok('data check: the new log lines are not judged, and an old-stock line never stands in for a lost PO line',r.totals.rows===1&&r.totals.suspected===1,J(r.totals));
    s.ok('backup: both collections go whole, by name',/'bstock_items','bstock_cartons'/.test(read('js/prod-backup.js')));
    s.ok('deleting a PO looks for its B-stock by poId, so old stock never blocks it',/col:'bstock_items', +field:'poId'/.test(read('js/pos.js')));
    a.run('allBstockItems='+J(old.concat([{_id:'x',src:'old',article:'GX',productCode:'GX',poName:'Odd tee',size:'M',qty:2,cartonId:'C1',faults:[{f:'Hole',n:2}]},{_id:'y',src:'old',article:'GX',productCode:'GX',poName:'Odd tee',size:'M',qty:1,cartonId:'C1',faults:[{f:'holes',n:1},{f:'Stain',n:1}]}]))+';1');
    const d=a.run('bstockCartonPdfData({id:"C1"},allBstockItems.filter(i=>i.cartonId==="C1"),{now:1})');
    s.eq('the carton sheet: "Old stock" for the PO, one line per article and size, its faults added up',J(d.rows),J([{po:'Old stock',code:'GX',name:'Odd tee',size:'M',qty:3,faults:'Hole 3, Stain 1'}]));
  }

  s.section('wiring');
  {
    const ix=read('index.html'),sw=read('sw.js');
    s.ok('the script comes after production.js and before qc-dept.js, precached; the Studio colours are linked and precached',ix.indexOf('js/production.js')<ix.indexOf('js/qc-bstock.js')&&ix.indexOf('js/qc-bstock.js')<ix.indexOf('js/qc-dept.js')&&/'\/js\/qc-bstock\.js'/.test(sw)&&/grvy-studio\.css/.test(ix)&&/'\/css\/grvy-studio\.css'/.test(sw));
    const css=/\/\* qc-bstock START \*\/([\s\S]*?)\/\* qc-bstock END \*\//.exec(read('css/main.css'))[1];
    s.ok('no colour typed in: variables, and the hue of a label',!/#[0-9a-f]{3,8}\b(?![^{]*\{)/i.test(css.replace(/#bstock-tab-content/g,''))&&!/rgba?\(/.test(css));
    const js=read('js/qc-bstock.js'),used=[...new Set((js.match(/data-qcb="([a-z]+)"/g)||[]).map(x=>x.slice(10,-1)).concat((js.match(/_qcb(?:Btn|Toggle)\('([a-z]+)'/g)||[]).map(x=>/'(.*)'/.exec(x)[1])))];
    const known=a.run('Object.keys(_QCB_DO)').concat(['num','fnum','fword','scan','carton']);
    s.eq('every button and field on the screens has something behind it',J(used.filter(x=>known.indexOf(x)<0)),'[]');
    s.eq('and nothing is behind a button that is not there',J(known.filter(x=>used.indexOf(x)<0)),'[]');
  }
  return s;
};

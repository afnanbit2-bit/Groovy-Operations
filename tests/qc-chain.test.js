/* tests/qc-chain.test.js: one PO from the cut to the warehouse through the REAL writers of Stitching, QC, the gate pass and the stock transfer, over the shared in-memory Firestore (tests/qc-dye-kit.js).
   After EVERY step the pieces are added up: each piece of the cut is in exactly one place, and Stitching (stcState), QC (js/production.js, js/qc-steps.js), the PO Registry (porQc) and the gate pass say
   the same. Proves logic, not the live rules (tests/rules-emulator-qc-*.js) and not the look. */
'use strict';
const {suite}=require('./harness');
const kit=require('./qc-dye-kit'),{USERS}=require('./qc-m0-kit'),{world,person,PO,DAY,CLOCK,J}=kit;
USERS.waqas={uid:'u-waqas',u:'waqas',name:'Waqas',role:'worker',stages:['stitching'],email:'waqas@groovy.op'};
let V1=false;   // the whole chain runs twice: with the switch of QC flow v1 off, and on
const sum=m=>Object.values(m||{}).reduce((a,n)=>a+(Number(n)||0),0),add=(...l)=>{const o={};l.forEach(m=>Object.entries(m||{}).forEach(([k,n])=>{o[k]=(o[k]||0)+(Number(n)||0);}));return o;};

async function chain(s,name,po){
  const S=world(Object.assign({stitch:[],packingReceipts:[],liveAt:CLOCK.t-5*DAY},po)),P={};for(const u of ['waqas','haris','faizan','mustafa'])P[u]=await person(S,V1&&{haris:'qcteam',faizan:'packing'}[u]||u,{v1:V1});
  P.waqas.app.run('_posLoadAt=Date.now();');
  const sync=()=>Promise.all(Object.values(P).map(p=>p.sync())),live=()=>S.get('pos/'+PO),log=()=>live().qcLog||[],passes=()=>S.colKeys('gatepasses').map(k=>S.get(k));
  let n=0;
  // Where every piece is, by size, from the functions the screens use.
  const where=()=>JSON.parse(P.haris.app.run(`JSON.stringify((()=>{const p=allPOs.find(x=>x.id==="${PO}"),st=stcState(p,'sew',allPasses),sum=m=>_mapTotal(m),L=_qcLost(p),Q=porQc(p),d=qcsDye(p,allPasses,Date.now());
    return{cut:p.cutQty,in:st.in,made:st.made,mbad:st.bad,out:st.out,bad:st.outBad,come:st.come.n,batches:qcsBatches(p).map(b=>({all:b.all,linked:b.linked})),short:qcsHandover(p).short,rec:qcsReceived(p),rec2:poReceivedBySize(p),lost:L,sort:qcPendingBySize(p),sortN:qcPendingTotal(p),
      repair:qcInReworkBySize(p),groups:qcsRepairs(p).reduce((a,g)=>a+g.open,0),mended:qcsRepairs(p).reduce((a,g)=>a+g.mended,0),ready:poToBarcodeBySize(p),sent:poTransferredBySize(p),wait:qcbWaiting(p,allBstockItems.filter(i=>i.poId===p.id)).reduce((o,w)=>(o[w.size]=w.qty,o),{}),boxed:p.bsBoxed||{},
      items:allBstockItems.filter(i=>i.poId===p.id&&!i.voided).reduce((a,i)=>a+i.qty,0),Q:{rec:Q.rec,sort:Q.sort,repair:Q.repair,ready:Q.ready,sent:Q.sent,box:Q.box,boxed:Q.boxed,lost:Q.lost,odd:Q.odd,cut:Q.cut},
      dye:d&&{sent:d.sent,back:d.back,out:d.out,lost:d.lost,seen:d.seen,good:d.good,goodN:d.goodN,home:d.homeN,after:d.afterN,step:d.step,ready:d.readyN},lab:d&&d.goodN?stcState(p,'labels',allPasses):null};})())`));
  const step=async(what,r,want)=>{
    await sync();const w=where(),bad=[],same=(t,a,b)=>{if(J(a)!==J(b))bad.push(t+': '+J(a)+' and '+J(b));},T=sum;n++;
    if(r!==undefined&&!(r===true||r&&r.ok))bad.push('not saved: '+J(r&&(r.error||r.msg)||r));
    // every size of the cut, one place each
    Object.keys(w.cut).forEach(k=>{
      const g=m=>(m&&m[k])||0,open=w.batches.filter(b=>!b.linked).reduce((a,b)=>a+(b.all[k]||0),0),told=w.batches.filter(b=>b.linked).reduce((a,b)=>a+(b.all[k]||0),0);
      same('size '+k+' before QC',g(w.cut),(g(w.cut)-g(w.in))+(g(w.in)-g(w.made)-g(w.mbad))+(g(w.made)+g(w.mbad)-g(w.out)-g(w.bad))+open+(told-g(w.rec))+g(w.rec));
      if([g(w.cut)-g(w.in),g(w.in)-g(w.made)-g(w.mbad),g(w.made)-g(w.out),g(w.mbad)-g(w.bad),open,told-g(w.rec)].some(x=>x<0))bad.push('size '+k+': a place holds less than nothing');
      same('size '+k+' at QC',g(w.rec),g(w.lost.sizes)+g(w.sort)+g(w.repair)+g(w.ready)+g(w.sent)+g(w.wait)+g(w.boxed));
    });
    same('QC and the receipts',w.rec,w.rec2);same('repairs: the sum and the groups',T(w.repair),w.groups);same('boxed: the PO and the boxes',T(w.boxed),w.items);
    same('the Registry and QC',[w.Q.rec,w.Q.sort-w.mended,w.Q.repair+w.mended,w.Q.ready,w.Q.sent,w.Q.box,w.Q.boxed,w.Q.lost,w.Q.odd],[T(w.rec),w.sortN,T(w.repair),T(w.ready),T(w.sent),T(w.wait),T(w.boxed),w.lost.n,false]);
    if(w.dye){
      const p=passes().find(x=>/dye/i.test(x.purpose));
      if(p){same('the pass and QC: back',w.dye.seen,p.returnedQty||0);same('the pass: sent = back + out + lost',w.dye.sent,w.dye.back+w.dye.out+w.dye.lost);same('lost on the pass and at QC',w.dye.lost,w.lost.list.filter(x=>x.id===p.id).reduce((a,x)=>a+x.n,0));}
      if(w.dye.after>w.dye.home)bad.push('more counted again than came back');if(w.dye.ready>w.dye.after)bad.push('more passed than were counted again');
      if(w.lab&&passes().length===1)same('for the labels: the good pieces only',w.lab.come.n,w.dye.goodN);
    }
    if(want)Object.keys(want).forEach(k=>same(k,k.split('.').reduce((o,x)=>o&&o[x],w),want[k]));
    s.ok(name+' '+n+': '+what,!bad.length,bad.join(' | ').slice(0,900));
    return w;
  };
  let e=0;const st=async(what,lot,sizes,x)=>{if(what==='out'){const m=await st('made',lot,sizes,x);if(!m.ok)return m;await sync();}const l=live().stitch||[],last=l[l.length-1];return P.waqas.go('stcSave('+J(PO)+','+J(Object.assign({id:'ST'+(++e),what,lot,at:CLOCK.t,by:'waqas',byName:'Waqas',day:new Date(CLOCK.t).toISOString().slice(0,10)},sizes?{sizes}:{},x))+','+J(last?last.id:null)+')');};
  const refuse=async(what,r,why)=>{const no=await r;s.ok(name+': refused, '+what,!no.ok&&why.test(no.msg||no.error||''),J(no).slice(0,300));};
  const makePass=(who,kind,q)=>who.go('vgpMake('+J(PO)+',vgpJobs(allPOs.find(p=>p.id==='+J(PO)+')).find(j=>j.kind==='+J(kind)+'),'+J(q)+')');
  const back=(d,o)=>{if(V1)o=Object.assign({pin:d.pin()},o.failed?{type:'fabric'}:{},o);return d._classic('back','window.qcResolveRework('+J(PO)+',null,'+J(o)+')',o);};
  return{S,P,step,st,refuse,makePass,back,live,log,passes,sync,where,last:()=>'ST'+e};
}

module.exports=async function(){
  const s0=suite('qc-chain');
  for(V1 of[false,true]){const t=V1?'switch on, ':'';await run({section:x=>s0.section(t+x),ok:(x,...a)=>s0.ok(t+x,...a),eq:(x,...a)=>s0.eq(t+x,...a)});}
  return s0;
};
async function run(s){

  s.section('(i) a plain PO');
  {
    const c=await chain(s,'plain',{work:{},jobs:[],cutQty:{S:20,M:20},sizes:{S:20,M:20},qty:40}),{P,step,st,refuse,back}=c,h=P.haris;
    await step('cut',undefined,{come:40});
    await step('stitching receives',await st('in','sew',{S:20,M:20}));
    await step('the first batch',await st('out','sew',{S:20,M:5}));const b1=c.last();
    await step('the second batch, 1 damaged',await st('out','sew',{M:13},{bad:{M:1}}));const b2=c.last();
    await step('QC counts the first batch',await h.lot({S:20,M:5},[b1]));
    await refuse('stitching cannot take back a batch QC counted',st('undo','sew',null,{undo:b1,why:'wrong'}),/QC has already counted/);
    await step('QC counts the second, one short',await P.faizan.lot({M:13},[b2]),{short:1});
    await step('stitching sends the last one',await st('out','sew',{M:1}));
    let r=await h.dispose(PO,'S',{passed:15,rafu:3,washing:1,bstock:1});await step('sorted S',r);
    r=await h.dispose(PO,'M',{passed:18});await step('sorted M',r);
    const g=c.live().qcDispositions.find(x=>x.kind==='rafu').id;
    await step('back from the first repair: 1 fixed, 2 again',await back(h,{size:'S',src:g,round:1,fixed:1,again:2}));
    await refuse('a third repair',back(h,{size:'S',src:g,round:2,again:1}),/already repaired twice/);
    await step('back from the second: 1 fixed, 1 B-stock',await back(V1?P.haris:P.faizan,{size:'S',src:g,round:2,fixed:1,failed:1}));
    const cl=c.live().qcDispositions.find(x=>x.kind==='washing').id;await step('cleaned',await back(h,{size:'S',src:cl,round:1,fixed:1}));
    await step('B-stock boxed',await h.box(PO,'S',2),{sortN:0});
    await step('to the warehouse',await P.faizan.transfer(PO,{S:18,M:18}),{'Q.sent':36,'Q.ready':0});
  }

  const dye=async(name,po,print)=>{
    const c=await chain(s,name,Object.assign({cutQty:{S:20,M:20},sizes:{S:20,M:20},qty:40},po)),{P,step,st,refuse,back}=c,h=P.haris,m=P.mustafa;
    await step('stitching receives',await st('in','sew',{S:20,M:20}));
    await step('a batch with 1 damaged',await st('out','sew',{S:19,M:20},{bad:{S:1}}));
    await step('QC counts, one short',await h.lot({S:20,M:19},[c.last()]),{short:1,'dye.step':3});
    await refuse('nothing passes before the dye',h.dispose(PO,'S',{passed:1}),/garment dye PO/);
    await step('the damaged one and another go to repair',await h.dispose(PO,'S',{rafu:2}));
    const g=c.live().qcDispositions[0].id;
    await refuse('a repaired piece does not pass before the dye either',back(h,{size:'S',src:g,round:1,fixed:1}),/garment dye PO/);
    await refuse('the gate pass before the lot is marked complete',c.makePass(h,'dye',{S:'20',M:'19'}),/marks it complete first/);
    await refuse('not for a manager either',c.makePass(m,'dye',{S:'18',M:'19'}),/marks it complete first/);
    await step('one is repaired and joins the lot',await h.save({what:'mended',src:g,size:'S',qty:1}));
    await step('the lot is marked complete, 2 short',await h.save({what:'lotdone',have:38,want:40,why:'one is lost, one in repair'}),{'dye.step':5});
    await refuse('the piece that is in repair cannot go',c.makePass(h,'dye',{S:'20',M:'19'}),/Size S: only 19 can go/);
    await step('the gate pass',await c.makePass(h,'dye',{S:'19',M:'19'}),{'dye.out':38});const gp=c.passes()[0].id;
    await step('back in part: 1 damaged, 2 of the wrong shade go back',await h.back({passId:gp,good:{S:10,M:12},bad:{M:1},shade:{S:2},faults:[{f:'Hole',n:1}]}),{'dye.back':23});
    const id=c.log().slice(-1)[0].id;
    await step('the rest, but 2 M',await h.back({passId:gp,good:{S:9,M:4}}),{'dye.out':2});
    await refuse('a return on the pass cannot be undone in the log alone',h.save({what:'undo',undo:id,why:'try it'}),/recorded as back/);
    await step('a manager closes the pass short',await m.go('window.gpCloseShort('+J(gp)+',"lost there",{damaged:"",missing:"2"})'),{'lost.n':2,'lost.sizes':{M:2},'dye.out':0});
    const shut=(who,o)=>who.go('phQcClose('+J(PO)+','+J(Object.assign({expectedRev:(c.S.get('po_qc_recon/'+PO)||{}).rev},o||{}))+')');await c.sync();
    if(!print)await refuse('QC cannot close the PO before the count after the dye',shut(h),/counted again after the garment dye.*reason/);
    s.ok(name+': nor a manager who was not told',(await shut(m,{reason:'not needed'})).code==='job_undone');
    s.eq(name+': the list says where it is, not "ready to close"',J(h.app.run('(()=>{_gppPassState=()=>({ok:true});const p=allPOs.find(x=>x.id==='+J(PO)+');const r=qcdRowOf({id:p.id,po:p,stage:"qc",group:"ready",lots:[],rec:{ok:true,phase:"ready",cut:{total:40},recv:{total:39},verdict:{total:{state:"within",diff:-1}}}});return[r.group,r.chip.text];})()')),J(['out','Garment dye: 35 pieces back. Say where they go next']));
    await step('to stitching for the labels',await h.save({what:'route',to:'labels'}));
    await step('stitching receives the good ones',await st('in','labels',{S:19,M:16}));
    await step('and sends them',await st('out','labels',{S:19,M:16}));const lb=c.last();
    await step('QC counts them again',await h.save({what:'after',sizes:{S:19,M:16},stitchIds:[lb]}));
    await refuse('stitching cannot take that batch back',st('undo','labels',null,{undo:lb,why:'wrong'}),/QC has already counted/);
    if(print){
      await step('then to the printer',await c.makePass(h,'printing',{S:'19',M:'16'}));const pr=c.passes().find(x=>/print/i.test(x.purpose));
      await refuse('a count while they are all at the printer',h.save({what:'after',sizes:{M:2}}),/still at/);
      await step('34 come back',await P.mustafa.go('_gpReturnOp("record",'+J(pr.id)+',{qty:34,date:"2026-12-17",notes:""})').then(x=>x.ok?x:x));
      await step('one is lost there: its size is not known, and not guessed',await m.go('window.gpCloseShort('+J(pr.id)+',"lost there",{damaged:"",missing:"1"})'),{'lost.n':3,'lost.sizes':{M:2},'lost.open':1});
      await refuse('the one that is lost cannot be sorted',(async()=>{await h.dispose(PO,'M',{passed:16,bstock:1});await h.sync();return h.dispose(PO,'S',{passed:18});})(),/Only 17 pcs/);
      await step('sorted',await h.dispose(PO,'S',{passed:17}),{sortN:0});
    }else{
      await step('sorted M: 16 passed, the damaged one B-stock',await h.dispose(PO,'M',{passed:16,bstock:1}));
      await step('sorted S',await h.dispose(PO,'S',{passed:18}),{sortN:0,sort:{}});
    }
    if(!print)await refuse('one more than was counted after the dye',back(h,{size:'S',src:g,round:1,fixed:2}),/garment dye PO/);
    await step('the repaired one passes, the other is B-stock',await back(h,{size:'S',src:g,round:1,fixed:1,failed:1}));
    await step('boxed',await h.box(PO,'S',1));await step('boxed',await h.box(PO,'M',1,'CTN-001'));
    await step('to the warehouse',await P.faizan.transfer(PO,{S:print?18:19,M:16}),{'Q.ready':0,sortN:0,'Q.open':undefined});
    return c;
  };
  s.section('(ii) garment dye, marked complete short, back in two parts, labels');
  await dye('dye',{work:{dye:{vendor:'Febknit'}},jobs:[]});
  s.section('(iii) the same, printed after the dye');
  await dye('dye and print',{work:{dye:{vendor:'Febknit'},printing:true},jobs:[{kind:'printing',vendor:'Asghar Printing'}]},true);

  s.section('(iv) old stock, one piece of each result');
  {
    const S=world(),h=await person(S,V1?'qcteam':'haris',{v1:V1}),its=()=>S.colKeys('bstock_items').map(k=>S.get(k));
    const one=async(size,result,f)=>{h.app.run('Object.assign(_qcbDr().old,'+J({code:'GWH501',name:'Washed Hoodie',size,qty:'1',result})+');'+(f?'_qcbDr().f.o='+J([{f,n:1}])+';':''));return h._classic('old','window.qcbOldSave()');};
    s.ok('three saves',(await one('S','good')).ok&&(await one('M','repair','Hole')).ok&&(await one('L','bgrade','Stain')).ok,h.toast());
    const T=h.app.run('JSON.stringify(qcbOldSums(allBstockItems,_qcbDay(Date.now())).today)');
    s.eq('three pieces checked today, one of each',T,J({checked:3,good:1,bgrade:1,repair:1}));
    s.ok('the B grade one is in a box, none names a PO, nothing on the PO moved',its().filter(i=>i.cartonId).length===1&&its().every(i=>i.src==='old'&&i.poId===undefined)&&!S.get('pos/'+PO).bsBoxed);
    s.eq('the list for the warehouse holds the good one',h.app.run('JSON.stringify(qcbOldGood(allBstockItems).map(r=>[r.code,r.sizes]))'),J([['GWH501',{S:1}]]));
  }

  s.section('a late piece that QC asks for and a manager approves');
  {
    const S=world(),h=await person(S,V1?'qcteam':'haris',{v1:V1}),m=await person(S,'mustafa',{v1:V1}),L=()=>S.get('pos/'+PO).qcLog;const sync=()=>Promise.all([h.sync(),m.sync()]);
    await h.lot({S:80,M:20},['ST-1']);await sync();await h.lot({M:60,L:40},['ST-2']);await sync();
    let r=await h.makePass({S:'79',M:'80',L:'40'});await sync();
    r=await h.go('qcsAddLate('+J(PO)+',allPasses[0],{S:1},"Repaired late",qcsNewId())');s.ok('asked',r.ok&&r.asked);
    const n=S.log.length;m.app.ctx.__rq=S.colKeys('gatepass_edit_requests').map(k=>S.get(k));m.app.run('allGPEditRequests=__rq;');
    r=await m.go('gpeApprove(allGPEditRequests[0].id)');const e=L().slice(-1)[0];
    s.ok('approved: the pass, the request and the line are ONE save',r.ok&&S.get('gatepasses/'+S.colKeys('gatepasses')[0].split('/')[1]).totalUnits===200&&S.log.slice(n).some(x=>x.paths.includes('pos/'+PO)&&x.paths.some(p=>p.startsWith('gatepasses/'))&&x.paths.some(p=>p.startsWith('gatepass_edit_requests/'))),J(r).slice(0,300));
    s.eq('who, old and new count, and who asked',J([e.what,e.by,e.from,e.to,e.asked,typeof e.at]),J(['late','mustafa',199,200,V1?'QC Team':'Haris','number']));
  }

  if(!V1){
    s.section('each guard taken out once: a check must fail');
    const S=world(),b=await person(S,'haris',{mut:{'js/production.js':[["const no=qcsPassStop(live,size,fixed);if(no)throw _qcRefusal(no);",""]]}});await b.lot({S:80,M:20},['ST-1']);await b.sync();await b.dispose(PO,'S',{rafu:2});await b.sync();
    const g=S.get('pos/'+PO).qcDispositions[0].id,r=await b._classic('x','window.qcResolveRework('+J(PO)+',null,'+J({size:'S',src:g,round:1,fixed:1})+')');
    s.ok('without the stop a repaired piece would pass before the dye',r.ok);
    const S2=world(),p=await person(S2,'haris',{mut:{'js/vendor-pass.js':[["if(wait)stop(wait);",""]]}});await p.lot({S:80,M:20},['ST-1']);await p.sync();
    s.ok('without the lot rule a half lot would leave',(await p.makePass({S:'80',M:'20'})).ok);
  }
}

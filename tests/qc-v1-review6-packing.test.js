/* QC flow v1, review 6: the Packing screens' "did this save go through?" question after a RELOAD (js/qc-v1-packing.js) over the REAL writers on the fake store.
   A lost answer is found by the id of THAT press (kept in the tab's storage BEFORE the write), never by person + size + pieces + time: another tab, or another person on a login
   with no PIN, could have saved the same numbers, and taking that for this press would drop a REAL transfer, box or receipt.
   For STN, box and older receipt: 1 the marker has the press id; 2 an identical save by the same person in another tab is NOT taken for the lost one; 3 a row with no person (PIN-less
   login) is not either; 4 a marker with no press id is not guessed: the person is asked and both saves may stand; 5 the same press IS found. */
'use strict';
const {suite}=require('./harness.js'),{makeStore,clone}=require('./qc-m0-fs.js'),{CLOCK}=require('./qc-m0-kit.js'),{buildSeed}=require('./e2e-qc/screens-seed.js');
const {page,PINS,T:{tick,until}}=require('./qc-v1-checker.test.js');
const J=JSON.stringify,FILES=['js/qc-datacheck.js','js/receive-core.js','js/qc-flow-recv.js','js/qc-recv-write.js','js/qc-v1-manager.js','js/qc-v1-packing.js','js/qc-v1-po.js','js/receive-stock.js','js/qc-v1-receive.js'];
const DIE="runTransaction=function(){return new Promise(function(){});};";   // the page dies while the write is on its way: nothing reaches the server
module.exports=async function(){
  const s=suite('qc-v1-review6-packing'),eq=(n,a,b)=>s.ok(n,J(a)===J(b),J(a)+' wanted '+J(b));
  CLOCK.frozen=false;
  const seed=await buildSeed(CLOCK.t),POS=seed.pos,fresh=()=>{const S=makeStore();Object.keys(seed.docs).forEach(k=>S.put(k,clone(seed.docs[k])));return S;};
  const rows=(S,c)=>S.colKeys(c).map(k=>Object.assign(S.get(k),{_id:k.split('/').pop()})),po=(S,id)=>S.get('pos/'+id);
  const on=async(S,u,tag)=>{
    const P=await page(S,u,{tag:tag,files:FILES,ready:u==='packing'?"(_posLoadAt=_posLoadAt||Date.now(),true)&&_qcsPkPos().state==='ok'&&_qcsPkStock().state==='ok'":''});P.R('_posLoadAt=_posLoadAt||Date.now()');P.ctx.window.printDocument=async()=>{};P.ctx.window.bstockPrintCarton=async()=>{};
    P.lab=t=>{const n=P.dom.all(P.dom.body,x=>/^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName)&&x.getAttribute('aria-label')===t)[0];if(!n)throw new Error('no field '+t+' in '+P.text().slice(0,600));return n;};
    P.set=(t,v)=>P.lab(t).tagName==='SELECT'?P.pick(P.lab(t),v):P.type(P.lab(t),v);
    P.last=t=>{const l=P.btns(t);P.press(t,l.length-1);};
    P.end=async()=>{await tick(5);await until(()=>!P.busy(),'the save to end');await tick(5);};
    P.say=()=>P.alerts().join(' | ')+' / '+P.toasts().slice(-2).join(' | ');
    return P;
  };
  const marker=P=>{const j=JSON.parse(P.ctx.sessionStorage.getItem('grvy_qcs_unsure')||'{}');return j;};
  // the three saves: each has what the person does, what is on the server, and the lost one
  const KINDS={
    stn:{name:'STN',who:'packing',user:'Basit',
      press:async(P,dead)=>{await P.go('pk-stn',POS.readyForStn);P.set('Size M in this note','2');P.press(/^Book stock transfer/);await P.pin('Basit',dead?PINS.basit:undefined);},
      open:async P=>{await P.go('pk-stn',POS.readyForStn);},
      n:S=>new Set((po(S,POS.readyForStn).stockTransfers||[]).map(x=>x.transferId)).size,
      plant:(S)=>{const p=po(S,POS.readyForStn);p.stockTransfers=(p.stockTransfers||[]).concat({id:'STN-9999-M',transferId:'STN-9999',size:'M',qty:2,ts:new Date(CLOCK.t+1000).toISOString(),by:'Packing Team'});S.put('pos/'+POS.readyForStn,p);},
      ok:/is booked|was already booked/,text:/STN/},
    box:{name:'box',who:'packing',user:'Basit',
      press:async(P,dead)=>{await P.go('pk-bstock');P.press('Box '+POS.bstock+' size L');P.set('Pieces into the carton','1');P.set('Carton','__new__');P.last('Box');await P.pin('Basit',dead?PINS.basit:undefined);},
      open:async P=>{await P.go('pk-bstock');P.press('Box '+POS.bstock+' size L');},
      n:S=>rows(S,'bstock_items').filter(x=>x.poId===POS.bstock).length,
      plant:(S)=>{const id='BSI-'+(CLOCK.t+1000)+'-zzzz';S.put('bstock_items/'+id,{id:id,poId:POS.bstock,size:'L',qty:1,cartonId:'CTN-9999',assignedBy:'Packing Team',ts:new Date(CLOCK.t+1000).toISOString(),transferred:false});},
      ok:/Boxed into|was boxed already/,text:/L/},
    receipt:{name:'older receipt',who:'qcteam',user:'Rida',
      press:async(P,dead)=>{await P.go('older');P.set('Receive now '+POS.olderA+' M','3');const i=P.btns(/^Record receipt/).findIndex(b=>{for(let n=b;n;n=n.parentNode)if(/\bqcs-card\b/.test(n.className||''))return n.textContent.includes(POS.olderA);});P.press(/^Record receipt/,i);await P.pin('Rida',dead?PINS.rida:undefined);},
      open:async P=>{await P.go('older');},
      n:S=>new Set((po(S,POS.olderA).packingReceipts||[]).map(x=>x.receiptId)).size,
      plant:(S)=>{const p=po(S,POS.olderA);p.packingReceipts=(p.packingReceipts||[]).concat({id:'RCV-1-zzzz-M',receiptId:'RCV-1-zzzz',size:'M',qty:3,ts:new Date(CLOCK.t+1000).toISOString(),by:'QC Team'});S.put('pos/'+POS.olderA,p);},
      ok:/recorded/,text:/receipt|Receive/i}
  };
  for(const k of Object.keys(KINDS)){
    const K=KINDS[k];
    for(const variant of ['other tab, same person','no person on the row','old marker with no press id','the same press']){
      s.section(K.name+': '+variant);
      const S=fresh(),n0=K.n(S),P1=await on(S,K.who,'1');
      P1.R(DIE);await K.press(P1,true);
      await until(()=>P1.ctx.sessionStorage.getItem('grvy_qcs_unsure'),'the marker');
      const mark=marker(P1),m0=Object.values(mark.m)[0];
      if(variant==='other tab, same person'||variant==='the same press')s.ok('the press id is kept in the tab\'s storage before the write ('+J(m0.op)+')',m0&&m0.op&&/^\d{13}$/.test(String(m0.op.now))&&/^[A-Za-z0-9]{4}$/.test(String(m0.op.rnd)),J(m0));
      if(variant==='old marker with no press id'){delete m0.op;delete m0.idem;}
      if(variant==='no person on the row')K.plant(S);
      else if(variant!=='the same press'){const P3=await on(S,K.who,'3');await K.press(P3);await P3.end();}
      const mid=K.n(S);
      if(variant==='the same press'){
        // the page dies AFTER the server has the write: the same press must be found, not saved again
        const S2=fresh(),b0=K.n(S2),Q1=await on(S2,K.who,'q');Q1.R("__rt=runTransaction;runTransaction=async function(d,f){await __rt(d,f);return new Promise(function(){});};");await K.press(Q1,true);
        await until(()=>Q1.ctx.sessionStorage.getItem('grvy_qcs_unsure')&&K.n(S2)>b0,'the write and the marker');
        const Q2=await on(S2,K.who,'r');Q2.ctx.sessionStorage.setItem('grvy_qcs_unsure',Q1.ctx.sessionStorage.getItem('grvy_qcs_unsure'));
        const had=K.n(S2);await K.open(Q2);
        s.ok('pressed again on the reloaded page: locked, nothing saved twice',K.n(S2)===had,Q2.say());
        Q2.press('Check again');await Q2.done();
        s.ok('the reloaded page finds its own press: saved once, said so',K.n(S2)===had&&/saved|already|booked|boxed|recorded/i.test(Q2.say()),Q2.say()+' n='+K.n(S2)+' had '+had);
        continue;
      }
      const P2=await on(S,K.who,'2');P2.ctx.sessionStorage.setItem('grvy_qcs_unsure',JSON.stringify(mark));
      await K.open(P2);
      s.ok('the lock is there after the reload',/It is not known if this was saved/.test(P2.say()+P2.text()),P2.text().slice(0,200));
      P2.press('Check again');await P2.done();
      const t=P2.say();
      s.ok('the other save is NOT taken for the lost one (no "saved already" / "it is saved")',!/was already booked|boxed already|recorded already|it is saved|Nothing was added twice/.test(t),t);
      s.ok('the person is told it is not there'+(variant==='old marker with no press id'?' and asked (their own saves are listed)':''),variant==='old marker with no press id'?/Did this save go through\?/.test(t):/it is not there/.test(t),t);
      eq('nothing was dropped or added by the question',K.n(S),mid);
      // the person may save again: both stand
      await K.press(P2);await P2.end();
      eq('the second save is a real save: both stand',K.n(S),mid+1);
    }
  }
  return s;
};

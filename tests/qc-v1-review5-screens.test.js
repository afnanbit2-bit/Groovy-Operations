/* QC flow v1, review 5, the Sort screen (js/qc-v1-checker.js) over the REAL writer (js/production.js qcRecord) on the fake store, like tests/qc-v1-checker.test.js.
   A  the lost-save question after a RELOAD: "is it there?" is answered by the id of THAT press (kept in the tab's storage before the write), never by person + size + pieces + time.
   B  ALL SIZES AT ONCE: one button, one PIN, one press id, every size or none. */
'use strict';
const {suite}=require('./harness.js'),{makeStore,clone}=require('./qc-m0-fs.js'),{CLOCK}=require('./qc-m0-kit.js'),{buildSeed,PEOPLE}=require('./e2e-qc/screens-seed.js');
const {page,PINS,T:{tick,until}}=require('./qc-v1-checker.test.js');
const J=JSON.stringify;
const segBtn=(P,lab,t)=>{const g=P.dom.all(P.dom.body,x=>x.getAttribute&&x.getAttribute('aria-label')===lab);return g.map(x=>x.children.find(b=>b.textContent===t));};
module.exports=async function(){
  const s=suite('qc-v1-review5-screens'),eq=(n,a,b)=>s.ok(n,J(a)===J(b),J(a)+' wanted '+J(b));
  CLOCK.frozen=false;
  const seed=await buildSeed(CLOCK.t),POS=seed.pos,RS=POS.readyToSort;
  const fresh=()=>{const S=makeStore();Object.keys(seed.docs).forEach(k=>S.put(k,clone(seed.docs[k])));return S;};
  const D=(S)=>S.get('pos/'+RS).qcDispositions||[];
  const say=P=>P.alerts().join(' | ');
  // ten pieces of size S to Passed: the first group is the rest and stays unsorted
  const ten=async(P,z,n)=>{await P.go('ck-sort',RS);P.press('Some pieces of size '+z+' go another way');P.type('qcsck-g-'+z+'-1',n||10);P.dom.click(segBtn(P,'Where this group of size '+z+' goes','Passed')[1]);};

  s.section('A the lost save after a reload is found by ITS OWN press id');
  for(const legacy of [false,true]){
    const S=fresh(),P1=await page(S,'qcteam',{tag:'1'});
    await ten(P1,'S');
    P1.R("runTransaction=function(){return new Promise(function(){});}");   // the page dies while the write is on its way: nothing reaches the server
    P1.press('Save sort · size S');await P1.pin('Haris',PINS.haris);
    await until(()=>P1.ctx.sessionStorage.getItem('grvy_qcs_unsure'),'the marker');
    let mark=JSON.parse(P1.ctx.sessionStorage.getItem('grvy_qcs_unsure'));
    const m0=Object.values(mark.m)[0];
    if(!legacy)s.ok('the press id is kept in the tab\'s storage before the write ('+J(m0.op)+')',m0&&m0.op&&/^\d{13}$/.test(String(m0.op.now))&&/^[a-z0-9]{4}$/.test(m0.op.rnd),J(m0));
    else{delete m0.op;}
    // the same person, another tab: the identical sort, saved for real
    const P3=await page(S,'qcteam',{tag:'3'});await ten(P3,'S');P3.press('Save sort · size S');await P3.pin('Haris');
    eq((legacy?'legacy marker: ':'')+'the other tab saved 10 passed of S',D(S).filter(r=>r.size==='S').map(r=>[r.kind,r.qty]),[['passed',10]]);
    // the reload: a fresh page, the same tab storage
    const P2=await page(S,'qcteam',{tag:'2'});P2.ctx.sessionStorage.setItem('grvy_qcs_unsure',JSON.stringify(mark));
    await P2.go('ck-sort',RS);
    s.ok((legacy?'legacy marker: ':'')+'the lock is there after the reload',/It is not known if this was saved/.test(say(P2)+P2.text()),P2.text().slice(0,300));
    P2.press('Check again');await P2.done();
    const t=say(P2)+' | '+P2.toasts().slice(-2).join(' | ');
    s.ok((legacy?'legacy marker: ':'')+'the other tab\'s identical sort is NOT taken for the lost one (no "sorted" toast)',!/Size S sorted/.test(t)&&!/was sorted already/.test(t)&&!/it is saved/.test(t),t);
    s.ok((legacy?'legacy marker: ':'')+'the person is told it is not there'+(legacy?' and shown their sorts of that size so that they decide':''),legacy?/Your sorts of size S on file/.test(t)&&/10 passed/.test(t):/it is not there/.test(t),t);
    // then they may sort their second ten: two saves, twenty pieces
    await ten(P2,'S');P2.press('Save sort · size S');await P2.pin('Haris');
    eq((legacy?'legacy marker: ':'')+'both sorts are on file: 20 passed',D(S).filter(r=>r.size==='S'&&r.kind==='passed').reduce((a,r)=>a+r.qty,0),20);
  }

  s.section('B all sizes at once: one button, one PIN, one call');
  {
    const S=fresh(),P=await page(S,'qcteam',{tag:'b'});
    await P.go('ck-sort',RS);
    s.ok('a "Save all sizes" button when more than one size waits',P.btns(/^Save all sizes/).length===1,P.text().slice(0,300));
    P.press(/^Save all sizes/);
    s.ok('nothing chosen: said, no PIN box, no call',/Choose Passed, Rework or B-stock for at least one size/.test(say(P))&&!P.box()&&P.calls.length===0,say(P));
    const seg=(z,i,t)=>P.dom.click(segBtn(P,'Where this group of size '+z+' goes',t)[i]);
    seg('S',0,'Passed');seg('M',0,'Rework');
    P.press(/^Save all sizes/);
    s.ok('a size with a half-made choice stops the whole press, naming the size, before the PIN',/Size M: Choose the rework kind/.test(say(P))&&!P.box()&&P.calls.length===0,say(P));
    P.pick(P.selects()[1],'washing');P.press(/^Save all sizes/);
    s.ok('the fault of a rework group is asked too, for the size',/Size M: Choose the fault type/.test(say(P))&&P.calls.length===0,say(P));
    P.pick(P.selects()[0],'stitching');
    const posts0=P.posts.length;P.press(/^Save all sizes/);await P.pin('Haris');
    eq('ONE PIN check for both sizes',P.posts.length-posts0,1);
    eq('ONE qcRecord call, with both sizes, the press id and the stamp',[P.calls.length,P.calls[0].f,Object.keys(P.calls[0].a[1].sizes).sort(),!!P.calls[0].a[1].press&&/^\d{13}$/.test(String(P.calls[0].a[1].press.now)),P.calls[0].a[1].pin.employeeId],[1,'qcRecord',['M','S'],true,PEOPLE.haris.employeeId]);
    eq('both sizes in the store, every row by the person',D(S).map(r=>[r.size,r.kind,r.qty,r.emp]).sort(),[['M','washing',65,PEOPLE.haris.employeeId],['S','passed',40,PEOPLE.haris.employeeId]]);
    s.ok('and said once for both',P.toasts().some(t=>/Sizes? (M, S|S, M) sorted: 105 pieces/.test(t)),J(P.toasts().slice(-3)));
    await until(()=>!P.btns('Save sort · size S').length&&!P.btns('Save sort · size M').length,'both sizes to leave the list');
    s.ok('L is still to sort; with one size left there is no "Save all sizes"',P.btns('Save sort · size L').length===1&&P.btns(/^Save all sizes/).length===0,P.text().slice(0,200));
  }
  {   // a lost answer of the press: found by its press id for BOTH sizes, not saved twice
    const S=fresh(),P=await page(S,'qcteam',{tag:'c'});
    await P.go('ck-sort',RS);
    const seg=(z,i,t)=>P.dom.click(segBtn(P,'Where this group of size '+z+' goes',t)[i]);
    seg('S',0,'Passed');seg('L',0,'Passed');
    P.R("runTransaction=(function(o){return async function(d,f){await o(d,f);runTransaction=o;throw Object.assign(new Error('deadline'),{code:'unavailable'});};})(runTransaction)");
    P.press(/^Save all sizes/);await P.pin('Haris');
    eq('lost answer: both sizes saved once, nothing said as an error',[D(S).filter(r=>r.size==='S').length,D(S).filter(r=>r.size==='L').length,P.alerts().length],[1,1,0]);
  }
  {   // the writer refuses one size (somebody sorted meanwhile): NOTHING of the press is saved
    const S=fresh(),P=await page(S,'qcteam',{tag:'d'});
    await P.go('ck-sort',RS);
    const seg=(z,i,t)=>P.dom.click(segBtn(P,'Where this group of size '+z+' goes',t)[i]);
    seg('S',0,'Passed');seg('L',0,'Passed');
    const po=S.get('pos/'+RS);po.qcDispositions=(po.qcDispositions||[]).concat({id:'X',dispId:'X',size:'L',kind:'passed',qty:30,by:'Rida',ts:'2026-12-17T04:00:00.000Z'});S.put('pos/'+RS,po);
    const n0=D(S).length;
    P.press(/^Save all sizes/);await P.pin('Haris');
    s.ok('the refusal names size L and its live figure; size S was not saved either',/Only 5 pcs of size L are waiting for QC now/.test(say(P))&&D(S).length===n0,say(P));
  }
  return s;
};

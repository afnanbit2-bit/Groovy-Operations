/* QC flow v1, outside review 8 (Mac reviewer findings, batch 1). Real writers and real screens over the fake store; nothing under test is stubbed.
   Each section is named after the finding it reproduces (B1 ...). */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness.js');
const {makeStore,clone}=require('./qc-m0-fs.js');
const {CLOCK}=require('./qc-m0-kit.js');
const {buildSeed,PEOPLE}=require('./e2e-qc/screens-seed.js');
const CK=require('./qc-v1-checker.test.js');
const J=JSON.stringify,ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const {tick,until}=CK.T;
const segBtn=(P,lab,t)=>{const g=P.dom.all(P.dom.body,x=>x.getAttribute&&x.getAttribute('aria-label')===lab);return g.map(x=>x.children.find(b=>b.textContent===t));};

module.exports=async function(){
  const s=suite('qc-v1-review8');
  const R=async(f,name)=>{try{await f();}catch(e){s.ok(name+': the section ran to the end',false,String(e&&e.message||e).slice(0,300));}};
  CLOCK.frozen=false;
  const seed=await buildSeed(CLOCK.t),POS=seed.pos;
  const fresh=()=>{const S=makeStore();Object.keys(seed.docs).forEach(k=>S.put(k,clone(seed.docs[k])));return S;};
  const opened=[];
  const page=async(S,u,o)=>{const P=await CK.page(S,u,o);opened.push(P);return P;};

  s.section('B1: one lock for every sort of a PO');
  await R(async()=>{
    const RS=POS.readyToSort,S=fresh(),P=await page(S,'qcteam'),say=()=>P.alerts().join(' | ');
    const D=()=>(S.get('pos/'+RS).qcDispositions||[]),passedOf=z=>D().filter(r=>r.size===z&&r.kind==='passed'&&!r.voidOf).reduce((a,r)=>a+r.qty,0);
    await P.go('ck-sort',RS);
    const before={S:passedOf('S'),M:passedOf('M'),L:passedOf('L')};
    const ten=(P,z)=>{P.press('Some pieces of size '+z+' go another way');P.type('qcsck-g-'+z+'-1',10);P.dom.click(segBtn(P,'Where this group of size '+z+' goes','Passed')[1]);};
    ten(P,'M');P.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint)");   // offline: the live listener has not redrawn yet
    // the save lands, the answer is lost, the PO cannot be read to ask
    P.R("__rt=runTransaction;runTransaction=async function(d,f){const r=await __rt(d,f);runTransaction=__rt;throw Object.assign(new Error('deadline'),{code:'unavailable'});};__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    P.press('Save all sizes');await P.pin('Haris');
    s.ok('B1 the all-sizes save landed and is not known',passedOf('M')===before.M+10&&/It is not known if this was saved/.test(P.text()),say()+' '+J([before,passedOf('M')]));
    const n=D().length;
    P.press('Save sort · size M');await tick(20);
    if(P.box())await P.pin('Haris');else await P.done();
    s.ok('B1 the other button is locked too: no second write of the same pieces',D().length===n&&passedOf('M')===before.M+10,'rows '+D().length+' wanted '+n+' M passed '+passedOf('M'));
    s.ok('B1 and it says so, as "not known", never "Not saved"',/It is not known if this was saved/.test(P.text())&&!/Not saved/.test(P.text()));
    // the reverse: a single-size save lost, then Save all sizes
    const S2=fresh(),Q=await page(S2,'qcteam'),D2=()=>(S2.get('pos/'+RS).qcDispositions||[]);
    await Q.go('ck-sort',RS);
    ten(Q,'M');Q.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint)");
    Q.R("__rt=runTransaction;runTransaction=async function(d,f){const r=await __rt(d,f);runTransaction=__rt;throw Object.assign(new Error('deadline'),{code:'unavailable'});};__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    Q.press('Save sort · size M');await Q.pin('Haris');
    const m=D2().length;
    Q.press('Save all sizes');await tick(20);if(Q.box())await Q.pin('Haris');else await Q.done();
    s.ok('B1 the reverse: Save all sizes after a lost single save writes nothing',D2().length===m,'rows '+D2().length+' wanted '+m);
  },'B1');

  opened.forEach(P=>{try{P.R("typeof qclStop==='function'&&qclStop()");}catch(e){}});
  return s;
};

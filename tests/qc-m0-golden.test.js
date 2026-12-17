/* QC M0 golden: the COMPLETE write set of the six classic QC writers (packRecord, qcRecord, qcResolveRework, bookTransfer,
   bstockAssign, bstockTransferCarton) for ONE person working a LEGACY PO alone, captured from the UNMODIFIED main (23 Dec 2026 base)
   BEFORE QC M0 changed them (tests/fixtures/qc-m0-golden.json). The new transactional writers must leave the same documents with the
   same keys and values. Normalised: ISO timestamps, millisecond numbers and the millisecond part of ids (the ids now carry a random suffix).
   Documented ADDITIVE differences, and only these: pos.bsBoxed (the per-size boxed counter the boxing writer adds) and
   bstock_cartons.itemCount (the line count a box writes, so a carton transfer sees a concurrent box). Legacy rows get NO u / at (those are written for flow:2 POs only). QC R0: rework resolution rows also carry `from` + `src` (additive; folded away before the comparison, see foldRework).
   Regenerate (only against code you trust): QC_M0_WRITE_GOLDEN=1 node tests/run.js qc-m0-golden */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const FIX=path.join(__dirname,'fixtures','qc-m0-golden.json');
const ALLOWED_EXTRA={'pos':['bsBoxed'],'bstock_cartons':['itemCount']};

function norm(v){
  if(Array.isArray(v))return v.map(norm);
  if(v&&typeof v==='object'){const o={};Object.keys(v).sort().forEach(k=>{o[k]=norm(v[k]);});return o;}
  if(typeof v==='number'&&v>1e12)return '<ms>';
  if(typeof v==='string'){
    if(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v))return '<iso>';
    return v.replace(/\d{13}(?:-(?=[a-z]*\d)[a-z0-9]{4}(?![a-z0-9]))?/g,'<T>');
  }
  return v;
}
async function capture(){
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);
  const f=makeDevice(S,'faizan','faizan'),h=makeDevice(S,'haris','haris');
  await f.refresh();await h.refresh();
  const steps=[];
  const rec=async(name,p)=>{const r=await p;steps.push({name,ok:r.ok,msg:r.msg});await f.refresh();await h.refresh();return r;};
  await rec('packRecord S20 M10',f.legacyReceive('PO-300',{S:20,M:10}));
  await rec('qcRecord S',h.dispose('PO-300','S',{passed:8,rafu:4,washing:2,bstock:2}));
  await rec('qcRecord M',h.dispose('PO-300','M',{passed:5,bstock:3}));
  await rec('rework S 3 -> barcode',h.rework('PO-300','S',3,'barcode'));
  await rec('rework S 2 -> bstock',h.rework('PO-300','S',2,'bstock'));
  await rec('bookTransfer S6 M2',f.transfer('PO-300',{S:6,M:2}));
  await rec('box S2 new carton',f.box('PO-300','S',2,'__new__'));
  await rec('box M3 existing carton',f.box('PO-300','M',3,'CTN-006'));
  await rec('carton out',f.cartonOut('CTN-006'));
  const docs={};
  ['pos','stock_transfers','bstock_items','bstock_cartons','counters'].forEach(c=>{S.colKeys(c).forEach(k=>{
    const d=S.docs.get(k);
    // only PO-300 and what the writers created; the other seeded POs are not touched by this run
    if(c==='pos'&&k!=='pos/PO-300')return;
    docs[norm(k)]=norm(d);});});
  const acts=[f,h].reduce((a,d)=>a.concat(d.app.run('__act')),[]);
  return norm({steps,docs,activity:acts.map(a=>({a:a.a,d:String(a.d).replace(/\d{13}/g,'<T>'),by:a.by}))});
}
// QC R0 (documented difference): a rework resolution row now also carries `from` (the bucket) and `src` (the group), and a resolution
// that spans two groups is written as one row per group. For the golden comparison those two additive keys are dropped and the rows
// of one entry (same dispId, size, kind) are summed back into one row, which must then equal the golden's single row.
function foldRework(c){
  Object.keys(c.docs).forEach(k=>{
    const d=c.docs[k];if(!d||!Array.isArray(d.qcDispositions))return;
    const out=[];
    d.qcDispositions.forEach(e=>{
      if(e.kind==='rework_to_barcode'||e.kind==='rework_to_bstock'){
        const x=Object.assign({},e);delete x.from;delete x.src;
        const prev=out[out.length-1];
        if(prev&&prev.dispId===x.dispId&&prev.size===x.size&&prev.kind===x.kind){prev.qty+=x.qty;return;}
        out.push(x);
      }else out.push(e);
    });
    d.qcDispositions=out;
  });
  return c;
}
function diffKeys(live,gold,where,out,allowed){
  if(gold&&typeof gold==='object'&&!Array.isArray(gold)&&live&&typeof live==='object'&&!Array.isArray(live)){
    Object.keys(gold).forEach(k=>{if(!(k in live))out.push(where+'.'+k+' MISSING');else diffKeys(live[k],gold[k],where+'.'+k,out,allowed);});
    Object.keys(live).forEach(k=>{if(!(k in gold)&&!allowed.some(a=>where.endsWith('')&&a===k))out.push(where+'.'+k+' EXTRA');});
  }else if(Array.isArray(gold)&&Array.isArray(live)){
    if(gold.length!==live.length)out.push(where+' length '+live.length+' vs '+gold.length);
    gold.forEach((g,i)=>diffKeys(live[i],g,where+'['+i+']',out,allowed));
  }else if(JSON.stringify(live)!==JSON.stringify(gold))out.push(where+' = '+JSON.stringify(live)+' vs golden '+JSON.stringify(gold));
}
module.exports=async function(){
  const s=suite('qc-m0-golden');
  const live=foldRework(await capture());
  if(process.env.QC_M0_WRITE_GOLDEN){fs.mkdirSync(path.dirname(FIX),{recursive:true});fs.writeFileSync(FIX,JSON.stringify(live,null,1));s.section('golden written');s.ok('written',true);return s;}
  const gold=JSON.parse(fs.readFileSync(FIX,'utf8'));
  s.section('every step succeeds, with the same message');
  gold.steps.forEach((g,i)=>s.ok('step "'+g.name+'" ok and same message ('+(live.steps[i]&&live.steps[i].msg)+')',live.steps[i]&&live.steps[i].ok===g.ok&&live.steps[i].msg===g.msg));
  s.section('every document: same keys and values (additive: pos.bsBoxed, bstock_cartons.itemCount only)');
  const out=[];
  Object.keys(gold.docs).forEach(k=>{if(!(k in live.docs)){out.push(k+' MISSING');return;}
    const al=ALLOWED_EXTRA[k.split('/')[0]]||[];diffKeys(live.docs[k],gold.docs[k],k,out,al);});
  Object.keys(live.docs).forEach(k=>{if(!(k in gold.docs))out.push(k+' EXTRA DOCUMENT');});
  s.ok('no difference from the golden'+(out.length?': '+out.slice(0,6).join(' | '):''),out.length===0);
  s.section('activity log rows are the same');
  s.ok('activity rows equal',JSON.stringify(live.activity)===JSON.stringify(gold.activity));
  return s;
};

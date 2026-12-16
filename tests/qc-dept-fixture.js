/* TEST-ONLY fixture for the QC Department shell (not a *.test.js; the runner skips it): new-style POs at QC in every state, their
   reconciliations and lots, and a tiny in-memory Firestore. Used by tests/qc-dept-shell.test.js and the smoke-layout fragments. */
'use strict';
const NOW=Date.UTC(2026,11,16,7,0,0);
const DAY=86400000;
/* ── POs, recon and lots for the model ── */
const iso=ms=>new Date(ms).toISOString();
function mkPo(id,o){
  const o2=Object.assign({id:id,fbKey:id,flow:2,poStatus:'in_production',currentStage:'qc',name:'Hoodie '+id,code:'GBH'+id.slice(-3),qty:70,
    sizes:{S:20,M:30,L:20},cutQty:{S:20,M:30,L:20},cutAt:iso(NOW-5*DAY),cutEntry:{committedAt:NOW-5*DAY,passId:'GP-1'},
    stages:{cutting:{done:true,doneAt:iso(NOW-5*DAY),doneBy:'uzaib'}},ts:NOW-9*DAY},o||{});
  return o2;
}
function sized(total,model){   // spread a total over S/M/L in the cut's proportions (20/30/20 of 70)
  const m=model||{S:20,M:30,L:20},sum=70;let left=total;const out={};
  ['S','M','L'].forEach((k,i)=>{const v=i===2?left:Math.round(total*m[k]/sum);out[k]=Math.min(v,m[k]);left-=out[k];});
  return out;
}
function recon(id,o){return Object.assign({fbKey:id,poId:id,status:'locked',rev:2,tolPct:2,tolBasis:'total',cutLock:null,lotCount:1,voidCount:0},o||{});}
function lot(id,sizes,o){
  const t=Object.keys(sizes).reduce((a,k)=>a+sizes[k],0);
  return Object.assign({fbKey:id+'-L'+Math.random().toString(36).slice(2,6),poId:id,seq:1,sizes:sizes,total:t,day:'2026-12-15',at:NOW-DAY,by:'faizan',byName:'Faizan',status:'live',src:'qc'},o||{});
}
function fixture(){
  const pos=[
    mkPo('PO-366',{qty:70,name:'Black Copper Hoodie'}),                                   // 69 of 70: ready, within tolerance
    mkPo('PO-367',{qty:120,cutQty:{S:30,M:50,L:40},sizes:{S:30,M:50,L:40},name:'Desert Cargo Pant',qcStartedAt:NOW-2*DAY}),   // 84 of 120: receiving
    mkPo('PO-368',{qty:90,cutQty:{S:30,M:30,L:30},sizes:{S:30,M:30,L:30},name:'Sand Linen Shirt'}),   // nothing started
    mkPo('PO-372',{qty:30,cutQty:{S:10,M:10,L:10},sizes:{S:10,M:10,L:10},name:'Ink Crew Tee'}),       // 30: under 40, exact match
    mkPo('PO-373',{currentStage:'bundling',name:'Healed PO'}),                              // live flow:2 still stored at bundling (reads as qc)
    mkPo('PO-374',{qty:100,cutQty:{S:30,M:40,L:30},sizes:{S:30,M:40,L:30},name:'Per size PO'}),            // older recon, no tolBasis: per-size rule
    mkPo('PO-360',{qty:80,cutQty:{S:20,M:40,L:20},sizes:{S:20,M:40,L:20},currentStage:'completed',name:'Grey Crew Sweat'}),   // closed 2 days ago
    mkPo('PO-355',{qty:60,cutQty:{S:20,M:20,L:20},sizes:{S:20,M:20,L:20},currentStage:'completed',name:'Old closed'}),      // closed 20 days ago
    mkPo('PO-380',{flow:undefined,name:'Legacy at QC'}),                                       // a legacy PO: never listed
    mkPo('PO-381',{currentStage:'cutting',cutEntry:undefined,cutAt:undefined,cutQty:undefined,stages:{cutting:{done:false}},name:'Not live'}),   // not at QC
    mkPo('PO-382',{poStatus:'reserved',currentStage:undefined,cutEntry:undefined,cutAt:undefined,cutQty:undefined,name:'Draft'})
  ];
  pos.forEach(p=>{Object.keys(p).forEach(k=>{if(p[k]===undefined)delete p[k];});});
  const rc=[
    recon('PO-366'),recon('PO-367'),recon('PO-372'),recon('PO-373'),
    recon('PO-374',{tolPct:undefined,tolBasis:undefined}),
    recon('PO-360',{status:'closed',closedAt:NOW-2*DAY}),recon('PO-355',{status:'closed',closedAt:NOW-20*DAY})
  ];
  rc.forEach(r=>{Object.keys(r).forEach(k=>{if(r[k]===undefined)delete r[k];});});
  const lots=[
    lot('PO-366',sized(69),{bundles:[{id:'329',size:'S',qty:20},{id:'330',size:'M',qty:29}]}),
    lot('PO-367',{S:20,M:34,L:30}),
    lot('PO-374',{S:30,M:30,L:40}),                          // total 100 of 100 but M is 10 short and L 10 over: the per-size rule says short
    lot('PO-360',{S:20,M:39,L:20}),lot('PO-355',{S:20,M:20,L:20}),
    lot('PO-373',sized(70))
  ];
  return{pos:pos,recon:rc,lots:lots};
}

/* ── a tiny in-memory Firestore for the page tests ── */
function makeStore(fx){
  const col={pos:fx.pos,po_qc_recon:fx.recon,po_qc_lots:fx.lots,shopify_articles:[],po_cut_jobs:[]};
  const log={reads:{},writes:[]};
  return{log,api:{
    db:{},doc:(db,...s)=>({path:s.join('/'),id:s[s.length-1]}),collection:(db,...s)=>({path:s.join('/')}),
    query:c=>({path:c.path}),orderBy:()=>({}),limit:()=>({}),where:()=>({}),
    getDocs:async q=>{log.reads[q.path]=(log.reads[q.path]||0)+1;const rows=col[q.path]||[];
      return{docs:rows.map(r=>({id:r.fbKey||r.id,data:()=>JSON.parse(JSON.stringify(r))})),metadata:{fromCache:false}};},
    getDoc:async r=>({id:r.id,exists:()=>false,data:()=>({}),metadata:{fromCache:false}}),
    setDoc:async r=>{log.writes.push(r.path);},updateDoc:async r=>{log.writes.push(r.path);},
    runTransaction:async()=>{log.writes.push('tx');}
  }};
}

module.exports={fixture,makeStore,NOW,DAY,mkPo,sized,recon,lot};

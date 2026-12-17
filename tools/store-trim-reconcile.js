#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────────────
   tools/store-trim-reconcile.js — READ-ONLY. Writes nothing to Firestore.

   Finds PO trim issues on SIZED store items and shows how much stock the OLD
   code (before the Dec 2026 fix in js/store.js) left behind. The old code gave
   every size Math.floor(qty / sizeCount), clamped at 0, so a 400 issue on a
   4-size item took 100 off, not 400. Nothing here corrects stock: it lists,
   an owner decides.

     # from a Firestore export (JSON: {store_items:[...], store_transactions:[...]}),
     # each row either the app's plain object or a REST document {name, fields}
     node tools/store-trim-reconcile.js --file export.json [--json]

     # or a REST read (GET only) with an owner's Firebase ID token
     GROOVY_OWNER_TOKEN=<id token> node tools/store-trim-reconcile.js --rest [--json]

   The token is read from the environment only (never an argument, never
   printed). The only network call is GET on documents/store_items and
   documents/store_transactions.

   WHAT IT CAN AND CANNOT TELL YOU
   · A PO trim issue is an `issued` movement on a sized item with NO `size`
     field (the manual screen writes one movement per size, with `size`).
   · Per movement it computes expected = qty and the old code's deduction =
     floor(qty/n)*n, n = the item's CURRENT size count. The difference is a
     LOWER BOUND on the under-deduction: the old code also clamped each size
     at 0, which took even less off an emptied size, and that is not recoverable
     from movements alone. If sizes were added/removed since, n may differ
     (labelled in the output).
   · It does not know what the shelf holds. Compare with a physical count.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');

// ── decode a Firestore REST value / document (same shape js/store.js reads) ──
function fromVal(v){
  if(v==null)return null;
  if('stringValue'in v)return v.stringValue;
  if('integerValue'in v)return Number(v.integerValue);
  if('doubleValue'in v)return v.doubleValue;
  if('booleanValue'in v)return v.booleanValue;
  if('nullValue'in v)return null;
  if('timestampValue'in v)return v.timestampValue;
  if('arrayValue'in v)return(v.arrayValue.values||[]).map(fromVal);
  if('mapValue'in v)return fromDoc({fields:v.mapValue.fields||{}});
  return null;
}
function fromDoc(d){
  if(!d||!d.fields)return d;           // already a plain object
  const o={};for(const[k,v]of Object.entries(d.fields))o[k]=fromVal(v);
  if(d.name)o._id=String(d.name).split('/').pop();
  return o;
}

const num=v=>{const n=parseFloat(v);return Number.isFinite(n)?n:0;};
const R=v=>Math.round(v*1e6)/1e6;

/* reconcile(items, txs) — pure. Returns
   {sizedItems:n, rows:[{itemCode,itemName,movements,issued,oldDeducted,underLowerBound,sizeCount,
     currentStock,perMovement:[{id,date,po,qty,oldDeducted,under,path}]}], totals} */
function reconcile(itemsIn,txsIn){
  const items=(itemsIn||[]).map(fromDoc);
  const txs=(txsIn||[]).map(fromDoc);
  const sized=new Map();
  for(const it of items)if(it&&it.sizeSpecific&&it.code)sized.set(it.code,it);
  const byItem=new Map();
  for(const t of txs){
    if(!t||t.type!=='issued')continue;
    const it=sized.get(t.itemCode);if(!it)continue;
    if(t.size!=null&&t.size!=='')continue;             // manual per-size movement: already exact
    const poId=t.poId||t.poRef||'';
    // the two auto paths: submitPoIssue (purpose "PO <id>", poId) and
    // submitPoBatchIssue (purpose "PO trim issue", poRef)
    const path=t.purpose==='PO trim issue'?'batch (Issue All Available Stock)':(t.poId?'PO trim issue screen':'unsized-movement on sized item (other/older path)');
    const n=Object.keys(it.sizes||{}).length;
    const qty=num(t.qty);
    const old=n?Math.floor(qty/n)*n:0;
    const row=byItem.get(t.itemCode)||{itemCode:t.itemCode,itemName:it.name||'',sizeCount:n,currentStock:R(Object.values(it.sizes||{}).reduce((s,v)=>s+num(v),0)),movements:0,issued:0,oldDeducted:0,underLowerBound:0,clampSuspect:false,perMovement:[]};
    row.movements++;row.issued=R(row.issued+qty);row.oldDeducted=R(row.oldDeducted+old);row.underLowerBound=R(row.underLowerBound+(qty-old));
    // each size was also clamped at 0 by the old code: a size now holding less than this movement's per-size
    // share could not have given it all (sizes then are unknown; this is a flag, not a number)
    const per=n?Math.floor(qty/n):0;
    const clampSuspect=Object.values(it.sizes||{}).some(v=>num(v)<per);
    if(clampSuspect)row.clampSuspect=true;
    row.perMovement.push({id:t._id||'',date:t.date||'',po:poId,qty,oldDeducted:old,under:R(qty-old),path,clampSuspect});
    byItem.set(t.itemCode,row);
  }
  const rows=[...byItem.values()].sort((a,b)=>b.underLowerBound-a.underLowerBound||a.itemCode.localeCompare(b.itemCode));
  const totals=rows.reduce((s,r)=>({movements:s.movements+r.movements,issued:R(s.issued+r.issued),oldDeducted:R(s.oldDeducted+r.oldDeducted),underLowerBound:R(s.underLowerBound+r.underLowerBound)}),{movements:0,issued:0,oldDeducted:0,underLowerBound:0});
  return{sizedItems:sized.size,itemsWithTrimIssues:rows.length,rows,totals};
}

function format(res){
  const L=[];
  L.push(`Sized items in the data: ${res.sizedItems}; with PO trim issues: ${res.itemsWithTrimIssues}`);
  L.push('item | movements | issued (recorded) | old code took (>= not exactly) | under-deducted (lower bound) | sizes now | stock now | clamp suspect');
  for(const r of res.rows)L.push(`${r.itemCode} ${r.itemName} | ${r.movements} | ${r.issued} | ${r.oldDeducted} | ${r.underLowerBound} | ${r.sizeCount} | ${r.currentStock} | ${r.clampSuspect?'YES - count the shelf':'no'}`);
  L.push(`TOTAL | ${res.totals.movements} | ${res.totals.issued} | ${res.totals.oldDeducted} | ${res.totals.underLowerBound}`);
  L.push('Lower bound only: per-size clamping at 0 and any change in the number of sizes are not recoverable from movements. Compare with a physical count before changing any stock.');
  return L.join('\n');
}

async function readRest(token){
  const base='https://firestore.googleapis.com/v1/projects/groovy-gatepass/databases/(default)/documents';
  async function list(col){
    const out=[];let pt='';
    do{
      const r=await fetch(`${base}/${col}?pageSize=300`+(pt?`&pageToken=${encodeURIComponent(pt)}`:''),{method:'GET',headers:{Authorization:'Bearer '+token}});
      if(!r.ok)throw new Error(`${col}: HTTP ${r.status}`);
      const d=await r.json();(d.documents||[]).forEach(x=>out.push(x));pt=d.nextPageToken||'';
    }while(pt);
    return out;
  }
  return{store_items:await list('store_items'),store_transactions:await list('store_transactions')};
}

async function main(argv){
  const json=argv.includes('--json');
  let data;
  const fi=argv.indexOf('--file');
  if(fi>=0)data=JSON.parse(fs.readFileSync(argv[fi+1],'utf8'));
  else if(argv.includes('--rest')){
    const tok=process.env.GROOVY_OWNER_TOKEN;
    if(!tok){console.error('Set GROOVY_OWNER_TOKEN (an owner Firebase ID token). Nothing was read.');process.exit(2);}
    data=await readRest(tok);
  }else{console.error('Usage: --file export.json | --rest   [--json]');process.exit(2);}
  const res=reconcile(data.store_items,data.store_transactions);
  console.log(json?JSON.stringify(res,null,2):format(res));
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exit(1);});
module.exports={reconcile,fromDoc,format};

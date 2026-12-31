/* ─────────────────────────────────────────────────────────────────────────
   PO trim issue on a SIZED item (Dec 2026).

   submitPoIssue and the PO request (now trpMove, js/po-trims-save.js) split the quantity they issue with
   Math.floor(qty/sizeCount) per size, clamped at 0: NL4 x 400 (4 sizes, only
   S holding stock) dropped stock by 100, not 400. The manual issue screen
   takes exactly what is entered per size. These drive the REAL handlers and
   read what they write to store_items, so a reverted fix fails by name.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');
const storeTx=require('./store-tx');

const BASE={
  allItems:[],allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],
  allStoreCategories:[],allPoIssueRequests:[],allPoEditRequests:[],allPoShortfalls:[],
  auth:{currentUser:{getIdToken:async()=>'tok'}},currentPage:'store',
  session:{u:'afnan',name:'Afnan',role:'owner'}
};
function app(items,pos){
  const writes=[];
  const a=loadApp({files:['js/store-stock-core.js','js/trims.js','js/store.js','js/po-trims-core.js','js/po-trims-save.js'],globals:Object.assign({},BASE,{
    doc:(d,n,id)=>({n,id}),
    runTransaction:storeTx(()=>a.ctx,(r,v)=>writes.push({url:'/'+r.n+'/'+encodeURIComponent(r.id),body:{fields:a.ctx.toFsFields(v)}})),
    allItems:items,allPOs:[],allActivePOs:pos||[],allPoIssueRequests:[],allTransactions:[],allPoShortfalls:[],allPoEditRequests:[],
    fetch:async(url,init)=>{
      if(init&&init.method==='PATCH')writes.push({url:String(url),body:JSON.parse(init.body)});
      return{ok:true,status:200,statusText:'OK',json:async()=>({documents:[]})};
    }
  })});
  a.writes=writes;
  // the doc written to store_items/<code>, decoded the way the app reads it
  a.itemWrite=code=>{
    const w=writes.filter(x=>/\/store_items\//.test(x.url)&&x.url.endsWith('/'+encodeURIComponent(code))).pop();
    return w?a.ctx.fromFsDoc({fields:w.body.fields}):null;
  };
  a.txWrites=()=>writes.filter(x=>/\/store_transactions\//.test(x.url)).map(x=>a.ctx.fromFsDoc({fields:x.body.fields}));
  return a;
}
const sum=o=>Object.values(o).reduce((s,v)=>s+(Number(v)||0),0);
const NL4=()=>({code:'NL4',name:'AAO Tops Label Black',unit:'pcs',sizeSpecific:true,sizes:{S:3000,M:0,L:0,XL:0}});

// Run the PO trim issue screen's submit for one line.
async function poIssue(a,item,qtyPerPiece,po){
  a.ctx.allItems.splice(0,a.ctx.allItems.length,item);
  a.run(`_poIssueData={po:${JSON.stringify(po)},tpl:{items:[{itemCode:${JSON.stringify(item.code)},qtyPerPiece:${qtyPerPiece}}]}}`);
  a.el('iss-chk-'+item.code.replace(/[^a-zA-Z0-9]/g,'_')).checked=true;
  await a.run('submitPoIssue()');
}
// Set aside the one line of a PO's request.
async function batchIssue(a,item,required,po){
  a.ctx.allItems.splice(0,a.ctx.allItems.length,item);
  if(po)a.ctx.allActivePOs.push(po);
  a.ctx.allPoIssueRequests.push({id:'R1',poId:po?po.id:'PO-9',status:'pending',snapshot:[{lineId:'L1',itemCode:item.code,itemName:item.name,required,issued:0}]});
  if(po)a.ctx.allPOs.push(po);
  const r=await a.run(`trpMove(${JSON.stringify(po?po.id:'PO-9')})`);if(!r.ok)throw new Error(r.error);
}

module.exports=async function(){
  const s=suite('store-po-trim-sized');

  s.section('NL4 issue of 400 takes 400 off stock (PO trim issue screen)');
  {
    const a=app([]);
    await poIssue(a,NL4(),1,{id:'PO-1',qty:400});
    const w=a.itemWrite('NL4');
    s.ok('the item was written',!!w);
    s.eq('total stock fell by exactly 400',3000-sum(w.sizes),400);
    s.eq('S is 2600',w.sizes.S,2600);
    s.eq('empty sizes stay 0, never negative',[w.sizes.M,w.sizes.L,w.sizes.XL].join(),'0,0,0');
    const tx=a.txWrites();
    s.eq('one movement recorded for 400',tx.length+':'+tx[0].qty,'1:400');
  }

  s.section('NL4 issue of 400 takes 400 off stock (Set aside all in stock)');
  {
    const a=app([]);
    await batchIssue(a,NL4(),400,null);
    const w=a.itemWrite('NL4');
    s.eq('total stock fell by exactly 400',3000-sum(w.sizes),400);
    s.eq('S is 2600',w.sizes.S,2600);
    s.eq('movement qty 400',a.txWrites()[0].qty,400);
  }

  s.section('the split follows the PO size run, like typing it on the manual screen');
  {
    const item=()=>({code:'NL1',name:'n',unit:'pcs',sizeSpecific:true,sizes:{S:1000,M:1000,L:1000,XL:1000}});
    const po={id:'PO-2',qty:100,cutQty:{S:10,M:40,L:40,XL:10}};
    const a=app([]);
    await poIssue(a,item(),1,po);
    const w=a.itemWrite('NL1');
    s.eq('S/M/L/XL 10/40/40/10',[1000-w.sizes.S,1000-w.sizes.M,1000-w.sizes.L,1000-w.sizes.XL].join('/'),'10/40/40/10');
    const b=app([]);
    await batchIssue(b,item(),100,po);
    const w2=b.itemWrite('NL1');
    s.eq('same through the batch path',[1000-w2.sizes.S,1000-w2.sizes.M,1000-w2.sizes.L,1000-w2.sizes.XL].join('/'),'10/40/40/10');
    // 7 over 3 equal sizes: whole numbers, total exact
    const c=app([]);
    await poIssue(c,{code:'X',name:'x',unit:'pcs',sizeSpecific:true,sizes:{S:50,M:50,L:50}},1,{id:'PO-3',qty:7,sizes:{S:1,M:1,L:1}});
    const w3=c.itemWrite('X');
    s.eq('remainder handled, total is 7',150-sum(w3.sizes),7);
    s.ok('every size still a whole number',Object.values(w3.sizes).every(Number.isInteger),JSON.stringify(w3.sizes));
  }

  s.section('a size that cannot give is topped up from the others; never below 0');
  {
    const a=app([]);
    await poIssue(a,{code:'Y',name:'y',unit:'pcs',sizeSpecific:true,sizes:{S:5,M:100,L:0}},1,{id:'PO-4',qty:60,cutQty:{S:30,M:15,L:15}});
    const w=a.itemWrite('Y');
    s.eq('total down 60',105-sum(w.sizes),60);
    s.ok('no size negative',Object.values(w.sizes).every(v=>v>=0),JSON.stringify(w.sizes));
    s.eq('S emptied, rest from M',w.sizes.S+'/'+w.sizes.L,'0/0');
    // asking for more than exists drains to 0 (the batch path caps at stock first)
    const b=app([]);
    await batchIssue(b,{code:'Z',name:'z',unit:'pcs',sizeSpecific:true,sizes:{S:30,M:20}},100,null);
    const w2=b.itemWrite('Z');
    s.eq('batch issues only what exists',50-sum(w2.sizes),50);
  }

  s.section('unsized items are unchanged');
  {
    const a=app([]);
    await poIssue(a,{code:'HT01',name:'Hangtag',unit:'pcs',sizeSpecific:false,balance:4600},2,{id:'PO-5',qty:150});
    s.eq('balance 4600 - 300',a.itemWrite('HT01').balance,4300);
    const b=app([]);
    await batchIssue(b,{code:'HT01',name:'Hangtag',unit:'pcs',sizeSpecific:false,balance:4600},300,null);
    s.eq('batch: 4600 - 300',b.itemWrite('HT01').balance,4300);
    s.ok('and no sizes appear',a.itemWrite('HT01').sizes===undefined);
  }

  s.section('fractional quantities are not truncated');
  {
    const a=app([]);
    await poIssue(a,{code:'TT-WG',name:'Twill grams',unit:'grams',sizeSpecific:true,sizes:{regular:4000,bold:5400}},0.5,{id:'PO-6',qty:5});
    // needed = ceil(0.5*5) = 3 on this screen (whole by design); the helper itself must keep fractions:
    const w=a.itemWrite('TT-WG');
    s.eq('screen: 3 taken',9400-sum(w.sizes),3);
    const r=a.run("_trimSizeDeduction({sizes:{S:10.5,M:4}},2.5,null)");
    s.eq('helper: 2.5 taken, not 2',r.deducted,2.5);
    s.eq('sizes S 8, M 4',r.sizes.S+'/'+r.sizes.M,'8/4');
    const r2=a.run("_trimSizeDeduction({sizes:{S:10,M:10}},5,{cutQty:{S:1,M:2}})");
    s.ok('a whole quantity stays in whole numbers per size',Number.isInteger(r2.sizes.S)&&Number.isInteger(r2.sizes.M)&&r2.deducted===5,JSON.stringify(r2));
    const r3=a.run("_trimSizeDeduction({sizes:{S:10,M:10}},1.5,{cutQty:{S:1,M:2}})");
    s.eq('fractional qty split exactly',r3.deducted,1.5);
  }

  s.section('tools/store-trim-reconcile.js (read-only core) on fixtures');
  {
    const {reconcile}=require('../tools/store-trim-reconcile.js');
    const items=[
      {code:'NL4',name:'AAO Tops Label Black',sizeSpecific:true,sizes:{S:2900,M:0,L:0,XL:0}},
      {code:'BL1',name:'Bottom',sizeSpecific:true,sizes:{S:10,M:10}},
      {code:'HT01',name:'Hangtag',sizeSpecific:false,balance:5}
    ];
    const txs=[
      {_id:'a',type:'issued',itemCode:'NL4',qty:400,poId:'PO-1',purpose:'PO PO-1'},
      {_id:'b',type:'issued',itemCode:'NL4',qty:10,poRef:'PO-2',purpose:'PO trim issue'},
      {_id:'c',type:'issued',itemCode:'NL4',qty:50,size:'S',poRef:'PO-3'},        // manual, exact: ignored
      {_id:'d',type:'received',itemCode:'NL4',qty:99},
      {_id:'e',type:'issued',itemCode:'HT01',qty:300,poId:'PO-1'},               // unsized: ignored
      {_id:'f',type:'issued',itemCode:'BL1',qty:7,poRef:'PO-4',purpose:'PO trim issue'}
    ];
    const r=reconcile(items,txs);
    s.eq('two sized items have trim issues',r.itemsWithTrimIssues,2);
    const nl4=r.rows.find(x=>x.itemCode==='NL4');
    s.eq('NL4 410 issued; floor rule alone = 408, lower bound 2',nl4.issued+'/'+nl4.oldDeducted+'/'+nl4.underLowerBound,'410/408/2');
    s.ok('manual per-size and received movements are not counted',nl4.movements===2);
    s.eq('BL1 7 over 2 sizes: old took 6',r.rows.find(x=>x.itemCode==='BL1').underLowerBound,1);
    s.eq('totals',r.totals.underLowerBound,3);
    s.ok('NL4 is flagged clamp-suspect (3 sizes sit at 0), BL1 is not',nl4.clampSuspect===true&&r.rows.find(x=>x.itemCode==='BL1').clampSuspect===false);
    // Firestore REST shaped rows decode the same
    const rest=reconcile(
      [{name:'x/store_items/NL4',fields:{code:{stringValue:'NL4'},sizeSpecific:{booleanValue:true},sizes:{mapValue:{fields:{S:{integerValue:'3000'},M:{integerValue:'0'},L:{integerValue:'0'}}}}}}],
      [{name:'x/store_transactions/t1',fields:{type:{stringValue:'issued'},itemCode:{stringValue:'NL4'},qty:{integerValue:'100'},poId:{stringValue:'PO-1'}}}]);
    s.eq('REST documents decode',rest.rows.length+':'+rest.rows[0].oldDeducted,'1:99');
  }

  return s;
};

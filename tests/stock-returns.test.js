/* What came back, in the restock sum: refused parcels, returns and exchanges. The real _siClean (js/shopify.js) and the real plan (js/stock-plan-data.js), made-up orders.
   Today is 2026-12-25. Lines are 40 days old unless said. Hand numbers are in the comments. */
'use strict';
const fs=require('fs'),path=require('path'),{suite}=require('./harness'),{app}=require('./stock-plan-data.test.js');
const J=JSON.stringify,F=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),SI=F('shopify.js'),AD=F('stock-plan-data.js'),MO=F('stock-money.js');
const DAY=n=>new Date(Date.parse('2026-12-25')+n*864e5).toISOString().slice(0,10);
const L=(order,sku,q,x)=>Object.assign({order_id:order,line_item_id:sku+order,sku,quantity:q,price:1000,order_created_at:DAY(-40)+'T12:00:00+05:00',financial_status:'paid',status_synced_at:'x'},x);
async function checks(si,ad,mo){
  const o={},A=app({si,ad}),R=c=>A.run(c);
  // what is kept (code-size: pieces) and what is set aside (kind: sku pieces)
  const clean=(lines,exchanges,orders)=>{A.ctx.__i={lineItems:lines,exchanges,orders};const c=R('_siClean(__i)');
    return{kept:c.lineItems.map(r=>r.nsku+' '+r.qty).join(','),out:c.excluded.map(x=>x.kind+' '+x.sku+' '+x.qty).join(','),q:c.quality};};
  const V={financial_status:'voided'},is=(c,kept,out)=>c.kept===kept&&c.out===out;
  let c=clean([L(1,'GX1-M',2,Object.assign({refunded_quantity:2},V))]);
  o['refused: voided, not cancelled, pieces refunded: sold and come back']=is(c,'','refused GX1-M 2')&&c.q.lineItems.refused===1&&c.q.lineItems.voided===0;
  o['refused in part: only the refunded pieces came back']=is(clean([L(1,'GX1-M',3,Object.assign({refunded_quantity:1},V))]),'','refused GX1-M 1,voided GX1-M 2');
  const can=[{_id:'1',cancelled_at:'x'}];
  o['cancelled: neither sold nor come back, also when it was paid back']=is(clean([L(1,'GX1-M',1,Object.assign({refunded_quantity:1},V))],null,can),'','voided GX1-M 1')&&is(clean([L(1,'GX1-M',1,{financial_status:'refunded'})],null,can),'','')&&is(clean([L(1,'GX1-M',1)],null,can),'','');
  o['cancelled is also read from the line itself']=is(clean([L(1,'GX1-M',1,Object.assign({refunded_quantity:1,cancelled_at:'x'},V))]),'','voided GX1-M 1');
  o['voided with nothing refunded: no sale and no return']=is(clean([L(1,'GX1-M',1,V)]),'','voided GX1-M 1')&&is(clean([L(1,'GX1-M',1,Object.assign({refunded_quantity:0},V))]),'','voided GX1-M 1');
  o['a part refund: one of three came back']=is(clean([L(1,'GX1-M',3,{refunded_quantity:1})]),'GX1-M 2','refunded GX1-M 1');
  // ── exchanges: order 9 sent the new piece for order 1 ──
  c=clean([L(1,'GX1-M',1),L(1,'GX1-L',1),L(1,'GX2-M',1),L(9,'GX1-L',1)],{9:'1'});
  o['exchange L for M: the M came back, the new L is kept']=is(c,'GX1-L 1,GX2-M 1,GX1-L 1','exchange GX1-M 1')&&c.q.exchange.units===1&&c.q.exchange.unknown===0&&c.q.lineItems.exchanged===1;
  o['exchange for the same size: that piece came back']=is(clean([L(1,'GX1-L',1),L(1,'GX2-M',1),L(9,'GX1-L',1)],{9:'1'}),'GX2-M 1,GX1-L 1','exchange GX1-L 1');
  o['exchange for another article: the only line of the original came back, one of its two pieces']=is(clean([L(1,'GX1-M',2),L(9,'GX2-S',1)],{9:'1'}),'GX1-M 1,GX2-S 1','exchange GX1-M 1');
  o['a refused exchange takes nothing off the original']=is(clean([L(1,'GX1-M',1),L(9,'GX1-L',1,{refunded_quantity:1})],{9:'1'}),'GX1-M 1','refunded GX1-L 1');
  c=clean([L(1,'GX1-M',1),L(1,'GX2-M',1),L(9,'GX3-S',1)],{9:'1'});
  o['several lines and no match: nothing taken off, counted as not known']=is(c,'GX1-M 1,GX2-M 1,GX3-S 1','')&&c.q.exchange.unknown===1&&/<strong>1<\/strong> exchanged pieces not taken off/.test((A.ctx.__q=c.q,R('_siCleanQualityHtml(__q)')));
  c=clean([L(1,'GX1-M',1),L(8,'GX1-L',1),L(9,'GX1-S',1)],{8:'1',9:'1'});
  o['two exchanges against one piece: it comes back once']=is(c,'GX1-L 1,GX1-S 1','exchange GX1-M 1')&&c.q.exchange.units===1&&c.q.exchange.unknown===1;
  o['never more than the line still has after its refunds']=is(clean([L(1,'GX1-M',3,{refunded_quantity:2}),L(9,'GX1-L',2)],{9:'1'}),'GX1-L 2','refunded GX1-M 2,exchange GX1-M 1');
  o['an exchange that was exchanged again: both old pieces came back']=is(clean([L(9,'GX1-L',1),L(8,'GX1-M',1),L(1,'GX1-S',1)],{9:'8',8:'1'}),'GX1-L 1','exchange GX1-M 1,exchange GX1-S 1');
  c=clean([L(9,'GX1-L',1)],{9:'1'});
  o['the original is outside the loaded days: nothing to do']=is(c,'GX1-L 1','')&&c.q.exchange.unknown===0;
  c=clean([L(1,'GX1-M',1),L(9,'GX1-L',1)]);const note=q=>{A.ctx.__q=q;return/Exchanges are not counted/.test(R('_siCleanQualityHtml(__q)'));};
  o['no list of exchanges: counted as before, and Data quality says so']=is(c,'GX1-M 1,GX1-L 1','')&&note(c.q)&&!note(clean([L(1,'GX1-M',1)],{}).q);
  o['every line is used or explained']=(l=>l.used+l.refused+l.exchanged+l.refunded+l.voided===l.total)(clean([L(1,'GX1-M',1),L(2,'GX1-M',1,Object.assign({refunded_quantity:1},V)),L(3,'GX1-M',1,V),L(4,'GX1-M',1,{financial_status:'refunded'}),L(9,'GX1-L',1)],{9:'1'}).q.lineItems);
  // ── the plan and the screens: 10 sold of GP902-M, 40 days ago: 2 refused, 1 sent back, 1 exchanged for an L, 1 voided (no sale) ──
  const B=app({si,ad,lines:li=>{li('GP902-M',6,-40);li('GP902-M',2,-40,{financial_status:'voided',refunded_quantity:2});li('GP902-M',1,-40,{refunded_quantity:1});li('GP902-M',1,-40,{order_id:'A1'});li('GP902-L',1,-36,{order_id:'X1'});li('GP902-M',1,-40,V);
    li('GP902-M',3,-35);li('GP902-M',5,-34,{refunded_quantity:5});li('GP902-M',4,-90);li('GP902-M',2,-91);}});
  B.run('_siExch={X1:"A1"};_siAxCache=null;_siLinesScope="full"');
  const p=()=>B.run('stkPlanNow()').missing.find(x=>x.code==='GP902').p;
  // ordered 35 to 90 days ago: 10 + the new L + 3 + 4 = 18; back 2 + 1 + 1 = 4. Not the 5 of 34 days ago, not the 2 of 91
  o['the plan: 4 of 18 came back: refused, sent back and exchanged, orders of 35 to 90 days ago']=p().ord===18&&p().rtd===4;
  o['the high returns alert counts the same pieces']=J(B.run('_siNaRet(_siAxIndex().map.get("GP902"),"2026-12-25")'))===J({ref:4,gross:18,rate:4/18});
  // all loaded days: 9 back of M. Kept M: 1 + 6 + 3 + 4 + 2 = 16
  const row=B.run('_siComputeSkuTable()').find(r=>r.sku==='GP902-M');
  o['SKU Table: 9 returned of 25']=row.refunds===9&&row.kept===16&&/>9 \(36%\)</.test(B.run('_siSoldCells(_siComputeSkuTable().filter(r=>r.sku==="GP902-M"))'))&&/title="Returned \(refused, sent back or exchanged\)"/.test(B.run('_siSkuHeadCells()'));
  const st=B.run('(a=>{let v=0,r=0;a.xdaily.forEach(d=>{v+=d.v;r+=d.r;});return[v,r,a.units];})(_siAxIndex().map.get("GP902"))');
  o['the Explorer: the same 9 returned, 1 voided, and the voided rate no longer holds the refused']=J(st)===J([1,9,17])&&B.run('_siAxIndex().quality.returns.units')===17;   // 9, and the 8 of GH901 in the shared fixture
  B.run(mo.slice(mo.indexOf('function stkmSalesNow'),mo.indexOf('function _stkmRates')));
  o['Money counts the same pieces as returned']=B.run('stkmSalesNow("2026-09-01","2026-12-24").get("GP902").back')===9;
  const was=p().rtd;B.run('_siExch=null');
  o['without the list of exchanges the same plan is counted again, one less came back']=was===4&&p().rtd===3&&p().ord===18;
  B.run('_siLineItems.forEach(l=>{delete l.status_synced_at;});_siAxCache=null');
  o['returns not synced: still not known']=p().rtd===null;
  return o;
}
module.exports=async function(){
  const s=suite('stock returns');s.section('refused, returned, exchanged');
  const o=await checks(SI,AD,MO);Object.keys(o).forEach(k=>s.ok(k,o[k]===true));
  s.section('each rule broken once');
  const brk=async(name,from,to,...labels)=>{
    const S=[SI,AD,MO],i=S.findIndex(x=>x.split(from).length===2);if(i<0){s.ok('break "'+name+'": its text stands once',false);return;}
    S[i]=S[i].replace(from,()=>to);let r;try{r=await checks(...S);}catch(e){s.ok('break "'+name+'" runs',false,e.message);return;}
    labels.forEach(l=>{const k=Object.keys(r).find(x=>x.startsWith(l));s.ok('break "'+name+'" is caught: '+l,!!k&&r[k]!==true);});
  };
  await brk('a refused parcel is only voided','refused=voi&&!dead&&xr>0','refused=false','refused:','the plan:','the Explorer:');
  await brk('a cancelled parcel is refused','refused=voi&&!dead&&xr>0','refused=voi&&xr>0','cancelled: neither');
  await brk('a cancelled paid order is a return','ref=!dead&&_siCleanIsRefunded(li)','ref=_siCleanIsRefunded(li)','cancelled: neither');
  await brk('the line\'s own cancel date is not read','dead=!!li.cancelled_at||','dead=','cancelled is also read');
  await brk('voided with nothing refunded is refused','dead&&xr>0','dead','voided with nothing');
  await brk('the whole voided line came back','Math.min(xr,xq)','xq','refused in part');
  await brk('the same size is taken first','(a.nsku===r.nsku)-(b.nsku===r.nsku)','(b.nsku===r.nsku)-(a.nsku===r.nsku)','exchange L for M');
  await brk('the only line is not used','old.length===1?old:[]','[]','exchange for another article');
  await brk('any line is used','old.length===1?old:[]','old','several lines and no match');
  await brk('more than the line has','const cut=Math.min(x.qty,n);if(!(cut>0))return;','const cut=n;','two exchanges against','never more than');
  await brk('pieces not known are not counted','q.exchange.unknown+=n;','','several lines','two exchanges against');
  await brk('the kept pieces are counted after the cuts','.map(r=>[r,r.qty]).forEach(([r,n])=>{','.forEach(r=>{let n=r.qty;','an exchange that was exchanged again');
  await brk('no list is not said','q.exchange.known=!!ex','q.exchange.known=true','no list of exchanges');
  await brk('the list is not part of the index','&&c.ex===_siExch','','without the list');
  await brk('young orders are counted','d<=retTo)ord','d<today)ord','the plan:');
  await brk('the alert counts young orders','_siAxDayAdd(today,-_SI_NA.retSettle),units','_siAxDayAdd(today,-1),units','the high returns alert');
  await brk('Money counts refunds only','_siIsBack(x)&&x.day>=from',"x.kind==='refunded'&&x.day>=from",'Money counts');
  await brk('SKU Table counts refunds only','if(_siIsBack(x))backMap',"if(x.kind==='refunded')backMap",'SKU Table:');
  return s;
};

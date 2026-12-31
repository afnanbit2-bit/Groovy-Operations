/* Booked by Packing against received (js/receive-compare.js, whrBooked and whrCompare in js/receive-core.js): the figures, who sees them, and that it only reads. Made-up data only. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const C=require('../js/receive-core.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8').replace(/\r\n/g,'\n'),J=JSON.stringify;
const TEE='GRV-TEE-BLK',HOOD='GRV-HOOD-OLV';
const move=(id,a,items,po,ts,status)=>({id,productCode:a,items:Object.entries(items).map(([size,qty])=>({size,qty})),poId:po,ts:ts||'2026-12-01T10:00:00Z',status:status||'booked'});
const got=(...lines)=>({lines});
const cmp=(moves,recs,pos)=>C.whrCompare(C.whrBooked(moves,pos||[]),recs),show=R=>R.map(r=>[r.k,r.a,r.z,r.exp,r.got,r.d].join(' '));
module.exports=()=>{
  const s=suite('receive-compare');
  s.eq('short, over, not booked, same: differences first',J(show(cmp([move('T1',TEE,{S:10,M:20,L:5},'PO-1')],[got(TEE+'|S|8|0',TEE+'|M|20|4',TEE+'|L|5|0',HOOD+'|L|3|0')]))),
    J(['short '+TEE+' S 10 8 -2','over '+TEE+' M 20 24 4','none '+HOOD+' L  3 0','same '+TEE+' L 5 5 0']));
  const none=cmp([],[got(TEE+'|M|3|0')])[0];s.eq('no booking: nothing to compare with, never an expected 0 and never Over',J([none.k,none.exp,none.d]),J(['none',null,0]));
  s.eq('a booked size of an article does not make its other sizes booked',cmp([move('T1',TEE,{S:1},'PO-1')],[got(TEE+'|M|1|0')]).find(r=>r.z==='M').k,'none');
  s.eq('bookings and receipts add up over many',J(show(cmp([move('T1',TEE,{M:10},'PO-1'),move('T2',TEE,{M:5},'PO-2')],[got(TEE+'|M|6|2'),got(TEE+'|M|7|0')]))),J(['same '+TEE+' M 15 15 0']));
  s.eq('the likely PO is the oldest open booking',cmp([move('T2',TEE,{M:5},'PO-NEW','2026-12-09T00:00:00Z'),move('T1',TEE,{M:5},'PO-OLD','2026-12-02T00:00:00Z')],[])[0].po,'PO-OLD');
  s.eq('booked and not one received: short by all of it',J(show(cmp([move('T1',TEE,{M:5},'PO-1')],[]))),J(['short '+TEE+' M 5 0 -5']));
  s.eq('a transfer that is not open any more is not expected',cmp([move('T1',TEE,{M:5},'PO-1','','closed')],[],[{id:'PO-1',code:TEE,stockTransfers:[{transferId:'T1',size:'M',qty:5}]}]).length,0);
  s.eq('the same transfer on the PO is not counted twice',cmp([move('T1',TEE,{M:5},'PO-1')],[],[{id:'PO-1',code:TEE,stockTransfers:[{transferId:'T1',size:'M',qty:5}]}])[0].exp,5);
  s.eq('a transfer that is only on the PO counts',J(show(cmp([],[],[{id:'PO-1',code:TEE,stockTransfers:[{transferId:'T9',size:'M',qty:5,ts:'2026-12-01T00:00:00Z'}]}]))),J(['short '+TEE+' M 5 0 -5']));
  s.eq('XXL and 2XL are one size, and small letters and spaces do not split an article',J(show(cmp([move('T1','grv-tee-blk ',{'2XL':4},'PO-1')],[got(TEE+'|XXL|4|0')]))),J(['same '+TEE+' 2XL 4 4 0']));
  s.eq('broken records are left out',cmp([{id:'x',status:'booked'},move('T1',TEE,{M:0,S:-2},'PO-1')],[{},got('broken')],[{id:'p'}]).length,0);
  // who sees it
  const files=['js/scan-box.js','js/receive-core.js','js/receive-stock.js','js/receive-compare.js'],app=(u,role)=>loadApp({files,session:{u,name:u,role}});
  s.eq('off for an owner until named',app('ammar','owner').run('whrCanCompare()'),false);
  s.eq('a named owner',app('ammar','owner').run("WHR_PILOT_USERS.push('ammar','umair');whrCanCompare()"),true);
  const U=app('umair','fulfillment');s.eq('never the warehouse login',U.run("WHR_PILOT_USERS.push('ammar','umair');whrCanCompare()"),false);
  s.eq('...not even with the view set, and no buttons for it',U.run("_whr.view='cmp';whrSectionHTML()"),'<div id="whr" class="whr"></div>');
  s.ok('an owner gets both views',/Receive<[\s\S]*Booked and received<[\s\S]*id="whr-cmp"/.test(app('ammar','owner').run("WHR_PILOT_USERS.push('ammar');_whr.view='cmp';whrSectionHTML()")));
  // it only reads
  const src=read('js/receive-compare.js');
  s.ok('no write of any kind',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction|fetch|httpsCallable)\(|tx\./.test(src));
  s.eq('it reads two collections',[...src.matchAll(/collection\(db,'([^']+)'/g)].map(m=>m[1]).join(),'stock_transfers,warehouse_receipts');
  s.ok('Inventory Intel and the booking do not know about receipts',!/warehouse_receipts|whrCompare|whrBooked/.test(read('js/shopify.js')+read('js/production.js')+read('js/pos.js')));
  const html=read('index.html');s.ok('loaded after what it uses, and kept for offline',html.indexOf('/js/receive-stock.js')<html.indexOf('/js/receive-compare.js')&&read('sw.js').includes("'/js/receive-compare.js'"));
  return s;
};

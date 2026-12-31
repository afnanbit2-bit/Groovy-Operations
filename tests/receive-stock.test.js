/* Receive stock, the page (js/receive-stock.js): who gets it, what it may write, how it is wired. Made-up data only.
   The counting is tests/receive-core.test.js, the rules tests/rules-emulator-receipts.js. Not proved here: a real screen or scanner. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8').replace(/\r\n/g,'\n');
const app=(u,role)=>loadApp({files:['js/scan-box.js','js/receive-core.js','js/receive-stock.js'],session:{u,name:u,role}});
module.exports=()=>{
  const s=suite('receive-stock'),src=read('js/receive-stock.js'),core=read('js/receive-core.js'),rules=read('firestore.rules');
  // off for everyone until a name is put in
  s.ok('switched off: the list of names is empty',/const WHR_PILOT_USERS=\[\];/.test(src));
  [['umair','fulfillment'],['ammar','owner'],['afnan','owner'],['mustafa','manager']].forEach(([u,r])=>s.eq(u+' sees nothing while it is off',app(u,r).run('whrCanLook()'),false));
  // on: the names in the list, and only those the rules let write
  const on=(u,r)=>app(u,r).run("WHR_PILOT_USERS.push('umair','ammar','mustafa');whrCanSave()");
  s.eq('umair may save when named',on('umair','fulfillment'),true);s.eq('an owner too',on('ammar','owner'),true);
  s.eq('an owner who is not named may not',on('afnan','owner'),false);s.eq('a manager may not, named or not',on('mustafa','manager'),false);
  s.ok('the same people as in the rules',/match \/warehouse_receipts\/\{doc\}[\s\S]*?allow create: if \(isOwner\(\) \|\| isFulfil\(\)\)/.test(rules));
  const names=app('umair','fulfillment').run('WHR_COUNTERS.join()');s.ok('the two counters are the ones in the rules',rules.includes("d.countedBy in ['"+names.split(',').join("', '")+"']"));
  // it writes receipts and nothing else
  s.eq('the only collection it names',[...new Set([...src.matchAll(/(?:doc|collection)\(db,'([^']+)'/g)].map(m=>m[1]))].join(),'warehouse_receipts');
  s.ok('every write is in a transaction',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|fetch)\(/.test(src+core)&&(src.match(/tx\.(set|update)\(/g)||[]).length===2);
  s.ok('no stock record is touched',!/stock_transfers|bookTransfer|shopify_inventory|inventory_article/.test(src+core));
  s.ok('no browser dialogs',!/\b(alert|confirm|prompt)\(/.test(src));
  s.ok('one barcode lookup: the Product Library\'s',/plibBars\(\)/.test(src)&&!/shopify_articles|collection\(db,'articles'/.test(src));
  // wired once
  const html=read('index.html'),sw=read('sw.js'),at=f=>html.indexOf('/js/'+f);
  ['receive-core.js','receive-stock.js'].forEach(f=>{s.ok(f+' is loaded and kept for offline',at(f)>0&&sw.includes("'/js/"+f+"'"));});
  s.ok('after what it uses',at('scan-box.js')<at('receive-stock.js')&&at('product-library.js')<at('receive-stock.js')&&at('receive-core.js')<at('receive-stock.js'));
  s.ok('server time is handed to the page',/import\{[^}]*\bserverTimestamp\b[^}]*\}from'\/assets\/vendor\/firebase-firestore/.test(html)&&/:runTransaction,serverTimestamp,/.test(html));
  s.ok('hostile text stays text',app('umair','fulfillment').run("_whrE('<img src=x onerror=1>\"')").indexOf('<')<0);
  return s;
};

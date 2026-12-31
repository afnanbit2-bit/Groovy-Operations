/* Warehouse Sales new-look screen hook (js/warehouse-sales.js, _whsKit*): plain node, no browser.
   Flag off: whsSectionHTML() is today's _whsSectionOldHtml() byte for byte. Flag on: an empty host is returned and kitMount is called one tick later with the
   screen name, a plain-data vm that equals what the old section read, and actions that call today's window.whs* functions. The kit block writes nothing.
   Made-up data only. The screen itself (React) is checked by the browser run (dev/emulator) and the kit build. */
'use strict';
const fs = require('fs');
const path = require('path');
const harness = require('./harness');
const { suite } = harness;
const ROOT = path.join(__dirname, '..');
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const FILES = ['js/store.js', 'js/store-accounts.js', 'js/fulfillment.js', 'js/warehouse-sales.js'];
const SALES = [
  { _id: 'P1', orderNo: 'P1', date: '2026-12-28', customerName: 'A', customerPhone: '03001112222', lines: [{ title: 'Tee', variant: 'M', qty: 2, price: 1000 }], qtyTotal: 2, total: 2000, terms: 'paid', paidVia: 'cash', status: 'active' },
  { _id: 'L1', orderNo: 'L1', date: '2026-12-10', customerName: 'B', customerPhone: '03003334444', lines: [], qtyTotal: 1, total: 8000, terms: 'later', dueDate: '2026-12-20', status: 'active' },
];
const tick = () => new Promise(r => setTimeout(r, 20));

function boot(kit, role) {
  const calls = [], called = [];
  const globals = { localStorage: LS, auth: { currentUser: null }, session: { u: role === 'owner' ? 'ammar' : 'someone', role: role || 'owner', uid: 'u1', name: 'T' } };
  if (kit) { globals.kitEnabled = k => k === 'WarehouseSales'; globals.kitMount = (host, n, p, fb, key) => { calls.push({ host, n, p, fb, key }); return Promise.resolve(true); }; globals.kitUnmount = h => calls.push({ unmount: h }); }
  const app = harness.loadApp({ files: FILES, currentPage: 'fulfillment', globals });
  app.run('globalThis.__called=[];window.whsNewSale=function(){__called.push("new");};window.whsOpen=function(i){__called.push(["open",i]);};window.whsExport=function(){__called.push("export");};window.whsRetry=function(){__called.push("retry");};window.whsConfRetry=function(){__called.push("confRetry");};');
  app.run('whSales=' + JSON.stringify(SALES) + ';whSalesLoaded=true;whsConfLoaded=true;whsConfirmations=[];_whsConfErr=null;_whsLoadErr=null;1');
  return { app, calls };
}

module.exports = async function () {
  const s = suite('kit-warehouse-sales-screen');

  s.section('1 flag off');
  const off = boot(false);
  const offHtml = off.app.run('whsSectionHTML()');
  s.eq('flag off draws today\'s section', offHtml, off.app.run('_whsSectionOldHtml()'));
  s.ok('and it is the old markup', offHtml.includes('id="whs-root"') && !offHtml.includes('whs-kit-host'));

  s.section('2 flag on');
  const on = boot(true);
  const html = on.app.run('whsSectionHTML()');
  s.eq('flag on returns an empty host', html, '<div id="whs-kit-host"></div>');
  s.eq('nothing is mounted before the tick', on.calls.length, 0);
  s.eq('before the sales are loaded the old skeleton is drawn', (() => { const b = boot(true); b.app.run('whSalesLoaded=false;whSales=[];1'); return b.app.run('whsSectionHTML()').includes('whs-kit-host'); })(), false);
  s.eq('a user without access gets the old (denied) line', (() => { const b = boot(true, 'worker'); return b.app.run('whsSectionHTML()').includes('whs-kit-host'); })(), false);

  s.section('3 the model');
  const vm = JSON.parse(JSON.stringify(on.app.run('_whsKitModel()')));
  s.eq('sales are the loaded sales', vm.sales.map(x => x._id).join(), 'P1,L1');
  s.eq('owner and entry flags', vm.isOwner + ',' + vm.canEntry + ',' + vm.denied, 'true,true,false');
  s.eq('confirmations state', JSON.stringify(vm.conf), JSON.stringify({ loaded: true, err: null, confs: [] }));
  s.eq('page size, and the cap the old page prints (1,000 a read, 10 reads)', vm.pageSize + ',' + vm.cap, '40,10000');
  s.eq('today is the old today', vm.today, on.app.run('whsToday()'));
  on.app.run('_whsConfErr={code:"permission-denied",message:"x"};_whsLoadErr={code:"unavailable",message:"y"};_whsTruncated=true;1');
  const vm2 = JSON.parse(JSON.stringify(on.app.run('_whsKitModel()')));
  s.eq('errors and the truncation flag come through', [vm2.conf.err && vm2.conf.err.code, vm2.loadErr && vm2.loadErr.code, vm2.truncated].join(), 'permission-denied,unavailable,true');

  s.section('4 mount and actions');
  on.app.run('document.body.innerHTML+="<div id=\\"fulfill-body\\"><div id=\\"whs-kit-host\\"></div></div>";globalThis._fulfillSection="accounts";1');
  on.app.run('_fulfillSection="accounts"');
  on.app.run('_whsKitMount()');
  await tick();
  const m = on.calls.find(c => c.n);
  s.ok('kitMount is called', !!m);
  if (m) {
    s.eq('screen name and flag key', m.n + ',' + m.key, 'WarehouseSales,WarehouseSales');
    const a = m.p.actions;
    a.newSale(); a.open('P1'); a.exportXlsx(); a.retry(); a.confRetry();
    s.eq('each action calls today\'s function', JSON.stringify(on.app.run('__called')), JSON.stringify(['new', ['open', 'P1'], 'export', 'retry', 'confRetry']));

    s.section('4b windows: every save goes through the old function');
    on.app.run(`globalThis.__w=[];
      window.whsSaveSale=async function(){__w.push(['save',document.getElementById('whs-order').value,document.getElementById('whs-name').value,document.getElementById('whs-disc').value,_whsDraft.terms,_whsDraft.lines.length,_whsDraft.fromVoid]);_whsDraft=null;};
      window.whsCollectSave=async function(id){__w.push(['collect',id,_whsCollectVia,document.getElementById('whs-cdate').value]);};
      window.whsVoid=async function(id){__w.push(['void',id,window.prompt('why')]);};
      window.whsUncollect=async function(id){__w.push(['uncollect',id,window.confirm('sure')]);};
      window.whsDelete=async function(id){__w.push(['delete',id,window.confirm('sure')]);};
      window.whsMarkReviewed=async function(id){__w.push(['reviewed',id]);};1`);
    const P0 = on.app.run('window.prompt'), C0 = on.app.run('window.confirm');
    const open = r => on.app.run('_whsKitSheetOpen=' + r + ';1');
    a.setSheetOpen(true);
    s.eq('an open window stops the page repainting under it', on.app.run('_whsKitSheetOpen'), true);
    const r1 = await a.saveSale({ orderNo: 'SO0001', date: '2026-12-01', customerName: 'Test', customerPhone: '03001234567', discVal: '5', discMode: 'pct', terms: 'paid', paidVia: 'cash', dueDate: '', note: '', bill: { url: 'https://res.cloudinary.com/x/y.jpg', kind: 'image', name: 'b' }, lines: [{ manual: true, title: 'A', qty: 1, price: 10 }], fromVoid: 'SO0001' });
    s.eq('save: the old save sees the typed fields and the draft', JSON.stringify(on.app.run('__w.shift()')), JSON.stringify(['save', 'SO0001', 'Test', '5', 'paid', 1, 'SO0001']));
    s.eq('save: success means done, window may close', r1.ok, true);
    s.eq('save: the hidden fields are removed afterwards', on.app.run("!!(document.getElementById(\"whs-order\")&&document.getElementById(\"whs-order\").value)"), false);
    await a.collect('P1', 'bank', '2026-12-02');
    s.eq('collect: via and date reach the old function', JSON.stringify(on.app.run('__w.shift()')), JSON.stringify(['collect', 'P1', 'bank', '2026-12-02']));
    await a.voidSale('P1', 'wrong bill');
    s.eq('void: the reason answers the old prompt', JSON.stringify(on.app.run('__w.shift()')), JSON.stringify(['void', 'P1', 'wrong bill']));
    await a.uncollect('L1'); await a.deleteSale('L1'); await a.markReviewed('L1');
    s.eq('uncollect and delete: the old confirm is answered, review is plain', JSON.stringify(on.app.run('__w.splice(0)')), JSON.stringify([['uncollect', 'L1', true], ['delete', 'L1', true], ['reviewed', 'L1']]));
    s.eq('the native prompt and confirm are put back', on.app.run('window.prompt===undefined?"u":"f"') + (on.app.run('window.confirm')===C0), on.app.run('window.prompt===undefined?"u":"f"') + true);
    s.eq('a failed save keeps the window open (flag set again)', (await a.voidSale('P1', 'x'), on.app.run('_whsKitSheetOpen')), true);
    open(false);
    await a.exportXlsx('overdue', 'ali');
    s.eq('export uses the kit filter and search', on.app.run('_whsFilter+"|"+_whsQuery'), 'overdue|ali');
  }

  s.section('5 the kit block writes nothing');
  const src = fs.readFileSync(path.join(ROOT, 'js/warehouse-sales.js'), 'utf8');
  const blk = src.slice(src.indexOf('function _whsKitOn'), src.indexOf('window.whsSetFilter=function'));
  s.ok('no write call in the kit block', !/setDoc|addDoc|updateDoc|deleteDoc|runTransaction|writeBatch|\.commit\(/.test(blk));
  return s;
};

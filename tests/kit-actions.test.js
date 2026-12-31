/* The kit's three action parts on real screens (30 Dec 2026): hold to confirm on Delete PO (js/pos.js poAskHold), the drop area for the bill of a warehouse sale
   (js/warehouse-sales.js _whsMountDrop), the save button of the returns scan (js/warehouse-returns.js rs.retry). Plain node, with a stand-in for kitMount.
   Proves: with the kit off every place is exactly as before; with it on the same functions run, once, and only after the answer; a kit that does not load gives
   today's version back. Not proved here: the hold itself, the drag, the looks (tests/parts.mjs of the kit repo and the browser walk). */
'use strict';
const fs = require('fs');
const path = require('path');
const { loadApp, suite, ROOT } = require('./harness');
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const tick = () => new Promise(r => setTimeout(r, 0));
const PO = { id: 'PO-900', fbKey: 'PO-900', qty: 40, poStatus: 'in_production', currentStage: 'cutting' };

function kit(a, on) {   // a stand-in kit: remembers the mounts, draws nothing
  
  a.run('var __m=[],__u=0,__prep=[],__dlg=null,__yes=false,__bad=false;var __ge=document.getElementById;document.getElementById=function(i){return i==="po-dlg"?(__dlg||null):__ge.call(document,i);};'
    + 'kitEnabled=function(k){return ' + (on ? 'k==="HoldConfirm"||k==="BillDrop"' : 'false') + ';};kitPrepare=function(k){__prep.push(k);};kitUnmount=function(){__u++;};'
    + 'kitMount=function(h,s,p,f,k){__m.push({h:h,s:s,p:p,f:f,k:k});return Promise.resolve(true);};');
}
function posApp(on, held) {
  const a = loadApp({ files: ['js/shared.js', 'js/auth.js', 'js/pos.js'], globals: { localStorage: LS } });
  a.run('kitEnabled=0;kitPrepare=0;kitUnmount=0;kitMount=0;');
  kit(a, on);
  a.run('__del=[];__ask=[];allPOs=[' + JSON.stringify(PO) + '];_poCanDelete=function(){return true;};_poLinkedRecords=async function(){return{failed:[],total:0,counts:{}};};'
    + '_poReservedFabric=function(){return ' + JSON.stringify(held || { rolls: 0, codes: [] }) + ';};fabReleaseForPO=async function(id,c){__del.push("rolls:"+c.length);return c.length;};'
    + 'db={};doc=function(d,c,i){return c+"/"+i;};deleteDoc=async function(r){__del.push(r);};logActivity=async function(){};loadData=async function(){};window.showPage=function(){};'
    + 'poAsk=function(m,o){__ask.push({m:m,o:o});return Promise.resolve(__yes?{ok:true,value:""}:null);};');
  return a;
}
const J = (a, e) => JSON.parse(a.run('JSON.stringify(' + e + ')'));

module.exports = async function () {
  const s = suite('kit-actions');

  s.section('Delete PO: hold to confirm');
  {
    const a = posApp(false);
    await a.run('window.deletePO("PO-900","PO-900")');
    s.ok('kit off: today\'s question, in the same words, and No deletes nothing', J(a, '__ask').length === 1 && J(a, '__ask')[0].m === 'Delete PO PO-900? Cannot be undone.' && J(a, '__ask')[0].o.danger === true && J(a, '__ask')[0].o.ok === 'Delete PO' && J(a, '__del').length === 0 && a.run('__m.length') === 0);
    a.run('__yes=true'); await a.run('window.deletePO("PO-900","PO-900")');
    s.eq('kit off: Yes deletes it', J(a, '__del').join(), 'pos/PO-900');
  }
  {
    const a = posApp(true, { rolls: 2, codes: ['R1', 'R2'] });
    a.run('__p=window.deletePO("PO-900","PO-900")'); await tick(); await tick();
    s.ok('kit on: the hold dialog is asked, not the old question', a.run('__m.length') === 1 && a.run('__m[0].s') === 'HoldConfirm' && a.run('__m[0].k') === 'HoldConfirm' && a.run('__ask.length') === 0);
    const vm = J(a, '__m[0].p.vm');
    s.ok('the PO number stands beside the button and the rolls that go back are named', vm.subject === 'PO-900' && vm.title === 'Delete PO PO-900?' && /^Cannot be undone\.\n\n2 fabric roll/.test(vm.body) && /R1, R2/.test(vm.body) && vm.action === 'Delete PO', JSON.stringify(vm));
    s.eq('nothing is deleted while it is open', J(a, '__del').length, 0);
    a.run('__m[0].p.onAnswer(true);__m[0].p.onAnswer(true)'); await a.run('__p'); await tick();
    s.eq('a full hold: the rolls go back, then the PO goes, once', J(a, '__del').join(), 'rolls:2,pos/PO-900');
    s.eq('the dialog is taken away once', a.run('__u'), 1);
  }
  for (const [what, ans] of [['Cancel', 'false'], ['any answer that is not a clear yes', '1']]) {
    const a = posApp(true);
    a.run('__p=window.deletePO("PO-900","PO-900")'); await tick(); await tick();
    a.run('__m[0].p.onAnswer(' + ans + ')'); await a.run('__p');
    s.eq(what + ': nothing is deleted', J(a, '__del').length, 0);
  }
  {
    const a = posApp(true);
    a.run('__p=window.deletePO("PO-900","PO-900")'); await tick(); await tick();
    a.run('__m[0].f();__m[0].f()'); await a.run('__p');
    s.ok('the kit does not load: today\'s question instead, once, and its No is kept', a.run('__ask.length') === 1 && J(a, '__ask')[0].o.danger === true && J(a, '__del').length === 0);
    a.run('__m[0].p.onAnswer(true)'); await tick();
    s.eq('a late answer of the dialog changes nothing', J(a, '__del').length, 0);
  }
  {
    const a = posApp(true); a.run('__dlg={}');
    await a.run('window.deletePO("PO-900","PO-900")');
    s.ok('another question is open: no second one, nothing deleted', a.run('__m.length') === 0 && J(a, '__del').length === 0);
    const b = posApp(true); b.run('_poCanDelete=function(){return false;}'); await b.run('window.deletePO("PO-900","PO-900")');
    s.ok('not allowed to delete: no question at all', b.run('__m.length') === 0 && J(b, '__del').length === 0);
    const c = posApp(true); c.run('_poLinkedRecords=async function(){return{failed:[],total:3,counts:{}};};_poLinkSummary=function(){return "3 records";};_poCanCancel=function(){return false;}'); await c.run('window.deletePO("PO-900","PO-900")');
    s.ok('linked records: refused before the hold, as before', c.run('__m.length') === 0 && J(c, '__del').length === 0);
  }

  s.section('the bill of a warehouse sale: drop area');
  const sale = on => {
    const a = loadApp({ files: ['js/shared.js', 'js/warehouse-sales.js'], currentPage: 'fulfillment', globals: { localStorage: LS, auth: { currentUser: null } } });
    a.run('kitEnabled=0;kitPrepare=0;kitUnmount=0;kitMount=0;'); kit(a, on);
    a.run('session={uid:"u",u:"umair",name:"Sample",role:"fulfillment"};whSales=[];whSalesLoaded=true;_whsCatalog=[];_whsLoadCatalog=function(){};whsCanEntry=function(){return true;};__up=[];'
      + '_whsUpload=async function(f){__up.push(f.name);if(__bad)throw new Error("no");return{url:"https://res.cloudinary.com/deww4lpym/image/upload/v1/x.pdf",format:"pdf"};};');
    a.run('var __row=document.getElementById("whs-billrow");__row.firstElementChild={parentNode:__row,style:{}};window.whsNewSale()');
    return a;
  };
  {
    const a = sale(false), html = a.run('_whsFormHTML()');
    s.ok('kit off: the two buttons of today, and nothing is mounted', a.run('__m.length') === 0 && /id="whs-bill-cam" type="file" accept="image\/\*" capture="environment"/.test(html) && /id="whs-bill-file" type="file" accept="image\/\*,application\/pdf,\.pdf"/.test(html) && /class="whs-billrow"/.test(html));
  }
  {
    const a = sale(true);
    s.ok('kit on: the area takes photos and PDFs up to the same 15 MB', a.run('__m.length') === 1 && a.run('__m[0].s') === 'BillDrop' && J(a, '__m[0].p.vm').accept === 'image/*,application/pdf,.pdf' && J(a, '__m[0].p.vm').maxSize === 15 * 1048576);
    await a.run('__m[0].p.actions.pick({name:"bill.pdf",type:"application/pdf",size:900})');
    s.ok('a file goes through today\'s upload and is attached; the area is left alone', a.run('__up.join()') === 'bill.pdf' && a.run('_whsDraft.bill.kind') === 'pdf' && a.run('__m.length') === 1);
    a.run('window.whsBillClear()');
    s.ok('"remove" on the status line empties the area too', a.run('_whsDraft.bill') === null && a.run('__m.length') === 2 && a.run('__m[1].p.vm.round') === a.run('__m[0].p.vm.round') + 1);
    a.run('__bad=true'); await a.run('__m[1].p.actions.pick({name:"b2.pdf",type:"application/pdf",size:900})');
    s.ok('a failed upload empties the area and says why below', a.run('__m.length') === 3 && a.run('_whsDraft.bill') === null && /did not upload/.test(a.el('whs-bill-st').innerHTML));
    a.run('__bad=false'); await a.run('__m[2].p.actions.pick({name:"b3.pdf",type:"application/pdf",size:900})'); a.run('__m[2].p.actions.clear()');
    s.ok('Remove in the area takes the bill off, without a redraw', a.run('_whsDraft.bill') === null && a.run('__m.length') === 3);
    a.run('__m[2].f()');
    s.ok('the kit does not load: the two buttons of today', /whs-bill-cam/.test(a.run('__row.innerHTML')) && a.run('_whsDropHost') === null && a.el('whs-billrow').classList.contains('whs-billrow'));
  }

  s.section('off for everyone');
  const mountJs = fs.readFileSync(path.join(ROOT, 'js/kit-mount.js'), 'utf8');
  s.ok('no pilot list names HoldConfirm or BillDrop', !/HoldConfirm|BillDrop/.test(mountJs));
  const ret = fs.readFileSync(path.join(ROOT, 'js/warehouse-returns.js'), 'utf8');
  s.ok('returns: "Retry" is only for a save that did not reach the server, never for a form that is not complete', /rs\.retry=code==='failed'\|\|code==='offline';/.test(ret));
  return s;
};

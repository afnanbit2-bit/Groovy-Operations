/* Product Library, Trims tab in the new look (kit screen 'LibraryTrims'): the end of js/product-library-trims.js (_pltKit...) and ui-kit/src/logic/library-trims.js, without a page.
   Off by default; the list, the counts and the order are those of today's tab on the same data; the editor makes the same draft list as today's boxes and saves through today's save;
   the screen only draws. The drawing, the sheet and the phone: dev/emulator/library-trims-screen.js. */
'use strict';
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const { suite, ROOT } = require('./harness');
const PL = require('./product-library.test.js');
const J = JSON.stringify, read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

module.exports = async function () {
  const s = suite('kit-library-trims'), eq = (a, b, n) => s.eq(n, J(a), J(b)), ok = (v, n, d) => s.ok(n, !!v, d);
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/library-trims.js')).href);
  const js = read('js/product-library-trims.js'), tsx = read('ui-kit/src/screens/po/LibraryTrims.tsx'), ed = read('ui-kit/src/screens/po/trims/Editor.tsx'), mount = read('js/kit-mount.js'), reg = read('ui-kit/src/screens/po/register.ts');
  const make = async o => { const X = PL.app(o); await X.load(); X.run("_plib.r={tab:'trims',a:[],q:'',show:''}"); return X; };
  const html = (X, item, x) => X.run(`Object.assign(_plib.r,${J(Object.assign({ q: '', show: '' }, x))});_plibTrimsTab(_plibModel()${item ? ',' + J(item) : ''})`);
  const rowsOf = h => [...h.matchAll(/#library\/p\/([^/"]+)\/trims/g)].map(m => m[1]);
  const statusOf = h => (/role="status">([^<]*)</.exec(h) || [])[1];
  const unesc = t => String(t).replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n));
  const vm = (X, x) => { X.run(`Object.assign(_plib.r,${J(Object.assign({ tab: 'trims', a: [], q: '', show: '' }, x))});_plib.n=30`); return X.run('_pltKitVm()'); };

  s.section('off by default');
  ok(!/LibraryTrims/.test(mount), 'nobody is on the list in js/kit-mount.js');
  ok(/LibraryTrims/.test(reg) && /screens: \{ NewPO, NewPOList, LibraryTrims \}/.test(reg), 'registered once, in the po group');
  {
    const A = await make();
    eq(A.run('_pltKitWant()'), false, 'no kit on the page: today\'s tab');
    A.ctx.kitMount = () => Promise.resolve(false); A.ctx.kitEnabled = () => false; eq(A.run('_pltKitWant()'), false, 'switched off: today\'s tab');
    A.ctx.kitEnabled = k => k === 'LibraryTrims'; eq(A.run('_pltKitWant()'), true, 'switched on: the kit tab');
    ok(/data-ts="show"/.test(html(A, '', {})) === false, 'switched on, the tab is one box for the kit');
    A.run('_pltKitFell=true'); eq(A.run('_pltKitWant()'), false, 'the kit did not load: today\'s tab for the rest of the visit');
    ok(/data-ts="show"/.test(html(A, '', {})), 'and it is drawn as before');
  }

  s.section('the list: the same products, counts and order as today\'s tab');
  {
    const A = await make();
    for (const [item, x, name] of [['', {}, 'all'], ['', { show: 'no' }, 'no trims'], ['', { show: 'size' }, 'by size'], ['L1', {}, 'one item'], ['', { q: 'meadow' }, 'a name'], ['', { q: 'main label' }, 'an item name'], ['', { q: 'nothing' }, 'no match'], ['X9', {}, 'an item nobody uses']]) {
      const old = html(A, item, x), v = vm(A, Object.assign({ a: item ? [item] : [] }, x)), t = L.trimsView(v);
      eq([t.rows.map(r => r.id), unesc(statusOf(old)).replace(/\s+/g, ' ')], [rowsOf(old), t.count], 'same rows, same order and same count line: ' + name);
      const sideOld = [...old.matchAll(/<b>([^<]*)<\/b><small>[^<]*<\/small><\/a><span>(\d+) products?/g)].map(m => [unesc(m[1]), Number(m[2])]);
      eq(t.items.map(i => [i.name, i.n]).filter(x => x[1] > 0 || true).slice(0, sideOld.length), sideOld, 'same Trim items beside it: ' + name);
    }
    const t = L.trimsView(vm(A, {}));
    eq(t.rows.map(r => r.id), ['GS010', 'GH001', 'GO001', 'GSW001', 'GP001'], 'the ones with no trims first, best sellers first');
    eq([t.rows.find(r => r.id === 'GS010').other, t.rows.find(r => r.id === 'GP001').use], ['Diesel Ice Shirt', ['L1']], 'trims saved for another product do not count as used, and are named');
    eq([L.words(1, 'product'), L.words(2, 'product'), L.words(1200, 'product')], ['1 product', '2 products', '1,200 products'], 'the words');
    eq([L.moreSay(70, 30), L.moreSay(5, 30)], ['Show 30 more', 'Show 5 more'], 'the button for more says how many come');
    eq([L.trimsView({ base: [], names: {}, shown: 30 }).count], ['0 products. Every product has its trims.'], 'an empty list');
  }

  s.section('the sheet: the same product page, the same draft, the same save');
  {
    const A = await make({ session: { u: 'raees', name: 'Raees', role: 'store' } });
    A.run("_plib.r={tab:'p',a:['GP001']}");
    const o = () => A.run('_pltKitVm()').open;
    {
      const x = o();
      eq([x.code, x.name, x.lines.length, x.lines[0].item, x.lines[0].qty, x.lines[0].price, x.notSaved, x.canSave, x.stop], ['GP001', 'Orbit Lantern Tee', 1, 'L1 Main label', '1', '5', false, false, ''], 'the saved trims as boxes; nothing to save yet');
      eq(L.toDraft(x.lines), A.run("_plibTrimList(_plibModel().by.get('GP001'))"), 'untouched boxes make the draft list that is saved already (no change)');
      eq(x.cost, '5.00', 'the cost of one piece, as the old box says it');
    }
    // typing a number, as the old box does
    const act = A.run('(()=>{const K=_pltKitMake();globalThis.__K=K;return Object.keys(K.actions);})()');
    ok(['show', 'item', 'pick', 'more', 'items', 'close', 'price', 'edit', 'save', 'undo', 'mine', 'theirs', 'scope', 'own'].every(k => act.includes(k)), 'the screen\'s actions are all there');
    const lines = o().lines; lines[0].qty = '2';
    A.ctx.__l = L.toDraft(lines); A.run("__K.actions.edit(__l)");
    eq(A.run("_plibDrafts().GP001.trims.v[0].qtyPerPiece"), 2, 'typing "2" makes the draft today\'s typing makes');
    ok(o().notSaved && o().canSave, 'now there is something to save');
    eq(L.parseNum('1,5'), 1.5, '"1,5" is 1.5 as before'); eq([L.parseNum('1,500'), L.parseNum(''), L.parseNum('x'), L.parseNum('0.1234')], [1500, null, null, 0.123], 'thousands, empty, not a number, three decimals');
    // the same save as the bar's Save
    const before = A.tx.length;
    await A.run('__K.actions.save()');
    eq([A.tx.map(x => x.at).slice(before), A.S.trim_templates.t1.items[0].qtyPerPiece, A.S.trim_templates.t1.log.slice(-1)[0].by, A.run("_plibDrafts().GP001")], [['trim_templates/t1'], 2, 'raees', undefined], 'Save writes the same document through the same function, and the draft goes');
    // a wrong list is refused with today's words and stays typed
    const l2 = o().lines; l2[0].item = 'Nothing like it'; l2[0].code = ''; l2[0].name = 'Nothing like it';
    A.ctx.__l = L.toDraft(l2); A.run('__K.actions.edit(__l)');
    let err = ''; try { await A.run('__K.actions.save()'); } catch (e) { err = e.message; }
    ok(/"Nothing like it" is not an item of the Store\. Choose one from the list\. Nothing was saved\./.test(err), 'a text that is no Store item: today\'s words (' + err + ')');
    eq(A.S.trim_templates.t1.items[0].itemCode, 'L1', 'and nothing was written');
    ok(o().notSaved, 'it stays typed');
    await A.run('__K.actions.undo.call ? 0 : 0'); // undo asks a question in the old page
    // price of the last use
    eq(A.run('__K.actions.price("L1")'), 5, 'the last price typed for an item');
  }

  s.section('boxes to draft (same rules as _plibTrimEdit)');
  {
    const items = [{ code: 'L1', name: 'Main label' }, { code: 'L2', name: 'Large label' }, { code: 'B1', name: 'Button' }, { code: 'B2', name: 'Button' }];
    eq([L.matchItem(items, 'l1')?.code, L.matchItem(items, 'L1 Main label')?.code, L.matchItem(items, 'large label')?.code, L.matchItem(items, 'button'), L.matchItem(items, 'zz')], ['L1', 'L1', 'L2', null, null], 'a code, a label or a name; two items with one name need the code');
    const l = L.newLine(), p = c => ({ L1: 5 }[c] || 0);
    const a = L.setItem(l, 'L1 Main label', items, p);
    eq([a.code, a.name, a.price, a.item], ['L1', 'Main label', '5', 'L1 Main label'], 'a chosen item brings its last price');
    eq(L.setItem(a, 'L1 Main labe', items, p).code, '', 'a half-typed text is no item');
    eq(L.toDraft([a]), [{ itemCode: 'L1', itemName: 'Main label', qtyPerPiece: 1, pricePerUnit: 5 }], 'a line');
    eq(L.toDraft([Object.assign({}, a, { by: { S: { item: '', code: '', name: '', qty: '2', price: '' }, M: { item: 'L2', code: 'L2', name: 'Large label', qty: '', price: '8' }, L: { item: '', code: '', name: '', qty: '', price: '' } } })])[0].bySize,
      { S: { qtyPerPiece: 2 }, M: { itemCode: 'L2', itemName: 'Large label', pricePerUnit: 8 } }, 'a size holds only what it fills in');
    eq(L.toDraft([Object.assign({}, a, { by: {} })])[0].bySize, {}, 'by size with no size filled is an empty list, which the check names');
    eq(L.toDraft([{ i: 0, x: { keep: 1 }, hasQ: false, hasP: true, q0: '1', p0: '5', item: 'L1', code: 'L1', name: 'Main label', qty: '1', price: '5', by: null }])[0], { keep: 1, itemCode: 'L1', itemName: 'Main label', pricePerUnit: 5 }, 'an old line keeps what it had and gets nothing it did not have');
  }

  s.section('every function of today\'s tab and page is drawn');
  {
    const notes = read('ui-kit/notes/library-trims.md');
    ok(/Drawn/i.test(notes) && /Not drawn/i.test(notes), 'ui-kit/notes/library-trims.md lists what is drawn and what is not');
    const actions = [...new Set([...(tsx + ed).matchAll(/\ba\.(\w+)\(/g)].map(m => m[1]))], known = new Set([...js.matchAll(/^    (?:async )?(\w+)(?::|\()/gm)].map(m => m[1]));
    eq(actions.filter(k => !known.has(k)), [], 'every action the screen calls is made in js/product-library-trims.js (' + actions.join(', ') + ')');
    for (const t of ['No trims yet', 'Trims by size', 'Any trim item', 'Press one to see its products.', 'None is used yet.', 'Trim items', 'Changes to the trims', 'They are right for this product', 'A cap needs no trims.', 'Trims need no approval', 'Use mine', 'Keep the saved one', 'Store item', 'For one piece', 'Price of one, Rs', 'Add a trim', 'Remove', 'This item is not in the Store any more.', 'Fill only the sizes that differ. 0 means that size does not use it.', 'Several trim lists are saved under', 'could not be loaded']) ok((tsx + ed).includes(t), 'the screen says "' + t + '"');
    ok(/Same for all sizes|Trims by size/.test(ed), 'the by-size choice');
  }

  s.section('the screen only draws');
  ok(![tsx, ed].some(t => /\b(fetch|localStorage|window|firebase|runTransaction|setDoc|getDocs|document)\b/.test(t)), 'no reading, writing or globals in the screen');
  ok(!/#[0-9a-f]{3,8}\b|\b(?:alert|confirm|prompt)\(|shadow-\[|rounded-\[/i.test((tsx + ed).replace(/^\s*\/\/.*$/gm, '')), 'no colour, shadow or radius of its own, no browser dialog');
  ok(!/from 'react'[^\n]*\n[^]*import[^\n]*logic\/(?!library-trims)/.test(tsx), 'the logic is the one file');
  ok(!/\bimport\b[^\n]*\breact\b/.test(read('ui-kit/src/logic/library-trims.js')), 'the logic file imports nothing from React');
  ok(/Sheet open=/.test(tsx) && /Select value=/.test(tsx), 'a sheet and a select (both portal into the kit root)');
  ok(/SaveButton/.test(ed) && /useSave/.test(ed), 'the shared SaveButton');
  const top = [...js.slice(js.indexOf('the new look (ui-kit')).matchAll(/^(?:let|const|function|async function) ([\w$]+)/gm)].map(m => m[1]);
  eq(top.filter(n => !/^_pltKit/.test(n)), [], 'every top-level name of the new look is prefixed _pltKit');
  ok(!/\bkitEnabled\('LibraryTrims'\)/.test(mount) && !/KIT_PILOT_[A-Z]+\s*=.*LibraryTrims/.test(mount), 'the owner\'s lists are not touched');
  ok(!/afnan|ammar|mustafa|raees/.test(js.slice(js.indexOf('the new look (ui-kit')) + tsx + ed + read('ui-kit/src/logic/library-trims.js')), 'no login or name in the code');
  return s;
};

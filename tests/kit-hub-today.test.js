/* Hub Today (ui-kit/src/logic/hub-today.js) plus the two guards on the hub screen files: ONE accent token (--hub-accent*, defined once in hub.css) and NO red.
   What it does NOT prove: how Today looks or behaves in a browser (dev/emulator/hub-screen.js does). */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const SCR = path.join(ROOT, 'ui-kit/src/screens');

module.exports = async function () {
  const s = suite('kit-hub-today');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/hub-today.js')).href);
  const eqj = (label, a, b) => s.ok(label, JSON.stringify(a) === JSON.stringify(b), 'got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b));
  const read = (p) => fs.readFileSync(p, 'utf8');
  const hubFiles = ['Hub.tsx'].concat(fs.readdirSync(path.join(SCR, 'hub')).map((f) => 'hub/' + f)).filter((f) => /\.(tsx|ts|css)$/.test(f));

  s.section('1 greeting and presence');
  s.eq('08:00 is morning', L.greeting(8 * 60, 'Sami'), 'Good morning, Sami');
  s.eq('11:59 is still morning', L.greeting(11 * 60 + 59, 'Sami'), 'Good morning, Sami');
  s.eq('12:00 is afternoon', L.greeting(12 * 60, 'Umair'), 'Good afternoon, Umair');
  s.eq('15:41 is afternoon', L.greeting(15 * 60 + 41, 'Afnan'), 'Good afternoon, Afnan');
  s.eq('18:00 is evening', L.greeting(18 * 60, 'Haris'), 'Good evening, Haris');
  s.eq('no name, no comma', L.greeting(15 * 60, ''), 'Good afternoon');
  s.eq('a bad minute falls back to afternoon', L.greeting(NaN, 'Afnan'), 'Good afternoon, Afnan');
  s.eq('presence line', L.presenceLine(6), '6 here now');
  s.eq('presence never negative', L.presenceLine(-2), '0 here now');

  s.section('2 the status chip of a column');
  eqj('0 passed: green', L.chipFor(0), { tone: 'cleared', text: 'All on track' });
  eqj('1 passed: yellow', L.chipFor(1), { tone: 'pending', text: '1 date passed' });
  eqj('3 passed: yellow', L.chipFor(3), { tone: 'pending', text: '3 date passed' });
  eqj('garbage is treated as none', L.chipFor('x'), { tone: 'cleared', text: 'All on track' });
  eqj('negative is treated as none', L.chipFor(-4), { tone: 'cleared', text: 'All on track' });
  s.ok('no chip ever has a tone other than pending or cleared', [0, 1, 2, 9, -1, NaN, undefined].every((n) => ['pending', 'cleared'].includes(L.chipFor(n).tone)));

  s.section('3 tiles, headline, counts');
  { const v = L.visibleTiles(['a', 'b', 'c', 'd'], 3);
    eqj('three shown', v.shown, ['a', 'b', 'c']); s.eq('one more', v.more, 1);
    eqj('fewer than the limit', L.visibleTiles(['a'], 3), { shown: ['a'], more: 0 });
    eqj('empty list', L.visibleTiles([], 3), { shown: [], more: 0 });
    eqj('not a list', L.visibleTiles(null, 3), { shown: [], more: 0 }); }
  s.eq('12 orders, 3 drawn', L.moreLabel(12, 3), 'and 9 more'); s.eq('all drawn', L.moreLabel(2, 2), ''); s.eq('garbage', L.moreLabel('x', 3), '');
  { const cols = [{ k: 'confirm', c: 12, passed: 2 }, { k: 'pack', c: 38, passed: 1 }, { k: 'book', c: 9, passed: 3 }, { k: 'hand', c: 41, passed: 0 }, { k: 'out', c: 27, passed: 0 }];
    const h = L.headline(cols);
    s.eq('first line', h.first, '41 parcels out.'); s.eq('second line', h.second, '6 would love a hand.');
    s.eq('total moving', L.totalMoving(cols), 127);
    s.eq('one passed is singular', L.headline([{ k: 'hand', c: 5, passed: 1 }]).second, '1 would love a hand.');
    s.eq('none passed is calm', L.headline([{ k: 'hand', c: 5, passed: 0 }]).second, 'Everything is on track.');
    s.eq('no hand column', L.headline([{ k: 'pack', c: 3, passed: 0 }]).first, '0 parcels out.'); }

  s.section('4 toasts');
  s.eq('thanks', L.winToast('thanks', 'Umair'), 'Thanks sent to Umair');
  s.eq('high five', L.winToast('five', 'Umair'), 'High five sent to Umair');
  s.eq('order tap', L.LATER_TOAST, 'Opens the order page in a later phase');

  s.section('5 the Today files use made-up data and a gentle tone');
  { const files = ['hub/Today.tsx', 'hub/data.ts', '../logic/hub-today.js'].map((f) => [f, read(path.join(SCR, f))]);
    files.forEach(([f, t]) => {
      const visible = t.replace(/BLAME_WORDS[^\n]*\n/, '');   // the guard list itself names the words
      s.ok(f + ' has no blaming word (overdue, late, escalate, enforce)', !L.hasBlameWord(visible), (visible.match(/\b(overdue|late|escalat\w*|enforce)\b/i) || [])[0]);
    });
    s.ok('hasBlameWord catches each of them', ['overdue', 'This is late', 'escalate it', 'we enforce this'].every(L.hasBlameWord));
    s.ok('hasBlameWord lets "Packing data last updated" through', !L.hasBlameWord('Packing data last updated 14:10'));
    const d = read(path.join(SCR, 'hub/data.ts'));
    s.ok('no phone-like number in the sample data', !/\b0?3\d{2}[- ]?\d{7}\b/.test(d));
    s.ok('no email address in the sample data', !/[\w.]+@[\w.]+\.\w+/.test(d)); }

  s.section('6 one accent token, defined once, read everywhere');
  { const css = read(path.join(SCR, 'hub/hub.css'));
    ['--hub-accent', '--hub-accent-soft', '--hub-accent-text'].forEach((v) => {
      const defs = css.match(new RegExp('(^|[\\s{;])' + v + '\\s*:', 'g')) || [];
      s.eq(v + ' is defined twice in hub.css (light and dark), no more', defs.length, 2);
    });
    s.ok('the definitions are literals, derived from no other token', !/--hub-accent[\w-]*\s*:\s*[^;]*var\(/.test(css));
    s.ok('the definitions are scoped inside .grvy-kit', /\.grvy-kit\s*\{[^}]*--hub-accent:/.test(css) && /\.grvy-kit\[data-theme="dark"\]\s*\{[^}]*--hub-accent:/.test(css));
    hubFiles.filter((f) => f !== 'hub/hub.css').forEach((f) => {
      const t = read(path.join(SCR, f));
      s.ok(f + ' does not define an accent variable', !/--hub-accent[\w-]*\s*:/.test(t));
      s.ok(f + ' does not name the kit brand colour (brand, --brand, brand-text)', !/(^|[^\w-])(bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|accent)-brand\b|var\(--brand|\bbrand-(text|foreground)\b/.test(t), (t.match(/[\w:\/\[\]=-]*brand[\w\/-]*/) || [])[0]);
      s.ok(f + ' has no hard-coded accent colour (oklch hue 30..70 literal in a class)', !/\[oklch\([^\]]*_(3\d|4\d|5\d|6\d)\)\]/.test(t));
    });
    s.ok('Hub.tsx and Groups.tsx and Today.tsx use the accent through .hub-a-* classes or var(--hub-accent)', ['Hub.tsx', 'hub/Groups.tsx', 'hub/Today.tsx'].every((f) => /hub-a-|--hub-accent/.test(read(path.join(SCR, f))))); }

  s.section('7 no red in hub');
  { const RED = /\b(bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|accent|divide|decoration|caret)-(red|rose|pink|crimson|scarlet|destructive)(?![\w-]*soft-never)[\w/-]*|\bdestructive\b|--destructive|\b(red|crimson|scarlet)\b\s*[;,)]|#(f00|ff0000|dc2626|ef4444|b91c1c)\b|oklch\(\s*[\d.]+\s+[\d.]+\s+(2[0-9]|1[5-9]|3[0-5])(\.\d+)?\s*[)/]/i;
    hubFiles.forEach((f) => {
      const t = read(path.join(SCR, f)).split('\n').filter((l) => !/^\s*(\/\/|\/\*)/.test(l)).join('\n');
      const m = RED.exec(t);
      s.ok(f + ' uses no red or destructive colour', !m, m && m[0]);
    });
    s.ok('the guard itself catches a red class', RED.test('className="bg-destructive text-white"') && RED.test('text-red-600') && RED.test('border-rose-500')); }
  return s.done ? s.done() : s;
};

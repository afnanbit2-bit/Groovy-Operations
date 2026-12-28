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
  const hubFiles = ['Hub.tsx'].concat(fs.readdirSync(path.join(ROOT, 'ui-kit/src/hubui')).map((f) => '../hubui/' + f)).filter((f) => /\.(tsx|ts|css)$/.test(f));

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

  s.section('2 toasts');
  s.eq('thanks', L.winToast('thanks', 'Umair'), 'Thanks sent to Umair');
  s.eq('high five', L.winToast('five', 'Umair'), 'High five sent to Umair');
  s.eq('card tap', L.LATER_CARD_TOAST, 'Opens the card in a later phase');
  s.ok('the old five-column helpers are gone (no dead code)', ['chipFor', 'visibleTiles', 'moreLabel', 'headline', 'totalMoving', 'LATER_TOAST'].every((k) => !(k in L)));

  s.section('3 the Today files use made-up data and a gentle tone');
  { const files = ['../hubui/Today.tsx', '../hubui/TodayOrders.tsx', '../hubui/OrderSheet.tsx', '../hubui/orders-demo.ts', '../hubui/orders-types.ts', '../hubui/data.ts', '../logic/hub-today.js', '../logic/hub-orders.js'].map((f) => [f, read(path.join(SCR, f))]);
    files.forEach(([f, t]) => {
      const visible = t.replace(/BLAME_WORDS[^\n]*\n/, '');   // the guard list itself names the words
      s.ok(f + ' has no blaming word (overdue, late, escalate, enforce)', !L.hasBlameWord(visible), (visible.match(/\b(overdue|late|escalat\w*|enforce)\b/i) || [])[0]);
    });
    s.ok('hasBlameWord catches each of them', ['overdue', 'This is late', 'escalate it', 'we enforce this'].every(L.hasBlameWord));
    s.ok('hasBlameWord lets "Packing data last updated" through', !L.hasBlameWord('Packing data last updated 14:10'));
    const d = read(path.join(SCR, '../hubui/data.ts')) + read(path.join(SCR, '../hubui/orders-demo.ts'));
    s.ok('no phone-like number in the sample data', !/\b0?3\d{2}[- ]?\d{7}\b/.test(d));
    s.ok('no email address in the sample data', !/[\w.]+@[\w.]+\.\w+/.test(d)); }

  s.section('4 one accent token, defined once, read everywhere');
  { const css = read(path.join(SCR, '../hubui/hub.css'));
    ['--hub-accent', '--hub-accent-soft', '--hub-accent-text'].forEach((v) => {
      const defs = css.match(new RegExp('(^|[\\s{;])' + v + '\\s*:', 'g')) || [];
      s.eq(v + ' is defined twice in hub.css (light and dark), no more', defs.length, 2);
    });
    s.ok('the definitions are literals, derived from no other token', !/--hub-accent[\w-]*\s*:\s*[^;]*var\(/.test(css));
    s.ok('the definitions are scoped inside .grvy-kit', /\.grvy-kit\s*\{[^}]*--hub-accent:/.test(css) && /\.grvy-kit\[data-theme="dark"\]\s*\{[^}]*--hub-accent:/.test(css));
    hubFiles.filter((f) => f !== '../hubui/hub.css').forEach((f) => {
      const t = read(path.join(SCR, f));
      s.ok(f + ' does not define an accent variable', !/--hub-accent[\w-]*\s*:/.test(t));
      s.ok(f + ' does not name the kit brand colour (brand, --brand, brand-text)', !/(^|[^\w-])(bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|accent)-brand\b|var\(--brand|\bbrand-(text|foreground)\b/.test(t), (t.match(/[\w:\/\[\]=-]*brand[\w\/-]*/) || [])[0]);
      s.ok(f + ' has no hard-coded accent colour (oklch hue 30..70 literal in a class)', !/\[oklch\([^\]]*_(3\d|4\d|5\d|6\d)\)\]/.test(t));
    });
    s.ok('Hub.tsx and Groups.tsx and Today.tsx use the accent through .hub-a-* classes or var(--hub-accent)', ['Hub.tsx', '../hubui/Groups.tsx', '../hubui/Today.tsx'].every((f) => /hub-a-|--hub-accent/.test(read(path.join(SCR, f))))); }

  s.section('5 no red in hub');
  { const RED = /\b(bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|accent|divide|decoration|caret)-(red|rose|pink|crimson|scarlet|destructive)(?![\w-]*soft-never)[\w/-]*|\bdestructive\b|--destructive|\b(red|crimson|scarlet)\b\s*[;,)]|#(f00|ff0000|dc2626|ef4444|b91c1c)\b|oklch\(\s*[\d.]+\s+[\d.]+\s+(2[0-9]|1[5-9]|3[0-5])(\.\d+)?\s*[)/]/i;
    hubFiles.forEach((f) => {
      const t = read(path.join(SCR, f)).split('\n').filter((l) => !/^\s*(\/\/|\/\*)/.test(l)).join('\n');
      const m = RED.exec(t);
      s.ok(f + ' uses no red or destructive colour', !m, m && m[0]);
    });
    s.ok('the guard itself catches a red class', RED.test('className="bg-destructive text-white"') && RED.test('text-red-600') && RED.test('border-rose-500')); }
  return s.done ? s.done() : s;
};

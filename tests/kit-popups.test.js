/* ui-kit popups and headings (ui-kit/src/lib/container.tsx, components/ui/select.tsx + dropdown-menu.tsx, src/index.css): plain node source guard.
   Bug A: the portal container was passed as null when the kit runs without the mount() container, and Base UI draws nothing for null: a select or menu
   never opened. The hook must hand over undefined (Base UI's default, <body>) instead, and EVERY popup portal in the kit must take its container from it.
   Bug B: bare heading rules of the old app turned kit headings red and uppercase: the kit root resets them (scoped, so css/main.css stays untouched).
   The browser proof (fails on a kit built before the fix, passes after) is dev/emulator/kit-fixes.js. */
'use strict';
const fs = require('fs');
const path = require('path');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

module.exports = async function () {
  const s = suite('kit-popups');
  const c = read('ui-kit/src/lib/container.tsx');
  s.section('A: popup container');
  s.ok('useKitContainer turns a missing provider (null) into undefined', /useKitContainer\s*=\s*\([^)]*\)[^=]*=>\s*useContext\(KitContainer\)\s*\?\?\s*undefined/.test(c.replace(/\n/g, ' ')));
  const dir = path.join(ROOT, 'ui-kit/src/components/ui');
  let portals = 0, bad = [];
  fs.readdirSync(dir).filter(f => f.endsWith('.tsx')).forEach(f => {
    const src = read('ui-kit/src/components/ui/' + f);
    (src.match(/<[A-Za-z]+Primitive\.Portal\b[^>]*>/g) || []).forEach(tag => { portals++; if (!/container=\{useKitContainer\(\)\}/.test(tag)) bad.push(f + ': ' + tag); });
  });
  s.ok('there are popup portals to check', portals >= 3, portals + ' found');
  s.ok('every popup Portal takes its container from useKitContainer()', bad.length === 0, bad.join(' | '));
  s.ok('no raw container={null} anywhere in the kit', !/container=\{null\}/.test(['ui-kit/src/screens', 'ui-kit/src/components'].map(d => fs.readdirSync(path.join(ROOT, d), { recursive: true }).filter(f => /\.tsx$/.test(f)).map(f => read(d + '/' + f)).join('\n')).join('\n')));
  s.section('B: headings');
  const css = read('ui-kit/src/index.css');
  s.ok('kit root resets bare headings (colour, capitals, letter-spacing), scoped to .grvy-kit', /\.grvy-kit :is\(h1, h2, h3, h4, h5, h6\)\s*\{[^}]*color:\s*inherit[^}]*text-transform:\s*none[^}]*letter-spacing:\s*normal/.test(css));
  s.ok('legacy css/main.css has no kit-specific edit (headings reset lives in the kit)', !/grvy-kit/.test(read('css/main.css')));
  return s;
};

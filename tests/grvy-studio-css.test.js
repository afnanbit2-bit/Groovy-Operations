/* css/grvy-studio.css (plans/design.md): the Studio variables for plain JavaScript screens. It must not touch anything
   unless a screen opts in: every selector starts with .grvy-studio, it sets no property but custom properties, and it
   defines the same names for light and dark. NOT proved here: how it looks, or that the values match the private kit
   (copy them from grvy-ui-kit's src/tokens.css when they change). */
'use strict';
const fs = require('fs');
const path = require('path');
const { suite } = require('./harness');

module.exports = async function () {
  const s = suite('grvy-studio-css');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'grvy-studio.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
  s.ok('has three blocks (light, dark, status)', blocks.length === 3, String(blocks.length));
  s.ok('every selector is scoped to .grvy-studio', blocks.every(b => b.sel.split(',').every(x => /^(html\[data-theme="dark"\]\s+)?\.grvy-studio$/.test(x.trim()))), JSON.stringify(blocks.map(b => b.sel)));
  s.ok('only custom properties are set', blocks.every(b => b.body.split(';').map(x => x.trim()).filter(Boolean).every(d => /^--[a-z0-9-]+\s*:/.test(d))));
  const names = b => [...b.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]).filter(n => !/^--(chart|sidebar|status|touch|radius)/.test(n));
  const light = names(blocks[0].body), dark = names(blocks[1].body);
  s.ok('light and dark define the same colour names', JSON.stringify(light.slice().sort()) === JSON.stringify(dark.slice().sort()));
  ['--background', '--foreground', '--card', '--border', '--success', '--warning', '--destructive', '--success-soft', '--warning-soft', '--destructive-soft', '--brand'].forEach(n => s.ok('defines ' + n, light.includes(n)));
  s.ok('status aliases for cleared, pending, uncleared', /--status-cleared:/.test(blocks[2].body) && /--status-pending:/.test(blocks[2].body) && /--status-uncleared:/.test(blocks[2].body));
  return s;
};

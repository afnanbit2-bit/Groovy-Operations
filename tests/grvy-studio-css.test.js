/* css/grvy-studio.css (plans/design.md): the Studio variables for plain JavaScript screens. It must not touch anything
   unless a screen opts in: every selector starts with .grvy-studio, it sets no property but custom properties, and it
   defines the same names for light and dark. And the copies of its values in css/workbench.css (New PO, Cutting, PO Registry, Gate Pass)
   stay equal to it. NOT proved here: how it looks, or that the values match the private kit (copy them from grvy-ui-kit's src/tokens.css when they change). */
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

  s.section('css/workbench.css holds copies of these values, light and dark');
  const wb = fs.readFileSync(path.join(__dirname, '..', 'css', 'workbench.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const vals = t => Object.fromEntries([...t.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/g)].map(m => [m[1], m[2].trim()])), studio = [vals(blocks[0].body), vals(blocks[1].body)];
  const body = from => { const i = wb.indexOf(from), o = wb.indexOf('{', i + from.length - 1); s.ok('found once: ' + from.trim(), i >= 0 && wb.indexOf(from, i + 1) < 0); return wb.slice(o, wb.indexOf('}', o)); };
  // [the name here, the Studio name]. --muted is a TEXT colour in the old names and a background in Studio.
  const pairs = t => t.trim().split(/\s+/).map(x => x.split('='));
  const LOOK = pairs('bg=background panel=card soft=muted line=border edge=input ink=foreground mute=muted-foreground key=primary onkey=primary-foreground bad=destructive-soft-foreground badbg=destructive-soft ok=success urg=destructive onurg=destructive-foreground high=warning-soft onhigh=warning-soft-foreground amber=warning');
  const PRS = pairs('bg=background panel=card soft=muted line=border ink=foreground mute=muted-foreground key=primary onkey=primary-foreground bad=destructive-soft-foreground amb=warning-soft-foreground');
  const OLD = pairs('bg=background surface=card surface-2=background soft=muted border=border text=foreground muted=muted-foreground dark=primary red=primary on-dark=primary-foreground green=foreground amber=muted-foreground accent-urgent=destructive-soft-foreground accent-urgent-soft=destructive-soft accent-warning=warning-soft-foreground accent-warning-soft=warning-soft accent-success=success-soft-foreground accent-success-soft=success-soft cat-notes=muted-foreground cat-boards=muted-foreground link-accent=brand-text');
  const D = 'html[data-theme="dark"] ';
  [['.wb', '--wb-', LOOK, ['\n.wb{', '\n' + D + '.wb{']], ['.prs', '--prs-', PRS, ['\n.prs{', '\n' + D + '.prs{']], ['the old names (Gate Pass)', '--', OLD, ['\n:where(.wb,', '\n:where(' + D + '.wb,']]].forEach(([what, pre, map, sel]) => sel.forEach((at, k) => {
    const got = vals(body(at)), wrong = map.filter(([a, b]) => !studio[k]['--' + b] || got[pre + a] !== studio[k]['--' + b]).map(([a, b]) => pre + a + ' is ' + got[pre + a] + ', ' + b + ' is ' + studio[k]['--' + b]);
    s.ok(what + (k ? ', dark' : ', light') + ': every value equals its Studio value', !wrong.length, wrong.join('; '));
    const more = Object.keys(got).filter(n => /^(oklch|#|rgb|hsl)/.test(got[n]) && !map.some(([a]) => pre + a === n));
    s.ok(what + (k ? ', dark' : ', light') + ': no colour that is not compared here', !more.length, more.join());
  }));
  const boxes = at => wb.slice(wb.indexOf(at) + 8, wb.indexOf('){', wb.indexOf(at))).replace(/\s+/g, ' ').split(D).join('');
  s.ok('light and dark name the same boxes', boxes('\n:where(.wb,') === boxes('\n:where(' + D + '.wb,') && /#main-content:has\(#gp-tab-content\)/.test(boxes('\n:where(.wb,')));
  s.ok('Gate Pass has no colour typed in its page', !/#[0-9a-f]{6}\b|'#111'|1px solid #/i.test(fs.readFileSync(path.join(__dirname, '..', 'js', 'gatepass.js'), 'utf8')));
  return s;
};

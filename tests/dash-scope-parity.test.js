/* Parity of two branch/descendant rules (Dec 2026):
   MINE   netlify/lib/dash-scope.js  branchOf()          (role dashboard, server side)
   THEIRS hrm-portal/src/logic/hierarchy.ts deriveScope/descendantsOf + orgchart.ts resolveParents + active.ts isActiveEmployee
          (branch origin/claude/project-thread-psrj35, commit 12cf5b9b, NOT merged here).
   THEIRS is TypeScript importing d3-hierarchy, so it cannot be loaded in node without a build step or a new dependency.
   The functions below are therefore a HAND COPY (types removed, logic unchanged) of that commit. If hierarchy.ts or orgchart.ts changes, re-copy
   and rerun. Fixtures are synthetic: no real names, ids or data. */
'use strict';
const { suite } = require('./harness');
const D = require('../netlify/lib/dash-scope.js');

// ── COPY of the other builder's pure logic (commit 12cf5b9b) ─────────────────────────────────────────────────────────
const copyIsActive = (e) => {
  if (!e || typeof e !== 'object') return false;
  if (String(e.status == null ? '' : e.status).trim().toLowerCase() === 'inactive') return false;
  if (e.active === false) return false;
  return true;
};
function copyResolveParents(people) {
  const byId = new Map();
  for (const p of people) if (!byId.has(p.id)) byId.set(p.id, p);
  const alias = new Map();
  for (const p of byId.values()) for (const a of [p.id, p.empId, p.username.toLowerCase()]) if (a && !alias.has(a)) alias.set(a, p.id);
  const resolve = (r) => alias.get(r) ?? alias.get(r.toLowerCase());
  const parentOf = new Map();
  for (const p of byId.values()) {
    const r = p.reportsTo;
    if (!r) continue;
    const par = resolve(r);
    if (!par || par === p.id) continue;
    parentOf.set(p.id, par);
  }
  for (const id of [...parentOf.keys()]) {
    const seen = new Set([id]);
    let cur = parentOf.get(id);
    while (cur) {
      if (seen.has(cur)) { parentOf.delete(id); break; }
      seen.add(cur);
      cur = parentOf.get(cur);
    }
  }
  return { byId, parentOf, resolve };
}
function copyDescendantsOf(id, parentOf) {
  const kids = new Map();
  for (const [c, p] of parentOf) kids.set(p, [...(kids.get(p) ?? []), c]);
  const out = [];
  const seen = new Set([id]);
  const stack = [...(kids.get(id) ?? [])];
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    out.push(cur);
    stack.push(...(kids.get(cur) ?? []));
  }
  return out;
}
// deriveScope for a non-owner viewer: the ids of the scope (branch, or self)
function theirsScope(key, list) {
  const people = list.filter(copyIsActive).map((e) => ({ id: e.id, empId: e.empId || e.id, username: typeof e.username === 'string' ? e.username : '', reportsTo: typeof e.reportsTo === 'string' ? e.reportsTo : '' }));
  const { parentOf, resolve } = copyResolveParents(people);
  const me = resolve(key);
  if (!me) return [key];
  const below = copyDescendantsOf(me, parentOf);
  return below.length ? [me, ...below] : [me];
}
// ── MINE, fed the way netlify/functions/dash-summary.js loadAllEmployees feeds it: a map without status:'inactive' rows ──
function mineScope(key, list) {
  const map = {};
  list.forEach((e) => { if (String(e.status == null ? 'active' : e.status).toLowerCase() !== 'inactive') map[e.id] = { username: e.username, reportsTo: e.reportsTo }; });
  return D.branchOf(key, map);
}
const srt = (a) => JSON.stringify(a.slice().sort());

module.exports = async function () {
  const s = suite('dash-scope-parity');
  // Return conventions differ for a viewer who resolves to nobody: mine [] (decideScope then uses SELF), theirs [key] (self). Same effect: only themself.
  const norm = (a, key) => (a.length ? a : [key]);
  const same = (label, key, list) => s.eq(label, srt(norm(mineScope(key, list), key)), srt(theirsScope(key, list)));
  const P = (id, reportsTo, extra) => Object.assign({ id, reportsTo: reportsTo || '', username: '' }, extra || {});

  s.section('agree: the common cases');
  const tree = [P('h1', '', { username: 'head.one' }), P('a1', 'h1'), P('a2', 'head.one'), P('b1', 'a1'), P('b2', 'a2', { username: 'bee' }), P('c1', 'bee'), P('lone', '')];
  same('head: by id and by username (any case) references', 'h1', tree);
  same('middle: a1 sees itself and b1', 'a1', tree);
  same('viewer given by username (any case)', 'HEAD.ONE', tree);
  same('viewer with nobody below: self only', 'lone', tree);
  same('unknown viewer: only themself', 'ghost', tree);
  same('self reference adds nothing', 'loop', [P('loop', 'loop'), P('x', 'loop')]);
  same('unknown reportsTo is ignored', 'h1', tree.concat([P('orphan', 'no-such-person')]));
  same('non-string reportsTo is ignored', 'h1', tree.concat([{ id: 'odd', reportsTo: 42, username: '' }, { id: 'odd2', reportsTo: null, username: '' }]));
  same('seat rows (vacant lead ids that are not employees) are dangling for both', 'h1', tree.concat([P('x9', 'seat-vacant-1')]));
  same('inactive person (status) drops out, and the people below them fall out of the branch above', 'h1', [P('h1'), P('m1', 'h1', { status: 'inactive' }), P('w1', 'm1'), P('w2', 'h1')]);
  same('a blank or missing status is active', 'h1', [P('h1'), P('w1', 'h1', { status: '' }), P('w2', 'h1', { status: undefined })]);
  same('an inactive viewer: only themself (mine also 403s an inactive caller before this point)', 'h1', [P('h1', '', { status: 'inactive' }), P('w1', 'h1')]);
  same('two usernames equal apart from case: first wins on both', 'h1', [P('h1'), P('u1', '', { username: 'Dup' }), P('u2', '', { username: 'dup' }), P('w', 'DUP')]);
  same('the same person listed under a username that is also another id: id match', 'h1', [P('h1'), P('w1', 'h1')]);

  s.section('known differences: pinned so a change on either side is noticed');
  // 1. cycle (two people report to each other). MINE: both see both. THEIRS: one link is dropped, which one depends on list order.
  const cyc = [P('x', 'y'), P('y', 'x')];
  s.eq('cycle, mine: each member sees both', [srt(mineScope('x', cyc)), srt(mineScope('y', cyc))].join(' | '), '["x","y"] | ["x","y"]');
  s.eq('cycle, theirs: the first listed loses its link and becomes the top: it sees both, the other sees only self', [srt(theirsScope('x', cyc)), srt(theirsScope('y', cyc))].join(' | '), '["x","y"] | ["y"]');
  s.eq('cycle, theirs: list order decides (reversed list, reversed result)', [srt(theirsScope('x', cyc.slice().reverse())), srt(theirsScope('y', cyc.slice().reverse()))].join(' | '), '["x"] | ["x","y"]');
  // 2. a person hanging below a cycle (not a member): theirs may cut that person's own link
  const tail = [P('t', 'x'), P('x', 'y'), P('y', 'x')];
  s.eq('below a cycle, mine: the tail person stays under x', srt(mineScope('x', tail)), '["t","x","y"]');
  s.eq('below a cycle, theirs: the tail person (not in the loop) loses their own link when listed first, so x no longer sees them', srt(theirsScope('x', tail)), '["x","y"]');
  // 3. depth cap
  const chain = []; for (let i = 0; i < 30; i++) chain.push(P('n' + i, i ? 'n' + (i - 1) : ''));
  s.eq('depth, mine: stops MAX_DEPTH levels below the viewer', mineScope('n0', chain).length, D.MAX_DEPTH + 1);
  s.eq('depth, theirs: no cap', theirsScope('n0', chain).length, 30);
  // 4. `active:false` (the staff_directory mirror field): theirs drops the person, mine only looks at status
  s.eq('active:false, mine keeps the person', srt(mineScope('h1', [P('h1'), P('w', 'h1', { active: false })])), '["h1","w"]');
  s.eq('active:false, theirs drops the person', srt(theirsScope('h1', [P('h1'), P('w', 'h1', { active: false })])), '["h1"]');
  // 5. an id and a username that spell the same: MINE prefers the id; THEIRS prefers the earlier person's alias
  const clash = [P('boss', ''), P('first', '', { username: 'dual' }), P('dual', ''), P('w', 'dual')];
  s.eq('id beats username, mine: w sits under the person whose id is "dual"', [srt(mineScope('dual', clash)), srt(mineScope('first', clash))].join(' | '), '["dual","w"] | ["first"]');
  s.eq('first alias wins, theirs: "dual" means the earlier person with that username, so w sits under them and the person whose id is "dual" is unreachable', [srt(theirsScope('dual', clash)), srt(theirsScope('first', clash))].join(' | '), '["first","w"] | ["first","w"]');
  // 5b. reportsTo that differs from a lowercase id only in letter case: theirs matches (it retries the lowercased text against ids), mine does not
  s.eq('case of a lowercase id, mine: unresolved, so w is not under h1', srt(mineScope('h1', [P('h1'), P('w', 'H1')])), '["h1"]');
  s.eq('case of a lowercase id, theirs: resolved, w is under h1', srt(theirsScope('h1', [P('h1'), P('w', 'H1')])), '["h1","w"]');
  // 6. the employee-record field empId (an alias in theirs only)
  s.eq('empId alias, theirs resolves it', srt(theirsScope('h1', [P('h1'), P('w', 'E-7'), P('z', '', { empId: 'E-7' })])), '["h1"]');
  s.eq('empId alias, mine ignores it (documents carry no such field: ids are doc ids)', srt(mineScope('h1', [P('h1'), P('w', 'E-7'), P('z', '', { empId: 'E-7' })])), '["h1"]');
  return s;
};

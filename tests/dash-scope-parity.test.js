/* Parity of two branch/descendant rules (Dec 2026):
   MINE   netlify/lib/dash-scope.js  branchOf() / branchInfo()   (role dashboard, server side)
   THEIRS hrm-portal/src/logic/hierarchy.ts deriveScope/descendantsOf + orgchart.ts resolveParents + active.ts isActiveEmployee
          (branch origin/claude/project-thread-psrj35, commit b4b895f, NOT merged here).
   THEIRS is TypeScript importing d3-hierarchy, so it cannot be loaded in node without a build step or a new dependency.
   The functions below are therefore a HAND COPY (types removed, logic unchanged) of commit b4b895f. If hierarchy.ts, orgchart.ts or active.ts
   changes, re-copy and rerun. Fixtures are synthetic: no real names, ids or data.
   The two sides must agree on every fixture below. The ONE intentional difference (fail-closed caller, see the last section) is pinned on its own. */
'use strict';
const { suite } = require('./harness');
const D = require('../netlify/lib/dash-scope.js');

// ── COPY of the other builder's pure logic (commit b4b895f) ───────────────────────────────────────────────────────────
const COPY_MAX_DEPTH = 8;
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
  for (const p of byId.values()) alias.set(p.id, p.id);
  for (const p of [...byId.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    for (const a of [p.empId, p.username.toLowerCase()]) if (a && !alias.has(a)) alias.set(a, p.id);
  }
  const resolve = (r) => alias.get(r) ?? alias.get(r.toLowerCase());
  const looped = [];
  const tooDeep = [];
  const parentOf = new Map();
  for (const p of byId.values()) {
    const r = p.reportsTo;
    if (!r) continue;
    const par = resolve(r);
    if (!par || par === p.id) continue;
    parentOf.set(p.id, par);
  }
  const state = new Map();
  for (const start of byId.keys()) {
    if (state.has(start)) continue;
    const walk = [];
    let cur = start;
    while (cur && !state.has(cur)) {
      state.set(cur, 1);
      walk.push(cur);
      cur = parentOf.get(cur);
    }
    if (cur && state.get(cur) === 1) {
      const loop = walk.slice(walk.indexOf(cur));
      looped.push(loop.reduce((m, id) => (id < m ? id : m)));
    }
    for (const id of walk) state.set(id, 2);
  }
  for (const id of looped) parentOf.delete(id);
  const depthOf = (id) => {
    let d = 1;
    for (let cur = parentOf.get(id); cur; cur = parentOf.get(cur)) d++;
    return d;
  };
  for (const id of [...parentOf.keys()]) {
    if (depthOf(id) > COPY_MAX_DEPTH) tooDeep.push(id);
  }
  for (const id of tooDeep) parentOf.delete(id);
  return { byId, parentOf, looped, tooDeep, resolve };
}
function copyDescendantsOf(id, parentOf) {
  const kids = new Map();
  for (const [c, p] of parentOf) kids.set(p, [...(kids.get(p) ?? []), c]);
  const out = [];
  const seen = new Set([id]);
  let level = [id];
  for (let depth = 1; depth < COPY_MAX_DEPTH && level.length; depth++) {
    const next = [];
    for (const cur of level) {
      for (const k of kids.get(cur) ?? []) {
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(k);
        next.push(k);
      }
    }
    level = next;
  }
  return out;
}
// deriveScope for a non-owner viewer: the ids of the scope (branch, or self). personOf in hierarchy.ts: empId is the employee id itself.
function theirsScope(key, list) {
  const people = list.filter(copyIsActive).filter((e) => typeof e.id === 'string' && e.id !== '').map((e) => ({ id: e.id, empId: e.id, username: typeof e.username === 'string' ? e.username : '', reportsTo: typeof e.reportsTo === 'string' ? e.reportsTo : '' }));
  const { parentOf, resolve } = copyResolveParents(people);
  const me = resolve(key);
  if (!me) return [key];
  const below = copyDescendantsOf(me, parentOf);
  return below.length ? [me, ...below] : [me];
}
// ── MINE, fed the way netlify/functions/dash-summary.js loadAllEmployees feeds it: a map without status:'inactive' rows ──
function mineScope(key, list) {
  const map = {};
  list.forEach((e) => { if (String(e.status == null ? 'active' : e.status).trim().toLowerCase() !== 'inactive' && e.active !== false) map[e.id] = { username: e.username, reportsTo: e.reportsTo }; });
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

  same('active:false (the staff_directory mirror field) drops the person, like status inactive', 'h1', [P('h1'), P('m', 'h1', { active: false }), P('w', 'm'), P('z', 'h1')]);
  same('active:true or a missing active field stays', 'h1', [P('h1'), P('a', 'h1', { active: true }), P('b', 'h1')]);

  s.section('cycles: one link dropped per loop, the lowest id, whatever the list order');
  const cyc = [P('x', 'y'), P('y', 'x')];
  same('two-person loop: x (lowest id) loses its link and tops the loop; viewer x', 'x', cyc);
  same('two-person loop: viewer y', 'y', cyc);
  same('two-person loop, list reversed: the same answer (order never decides), viewer x', 'x', cyc.slice().reverse());
  same('two-person loop, list reversed: viewer y', 'y', cyc.slice().reverse());
  s.eq('loop result, pinned: x sees both, y only itself', [srt(mineScope('x', cyc)), srt(mineScope('y', cyc))].join(' | '), '["x","y"] | ["y"]');
  const loop3 = [P('c', 'a'), P('a', 'b'), P('b', 'c')];
  ['a', 'b', 'c'].forEach((v) => { same('three-person loop, viewer ' + v, v, loop3); same('three-person loop reversed, viewer ' + v, v, loop3.slice().reverse()); });
  // a tail below the loop (t reports to a member) is never cut
  const tail = [P('t', 'x'), P('x', 'y'), P('y', 'x'), P('u', 't')];
  ['x', 'y', 't', 'u'].forEach((v) => { same('tail below a loop, viewer ' + v, v, tail); same('tail below a loop reversed, viewer ' + v, v, tail.slice().reverse()); });
  s.eq('tail below a loop, pinned: x sees the loop and the whole tail', srt(mineScope('x', tail)), '["t","u","x","y"]');
  s.eq('tail below a loop, pinned: t keeps its own link and sees u', srt(mineScope('t', tail)), '["t","u"]');

  s.section('depth: 8 levels, the top of a chain is level 1; deeper people are left off');
  const mk = (n) => { const c = []; for (let i = 0; i < n; i++) c.push(P('n' + i, i ? 'n' + (i - 1) : '')); return c; };
  const chain9 = mk(9), chain30 = mk(30);
  [['n0', chain9], ['n1', chain9], ['n7', chain9], ['n8', chain9], ['n0', chain30], ['n5', chain30], ['n8', chain30], ['n29', chain30]].forEach(([v, c]) => same('chain of ' + c.length + ', viewer ' + v, v, c));
  s.eq('9-level chain, pinned: the top sees 8 levels (n0..n7)', mineScope('n0', chain9).length, 8);
  s.eq('9-level chain, pinned: level 9 (n8) is off the tree, sees only itself', srt(mineScope('n8', chain9)), '["n8"]');
  s.eq('MAX_DEPTH is 8 on both sides', [D.MAX_DEPTH, COPY_MAX_DEPTH].join(), '8,8');
  s.eq('30-level chain, pinned: the top sees 8 people', mineScope('n0', chain30).length, 8);
  // a loop whose members sit under a long chain is also covered by the same rule
  const deepLoop = chain9.slice(0, 7).concat([P('l1', 'n6'), P('l2', 'l1'), P('l1b', 'l2')]);
  same('a chain that ends in a loop, viewer n0', 'n0', deepLoop);

  s.section('aliases: an employee id beats a username; two non-id aliases that clash go to the lowest id');
  const clash = [P('boss', ''), P('first', '', { username: 'dual' }), P('dual', ''), P('w', 'dual')];
  same('id beats username: viewer dual', 'dual', clash);
  same('id beats username: viewer first', 'first', clash);
  same('id beats username, list reversed: viewer dual', 'dual', clash.slice().reverse());
  s.eq('id beats username, pinned: w sits under the person whose id is "dual"', [srt(mineScope('dual', clash)), srt(mineScope('first', clash))].join(' | '), '["dual","w"] | ["first"]');
  const twoUsers = [P('h1'), P('u2', '', { username: 'Dup' }), P('u1', '', { username: 'dup' }), P('w', 'DUP')];
  ['u1', 'u2', 'h1', 'w'].forEach((v) => { same('two usernames clash, viewer ' + v, v, twoUsers); same('two usernames clash reversed, viewer ' + v, v, twoUsers.slice().reverse()); });
  s.eq('two usernames clash, pinned: the lowest id (u1) owns the alias, whatever the list order', [srt(mineScope('u1', twoUsers)), srt(mineScope('u2', twoUsers.slice().reverse()))].join(' | '), '["u1","w"] | ["u2"]');
  same('a reportsTo that differs from a lowercase id only in letter case resolves on both', 'h1', [P('h1'), P('w', 'H1')]);
  s.eq('lowercase id match, pinned: w is under h1', srt(mineScope('h1', [P('h1'), P('w', 'H1')])), '["h1","w"]');
  // empId: hierarchy.ts personOf sets empId to the employee id itself, so a separate empId field on a record is never an alias on either side.
  same('a separate empId field is not an alias on either side', 'h1', [P('h1'), P('w', 'E-7'), P('z', '', { empId: 'E-7' })]);
  s.eq('empId field, pinned: ignored, w stays dangling', srt(mineScope('h1', [P('h1'), P('w', 'E-7'), P('z', '', { empId: 'E-7' })])), '["h1"]');

  s.section('inactive and seat ids');
  same('inactive middle person: both drop them, people below are cut off from the branch above', 'h1', [P('h1'), P('m1', 'h1', { status: 'inactive' }), P('w1', 'm1'), P('w2', 'h1')]);
  same('an inactive person\'s username is not an alias', 'h1', [P('h1'), P('m1', '', { status: 'inactive', username: 'gone' }), P('w1', 'gone'), P('w2', 'h1')]);
  same('an inactive person inside a loop breaks the loop', 'x', [P('x', 'y'), P('y', 'x', { active: false }), P('t', 'x')]);
  same('inactive viewer: only themself', 'h1', [P('h1', '', { active: false }), P('w1', 'h1')]);
  same('a seat id that matches nobody is dangling on both (seats are not employees)', 'h1', [P('h1'), P('w', 'seat-vacant-1'), P('w2', 'h1')]);
  same('a seat id in a reportsTo of a person below a real lead', 'h1', [P('h1'), P('m', 'h1'), P('w', 'seat-vacant-2'), P('v', 'm')]);

  s.section('intentional difference (fail closed): a caller whose own chain is broken gets no branch');
  // The portal draws what is left after it cuts a link, so a loop member who is cut loose "tops" the loop and sees the other members.
  // MINE branchOf() agrees with that (above), but decideScope() uses branchInfo() and will not hand a branch to a caller who sits in or below a
  // loop, or deeper than MAX_DEPTH: a reportsTo mistake in the data must never widen what a person sees, so they fall to their own department/self.
  const emps = (list) => { const m = {}; list.forEach((e) => { m[e.id] = { department: 'Cutting', username: e.username, reportsTo: e.reportsTo }; }); return m; };
  const dec = (id, list) => D.decideScope({ email: 'x@groovy.op', tier: 'head', department: 'Cutting', empId: id, employees: emps(list) });
  const loopTop = dec('x', cyc), tailTop = dec('t', tail);
  s.ok('portal: loop top x sees y (a branch)', theirsScope('x', cyc).length === 2);
  s.ok('mine: loop member x is NOT given the branch, only the department', loopTop.basis === 'department' && loopTop.empIds.join() === 'x' && loopTop.departments.join() === 'cutting');
  s.ok('mine: a caller below a loop is also not given a branch (chain broken)', tailTop.basis === 'department' && tailTop.empIds.join() === 't');
  s.eq('mine: branchInfo names the reason (loop)', D.branchInfo('x', emps(cyc)).chain + ',' + D.branchInfo('t', emps(tail)).chain, 'loop,loop');
  const c9 = emps(chain9);
  s.eq('mine: a caller deeper than 8 levels is flagged too-deep and gets department/self', D.branchInfo('n8', c9).chain + ',' + dec('n8', chain9).basis, 'too-deep,department');
  s.ok('mine: a healthy head with people below still gets the branch', dec('n0', chain9).basis === 'branch' && dec('n0', chain9).empIds.length === 8);
  s.ok('mine: a healthy head under a loop-free tree next to a loop is unaffected', dec('h', [P('h'), P('a', 'h'), P('x', 'y'), P('y', 'x')]).basis === 'branch');
  return s;
};

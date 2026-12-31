/* Master Accounts read side of the new kit (ui-kit/src/logic/ma.js over ui-kit/src/logic/ma-core.js): plain node.
   Proves, on a made-up closed period (opening, expenses, a commitment paid and a commitment overdue, transfers confirmed and waiting, a count
   that is short, courier receipts with one collected, a voided document, an unlabelled posting, a failed drawer read):
   - the kit's copy of the core is js/ma-core.js unchanged (every line before the export footer, byte for byte) and exports every name the old file does;
   - the kit's context, holder rows, cash in hand, spendable, trial balance, ledger (several filters), commitment statuses, calendar, needs-attention
     items and uncollected list EQUAL what the old page (js/ma-core.js + js/master-accounts.js _maCtx / _maAttention / _maCalendarOf, run in the harness)
     computes from the same documents;
   - the idle re-lock fires exactly at the window and not before, and the pure function agrees with the old _maNeedsRelock at every probe;
   - the kit logic reads and writes nothing (no firebase, no js/ import, no clock of its own).
   Not proved here: how it looks, the lock itself, the audit 'enter' row, the maCanSee gate (all stay in js/master-accounts.js). */
'use strict';
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const M = require('../js/ma-core.js');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const J = JSON.stringify;
const clone = v => JSON.parse(J(v));

// ── a made-up closed period; every figure and name is invented ──
const TODAY = '2026-10-20';
const SET = M.maSettings(null);
const IDX = M.maChartIndex(M.maChart('groovy', []));
let seq = 0;
const meta = u => ({ by: u || 'afnan', byName: (u || 'afnan').replace(/^./, c => c.toUpperCase()), ts: 1790000000000 + (++seq) * 1000 });
function mk(dt, input, u, extra) {
  const d = M.maBuildDoc(dt, input, Object.assign(meta(u), extra || {}), IDX, SET);
  d.id = dt[0] + seq; d.no = M.maDocNo(dt, d.fy || 'FY27', seq);
  return d;
}
const NONE = { kind: 'none', rate: 0, amount: 0 };
const Jn = (kind, input, u) => mk('journal', Object.assign({ kind }, input), u);

const open = Jn('opening', { date: '2026-07-01', lines: [{ account: '1011', side: 'dr', amount: 500000 }, { account: '1020', side: 'dr', amount: 2000000 }, { account: '1012', side: 'dr', amount: 300000 }] });
const rentPaid = Jn('money_out', { date: '2026-10-06', holder: '1020', account: '6040', payee: 'Landlord', amount: 250000, tax: NONE, commitmentId: 'c1', commitmentPeriod: '2026-10' });
rentPaid.commitmentId = 'c1'; rentPaid.commitmentPeriod = '2026-10';
const tea = Jn('money_out', { date: '2026-10-08', holder: '1011', account: '6120', payee: 'Chai wala', amount: 3500, tax: NONE });
const sale = Jn('money_in', { date: '2026-10-09', holder: '1020', account: '4010', payee: 'Walk-in sale', amount: 180000, tax: NONE });
const unlabelled = Jn('money_out', { date: '2026-10-10', holder: '1011', account: '9020', payee: 'Someone', amount: 900, tax: NONE });
const dup = Jn('money_out', { date: '2026-10-11', holder: '1011', account: '6120', payee: 'Entered twice', amount: 7000, tax: NONE });
const voided = M.maApplyVoid(dup, { by: 'afnan', at: 1790900000000, reason: 'entered twice' });
const trDone = mk('transfer', { date: '2026-10-09', from: '1011', to: '1012', amount: 70000 }, 'afnan');
const trWait = mk('transfer', { date: '2026-10-12', from: '1011', to: '1012', amount: 25000 }, 'afnan');   // waits, 8 days
const trDrawer = mk('transfer', { date: '2026-10-18', from: '1011', to: '1010', amount: 40000 }, 'afnan'); // waits to go into the mirrored drawer
trDone.status = 'confirmed'; trWait.status = 'pending'; trDrawer.status = 'pending';
const countShort = mk('count', { date: '2026-10-15', holder: '1011', counted: 98000, note: 'counted short' }, 'afnan', { bookBalance: 100000 });
const joint = [open, rentPaid, tea, sale, unlabelled, voided];
// courier receipts from made-up parcels: three receipts, one of them collected
const px = (o, n) => Object.assign({ trackingNumber: 'KIT' + n, status: 'Delivered', statusCategory: 'delivered', dispatched: true, transactionDate: '2026-07-08T10:00:00',
  orderPickupDate: '2026-07-09T09:00:00', orderDeliveryDate: '2026-07-10T16:00:00', cod: 3000, transactionFee: 180, transactionTax: 28.8, reversalFee: 0, reversalTax: 0,
  upfrontPayment: 0, reservePayment: 0, balancePayment: 0, syncedAt: 1790000000000, cprCheckedAt: 1790100000000 }, o);
const DER = M.maCprDerive([
  px({ cod: 3000, cprNumber_1: 'K-1', cpr1Date: '2026-07-14', upfrontPayment: 2400 }, 1),
  px({ cod: 2000, cprNumber_1: 'K-1', cpr1Date: '2026-07-14', upfrontPayment: 1500, cprNumber_2: 'K-2', cpr2Date: '2026-07-21', reservePayment: 200 }, 2),
  px({ cod: 1000, transactionFee: 100, transactionTax: 16, cprNumber_1: 'K-3', cpr1Date: '2026-07-28', upfrontPayment: 800 }, 3),
], { from: '2026-07-01', today: '2026-08-05' });
const CPRS = M.maCourierDocs(DER, SET).filter(d => ['upfront', 'reserve', 'mixed'].indexOf(d.kind) >= 0);
const ATT = { publicId: 'ma/' + 'a'.repeat(64), format: 'jpg', type: 'authenticated', resourceType: 'image' };
const coll = M.maBuildDoc('collection', { courier: 'postex', holder: '1011', amount: CPRS[0].net, date: '2026-10-14', cprNos: [CPRS[0].id], attachments: [ATT] },
  Object.assign(meta('afnan'), { cprs: CPRS }), IDX, SET);
coll.no = 'CL-27-0001'; coll.id = 'CL-27-0001';
const rent = { id: 'c1', name: 'Rent — factory', kind: 'fixed', cadence: 'monthly', dueDay: 5, account: '6040', holder: '1020', amountExpected: 250000, active: true, from: '2026-10-01' };
const net = { id: 'c2', name: 'Internet bill', kind: 'fixed', cadence: 'monthly', dueDay: 2, account: '6040', holder: '1020', amountExpected: 6000, active: true, from: '2026-10-01' };       // nothing recorded: overdue
const elec = { id: 'c3', name: 'Electricity', kind: 'fixed', cadence: 'monthly', dueDay: 25, account: '6040', holder: '1020', amountExpected: 0, active: true, from: '2026-10-01' };       // amount varies, due soon
const COMMITMENTS = [rent, net, elec];
const DOCS = { journal: joint, transfer: [trDone, trWait, trDrawer], counts: [countShort], cpr: CPRS, collection: [coll] };
const CLOSES = [];
const NOW_MS = 1790000000000 + 400 * 3600000;

// a Date that always says the same instant: the old page reads the clock, the kit never does
function fakeDate(y, mo, d, ms) {
  const FIX = new Date(y, mo - 1, d, 12).getTime();
  return class FD extends Date { constructor(...a) { if (a.length) super(...a); else super(FIX); } static now() { return ms == null ? FIX : ms; } };
}
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
function oldPage(o) {
  const [y, mo, d] = o.today.split('-').map(Number);
  const app = loadApp({ files: ['js/ma-core.js', 'js/master-accounts.js'], currentPage: 'ma-overview', session: { uid: 'u-afnan', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' },
    globals: { localStorage: o.ls || LS, Date: fakeDate(y, mo, d, o.nowMs), auth: { currentUser: { uid: 'u-afnan', metadata: { lastSignInTime: o.lastSignIn || '' } } } } });
  app.run('maData.journal=' + J(DOCS.journal) + ';maData.transfer=' + J(DOCS.transfer) + ';maData.counts=' + J(DOCS.counts) + ';maData.cpr=' + J(DOCS.cpr) + ';maData.collection=' + J(DOCS.collection) +
    ';maData.commitments=' + J(COMMITMENTS) + ';maData.closes=' + J(CLOSES) + ';maData.backups=' + J(o.backups || []) + ';_maMirror=' + J(o.mirror || { ok: false, cash: null, why: 'x' }));
  return app;
}

module.exports = async function () {
  const s = suite('kit-ma');
  const K = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/ma.js')).href);
  const KC = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/ma-core.js')).href);
  const G = await import(pathToFileURL(path.join(ROOT, 'ui-kit/scripts/sync-ma-core.mjs')).href);

  s.section('1 the kit\'s copy of the core is the old core');
  { const src = read('js/ma-core.js'), copy = read('ui-kit/src/logic/ma-core.js');
    s.ok('the copy is exactly what the sync script writes from js/ma-core.js now (run: node ui-kit/scripts/sync-ma-core.mjs)', copy === G.buildCopy(src));
    const cut = src.lastIndexOf("if(typeof module!=='undefined'&&module.exports){");
    s.ok('every line before the export footer is unchanged, byte for byte', copy.startsWith(G.BANNER + src.slice(0, cut)) && copy.length > 100000);
    s.ok('the sync script\'s --check exits 0 when in step', cp.spawnSync(process.execPath, ['ui-kit/scripts/sync-ma-core.mjs', '--check'], { cwd: ROOT }).status === 0);
    s.eq('the copy exports every name the old file does (' + Object.keys(M).length + ')', Object.keys(M).filter(k => !(k in KC)).join(), '');
    s.ok('and they are the same kind of thing (functions stay functions, tables stay tables)', Object.keys(M).every(k => typeof M[k] === typeof KC[k]));
    s.ok('a diverged copy would be caught: one changed character in the arithmetic makes the comparison fail', G.buildCopy(src.replace('const net=s.dr-s.cr;', 'const net=s.dr-s.cr+1;')) !== copy);
    const kitSrc = read('ui-kit/src/logic/ma.js');
    s.ok('ma.js imports only ./ma-core.js (nothing from js/, no Firebase, no network)', [...kitSrc.matchAll(/from\s+'([^']+)'/g)].every(m => m[1] === './ma-core.js') && !/firebase|fetch\(|localStorage|\bsession\b/.test(kitSrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
    s.ok('ma.js has no clock of its own (Date.now / new Date); today and now are arguments', !/Date\.now|new Date/.test(kitSrc.replace(/\/\/.*$/gm, '')));
    s.ok('the old page files are untouched by this suite\'s subject: ma.js does not mention lock, audit or maCanSee', !/maCanSee|_maShowLock|_maAuditQuiet/.test(kitSrc.replace(/\/\/.*$/gm, ''))); }

  s.section('2 the made-up period is what the tests think it is');
  { const all = DOCS.journal.concat(DOCS.transfer, DOCS.counts, DOCS.cpr, DOCS.collection);
    s.ok('a voided document, an unlabelled posting, a waiting transfer, a short count and a collection are in it', all.some(d => d.status === 'void') && M.maUnlabelled(all, IDX, SET).length === 1 && all.some(d => d.dt === 'transfer' && d.status === 'pending') && all.some(d => d.dt === 'count' && d.difference < 0) && all.some(d => d.dt === 'collection'));
    s.eq('three courier receipts, one collected', CPRS.length + ',' + M.maUncollected(all, SET).length, '3,2'); }

  const mirrorOk = { ok: true, cash: 45000, at: 1 };
  const backups = [{ id: 'b1', at: NOW_MS - 3600000, ok: true }];
  const scenario = (name, o) => {
    const w = oldPage(o);
    const old = (e) => JSON.parse(w.run('JSON.stringify(' + e + ')'));
    const ctxIn = { docs: DOCS, accounts: [], settings: null, mirrorBalances: o.mirror && o.mirror.ok ? { '1010': o.mirror.cash } : {}, today: o.today };
    const ctx = K.maContext(ctxIn);
    const oc = old('(function(){const c=_maCtx();return {s:c.s,docs:c.docs,lines:c.lines,holders:c.holders,today:c.today};})()');
    s.eq(name + ': settings, documents, postings, holder rows and today are the same', J(clone({ s: ctx.s, docs: ctx.docs, lines: ctx.lines, holders: ctx.holders, today: ctx.today })), J(oc));
    s.eq(name + ': holder rows', J(clone(K.holderRows(ctx))), J(old('_maCtx().holders')));
    s.eq(name + ': cash in hand (total, complete, waiting)', J(clone(K.cashInHand(ctx))), J(old('maCashInHand(_maCtx().holders)')));
    s.eq(name + ': spendable', J(clone(K.spendable(ctx))), J(old('maSpendable(_maCtx().holders)')));
    s.eq(name + ': trial balance', J(clone(K.trialBalance(ctx))), J(old('maTrialBalance(_maCtx().lines,_maCtx().idx)')));
    s.eq(name + ': trial balance as of 15 Oct', J(clone(K.trialBalance(ctx, { asOf: '2026-10-15' }))), J(old('maTrialBalance(_maCtx().lines,_maCtx().idx,{asOf:"2026-10-15"})')));
    for (const f of [{}, { account: '1011' }, { holder: '1020', from: '2026-10-01', to: '2026-10-31' }, { q: 'landlord' }, { dt: 'transfer' }, { account: '1011', q: 'chai' }, { kind: 'money_out' }, { account: '1010' }])
      s.eq(name + ': ledger ' + J(f), J(clone(K.ledger(ctx, f))), J(old('(function(){const c=_maCtx();return maLedger(c.lines,' + J(f) + ',c.idx,c.s);})()')));
    s.eq(name + ': commitment statuses (paid, overdue, varies)', J(clone(K.commitmentStatuses(ctx, COMMITMENTS).map(x => x.status))), J(old('maData.commitments.map(c=>maCommitmentStatus(c,_maCtx().docs,_maCtx().today,_maCtx().s))')));
    const kitCal = K.calendar(ctx, { commitments: COMMITMENTS });
    s.eq(name + ': 30-day calendar', J(clone(kitCal)), J(old('_maCalendarOf(_maCtx())')));
    const att = K.attention(ctx, { commitments: COMMITMENTS, viewer: 'afnan', closes: CLOSES, backup: (o.backups || [])[0] || null, nowMs: o.nowMs, run: null });
    const oldAtt = old('_maAttention(_maCtx())');
    s.eq(name + ': needs-attention items (' + oldAtt.length + '), same words, basis, action and order', J(clone(att.items)), J(oldAtt));
    s.eq(name + ': the calendar the list was built on is the same', J(clone(att.calendar)), J(old('_maCtx()._cal')));
    s.eq(name + ': uncollected courier receipts', J(clone(K.uncollected(ctx))), J(old('maUncollected(_maCtx().docs,_maCtx().s)')));
    return { ctx, att: oldAtt, old };
  };

  s.section('3 old page vs kit: 20 Oct 2026, drawer read from Store Accounts');
  const a = scenario('A', { today: TODAY, nowMs: NOW_MS, mirror: mirrorOk, backups });
  { const t = K.trialBalance(a.ctx);
    s.ok('the trial balance balances', t.balanced === true && t.dr === t.cr && t.rows.length > 5);
    s.ok('the voided entry posts nothing; the unlabelled one is in 9020', !a.ctx.lines.some(l => l.doc && l.doc.id === voided.id) && a.ctx.lines.some(l => l.account === '9020' && l.dr === 900));
    s.ok('the waiting handover into the drawer is shown as waiting, not counted twice', K.cashInHand(a.ctx).waiting === 40000 && K.holderRows(a.ctx).find(h => h.code === '1010').pendingIn === 40000);
    s.ok('the attention list holds a concern (overdue bill), a waiting transfer and the unlabelled queue, concerns first',
      a.att.some(x => x.state === 'concern' && /Internet bill/.test(x.sentence)) && a.att.some(x => /waiting to be confirmed/.test(x.sentence)) && a.att.some(x => /nlabelled|not named|account/i.test(x.sentence)) && a.att.map(x => x.state).join().replace(/watch/g, 'w').indexOf('w,concern') < 0); }

  s.section('4 old page vs kit: the drawer could not be read (never shown as zero)');
  const b = scenario('B', { today: TODAY, nowMs: NOW_MS, mirror: { ok: false, cash: null, why: 'refused' }, backups });
  s.ok('cash in hand says it is incomplete and the list says the drawer could not be read', K.cashInHand(b.ctx).complete === false && b.att.some(x => /could not be read from Store Accounts/.test(x.sentence)) && K.holderRows(b.ctx).find(h => h.code === '1010').balance === null);

  s.section('5 old page vs kit: three weeks on (13 Nov), no backup yet');
  const c = scenario('C', { today: '2026-11-13', nowMs: NOW_MS + 24 * 86400000, mirror: mirrorOk, backups: [] });
  s.ok('the day moved the statuses and the list (more items than on 20 Oct, rent for November overdue)', c.att.length >= a.att.length && c.att.some(x => /Rent/.test(x.sentence)));

  s.section('6 idle re-lock: exactly after the window, never before');
  { const MIN = 60000, now = 1790000000000;
    const R = (o) => K.needsRelock(Object.assign({ now, relockMinutes: 15 }, o));
    s.ok('nothing ever seen = locked', R({}) === true);
    s.ok('touched 14 min 59 s ago = still open', R({ lastTouch: now - (15 * MIN - 1000) }) === false);
    s.ok('touched 1 ms inside the window = still open', R({ lastTouch: now - (15 * MIN - 1) }) === false);
    s.ok('touched exactly 15 min ago = locked again', R({ lastTouch: now - 15 * MIN }) === true);
    s.ok('touched 15 min 1 s ago = locked', R({ lastTouch: now - (15 * MIN + 1000) }) === true);
    s.ok('the other tab\'s stamp counts the same way (inside = open, at the window = locked)', R({ lastActive: now - 14 * MIN }) === false && R({ lastActive: now - 15 * MIN }) === true);
    s.ok('a stamp from the future never keeps it open', R({ lastActive: now + 5 * MIN }) === true && R({ lastSignIn: now + 5 * MIN }) === true);
    s.ok('a fresh sign-in (number or date text) keeps it open, an old one does not', R({ lastSignIn: now - 2 * MIN }) === false && R({ lastSignIn: new Date(now - 2 * MIN).toUTCString() }) === false && R({ lastSignIn: now - 30 * MIN }) === true && R({ lastSignIn: 'not a date' }) === true);
    s.ok('the window follows the setting: 5 minutes locks at 5, 240 at 240', K.needsRelock({ now, relockMinutes: 5, lastTouch: now - 5 * MIN }) === true && K.needsRelock({ now, relockMinutes: 5, lastTouch: now - 5 * MIN + 1 }) === false && K.needsRelock({ now, relockMinutes: 240, lastTouch: now - 239 * MIN }) === false);
    s.ok('the default window is 15 minutes', K.needsRelock({ now, lastTouch: now - 14 * MIN }) === false && K.needsRelock({ now, lastTouch: now - 15 * MIN }) === true);
    s.eq('the window comes from the stored settings the same way the old page reads it (default, set, clamped)', [K.relockWindowMs(null), K.relockWindowMs({ relockMinutes: 30 }), K.relockWindowMs({ relockMinutes: 9999 }), K.relockWindowMs({ relockMinutes: 0 })].join(),
      [15, 30, M.maSettings({ relockMinutes: 9999 }).relockMinutes, M.maSettings({ relockMinutes: 0 }).relockMinutes].map(m => m * 60000).join());
    // the old function, run in the harness with the clock fixed, must agree with the pure one at every probe
    const probes = [0, 1000, 14 * MIN, 15 * MIN - 1, 15 * MIN, 15 * MIN + 1, 60 * MIN];
    let same = 0, total = 0;
    for (const mode of ['touch', 'active', 'signin', 'none']) for (const age of probes) {
      const ls = { getItem: () => (mode === 'active' ? J({ 'u-afnan': now - age }) : null), setItem() {}, removeItem() {} };
      const w = oldPage({ today: TODAY, nowMs: now, ls, lastSignIn: mode === 'signin' ? new Date(now - age).toUTCString() : '' });
      if (mode === 'touch') w.run('_maLastTouch=' + (now - age));
      const oldAns = w.run('_maNeedsRelock()');
      const newAns = K.needsRelock({ now, relockMinutes: 15, lastTouch: mode === 'touch' ? now - age : 0, lastActive: mode === 'active' ? now - age : null, lastSignIn: mode === 'signin' ? Date.parse(new Date(now - age).toUTCString()) : null });
      total++; if (oldAns === newAns) same++; else s.ok('relock probe ' + mode + ' age ' + age + ': old ' + oldAns + ' new ' + newAns, false);
    }
    s.eq('the pure function and the old _maNeedsRelock agree at all ' + total + ' probes (three clocks x seven ages, plus none)', same, total); }

  return s;
};

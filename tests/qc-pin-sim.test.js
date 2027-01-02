/* QC PIN lock rule (Jan 2027): a simulated working day and a simulated attacker, run through the REAL netlify/lib/qc-pin-core.js checkPin.
   The rule: a WRONG try is remembered for 24 hours (up to 25 timestamps on the qc_pins record); 6 wrong within 15 minutes lock that PIN for 15 minutes;
   25 wrong within 24 hours lock it until a manager resets it. A RIGHT PIN erases nothing, old tries just age out.
   Why: checkers type their PIN at every save (hundreds a day). The first version (5 wrong tries inside a rolling 24 h, cleared only by 24 h of quiet)
   locked an honest checker after a handful of ordinary typos in a day; section 1 proves that on the old rule (OLD_* below is a copy of it), section 2 proves the new one.
   Deterministic: seeded RNG. PBKDF2 runs with iter 1 here only so 1.8 million checks finish; the iteration count is not what this test is about. */
'use strict';
const harness = require('./harness');
const { suite } = harness;
const core = require('../netlify/lib/qc-pin-core.js');

const MIN = 60000, HOUR = 3600000, DAY = 24 * HOUR;
const SALT = '0123456789abcdef0123456789abcdef', EMP = 'zCuTdnXxgp0LfQbWZ2d8', RIGHT = '4821';
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
async function rec0() { return { employeeId: EMP, salt: SALT, hash: await core.hashPin(RIGHT, SALT, 1), iter: 1, fails: 0, lockedAt: null, tries: [], lockUntil: null }; }
const wrongPin = r => { let p; do { p = String(Math.floor(r() * 10000)).padStart(4, '0'); } while (p === RIGHT); return p; };

// The FIRST rule (commit 328247e8), kept here only to show the problem it had: 5 wrong inside a rolling 24 h, a right PIN clears nothing.
async function oldCheck(r, pin, at) {
  if (r.lockedAt != null) return { result: 'locked', record: r };
  if (pin === RIGHT) return { result: 'ok', record: r };
  const stale = r.fails > 0 && at - r.failAt > DAY, fails = (stale ? 0 : r.fails) + 1;
  return fails >= 5 ? { result: 'locked', record: Object.assign({}, r, { fails, failAt: at, lockedAt: at }) } : { result: 'wrong', record: Object.assign({}, r, { fails, failAt: at }) };
}

// One working day for one checker: `saves` PIN entries between 08:00 and 16:00, each typed wrong with probability p (then retyped, which can be wrong again).
async function honestDay(check, rec, day0, r, saves, p) {
  const ts = []; for (let i = 0; i < saves; i++) ts.push(day0 + 8 * HOUR + Math.floor(r() * 8 * HOUR)); ts.sort((a, b) => a - b);
  let lockouts = 0, wrongs = 0;
  for (const t0 of ts) {
    let t = t0, tries = 0;
    for (;;) {
      const typo = r() < p && tries < 6;
      const c = await check(rec, typo ? wrongPin(r) : RIGHT, t);
      rec = c.record; tries++;
      if (typo) wrongs++;
      if (c.result === 'locked') { lockouts++; return { rec, lockouts, wrongs, why: c.record.lockUntil === null ? 'day' : 'short' }; }
      if (c.result === 'ok') break;
      t += 5000 + Math.floor(r() * 15000);
    }
  }
  return { rec, lockouts, wrongs };
}
async function honestYears(check, days, p, seed) {
  const r = rng(seed); let lockouts = 0, lockedDays = 0, wrongs = 0, maxDay = 0;
  const recs = []; for (let i = 0; i < 6; i++) recs.push(await rec0());
  for (let d = 0; d < days; d++) for (let i = 0; i < 6; i++) {
    const o = await honestDay(check, recs[i], 1800000000000 + d * DAY, r, 300, p);
    // a lockout ends that checker's day in this model; the manager resets (the simulation counts it, it does not hide it)
    recs[i] = o.lockouts ? await rec0() : o.rec; lockouts += o.lockouts; lockedDays += o.lockouts ? 1 : 0; wrongs += o.wrongs; if (o.wrongs > maxDay) maxDay = o.wrongs;
  }
  return { lockouts, lockedDays, wrongs, maxDay };
}

// An attacker who also has the real person type the right PIN now and then. `plan(i, t)` -> the time of the next guess, or null to stop. Returns the guesses the server
// ACCEPTED as tries (result wrong, or the try that locked; a refusal because it is already locked is not a try), their times, and the final record.
async function attack(plan, days, rightEvery) {
  let rec = await rec0(), t = 1800000000000; const end = t + days * DAY, acc = []; let nextRight = t + rightEvery, i = 0, everLocked = false;
  const r = rng(99);
  while (t < end) {
    const g = plan(i, t); if (g === null) break;
    while (nextRight < g) { rec = (await core.checkPin(rec, RIGHT, nextRight)).record; nextRight += rightEvery; }   // the real person signs in (or is refused while locked)
    t = g; i++;
    const before = (rec.tries || []).length, c = await core.checkPin(rec, wrongPin(r), t);
    if (c.result === 'locked' && !c.record.lockedAt) { /* cannot happen */ }
    if (c.result !== 'locked' || (c.record.tries || []).length > before) acc.push(t);
    if (c.record.lockedAt != null) everLocked = true;
    rec = c.record;
  }
  return { acc, rec, everLocked };
}
const maxIn24h = ts => { let m = 0, j = 0; for (let i = 0; i < ts.length; i++) { while (ts[i] - ts[j] >= DAY) j++; m = Math.max(m, i - j + 1); } return m; };

module.exports = async function () {
  const s = suite('qc-pin-sim');

  s.section('1. the first rule locks honest checkers (proof of the problem)');
  {
    const o = await honestYears(oldCheck, 100, 0.02, 7);
    s.ok('OLD rule, 2% typos, 6 checkers x 300 saves x 100 days: honest lockouts happen (' + o.lockouts + ')', o.lockouts > 0);
  }

  s.section('2. the new rule: honest checkers, 6 x 300 saves a day, 1000 simulated days');
  const P = core.LOCK_AFTER;
  s.eq('constants: lock after 6 wrong within 15 min, for 15 min; 25 wrong per 24 h hard-locks', [P, core.SHORT_WINDOW_MS, core.SHORT_LOCK_MS, core.DAY_CAP, core.DAY_WINDOW_MS].join(), [6, 15 * MIN, 15 * MIN, 25, DAY].join());
  for (const p of [0.01, 0.02]) {
    const o = await honestYears(async (r, pin, t) => core.judge(r, pin === RIGHT, t), 1000, p, p === 0.01 ? 11 : 22);
    s.eq('typo rate ' + p * 100 + '%: honest lockouts in 6000 checker-days (typos typed: ' + o.wrongs + ', worst single checker day: ' + o.maxDay + ' wrong)', o.lockouts, 0);
  }

  {
    // judge() is checkPin() without the hashing; prove they agree on a long random sequence so the fast simulation above says something about checkPin
    const r = rng(5); let a = await rec0(), b = a, same = true, t = 1800000000000;
    for (let i = 0; i < 400; i++) { t += Math.floor(r() * 20 * MIN); const pin = r() < 0.4 ? RIGHT : wrongPin(r); const x = await core.checkPin(a, pin, t), y = core.judge(b, pin === RIGHT, t); if (x.result !== y.result || JSON.stringify(x.record) !== JSON.stringify(y.record)) same = false; a = x.record; b = y.record; }
    s.ok('judge() and checkPin() agree on 400 random tries', same);
  }

  s.section('3. the new rule: an attacker who has the real person sign in between guesses');
  {
    const plans = {
      'as fast as allowed (1 guess a minute, real person signs in every 10 min)': [(i, t) => (i === 0 ? t : t + MIN), 10 * MIN],
      'four guesses then wait out the 15 minutes, again and again': [(() => { let at = 1800000000000; return (i, t) => { at = i === 0 ? t : (i % 4 === 0 ? at + 15 * MIN + 1000 : at + 1000); return at; }; })(), 3 * MIN],
      'the slowest way to stay unlocked (one guess every 61 minutes)': [(i, t) => (i === 0 ? t : t + 61 * MIN), 30 * MIN],
      'just under the 15-minute window (one every 3 min 1 s; a right PIN every minute)': [(i, t) => (i === 0 ? t : t + 3 * MIN + 1000), MIN]
    };
    for (const k of Object.keys(plans)) {
      const o = await attack(plans[k][0], 10, plans[k][1]);
      s.ok('"' + k + '": at most 25 guesses accepted in any 24 h (saw ' + maxIn24h(o.acc) + ', ' + o.acc.length + ' in 10 days)', maxIn24h(o.acc) <= 25);
    }
    const f = await attack(plans['as fast as allowed (1 guess a minute, real person signs in every 10 min)'][0], 10, 10 * MIN);
    s.ok('the fast attacker hits the lock (locked, and stays locked: 25 guesses in total, no more, in 10 days)', f.everLocked && f.rec.lockedAt != null && f.acc.length <= 25, f.acc.length + ' guesses');
    const sl = await attack(plans['the slowest way to stay unlocked (one guess every 61 minutes)'][0], 10, 30 * MIN);
    s.ok('the slowest attacker is never locked, and gets at most 24 guesses a day', maxIn24h(sl.acc) <= 24 && !sl.everLocked, maxIn24h(sl.acc) + ' a day');
    let c = await core.checkPin(f.rec, RIGHT, 1800000000000 + 11 * DAY);
    s.eq('a hard lock does not age out: still locked 11 days later, even for the right PIN', c.result, 'locked');
    const reset = core.resetRecord(f.rec);
    s.ok('a manager reset clears the lock and the tries (PIN blanked)', reset.lockedAt === null && reset.lockUntil === null && reset.tries.length === 0 && reset.fails === 0 && reset.hash === '');
  }

  s.section('4. timed lock: 6 wrong within 15 minutes, free again after 15 minutes');
  {
    const T = 1800000000000; let r = await rec0(), x;
    for (let i = 0; i < 5; i++) { x = await core.checkPin(r, '0001', T + i * 1000); r = x.record; }
    s.eq('5 wrong: not locked', x.result + ':' + r.lockedAt, 'wrong:null');
    x = await core.checkPin(r, '0001', T + 5000); r = x.record;
    s.ok('6th wrong within 15 min: locked for 15 min', x.result === 'locked' && r.lockedAt === T + 5000 && r.lockUntil === T + 5000 + 15 * MIN);
    x = await core.checkPin(r, RIGHT, T + 10 * MIN);
    s.ok('the right PIN is refused during the lock and the record is not changed', x.result === 'locked' && JSON.stringify(x.record) === JSON.stringify(r));
    x = await core.checkPin(r, RIGHT, T + 5000 + 15 * MIN);
    s.ok('after 15 minutes the right PIN works, the lock is gone, the 6 tries stay in the day count', x.ok === true && x.record.lockedAt === null && x.record.lockUntil === null && x.record.tries.length === 6);
    x = await core.checkPin(r, '0001', T + 5000 + 15 * MIN);
    s.ok('after 15 minutes a wrong try is just wrong (the 6 earlier ones are out of the 15-minute window)', x.result === 'wrong' && x.record.tries.length === 7 && x.record.fails === 7);
    r = await rec0(); for (let i = 0; i < 5; i++) r = (await core.checkPin(r, '0001', T + i * 4 * MIN)).record;
    s.eq('5 wrong spread over 16 minutes + 1 more at 20: only 4 are inside the window, so not locked', (await core.checkPin(r, '0001', T + 20 * MIN)).result, 'wrong');
    r = await rec0(); for (let i = 0; i < 5; i++) r = (await core.checkPin(r, '0001', T + i * 2 * MIN)).record;
    s.eq('5 wrong over 8 minutes + 1 more at 10 min: 6 inside 15 minutes = locked', (await core.checkPin(r, '0001', T + 10 * MIN)).result, 'locked');
  }
  s.section('5. a record from the first rule (fails + failAt, no tries list) is read, not rejected');
  {
    const T = 1800000000000, old = Object.assign(await rec0(), { fails: 3, failAt: T }); delete old.tries; delete old.lockUntil;
    const x = await core.checkPin(old, '0001', T + 60000);
    s.ok('3 old wrong tries + 1 = 4, still open; the record now carries a tries list', x.result === 'wrong' && x.record.tries.length === 4 && x.record.fails === 4);
    const y = await core.checkPin(Object.assign({}, old, { lockedAt: T }), RIGHT, T + DAY * 3);
    s.eq('an old lock (lockedAt, no lockUntil) stays a manager-reset lock', y.result, 'locked');
  }
  s.section('6. how long a guesser needs at the cap');
  {
    const n4 = Array.from({ length: 10000 }, (_, i) => String(i).padStart(4, '0')).filter(p => !core.obviousPin(p)).length;
    const n6 = Array.from({ length: 1000000 }, (_, i) => String(i).padStart(6, '0')).filter(p => !core.obviousPin(p)).length;
    const d4 = Math.ceil(n4 / 24), d6 = Math.ceil(n6 / 24);
    s.ok('4-digit PIN: ' + n4 + ' allowed PINs, at most 24 untriggered guesses a day = ' + d4 + ' days (' + (d4 / 365).toFixed(1) + ' years) to try all of them', d4 > 365);
    s.ok('6-digit PIN: ' + n6 + ' allowed PINs = ' + d6 + ' days (' + Math.round(d6 / 365) + ' years) to try all of them', d6 / 365 > 100);
  }
  return s;
};

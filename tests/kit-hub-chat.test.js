/* Hub chat, plain logic (ui-kit/src/logic/hub-chat.js): grouping, the unread line, previews, the phone-number warning, the composer keys.
   Plus js/hub.js: the flag is empty by default (nobody sees Hub) and the page asks the kit only for a listed user.
   What it does NOT prove: how it looks or that the built kit mounts in the page (that is the emulator run: dev/emulator/hub-screen.js). */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');

module.exports = async function () {
  const s = suite('kit-hub-chat');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/hub-chat.js')).href);
  const eqj = (label, a, b) => s.ok(label, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b) ? undefined : 'got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b));
  const M = (id, a, t, extra) => Object.assign({ id, a, t }, extra || {});

  s.section('1 grouping: same sender within 5 minutes');
  { const list = [M('1', 'sami', '10:00'), M('2', 'sami', '10:04'), M('3', 'sami', '10:10'), M('4', 'abdullah', '10:11'), M('5', 'sami', '10:12')];
    const g = L.groupRuns(list);
    s.eq('first message starts a run', g[0].first, true);
    eqj('4 minutes later, same sender: same run', [g[0].last, g[1].first], [false, false]);
    eqj('6 minutes after the previous: a new run', [g[1].last, g[2].first], [true, true]);
    eqj('another sender breaks the run', [g[2].last, g[3].first, g[3].last, g[4].first], [true, true, true, true]); }
  { const list = [M('1', 'sami', '10:00'), M('2', 'sami', '10:05')];
    eqj('exactly 5 minutes is still one run', L.groupRuns(list).map(x => x.first), [true, false]); }
  { const list = [M('1', 'sami', '10:00'), M('2', 'sami', '10:06')];
    eqj('6 minutes is a new run', L.groupRuns(list).map(x => x.first), [true, true]); }
  { const list = [M('1', 'sami', '10:00'), M('d', '', '', { day: 'Today' }), M('2', 'sami', '10:01')];
    eqj('a day divider breaks the run', L.groupRuns(list).map(x => x.first), [true, true, true]); }
  { const list = [M('1', 'sami', '10:00'), M('2', 'sami', '10:01')];
    eqj('the unread line always starts a new run', L.groupRuns(list, '2').map(x => x.first), [true, true]); }
  { const list = [M('1', 'sami', '23:58'), M('2', 'sami', '00:01')];
    eqj('time going backwards (next day) is a new run, never a negative window', L.groupRuns(list).map(x => x.first), [true, true]); }
  eqj('a number of minutes works as the time too', L.groupRuns([M('1', 'a', 600), M('2', 'a', 603)]).map(x => x.first), [true, false]);
  eqj('empty list', L.groupRuns([]), []);

  s.section('2 the "N new messages" line');
  { const list = [M('d', '', '', { day: 'Today' }), M('1', 'sami', '09:00'), M('2', 'afnan', '09:01'), M('3', 'sami', '09:02'), M('4', 'abdullah', '09:03'), M('5', 'afnan', '09:04')];
    const d = L.unreadDivider(list, '1', 'afnan');
    s.eq('the line sits above the first message of someone else after the last read one', d && d.id, '3');
    s.eq('count is other people\'s messages from there (mine are not counted)', d && d.count, 2);
    s.eq('last read is the very last: no line', L.unreadDivider(list, '5', 'afnan'), null);
    s.eq('only my own messages after the last read: no line', L.unreadDivider(list, '4', 'afnan'), null);
    s.eq('no last-read marker: no line', L.unreadDivider(list, null, 'afnan'), null);
    s.eq('unknown marker: no line', L.unreadDivider(list, 'zzz', 'afnan'), null);
    s.eq('unreadCount agrees', L.unreadCount(list, '1', 'afnan'), 2); }
  { const list = [M('1', 'sami', '09:00'), M('s', 'ag1', '09:01', { sys: true, card: 'c1' }), M('2', 'sami', '09:02')];
    s.eq('a system line is not a person message and is not counted', L.unreadDivider(list, '1', 'afnan').count, 1); }

  s.section('3 last-message preview');
  const names = { sami: 'Sami', afnan: 'Afnan' };
  s.eq('plain text from someone', L.previewOf(M('1', 'sami', '10:00', { x: 'Hello' }), 'afnan', names), 'Sami: Hello');
  s.eq('my own message says You', L.previewOf(M('1', 'afnan', '10:00', { x: 'Hello' }), 'afnan', names), 'You: Hello');
  s.eq('voice note', L.previewOf(M('1', 'sami', '10:00', { voice: { len: '0:14' } }), 'afnan', names), 'Sami: Voice note 0:14');
  s.eq('photo with caption', L.previewOf(M('1', 'sami', '10:00', { ph: [{}], x: 'Zip' }), 'afnan', names), 'Sami: Photo · Zip');
  s.eq('order preview', L.previewOf(M('1', 'sami', '10:00', { order: '48213' }), 'afnan', names), 'Sami: Order #48213');
  s.eq('agent', L.previewOf(M('1', 'ag1', '10:00', { x: 'Read 3 messages' }), 'afnan', names), 'Ops agent: Read 3 messages');
  s.eq('nothing', L.previewOf(undefined, 'afnan', names), '');
  s.eq('last person message skips day lines and system lines', L.lastPersonMsg([M('1', 'sami', '10:00'), M('s', 'ag1', '10:01', { sys: true }), M('d', '', '', { day: 'x' })]).id, '1');

  s.section('4 phone-number warning');
  for (const t of ['0300 1234567', '03001234567', '0300-1234567', '+92 300 1234567', '+923001234567', '0092 300 1234567', '92-300-1234567', 'call 03451234567 now', '3001234567', '1234567890123', '300 123 4567', 'Number is 0321 7654321, thanks'])
    s.ok('flags: ' + t, L.looksLikePhoneNumber(t));
  for (const t of ['', 'Order 48213 is packed', '#48213', '48213 48177', '48213-48177', 'orders 48213, 48177 and 48190', '12 pieces at 1850', 'ETA 14:30', 'on 2026-12-27', '123456789', '12345678901234', 'Confirm 6 orders', 'PO-2446 lot 3'])
    s.ok('does not flag: ' + t, !L.looksLikePhoneNumber(t));
  s.ok('the warning text is the agreed one', L.PHONE_WARNING === 'That looks like a phone number. Customer details stay in GRVY Ops, not in chat.');

  s.section('5 composer keys');
  s.eq('Enter sends', L.composerKey('Enter', false, 'hello'), 'send');
  s.eq('Shift+Enter is a new line', L.composerKey('Enter', true, 'hello'), 'newline');
  s.eq('Enter on empty text sends nothing', L.composerKey('Enter', false, '   '), 'none');
  s.eq('other keys do nothing', L.composerKey('a', false, 'x'), 'none');

  s.section('6 the flag and the page hook (js/hub.js)');
  const src = fs.readFileSync(path.join(ROOT, 'js/hub.js'), 'utf8');
  s.ok('HUB_PILOT_USERS is an empty list by default', /const HUB_PILOT_USERS = \[\];/.test(src));
  s.ok('the page is gated by the flag AND the kit flag', /hubEnabled\(\)/.test(src) && /kitEnabled\(\)/.test(src));
  const code = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');   // comments may say "seen"; code may not
  s.ok('no seen state anywhere in the screen, its data or the logic', ['ui-kit/src/screens/Hub.tsx', 'ui-kit/src/screens/hub/data.ts', 'ui-kit/src/screens/hub/parts.tsx', 'ui-kit/src/logic/hub-chat.js'].every(f => !/\bseen\b/i.test(code(f))));
  s.ok('no red in the Hub files (no destructive colour, no red utility)', ['ui-kit/src/screens/Hub.tsx', 'ui-kit/src/screens/hub/parts.tsx', 'ui-kit/src/screens/hub/art.tsx', 'ui-kit/src/screens/hub/hub.css'].every(f => !/destructive|\bred\b-?|(text|bg|border|ring)-red/.test(code(f))));
  return s;
};

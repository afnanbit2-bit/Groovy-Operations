/* Hub data (phase 1): the store behind the Groups screen (ui-kit/src/logic/hub-data.js) run against its in-memory backend with two people, and the
   Firestore backend's SAFETY and shapes (js/hub-data.js) run against a fake Firebase function bag. No network, no database.
   What it does NOT prove: that the real Firestore SDK and the real rules agree (tests/hub-data-emulator.js does, in the emulator) or how it looks
   (dev/emulator/hub-live.js). */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 0));

module.exports = async function () {
  const s = suite('kit-hub-data');
  const D = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/hub-data.js')).href);
  const C = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/hub-chat.js')).href);
  const H = require(path.join(ROOT, 'js/hub-data.js'));
  const eqj = (label, a, b) => s.ok(label, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b) ? undefined : 'got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b));

  let clock = Date.UTC(2026, 11, 27, 9, 0, 0);
  const now = () => clock;
  const world = (opts) => {
    const hub = D.createMemoryHub({ now });
    hub.addGroup('ops', 'Operations', ['sami', 'umair']);
    hub.addGroup('csr', 'CSR', ['sami', 'abdullah']);
    hub.addGroup('own', 'Owners', ['afnan', 'ammar']);
    const mk = (me, extra) => { const st = D.createHubStore(Object.assign({ backend: hub.backendFor(me), me, now }, extra || {})); st.start(); return st; };
    return { hub, mk, opts };
  };
  const msgs = (st, gid) => st.getState().msgs[gid].filter((m) => !m.day);

  s.section('1 small pure helpers');
  { const ids = new Set(); for (let i = 0; i < 2000; i++) ids.add(D.newMessageId());
    s.eq('2000 new message ids are all different', ids.size, 2000);
    s.ok('an id is a plain safe string (no slash, no space), 14 to 40 long', Array.from(ids).every((x) => /^[a-z0-9]{14,40}$/.test(x)));
    eqj('reactionList groups users under one emoji, sorted by user', D.reactionList({ umair: '👍', abdullah: '👍', sami: '🙌' }), [['👍', ['abdullah', 'umair']], ['🙌', ['sami']]]);
    eqj('reactionList ignores empty values', D.reactionList({ sami: '' }), []);
    eqj('kindFor: images only = photo; a file or nothing = text', [D.kindFor([{ type: 'image/png' }]), D.kindFor([{ type: 'image/png' }, { type: 'application/pdf' }]), D.kindFor([])], ['photo', 'text', 'text']);
    const noon = new Date(2026, 11, 27, 12, 0).getTime();
    eqj('dayLabel: today, yesterday, then a date', [D.dayLabel(noon, noon), D.dayLabel(noon - 86400000, noon), D.dayLabel(new Date(2026, 11, 21, 12).getTime(), noon)], ['Today', 'Yesterday', 'Mon 21 Dec']);
    const list = D.withDays([{ id: 'a', ms: noon - 86400000 }, { id: 'b', ms: noon }, { id: 'c', ms: noon + 1000 }], noon);
    eqj('withDays puts a divider before the first message of each day', list.map((m) => m.day || m.id), ['Yesterday', 'a', 'Today', 'b', 'c']);
    eqj('lastReadIdFor: the newest message at or before the marker', [D.lastReadIdFor([{ id: 'a', ms: 10 }, { id: 'b', ms: 20 }, { id: 'c', ms: 30 }], 25), D.lastReadIdFor([{ id: 'a', ms: 10 }], null), D.lastReadIdFor([{ id: 'a', ms: 10 }], 5)], ['b', D.HUB_HEAD, D.HUB_HEAD]);
    const m = (a, ms, extra) => Object.assign({ id: 'x', a, ms, x: 'hi' }, extra || {});
    s.ok('edit: only your own text message that is not still sending', D.canEditMsg(m('sami', 1), 'sami') && !D.canEditMsg(m('umair', 1), 'sami') && !D.canEditMsg(m('sami', 1, { st: 'sending' }), 'sami'));
    s.ok('delete: your own for 15 minutes, never after', D.canDeleteMsg(m('sami', clock - 14 * 60000), 'sami', clock) && !D.canDeleteMsg(m('sami', clock - 16 * 60000), 'sami', clock) && !D.canDeleteMsg(m('umair', clock), 'sami', clock));
    s.ok('delete: an owner may delete any message, at any age', D.canDeleteMsg(m('sami', clock - 99 * 3600000), 'afnan', clock) && D.canDeleteMsg(m('sami', 1), 'ammar', clock)); }

  s.section('2 which groups a person sees');
  { const w = world(); const sami = w.mk('sami'); const nobody = w.mk('waqas'); const afnan = w.mk('afnan');
    eqj('Sami sees CSR and Operations (sorted), not Owners', sami.getState().groups.map((g) => g.id), ['csr', 'ops']);
    eqj('a person in no group sees none', nobody.getState().groups, []);
    eqj('an owner sees the groups they are IN, not every group', afnan.getState().groups.map((g) => g.id), ['own']);
    w.hub.setMembers('ops', ['umair']); await tick();
    eqj('taken out of a group: it goes from the list at once', sami.getState().groups.map((g) => g.id), ['csr']);
    [sami, nobody, afnan].forEach((x) => x.stop()); }

  s.section('3 send: shown as sending at once, normal when the server has it');
  { const w = world(); const sami = w.mk('sami'); const umair = w.mk('umair'); await tick();
    const id = sami.send('ops', { text: ' Order 48213 is packed ' });
    s.ok('send returns the new id', typeof id === 'string' && id.length > 10);
    const first = msgs(sami, 'ops');
    s.ok('right after send the message is there, from Sami, trimmed, marked sending', first.length === 1 && first[0].id === id && first[0].a === 'sami' && first[0].x === 'Order 48213 is packed' && first[0].st === 'sending', JSON.stringify(first));
    s.eq('...and nobody else has it yet', msgs(umair, 'ops').length, 0);
    await tick();
    const after = msgs(sami, 'ops');
    s.ok('after the server has it: still one message, no sending mark', after.length === 1 && !after[0].st);
    s.eq('Umair received it live, once', msgs(umair, 'ops').length, 1);
    s.eq('exactly one document on the server', w.hub.docs('ops').length, 1);
    const doc = w.hub.docs('ops')[0];
    s.ok('the document: author is the sender, kind text, no attachments', doc.author === 'sami' && doc.kind === 'text' && doc.attachments.length === 0);
    s.eq('an empty message is not sent', sami.send('ops', { text: '   ' }), null);
    s.eq('a message over 4000 characters is not sent', sami.send('ops', { text: 'x'.repeat(4001) }), null);
    s.eq('...and exactly 4000 is', typeof sami.send('ops', { text: 'x'.repeat(4000) }), 'string');
    await tick(); sami.stop(); umair.stop(); }

  s.section('4 a message sent twice with the same id is one message');
  { const w = world(); let n = 0; const same = () => 'fixedid' + (n++ ? '' : '');
    const sami = w.mk('sami', { newId: same }); await tick();
    sami.send('ops', { text: 'one' }); await tick();
    sami.send('ops', { text: 'one' }); await tick();   // the second try uses the same id: the server refuses the repeat, the store sees it is already there
    s.eq('two sends with one id: one document', w.hub.docs('ops').length, 1);
    const st = msgs(sami, 'ops');
    s.ok('and no failed message is left on screen', st.length === 1 && !st[0].st);
    // the first try arrived but its answer was lost: the store thinks it failed, retry finds it already there
    const w2 = world(); const b2 = w2.hub.backendFor('sami');
    await b2.send('ops', 'lost1', { author: 'sami', text: 'hello', kind: 'text', attachments: [] });
    const s2 = w2.mk('sami', { newId: () => 'lost1' }); await tick();
    s2.send('ops', { text: 'hello' }); await tick();
    s.eq('the answer was lost, the message was there: still one document', w2.hub.docs('ops').length, 1);
    s.ok('and it is shown as sent', msgs(s2, 'ops').length === 1 && !msgs(s2, 'ops')[0].st);
    sami.stop(); s2.stop(); }

  s.section('5 a refused send: calm "not sent", tap to retry, still one message');
  { const w = world(); const sami = w.mk('sami'); await tick();
    w.hub.failNext('sami', 'permission-denied');
    const id = sami.send('ops', { text: 'will fail once' }); await tick();
    const m = msgs(sami, 'ops');
    s.ok('it stays on screen, marked failed', m.length === 1 && m[0].id === id && m[0].st === 'failed', JSON.stringify(m));
    s.eq('nothing reached the server', w.hub.docs('ops').length, 0);
    s.eq('the line the screen shows is calm and exact', D.HUB_SEND_FAILED, 'Not sent. Tap to retry.');
    s.eq('retry accepts a failed message', sami.retry('ops', id), true);
    s.eq('...and shows it as sending again', msgs(sami, 'ops')[0].st, 'sending');
    await tick();
    s.ok('after the retry: one message, normal, one document, same id', msgs(sami, 'ops').length === 1 && !msgs(sami, 'ops')[0].st && w.hub.docs('ops').length === 1 && w.hub.docs('ops')[0].id === id);
    s.eq('retry of a message that is not failed does nothing', sami.retry('ops', id), false);
    w.hub.failNext('sami', 'unavailable'); const id2 = sami.send('ops', { text: 'drop me' }); await tick();
    sami.discard('ops', id2);
    s.eq('a failed message can be discarded', msgs(sami, 'ops').filter((x) => x.id === id2).length, 0);
    sami.stop(); }

  s.section('6 dropped connection: sending, then once, in order');
  { const w = world(); const sami = w.mk('sami'); const umair = w.mk('umair'); await tick();
    sami.send('ops', { text: 'before' }); await tick(); clock += 1000;
    w.hub.setNet('umair', false);
    s.eq('the store knows it is offline', umair.getState().online, false);
    const id = umair.send('ops', { text: 'sent while offline' }); await tick(); clock += 1000;
    s.eq('Umair sees it as sending', msgs(umair, 'ops').find((m) => m.id === id).st, 'sending');
    s.eq('Sami does not see it', msgs(sami, 'ops').some((m) => m.id === id), false);
    sami.send('ops', { text: 'while he was away' }); await tick(); clock += 1000;
    w.hub.setNet('umair', true); await tick();
    s.eq('back online: online again', umair.getState().online, true);
    const a = msgs(sami, 'ops').map((m) => m.x); const b = msgs(umair, 'ops').map((m) => m.x);
    eqj('Sami has all three, once, in the order the server got them', a, ['before', 'while he was away', 'sent while offline']);
    eqj('Umair has the same order', b, a);
    s.ok('Umair\'s message is normal now', !msgs(umair, 'ops').find((m) => m.id === id).st);
    s.eq('one document each', w.hub.docs('ops').length, 3);
    sami.stop(); umair.stop(); }

  s.section('7 unread count and the "new messages" line come from the read marker');
  { const w = world(); const sami = w.mk('sami'); const umair = w.mk('umair'); await tick();
    w.hub.setMarker('ops', 'umair', clock - 1);
    for (const x of ['a', 'b', 'c']) { sami.send('ops', { text: x }); await tick(); clock += 1000; }
    s.eq('Umair has 3 unread in Operations', umair.getState().unread.ops.n, 3);
    s.eq('...the total is 3', umair.getState().totalUnread, 3);
    s.eq('Sami never counts his own', sami.getState().unread.ops.n, 0);
    const st = umair.getState(); const dv = C.unreadDivider(msgs(umair, 'ops'), st.lastRead.ops, 'umair');
    s.ok('the line sits above the first unread, counting 3', !!dv && dv.count === 3 && msgs(umair, 'ops')[dv.index].x === 'a');
    await umair.markRead('ops'); await tick();
    s.eq('after reading: 0 unread', umair.getState().unread.ops.n, 0);
    s.eq('...and the marker on the server is the newest message time', w.hub.marker('ops', 'umair'), w.hub.docs('ops')[2].createdAtMs);
    sami.send('ops', { text: 'd' }); await tick();
    s.eq('a new one after reading: 1 unread', umair.getState().unread.ops.n, 1);
    s.eq('markRead twice does not move the marker back or write again', await umair.markRead('ops') && await umair.markRead('ops'), false);
    w.hub.setMarker('ops', 'umair', null); await tick();
    s.eq('no marker at all: everything of others counts', umair.getState().unread.ops.n, 4);
    s.eq('a group the person is not in has no entry at all', umair.getState().unread.csr, undefined);
    sami.stop(); umair.stop(); }

  s.section('8 reactions: the person\'s own key only, one per person');
  { const w = world(); const sami = w.mk('sami'); const umair = w.mk('umair'); await tick();
    const id = sami.send('ops', { text: 'hello' }); await tick();
    s.eq('Umair reacts', await umair.react('ops', id, '👍'), true); await tick();
    eqj('Sami sees 👍 from Umair', msgs(sami, 'ops')[0].r, [['👍', ['umair']]]);
    await umair.react('ops', id, '🙌'); await tick();
    eqj('a second reaction from Umair replaces the first', msgs(sami, 'ops')[0].r, [['🙌', ['umair']]]);
    await sami.react('ops', id, '🙌'); await tick();
    eqj('Sami joins the same emoji', msgs(umair, 'ops')[0].r, [['🙌', ['sami', 'umair']]]);
    await umair.react('ops', id, null); await tick();
    eqj('Umair takes his away; Sami\'s stays', msgs(sami, 'ops')[0].r, [['🙌', ['sami']]]);
    eqj('on the server it is a map of person to emoji', w.hub.docs('ops')[0].reactions, { sami: '🙌' });
    sami.stop(); umair.stop(); }

  s.section('9 edit and delete, within the limits');
  { const w = world(); const sami = w.mk('sami'); const umair = w.mk('umair'); const afnan = D.createHubStore({ backend: w.hub.backendFor('afnan'), me: 'afnan', now }); w.hub.setMembers('ops', ['sami', 'umair', 'afnan']); afnan.start(); await tick();
    const id = sami.send('ops', { text: 'typo' }); await tick();
    s.eq('edit your own', await sami.edit('ops', id, 'fixed'), true); await tick();
    s.ok('Umair sees the new text, marked edited', msgs(umair, 'ops')[0].x === 'fixed' && msgs(umair, 'ops')[0].ed === true);
    s.eq('someone else cannot edit it', await umair.edit('ops', id, 'mine now'), false);
    s.eq('an empty edit is refused', await sami.edit('ops', id, '   '), false);
    clock += 16 * 60000;
    s.eq('after 15 minutes the author cannot delete', await sami.remove('ops', id), false);
    s.eq('an owner can', await afnan.remove('ops', id), true); await tick();
    s.eq('gone for everyone', msgs(umair, 'ops').length + msgs(sami, 'ops').length, 0);
    const id2 = sami.send('ops', { text: 'oops' }); await tick();
    s.eq('within 15 minutes the author can delete', await sami.remove('ops', id2), true);
    sami.stop(); umair.stop(); afnan.stop(); }

  s.section('10 older messages: the newest page, then older on request');
  { const w = world(); const docs = []; for (let i = 0; i < 75; i++) docs.push({ id: 'm' + String(i).padStart(3, '0'), author: i % 2 ? 'umair' : 'sami', text: 'n' + i, createdAtMs: clock - (75 - i) * 60000 });
    w.hub.seed('ops', docs); const sami = w.mk('sami'); await tick();
    let m = msgs(sami, 'ops');
    s.eq('first the newest 30', m.length, 30);
    s.ok('...which are the last 30, in order', m[0].x === 'n45' && m[29].x === 'n74');
    s.eq('there is more', sami.getState().hasMore.ops, true);
    s.eq('loadOlder returns how many it added', await sami.loadOlder('ops'), 30);
    s.eq('60 now, still in order', msgs(sami, 'ops').map((x) => x.x).join() === docs.slice(15).map((x) => x.text).join(), true);
    await sami.loadOlder('ops');
    m = msgs(sami, 'ops');
    s.eq('all 75, no duplicates', new Set(m.map((x) => x.id)).size, 75);
    s.eq('nothing more to load', sami.getState().hasMore.ops, false);
    s.eq('loadOlder with nothing left adds nothing', await sami.loadOlder('ops'), 0);
    s.eq('a message arriving later keeps the old ones on screen (the newest page slides)', (sami.send('ops', { text: 'newest' }), await tick(), msgs(sami, 'ops').length), 76);
    sami.stop(); }

  s.section('11 attachments: metadata only, through the one upload door');
  { const calls = []; const gids = []; const upload = async (f, ctx) => { calls.push(f.name); gids.push(ctx && ctx.gid); return { url: 'https://files.example.test/' + f.name, name: f.name, size: f.size, type: f.type }; };
    const w = world(); const sami = w.mk('sami', { uploadFile: upload }); const umair = w.mk('umair'); await tick();
    const id = sami.send('ops', { text: 'see photo', files: [{ name: 'floor.jpg', size: 2048, type: 'image/jpeg' }] });
    const m0 = msgs(sami, 'ops')[0];
    s.ok('while uploading it is shown as sending with the file name', m0.st === 'sending' && m0.at && m0.at[0].name === 'floor.jpg' && m0.at[0].url === '', JSON.stringify(m0));
    await tick(5);
    s.eq('the uploader was called once, with that file', calls.join(), 'floor.jpg');
    s.eq('...and was told which group the file is for (the private-photo server checks membership)', gids.join(), 'ops');
    const doc = w.hub.docs('ops')[0];
    s.ok('the document carries metadata only (name, type, size, url) and kind photo', doc.kind === 'photo' && doc.attachments.length === 1 && Object.keys(doc.attachments[0]).sort().join() === 'name,size,type,url', JSON.stringify(doc));
    s.ok('Umair gets a message with the attachment', msgs(umair, 'ops')[0].at[0].url === 'https://files.example.test/floor.jpg' && msgs(umair, 'ops')[0].id === id);
    clock += 1000; sami.send('ops', { files: [{ name: 'sheet.pdf', size: 99, type: 'application/pdf' }] }); await tick(5);
    s.ok('a PDF alone is a text message with a file and an empty text', w.hub.docs('ops')[1].kind === 'text' && w.hub.docs('ops')[1].text === '');
    eqj('preview line says Photo or the file name', [C.previewOf(msgs(sami, 'ops')[0], 'umair', { sami: 'Sami' }), C.previewOf(msgs(sami, 'ops')[1], 'umair', { sami: 'Sami' })], ['Sami: Photo · see photo', 'Sami: sheet.pdf']);
    s.eq('more than 10 files in one message: refused', sami.send('ops', { files: Array.from({ length: 11 }, (_, i) => ({ name: i + '.jpg', size: 1, type: 'image/jpeg' })) }), null);
    // a failing upload: failed, retry uploads again and then sends once
    let boom = true; const flaky = async (f) => { if (boom) { boom = false; throw new Error('network'); } return { url: 'https://files.example.test/' + f.name, name: f.name, size: f.size, type: f.type }; };
    const s3 = w.mk('sami', { uploadFile: flaky }); await tick();
    const id3 = s3.send('ops', { text: 'second try', files: [{ name: 'a.png', size: 5, type: 'image/png' }] }); await tick(5);
    s.ok('upload failed: shown as not sent, why = upload', msgs(s3, 'ops').find((x) => x.id === id3).st === 'failed' && msgs(s3, 'ops').find((x) => x.id === id3).why === 'upload');
    s3.retry('ops', id3); await tick(5);
    s.ok('retry: uploaded and sent, one document with that id', w.hub.docs('ops').filter((d) => d.id === id3).length === 1 && w.hub.docs('ops').find((d) => d.id === id3).attachments[0].name === 'a.png');
    const big = sami.send('ops', { files: [{ name: 'huge.bin', size: D.HUB_FILE_MAX + 1, type: 'application/octet-stream' }] }); await tick(5);
    s.ok('a file over the size limit is not uploaded and says so', calls.indexOf('huge.bin') < 0 && msgs(sami, 'ops').find((x) => x.id === big).why === 'too-large');
    const s4 = w.mk('umair'); const id4 = s4.send('ops', { files: [{ name: 'x.jpg', size: 1, type: 'image/jpeg' }] }); await tick(5);
    s.ok('with no uploader: not sent, nothing invented', msgs(s4, 'ops').find((x) => x.id === id4).why === 'no-uploader' && w.hub.docs('ops').every((d) => d.id !== id4));
    // forwarding re-uses attachment metadata, nothing is uploaded again
    const before = calls.length;
    sami.send('csr', { text: 'fw', attachments: doc.attachments, fwd: 'Forwarded from Operations' }); await tick(5);
    s.ok('a forwarded message keeps the attachment metadata and the label, no new upload', calls.length === before && w.hub.docs('csr')[0].fwd === 'Forwarded from Operations' && w.hub.docs('csr')[0].attachments[0].name === 'floor.jpg');
    [sami, umair, s3, s4].forEach((x) => x.stop()); }

  s.section('12 read only (the QA login) writes nothing');
  { const w = world(); const sami = w.mk('sami'); const qa = w.mk('sami', { readOnly: true }); await tick();
    const id = sami.send('ops', { text: 'hello' }); await tick();
    s.eq('send does nothing', qa.send('ops', { text: 'x' }), null);
    s.eq('react does nothing', await qa.react('ops', id, '👍'), false);
    s.eq('edit does nothing', await qa.edit('ops', id, 'x'), false);
    s.eq('remove does nothing', await qa.remove('ops', id), false);
    s.eq('markRead does nothing', await qa.markRead('ops'), false);
    s.eq('but it reads', msgs(qa, 'ops').length, 1);
    sami.stop(); qa.stop(); }

  s.section('13 the screen state is stable between changes (a React store needs that)');
  { const w = world(); const sami = w.mk('sami'); await tick();
    s.ok('getState returns the same object until something changes', sami.getState() === sami.getState());
    const a = sami.getState(); sami.send('ops', { text: 'x' });
    s.ok('and a new one after a change', sami.getState() !== a);
    let n = 0; const un = sami.subscribe(() => n++); sami.send('ops', { text: 'y' }); await tick(); un();
    s.ok('subscribers are told', n >= 1);
    const k = n; sami.send('ops', { text: 'z' }); await tick();
    s.eq('and not after they unsubscribe', n, k);
    sami.stop(); }

  s.section('14 js/hub-data.js: it can only ever open the emulator');
  { const calls = [];
    const mkSdk = (pid) => ({ app: { options: { projectId: pid } }, getFirestore: (app, name) => { calls.push(['get', name]); return { _db: name }; }, connectFirestoreEmulator: (db, host, port) => calls.push(['connect', host, port]) });
    const emu = { mode: 'emulator', firestore: { host: '127.0.0.1', port: 8080 } };
    s.eq('the database id is one constant', H.HUBDB_DATABASE_ID, 'hub-db');
    const refuse = (label, fn) => { let msg = ''; try { fn(); } catch (e) { msg = String(e.message); } s.ok(label, /refused/.test(msg), msg || 'it did not throw'); };
    refuse('live mode is refused', () => H.hubdbOpen(mkSdk('demo-groovy-ops'), { mode: 'live', firestore: { host: '127.0.0.1', port: 8080 } }));
    refuse('no environment is refused', () => H.hubdbOpen(mkSdk('demo-groovy-ops'), null));
    refuse('a real project id is refused even in emulator mode', () => H.hubdbOpen(mkSdk('groovy-gatepass'), emu));
    refuse('a non-local emulator host is refused', () => H.hubdbOpen(mkSdk('demo-groovy-ops'), { mode: 'emulator', firestore: { host: 'firestore.googleapis.com', port: 443 } }));
    refuse('an address that only looks local is refused', () => H.hubdbOpen(mkSdk('demo-groovy-ops'), { mode: 'emulator', firestore: { host: '127.0.0.1.evil.test', port: 8080 } }));
    refuse('a missing Firebase handle is refused', () => H.hubdbOpen(null, emu));
    s.eq('nothing was connected by any refusal', calls.length, 0);
    const sdk = mkSdk('demo-groovy-ops'); const db = H.hubdbOpen(sdk, emu);
    eqj('the emulator is opened as the named database, on this machine', calls, [['get', 'hub-db'], ['connect', '127.0.0.1', 8080]]);
    s.ok('a second open of the same app reuses the handle (no second connect)', H.hubdbOpen(sdk, emu) === db && calls.length === 2);
    s.eq('with no page globals, hubdbForPage gives nothing (the sample data shows)', H.hubdbForPage('sami'), null);
    const src = fs.readFileSync(path.join(ROOT, 'js/hub-data.js'), 'utf8');
    s.ok('the file names no live host or project', !/googleapis|firebaseio|groovy-gatepass|netlify\.app|cloudinary/i.test(src));
    s.ok('the file writes only the collections of the rules candidate (groups, messages, reads, own device tokens)', ['hub_groups', 'messages', 'reads', 'hub_devices', 'tokens'].every((c) => src.indexOf("'" + c + "'") > -1) && !/hub_cards|hub_members|hub_audit|hub_objectives/.test(src)); }

  s.section('15 js/hub-data.js: what it writes (a fake Firebase bag records every call)');
  { const log = []; const ts = { _ts: true };
    const fsb = {
      collection: (db, ...p) => ({ path: p.join('/') }), doc: (db, ...p) => ({ path: p.join('/') }),
      query: (c, ...x) => ({ c, x }), where: (...a) => ({ where: a }), orderBy: (...a) => ({ orderBy: a }), limit: (n) => ({ limit: n }), startAfter: (v) => ({ startAfter: v }),
      onSnapshot: (q, ...r) => { log.push(['onSnapshot', q.c ? q.c.path : q.path, JSON.stringify(q.x || [])]); return () => {}; },
      setDoc: (r, d, o) => { log.push(['setDoc', r.path, d, o]); return Promise.resolve(); }, updateDoc: (r, ...a) => { log.push(['updateDoc', r.path, a]); return Promise.resolve(); },
      deleteDoc: (r) => { log.push(['deleteDoc', r.path]); return Promise.resolve(); }, getDoc: async (r) => ({ exists: () => false }), getDocs: async () => ({ docs: [] }),
      serverTimestamp: () => ts, deleteField: () => ({ _del: true }), Timestamp: { fromMillis: (n) => ({ ms: n }) }, FieldPath: function (...p) { this.p = p; }, enableNetwork: async () => {}, disableNetwork: async () => {},
    };
    const be = H.hubdbBackend({}, fsb, 'sami');
    await be.send('ops', 'id1', { text: 'hi', kind: 'photo', attachments: [{ name: 'a.jpg', type: 'image/jpeg', size: 3, url: 'https://x.test/a.jpg' }], replyTo: 'r1', fwd: 'Forwarded from CSR', demo: { voice: 1 } });
    const w = log.find((l) => l[0] === 'setDoc');
    s.eq('a message goes to hub_groups/<gid>/messages/<id>', w[1], 'hub_groups/ops/messages/id1');
    eqj('with exactly the keys the rules allow (no demo field, createdAt is the server time)', Object.keys(w[2]).sort(), ['attachments', 'author', 'createdAt', 'fwd', 'kind', 'replyTo', 'text']);
    s.ok('author is the signed-in person and createdAt is serverTimestamp()', w[2].author === 'sami' && w[2].createdAt === ts);
    await be.send('ops', 'id2', { text: 'plain', kind: 'text', attachments: [] });
    eqj('a plain message has no replyTo or fwd key', Object.keys(log.filter((l) => l[0] === 'setDoc')[1][2]).sort(), ['attachments', 'author', 'createdAt', 'kind', 'text']);
    await be.setRead('ops', 1234);
    eqj('a read marker is hub_groups/<gid>/reads/<me>.lastRead only', [log[log.length - 1][1], Object.keys(log[log.length - 1][2])], ['hub_groups/ops/reads/sami', ['lastRead']]);
    s.ok('the marker write MERGES (it must never wipe the mute switch that lives in the same document)', log[log.length - 1][3] && log[log.length - 1][3].merge === true);
    await be.setMuted('ops', true);
    eqj('muting writes muted:true alone, merged, to the same marker document', [log[log.length - 1][1], log[log.length - 1][2], log[log.length - 1][3]], ['hub_groups/ops/reads/sami', { muted: true }, { merge: true }]);
    await be.setMuted('ops', false);
    eqj('turning alerts back on writes muted:false', log[log.length - 1][2], { muted: false });
    await be.react('ops', 'id1', '👍'); await be.react('ops', 'id1', null);
    const ups = log.filter((l) => l[0] === 'updateDoc');
    s.ok('a reaction writes only reactions.<me> (a field path, so a dot in a name cannot nest)', ups[0][2][0] instanceof fsb.FieldPath && ups[0][2][0].p.join() === 'reactions,sami' && ups[0][2][1] === '👍' && ups[1][2][1]._del === true);
    await be.edit('ops', 'id1', 'new');
    eqj('an edit writes text and editedAt only', Object.keys(log.filter((l) => l[0] === 'updateDoc')[2][2][0]).sort(), ['editedAt', 'text']);
    await be.putDevice('dev12345678', 'tokentokentokentoken', 'web');
    eqj('putDevice writes token, platform, createdAt, lastSeen and seenAt', Object.keys(log[log.length - 1][2]).sort(), ['createdAt', 'lastSeen', 'platform', 'seenAt', 'token']);
    await be.touchDevice('dev12345678');
    eqj('touchDevice updates seenAt alone on the own device document', [log[log.length - 1][0], log[log.length - 1][1], Object.keys(log[log.length - 1][2][0])], ['updateDoc', 'hub_devices/sami/tokens/dev12345678', ['seenAt']]);
    be.watchGroups(() => {}, () => {});
    s.ok('the group list asks for the groups this person is a member of', /array-contains/.test(log.find((l) => l[0] === 'onSnapshot')[2]) && /sami/.test(log.find((l) => l[0] === 'onSnapshot')[2]));
    let msg = ''; try { await H.hubdbUploadFile({ name: 'x' }); } catch (e) { msg = e.message; }
    s.eq('with no uploader set, the upload door refuses honestly', msg, 'Photos and files are not set up yet.');
    H.hubdbSetUploader(async (f) => ({ url: 'u', name: f.name, size: 1, type: 't' }));
    s.eq('a set uploader is used', (await H.hubdbUploadFile({ name: 'f' })).url, 'u');
    H.hubdbSetUploader(null); be.close(); }

  s.section('16 mute per group (store + memory hub)');
  { const w = world();
    w.hub.seed('ops', [{ id: 'a1', author: 'umair', text: 'hi', createdAtMs: clock - 60000 }]);
    const sami = w.mk('sami'); const umair = w.mk('umair'); await tick(20);
    s.ok('nobody is muted at the start', sami.getState().muted.ops === false && sami.getState().muted.csr === false);
    s.eq('setMuted(true) resolves true', await sami.setMuted('ops', true), true);
    await tick(20);
    s.ok('the store says muted for that group only', sami.getState().muted.ops === true && sami.getState().muted.csr === false);
    s.ok('the server holds it for Sami, not for Umair', w.hub.muted('ops', 'sami') === true && w.hub.muted('ops', 'umair') === false && umair.getState().muted.ops === false);
    w.hub.seed('ops', [{ id: 'a2', author: 'umair', text: 'second', createdAtMs: clock - 1000 }]); await tick(20);
    s.ok('muted: the chat and the unread count keep working', msgs(sami, 'ops').some((m) => m.id === 'a2') && sami.getState().unread.ops.n === 2, JSON.stringify(sami.getState().unread.ops));
    await sami.markRead('ops'); await tick(20);
    s.ok('reading still moves the marker and keeps the mute', sami.getState().unread.ops.n === 0 && sami.getState().muted.ops === true);
    const again = w.mk('sami'); await tick(20);
    s.ok('a fresh store (a reload) reads the mute back', again.getState().muted.ops === true);
    s.eq('turn alerts back on', await sami.setMuted('ops', false), true); await tick(20);
    s.ok('unmuted in the store and on the server', sami.getState().muted.ops === false && w.hub.muted('ops', 'sami') === false);
    w.hub.failNext('sami', 'permission-denied');
    s.eq('a refused write answers false', await sami.setMuted('ops', true), false);
    s.ok('and the switch goes back (the screen never claims a mute that did not happen)', sami.getState().muted.ops === false);
    const ro = D.createHubStore({ backend: w.hub.backendFor('sami'), me: 'sami', now, readOnly: true }); ro.start(); await tick(20);
    s.eq('a read only login cannot mute', await ro.setMuted('ops', true), false);
    s.eq('a group you are not in cannot be muted', await sami.setMuted('own', true), false); }

  return s;
};

/* Profile screen of the new kit (js/profile.js hook, ui-kit/src/logic/profile.js, ui-kit/src/screens/Profile.tsx): plain node.
   What this proves: the plain logic; flag off = today's page, untouched; flag on = the kit is handed a model and the SAME window.profile*
   actions; a save through the kit writes exactly what the old page writes (same path, same payload); a photo goes through the same
   upload function and the same allow-list; a kit that fails to load or throws gives the old page back.
   What it does NOT prove: how it looks, or that the built kit mounts in a real page (that is the emulator browser run:
   notes/first-screens-test-results.md). */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const FILES = ['js/boards.js', 'js/profile.js'];
const ME = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', title: 'Co-Founder', email: 'afnan@groovy.op' };

function world(opts) {
  opts = opts || {};
  const calls = [], writes = [], uploads = [];
  const globals = {
    getDocs: async () => ({ docs: [{ id: 'u1', data: () => ({ username: 'afnan', displayName: 'Afnan K', jobTitle: 'Founder', department: 'Operations', about: 'Runs ops.', photoUrl: 'https://res.cloudinary.com/x/image/upload/v1/a.jpg', nameColor: '#14532D' }) }] }),
    doc: (d, c, id) => ({ path: c + '/' + id }),
    setDoc: async (r, p) => { writes.push({ path: r.path, data: p }); },
    uploadToCloudinary: async f => { uploads.push(f); return f.url || 'https://res.cloudinary.com/stub/image/upload/v1/stub.png'; },
  };
  if (opts.kit) {
    globals.kitEnabled = () => true;
    globals.kitMount = (host, name, props, fb) => { calls.push({ host, name, props, fb }); return Promise.resolve(true); };
  }
  const app = loadApp({ files: opts.files || FILES, currentPage: 'profile', session: Object.assign({}, ME, opts.session || {}), globals });
  return { app, calls, writes, uploads };
}
const draw = async w => { await w.app.run('loadProfiles(true)'); w.app.run('_profileRerender()'); return w.calls[w.calls.length - 1]; };

module.exports = async function () {
  const s = suite('kit-profile');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/profile.js')).href);

  s.section('1 plain logic (ui-kit/src/logic/profile.js)');
  s.eq('initial of a name', L.initialOf('  ammar'), 'A');
  s.eq('initial of nothing', L.initialOf(''), '?');
  s.eq('subline joins job and department', L.sublineOf({ jobTitle: 'Co-founder', department: 'Design' }), 'Co-founder · Design');
  s.eq('subline with one part', L.sublineOf({ department: 'Design' }), 'Design');
  s.eq('subline empty is the old honest line', L.sublineOf({}), 'No job title set yet');
  s.eq('about counter label', L.aboutCount('Design and brand.').label, '17 of 240');
  s.ok('about counter flags the limit', L.aboutCount('x'.repeat(240)).full && !L.aboutCount('x'.repeat(239)).full);
  s.eq('hex: valid 6', L.hexOrEmpty('#7b1f2a'), '#7B1F2A');
  s.eq('hex: 3 digits is not accepted (same as the old page)', L.hexOrEmpty('#abc'), '');
  s.eq('hex: bad is empty', L.hexOrEmpty('red'), '');
  s.eq('hex: typing a half value keeps the chosen colour', L.hexTyped('#7B1', '#14532D'), '#14532D');
  s.eq('hex: a complete value replaces it', L.hexTyped('#111111', '#14532D'), '#111111');
  s.eq('hex: clearing the box clears the colour', L.hexTyped('  ', '#14532D'), '');
  s.eq('name hint', L.nameHint('Ammar'), 'Leave blank to keep “Ammar”.');
  s.eq('shown name prefers the chosen one', L.shownName({ displayName: 'A' }, 'B'), 'A');
  s.eq('shown name falls back', L.shownName({}, 'B'), 'B');
  s.ok('dirty tracking', !L.isDirty({ about: 'a' }, { about: 'a' }) && L.isDirty({ about: 'a' }, { about: 'b' }));
  s.ok('team: me gets Edit, no password', (a => a.edit && !a.password)(L.teamActions({ isMe: true, known: true, canEdit: false, canPw: false })));
  s.ok('team: an admin sees Edit and Password for a known person', (a => a.edit && a.password && !a.noProfile)(L.teamActions({ isMe: false, known: true, canEdit: true, canPw: true })));
  s.ok('team: no Edit without a profile row, and it says so', (a => !a.edit && a.noProfile)(L.teamActions({ isMe: false, known: false, canEdit: true, canPw: false })));

  s.section('2 flag off (the default): today\'s page, untouched');
  { const w = world({ files: ['js/boards.js', 'js/kit-mount.js', 'js/profile.js'] });   // the real flag file: empty list
    await w.app.run('loadProfiles(true)');
    const html = w.app.run('renderProfilePage()');
    s.ok('the real KIT_PILOT_USERS is empty', w.app.run('KIT_PILOT_USERS.length') === 0);
    s.ok('old HTML is returned (profile-card, Edit profile button)', /profile-card/.test(html) && /Edit profile/.test(html));
    s.ok('no kit host in it', !/profile-kit-host/.test(html));
    w.app.run('_profileHydrate()');
    s.eq('the old page was hydrated (name written by textContent)', w.app.el('prof-name').textContent, 'Afnan K');
    s.ok('kitMount never called', w.calls.length === 0); }
  { const w = world();   // kit-mount.js not even loaded: typeof guard
    await w.app.run('loadProfiles(true)');
    s.ok('no kit-mount.js at all: old HTML', /profile-card/.test(w.app.run('renderProfilePage()'))); }

  s.section('3 flag on: the kit gets a model and the same actions');
  { const w = world({ kit: true });
    const c = await draw(w);
    s.ok('renderProfilePage returns only the kit host', w.app.run('renderProfilePage()') === '<div id="profile-kit-host"></div>');
    s.ok('kitMount called once with the Profile screen', w.calls.length >= 1 && c.name === 'Profile');
    const vm = c.props.vm;
    s.eq('me.name is the chosen name', vm.me.name, 'Afnan K');
    s.eq('me subline parts', vm.me.jobTitle + '|' + vm.me.department, 'Founder|Operations');
    s.ok('photo goes through the sized, allow-listed url', /\/upload\/f_auto,q_auto,c_fill,g_face,w_320,h_320\//.test(vm.me.photo));
    s.eq('name colour is validated', vm.me.color.toUpperCase(), '#14532D');
    s.ok('view mode: no draft', vm.draft === null && vm.saving === false);
    s.ok('team has one row per USER_DEFS account', vm.team.length === w.app.run('USER_DEFS.length'));
    s.ok('exactly one row is me', vm.team.filter(r => r.isMe).length === 1);
    s.ok('departments and colours come from the old lists', vm.departments.indexOf('QC Ops') > 0 && vm.colours.length === 12);
    s.ok('theme is the stored preference', vm.theme === 'system');
    const names = ['startEdit', 'cancel', 'save', 'retry', 'changePassword', 'logout', 'sync', 'lockOn', 'lockOff', 'field', 'colour', 'pickPhoto', 'setTheme', 'editUser', 'resetPassword', 'ink'];
    s.ok('every action exists', names.every(n => typeof c.props.actions[n] === 'function'));
    const ink = c.props.actions.ink('#14532D');
    s.ok('ink: a dark colour is lifted for the dark theme and kept for the light one', ink && ink.l === '#14532d' && ink.d !== '#14532d' && /^#[0-9a-f]{6}$/.test(ink.d));
    s.ok('ink: no colour, or a bad one, gives nothing', c.props.actions.ink('') === null && c.props.actions.ink('red') === null);
    s.ok('no write happened just by showing it', w.writes.length === 0); }
  { const w = world({ kit: true, session: { u: 'mustafa', uid: 'u9', name: 'Mustafa', role: 'manager' } });
    const c = await draw(w); const t = u => c.props.vm.team.find(r => r.username === u);
    s.ok('permissions are still js/profile.js: Mustafa may not edit an owner', t('afnan') && t('afnan').canEdit === false);
    s.ok('Mustafa may edit another employee', (x => !x || x.canEdit === true)(c.props.vm.team.find(r => r.username !== 'afnan' && r.username !== 'ammar' && r.username !== 'mustafa'))); }

  s.section('4 save through the kit = save through the old page (same path, same payload)');
  const oldW = world();
  await oldW.app.run('loadProfiles(true)');
  oldW.app.run('window.profileStartEdit()');
  oldW.app.run(`window.profileField('displayName','  New   Name ')`);
  oldW.app.run(`window.profileField('about','Hello')`);
  oldW.app.run(`window.profileSetNameColor('#111111')`);
  await oldW.app.run('window.profileSave()');
  { const w = world({ kit: true });
    let c = await draw(w); const a = c.props.actions;
    a.startEdit();
    c = w.calls[w.calls.length - 1];
    s.ok('edit mode: the draft is handed over', c.props.vm.draft && c.props.vm.draft.displayName === 'Afnan K' && c.props.vm.draft.fallbackName.length > 0);
    s.ok('the draft form carries the read-only account facts', typeof c.props.vm.draft.def.email === 'string');
    a.field('displayName', '  New   Name ');
    a.field('about', 'Hello');
    a.colour('#111111');
    await a.save();
    const k = w.writes[w.writes.length - 1], o = oldW.writes[oldW.writes.length - 1];
    s.eq('the same document path as the old page', k.path, o.path);
    s.eq('which is user_profiles/<uid>', k.path, 'user_profiles/u1');
    const strip = d => { const x = Object.assign({}, d); delete x.updatedAt; return x; };
    s.eq('the same payload (apart from the clock)', JSON.stringify(strip(k.data)), JSON.stringify(strip(o.data)));
    s.eq('name trimmed and collapsed by the old function', k.data.displayName, 'New Name');
    s.eq('session.name follows (topbar)', w.app.run('session.name'), 'New Name');
    s.ok('only the one write', w.writes.length === 1);
    c = w.calls[w.calls.length - 1];
    s.ok('after saving the kit is handed the view again with the new name', c.props.vm.draft === null && c.props.vm.me.name === 'New Name'); }

  s.section('5 photo through the kit: same upload function, same allow-list');
  { const w = world({ kit: true });
    let c = await draw(w); c.props.actions.startEdit();
    const input = { files: [{ name: 'me.png', url: 'https://res.cloudinary.com/stub/image/upload/v1/me.png' }], value: 'C:\\me.png' };
    await c.props.actions.pickPhoto(input);
    s.ok('uploadToCloudinary was called with the file', w.uploads.length === 1 && w.uploads[0].name === 'me.png');
    s.eq('the file input was cleared like the old page does', input.value, '');
    c = w.calls[w.calls.length - 1];
    s.ok('the draft now shows the uploaded photo', /stub\/image\/upload/.test(c.props.vm.draft.photo) && c.props.vm.draft.uploading === false);
    await c.props.actions.save();
    s.eq('the saved photoUrl is the uploaded one', w.writes[0].data.photoUrl, 'https://res.cloudinary.com/stub/image/upload/v1/me.png'); }
  { const w = world({ kit: true });
    let c = await draw(w); c.props.actions.startEdit();
    await c.props.actions.pickPhoto({ files: [{ name: 'x', url: 'https://evil.test/x.png' }], value: '' });
    await w.app.run('window.profileSave()');
    s.eq('a photo url outside Cloudinary is dropped on write (unchanged rule)', w.writes[0].data.photoUrl, ''); }
  { const w = world({ kit: true });
    w.app.run(`uploadToCloudinary=async()=>{throw new Error('no network')}`);
    let c = await draw(w); c.props.actions.startEdit();
    await c.props.actions.pickPhoto({ files: [{ name: 'x' }], value: '' });
    c = w.calls[w.calls.length - 1];
    s.ok('a failed upload leaves the old photo and the form open', c.props.vm.draft && c.props.vm.draft.uploading === false && /a\.jpg|g_face/.test(c.props.vm.draft.photo));
    s.ok('and writes nothing', w.writes.length === 0); }

  s.section('6 the kit fails: the old page comes back');
  { const w = world({ kit: true });
    w.app.run(`kitMount=(host,n,p,fb)=>{__kitCalls.push(n);fb();return Promise.resolve(false);}`);
    w.app.run('var __kitCalls=[]');
    await w.app.run('loadProfiles(true)');
    w.app.run('window.__ph=1; _profileRerender()');
    const main = w.app.el('main-content');
    s.ok('the old page is drawn into main-content', /profile-card/.test(main.innerHTML) && /Edit profile/.test(main.innerHTML));
    s.eq('the kit was tried once', w.app.run('__kitCalls.length'), 1);
    w.app.run('_profileRerender()');
    s.eq('and not again this visit', w.app.run('__kitCalls.length'), 1);
    s.ok('the old page is hydrated', w.app.el('prof-name').textContent === 'Afnan K'); }

  s.section('7 guards');
  { const fs = require('fs');
    const src = fs.readFileSync(path.join(ROOT, 'js/profile.js'), 'utf8');
    const tsx = fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens/Profile.tsx'), 'utf8');
    s.ok('the kit screen imports no Firebase and writes nothing itself', !/firebase|setDoc|fetch\(|localStorage/.test(tsx));
    s.ok('the kit file never touches the document directly', !/document\./.test(tsx));
    s.ok('no em dash in the new js block', src.slice(src.indexOf('New-look screen'), src.indexOf('// ── Actions ──')).indexOf('\u2014') < 0); }
  return s;
};

/* hub-server: what the two Hub functions (hub-media, hub-notify) agree on. Pure where it can be: every outside thing (the Firebase token check, the hub-db
   reads, the push send) is a function handed in as `deps`, so the tests run the whole of each function with fakes and no Firebase, Cloudinary or FCM.
   Hub is the office team's chat (docs: NOTES.md "Hub phase 2"). Data lives in the NAMED Firestore database `hub-db`; membership is hub_groups/{gid}.members
   (a list of usernames), the same list the rules candidate (rules-candidates/hub-db/firestore.hub.rules) tests. The server re-checks it here because it
   uses the Admin SDK, which ignores rules. A role or a name sent by the client is never trusted: only the verified token's email counts. */
'use strict';
const lib = require('./ma-server.js');

const HUB_DB_ID = 'hub-db';
const HUB_OWNERS = ['afnan', 'ammar'];
// The rules' signedIn(): <username>@groovy.op, and not the QA login. (External Denim logins are other domains, so they never match.)
const HUB_EMAIL = /^[a-z0-9._]+@groovy[.]op$/;
const GID = /^[A-Za-z0-9_-]{1,100}$/;
const MID = /^[A-Za-z0-9_-]{1,100}$/;

// → {user:{uid,email,u}} or {error:<response>}. checkRevoked is asked for: a signed-out or disabled account is refused at once.
async function hubUser(event, deps) {
  const token = lib.bearer(event);
  if (!token) return { error: lib.fail(401, 'auth', 'Sign in again: this request carried no sign-in token.') };
  let d;
  try { d = await deps.verifyToken(token); } catch (e) { return { error: lib.fail(401, 'auth', 'Could not verify who you are. Sign in again and retry.') }; }
  const email = d && typeof d.email === 'string' ? d.email : '';
  if (!HUB_EMAIL.test(email) || email === 'claude@groovy.op') return { error: lib.fail(403, 'forbidden', 'Hub is for the office team.') };
  return { user: { uid: d.uid, email, u: email.split('@')[0] } };
}

// → {group} or {error}. A group id that does not exist and a group you are not in give the SAME answer, so a name cannot be probed.
async function hubMember(gid, user, deps) {
  if (typeof gid !== 'string' || !GID.test(gid)) return { error: lib.fail(400, 'group', 'That is not a group.') };
  const g = await deps.getGroup(gid);
  const members = g && Array.isArray(g.members) ? g.members : [];
  if (!g || members.indexOf(user.u) < 0) return { error: lib.fail(403, 'not_member', 'You are not in this group.') };
  return { group: { id: gid, name: typeof g.name === 'string' ? g.name : gid, members } };
}

// The real dependencies, from the Admin SDK (never used by the tests). hub-db is a named database, as hrm-db is (netlify/lib/hrm-firestore.js).
function realDeps(admin, extra) {
  const app = typeof admin.app === 'function' ? admin.app() : admin;
  const { getFirestore } = require('firebase-admin/firestore');
  const db = getFirestore(app, HUB_DB_ID);
  const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);
  return Object.assign({
    db, env: process.env,
    verifyToken: (t) => admin.auth().verifyIdToken(t, true),
    async getGroup(gid) { const s = await db.collection('hub_groups').doc(gid).get(); return s.exists ? s.data() : null; },
    async getMessage(gid, mid) {
      const s = await db.collection('hub_groups').doc(gid).collection('messages').doc(mid).get();
      if (!s.exists) return null;
      const d = s.data();
      return { author: d.author, attachments: Array.isArray(d.attachments) ? d.attachments : [], createdAtMs: ms(d.createdAt) };
    },
  }, extra || {});
}

module.exports = { HUB_DB_ID, HUB_OWNERS, HUB_EMAIL, GID, MID, hubUser, hubMember, realDeps, lib };

/* hub-notify-core: phone alerts for a new Hub message (the logic of netlify/functions/hub-notify.js). BUILT BUT OFF: nothing calls it until the app's
   HUB_VAPID_PUBLIC_KEY (js/hub-push.js) is filled in, and it cannot send until the server's Google account may use Firebase Cloud Messaging (NOTES.md, live steps).

   The browser calls it ONCE after it has written a message: POST {gid, mid, deviceId} with `Authorization: Bearer <Firebase ID token>`.
   It checks: the caller is who the token says, is a member of gid, and IS THE AUTHOR of message gid/mid (read from hub-db with the Admin SDK), and the message is
   recent (15 minutes), so nobody can use it to ping a group about someone else's message or an old one. Then:
     - one send per message: the first call for gid/mid claims hub_notified/<gid>__<mid> (create(), which fails if it exists); a repeat sends nothing;
     - recipients = the group's members' device tokens (hub_devices/<person>/tokens), EXCLUDING the sender's own device (deviceId). There is no "mute" field in the
       hub-db data shape yet, so nobody is skipped for muting; add that here when a mute field exists;
     - the push carries NO message text: only {type, gid, mid, title:'Hub', body:'New message in <group name>'}. A locked phone therefore shows who/where, never what;
     - a token FCM reports as not registered or invalid is deleted from its owner's collection, so a signed-out or uninstalled phone drops out;
     - the answer is counts only: {recipients, sent, failed, pruned, duplicate}. */
'use strict';
const S = require('./hub-server.js');
const lib = S.lib;

const MAX_AGE_MS = 15 * 60 * 1000;
const CHUNK = 500;                       // FCM multicast limit
const PRUNE_CODES = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'];
const DEVICE_ID = /^[A-Za-z0-9_-]{8,64}$/;

async function handle(event, deps, nowMs) {
  if (!event || event.httpMethod !== 'POST') return lib.fail(405, 'method', 'POST only.', { Allow: 'POST' });
  const w = await S.hubUser(event, deps);
  if (w.error) return w.error;
  const rb = lib.readBody(event);
  if (rb.error) return rb.error;
  const b = rb.body;
  if (typeof b.mid !== 'string' || !S.MID.test(b.mid)) return lib.fail(400, 'message', 'That is not a message.');
  const deviceId = typeof b.deviceId === 'string' && DEVICE_ID.test(b.deviceId) ? b.deviceId : '';
  try {
    const m = await S.hubMember(b.gid, w.user, deps);
    if (m.error) return m.error;
    const msg = await deps.getMessage(m.group.id, b.mid);
    if (!msg || msg.author !== w.user.u) return lib.fail(403, 'not_author', 'Only the person who wrote a message can send its alert.');
    if (typeof msg.createdAtMs !== 'number' || nowMs - msg.createdAtMs > MAX_AGE_MS || msg.createdAtMs - nowMs > 5 * 60 * 1000) return lib.fail(409, 'stale', 'That message is too old to send an alert for.');
    if (!(await deps.claimSend(m.group.id, b.mid, w.user.u))) return lib.json(200, { recipients: 0, sent: 0, failed: 0, pruned: 0, duplicate: true });

    const targets = [];                  // {u, id, token}
    const seen = new Set();
    for (const u of m.group.members) {
      const list = await deps.listTokens(u);
      for (const t of list || []) {
        if (!t || typeof t.token !== 'string' || !t.token || seen.has(t.token)) continue;
        if (u === w.user.u && deviceId && t.id === deviceId) continue;      // the phone that just sent it
        seen.add(t.token); targets.push({ u, id: t.id, token: t.token });
      }
    }
    const data = { type: 'hub', gid: m.group.id, mid: b.mid, title: 'Hub', body: 'New message in ' + String(m.group.name).slice(0, 80) };
    let sent = 0, failed = 0, pruned = 0;
    try {
      for (let i = 0; i < targets.length; i += CHUNK) {
        const part = targets.slice(i, i + CHUNK);
        const res = await deps.sendMulticast(part.map((t) => t.token), data);
        const rs = (res && res.responses) || [];
        for (let j = 0; j < part.length; j++) {
          const r = rs[j];
          if (r && r.success) { sent++; continue; }
          failed++;
          if (r && PRUNE_CODES.indexOf(r.errorCode) > -1) { try { await deps.deleteToken(part[j].u, part[j].id); pruned++; } catch (e) { /* it is tried again on the next send */ } }
        }
      }
    } catch (e) {
      if (!sent) { try { await deps.releaseSend(m.group.id, b.mid); } catch (e2) { /* the claim stays; nothing was sent */ } }
      throw e;
    }
    return lib.json(200, { recipients: targets.length, sent, failed, pruned, duplicate: false });
  } catch (e) {
    console.error('[hub-notify]', (e && e.stack) || e);
    return lib.fail(502, 'send', 'The alert could not be sent.');
  }
}

// The Admin-SDK half: tokens, the one-send claim, and the FCM call. Kept apart so the tests never touch it.
function pushDeps(admin) {
  const base = S.realDeps(admin);
  const db = base.db;
  const claimRef = (gid, mid) => db.collection('hub_notified').doc(gid + '__' + mid);
  return Object.assign(base, {
    async claimSend(gid, mid, by) {
      try { await claimRef(gid, mid).create({ at: Date.now(), by }); return true; }
      catch (e) { if (e && (e.code === 6 || /already exists/i.test(String(e.message)))) return false; throw e; }
    },
    async releaseSend(gid, mid) { await claimRef(gid, mid).delete(); },
    async listTokens(u) {
      const s = await db.collection('hub_devices').doc(u).collection('tokens').get();
      return s.docs.map((d) => ({ id: d.id, token: (d.data() || {}).token }));
    },
    async deleteToken(u, id) { await db.collection('hub_devices').doc(u).collection('tokens').doc(id).delete(); },
    async sendMulticast(tokens, data) {
      const r = await admin.messaging().sendEachForMulticast({ tokens, data, webpush: { headers: { Urgency: 'high', TTL: '3600' } } });
      return { responses: r.responses.map((x) => ({ success: !!x.success, errorCode: x.error && x.error.code })) };
    },
  });
}

module.exports = { handle, pushDeps, PRUNE_CODES, MAX_AGE_MS };

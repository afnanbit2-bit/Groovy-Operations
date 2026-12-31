/* hub-notify-core: phone alerts for a new Hub message (the logic of netlify/functions/hub-notify.js). BUILT BUT OFF: nothing calls it until the app's
   HUB_VAPID_PUBLIC_KEY (js/hub-push.js) is filled in, and it cannot send until the server's Google account may use Firebase Cloud Messaging (NOTES.md, live steps).

   The browser calls it ONCE after it has written a message: POST {gid, mid} with `Authorization: Bearer <Firebase ID token>`.
   It checks: the caller is who the token says, is a member of gid, and IS THE AUTHOR of message gid/mid (read from hub-db with the Admin SDK), and the message is
   recent (15 minutes), so nobody can use it to ping a group about someone else's message or an old one. Then:
     - one send per message: the first call for gid/mid claims hub_notified/<gid>__<mid> (create(), which fails if it exists); a repeat sends nothing;
     - recipients = the group's members' device tokens (hub_devices/<person>/tokens), in this order:
         1. ONE owner per token string: if the same FCM token string is stored under more than one person (someone else signed in on that phone), only the most
            recently registered document keeps it (createdAt, then seenAt) and the older ones are deleted;
         2. a token not seen for 30 days (seenAt, else createdAt; the app refreshes seenAt whenever it opens signed in) is not sent to and its document is deleted:
            that is what an expired session leaves behind. A document with no time at all (written before seenAt existed) is kept;
         3. the AUTHOR gets nothing on ANY of their devices (decision: the author just wrote it);
         4. a member who muted this group (hub_groups/<gid>/reads/<person>.muted, read with the Admin SDK) is skipped; their tokens stay;
     - the push carries NO message text: only {type, gid, mid, title:'Hub', body:'New message in <group name>'}. A locked phone therefore shows who/where, never what;
     - a token FCM reports as not registered or invalid is deleted from its owner's collection, so a signed-out or uninstalled phone drops out;
     - the answer is counts only: {recipients, sent, failed, pruned, stale, moved, muted, duplicate} (pruned = stale + moved + tokens FCM called dead). */
'use strict';
const S = require('./hub-server.js');
const lib = S.lib;

const MAX_AGE_MS = 15 * 60 * 1000;
const CHUNK = 500;                       // FCM multicast limit
const PRUNE_CODES = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'];
const STALE_MS = 30 * 24 * 3600 * 1000;   // a token not seen for this long is dropped

async function handle(event, deps, nowMs) {
  if (!event || event.httpMethod !== 'POST') return lib.fail(405, 'method', 'POST only.', { Allow: 'POST' });
  const w = await S.hubUser(event, deps);
  if (w.error) return w.error;
  const rb = lib.readBody(event);
  if (rb.error) return rb.error;
  const b = rb.body;
  if (typeof b.mid !== 'string' || !S.MID.test(b.mid)) return lib.fail(400, 'message', 'That is not a message.');
  try {
    const m = await S.hubMember(b.gid, w.user, deps);
    if (m.error) return m.error;
    const msg = await deps.getMessage(m.group.id, b.mid);
    if (!msg || msg.author !== w.user.u) return lib.fail(403, 'not_author', 'Only the person who wrote a message can send its alert.');
    if (typeof msg.createdAtMs !== 'number' || nowMs - msg.createdAtMs > MAX_AGE_MS || msg.createdAtMs - nowMs > 5 * 60 * 1000) return lib.fail(409, 'stale', 'That message is too old to send an alert for.');
    if (!(await deps.claimSend(m.group.id, b.mid, w.user.u))) return lib.json(200, { recipients: 0, sent: 0, failed: 0, pruned: 0, stale: 0, moved: 0, muted: 0, duplicate: true });

    const num = (v) => (typeof v === 'number' && v > 0 ? v : 0);
    const all = [];                      // every stored token of every member: {u, id, token, reg, seen}
    for (const u of m.group.members) {
      for (const t of (await deps.listTokens(u)) || []) {
        if (!t || typeof t.token !== 'string' || !t.token) continue;
        const reg = num(t.createdAtMs);
        all.push({ u, id: t.id, token: t.token, reg, seen: Math.max(num(t.seenAtMs), reg) });
      }
    }
    let moved = 0, stale = 0, muted = 0;
    const drop = async (e) => { try { await deps.deleteToken(e.u, e.id); return true; } catch (x) { return false; } };   // a failed delete is tried again on the next send
    // 1. one owner per token string: the most recently registered document keeps it
    const best = new Map();
    for (const e of all) {
      const b = best.get(e.token);
      if (!b || e.reg > b.reg || (e.reg === b.reg && e.seen > b.seen)) best.set(e.token, e);
    }
    const keep = [];
    for (const e of all) { if (best.get(e.token) === e) keep.push(e); else if (await drop(e)) moved++; }
    // 2. not seen for 30 days: gone
    const live = [];
    for (const e of keep) { if (e.seen > 0 && nowMs - e.seen > STALE_MS) { if (await drop(e)) stale++; } else live.push(e); }
    // 3. the author: nothing on any device. 4. muted members: skipped
    const mutedBy = new Map();
    const isMuted = async (u) => { if (!mutedBy.has(u)) { let v = false; try { v = deps.isMuted ? await deps.isMuted(m.group.id, u) === true : false; } catch (x) { v = false; } mutedBy.set(u, v); } return mutedBy.get(u); };
    const targets = [];                  // {u, id, token}
    for (const e of live) {
      if (e.u === w.user.u) continue;
      if (await isMuted(e.u)) { muted++; continue; }
      targets.push({ u: e.u, id: e.id, token: e.token });
    }
    const data = { type: 'hub', gid: m.group.id, mid: b.mid, title: 'Hub', body: 'New message in ' + String(m.group.name).slice(0, 80) };
    let sent = 0, failed = 0, pruned = moved + stale;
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
    return lib.json(200, { recipients: targets.length, sent, failed, pruned, stale, moved, muted, duplicate: false });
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
      const ms = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : 0);
      return s.docs.map((d) => { const x = d.data() || {}; return { id: d.id, token: x.token, createdAtMs: ms(x.createdAt), seenAtMs: ms(x.seenAt) || ms(x.lastSeen) }; });
    },
    // the person's own switch (hub_groups/<gid>/reads/<person>.muted); the Admin SDK reads it, nobody else can
    async isMuted(gid, u) { const s = await db.collection('hub_groups').doc(gid).collection('reads').doc(u).get(); return s.exists && (s.data() || {}).muted === true; },
    async deleteToken(u, id) { await db.collection('hub_devices').doc(u).collection('tokens').doc(id).delete(); },
    async sendMulticast(tokens, data) {
      const r = await admin.messaging().sendEachForMulticast({ tokens, data, webpush: { headers: { Urgency: 'high', TTL: '3600' } } });
      return { responses: r.responses.map((x) => ({ success: !!x.success, errorCode: x.error && x.error.code })) };
    },
  });
}

module.exports = { handle, pushDeps, PRUNE_CODES, MAX_AGE_MS };

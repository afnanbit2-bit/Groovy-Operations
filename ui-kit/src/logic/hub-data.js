// Hub data: the plain logic of the Groups screen's live data (no React, no DOM, no Firebase). tests/kit-hub-data.test.js imports this under node.
// The screen reads one store (createHubStore); the store talks to a BACKEND, a small object (listed below). js/hub-data.js is the Firestore backend
// (EMULATOR only in this phase); createMemoryHub here is the in-memory one, used for the sample data of phase 0 and by the tests (two people, a
// dropped connection, a refused write) without any database.
//
// BACKEND (everything async returns a Promise; every watch returns an unsubscribe function):
//   watchGroups(onGroups, onError)                 onGroups([{ id, name, members }])   the groups this person is a member of
//   watchMessages(gid, limit, onWin, onError)      onWin({ docs:[Doc], fromCache })    the newest `limit` messages, live
//   fetchOlder(gid, cursor, limit)                 -> { docs:[Doc], hasMore }          messages before `cursor` (a Doc's _cursor)
//   watchRead(gid, onMs, onError)                  onMs(number|null, muted:boolean)    this person's read marker (ms), null = none, and whether they muted the group
//   setRead(gid, ms)                               -> Promise
//   setMuted(gid, muted)                           -> Promise                          alerts for this group off/on; unread count and chat keep working
//   send(gid, id, doc)                             -> Promise, settles when the SERVER has it; doc = { author, text, replyTo, attachments, kind, fwd }
//   exists(gid, id)                                -> Promise<{ author }|null>         used to treat a repeated send as already sent
//   react(gid, id, emoji|null) / edit(gid, id, text) / remove(gid, id)
//   watchOnline(onOnline)                          optional; onOnline(boolean)
//   Doc = { id, author, text, replyTo, createdAtMs, reactions:{user:emoji}, attachments:[{name,type,size,url,w,h}], kind, fwd, editedAtMs, pending, _cursor, demo }
// A message sent twice with the same id is ONE message: the id is made by the sender, a repeat is an update the rules refuse, and exists() says
// it is already there.
// There is no typing state and no "seen" state in the real data; the sample data of phase 0 keeps its typing line (store.demoTyping).
import { unreadDivider } from './hub-chat.js'

export const HUB_PAGE_SIZE = 30
export const HUB_HEAD = '^'                 // "nothing read yet": the line goes above the first message of others
export const HUB_TEXT_MAX = 4000
export const HUB_DELETE_MIN = 15            // an author may delete their own message for 15 minutes (the rules say the same)
export const HUB_OWNERS = ['afnan', 'ammar']
export const HUB_FILE_MAX = 10 * 1024 * 1024
export const HUB_ATTACH_MAX = 10
export const HUB_SEND_FAILED = 'Not sent. Tap to retry.'

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'
/** A new message id, made by the sender (so a retry can never make a second message). */
export function newMessageId(rand, now) {
  const r = rand || (() => { try { const a = new Uint32Array(1); globalThis.crypto.getRandomValues(a); return a[0] / 4294967296 } catch (e) { return Math.random() } })
  let s = 'm' + (now ? now() : Date.now()).toString(36)
  for (let i = 0; i < 12; i++) s += ID_CHARS[Math.floor(r() * ID_CHARS.length)]
  return s
}

const p2 = (n) => String(n).padStart(2, '0')
/** 'HH:MM' in the local time of the viewer. */
export function clockOf(ms) { const d = new Date(ms); return p2(d.getHours()) + ':' + p2(d.getMinutes()) }
const dayKey = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** 'Today', 'Yesterday' or 'Mon 21 Dec'. */
export function dayLabel(ms, nowMs) {
  const k = dayKey(ms)
  if (k === dayKey(nowMs)) return 'Today'
  if (k === dayKey(nowMs - 86400000)) return 'Yesterday'
  const d = new Date(ms)
  return WEEKDAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()]
}

/** {user: emoji} -> [[emoji, [users]]], the shape the screen draws. Stable order: by the first user's name. */
export function reactionList(map) {
  const out = []
  const users = Object.keys(map || {}).sort()
  for (const u of users) {
    const e = map[u]
    if (!e) continue
    const hit = out.find((x) => x[0] === e)
    if (hit) hit[1].push(u); else out.push([e, [u]])
  }
  return out
}

const isImage = (a) => !!a && /^image\//.test(a.type || '')
export const kindFor = (atts) => (atts && atts.length && atts.every(isImage) ? 'photo' : 'text')

/** One stored message (a Doc) -> the screen's message (the shape logic/hub-chat.js works on). */
export function docToMsg(d) {
  const agent = d.kind === 'agent'
  const m = {
    id: d.id,
    a: agent ? 'ag-' + d.author : d.author,
    t: clockOf(d.createdAtMs),
    ms: d.createdAtMs,
  }
  if (d.text) m.x = d.text
  if (d.replyTo) m.q = d.replyTo
  const r = reactionList(d.reactions); if (r.length) m.r = r
  if (d.attachments && d.attachments.length) m.at = d.attachments
  if (d.fwd) m.fwd = d.fwd
  if (d.editedAtMs) m.ed = true
  if (agent) m.agent = 'Ops agent'
  if (d.pending) m.st = 'sending'
  if (d.demo) Object.assign(m, d.demo)     // phase 0 sample messages: voice notes, order cards and the like
  return m
}

/** Day dividers between messages of different days. */
export function withDays(list, nowMs) {
  const out = []
  let last = ''
  for (const m of list) {
    const k = dayKey(m.ms)
    if (k !== last) { out.push({ id: 'day-' + k, a: '', t: '', ms: m.ms, day: dayLabel(m.ms, nowMs) }); last = k }
    out.push(m)
  }
  return out
}

/** The id of the newest message at or before the read marker; HUB_HEAD when there is none (nothing read, or the marker is older than what is loaded). */
export function lastReadIdFor(list, markerMs) {
  if (markerMs === null || markerMs === undefined) return HUB_HEAD
  let id = HUB_HEAD
  for (const m of list) { if (m.st || m.day || m.sys) continue; if (m.ms <= markerMs) id = m.id; else break }
  return id
}

/** May this person edit / delete this message? (the same limits as the rules) */
export const canEditMsg = (m, me) => !!m && m.a === me && !m.st && !!m.x && !m.day && !m.sys
export const canDeleteMsg = (m, me, nowMs) => !!m && !m.st && !m.day && !m.sys && (HUB_OWNERS.indexOf(me) > -1 || (m.a === me && m.ms + HUB_DELETE_MIN * 60000 >= nowMs))

function errCode(e) { return String((e && (e.code || e.message)) || e || 'error') }

export function createHubStore(opts) {
  const backend = opts.backend
  const me = opts.me
  const now = opts.now || Date.now
  const newId = opts.newId || (() => newMessageId(undefined, now))
  const pageSize = opts.pageSize || HUB_PAGE_SIZE
  const uploadFile = opts.uploadFile || null
  const readOnly = !!opts.readOnly

  let groups = []
  let groupsReady = false
  let online = true
  let error = ''
  let started = false
  let stopped = false
  const per = new Map()          // gid -> { live, older, hasMore, exhausted, loadingOlder, markerMs, markerLoaded, winLoaded, unsubs }
  const outbox = new Map()       // gid -> Map(id -> entry)
  const typing = {}
  const listeners = new Set()
  let view = null
  let unsubGroups = null
  let unsubOnline = null

  const P = (gid) => per.get(gid)
  const box = (gid) => { let b = outbox.get(gid); if (!b) { b = new Map(); outbox.set(gid, b) } return b }
  const emit = () => { view = null; listeners.forEach((f) => { try { f() } catch (e) { /* a listener must not break the store */ } }) }

  function messagesOf(gid) {
    const p = P(gid)
    const all = new Map()
    if (p) { p.older.forEach((d, id) => all.set(id, d)); p.live.forEach((d, id) => all.set(id, d)) }
    const list = []
    all.forEach((d) => list.push(docToMsg(d)))
    const b = outbox.get(gid)
    if (b) b.forEach((e, id) => {
      if (all.has(id)) return        // the store already has it (still pending locally, or committed): do not draw it twice
      const m = { id, a: me, t: clockOf(e.ms), ms: e.ms, st: e.failed ? 'failed' : 'sending' }
      if (e.doc.text) m.x = e.doc.text
      if (e.doc.replyTo) m.q = e.doc.replyTo
      const atts = e.doc.attachments || e.atts
      if (atts && atts.length) m.at = atts
      else if (e.files && e.files.length) m.at = e.files.map((f) => ({ name: f.name, type: f.type || '', size: f.size || 0, url: '' }))
      if (e.doc.fwd) m.fwd = e.doc.fwd
      if (e.failed && e.reason) m.why = e.reason
      list.push(m)
    })
    list.sort((a, b2) => (a.ms - b2.ms) || (a.id < b2.id ? -1 : a.id > b2.id ? 1 : 0))
    return list
  }

  function derive() {
    const msgs = {}
    const lastRead = {}
    const unread = {}
    const muted = {}
    const hasMore = {}
    const ready = {}
    let total = 0
    const nowMs = now()
    groups.forEach((g) => {
      const p = P(g.id)
      const raw = messagesOf(g.id)
      const lr = lastReadIdFor(raw, p ? p.markerMs : null)
      const d = p && p.winLoaded && p.markerLoaded ? unreadDivider(raw, lr, me) : null
      msgs[g.id] = withDays(raw, nowMs)
      lastRead[g.id] = lr
      const more = !!(p && p.hasMore && lr === HUB_HEAD)
      unread[g.id] = { n: d ? d.count : 0, more: !!d && more }
      hasMore[g.id] = !!(p && p.hasMore)
      muted[g.id] = !!(p && p.muted)
      ready[g.id] = !!(p && p.winLoaded && p.markerLoaded)
      total += unread[g.id].n
    })
    return { groups, groupsReady, msgs, lastRead, unread, muted, hasMore, ready, online, error, typing: Object.assign({}, typing), totalUnread: total, readOnly }
  }

  function applyWindow(gid, win) {
    const p = P(gid); if (!p) return
    const next = new Map()
    win.docs.forEach((d) => next.set(d.id, d))
    const full = win.docs.length >= pageSize
    const oldest = win.docs.length ? Math.min.apply(null, win.docs.map((d) => d.createdAtMs)) : Infinity
    // a message that left the newest page because newer ones pushed it out stays (it is not deleted); one that is inside the page and gone IS deleted
    p.live.forEach((d, id) => { if (!next.has(id) && full && d.createdAtMs < oldest) p.older.set(id, d) })
    p.live = next
    p.older.forEach((d, id) => { if (next.has(id)) p.older.delete(id) })
    if (!p.winLoaded) { p.winLoaded = true; p.hasMore = full }
    else if (full && !p.exhausted) p.hasMore = true
    emit()
  }

  function watchGroup(g) {
    const gid = g.id
    const p = { live: new Map(), older: new Map(), hasMore: false, exhausted: false, loadingOlder: false, markerMs: null, muted: false, markerLoaded: false, winLoaded: false, unsubs: [] }
    per.set(gid, p)
    p.unsubs.push(backend.watchMessages(gid, pageSize, (win) => applyWindow(gid, win), (e) => { error = errCode(e); emit() }))
    p.unsubs.push(backend.watchRead(gid, (ms, muted) => { p.markerMs = ms === undefined ? null : ms; p.muted = muted === true; p.markerLoaded = true; emit() }, () => { p.markerLoaded = true; emit() }))
  }
  function unwatchGroup(gid) {
    const p = P(gid); if (!p) return
    p.unsubs.forEach((u) => { try { u && u() } catch (e) { /* gone already */ } })
    per.delete(gid)
  }

  const api = {
    me,
    start() {
      if (started) return
      started = true; stopped = false
      if (backend.watchOnline) unsubOnline = backend.watchOnline((o) => { online = !!o; emit() })
      unsubGroups = backend.watchGroups((list) => {
        if (stopped) return
        groups = list.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        groupsReady = true
        const ids = new Set(groups.map((g) => g.id))
        Array.from(per.keys()).forEach((gid) => { if (!ids.has(gid)) unwatchGroup(gid) })
        groups.forEach((g) => { if (!per.has(g.id)) watchGroup(g) })
        emit()
      }, (e) => { error = errCode(e); groupsReady = true; emit() })
    },
    stop() {
      stopped = true; started = false
      Array.from(per.keys()).forEach(unwatchGroup)
      if (unsubGroups) { try { unsubGroups() } catch (e) { /* gone */ } unsubGroups = null }
      if (unsubOnline) { try { unsubOnline() } catch (e) { /* gone */ } unsubOnline = null }
    },
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
    getState() { if (!view) view = derive(); return view },

    /** Send a text message (and files, which go through uploadFile first). Returns the new message id, or null when nothing was sent. */
    send(gid, o) {
      if (readOnly) return null
      const text = String((o && o.text) || '').trim()
      const files = (o && o.files) || []
      if (!text && !files.length && !(o && o.attachments && o.attachments.length) && !(o && o.demo)) return null
      if (text.length > HUB_TEXT_MAX) return null
      if (files.length > HUB_ATTACH_MAX) return null
      const id = newId()
      const entry = {
        id, gid, ms: now(), state: 'sending', failed: false, reason: '', uploading: files.length > 0, files: files.length ? files : null, atts: (o && o.attachments) || null,
        doc: { author: me, text, replyTo: (o && o.replyTo) || null, attachments: (o && o.attachments) || null, kind: 'text', fwd: (o && o.fwd) || null, demo: (o && o.demo) || null },
      }
      box(gid).set(id, entry)
      emit()
      run(entry)
      if (opts.onSend) { try { opts.onSend(gid, id) } catch (e) { /* the hook is the sample data's pretend replies: never a reason to lose a send */ } }
      return id
    },
    /** Tap to retry: the SAME id, so if the first try did reach the server there is still only one message. */
    retry(gid, id) {
      const b = outbox.get(gid); const e = b && b.get(id)
      if (!e || !e.failed) return false
      e.failed = false; e.reason = ''; e.state = 'sending'; emit()
      run(e)
      return true
    },
    /** Drop a message that could not be sent. */
    discard(gid, id) { const b = outbox.get(gid); if (b && b.delete(id)) emit() },

    react(gid, id, emoji) {
      if (readOnly) return Promise.resolve(false)
      return backend.react(gid, id, emoji || null).then(() => true, (e) => { error = errCode(e); emit(); return false })
    },
    edit(gid, id, text) {
      const t = String(text || '').trim()
      if (readOnly || !t || t.length > HUB_TEXT_MAX) return Promise.resolve(false)
      return backend.edit(gid, id, t).then(() => true, (e) => { error = errCode(e); emit(); return false })
    },
    remove(gid, id) {
      if (readOnly) return Promise.resolve(false)
      return backend.remove(gid, id).then(() => true, (e) => { error = errCode(e); emit(); return false })
    },
    /** Reads the group up to its newest message (own and pending ones included), never backwards. */
    markRead(gid) {
      const p = P(gid)
      if (!p || !p.winLoaded || readOnly) return Promise.resolve(false)
      let newest = 0
      p.live.forEach((d) => { if (!d.pending && d.createdAtMs > newest) newest = d.createdAtMs })
      p.older.forEach((d) => { if (d.createdAtMs > newest) newest = d.createdAtMs })
      if (!newest || (p.markerMs !== null && p.markerMs >= newest)) return Promise.resolve(false)
      p.markerMs = newest; emit()
      return backend.setRead(gid, newest).then(() => true, (e) => { error = errCode(e); emit(); return false })
    },
    /** Alerts for one group off (true) or on (false). Only the phone alerts stop: the chat, the unread count and the read marker keep working. */
    setMuted(gid, on) {
      const p = P(gid)
      if (!p || readOnly || !backend.setMuted) return Promise.resolve(false)
      const was = p.muted
      p.muted = !!on; emit()
      return backend.setMuted(gid, !!on).then(() => true, (e) => { p.muted = was; error = errCode(e); emit(); return false })
    },
    loadOlder(gid) {
      const p = P(gid)
      if (!p || !p.winLoaded || !p.hasMore || p.loadingOlder) return Promise.resolve(0)
      let oldest = null
      const take = (d) => { if (!oldest || d.createdAtMs < oldest.createdAtMs) oldest = d }
      p.live.forEach(take); p.older.forEach(take)
      if (!oldest) return Promise.resolve(0)
      p.loadingOlder = true
      return backend.fetchOlder(gid, oldest._cursor, pageSize).then((r) => {
        p.loadingOlder = false
        r.docs.forEach((d) => { if (!p.live.has(d.id)) p.older.set(d.id, d) })
        if (!r.hasMore || !r.docs.length) { p.hasMore = false; p.exhausted = true }
        emit()
        return r.docs.length
      }, (e) => { p.loadingOlder = false; error = errCode(e); emit(); return 0 })
    },
    isLoadingOlder(gid) { const p = P(gid); return !!(p && p.loadingOlder) },
    clearError() { if (error) { error = ''; emit() } },
    /** Sample data only: the typing line of phase 0. Real groups never have one. */
    demoTyping(gid, who) { if (who) typing[gid] = who; else delete typing[gid]; emit() },
  }

  function fail(e, entry, why) {
    entry.failed = true; entry.state = 'failed'; entry.uploading = false; entry.reason = why || errCode(e)
    emit()
  }
  async function run(entry) {
    try {
      if (entry.files) {
        entry.uploading = true; emit()
        if (!uploadFile) { fail(null, entry, 'no-uploader'); return }
        const done = entry.atts ? entry.atts.slice() : []
        for (let i = done.length; i < entry.files.length; i++) {
          const f = entry.files[i]
          if (f.size > HUB_FILE_MAX) { fail(null, entry, 'too-large'); return }
          let r
          try { r = await uploadFile(f, { gid: entry.gid }) } catch (e) { entry.atts = done; fail(e, entry, 'upload'); return }
          done.push({ name: String(r.name || f.name || 'file').slice(0, 200), type: String(r.type || f.type || '').slice(0, 100), size: Number(r.size || f.size || 0), url: String(r.url || '') })
          entry.atts = done
        }
        entry.doc.attachments = done
        entry.files = null; entry.uploading = false; emit()
      }
      const doc = Object.assign({}, entry.doc)
      doc.attachments = doc.attachments || []
      doc.kind = kindFor(doc.attachments)
      if (!doc.replyTo) delete doc.replyTo
      if (!doc.fwd) delete doc.fwd
      if (!doc.demo) delete doc.demo
      await backend.send(entry.gid, entry.id, doc)
      box(entry.gid).delete(entry.id); emit()
    } catch (e) {
      // the same id may already be there (the first try arrived, its answer did not): then it IS sent
      let there = null
      try { there = await backend.exists(entry.gid, entry.id) } catch (e2) { there = null }
      if (there && there.author === me) { box(entry.gid).delete(entry.id); emit(); return }
      fail(e, entry)
    }
  }
  return api
}

// ---- the in-memory backend: sample data (phase 0) and the tests ----

/** A tiny shared "server" in memory. hub.backendFor(person) is that person's backend. setNet(person,false) = that person's connection drops: their
 * writes wait (like Firestore's offline queue) and they hear nothing; setNet(person,true) delivers both ways. failNext(person, code) makes
 * that person's next write fail once. All times come from `now`, which tests move by hand. */
export function createMemoryHub(o) {
  const now = (o && o.now) || Date.now
  const groups = new Map()       // gid -> { name, members, msgs: Map(id->doc) }
  const markers = new Map()      // gid|user -> ms
  const mutes = new Map()        // gid|user -> true (alerts off)
  const watchers = new Set()     // { kind, user, gid, fn, ... }
  const all = new Set()          // people who see (and may post in) every group: the sample owner of phase 0
  const net = new Map()          // user -> boolean
  const queued = new Map()       // user -> [fn]
  const fails = new Map()        // user -> code
  let seq = 0
  const up = (u) => net.get(u) !== false
  const clone = (d) => JSON.parse(JSON.stringify(d))

  function groupsFor(u) { const out = []; groups.forEach((g, id) => { if (g.members.indexOf(u) > -1 || all.has(u)) out.push({ id, name: g.name, members: g.members.slice() }) }); return out }
  function windowOf(gid, limit) {
    const g = groups.get(gid); const all = Array.from(g.msgs.values()).sort((a, b) => b.createdAtMs - a.createdAtMs || (a.id < b.id ? 1 : -1))
    return all.slice(0, limit).map((d) => Object.assign(clone(d), { _cursor: d._seq }))
  }
  function pushTo(w) {
    if (!up(w.user)) return
    if (w.kind === 'groups') w.fn(groupsFor(w.user))
    else if (w.kind === 'msgs') { const g = groups.get(w.gid); if (g && (g.members.indexOf(w.user) > -1 || all.has(w.user))) w.fn({ docs: windowOf(w.gid, w.limit), fromCache: false }) }
    else if (w.kind === 'read') { const v = markers.get(w.gid + '|' + w.user); w.fn(v === undefined ? null : v, mutes.get(w.gid + '|' + w.user) === true) }
  }
  const pushAll = (pred) => { watchers.forEach((w) => { if (!pred || pred(w)) pushTo(w) }) }
  function member(u, gid) { const g = groups.get(gid); return !!g && (g.members.indexOf(u) > -1 || all.has(u)) }
  function write(user, fn) {
    const code = fails.get(user)
    if (code) { fails.delete(user); return Promise.reject(Object.assign(new Error(code), { code })) }
    if (!up(user)) return new Promise((res, rej) => { const q = queued.get(user) || []; q.push(() => { try { res(fn()) } catch (e) { rej(e) } }); queued.set(user, q) })
    return Promise.resolve().then(fn)      // never synchronous: the caller sees its own message as "sending" first, like a real database
  }
  const refuse = () => { const e = new Error('permission-denied'); e.code = 'permission-denied'; return e }

  const hub = {
    addGroup(gid, name, members) { groups.set(gid, { name, members: members.slice(), msgs: new Map() }); pushAll() },
    allAccess(user) { all.add(user); pushAll() },
    setMembers(gid, members) { groups.get(gid).members = members.slice(); pushAll() },
    seed(gid, docs) {
      const g = groups.get(gid)
      docs.forEach((d) => { g.msgs.set(d.id, Object.assign({ text: '', replyTo: null, reactions: {}, attachments: [], kind: 'text', pending: false, _seq: ++seq }, d)) })
      pushAll((w) => w.kind === 'msgs' && w.gid === gid)
    },
    setMarker(gid, user, ms) { markers.set(gid + '|' + user, ms); pushAll((w) => w.kind === 'read' && w.gid === gid && w.user === user) },
    muted(gid, user) { return mutes.get(gid + '|' + user) === true },
    marker(gid, user) { const v = markers.get(gid + '|' + user); return v === undefined ? null : v },
    docs(gid) { return Array.from(groups.get(gid).msgs.values()).sort((a, b) => a.createdAtMs - b.createdAtMs) },
    setNet(user, isUp) {
      net.set(user, isUp)
      watchers.forEach((w) => { if (w.kind === 'online' && w.user === user) w.fn(isUp) })
      if (isUp) { const q = queued.get(user) || []; queued.delete(user); q.forEach((f) => f()); pushAll((w) => w.user === user && w.kind !== 'online') }
    },
    failNext(user, code) { fails.set(user, code || 'permission-denied') },
    backendFor(user) {
      const watch = (w) => { w.user = user; watchers.add(w); pushTo(w); return () => { watchers.delete(w) } }
      return {
        watchGroups: (fn) => watch({ kind: 'groups', fn }),
        watchMessages: (gid, limit, fn) => watch({ kind: 'msgs', gid, limit, fn }),
        watchRead: (gid, fn) => watch({ kind: 'read', gid, fn }),
        watchOnline: (fn) => { const w = { kind: 'online', fn, user }; watchers.add(w); fn(up(user)); return () => { watchers.delete(w) } },
        fetchOlder: (gid, cursor, limit) => Promise.resolve().then(() => {
          const all = Array.from(groups.get(gid).msgs.values()).filter((d) => d._seq < cursor).sort((a, b) => b.createdAtMs - a.createdAtMs)
          return { docs: all.slice(0, limit).map((d) => Object.assign(clone(d), { _cursor: d._seq })), hasMore: all.length > limit }
        }),
        setRead: (gid, ms) => write(user, () => { markers.set(gid + '|' + user, ms); pushAll((w) => w.kind === 'read' && w.gid === gid && w.user === user) }),
        setMuted: (gid, on) => write(user, () => { if (!member(user, gid)) throw refuse(); if (on) mutes.set(gid + '|' + user, true); else mutes.delete(gid + '|' + user); pushAll((w) => w.kind === 'read' && w.gid === gid && w.user === user) }),
        exists: (gid, id) => Promise.resolve().then(() => { const d = groups.get(gid) && groups.get(gid).msgs.get(id); return d ? { author: d.author } : null }),
        send: (gid, id, doc) => write(user, () => {
          if (!member(user, gid)) throw refuse()
          const g = groups.get(gid)
          if (g.msgs.has(id)) throw refuse()      // the rules refuse the repeat of a create: an update that changes createdAt
          g.msgs.set(id, Object.assign({ reactions: {}, pending: false }, clone(doc), { id, createdAtMs: now(), _seq: ++seq }))
          pushAll((w) => w.kind === 'msgs' && w.gid === gid)
        }),
        react: (gid, id, emoji) => write(user, () => {
          if (!member(user, gid)) throw refuse()
          const d = groups.get(gid).msgs.get(id); if (!d) throw refuse()
          d.reactions = Object.assign({}, d.reactions); if (emoji) d.reactions[user] = emoji; else delete d.reactions[user]
          pushAll((w) => w.kind === 'msgs' && w.gid === gid)
        }),
        edit: (gid, id, text) => write(user, () => {
          const d = member(user, gid) && groups.get(gid).msgs.get(id); if (!d || d.author !== user) throw refuse()
          d.text = text; d.editedAtMs = now(); pushAll((w) => w.kind === 'msgs' && w.gid === gid)
        }),
        remove: (gid, id) => write(user, () => {
          const d = member(user, gid) && groups.get(gid).msgs.get(id); if (!d) throw refuse()
          const owner = HUB_OWNERS.indexOf(user) > -1
          if (!owner && (d.author !== user || d.createdAtMs + HUB_DELETE_MIN * 60000 < now())) throw refuse()
          groups.get(gid).msgs.delete(id); pushAll((w) => w.kind === 'msgs' && w.gid === gid)
        }),
      }
    },
  }
  return hub
}

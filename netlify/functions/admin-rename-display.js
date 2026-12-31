// ── Rename a stored DISPLAY name: "Uzaib" -> "Kashif" ────────────────────
// The login `uzaib` (uzaib@groovy.op) now belongs to Kashif, the cutting
// incharge. The login name, email and uid are NOT touched here (firestore.rules
// compares the lowercase string 'uzaib'). Only fields that hold the person's
// DISPLAY name, written from session.name by the app, and equal to exactly
// "Uzaib", are rewritten. 'Uzaib (override)', 'Uzaib Khan' and 'uzaib' are not.
//
// DRY RUN by default: returns counts per collection.field and writes nothing.
// Send {apply:true} to write. Idempotent: a second run finds nothing.
// Same gate as admin-reset-password.js: the caller's ID token is verified here,
// server side; only afnan and ammar. Admin SDK from FIREBASE_SERVICE_ACCOUNT.
//
// BOUNDED AND RESUMABLE. Every target is read in pages of PAGE docs ordered by
// document id, and one call works for at most ~BUDGET_MS. When the budget ends
// the response has more:true and a `cursor`; send it back unchanged
// ({apply, cursor}) to continue. The cursor also carries the running counts, so
// the last response (more:false) holds the totals. Counts are VALUES found
// (dry run) or rewritten (apply), one per element for arrays.
//
// HOW A WRITE IS DONE. A leaf field (no array on the way) is updated by its own
// dotted path inside a transaction that re-reads the doc and only writes if the
// value is STILL exactly "Uzaib". A path through an array is rewritten as that
// ONE top-level field (e.g. `rolls`, `comments`), computed from the doc as the
// transaction re-reads it, changing only the elements/keys equal to "Uzaib" and
// carrying every other element through untouched. Other fields are never in the
// update, so a concurrent change to them cannot be overwritten.
//
// NOT COVERED: see the list at the bottom of TARGETS.
const admin = require("firebase-admin");
const actas = require("../lib/actas-core.js");
const { byRecords } = require("../lib/role-access.js");

const ALLOWED_EMAILS = ["afnan@groovy.op", "ammar@groovy.op"];
const KASHIF_EMAIL = "uzaib@groovy.op"; // the login that kept its old name
const OLD_NAME = "Uzaib";
const NEW_NAME = "Kashif";
const PAGE = 300;          // docs (or parent docs) per page
const BUDGET_MS = 20000;   // per call; Netlify's sync limit is higher, this leaves headroom
const CHUNK = 10;          // transactions in flight at once

// Each target names the WRITE SITE that persists it (file:line, read this session).
//   {col, path}            equality query on a leaf path (no array)
//   {col, path with []}    paged scan: the path goes through an array of objects
//   {col, sub, path}       a subcollection, found per parent doc
const TARGETS = [
  // ── existing (commit 7a8bfed)
  { col: "activity", path: "user" },                       // shared.js:638 logActivity
  { col: "pos", path: "cutBy" },                           // pos.js:1962 markCuttingDone
  { col: "pos", path: "stages.cutting.doneBy" },           // pos.js:1962
  { col: "po_qc_recon", path: "cutLock.cutBy" },           // copied from pos.cutBy by the QC lock
  { col: "gatepasses", path: "name" },                     // fabric.js:2806, gatepass.js:1068
  { col: "gatepasses", path: "issuer" },                   // same two writes
  { col: "po_drafts", path: "createdByName" },             // ph-write.js:181
  // ── pos and its jobs
  { col: "pos", path: "cancelledBy" },                     // pos.js:1088 (cancel.by, pos.js:1071)
  { col: "printing_jobs", path: "cancelledBy" },           // pos.js:1023 poCancelJobPatch, written with the cancel
  { col: "pos", path: "releasedBy" },                      // pos.js:595
  { col: "pos", path: "editedBy" },                        // pos.js:1418
  { col: "pos", path: "cutOverride.byName" },              // pos.js:1625 rec, stored by pos.js:1633
  { col: "pos", path: "fabricConsumeFailed.by" },          // pos.js:1968
  { col: "bundles", path: "createdBy" },                   // pos.js:1958
  // ── fabric
  { col: "gatepasses", path: "editedBy" },                 // fabric.js:2109
  { col: "fabricin", path: "receivedBy" },                 // fabric.js:811 (sourceCol 'fabricin', fabric.js:814)
  { col: "fabricin", path: "updatedBy" },                  // fabric.js:1213, 1329, 1405, 1490
  { col: "fabric_movements", path: "by" },                 // gatepass.js:1918, 1929
  { col: "drawstring_moves", path: "by" },                 // fabric.js:2194
  { col: "fabric_drawstrings", path: "updatedBy" },        // fabric.js:2249, 2336
  { col: "fabric_inventory", path: "rolls[].consumptionLog[].by" }, // gatepass.js:2014 (rolls is the bucket payload, gatepass.js:1969)
  { col: "fabric_inventory", path: "rolls[].addedBy" },    // gatepass.js:1745, 1845
  { col: "fabric_inventory", path: "rolls[].issuedBy" },   // gatepass.js:2020
  // ── bug reports
  { col: "bug_reports", path: "reporterName" },            // shared.js:1928
  { col: "bug_reports", path: "resolvedBy" },              // shared.js:2225
  { col: "bug_reports", path: "exportedBy" },              // shared.js:2470
  { col: "bug_reports", path: "verifiedBy" },              // shared.js:2493
  { col: "bug_reports", path: "comments[].by" },           // shared.js:2151, 2502
  // ── notes and mood boards
  { col: "notes_pages", path: "ownerName" },               // notes.js:212, boards.js:8997
  { col: "notes_pages", path: "updatedByName" },           // notes.js:214, 735, boards.js:8998
  { col: "mood_boards", path: "ownerName" },               // boards.js:2065
  { col: "mood_boards", path: "updatedByName" },           // boards.js:2067, 3868, 10660, 15035
  { col: "mood_boards", path: "deletedByName" },           // boards.js:2133, 10344, 15076
  { col: "mood_boards", sub: "activity", path: "byName" }, // boards.js:13441
  { col: "mood_boards", sub: "comments", path: "byName" }, // boards.js:13653, 13656
  // ── PO history rows (append-only subcollections)
  { col: "po_drafts", sub: "history", path: "byName" },    // ph-write.js:172
  { col: "pos", sub: "history", path: "byName" },          // ph-write.js:172, po-flow-create.js:116
];
// NOT COVERED (listed, not guessed):
//  - "Uzaib (override)" in pos.stages.*.doneBy (pos.js:851): not exactly "Uzaib".
//  - po_marks/*/notes byName (ph-write.js:785), po_cut_jobs / cutting_masters / ph_standards /
//    ph_article_instructions / po_qc_lots createdByName, byName (ph-write.js:253-264, 939): not traced to a
//    path the cutting incharge's role reaches; add as a TARGETS row once confirmed.
//  - Store, embellishment, HRM, production, fulfillment and Master Accounts writers of session.name (the
//    uzaib login is role viewer / stages ['cutting'], js/auth.js:23); not traced, not rewritten.
//  - Deleted-user archives, backups/exports already downloaded, Cloudinary images, printed PDFs,
//    Firebase Auth displayName (not read here), localStorage on devices, and any value that is not
//    exactly "Uzaib" (e.g. inside free text such as activity.detail or notification messages).

// "rolls[].consumptionLog[].by" -> ["rolls","[]","consumptionLog","[]","by"]
function tokens(path) {
  const out = [];
  path.split(".").forEach((part) => {
    const m = part.match(/^([^\[\]]+)((?:\[\])*)$/);
    if (!m) throw new Error("bad path " + path);
    out.push(m[1]);
    for (let i = 0; i < m[2].length / 2; i++) out.push("[]");
  });
  return out;
}
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

// Copy-on-write rewrite. Returns {v, n}; n = values changed; v === input when n === 0.
// Only containers on the way to a changed value are copied; siblings keep their references.
function rw(v, t, i) {
  if (i === t.length) return v === OLD_NAME ? { v: NEW_NAME, n: 1 } : { v, n: 0 };
  if (t[i] === "[]") {
    if (!Array.isArray(v)) return { v, n: 0 };
    let n = 0;
    const out = v.map((e) => { const r = rw(e, t, i + 1); n += r.n; return r.v; });
    return n ? { v: out, n } : { v, n: 0 };
  }
  if (!isPlain(v)) return { v, n: 0 };
  const r = rw(v[t[i]], t, i + 1);
  return r.n ? { v: Object.assign({}, v, { [t[i]]: r.v }), n: r.n } : { v, n: 0 };
}
// The update for one doc's data: {n, update}. Arrays -> one top-level field; leaf -> dotted path.
function plan(data, target) {
  const t = tokens(target.path);
  if (t.includes("[]")) {
    const r = rw(data, t, 0);
    return r.n ? { n: r.n, update: { [t[0]]: r.v[t[0]] } } : { n: 0 };
  }
  const r = rw(data, t, 0);
  return r.n ? { n: r.n, update: { [target.path]: NEW_NAME } } : { n: 0 };
}
const labelOf = (x) => (x.sub ? x.col + "/*/" + x.sub : x.col) + "." + x.path;

function getAdmin() {
  if (!admin.apps.length) {
    const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({ credential: admin.credential.cert(sa) });
  }
  return admin;
}

const json = (statusCode, obj) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(obj),
});

const handler = async function (event) {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }
  const { idToken } = body;
  const apply = body.apply === true;
  if (!idToken) return json(400, { error: "idToken is required" });

  const app = getAdmin();
  let caller;
  try {
    caller = await app.auth().verifyIdToken(idToken);
  } catch {
    return json(401, { error: "Could not verify caller identity — sign in again and retry." });
  }
  // Never from an owner's act-as session (netlify/lib/actas-core.js).
  { const blocked = actas.actAsRefusal(caller); if (blocked) return json(blocked.status, { error: blocked.error }); }
  const callerEmail = String(caller.email || "").toLowerCase();
  if (!ALLOWED_EMAILS.includes(callerEmail) && !(await byRecords(app, caller, "own"))) {
    return json(403, { error: "Only the owners can run this." });
  }

  const db = app.firestore();
  const started = Date.now();
  const budget = Math.max(1000, Math.min(BUDGET_MS, Number(body.budgetMs) || BUDGET_MS));
  const page = Math.max(1, Math.min(PAGE, Number(body.pageSize) || PAGE));
  let progressed = false; // a call always finishes at least one page, so a slow start still advances the cursor
  const timeUp = () => progressed && Date.now() - started >= budget;
  const docId = () => app.firestore.FieldPath.documentId();

  // The cursor is the caller's own previous response; trust only its shape.
  const c0 = body.cursor && typeof body.cursor === "object" ? body.cursor : {};
  const st = {
    i: Number.isInteger(c0.i) && c0.i >= 0 && c0.i <= TARGETS.length ? c0.i : 0,
    after: typeof c0.after === "string" && c0.after ? c0.after : null,
    profileDone: c0.profileDone === true,
    counts: {}, failed: [],
  };
  if (c0.counts && typeof c0.counts === "object") {
    Object.keys(c0.counts).forEach((k) => { if (Number.isFinite(c0.counts[k])) st.counts[k] = c0.counts[k]; });
  }
  if (Array.isArray(c0.failed)) st.failed = c0.failed.filter((f) => f && typeof f.target === "string").slice(0, 50);
  const delta = {}; // this call only
  const bump = (label, n) => {
    st.counts[label] = (st.counts[label] || 0) + n;
    delta[label] = (delta[label] || 0) + n;
  };

  async function handle(ref, data, target) {
    const label = labelOf(target);
    const p0 = plan(data, target);
    if (!p0.n) return;
    if (!apply) return bump(label, p0.n);
    let done = 0;
    await db.runTransaction(async (tx) => {
      done = 0;
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const p = plan(snap.data() || {}, target); // re-planned on the doc as it is NOW
      if (!p.n) return;
      tx.update(ref, p.update);
      done = p.n;
    });
    if (done) bump(label, done);
  }

  // One page of candidates for a target, as [{ref, data, key}], plus the page's last parent/doc id.
  async function fetchPage(target, after) {
    let q = db.collection(target.col);
    if (!target.sub && !target.path.includes("[") ) q = q.where(target.path, "==", OLD_NAME);
    q = q.orderBy(docId());
    if (after) q = q.startAfter(after);
    const snap = await q.limit(page).get();
    return { size: snap.docs.length, last: snap.docs.length ? snap.docs[snap.docs.length - 1].id : null, docs: snap.docs };
  }

  let more = false;
  specs: while (st.i < TARGETS.length) {
    const target = TARGETS[st.i];
    try {
      for (;;) {
        if (timeUp()) { more = true; break specs; }
        const pg = await fetchPage(target, st.after);
        progressed = true;
        for (let k = 0; k < pg.docs.length; k += CHUNK) {
          if (timeUp()) { more = true; break specs; }
          const chunk = pg.docs.slice(k, k + CHUNK);
          if (target.sub) {
            await Promise.all(chunk.map(async (parent) => {
              const kids = await db.collection(target.col).doc(parent.id).collection(target.sub)
                .where(target.path, "==", OLD_NAME).get();
              for (const kid of kids.docs) await handle(kid.ref, kid.data() || {}, target);
            }));
          } else {
            await Promise.all(chunk.map((d) => handle(d.ref, d.data() || {}, target)));
          }
          st.after = chunk[chunk.length - 1].id;
        }
        if (pg.size < page) break;
      }
    } catch (e) {
      st.failed.push({ target: labelOf(target), error: e.message || "failed" });
    }
    st.i += 1;
    st.after = null;
  }

  // The profile of the uzaib login, found by its email -> uid. Once.
  let profile = st.profileDone ? "done-earlier" : more ? "pending" : "not-found";
  if (!more && !st.profileDone) {
    try {
      const user = await app.auth().getUserByEmail(KASHIF_EMAIL);
      const ref = db.collection("user_profiles").doc(user.uid);
      const snap = await ref.get();
      if (snap.exists && (snap.data() || {}).displayName === OLD_NAME) {
        profile = "needs-rename";
        bump("user_profiles.displayName", 1);
        if (apply) {
          await ref.update({ displayName: NEW_NAME, updatedAt: Date.now() });
          profile = "renamed";
        }
      } else {
        st.counts["user_profiles.displayName"] = st.counts["user_profiles.displayName"] || 0;
        profile = snap.exists ? "already-ok" : "no-profile";
      }
      st.profileDone = true;
    } catch (e) {
      st.failed.push({ target: "user_profiles.displayName", error: e.message || "failed" });
    }
  }

  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const total = sum(st.counts);
  const wrote = sum(delta);
  if (apply && wrote > 0) {
    try {
      const who = callerEmail.split("@")[0];
      await db.collection("activity").add({
        user: who.charAt(0).toUpperCase() + who.slice(1),
        u: who,
        role: "owner",
        action: "Display name migration",
        detail: `${OLD_NAME} -> ${NEW_NAME}: ${wrote} value(s) rewritten this call ${JSON.stringify(delta)}`,
        ts: Date.now(),
        date: new Date().toLocaleDateString("en-GB"),
      });
    } catch (e) {
      st.failed.push({ target: "activity.log", error: e.message || "failed" });
    }
  }

  const cursor = more ? { i: st.i, after: st.after, profileDone: st.profileDone, counts: st.counts, failed: st.failed } : null;
  return json(200, {
    success: st.failed.length === 0, dryRun: !apply, more, cursor,
    counts: st.counts, total, wroteThisCall: wrote, profile, failed: st.failed,
  });
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

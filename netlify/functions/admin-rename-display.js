// ── Rename a stored DISPLAY name: "Uzaib" -> "Kashif" ────────────────────
// The login `uzaib` (uzaib@groovy.op) now belongs to Kashif, the cutting
// incharge. The login name, email and uid are NOT touched here (firestore.rules
// compares the lowercase string 'uzaib'). Only fields that hold the person's
// DISPLAY name, written from session.name by the app, and equal to exactly
// "Uzaib", are rewritten.
//
// DRY RUN by default: returns counts per collection/field and writes nothing.
// Send {apply:true} to write. Idempotent: a second run finds nothing.
// Same gate as admin-reset-password.js: the caller's ID token is verified here,
// server side; only afnan and ammar. Admin SDK from FIREBASE_SERVICE_ACCOUNT.
//
// NOT covered (nested in arrays or subcollections, cannot be matched by an
// equality query): fabric roll consumptionLog[].by, comments[].by, bug reports,
// notes/boards updatedByName, po_drafts/*/history byName. They stay as written.
const admin = require("firebase-admin");

const ALLOWED_EMAILS = ["afnan@groovy.op", "ammar@groovy.op"];
const KASHIF_EMAIL = "uzaib@groovy.op"; // the login that kept its old name
const OLD_NAME = "Uzaib";
const NEW_NAME = "Kashif";
const BATCH_SIZE = 400;

// [collection, field path]. Each is a display name written from session.name.
const TARGETS = [
  ["activity", "user"],                  // logActivity: {user: session.name, u: session.u}
  ["pos", "cutBy"],                      // markCuttingDone (js/pos.js)
  ["pos", "stages.cutting.doneBy"],      // same write
  ["po_qc_recon", "cutLock.cutBy"],      // copied from pos.cutBy by the QC lock
  ["gatepasses", "name"],                // gate pass / fabric issue: name + issuer
  ["gatepasses", "issuer"],
  ["po_drafts", "createdByName"],        // Kashif creates the PO drafts
];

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

exports.handler = async function (event) {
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
  const callerEmail = String(caller.email || "").toLowerCase();
  if (!ALLOWED_EMAILS.includes(callerEmail)) {
    return json(403, { error: "Only the owners can run this." });
  }

  const db = app.firestore();
  const counts = {};
  const failed = [];

  async function rewrite(label, docs, field) {
    counts[label] = docs.length;
    if (!apply || !docs.length) return;
    for (let i = 0; i < docs.length; i += BATCH_SIZE) {
      const batch = db.batch();
      docs.slice(i, i + BATCH_SIZE).forEach((d) => batch.update(d.ref, { [field]: NEW_NAME }));
      await batch.commit();
    }
  }

  for (const [col, field] of TARGETS) {
    try {
      const snap = await db.collection(col).where(field, "==", OLD_NAME).get();
      await rewrite(col + "." + field, snap.docs, field);
    } catch (e) {
      failed.push({ target: col + "." + field, error: e.message || "failed" });
    }
  }

  // The profile of the uzaib login, found by its email -> uid.
  let profile = "not-found";
  try {
    const user = await app.auth().getUserByEmail(KASHIF_EMAIL);
    const ref = db.collection("user_profiles").doc(user.uid);
    const snap = await ref.get();
    if (snap.exists && (snap.data() || {}).displayName === OLD_NAME) {
      counts["user_profiles.displayName"] = 1;
      profile = "needs-rename";
      if (apply) {
        await ref.update({ displayName: NEW_NAME, updatedAt: Date.now() });
        profile = "renamed";
      }
    } else {
      counts["user_profiles.displayName"] = 0;
      profile = snap.exists ? "already-ok" : "no-profile";
    }
  } catch (e) {
    failed.push({ target: "user_profiles.displayName", error: e.message || "failed" });
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (apply && total > 0) {
    try {
      const who = callerEmail.split("@")[0];
      await db.collection("activity").add({
        user: who.charAt(0).toUpperCase() + who.slice(1),
        u: who,
        role: "owner",
        action: "Display name migration",
        detail: `${OLD_NAME} -> ${NEW_NAME}: ${total} field(s) rewritten ${JSON.stringify(counts)}`,
        ts: Date.now(),
        date: new Date().toLocaleDateString("en-GB"),
      });
    } catch (e) {
      failed.push({ target: "activity.log", error: e.message || "failed" });
    }
  }

  return json(200, { success: failed.length === 0, dryRun: !apply, counts, total, profile, failed });
};

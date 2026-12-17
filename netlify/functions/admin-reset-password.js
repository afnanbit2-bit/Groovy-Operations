// ── Owner password reset ─────────────────────────────────────────────────
// The Firebase Console can only email a reset link, and every @groovy.op
// address is fake — so an owner has no way to help a locked-out teammate.
// This gives Afnan/Ammar a direct path: verify the CALLER is really an
// owner (their own Firebase ID token, checked server-side — never trust a
// client-asserted role), then use the Admin SDK to set the TARGET user's
// password directly. Admin SDK writes bypass Firestore/Auth rules by
// design, which is exactly why this only runs server-side, gated here.
const admin = require("firebase-admin");

const OWNER_EMAILS = ["afnan@groovy.op", "ammar@groovy.op"]; // mirrors firestore.rules isOwner()

// Sept 2026: Afnan asked for Mustafa to be able to reset other employees'
// passwords too — but explicitly NOT his or Ammar's. Scoped by EMAIL, not
// by role: Arfat holds the same `manager` role in USER_DEFS and gets none
// of this, same as every other Sept 2026 grant (isMustafa() in
// firestore.rules, _canManageLoans/_fabCanDelete in the client).
//
// This list is the REAL boundary. js/profile.js hides the button, but the
// button is not what protects anything — this check is, because it runs on
// the caller's own verified ID token where the client cannot reach it.
const RESET_ADMIN_EMAILS = ["mustafa@groovy.op"];
// Only an owner may reset an owner.
const PROTECTED_EMAILS = OWNER_EMAILS;

// ── New-password policy: a copy of window.authCheckNewPassword in js/auth.js.
// Self-contained on purpose (this function is bundled alone). tests/auth-password-policy.test.js
// holds both copies to one table of cases; change both together.
function checkNewPassword(password, ctx) {
  const p=typeof password==='string'?password:'';
  const c=ctx||{};
  if(p.length<12)return'Use at least 12 characters.';
  const low=p.toLowerCase();
  const BAD=['password1234','password12345','passw0rd1234','123456789012','1234567890123','12345678901234','111111111111','000000000000','qwertyuiop12','qwertyuiopas','qwertyuiop123','qwertyuiopasdf','asdfghjkl123','asdfghjklqwe','zxcvbnm12345','1q2w3e4r5t6y','1qaz2wsx3edc','qazwsxedcrfv','abcdefghijkl','abcdefg12345','abc123abc123','iloveyou1234','letmein12345','welcome12345','administrator','adminadmin12','admin1234567','changeme1234','trustno1trustno1','monkey123456','dragon123456','football1234','baseball1234','master123456','sunshine1234','princess1234','whatever1234','shadow123456','superman1234','pakistan1234','pakistan12345','karachi12345','lahore123456','islamabad123','bismillah1234','allahuakbar12','muhammad1234','groovy123456','groovy1234567','groovyops1234','groovyops12345','groovy@123456','groovy#123456','groovyoperations'];
  if(BAD.some(b=>low.indexOf(b)>=0))return'That password is too common. Pick something less guessable.';
  if(/^groovy\d*$/.test(low.replace(/[^a-z0-9]/g,'')))return'Do not use the company name with numbers.';
  const squeeze=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const flat=squeeze(p);
  const un=squeeze(c.username),nm=squeeze(c.name);
  if(un.length>=3&&flat.indexOf(un)>=0)return'Do not include your username in the password.';
  if(nm.length>=3&&flat.indexOf(nm)>=0)return'Do not include your name in the password.';
  if(/^(.)\1+$/.test(p))return'Do not repeat one character.';
  // a short unit (1 to 3 characters) repeated across the whole password
  for(let n=2;n<=3;n++){if(p.length%n===0&&p===p.slice(0,n).repeat(p.length/n))return'Do not repeat a short pattern.';}
  // simple sequences: every step is +1 (or every step is -1), digits wrap 9 to 0
  const stepOf=(a,b)=>{
    const da=/\d/.test(a),db=/\d/.test(b);
    if(da&&db){const d=(b.charCodeAt(0)-a.charCodeAt(0)+10)%10;return d===1?1:(d===9?-1:0);}
    if(!da&&!db){const d=b.toLowerCase().charCodeAt(0)-a.toLowerCase().charCodeAt(0);return d===1||d===-1?d:0;}
    return 0;
  };
  const s0=stepOf(p[0],p[1]);
  if(s0!==0){let seq=true;for(let i=1;i<p.length-1;i++){if(stepOf(p[i],p[i+1])!==s0){seq=false;break;}}if(seq)return'Do not use a simple sequence like 123456 or abcdef.';}
  return null;
}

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

  const { idToken, targetEmail, newPassword } = body;
  if (!idToken || !targetEmail || !newPassword) {
    return json(400, { error: "idToken, targetEmail and newPassword are all required" });
  }
  if (typeof newPassword !== "string" || newPassword.length < 12) {
    return json(400, { error: "newPassword must be at least 12 characters" });
  }
  if (typeof targetEmail !== "string" || !targetEmail.endsWith("@groovy.op")) {
    return json(400, { error: "targetEmail must be a groovy.op account" });
  }

  const policyErr = checkNewPassword(newPassword, {
    username: String(targetEmail).split("@")[0],
    name: typeof body.targetName === "string" ? body.targetName : "",
  });
  if (policyErr) return json(400, { error: policyErr });

  const app = getAdmin();
  let caller;
  try {
    caller = await app.auth().verifyIdToken(idToken);
  } catch {
    return json(401, { error: "Could not verify caller identity — sign in again and retry." });
  }
  const callerEmail = String(caller.email || "").toLowerCase();
  const target = String(targetEmail).toLowerCase();
  const callerIsOwner = OWNER_EMAILS.includes(callerEmail);
  const callerIsResetAdmin = RESET_ADMIN_EMAILS.includes(callerEmail);
  if (!callerIsOwner && !callerIsResetAdmin) {
    return json(403, { error: "You are not allowed to reset another user's password." });
  }
  if (!callerIsOwner && PROTECTED_EMAILS.includes(target)) {
    return json(403, { error: "Only an owner can reset an owner's password." });
  }

  try {
    const targetUser = await app.auth().getUserByEmail(target);
    await app.auth().updateUser(targetUser.uid, { password: newPassword });
    return json(200, { success: true });
  } catch (e) {
    if (e.code === "auth/user-not-found") return json(404, { error: "No account with that email." });
    return json(500, { error: "Reset failed: " + (e.message || "unknown error") });
  }
};

exports.checkNewPassword = checkNewPassword;

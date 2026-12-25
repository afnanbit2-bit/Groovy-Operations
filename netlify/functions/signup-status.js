// ── signup-status: is employee sign-up open? (Dec 2026) ──────────────────
// PUBLIC GET, no auth, no body, no personal data. Answers {open:true|false}
// from the same environment switch (SIGNUP_ENABLED) that signup-request and
// signup-activate enforce, so the login screen can hide the two sign-up links.
// The server stays the authority: this only tells the page what to show.
'use strict';
const srv = require('../lib/signup-server.js');

const handler = async function (event) {
  if (event.httpMethod !== 'GET') return srv.json(405, { ok: false, error: 'GET only' });
  return srv.json(200, { open: srv.signupEnabled() });
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

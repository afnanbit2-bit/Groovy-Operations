/* bridge-ping: read-only connection proof: ONE citiesapi call, answers only counts and key names, never values or secrets.
 * Sync function. Caller's Firebase ID token is verified server side, owner act-as sessions are refused, then the
 * allow-list in netlify/lib/bridge-core.js applies (plus the QA account claude@groovy.op, for ping only). See docs/claude/bridge-courier.md. */
const core = require("../lib/bridge-core.js");

const handler = async function (event) {
  return core.http("ping", event);
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

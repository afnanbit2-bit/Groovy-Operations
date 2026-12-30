/* bridge-charges: read-only shipping charges of one parcel (chargesapi), kept on the parcel doc.
 * Sync function. Caller's Firebase ID token is verified server side, owner act-as sessions are refused, then the
 * allow-list in netlify/lib/bridge-core.js applies. See docs/claude/bridge-courier.md. */
const core = require("../lib/bridge-core.js");

const handler = async function (event) {
  return core.http("charges", event);
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

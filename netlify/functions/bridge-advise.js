/* bridge-advise: shipper advice for one parcel: re-attempt (request_type 1) or return (2). A WRITE to the courier: stand-in unless BRIDGE_BOOKING_LIVE=live.
 * Sync function. Caller's Firebase ID token is verified server side, owner act-as sessions are refused, then the
 * allow-list in netlify/lib/bridge-core.js applies. See docs/claude/bridge-courier.md. */
const core = require("../lib/bridge-core.js");

const handler = async function (event) {
  return core.http("advise", event);
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

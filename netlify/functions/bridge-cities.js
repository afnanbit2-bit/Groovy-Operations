/* bridge-cities: list Bridge cities (read list).
 * Sync function. Caller's Firebase ID token is verified server side, owner act-as sessions are refused, then the
 * allow-list in netlify/lib/bridge-core.js applies. Stand-in unless BRIDGE_BOOKING_LIVE=live. See docs/claude/bridge-courier.md. */
const core = require("../lib/bridge-core.js");

const handler = async function (event) {
  return core.http("cities", event);
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

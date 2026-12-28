/* bridge-book: book one parcel for one Shopify order (allow-list: afnan, ammar, mustafa, umair, sami).
 * Sync function. Caller's Firebase ID token is verified server side, owner act-as sessions are refused, then the
 * allow-list in netlify/lib/bridge-core.js applies. Stand-in unless BRIDGE_BOOKING_LIVE=live. See docs/claude/bridge-courier.md. */
const core = require("../lib/bridge-core.js");

const handler = async function (event) {
  return core.http("book", event);
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

/* bridge-webhook: receives Bridge's "shipment updates" webhook (Bridge Profile > Webhook URL).
 * NOT behind a Firebase sign-in (Bridge cannot sign in): the URL carries a secret path segment checked against BRIDGE_WEBHOOK_SECRET in constant time.
 * Wrong or missing secret, or no secret configured = bare 404. POST only, 64 KB cap. The payload is never trusted: only tracking numbers are taken
 * from it, each status is re-read from Bridge's tracking API. Writes only when BRIDGE_SYNC_WRITE=live. See docs/claude/bridge-courier.md. */
const core = require("../lib/bridge-core.js");

const handler = async function (event) {
  return core.webhookHttp(event);
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

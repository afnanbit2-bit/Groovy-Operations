/* shopify-sync-night-background — SCHEDULED daily 19:50 UTC = 00:50 PKT (netlify.toml): the night job of the Shopify live sync
 * (year records, OTHER, pace). Does nothing at all unless env SX_RUN is "1". See docs/claude/shopify-live-sync.md.
 */
"use strict";
const sync = require("../lib/sx-sync.js");

const handler = async function () {
  if (process.env.SX_RUN === "1") await sync.live("shopify-sync night", sync.night);
  return { statusCode: 200 };
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

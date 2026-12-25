/* shopify-sync-night-background — SCHEDULED every hour at :50 (netlify.toml): the night job of the Shopify live sync (year records, OTHER,
 * pace), due at 00:50 PKT. When tonight's is done it returns after 2 reads; a call that was skipped or failed is made good an hour later.
 * After it the names job, in its own live() call with its own error record: whatever happens there cannot touch the night job. Does nothing at all unless env SX_RUN is "1". See docs/claude/shopify-live-sync.md.
 */
"use strict";
const sync = require("../lib/sx-sync.js");

const handler = async function () {
  if (process.env.SX_RUN === "1") {
    const r = await sync.live("shopify-sync night", sync.night);
    // names of the sizes: once a night, so not in the hours that find the night job done
    if (!(r && r.skipped)) await sync.live("shopify-sync names", (env) => require("../lib/sx-catalog.js").names(env), "shopify_sync_meta/names_err");
  }
  return { statusCode: 200 };
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

/* shopify-sync-background — SCHEDULED every 15 minutes (netlify.toml): the Shopify live sync, hidden beside the old jobs.
 * One switch, env SX_RUN: "1" = the real run, "probe" = the limits check (once a day), anything else = return at once,
 * before Shopify or Firestore is touched. Rules and records: docs/claude/shopify-live-sync.md. Background function (15-min budget).
 */
"use strict";
const sync = require("../lib/sx-sync.js");
const { probe, PROBE } = require("../lib/sx-probe.js");

const handler = async function () {
  if (process.env.SX_RUN === "1") await sync.live("shopify-sync", sync.run);
  else if (process.env.SX_RUN === "probe") await sync.live("shopify-sync probe", probe, PROBE);
  return { statusCode: 200 };
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

// Hub phone alerts: after a message is written, the browser asks this to push "New message in <group>" (never the text) to the members' phones.
// Logic and reasons: netlify/lib/hub-notify-core.js. Built but off until the owners finish the live steps in NOTES.md.
'use strict';
const lib = require('../lib/ma-server.js');
const core = require('../lib/hub-notify-core.js');

async function run(event, nowMs) {
  if (!event || event.httpMethod !== 'POST') return lib.fail(405, 'method', 'POST only.', { Allow: 'POST' });
  const boot = lib.startAdmin('hub-notify');
  if (boot.error) return boot.error;
  return core.handle(event, core.pushDeps(boot.app), nowMs);
}

const handler = async function (event) { return run(event, Date.now()); };
exports._run = run;

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

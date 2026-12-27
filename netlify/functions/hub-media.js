// Hub chat photos and files, private: sign an upload, and give a short-lived link to look. The logic and its reasons are in netlify/lib/hub-media-core.js.
'use strict';
const lib = require('../lib/ma-server.js');
const core = require('../lib/hub-media-core.js');
const S = require('../lib/hub-server.js');

async function run(event, nowMs) {
  if (!event || event.httpMethod !== 'POST') return lib.fail(405, 'method', 'POST only.', { Allow: 'POST' });
  const boot = lib.startAdmin('hub-media');
  if (boot.error) return boot.error;
  return core.handle(event, S.realDeps(boot.app), nowMs);
}

const handler = async function (event) { return run(event, Date.now()); };
exports._run = run;

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);

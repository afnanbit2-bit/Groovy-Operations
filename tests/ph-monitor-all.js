'use strict';
// TEST-ONLY helper (not served, not part of the app). Production Ops monitors new-style POs only (phIsMonitored: flow === 2).
// Most Production Ops suites are about something else (a tile, a dialog, a QC rule) and were written with legacy-shaped PO fixtures
// (no `flow` key). Rather than add `flow:2` to hundreds of fixture rows, those suites load the app through this helper, which loads
// it normally and then rebinds the ONE predicate to "every PO counts" INSIDE THE TEST CONTEXT ONLY. The production file has no such
// hook. The suite that holds the real rule (tests/ph-monitor-new-only.test.js) does NOT use this helper and loads the app as shipped.
function loadApp(harness, opts) {
  const a = harness.loadApp(opts);
  try { a.run("if(typeof phIsMonitored==='function'){phIsMonitored=function(po){return true;};}"); } catch (e) { /* a suite without ph-core */ }
  return a;
}
module.exports = { loadApp };

/* ───────────────────────────────────────────────────────────
   firestore.rules size guard (18 Dec 2026). The owner found that the Firebase
   Console refuses to save a ruleset over 262,144 bytes (the owner's finding;
   not confirmed by Firebase). The repo file was 269,482 bytes (about 40 % of
   it comments) and could not be published as it stands, so its comments were
   trimmed to 229,695 bytes. This fails the build well before the limit so the
   file stays publishable straight from the repo; the headroom is for code.
   ───────────────────────────────────────────────────────────  */
'use strict';
const fs=require('fs');
const path=require('path');
const {suite}=require('./harness');
const LIMIT=262144,BUDGET=245000;
module.exports=async function(){
  const s=suite('rules-size');
  const bytes=fs.statSync(path.join(__dirname,'..','firestore.rules')).size;
  s.ok('firestore.rules is '+bytes+' bytes, over the '+BUDGET+' byte budget. The Firebase Console refuses a ruleset over '+LIMIT+' bytes '+
    '(the owner\'s finding, unconfirmed by Firebase), so the file must stay publishable as it is: trim COMMENTS (collapse long design narratives, '+
    'point at docs/claude/*.md) before adding code. See docs/claude/rules-and-credentials.md, "Size limit".',bytes<=BUDGET);
  return s;
};

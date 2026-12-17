/* Gate Pass Phase 9 ("Publish B"): the RULES text for gatepasses / returns / gatepass_edit_requests, held against the app's lists.
   Plain node. The behaviour of the rules is proved in the real emulator (tests/rules-emulator-gatepass.js + -b.js, not run in CI);
   this suite is what CI can hold: who the rules name must equal who the app names, the old open rule must not come back, and every
   key the app's pass builders write must be writable. Fake data only. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const same=(a,b)=>J(a.slice().sort())===J(b.slice().sort());
const ems=src=>src.split(',').map(x=>x.trim().replace(/['@]|groovy\.op/g,'')).filter(Boolean);

module.exports=function(){
  const s=suite('gp-rules-lists');
  const rules=read('firestore.rules');
  const edit=read('js/gp-edit.js'),gp=read('js/gatepass.js'),core=read('js/gp-core.js');
  const arr=(src,name)=>{const m=new RegExp('const '+name+'\\s*=\\s*\\[([^\\]]*)\\]').exec(src);return m?ems(m[1]):null;};

  s.section('the people the rules name are the people the app names');
  const gm=(/function isGpManager\(\) \{ return signedIn\(\) && userEmail\(\) in \[([^\]]*)\]/.exec(rules)||[])[1];
  const owners=(/function isOwner\(\) \{\s*return signedIn\(\) && userEmail\(\) in \[([^\]]*)\]/.exec(rules)||[])[1];
  s.ok('isGpManager() = GPE_MANAGE (js/gp-edit.js) = GP_MANAGE_USERS (js/gatepass.js) = GPC_PARTY_USERS (js/gp-core.js)',!!gm&&same(ems(gm),arr(edit,'GPE_MANAGE'))&&same(ems(gm),arr(gp,'GP_MANAGE_USERS'))&&same(ems(gm),arr(core,'GPC_PARTY_USERS')));
  s.ok('isOwner() = GPE_OWNERS',!!owners&&same(ems(owners),arr(edit,'GPE_OWNERS')));
  s.ok('the four managers are abbas, afnan, ammar, mustafa and Arfat is in none of the lists',same(ems(gm),['abbas','afnan','ammar','mustafa'])&&!/arfat/.test(gm));
  s.ok('the settings people are afnan, ammar, mustafa (isGpSettings = owners + Mustafa)',/function isGpSettings\(\) \{ return isOwner\(\) \|\| isMustafa\(\); \}/.test(rules)&&same(arr(core,'GPC_SETTINGS_USERS'),['afnan','ammar','mustafa']));

  s.section('the open rule is gone, and each collection has its own create / update / delete');
  const blk=(name)=>{const m=new RegExp('match /'+name+'/\\{doc\\} \\{[\\s\\S]*?\\n    \\}').exec(rules);return m?m[0]:'';};
  for(const c of ['gatepasses','returns','gatepass_edit_requests']){
    const b=blk(c);
    s.ok(c+': no "allow write: if signedIn()" any more',!!b&&!/allow write:/.test(b));
    s.ok(c+': create, update and delete are each their own rule',/allow create:/.test(b)&&/allow update:/.test(b)&&/allow delete:/.test(b));
    s.ok(c+': the read rule is unchanged (QA reads, any signed-in user reads)',/allow read: if isQaRead\(\) \|\| signedIn\(\);/.test(b));
  }
  s.ok('returns are never deleted',/match \/returns\/\{doc\} \{[\s\S]*?allow delete: if false;/.test(rules));
  // 17 Dec 2026, a deliberate change: counters is still written by every signed-in module (any role mints numbers through it), but only the one document `main`, never deleted and never wound back (tests/rules-emulator-store-hardening.js).
  s.ok('counters stays writable by every signed-in module (every module mints numbers through it) but only `main`, never deleted, no known counter wound back',/match \/counters\/\{doc\} \{\s*allow read:\s+if isQaRead\(\) \|\| signedIn\(\);\s*allow create: if signedIn\(\) && doc == 'main';\s*allow update: if signedIn\(\) && doc == 'main' && ctrNoRegress\(\);\s*allow delete: if false;/.test(rules));

  s.section('every key the app writes is writable');
  const allowed=new Set(((/function gpPassCreateKeys\(\) \{\s*return \[([\s\S]*?)\];/.exec(rules)||[])[1]||'').match(/'([A-Za-z0-9_]+)'/g).map(x=>x.slice(1,-1)));
  s.ok('the create list is not empty and carries the Stage 7 optional fields',allowed.size>40&&['qtyUnit','tripId','partyId','vehicleNo','carrierName','receiverName','notes','issuerU'].every(k=>allowed.has(k)));
  const topKeys=src=>{const out=[];let depth=0,cur='',q='';for(const c of src){if(q){cur+=c;if(c===q)q='';continue;}if(c==="'"||c==='"'||c==='`'){q=c;cur+=c;continue;}
    if('([{'.includes(c))depth++;if(')]}'.includes(c))depth--;if(c===','&&depth===0){out.push(cur);cur='';}else cur+=c;}if(cur.trim())out.push(cur);
    return out.map(p=>p.trim()).filter(p=>p&&!p.startsWith('...')).map(p=>(/^([A-Za-z_][A-Za-z0-9_]*)\s*(:|$)/.exec(p)||[])[1]).filter(Boolean);};
  const fab=topKeys((/const buildPass=\(n,gpId\)=>\(\{([\s\S]*?)\}\);\n/.exec(read('js/fabric.js'))||[])[1]||'');
  const base=topKeys((/const baseFields=\{([\s\S]*?)\};\n/.exec(gp)||[])[1]||'');
  s.ok('the two builders were read (fabric issue and the outward form)',fab.length>30&&base.length>8);
  s.ok('every key of the fabric issue literal is in the create list: '+fab.filter(k=>!allowed.has(k)).join(','),fab.every(k=>allowed.has(k)));
  s.ok('every key of the outward form literal is in the create list: '+base.filter(k=>!allowed.has(k)).join(','),base.every(k=>allowed.has(k)));
  const upd=new Set(Array.from(allowed).concat(((/function gpPassUpdateKeys\(\) \{\s*return gpPassCreateKeys\(\)\.concat\(\[([\s\S]*?)\]\);/.exec(rules)||[])[1]||'').match(/'([A-Za-z0-9_]+)'/g).map(x=>x.slice(1,-1))));
  // the keys the Stage 1 / 3 / 4 writers put in a pass PATCH
  const patchKeys=['expectReturn','trackedAt','trackedBy','trackedByName','closedAt','closedBy','closedByName','closeReason','closedShort','returnStatus','reopenedAt','reopenedBy','reopenedByName','reopenReason','log','rev','returnedQty','voided','cashLedgerId','editedAt','editedBy','regIncomplete','regLabels','items','assetItems','totalUnits','totalBundles','expectedBack','article','spec','dest','date','time','name','purpose','notes','gateOut','photos'];
  s.ok('every key the manage / edit / return / void writers patch is allowed in an update: '+patchKeys.filter(k=>!upd.has(k)).join(','),patchKeys.every(k=>upd.has(k)));
  s.ok('the identity and stock keys are protected from a manager update',/!aff\.hasAny\(\['id','ts','gpType','sale','rollCodes','fabrics','inventoryKey'\]\)/.test(rules));
  s.ok('gp_settings allows exactly the four Stage 10 booleans, by the same people as before',['extraQr','extraGateOut','extraPhotos','extraBarcode'].every(k=>new RegExp("'"+k+"'").test(rules)&&new RegExp("!\\('"+k+"' in d\\) \\|\\| d\\."+k+" is bool").test(rules))&&/allow update: if isGpSettings\(\) && doc == 'main'/.test(rules));

  s.section('the return is bound to its pass through the counter');
  s.ok('the return id is read from counters/main AFTER the commit and formatted like _gpRetIdFor',/function gpRetIdAfter\(\)[\s\S]*?counters\/main\)\.data\.returns[\s\S]*?'RET-' \+ \(n < 10 \? '00' : \(n < 100 \? '0' : ''\)\) \+ string\(n\)/.test(rules)&&/function _gpRetIdFor\(n\)\{return'RET-'\+String\(n\)\.padStart\(3,'0'\);\}/.test(gp));
  s.ok('the extras are gated by gp_settings (flag absent = off) in the rules',/function gpExtraOn\(k\)[\s\S]*?exists\(p\) && get\(p\)\.data\.get\(k, false\) == true/.test(rules)&&/gpExtraOn\('extraGateOut'\)/.test(rules)&&/gpExtraOn\('extraPhotos'\)/.test(rules));
  return s;
};

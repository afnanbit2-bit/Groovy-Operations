/* Project Denim v2 phase 7 (Dec 2026): line comments and the team chat, js/pdv2-chat.js, over the Stage 2 harness.
   Held: message validation (trim, 1..2000, whitespace-only refused, the exact seven rules fields), the hide event (owners only, a real message id), target keys (type prefix, sanitised, capped, unknown type refused),
   folding (oldest first, hidden marked, stray rows dropped), unread logic (own and hidden messages never count, only newer than lastSeen), Karachi timestamps, the role stub, the wiring (script tag, precache, a button on
   parcel / statement / payment / proposal rows, the chat button), the listener rule (onSnapshot only inside the chat sheet, unsubscribed by the sheet's onClose), no innerHTML of user text, and the rules text
   (append-only, no update/delete, roles derived from the email, hide by owners, the field lists equal PDV2CH_FIELDS).
   NOT proved: real Firestore, the rules in the emulator (tests/rules-emulator-denim.js, by hand), the Babar login (Phase 6), real screens (Playwright shots). */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/pdv2-chat.js'),RULES=read('firestore.rules');
const J=JSON.stringify;
function rulesBlock(name){const i=RULES.indexOf('match /'+name+'/'),j=RULES.indexOf('// END '+name,i);return RULES.slice(i,j);}
function quiet(f){return f.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');}
function listIn(txt,re){const m=re.exec(txt);return m?m[1].split(',').map(x=>x.trim().replace(/'/g,'')):null;}

async function checks(){
  const s=suite('project-denim-chat');
  const E=P._mkEnv({view:'parcels'});E.a.ctx.requestAnimationFrame=null;
  const call=(fn,...a)=>{E.a.ctx.__a=a;const v=E.R(fn+'(...__a)');return v===undefined?null:JSON.parse(J(v));};

  s.section('message validation');
  const ID='1766000000000-ab12';
  const ok=call('pdv2chBuild','  hello\r\nthere  ','afnan','Afnan','owner',1766000000000);
  s.ok('a good message builds exactly the rules\' seven fields, trimmed, newline-normalised, kind msg, empty ref',ok.ok&&J(Object.keys(ok.doc).sort())===J(['kind','text','by','byName','role','at','ref'].sort())&&ok.doc.text==='hello\nthere'&&ok.doc.kind==='msg'&&ok.doc.ref===''&&ok.doc.at===1766000000000);
  s.ok('empty and whitespace-only are refused',!call('pdv2chBuild','','afnan','A','owner',1).ok&&!call('pdv2chBuild',' \n\t ','afnan','A','owner',1).ok);
  s.ok('2000 characters pass, 2001 are refused',call('pdv2chBuild','x'.repeat(2000),'afnan','A','owner',1).ok&&!call('pdv2chBuild','x'.repeat(2001),'afnan','A','owner',1).ok);
  s.ok('no role (a user outside the Denim team) builds nothing',!call('pdv2chBuild','hi','arfat','A','',1).ok);
  s.ok('the display name is capped at 60',call('pdv2chBuild','hi','afnan','n'.repeat(90),'owner',1).doc.byName.length===60);
  const h=call('pdv2chHideBuild',ID,'  off topic ','afnan','Afnan','owner',5);
  s.ok('hide: owners only, a real id, trimmed reason, kind hide',h.ok&&h.doc.kind==='hide'&&h.doc.ref===ID&&h.doc.text==='off topic'&&!call('pdv2chHideBuild',ID,'','mustafa','M','accounts',5).ok&&!call('pdv2chHideBuild','nope','','afnan','A','owner',5).ok&&!call('pdv2chHideBuild',ID,'x'.repeat(201),'afnan','A','owner',5).ok);
  s.ok('ids are 13 digits, a dash and four of a-z0-9 (the rules pattern)',/^[0-9]{13}-[a-z0-9]{4}$/.test(call('pdv2chId',1766000000000))&&call('pdv2chId',1766000000000,0.5)!==call('pdv2chId',1766000000000,0.1));

  s.section('target keys');
  s.ok('parcel: type prefix + CN',call('pdv2chKey','parcel','PX12345')==='parcel_PX12345');
  s.ok('statement line: parts joined, odd characters collapse to one dash',call('pdv2chKey','stmt',['6001','30','Classic Straight Leg | Raw Black'])==='stmt_6001-30-Classic-Straight-Leg-Raw-Black');
  s.ok('every key matches the rules pattern, capped at 60 id characters',/^(parcel|stmt|pay|prop)_[A-Za-z0-9-]{1,60}$/.test(call('pdv2chKey','pay','1766-ab/../x'+'y'.repeat(100)))&&call('pdv2chKey','pay','y'.repeat(100)).length===64);
  s.ok('an unknown type, an empty id and a slash-only id give no key',call('pdv2chKey','chat','x')===''&&call('pdv2chKey','parcel','')===''&&call('pdv2chKey','parcel','///')===''&&call('pdv2chKey','parcel',null)==='');

  s.section('folding, unread, time');
  const rows=[{_id:'1766000000002-bbbb',kind:'msg',text:'b',by:'ammar',byName:'Ammar',role:'owner',at:2000,ref:''},
    {_id:'1766000000001-aaaa',kind:'msg',text:'a',by:'mustafa',byName:'Mustafa',role:'accounts',at:1000,ref:''},
    {_id:'1766000000003-cccc',kind:'hide',text:'',by:'afnan',byName:'Afnan',role:'owner',at:3000,ref:'1766000000002-bbbb'},
    {_id:'x',kind:'msg',text:5,by:'q',at:1},{_id:'y',kind:'other',text:'',by:'q',at:1}];
  const f=call('pdv2chFold',rows);
  s.ok('oldest first; the hide event marks its target hidden and is not a message; stray rows are dropped',f.length===2&&f[0].text==='a'&&f[1].hidden===true&&f[1].hiddenBy==='Afnan'&&f[0].hidden===false);
  s.ok('unread counts only newer than lastSeen, never my own, never hidden',call('pdv2chUnread',f,0,'afnan')===1&&call('pdv2chUnread',f,1000,'afnan')===0&&call('pdv2chUnread',[{at:5,by:'ammar',hidden:false},{at:6,by:'afnan',hidden:false},{at:7,by:'ammar',hidden:true}],0,'afnan')===1);
  s.ok('time is Asia/Karachi: 09:05 UTC reads 14:05',/14:05/.test(call('pdv2chTime',Date.UTC(2026,11,18,9,5)))&&call('pdv2chTime','x')==='');
  s.ok('role mapping via the roles module: afnan and ammar owner, mustafa accounts, anyone else none',call('pdv2chRole','afnan')==='owner'&&call('pdv2chRole','ammar')==='owner'&&call('pdv2chRole','mustafa')==='accounts'&&call('pdv2chRole','arfat')===''&&call('pdv2chRole','')==='');

  s.section('source rules (js/pdv2-chat.js)');
  const code=quiet(SRC);
  s.ok('no innerHTML / insertAdjacentHTML / outerHTML / document.write anywhere (textContent only)',!/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(code));
  s.ok('onSnapshot appears exactly once, inside the chat sheet, and the sheet\'s close hook unsubscribes it',(code.match(/onSnapshot\(/g)||[]).length===1&&/pdv2SheetOpen\('Team chat',body,false,\(\)=>\{stop\(\)/.test(code)&&/const stop=\(\)=>\{[^}]*st\.unsub\(\)/.test(code));
  s.ok('no update or delete of a message: no updateDoc / deleteDoc, and the only writes are setDoc and one transaction',!/updateDoc\(|deleteDoc\(/.test(code)&&/runTransaction\(/.test(code));
  s.ok('no stored secrets or debug leftovers (console., debugger, TODO)',!/console\.|debugger|TODO/.test(code));
  s.ok('globals are prefixed pdv2ch / _pdv2ch / PDV2CH',(SRC.match(/^(?:async\s+)?function\s+([A-Za-z0-9_]+)/gm)||[]).every(l=>/function\s+_?pdv2ch/i.test(l))&&(SRC.match(/^(?:const|let)\s+([A-Za-z0-9_]+)/gm)||[]).every(l=>/(const|let)\s+_?(PDV2CH|pdv2ch)/i.test(l)));
  s.ok('the unread dot stores nothing on the server (no setDoc besides messages): lastSeen is localStorage',/localStorage\.setItem/.test(code)&&(code.match(/setDoc\(/g)||[]).length===2);

  s.section('wiring');
  const idx=read('index.html'),sw=read('sw.js');
  s.ok('script tag (after project-denim.js) and precache entry',/project-denim\.js[^>]*><\/script>\s*<script src="\/js\/pdv2-chat\.js[^>]*><\/script>/.test(idx)&&/'\/js\/pdv2-chat\.js'/.test(sw));
  s.ok('a comment button on parcel, statement, payment and proposal rows, and the chat button on the page',/pdv2chBtn\('parcel'/.test(read('js/project-denim.js'))&&/pdv2chBtn\('stmt'/.test(read('js/project-denim.js'))&&/pdv2chBtn\('pay'/.test(read('js/pdv2-ledger.js'))&&/pdv2chBtn\('prop'/.test(read('js/pdv2-costs.js'))&&/pdv2chFab\(\)/.test(read('js/project-denim.js')));
  const live=E.R("(function(){const b=pdv2chBtn('parcel','PX1','parcel CN PX1');return [b.getAttribute('data-key'),b.getAttribute('aria-label'),b.getAttribute('type')];})()");
  s.ok('a built comment button carries its key, an accessible name and type=button',J(live)===J(['parcel_PX1','Comments on parcel CN PX1','button']));
  s.ok('Karachi time zone is the one in use',/Asia\/Karachi/.test(SRC));

  s.section('rules text (firestore.rules)');
  const th=quiet(rulesBlock('project_denim_threads')),ch=quiet(rulesBlock('project_denim_chat')),fn=quiet(RULES.slice(RULES.indexOf('function pdchMsgOk'),RULES.indexOf('// END project_denim_threads')));
  const fields=listIn(fn,/pdchMsgOk\(d\) \{\s*return d\.keys\(\)\.hasOnly\(\[([^\]]*)\]/);
  const pf=listIn(fn,/pdchParentOk\(d, tk\) \{\s*return d\.keys\(\)\.hasOnly\(\[([^\]]*)\]/);
  const jsF=E.R('PDV2CH_FIELDS'),jsP=E.R('PDV2CH_PARENT_FIELDS');
  s.ok('message field list in the rules equals PDV2CH_FIELDS (and hasAll the same)',fields&&J(fields)===J(Array.from(jsF))&&/hasAll\(\['kind','text','by','byName','role','at','ref'\]\)/.test(fn));
  s.ok('parent field list equals PDV2CH_PARENT_FIELDS',pf&&J(pf)===J(Array.from(jsP)));
  s.ok('no message can be updated or deleted, in threads or in the chat; no parent delete',/match \/messages\/\{mid\}[\s\S]*allow update, delete: if false/.test(th)&&/allow update, delete: if false/.test(ch)&&/allow delete: if false/.test(th));
  s.ok('author is forced to the signed-in user, the role derived from the email, and createdAt checked against the server clock',/denimBy\(d\.by\)/.test(fn)&&/d\.role == \(isDenimOwner\(\) \? 'owner' : \(isDenimPartner\(\) \? 'partner' : 'accounts'\)\)/.test(fn)&&/pdrAtOk\(d\.at\)/.test(fn));
  s.ok('size limits: text 1..2000 and not blank for msg, <=200 for hide; name <=60',/d\.text\.size\(\) >= 1 && d\.text\.size\(\) <= 2000/.test(fn)&&/d\.text\.size\(\) <= 200/.test(fn)&&/d\.byName\.size\(\) <= 60/.test(fn));
  s.ok('hide is owners only, needs a real message id and that message must exist',/isDenimOwner\(\) && d\.text\.size\(\) <= 200 && d\.ref\.matches/.test(fn)&&/exists\(\/databases\/\$\(database\)\/documents\/project_denim_threads\/\$\(tk\)\/messages\//.test(th)&&/exists\(\/databases\/\$\(database\)\/documents\/project_denim_chat\//.test(ch));
  s.ok('read and create for the Denim roles only (isDenimReader; the restock role is not in it), QA may read',(th.match(/allow read: if isQaRead\(\) \|\| isDenimReader\(\)/g)||[]).length===2&&/allow read: if isQaRead\(\) \|\| isDenimReader\(\)/.test(ch)&&/allow create: if isDenimReader\(\)/.test(ch)&&!/signedIn\(\)/.test(th+ch));
  s.ok('the parent count moves by exactly one, and a message needs its parent in the same write',/count == resource\.data\.count \+ 1/.test(th)&&/count == 1/.test(th)&&/existsAfter\(\/databases\/\$\(database\)\/documents\/project_denim_threads\/\$\(tk\)\)/.test(th));
  s.ok('the thread key is type_id with the four types only',/\^\(parcel\|stmt\|pay\|prop\)_\[A-Za-z0-9-\]\{1,60\}\$/.test(th));
  return s;
}
module.exports=async function(){return checks();};

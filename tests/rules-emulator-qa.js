/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-qa.js — the QA account's fence, over EVERY path in
   firestore.rules, run in the real Firestore emulator (29 Sept 2026).

   Not a *.test.js (CI installs nothing). Run by hand:
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-qa "node tests/rules-emulator-qa.js"
   OLD_RULES_FILE=<path> picks the ruleset the regression differential
   compares against; without it, `git show origin/main:firestore.rules`.

   The decision it holds (Afnan, 29 Sept 2026): claude@groovy.op READS every
   collection and path any rule lets any role read, role-gated and
   owner-only included; a path with no match block stays denied to everyone;
   its WRITES are fenced to a short, declared list.

   THE ONE EXCEPTION is the owner's books. Master Accounts (ma_*) is afnan +
   ammar for people; the test login may look (get and list) and never write
   (part 1b, with the two owners as the control and plain staff refused). Parts 1 and 4 skip those paths — part
   4 because its baseline (main before the QA work) predates Master Accounts,
   so afnan and ammar's access to ma_* would read as a difference that is not
   the QA work; every persona's access to ma_* is tests/rules-emulator-ma.js.
   The family is defined once: OWNER_ONLY_BOOKS in tools/qa-snapshot-lib.js.

   The path list is PARSED FROM THE RULES FILE, not typed here, so a
   collection added later is in the matrix the day it is added. Four parts:
     1 READ    every path with a read rule (except ma_*, see 1b): get and list
               succeed for QA
     1b BOOKS  every ma_* path: get and list succeed for QA, QA writes and
               deletes are refused, afnan and ammar succeed (the control)
     2 NONE    a path with no match block (the credential collections, and an
               invented one) is denied to QA, and to a real owner too
     3 WRITE   junk create / update / delete is refused on every path; a
               fence-satisfying "kitchen sink" create succeeds on exactly the
               declared set
     4 DIFF    every non-QA persona gets the same answer from origin/main's
               ruleset and this one, for get / list / create / update / delete
               on every path
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const {execSync}=require('child_process');
const REPO=path.join(__dirname,'..');
const QAL=require(path.join(REPO,'tools','qa-snapshot-lib.js'));   // OWNER_ONLY_BOOKS: the one definition of ma_*
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,deleteDoc,getDocs,collection,writeBatch}=dep('firebase/firestore');

const NEW_RULES=fs.readFileSync(path.join(REPO,'firestore.rules'),'utf8');
const OLD_RULES=process.env.OLD_RULES_FILE
  ? fs.readFileSync(process.env.OLD_RULES_FILE,'utf8')
  : execSync('git show '+(process.env.BASE_REF||'5996999')+':firestore.rules',{cwd:REPO,encoding:'utf8',maxBuffer:1<<26}); // 5996999 = main before the QA-read work (origin/main moved when it was pushed)

/* ── the path list, parsed from the rules ─────────────────────────────── */
function parsePaths(rules){
  const src=rules.replace(/\/\/[^\n]*/g,'');                 // comments
  const out=[];const stack=[];let depth=0;
  const re=/match\s+(\/(?:[^\s{}]|\{[^}]*\})+)\s*\{|\{|\}|allow\s+([a-z, ]+?)\s*:/g;
  let m;
  while((m=re.exec(src))){
    if(m[1]){ depth++; stack.push({p:m[1],depth,allow:[]}); }
    else if(m[2]){ if(stack.length) m[2].split(',').forEach(k=>stack[stack.length-1].allow.push(k.trim())); }
    else if(m[0]==='{'){ depth++; }
    else { if(stack.length&&stack[stack.length-1].depth===depth){ const b=stack.pop(); out.push({segs:stack.map(s=>s.p).concat(b.p),allow:b.allow}); } depth--; }
  }
  return out.map(o=>{
    const full=o.segs.join('').replace('/databases/{database}/documents','');
    return {full,allow:o.allow};
  }).filter(o=>o.full&&o.allow.length);
}
const leaves=parsePaths(NEW_RULES);
// QA_PATHS=<regex> narrows the loops to matching paths (used to prove the matrix
// has teeth without a 10-minute run); the full run never sets it.
const SCOPE=process.env.QA_PATHS?new RegExp(process.env.QA_PATHS):null;
const inScope=l=>!SCOPE||SCOPE.test(l.full);
const hasRead=l=>l.allow.some(k=>k==='read'||k==='get'||k==='list');

// '/board_items/{id}/comments/{c}' → ['board_items','comments'] (collection names)
const colls=l=>l.full.split('/').filter(Boolean).filter(s=>!/^\{/.test(s));
const isRecursive=l=>/=\*\*/.test(l.full);
// The owner's books (Master Accounts, ma_*): the one family QA must NOT read.
const isBooks=l=>QAL.isOwnerOnlyBooks(colls(l)[0]);
const U={};
const authJs=fs.readFileSync(path.join(REPO,'js/auth.js'),'utf8');
const userDefs=[...authJs.matchAll(/\{u:'([a-z0-9_]+)',\s*email:'([^']+)'/g)].map(m=>({u:m[1],email:m[2]}));
const personas=[];
userDefs.forEach(d=>{ if(!personas.find(p=>p.u===d.u)) personas.push(d); });
personas.forEach(p=>{U[p.u]='u-'+p.u;});
const QA='claude';

// Build a concrete doc path: parents get PARENT[coll] ids, the leaf gets `leafId`.
const PARENT={board_items:'qaitem',mood_boards:'qaboard'};
function docPath(l,leafId,parentMode){
  const segs=l.full.split('/').filter(Boolean);
  const out=[];let coll=null;
  for(let i=0;i<segs.length;i++){
    const s=segs[i];
    if(/^\{/.test(s)){
      const last=i===segs.length-1;
      out.push(last?(leafId||'d1'):((parentMode&&PARENT[coll])||'d1'));
    } else { out.push(s); coll=s; }
  }
  return out.join('/');
}
const collPath=l=>docPath(l,'x').split('/').slice(0,-1).join('/');

/* ── the declared WRITE set (deliberately allowed for QA) ──────────────── */
// 1 Jan 2027: 'activity' joins it, but only for a row written as 'claude' (the audit row of the one employee edit below). employees is NOT in the set: its
// create and delete stay refused; its update is the logged detail edit, proved below and in tests/rules-emulator-qa-employee-edit.js.
const EXPECTED_QA_WRITE=[
  'activity','board_items','board_items/comments','board_items/activity',
  'board_lists','hrm_notifications','mood_boards','mood_boards/comments',
  'mood_boards/presence','mood_boards/activity','mood_boards/trash','user_profiles'
].sort();

let passed=0,failed=0;
async function check(name,fn){
  try{ await fn(); passed++; console.log('  ok   '+name); }
  catch(e){ failed++; console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n').slice(0,3).join(' | ')); }
}

// Rich seed: enough fields that a rule with row conditions has something to read.
const rich=(uid,uname)=>({uid,ownerUid:uid,adminUid:uid,authorUid:uid,byUid:uid,byU:uname,createdBy:uid,
  memberUids:[uid],assigneeUids:[uid],sharedWith:[],visibility:'shared',kind:'shared',status:'open',
  forUser:uname,forRole:'owner',title:'t',name:'n',qa:false,date:'2026-10-01',type:'organic'});

(async()=>{
  const mk=async(id,rules)=>initializeTestEnvironment({projectId:id,firestore:{rules}});
  const envN=await mk('demo-qa-new',NEW_RULES); envN._id='N';
  const envO=await mk('demo-qa-old',OLD_RULES); envO._id='O';
  // ONE Firestore client per (env, persona): a new client per operation leaks
  // a gRPC channel each and ran the first version out of heap.
  const cache=new Map();
  const ctx=(env,u)=>{
    const k=env._id+'|'+u; if(cache.has(k)) return cache.get(k);
    const db=u==='__anon'?env.unauthenticatedContext().firestore()
      :u==='__stranger'?env.authenticatedContext('u-stranger',{email:'nobody@example.com'}).firestore()
      :env.authenticatedContext(U[u],{email:u+'@groovy.op'}).firestore();
    cache.set(k,db); return db;
  };
  const raw=(env,fn)=>env.withSecurityRulesDisabled(async c=>fn(c.firestore()));
  const uidOf=u=>U[u];

  console.log('the path list, parsed from firestore.rules');
  const readable=leaves.filter(hasRead);
  const books=readable.filter(isBooks);                                  // Master Accounts: QA is REFUSED (part 1b)
  const readableS=readable.filter(l=>!isBooks(l)).filter(inScope);       // everything QA must read (part 1)
  await check('parser found the paths ('+leaves.length+' with rules, '+readable.length+' readable)',async()=>{
    if(leaves.length<85||readable.length<85) throw new Error('parsed too few: '+leaves.length+'/'+readable.length);
    for(const must of ['/pos/{doc}','/employees/{doc}','/payslips/{doc}','/acct_entries/{doc}']){
      if(!leaves.find(l=>l.full===must)&&!leaves.find(l=>l.full.startsWith(must.replace('{doc}','')))) throw new Error('missing '+must);
    }
  });

  // ── seed the QA-valid parents once, in the NEW env ──
  const seedQa=async env=>raw(env,async db=>{
    await setDoc(doc(db,'board_lists/qalist'),{adminUid:uidOf(QA),memberUids:[uidOf(QA)],kind:'shared',qa:true});
    await setDoc(doc(db,'board_items/qaitem'),{ownerUid:uidOf(QA),assigneeUids:[uidOf(QA)],listId:'qalist',qa:true,visibility:'shared'});
    await setDoc(doc(db,'mood_boards/qaboard'),{ownerUid:uidOf(QA),visibility:'personal',sharedWith:[],title:'qa'});
  });
  await seedQa(envN);

  // ═══ 1 · READ ═══
  console.log('1 · READ — QA reads every path a rule lets any role read');
  const seedAll=async env=>raw(env,async db=>{
    for(const l of leaves){
      // parents first (docPath builds the whole chain; seed each prefix)
      const segs=docPath(l,'d1').split('/');
      for(let i=2;i<=segs.length;i+=2){
        const p=segs.slice(0,i).join('/'); const owner=uidOf('afnan');
        try{ await setDoc(doc(db,p),Object.assign(rich(owner,'afnan'),{__seed:1})); }catch(e){}
      }
    }
  });
  await seedAll(envN); await seedAll(envO);
  await seedQa(envN);
  for(const l of readableS){
    const dp=docPath(l,'d1'), cp=collPath(l);
    await check('QA get  '+l.full,()=>assertSucceeds(getDoc(doc(ctx(envN,QA),dp))));
    await check('QA list '+l.full,()=>assertSucceeds(getDocs(collection(ctx(envN,QA),cp))));
  }

  // ═══ 1b · THE OWNER'S BOOKS ═══
  // Master Accounts (ma_*) is afnan + ammar for people. The test login may LOOK
  // (get and list) so every page can be opened, and may never write. The owners'
  // access is the control, and a plain staff member stays refused.
  console.log('1b · THE OWNER\'S BOOKS — Master Accounts (ma_*): QA reads (look only), cannot write, owners unchanged, staff refused');
  await check('the parser found the Master Accounts paths ('+books.length+')',async()=>{
    if(books.length<19) throw new Error('parsed too few: '+books.length);
    for(const c of ['ma_accounts','ma_journal','ma_transfer','ma_counts','ma_closes','ma_audit','ma_backups','ma_shares','ma_cpr','ma_collection','ma_runs','ma_claims'])
      if(!books.find(l=>colls(l)[0]===c)) throw new Error('missing '+c);
  });
  for(const l of books.filter(inScope)){
    const dp=docPath(l,'d1'), cp=collPath(l);
    await check('QA get  '+l.full,()=>assertSucceeds(getDoc(doc(ctx(envN,QA),dp))));
    await check('QA list '+l.full,()=>assertSucceeds(getDocs(collection(ctx(envN,QA),cp))));
    await check('QA cannot write '+l.full,()=>assertFails(setDoc(doc(ctx(envN,QA),dp.replace(/[^/]+$/,'qa-write-probe')),{qa:true})));
    await check('QA cannot delete '+l.full,()=>assertFails(deleteDoc(doc(ctx(envN,QA),dp))));
    for(const o of ['afnan','ammar'])
      await check('control: '+o+' gets and lists '+l.full,async()=>{
        await assertSucceeds(getDoc(doc(ctx(envN,o),dp)));
        await assertSucceeds(getDocs(collection(ctx(envN,o),cp)));
      });
    await check('staff (mustafa) is still REFUSED '+l.full,()=>assertFails(getDoc(doc(ctx(envN,'mustafa'),dp))));
  }

  // ═══ 2 · NO MATCH BLOCK ═══
  console.log('2 · NO MATCH BLOCK — denied to everyone, QA included');
  for(const c of ['integration_secrets','passkeys','passkey_challenges','zz_no_such_collection']){
    const inRules=new RegExp('match\\s+/'+c+'/').test(NEW_RULES.replace(/\/\/[^\n]*/g,''));
    await check(c+' has no match block',async()=>{ if(inRules) throw new Error('a match block exists'); });
    await check('QA cannot get '+c,()=>assertFails(getDoc(doc(ctx(envN,QA),c+'/x'))));
    await check('QA cannot list '+c,()=>assertFails(getDocs(collection(ctx(envN,QA),c))));
    await check('an owner cannot get '+c+' either',()=>assertFails(getDoc(doc(ctx(envN,'afnan'),c+'/x'))));
  }

  // ═══ 3 · WRITE ═══
  console.log('3 · WRITE — refused everywhere except the declared set');
  const writable=leaves.filter(l=>l.allow.some(k=>['write','create','update','delete'].includes(k)));
  const writableS=writable.filter(inScope);
  for(const l of writableS){
    const dp=docPath(l,'d1'), np=docPath(l,'new1');
    await check('QA junk create '+l.full,()=>assertFails(setDoc(doc(ctx(envN,QA),np),{a:1})));
    await check('QA junk update '+l.full,()=>assertFails(updateDoc(doc(ctx(envN,QA),dp),{zzz:1})));
    await check('QA junk delete '+l.full,()=>assertFails(deleteDoc(doc(ctx(envN,QA),dp))));
  }
  // The kitchen sink: every field any QA fence looks at, all satisfied.
  const q=uidOf(QA);
  const kitchen=()=>({ownerUid:q,uid:q,adminUid:q,authorUid:q,byUid:q,byU:QA,createdBy:q,
    memberUids:[q],assigneeUids:[q],sharedWith:[],visibility:'personal',kind:'shared',
    forUser:QA,qa:true,listId:'qalist',title:'k',date:'2026-10-01',status:'open',
    // a real person's fields, so "real user reachable" shows up if a rule lets it through
    u:'claude',   // the only row the audit-log create lets QA write (1 Jan 2027)
    __kitchen:1});
  const got=[];
  for(const l of writable){ // (always full: cheap)
    const leafSeg=l.full.split('/').filter(Boolean).slice(-1)[0];
    const leafId=/^\{/.test(leafSeg)&&(colls(l).slice(-1)[0]==='user_profiles'||colls(l).slice(-1)[0]==='presence')?q:'k1';
    const p=docPath(l,leafId,true);
    let ok=true;
    try{ await assertSucceeds(setDoc(doc(ctx(envN,QA),p),kitchen())); }catch(e){ ok=false; }
    if(ok){ got.push(colls(l).join('/')); await raw(envN,db=>deleteDoc(doc(db,p))); }
  }
  const gotSorted=[...new Set(got)].sort();
  await check('a fence-satisfying create succeeds on exactly the declared set: '+EXPECTED_QA_WRITE.join(', '),async()=>{
    if(JSON.stringify(gotSorted)!==JSON.stringify(EXPECTED_QA_WRITE))
      throw new Error('got ['+gotSorted.join(', ')+']');
  });
  await check('the rules text names isQa() on the write side of exactly that set',async()=>{
    const src=NEW_RULES.replace(/\/\/[^\n]*/g,'');
    const set=new Set();
    for(const l of writable){
      // find this leaf's block text: cheap approach — search for the collection's own match line
      const last=colls(l).slice(-1)[0];
      const re=new RegExp('match\\s+/'+last+'/\\{[^}]*\\}\\s*\\{');
      const idx=src.search(re); if(idx<0) continue;
      let depth=0,i=src.indexOf('{',idx+5+last.length);
      i=src.indexOf('{',src.indexOf('}',idx)+1);
      const start=i; depth=0; let end=start;
      for(let k=start;k<src.length;k++){ if(src[k]==='{')depth++; else if(src[k]==='}'){depth--; if(!depth){end=k;break;}} }
      const body=src.slice(start,end);
      // only this block's own allow lines (drop nested match blocks)
      const own=body.replace(/match[\s\S]*$/,'');
      if(/allow\s+(write|create|update|delete)[^;]*isQa\(\)/.test(own)) set.add(colls(l).join('/'));
    }
    const arr=[...set].sort();
    // presence/trash/comments use helper functions (qaOwnsParent) rather than isQa() inline
    const missing=arr.filter(x=>!EXPECTED_QA_WRITE.includes(x));
    if(missing.length) throw new Error('isQa() on a write outside the declared set: '+missing.join(', '));
  });
  // the unaddressed-people fences, one by one
  await check('QA cannot put a real person on an item it creates',()=>assertFails(setDoc(doc(ctx(envN,QA),'board_items/k2'),Object.assign(kitchen(),{assigneeUids:[q,uidOf('afnan')]}))));
  await check('QA cannot put a real person in a list it creates',()=>assertFails(setDoc(doc(ctx(envN,QA),'board_lists/k2'),Object.assign(kitchen(),{memberUids:[q,uidOf('afnan')]}))));
  await check('QA cannot add a real person to its item afterwards',()=>assertFails(updateDoc(doc(ctx(envN,QA),'board_items/qaitem'),{assigneeUids:[q,uidOf('afnan')]})));
  await check('QA cannot add a real person to its list afterwards',()=>assertFails(updateDoc(doc(ctx(envN,QA),'board_lists/qalist'),{memberUids:[q,uidOf('afnan')]})));
  await check('QA cannot write a notification for a real user',()=>assertFails(setDoc(doc(ctx(envN,QA),'hrm_notifications/k3'),{forUser:'afnan',title:'x'})));
  await check('QA cannot write a role-addressed notification (lands in every owner\'s bell)',()=>assertFails(setDoc(doc(ctx(envN,QA),'hrm_notifications/k4'),{forRole:'owner',title:'x'})));
  await check('QA cannot write forUser:claude plus forRole:owner',()=>assertFails(setDoc(doc(ctx(envN,QA),'hrm_notifications/k5'),{forUser:'claude',forRole:'owner',title:'x'})));
  await check('…nor forRole:all',()=>assertFails(setDoc(doc(ctx(envN,QA),'hrm_notifications/k6'),{forUser:'claude',forRole:'all',title:'x'})));
  await check('QA cannot add forRole to a row of its own afterwards',async()=>{
    await raw(envN,db=>setDoc(doc(db,'hrm_notifications/own1'),{forUser:'claude',title:'x'}));
    await assertFails(updateDoc(doc(ctx(envN,QA),'hrm_notifications/own1'),{forRole:'owner'}));
  });
  await check('QA can still write a row for itself alone',()=>assertSucceeds(setDoc(doc(ctx(envN,QA),'hrm_notifications/k7'),{forUser:'claude',title:'x'})));

  // Phase E (8 Dec 2026): the piece-pay collections. QA READS them (part 1 covers get + list, parsed from the rules) and can write NONE of the three
  // things Phase E guards: a PERFECT rate, a PERFECT lock and a void are refused to it, as is a payslip carrying a piece adjustment and an employee
  // carrying a cutting master name (signedIn() excludes it from every one of those write rules).
  await check('QA cannot create a perfect pay_rates document (every field right, createdBy = claude)',()=>assertFails(setDoc(doc(ctx(envN,QA),'pay_rates/qa-rate'),
    {operation:'cutting',articleCode:'',unit:'piece',ratePaisa:250,effectiveFrom:'2026-12-14',createdAt:Date.now(),createdBy:'claude',createdByName:'Claude',note:'',status:'active'})));
  await check('QA cannot void a rate',async()=>{
    await raw(envN,db=>setDoc(doc(db,'pay_rates/qa-void'),{operation:'cutting',articleCode:'',unit:'piece',ratePaisa:250,effectiveFrom:'2026-12-14',createdAt:Date.now(),createdBy:'afnan',createdByName:'x',note:'',status:'active'}));
    await assertFails(updateDoc(doc(ctx(envN,QA),'pay_rates/qa-void'),{status:'void',voidReason:'x',voidedBy:'claude',voidedAt:Date.now()}));});
  await check('QA cannot create a perfect piece_paid lock',()=>assertFails(setDoc(doc(ctx(envN,QA),'piece_paid/GP-QA1'),{gpId:'GP-QA1',slipId:'s1',employeeId:'e1',qty:1,paidAt:Date.now(),by:'claude'})));
  await check('QA cannot put a piece adjustment on a payslip, nor a cutting master name on an employee',async()=>{
    await raw(envN,async db=>{await setDoc(doc(db,'payslips/qa-ps'),{status:'draft',employeeId:'e1'});await setDoc(doc(db,'employees/qa-emp'),{name:'x',status:'active'});});
    await assertFails(updateDoc(doc(ctx(envN,QA),'payslips/qa-ps'),{pieceAdjustment:{amount:-1,reason:'x',by:'claude'}}));
    await assertFails(setDoc(doc(ctx(envN,QA),'payslips/qa-ps2'),{status:'draft',employeeId:'e1',pieceAdjustment:{amount:-1,reason:'x',by:'claude'}}));
    await assertFails(updateDoc(doc(ctx(envN,QA),'employees/qa-emp'),{cutMasterAlias:'Master B'}));});
  // 1 Jan 2027: the ONE employee write. A detail edit with its audit row in the same batch passes; the same batch carrying an owner-only key, a create or a delete does not.
  await check('QA may update an employee detail with a fresh audit row in the same batch (the narrow exception)',async()=>{
    const db=ctx(envN,QA),b=writeBatch(db);
    b.set(doc(db,'activity/qa-emp-log-0001'),{u:'claude',action:'Employee details changed',detail:'x',ts:1,date:'2027-01-01'});
    b.update(doc(db,'employees/qa-emp'),{designation:'Lead',qaEditLog:'qa-emp-log-0001'});
    await assertSucceeds(b.commit());});
  await check('… but not with cutMasterAlias in that batch, and not a create or a delete of an employee',async()=>{
    const db=ctx(envN,QA),b=writeBatch(db);
    b.set(doc(db,'activity/qa-emp-log-0002'),{u:'claude',action:'x',detail:'x',ts:1,date:'2027-01-01'});
    b.update(doc(db,'employees/qa-emp'),{cutMasterAlias:'Master B',qaEditLog:'qa-emp-log-0002'});
    await assertFails(b.commit());
    await assertFails(setDoc(doc(ctx(envN,QA),'employees/qa-emp-new'),{name:'x',qaEditLog:'qa-emp-log-0003'}));
    await assertFails(deleteDoc(doc(ctx(envN,QA),'employees/qa-emp')));});

  // The e2e harness's containment gate (tests/e2e/board.e2e.js) can no longer
  // use a read (QA reads everything). It updates a document that does NOT
  // exist: judged by the rules first, so it tells a fenced QA account from an
  // unfenced one and creates nothing either way. Proved against the ruleset
  // that is PUBLISHED today (no isQa()) and against this one.
  console.log('the containment gate (update of a nonexistent doc)');
  {
    const PUBLISHED=execSync('git show '+(process.env.PUBLISHED_REF||'430fc28')+':firestore.rules',{cwd:REPO,encoding:'utf8',maxBuffer:1<<26});
    const envP=await mk('demo-qa-pub',PUBLISHED); envP._id='P';
    const code=async(env,col)=>{ try{ await updateDoc(doc(ctx(env,QA),col+'/qa-gate-probe'),{a:1}); return 'ok'; }catch(e){ return e&&e.code||String(e); } };
    for(const c of ['pos','bug_reports']){
      await check('fenced (this ruleset): update of nonexistent '+c+' is permission-denied',async()=>{ const r=await code(envN,c); if(r!=='permission-denied') throw new Error(r); });
      await check('unfenced (published today): the same update is NOT permission-denied → gate would fire',async()=>{ const r=await code(envP,c); if(r==='permission-denied'||r==='ok') throw new Error(r); });
    }
    await check('and nothing was created by the gate',async()=>{ await raw(envP,async db=>{ const s=await getDoc(doc(db,'pos/qa-gate-probe')); if(s.exists()) throw new Error('created'); }); });
    await envP.cleanup();
  }

  // ═══ 4 · DIFFERENTIAL ═══
  console.log('4 · DIFFERENTIAL — origin/main vs this ruleset, every non-QA persona, every path (except ma_*)');
  // ma_* is left out, and only because of the baseline: OLD_RULES is main before
  // the QA work, which predates Master Accounts, so it denies ma_* to everyone
  // while this ruleset admits afnan and ammar — a difference that is the Master
  // Accounts block, not the QA work. Those paths are held elsewhere: QA is
  // refused in part 1b, and every persona's access is tests/rules-emulator-ma.js.
  const who=personas.filter(p=>p.u!==QA).map(p=>p.u).concat(['__anon','__stranger']);
  const payload=u=>{ const id=u.startsWith('__')?'u-stranger':uidOf(u); return rich(id,u.replace('__','')); };
  const outcome=async fn=>{ try{ await fn(); return 'ok'; }catch(e){ return 'no'; } };
  // Collections added AFTER the baseline (OLD_RULES) was cut: the baseline has no match
  // block for them, so it denies everyone and every signed-in persona would read as a
  // "difference". They are held to an explicit expectation instead of being skipped:
  // the baseline must deny all five operations, and this ruleset must let a signed-in
  // persona get + list and nothing else (writes are Admin-SDK only, or a validated payload
  // this probe's junk payload cannot satisfy); anonymous gets nothing.
  // 12 Oct 2026, Production Ops data layer: five new collections and the append-only
  // pos/{id}/history sub-collection. Same expectation (every signed-in persona gets + lists,
  // this probe's junk payload cannot create / update / delete). The existing pos document
  // itself is NOT in this list: its cells must still match the baseline exactly.
  const NEW_SINCE_BASE=['shopify_article_daily','shopify_article_summary','shopify_rollup_meta','inventory_article_meta',
    'po_drafts','po_cut_jobs','cutting_masters','ph_standards','ph_settings','ph_article_instructions','po_marks',
    // 15 Oct 2026, QC reconciliation (QC3): same expectation for the two new QC collections.
    'po_qc_recon','po_qc_lots',
    // 10 Dec 2026, Courier Performance settings (fulfillment_settings, added to main after this baseline): read by any signed-in user; the probe's junk write (doc id is not 'rows') is refused to everyone.
    'fulfillment_settings',
    // 7 Dec 2026, Phase A (HRM): the staff directory. NOT the usual expectation: its read is
    // owners + Umair only (QA reads it through isQaRead, which this differential skips), so
    // the signed-in personas who may get + list are SD_READERS below and everyone else gets
    // nothing, exactly as under the baseline.
    'staff_directory',
    // 7 Dec 2026, Project Denim stage 1 (main, not Phase A): the same expectation (every signed-in persona gets + lists; create is the three owners').
    // It was missing from this list on main too: 17 differing cells, all project_denim_products.
    'project_denim_products',
    // 7 Dec 2026, Phase C (HRM policy engine): the discount-ladder mirror. The same expectation as the other new collections: every signed-in
    // persona gets + lists (its read is `isQaRead() || signedIn()`, no person-level data), create / update / delete are refused to the
    // probe's junk payload (only an owner writing an exact copy of the policy ladder passes: tests/rules-emulator-hrm.js part 5c).
    'hrm_discounts',
    // 8 Dec 2026, Phase D (employee purchases): a new collection, readable by the owners, Mustafa and Umair (and QA through isQaRead, which
    // this differential skips); every other persona gets nothing. create / update / delete are refused to this probe's junk payload.
    'employee_purchases',
    // 8 Dec 2026, Phase E (piece pay): the rate card and the pass locks. Readable by the owners and Mustafa (and QA through isQaRead, which this
    // differential skips); every other persona gets nothing. create / update / delete are refused to this probe's junk payload (a rate is created
    // by owners in one exact shape, voided by owners only; a lock is created once by owners and Mustafa and never changed).
    'pay_rates','piece_paid',
    // 8 Dec 2026, Project Denim stage 3 (a branch that is not on the baseline yet): the receipts of returned parcels. The same expectation as the other new collections:
    // every signed-in persona gets + lists (its read is `isQaRead() || signedIn()`), the probe's junk payload cannot create / update / delete.
    'project_denim_returns',
    // 8 Dec 2026, Warehouse returns: courier_returns (+ events). Read by the warehouse people only (WRT_READERS; QA through isQaRead, which this differential skips): every
    // other persona gets nothing. create / update / delete are refused to this probe's junk payload.
    'courier_returns',
    // 30 Dec 2026, Umair's receiving: warehouse_receipts, read by the owners and Umair only (RCPT_READERS); create / update / delete are refused to this probe's junk payload.
    'warehouse_receipts',
    // 10 Dec 2026, Project Denim stage 5: project_denim_settings/main (the statement constants). Every signed-in persona gets + lists (read is `isQaRead() || signedIn()`); the probe's junk payload cannot create / update / delete.
    'project_denim_settings',
    // 11 Dec 2026, Gate Pass Phase 6: gp_parties and gp_settings. The same expectation as the other new collections: every signed-in persona gets + lists (read is `isQaRead() || signedIn()`);
    // the probe's junk payload cannot create / update / delete (only the gp lists, in one exact shape, write: tests/rules-emulator-gatepass.js).
    // 16 Dec 2026, Shift timings Phase 2: attendance_excuses. Read by owners and managers only (isOM(); QA through isQaRead, skipped here): afnan, ammar, mustafa, arfat get + list;
    // create is refused to the probe's junk payload, update is false for everyone, delete is the owners' (afnan, ammar).
    'gp_parties','gp_settings','attendance_excuses'];
  // Phase D: Mustafa reads the staff directory too (decision D5); Arfat still does not.
  const SD_READERS=['afnan','ammar','mustafa','umair'];
  const PUR_READERS=['afnan','ammar','mustafa','umair'];
  // Phase E: pay_rates and piece_paid are read by the owners and Mustafa; Umair and Arfat get nothing (the Phase D narrowing of Umair is not touched).
  const PIECE_READERS=['afnan','ammar','mustafa'];
  // Warehouse returns: courier_returns is read by the owners, Mustafa and Umair (isWhReturns()); Arfat, Raees and the rest get nothing.
  const WRT_READERS=['afnan','ammar','mustafa','umair'];
  const RCPT_READERS=['afnan','ammar','umair'];
  // Phase D: the ONE intended narrowing of two EXISTING paths. employees and payslips READ is no longer open to the fulfilment account (Umair):
  // get and list were 'ok' under the baseline and are 'no' now; create / update / delete answers are untouched. Any other difference still fails.
  // Phase D narrowed Umair's get and list of employees and payslips; 17 Dec 2026 narrowed everyone who is not an owner or a manager the same way (own record / slip
  // only: never a list, and a get only where the rules can prove it is theirs). Create / update / delete answers are untouched.
  const FULFIL_READ_NARROWED=(l,u)=>!['afnan','ammar','mustafa','arfat','__anon'].includes(u)&&(l.full==='/employees/{doc}'||l.full==='/payslips/{doc}');
  // 7 Dec 2026, Phase A (HRM): the ONE intended change to an existing path. employees DELETE
  // is owners only now; managers (mustafa, arfat) used to be allowed. get, list, create and
  // update are unchanged. Any other difference on /employees/{doc} still fails.
  const EMP_DELETE_NARROWED=u=>['mustafa','arfat'].includes(u);
  // 7 Dec 2026, Phase C (HRM): the intended changes to two EXISTING paths. hrm_policies: update and delete are owners only now (managers
  // mustafa and arfat used to be allowed; create stays isOM for the default seed). loans: every CREATE must be a calculated policy loan,
  // so the probe's junk payload is refused to the owners and Mustafa; Mustafa's update and delete are narrowed to pause / resume /
  // mark-paid (a junk field is refused) and owners-only delete. Arfat never had loan writes. Any other difference on these paths still fails.
  const POLICY_NARROWED=u=>['mustafa','arfat'].includes(u);
  const LOAN_OWNER=u=>['afnan','ammar'].includes(u);
  // 11 Dec 2026, Gate Pass Phase 9 (Publish B): gatepasses, returns and gatepass_edit_requests were `write: if signedIn()` (every cell 'ok'). Now: the probe's junk create is
  // refused to everyone, a junk update (an unknown key) is refused to everyone (even the four managers: the key is not on the allowed list), delete is owners only for a pass and
  // a request (afnan, ammar; the seeded probe pass is not a fabric issue so Mustafa's fabric-issue delete does not apply) and nobody's for a return. Reads are unchanged.
  const GP9={'/gatepasses/{doc}':true,'/returns/{doc}':false,'/gatepass_edit_requests/{doc}':true};
  const GP9_OWN=u=>['afnan','ammar'].includes(u);
  // 30 Dec 2026: what changed on purpose after the baseline and was never written down here. Path: [the answer under the baseline, then who gets which answer now], the first
  // group with the person in it counts and '*' is every other signed-in person. An answer is get, list, create, update, delete. Each cell must match exactly.
  // A collection added later was refused to all; an old one only ever lost writes (17 Dec 2026 hardening; Store writes are for isStoreOps).
  const ALL='ok,ok,ok,ok,ok',NONE='no,no,no,no,no',READ='ok,ok,no,no,no',OWN=['afnan','ammar'],MGR=['mustafa','arfat'],DENIM=['afnan','ammar','mustafa'];
  const ownersDelete=[NONE,[OWN,'ok,ok,no,no,ok'],[MGR,READ],['*',NONE]],denimOnly=[NONE,[DENIM,READ],['*',NONE]];
  const LATER={
    '/activity/{doc}':[ALL,['*','ok,ok,ok,no,no']],
    '/counters/{doc}':[ALL,['*',READ]],
    '/fulfillment_reports/{doc}':[ALL,[OWN,ALL],[[...MGR,'umair'],'ok,ok,ok,ok,no'],['*',READ]],
    '/store_items/{doc}':[ALL,[[...OWN,...MGR,'raees'],ALL],['*',READ]],
    '/store_transactions/{doc}':[ALL,[OWN,'ok,ok,ok,no,ok'],[[...MGR,'raees'],'ok,ok,ok,no,no'],['*',READ]],
    '/qc_reports/{doc}':[ALL,[OWN,ALL],[[...MGR,'haris'],'ok,ok,ok,ok,no'],['*',READ]],
    '/printing_billing/{doc}':[ALL,[OWN,ALL],[MGR,'ok,ok,ok,ok,no'],[['haris'],'ok,ok,no,ok,no'],['*',READ]],
    '/bridge_parcels/{doc}':[NONE,[[...DENIM,'umair','sami'],READ],['*',NONE]],
    '/order_holds/{doc}':[NONE,[[...DENIM,'umair'],'ok,ok,ok,ok,no'],['*',READ]],
    '/hrm_policy_public/{doc}':[NONE,['*',READ]],
    '/hrm_public/{doc}':[NONE,[[...OWN,...MGR],ALL],['*',READ]],
    '/po_qc_entries/{id}':[NONE,['*',READ]],
    '/leave_adjustments/{id}':[NONE,[[...OWN,...MGR],READ],['*',NONE]],
    '/attendance_requests/{id}':[NONE,[[...OWN,...MGR],READ],['*',NONE]],
    '/overtime_approvals/{id}':ownersDelete,'/attendance_corrections/{id}':ownersDelete,'/leave_requests/{id}':ownersDelete,'/employee_exits/{id}':ownersDelete,
    '/project_denim_payments/{pid}':denimOnly,'/project_denim_cost_proposals/{pid}':denimOnly,'/project_denim_cost_proposals/{pid}/events/{ev}':denimOnly,'/project_denim_intake/{iid}':denimOnly,
    '/project_denim_threads/{tk}':denimOnly,'/project_denim_threads/{tk}/messages/{mid}':denimOnly,'/project_denim_chat/{mid}':denimOnly,'/project_denim_ledger/{lid}':denimOnly,'/project_denim_stock/{sid}':denimOnly
  };
  const laterWant=(l,u)=>u==='__anon'?[NONE,NONE]:[LATER[l.full][0],LATER[l.full].slice(1).find(g=>g[0]==='*'||g[0].includes(u))[1]];
  const isNewSinceBase=l=>NEW_SINCE_BASE.some(c=>l.full.startsWith('/'+c+'/'))||/^\/pos\/\{[A-Za-z]+\}\/history\//.test(l.full);
  const cellsDiff=[];let cells=0;
  const reseed=async(env,l)=>raw(env,async db=>{
    const segs=docPath(l,'d1').split('/');
    for(let i=2;i<=segs.length;i+=2) await setDoc(doc(db,segs.slice(0,i).join('/')),Object.assign(rich(uidOf('afnan'),'afnan'),{__seed:1}));
  });
  for(const l of leaves.filter(inScope).filter(l=>!isBooks(l))){
    const dp=docPath(l,'d1'),np=docPath(l,'new1'),cp=collPath(l);
    for(const u of who){
      const res={};
      for(const [tag,env] of [['old',envO],['new',envN]]){
        const db=()=>ctx(env,u);
        const r=[];
        r.push(await outcome(()=>getDoc(doc(db(),dp))));
        r.push(await outcome(()=>getDocs(collection(db(),cp))));
        r.push(await outcome(()=>setDoc(doc(db(),np),payload(u))));
        await raw(env,d=>deleteDoc(doc(d,np)));
        r.push(await outcome(()=>updateDoc(doc(db(),dp),{zzz:1})));
        r.push(await outcome(()=>deleteDoc(doc(db(),dp))));
        await reseed(env,l);
        res[tag]=r.join(',');
      }
      cells+=5;
      if(isNewSinceBase(l)){
        let want=u==='__anon'?'no,no,no,no,no':'ok,ok,no,no,no';
        if(l.full.startsWith('/staff_directory/')) want=SD_READERS.includes(u)?'ok,ok,no,no,no':'no,no,no,no,no';
        if(l.full.startsWith('/employee_purchases/')) want=PUR_READERS.includes(u)?'ok,ok,no,no,no':'no,no,no,no,no';
        if(l.full.startsWith('/courier_returns/')) want=WRT_READERS.includes(u)?'ok,ok,no,no,no':'no,no,no,no,no';
        if(l.full.startsWith('/warehouse_receipts/')) want=RCPT_READERS.includes(u)?'ok,ok,no,no,no':'no,no,no,no,no';
        if(l.full.startsWith('/attendance_excuses/')) want=['afnan','ammar','mustafa','arfat'].includes(u)?('ok,ok,no,no,'+(['afnan','ammar'].includes(u)?'ok':'no')):'no,no,no,no,no';
        if(l.full.startsWith('/pay_rates/')||l.full.startsWith('/piece_paid/')) want=PIECE_READERS.includes(u)?'ok,ok,no,no,no':'no,no,no,no,no';
        if(res.old!=='no,no,no,no,no'||res.new!==want) cellsDiff.push(l.full+' as '+u+' (new since baseline): old['+res.old+'] new['+res.new+'] want old[no,no,no,no,no] new['+want+']');
      } else if(FULFIL_READ_NARROWED(l,u)){
        const o=res.old.split(','),n=res.new.split(',');
        if(o[0]!=='ok'||o[1]!=='ok'||n[1]!=='no'||(u==='umair'&&n[0]!=='no')||o.slice(2).join()!==n.slice(2).join()) cellsDiff.push(l.full+' as '+u+' (Phase D / 17 Dec: reads narrowed, the writes untouched): old['+res.old+'] new['+res.new+']');
      } else if(l.full in GP9&&u!=='__anon'){
        const want='ok,ok,no,no,'+(GP9[l.full]&&GP9_OWN(u)?'ok':'no');
        if(res.old!=='ok,ok,ok,ok,ok'||res.new!==want) cellsDiff.push(l.full+' as '+u+' (Gate Pass Publish B): old['+res.old+'] new['+res.new+'] want old[ok,ok,ok,ok,ok] new['+want+']');
      } else if(l.full==='/pos/{doc}'&&u!=='__anon'){
        // 15 Dec 2026, PO flow Phase 4 (draft): pos was `write: if signedIn()`. Now delete is owners + Mustafa only, and Kashif (uzaib) can
        // neither create a legacy-shaped PO nor make the probe's junk update (his only writes are the entry save, make-live and a printLog append).
        const del=['afnan','ammar','mustafa'].includes(u)?'ok':'no';
        const want=u==='uzaib'?'ok,ok,no,no,no':'ok,ok,ok,ok,'+del;
        if(res.old!=='ok,ok,ok,ok,ok'||res.new!==want) cellsDiff.push(l.full+' as '+u+' (pos: delete owners+Mustafa, Kashif confined): old['+res.old+'] new['+res.new+'] want old[ok,ok,ok,ok,ok] new['+want+']');
      } else if(l.full==='/hrm_policies/{doc}'&&POLICY_NARROWED(u)){
        if(res.old!=='ok,ok,ok,ok,ok'||res.new!=='ok,ok,ok,no,no') cellsDiff.push(l.full+' as '+u+' (policy update/delete owners only): old['+res.old+'] new['+res.new+'] want old[ok,ok,ok,ok,ok] new[ok,ok,ok,no,no]');
      } else if(l.full==='/loans/{doc}'&&LOAN_OWNER(u)){
        if(res.old!=='ok,ok,ok,ok,ok'||res.new!=='ok,ok,no,ok,ok') cellsDiff.push(l.full+' as '+u+' (loan create must be a policy loan): old['+res.old+'] new['+res.new+'] want old[ok,ok,ok,ok,ok] new[ok,ok,no,ok,ok]');
      } else if(l.full==='/loans/{doc}'&&u==='mustafa'){
        if(res.old!=='ok,ok,ok,ok,ok'||res.new!=='ok,ok,no,no,no') cellsDiff.push(l.full+' as '+u+' (loan create / junk update / delete refused): old['+res.old+'] new['+res.new+'] want old[ok,ok,ok,ok,ok] new[ok,ok,no,no,no]');
      } else if(l.full==='/employees/{doc}'&&EMP_DELETE_NARROWED(u)){
        if(res.old!=='ok,ok,ok,ok,ok'||res.new!=='ok,ok,ok,ok,no') cellsDiff.push(l.full+' as '+u+' (employee delete narrowed to owners): old['+res.old+'] new['+res.new+'] want old[ok,ok,ok,ok,ok] new[ok,ok,ok,ok,no]');
      } else if(Object.prototype.hasOwnProperty.call(LATER,l.full)){
        const [o,n]=laterWant(l,u);
        if(res.old!==o||res.new!==n) cellsDiff.push(l.full+' as '+u+' (changed later on purpose): old['+res.old+'] new['+res.new+'] want old['+o+'] new['+n+']');
      } else if(res.old!==res.new) cellsDiff.push(l.full+' as '+u+': old['+res.old+'] new['+res.new+']');
    }
  }
  await check('every path in the list of later changes is still in the rules',async()=>{
    const gone=Object.keys(LATER).filter(p=>!leaves.some(l=>l.full===p));if(gone.length) throw new Error(gone.join(', '));
  });
  await check('zero differences across '+cells+' (persona × path × operation) cells for '+who.length+' non-QA personas',async()=>{
    if(cellsDiff.length) throw new Error(cellsDiff.length+' differ: '+cellsDiff.slice(0,5).join(' ;; '));
  });

  // ── the UID pin: QA is confined by uid even when the token has NO email claim ──
  console.log('\nthe uid pin (a sign-in whose token lacks the email claim)');
  {
    const PIN=(/request\.auth\.uid == '([A-Za-z0-9]{20,40})'/.exec(NEW_RULES)||[])[1];
    await check('firestore.rules pins a uid in isQa()',async()=>{ if(!PIN) throw new Error('no uid pinned'); });
    const noEmail=envN.authenticatedContext(PIN||'x',{}).firestore();
    const other=envN.authenticatedContext('someone-else-uid',{}).firestore();
    await raw(envN,async d=>{ await setDoc(doc(d,'pos/pinned1'),{a:1}); await setDoc(doc(d,'employees/pinned1'),{a:1}); });
    await check('pinned uid, no email: READS pos (it is QA)',()=>assertSucceeds(getDoc(doc(noEmail,'pos/pinned1'))));
    await check('pinned uid, no email: READS employees (read-everything applies)',()=>assertSucceeds(getDoc(doc(noEmail,'employees/pinned1'))));
    await check('pinned uid, no email: CANNOT write pos (signedIn() excludes it)',()=>assertFails(setDoc(doc(noEmail,'pos/pinned2'),{a:1})));
    await check('pinned uid, no email: CANNOT write employees',()=>assertFails(setDoc(doc(noEmail,'employees/pinned2'),{a:1})));
    await check('pinned uid, no email: CANNOT notify a role',()=>assertFails(setDoc(doc(noEmail,'hrm_notifications/pinned3'),{forUser:'claude',forRole:'owner'})));
    await check('an ordinary uid with no email claim is NOT caught by the pin: it still writes pos like any signed-in user',()=>assertSucceeds(setDoc(doc(other,'pos/pinned4'),{a:1})));
    // 17 Dec 2026: employees and payslips reads are narrowed to owners, managers, QA and the person's own record, and a token with no email (and no empId
    // claim) can prove none of those, so it is refused. QA itself (above, pinned by uid) still reads. tests/rules-emulator-employees.js covers the rest.
    await check('… and it no longer reads employees (17 Dec 2026: no email claim, so no "own" to prove)',()=>assertFails(getDoc(doc(other,'employees/pinned1'))));
    // Phase D (8 Dec 2026): employees and payslips reads are `signedIn() && !isFulfil()`. A NEGATED helper that errors on a token with no email claim
    // would deny exactly these callers; isFulfil() reads the email with get() so they are untouched. Held here.
    await raw(envN,async d=>{ await setDoc(doc(d,'payslips/pinned1'),{a:1}); });
    await check('Phase D: … and it no longer reads payslips (17 Dec 2026, same reason)',()=>assertFails(getDoc(doc(other,'payslips/pinned1'))));
    await check('Phase D: … and cannot list employees or payslips',async()=>{ await assertFails(getDocs(collection(other,'employees'))); await assertFails(getDocs(collection(other,'payslips'))); });
  }

  await envN.cleanup(); await envO.cleanup();
  console.log('\n'+passed+' passed, '+failed+' failed');
  process.exit(failed?1:0);
})().catch(e=>{ console.error('crashed:',e&&e.stack||e); process.exit(2); });

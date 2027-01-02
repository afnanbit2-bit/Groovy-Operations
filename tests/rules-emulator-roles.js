/* Roles, not names, step 3: the role codes in the login token (claim `r`, a list) beside the old address lists, in the REAL Firestore emulator.
   Not a *.test.js: it needs firebase-tools, the emulator and Java, and CI installs nothing. Setup: head of tests/rules-emulator.js. Run it for
   every text that carries the change (the repo files and the READABLE result of a publish request; a shortened text has no helper names):
     RULES_FILE=<file, default firestore.rules> EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-roles "node tests/rules-emulator-roles.js"
   1. Every helper that asks for a role is copied out of the rules text into a probe block, so its answer is read directly: each code of its row
      in ROLE_TABLE grants, every other code does not, a login without codes is refused, and every address on its old list still passes without
      a claim, or with a broken one. Addresses are read from the rules text. A helper with a role that has no row here fails the run.
   2. The same through real documents, with the traps: fences that must not follow a role, stamps, the test login, the outside addresses.
   All people here are made up. */
const fs=require('fs'),path=require('path'),REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,deleteDoc}=dep('firebase/firestore');
try{dep('firebase/firestore').setLogLevel('silent');}catch(e){}
const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8').replace(/\r/g,'');
if(!/function hasRole\(/.test(RULES)){console.error('This rules text holds no role helper yet (the repo files are main\'s until the role rules are published). Give the text of the publish request with RULES_FILE.');process.exit(2);}
const CODE=RULES.split('\n').filter(l=>!/^\s*\/\//.test(l)).join('\n');
const MAIN=/match \/pos\/\{doc\}/.test(CODE);   // the default database; the hrm one holds only the HR collections

const CODES=['own','opm','mgr','acl','acc','hra','ppr','pck','pcl','qcm','qcc','pkg','stk','bnd','ctl','stl','str','ffl','ffo','csl','csa','fac','col','dsg','ppv','dnm','dna','dnr','qat','xpr','xsc'];
const LABELS=['bnd','fac'];   // labels only: they grant nothing and may not stand in any hasRole()
const ROLE_TABLE={isOwner:'own',isManager:'mgr opm',isOM:'own mgr opm',isMustafa:'opm',isPatternAdmin:'own opm',isPayPrep:'own opm ppr pcl',isHrmExcuser:'own opm hra',qhr:'own opm mgr hra',joOM:'own opm mgr',isFulfil:'ffl',
  isBoardUser:'own opm col dsg',isBoardOwner:'own',isStoreAccounts:'own str',isAcctSuper:'own',isStoreOps:'own opm mgr str',isWhSales:'own ffl',isWhReturns:'own opm ffl',
  isProdOps:'own opm ctl',isProdOpsManager:'own opm',isPatternCutting:'ctl',isQcWorker:'qcm qcc',isQcFloor:'qcm qcc pkg',isQcOps:'own opm qcm qcc pkg',isProjectDenim:'own opm',isDenimOwner:'own',
  isContentOpsLead:'col',isMarketing:'own col',isPaidPRApprover:'xpr',isScoringAdmin:'xsc',isMasterAccounts:'own acl',isGpManager:'own opm',isGpSettings:'own opm'};
// answers no code may ever change
const NAME_ONLY=['isQa','isDenimExternal','isDenimPartner','isDenimAccounts','isDenimRestock','pofKashif','isFulfilName'];

// the whole `function NAME(...) {...}` out of the rules text
function fnText(n){
  const at=CODE.search(new RegExp('function '+n+'\\('));if(at<0)return null;
  let i=CODE.indexOf('{',CODE.indexOf(')',at)),d=0,k=i;
  for(;k<CODE.length;k++){if(CODE[k]==='{')d++;else if(CODE[k]==='}'&&--d===0)break;}
  return CODE.slice(at,k+1);
}
const emailsOf=t=>[...new Set(t.match(/[a-z0-9._]+@[a-z0-9.]+\.[a-z]+/g)||[])];
const NAMES=[...new Set([...CODE.matchAll(/function (\w+)\(/g)].map(m=>m[1]))];
const probed=[...Object.keys(ROLE_TABLE),...NAME_ONLY].filter(n=>NAMES.includes(n));
// the rules with one more collection: get zz_probe/<helper> is allowed exactly when the helper says true
const probeRules=(()=>{
  const copies=probed.map(n=>fnText(n).replace('function '+n+'(','function zz_'+n+'(')).join('\n');
  const end=CODE.lastIndexOf('}',CODE.lastIndexOf('}')-1);
  return CODE.slice(0,end)+'match /zz_probe/{h} {\n'+copies+'\n'+probed.map(n=>`allow get: if h == '${n}' && zz_${n}();`).join('\n')+'\n}\n'+CODE.slice(end);
})();

let pass=0,fail=0;
const ok=(n,c,m)=>{if(c)pass++;else{fail++;console.log('  FAIL '+n+(m?'\n       '+m:''));}};
const P=(u,claims)=>({uid:'u-'+u,email:u+'@groovy.op',claims:claims||{}});
const R=(...r)=>({r});
const QA=c=>({uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',claims:c||{}});
const BROKEN=[['a string','own'],['a joined string','own,opm'],['a map',Object.fromEntries(CODES.map(c=>[c,true]))],['a number',7],['true',true],['null',null],['an empty list',[]],
  ['an unknown code',['zzz']],['a code in capitals',['OWN']],['codes joined in one item',['own,opm']],['a list of other types',[7,true,{own:true},['own']]],['an empty string in a list',['']]];

(async()=>{
  const hp=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':');
  const mk=(id,rules)=>initializeTestEnvironment({projectId:id,firestore:{rules,host:hp[0],port:Number(hp[1])}});
  const pe=await mk((process.env.EMU_PROJECT||'demo-roles')+'-probe',probeRules),env=await mk(process.env.EMU_PROJECT||'demo-roles',RULES);
  const dbs=new Map();   // one client per identity: a new one for every call runs node out of memory
  const dbOf=(e,w)=>{const k=(e===pe?'p':'e')+JSON.stringify(w);if(!dbs.has(k))dbs.set(k,e.authenticatedContext(w.uid,Object.assign({email:w.email},w.claims)).firestore());return dbs.get(k);};
  // allowed / refused; anything that is not a refusal by the rules is a broken test, not a result
  const run=async f=>{try{await f();return true;}catch(e){if(/permission|PERMISSION|insufficient|evaluation error|false for/i.test(String(e&&(e.code+' '+e.message))))return false;throw e;}};
  const says=(w,h)=>run(()=>getDoc(doc(dbOf(pe,w),'zz_probe',h)));

  console.log('1. helpers');
  const asking=NAMES.filter(n=>n!=='hasRole'&&/hasRole\(/.test(fnText(n))&&!/^(jo|pof)/.test(n)||n==='joOM'&&/hasRole\(/.test(fnText(n)));
  ok('every helper that asks for a role has a row in ROLE_TABLE',asking.every(n=>ROLE_TABLE[n]),asking.filter(n=>!ROLE_TABLE[n]).join(' '));
  ok('hasRole() stands on signedIn() and accepts a list only',/function hasRole\(c\) \{ return (?:authed\(\)|request\.auth != null) && 'r' in \S+ && \S+\.r is list && \S+\.r\.hasAny\(\S+\) && signedIn\(\); \}/.test(CODE));
  const used=[...new Set([...CODE.matchAll(/hasRole\('([^']*)'\)/g)].flatMap(m=>m[1].split(',')))];
  ok('every code in the rules is a known code',used.every(c=>CODES.includes(c)),used.filter(c=>!CODES.includes(c)).join(' '));
  ok('no code that is not grantable yet is used',!used.some(c=>['dnm','dna','dnr','qat'].includes(c)));
  const DRAFTS=path.join(REPO,'tools','rules','drafts');
  const texts=[['the rules under test',CODE],...['firestore.rules','firestore.hrm.rules'].map(f=>[f,fs.readFileSync(path.join(REPO,f),'utf8')]),
    ...(fs.existsSync(DRAFTS)?fs.readdirSync(DRAFTS).filter(f=>/\.json$/.test(f)).map(f=>[f,JSON.parse(fs.readFileSync(path.join(DRAFTS,f),'utf8')).patch.edits.map(e=>e.new_text).join('\n')]):[])];
  for(const [n,s] of texts){
    const asked=[...s.matchAll(/hasRole\(([^)]*)\)/g)].map(m=>m[1]).filter(a=>a!=='c');
    ok(n+': every hasRole() call names its codes as one plain string',asked.length>0&&asked.every(a=>/^'[a-z]{3}(,[a-z]{3})*'$/.test(a)),asked.filter(a=>!/^'[a-z]{3}(,[a-z]{3})*'$/.test(a)).join(' '));
    ok(n+': no label code in any hasRole()',!asked.some(a=>LABELS.some(l=>a.includes(l))));
  }
  ok('no label code in ROLE_TABLE',!Object.values(ROLE_TABLE).some(v=>v.split(' ').some(c=>LABELS.includes(c))));
  for(const h of probed.filter(n=>ROLE_TABLE[n])){
    const want=ROLE_TABLE[h].split(' ');
    ok(h+': no code is refused',!await says(P('testa'),h));
    for(const c of CODES)ok(h+' with '+c,await says(P('testa',R(c)),h)===want.includes(c),'expected '+want.includes(c));
    ok(h+': a code in second place counts',await says(P('testa',R('zzz',want[0])),h));
    for(const [n,r] of BROKEN)ok(h+': r is '+n,!await says(P('testa',{r}),h));
    for(const e of emailsOf(fnText(h)).filter(e=>!/^claude@/.test(e))){
      const w={uid:'u-old',email:e};
      ok(h+': '+e+' without a claim',await says(Object.assign({claims:{}},w),h));
      for(const [n,r] of BROKEN)ok(h+': '+e+' with r = '+n,await says(Object.assign({claims:{r}},w),h));
    }
    // the test login and the outside addresses: all codes together change nothing
    for(const [n,w] of [['the test login',QA],...emailsOf(fnText('isDenimExternal')).map(e=>[e,c=>({uid:'u-out',email:e,claims:c||{}})])])
      ok(h+': '+n+' with every code = with none',await says(w({r:CODES}),h)===await says(w(),h));
  }
  for(const h of probed.filter(n=>NAME_ONLY.includes(n)))ok(h+' answers no to every code',!await says(P('testa',{r:CODES}),h));

  console.log('2. real documents');
  const seed=(p,d)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),p),d));
  const get=(w,p)=>run(()=>getDoc(doc(dbOf(env,w),p))),set=(w,p,d)=>run(()=>setDoc(doc(dbOf(env,w),p),d)),upd=(w,p,d)=>run(()=>updateDoc(doc(dbOf(env,w),p),d));
  const NOW=Date.now();
  // yes = the codes that pass, no = codes that must be refused (the label codes always are)
  const each=async(yes,no,what,act)=>{
    for(const c of yes.split(' '))ok(what+' with '+c,await act(P('testa',R(c))),'refused');
    for(const c of [...new Set(no.split(' ').concat(LABELS))])ok(what+' refused with '+c,!await act(P('testa',R(c))),'allowed');
    ok(what+' refused without a role',!await act(P('testa')),'allowed');
  };
  await seed('hrm_policies/main',{x:1});await seed('employees/e9',{name:'Someone Else',username:'testz',status:'active'});
  for(const c of ['attendance_excuses','overtime_approvals','attendance_corrections','leave_requests','leave_adjustments','employee_exits','attendance_requests'])await seed(c+'/q1',{employeeId:'e9',employeeUsername:'testz'});
  await seed('payslips/p1',{employeeId:'e9',status:'draft'});
  let n=0;
  await each('own','opm mgr hra ppr','write an increment log',w=>set(w,'increment_logs/i'+(++n),{x:1}));
  await each('own opm mgr','hra ppr str','read an employee',w=>get(w,'employees/e9'));
  for(const c of ['attendance_excuses','overtime_approvals','attendance_corrections','leave_requests','leave_adjustments','employee_exits','attendance_requests'])await each('own opm mgr hra','ppr pck str','read '+c,w=>get(w,c+'/q1'));
  await each('own opm mgr ppr pck pcl','hra str acc','read a payslip',w=>get(w,'payslips/p1'));
  await each('own opm ppr pcl','pck mgr hra','make a draft payslip',w=>set(w,'payslips/n'+(++n),{employeeId:'e9',status:'draft'}));
  await each('own opm ppr pcl','pck mgr hra','change a draft payslip',w=>upd(w,'payslips/p1',{note:'n'+(++n)}));
  await each('own opm ppr pcl','pck mgr hra','read a piece-paid lock',w=>get(w,'piece_paid/x'));
  await each('own opm ffl','ffo str csa','read an employee purchase',w=>get(w,'employee_purchases/x'));
  // a role never shuts a person out of their own record; the old address check is not widened
  await seed('employees/e1',{name:'Test A',username:'testa',status:'active'});await seed('payslips/own1',{employeeId:'e1',status:'paid'});
  for(const c of CODES){
    ok('own employee record with '+c,await get(P('testa',R(c)),'employees/e1'));ok('own payslip with '+c,await get(P('testa',R(c)),'payslips/own1'));
  }
  if(MAIN){
    await each('own opm ffl','mgr ffo str csl','write an order hold',w=>set(w,'order_holds/h'+(++n),{x:1}));
    await each('own opm mgr str','ffl ctl acc','write a store item',w=>set(w,'store_items/s'+(++n),{x:1}));
    await each('own str','opm mgr acl','write a meter log',w=>set(w,'acct_meter_logs/m'+(++n),{x:1}));
    await each('own acl','opm acc mgr','read a Master Accounts account',w=>get(w,'ma_accounts/a1'));
    await each('own acl','opm acc mgr','write a Master Accounts account',w=>set(w,'ma_accounts/a'+(++n),{x:1}));
    await each('own opm mgr qcm qcc','pkg stk stl','write a QC report',w=>set(w,'qc_reports/q'+(++n),{x:1}));
    await each('own opm ffl csl','csa ffo mgr','read a Bridge parcel',w=>get(w,'bridge_parcels/x'));
    await each('own opm','mgr ffl csl','write the courier rows',w=>set(w,'fulfillment_settings/rows',{x:1}));
    await each('own col','dsg opm csl','read a creator handle list',w=>get(w,'marketing_settings/niche_tags'));
    await each('own opm col dsg','mgr csl ppv','read the Board markers',w=>get(w,'board_config/x'));
    await each('xsc','own opm col xpr','write the scoring bands',w=>set(w,'scoring_config/x',{x:1}));
    await each('xpr','own opm col xsc','reject a paid PR',async w=>{await seed('paid_pr_requests/r1',{status:'pending',requested_by_user_id:'u-z'});
      return upd(w,'paid_pr_requests/r1',{status:'rejected',decided_by_user_id:w.uid,decided_at:NOW,rejection_reason:'No budget'});});
    // one request may take 1000 steps: the longest accounts edit must still fit, for the old address and for the role, with and without codes
    const D0=new Date(),day=D0.getFullYear()+'-'+String(D0.getMonth()+1).padStart(2,'0')+'-01',LONG={date:day.slice(0,8)+'02',amount:1500,vendorId:'v2',vendorName:'V2',payee:'p',person:'q',account:'mcb',via:'x',source:'cash',category:'Other',ref:'7',note:'n',photo:'u',lines:[{desc:'a',qty:1}],expense:true};
    await seed('acct_vendors/v1',{name:'V1',active:true,outside:true});await seed('acct_vendors/v2',{name:'V2',active:true,outside:true});
    const longEdit=async w=>{const u=w.email.split('@')[0];await seed('acct_entries/x1',{type:'payment',date:day,month:day.slice(0,7),by:u,vendorId:'v1',vendorName:'V1',amount:1200,account:'cash',status:'posted'});
      return upd(w,'acct_entries/x1',Object.assign({edits:[{at:1,by:u,byName:u,reason:'typo',fields:Object.keys(LONG).filter(k=>k!=='vendorName'),before:{},after:{}}],editedAt:1,editedBy:u,needsReview:true,reviewFlags:['edited']},LONG));};
    await each('own str'+(/acctOutOwn/.test(CODE)?' opm':''),'mgr acl ffl','make the longest edit of an own accounts entry',longEdit);
    for(const f of ['isStoreAccounts'].concat(/acctOutOwn/.test(CODE)?['isMustafa']:[]))for(const c of [{},{r:CODES.filter(x=>x!=='own')},{r:['zz']}])ok('the old address of '+f+' makes the longest accounts edit, r='+JSON.stringify(c.r),await longEdit({uid:'u-l',email:emailsOf(fnText(f)).slice(-1)[0],claims:c}),'refused');
    // QC rows in a PO's history: one of the floor codes, signed with one's own username
    await seed('pos/PO-900',{id:'PO-900',poStatus:'in_production'});
    const hist=(by,type)=>({at:NOW,by,byName:'Test A',type,data:{}}),hid=()=>NOW+'-'+String(1000+(++n));
    await each('qcm qcc pkg own opm','mgr stk stl','add a QC row to a PO history',w=>set(w,'pos/PO-900/history/'+hid(),hist('testa','qc_lot_added')));
    ok('a history row signed as somebody else is refused',!await set(P('testa',R('qcc')),'pos/PO-900/history/'+hid(),hist('testb','qc_lot_added')));

    // cutting entry on a flow:2 draft: the code opens it, the stamps carry the person's OWN username
    const draft=()=>seed('pos/PO-901',{id:'PO-901',flow:2,poStatus:'reserved',qty:10,sizes:{S:10},stages:{cutting:{done:false}}});
    const save=by=>({cutEntry:{rev:1,sizes:{S:10},updatedAt:NOW,updatedBy:by},entryStartedAt:NOW,entryStartedBy:by,poStatus:'in_production',currentStage:'cutting',releasedAt:NOW});
    const live=by=>({currentStage:'qc',cutQty:{S:10},cutAt:'x',cutBySize:{S:10},bundleIds:['B-1'],'stages.cutting.done':true,'cutEntry.committedAt':NOW,'cutEntry.committedBy':by,'cutEntry.passId':'GP-1','cutEntry.committedRev':1,liveAt:NOW,liveBy:by});
    await each('ctl','own opm mgr stl qcm','save a cutting entry',async w=>{await draft();return upd(w,'pos/PO-901',save('testa'));});
    await draft();ok('a cutting entry signed as somebody else is refused',!await upd(P('testa',R('ctl')),'pos/PO-901',save('testb')));
    ok('the first save',await upd(P('testa',R('ctl')),'pos/PO-901',save('testa')));
    ok('making it live signed as somebody else is refused',!await upd(P('testa',R('ctl')),'pos/PO-901',live('testb')));
    ok('making it live without the code is refused',!await upd(P('testa'),'pos/PO-901',live('testa')));
    ok('making it live with the code',await upd(P('testa',R('ctl')),'pos/PO-901',live('testa')));
    // the general PO path stays open to a role holder (the address fence is about one login, not the seat)
    for(const c of ['ctl','own','qcc']){ok('a plain PO with '+c,await set(P('testa',R(c)),'pos/PO-'+(910+(++n)),{poStatus:'reserved',qty:1}));ok('an edit of a plain PO with '+c,await upd(P('testa',R(c)),'pos/PO-900',{note:'n'+(++n)}));}
    const cutter=emailsOf(fnText('pofKashif'))[0];
    ok('the old cutting address is still kept off the general path, with every code too',!await set({uid:'u-c',email:cutter,claims:{}},'pos/PO-990',{poStatus:'reserved'})&&!await set({uid:'u-c',email:cutter,claims:{r:['ctl']}},'pos/PO-991',{poStatus:'reserved'}));

    // profiles: the seat may edit staff, never an owner; a code never takes an owner's right away
    const owner=emailsOf(fnText('isOwner'))[0],on=owner.split('@')[0],second=emailsOf(fnText('isMustafa'))[0];
    await seed('user_profiles/u-owner',{uid:'u-owner',username:on,title:'x'});await seed('user_profiles/u-staff',{uid:'u-staff',username:'testz',title:'x'});
    const prof=(w,id)=>upd(w,'user_profiles/'+id,{title:'t'+(++n)});
    await each('own opm','mgr hra','edit a staff profile',w=>prof(w,'u-staff'));
    await each('own','opm mgr hra','edit an owner profile',w=>prof(w,'u-owner'));
    ok('an old-list owner edits an owner profile, with or without codes',await prof({uid:'u-o2',email:owner,claims:{}},'u-owner')&&await prof({uid:'u-o2',email:owner,claims:{r:['own','opm']}},'u-owner'));
    ok('the other old address edits staff and not an owner',await prof({uid:'u-m',email:second,claims:{}},'u-staff')&&!await prof({uid:'u-m',email:second,claims:{}},'u-owner'));
  }

  console.log('3. the test login and the outside addresses: every code at once changes no answer, on every path of the rules');
  const paths=(()=>{const out=[],st=[];let d=0;for(const l of CODE.split('\n').map(x=>x.replace(/\/\/ .*$/,''))){const m=/^\s*match\s+(\/\S+)\s*\{/.exec(l);if(m&&!/databases/.test(m[1]))st.push([d,m[1]]),out.push(st.map(x=>x[1]).join(''));
    for(const c of l.replace(/\{\w+(=\*\*)?\}/g,'').replace(/'[^']*'/g,'')){if(c==='{')d++;else if(c==='}'){d--;while(st.length&&st[st.length-1][0]>=d)st.pop();}}}
    return [...new Set(out)].map(p=>p.slice(1).replace(/\{(\w+)(=\*\*)?\}/g,(m,w)=>'k'+w));})().filter(p=>p.split('/').length%2===0);
  ok('the path list is whole',paths.length>(MAIN?120:25),paths.length+' paths');
  const outs=[QA,...emailsOf(fnText('isDenimExternal')).map(e=>c=>({uid:'u-out',email:e,claims:c||{}}))];let writes=0;
  const D={x:1,status:'draft',by:'claude',ownerUid:'other',uid:'other'};
  for(const p of paths){
    for(const w of outs){
      const ans=async c=>{const u=w(c),o=[];await seed(p,D);o.push(await get(u,p),await upd(u,p,{note:'n'}));await seed(p,D);o.push(await run(()=>deleteDoc(doc(dbOf(env,u),p))));
        await env.withSecurityRulesDisabled(x=>deleteDoc(doc(x.firestore(),p)));o.push(await set(u,p,D));return o;};
      const a=await ans(),b=await ans({r:CODES});
      if(w===QA&&(b[1]||b[2]||b[3]))writes++;
      ok(p+' '+w().email+' get/update/delete/create',a.join()===b.join(),a.join()+' became '+b.join());
    }
  }
  ok('the test login with every code writes on no path (its own Board items and profile are not in this data)',writes===0,writes+' paths');

  await pe.cleanup();await env.cleanup();
  console.log((fail?'FAILED: '+fail+' of ':'all ')+(pass+fail)+' checks'+(fail?'':' passed')+' (roles, '+(MAIN?'default':'hrm')+' database)');
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

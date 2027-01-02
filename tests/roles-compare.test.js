/* tools/roles/compare.js, the login by login comparison of rights before and after "roles, not names".
   1. This code against the last main without roles: no built-in login gains or loses anything while it holds no code, on any side.
   2. Made-up people: each role code opens something or nothing as the tables say, takes nothing away, and the two labels change nothing at all.
   3. Every place that asks for a role is reached, and no screen lets a role in that the rules or the server refuse.
   4. The tool can fail: a wrong role choice put into a copy of the app, the server, the rules and the portal is found, on the right login.
   People here are made up; the logins of js/auth.js are read from it, not written. Part 1 compares the rules by never / depends / always, so that an
   unrelated change to a rule does not fail here; the exact comparison is the command itself (docs/claude/roles.md).
   The role text of the two rules files is NOT IN THE REPO YET (RULES_PENDING below): the files are main's until the rules are published, so a role
   opens nothing in them. Until then the suite holds them to exactly that, and the only refusals it accepts on a screen that a role opens are the
   rules' own. Once firestore.rules holds hasRole() the full checks are back by themselves.
   The portal needs node 22.13 or its own node_modules: without them that side is skipped, and says so. */
'use strict';
const fs=require('fs');
const os=require('os');
const path=require('path');
const {suite,ROOT}=require('./harness');
const {ROLE_CHECKS}=require('./role-checks-table');
const TOOL=require('../tools/roles/compare');
const R=require('../js/roles-core');

const RULES_PENDING=!/function hasRole\(/.test(fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8'));
const BASES=['worker','viewer','store','packing','fulfillment'];
const LABELS=R.ROL_TABLE.filter(x=>x.kind==='label').map(x=>x.code);
/* A page added after the version compared with. The look-only login opens every new page (CLAUDE.md), so it, and nobody else, has the entry more. Exactly these lines, on that
   login, are taken out of the answer; one more, one less or another login is a difference as before. */
const NEW_PAGES=['+ app side menu + roles','+ app More sheet + roles'];
const line=d=>(d.gain?'+':'')+(d.loss?'-':'')+' '+d.side+' '+d.check+' '+d.how;
const seen=[];
const T=Object.assign({},TOOL,{compare:async o=>{
  const r=await TOOL.compare(o);if(o.rolesOnly)return r;
  r.logins.filter(l=>l.baseRole==='qa').forEach(l=>{const add=l.diffs.filter(d=>NEW_PAGES.includes(line(d)));seen.push(add.map(line).join(' | '));l.diffs=l.diffs.filter(d=>!add.includes(d));r.wrong-=add.length;});
  return r;
}});
const text=l=>l.diffs.slice(0,6).map(line).join(' | ')+l.errors.join(' | ');

module.exports=async function(){
  const s=suite('roles-compare'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roles-compare-test-'));
  const file=(n,v)=>{const p=path.join(tmp,n);fs.writeFileSync(p,JSON.stringify(v));return p;};
  try{
    const who=[];
    R.ROL_TABLE.forEach((x,i)=>who.push({login:'test.'+x.code,baseRole:BASES[i%BASES.length],signup:true,codes:[i%2?x.code:x.id]}));
    BASES.forEach(b=>who.push({login:'test.none.'+b.slice(0,5),baseRole:b,signup:true,codes:[]},{login:'test.lab.'+b.slice(0,5),baseRole:b,signup:true,codes:LABELS}));
    const all=await T.compare({people:T.outsideFile(file('people.json',who)),coarse:true}),by=n=>all.logins.find(l=>l.login===n);

    s.section('every built-in login, no codes: the same rights as before');
    if(!all.portal)console.log('    note: the HR portal is not compared on this node version');
    const built=all.logins.filter(l=>all.known.includes(l.login));
    s.ok('all '+all.known.length+' logins of js/auth.js are compared',built.length===all.known.length&&built.length>15);
    s.ok('on every side',all.app>150&&all.server>20&&(RULES_PENDING||Object.values(all.rules).every(n=>n>50))&&all.checks>=all.app+all.server,all.checks+' checks each');
    if(RULES_PENDING){
      console.log('    note: the rules files hold no role text yet: a role opens nothing in them');
      s.ok('neither rules file asks for a role while the role text is unpublished',['firestore.rules','firestore.hrm.rules'].every(f=>!/hasRole|token\.r\b|'r' in /.test(fs.readFileSync(path.join(ROOT,f),'utf8'))));
    }
    built.forEach((l,i)=>s.ok('login '+(i+1)+' ('+l.baseRole+')',!l.diffs.length&&!l.errors.length,l.diffs.length||l.errors.length?l.login+': '+text(l):undefined));

    s.eq('the look-only login has the new pages, and only those',seen.join(' || '),NEW_PAGES.join(' | '));

    s.section('made-up people');
    for(const b of BASES)s.ok(b+': no code, and both labels, change nothing',['none','lab'].every(k=>{const l=by('test.'+k+'.'+b.slice(0,5));return l&&!l.diffs.length&&!l.errors.length;}));
    for(const x of R.ROL_TABLE){
      const l=by('test.'+x.code),gained=l.diffs.filter(d=>d.gain&&d.side==='app').map(d=>d.check);
      const wrong=ROLE_CHECKS.filter(r=>gained.includes(r.check)&&!r.codes.includes(x.code)).map(r=>r.check);
      const lost=l.diffs.filter(d=>d.loss&&d.check!=='phone menu');            // the phone menu has room for four: one button takes the place of another
      const opens=x.kind!=='label'&&ROLE_CHECKS.some(r=>r.codes.includes(x.code));
      s.ok(x.code+': '+(opens?'opens what the table says and takes nothing away':'opens nothing'),!l.errors.length&&!wrong.length&&!lost.length&&(opens?gained.length>0:!l.diffs.length),
        wrong.length?'also opens '+wrong.join():lost.length||!opens&&l.diffs.length?text(l):undefined);
    }

    s.section('nothing left out');
    s.ok('every place that asks for a role is reached with each of its codes',all.coverage.sites>100&&!all.coverage.holes.length,all.coverage.holes.join(' | ')||all.coverage.sites+' places');
    s.eq('the pairs of sides all exist',all.mismatch.dead.join(' | '),'');
    s.eq('the same path in the two rules files opens for the same roles',all.mismatch.twins.join(' | '),'');
    const refused1=all.mismatch.out.flatMap(x=>x.refused.map(r=>x.what+': '+r)),byRules=/, firestore(\.hrm)?\.rules(, firestore\.hrm\.rules)? refuse$/;
    s.eq('no screen lets a role in that the server refuses'+(RULES_PENDING?'':', or the rules'),refused1.filter(r=>!RULES_PENDING||!byRules.test(r)).join(' | '),'');
    if(RULES_PENDING)s.ok('the rules refuse every role a screen opens, until their role text is published',refused1.length>50,refused1.length+' refusals');

    s.section('a wrong choice is found');
    const copy=path.join(tmp,'copy');T.copyTree(ROOT,copy);
    // the login that manages loans without being an owner holds the Operations Manager code here
    const app=require('./role-checks-table').openApp(require('./harness').loadApp,ROOT);
    const om=JSON.parse(app.run('JSON.stringify(USER_DEFS)')).filter(d=>d.role==='manager').map(d=>d.u).find(u=>{app.run(`session={u:${JSON.stringify(u)},role:'manager',r:[]}`);return app.run('!!_canManageLoans()');});
    const run=o=>T.compare(Object.assign({people:[{login:om,codes:['opm']}],after:copy,extras:false},o));
    {const r=await run();s.ok('before the mistake: the same for everybody',!r.logins.some(l=>l.diffs.some(d=>d.side==='app'||d.side==='server'||d.side==='portal')),r.wrong+' differences in the rules');}
    const planted=async(label,f,from,to,want)=>{
      const p=path.join(copy,f),was=fs.readFileSync(p,'utf8'),now=was.replace(from,to);
      if(now===was){s.ok(label,false,'nothing to change in '+f);return;}
      fs.writeFileSync(p,now);
      try{const r=await run({coarse:true,portal:/^hrm-portal/.test(f)}),bad=r.logins.filter(l=>l.diffs.length);s.ok(label,r.wrong>0&&want(bad),bad.map(l=>l.baseRole+' '+l.diffs.length).join(', ')||'not found');}
      finally{fs.writeFileSync(p,was);}
    };
    const only=(side,check)=>bad=>bad.length===1&&bad[0].login===om&&bad[0].diffs.some(d=>d.gain&&!d.loss&&d.side===side&&d.check===check);
    await planted('app: a check for Owners takes another role','js/hrm.js',/(function _canEditPolicy\(\).*?)gvHasRole\('own'\)/,"$1gvHasRole('own','opm')",only('app','_canEditPolicy()'));
    await planted('app: the old list is lost','js/hrm.js',/(function _canEditPolicy\(\)\{ return session&&\()\[[^\]]*\]\.includes\(session\.u\)\|\|/,'$1',bad=>bad.length===2&&bad.every(l=>l.baseRole==='owner'&&l.diffs.some(d=>d.loss&&d.check==='_canEditPolicy()')));
    await planted('server: a function for Owners takes another role','netlify/functions/board-seed.js','caller, "own"','caller, "opm"',only('server','board-seed'));
    const held=c=>`(signedIn() && 'r' in request.auth.token && request.auth.token.r is list && request.auth.token.r.hasAny(['${c}']))`;   // while the files have no hasRole()
    if(RULES_PENDING){
      await planted('rules: a helper for Owners takes another role','firestore.rules',/(function isAcctSuper\(\) \{ return signedIn\(\) && userEmail\(\) in \[[^\]]*\]);/,'$1 || '+held('opm')+';',only('firestore.rules','/acct_entries/{doc} delete'));
      await planted('rules: the role is asked besides the list, not instead of it','firestore.rules',/(function isManager\(\) \{\s*return signedIn\(\) && userEmail\(\) in \[[^\]]*\]);/,'$1 && '+held('mgr')+';',bad=>bad.some(l=>l.baseRole==='manager'&&l.diffs.some(d=>d.loss)));
    }else{
      await planted('rules: a helper for Owners takes another role','firestore.rules',/(function isAcctSuper\(\).*?)hasRole\('own'\)/,"$1hasRole('own,opm')",only('firestore.rules','/acct_entries/{doc} delete'));
      await planted('rules: the role is asked besides the list, not instead of it','firestore.rules',/(function isManager\(\)[^}]*?)\|\| hasRole/,'$1&& hasRole',bad=>bad.some(l=>l.baseRole==='manager'&&l.diffs.some(d=>d.loss)));
    }
    if(all.portal)await planted('portal: a check for Owners takes another role','hrm-portal/src/stores/shifts.ts',"session.has('own')","session.has('own', 'opm')",only('portal','shifts.isOwner'));
    {
      const p=path.join(copy,'js/hrm.js'),was=fs.readFileSync(p,'utf8');
      fs.writeFileSync(p,was.replace(/(function _canCheckPayslips\(.*?)'own'/,"$1'own','pck'")+"\nfunction testNewCheck(a,b){return !!a&&!!b&&gvHasRole('own');}\n");
      const r=await T.compare({after:copy,coarse:true,portal:false});
      s.ok('a new place that no check reaches is named',r.wrong===1&&/^js\/hrm\.js:\d+ is reached by no check$/.test(r.coverage.holes.join()),r.coverage.holes.join(' | '));
      s.ok('a button for a role the rules refuse is named',r.mismatch.out.some(x=>x.what==='check a payslip'&&x.refused.some(t=>/^app shows it to pck, firestore\.rules/.test(t))));
      fs.writeFileSync(p,was);
    }

    s.section('the files it takes');
    const refused=async(l,f,re)=>{let e='';try{await f();}catch(x){e=String(x.message);}s.ok(l,re.test(e),e||'accepted');};
    fs.mkdirSync(path.join(tmp,'repo/.git'),{recursive:true});
    await refused('a people file inside a git folder is refused',()=>T.outsideFile(file('repo/people.json',[])),/^Refused/);
    const quick=o=>T.compare(Object.assign({after:copy,extras:false,portal:false,coarse:true},o));
    await refused('an unknown role',()=>quick({people:[{login:'testa',baseRole:'worker',codes:['zzz']}]}),/Unknown role/);
    await refused('a version that is not there',()=>quick({base:'0000000000000000000000000000000000000001'}),/Cannot read the version/);
    const acc=await quick({people:[{login:'testa',baseRole:'worker',codes:['ppr','pck']}],accounts:[{username:'testa',role:'worker',status:'active'},{username:'testb',role:'store',status:'active'},{username:'testc',role:'worker',status:'disabled'}]});
    s.ok('accounts: active ones are compared, a login of both files once',['testa','testb'].every(u=>acc.logins.filter(l=>l.login===u).length===1)&&!acc.logins.some(l=>l.login==='testc')&&!acc.logins.find(l=>l.login==='testb').diffs.length);
    s.ok('two roles that may never be one person are named',acc.notes.some(n=>/ppr and pck/.test(n)));
    const ro=await quick({rolesOnly:true});
    s.ok('--roles-only is a report: gaps are listed, nothing is wrong',ro.wrong===0&&ro.logins.some(l=>l.diffs.some(d=>d.loss))&&/A report/.test(T.report(ro,true)));
  }catch(e){s.ok('suite ran to the end',false,String(e&&e.stack||e));}
  finally{fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});}
  return s;
};

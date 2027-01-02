/* Project Denim v2 phase 6 (Dec 2026): the role model js/pdv2-roles.js and what it gates.
   Held: PDV2RL_TABLE equals the email lists in firestore.rules (isDenimExternal, isProjectDenim, isDenimOwner, isDenimPartner, isDenimAccounts, isDenimRestock), database.rules.json and the
   USER_DEFS entries; the tab matrix and the capability matrix per role; the Babar audience builders never carry Groovy's 60% share, the Net Pool or a cost; a Babar-role render of the
   Statement and Parcels tabs (over the Stage 2 harness) shows no Groovy share anywhere (text, attributes, the print model, the Excel sheets); the stubs of Phases 5 are gone.
   NOT proved: the rules engine (tests/rules-emulator-denim.js), a real screen (the Playwright run), a real sign-in. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite,ROOT}=require('./harness');
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const RULES=read('firestore.rules').replace(/\r/g,'');
const emails=t=>[...t.matchAll(/'([a-z0-9_.]+@[a-z0-9.]+)'/g)].map(m=>m[1]).sort();
const fnBody=n=>{const i=RULES.indexOf('function '+n+'()');if(i<0)return'';const line=RULES.slice(i,RULES.indexOf('\n',i));if(/\}\s*$/.test(line))return line;return RULES.slice(i,RULES.indexOf('\n    }',i)+6);};
const GROOVY=/groovy|net pool|pool|60%|manufactur|trims|rto freight|marketing|polybag|babarPct/i;

module.exports=async function(){
  const s=suite('project-denim-roles');
  const C=vm.createContext({console});
  vm.runInContext(read('js/pdv2-roles.js')+';this.T=PDV2RL_TABLE;this.R=pdv2rlRole;this.can=pdv2rlCan;this.tabs=pdv2rlTabs;this.aud=pdv2rlAudience;this.ext=pdv2rlIsExternal;this.TABS=PDV2RL_TABS;this.CAN=PDV2RL_CAN;',C);
  const T=C.T,by=r=>T.filter(x=>x.role===r).map(x=>x.email).sort();

  s.section('the table equals the rules (by email)');
  s.ok('isDenimExternal() = the four real Babar Enterprise logins (babar, takhlique, accounts, restock rows)',J(emails(fnBody('isDenimExternal')))===J(['baberb26@gmail.com','takhlique@baberenterprises.biz','accounts@baberenterprises.biz','ahmed@baberenterprises.biz'].sort())&&J(emails(fnBody('isDenimExternal')))===J(by('babar').concat(by('accounts'),by('restock')).sort()));
  s.ok('isProjectDenim() = the owner and manager rows (afnan, ammar, mustafa)',J(emails(fnBody('isProjectDenim')))===J(by('owner').concat(by('manager')).sort()));
  s.ok('isDenimOwner() = the owner rows',J(emails(fnBody('isDenimOwner')))===J(by('owner')));
  s.ok('isDenimPartner() = the babar rows (baberb26 + takhlique); isDenimAccounts() = accounts; isDenimRestock() = restock',J(emails(fnBody('isDenimPartner')))===J(by('babar'))&&J(emails(fnBody('isDenimAccounts')))===J(by('accounts'))&&J(emails(fnBody('isDenimRestock')))===J(by('restock')));
  s.ok('staff usernames are the email local part (phBy binds <u>@groovy.op); the externals use their own domains, never @groovy.op, and the rules bind their `by` to the exact email (denimBy)',T.filter(r=>!C.ext(r.u)).every(r=>r.email===r.u+'@groovy.op')&&T.filter(r=>C.ext(r.u)).every(r=>!/@groovy\.op$/.test(r.email)&&r.email===r.email.toLowerCase()&&RULES.includes("u == '"+r.u+"'")||r.role==='restock'));
  const rtdb=read('database.rules.json');
  s.ok('database.rules.json excludes exactly the four external emails from attendance',J([...rtdb.matchAll(/auth\.token\.email != '([^']+)'/g)].map(m=>m[1]).sort())===J(by('babar').concat(by('accounts'),by('restock')).sort()));
  const auth=read('js/auth.js');
  const defs=vm.runInContext(auth.slice(auth.indexOf('const USER_DEFS=['),auth.indexOf('\n];',auth.indexOf('const USER_DEFS=['))+3)+';USER_DEFS',vm.createContext({}));
  s.ok('every table row has a USER_DEFS entry with the same email; the externals share the scoped role denim_partner',T.every(r=>defs.some(d=>d.u===r.u&&d.email===r.email))&&T.filter(r=>C.ext(r.u)).every(r=>defs.filter(d=>d.u===r.u)[0].role==='denim_partner')&&T.filter(r=>!C.ext(r.u)).every(r=>defs.filter(d=>d.u===r.u)[0].role!=='denim_partner'));
  s.ok('signedIn() excludes the externals the way it excludes QA',/function signedIn\(\)\s*\{\s*return request\.auth != null && !isQa\(\) && !isDenimExternal\(\);\s*\}/.test(RULES));

  s.section('roles');
  const r=u=>C.R(u);
  s.ok('afnan, ammar = owner; mustafa = manager; babar, takhlique, denim_accounts, denim_restock = their own role',r('afnan')==='owner'&&r('ammar')==='owner'&&r('mustafa')==='manager'&&r('babar')==='babar'&&r('takhlique')==='babar'&&r('denim_accounts')==='accounts'&&r('denim_restock')==='restock');
  s.ok('arfat, raees, uzaib, a worker, QA, empty and a non-string are none (fails closed)',['arfat','raees','uzaib','asghar','claude','',null,undefined,5,{}].every(u=>u===undefined?true:r(u)==='none')&&C.R('nobody')==='none');
  s.ok('a lookalike (Babar, babar , BABAR) is not babar',r('Babar')==='none'&&r('babar ')==='none'&&r('BABAR')==='none');

  s.section('tab matrix (plan-v2 section 2)');
  const tabs=u=>J(C.tabs(u));
  s.ok('owner: every tab plus Supplied (the import); manager: every tab but Supplied',tabs('afnan')===J(['overview','parcels','payments','statement','returns','ledger','costs','stock','restock','supplied'])&&tabs('mustafa')===J(['overview','parcels','payments','statement','returns','ledger','costs','stock','restock']));
  s.ok('Babar master (and takhlique, the same level): Overview, Parcels, Payments, Statement, Returns, Ledger, Costs, Stock, Restock',tabs('babar')===tabs('mustafa')&&tabs('takhlique')===tabs('babar'));
  s.ok('accounts: Overview, Parcels, Payments, Statement, Ledger, Costs (no Returns, no Stock, no Restock)',tabs('denim_accounts')===J(['overview','parcels','payments','statement','ledger','costs']));
  s.ok('restock: Restock only',tabs('denim_restock')===J(['restock']));
  s.ok('none: no tab',tabs('raees')==='[]');

  s.section('capabilities');
  const caps=u=>J(C.CAN[C.R(u)].slice().sort());
  s.ok('owner: write everything, propose costs, add and void payments; NOT decide',C.can('paymentAdd','afnan')&&C.can('paymentVoid','afnan')&&C.can('costPropose','afnan')&&!C.can('costDecide','afnan')&&C.can('registryWrite','afnan')&&C.can('settingsWrite','afnan'));
  s.ok('manager (mustafa): returns and registry and settings like the rules, no payments, no costs',C.can('returnsWrite','mustafa')&&C.can('registryWrite','mustafa')&&!C.can('paymentAdd','mustafa')&&!C.can('costPropose','mustafa')&&!C.can('costDecide','mustafa'));
  s.ok('Babar: can decide a cost proposal and comment; cannot write data (no payment, registry, returns, settings, proposal); never sees Groovy\'s share; sees reduced parcels',C.can('costDecide','babar')&&C.can('comment','babar')&&['paymentAdd','paymentVoid','costPropose','registryWrite','returnsWrite','settingsWrite','groovyShare','fullParcels'].every(c=>!C.can(c,'babar')));
  s.ok('accounts: add a payment, never void or decide; NEVER Groovy\'s share; reduced parcels',C.can('paymentAdd','denim_accounts')&&!C.can('paymentVoid','denim_accounts')&&!C.can('costDecide','denim_accounts')&&!C.can('groovyShare','denim_accounts')&&!C.can('fullParcels','denim_accounts')&&!C.can('registryWrite','denim_accounts'));
  s.ok('restock: no write, no share, no money capability at all',['paymentAdd','paymentVoid','costPropose','costDecide','registryWrite','returnsWrite','settingsWrite','groovyShare','fullParcels'].every(c=>!C.can(c,'denim_restock')));
  s.ok('only the Babar row can decide; only owners void; nobody outside the table can do anything (fails closed)',T.filter(x=>C.can('costDecide',x.u)).map(x=>x.u).join()==='babar,takhlique'&&T.filter(x=>C.can('paymentVoid',x.u)).map(x=>x.u).join()==='afnan,ammar'&&!C.can('see','raees')&&!C.can('see')&&!C.can('nonsense','afnan'));
  s.ok('audience: all four external logins get the babar builders; only owners and mustafa the owner ones',['babar','takhlique','denim_accounts','denim_restock'].every(u=>C.aud(u)==='babar')&&C.aud('afnan')==='owner'&&C.aud('ammar')==='owner'&&C.aud('mustafa')==='owner');
  s.ok('groovyShare belongs to owner and manager only: no external role holds it',T.filter(x=>C.can('groovyShare',x.u)).map(x=>x.u).join()==='afnan,ammar,mustafa'&&!C.CAN.babar.includes('groovyShare')&&!C.CAN.accounts.includes('groovyShare')&&!C.CAN.restock.includes('groovyShare'));
  // The login path: email -> USER_DEFS row (js/auth.js _authRestoreDecision, exact lowercased match) -> username -> role.
  const AC=vm.createContext({});vm.runInContext(auth.slice(auth.indexOf('const AUTH_QC_STATIONS='),auth.indexOf('\n',auth.indexOf('function authStationOff')))+'\n'+auth.slice(auth.indexOf('function _authRestoreDecision'),auth.indexOf('\n}\n',auth.indexOf('function _authRestoreDecision'))+3)+';this.D=_authRestoreDecision;',AC);
  const roleOfEmail=e=>{const d=AC.D({email:e},null,'1',null,defs).def;return d?C.R(d.u):'none';};
  s.ok('each real email resolves to its role; the casing the sign-in returns is lowercased first',roleOfEmail('baberb26@gmail.com')==='babar'&&roleOfEmail('takhlique@baberenterprises.biz')==='babar'&&roleOfEmail('accounts@baberenterprises.biz')==='accounts'&&roleOfEmail('ahmed@baberenterprises.biz')==='restock'&&roleOfEmail('BABERB26@GMAIL.COM')==='babar'&&roleOfEmail('Accounts@BaberEnterprises.biz')==='accounts');
  s.ok('lookalike emails resolve to none (suffix, subdomain, prefix, plus-tag, dots, spaces, the retired placeholders)',['baberb26@gmail.com.evil','baberb26@gmail.co','xbaberb26@gmail.com','baberb26+x@gmail.com','baber.b26@gmail.com','baberb26@mail.gmail.com','accounts@baberenterprises.biz.evil','accounts@evil.baberenterprises.biz','accounts@baberenterprises.bizz','ahmed@baberenterprises.com','takhlique@baberenterprises.biz ',' takhlique@baberenterprises.biz','takhlique@groovy.op','babar@groovy.op','denim_accounts@groovy.op','denim_restock@groovy.op','',null,undefined].every(e=>roleOfEmail(e)==='none'));
  s.ok('the four external logins are on USER_DEFS (denim_partner) and sign in by email too (doLogin maps an exact email to its username)',['baberb26@gmail.com','takhlique@baberenterprises.biz','accounts@baberenterprises.biz','ahmed@baberenterprises.biz'].every(e=>defs.some(d=>d.email===e&&d.role==='denim_partner'))&&/USER_DEFS\.find\(x=>String\(x\.email\|\|''\)\.toLowerCase\(\)===u\);\s*\n\s*if\(def\)u=def\.u;/.test(auth));
  s.ok('the rules match the capability matrix: payments create = owner or accounts; void = owner only; decision = partner only',/allow create: if \(isDenimOwner\(\) \|\| isDenimAccounts\(\)\)/.test(RULES)&&/allow update: if isDenimOwner\(\)\s*\n\s*&& resource\.data\.status == 'posted'/.test(RULES)&&/isDenimPartner\(\) && request\.resource\.data\.status in \['approved','rejected'\]/.test(RULES));

  s.section('Babar-facing builders never carry Groovy\'s share, the Net Pool or the costs');
  {
    const E=P._mkEnv({view:'statement',store:require('./project-denim-statement.test.js')._fixture?require('./project-denim-statement.test.js')._fixture():undefined});
    await E.page();await E.wait();
    const cols=E.R('JSON.stringify({st:PDV2MN_ST_COLS.babar.map(c=>c.h),pay:PDV2MN_PAY_COLS.babar.map(c=>c.h),pc:PDV2PC_EXPORT.babar.map(c=>c.h)})');
    s.ok('the babar column sets name none of it ('+cols.slice(0,80)+'…)',!GROOVY.test(cols.replace(/Cost recovery/g,'').replace(/40% share/g,'')));
    s.ok('the owner statement set DOES carry it (the test would not notice otherwise)',/Groovy 60%/.test(E.R('JSON.stringify(PDV2MN_ST_COLS.owner.map(c=>c.h))')));
    const rep=E.R('JSON.stringify(pdv2mnStmtReport(_pdPar.data.parcels,{from:"2026-12-01",to:"2026-12-31",label:"December",kind:"month"},"babar",null))');
    s.ok('the built statement report for babar carries no Groovy / Net Pool / cost text, figures included',!GROOVY.test(rep.replace(/Cost recovery/g,'').replace(/40% share/g,'')));
    const pay=E.R('JSON.stringify(pdv2mnPayReport(_pdPar.data.parcels,"2026-12-18",{from:"2026-12-01",to:"2026-12-31",label:"December",kind:"month"},"babar",{}))');
    s.ok('the built payments report for babar is clean',!GROOVY.test(pay));
    const sheets=E.R('JSON.stringify(pdStmtSheets(pdStmtBuild({parcels:_pdPar.data.parcels,month:"2026-12",raw:null}),"babar"))');
    s.ok('the Babar Excel (summary, per article, units) is clean: no Groovy, pool, cost columns',!GROOVY.test(sheets.replace(/Cost recovery/g,'').replace(/Babar 40% share/g,'').replace(/Babar 40%/g,'').replace(/Babar cost recovery/g,'').replace(/Term sheet 23 Sep 2026 \(not a binding contract\)/g,'')));
    s.ok('the owner Excel still has the full sheets (unchanged)',/Groovy 60%/.test(E.R('JSON.stringify(pdStmtSheets(pdStmtBuild({parcels:_pdPar.data.parcels,month:"2026-12",raw:null})))')));
    // the screen, as Babar: the role function is overridden AFTER the data is loaded (the fixture serves the raw loader), nothing else changes
    E.R("pdv2rlRole=()=>'babar'");E.R("_pdView='overview'");
    E.R("pdSetView('statement')");
    const html=()=>{const all=[];const walk=n=>{if(!n)return;if(n.attrs)all.push(J(n.attrs));if(n.className)all.push(n.className);(n.children||[]).forEach(walk);};walk(E.dom.main);return all.join(' ');};
    const txt=E.text();
    s.ok('Statement as Babar: text has the Babar receives tile and no Groovy share, Net Pool, cost line or reconciliation',/Babar receives/.test(txt)&&!/Groovy|Net Pool|60%|Manufacturing|Trims|RTO freight|Polybag|Reconciliation|Statement settings|shortfall/i.test(txt));
    s.ok('Statement as Babar: attributes and classes carry none of it either',!/groovy|pool/i.test(html()));
    E.R("pdSetView('parcels')");
    const pt=E.text();
    s.ok('Parcels as Babar: CN, units in this CN, customer name (not captured) and Total; no COD wording, no list-price, no mixed-money badge',/CN /.test(pt)&&/unit/.test(pt)&&/name not captured/.test(pt)&&/Total /.test(pt)&&!/COD /.test(E.rows().map(n=>n.textContent).join(' '))&&!/Mixed: Babar|list price/.test(pt));
    // the accounts login is on Babar's side too: same screen rules, same audience, same exports
    E.R("pdv2rlRole=()=>'accounts'");
    s.ok('accounts login: the audience of every print / export builder is babar, never owner',E.R('pdv2rlAudience()')==='babar'&&!E.R("pdv2rlCan('groovyShare')"));
    E.R("pdSetView('statement')");
    const at=E.text();
    s.ok('Statement as accounts: no Groovy share, Net Pool, cost line, reconciliation; attributes and classes clean',/Babar receives/.test(at)&&!/Groovy|Net Pool|60%|Manufacturing|Trims|RTO freight|Polybag|Reconciliation|Statement settings|shortfall/i.test(at)&&!/groovy|pool/i.test(html()));
    E.R("pdSetView('ledger')");E.R("pdSetView('costs')");
    s.ok('Ledger and Costs as accounts carry no Groovy share text',!/Groovy 60|Net Pool|60%/i.test(E.text()));
    E.R("pdSetView('parcels')");
    s.ok('Parcels as accounts: reduced rows (no COD, no list price)',!/COD /.test(E.rows().map(n=>n.textContent).join(' '))&&!/Mixed: Babar|list price/.test(E.text()));
    E.R("pdv2rlRole=()=>'afnan'");E.R("pdSetView('parcels')");
    s.ok('Parcels as an owner: the full rows are back (COD per row)',/COD /.test(E.text()));
  }

  s.section('the Phase 5 stubs are gone, no list of people lives anywhere else');
  {
    const all=['js/pdv2-ledger.js','js/pdv2-costs.js','js/pdv2-restock.js','js/project-denim.js','js/pdv2-ui.js','js/pdv2-money.js','js/pdv2-parcels.js','js/pdv2-overview.js'].map(f=>read(f)).join('\n');
    s.ok('no pdv2lgIsPartner / pdv2lgIsOwner / pdv2rsCanSee / _PD_USERS / PDV2LG_OWNERS left',!/pdv2lgIsPartner|pdv2lgIsOwner|pdv2rsCanSee|_PD_USERS|PDV2LG_OWNERS/.test(all));
    s.ok('no module but pdv2-roles.js names the people (afnan / ammar / mustafa / denim_* as quoted usernames; babar is also an audience key)',!/['"](afnan|ammar|mustafa|denim_accounts|denim_restock)['"]/.test(all.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'')));
    s.ok('script tags: roles and partner before pdv2-ui.js and project-denim.js, both precached',/pdv2-roles\.js[^>]*><\/script>\s*<script src="\/js\/pdv2-partner\.js[^>]*><\/script>\s*<script src="\/js\/pdv2-ui\.js/.test(read('index.html'))&&/'\/js\/pdv2-roles\.js'/.test(read('sw.js'))&&/'\/js\/pdv2-partner\.js'/.test(read('sw.js')));
    s.ok('the external loaders never touch a raw collection: pdv2-partner.js reads only the two projection collections',(read('js/pdv2-partner.js').match(/(?:getDocs?|collection)\(\s*(?:db,)?[^)]*\)/g)||[]).every(c=>/PDV2PN_(LEDGER|STOCK)/.test(c))&&!/shopify_|postex_|payslips/.test(read('js/pdv2-partner.js').replace(/\/\*[\s\S]*?\*\//g,'')));
  }
  return s;
};

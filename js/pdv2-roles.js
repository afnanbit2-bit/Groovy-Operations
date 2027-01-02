/* pdv2-roles (Dec 2026, Project Denim v2 phase 6): THE role model of the Denim page, in one place. Everything that asks "may this person see / do X" calls pdv2rl*; nothing else keeps a list of people.
   DISPLAY AND DECISIONS ONLY: no Firestore call, no DOM. The rules (firestore.rules) are the real gate; this file only decides what the screen offers. Mirror: firestore.rules isDenimExternal(),
   isProjectDenim(), isDenimOwner(), isDenimPartner(), isDenimAccounts(), isDenimRestock() BY EMAIL; tests/project-denim-roles.test.js holds the table and the rules lists equal.
   Roles: owner (afnan, ammar) | manager (mustafa: reads, receives returns, edits the registry) | babar (Babar's MASTER login: sees all tabs, writes only a decision / comment on a cost proposal) |
   accounts (ledger / payments / statement / print; adds a payment, never voids or decides) | restock (the Restock tab only) | none.
   Classic script, one shared scope: every global is pdv2rl* / _pdv2rl*. The four external logins are Babar Enterprise's REAL addresses (not @groovy.op); the owner creates their Auth users in the Console. Usernames (`babar`, `takhlique`, `denim_accounts`, `denim_restock`) are only
   the keys of this table and USER_DEFS. NONE of the four may see Groovy's 60% share: only owner and manager hold `groovyShare`. Change an email here AND in js/auth.js, firestore.rules, database.rules.json in one commit. */
const PDV2RL_TABLE=[
  {u:'afnan',email:'afnan@groovy.op',role:'owner'},
  {u:'ammar',email:'ammar@groovy.op',role:'owner'},
  {u:'mustafa',email:'mustafa@groovy.op',role:'manager'},
  {u:'babar',email:'baberb26@gmail.com',role:'babar'},
  {u:'takhlique',email:'takhlique@baberenterprises.biz',role:'babar'},
  {u:'denim_accounts',email:'accounts@baberenterprises.biz',role:'accounts'},
  {u:'denim_restock',email:'ahmed@baberenterprises.biz',role:'restock'}
];
// The tabs of each role, in display order (ids are pdSetView ids). Babar: every tab, but Ledger and Returns read-only, Costs approve / reject, Parcels reduced (see the capabilities).
const PDV2RL_TABS={
  owner:['overview','parcels','payments','statement','returns','ledger','costs','stock','restock','supplied'],
  manager:['overview','parcels','payments','statement','returns','ledger','costs','stock','restock'],
  babar:['overview','parcels','payments','statement','returns','ledger','costs','stock','restock'],
  accounts:['overview','parcels','payments','statement','ledger','costs'],
  restock:['restock'],
  qa:['overview','parcels','payments','statement','returns','ledger','costs','stock','restock','supplied']
};
// What each role may do. A capability a role lacks is simply absent: pdv2rlCan(x) is false by default (fails closed).
const PDV2RL_CAN={
  owner:['see','groovyShare','fullParcels','registryWrite','returnsWrite','settingsWrite','paymentAdd','paymentVoid','costPropose','intakeImport','comment'],
  manager:['see','groovyShare','fullParcels','registryWrite','returnsWrite','settingsWrite','comment'],
  babar:['see','costDecide','comment'],
  accounts:['see','paymentAdd','comment'],
  restock:['see'],
  qa:['see','groovyShare','fullParcels']   // the QA harness LOOKS at everything the owner sees and holds no write capability
};
function _pdv2rlSessionU(){return(typeof session!=='undefined'&&session&&typeof session.u==='string')?session.u:'';}
function _pdv2rlRow(u){
  const k=String(u===undefined?_pdv2rlSessionU():(typeof u==='string'?u:''));
  for(let i=0;i<PDV2RL_TABLE.length;i++)if(PDV2RL_TABLE[i].u===k)return PDV2RL_TABLE[i];
  return null;
}
// The role of a username (default: the signed-in session): owner | manager | babar | accounts | restock | none.
function pdv2rlRole(u){
  const r=_pdv2rlRow(u),w=u===undefined?_pdv2rlSessionU():u;
  if(gvUserHasRole(w,'own'))return'owner';
  if(r)return r.role;
  if(gvUserHasRole(w,'opm'))return'manager';
  // QA (qaCanLook, js/shared.js) is NOT in PDV2RL_TABLE (that table is held equal to the rules' email lists): it gets the view-only 'qa' role for ITSELF.
  return typeof qaCanLook==='function'&&qaCanLook()===true&&(u===undefined||u===_pdv2rlSessionU())?'qa':'none';
}
function pdv2rlCan(cap,u){
  const c=PDV2RL_CAN[pdv2rlRole(u)];
  return !!c&&c.indexOf(cap)>-1;
}
// Tab ids this person gets, in order ([] for none).
function pdv2rlTabs(u){return(PDV2RL_TABS[pdv2rlRole(u)]||[]).slice();}
function pdv2rlTabOk(id,u){return PDV2RL_TABS.hasOwnProperty(pdv2rlRole(u))&&PDV2RL_TABS[pdv2rlRole(u)].indexOf(id)>-1;}
// The four logins outside Groovy's own staff: they read the server-written projection, never the raw order / courier collections.
function pdv2rlIsExternal(u){const r=pdv2rlRole(u);return r==='babar'||r==='accounts'||r==='restock';}
// The column set / builder key of the report builders (js/pdv2-money.js, js/pdv2-parcels.js): every external login (babar, takhlique, accounts, restock) gets 'babar' (never Groovy's 60% share, never the Net Pool or the costs); owners and mustafa get 'owner'.
function pdv2rlAudience(u){return pdv2rlCan('groovyShare',u)?'owner':'babar';}

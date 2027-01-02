/* Groovy Operations — store-accounts.js
   Store Accounts (wave 1, Sept 2026): purchasing with rates → store
   inventory, vendor accounts (terms, aging, statement, rate card, Excel),
   metered consumables (water / gas daily logs → generated monthly bill),
   runner floats, money accounts (Cash and the banks: MCB, GROOVY MCB, UBL),
   month close, owner review.
   Run by Raees. Design: ACCOUNTS_PLAN.md. Replaces js/store-cash.js.

   Plain global classic script (no import/export). Loaded after js/store.js
   and shares its REST helpers: fsList, fsSet, fsAdd, _fsRunQuery, fsVal,
   safeId, allItems, loadStoreData, _storeDataLoaded; and shared.js:
   showToast, logActivity, uploadToCloudinary, session, currentPage.

   Rules this file holds to:
   - ONE entry shape (`acct_entries`), effects DERIVED by _acctEffect(). No
     balance is ever stored on an account; a month close stores a checkpoint.
   - Void, never edit. A voided row stays in the log, struck through.
   - Every user string reaches HTML through _acctEsc(). Colours are tokens.
   - Every date is local (YYYY-MM-DD), settable, defaulting to today. */

// ── State ──
let acctVendors=[];
let acctEntries=[];
let acctCloses=[];
let acctSettings=null;
let _acctMeterCache={};          // 'vendorId|YYYY-MM' → [logs]
let _acctLoaded=false;
let _acctLoading=null;
let _acctLoadErr=null;           // {cols:[...], quota:bool} when a read failed
let _acctBusy=false;

// page state
let _acctView='all';             // all | payables | a money-account key (cash, mcb, groovymcb, ubl)
let _acctPeriod={preset:'month',from:'',to:''};
let _acctFilter={type:'',vendor:'',q:''};
let _acctPage=0;
let _acctVendorId=null;
let _acctCategoryId=null;        // the category page (acct-category) being looked at
let _acctRunnerId=null;          // the runner page (acct-runner) being looked at
let _acctVendorTab='statement';
let _acctVendorRange={from:'',to:''};
let _acctConsVendor=null;
let _acctConsMonth='';
let _acctWizard=null;            // vendor wizard state
let _acctFormLines=[];           // purchase form lines (transient)
window._acctPhoto=window._acctPhoto||{};

// ── Constants ──
// THE ONE ORDERED LIST OF MONEY ACCOUNTS. Cash is the store drawer; every
// other entry is a BANK (bank:true). Until Oct 2026 there were exactly two,
// Cash and MCB ("other bank options are irrelevant", Sept 2026); Afnan then
// asked for two more: "UBL is a separate bank, GROOVY MCB is the second MCB
// account." Everything that used to special-case 'mcb' — the balances, the
// books and tabs, the tiles, every form's chips, the proof rule, the month
// close, the Excel sheets, the admin edit — iterates this list, so a bank
// added here appears everywhere. Keys are stored on entries (account,
// toAccount, via) and must never change: 'mcb' is every existing MCB row.
//   short — the column / chip / tab word;  proof — a payment or a runner
//   settlement from it needs the transfer proof attached;  sale — offered as
//   a gate-pass fabric sale's account (js/gatepass.js), which stays Cash / MCB.
const ACCT_ACCOUNTS=[
  {key:'cash',     label:'Cash in hand',    short:'Cash',       online:false,bank:false,proof:false,sale:true},
  {key:'mcb',      label:'MCB Bank',        short:'MCB',        online:true, bank:true, proof:true, sale:true},
  {key:'groovymcb',label:'GROOVY MCB Bank', short:'GROOVY MCB', online:true, bank:true, proof:true, sale:false},
  {key:'ubl',      label:'UBL Bank',        short:'UBL',        online:true, bank:true, proof:true, sale:false}
];
const ACCT_BANKS=ACCT_ACCOUNTS.filter(a=>a.bank);
// A vendor can also be paid from OUTSIDE the money accounts — a
// director settling a bill personally, a set-off, someone else covering
// it. Afnan (23 Sept 2026): "OTHER should be here as well but there is no
// credit debit account of other it is settled without a record." So a
// payment with account:'other' lowers the vendor's payable and moves
// neither Cash nor any bank. It is deliberately NOT in ACCT_ACCOUNTS: it has no
// balance, no book, no tile — _acctIsMoney() is what the engine asks.
const ACCT_OTHER={key:'other',label:'Other',short:'Other',sub:'settled outside Cash and the banks'};
const ACCT_TYPES={
  purchase:{label:'Purchase',        verb:'Record purchase'},
  payment:{label:'Payment',          verb:'Pay a vendor'},
  cash_in:{label:'Cash in',          verb:'Cash in (Cash / bank)'},
  transfer:{label:'Transfer',        verb:'Transfer between accounts'},
  float_out:{label:'Float out',      verb:'Give a float to a runner'},
  float_in:{label:'Float returned',  verb:'Change back from a runner'},
  runner_pay:{label:'Runner settled', verb:'Settle with a runner'},
  adjust:{label:'Adjustment',        verb:'Adjustment (owner)'},
  opening:{label:'Opening balance',  verb:''}
};
const ACCT_VENDOR_KINDS=[
  {key:'goods',      label:'Store items',      hint:'Thread, trims, packing — things that go on a shelf'},
  {key:'service',    label:'Services & work',  hint:'Maintenance, repairs, transport, labour'},
  {key:'utility',    label:'Recurring bill',   hint:'Water supply, internet, electricity — weekly or monthly'},
  {key:'consumable', label:'Daily consumable', hint:'Bottled water, gas — counted or weighed every day'}
];
const ACCT_TERM_MODES=[
  {key:'cash',    label:'Cash on delivery',  hint:'Paid when it arrives — never a balance'},
  {key:'credit',  label:'Credit',            hint:'Paid after N days; a running balance'},
  {key:'monthly', label:'Monthly account',   hint:'One bill a month, on a fixed day'},
  {key:'weekly',  label:'Weekly account',    hint:'One bill a week, on a fixed weekday'}
];
const _ACCT_WEEKDAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const ACCT_DEFAULTS={
  approvalLimit:0,            // 0 = off
  receiptRequiredAbove:2000,  // purchase/payment above this with no photo → needs review
  floatWarnDays:3,
  floatRedDays:7,
  categories:['Store purchase','Maintenance & repairs','Wages','Advances','Office & stationery','Fuel & transport','Utilities','Other'],
  runners:['Noman'],
  payDays:[3,6]               // weekdays the store settles vendors on: Wednesday and Saturday (Afnan, 23 Sept 2026)
};
const ACCT_PAGE_SIZE=40;
// Which categories are VENDOR-based (Afnan, 24 Sept 2026, ticking Store
// purchase and Other on a screenshot and crossing out the rest): a bill
// under any other category is asked "does it have a vendor?" and may name
// a free-text payee instead. Advances is a plain category for now — to be
// connected to HRM advances later. Matched case-folded; a category not on
// this list (one Raees added) defaults to no vendor, and the form still asks.
const ACCT_VENDOR_CATS=['Store purchase','Other'];
function _acctCatHasVendor(cat){const k=String(cat||'').trim().toLowerCase();return ACCT_VENDOR_CATS.some(c=>c.toLowerCase()===k);}
// A bill with NO vendor must carry its photo above this — the bill is the
// only proof of the transaction (Afnan: "take a photo above 1000 RS other
// then that its optional"). Separate from receiptRequiredAbove, which only
// flags for review; this one refuses.
const ACCT_NOVENDOR_PHOTO_ABOVE=1000;

// ── Permissions (nav/UI; firestore.rules `isStoreAccounts()` is the boundary) ──
function _acctCanView(){return !!session&&(session.role==='owner'||session.role==='manager'||session.role==='store');}
function _acctCanEntry(){return !!session&&(session.role==='owner'||session.role==='store');}
function _acctCanAdmin(){return !!session&&session.role==='owner';}
// SUPER — Afnan and Ammar, by USERNAME (the Sept 2026 grant shape: never
// a role — widened to Ammar on 25 Sept 2026, Afnan: "give ammar the same
// access as i do"). The people who may EDIT an entry in place, DELETE one,
// delete a vendor, reopen a closed month, or wipe the module. Every route
// through here is a correction tool, not a workflow: Raees voids, owners
// review, these two repair. Mirror: firestore.rules isAcctSuper().
const _ACCT_SUPER_USERS=['afnan','ammar'];
function _acctIsSuper(){return !!session&&(_ACCT_SUPER_USERS.includes(session.u)||gvHasRole('own'));}
// Kept under the old name so js/shared.js's four nav sites need no rename.
function _canViewCash(){return _acctCanView();}

// ── OUTSIDE WORK: printing, embroidery, sublimation and garment dye vendors (Afnan, 28 Dec 2026) ──
// Their balances and bills are for the three below only, by USERNAME. Any other login (Raees, Arfat) keeps the
// name, the contact and the gate passes. What such a login may not see is taken OUT of acctVendors, acctEntries and
// acctCloses as soon as it is read, so every list, total, search, form and export leaves it out by itself.
// This is the app only: firestore.rules still let any signed-in login read acct_entries and acct_vendors.
// The same three keep Accounts > Vendors (js/vendor-accounts*.js), where the rule vbWho() and netlify/functions/vendor-proof.js hold them too.
const ACCT_OUTSIDE_USERS=['afnan','ammar','mustafa'];
const _ACCT_OUT_WAIT_MS=8000;     // the page waits this long for the gate passes that say who does outside work
function _acctSeesOutside(){return !!session&&(ACCT_OUTSIDE_USERS.includes(session.u)||gvHasRole('own','opm'))||typeof qaCanLook==='function'&&qaCanLook();}   // the test login looks; its saves are refused
// The usual four by name, whatever else is loaded: Asghar Printing, Nisa Embroidery / Al-Nisa, Aqib Sublimation, Febknit.
const _ACCT_OUT_FIXED=/^(asghar$|asghar(ali)?print|nisa$|alnisa|nisaemb|aqib$|aqibsub|febknit)/;
function _acctOutFixed(name){return _ACCT_OUT_FIXED.test(String(name||'').toLowerCase().replace(/[^a-z0-9]+/g,''));}
let _acctOutMemo=null;
// Who else does outside work, as gate pass party keys: vendors on garment passes of a PO for one of the four jobs, on the
// jobs of a PO and on a product, as far as this login has them in memory. The parties' aliases tie the spellings together.
function _acctOutKeys(){
  const passes=typeof allPasses!=='undefined'&&allPasses||[],pos=typeof allPOs!=='undefined'&&allPOs||[],parties=typeof _gpp!=='undefined'&&_gpp.parties||[],art=typeof _plibD!=='undefined'&&_plibD&&_plibD.art||null;
  const m=_acctOutMemo,src=[passes,passes.length,pos,pos.length,parties,art];
  if(m&&src.every((x,i)=>x===m.src[i]))return m;
  const keys=new Set(),am=typeof gpcAliasMap==='function'?gpcAliasMap(parties).map:null;
  const keyOf=n=>typeof gpcPartyKey==='function'?gpcResolveKey(gpcPartyKey(n),am):'';
  const add=n=>{const k=keyOf(n);if(k)keys.add(k);};
  for(const p of parties)if([p.key,p.name].concat(p.aliases||[]).some(_acctOutFixed))keys.add(p.key);
  if(typeof vgpKindOf==='function')for(const p of passes)if(p&&!p.voided&&!p.cancelled&&vgpKindOf(p))add(p.partyId||p.dest);
  if(typeof vgpJobs==='function')for(const po of pos)for(const j of vgpJobs(po))add(j.vendor);
  if(art)for(const a of Object.values(art))for(const w of Object.values(a&&a.work||{}))if(w&&w.vendor&&!/^(unknown|not known|none|-+)$/i.test(w.vendor.trim()))add(w.vendor);
  return _acctOutMemo={src,keys,keyOf};
}
function _acctOutName(name){if(!name)return false;const o=_acctOutKeys();return _acctOutFixed(name)||o.keys.has(o.keyOf(name));}
// `outside` on the vendor is set by Afnan or Ammar in the profile: true or false; without it the name decides. "No" never opens the usual four.
function _acctOutVendor(v){return !!v&&(_acctOutFixed(v.name)||v.outside===true||(v.outside!==false&&_acctOutName(v.name)));}
function _acctOutEntry(e){
  if(!e)return false;
  if(e.vendorId&&_acctOutside.some(v=>v._id===e.vendorId))return true;
  if(_acctSeesOutside())return false;
  if(e.vendorId){const v=_acctVendor(e.vendorId);if(v)return _acctOutVendor(v);if(!e.vendorName)return true;}   // a vendor nobody can name is not shown
  return _acctOutName(e.vendorName||e.payee);
}
let _acctOutside=[];              // the vendors taken out: {_id,name,contact,active} and moved when they moved, never money
// ── MOVED: a vendor whose account is kept in Accounts > Vendors (js/vendor-accounts-core.js). An owner's set-up writes moved:{day,at,by} on the store vendor, no money, so every
// login knows it from the list it reads anyway. It leaves these pages for EVERYONE the way outside work leaves them for Raees; Cash, banks and floats keep what was paid. The month
// close still needs what the store owes it, so the three who see everything keep its old rows apart; _acctBalances(day,true) adds them.
const ACCT_MOVED_LINE='Vendors kept in Accounts > Vendors are not included.';
let _acctMovedRows=[],_acctMovedPay={};
const _acctIsMoved=v=>!!(v&&v.moved);
const _acctSameName=(a,b)=>!!a&&String(a).trim().toLowerCase().replace(/\s+/g,' ')===String(b||'').trim().toLowerCase().replace(/\s+/g,' ');
function _acctMovedName(name){return _acctOutside.some(v=>v.moved&&_acctSameName(v.name,name));}
let _acctOutFloats=new Set();     // floats that carry an outside work bill this login does not see
// What their payments did to Cash, a bank or a float, and nothing else: no vendor, no id, no note. Only the balances read it, so
// Raees's Cash in hand is the drawer he counts. Everything that lists or adds up entries reads acctEntries and does not know it.
let _acctOutMoney=[];
function _acctHideOutside(){
  const all=_acctSeesOutside();
  for(const v of acctVendors)if(_acctIsMoved(v)||!all&&_acctOutVendor(v))_acctOutside.push(Object.assign({_id:v._id,name:v.name,contact:v.contact||{},active:v.active},_acctIsMoved(v)?{moved:v.moved}:{}));
  if(all&&!_acctOutside.length)return;
  acctVendors=acctVendors.filter(v=>!_acctOutside.some(o=>o._id===v._id));
  acctEntries=acctEntries.filter(e=>{if(!_acctOutEntry(e))return true;if(all)_acctMovedRows.push(e);else if(e.floatId&&e.status!=='void')_acctOutFloats.add(e.floatId);
    const fx=_acctEffect(e);if(fx.floatUsed||fx.floatBack||ACCT_ACCOUNTS.some(a=>fx[a.key]))_acctOutMoney.push({type:e.type,status:e.status,date:e.date,month:e.month,ts:e.ts,account:e.account,toAccount:e.toAccount,source:e.source,floatId:e.floatId,person:e.person,amount:e.amount});
    return false;});
  const cl=_acctLastClose(),gone=all?id=>_acctOutside.some(v=>v._id===id):id=>!acctVendors.some(v=>v._id===id);
  if(all&&cl&&cl.payables)for(const id of Object.keys(cl.payables))if(gone(id))_acctMovedPay[id]=cl.payables[id];
  acctCloses=acctCloses.map(c=>c.payables?Object.assign({},c,{payables:Object.fromEntries(Object.entries(c.payables).filter(([id])=>!gone(id)))}):c);
}
const ACCT_OUT_BAL_LINE='The balance also includes payments that are not listed here.';
function _acctOutLive(){const cl=_acctLastClose();return _acctOutMoney.filter(e=>!cl||e.month>cl.month);}
// The rows of one book, oldest first, with the unlisted payments put where they belong, so the running balance is the real one. `.type` with no `_id` = not listed.
function _acctOutMerge(list,view,from,to){
  const l=_acctIsMoney(view)?_acctOutLive().filter(e=>e.date>=from&&e.date<=to&&_acctEffect(e)[view]):[];
  return l.length?list.concat(l).sort((a,b)=>String(a.date).localeCompare(String(b.date))||(a.ts||0)-(b.ts||0)):list;
}
// The store login reads no gate passes at sign-in, so they are read here, beside the ledger. Never rejects.
function _acctOutReady(){
  if(_acctSeesOutside())return null;
  const l=[];
  if(typeof gppLoad==='function')l.push(gppLoad(false));
  if(typeof gplEnsureLoaded==='function')l.push(gplEnsureLoaded());
  const all=Promise.all(l.filter(Boolean).map(p=>p.catch(()=>{})));
  let late=false,to;
  all.then(()=>{clearTimeout(to);if(late){_acctHideOutside();_acctRerender();}});
  return Promise.race([all,new Promise(ok=>{to=setTimeout(()=>{late=true;ok();},_ACCT_OUT_WAIT_MS);})]);
}
const _ACCT_OUT_FLOAT='An outside work bill was paid from this float, so only Afnan or Ammar can change or void it.';
const ACCT_OUT_LINE='Outside work vendors are not included.';
const _ACCT_OUT_NO='Afnan or Ammar records the bills and payments of outside work vendors (printing, embroidery, sublimation, garment dye).';
const _ACCT_MOVED_NO='This vendor is kept in Accounts > Vendors now.';
// True, and says why, when this login asked for the money of an outside work vendor.
// The same for a new or changed entry: the vendor by its id, or typed by name.
function _acctOutWrite(e){
  const why=_acctOutside.some(v=>v.moved&&v._id===e.vendorId)||_acctMovedName(e.vendorName||e.payee)?_ACCT_MOVED_NO+' Record it there.':_acctOutEntry(e)?_ACCT_OUT_NO:'';
  if(why)showToast(why,true);return !!why;
}
function _acctOutRefuse(id){const o=id&&_acctOutside.find(v=>v._id===id);if(!o)return false;showToast(o.moved?_ACCT_MOVED_NO:'This is an outside work vendor. Only Afnan, Ammar and Mustafa see the bills and the balance.',true);return true;}
function _acctOutFormHint(){const t=!_acctOutside.length?'':_acctSeesOutside()?'Vendors kept in Accounts > Vendors are not listed.':'Outside work vendors are not listed. '+_ACCT_OUT_NO;return t?`<div style="font-size:13px;color:var(--muted);margin-top:4px">${t}</div>`:'';}
// What a page or a file says it leaves out, one line each; [] when nothing is left out.
function _acctOutLines(){const l=_acctSeesOutside()?(_acctOutside.length?[ACCT_MOVED_LINE]:[]):[ACCT_OUT_LINE];return l.length&&_acctOutLive().length?l.concat(ACCT_OUT_BAL_LINE):l;}
function _acctOutNote(){const l=_acctLoaded?_acctOutLines():[];return l.length?`<div class="acct-outnote">${_acctEsc(l.join(' '))}</div>`:'';}

// ── Helpers ──
function _acctEsc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function _acctPKR(n){const v=Math.abs(Math.round(n||0));return (n<0?'−':'')+'₨'+v.toLocaleString('en-PK');}
// A rate keeps its paisa (33.33 per piece): only money totals are whole rupees.
function _acctRatePKR(n){return '₨'+(Math.round((Number(n)||0)*100)/100).toLocaleString('en-PK',{maximumFractionDigits:2});}
function _acctSigned(n){if(!n)return '';return (n>0?'+':'−')+'₨'+Math.abs(Math.round(n)).toLocaleString('en-PK');}
function _acctPad(n){return String(n).padStart(2,'0');}
// LOCAL day, never the UTC ISO string (which names yesterday before 5am PKT).
function _acctDayStr(d){return d.getFullYear()+'-'+_acctPad(d.getMonth()+1)+'-'+_acctPad(d.getDate());}
function _acctToday(){return _acctDayStr(new Date());}
function _acctMonthOf(date){return String(date||'').slice(0,7);}
function _acctThisMonth(){return _acctMonthOf(_acctToday());}
function _acctAddDays(date,n){const d=new Date(date+'T00:00:00');d.setDate(d.getDate()+n);return _acctDayStr(d);}
function _acctDaysBetween(a,b){return Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000);}
function _acctDayAdd(d,n){const x=new Date(d+'T00:00:00');x.setDate(x.getDate()+n);return _acctDayStr(x);}
function _acctWeekdayOf(d){return new Date(d+'T00:00:00').getDay();}
// The most recent date on or before `today` that falls on `weekday` (0=Sunday).
function _acctLastWeekday(today,weekday){const back=(_acctWeekdayOf(today)-weekday+7)%7;return _acctDayAdd(today,-back);}
// The store's payable days (settings), as sorted weekday numbers.
function _acctPayDays(){const p=_acctSettings().payDays;const out=(Array.isArray(p)?p:[]).map(Number).filter(n=>n>=0&&n<=6);return (out.length?out:ACCT_DEFAULTS.payDays).slice().sort((a,b)=>a-b);}
function _acctIsPayDay(today){return _acctPayDays().includes(_acctWeekdayOf(today));}
// The next payable day on or after `today`.
function _acctNextPayDay(today){const wd=_acctWeekdayOf(today);const ahead=Math.min(..._acctPayDays().map(d=>(d-wd+7)%7));return _acctDayAdd(today,ahead);}
// A weekly account bills on these weekdays: its own list, a legacy single
// `billWeekday`, else the store's payable days.
function _acctBillDays(t){t=t||{};if(Array.isArray(t.billWeekdays)&&t.billWeekdays.length)return t.billWeekdays.map(Number).filter(n=>n>=0&&n<=6).sort((a,b)=>a-b);const one=parseInt(t.billWeekday);if(one>=0&&one<=6)return [one];return _acctPayDays();}
function _acctDaysLabel(days){return days.map(d=>_ACCT_WEEKDAYS[d]).join(' & ');}
function _acctMonthAdd(mo,n){const [y,m]=mo.split('-').map(Number);const d=new Date(y,m-1+n,1);return d.getFullYear()+'-'+_acctPad(d.getMonth()+1);}
function _acctMonthLabel(mo){const d=new Date(mo+'-01T00:00:00');return isNaN(d)?mo:d.toLocaleDateString('en-PK',{month:'long',year:'numeric'});}
function _acctDateLabel(date){const d=new Date(date+'T00:00:00');return isNaN(d)?date:d.toLocaleDateString('en-PK',{day:'2-digit',month:'short',year:'2-digit'});}
function _acctDaysInMonth(mo){const [y,m]=mo.split('-').map(Number);return new Date(y,m,0).getDate();}
function _acctSettings(){return Object.assign({},ACCT_DEFAULTS,acctSettings||{});}
function _acctAccount(key){return ACCT_ACCOUNTS.find(a=>a.key===key)||null;}
function _acctAccountLabel(key){const a=_acctAccount(key);return a?a.short:(key===ACCT_OTHER.key?ACCT_OTHER.short:(key||'—'));}
function _acctIsMoney(key){return !!_acctAccount(key);}
function _acctIsBank(key){const a=_acctAccount(key);return !!(a&&a.bank);}
// A payment / runner settlement from this account must carry its proof.
function _acctNeedsProof(key){const a=_acctAccount(key);return !!(a&&a.proof);}
// {cash:0, mcb:0, …} — one slot per money account, so a new key is never NaN.
function _acctZeroAccounts(){const o={};for(const a of ACCT_ACCOUNTS)o[a.key]=0;return o;}
// How a cash in ARRIVED (`via`): physical cash, or a transfer into a bank.
// Stored as 'cash' or a bank key ('mcb' on every row before Oct 2026).
function _acctViaText(v){return _acctIsBank(v)?_acctAccountLabel(v)+' transfer':'cash';}
// The accounts a gate-pass fabric sale may post to (unchanged: Cash / MCB).
function _acctSaleAccounts(){return ACCT_ACCOUNTS.filter(a=>a.sale);}
// A month close's checkpoint for one account. Closes written before Oct 2026
// carry cashBook / mcbBook only; newer ones also carry books:{key:amt}.
function _acctCloseBook(cl,key){
  if(!cl)return 0;
  if(cl.books&&typeof cl.books==='object'&&Number.isFinite(Number(cl.books[key])))return Number(cl.books[key]);
  return Number(cl[key+'Book'])||0;
}
function _acctVendor(id){return acctVendors.find(v=>v._id===id)||null;}
// A bill with no vendor names who it was paid to (`payee`, free text); it
// reads through the same helper so the ledger, the category page and the
// Excel sheets show it where a vendor's name would sit.
function _acctVendorName(e){return e.vendorName||(_acctVendor(e.vendorId)||{}).name||e.payee||'';}
function _acctById(id){return acctEntries.find(e=>e._id===id)||null;}
function _acctUser(){return {by:(session&&(session.u||session.name))||'',byName:(session&&session.name)||''};}
function _acctIsPhone(){try{return window.matchMedia('(max-width:600px)').matches;}catch(_){return false;}}
// logActivity is async in the app but a plain recorder in the node harness —
// so the promise is guarded rather than chained, and a logging failure can
// never fail the entry it describes.
function _acctLog(action,detail){try{const p=logActivity(action,detail);if(p&&typeof p.catch==='function')p.catch(()=>{});}catch(_){}}

// ── Loading (never rejects; a refused read renders an error card) ──
async function _acctSafe(col,fn,fallback){
  try{return {col,ok:true,val:await fn()};}
  catch(e){console.error('[store-accounts] '+col,e);return {col,ok:false,err:e,val:fallback};}
}
async function _acctQueryRange(col,field,from){
  return _fsRunQuery(col,{from:[{collectionId:col}],
    where:{fieldFilter:{field:{fieldPath:field},op:'GREATER_THAN_OR_EQUAL',value:fsVal(from)}},
    orderBy:[{field:{fieldPath:field},direction:'ASCENDING'}],limit:5000});
}
async function loadAccountsData(force){
  if(_acctLoaded&&!force)return;
  if(_acctLoading)return _acctLoading;
  _acctLoading=(async()=>{
    _acctLoadErr=null;
    const ready=_acctOutReady();
    const [v,s,c]=await Promise.all([
      _acctSafe('acct_vendors',()=>fsList('acct_vendors',300),[]),
      _acctSafe('acct_settings',()=>fsList('acct_settings',10),[]),
      _acctSafe('acct_closes',()=>fsList('acct_closes',300),[])
    ]);
    const vendors=v.val||[];
    acctSettings=(s.val||[]).find(d=>d._id==='main')||null;
    const closes=(c.val||[]).sort((a,b)=>String(a.month).localeCompare(String(b.month)));
    // Entries: everything after the latest close, or the whole ledger when
    // nothing has been closed yet (paged by fsList, never one body).
    const last=closes.length?closes[closes.length-1].month:null;
    const e=await _acctSafe('acct_entries',()=>last?_acctQueryRange('acct_entries','month',_acctMonthAdd(last,1)):fsList('acct_entries',500),[]);
    if(ready)await ready;
    acctVendors=vendors;acctCloses=closes;acctEntries=(e.val||[]);_acctOutside=[];_acctOutFloats=new Set();_acctOutMoney=[];_acctMovedRows=[];_acctMovedPay={};
    _acctHideOutside();
    _acctSort(acctEntries);
    const failed=[v,s,c,e].filter(r=>!r.ok);
    if(failed.length){
      _acctLoadErr={cols:failed.map(r=>r.col),quota:failed.some(r=>r.err&&(r.err.quota||/429/.test(String(r.err.message||''))))};
    }
    _acctLoaded=true;
    _acctLoading=null;
  })();
  return _acctLoading;
}
function _acctSort(list){list.sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.ts||0)-(a.ts||0));return list;}
async function _acctMeterLogs(vendorId,month,force){
  const key=vendorId+'|'+month;
  if(_acctMeterCache[key]&&!force)return _acctMeterCache[key];
  const rows=await _fsRunQuery('acct_meter_logs',{from:[{collectionId:'acct_meter_logs'}],
    where:{compositeFilter:{op:'AND',filters:[
      {fieldFilter:{field:{fieldPath:'vendorId'},op:'EQUAL',value:fsVal(vendorId)}},
      {fieldFilter:{field:{fieldPath:'month'},op:'EQUAL',value:fsVal(month)}}]}},limit:100});
  _acctMeterCache[key]=rows;
  return rows;
}

// ── The derivation engine ──
// An entry's effect on every money account (ACCT_ACCOUNTS), the vendor's
// payable and a runner's float. ONE definition: the ledger table, every book, the
// vendor statement, the KPI tiles and the Excel exports all read this.
function _acctEffect(e){
  const fx=Object.assign(_acctZeroAccounts(),{payable:0,floatOut:0,floatUsed:0,floatBack:0,runnerPaid:0});
  if(!e||e.status==='void'||e.status==='pending')return fx;
  const a=Math.round(e.amount||0);
  const acc=e.account;
  switch(e.type){
    case 'purchase':
      if(e.source==='credit')fx.payable+=a;
      else if(e.source==='float')fx.floatUsed+=a;
      else if(_acctIsMoney(acc))fx[acc]-=a;
      break;
    // 'other' on a payment: the payable drops, no money account moves
    case 'payment':   if(_acctIsMoney(acc))fx[acc]-=a; fx.payable-=a; break;
    case 'cash_in':   if(_acctIsMoney(acc))fx[acc]+=a; break;
    case 'transfer':  if(_acctIsMoney(acc))fx[acc]-=a; if(_acctIsMoney(e.toAccount))fx[e.toAccount]+=a; break;
    case 'float_out': if(_acctIsMoney(acc))fx[acc]-=a; fx.floatOut+=a; break;
    case 'float_in':  if(_acctIsMoney(acc))fx[acc]+=a; fx.floatBack+=a; break;
    // paying a runner back what they spent over the float; 'other' settles it with no money movement
    case 'runner_pay':if(_acctIsMoney(acc))fx[acc]-=a; fx.runnerPaid+=a; break;
    case 'adjust':    if(_acctIsMoney(acc))fx[acc]+=Math.round(e.amount||0); break;   // signed
    case 'opening':   fx.payable+=a; break;
  }
  return fx;
}
function _acctLastClose(){return acctCloses.length?acctCloses[acctCloses.length-1]:null;}
// Posted entries. A closed month is already inside the checkpoint, so its
// entries are skipped unless a caller wants history (the rate card does).
// While an edit form is open, the entry being edited is left out, so every
// balance the form shows or checks answers "as if this entry were not there"
// — a payment that settled a vendor in full must not read that vendor as
// owing nothing. Set by the edit forms only; cleared whenever a modal closes
// or a different one opens (_acctModal).
let _acctEditId=null;
let _acctEditPreview=null;
function _acctLive(includeClosed){const cl=_acctLastClose();const ok=e=>e.status!=='void'&&e.status!=='pending'&&(includeClosed||!cl||e.month>cl.month);const out=acctEntries.filter(e=>ok(e)&&(!_acctEditId||e._id!==_acctEditId)&&(!_acctEditPreview||e._id!==_acctEditPreview._id));if(_acctEditPreview&&ok(_acctEditPreview))out.push(_acctEditPreview);return out;}
// Balances as of now (or up to and including `upToDate`), starting from the
// last close's checkpoint. Returns {cash,mcb,groovymcb,ubl (one per money
// account),payables:{vendorId:amt},floats:{floatId:{...}}}.
// whole: what the store owes the moved vendors too (the month close).
function _acctBalances(upToDate,whole){
  const cl=_acctLastClose();
  const b={payables:Object.assign({},cl&&cl.payables||{},whole?_acctMovedPay:null),floats:{}};
  for(const a of ACCT_ACCOUNTS)b[a.key]=_acctCloseBook(cl,a.key);
  for(const e of _acctLive().concat(_acctOutLive())){
    if(upToDate&&e.date>upToDate)continue;
    const fx=_acctEffect(e);
    for(const a of ACCT_ACCOUNTS)b[a.key]+=fx[a.key];
    if(e.vendorId&&fx.payable)b.payables[e.vendorId]=(b.payables[e.vendorId]||0)+fx.payable;
    // The float_out is the authority on who holds a float and what for: a
    // bill iterated before it (entries run newest first) opens the slot with
    // the BILL's person and no category, so those are taken from here.
    if(e.type==='float_out'){const f=b.floats[e._id]=b.floats[e._id]||{id:e._id,out:0,used:0,back:0};f.person=e.person;f.date=e.date;f.category=e.category||'';f.out+=fx.floatOut;}
    if(e.floatId&&(fx.floatUsed||fx.floatBack)){const f=b.floats[e.floatId]=b.floats[e.floatId]||{id:e.floatId,person:e.person,date:e.date,out:0,used:0,back:0};f.used+=fx.floatUsed;f.back+=fx.floatBack;}
  }
  if(whole)for(const e of _acctMovedRows){const p=_acctEffect(e).payable;if(e.vendorId&&p&&!(upToDate&&e.date>upToDate)&&!(cl&&e.month<=cl.month))b.payables[e.vendorId]=(b.payables[e.vendorId]||0)+p;}
  for(const a of ACCT_ACCOUNTS)b[a.key]=Math.round(b[a.key]);
  return b;
}
function _acctOpenFloats(){
  const b=_acctBalances();
  return Object.values(b.floats).map(f=>Object.assign({},f,{left:f.out-f.used-f.back})).filter(f=>f.left>0).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
// What the store OWES each runner: every bill paid from a float beyond
// what the float held (Afnan, 24 Sept 2026: "it is a credit transaction
// until it is settled by anyone"), less what has since been settled with
// them (`runner_pay`). DERIVED like every other balance — nothing stored.
// An overspent float has left<0, so it is already closed to more bills;
// the excess lives here. Keyed by the runner's case-folded name; the
// display name is the float's own spelling.
function _acctRunnerOwed(upToDate){
  const b=_acctBalances(upToDate);
  const out={};
  const slot=(name)=>{const k=_acctRunnerKey(name);if(!k)return null;return out[k]=out[k]||{key:k,name,over:0,paid:0,owed:0};};
  for(const f of Object.values(b.floats)){
    const over=Math.max(0,f.used+f.back-f.out);
    if(over){const r=slot(f.person);if(r)r.over+=over;}
  }
  for(const e of _acctLive()){
    if(e.type!=='runner_pay')continue;
    if(upToDate&&e.date>upToDate)continue;
    const r=slot(e.person);if(r)r.paid+=Math.round(e.amount||0);
  }
  for(const r of Object.values(out))r.owed=Math.max(0,r.over-r.paid);
  return out;
}
function _acctRunnerOwedTo(name){const r=_acctRunnerOwed()[_acctRunnerKey(name)];return r?r.owed:0;}
function _acctTotalRunnerOwed(){return Object.values(_acctRunnerOwed()).reduce((s,r)=>s+r.owed,0);}
function _acctTotalPayables(){const b=_acctBalances();return Object.values(b.payables).reduce((s,v)=>s+Math.max(0,v),0);}
function _acctVendorBalance(vendorId){const b=_acctBalances();return Math.round(b.payables[vendorId]||0);}

// FIFO aging: payments settle the oldest credit purchases first. Returns the
// unpaid purchases with how much of each is still open, and the overdue total.
function _acctVendorAging(vendorId){
  const v=_acctVendor(vendorId);
  const mode=v&&v.terms&&v.terms.mode;
  const days=mode==='credit'?(parseInt(v.terms.creditDays)||0):(mode==='monthly'?30:(mode==='weekly'?7:0));
  const cl=_acctLastClose();
  const items=[];
  let opening=cl?(cl.payables&&cl.payables[vendorId]||0):0;
  if(opening>0)items.push({id:'__close',date:cl.month+'-01',amount:opening,open:opening,label:'Balance at '+_acctMonthLabel(cl.month)+' close'});
  let paid=0;
  for(const e of _acctLive().slice().reverse()){          // oldest first
    if(e.vendorId!==vendorId)continue;
    const fx=_acctEffect(e);
    if(fx.payable>0)items.push({id:e._id,date:e.date,amount:fx.payable,open:fx.payable,label:e.type==='opening'?'Opening balance':(e.ref?'Bill '+e.ref:'Purchase')});
    else if(fx.payable<0)paid+=-fx.payable;
  }
  for(const it of items){if(paid<=0)break;const take=Math.min(it.open,paid);it.open-=take;paid-=take;}
  const today=_acctToday();
  let overdue=0,oldest=null;
  for(const it of items){
    if(it.open<=0)continue;
    if(!oldest)oldest=it.date;
    if(days>0&&_acctDaysBetween(it.date,today)>days)overdue+=it.open;
  }
  const balance=items.reduce((s,i)=>s+i.open,0)-paid;   // negative = we overpaid
  return {balance:Math.round(balance),overdue:Math.round(overdue),oldest,creditDays:days,unpaid:items.filter(i=>i.open>0),advance:paid>0?Math.round(paid):0};
}
// Rate card: derived from this vendor's purchase lines (or every vendor's when
// vendorId is null). Keyed by item code, last purchase wins for `rate`.
function _acctRateCard(vendorId){
  const card={};
  for(const e of _acctLive(true).slice().reverse()){
    if(e.type!=='purchase'||(vendorId&&e.vendorId!==vendorId))continue;
    for(const l of (e.lines||[])){
      const k=l.itemCode||('~'+String(l.desc||'').trim().toLowerCase());
      if(!k||k==='~')continue;
      const c=card[k]=card[k]||{key:k,itemCode:l.itemCode||'',desc:l.desc||l.itemCode,unit:l.unit||'',n:0,min:null,max:null,rate:0,date:'',vendorId:e.vendorId,vendorName:_acctVendorName(e),qty:0};
      const r=Number(l.rate)||0;
      c.n++;c.qty+=Number(l.qty)||0;c.rate=r;c.date=e.date;c.vendorId=e.vendorId;c.vendorName=_acctVendorName(e);
      c.min=c.min==null?r:Math.min(c.min,r);c.max=c.max==null?r:Math.max(c.max,r);
    }
  }
  return Object.values(card).sort((a,b)=>String(a.desc).localeCompare(String(b.desc)));
}
// The latest rate paid for a store item — from this vendor if they have
// supplied it, else from anyone. Exposed so the Store's templates can read it.
function _acctLatestRate(itemCode,vendorId){
  if(!itemCode)return null;
  const own=vendorId?_acctRateCard(vendorId).find(c=>c.itemCode===itemCode):null;
  if(own)return {rate:own.rate,date:own.date,vendorName:own.vendorName};
  const any=_acctRateCard(null).find(c=>c.itemCode===itemCode);
  return any?{rate:any.rate,date:any.date,vendorName:any.vendorName}:null;
}
window.acctLatestRate=function(itemCode){const r=_acctLatestRate(itemCode);return r?r.rate:null;};

function _acctMonthClosed(month){return acctCloses.some(c=>c.month===month);}
function _acctPeriodBounds(){
  const p=_acctPeriod;const today=_acctToday();const mo=_acctThisMonth();
  if(p.preset==='month')return {from:mo+'-01',to:mo+'-31'};
  if(p.preset==='last')return {from:_acctMonthAdd(mo,-1)+'-01',to:_acctMonthAdd(mo,-1)+'-31'};
  if(p.preset==='3m')return {from:_acctMonthAdd(mo,-2)+'-01',to:today};
  if(p.preset==='year')return {from:today.slice(0,4)+'-01-01',to:today};
  if(p.preset==='custom')return {from:p.from||'0000-00-00',to:p.to||'9999-99-99'};
  return {from:'0000-00-00',to:'9999-99-99'};
}
function _acctPeriodLabel(){
  const p=_acctPeriod;
  if(p.preset==='month')return _acctMonthLabel(_acctThisMonth());
  if(p.preset==='last')return _acctMonthLabel(_acctMonthAdd(_acctThisMonth(),-1));
  if(p.preset==='3m')return 'Last 3 months';
  if(p.preset==='year')return 'This year';
  if(p.preset==='custom')return (p.from||'…')+' → '+(p.to||'…');
  return 'All time';
}
// Which entries a view shows. A "book" is one account's rows; payables is
// vendor credit movement only.
function _acctInView(e,view){
  const fx=_acctEffect(e);
  if(e.status==='void'){
    if(view==='all')return true;
    // a voided row still shows in its book, struck, so the log stays complete
    if(_acctIsMoney(view))return e.account===view||e.toAccount===view;
    if(view==='payables')return e.type==='purchase'&&e.source==='credit'||e.type==='payment'||e.type==='opening';
  }
  if(view==='all')return true;
  if(_acctIsMoney(view))return fx[view]!==0||(e.status==='pending'&&e.account===view);
  if(view==='payables')return fx.payable!==0;
  return true;
}
function _acctParticulars(e){
  const vn=_acctVendorName(e);
  switch(e.type){
    case 'purchase':{
      const ls=e.lines||[];
      let s;
      if(e.expense)s=(ls[0]&&ls[0].desc)||'Expense';
      else if(ls.length===1)s=(ls[0].desc||ls[0].itemCode||'Purchase')+(ls[0].qty?' · '+ls[0].qty+' '+(ls[0].unit||'')+(ls[0].rate?' @ '+_acctRatePKR(ls[0].rate):''):'');
      else if(ls.length>1)s=ls.length+' items · '+ls.slice(0,2).map(l=>l.desc||l.itemCode).join(', ')+(ls.length>2?'…':'');
      else s='Purchase';
      if(e.meterKey)s=(e.lines&&e.lines[0]&&e.lines[0].desc)||'Monthly bill';
      return s;
    }
    case 'payment':   return 'Payment to '+(vn||'vendor');
    case 'cash_in':   return 'Cash in · '+_acctViaText(e.via)+(e.person?' from '+e.person:'');
    case 'transfer':  return 'Transfer '+_acctAccountLabel(e.account)+' → '+_acctAccountLabel(e.toAccount);
    case 'float_out': return 'Float to '+(e.person||'runner')+(e.category?' · '+e.category:'')+(e.note?' · '+e.note:'');
    case 'float_in':  return 'Change back from '+(e.person||'runner');
    case 'runner_pay':return 'Settled with '+(e.person||'runner')+(e.note?' · '+e.note:'');
    case 'adjust':    return 'Adjustment · '+(e.note||'');
    case 'opening':   return 'Opening balance · '+vn;
  }
  return e.type;
}
function _acctSourceLabel(e){
  if((e.type==='payment'||e.type==='runner_pay')&&e.account===ACCT_OTHER.key)return ACCT_OTHER.label+' · '+ACCT_OTHER.sub;
  if(e.type!=='purchase')return e.account?_acctAccountLabel(e.account):'';
  if(e.source==='credit')return 'Credit';
  if(e.source==='float')return 'Float · '+(e.person||'');
  return _acctAccountLabel(e.account);
}
function _acctMatches(e,q){
  if(!q)return true;
  const hay=[_acctParticulars(e),_acctVendorName(e),e.person,e.ref,e.note,e.category,(e.lines||[]).map(l=>(l.desc||'')+' '+(l.itemCode||'')).join(' ')].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w=>hay.includes(w));
}
// The rows the ledger table shows for the current period/view/filters, with a
// running balance for a book view. Oldest → newest so the balance runs forward.
function _acctRows(){
  const {from,to}=_acctPeriodBounds();
  const view=_acctView;
  const rows=acctEntries.filter(e=>e.date>=from&&e.date<=to&&_acctInView(e,view)
    &&(!_acctFilter.type||e.type===_acctFilter.type)&&(!_acctFilter.vendor||e.vendorId===_acctFilter.vendor)&&_acctMatches(e,_acctFilter.q)).slice().reverse();
  let bal=null;
  if(_acctIsMoney(view)){
    const before=_acctAddDays(from<'1900-01-01'?'1900-01-01':from,-1);
    bal=_acctBalances(before)[view];
  }else if(view==='payables'){
    bal=_acctFilter.vendor?Math.round(_acctBalances(_acctAddDays(from<'1900-01-01'?'1900-01-01':from,-1)).payables[_acctFilter.vendor]||0):null;
  }
  const opening=bal;
  // a filtered book adds up only what it lists, for everyone
  const filtered=_acctFilter.type||_acctFilter.vendor||_acctFilter.q;
  const out=(filtered?rows:_acctOutMerge(rows,view,from,to)).map(e=>{
    const fx=_acctEffect(e);
    let inn=0,outv=0;
    if(_acctIsMoney(view)){inn=Math.max(0,fx[view]);outv=Math.max(0,-fx[view]);if(bal!=null)bal+=fx[view];}
    else if(view==='payables'){inn=Math.max(0,fx.payable);outv=Math.max(0,-fx.payable);if(bal!=null)bal+=fx.payable;}
    return {e,fx,inn,out:outv,bal:bal==null?null:Math.round(bal)};
  }).filter(x=>x.e._id);
  return {rows:out,opening,closing:bal==null?null:Math.round(bal)};
}

// ── Excel exports (vendored SheetJS; no CDN) ──
async function _acctXlsx(sheets,fileBase){
  if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){showToast('Excel library not loaded — reload and try again.',true);return false;}
  const wb=XLSX.utils.book_new();
  for(const [name,aoa] of sheets){
    const ws=XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols']=(aoa[0]||[]).map((_,i)=>({wch:Math.min(48,Math.max(10,...aoa.map(r=>String(r[i]==null?'':r[i]).length+2)))}));
    XLSX.utils.book_append_sheet(wb,ws,name.slice(0,31));
  }
  XLSX.writeFile(wb,fileBase+'.xlsx');
  return true;
}
function _acctBookRows(view,from,to){
  // A book for a date range, opening → rows → closing, as plain arrays.
  const list=acctEntries.filter(e=>e.date>=from&&e.date<=to&&e.status!=='pending'&&_acctInView(e,view)).slice().reverse();
  let bal=_acctIsMoney(view)?_acctBalances(_acctAddDays(from,-1))[view]:0;
  const head=['Date','Type','Particulars','Vendor / Person','Ref','Source','In (PKR)','Out (PKR)','Balance (PKR)','Entered by','Note','Status'];
  const rows=[head,[from,'','Opening balance','','','','','',bal,'','','']];
  let tin=0,tout=0;
  const all=_acctOutMerge(list,view,from,to);
  for(const e of all){
    const fx=_acctEffect(e);
    if(!e._id){bal+=fx[view];continue;}
    const d=(view==='payables')?fx.payable:fx[view];
    const inn=Math.max(0,d),out=Math.max(0,-d);
    if(e.status!=='void'){bal+=d;tin+=inn;tout+=out;}
    rows.push([e.date,ACCT_TYPES[e.type]?ACCT_TYPES[e.type].label:e.type,_acctParticulars(e),_acctVendorName(e)||e.person||'',e.ref||'',_acctSourceLabel(e),e.status==='void'?'':inn||'',e.status==='void'?'':out||'',e.status==='void'?'':Math.round(bal),e.byName||e.by||'',e.note||'',e.status==='void'?'VOID — '+(e.voidReason||''):'']);
  }
  rows.push([to,'','Closing balance','','','',tin,tout,Math.round(bal),'','','']);
  if(all.length>list.length)rows.push([ACCT_OUT_BAL_LINE]);
  return rows;
}
function _acctAllRows(from,to){
  const head=['Date','Type','Particulars','Vendor / Person','Ref','Source'].concat(ACCT_ACCOUNTS.map(a=>a.short+' ±'),['Credit ±','Amount','Category','Entered by','Note','Status','Photo']);
  const rows=[head];
  for(const e of acctEntries.filter(e=>e.date>=from&&e.date<=to).slice().reverse()){
    const fx=_acctEffect(e);
    rows.push([e.date,ACCT_TYPES[e.type]?ACCT_TYPES[e.type].label:e.type,_acctParticulars(e),_acctVendorName(e)||e.person||'',e.ref||'',_acctSourceLabel(e)].concat(ACCT_ACCOUNTS.map(a=>fx[a.key]||''),[fx.payable||'',Math.round(e.amount||0),e.category||'',e.byName||e.by||'',e.note||'',e.status==='void'?'VOID — '+(e.voidReason||''):(e.status==='pending'?'PENDING':''),e.photo||'']));
  }
  return rows;
}
window.acctExportStatement=async function(from,to){
  from=from||_acctPeriodBounds().from;to=to||_acctPeriodBounds().to;
  if(from<'1900-01-01')from=acctEntries.length?acctEntries[acctEntries.length-1].date:_acctToday();
  if(to>'9999-01-01')to=_acctToday();
  const b0=_acctBalances(_acctAddDays(from,-1)),b1=_acctBalances(to);
  const summary=[['GRVY Operations — Store Accounts statement'],['Period',from+' to '+to],['Generated',new Date().toLocaleString('en-PK')],['By',(session&&session.name)||''],[],
    ['Account','Opening','Closing']].concat(ACCT_ACCOUNTS.map(a=>[a.label,b0[a.key],b1[a.key]]),[['Vendor payables',Object.values(b0.payables).reduce((s,v)=>s+Math.max(0,v),0),Object.values(b1.payables).reduce((s,v)=>s+Math.max(0,v),0)],['Owed to runners',Object.values(_acctRunnerOwed(_acctAddDays(from,-1))).reduce((s,r)=>s+r.owed,0),Object.values(_acctRunnerOwed(to)).reduce((s,r)=>s+r.owed,0)],[],
    ['Payables by vendor as of '+to,'Balance']]).concat(acctVendors.filter(v=>(b1.payables[v._id]||0)!==0).map(v=>[v.name,Math.round(b1.payables[v._id]||0)]),_acctOutLines().length?[[]].concat(_acctOutLines().map(l=>[l])):[]);
  const ok=await _acctXlsx([['Summary',summary]].concat(ACCT_ACCOUNTS.map(a=>[a.short+' book',_acctBookRows(a.key,from,to)]),[['All entries',_acctAllRows(from,to)]]),'Groovy-Cash-Statement-'+from+'_'+to);
  if(ok){showToast('Statement exported ✓');_acctLog('Cash statement exported',from+' → '+to);}
};
window.acctExportVendor=async function(vendorId,from,to){
  if(_acctOutRefuse(vendorId))return;
  const v=_acctVendor(vendorId);if(!v){showToast('Vendor not found.',true);return;}
  from=from||'0000-00-00';to=to||_acctToday();
  const list=acctEntries.filter(e=>e.vendorId===vendorId&&e.date>=from&&e.date<=to&&e.status!=='pending').slice().reverse();
  let bal=from>'0000-00-00'?Math.round(_acctBalances(_acctAddDays(from,-1)).payables[vendorId]||0):0;
  const rows=[['Date','Particulars','Ref','Source','Purchases (PKR)','Payments (PKR)','Balance owed (PKR)','Entered by','Note','Status'],[from>'0000-00-00'?from:'','Opening balance','','','','',bal,'','','']];
  for(const e of list){
    const fx=_acctEffect(e);
    const paidNow=e.type==='purchase'&&e.source!=='credit'?Math.round(e.amount||0):0;
    if(e.status!=='void')bal+=fx.payable;
    rows.push([e.date,_acctParticulars(e)+(paidNow?' (paid at purchase)':''),e.ref||'',_acctSourceLabel(e),e.status==='void'?'':(fx.payable>0?fx.payable:(paidNow||'')),e.status==='void'?'':(fx.payable<0?-fx.payable:(paidNow||'')),e.status==='void'?'':Math.round(bal),e.byName||e.by||'',e.note||'',e.status==='void'?'VOID — '+(e.voidReason||''):'']);
  }
  rows.push([to,'Closing balance owed','','','','',Math.round(bal),'','','']);
  const lines=[['Date','Item code','Description','Qty','Unit','Rate (PKR)','Total (PKR)','Ref','Paid via']];
  for(const e of list){if(e.type!=='purchase'||e.status==='void')continue;for(const l of (e.lines||[]))lines.push([e.date,l.itemCode||'',l.desc||'',l.qty,l.unit||'',l.rate,l.total,e.ref||'',_acctSourceLabel(e)]);}
  const card=[['Item code','Description','Unit','Last rate','Lowest','Highest','Purchases','Total qty','Last bought']].concat(_acctRateCard(vendorId).map(c=>[c.itemCode,c.desc,c.unit,c.rate,c.min,c.max,c.n,c.qty,c.date]));
  const t=v.terms||{};
  const profile=[['Vendor',v.name],['Supplies',(ACCT_VENDOR_KINDS.find(k=>k.key===v.kind)||{}).label||v.kind],['Terms',_acctTermsLabel(v)],['Contact person',v.contact&&v.contact.person||''],['Phone',v.contact&&v.contact.phone||''],['Address',v.contact&&v.contact.address||''],['Product types',(v.supplies||[]).join(', ')],['Balance owed as of '+_acctToday(),_acctVendorBalance(vendorId)],['Overdue',_acctVendorAging(vendorId).overdue],['Credit limit',t.creditLimit||''],['Notes',v.notes||'']];
  const ok=await _acctXlsx([['Profile',profile],['Statement',rows],['Purchase lines',lines],['Rate card',card]],'Groovy-Vendor-'+safeId(v.name)+'-'+(from>'0000-00-00'?from+'_':'')+to);
  if(ok){showToast('Vendor statement exported ✓');_acctLog('Vendor statement exported',v.name);}
};
window.acctExportPayables=async function(){
  const b=_acctBalances();
  const rows=[['Vendor','Terms','Balance owed (PKR)','Overdue (PKR)','Oldest unpaid','Phone']];
  for(const v of acctVendors.slice().sort((a,b)=>(b.name||'').localeCompare(a.name||''))){
    const ag=_acctVendorAging(v._id);
    if(!(b.payables[v._id]||0)&&!ag.overdue)continue;
    rows.push([v.name,_acctTermsLabel(v),Math.round(b.payables[v._id]||0),ag.overdue,ag.oldest||'',v.contact&&v.contact.phone||'']);
  }
  rows.push(['TOTAL','',_acctTotalPayables(),rows.slice(1).reduce((s,r)=>s+(r[3]||0),0),'','']);
  if(_acctOutLines().length)rows.push([_acctOutLines()[0]]);
  if(await _acctXlsx([['Payables '+_acctToday(),rows]],'Groovy-Payables-'+_acctToday()))showToast('Payables exported ✓');
};
function _acctTermsLabel(v){
  const t=(v&&v.terms)||{};
  if(t.mode==='credit')return 'Credit · '+(t.creditDays||0)+' days'+(t.creditLimit?' · limit '+_acctPKR(t.creditLimit):'');
  if(t.mode==='monthly')return 'Monthly · bill day '+(t.billDay||'—')+(t.expectedAmount?' · ~'+_acctPKR(t.expectedAmount):'');
  if(t.mode==='weekly')return 'Weekly · every '+_acctDaysLabel(_acctBillDays(t))+(t.expectedAmount?' · ~'+_acctPKR(t.expectedAmount):'');
  return 'Cash on delivery';
}

/* ════════════════════════ PAGES ════════════════════════ */
// Every acct-* page routes through here — ONE line in js/shared.js.
function acctRenderPage(id,m){
  m=m||document.getElementById('main-content');
  if(!m)return;
  if(!_acctCanView()){m.innerHTML='<div class="empty" style="padding:40px">Access restricted.</div>';return;}
  if(!_acctLoaded){
    m.innerHTML=(typeof gvSkeleton==='function'?gvSkeleton(6):'<div class="empty">Loading…</div>');
    loadAccountsData().then(()=>{if(currentPage===id)acctRenderPage(id,m);});
    return;
  }
  _acctHideOutside();   // again: gate passes read since may name one more
  // Store items are needed for the purchase form's item picker.
  if(typeof _storeDataLoaded==='function'&&!_storeDataLoaded()&&typeof loadStoreData==='function')loadStoreData().catch(()=>{});
  let h=_acctPageHead(id);
  if(_acctLoadErr)h+=_acctLoadErrorCard();
  h+=_acctOutNote();
  if(id==='acct-ledger')h+=_acctLedgerPage();
  else if(id==='acct-vendors')h+=_acctVendorsPage();
  else if(id==='acct-vendor')h+=_acctVendorPage();
  else if(id==='acct-category')h+=_acctCategoryPage();
  else if(id==='acct-runner')h+=_acctRunnerPage();
  else if(id==='acct-consumables')h+=_acctConsumablesPage();
  else if(id==='acct-review')h+=_acctReviewPage();
  else h+='<div class="empty">Unknown accounts page.</div>';
  m.innerHTML=h;
  if(id==='acct-consumables')_acctConsAfterRender();
}
// js/acct-view.js (view only, off by default). Off or not loaded = every page below is unchanged.
function _acctV(){return typeof acctViewOn==='function'&&acctViewOn();}
function _acctRerender(){const m=document.getElementById('main-content');if(m&&String(currentPage).startsWith('acct-'))acctRenderPage(currentPage,m);}
function _acctLoadErrorCard(){
  const e=_acctLoadErr;
  return `<div class="card" style="border-color:var(--accent-urgent);background:var(--accent-urgent-soft)">
    <div style="font-weight:700;color:var(--accent-urgent);margin-bottom:4px">Some accounts data could not be read</div>
    <div style="font-size:13px;color:var(--text);line-height:1.5">Failed: <code>${_acctEsc(e.cols.join(', '))}</code>. ${e.quota?'The Firestore read quota or rate limit is exhausted — check Firebase Console → Usage.':'If this is a permission error, check that the published <code>firestore.rules</code> match the repo (the <code>acct_*</code> collections need their match blocks).'} Figures below may be incomplete.</div>
    <button class="btn-outline" style="margin-top:10px" onclick="window.acctReload()">Retry</button>
  </div>`;
}
window.acctReload=function(){_acctLoaded=false;_acctMeterCache={};_acctRerender();};
window.acctGo=function(id){_acctPage=0;window.showPage(id);};

function _acctPageHead(id){
  const tabs=[['acct-ledger','Ledger'],['acct-vendors','Store vendors'],['acct-consumables','Consumables']];
  if(_acctCanAdmin())tabs.push(['acct-review','Review & close']);
  const active=(id==='acct-vendor'||id==='acct-category'||id==='acct-runner')?'acct-vendors':id;
  const b=_acctBalances();
  const review=_acctCanAdmin()?acctEntries.filter(e=>e.needsReview&&!e.reviewedAt&&e.status!=='void').length:0;
  return `<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px">
    <div><div class="page-title">Store Accounts</div>
      <div style="font-size:13px;color:var(--muted);margin-top:2px">${ACCT_ACCOUNTS.map(a=>_acctEsc(a.short)+' '+_acctPKR(b[a.key])).join(' · ')} · Payables ${_acctPKR(_acctTotalPayables())}${review?` · <span style="color:var(--accent-urgent);font-weight:700">${review} to review</span>`:''}</div></div>
    ${_acctCanEntry()?`<div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn-primary" style="width:auto;margin:0;padding:10px 16px" onclick="window.acctNewMenu()">+ New entry</button>
    </div>`:''}
  </div>
  <div class="gp-tabs" style="max-width:560px">${tabs.map(t=>`<button class="gp-tab${active===t[0]?' active':''}" onclick="window.acctGo('${t[0]}')">${t[1]}</button>`).join('')}</div>`;
}

// ── KPI tiles: uniform, tokens only ──
function _acctTile(label,value,opts){
  opts=opts||{};
  const danger=!!opts.danger;
  return `<div class="acct-tile${danger?' danger':''}"${opts.onclick?` onclick="${opts.onclick}" style="cursor:pointer"`:''}>
    <div class="acct-tile-l">${label}</div>
    <div class="acct-tile-v">${typeof value==='number'?_acctPKR(value):value}</div>
    ${opts.sub?`<div class="acct-tile-s">${opts.sub}</div>`:''}
  </div>`;
}

/* ── LEDGER ── */
function _acctLedgerOldHtml(){
  const b=_acctBalances();
  const floats=_acctOpenFloats();
  const floatSum=floats.reduce((s,f)=>s+f.left,0);
  const runnerOwed=_acctTotalRunnerOwed();
  const payables=_acctTotalPayables();
  const overdue=acctVendors.reduce((s,v)=>s+_acctVendorAging(v._id).overdue,0);
  const {rows,opening,closing}=_acctRows();
  const vendorsWithRows=acctVendors.slice().sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  let h=`<div class="acct-tiles">
    ${ACCT_ACCOUNTS.map(a=>_acctTile(_acctEsc(a.label),b[a.key],{danger:b[a.key]<0,onclick:`window.acctSetView('${a.key}')`})).join('')}
    ${_acctTile('Owed to vendors',payables,{danger:overdue>0,sub:(overdue>0?_acctPKR(overdue)+' overdue':(payables?'nothing overdue':''))+(payables?' · pay day '+(_acctIsPayDay(_acctToday())?'today':_ACCT_WEEKDAYS[_acctWeekdayOf(_acctNextPayDay(_acctToday()))].slice(0,3)+' '+_acctDateLabel(_acctNextPayDay(_acctToday()))):''),onclick:"window.acctSetView('payables')"})}
    ${_acctTile('With runners',floatSum,{danger:floats.some(f=>_acctDaysBetween(f.date,_acctToday())>_acctSettings().floatRedDays),sub:(floats.length?floats.length+' open float'+(floats.length>1?'s':''):'no open floats')+(runnerOwed?' · owed to runners '+_acctPKR(runnerOwed):''),onclick:"window.acctSetFilter('type','float_out')"})}
  </div>`;
  h+=_acctAlerts(floats);
  const views=_acctViews();
  h+=`<div class="card" style="padding:0;overflow:hidden">
    <div class="acct-toolbar">
      <div class="gp-tabs acct-booktabs" style="margin:0">${views.map(v=>`<button class="gp-tab${_acctView===v[0]?' active':''}" onclick="window.acctSetView('${v[0]}')">${v[1]}</button>`).join('')}</div>
      <select class="acct-sel" onchange="window.acctSetPeriod(this.value)">
        ${[['month','This month'],['last','Last month'],['3m','Last 3 months'],['year','This year'],['all','All time'],['custom','Custom range…']].map(o=>`<option value="${o[0]}"${_acctPeriod.preset===o[0]?' selected':''}>${o[1]}</option>`).join('')}
      </select>
      ${_acctPeriod.preset==='custom'?`<input type="date" class="acct-sel" value="${_acctEsc(_acctPeriod.from)}" onchange="window.acctSetRange('from',this.value)"><input type="date" class="acct-sel" value="${_acctEsc(_acctPeriod.to)}" onchange="window.acctSetRange('to',this.value)">`:''}
      <select class="acct-sel" onchange="window.acctSetFilter('type',this.value)">
        <option value="">All types</option>${Object.entries(ACCT_TYPES).filter(t=>t[0]!=='opening').map(t=>`<option value="${t[0]}"${_acctFilter.type===t[0]?' selected':''}>${t[1].label}</option>`).join('')}
      </select>
      <select class="acct-sel" onchange="window.acctSetFilter('vendor',this.value)">
        <option value="">All vendors</option>${vendorsWithRows.map(v=>`<option value="${v._id}"${_acctFilter.vendor===v._id?' selected':''}>${_acctEsc(v.name)}</option>`).join('')}
      </select>
      <input id="acct-q" class="acct-sel" placeholder="Search particulars, ref, note" value="${_acctEsc(_acctFilter.q)}" oninput="window.acctSearch(this.value)">
      <button class="btn-outline" onclick="window.acctExportPrompt()">⬇ Excel</button>
    </div>
    ${_acctLedgerTable(rows,opening,closing)}
  </div>`;
  return h;
}
// The ledger's tabs: All entries, one BOOK per money account (Cash book,
// MCB book, GROOVY MCB book, UBL book — read off ACCT_ACCOUNTS), Payables.
function _acctViews(){return [['all','All entries']].concat(ACCT_ACCOUNTS.map(a=>[a.key,a.short+' book']),[['payables','Payables']]);}
function _acctAlertItems(floats){
  const s=_acctSettings();const today=_acctToday();const mo=_acctThisMonth();
  const items=[];
  // Pay day: what is owed across every vendor, so the drawer can be planned.
  if(_acctIsPayDay(today)){
    const pay=_acctBalances().payables||{};let owed=0,n=0,over=0;
    for(const v of acctVendors){const b=Math.round(pay[v._id]||0);if(b>0){owed+=b;n++;over+=_acctVendorAging(v._id).overdue||0;}}
    items.push(owed>0
      ?{k:over>0?'urgent':'warn',t:`<b>Pay day</b> (${_ACCT_WEEKDAYS[_acctWeekdayOf(today)]}) — ${_acctPKR(owed)} owed to ${n} vendor${n===1?'':'s'}${over>0?` · ${_acctPKR(over)} overdue`:''}`,go:"window.acctGo('acct-vendors')"}
      :{k:'info',t:`<b>Pay day</b> (${_ACCT_WEEKDAYS[_acctWeekdayOf(today)]}) — nothing owed to any vendor`,go:"window.acctGo('acct-vendors')"});
  }
  for(const v of acctVendors){
    const ag=_acctVendorAging(v._id);
    if(ag.overdue>0)items.push({k:'urgent',t:`<b>${_acctEsc(v.name)}</b> — ${_acctPKR(ag.overdue)} overdue (${ag.creditDays}-day terms, oldest bill ${_acctDateLabel(ag.oldest)})`,go:`window.acctOpenVendor('${v._id}')`});
    if(v.terms&&v.terms.mode==='monthly'&&v.active!==false){
      const billed=acctEntries.some(e=>e.vendorId===v._id&&e.type==='purchase'&&e.month===mo&&e.status!=='void');
      const day=parseInt(v.terms.billDay)||1;
      if(!billed&&parseInt(today.slice(8))>=day)items.push({k:'warn',t:`<b>${_acctEsc(v.name)}</b> — monthly bill not recorded yet for ${_acctMonthLabel(mo)} (due day ${day})`,go:`window.acctOpenVendor('${v._id}')`});
    }
    if(v.terms&&v.terms.mode==='weekly'&&v.active!==false){
      // The bill is due on the most recent occurrence of its weekday; it is
      // "recorded" once a purchase from that day onward exists.
      const days=_acctBillDays(v.terms);const due=days.map(d=>_acctLastWeekday(today,d)).sort().pop();
      const billed=acctEntries.some(e=>e.vendorId===v._id&&e.type==='purchase'&&e.date>=due&&e.date<=today&&e.status!=='void');
      if(!billed)items.push({k:'warn',t:`<b>${_acctEsc(v.name)}</b> — weekly bill not recorded yet for ${_acctDateLabel(due)} (every ${_acctDaysLabel(days)})`,go:`window.acctOpenVendor('${v._id}')`});
    }
    if(v.kind==='consumable'&&v.active!==false){
      const billed=acctEntries.some(e=>e.meterKey===v._id+'_'+_acctMonthAdd(mo,-1)&&e.status!=='void');
      if(!billed&&acctEntries.length)items.push({k:'info',t:`<b>${_acctEsc(v.name)}</b> — ${_acctMonthLabel(_acctMonthAdd(mo,-1))} bill not generated from the daily log`,go:`window.acctOpenConsumable('${v._id}','${_acctMonthAdd(mo,-1)}')`});
    }
  }
  for(const f of floats){
    const age=_acctDaysBetween(f.date,today);
    if(age>=s.floatWarnDays)items.push({k:age>=s.floatRedDays?'urgent':'warn',t:`<b>${_acctEsc(f.person)}</b> holds ${_acctPKR(f.left)} of a float from ${_acctDateLabel(f.date)} — ${age} day${age===1?'':'s'}`,go:`window.acctOpenEntry('${f.id}')`});
  }
  // A runner who paid more than the float out of their own pocket is owed
  // the difference until someone settles it.
  for(const r of Object.values(_acctRunnerOwed())){
    if(r.owed>0)items.push({k:'warn',t:`<b>${_acctEsc(r.name)}</b> is owed ${_acctPKR(r.owed)} — bills over the float, not yet settled`,go:`window.acctOpenRunner(${JSON.stringify(r.name).replace(/"/g,'&quot;')})`});
  }
  const wh=_acctWh();
  if(wh&&wh.ready){
    if(wh.err)items.push({k:'urgent',t:`<b>Warehouse sales could not be read</b> (${_acctEsc(wh.err.col)}) — what Umair has handed over is not shown`,go:'window.acctWarehouse()'});
    else{
      if(wh.pending.length&&_acctCanEntry()){const t=_acctWhTotals(wh.pending);items.push({k:'warn',t:`<b>From the warehouse</b> — ${wh.pending.length} payment${wh.pending.length===1?'':'s'}, ${_acctPKR(t.all)}${t.cash&&t.mcb?` (cash ${_acctPKR(t.cash)} · MCB ${_acctPKR(t.mcb)})`:t.mcb?' in MCB':' in cash'} — <b>confirm you received ${wh.pending.length===1?'it':'them'}</b>`,go:'window.acctWarehouse()'});}
      if(wh.orphans.length)items.push({k:'urgent',t:`<b>${wh.orphans.length} warehouse sale${wh.orphans.length===1?' was':'s were'} voided or un-collected after the money was received</b> — the money stays in the books; review ${wh.orphans.length===1?'it':'them'}`,go:'window.acctWarehouse()'});
      if(wh.changed.length)items.push({k:'warn',t:`<b>${wh.changed.length} warehouse bill${wh.changed.length===1?'':'s'} changed after the money was received</b> — another total, or cash vs bank; review ${wh.changed.length===1?'it':'them'}`,go:'window.acctWarehouse()'});
      if(wh.truncated)items.push({k:'warn',t:`<b>Only the newest warehouse sales are read</b> — an older payment not yet confirmed may be missing from the list`,go:'window.acctWarehouse()'});
    }
  }
  for(const e of acctEntries){
    if(e.status==='pending'&&_acctCanEntry())items.push({k:'warn',t:`Cash in of ${_acctPKR(e.amount)} (${_acctViaText(e.via)}) recorded by ${_acctEsc(e.byName||e.by)} — <b>confirm you received it</b>`,go:`window.acctOpenEntry('${e._id}')`});
    if(ssStockUnposted(e,Date.now()))items.push({k:'urgent',t:`Purchase ${_acctDateLabel(e.date)} ${_acctEsc(_acctVendorName(e))} — <b>stock was not posted to inventory</b>${e.stockError?' ('+_acctEsc(e.stockError)+')':''}`,go:`window.acctOpenEntry('${e._id}')`});
  }
  return items;
}
function _acctAlerts(floats){
  const items=_acctAlertItems(floats);
  if(!items.length)return '';
  return `<div class="acct-alerts">${items.slice(0,8).map(i=>`<div class="acct-alert ${i.k}" onclick="${i.go}">${i.t}</div>`).join('')}${items.length>8?`<div class="acct-alert info">+${items.length-8} more</div>`:''}</div>`;
}
function _acctLedgerTable(rows,opening,closing){
  const book=_acctIsMoney(_acctView)||_acctView==='payables';
  const total=rows.length;
  const pages=Math.max(1,Math.ceil(total/ACCT_PAGE_SIZE));
  if(_acctPage>=pages)_acctPage=pages-1;
  // Newest first on screen; the running balance was computed oldest→newest.
  const shown=rows.slice().reverse().slice(_acctPage*ACCT_PAGE_SIZE,(_acctPage+1)*ACCT_PAGE_SIZE);
  const tin=rows.reduce((s,r)=>s+(r.e.status==='void'?0:r.inn),0),tout=rows.reduce((s,r)=>s+(r.e.status==='void'?0:r.out),0);
  const cols=_acctView==='payables'?['Date','Particulars','Vendor / person','Ref','Source','Purchases','Payments','Balance owed','']
    :book?['Date','Particulars','Vendor / person','Ref','Source','In','Out','Balance','']
    :['Date','Particulars','Vendor / person','Ref','Source'].concat(ACCT_ACCOUNTS.map(a=>a.short),['Credit','Amount','']);
  let h=`<div class="acct-table-wrap"><table class="acct-table">
    <thead><tr>${cols.map((c,i)=>`<th${i>=5?' class="num"':''}>${c}</th>`).join('')}</tr></thead><tbody>`;
  if(!shown.length)h+=`<tr><td colspan="${cols.length}" class="empty" style="padding:32px">No entries for ${_acctEsc(_acctPeriodLabel())}${_acctFilter.q||_acctFilter.type||_acctFilter.vendor?' with these filters':''}.</td></tr>`;
  for(const r of shown){
    const e=r.e;const fx=r.fx;
    const cls=[e.status==='void'?'void':'',e.status==='pending'?'pending':'',e.needsReview&&!e.reviewedAt&&e.status!=='void'?'review':''].filter(Boolean).join(' ');
    const flags=[e.photo?'<span title="Receipt attached">📎</span>':'',e.status==='pending'?'<span class="acct-chip warn">pending</span>':'',e.status==='void'?'<span class="acct-chip">void</span>':'',e.needsReview&&!e.reviewedAt&&e.status!=='void'?'<span class="acct-chip urgent">review</span>':'',ssStockUnposted(e,Date.now())?'<span class="acct-chip urgent">stock!</span>':'',e.stockPosted===true?'<span class="acct-chip ok">stock ✓</span>':'',e.edits&&e.edits.length?`<span class="acct-chip" title="Edited ${e.edits.length} time${e.edits.length===1?'':'s'} — open it for the history">edited</span>`:''].filter(Boolean).join(' ');
    const type=`<span class="acct-type">${ACCT_TYPES[e.type]?ACCT_TYPES[e.type].label:e.type}</span>`;
    const who=_acctVendorName(e)||e.person||'';
    const cells=book
      ?`<td class="num in">${r.inn?_acctPKR(r.inn):''}</td><td class="num out">${r.out?_acctPKR(r.out):''}</td><td class="num bal">${r.bal!=null&&e.status!=='void'?_acctPKR(r.bal):''}</td>`
      :ACCT_ACCOUNTS.map(a=>`<td class="num ${fx[a.key]>0?'in':fx[a.key]<0?'out':''}">${_acctSigned(fx[a.key])}</td>`).join('')+`<td class="num ${fx.payable>0?'out':fx.payable<0?'in':''}">${_acctSigned(fx.payable)}</td><td class="num bal">${_acctPKR(e.amount)}</td>`;
    h+=`<tr class="${cls}" onclick="window.acctOpenEntry('${e._id}')">
      <td class="date">${_acctDateLabel(e.date)}</td>
      <td class="part">${type} ${_acctEsc(_acctParticulars(e))}</td>
      <td>${_acctEsc(who)}</td>
      <td class="ref">${_acctEsc(e.ref||'')}</td>
      <td>${_acctEsc(_acctSourceLabel(e))}</td>
      ${cells}
      <td class="flags">${flags}</td>
    </tr>`;
  }
  h+=`</tbody>`;
  if(book){
    h+=`<tfoot><tr><td colspan="5">Opening ${_acctEsc(_acctPeriodLabel())}</td><td></td><td></td><td class="num bal">${opening!=null?_acctPKR(opening):'—'}</td><td></td></tr>
      <tr class="tot"><td colspan="5">Period totals · ${total} entr${total===1?'y':'ies'}</td><td class="num in">${_acctPKR(tin)}</td><td class="num out">${_acctPKR(tout)}</td><td class="num bal">${closing!=null?_acctPKR(closing):'—'}</td><td></td></tr></tfoot>`;
  }else{
    const sums=rows.reduce((s,r)=>{if(r.e.status!=='void'){for(const a of ACCT_ACCOUNTS)s[a.key]+=r.fx[a.key];s.pay+=r.fx.payable;}return s;},Object.assign(_acctZeroAccounts(),{pay:0}));
    h+=`<tfoot><tr class="tot"><td colspan="5">Period net · ${total} entr${total===1?'y':'ies'}</td>${ACCT_ACCOUNTS.map(a=>`<td class="num">${_acctSigned(sums[a.key])||'—'}</td>`).join('')}<td class="num">${_acctSigned(sums.pay)||'—'}</td><td></td><td></td></tr></tfoot>`;
  }
  h+=`</table></div>`;
  if(pages>1)h+=`<div class="acct-pager"><button class="btn-outline" ${_acctPage===0?'disabled':''} onclick="window.acctPageNav(${_acctPage-1})">← Newer</button><span>Page ${_acctPage+1} / ${pages}</span><button class="btn-outline" ${_acctPage>=pages-1?'disabled':''} onclick="window.acctPageNav(${_acctPage+1})">Older →</button></div>`;
  return _acctV()?_acctViewTotals(h,rows.map(r=>r.e),acctEntries.filter(e=>_acctInView(e,_acctView)).length,{kind:_acctView==='payables'?'vendor':'',key:_acctIsMoney(_acctView)?_acctView:'',pages}):h;
}
// ── New look (ui-kit/src/screens/accounts/StoreLedger.tsx): the ledger page body (tiles, alerts, book tabs, filters, table) ─────────────
// Behind the per-user flag in js/kit-mount.js (kitEnabled('StoreLedger'), off for everyone). Flag off, or the kit fails to load or throws:
// _acctLedgerOldHtml() draws today's page, byte for byte. VIEW ONLY: every number comes from the functions the old page uses (_acctBalances,
// _acctRows, _acctAlertItems ...), the page state (book, period, filters, page) stays in this file's own variables, and every button calls the
// function today's button calls, so a reload keeps the chosen book, period and filters. The page head (tabs, + New entry) stays the old one.
let _acctKitFocusQ=false;
function _acctKitOn(key){return typeof kitEnabled==='function'&&kitEnabled(key);}
function _acctKitSegs(html){   // '<b>x</b> y' (built with _acctEsc) to [{b:true,t:'x'},{t:' y'}]: plain data, no markup crosses to React
  const un=s=>String(s).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
  const out=[];String(html).split(/(<b>|<\/b>)/).reduce((bold,part)=>{if(part==='<b>')return true;if(part==='</b>')return false;if(part)out.push(bold?{b:true,t:un(part)}:{t:un(part)});return bold;},false);
  return out;
}
function _acctKitLedgerModel(){
  const b=_acctBalances(),floats=_acctOpenFloats(),floatSum=floats.reduce((s,f)=>s+f.left,0),runnerOwed=_acctTotalRunnerOwed(),payables=_acctTotalPayables();
  const overdue=acctVendors.reduce((s,v)=>s+_acctVendorAging(v._id).overdue,0);
  const {rows,opening,closing}=_acctRows();
  const book=_acctIsMoney(_acctView)||_acctView==='payables';
  const total=rows.length,pages=Math.max(1,Math.ceil(total/ACCT_PAGE_SIZE));
  if(_acctPage>=pages)_acctPage=pages-1;
  const shown=rows.slice().reverse().slice(_acctPage*ACCT_PAGE_SIZE,(_acctPage+1)*ACCT_PAGE_SIZE);
  const live=rows.filter(r=>r.e.status!=='void');
  const sums=live.reduce((s,r)=>{for(const a of ACCT_ACCOUNTS)s[a.key]+=r.fx[a.key];s.pay+=r.fx.payable;return s;},Object.assign(_acctZeroAccounts(),{pay:0}));
  const alerts=_acctAlertItems(floats);
  const q=_acctKitFocusQ;_acctKitFocusQ=false;
  return{
    tiles:ACCT_ACCOUNTS.map(a=>({key:a.key,label:a.label,value:b[a.key],danger:b[a.key]<0}))
      .concat([{key:'payables',label:'Owed to vendors',value:payables,danger:overdue>0,sub:(overdue>0?_acctPKR(overdue)+' overdue':(payables?'nothing overdue':''))}])
      .concat([{key:'runners',label:'With runners',value:floatSum,danger:floats.some(f=>_acctDaysBetween(f.date,_acctToday())>_acctSettings().floatRedDays),sub:(floats.length?floats.length+' open float'+(floats.length>1?'s':''):'no open floats')+(runnerOwed?' · owed to runners '+_acctPKR(runnerOwed):'')}]),
    alerts:alerts.slice(0,8).map(i=>({k:i.k,segs:_acctKitSegs(i.t),go:i.go})),moreAlerts:Math.max(0,alerts.length-8),
    views:_acctViews().map(v=>({key:v[0],label:v[1]})),view:_acctView,book,payablesView:_acctView==='payables',
    accounts:ACCT_ACCOUNTS.map(a=>({key:a.key,short:a.short})),
    period:{preset:_acctPeriod.preset,from:_acctPeriod.from||'',to:_acctPeriod.to||'',label:_acctPeriodLabel()},
    types:Object.entries(ACCT_TYPES).filter(t=>t[0]!=='opening').map(t=>({key:t[0],label:t[1].label})),
    vendors:acctVendors.slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(v=>({id:v._id,name:v.name||''})),
    filter:{type:_acctFilter.type||'',vendor:_acctFilter.vendor||'',q:_acctFilter.q||''},focusQ:q,
    rows:shown.map(r=>{const e=r.e;return{id:e._id,date:_acctDateLabel(e.date),type:ACCT_TYPES[e.type]?ACCT_TYPES[e.type].label:e.type,particulars:_acctParticulars(e),who:_acctVendorName(e)||e.person||'',ref:e.ref||'',source:_acctSourceLabel(e),
      inn:r.inn,out:r.out,bal:r.bal!=null&&e.status!=='void'?r.bal:null,fx:Object.assign({},r.fx),amount:e.amount,void:e.status==='void',pending:e.status==='pending',
      review:!!(e.needsReview&&!e.reviewedAt&&e.status!=='void'),stockBad:!!ssStockUnposted(e,Date.now()),stockOk:e.stockPosted===true,photo:!!e.photo,edits:e.edits&&e.edits.length?e.edits.length:0};}),
    opening,closing,total,tin:live.reduce((s,r)=>s+r.inn,0),tout:live.reduce((s,r)=>s+r.out,0),sums,
    page:_acctPage,pages,periodLabel:_acctPeriodLabel(),filtered:!!(_acctFilter.q||_acctFilter.type||_acctFilter.vendor)};
}
function _acctKitLedgerActions(){
  return{
    setView:v=>window.acctSetView(v),setPeriod:p=>window.acctSetPeriod(p),setRange:(k,v)=>window.acctSetRange(k,v),setFilter:(k,v)=>window.acctSetFilter(k,v),
    search:v=>{_acctKitFocusQ=true;window.acctSearch(v);},pageNav:n=>window.acctPageNav(n),open:id=>window.acctOpenEntry(id),exportXlsx:()=>window.acctExportPrompt(),
    alertGo:go=>{const d=document.createElement('div');d.setAttribute('onclick',go);d.click();},   // the old alert's own click string, run the way the old page runs it
    openOld:()=>{const h=document.getElementById('acct-kit-host');if(h&&typeof kitUnmount==='function')kitUnmount(h);if(h)h.innerHTML=_acctLedgerOldHtml();},
  };
}
function _acctLedgerKitMount(){
  const host=document.getElementById('acct-kit-host');
  if(!host)return;
  kitMount(host,'StoreLedger',{vm:_acctKitLedgerModel(),actions:_acctKitLedgerActions()},()=>{if(host.isConnected!==false)host.innerHTML=_acctLedgerOldHtml();},'StoreLedger');
}
function _acctLedgerPage(){
  if(!_acctKitOn('StoreLedger'))return _acctLedgerOldHtml();
  setTimeout(_acctLedgerKitMount,0);
  return '<div id="acct-kit-host"></div>';
}
// The Vendors page in the same way (flag 'StoreVendors'): the vendors table and the runners table are drawn by the kit; the categories card under
// them stays today's markup until its own screen lands. Flag off: _acctVendorsOldHtml(), byte for byte.
function _acctKitVendorsModel(){
  const b=_acctBalances();
  const list=acctVendors.slice().sort((x,y)=>(b.payables[y._id]||0)-(b.payables[x._id]||0)||(x.name||'').localeCompare(y.name||''));
  const row=v=>{const ag=_acctVendorAging(v._id);const last=acctEntries.find(e=>e.vendorId===v._id&&e.type==='purchase'&&e.status!=='void');
    return{id:v._id,name:v.name||'',inactive:v.active===false,outside:!!_acctOutVendor(v),
      supplies:((ACCT_VENDOR_KINDS.find(k=>k.key===v.kind)||{}).label||'')+(v.kind==='consumable'&&v.meter?' · '+(v.meter.label||v.meter.unit)+' @ '+_acctRatePKR(v.meter.rate):''),
      terms:_acctTermsLabel(v),contact:((v.contact&&v.contact.person)||'')+(v.contact&&v.contact.phone?' · '+v.contact.phone:''),
      owed:b.payables[v._id]||0,overdue:ag.overdue||0,last:last?_acctDateLabel(last.date):''};};
  return{
    total:_acctTotalPayables(),canEntry:_acctCanEntry(),
    vendors:list.map(row),
    outside:_acctOutside.filter(v=>!v.moved).sort((x,y)=>(x.name||'').localeCompare(y.name||'')).map(v=>({id:v._id,name:v.name||'',inactive:v.active===false,contact:[v.contact&&v.contact.person,v.contact&&v.contact.phone].filter(Boolean).join(' · ')})),
    runners:_acctRunnerStats().map(r=>({name:r.name,given:r.given,spent:r.spent,back:r.back,openLeft:r.openLeft,owed:r.owed,last:r.last?_acctDateLabel(r.last):''})),
  };
}
function _acctKitVendorsActions(){
  return{openVendor:id=>window.acctOpenVendor(id),openRunner:n=>window.acctOpenRunner(n),newVendor:()=>window.acctVendorWizard(),exportPayables:()=>window.acctExportPayables(),
    openOld:()=>{const h=document.getElementById('acct-kit-host');if(h&&typeof kitUnmount==='function')kitUnmount(h);if(h)h.innerHTML=_acctVendorsOldHtml(true);}};
}
function _acctVendorsKitMount(){
  const host=document.getElementById('acct-kit-host');
  if(!host)return;
  kitMount(host,'StoreVendors',{vm:_acctKitVendorsModel(),actions:_acctKitVendorsActions()},()=>{if(host.isConnected!==false)host.innerHTML=_acctVendorsOldHtml(true);},'StoreVendors');
}
function _acctVendorsPage(){
  if(!_acctKitOn('StoreVendors'))return _acctVendorsOldHtml();
  setTimeout(_acctVendorsKitMount,0);
  return '<div id="acct-kit-host"></div>'+_acctCategoriesCard();
}

// ── Kit pages: Runner, Category, Vendor (flags StoreRunner, StoreCategory, StoreVendor; off = the old HTML above, byte for byte) ──
// View only: each model reads what its old page reads; every button calls the old window.acct* function.
function _acctKitEntryRow(e,third){
  return{id:e._id,date:_acctDateLabel(e.date),type:ACCT_TYPES[e.type]?ACCT_TYPES[e.type].label:e.type,part:_acctParticulars(e),cat:e.category||'',who:third,source:_acctSourceLabel(e),amount:Math.round(e.amount||0),out:e.type==='float_out'||e.type==='runner_pay'};
}
function _acctKitHostMount(name,model,actions,oldFn){
  const host=document.getElementById('acct-kit-host');
  if(!host)return;
  kitMount(host,name,{vm:model(),actions:actions()},()=>{if(host.isConnected!==false)host.innerHTML=oldFn();},name);
}
function _acctKitRunnerModel(){
  const name=_acctRunners().find(r=>_acctRunnerKey(r)===_acctRunnerKey(_acctRunnerId))||'';
  if(!name)return{kind:'runner',found:false};
  const rows=_acctRunnerEntries(name).sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.ts||0)-(a.ts||0));
  const st=_acctRunnerStats().find(r=>r.name===name)||{given:0,spent:0,back:0,openLeft:0,owed:0};
  const cl=_acctLastClose();
  return{kind:'runner',found:true,name,since:cl?_acctMonthLabel(cl.month):'',canEntry:_acctCanEntry(),owed:st.owed,
    tiles:[{l:'Floats given',v:st.given},{l:'Spent on bills',v:st.spent},{l:'Change back',v:st.back},{l:'Still to account for',v:st.openLeft,danger:st.openLeft>0},
      {l:'Owed to runner',v:st.owed,danger:st.owed>0,sub:st.owed>0?'spent over the float, settle it':'nothing over the float'}],
    rows:rows.map(e=>_acctKitEntryRow(e,_acctVendorName(e)))};
}
function _acctKitRunnerActions(){
  return{back:()=>window.acctGo('acct-vendors'),open:id=>window.acctOpenEntry(id),
    settle:n=>window.acctForm('runner_pay',{person:n}),give:n=>window.acctForm('float_out',{person:n}),
    openOld:()=>{const h=document.getElementById('acct-kit-host');if(h&&typeof kitUnmount==='function')kitUnmount(h);if(h)h.innerHTML=_acctRunnerOldHtml();}};
}
function _acctRunnerPage(){
  if(!_acctKitOn('StoreRunner'))return _acctRunnerOldHtml();
  setTimeout(()=>_acctKitHostMount('StoreRunner',_acctKitRunnerModel,_acctKitRunnerActions,_acctRunnerOldHtml),0);
  return '<div id="acct-kit-host"></div>';
}
function _acctKitCategoryModel(){
  const name=_acctCategories().find(c=>_acctCategoryKey(c)===_acctCategoryKey(_acctCategoryId))||_acctCategoryId;
  const rows=_acctCategoryEntries(name);
  if(!name||(!rows.length&&!_acctCategories().some(c=>_acctCategoryKey(c)===_acctCategoryKey(name))))return{kind:'category',found:false};
  rows.sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.ts||0)-(a.ts||0));
  const spent=rows.filter(e=>e.type==='purchase').reduce((s,e)=>s+Math.round(e.amount||0),0);
  const floats=rows.filter(e=>e.type==='float_out').reduce((s,e)=>s+Math.round(e.amount||0),0);
  const cl=_acctLastClose();
  return{kind:'category',found:true,name,since:cl?_acctMonthLabel(cl.month):'',canEntry:false,owed:0,
    tiles:[{l:'Spent on purchases',v:spent},{l:'Floats given',v:floats},{l:'Entries',v:rows.length,count:true}],
    rows:rows.map(e=>_acctKitEntryRow(e,_acctVendorName(e)||e.person||'')),total:spent+floats};
}
function _acctKitCategoryActions(){
  return{back:()=>window.acctGo('acct-vendors'),open:id=>window.acctOpenEntry(id),settle:()=>{},give:()=>{},
    openOld:()=>{const h=document.getElementById('acct-kit-host');if(h&&typeof kitUnmount==='function')kitUnmount(h);if(h)h.innerHTML=_acctCategoryOldHtml();}};
}
function _acctCategoryPage(){
  if(!_acctKitOn('StoreCategory'))return _acctCategoryOldHtml();
  setTimeout(()=>_acctKitHostMount('StoreCategory',_acctKitCategoryModel,_acctKitCategoryActions,_acctCategoryOldHtml),0);
  return '<div id="acct-kit-host"></div>';
}
function _acctKitVendorModel(v){
  const ag=_acctVendorAging(v._id),bal=_acctVendorBalance(v._id);
  const kind=(ACCT_VENDOR_KINDS.find(k=>k.key===v.kind)||{}).label||v.kind;
  const m={found:true,id:v._id,name:v.name,inactive:v.active===false,outsideWork:!!_acctOutVendor(v),kind,terms:_acctTermsLabel(v),
    meter:v.kind==='consumable'&&v.meter?(v.meter.type==='weighed'?'weighed':'counted')+' in '+v.meter.unit+' @ '+_acctRatePKR(v.meter.rate):'',
    nextPay:bal>0?(_acctIsPayDay(_acctToday())?'today':_ACCT_WEEKDAYS[_acctWeekdayOf(_acctNextPayDay(_acctToday()))]+' '+_acctDateLabel(_acctNextPayDay(_acctToday()))):'',
    contact:v.contact||{},supplies:v.supplies||[],notes:v.notes||'',bal,overdue:ag.overdue||0,oldest:ag.oldest?_acctDateLabel(ag.oldest):'',
    can:{record:_acctCanEntry(),edit:_acctCanEntry(),daily:v.kind==='consumable',toggle:_acctCanAdmin(),del:_acctIsSuper()},
    tab:_acctVendorTab,range:{from:_acctVendorRange.from||'',to:_acctVendorRange.to||''}};
  if(_acctVendorTab==='statement'){
    const from=_acctVendorRange.from||'0000-00-00',to=_acctVendorRange.to||'9999-99-99';
    const list=acctEntries.filter(e=>e.vendorId===v._id&&e.date>=from&&e.date<=to).slice().reverse();
    let b=from>'0000-00-00'?Math.round(_acctBalances(_acctAddDays(from,-1)).payables[v._id]||0):(_acctLastClose()?Math.round((_acctLastClose().payables||{})[v._id]||0):0);
    const opening=b;
    const rows=list.map(e=>{const fx=_acctEffect(e);if(e.status!=='void')b+=fx.payable;return{e,fx,b};});
    m.statement={opening,closing:b,ranged:from>'0000-00-00',rows:rows.slice().reverse().map(r=>{const e=r.e,fx=r.fx,paidNow=e.type==='purchase'&&e.source!=='credit';
      return{id:e._id,date:_acctDateLabel(e.date),part:_acctParticulars(e),paidNow,ref:e.ref||'',via:_acctSourceLabel(e),purchase:fx.payable>0?fx.payable:0,payment:fx.payable<0?-fx.payable:0,paidAmt:paidNow?Math.round(e.amount||0):0,bal:e.status==='void'?null:r.b,photo:!!e.photo,void:e.status==='void'};})};
  }else if(_acctVendorTab==='rates'){
    m.rates=_acctRateCard(v._id).map(c=>({desc:c.desc,code:c.itemCode,unit:c.unit,rate:_acctRatePKR(c.rate),min:_acctRatePKR(c.min),max:_acctRatePKR(c.max),n:c.n,qty:c.qty,date:_acctDateLabel(c.date),
      trend:c.n>1&&c.min!==c.max?(c.rate>=c.max?'highest':c.rate<=c.min?'lowest':''):''}));
  }else{
    const today=_acctToday();
    m.aging={advance:ag.advance||0,creditDays:ag.creditDays||0,unpaid:ag.unpaid.map(it=>{const age=_acctDaysBetween(it.date,today);const over=ag.creditDays>0&&age>ag.creditDays;
      return{id:it.id&&it.id!=='__close'?it.id:'',date:_acctDateLabel(it.date),label:it.label,amount:it.amount,open:it.open,age,over,due:ag.creditDays>0?(over?'overdue '+(age-ag.creditDays)+'d':_acctDateLabel(_acctAddDays(it.date,ag.creditDays))):'',};})};
  }
  return m;
}
function _acctKitVendorActions(id){
  return{back:()=>window.acctGo('acct-vendors'),open:e=>window.acctOpenEntry(e),tab:t=>window.acctVendorTab(t),range:(k,x)=>window.acctVendorRange(k,x),
    record:()=>window.acctForm('purchase',{vendorId:id}),pay:()=>window.acctForm('payment',{vendorId:id}),edit:()=>window.acctVendorWizard(id),
    daily:()=>window.acctOpenConsumable(id),excel:()=>window.acctExportVendor(id,_acctVendorRange.from,_acctVendorRange.to),
    toggle:()=>window.acctVendorToggleActive(id),del:()=>window.acctVendorDelete(id),
    openOld:()=>{const h=document.getElementById('acct-kit-host');if(h&&typeof kitUnmount==='function')kitUnmount(h);if(h)h.innerHTML=_acctVendorFallback();}};
}
function _acctVendorFallback(){const x=document.getElementById('acct-kit-passes');if(x)x.remove();return _acctVendorOldHtml();}
function _acctVendorPage(){
  const v=_acctVendor(_acctVendorId);
  if(!_acctKitOn('StoreVendor')||!v||_acctOutside.find(x=>x._id===_acctVendorId))return _acctVendorOldHtml();
  setTimeout(()=>_acctKitHostMount('StoreVendor',()=>_acctKitVendorModel(v),()=>_acctKitVendorActions(v._id),_acctVendorFallback),0);
  return '<div id="acct-kit-host"></div><div id="acct-kit-passes">'+_acctVendorPasses(v)+'</div>';
}
window.acctSetView=function(v){_acctView=v;_acctPage=0;_acctRerender();};
window.acctSetPeriod=function(p){_acctPeriod.preset=p;_acctPage=0;if(p==='custom'&&!_acctPeriod.from){_acctPeriod.from=_acctThisMonth()+'-01';_acctPeriod.to=_acctToday();}_acctRerender();};
window.acctSetRange=function(k,v){_acctPeriod[k]=v;_acctPage=0;_acctRerender();};
window.acctSetFilter=function(k,v){_acctFilter[k]=v;_acctPage=0;if(k==='type'&&v&&String(currentPage)!=='acct-ledger')window.showPage('acct-ledger');else _acctRerender();};
window.acctPageNav=function(n){_acctPage=n;_acctRerender();};
// Debounced + refocus-after-rerender, the fabInvSetSearch pattern.
window.acctSearch=function(v){
  _acctFilter.q=v||'';_acctPage=0;
  clearTimeout(window._acctSearchTo);
  window._acctSearchTo=setTimeout(()=>{_acctRerender();const i=document.getElementById('acct-q');if(i){i.focus();try{i.setSelectionRange(i.value.length,i.value.length);}catch(_){}}},180);
};

/* ── VENDORS ── */
function _acctVendorsOldHtml(noCats){
  const b=_acctBalances();
  const list=acctVendors.slice().sort((x,y)=>(b.payables[y._id]||0)-(b.payables[x._id]||0)||(x.name||'').localeCompare(y.name||''));
  let h=`<div class="card" style="padding:0;overflow:hidden">
    <div class="acct-toolbar">
      <div style="font-weight:700;flex:1">${list.length} vendor${list.length===1?'':'s'} · owed ${_acctPKR(_acctTotalPayables())}</div>
      <button class="btn-outline" onclick="window.acctExportPayables()">⬇ Payables</button>
      ${_acctCanEntry()?`<button class="btn-primary" style="width:auto;margin:0;padding:9px 14px" onclick="window.acctVendorWizard()">+ New vendor</button>`:''}
    </div>
    <div class="acct-table-wrap"><table class="acct-table">
      <thead><tr><th>Vendor</th><th>Supplies</th><th>Terms</th><th>Contact</th><th class="num">Balance owed</th><th class="num">Overdue</th><th class="num">Last purchase</th></tr></thead><tbody>`;
  if(!list.length)h+=`<tr><td colspan="7" class="empty" style="padding:32px">No vendors yet. Create the first one — the wizard asks how you pay them and sets the profile up to match.</td></tr>`;
  for(const v of list){
    const ag=_acctVendorAging(v._id);
    const last=acctEntries.find(e=>e.vendorId===v._id&&e.type==='purchase'&&e.status!=='void');
    h+=`<tr onclick="window.acctOpenVendor('${v._id}')"${v.active===false?' class="void"':''}>
      <td class="part"><b>${_acctEsc(v.name)}</b>${v.active===false?' <span class="acct-chip">inactive</span>':''}${_acctOutVendor(v)?' <span class="acct-chip">outside work</span>':''}</td>
      <td>${_acctEsc((ACCT_VENDOR_KINDS.find(k=>k.key===v.kind)||{}).label||'')}${v.kind==='consumable'&&v.meter?` · ${_acctEsc(v.meter.label||v.meter.unit)} @ ${_acctRatePKR(v.meter.rate)}`:''}</td>
      <td>${_acctEsc(_acctTermsLabel(v))}</td>
      <td>${_acctEsc(v.contact&&v.contact.person||'')}${v.contact&&v.contact.phone?` · ${_acctEsc(v.contact.phone)}`:''}</td>
      <td class="num ${(b.payables[v._id]||0)>0?'out':''}">${_acctPKR(b.payables[v._id]||0)}</td>
      <td class="num ${ag.overdue>0?'out':''}">${ag.overdue?_acctPKR(ag.overdue):'—'}</td>
      <td class="num">${last?_acctDateLabel(last.date):'—'}</td>
    </tr>`;
  }
  for(const v of _acctOutside.filter(v=>!v.moved).sort((x,y)=>(x.name||'').localeCompare(y.name||'')))h+=`<tr onclick="window.acctOpenVendor('${v._id}')"${v.active===false?' class="void"':''}>
      <td class="part"><b>${_acctEsc(v.name)}</b></td><td colspan="2">Outside work: gate passes only</td>
      <td>${_acctEsc([v.contact.person,v.contact.phone].filter(Boolean).join(' · '))}</td><td colspan="3"></td></tr>`;
  h+=`</tbody></table></div></div>`;
  h+=_acctRunnersCard();
  if(!noCats)h+=_acctCategoriesCard();
  return h;
}
// ── Runners — everyone who takes a float, each with their own log ──
// Afnan (24 Sept 2026): "there can be more then 1 runner so log created by
// name of other runner as well such as ABBAS". The list is DERIVED — the
// settings' runners ∪ every name a float was ever given to — so typing a
// new name on the float form IS how a runner is added; nothing has to be
// written to settings (whose runners field only owners may write). A
// runner's log is every float given to them, every bill paid from one of
// those floats and every change-back, matched by name (case-folded) and
// by the float the bill was paid from.
function _acctRunnerKey(n){return String(n||'').trim().toLowerCase();}
function _acctRunners(){
  const out=[];const seen=new Set();
  const add=n=>{n=String(n||'').trim();if(!n)return;const k=n.toLowerCase();if(seen.has(k))return;seen.add(k);out.push(n);};
  (_acctSettings().runners||[]).forEach(add);
  // newest first, so the spelling last used is the one shown; a voided float names nobody
  (acctEntries||[]).forEach(e=>{if(e&&e.type==='float_out'&&e.status!=='void')add(e.person);});
  return out;
}
function _acctRunnerEntries(name){
  const k=_acctRunnerKey(name);if(!k)return [];
  const live=acctEntries.filter(e=>e&&e.status!=='void'&&e.status!=='pending');
  const floatIds=new Set(live.filter(e=>e.type==='float_out'&&_acctRunnerKey(e.person)===k).map(e=>e._id));
  return live.filter(e=>((e.type==='float_out'||e.type==='runner_pay')&&_acctRunnerKey(e.person)===k)||(e.floatId&&floatIds.has(e.floatId)));
}
function _acctRunnerStats(){
  const open=_acctOpenFloats();
  return _acctRunners().map(name=>{
    const rows=_acctRunnerEntries(name);
    const given=rows.filter(e=>e.type==='float_out').reduce((s,e)=>s+Math.round(e.amount||0),0);
    const spent=rows.filter(e=>e.type==='purchase').reduce((s,e)=>s+Math.round(e.amount||0),0);
    const back=rows.filter(e=>e.type==='float_in').reduce((s,e)=>s+Math.round(e.amount||0),0);
    const k=_acctRunnerKey(name);
    const openLeft=open.filter(f=>_acctRunnerKey(f.person)===k).reduce((s,f)=>s+f.left,0);
    const last=rows.filter(e=>e.type==='float_out').reduce((m,e)=>(!m||e.date>m)?e.date:m,'');
    const owed=_acctRunnerOwedTo(name);
    return {name,count:rows.length,given,spent,back,openLeft,owed,last};
  }).sort((a,b)=>b.openLeft-a.openLeft||b.owed-a.owed||b.given-a.given||a.name.localeCompare(b.name));
}
function _acctRunnersCard(){
  const stats=_acctRunnerStats();
  let h=`<div class="card" style="padding:0;overflow:hidden">
    <div class="acct-toolbar">
      <div style="flex:1"><div style="font-weight:700">${stats.length} runner${stats.length===1?'':'s'}</div><div style="font-size:13px;color:var(--muted)">Everyone who takes a float, each with their own log. A new runner is added by typing their name on the float form.</div></div>
    </div>
    <div class="acct-table-wrap"><table class="acct-table">
      <thead><tr><th>Runner</th><th class="num">Floats given</th><th class="num">Spent on bills</th><th class="num">Change back</th><th class="num">Still to account for</th><th class="num">Owed to runner</th><th class="num">Last float</th></tr></thead><tbody>`;
  for(const r of stats){
    h+=`<tr data-r="${_acctEsc(r.name)}" onclick="window.acctOpenRunner(this.dataset.r)">
      <td class="part"><b>${_acctEsc(r.name)}</b></td>
      <td class="num">${r.given?_acctPKR(r.given):'—'}</td>
      <td class="num">${r.spent?_acctPKR(r.spent):'—'}</td>
      <td class="num">${r.back?_acctPKR(r.back):'—'}</td>
      <td class="num ${r.openLeft>0?'out':''}">${r.openLeft>0?_acctPKR(r.openLeft):'—'}</td>
      <td class="num ${r.owed>0?'out':''}">${r.owed>0?_acctPKR(r.owed):'—'}</td>
      <td class="num">${r.last?_acctDateLabel(r.last):'—'}</td>
    </tr>`;
  }
  h+=`</tbody></table></div></div>`;
  return h;
}
window.acctOpenRunner=function(name){
  name=String(name||'').trim();if(!name)return;
  _acctRunnerId=name;_acctPage=0;window.showPage('acct-runner');
};
function _acctRunnerOldHtml(){
  const name=_acctRunners().find(r=>_acctRunnerKey(r)===_acctRunnerKey(_acctRunnerId))||'';
  if(!name)return `<div class="card"><div class="empty">Runner not found. <button class="btn-outline" onclick="window.acctGo('acct-vendors')">Back to vendors</button></div></div>`;
  const rows=_acctRunnerEntries(name).sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.ts||0)-(a.ts||0));
  const st=_acctRunnerStats().find(r=>r.name===name)||{given:0,spent:0,back:0,openLeft:0,owed:0};
  const cl=_acctLastClose();
  let h=`<div class="card">
    <button class="btn-outline" style="padding:4px 10px;font-size:12px;margin-bottom:8px" onclick="window.acctGo('acct-vendors')">← Store vendors</button>
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
      <div><div style="font-size:19px;font-weight:800">${_acctEsc(name)}</div><div style="font-size:13px;color:var(--muted)">Runner · every float given, every bill paid from one and every change back${cl?` · since the ${_acctMonthLabel(cl.month)} close`:''}</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${_acctCanEntry()&&st.owed>0?`<button class="btn-outline" onclick="window.acctForm('runner_pay',{person:${JSON.stringify(name).replace(/"/g,'&quot;')}})">Settle ${_acctPKR(st.owed)}</button>`:''}
        ${_acctCanEntry()?`<button class="btn-primary" style="width:auto;margin:0;padding:9px 14px" onclick="window.acctForm('float_out',{person:${JSON.stringify(name).replace(/"/g,'&quot;')}})">Give a float</button>`:''}
      </div>
    </div>
    <div class="acct-tiles" style="margin-top:12px">
      ${_acctTile('Floats given',st.given)}
      ${_acctTile('Spent on bills',st.spent)}
      ${_acctTile('Change back',st.back)}
      ${_acctTile('Still to account for',st.openLeft,{danger:st.openLeft>0})}
      ${_acctTile('Owed to runner',st.owed,{danger:st.owed>0,sub:st.owed>0?'spent over the float — settle it':'nothing over the float'})}
    </div>
  </div>`;
  let tb=`<div class="acct-table-wrap"><table class="acct-table">
    <thead><tr><th>Date</th><th>Particulars</th><th>Category</th><th>Vendor</th><th class="num">Amount</th></tr></thead><tbody>`;
  if(!rows.length)tb+=`<tr><td colspan="5" class="empty" style="padding:28px">No floats given to ${_acctEsc(name)} yet.</td></tr>`;
  for(const e of rows){
    const type=`<span class="acct-type">${_acctEsc(ACCT_TYPES[e.type]?ACCT_TYPES[e.type].label:e.type)}</span>`;
    tb+=`<tr onclick="window.acctOpenEntry('${e._id}')">
      <td class="date">${_acctDateLabel(e.date)}</td>
      <td class="part">${type} ${_acctEsc(_acctParticulars(e))}</td>
      <td>${_acctEsc(e.category||'')}</td>
      <td>${_acctEsc(_acctVendorName(e))}</td>
      <td class="num ${e.type==='float_out'||e.type==='runner_pay'?'out':''}">${_acctPKR(e.amount)}</td>
    </tr>`;
  }
  tb+=`</tbody></table></div>`;
  h+=`<div class="card" style="padding:0;overflow:hidden">${_acctV()?_acctViewTotals(tb,rows,rows.length):tb}</div>`;
  return h;
}

// ── Categories — what money is spent ON, beside WHO it is paid to ──
// Afnan (24 Sept 2026): a runner is sent for many purposes (fuel for round
// trips, maintenance work, small items), so a float carries a category,
// and the Vendors tab lists every category with everything recorded under
// it. The list is DERIVED (_acctCategories: settings ∪ in use) and the
// figures are derived from the entries — nothing is stored per category.
function _acctCategoryKey(c){return String(c||'').trim().toLowerCase();}
function _acctCategoryEntries(cat){
  const k=_acctCategoryKey(cat);if(!k)return [];
  return acctEntries.filter(e=>e&&e.status!=='void'&&e.status!=='pending'&&(e.type==='purchase'||e.type==='float_out')&&_acctCategoryKey(e.category)===k);
}
function _acctCategoryStats(){
  return _acctCategories().map(name=>{
    const rows=_acctCategoryEntries(name);
    const spent=rows.filter(e=>e.type==='purchase').reduce((s,e)=>s+Math.round(e.amount||0),0);
    const floats=rows.filter(e=>e.type==='float_out').reduce((s,e)=>s+Math.round(e.amount||0),0);
    const last=rows.reduce((m,e)=>(!m||e.date>m)?e.date:m,'');
    return {name,count:rows.length,spent,floats,last};
  }).sort((a,b)=>(b.spent+b.floats)-(a.spent+a.floats)||a.name.localeCompare(b.name));
}
function _acctCategoriesCard(){
  const stats=_acctCategoryStats();
  let h=`<div class="card" style="padding:0;overflow:hidden">
    <div class="acct-toolbar">
      <div style="flex:1"><div style="font-weight:700">${stats.length} categor${stats.length===1?'y':'ies'}</div><div style="font-size:13px;color:var(--muted)">What the money was spent on — purchases and runner floats by purpose. Open one to see every entry under it.</div></div>
      ${_acctCanEntry()?`<button class="btn-outline" onclick="window.acctCategoryNew()">+ New category</button>`:''}
    </div>
    <div class="acct-table-wrap"><table class="acct-table">
      <thead><tr><th>Category</th><th class="num">Entries</th><th class="num">Spent (purchases)</th><th class="num">Floats given</th><th class="num">Last entry</th></tr></thead><tbody>`;
  for(const c of stats){
    h+=`<tr data-c="${_acctEsc(c.name)}" onclick="window.acctOpenCategory(this.dataset.c)">
      <td class="part"><b>${_acctEsc(c.name)}</b></td>
      <td class="num">${c.count||'—'}</td>
      <td class="num">${c.spent?_acctPKR(c.spent):'—'}</td>
      <td class="num">${c.floats?_acctPKR(c.floats):'—'}</td>
      <td class="num">${c.last?_acctDateLabel(c.last):'—'}</td>
    </tr>`;
  }
  h+=`</tbody></table></div></div>`;
  return h;
}
window.acctOpenCategory=function(name){
  name=String(name||'').trim();if(!name)return;
  _acctCategoryId=name;_acctPage=0;window.showPage('acct-category');
};
window.acctCategoryNew=function(){
  if(!_acctCanEntry())return;
  const name=String(prompt('New category name (what money gets spent on — e.g. Fuel, Small items)')||'').trim();
  if(!name)return;
  const have=_acctCategories().find(c=>c.toLowerCase()===name.toLowerCase());
  if(have){showToast(`"${have}" is already on the list.`);return;}
  _acctAddCategory(name);
  showToast(`Category "${name}" added.`);
  _acctRerender();
};
function _acctCategoryOldHtml(){
  const name=_acctCategories().find(c=>_acctCategoryKey(c)===_acctCategoryKey(_acctCategoryId))||_acctCategoryId;
  const rows=_acctCategoryEntries(name);
  if(!name||(!rows.length&&!_acctCategories().some(c=>_acctCategoryKey(c)===_acctCategoryKey(name))))return `<div class="card"><div class="empty">Category not found. <button class="btn-outline" onclick="window.acctGo('acct-vendors')">Back to vendors</button></div></div>`;
  rows.sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.ts||0)-(a.ts||0));
  const spent=rows.filter(e=>e.type==='purchase').reduce((s,e)=>s+Math.round(e.amount||0),0);
  const floats=rows.filter(e=>e.type==='float_out').reduce((s,e)=>s+Math.round(e.amount||0),0);
  const cl=_acctLastClose();
  let h=`<div class="card">
    <button class="btn-outline" style="padding:4px 10px;font-size:12px;margin-bottom:8px" onclick="window.acctGo('acct-vendors')">← Store vendors</button>
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
      <div><div style="font-size:19px;font-weight:800">${_acctEsc(name)}</div><div style="font-size:13px;color:var(--muted)">Category · every purchase and runner float recorded under it${cl?` · since the ${_acctMonthLabel(cl.month)} close`:''}</div></div>
    </div>
    <div class="acct-tiles" style="margin-top:12px">
      ${_acctTile('Spent on purchases',spent)}
      ${_acctTile('Floats given',floats)}
      ${_acctTile('Entries',rows.length)}
    </div>
  </div>`;
  let tb=`<div class="acct-table-wrap"><table class="acct-table">
    <thead><tr><th>Date</th><th>Particulars</th><th>Vendor / person</th><th>Source</th><th class="num">Amount</th></tr></thead><tbody>`;
  if(!rows.length)tb+=`<tr><td colspan="5" class="empty" style="padding:28px">Nothing recorded under this category yet. A purchase's Category, or a float's, puts it here.</td></tr>`;
  for(const e of rows){
    const type=`<span class="acct-type">${_acctEsc(ACCT_TYPES[e.type]?ACCT_TYPES[e.type].label:e.type)}</span>`;
    tb+=`<tr onclick="window.acctOpenEntry('${e._id}')">
      <td class="date">${_acctDateLabel(e.date)}</td>
      <td class="part">${type} ${_acctEsc(_acctParticulars(e))}</td>
      <td>${_acctEsc(_acctVendorName(e)||e.person||'')}</td>
      <td>${_acctEsc(_acctSourceLabel(e))}</td>
      <td class="num">${_acctPKR(e.amount)}</td>
    </tr>`;
  }
  if(rows.length)tb+=`<tr class="tot"><td colspan="4">Total</td><td class="num"><b>${_acctPKR(spent+floats)}</b></td></tr>`;
  tb+=`</tbody></table></div>`;
  h+=`<div class="card" style="padding:0;overflow:hidden">${_acctV()?_acctViewTotals(tb,rows,rows.length):tb}</div>`;
  return h;
}
window.acctOpenVendor=function(id){_acctVendorId=id;_acctVendorTab='statement';_acctVendorRange={from:'',to:''};window.showPage('acct-vendor');};
function _acctVendorOldHtml(){
  const v=_acctVendor(_acctVendorId),out=_acctOutside.find(x=>x._id===_acctVendorId);
  if(out&&out.moved)return `<div class="card"><button class="btn-outline" style="padding:4px 10px;font-size:12px;margin-bottom:8px" onclick="window.acctGo('acct-vendors')">← Store vendors</button>
    <div style="font-size:21px;font-weight:800;line-height:1.2">${_acctEsc(out.name)}</div><div style="font-size:13px;color:var(--muted);margin-top:6px">${_ACCT_MOVED_NO}</div></div>`;
  if(out)return `<div class="card">
    <button class="btn-outline" style="padding:4px 10px;font-size:12px;margin-bottom:8px" onclick="window.acctGo('acct-vendors')">← Store vendors</button>
    <div style="font-size:21px;font-weight:800;line-height:1.2">${_acctEsc(out.name)}</div>
    <div style="font-size:13px;margin-top:6px">${[_acctEsc(out.contact.person||''),out.contact.phone?`<a href="tel:${_acctEsc(out.contact.phone)}" style="color:var(--text)">${_acctEsc(out.contact.phone)}</a>`:'',_acctEsc(out.contact.address||'')].filter(Boolean).join(' · ')}</div>
    <div style="font-size:13px;color:var(--muted);margin-top:6px">Outside work vendor. Only the gate passes are shown here.</div></div>`+_acctVendorPasses(out);
  if(!v)return `<div class="card"><div class="empty">Vendor not found. <button class="btn-outline" onclick="window.acctGo('acct-vendors')">Back to vendors</button></div></div>`;
  const ag=_acctVendorAging(v._id);const bal=_acctVendorBalance(v._id);
  const kind=(ACCT_VENDOR_KINDS.find(k=>k.key===v.kind)||{}).label||v.kind;
  let h=`<div class="card">
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start">
      <div style="min-width:0">
        <button class="btn-outline" style="padding:4px 10px;font-size:12px;margin-bottom:8px" onclick="window.acctGo('acct-vendors')">← Store vendors</button>
        <div style="font-size:21px;font-weight:800;line-height:1.2">${_acctEsc(v.name)}${v.active===false?' <span class="acct-chip">inactive</span>':''}${_acctOutVendor(v)?' <span class="acct-chip" title="Only Afnan, Ammar and Mustafa see this vendor\'s bills and balance">outside work</span>':''}</div>
        <div style="font-size:13px;color:var(--muted);margin-top:4px">${_acctEsc(kind)} · ${_acctEsc(_acctTermsLabel(v))}${v.kind==='consumable'&&v.meter?` · ${_acctEsc(v.meter.type==='weighed'?'weighed':'counted')} in ${_acctEsc(v.meter.unit)} @ ${_acctRatePKR(v.meter.rate)}`:''}${_acctVendorBalance(v._id)>0?` · next pay day ${_acctIsPayDay(_acctToday())?'<b>today</b>':_acctEsc(_ACCT_WEEKDAYS[_acctWeekdayOf(_acctNextPayDay(_acctToday()))]+' '+_acctDateLabel(_acctNextPayDay(_acctToday())))}`:''}</div>
        <div style="font-size:13px;margin-top:6px">${v.contact&&v.contact.person?_acctEsc(v.contact.person)+' · ':''}${v.contact&&v.contact.phone?`<a href="tel:${_acctEsc(v.contact.phone)}" style="color:var(--text)">${_acctEsc(v.contact.phone)}</a>`:''}${v.contact&&v.contact.address?` · ${_acctEsc(v.contact.address)}`:''}</div>
        ${(v.supplies||[]).length?`<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">${v.supplies.map(s=>`<span class="acct-chip">${_acctEsc(s)}</span>`).join('')}</div>`:''}
        ${v.notes?`<div style="font-size:13px;color:var(--muted);margin-top:6px">${_acctEsc(v.notes)}</div>`:''}
      </div>
      <div class="acct-tiles" style="margin:0;flex:0 1 380px">
        ${_acctTile('Balance owed',bal,{danger:bal>0&&ag.overdue>0})}
        ${_acctTile('Overdue',ag.overdue,{danger:ag.overdue>0,sub:ag.oldest?'oldest bill '+_acctDateLabel(ag.oldest):''})}
      </div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
      ${_acctCanEntry()?`${_acctV()?_acctViewVendorButtons(v,bal):`<button class="btn-primary" style="width:auto;margin:0;padding:9px 14px" onclick="window.acctForm('purchase',{vendorId:'${v._id}'})">Record purchase</button>
      ${bal>0?`<button class="btn-outline" onclick="window.acctForm('payment',{vendorId:'${v._id}'})">Pay ${_acctPKR(bal)}</button>`:`<button class="btn-outline" onclick="window.acctForm('payment',{vendorId:'${v._id}'})">Pay vendor</button>`}`}
      <button class="btn-outline" onclick="window.acctVendorWizard('${v._id}')">Edit profile</button>`:''}
      ${v.kind==='consumable'?`<button class="btn-outline" onclick="window.acctOpenConsumable('${v._id}')">Daily log</button>`:''}
      <button class="btn-outline" onclick="window.acctExportVendor('${v._id}',_acctVendorRange.from,_acctVendorRange.to)">⬇ Excel</button>
      ${_acctCanAdmin()?`<button class="btn-outline" onclick="window.acctVendorToggleActive('${v._id}')">${v.active===false?'Reactivate':'Deactivate'}</button>`:''}
      ${_acctIsSuper()?`<button class="btn-outline acct-super" style="color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.acctVendorDelete('${v._id}')">Delete vendor…</button>`:''}
    </div>
  </div>`;
  const tabs=[['statement','Statement'],['rates','Rate card'],['aging','Unpaid bills']];
  h+=`<div class="card"${_acctV()?' id="acct-v-list"':''} style="padding:0;overflow:hidden">
    <div class="acct-toolbar">
      <div class="gp-tabs" style="margin:0;max-width:360px;flex:1 1 240px">${tabs.map(t=>`<button class="gp-tab${_acctVendorTab===t[0]?' active':''}" onclick="window.acctVendorTab('${t[0]}')">${t[1]}</button>`).join('')}</div>
      ${_acctVendorTab==='statement'?`<input type="date" class="acct-sel" value="${_acctEsc(_acctVendorRange.from)}" onchange="window.acctVendorRange('from',this.value)"><input type="date" class="acct-sel" value="${_acctEsc(_acctVendorRange.to)}" onchange="window.acctVendorRange('to',this.value)">`:''}
    </div>`;
  if(_acctVendorTab==='statement')h+=_acctVendorStatement(v);
  else if(_acctVendorTab==='rates')h+=_acctVendorRates(v);
  else h+=_acctVendorAgingTable(v,ag);
  h+=`</div>`;
  return h+_acctVendorPasses(v);
}
// Read only: the gate passes that went to this vendor, from the passes and returns already in memory. No money here.
const ACCT_PASS_MAX=50;
function _acctVendorPasses(v){
  const again=()=>{if(_acctVendorId===v._id&&currentPage==='acct-vendor')_acctRerender();};
  if(!_gpp.parties&&!_gpp.loading&&!_gpp.partiesErr)gppLoad(false).then(again);   // the vendor's other names, read once
  const wait=typeof gplEnsureLoaded==='function'?gplEnsureLoaded():null;if(wait)wait.then(again);   // the store login reads no passes at sign-in
  const st=_gppPassState(),am=gpcAliasMap(_gpp.parties||[]).map,key=gpcResolveKey(gpcPartyKey(v.name),am);
  const all=st.ok&&key?allPasses.filter(p=>gpcPartyOf(p,_gpp.parties||[])===key).sort((a,b)=>(b.ts||0)-(a.ts||0)):[];
  const row=p=>{
    const s=_gpBackState(p,_gpReturnedSoFar(p.id)),u=_acctEsc(_gpUnitLabel(p)),dead=p.voided||p.cancelled,out=dead||!p.expectReturn?0:Math.max(0,s.outstanding);
    return `<tr${dead?' style="opacity:.6"':''}><td><b>${_acctEsc(p.id)}</b>${dead?' <span class="acct-chip">removed</span>':''}</td><td>${_acctEsc(p.date||'')}</td><td>${_acctEsc(p.poId||'-')}</td><td>${_acctEsc(p.purpose||'-')}</td><td class="num">${s.sent} ${u}</td><td class="num">${s.back}</td><td class="num"><b>${out}</b>${p.closedShort&&!dead?`<div style="font-size:12px">Closed short${vgpShortText(p,': ')}</div>`:''}</td><td>${_gppSizes(p).replace(/^ · /,'')||'-'}</td></tr>`;
  };
  return `<div class="card" style="padding:0;overflow:hidden"><div style="padding:14px 16px;font-weight:700">Gate passes${all.length?` (${all.length})`:''}</div>${!st.ok?`<div class="empty" role="${wait?'status':'alert'}">${wait?'Loading gate passes…':_acctEsc(st.why)}</div>`
    :!all.length?`<div class="empty">No gate passes for ${_acctEsc(v.name)} yet.</div>`
    :`<div class="acct-table-wrap"><table class="acct-table"><thead><tr><th>Gate pass</th><th>Date</th><th>PO</th><th>Job</th><th class="num">Sent</th><th class="num">Back</th><th class="num">Still out</th><th>Pieces by size</th></tr></thead><tbody>${all.slice(0,ACCT_PASS_MAX).map(row).join('')}</tbody></table></div>${all.length>ACCT_PASS_MAX?`<div class="empty">The newest ${ACCT_PASS_MAX} are shown.</div>`:''}`}</div>`;
}
/* For Accounts > Vendors (js/vendor-accounts-data.js). The store's vendors with what the store owes each today, moved ones too, for the owners' set-up: [{id,name,active,moved,balance}]. Read fresh; throws when a part could not be read. */
async function acctStoreVendors(){
  if(!_acctCanAdmin()||!_acctSeesOutside())throw new Error('Only Afnan and Ammar set up a vendor.');
  await loadAccountsData(true);
  if(_acctLoadErr)throw new Error('Store Accounts could not be read ('+_acctLoadErr.cols.join(', ')+'). Try again.');
  const pay=_acctBalances(null,true).payables;
  return acctVendors.concat(_acctOutside).map(v=>({id:v._id,name:v.name,active:v.active!==false,moved:v.moved||null,balance:Math.round(pay[v._id]||0)}));
}
/* The old store rows of a vendor, oldest first, closed months included: {rows:[{date,what,ref,billed,paid,balance,void,late}], balance}. late: entered in the store after the move, so it is in no opening balance. entries: every acct_entries row with its vendorId. */
function acctStoreBook(entries,movedAt){
  let bal=0;
  const rows=entries.filter(e=>e.status!=='pending').sort((a,b)=>String(a.date).localeCompare(String(b.date))||(a.ts||0)-(b.ts||0)).map(e=>{
    const p=_acctEffect(e).payable,now=e.type==='purchase'&&e.source!=='credit'&&e.status!=='void'?Math.round(e.amount||0):0;bal+=p;
    return{date:e.date,what:_acctParticulars(e),ref:e.ref||'',billed:Math.max(0,p)||now,paid:Math.max(0,-p)||now,balance:bal,void:e.status==='void',late:!!movedAt&&(e.ts||0)>movedAt};
  });
  return{rows,balance:bal};
}
window.acctVendorTab=function(t){_acctVendorTab=t;_acctRerender();};
window.acctVendorRange=function(k,v){_acctVendorRange[k]=v;_acctRerender();};
function _acctVendorStatement(v){
  const from=_acctVendorRange.from||'0000-00-00',to=_acctVendorRange.to||'9999-99-99';
  const list=acctEntries.filter(e=>e.vendorId===v._id&&e.date>=from&&e.date<=to).slice().reverse();
  let bal=from>'0000-00-00'?Math.round(_acctBalances(_acctAddDays(from,-1)).payables[v._id]||0):(_acctLastClose()?Math.round((_acctLastClose().payables||{})[v._id]||0):0);
  const opening=bal;
  const rows=list.map(e=>{const fx=_acctEffect(e);if(e.status!=='void')bal+=fx.payable;return {e,fx,bal};});
  let h=`<div class="acct-table-wrap"><table class="acct-table"><thead><tr><th>Date</th><th>Particulars</th><th>Ref</th><th>Paid via</th><th class="num">Purchases</th><th class="num">Payments</th><th class="num">Balance owed</th><th></th></tr></thead><tbody>
    <tr class="tot"><td colspan="6">Opening balance</td><td class="num bal">${_acctPKR(opening)}</td><td></td></tr>`;
  if(!rows.length)h+=`<tr><td colspan="8" class="empty" style="padding:28px">No transactions with this vendor${from>'0000-00-00'?' in this range':''}.</td></tr>`;
  for(const r of rows.slice().reverse()){
    const e=r.e,fx=r.fx;const paidNow=e.type==='purchase'&&e.source!=='credit';
    h+=`<tr class="${e.status==='void'?'void':''}" onclick="window.acctOpenEntry('${e._id}')">
      <td class="date">${_acctDateLabel(e.date)}</td><td class="part">${_acctEsc(_acctParticulars(e))}${paidNow?' <span class="acct-chip ok">paid at purchase</span>':''}</td><td class="ref">${_acctEsc(e.ref||'')}</td><td>${_acctEsc(_acctSourceLabel(e))}</td>
      <td class="num out">${fx.payable>0?_acctPKR(fx.payable):(paidNow?'<span style="color:var(--muted)">'+_acctPKR(e.amount)+'</span>':'')}</td>
      <td class="num in">${fx.payable<0?_acctPKR(-fx.payable):(paidNow?'<span style="color:var(--muted)">'+_acctPKR(e.amount)+'</span>':'')}</td>
      <td class="num bal">${e.status==='void'?'':_acctPKR(r.bal)}</td><td class="flags">${e.photo?'📎':''}${e.status==='void'?'<span class="acct-chip">void</span>':''}</td></tr>`;
  }
  h+=`</tbody><tfoot><tr class="tot"><td colspan="6">Closing balance</td><td class="num bal">${_acctPKR(bal)}</td><td></td></tr></tfoot></table></div>`;
  return _acctV()?_acctViewTotals(h,list,acctEntries.filter(e=>e.vendorId===v._id).length,{kind:'vendor'}):h;
}
function _acctVendorRates(v){
  const card=_acctRateCard(v._id);
  let h=`<div class="acct-table-wrap"><table class="acct-table"><thead><tr><th>Item</th><th>Code</th><th>Unit</th><th class="num">Last rate</th><th class="num">Lowest</th><th class="num">Highest</th><th class="num">Bought</th><th class="num">Total qty</th><th class="num">Last bought</th></tr></thead><tbody>`;
  if(!card.length)h+=`<tr><td colspan="9" class="empty" style="padding:28px">No purchase lines yet. Rates appear here automatically from every purchase recorded against this vendor.</td></tr>`;
  for(const c of card){
    const cur=c.rate,trend=c.n>1&&c.min!==c.max?(cur>=c.max?'<span class="acct-chip urgent">highest</span>':cur<=c.min?'<span class="acct-chip ok">lowest</span>':''):'';
    h+=`<tr><td class="part"><b>${_acctEsc(c.desc)}</b></td><td class="ref">${_acctEsc(c.itemCode)}</td><td>${_acctEsc(c.unit)}</td><td class="num bal">${_acctRatePKR(c.rate)} ${trend}</td><td class="num">${_acctRatePKR(c.min)}</td><td class="num">${_acctRatePKR(c.max)}</td><td class="num">${c.n}×</td><td class="num">${c.qty}</td><td class="num">${_acctDateLabel(c.date)}</td></tr>`;
  }
  h+=`</tbody></table></div>`;
  return h;
}
function _acctVendorAgingTable(v,ag){
  const today=_acctToday();
  let h=`<div class="acct-table-wrap"><table class="acct-table"><thead><tr><th>Bill date</th><th>Particulars</th><th class="num">Bill</th><th class="num">Still open</th><th class="num">Age</th><th>Due</th></tr></thead><tbody>`;
  if(!ag.unpaid.length)h+=`<tr><td colspan="6" class="empty" style="padding:28px">Nothing unpaid${ag.advance?' — in fact '+_acctPKR(ag.advance)+' has been paid in advance':''}.</td></tr>`;
  for(const it of ag.unpaid){
    const age=_acctDaysBetween(it.date,today);const over=ag.creditDays>0&&age>ag.creditDays;
    h+=`<tr${it.id&&it.id!=='__close'?` onclick="window.acctOpenEntry('${it.id}')"`:''}><td class="date">${_acctDateLabel(it.date)}</td><td class="part">${_acctEsc(it.label)}</td><td class="num">${_acctPKR(it.amount)}</td><td class="num out">${_acctPKR(it.open)}</td><td class="num ${over?'out':''}">${age}d</td><td>${ag.creditDays>0?(over?`<span class="acct-chip urgent">overdue ${age-ag.creditDays}d</span>`:_acctDateLabel(_acctAddDays(it.date,ag.creditDays))):'—'}</td></tr>`;
  }
  h+=`</tbody></table></div>`;
  return _acctV()?_acctViewUnpaid(h,ag):h;
}
window.acctVendorToggleActive=async function(id){
  const v=_acctVendor(id);if(!v)return;
  const on=v.active===false;
  if(!confirm(on?`Reactivate ${v.name}?`:`Deactivate ${v.name}? Their history stays; they just stop appearing in pickers and alerts.`))return;
  const upd=Object.assign({},v,{active:on,updatedAt:Date.now()});delete upd._id;
  try{await fsSet('acct_vendors',id,upd);Object.assign(v,upd);showToast(on?'Vendor reactivated ✓':'Vendor deactivated ✓');_acctRerender();}
  catch(e){showToast('Save failed: '+e.message,true);}
};

/* ── CONSUMABLES (daily meter logs) ── */
window.acctOpenConsumable=function(vendorId,month){if(_acctOutRefuse(vendorId))return;_acctConsVendor=vendorId||_acctConsVendor;_acctConsMonth=month||_acctConsMonth||_acctThisMonth();window.showPage('acct-consumables');};
function _acctConsumablesOldHtml(){
  const vendors=acctVendors.filter(v=>v.kind==='consumable'&&v.active!==false);
  if(!vendors.length)return `<div class="card"><div class="empty" style="padding:32px">No daily-consumable vendors yet.<br><span style="font-size:13px">Create a vendor and answer <b>“Daily consumable”</b> to the “what do they supply” question — the wizard then asks whether it is counted (bottles) or weighed (gas, kg) and at what rate.</span>${_acctCanEntry()?`<div style="margin-top:12px"><button class="btn-primary" style="width:auto;margin:0;padding:9px 14px" onclick="window.acctVendorWizard(null,'consumable')">+ New consumable vendor</button></div>`:''}</div></div>`;
  if(!_acctConsVendor||!vendors.some(v=>v._id===_acctConsVendor))_acctConsVendor=vendors[0]._id;
  if(!_acctConsMonth)_acctConsMonth=_acctThisMonth();
  const v=_acctVendor(_acctConsVendor);const m=v.meter||{type:'count',unit:'unit',rate:0};
  const key=v._id+'_'+_acctConsMonth;
  const bill=acctEntries.find(e=>e.meterKey===key&&e.status!=='void');
  let h=`<div class="card" style="padding:0;overflow:hidden">
    <div class="acct-toolbar">
      <div class="gp-tabs" style="margin:0;flex:1 1 240px;max-width:520px">${vendors.map(x=>`<button class="gp-tab${x._id===_acctConsVendor?' active':''}" onclick="window.acctOpenConsumable('${x._id}')">${_acctEsc(x.name)}</button>`).join('')}</div>
      <button class="btn-outline" onclick="window.acctOpenConsumable(null,'${_acctMonthAdd(_acctConsMonth,-1)}')">‹</button>
      <div style="font-weight:700;min-width:140px;text-align:center">${_acctMonthLabel(_acctConsMonth)}</div>
      <button class="btn-outline" onclick="window.acctOpenConsumable(null,'${_acctMonthAdd(_acctConsMonth,1)}')" ${_acctConsMonth>=_acctThisMonth()?'disabled':''}>›</button>
    </div>
    <div style="padding:12px 16px;font-size:13px;color:var(--muted)">${m.type==='weighed'
      ?`<b>${_acctEsc(v.name)}</b> is <b>weighed</b>: enter the ${_acctEsc(m.unit)} delivered each day and the ${_acctEsc(m.unit)} still in the cylinder you handed back. Net = delivered − returned, billed at <b>${_acctRatePKR(m.rate)} / ${_acctEsc(m.unit)}</b>.`
      :`<b>${_acctEsc(v.name)}</b> is <b>counted</b>: enter how many ${_acctEsc(m.unit)}s came in each day. Billed at <b>${_acctRatePKR(m.rate)} / ${_acctEsc(m.unit)}</b>.`}
      ${_acctMonthClosed(_acctConsMonth)?' <span class="acct-chip">month closed</span>':''}</div>
    <div id="acct-cons-grid">${gvLoaderSection('Loading daily log')}</div>
    <div id="acct-cons-foot" data-bill="${bill?bill._id:''}"></div>
  </div>`;
  return h;
}
function _acctConsAfterRender(){
  if(document.getElementById('acct-kit-host'))return _acctKitConsStart();
  const v=_acctVendor(_acctConsVendor);if(!v)return;
  const month=_acctConsMonth;
  _acctMeterLogs(v._id,month).then(logs=>{
    if(currentPage!=='acct-consumables'||_acctConsVendor!==v._id||_acctConsMonth!==month)return;
    const grid=document.getElementById('acct-cons-grid');if(grid)grid.innerHTML=_acctConsGrid(v,month,logs);
    const foot=document.getElementById('acct-cons-foot');if(foot)foot.innerHTML=_acctConsFoot(v,month,logs);
  }).catch(e=>{const grid=document.getElementById('acct-cons-grid');if(grid)grid.innerHTML=`<div class="card" style="margin:12px;border-color:var(--accent-urgent)"><b>Could not read the daily log</b><div style="font-size:13px;color:var(--muted)">${_acctEsc(e.message||e)}</div><button class="btn-outline" style="margin-top:8px" onclick="window.acctOpenConsumable()">Retry</button></div>`;});
}
function _acctConsNet(m,l){const q=Number(l.qty)||0;return m.type==='weighed'?Math.max(0,q-(Number(l.residual)||0)):q;}
function _acctConsGrid(v,month,logs){
  const m=v.meter||{};const weighed=m.type==='weighed';
  const byDate={};for(const l of logs)byDate[l.date]=l;
  const days=_acctDaysInMonth(month);const today=_acctToday();
  const can=_acctCanEntry()&&!_acctMonthClosed(month);
  let h=`<div class="acct-table-wrap"><table class="acct-table cons"><thead><tr><th>Day</th><th class="num">${weighed?'Delivered ('+_acctEsc(m.unit)+')':'Received ('+_acctEsc(m.unit)+'s)'}</th>${weighed?`<th class="num">Returned in cylinder (${_acctEsc(m.unit)})</th><th class="num">Net used</th>`:''}<th class="num">Amount</th><th>Logged by</th><th>Note</th></tr></thead><tbody>`;
  let tot=0,totAmt=0;
  for(let d=1;d<=days;d++){
    const date=month+'-'+_acctPad(d);
    if(date>today)break;
    const l=byDate[date]||{};const net=_acctConsNet(m,l);const rate=l.rate!=null?l.rate:(m.rate||0);const amt=Math.round(net*rate);
    tot+=net;totAmt+=amt;
    const dt=new Date(date+'T00:00:00');const wd=dt.toLocaleDateString('en-PK',{weekday:'short'});
    const inp=(f,val)=>can?`<input type="number" inputmode="decimal" min="0" step="any" class="acct-cons-in" data-date="${date}" data-f="${f}" value="${val!=null&&val!==''?val:''}" placeholder="—" onchange="window.acctConsSave('${v._id}','${date}')">`:`${val!=null&&val!==''?val:'—'}`;
    h+=`<tr class="${date===today?'today':''}"><td class="date"><b>${d}</b> <span style="color:var(--muted)">${wd}</span></td><td class="num">${inp('qty',l.qty)}</td>${weighed?`<td class="num">${inp('residual',l.residual)}</td><td class="num">${l.qty!=null?net:''}</td>`:''}<td class="num">${l.qty!=null?_acctPKR(amt):''}</td><td>${_acctEsc(l.byName||'')}</td><td>${can?`<input class="acct-cons-in note" data-date="${date}" data-f="note" value="${_acctEsc(l.note||'')}" placeholder="" onchange="window.acctConsSave('${v._id}','${date}')">`:_acctEsc(l.note||'')}</td></tr>`;
  }
  h+=`</tbody><tfoot><tr class="tot"><td>Month total</td><td class="num"></td>${weighed?`<td class="num"></td><td class="num">${tot}</td>`:''}<td class="num bal">${_acctPKR(totAmt)}</td><td colspan="2">${tot} ${_acctEsc(m.unit)}${weighed?'':'s'} × ${_acctRatePKR(m.rate)}</td></tr></tfoot></table></div>`;
  return h;
}
function _acctConsFoot(v,month,logs){
  const m=v.meter||{};
  const tot=logs.reduce((s,l)=>s+_acctConsNet(m,l),0);
  const amt=logs.reduce((s,l)=>s+Math.round(_acctConsNet(m,l)*(l.rate!=null?l.rate:(m.rate||0))),0);
  const key=v._id+'_'+month;
  const bill=acctEntries.find(e=>e.meterKey===key&&e.status!=='void');
  if(bill){
    const diff=bill.vendorBillAmount!=null?Math.round(bill.vendorBillAmount)-Math.round(bill.amount):null;
    return `<div style="padding:14px 16px;border-top:1px solid var(--border);display:flex;gap:16px;flex-wrap:wrap;align-items:center">
      <div><div class="acct-tile-l">Bill generated</div><div style="font-weight:700">${_acctPKR(bill.amount)} · ${_acctDateLabel(bill.date)} <span class="acct-chip ok">on account</span></div></div>
      <div><div class="acct-tile-l">Vendor's bill</div><div style="font-weight:700">${bill.vendorBillAmount!=null?_acctPKR(bill.vendorBillAmount):'not entered'}${diff!=null?(diff===0?' <span class="acct-chip ok">matches ✓</span>':` <span class="acct-chip urgent">${diff>0?'vendor bills '+_acctPKR(diff)+' MORE':'vendor bills '+_acctPKR(-diff)+' LESS'}</span>`):''}</div></div>
      <button class="btn-outline" onclick="window.acctOpenEntry('${bill._id}')">Open bill</button>
      ${_acctCanEntry()?`<button class="btn-outline" onclick="window.acctConsCompare('${bill._id}')">Enter vendor's bill amount</button>`:''}
      <button class="btn-outline" onclick="window.acctConsPdf('${v._id}','${month}')">Print log (PDF)</button>
    </div>`;
  }
  const can=_acctCanEntry()&&!_acctMonthClosed(month)&&logs.length;
  return `<div style="padding:14px 16px;border-top:1px solid var(--border);display:flex;gap:16px;flex-wrap:wrap;align-items:center">
    <div><div class="acct-tile-l">Expected bill for ${_acctMonthLabel(month)}</div><div style="font-weight:700">${tot} ${_acctEsc(m.unit)}${m.type==='weighed'?'':'s'} × ${_acctRatePKR(m.rate)} = ${_acctPKR(amt)}</div></div>
    ${can?`<button class="btn-primary" style="width:auto;margin:0;padding:9px 14px" onclick="window.acctConsGenerate('${v._id}','${month}')">Generate bill → on ${_acctEsc(v.name)}'s account</button>`:`<span style="font-size:13px;color:var(--muted)">${logs.length?'':'Log at least one day first.'}</span>`}
    ${logs.length?`<button class="btn-outline" onclick="window.acctConsPdf('${v._id}','${month}')">Print log (PDF)</button>`:''}
  </div>`;
}
window.acctConsSave=async function(vendorId,date){
  const v=_acctVendor(vendorId);if(!v)return;
  const m=v.meter||{};
  const get=f=>{const i=document.querySelector(`.acct-cons-in[data-date="${date}"][data-f="${f}"]`);return i?i.value:'';};
  const qty=get('qty'),residual=get('residual'),note=get('note');
  if(Number(qty)<0||Number(residual)<0){showToast('A day cannot be below 0. It was not saved.',true);return;}
  const id=vendorId+'_'+date;
  const key=vendorId+'|'+_acctMonthOf(date);
  const logs=_acctMeterCache[key]||[];
  const prev=logs.find(l=>l._id===id);
  if(qty===''&&residual===''&&!note){ if(!prev)return; }
  const doc={vendorId,date,month:_acctMonthOf(date),qty:qty===''?null:Number(qty),residual:m.type==='weighed'?(residual===''?null:Number(residual)):null,rate:m.rate||0,note:note||'',ts:Date.now(),by:_acctUser().by,byName:_acctUser().byName};
  doc.net=_acctConsNet(m,doc);
  try{
    await fsSet('acct_meter_logs',id,doc);
    const i=logs.findIndex(l=>l._id===id);
    if(i>=0)logs[i]=Object.assign({},doc,{_id:id});else logs.push(Object.assign({},doc,{_id:id}));
    _acctMeterCache[key]=logs;
    const grid=document.getElementById('acct-cons-grid');
    // repaint totals only — the row the caret is in must not be rebuilt under it
    const foot=document.getElementById('acct-cons-foot');if(foot)foot.innerHTML=_acctConsFoot(v,_acctMonthOf(date),logs);
    if(grid){const tf=grid.querySelector('tfoot');if(tf){const tmp=document.createElement('div');tmp.innerHTML=_acctConsGrid(v,_acctMonthOf(date),logs);const nf=tmp.querySelector('tfoot');if(nf)tf.innerHTML=nf.innerHTML;const row=grid.querySelector(`.acct-cons-in[data-date="${date}"]`);const nrow=tmp.querySelector(`.acct-cons-in[data-date="${date}"]`);if(row&&nrow){const tr=row.closest('tr'),ntr=nrow.closest('tr');if(tr&&ntr){const cells=tr.querySelectorAll('td'),ncells=ntr.querySelectorAll('td');cells.forEach((c,ix)=>{if(!c.querySelector('input')&&ncells[ix])c.innerHTML=ncells[ix].innerHTML;});}}}}
  }catch(e){showToast('Could not save the day: '+e.message,true);}
};
// ui (the new look only): {no(text) shows a refusal beside the form, ask(info) opens the kit's window and resolves true or false}. Without it: today's toasts and confirm.
window.acctConsGenerate=async function(vendorId,month,ui){
  const v=_acctVendor(vendorId);if(!v)return;
  const no=t=>ui?ui.no(t):showToast(t,true);
  const m=v.meter||{};
  const logs=await _acctMeterLogs(vendorId,month,true);
  const tot=logs.reduce((s,l)=>s+_acctConsNet(m,l),0);
  const amt=logs.reduce((s,l)=>s+Math.round(_acctConsNet(m,l)*(l.rate!=null?l.rate:(m.rate||0))),0);
  const key=vendorId+'_'+month;
  if(acctEntries.some(e=>e.meterKey===key&&e.status!=='void')){no('A bill for this month already exists.');return;}
  if(!amt){no('Nothing to bill — the log is empty.');return;}
  if(!(ui?await ui.ask({kind:'bill',month:_acctMonthLabel(month),vendor:v.name,amount:amt,sum:`${tot} ${m.unit}${m.type==='weighed'?'':'s'} × ${_acctRatePKR(m.rate)}`}):confirm(`Generate ${_acctMonthLabel(month)} bill for ${v.name}?\n\n${tot} ${m.unit}${m.type==='weighed'?'':'s'} × ${_acctRatePKR(m.rate)} = ${_acctPKR(amt)}\n\nIt goes on their account as a credit purchase; pay it from the vendor page.`)))return;
  const days=logs.filter(l=>l.qty!=null).length;
  const entry=Object.assign(_acctBase('purchase'),{vendorId,vendorName:v.name,source:'credit',account:null,amount:amt,date:month+'-'+_acctPad(Math.min(_acctDaysInMonth(month),parseInt(_acctToday().slice(8))||28)),month:month>_acctThisMonth()?month:(month===_acctThisMonth()?month:month),lines:[{itemCode:'',desc:`${v.name} · ${_acctMonthLabel(month)} · ${days} day${days===1?'':'s'} logged`,qty:tot,unit:m.unit,rate:m.rate||0,total:amt}],category:'Utilities',ref:'',note:'Generated from the daily log',meterKey:key,vendorBillAmount:null});
  entry.date=month===_acctThisMonth()?_acctToday():month+'-'+_acctPad(_acctDaysInMonth(month));entry.month=_acctMonthOf(entry.date);
  if(_acctMonthClosed(entry.month)){no('That month is closed — the bill would land in a closed month.');return;}
  const row=await _acctWrite(entry);
  if(row){showToast('Bill generated ✓ — now enter the vendor\'s own bill amount to compare');_acctRerender();}
};
window.acctConsCompare=async function(entryId,typed){
  const e=_acctById(entryId);if(!e)return;
  const v=typed!==undefined?typed:prompt(`Amount on ${_acctVendorName(e)}'s own bill (₨)? Ours is ${_acctPKR(e.amount)}.`,e.vendorBillAmount!=null?String(e.vendorBillAmount):'');
  if(v==null)return;
  const n=parseInt(String(v).replace(/[^0-9]/g,''));if(isNaN(n)){showToast('Enter a number.',true);return;}
  const ok=await _acctPatch(entryId,{vendorBillAmount:n});
  if(ok){showToast(n===Math.round(e.amount)?'Matches our log ✓':'Recorded — variance '+_acctPKR(n-Math.round(e.amount)));_acctRerender();}
};

// ── The month's log as a PDF (Afnan, 23 Sept 2026: "after a bill is logged
// … there should be a logic to print PDF with log as well — what happened
// on each day + total billing"). Every day up to today, logged or not, the
// month total, and the bill as it stands on the account. Pure builder so
// the numbers are asserted here; the drawing is the print engine's
// `consumable-log` variant (the standing rule: no new print feature calls
// jsPDF directly). The month key on a bill is `<vendorId>_<YYYY-MM>`, and a
// vendor id may itself carry an underscore, so the month is the LAST seven
// characters, never a split on '_'.
function _acctConsPdfData(v,month,logs){
  const m=v.meter||{type:'count',unit:'unit',rate:0};const weighed=m.type==='weighed';
  const byDate={};for(const l of logs||[])byDate[l.date]=l;
  const today=_acctToday();const days=_acctDaysInMonth(month);
  const rows=[];let totalQty=0,totalAmount=0,daysLogged=0;
  for(let d=1;d<=days;d++){
    const date=month+'-'+_acctPad(d);if(date>today)break;
    const l=byDate[date]||{};const logged=l.qty!=null&&l.qty!=='';
    const net=logged?_acctConsNet(m,l):0;const rate=l.rate!=null?l.rate:(m.rate||0);const amount=logged?Math.round(net*rate):0;
    if(logged){totalQty+=net;totalAmount+=amount;daysLogged++;}
    rows.push({day:d,weekday:new Date(date+'T00:00:00').toLocaleDateString('en-PK',{weekday:'short'}),date,qty:logged?l.qty:null,residual:logged?(l.residual||0):null,net,amount,byName:l.byName||'',note:l.note||''});
  }
  const bill=acctEntries.find(e=>e.meterKey===v._id+'_'+month&&e.status!=='void')||null;
  return {vendorName:v.name,month,monthLabel:_acctMonthLabel(month),unit:m.unit||'unit',weighed,rate:m.rate||0,rows,totalQty,totalAmount,daysLogged,
    bill:bill?{amount:bill.amount,date:_acctDateLabel(bill.date),vendorBillAmount:bill.vendorBillAmount!=null?bill.vendorBillAmount:null,variance:bill.vendorBillAmount!=null?Math.round(bill.vendorBillAmount)-Math.round(bill.amount):0}:null,
    issuedBy:_acctUser().byName,urduLevel:'none'};
}
window.acctConsPdf=async function(vendorId,month){
  if(_acctOutRefuse(vendorId))return;
  const v=_acctVendor(vendorId);if(!v){showToast('Vendor not found.',true);return;}
  if(!month&&typeof vendorId==='string')month=_acctConsMonth||_acctThisMonth();
  if(typeof window.printDocument!=='function'){showToast('The print engine is not loaded — reload the app and try again.',true);return;}
  let logs;
  try{logs=await _acctMeterLogs(vendorId,month);}catch(e){showToast('Could not read the daily log: '+(e.message||e),true);return;}
  const data=_acctConsPdfData(v,month,logs);
  const safe=String(v.name||'vendor').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase()||'vendor';
  if(await window.printDocument({type:'consumable-log',data,filename:`consumable-log-${safe}-${month}.pdf`})===false)return;
  _acctLog('Consumable log printed',`${v.name} · ${_acctMonthLabel(month)}`);
};

/* ── REVIEW & CLOSE (owners) ── */
function _acctReviewOldHtml(){
  if(!_acctCanAdmin())return '<div class="card"><div class="empty">Owners only.</div></div>';
  const s=_acctSettings();
  const queue=acctEntries.filter(e=>e.needsReview&&!e.reviewedAt&&e.status!=='void');
  const pending=acctEntries.filter(e=>e.status==='pending');
  const mo=_acctThisMonth();
  const closable=_acctMonthAdd(mo,-1);
  const lastClose=_acctLastClose();
  const b=_acctBalances(closable+'-31');
  let h=`<div class="card">
    <div class="card-title">Needs review · ${queue.length}</div>
    ${queue.length?`<div class="acct-table-wrap"><table class="acct-table"><thead><tr><th>Date</th><th>Particulars</th><th>Vendor / person</th><th class="num">Amount</th><th>Why</th><th>By</th><th></th></tr></thead><tbody>${queue.map(e=>`<tr onclick="window.acctOpenEntry('${e._id}')"><td class="date">${_acctDateLabel(e.date)}</td><td class="part">${_acctEsc(_acctParticulars(e))}</td><td>${_acctEsc(_acctVendorName(e)||e.person||'')}</td><td class="num">${_acctPKR(e.amount)}</td><td>${(e.reviewFlags||[]).map(f=>`<span class="acct-chip urgent">${_acctEsc(f)}</span>`).join(' ')}${(e.reviewFlags||[]).includes('edited')&&e.edits&&e.edits.length?`<div class="acct-hist-why">${_acctEsc(e.edits[e.edits.length-1].byName||'')}: “${_acctEsc(e.edits[e.edits.length-1].reason||'')}”</div>`:''}</td><td>${_acctEsc(e.byName||e.by)}</td><td class="flags"><button class="btn-outline" style="padding:4px 10px;font-size:12px" onclick="event.stopPropagation();window.acctReview('${e._id}')">Clear</button></td></tr>`).join('')}</tbody></table></div>`:`<div class="empty" style="padding:18px">Nothing waiting. Entries above the approval limit (${s.approvalLimit?_acctPKR(s.approvalLimit):'off'}) or without a receipt above ${_acctPKR(s.receiptRequiredAbove)} land here.</div>`}
  </div>`;
  if(pending.length)h+=`<div class="card"${_acctV()?' id="acct-cv-pending" tabindex="-1"':''}><div class="card-title">Cash in awaiting Raees's confirmation · ${pending.length}</div>${pending.map(e=>`<div style="display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);font-size:14px"><span>${_acctDateLabel(e.date)} · ${_acctPKR(e.amount)} into ${_acctAccountLabel(e.account)} by ${_acctEsc(e.byName||e.by)}</span><button class="btn-outline" style="padding:4px 10px;font-size:12px" onclick="window.acctOpenEntry('${e._id}')">Open</button></div>`).join('')}</div>`;
  const whq=_acctWh();
  if(whq&&whq.ready&&!whq.err&&(whq.pending.length||whq.orphans.length||whq.changed.length)){const t=_acctWhTotals(whq.pending);h+=`<div class="card"><div class="card-title">From the warehouse</div><div style="font-size:14px;line-height:1.6">${whq.pending.length?`<b>${whq.pending.length}</b> payment${whq.pending.length===1?'':'s'} (${_acctPKR(t.all)}) not yet confirmed as received — they are not in the books, and a month cannot be closed while any dated in it is waiting.`:''}${whq.orphans.length?`<div style="color:var(--accent-urgent)"><b>${whq.orphans.length}</b> received payment${whq.orphans.length===1?'':'s'} whose sale was voided or un-collected afterwards.</div>`:''}${whq.changed.length?`<div><b>${whq.changed.length}</b> bill${whq.changed.length===1?'':'s'} changed after the money was received.</div>`:''}</div><button class="btn-outline" style="margin-top:8px" onclick="window.acctWarehouse()">Open</button></div>`;}
  h+=`<div class="card">
    <div class="card-title">Month close</div>
    ${lastClose?`<div style="font-size:13px;color:var(--muted);margin-bottom:10px">Last closed: <b>${_acctMonthLabel(lastClose.month)}</b> by ${_acctEsc(lastClose.closedByName||lastClose.closedBy||'')} · cash book ${_acctPKR(lastClose.cashBook)} / counted ${_acctPKR(lastClose.cashCounted)}${lastClose.variance?` · variance ${_acctPKR(lastClose.variance)}`:' · no variance'}</div>`:`<div style="font-size:13px;color:var(--muted);margin-bottom:10px">No month has been closed yet. Closing a month freezes it (no new entries, no voids) and stores a checkpoint so the ledger never has to replay from day one.</div>`}
    ${_acctMonthClosed(closable)?`<div class="empty" style="padding:12px">${_acctMonthLabel(closable)} is already closed. The current month can be closed once it ends.</div>`:`${_acctV()?_acctViewCloseBox(closable):''}
    <div class="form-grid">
      <div class="field"><label>Month to close</label><input value="${_acctMonthLabel(closable)}" readonly></div>
      <div class="field"><label>Cash book balance at ${closable}-${_acctDaysInMonth(closable)}</label><input value="${_acctPKR(b.cash)}" readonly></div>
      <div class="field"><label>Cash actually counted (₨) *</label><input id="acct-close-counted" type="number" inputmode="numeric" min="0" placeholder="0" oninput="window.acctClosePreview(${b.cash})"></div>
      ${ACCT_BANKS.map(a=>`<div class="field"><label>${_acctEsc(a.short)} balance (book)</label><input value="${_acctPKR(b[a.key])}" readonly></div>
      <div class="field"><label>${_acctEsc(a.short)} statement balance (₨) — blank = matches</label><input id="acct-close-bank-${a.key}" type="number" inputmode="numeric" placeholder="${Math.round(b[a.key])}" oninput="window.acctClosePreview(${b.cash})"></div>`).join('')}
      <div class="field" style="grid-column:1/-1"><label>Note (required if there is a variance)</label><input id="acct-close-note"${_acctV()?' oninput="window.acctViewPaint()"':''} placeholder="e.g. ₨200 short — torn note replaced"></div>
    </div>
    <div id="acct-close-prev" style="font-size:13px;margin:8px 0;min-height:18px;color:var(--muted)"></div>
    <button class="btn-primary" style="width:auto;padding:10px 16px" onclick="window.${_acctV()?'acctViewClose':'acctCloseMonth'}('${closable}')">Close ${_acctMonthLabel(closable)}</button>`}
    ${acctCloses.length?`<div style="margin-top:14px;font-size:13px"><b>Closed months:</b> ${acctCloses.slice().reverse().map(c=>`<span class="acct-chip ok">${c.month}</span>`).join(' ')}</div>`:''}
  </div>`;
  if(_acctIsSuper()){
    h+=`<div class="card acct-super-card">
    <div class="card-title">Admin tools · Afnan &amp; Ammar only</div>
    <div style="font-size:13px;color:var(--muted);margin-bottom:10px">Correction tools, not the daily workflow. Open any entry to <b>Edit (admin)</b> or <b>Delete (admin)</b> it. Reopen the last closed month here, or reset the module to start again.</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${lastClose?`<button class="btn-outline" onclick="window.acctAdminReopen('${lastClose.month}')">Reopen ${_acctMonthLabel(lastClose.month)}</button>`:''}
      <button class="btn-outline" style="color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.acctAdminResetPrompt()">Reset Store Accounts…</button>
    </div>
  </div>`;
  }
  h+=`<div class="card">
    <div class="card-title">Settings</div>
    <div class="form-grid">
      <div class="field"><label>Approval limit (₨) — 0 = off</label><input id="acct-s-limit" type="number" min="0" value="${s.approvalLimit||0}"></div>
      <div class="field"><label>Receipt required above (₨)</label><input id="acct-s-receipt" type="number" min="0" value="${s.receiptRequiredAbove||0}"></div>
      <div class="field"><label>Float warning after (days)</label><input id="acct-s-warn" type="number" min="1" value="${s.floatWarnDays}"></div>
      <div class="field"><label>Float red after (days)</label><input id="acct-s-red" type="number" min="1" value="${s.floatRedDays}"></div>
      <div class="field" style="grid-column:1/-1"><label>Expense categories (comma separated)</label><input id="acct-s-cats" value="${_acctEsc((s.categories||[]).join(', '))}"></div>
      <div class="field" style="grid-column:1/-1"><label>Runners (people who take floats)</label><input id="acct-s-runners" value="${_acctEsc((s.runners||[]).join(', '))}"></div>
      <div class="field" style="grid-column:1/-1"><label>Payable days — when vendors are paid</label><div style="display:flex;flex-wrap:wrap;gap:6px 14px">${_ACCT_WEEKDAYS.map((n,i)=>`<label style="display:flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" id="acct-s-pd-${i}"${_acctPayDays().includes(i)?' checked':''}> ${n}</label>`).join('')}</div></div>
    </div>
    <button class="btn-outline" style="margin-top:10px" onclick="window.acctSaveSettings()">Save settings</button>
  </div>`;
  return h+_acctLegacyCard();
}
function _acctLegacyCard(){
  return `<div class="card">
    <div class="card-title">Legacy cash ledger</div>
    <div style="font-size:13px;color:var(--muted);line-height:1.5">Entries from the old Cash Ledger (<code>store_cash_ledger</code>) are not shown here. Import them once as ledger entries — safe to run again, rows already imported are skipped. SadaPay / EasyPaisa rows are mapped to Cash with a note.</div>
    <button class="btn-outline" style="margin-top:10px" onclick="window.acctImportLegacy()">Import legacy entries</button>
    <div id="acct-import-log" style="font-size:13px;margin-top:8px"></div>
  </div>`;
}
// What each bank's statement says at month end, from the close form. A blank
// field means "matches the book" — no adjustment. Pure over its inputs.
function _acctCloseBankCounts(b,read){
  const out={};
  for(const a of ACCT_BANKS){
    const raw=String(read(a.key)==null?'':read(a.key)).trim();
    const book=Math.round(b[a.key]||0);
    const counted=raw===''?book:parseInt(raw);
    out[a.key]={book,counted,variance:isNaN(counted)?NaN:counted-book,entered:raw!==''};
  }
  return out;
}
window.acctClosePreview=function(book){
  const c=parseInt(document.getElementById('acct-close-counted')?.value);const el=document.getElementById('acct-close-prev');if(!el)return;
  const parts=[];
  if(!isNaN(c)){const d=c-book;parts.push(d===0?'<span style="color:var(--accent-success);font-weight:700">Counted cash matches the book ✓</span>':`<span style="color:var(--accent-urgent);font-weight:700">Cash ${d>0?'surplus':'short'} ${_acctPKR(Math.abs(d))}</span> — an adjustment entry of ${_acctSigned(d)} will be posted on the last day of the month, with your note as the reason.`);}
  const bk=_acctCloseBankCounts(_acctBalances(_acctMonthAdd(_acctThisMonth(),-1)+'-31'),k=>document.getElementById('acct-close-bank-'+k)?.value);
  for(const a of ACCT_BANKS){const r=bk[a.key];if(r.entered&&!isNaN(r.variance)&&r.variance!==0)parts.push(`<span style="color:var(--accent-urgent);font-weight:700">${_acctEsc(a.short)} ${r.variance>0?'surplus':'short'} ${_acctPKR(Math.abs(r.variance))}</span> — an adjustment of ${_acctSigned(r.variance)} on ${_acctEsc(a.short)}.`);}
  el.innerHTML=parts.join('<br>');
  if(_acctV())window.acctViewPaint();
};
// Warehouse money the month took in and Raees has not confirmed would be
// counted TWICE by a close: once in the counted drawer (the count variance
// becomes an adjustment dated in this month) and again when he confirms it
// afterwards (a cash in dated that day). So the close waits for it, the way
// it already waits for a pending cash in — and it re-reads both lists first,
// and refuses when it cannot read them, rather than close on a guess.
async function _acctWhCloseBlock(last){
  if(!_acctWhOn()||!_acctCanEntry())return null;
  await Promise.all([loadWhSales(true),whsLoadConfirmations(true)]);
  return _acctWhBlockText(last);
}
// The same answer from what is in memory, for the list on Review & close (js/acct-view.js).
function _acctWhBlockText(last){
  const wh=_acctWh();
  if(!wh||!wh.ready)return 'Warehouse sales are still loading — try the close again in a moment.';
  if(wh.err)return `Warehouse sales could not be read (${wh.err.col}) — a month cannot be closed without checking nothing from the warehouse is waiting.`;
  const open=wh.pending.filter(i=>!i.money.date||i.money.date<=last);
  if(!open.length)return null;
  const t=_acctWhTotals(open);
  return `${open.length} warehouse payment${open.length===1?' is':'s are'} not yet confirmed (${_acctPKR(t.all)}) — confirm ${open.length===1?'it':'them'} in From the warehouse first, or the drawer count and the later confirmation would both add ${open.length===1?'it':'them'}.`;
}
window.acctCloseMonth=async function(month,ui){   // ui: see acctConsGenerate
  if(!_acctCanAdmin())return;
  const no=t=>ui?ui.no(t):showToast(t,true);
  if(!_acctSeesOutside()){no('Afnan or Ammar closes the month: this login does not see every bill.');return;}
  const counted=parseInt(document.getElementById('acct-close-counted')?.value);
  const note=(document.getElementById('acct-close-note')?.value||'').trim();
  if(isNaN(counted)||counted<0){no('Enter the counted cash.');return;}
  if(_acctMonthClosed(month)){no('Already closed.');return;}
  if(acctEntries.some(e=>e.status==='pending'&&e.month<=month)){no('Confirm or void the pending cash-in entries first.');return;}
  // The books as they are NOW: this page can be hours old, and an entry it does not hold would be left out of the closing balance for good.
  await loadAccountsData(true);
  if(_acctLoadErr){no('Store Accounts could not be read, so the month was not closed. Check the connection and try again.');return;}
  if(_acctMonthClosed(month)){no('Already closed.');_acctRerender();return;}
  if(acctEntries.some(e=>e.status==='pending'&&e.month<=month)){no('Confirm or void the pending cash-in entries first.');_acctRerender();return;}
  const last=month+'-'+_acctDaysInMonth(month);
  const whBlock=await _acctWhCloseBlock(last);
  if(whBlock){no(whBlock);return;}
  const b=_acctBalances(last,true);
  const variance=counted-b.cash;
  const banks=_acctCloseBankCounts(b,k=>document.getElementById('acct-close-bank-'+k)?.value);
  const badBank=ACCT_BANKS.find(a=>isNaN(banks[a.key].variance));
  if(badBank){no(`Enter ${badBank.short}'s statement balance as a number, or leave it blank.`);return;}
  const bankVar=ACCT_BANKS.filter(a=>banks[a.key].variance!==0);
  if((variance!==0||bankVar.length)&&!note){no('A variance needs a note.');return;}
  if(!(ui?await ui.ask({kind:'close',month:_acctMonthLabel(month),book:b.cash,counted,variance,banks:ACCT_BANKS.map(a=>({name:a.short,book:b[a.key],counted:banks[a.key].counted,variance:banks[a.key].variance})),payables:Object.values(b.payables).reduce((s,v)=>s+Math.max(0,v),0)}):confirm(`Close ${_acctMonthLabel(month)}?\n\nCash book ${_acctPKR(b.cash)} · counted ${_acctPKR(counted)}${variance?' · variance '+_acctSigned(variance):''}\n${ACCT_BANKS.map(a=>`${a.short} ${_acctPKR(b[a.key])}${banks[a.key].variance?' · statement '+_acctPKR(banks[a.key].counted)+' · variance '+_acctSigned(banks[a.key].variance):''}`).join('\n')}\nPayables ${_acctPKR(Object.values(b.payables).reduce((s,v)=>s+Math.max(0,v),0))}\n\nNo entry can be added to or voided in this month afterwards.`)))return;
  _acctBusy=true;
  try{
    if(variance!==0){
      const adj=Object.assign(_acctBase('adjust'),{account:'cash',amount:variance,date:last,month,note:'Month-close count: '+note,category:'',reviewedAt:Date.now(),reviewedBy:_acctUser().by});
      const row=await _acctWrite(adj,true);if(!row)throw new Error('adjustment failed');
    }
    // Each bank whose statement differs from its book gets its own adjustment
    // on that account, dated the last day, with the same note.
    for(const a of bankVar){
      const adj=Object.assign(_acctBase('adjust'),{account:a.key,amount:banks[a.key].variance,date:last,month,note:'Month-close '+a.short+' statement: '+note,category:'',reviewedAt:Date.now(),reviewedBy:_acctUser().by});
      const row=await _acctWrite(adj,true);if(!row)throw new Error(a.short+' adjustment failed');
    }
    const after=_acctBalances(last,true);
    // The checkpoint carries the balance AFTER the count adjustment, i.e. what
    // was actually in the drawer — that is what the next month starts from.
    const doc={month,closedAt:Date.now(),closedBy:_acctUser().by,closedByName:_acctUser().byName,cashBook:after.cash,cashBookBeforeCount:b.cash,cashCounted:counted,variance,mcbBook:after.mcb,books:Object.fromEntries(ACCT_ACCOUNTS.map(a=>[a.key,after[a.key]])),bankCounts:Object.fromEntries(ACCT_BANKS.map(a=>[a.key,{book:banks[a.key].book,counted:banks[a.key].counted,variance:banks[a.key].variance}])),payables:after.payables,note,entries:_acctLive().concat(_acctMovedRows.filter(e=>e.status!=='void'&&e.status!=='pending')).filter(e=>e.month===month).length};
    await fsSet('acct_closes',month,doc);
    acctCloses.push(Object.assign({},doc,{_id:month}));acctCloses.sort((a,b)=>String(a.month).localeCompare(String(b.month)));
    // The checkpoint now carries this month; drop its rows from memory exactly
    // as a reload would, so nothing is counted twice.
    acctEntries=acctEntries.filter(e=>e.month>month);_acctMovedRows=_acctMovedRows.filter(e=>e.month>month);
    _acctHideOutside();
    _acctLog('Accounts month closed',month+(variance?' · variance '+_acctSigned(variance):''));
    showToast(_acctMonthLabel(month)+' closed ✓');
  }catch(e){no('Close failed: '+e.message);}
  _acctBusy=false;_acctRerender();
};
window.acctSaveSettings=async function(){
  if(!_acctCanAdmin())return;
  const g=id=>document.getElementById(id)?.value||'';
  const list=s=>String(s).split(',').map(x=>x.trim()).filter(Boolean);
  const doc={approvalLimit:parseInt(g('acct-s-limit'))||0,receiptRequiredAbove:parseInt(g('acct-s-receipt'))||0,floatWarnDays:parseInt(g('acct-s-warn'))||3,floatRedDays:parseInt(g('acct-s-red'))||7,categories:list(g('acct-s-cats')),runners:list(g('acct-s-runners')),payDays:_ACCT_WEEKDAYS.map((_,i)=>i).filter(i=>document.getElementById('acct-s-pd-'+i)?.checked),updatedAt:Date.now(),updatedBy:_acctUser().by};
  if(!doc.categories.length)doc.categories=ACCT_DEFAULTS.categories.slice();
  if(!doc.payDays.length)doc.payDays=ACCT_DEFAULTS.payDays.slice();
  try{await fsSet('acct_settings','main',doc);acctSettings=Object.assign({},doc,{_id:'main'});showToast('Settings saved ✓');_acctRerender();}
  catch(e){showToast('Save failed: '+e.message,true);}
};
// Clearing is a statement about the entry as it was LOOKED AT, and accounts
// data loads once per session. So the entry is re-read first: if Raees edited
// it since this page loaded, the fresh copy is shown and nothing is cleared.
// Known limit: an edit landing in the fraction of a second between that read
// and the write is not caught. An updateTime precondition would close it, but
// the emulator refuses a precondition on an UNCHANGED entry, and that could
// not be checked against live Firestore — a Clear that always fails is worse.
window.acctReview=async function(id){
  if(!_acctCanAdmin())return;
  const e=_acctById(id);if(!e){showToast('Entry not found.',true);return;}
  let doc;
  try{
    const tok=await getStoreToken();
    const raw=await _fsJson('acct_entries',await fetch(`${_FS_BASE}/acct_entries/${encodeURIComponent(id)}`,{headers:{Authorization:`Bearer ${tok}`}}));
    doc=fromFsDoc(raw);
  }catch(err){showToast('Could not re-read the entry before clearing it: '+(err.message||err),true);return;}
  const sig=x=>JSON.stringify([(x.edits||[]).length,x.editedAt||null,Math.round(x.amount||0),x.status,x.date,x.vendorId||null,x.account||null]);
  if(!doc.type||sig(doc)!==sig(e)){
    if(doc.type){for(const k of Object.keys(e))if(k!=='_id'&&!(k in doc))delete e[k];Object.assign(e,doc,{_id:id});_acctSort(acctEntries);}
    showToast('This entry changed after the page loaded — here it is as it stands now. Look again before clearing it.',true);
    _acctRerender();return;
  }
  const patch={reviewedAt:Date.now(),reviewedBy:_acctUser().by};
  try{await _acctFsMask('acct_entries',id,patch,Object.keys(patch));}
  catch(err){showToast('Not cleared: '+(err.message||err),true);return;}
  Object.assign(e,patch);showToast('Cleared ✓');_acctRerender();
};

/* ── New look: Consumables and Review & close (flags StoreConsumables, StoreReview; off = the pages above, byte for byte) ──
   View only. The figures come from the functions the old pages use (_acctConsPdfData, _acctBalances, _acctCloseBankCounts, _acctCloseBlockers) and every
   button calls the old window.acct* function. Those read their form by element, so what is typed in the kit is put in hidden inputs first.
   What must outlive a redraw of the page (the typed close form, a refusal, an open window) lives here, not in React. */
let _acctKitForm={page:'',draft:{},say:'',ask:null,busy:false,logs:null,err:'',notSaved:{}};
function _acctKitFormPage(name,bridge,after){
  const h=document.getElementById('acct-kit-host');
  if(_acctKitForm.page!==name||!h||!h.getAttribute||h.getAttribute('data-kit')!==name){   // arrived from another page, not redrawn in place
    if(_acctKitForm.ask)_acctKitForm.ask.done(false);
    _acctKitForm={page:name,draft:{},say:'',ask:null,busy:false,logs:null,err:'',notSaved:{}};
  }
  return `<div id="acct-kit-host" data-kit="${name}"></div><div id="acct-kit-bridge" hidden>${bridge||''}</div>${after||''}`;
}
function _acctKitFormOld(oldFn){   // the old page in place of the kit: the hidden inputs go first, they carry the same ids
  const h=document.getElementById('acct-kit-host'),br=document.getElementById('acct-kit-bridge');
  if(br)br.innerHTML='';
  if(h&&h.isConnected!==false){h.id='acct-old-host';h.innerHTML=oldFn();}
}
function _acctKitFormMount(){
  const name=_acctKitForm.page,cons=name==='StoreConsumables',host=document.getElementById('acct-kit-host');
  if(!host||host.getAttribute('data-kit')!==name)return;
  const old=()=>{_acctKitFormOld(cons?_acctConsumablesOldHtml:_acctReviewOldCards);if(cons)_acctConsAfterRender();};
  kitMount(host,name,{vm:cons?_acctKitConsModel():_acctKitReviewModel(),actions:cons?_acctKitConsActions():_acctKitReviewActions()},old,name);
}
// Runs an old function with a refusal shown on the page and its confirm as a kit window. sig() is read when the window opens and when it is answered:
// the page can be left while a window is open (a browser confirm could not), and an answer about figures that have moved is not a yes.
async function _acctKitRun(sig,fn){
  if(_acctKitForm.busy)return;
  const st=_acctKitForm;st.busy=true;st.say='';_acctKitFormMount();
  const ui={
    no:t=>{st.say=t;},
    ask:info=>{const was=sig();return new Promise(res=>{st.ask={info,done:yes=>{st.ask=null;const moved=yes&&sig()!==was;if(moved)st.say='The figures changed while the window was open, so nothing was saved. Look again.';res(yes&&!moved);}};_acctKitFormMount();});},
  };
  try{await fn(ui);}catch(e){st.say='Not saved: '+(e.message||e);}
  st.busy=false;if(_acctKitForm===st)_acctKitFormMount();
}
function _acctKitAnswer(yes){const a=_acctKitForm.ask;if(a){a.done(!!yes);_acctKitFormMount();}}

function _acctConsumablesPage(){
  if(!_acctKitOn('StoreConsumables')||!acctVendors.some(v=>v.kind==='consumable'&&v.active!==false))return _acctConsumablesOldHtml();
  _acctConsumablesOldHtml();   // settles which vendor and month are open, as today
  return _acctKitFormPage('StoreConsumables');
}
function _acctKitConsStart(){
  const st=_acctKitForm,vendor=_acctConsVendor,month=_acctConsMonth,at=vendor+'|'+month;
  if(st.at!==at){if(st.ask)st.ask.done(false);st.at=at;st.logs=null;st.say='';st.notSaved={};}
  st.err='';_acctKitFormMount();
  return _acctMeterLogs(vendor,month).then(logs=>{if(_acctKitForm===st&&st.at===at){st.logs=logs;_acctKitFormMount();}})
    .catch(e=>{if(_acctKitForm===st&&st.at===at){st.err=String(e.message||e);_acctKitFormMount();}});
}
function _acctKitConsModel(){
  const st=_acctKitForm,v=_acctVendor(_acctConsVendor),month=_acctConsMonth,m=v.meter||{type:'count',unit:'unit',rate:0},weighed=m.type==='weighed';
  const logs=st.logs||[],d=_acctConsPdfData(v,month,logs),by={};for(const l of logs)by[l.date]=l;
  const bill=acctEntries.find(e=>e.meterKey===v._id+'_'+month&&e.status!=='void'),closed=_acctMonthClosed(month),can=_acctCanEntry()&&!closed;
  return{
    vendors:acctVendors.filter(x=>x.kind==='consumable'&&x.active!==false).map(x=>({id:x._id,name:x.name||''})),vendorId:v._id,name:v.name||'',
    weighed,unit:m.unit||'unit',units:(m.unit||'unit')+(weighed?'':'s'),rate:_acctRatePKR(m.rate),month,monthLabel:_acctMonthLabel(month),
    prev:_acctMonthAdd(month,-1),next:month>=_acctThisMonth()?'':_acctMonthAdd(month,1),closed,can,loading:!st.logs&&!st.err,err:st.err,busy:st.busy,
    rows:d.rows.map(r=>{const l=by[r.date]||{};const s=x=>x==null?'':String(x);return{date:r.date,day:r.day,wd:r.weekday,today:r.date===_acctToday(),qty:s(l.qty),residual:s(l.residual),note:l.note||'',
      net:l.qty!=null?r.net:null,amount:l.qty!=null?r.amount:null,by:l.byName||'',bad:!!st.notSaved[r.date]};}),
    total:d.totalQty,amount:d.totalAmount,logged:logs.length>0,
    bill:bill?{id:bill._id,amount:bill.amount,date:_acctDateLabel(bill.date),vendor:bill.vendorBillAmount!=null?bill.vendorBillAmount:null,diff:d.bill?d.bill.variance:0}:null,canCompare:_acctCanEntry(),
    say:st.say,ask:st.ask?st.ask.info:null,
  };
}
function _acctKitConsActions(){
  const v=_acctConsVendor,month=_acctConsMonth,st=_acctKitForm;
  return{
    open:(vendor,mo)=>window.acctOpenConsumable(vendor||null,mo||undefined),retry:()=>_acctKitConsStart(),
    save:async(date,x)=>{
      const br=document.getElementById('acct-kit-bridge');if(!br)return false;
      br.innerHTML=['qty','residual','note'].map(f=>`<input class="acct-cons-in" data-date="${date}" data-f="${f}" value="${_acctEsc(x[f])}">`).join('');
      const p=window.acctConsSave(v,date);br.innerHTML='';await p;   // the old function reads the inputs before it first waits
      const l=(_acctMeterCache[v+'|'+_acctMonthOf(date)]||[]).find(q=>q._id===v+'_'+date)||{};
      const same=(a,b)=>(a===''||a==null?null:Number(a))===(b==null?null:b),weighed=((_acctVendor(v)||{}).meter||{}).type==='weighed';
      const ok=same(x.qty,l.qty)&&(!weighed||same(x.residual,l.residual))&&(x.note||'')===(l.note||'');
      if(ok)delete st.notSaved[date];else st.notSaved[date]=true;
      if(_acctKitForm===st&&st.at===v+'|'+month){st.logs=_acctMeterCache[v+'|'+month]||st.logs;_acctKitFormMount();}
      return ok;
    },
    generate:()=>_acctKitRun(()=>JSON.stringify([_acctMonthClosed(month),acctEntries.some(e=>e.meterKey===v+'_'+month&&e.status!=='void'),(_acctMeterCache[v+'|'+month]||[]).map(l=>[l._id,l.qty,l.residual])]),ui=>window.acctConsGenerate(v,month,ui)),
    answer:_acctKitAnswer,openBill:id=>window.acctOpenEntry(id),pdf:()=>window.acctConsPdf(v,month),
    compare:async(id,text)=>{const n=parseInt(String(text).replace(/[^0-9]/g,''));if(isNaN(n))return 'Enter a number.';
      await window.acctConsCompare(id,String(text));const e=_acctById(id);return e&&e.vendorBillAmount===n?'':'It was not saved. Try again.';},
  };
}

function _acctReviewOldCards(){const h=_acctReviewOldHtml(),l=_acctLegacyCard();return h.endsWith(l)?h.slice(0,-l.length):h;}   // the legacy card is already under the host
function _acctReviewPage(){
  if(!_acctKitOn('StoreReview')||!_acctCanAdmin())return _acctReviewOldHtml();
  setTimeout(_acctKitFormMount,0);
  const page=_acctKitFormPage('StoreReview','','<div style="height:16px"></div>'+_acctLegacyCard()),d=_acctKitForm.draft;
  const ids=['acct-close-counted','acct-close-note'].concat(ACCT_BANKS.map(a=>'acct-close-bank-'+a.key));
  return page.replace('<div id="acct-kit-bridge" hidden></div>',()=>`<div id="acct-kit-bridge" hidden>${ids.map(id=>`<input id="${id}" value="${_acctEsc(d[id]||'')}">`).join('')}<div id="acct-kit-set"></div></div>`);
}
function _acctKitCloseState(){   // what the typed form means now: the difference chips and the list of what is left, by the old page's own functions
  const month=_acctMonthAdd(_acctThisMonth(),-1),val=id=>{const e=document.getElementById(id);return e?e.value:'';};
  const b=_acctBalances(month+'-31'),last=_acctDateLabel(month+'-'+_acctPad(_acctDaysInMonth(month))),c=parseInt(val('acct-close-counted')),diffs=[];
  const line=(name,d)=>({ok:false,label:`${name} ${d>0?'surplus':'short'} ${_acctPKR(Math.abs(d))}`,text:`An adjustment entry of ${_acctSigned(d)} will be posted on ${last}, with your note as the reason.`});
  if(!isNaN(c))diffs.push(c===b.cash?{ok:true,label:'Counted cash matches the book',text:''}:line('Cash',c-b.cash));
  const bk=_acctCloseBankCounts(b,k=>val('acct-close-bank-'+k));
  for(const a of ACCT_BANKS){const r=bk[a.key];if(r.entered&&!isNaN(r.variance)&&r.variance!==0)diffs.push(line(a.short,r.variance));}
  return{diffs,left:typeof _acctCloseBlockers==='function'&&typeof _acctViewCloseRead==='function'?_acctCloseBlockers(month,_acctViewCloseRead(month)):[]};
}
function _acctKitReviewModel(){
  const s=_acctSettings(),st=_acctKitForm,month=_acctMonthAdd(_acctThisMonth(),-1),cl=_acctLastClose(),b=_acctBalances(month+'-31'),wh=_acctWh();
  const whn=wh&&wh.ready&&!wh.err&&(wh.pending.length||wh.orphans.length||wh.changed.length);
  return{
    queue:acctEntries.filter(e=>e.needsReview&&!e.reviewedAt&&e.status!=='void').map(e=>{const f=e.reviewFlags||[],ed=f.includes('edited')&&e.edits&&e.edits.length?e.edits[e.edits.length-1]:null;
      return{id:e._id,date:_acctDateLabel(e.date),part:_acctParticulars(e),who:_acctVendorName(e)||e.person||'',amount:e.amount,flags:f,why:ed?`${ed.byName||''}: “${ed.reason||''}”`:'',by:e.byName||e.by||''};}),
    limit:s.approvalLimit?_acctPKR(s.approvalLimit):'off',receipt:_acctPKR(s.receiptRequiredAbove),
    pending:acctEntries.filter(e=>e.status==='pending').map(e=>({id:e._id,text:`${_acctDateLabel(e.date)} · ${_acctPKR(e.amount)} into ${_acctAccountLabel(e.account)} by ${e.byName||e.by||''}`})),
    warehouse:whn?{pending:wh.pending.length,sum:_acctPKR(_acctWhTotals(wh.pending).all),orphans:wh.orphans.length,changed:wh.changed.length}:null,
    close:{label:_acctMonthLabel(month),closed:_acctMonthClosed(month),lastDay:month+'-'+_acctDaysInMonth(month),cash:b.cash,banks:ACCT_BANKS.map(a=>({key:a.key,name:a.short,book:b[a.key]})),
      last:cl?{label:_acctMonthLabel(cl.month),by:cl.closedByName||cl.closedBy||'',book:cl.cashBook,counted:cl.cashCounted,variance:cl.variance||0}:null,
      months:acctCloses.slice().reverse().map(c=>c.month),draft:Object.assign({},st.draft),state:_acctKitCloseState(),say:st.say,busy:st.busy},
    admin:_acctIsSuper()?{reopen:cl?_acctMonthLabel(cl.month):''}:null,
    settings:{limit:String(s.approvalLimit||0),receipt:String(s.receiptRequiredAbove||0),warn:String(s.floatWarnDays),red:String(s.floatRedDays),cats:(s.categories||[]).join(', '),runners:(s.runners||[]).join(', '),days:_ACCT_WEEKDAYS.map((n,i)=>({n,on:_acctPayDays().includes(i)}))},
    ask:st.ask?st.ask.info:null,
  };
}
function _acctKitReviewActions(){
  const month=_acctMonthAdd(_acctThisMonth(),-1),st=_acctKitForm;
  return{
    type:(id,v)=>{const e=document.getElementById(id);if(e)e.value=v;st.draft[id]=v;st.say='';return _acctKitCloseState();},
    close:()=>_acctKitRun(()=>JSON.stringify([_acctBalances(month+'-31'),_acctMonthClosed(month),acctEntries.filter(e=>e.status==='pending'&&e.month<=month).length]),ui=>window.acctCloseMonth(month,ui)),
    answer:_acctKitAnswer,openEntry:id=>window.acctOpenEntry(id),clear:id=>window.acctReview(id),warehouse:()=>window.acctWarehouse(),
    reopen:()=>{const c=_acctLastClose();if(c)window.acctAdminReopen(c.month);},reset:()=>window.acctAdminResetPrompt(),
    saveSettings:x=>{const br=document.getElementById('acct-kit-set');if(!br)return Promise.resolve();
      br.innerHTML=[['limit',x.limit],['receipt',x.receipt],['warn',x.warn],['red',x.red],['cats',x.cats],['runners',x.runners]].map(([k,v])=>`<input id="acct-s-${k}" value="${_acctEsc(v)}">`).join('')
        +x.days.map((d,i)=>`<input type="checkbox" id="acct-s-pd-${i}"${d.on?' checked':''}>`).join('');
      const p=window.acctSaveSettings();br.innerHTML='';return p;},   // read before the old function first waits
  };
}

/* ════════════════════ FROM THE WAREHOUSE (26 Sept 2026) ════════════════════ */
// Umair's warehouse sales (js/warehouse-sales.js) that put money in hand —
// paid at the counter, or a pay-later bill collected — wait here until Raees
// (or an owner) confirms receiving it. The list is DERIVED from the sales and
// the confirmations (whsHandovers), never copied, so a sale recorded before
// this shipped is in it too. Confirming writes an ordinary cash_in: cash into
// the drawer, a bank transfer into MCB, dated the day it was RECEIVED (a late
// handover still lands in an open month). It is tagged src:'wh' + whSale (the
// order number and version), which is what the warehouse side reads back.
let _acctWhKick=false;
function _acctWhOn(){return typeof whsHandovers==='function'&&typeof loadWhSales==='function'&&typeof whsLoadConfirmations==='function';}
// Who sees it: the people who can RECEIVE the money (owners + Raees) — the
// same people firestore.rules lets read wh_sales (isStoreAccounts). A manager
// views Store Accounts but cannot read the sales, and would otherwise carry a
// permanent "could not be read" alert telling them to republish the rules.
function _acctWh(){
  if(!_acctWhOn()||!_acctCanEntry())return null;
  if(!whSalesLoaded||!whsConfLoaded){
    if(!_acctWhKick){_acctWhKick=true;Promise.all([loadWhSales(),whsLoadConfirmations()]).then(()=>{_acctWhKick=false;_acctRerender();_acctWhRepaint();});}
    return{ready:false};
  }
  // Read once, then refreshed when looked at again after a minute, so what
  // Umair collects on his phone reaches this page without a reload.
  if(!_acctWhKick&&typeof whsRefreshIfStale==='function'){const r=whsRefreshIfStale();if(r){_acctWhKick=true;r.then(()=>{_acctWhKick=false;_acctRerender();_acctWhRepaint();});}}
  const le=typeof _whsLoadErr!=='undefined'?_whsLoadErr:null,ce=typeof _whsConfErr!=='undefined'?_whsConfErr:null;
  const err=le?Object.assign({col:'wh_sales'},le):ce?Object.assign({col:'acct_entries'},ce):null;
  const truncated=typeof _whsTruncated!=='undefined'&&!!_whsTruncated;
  return Object.assign({ready:true,err,truncated},whsHandovers(whSales,whsConfirmations,{truncated}));
}
// A warehouse confirmation was voided, edited or deleted here: the warehouse
// side keeps its own copy of the confirmations, so bring it into line now and
// re-read, or the sale would stay "with Raees" with its money in no book.
function _acctWhTouched(e,gone){
  if(!e||e.src!=='wh'||typeof whsLoadConfirmations!=='function')return;
  if(typeof whsConfirmations!=='undefined'){
    whsConfirmations=gone?whsConfirmations.filter(x=>x._id!==e._id):whsConfirmations.map(x=>x._id===e._id?Object.assign({},x,e):x);
  }
  whsLoadConfirmations(true).then(()=>{_acctRerender();_acctWhRepaint();});
}
function _acctWhTotals(list){const t=Object.assign(_acctZeroAccounts(),{all:0});for(const i of list||[]){t.all+=i.money.amount;t[i.money.account]=(t[i.money.account]||0)+i.money.amount;}return t;}
// A confirmation's document id: the order and its version, so two devices
// confirming the same sale cannot both land (the create is refused when the
// id exists). A confirmation voided by mistake keeps its id, so a second one
// takes the next suffix.
function _acctWhId(key){
  const base='whs_'+String(key).replace('#','_').replace(/[^A-Za-z0-9._-]/g,'');
  const taken=new Set((typeof whsConfirmations!=='undefined'?whsConfirmations:[]).map(e=>e._id));
  if(!taken.has(base))return base;
  for(let n=2;n<100;n++)if(!taken.has(base+'_'+n))return base+'_'+n;
  return base+'_'+Date.now();
}
/** The cash_in a confirmation writes. Pure — the caller writes it. */
function _acctWhEntry(item,amount,reason){
  const s=item.sale,m=item.money;
  const e=Object.assign(_acctBase('cash_in'),{
    account:m.account,via:m.account,amount:Math.round(amount),
    person:String(s.customerName||''),ref:String(s.orderNo||s._id||''),category:'Warehouse sale',
    note:(m.kind==='collected'?'Pay-later bill collected':'Warehouse sale')+' · sold '+_acctDateLabel(s.date)+(reason?' — '+String(reason).trim().slice(0,200):''),
    photo:typeof whsBillUrl==='function'&&whsBillUrl(s.billUrl)?s.billUrl:null,
    src:'wh',whSale:item.key,whOrder:String(s.orderNo||s._id||''),whSaleTotal:m.amount,whSaleDate:/^\d{4}-\d{2}-\d{2}$/.test(String(m.date||''))?m.date:'',whKind:m.kind
  });
  const flags=_acctReviewFlags(e);
  if(e.amount<m.amount)flags.push('short handover');
  if(e.amount>m.amount)flags.push('more than the bill');
  e.reviewFlags=flags;e.needsReview=flags.length>0;
  return e;
}
// Create-only: refused when the id exists, which is the cross-device guard.
// A request that never answers must not leave every Received button dead
// (they share _acctWhBusy): it is abandoned after 20 seconds.
function _acctWhFetch(url,opts){
  if(typeof AbortController==='undefined')return fetch(url,opts);
  const c=new AbortController();const t=setTimeout(()=>c.abort(),20000);
  return fetch(url,Object.assign({},opts,{signal:c.signal})).finally(()=>clearTimeout(t));
}
async function _acctWhCreate(id,entry){
  const tok=await getStoreToken();
  const r=await _acctWhFetch(`${_FS_BASE}/acct_entries/${encodeURIComponent(id)}?currentDocument.exists=false`,{method:'PATCH',headers:{Authorization:`Bearer ${tok}`,'Content-Type':'application/json'},body:JSON.stringify({fields:toFsFields(entry)})});
  if(!r.ok){const b=await r.json().catch(()=>({}));const err=new Error((b.error&&b.error.message)||('HTTP '+r.status));err.status=r.status;err.code=b.error&&b.error.status;throw err;}
}
let _acctWhBusy=false;
// The sale as the server holds it NOW. The list was read when the page
// loaded; Umair may have voided the sale, undone the collection or recorded
// it again since, and booking money against the old copy would put cash in
// the books for a sale that no longer says it was paid.
async function _acctWhSaleNow(order){
  const tok=await getStoreToken();
  const raw=await _fsJson('wh_sales',await _acctWhFetch(`${_FS_BASE}/wh_sales/${encodeURIComponent(order)}`,{headers:{Authorization:`Bearer ${tok}`}}));
  return Object.assign(fromFsDoc(raw),{_id:order});
}
// Does the sale read back still match the item on screen? Pure.
function _acctWhStillSame(item,now){
  const m=typeof whsMoneyIn==='function'?whsMoneyIn(now):null;
  return !!m&&m.amount===item.money.amount&&m.account===item.money.account&&whsHandKey(now)===item.key;
}
async function _acctWhConfirmOne(item,amount,reason){
  const today=_acctToday(),month=_acctMonthOf(today),cl=_acctLastClose();
  if(_acctMonthClosed(month)||(cl&&month<=cl.month))return{error:_acctMonthLabel(month)+' is closed — reopen it before confirming.'};
  const order=String(item.sale.orderNo||item.sale._id||'');
  let now;
  try{now=await _acctWhSaleNow(order);}
  catch(err){return{error:'Could not re-read sale '+order+' ('+(err.message||err)+') — try again when online.'};}
  if(!_acctWhStillSame(item,now)){
    // Put the fresh copy in the list so the page shows the sale as it stands.
    if(typeof whSales!=='undefined'){const i=whSales.findIndex(x=>x._id===order);if(i>=0)whSales[i]=now;}
    return{error:order+' changed since this page loaded (voided, un-collected, or recorded again) — look at it again.',stale:true};
  }
  const e=_acctWhEntry(item,amount,reason);
  e.date=today;e.month=month;
  const id=_acctWhId(item.key);
  try{await _acctWhCreate(id,e);}
  catch(err){return{error:err.message||String(err),exists:err.status===409||/exist/i.test(String(err.code)+' '+String(err.message))};}
  const row=Object.assign({},e,{_id:id});
  acctEntries.unshift(row);_acctSort(acctEntries);
  whsConfirmations=whsConfirmations.concat([row]);
  _acctLog('Warehouse payment received',`${e.whOrder} · ${e.person} · ${_acctPKR(e.amount)} into ${_acctAccountLabel(e.account)}${e.amount!==item.money.amount?' (bill '+_acctPKR(item.money.amount)+')':''}`);
  return{row};
}
function _acctWhFind(key){const wh=_acctWh();return wh&&wh.ready?wh.items.find(i=>i.key===key)||null:null;}
// Re-read the confirmations first: another device may have confirmed it. A
// read that failed says so, and nothing is confirmed on the strength of the
// old copy.
async function _acctWhFresh(){await whsLoadConfirmations(true);return !(typeof _whsConfErr!=='undefined'&&_whsConfErr);}
const _ACCT_WH_UNREAD='Could not check what has already been confirmed — nothing was recorded. Try again when online.';
window.acctWhConfirm=async function(key){
  if(!_acctCanEntry()||_acctWhBusy)return;
  _acctWhBusy=true;
  try{
    if(!await _acctWhFresh()){showToast(_ACCT_WH_UNREAD,true);return;}
    const it=_acctWhFind(key);
    if(!it){showToast('That sale is no longer waiting — it may have been voided.',true);return;}
    if(it.confs.length){showToast(`${it.sale.orderNo||it.sale._id} was already confirmed by ${it.confs[0].byName||it.confs[0].by}.`,true);return;}
    if(!confirm(`Confirm you received ${_acctPKR(it.money.amount)} ${it.money.account==='mcb'?'in MCB (bank transfer)':'in cash'} for ${it.sale.orderNo||it.sale._id} · ${it.sale.customerName}?`))return;
    const r=await _acctWhConfirmOne(it,it.money.amount,'');
    if(r.error){await _acctWhFresh();showToast(r.exists?'Already confirmed on another device.':'Not confirmed: '+r.error,true);return;}
    showToast(`Received ✓ — ${_acctPKR(it.money.amount)} into ${_acctAccountLabel(it.money.account)}`);
  }finally{_acctWhBusy=false;_acctRerender();_acctWhRepaint();}
};
window.acctWhConfirmDay=async function(day){
  if(!_acctCanEntry()||_acctWhBusy)return;
  _acctWhBusy=true;
  try{
    if(!await _acctWhFresh()){showToast(_ACCT_WH_UNREAD,true);return;}
    const wh=_acctWh();if(!wh||!wh.ready||wh.err)return;
    const list=wh.pending.filter(i=>i.money.date===day);
    if(!list.length){showToast('Nothing left to confirm for that day.');return;}
    const t=_acctWhTotals(list);
    if(!confirm(`Confirm you received all ${list.length} payment${list.length===1?'':'s'} from ${_acctDateLabel(day)} — ${_acctPKR(t.all)}${t.cash?`\n  cash ${_acctPKR(t.cash)}`:''}${t.mcb?`\n  MCB ${_acctPKR(t.mcb)}`:''}?\n\nIf any amount is different, confirm that one on its own instead.`))return;
    let ok=0;const failed=[];
    for(const it of list){const r=await _acctWhConfirmOne(it,it.money.amount,'');if(r.error)failed.push((it.sale.orderNo||it.sale._id)+(r.exists?' (already confirmed)':''));else ok++;}
    if(failed.length){await _acctWhFresh();showToast(`${ok} confirmed; not confirmed: ${failed.join(', ')}`,true);}
    else showToast(`Received ✓ — ${ok} payment${ok===1?'':'s'}, ${_acctPKR(t.all)}`);
  }finally{_acctWhBusy=false;_acctRerender();_acctWhRepaint();}
};
window.acctWhDifferent=function(key){
  const it=_acctWhFind(key);if(!it||!_acctCanEntry())return;
  _acctModal('Received a different amount',`<div style="font-size:14px;margin-bottom:10px"><b>${_acctEsc(it.sale.orderNo||it.sale._id)}</b> · ${_acctEsc(it.sale.customerName)} · bill <b>${_acctPKR(it.money.amount)}</b> ${it.money.account==='mcb'?'in MCB':'in cash'}</div>
    <div class="form-grid">
      <div class="field"><label>Amount actually received (₨) *</label><input id="f-wh-amt" type="number" inputmode="numeric" min="1" value="${it.money.amount}"></div>
      <div class="field" style="grid-column:1/-1"><label>What happened? *</label><input id="f-wh-why" placeholder="e.g. Rs 500 short — Umair will hand it over tomorrow"></div>
    </div>
    <div style="font-size:13px;color:var(--muted);margin-top:8px">This records what you received. It is flagged for Afnan and Ammar with your reason.</div>`,
    `<button class="btn-outline" onclick="window.acctWarehouse()">Back</button><button class="btn-primary" style="width:auto;padding:10px 16px" onclick="window.acctWhDifferentSave('${_acctEsc(key)}')">Record received</button>`);
};
window.acctWhDifferentSave=async function(key){
  if(!_acctCanEntry()||_acctWhBusy)return;
  const amt=Math.round(Number((document.getElementById('f-wh-amt')||{}).value));
  const why=String((document.getElementById('f-wh-why')||{}).value||'').trim();
  if(!(amt>0)){showToast('Enter the amount received.',true);return;}
  if(!why){showToast('Say what happened — it goes to the owners with the entry.',true);return;}
  _acctWhBusy=true;
  try{
    if(!await _acctWhFresh()){showToast(_ACCT_WH_UNREAD,true);return;}
    const it=_acctWhFind(key);
    if(!it||it.confs.length){showToast('That sale is no longer waiting — it may have been confirmed or voided.',true);return;}
    if(amt===it.money.amount&&!confirm('That is the full bill. Record it as received in full?'))return;
    const r=await _acctWhConfirmOne(it,amt,amt===it.money.amount?'':why);
    if(r.error){await _acctWhFresh();showToast(r.exists?'Already confirmed on another device.':'Not recorded: '+r.error,true);return;}
    showToast(`Recorded ${_acctPKR(amt)} received${amt!==it.money.amount?' — flagged for review':''}`);
    window.acctModalClose();
  }finally{_acctWhBusy=false;_acctRerender();_acctWhRepaint();}
};
function _acctWhRepaint(){const b=document.getElementById('acct-wh-body');if(b)b.innerHTML=_acctWhBodyHTML();}
function _acctWhBodyHTML(){
  if(!_acctWhOn())return '<div class="empty">Warehouse sales are not available in this build.</div>';
  const wh=_acctWh();
  if(!wh||!wh.ready)return gvLoaderSection('Loading warehouse sales');
  if(wh.err)return `<div class="acct-alert urgent" style="cursor:default"><b>Could not read ${_acctEsc(wh.err.col)}</b> (${_acctEsc(wh.err.code||wh.err.message||'error')}). ${/permission/i.test(String(wh.err.code)+' '+String(wh.err.message))?'The Firestore rules that let Store Accounts read warehouse sales may not be published yet — republish firestore.rules.':'Check the connection.'} Nothing below means nothing is waiting — nothing could be read.<div style="margin-top:8px"><button class="btn-sm" onclick="window.acctWhRetry()">Retry</button></div></div>`;
  const can=_acctCanEntry();
  const via=a=>a==='mcb'?'MCB transfer':'Cash';
  let h='';
  if(!wh.pending.length)h+='<div class="empty" style="padding:18px">Nothing waiting — every warehouse payment has been confirmed.</div>';
  if(wh.truncated)h+=`<div class="acct-alert warn" style="cursor:default;margin-bottom:10px">Only the newest warehouse sales are read. An older payment not yet confirmed may be missing below, and an older confirmation is not checked against its sale.</div>`;
  const days=[...new Set(wh.pending.map(i=>i.money.date))].sort().reverse();
  for(const d of days){
    const list=wh.pending.filter(i=>i.money.date===d);const t=_acctWhTotals(list);
    h+=`<div class="acct-wh-day"><div class="acct-wh-dayhead"><div><b>${d?_acctEsc(_acctDateLabel(d)):'No date'}</b> · ${list.length} payment${list.length===1?'':'s'} · <b>${_acctPKR(t.all)}</b><div class="acct-wh-sub">${t.cash?'cash '+_acctPKR(t.cash):''}${t.cash&&t.mcb?' · ':''}${t.mcb?'MCB '+_acctPKR(t.mcb):''}</div></div>${can&&list.length>1&&/^\d{4}-\d{2}-\d{2}$/.test(d)?`<button class="btn-sm" onclick="window.acctWhConfirmDay('${d}')">Confirm all ${list.length}</button>`:''}</div>
      ${list.map(i=>`<div class="acct-wh-row"><div class="acct-wh-main"><div><b>${_acctEsc(i.sale.orderNo||i.sale._id)}</b> · ${_acctEsc(i.sale.customerName)}</div><div class="acct-wh-sub">${i.money.kind==='collected'?'Pay-later bill collected':'Paid at the counter'} · ${via(i.money.account)}${i.money.kind==='collected'?' · sold '+_acctEsc(_acctDateLabel(i.sale.date)):''}</div></div><div class="acct-wh-side"><div class="acct-wh-amt">${_acctPKR(i.money.amount)}</div>${can?`<div class="acct-wh-acts"><button class="btn-sm" onclick="window.acctWhConfirm('${_acctEsc(i.key)}')">Received</button><button class="btn-sm btn-outline" onclick="window.acctWhDifferent('${_acctEsc(i.key)}')">Different amount…</button></div>`:''}</div></div>`).join('')}
    </div>`;
  }
  if(wh.orphans.length){
    h+=`<div class="acct-wh-orphans"><div class="card-title" style="color:var(--accent-urgent)">Voided or un-collected after it was received · ${wh.orphans.length}</div><div class="acct-wh-sub" style="margin-bottom:6px">The money was confirmed into the books and stays there. If it should not have been, void the cash in (${_acctIsSuper()?'or edit it':'ask Afnan or Ammar'}).</div>
      ${wh.orphans.map(e=>`<div class="acct-wh-row"><div class="acct-wh-main"><div><b>${_acctEsc(e.whOrder||e.ref)}</b> · ${_acctEsc(e.person)}</div><div class="acct-wh-sub">${_acctPKR(e.amount)} into ${_acctAccountLabel(e.account)} on ${_acctEsc(_acctDateLabel(e.date))} by ${_acctEsc(e.byName||e.by)}</div></div><div class="acct-wh-side">${_acctById(e._id)?`<button class="btn-sm btn-outline" onclick="window.acctOpenEntry('${_acctEsc(e._id)}')">Open</button>`:'<span class="acct-wh-sub">in a closed month</span>'}</div></div>`).join('')}
    </div>`;
  }
  if(wh.changed.length){
    h+=`<div class="acct-wh-orphans"><div class="card-title">Changed after it was received · ${wh.changed.length}</div><div class="acct-wh-sub" style="margin-bottom:6px">The bill was recorded again with another total, or moved between cash and bank, after the money was confirmed. It is not asked for again — check the cash in still matches what was received${_acctIsSuper()?' and edit it if not':' and ask Afnan or Ammar to correct it if not'}.</div>
      ${wh.changed.map(i=>{const e=i.confs[0];return `<div class="acct-wh-row"><div class="acct-wh-main"><div><b>${_acctEsc(i.sale.orderNo||i.sale._id)}</b> · ${_acctEsc(i.sale.customerName)}</div><div class="acct-wh-sub">Received ${_acctPKR(i.received)} into ${_acctAccountLabel(e.account)} for a bill of ${_acctPKR(e.whSaleTotal)} · the bill is now ${_acctPKR(i.money.amount)} ${i.money.account==='mcb'?'by bank transfer':'in cash'}</div></div><div class="acct-wh-side">${_acctById(e._id)?`<button class="btn-sm btn-outline" onclick="window.acctOpenEntry('${_acctEsc(e._id)}')">Open</button>`:'<span class="acct-wh-sub">in a closed month</span>'}</div></div>`;}).join('')}
    </div>`;
  }
  h+=`<div class="acct-wh-sub" style="margin-top:12px">Cash goes into the drawer, a bank transfer into MCB. Each counts in the books from the day you confirm it. Pay-later bills appear once Umair marks them collected.</div>`;
  return h;
}
window.acctWhRetry=function(){Promise.all([loadWhSales(true),whsLoadConfirmations(true)]).then(()=>{_acctRerender();_acctWhRepaint();});};
// Opening it reads both lists again — this is where Raees acts on them, and
// what Umair collected ten minutes ago on his phone has to be here.
window.acctWarehouse=function(){
  _acctModal('From the warehouse',`<div id="acct-wh-body">${_acctWhBodyHTML()}</div>`,'<button class="btn-outline" onclick="window.acctModalClose()">Close</button>');
  if(_acctWhOn()&&_acctCanEntry()&&whSalesLoaded&&whsConfLoaded)Promise.all([loadWhSales(true),whsLoadConfirmations(true)]).then(()=>{_acctRerender();_acctWhRepaint();});
};

/* ════════════════════════ WRITES ════════════════════════ */
function _acctBase(type){
  const u=_acctUser();const date=_acctToday();
  return {type,date,month:_acctMonthOf(date),ts:Date.now(),by:u.by,byName:u.byName,vendorId:null,vendorName:'',person:'',account:null,toAccount:null,source:null,floatId:null,amount:0,lines:[],category:'',ref:'',note:'',photo:null,status:'posted',needsReview:false,reviewFlags:[]};
}
// What an entry is flagged for at posting time. Warn, never block.
function _acctReviewFlags(e){
  const s=_acctSettings();const f=[];
  if(s.approvalLimit>0&&Math.abs(e.amount||0)>s.approvalLimit&&e.type!=='cash_in'&&e.type!=='transfer'&&e.type!=='float_in')f.push('over limit');
  if(s.receiptRequiredAbove>0&&(e.type==='purchase'||e.type==='payment'||e.type==='runner_pay')&&Math.abs(e.amount||0)>s.receiptRequiredAbove&&!e.photo&&!e.meterKey)f.push('no receipt');
  if(e.type==='adjust')f.push('adjustment');
  return f;
}
// The one write path for a ledger entry. Returns the stored row or null.
async function _acctWrite(entry,quiet){
  if(_acctBusy&&!quiet){showToast('Please wait…',true);return null;}
  if(!_acctCanEntry()){showToast('You cannot record entries.',true);return null;}
  if(!entry.date||!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)){showToast('Enter a valid date.',true);return null;}
  if(_acctOutWrite(entry))return null;
  entry.month=_acctMonthOf(entry.date);
  if(_acctMonthClosed(entry.month)){showToast(_acctMonthLabel(entry.month)+' is closed — pick a date after the close.',true);return null;}
  if(entry.date>_acctToday()){showToast('The date cannot be in the future.',true);return null;}
  entry.reviewFlags=_acctReviewFlags(entry);entry.needsReview=entry.reviewFlags.length>0&&!entry.reviewedAt;
  const wasBusy=_acctBusy;_acctBusy=true;
  try{
    // An earlier month may have been closed since this page loaded; an entry put into it would count nowhere.
    if(entry.month<_acctThisMonth()&&(await fsList('acct_closes',300)).some(c=>c&&c._id>=entry.month))throw new Error(_acctMonthLabel(entry.month)+' was closed meanwhile. Pick a date after the close.');
    const id=await fsAdd('acct_entries',entry);
    const row=Object.assign({},entry,{_id:id});
    acctEntries.unshift(row);_acctSort(acctEntries);
    _acctLog('Accounts entry recorded',`${ACCT_TYPES[entry.type]?ACCT_TYPES[entry.type].label:entry.type} ${_acctPKR(entry.amount)}${entry.vendorName?' · '+entry.vendorName:''}${entry.person?' · '+entry.person:''}`);
    if(!wasBusy)_acctBusy=false;
    return row;
  }catch(e){
    if(!wasBusy)_acctBusy=false;
    showToast('Save failed: '+(e.message||e),true);
    return null;
  }
}
// A PATCH of exactly `fields` (an updateMask), refusing to create the
// document if it has gone. fsSet replaces the WHOLE document from this
// tab's copy, so a tab opened before an owner cleared a review would put
// the review back to "not reviewed" the next time it voided or confirmed
// anything — and a patch would resurrect an entry deleted meanwhile. A
// field named in the mask but absent from `data` is removed.
async function _acctFsMask(col,id,data,fields,pre){
  const tok=await getStoreToken();
  const q=fields.map(f=>'updateMask.fieldPaths='+encodeURIComponent(f)).concat(pre||'currentDocument.exists=true').join('&');
  const body={};for(const f of fields)if(data[f]!==undefined)body[f]=data[f];
  const r=await fetch(`${_FS_BASE}/${col}/${encodeURIComponent(id)}?${q}`,{method:'PATCH',headers:{Authorization:`Bearer ${tok}`,'Content-Type':'application/json'},body:JSON.stringify({fields:toFsFields(body)})});
  if(!r.ok){const e=await r.json().catch(()=>({}));throw new Error((e.error&&e.error.message)||('HTTP '+r.status));}
}
// Status/control fields only — the rules' hasOnly lists mirror these keys.
async function _acctPatch(id,patch){
  const e=_acctById(id);if(!e){showToast('Entry not found.',true);return false;}
  try{await _acctFsMask('acct_entries',id,patch,Object.keys(patch));Object.assign(e,patch);return true;}
  catch(err){showToast('Update failed: '+(err.message||err),true);return false;}
}
let _acctVoidWhy={};   // a reason typed for a void that was not saved: {id:reason}, offered again
window.acctVoid=async function(id){
  const e=_acctById(id);if(!e)return;
  if(e.status==='void'){showToast('Already void.',true);return;}
  if(!_acctCanEntry())return;
  if(_acctMonthClosed(e.month)){showToast(_acctMonthLabel(e.month)+' is closed — this entry can no longer be voided.',true);return;}
  if(e.reviewedAt&&!_acctCanAdmin()){showToast('An owner has reviewed this entry — ask an owner to void it.',true);return;}
  if(_acctOutFloats.has(e._id)){showToast(_ACCT_OUT_FLOAT,true);return;}
  if(e.type==='float_out'){const b=_acctBalances();const f=b.floats[e._id];if(f&&(f.used||f.back)){showToast('Purchases or change were recorded against this float — void those first.',true);return;}}
  if(e.type==='purchase'&&e.stockPosted===true){if(!confirm('This purchase posted stock into inventory. Voiding it will NOT reverse the stock — do that on the Store side if the goods were not really received.\n\nVoid the money entry anyway?'))return;}
  const reason=prompt('Why is this entry being voided? (kept on the record)',_acctVoidWhy[id]||'');
  if(reason==null)return;
  if(!reason.trim()){showToast('A reason is required.',true);return;}
  _acctVoidWhy[id]=reason;
  const ok=await _acctPatch(id,{status:'void',voidedAt:Date.now(),voidedBy:_acctUser().by,voidReason:reason.trim()});
  if(ok){_acctLog('Accounts entry voided',`${_acctParticulars(e)} ${_acctPKR(e.amount)} — ${reason.trim()}`);showToast('Entry voided — it stays on the record, struck through.'+(e.src==='wh'?' The sale goes back to From the warehouse.':''));window.acctModalClose();_acctRerender();_acctWhTouched(e);}
};
window.acctConfirmCashIn=async function(id){
  const e=_acctById(id);if(!e||e.status!=='pending')return;
  if(!_acctCanEntry())return;
  if(!confirm(`Confirm you received ${_acctPKR(e.amount)} into ${_acctAccountLabel(e.account)}?`))return;
  const ok=await _acctPatch(id,{status:'posted',confirmedAt:Date.now(),confirmedBy:_acctUser().by});
  if(ok){showToast('Confirmed ✓');window.acctModalClose();_acctRerender();}
};

// ── Stock: a purchase line naming a store item is a Store Receive ──
// THE INVENTORY LOG IS THE TRUTH. What a purchase has already put into
// inventory is read back from the store log (store_transactions carrying its
// acctEntryId), never from a flag on the entry — stockTx used to be
// overwritten on every run and stockPosted never said WHICH lines landed.
// Comparing that with what the lines say now, only the DIFFERENCE is posted,
// so the first post, a Retry after a partial failure, and an edit that
// changes a quantity are one function, and running it twice posts nothing
// the second time. (Before this, Retry posted every line again: a partial
// failure retried twice took a balance of 20 + 12 to 32 → 44 → 56.)
//
// A reduction is a `received` row with a NEGATIVE qty, tagged correction —
// the one shape the Store's rebuild, its Analytics and its log all already
// sum correctly; an `issued` row would read as consumption and trip the
// PO data-quality flags, and a new type would be dropped by the rebuild.
//
// A SIZED item's rows carry no per-size history (they never have), so once
// a sized item is in inventory it is never re-posted here — the edit form
// locks that line, and a change is corrected on the Store side. New rows
// carry `sizes` so that can change later.

// What the lines say should be in inventory, per item code. Pure.
function _acctStockTargets(entry){
  const out={};
  for(const l of (entry&&entry.lines)||[]){
    if(!l||!l.itemCode)continue;
    const t=out[l.itemCode]=out[l.itemCode]||{qty:0,sizes:null,rate:0,unit:l.unit||''};
    const sz=l.sizes&&typeof l.sizes==='object'?Object.entries(l.sizes).filter(([,v])=>Number(v)):[];
    if(sz.length){t.sizes=t.sizes||{};for(const [k,v] of sz){t.sizes[k]=(t.sizes[k]||0)+Number(v);t.qty+=Number(v);}}
    else t.qty+=Number(l.qty)||0;
    t.rate=Number(l.rate)||0;
  }
  return out;
}
// What the store log says is already in, per item code. Pure.
function _acctStockPostedFrom(rows){
  const out={};
  for(const r of rows||[]){if(!r||!r.itemCode)continue;const p=out[r.itemCode]=out[r.itemCode]||{qty:0,rows:0};p.qty+=Number(r.qty)||0;p.rows++;}
  return out;
}
const _acctQ=n=>Math.round((Number(n)||0)*1000)/1000;
// The rows to write, and what cannot be written. Pure — `items` is allItems.
// `codes` (optional) limits it to the item codes an edit actually changed: an
// edit to a rate must not reconcile an item whose code was renamed on the
// Store side since (the log then carries the new code and the entry the old
// one, and reconciling both would take the whole purchase out again).
function _acctStockPlan(entry,postedRows,items,codes){
  const tgt=_acctStockTargets(entry),done=_acctStockPostedFrom(postedRows);
  const plan=[],errors=[];
  for(const code of new Set(Object.keys(tgt).concat(Object.keys(done)))){
    if(codes&&!codes.includes(code))continue;
    const t=tgt[code]||{qty:0,sizes:null,rate:0,unit:''},d=done[code]||{qty:0,rows:0};
    const item=(items||[]).find(i=>i.code===code);
    if(!item){if(_acctQ(t.qty)!==_acctQ(d.qty))errors.push(code+': not in inventory');continue;}
    if(item.sizeSpecific){
      if(d.rows){if(_acctQ(t.qty)!==_acctQ(d.qty))errors.push(code+': a sized item already in inventory — correct its sizes on the Store side');continue;}
      if(!t.qty)continue;
      if(!t.sizes){errors.push(code+': no size quantities');continue;}
      plan.push({code,item,qty:_acctQ(t.qty),sizes:t.sizes,rate:t.rate,correction:false,was:0});
      continue;
    }
    const delta=_acctQ(t.qty-d.qty);
    if(!delta)continue;
    plan.push({code,item,qty:delta,sizes:null,rate:t.rate,correction:d.rows>0,was:_acctQ(d.qty),now:_acctQ(t.qty)});
  }
  return {plan,errors};
}
// One row and the item's new balance, in ONE atomic commit — a row without
// its balance (or the reverse) is exactly the half-failure that made the
// old poster double-count on Retry.
// `at` = the item's updateTime when it was read: if the Store has issued since, the server refuses with 'moved' and the caller reads again.
async function _acctStockCommit(item,updated,txId,tx,at){
  const tok=await getStoreToken();
  const r=await fetch(`${_FS_BASE}:commit`,{method:'POST',headers:{Authorization:`Bearer ${tok}`,'Content-Type':'application/json'},
    body:JSON.stringify({writes:[
      {update:{name:`${_FS_DOCS}/store_transactions/${txId}`,fields:toFsFields(tx)},currentDocument:{exists:false}},
      {update:{name:`${_FS_DOCS}/store_items/${encodeURIComponent(item.code)}`,fields:toFsFields(updated)},...(at?{currentDocument:{updateTime:at}}:{})}
    ]})});
  if(!r.ok){const e=await r.json().catch(()=>({}));const st=e.error&&e.error.status;if(at&&(st==='FAILED_PRECONDITION'||st==='ABORTED'))throw Object.assign(new Error('the stock changed while it was being posted — press Retry'),{moved:true});throw new Error((e.error&&e.error.message)||('HTTP '+r.status));}
}
// opts.fresh: the entry was just created, so nothing can be in the log yet
// and the read is skipped (a new purchase posts exactly as it always did).
// Item codes whose stock an edit changes (quantity or sizes), from the lines
// before and after. Pure.
function _acctStockChangedCodes(before,after){
  const a=_acctStockTargets(before),b=_acctStockTargets(after);
  return [...new Set(Object.keys(a).concat(Object.keys(b)))].filter(k=>JSON.stringify(a[k]?[_acctQ(a[k].qty),a[k].sizes]:null)!==JSON.stringify(b[k]?[_acctQ(b[k].qty),b[k].sizes]:null));
}
// The item as the server holds it NOW: allItems is loaded once per session,
// and a correction may run hours later, after the Store has issued from it
// on another device — writing from the stale copy would erase that issue.
async function _acctFreshItem(code){
  const tok=await getStoreToken();
  const raw=await _fsJson('store_items',await fetch(`${_FS_BASE}/store_items/${encodeURIComponent(code)}`,{headers:{Authorization:`Bearer ${tok}`}}));
  const it=fromFsDoc(raw);if(!it.code)throw new Error('not in inventory');
  it._at=raw.updateTime||'';return it;
}
// One sync per entry at a time: two at once (a double-tapped Retry, an edit
// saved again mid-sync) would both read the same log and both post the gap.
const _acctSyncing=new Set();
async function _acctStockSync(entry,opts){
  opts=opts||{};
  if(!entry||!entry._id||entry.status==='void')return;
  if(_acctSyncing.has(entry._id)){showToast('Stock for this entry is already being posted — wait a moment.',true);return;}
  _acctSyncing.add(entry._id);
  try{return await _acctStockSyncRun(entry,opts);}finally{_acctSyncing.delete(entry._id);}
}
async function _acctStockSyncRun(entry,opts){
  if(typeof allItems==='undefined'){await _acctPatch(entry._id,{stockPosted:false,stockError:'Store module not loaded'});return;}
  if(typeof _storeDataLoaded==='function'&&!_storeDataLoaded()&&typeof loadStoreData==='function'){try{await loadStoreData();}catch(_){}}
  let rows=[];
  if(!opts.fresh){
    try{rows=await fsQueryWhere('store_transactions','acctEntryId',entry._id,500);}
    catch(e){await _acctPatch(entry._id,{stockPosted:false,stockError:'Could not read the inventory log ('+(e.message||e)+') — press Retry when back online'});return;}
  }
  // A retry that finds NOTHING in the log for a purchase that failed before:
  // an older version wrote the balance before the log row, so its failure
  // could leave the balance already raised. Ask rather than risk it twice.
  if(opts.retry&&!rows.length&&ssRetryNeedsAsk(entry)&&(entry.lines||[]).some(l=>l&&l.itemCode)&&!(entry.stockTx||[]).length&&typeof confirm==='function'
    &&!confirm('The store log shows nothing from this purchase yet. If an item\'s balance already went up when it was first saved, cancel and check it on the Store side first — otherwise it will be counted twice. Post it now?'))return;
  const {plan,errors}=_acctStockPlan(entry,rows,allItems,opts.codes||null);
  const txIds=rows.map(r=>r._id).filter(Boolean);const low=[];
  const queue=plan.map(p=>({p,want:p.qty,tries:0}));
  for(const job of queue){
    const p=job.p;p.qty=job.want;
    try{p.item=await _acctFreshItem(p.code);}   // also for a new purchase: the Store may have issued since this page loaded
    catch(e){errors.push(p.code+': could not re-read the item ('+(e.message||e)+')');continue;}
    const at=p.item._at,said=errors.length,lows=low.length;
    const updated=Object.assign({},p.item);delete updated._id;delete updated._at;
    if(p.sizes){
      const sizes=Object.assign({},p.item.sizes||{});
      for(const [sz,q] of Object.entries(p.sizes))sizes[sz]=_acctQ((Number(sizes[sz])||0)+Number(q));
      updated.sizes=sizes;
    }else{
      // The Store never holds a balance below zero, so a correction bigger
      // than what is left takes back only what is there — and the LOG row
      // says exactly that, so log and balance keep agreeing and a later
      // correction lands on the truth instead of minting stock.
      const cur=Number(p.item.balance)||0;const next=Math.max(0,_acctQ(cur+p.qty));
      const applied=_acctQ(next-cur);
      if(applied!==p.qty){low.push(`${p.code} (only ${Math.abs(applied)} of ${Math.abs(p.qty)} ${p.item.unit||''} could be taken back — the rest was already issued)`);errors.push(p.code+': '+Math.abs(_acctQ(p.qty-applied))+' already issued, not taken back');}
      if(!applied)continue;
      p.now=_acctQ(p.was+applied);p.qty=applied;
      updated.balance=next;
    }
    const unit=p.item.unit||'';
    const tx={type:'received',itemCode:p.code,itemName:p.item.name,supplier:entry.vendorName||entry.payee||'',
      date:p.correction?_acctToday():entry.date,
      notes:p.correction?`Accounts correction · purchase ${_acctDateLabel(entry.date)}${entry.ref?' · '+entry.ref:''} — was ${p.was}, now ${p.now} ${unit}`:'Accounts purchase'+(entry.ref?' · '+entry.ref:'')+' @ '+_acctRatePKR(p.rate)+'/'+(unit||'unit'),
      by:_acctUser().byName,ts:Date.now(),qty:p.qty,unit,rate:p.rate,acctEntryId:entry._id};
    if(p.sizes)tx.sizes=p.sizes;
    if(p.correction)tx.correction=true;
    // The id is the purchase, the item and how many rows of it the log already has: two devices that read the same log plan the same id, so the second finds the first (the commit refuses an id that exists).
    const txId=ssAcctRowId(entry._id,p.code,rows.filter(r=>r&&r.itemCode===p.code).length);
    try{
      await _acctStockCommit(p.item,updated,txId,tx,at);
      txIds.push(txId);
      const idx=allItems.findIndex(i=>i.code===p.code);if(idx>=0)allItems[idx]=Object.assign({},updated,{_id:p.code});
      if(typeof allTransactions!=='undefined'&&Array.isArray(allTransactions))allTransactions.unshift(Object.assign({},tx,{_id:txId}));
      if(p.qty>0&&typeof _checkShortfallsOnReceive==='function')_checkShortfallsOnReceive(p.code).catch(()=>{});
    }catch(e){
      if(e.moved&&job.tries<4){
        errors.length=said;low.length=lows;
        // Read the log again too: whoever moved the stock may have posted this very purchase, and posting the same gap on top of it would count it twice.
        try{rows=await fsQueryWhere('store_transactions','acctEntryId',entry._id,500);}catch(_){errors.push(p.code+': could not read the inventory log — press Retry when back online');continue;}
        txIds.length=0;rows.forEach(r=>{if(r._id)txIds.push(r._id);});
        const again=_acctStockPlan(entry,rows,allItems,[p.code]);
        if(again.plan.length)queue.push({p:again.plan[0],want:again.plan[0].qty,tries:job.tries+1});   // read the item again and post what is still missing
        else again.errors.forEach(x=>errors.push(x));
        continue;
      }
      errors.push(p.code+': '+(e.message||e));
    }
  }
  await _acctPatch(entry._id,{stockPosted:errors.length===0,stockError:errors.join('; '),stockTx:txIds});
  if(low.length)showToast('Stock corrected — '+low.join('; ')+'. Check it on the Store side.',true);
  else if(errors.length)showToast('Money recorded, but stock was not fully posted: '+errors.join('; '),true);
  return plan;
}
window.acctRetryStock=async function(id){const e=_acctById(id);if(!e||e.status==='void')return;await _acctStockSync(e,{retry:true});_acctRerender();if(e.stockPosted)showToast('Stock posted ✓');};

/* ════════════════════════ MODAL ════════════════════════ */
function _acctModal(title,body,foot,opts){
  opts=opts||{};
  if(!opts.edit)_acctEditId=null;   // any other modal ends an edit session
  document.getElementById('acct-modal')?.remove();
  const m=document.createElement('div');m.id='acct-modal';m.className='acct-modal-back';
  m.innerHTML=`<div class="acct-modal" style="max-width:${opts.width||560}px" role="dialog" aria-modal="true">
    <div class="acct-modal-head"><span>${title}</span><button class="acct-x" onclick="window.acctModalClose()" aria-label="Close">×</button></div>
    <div class="acct-modal-body">${body}</div>
    ${foot?`<div class="acct-modal-foot">${foot}</div>`:''}
  </div>`;
  m.addEventListener('click',ev=>{if(ev.target===m&&!opts.sticky)window.acctModalClose();});
  document.body.appendChild(m);
  const first=m.querySelector('[autofocus]');if(first)setTimeout(()=>first.focus(),40);
}
window.acctModalClose=function(){_acctEditId=null;document.getElementById('acct-modal')?.remove();};
function _acctPhotoField(id,label){
  return `<label for="${id}" class="acct-photo-btn">📷 ${label}</label>
    <input id="${id}" type="file" accept="image/*" capture="environment" style="display:none" onchange="window.acctUploadPhoto('${id}')">
    <div id="${id}-st" style="font-size:13px;margin-top:4px;min-height:16px"></div>`;
}
window.acctUploadPhoto=async function(id){
  const inp=document.getElementById(id);const file=inp&&inp.files&&inp.files[0];if(!file)return;
  const st=document.getElementById(id+'-st');if(st)st.textContent='Uploading…';
  try{const url=await uploadToCloudinary(file);window._acctPhoto[id]=url;if(st)st.innerHTML=`<a href="${_acctEsc(url)}" target="_blank" rel="noopener" style="color:var(--accent-success);font-weight:700">✓ Attached — view</a> <button type="button" class="acct-link" onclick="window.acctClearPhoto('${id}')">remove</button>`;}
  catch(e){if(st)st.innerHTML=`<span style="color:var(--accent-urgent)">Upload failed: ${_acctEsc(e.message||e)}</span>`;}
};
window.acctClearPhoto=function(id){delete window._acctPhoto[id];const i=document.getElementById(id);if(i)i.value='';const st=document.getElementById(id+'-st');if(st)st.textContent='';};

/* ════════════════════════ NEW ENTRY MENU ════════════════════════ */
window.acctNewMenu=function(){
  if(!_acctCanEntry())return;
  const items=[['purchase','Purchase','Goods or a bill from a vendor — paid now, on credit, or from a runner\'s float'],['payment','Payment to vendor','Settle what a vendor is owed — from Cash, from a bank ('+ACCT_BANKS.map(a=>a.short).join(', ')+'), or settled some other way'],['cash_in','Cash in','Money arriving — physical cash or a bank transfer'],['transfer','Transfer','Move between Cash and the banks, or bank to bank'],['float_out','Float to a runner','Hand cash to Noman (or anyone) to buy with'],['float_in','Change back','A runner returns what was left of a float'],['runner_pay','Settle with a runner','A runner paid bills over the float — pay them back from Cash, a bank, or settle it some other way']];
  if(_acctCanAdmin())items.push(['adjust','Adjustment','Owner-only correction of a cash or bank balance, with a reason']);
  _acctModal('New entry',`<div class="acct-menu">${items.map(i=>`<button class="acct-menu-item" onclick="window.acctForm('${i[0]}')"><b>${i[1]}</b><span>${i[2]}</span></button>`).join('')}</div>`,'',{width:460});
};

/* ════════════════════════ ENTRY FORMS ════════════════════════ */
// While editing, the entry's own vendor is listed even if it has since been
// deactivated (or the form would open on "pick a vendor" and refuse to save),
// and "+ New vendor…" is left off — it opens a fresh form and loses the edit.
function _acctVendorOptions(sel,filter){
  const list=acctVendors.filter(v=>(v.active!==false||(sel&&v._id===sel))&&(!filter||filter(v))).sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  return `<option value="">— pick a vendor —</option>`+list.map(v=>`<option value="${v._id}"${sel===v._id?' selected':''}>${_acctEsc(v.name)}${v.terms&&v.terms.mode==='credit'?' · credit':''}</option>`).join('')+(_acctEditId?'':`<option value="__new__">+ New vendor…</option>`);
}
function _acctAccountChips(name,sel,extra){
  const opts=ACCT_ACCOUNTS.map(a=>({key:a.key,label:a.label})).concat(extra||[]);
  const b=_acctBalances();
  return `<div class="acct-chips" id="${name}-chips">${opts.map(o=>`<button type="button" class="acct-chipbtn${sel===o.key?' on':''}" data-v="${o.key}" onclick="window.acctChip('${name}','${o.key}')">${_acctEsc(o.label)}${b[o.key]!=null?`<small>${_acctPKR(b[o.key])}</small>`:(o.sub?`<small>${_acctEsc(o.sub)}</small>`:'')}</button>`).join('')}<input type="hidden" id="${name}" value="${_acctEsc(sel||'')}"></div>`;
}
window.acctChip=function(name,v){
  const h=document.getElementById(name);if(h)h.value=v;
  document.querySelectorAll(`#${name}-chips .acct-chipbtn`).forEach(b=>b.classList.toggle('on',b.dataset.v===v));
  if(name==='f-source')window.acctPurchaseSourceChanged();
  if(name==='f-acc'&&document.getElementById('f-proof-wrap'))document.getElementById('f-proof-wrap').style.display=_acctNeedsProof(v)?'block':'none';
  if(name==='f-acc'&&document.getElementById('f-acc-hint'))document.getElementById('f-acc-hint').style.display=v===ACCT_OTHER.key?'block':'none';
};
// The category list is the settings list ∪ every category already on a
// purchase in memory — so a name Raees added from the form, or one the
// legacy import wrote, is never missing from the picker even when the
// settings write below was refused. Deduped case-insensitively, first
// spelling wins, settings order first.
function _acctCategories(){
  const out=[];const seen=new Set();
  const add=c=>{c=String(c||'').trim();if(!c)return;const k=c.toLowerCase();if(seen.has(k))return;seen.add(k);out.push(c);};
  _acctSettings().categories.forEach(add);
  (acctEntries||[]).forEach(e=>{if(e&&(e.type==='purchase'||e.type==='float_out'))add(e.category);});
  return out;
}
const _ACCT_NEW_CAT='__new__';
const _ACCT_CAT_FIELDS=['categories','updatedAt','updatedBy']; // mirrored in firestore.rules acct_settings
function _acctCatOptions(sel,blank){
  // A category spelled differently from the list's spelling (the list dedupes
  // case-insensitively) is kept as its own option, so opening an entry to edit
  // it never quietly re-spells — or loses — its category.
  const cats=_acctCategories();
  if(sel&&sel!==_ACCT_NEW_CAT&&!cats.includes(sel))cats.unshift(sel);
  return (blank?`<option value=""${!sel?' selected':''}>${_acctEsc(blank)}</option>`:'')
    +cats.map(c=>`<option${sel===c?' selected':''}>${_acctEsc(c)}</option>`).join('')
    +`<option value="${_ACCT_NEW_CAT}">+ New category…</option>`;
}
// "+ New category…" on the purchase form's Category select. Asks for a
// name, adds it to the list and selects it; an empty answer puts the
// previous pick back. A name already on the list (any case) selects the
// existing spelling rather than minting a twin.
window.acctCatChange=function(sel){
  if(!sel)return;
  if(sel.value!==_ACCT_NEW_CAT){sel.dataset.prev=sel.value;return;}
  const prev=sel.dataset.prev||_acctCategories()[0]||'';
  const name=String(prompt('New category name')||'').trim();
  const pick=name?_acctAddCategory(name):null;
  sel.innerHTML=_acctCatOptions(pick||prev);
  sel.value=pick||prev;sel.dataset.prev=sel.value;
};
function _acctAddCategory(name){
  name=String(name||'').trim();if(!name)return null;
  const have=_acctCategories().find(c=>c.toLowerCase()===name.toLowerCase());
  if(have)return have;
  const cats=_acctSettings().categories.slice();cats.push(name);
  acctSettings=Object.assign({_id:'main'},acctSettings||{},{categories:cats});
  _acctSaveCategories(cats,name); // best effort, never awaited — the form keeps the name either way
  return name;
}
// Writes ONLY the categories field (an updateMask), so Raees's write can
// never carry a stale approvalLimit over the owner's, and the rule holds
// him to exactly _ACCT_CAT_FIELDS. Owners' full settings save is
// acctSaveSettings, unchanged.
async function _acctSaveCategories(cats,name){
  try{
    const tok=await getStoreToken();
    const mask=_ACCT_CAT_FIELDS.map(f=>'updateMask.fieldPaths='+f).join('&');
    const r=await fetch(`${_FS_BASE}/acct_settings/main?${mask}`,{method:'PATCH',headers:{Authorization:`Bearer ${tok}`,'Content-Type':'application/json'},
      body:JSON.stringify({fields:toFsFields({categories:cats,updatedAt:Date.now(),updatedBy:_acctUser().by})})});
    if(!r.ok){const e=await r.json().catch(()=>({}));throw new Error((e.error&&e.error.message)||('HTTP '+r.status));}
    _acctLog('Accounts category added',name);
  }catch(e){showToast('Category kept for this entry, but the list could not be saved: '+e.message,true);}
}
function _acctDateField(id,val){return `<div class="field"><label>Date</label><input id="${id}" type="date" value="${_acctEsc(val||_acctToday())}" max="${_acctToday()}"></div>`;}

window.acctForm=function(type,pre){
  pre=pre||{};
  if(!_acctCanEntry())return;
  if(type==='adjust'&&!_acctCanAdmin())return;
  if(_acctOutRefuse(pre.vendorId))return;
  // EDIT: the same form, filled from the entry (window.acctEditEntry).
  const ed=pre.edit?_acctById(pre.edit):null;
  if(pre.edit){const why=_acctEditBlock(ed);if(why){showToast(why,true);return;}if(ed.type!==type)return;pre=Object.assign(_acctEditPre(ed),pre);}
  _acctEditId=ed?ed._id:null;
  // a photo attached in a cancelled form must never ride into this one
  delete window._acctPhoto['f-photo'];
  if(type==='purchase')return _acctPurchaseForm(pre);
  const T=ACCT_TYPES[type];if(!T)return;
  let body='';
  const floats=_acctFloatsFor(ed&&ed.floatId);
  if(type==='payment'){
    const v=_acctVendor(pre.vendorId);const bal=v?_acctVendorBalance(v._id):0;
    body=`<div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Vendor *</label><select id="f-vendor" onchange="window.acctPayVendorChanged(this.value)">${_acctVendorOptions(pre.vendorId)}</select><div id="f-vendor-bal" style="font-size:13px;color:var(--muted);margin-top:4px">${v?`Owed: <b>${_acctPKR(bal)}</b>${_acctVendorAging(v._id).overdue?` · <span style="color:var(--accent-urgent)">${_acctPKR(_acctVendorAging(v._id).overdue)} overdue</span>`:''}`:''}</div>${_acctOutFormHint()}</div>
      <div class="field"><label>Amount (₨) *</label><input id="f-amount" type="number" inputmode="numeric" min="1" value="${bal>0?bal:''}" placeholder="0" autofocus></div>
      ${_acctDateField('f-date')}
      <div class="field" style="grid-column:1/-1"><label>Paid from *</label>${_acctAccountChips('f-acc','cash',[ACCT_OTHER])}<div id="f-acc-hint" style="font-size:13px;color:var(--muted);margin-top:4px;display:none">Other: the vendor's balance drops, but no Cash or bank movement is recorded — say how it was settled in the note.</div></div>
      <div class="field"><label>Ref (invoice / transfer no.)</label><input id="f-ref" placeholder="optional"></div>
      <div class="field"><label>Note</label><input id="f-note" placeholder="optional"></div>
      <div class="field" style="grid-column:1/-1" id="f-proof-wrap" style="display:none"><label>Payment proof (required for a bank payment)</label>${_acctPhotoField('f-photo','Attach transfer screenshot / receipt')}</div>
    </div>`;
  }else if(type==='cash_in'){
    const owner=session.role!=='store';
    body=`<div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Into *</label>${_acctAccountChips('f-acc','cash')}</div>
      <div class="field" style="grid-column:1/-1"><label>Arrived as *</label><div class="acct-chips" id="f-via-chips"><button type="button" class="acct-chipbtn on" data-v="cash" onclick="window.acctChip('f-via','cash')">Physical cash</button>${ACCT_BANKS.map(a=>`<button type="button" class="acct-chipbtn" data-v="${a.key}" onclick="window.acctChip('f-via','${a.key}')">${_acctEsc(a.short)} transfer</button>`).join('')}<input type="hidden" id="f-via" value="cash"></div></div>
      <div class="field"><label>Amount (₨) *</label><input id="f-amount" type="number" inputmode="numeric" min="1" placeholder="0" autofocus></div>
      ${_acctDateField('f-date')}
      <div class="field"><label>From whom</label><input id="f-person" placeholder="e.g. Afnan" value="${owner?_acctEsc(session.name):''}"></div>
      <div class="field"><label>Ref (transfer no.)</label><input id="f-ref" placeholder="optional"></div>
      <div class="field" style="grid-column:1/-1"><label>Note</label><input id="f-note" placeholder="optional"></div>
      <div class="field" style="grid-column:1/-1">${_acctPhotoField('f-photo','Attach transfer screenshot (optional)')}</div>
      ${owner?`<div style="grid-column:1/-1;font-size:13px;color:var(--muted);background:var(--surface-2);border-radius:8px;padding:8px 10px">Recorded by an owner, so it stays <b>pending</b> until Raees confirms he received it. It does not count toward the balance until then.</div>`:''}
    </div>`;
  }else if(type==='transfer'){
    body=`<div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>From *</label>${_acctAccountChips('f-acc','mcb')}</div>
      <div class="field" style="grid-column:1/-1"><label>To *</label>${_acctAccountChips('f-to','cash')}</div>
      <div class="field"><label>Amount (₨) *</label><input id="f-amount" type="number" inputmode="numeric" min="1" placeholder="0" autofocus></div>
      ${_acctDateField('f-date')}
      <div class="field" style="grid-column:1/-1"><label>Note</label><input id="f-note" placeholder="e.g. ATM withdrawal for the drawer"></div>
    </div>`;
  }else if(type==='float_out'){
    const runners=_acctRunners();
    body=`<div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Given to *</label><input id="f-person" list="acct-runners" placeholder="Name — pick a runner or type a new one" value="${_acctEsc(pre.person||(runners.length===1?runners[0]:''))}" autofocus><datalist id="acct-runners">${runners.map(r=>`<option value="${_acctEsc(r)}">`).join('')}</datalist></div>
      <div class="field"><label>Amount (₨) *</label><input id="f-amount" type="number" inputmode="numeric" min="1" placeholder="0"></div>
      ${_acctDateField('f-date')}
      <div class="field" style="grid-column:1/-1"><label>From *</label>${_acctAccountChips('f-acc','cash')}</div>
      <div class="field"><label>Category *</label><select id="f-cat" onchange="window.acctCatChange(this)">${_acctCatOptions(pre.category||'','— what is the runner sent for? —')}</select></div>
      <div class="field"><label>What for</label><input id="f-note" placeholder="e.g. thread + packing from Shershah"></div>
      <div style="grid-column:1/-1;font-size:13px;color:var(--muted);background:var(--surface-2);border-radius:8px;padding:8px 10px">When the bills come back, record each as a <b>Purchase</b> paid <b>from this float</b> — it starts in this category; then record the <b>change back</b>. The float closes itself when it is fully accounted for.</div>
    </div>`;
  }else if(type==='float_in'){
    if(!floats.length){_acctEditId=null;showToast('No open floats.',true);return;}
    const curF=(pre.floatId&&floats.find(f=>f.id===pre.floatId))||floats[0];
    body=`<div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Which float *</label><select id="f-float" onchange="window.acctFloatPick(this.value)">${floats.map(f=>`<option value="${f.id}"${curF.id===f.id?' selected':''}>${_acctEsc(f.person)} · ${_acctDateLabel(f.date)} · ${_acctPKR(f.left)} left</option>`).join('')}</select></div>
      <div class="field"><label>Change returned (₨) *</label><input id="f-amount" type="number" inputmode="numeric" min="1" value="${curF.left}" autofocus></div>
      ${_acctDateField('f-date')}
      <div class="field" style="grid-column:1/-1"><label>Into *</label>${_acctAccountChips('f-acc','cash')}</div>
      <div class="field" style="grid-column:1/-1"><label>Note</label><input id="f-note" placeholder="optional"></div>
    </div>`;
  }else if(type==='runner_pay'){
    const owedAll=Object.values(_acctRunnerOwed()).filter(r=>r.owed>0).sort((a,b)=>b.owed-a.owed);
    if(!owedAll.length){_acctEditId=null;showToast('No runner is owed anything — every bill fits its float.',true);return;}
    const cur=owedAll.find(r=>r.key===_acctRunnerKey(pre.person))||owedAll[0];
    body=`<div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Runner *</label><select id="f-person" onchange="window.acctRunnerPayPick(this.value)">${owedAll.map(r=>`<option value="${_acctEsc(r.name)}"${r.key===cur.key?' selected':''}>${_acctEsc(r.name)} · owed ${_acctPKR(r.owed)}</option>`).join('')}</select><div id="f-owed" style="font-size:13px;color:var(--muted);margin-top:4px">Spent ${_acctPKR(cur.over)} over the float${cur.paid?`, ${_acctPKR(cur.paid)} already settled`:''} — <b>${_acctPKR(cur.owed)}</b> still owed.</div></div>
      <div class="field"><label>Amount (₨) *</label><input id="f-amount" type="number" inputmode="numeric" min="1" value="${cur.owed}" placeholder="0" autofocus></div>
      ${_acctDateField('f-date')}
      <div class="field" style="grid-column:1/-1"><label>Paid from *</label>${_acctAccountChips('f-acc','cash',[ACCT_OTHER])}<div id="f-acc-hint" style="font-size:13px;color:var(--muted);margin-top:4px;display:none">Other: what the runner is owed drops, but no Cash or bank movement is recorded — say how it was settled in the note.</div></div>
      <div class="field"><label>Ref</label><input id="f-ref" placeholder="optional"></div>
      <div class="field"><label>Note</label><input id="f-note" placeholder="optional"></div>
      <div class="field" style="grid-column:1/-1" id="f-proof-wrap" style="display:none"><label>Payment proof (required for a bank payment)</label>${_acctPhotoField('f-photo','Attach transfer screenshot / receipt')}</div>
    </div>`;
  }else if(type==='adjust'){
    body=`<div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Account *</label>${_acctAccountChips('f-acc','cash')}</div>
      <div class="field"><label>Amount (₨, negative to reduce) *</label><input id="f-amount" type="number" inputmode="numeric" placeholder="e.g. -200" autofocus></div>
      ${_acctDateField('f-date')}
      <div class="field" style="grid-column:1/-1"><label>Reason *</label><input id="f-note" placeholder="Why the book is being corrected"></div>
      <div style="grid-column:1/-1;font-size:13px;color:var(--accent-urgent)">Adjustments are always flagged for review and are visible to everyone who can see the ledger.</div>
    </div>`;
  }
  _acctModal(ed?'Edit · '+_acctEsc(T.label):T.verb,(ed?_acctEditBanner(ed):'')+body,`<button class="btn-outline" onclick="${ed?`window.acctOpenEntry('${ed._id}')`:'window.acctModalClose()'}">Cancel</button><button class="btn-primary" style="width:auto;margin:0;padding:10px 18px" id="f-submit" onclick="window.acctSubmit('${type}')">${ed?'Save changes':'Record'}</button>`,{sticky:true,edit:!!ed});
  if(type==='payment'||type==='runner_pay')window.acctChip('f-acc','cash');
  if(ed)_acctFillEdit(ed);
};
window.acctRunnerPayPick=function(name){
  const r=_acctRunnerOwed()[_acctRunnerKey(name)];const el=document.getElementById('f-owed');const a=document.getElementById('f-amount');
  if(!r){if(el)el.textContent='';return;}
  if(el)el.innerHTML=`Spent ${_acctPKR(r.over)} over the float${r.paid?`, ${_acctPKR(r.paid)} already settled`:''} — <b>${_acctPKR(r.owed)}</b> still owed.`;
  if(a&&!_acctEditId)a.value=r.owed;
};
window.acctPayVendorChanged=function(v){
  if(v==='__new__'){window.acctVendorWizard(null,null,{then:id=>window.acctForm('payment',{vendorId:id})});return;}
  const el=document.getElementById('f-vendor-bal');const a=document.getElementById('f-amount');
  if(!v){if(el)el.textContent='';return;}
  const bal=_acctVendorBalance(v),ag=_acctVendorAging(v);
  if(el)el.innerHTML=`Owed: <b>${_acctPKR(bal)}</b>${ag.overdue?` · <span style="color:var(--accent-urgent)">${_acctPKR(ag.overdue)} overdue</span>`:''}`;
  if(a&&bal>0&&!_acctEditId)a.value=bal;
};
window.acctFloatPick=function(id){const f=_acctFloatsFor(_acctEditFloat()).find(x=>x.id===id);const a=document.getElementById('f-amount');if(f&&a&&!_acctEditId)a.value=f.left;};

window.acctSubmit=async function(type){
  const g=id=>{const el=document.getElementById(id);return el?el.value:'';};
  const amount=parseInt(g('f-amount'));
  const btn=document.getElementById('f-submit');
  // editing: the same checks, then _acctFinishEdit instead of a new entry
  const ed=_acctEditId?_acctById(_acctEditId):null;
  if(_acctEditId&&(!ed||ed.type!==type)){showToast('That entry is no longer open for editing — close and try again.',true);return;}
  const e=_acctBase(type);
  e.date=g('f-date')||_acctToday();e.note=(g('f-note')||'').trim();e.ref=(g('f-ref')||'').trim();e.photo=window._acctPhoto['f-photo']||null;
  if(type!=='adjust'&&(!amount||amount<=0)){showToast('Enter an amount.',true);return;}
  if(type==='adjust'&&(isNaN(amount)||amount===0)){showToast('Enter a non-zero amount.',true);return;}
  e.amount=amount;
  if(type==='payment'){
    const v=_acctVendor(g('f-vendor'));if(!v){showToast('Pick a vendor.',true);return;}
    e.vendorId=v._id;e.vendorName=v.name;e.account=g('f-acc')||'cash';
    if(!_acctIsMoney(e.account)&&e.account!==ACCT_OTHER.key){showToast('Pick where it was paid from.',true);return;}
    if(_acctNeedsProof(e.account)&&!e.photo){showToast(`Attach the transfer proof for this ${_acctAccountLabel(e.account)} payment.`,true);return;}
    // settled outside the books: the note is the only record of HOW
    if(e.account===ACCT_OTHER.key&&!e.note){showToast('Say in the note how this was settled — nothing else records it.',true);return;}
    const bal=_acctVendorBalance(v._id);
    if(amount>bal&&!confirm(`${v.name} is owed ${_acctPKR(bal)} but you are paying ${_acctPKR(amount)} — the difference becomes an advance on their account. Continue?`))return;
  }else if(type==='cash_in'){
    e.account=g('f-acc')||'cash';e.via=g('f-via')||'cash';e.person=(g('f-person')||'').trim();
    if(!_acctIsMoney(e.account)){showToast('Pick which account it went into.',true);return;}
    if(e.via!=='cash'&&!_acctIsBank(e.via))e.via='cash';
    if(session.role!=='store')e.status='pending';
  }else if(type==='transfer'){
    e.account=g('f-acc');e.toAccount=g('f-to');
    if(!_acctIsMoney(e.account)||!_acctIsMoney(e.toAccount)||e.account===e.toAccount){showToast('From and To must be different accounts.',true);return;}
  }else if(type==='float_out'){
    e.person=(g('f-person')||'').trim();e.account=g('f-acc')||'cash';e.category=(g('f-cat')||'').trim();
    if(!e.person){showToast('Who is taking the float?',true);return;}
    if(!e.category||e.category===_ACCT_NEW_CAT){showToast('Pick a category — what is the runner sent for?',true);return;}
    const b=_acctBalances();
    if(ed){
      // bills and change already on this float (the float itself is left out
      // of the balances while it is being edited, so its slot holds only them)
      const f=b.floats[ed._id];const used=f?f.used+f.back:0;
      if(used&&_acctRunnerKey(e.person)!==_acctRunnerKey(ed.person)){showToast(`Bills or change are recorded against this float under ${ed.person} — it cannot move to someone else. Void those first, or ask Afnan or Ammar.`,true);return;}
      if(used>amount&&!confirm(`${_acctPKR(used)} is already accounted for on this float (bills and change back). At ${_acctPKR(amount)} the extra ${_acctPKR(used-amount)} becomes owed to ${e.person}. Save anyway?`))return;
    }
    if(amount>b[e.account]&&!confirm(`${_acctAccountLabel(e.account)} shows only ${_acctPKR(b[e.account])}. Record anyway?`))return;
  }else if(type==='float_in'){
    const f=_acctFloatsFor(ed&&ed.floatId).find(x=>x.id===g('f-float'));if(!f){showToast('Pick a float.',true);return;}
    if(amount>f.left){showToast(`Only ${_acctPKR(f.left)} is outstanding on that float.`,true);return;}
    e.floatId=f.id;e.person=f.person;e.account=g('f-acc')||'cash';
  }else if(type==='runner_pay'){
    e.person=(g('f-person')||'').trim();e.account=g('f-acc')||'cash';
    const owed=_acctRunnerOwedTo(e.person);
    if(!e.person||!owed){showToast('Pick a runner who is owed something.',true);return;}
    if(!_acctIsMoney(e.account)&&e.account!==ACCT_OTHER.key){showToast('Pick where it was paid from.',true);return;}
    if(_acctNeedsProof(e.account)&&!e.photo){showToast(`Attach the transfer proof for this ${_acctAccountLabel(e.account)} payment.`,true);return;}
    if(e.account===ACCT_OTHER.key&&!e.note){showToast('Say in the note how this was settled — nothing else records it.',true);return;}
    // never over-settle: a runner is owed exactly the excess, no more
    if(amount>owed){showToast(`${e.person} is owed only ${_acctPKR(owed)}.`,true);return;}
  }else if(type==='adjust'){
    e.account=g('f-acc')||'cash';if(!_acctIsMoney(e.account)){showToast('Pick the account to adjust.',true);return;}if(!e.note){showToast('A reason is required.',true);return;}
  }
  // more than the account holds is asked, never refused (a float asks above)
  const out=type==='adjust'?-amount:(['payment','transfer','runner_pay'].includes(type)?amount:0);
  if(out>0&&_acctIsMoney(e.account)){
    const have=_acctBalances()[e.account]||0;
    if(out>have&&!confirm(`${_acctAccountLabel(e.account)} shows only ${_acctPKR(have)}. This takes out ${_acctPKR(out)} and leaves it below zero. Record anyway?`))return;
  }
  if(ed)return _acctFinishEdit(ed,e);
  if(btn){btn.disabled=true;btn.textContent='Saving…';}
  const row=await _acctWrite(e);
  if(row){
    delete window._acctPhoto['f-photo'];
    showToast(row.status==='pending'?'Recorded — pending Raees\'s confirmation':`${_acctPKR(Math.abs(amount))} recorded ✓`);
    window.acctModalClose();_acctRerender();
  }else if(btn){btn.disabled=false;btn.textContent='Record';}
};

/* ── PURCHASE FORM (lines with rates → inventory) ── */
// A purchase is one of two things (Afnan, 23 Sept 2026: "the logic is wrong
// … if its not a inventory, like its maintenance work for paint job, how
// will we record them as they have nothing to do with inventory"):
//   stock   — lines with a quantity and a rate; a store item posts to inventory
//   expense — work or a service: what was done and what it cost, nothing else
// Both are `type:'purchase'` on the ledger (one uniform log); an expense is
// stored as one description line at qty 1 with `expense:true`, so every
// reader — the statement, aging, the Excel sheets — needs no second shape.
const ACCT_PURCHASE_KINDS=[
  {key:'stock',  label:'Stock purchase',   sub:'items with a quantity and a rate'},
  {key:'expense',label:'Expense / service',sub:'work, repairs, transport — no inventory'}
];
function _acctPurchaseKindFor(v){return v&&(v.kind==='service'||v.kind==='utility')?'expense':'stock';}
function _acctKindChips(sel,stockOnly){
  return `<div class="acct-chips" id="f-kind-chips">${ACCT_PURCHASE_KINDS.filter(k=>!stockOnly||k.key==='stock').map(k=>`<button type="button" class="acct-chipbtn${sel===k.key?' on':''}" data-v="${k.key}" onclick="window.acctPurchaseKind('${k.key}')">${k.label}<small>${k.sub}</small></button>`).join('')}<input type="hidden" id="f-kind" value="${_acctEsc(sel)}"></div>`;
}
window.acctPurchaseKind=function(k){
  if(!ACCT_PURCHASE_KINDS.some(x=>x.key===k))k='stock';
  if(k==='expense'&&_acctFormLines.some(l=>l.locked)){showToast('This purchase put sized items into inventory — it stays a stock purchase.',true);k='stock';}
  const h=document.getElementById('f-kind');if(h)h.value=k;
  document.querySelectorAll('#f-kind-chips .acct-chipbtn').forEach(b=>b.classList.toggle('on',b.dataset.v===k));
  const st=document.getElementById('acct-stock-wrap'),ex=document.getElementById('acct-expense-wrap');
  if(st)st.style.display=k==='stock'?'':'none';
  if(ex)ex.style.display=k==='expense'?'':'none';
  _acctTotalPaint();
  if(k==='expense')setTimeout(()=>document.getElementById('f-exp-desc')?.focus(),20);
};
// The stored lines, back in the form's shape. A SIZED line that has already
// gone into inventory is LOCKED (item, sizes and quantity): the store log
// has no per-size history to reconcile against, so its sizes are corrected
// on the Store side. A flat line stays editable — the sync posts only the
// difference.
function _acctEditLines(e){
  // Posted means it really went in: stockPosted true, or rows in the log for
  // an entry whose error does not name this item (a sized line whose post
  // FAILED stays editable, so its sizes can be typed and posted).
  const err=String(e.stockError||'');
  const posted=e.stockPosted===true||!!(e.stockTx&&e.stockTx.length);
  const items=typeof allItems!=='undefined'?allItems:[];
  return (e.lines||[]).map(l=>{
    const item=l.itemCode?items.find(x=>x.code===l.itemCode):null;
    const sized=!!(l.sizes&&Object.keys(l.sizes).length)||!!(item&&item.sizeSpecific);
    let sizes=null;
    if(sized){sizes={};for(const k of Object.keys((item&&item.sizes)||{}))sizes[k]='';for(const [k,v] of Object.entries(l.sizes||{}))sizes[k]=String(v);}
    const locked=!!(posted&&l.itemCode&&sized&&!(e.stockPosted!==true&&err.includes(l.itemCode+':')));
    return {itemCode:l.itemCode||'',desc:l.desc||'',qty:String(l.qty==null?'':l.qty),unit:l.unit||'',rate:String(l.rate==null?'':l.rate),sizes,sizeSpecific:sized,locked,
      hint:locked?'In inventory by size — its sizes are corrected on the Store side.':(posted&&l.itemCode?'In inventory — a changed quantity posts only the difference.':'')};
  });
}
function _acctPurchaseForm(pre){
  const v=_acctVendor(pre.vendorId);
  const ed=_acctEditId?_acctById(_acctEditId):null;
  _acctFormLines=ed&&!ed.expense?_acctEditLines(ed):[];
  const stockOnly=_acctFormLines.some(l=>l.locked);
  const floats=_acctFloatsFor(ed&&ed.floatId);
  const defSource=pre.source||(v&&v.terms&&['credit','monthly','weekly'].includes(v.terms.mode)?'credit':'cash');
  // Paid via: every money account (the chip builder draws ACCT_ACCOUNTS with
  // their balances), then On credit and any open floats as extra chips.
  const srcExtra=[{key:'credit',label:'On credit',sub:'adds to what they are owed'}].concat(floats.map(f=>({key:'float:'+f.id,label:'Float · '+f.person,sub:_acctPKR(f.left)+' left'})));
  const kind=pre.kind||_acctPurchaseKindFor(v);
  const cat=pre.category||(v&&v.kind==='utility'?'Utilities':(v&&v.kind==='service'?'Maintenance & repairs':'Store purchase'));
  // Does it have a vendor? A vendor picked (or the form opened from a
  // vendor's page) says yes; otherwise the category's own default decides
  // (ACCT_VENDOR_CATS), and the chips let either answer be changed.
  const hasV=pre.hasVendor!=null?!!pre.hasVendor:(v?true:_acctCatHasVendor(cat));
  const payees=_acctPayees();
  const body=`<div oninput="window.storeTwinClear&&window.storeTwinClear()"><div class="form-grid">
    <div class="field" style="grid-column:1/-1"><label>Does it have a vendor? *</label><div class="acct-chips" id="f-hasv-chips"><button type="button" class="acct-chipbtn${hasV?' on':''}" data-v="yes" onclick="window.acctPurchaseHasVendor(true)">Yes — a vendor account<small>store purchase, a regular supplier</small></button><button type="button" class="acct-chipbtn${hasV?'':' on'}" data-v="no" onclick="window.acctPurchaseHasVendor(false)">No — just a bill<small>repairs, wages, fuel, stationery…</small></button><input type="hidden" id="f-hasv" value="${hasV?'yes':'no'}"></div></div>
    <div class="field" style="grid-column:1/-1${hasV?'':';display:none'}" id="f-vendor-wrap"><label>Vendor *</label><select id="f-vendor" onchange="window.acctPurchaseVendorChanged(this.value)">${_acctVendorOptions(pre.vendorId)}</select><div id="f-vendor-hint" style="font-size:13px;color:var(--muted);margin-top:4px">${v?_acctEsc(_acctTermsLabel(v))+(_acctVendorBalance(v._id)?' · owed '+_acctPKR(_acctVendorBalance(v._id)):''):''}</div>${_acctOutFormHint()}</div>
    <div class="field" style="grid-column:1/-1${hasV?';display:none':''}" id="f-payee-wrap"><label>Paid to *</label><input id="f-payee" list="acct-payees" placeholder="Who was paid — e.g. Ali electrician, PSO pump" value="${_acctEsc(pre.payee||'')}"><datalist id="acct-payees">${payees.map(n=>`<option value="${_acctEsc(n)}">`).join('')}</datalist><div style="font-size:13px;color:var(--muted);margin-top:4px">No vendor account — nothing goes on credit, and the bill photo is <b>required above ${_acctPKR(ACCT_NOVENDOR_PHOTO_ABOVE)}</b>.</div></div>
    ${_acctDateField('f-date')}
    <div class="field"><label>Bill / invoice no.</label><input id="f-ref" placeholder="optional"></div>
    <div class="field"><label>Category</label><select id="f-cat" onchange="window.acctCatChange(this);window.acctPurchaseCatChanged()">${_acctCatOptions(cat)}</select></div>
    <div class="field"><label>Note</label><input id="f-note" placeholder="optional"></div>
    <div class="field" style="grid-column:1/-1"><label>What is this? *</label>${_acctKindChips(stockOnly?'stock':kind,stockOnly)}</div>
  </div>
  <div id="acct-expense-wrap" class="form-grid" style="${kind==='expense'?'':'display:none'}">
    <div class="field" style="grid-column:1/-1"><label>What was done *</label><input id="f-exp-desc" placeholder="e.g. paint job for the studio" value="${_acctEsc(pre.desc||'')}"></div>
    <div class="field"><label>Amount (₨) *</label><input id="f-exp-amount" type="number" inputmode="numeric" min="1" step="1" placeholder="0" value="${_acctEsc(pre.amount||'')}" oninput="_acctTotalPaint()"></div>
    <div class="field" style="align-self:end;font-size:13px;color:var(--muted)">Nothing goes into inventory — this is money spent on work or a service.</div>
  </div>
  <div id="acct-stock-wrap" style="${kind==='stock'?'':'display:none'}">
  <div class="acct-lines-head"><span>Lines · pick a store item to post it into inventory, or type a description</span><span style="display:flex;gap:6px;flex-shrink:0">${typeof _renderRcvNewForm==='function'&&!ed?'<button type="button" class="btn-outline" style="padding:4px 10px;font-size:12px" onclick="window.acctNewItem()">+ New item</button>':''}<button type="button" class="btn-outline" style="padding:4px 10px;font-size:12px" onclick="window.acctLineAdd()">+ Line</button></span></div>
  <datalist id="acct-items-dl">${(typeof allItems!=='undefined'?allItems:[]).map(i=>`<option value="${_acctEsc(i.code)}">${_acctEsc(i.name)}${i.unit?' ('+_acctEsc(i.unit)+')':''}</option>`).join('')}</datalist>
  <div id="acct-lines"></div>
  <div id="acct-newitem"></div>
  </div>
  <div class="acct-total"><span>Total</span><b id="f-total">₨0</b></div>
  <div class="form-grid" style="margin-top:12px">
    <div class="field" style="grid-column:1/-1"><label>Paid via *</label>${_acctAccountChips('f-source',defSource,srcExtra)}</div>
    <div class="field" style="grid-column:1/-1" id="f-src-hint" style="font-size:13px"></div>
    <div class="field" style="grid-column:1/-1"><label>Receipt / bill photo <span id="f-photo-req" style="font-weight:400"></span></label>${_acctPhotoField('f-photo','Attach the bill')}</div>
  </div></div><div id="acct-twin"></div>`;
  _acctModal(ed?'Edit · Purchase':'Record purchase',(ed?_acctEditBanner(ed):'')+body,`<button class="btn-outline" onclick="${ed?`window.acctOpenEntry('${ed._id}')`:'window.acctModalClose()'}">Cancel</button><button class="btn-primary" style="width:auto;margin:0;padding:10px 18px" id="f-submit" onclick="window.acctSubmitPurchase()">${ed?'Save changes':'Record purchase'}</button>`,{sticky:true,width:720,edit:!!ed});
  // The chip builder paints a balance only for a money account; credit and float chips have no balance key.
  if(_acctFormLines.length)_acctLinesRender();else window.acctLineAdd();
  window.acctPurchaseHasVendor(hasV);
  if(ed)_acctFillEdit(ed);
}
// Everyone a vendor-less bill was paid to, most recent first — the
// datalist behind "Paid to", derived from the entries like the runner list.
function _acctPayees(){
  const out=[];const seen=new Set();
  for(const e of (acctEntries||[])){if(!e||e.status==='void'||!e.payee)continue;const k=String(e.payee).trim().toLowerCase();if(!k||seen.has(k))continue;seen.add(k);out.push(String(e.payee).trim());}
  return out;
}
// The vendor / no-vendor switch on the purchase form. With no vendor the
// vendor select hides and "Paid to" shows; "On credit" disappears from
// Paid via (nobody to owe) and a credit pick falls back to Cash.
window.acctPurchaseHasVendor=function(yes){
  yes=!!yes;
  const h=document.getElementById('f-hasv');if(h)h.value=yes?'yes':'no';
  document.querySelectorAll('#f-hasv-chips .acct-chipbtn').forEach(b=>b.classList.toggle('on',(b.dataset.v==='yes')===yes));
  const vw=document.getElementById('f-vendor-wrap'),pw=document.getElementById('f-payee-wrap');
  if(vw)vw.style.display=yes?'':'none';
  if(pw)pw.style.display=yes?'none':'';
  const credit=document.querySelector('#f-source-chips .acct-chipbtn[data-v="credit"]');
  if(credit)credit.style.display=yes?'':'none';
  const src=document.getElementById('f-source');
  if(!yes&&src&&src.value==='credit')window.acctChip('f-source','cash');   // repaints the hint itself
  else window.acctPurchaseSourceChanged();
};
// The category decides the DEFAULT answer; a vendor already picked keeps it.
window.acctPurchaseCatChanged=function(){
  const c=document.getElementById('f-cat');if(!c||c.value===_ACCT_NEW_CAT)return;
  const v=document.getElementById('f-vendor');
  if(v&&v.value&&v.value!=='__new__')return;
  window.acctPurchaseHasVendor(_acctCatHasVendor(c.value));
};
window.acctPurchaseVendorChanged=function(v){
  if(v==='__new__'){window.acctVendorWizard(null,null,{then:id=>window.acctForm('purchase',{vendorId:id})});return;}
  const vd=_acctVendor(v);const el=document.getElementById('f-vendor-hint');
  if(el)el.innerHTML=vd?_acctEsc(_acctTermsLabel(vd))+(_acctVendorBalance(vd._id)?' · owed '+_acctPKR(_acctVendorBalance(vd._id)):''):'';
  // a new entry follows the vendor's terms and kind; a corrected one keeps
  // what was recorded — picking the right vendor must not quietly change
  // how it was paid
  if(!_acctEditId){
    if(vd&&vd.terms)window.acctChip('f-source',vd.terms.mode==='cash'?'cash':'credit');
    if(vd)window.acctPurchaseKind(_acctPurchaseKindFor(vd));
  }
  // refresh rate hints on existing lines
  _acctFormLines.forEach((l,i)=>window.acctLineItem(i,l.itemCode,true));
};
window.acctPurchaseSourceChanged=function(){
  const s=document.getElementById('f-source')?.value||'';const el=document.getElementById('f-src-hint');const req=document.getElementById('f-photo-req');
  const rr=_acctSettings().receiptRequiredAbove;
  if(el){
    if(s==='credit')el.innerHTML=`<span style="color:var(--accent-warning)">Goes on the vendor's account — pay it later from their page.</span>`;
    else if(s.startsWith('float:')){const f=_acctFloatsFor(_acctEditFloat()).find(x=>'float:'+x.id===s);el.innerHTML=f?`Paid out of <b>${_acctEsc(f.person)}</b>'s float (${_acctPKR(f.left)} still to account for)${f.category?` · started as <b>${_acctEsc(f.category)}</b>`:''}.`:'';
      // a bill paid from a float starts in the float's own category — the
      // purpose the runner was sent for — and the pick can still be changed
      const cat=document.getElementById('f-cat');
      if(f&&f.category&&cat&&_acctCategories().includes(f.category)){cat.value=f.category;cat.dataset.prev=f.category;}}
    else el.innerHTML='';
  }
  const noV=(document.getElementById('f-hasv')||{}).value==='no';
  if(req)req.textContent=noV?`(required above ${_acctPKR(ACCT_NOVENDOR_PHOTO_ABOVE)} — the bill is the only proof)`:(rr?`(needed above ${_acctPKR(rr)} or it is flagged for review)`:'');
};
// A new line starts at quantity 1: a service bill ("paint job for the
// studio") has no quantity of its own, so its amount goes in Rate and the
// line's total IS the amount. A store item's real quantity is typed over it.
function _acctNewLine(){return {itemCode:'',desc:'',qty:'1',unit:'',rate:'',sizes:null,sizeSpecific:false};}
window.acctLineAdd=function(){
  _acctFormLines.push(_acctNewLine());
  _acctLinesRender();
  const n=_acctFormLines.length-1;setTimeout(()=>document.getElementById('l-item-'+n)?.focus(),20);
};
window.acctLineRemove=function(i){if(_acctFormLines[i]&&_acctFormLines[i].locked)return;_acctFormLines.splice(i,1);if(!_acctFormLines.length)_acctFormLines.push(_acctNewLine());_acctLinesRender();};
// A bought item the store does not have yet: the small form of the Receive page, without a quantity. The item is created when the purchase is saved,
// with no stock; the purchase's own posting then adds it, so a new item and an old one take the same road.
window.acctNewItem=function(){
  const box=document.getElementById('acct-newitem');if(!box)return;
  box.innerHTML=_renderRcvNewForm()+`<div style="display:flex;gap:8px;margin:8px 0 4px"><button type="button" class="btn-outline" onclick="window.acctNewItemClose()">Cancel new item</button><button type="button" class="btn-primary" style="width:auto;margin:0;padding:10px 14px" onclick="window.acctNewItemAdd()">Add to this purchase</button></div>`;
  if(box.scrollIntoView)box.scrollIntoView({block:'nearest'});
};
window.acctNewItemClose=function(){const box=document.getElementById('acct-newitem');if(box)box.innerHTML='';};
window.acctNewItemAdd=function(){
  let item;try{item=_rcvNewItemFields();}catch(e){showToast(e.message||String(e),true);return;}
  if(_acctFormLines.some(l=>l.itemCode===item.code)){showToast('Code '+item.code+' is already on this purchase.',true);return;}
  const l=Object.assign(_acctNewLine(),{itemCode:item.code,desc:item.name,unit:item.unit,qty:'',sizeSpecific:item.sizeSpecific,newItem:item,hint:'New item. It is added to Inventory when you save this purchase.'});
  if(item.sizeSpecific)l.sizes=Object.fromEntries(Object.keys(item.sizes).map(z=>[z,'']));
  const blank=_acctFormLines.findIndex(x=>!x.itemCode&&!(x.desc||'').trim()&&!Number(x.rate));
  if(blank>=0)_acctFormLines[blank]=l;else _acctFormLines.push(l);
  window.acctNewItemClose();_acctLinesRender();
  const n=_acctFormLines.indexOf(l);setTimeout(()=>document.getElementById('l-qty-'+n)?.focus(),20);
};
// One line of the purchase form. Pure (no DOM), so the layout probe can
// render the REAL row — it used to hand-roll a copy with a shorter
// placeholder than the one shipped, and measured that instead.
function _acctLineHTML(l,i){
  return `<div class="acct-line" id="l-row-${i}">
    <input id="l-item-${i}" class="li" list="acct-items-dl" placeholder="Item code" value="${_acctEsc(l.itemCode)}" onchange="window.acctLineItem(${i},this.value)" title="Store item code — leave blank for anything that is not a store item"${l.locked||l.newItem?' readonly':''}>
    <input id="l-desc-${i}" class="ld" placeholder="What was bought — e.g. paint job for studio" value="${_acctEsc(l.desc)}" oninput="window.acctLineSet(${i},'desc',this.value)">
    <input id="l-qty-${i}" class="ln" type="number" inputmode="decimal" min="0" step="any" placeholder="Qty" value="${_acctEsc(l.qty)}" oninput="window.acctLineSet(${i},'qty',this.value)" ${l.sizeSpecific||l.locked?'readonly title="Sum of the sizes below"':''}>
    <input id="l-unit-${i}" class="lu" placeholder="unit" value="${_acctEsc(l.unit)}" oninput="window.acctLineSet(${i},'unit',this.value)"${l.newItem?' readonly':''}>
    <input id="l-rate-${i}" class="ln" type="number" inputmode="decimal" min="0" step="any" placeholder="Rate ₨" value="${_acctEsc(l.rate)}" oninput="window.acctLineSet(${i},'rate',this.value)">
    <span class="lt" id="l-tot-${i}">${_acctPKR((Number(l.qty)||0)*(Number(l.rate)||0))}</span>
    ${l.locked?'<span class="acct-x" aria-hidden="true"></span>':`<button type="button" class="acct-x" onclick="window.acctLineRemove(${i})" title="Remove line">×</button>`}
    <div class="acct-line-sub" id="l-sub-${i}">${_acctLineSubHTML(l,i)}</div>
  </div>`;
}
function _acctLinesRender(){
  const box=document.getElementById('acct-lines');if(!box)return;
  box.innerHTML=_acctFormLines.map(_acctLineHTML).join('');
  _acctTotalPaint();
}
function _acctLineSubHTML(l,i){
  let h='';
  if(l.sizeSpecific){h+=`<div class="acct-sizes">${Object.keys(l.sizes||{}).map(sz=>`<label>${_acctEsc(sz)}<input type="number" inputmode="numeric" min="0" value="${_acctEsc(l.sizes[sz]||'')}" placeholder="0" oninput="window.acctLineSize(${i},'${_acctEsc(sz)}',this.value)"${l.locked?' readonly':''}></label>`).join('')}</div>`;}
  if(l.hint)h+=`<div class="acct-line-hint">${l.hint}</div>`;
  return h;
}
window.acctLineItem=function(i,code,keep){
  const l=_acctFormLines[i];if(!l||l.locked)return;
  code=(code||'').trim().toUpperCase();
  const items=typeof allItems!=='undefined'?allItems:[];
  let item=items.find(x=>x.code===code);
  if(!item&&code){const m=items.filter(x=>x.code.startsWith(code)||(x.name||'').toUpperCase().includes(code));if(m.length===1)item=m[0];}
  // a refresh (keep) of a line whose item is not loaded leaves it alone —
  // clearing its code would read, to the stock sync, as the item removed
  if(keep&&!item&&l.itemCode)return;
  l.itemCode=item?item.code:'';
  if(item){
    if(!keep||!l.desc)l.desc=item.name;
    l.unit=item.unit||l.unit;
    l.sizeSpecific=!!item.sizeSpecific;
    l.sizes=item.sizeSpecific?Object.keys(item.sizes||{}).reduce((o,k)=>{o[k]=(l.sizes&&l.sizes[k])||'';return o;},{}):null;
    const vId=document.getElementById('f-vendor')?.value||'';
    const r=_acctLatestRate(item.code,vId);
    if(r){if(!keep||!l.rate)l.rate=r.rate;l.hint=`Last bought @ ${_acctRatePKR(r.rate)} on ${_acctDateLabel(r.date)}${r.vendorName?' from '+_acctEsc(r.vendorName):''}`;}
    else l.hint='First purchase of this item — the rate you enter becomes its rate card.';
    const stock=item.sizeSpecific?_acctQ(Object.values(item.sizes||{}).reduce((s,v)=>s+(Number(v)||0),0)):_acctQ(Number(item.balance)||0);
    l.hint+=` · in stock now: ${stock} ${_acctEsc(item.unit||'')}`;
  }else{
    if(code){l.hint=`<span style="color:var(--accent-warning)">“${_acctEsc(code)}” is not a store item — this line will not post to inventory.</span>`;}else l.hint='';
    l.sizeSpecific=false;l.sizes=null;
  }
  _acctLinesRender();
  if(!keep)setTimeout(()=>document.getElementById(item?'l-qty-'+i:'l-desc-'+i)?.focus(),20);
};
window.acctLineSet=function(i,k,v){const l=_acctFormLines[i];if(!l)return;l[k]=v;const t=document.getElementById('l-tot-'+i);if(t)t.textContent=_acctPKR((Number(l.qty)||0)*(Number(l.rate)||0));_acctTotalPaint();};
window.acctLineSize=function(i,sz,v){const l=_acctFormLines[i];if(!l||!l.sizes||l.locked)return;l.sizes[sz]=v;const sum=Object.values(l.sizes).reduce((s,x)=>s+(Number(x)||0),0);l.qty=sum||'';const q=document.getElementById('l-qty-'+i);if(q)q.value=l.qty;window.acctLineSet(i,'qty',l.qty);};
function _acctFormTotal(){
  const kind=document.getElementById('f-kind')?.value||'stock';
  if(kind==='expense')return Math.round(Number(document.getElementById('f-exp-amount')?.value)||0);
  return _acctFormLines.reduce((s,l)=>s+Math.round((Number(l.qty)||0)*(Number(l.rate)||0)),0);
}
function _acctTotalPaint(){const t=document.getElementById('f-total');if(t)t.textContent=_acctPKR(_acctFormTotal());}
// Purchases on the books whose goods are not in the stock log (yet), in the shape of its rows.
function _acctUnposted(rows){
  const inLog=new Set(rows.map(r=>r.acctEntryId+'|'+r.itemCode));
  return acctEntries.filter(e=>e.type==='purchase'&&e.status!=='void').flatMap(e=>ssTwinCands(e.lines).filter(c=>!inLog.has(e._id+'|'+c.itemCode))
    .map(c=>({type:'received',itemCode:c.itemCode,qty:c.qty,ts:e.ts,date:e.date,supplier:_acctVendorName(e),acctEntryId:e._id})));
}
window.acctSubmitPurchase=async function(ok){
  const g=id=>{const el=document.getElementById(id);return el?el.value:'';};
  const ed=_acctEditId?_acctById(_acctEditId):null;
  if(_acctEditId&&(!ed||ed.type!=='purchase')){showToast('That entry is no longer open for editing — close and try again.',true);return;}
  const hasV=g('f-hasv')!=='no';
  const v=hasV?_acctVendor(g('f-vendor')):null;
  if(hasV&&!v){showToast('Pick a vendor — or say it has none.',true);return;}
  const payee=hasV?'':(g('f-payee')||'').trim();
  if(!hasV&&!payee){showToast('Who was paid? Fill in Paid to.',true);return;}
  const kind=g('f-kind')||'stock';
  const lines=[];let expense=false;
  if(kind==='expense'){
    const desc=(g('f-exp-desc')||'').trim();const amt=Math.round(Number(g('f-exp-amount'))||0);
    if(!desc){showToast('Say what the work or service was.',true);return;}
    if(amt<=0){showToast('Enter the amount.',true);return;}
    lines.push({itemCode:'',desc,qty:1,unit:'',rate:amt,total:amt});expense=true;
  }else for(const [i,l] of _acctFormLines.entries()){
    const rate=Number(l.rate)||0;
    // A blank quantity beside an amount is a lump sum (a service bill):
    // the amount IS the total, so the quantity is one.
    const qty=String(l.qty==null?'':l.qty).trim()===''?(rate>0?1:0):(Number(l.qty)||0);
    let desc=(l.desc||l.itemCode||'').trim();
    if(!l.itemCode&&!desc){
      if(rate<=0)continue;                 // an untouched line
      // Never drop a line that carries an amount.
      showToast(`Line ${i+1} has an amount but no description — say what it was for (or switch to Expense / service).`,true);return;
    }
    if(qty<=0){showToast(`Enter a quantity for ${desc}.`,true);return;}
    if(rate<0){showToast('A rate cannot be negative.',true);return;}
    const line={itemCode:l.itemCode||'',desc,qty,unit:(l.unit||'').trim(),rate,total:Math.round(qty*rate)};
    if(l.sizeSpecific&&l.sizes){line.sizes={};for(const [k,x] of Object.entries(l.sizes)){if(Number(x))line.sizes[k]=Number(x);}}
    lines.push(line);
  }
  if(!lines.length){showToast('Add at least one line — or switch to Expense / service if nothing was bought for stock.',true);return;}
  // a sized line already in inventory must come back exactly as it was
  if(ed)for(const l of _acctEditLines(ed).filter(x=>x.locked)){
    const want=JSON.stringify(Object.fromEntries(Object.entries(l.sizes||{}).filter(([,v])=>Number(v)).map(([k,v])=>[k,Number(v)])));
    if(!lines.some(n=>n.itemCode===l.itemCode&&JSON.stringify(n.sizes||{})===want)){showToast(`${l.desc||l.itemCode} is in inventory by size — correct its sizes on the Store side.`,true);return;}
  }
  const amount=lines.reduce((s,l)=>s+l.total,0);
  if(amount<=0){showToast('The total is zero — enter each line\'s rate (or, for a service, its amount).',true);return;}
  const src=g('f-source')||'cash';
  const e=_acctBase('purchase');
  if(v){e.vendorId=v._id;e.vendorName=v.name;}else e.payee=payee;
  e.date=g('f-date')||_acctToday();e.ref=(g('f-ref')||'').trim();e.category=g('f-cat')||'';e.note=(g('f-note')||'').trim();e.photo=window._acctPhoto['f-photo']||null;e.lines=lines;e.amount=amount;
  if(expense)e.expense=true;
  // No vendor: the bill IS the record, so above the threshold it must be attached.
  if(!v&&amount>ACCT_NOVENDOR_PHOTO_ABOVE&&!e.photo){showToast(`Attach the bill photo — it is required above ${_acctPKR(ACCT_NOVENDOR_PHOTO_ABOVE)} when there is no vendor.`,true);return;}
  if(src==='credit'&&!v){showToast('Nothing can go on credit without a vendor — pay it from Cash, a bank or a float.',true);return;}
  const btn=document.getElementById('f-submit'),busy=t=>{if(btn){btn.disabled=!!t;btn.textContent=t||'Record purchase';}};
  // Did this already come in, by Receive or by an earlier purchase (one whose stock is not posted yet counts too)? Asked once, before any other question; a new item has nothing to match, and an edit posts only a difference.
  const fresh=new Set(_acctFormLines.filter(l=>l.newItem).map(l=>l.itemCode)),stock=lines.filter(l=>l.itemCode&&!fresh.has(l.itemCode));
  let unread=false;
  if(!ed&&stock.length&&typeof _storeRecentIn==='function'){
    const sig=ssTwinSig(stock);
    if(ok&&ok.sig===sig)e.twinReason=ok.reason;
    else{
      if(btn&&btn.disabled)return;
      busy('Checking…');
      let seen;try{seen=await _storeRecentIn();}finally{busy('');}
      if(btn&&btn.isConnected===false)return;   // the form was closed meanwhile: nothing is saved
      unread=!seen.read;
      const hits=ssTwins(seen.rows.concat(_acctUnposted(seen.rows)),stock,Date.now());
      if(hits.length){_storeTwinShow({box:'acct-twin',actions:()=>document.querySelector('#acct-modal .acct-modal-foot'),hits,door:'purchase',go:reason=>window.acctSubmitPurchase({reason,sig})});return;}
    }
  }
  if(src==='credit'){e.source='credit';e.account=null;
    const lim=v.terms&&parseInt(v.terms.creditLimit)||0;
    if(lim&&_acctVendorBalance(v._id)+amount>lim&&!confirm(`This takes ${v.name}'s balance to ${_acctPKR(_acctVendorBalance(v._id)+amount)}, over the ${_acctPKR(lim)} credit limit. Record anyway?`))return;
  }else if(src.startsWith('float:')){
    const f=_acctFloatsFor(ed&&ed.floatId).find(x=>'float:'+x.id===src);if(!f){showToast('That float is no longer open.',true);return;}
    // Over the float: the excess is owed to the runner until it is settled
    if(amount>f.left&&!confirm(`This bill (${_acctPKR(amount)}) is ${_acctPKR(amount-f.left)} more than the ${_acctPKR(f.left)} left on ${f.person}'s float. The extra will be owed to ${f.person} until it is settled. Record it?`))return;
    e.source='float';e.floatId=f.id;e.person=f.person;e.account=null;
  }else{
    if(!_acctIsMoney(src)){showToast('Pick how it was paid.',true);return;}
    e.source=src;e.account=src;
    const b=_acctBalances();if(amount>b[src]&&!confirm(`${_acctAccountLabel(src)} shows only ${_acctPKR(b[src])}. Record anyway?`))return;
  }
  if(ed)return _acctFinishEdit(ed,e);
  // Saved as "stock not in yet" and turned true when it is: a crash between the money and the stock leaves a purchase that says so (Retry), not one that says nothing. stockV 2: its log rows have fixed ids, so a Retry cannot post twice.
  if(lines.some(l=>l.itemCode)){e.stockPosted=false;e.stockV=2;}
  busy('Saving…');
  try{for(const l of _acctFormLines)if(l.newItem&&lines.some(x=>x.itemCode===l.itemCode)){await _storeAddEmptyItem(l.newItem);delete l.newItem;}}
  catch(x){busy('');showToast('The new item was not saved, so nothing was recorded. '+(x.message||x),true);return;}
  const row=await _acctWrite(e);
  if(!row){busy('');return;}
  delete window._acctPhoto['f-photo'];
  window.acctModalClose();
  showToast(`${_acctPKR(amount)} recorded ✓`+(lines.some(l=>l.itemCode)?' · posting stock…':'')+(unread?_STORE_UNCHECKED:''));
  _acctRerender();
  if(lines.some(l=>l.itemCode)){await _acctStockSync(row,{fresh:true});_acctRerender();if(row.stockPosted)showToast('Stock posted into inventory ✓');}
};

/* ════════════════════════ EDIT ════════════════════════
   Afnan, 26 Sept 2026: "raees has been using the accounts tab we made and he
   is insisting that he needs edit rights as well as there are multiple things
   that he needs to do and sometimes they do get wrong so lets make a edit
   logic". Until now the only correction was void-and-record-again, which
   breaks everything that points at an entry by id (a float's bills and change
   point at the float) and fills the ledger with struck-through rows.

   An edit is IN PLACE, and it is the RECORDING FORM filled from the entry —
   one definition of what a valid entry is, so every check a new entry gets
   (from ≠ to, a bank payment needs proof, never over-settle a runner, no credit without
   a vendor, the bill photo above ₨1,000…) applies to a changed one too. While
   the form is open _acctEditId leaves the entry out of every balance, so a
   payment that settled a vendor in full does not read that vendor as owing
   nothing.

   Raees edits HIS OWN posted entries in an OPEN month that no owner has yet
   reviewed. Every edit keeps a history on the entry (who, when, why, each
   field before → after) and sends the entry to the owners' review queue — the
   rules require both. Afnan and Ammar can edit any non-void entry in an open
   month this way; their raw "Edit (admin)" stays for everything else. The
   TYPE never changes — a payment recorded as a purchase is voided and
   recorded again. Mirror: firestore.rules acctOwnEdit(). */
const _ACCT_EDIT_FIELDS=['date','month','amount','vendorId','vendorName','payee','person','account','toAccount','via','source','floatId','category','ref','note','photo','lines','expense'];
const _ACCT_EDIT_META=['edits','editedAt','editedBy','needsReview','reviewFlags'];
const _ACCT_EDIT_TYPES=['purchase','payment','cash_in','transfer','float_out','float_in','runner_pay','adjust'];
// Why this person may not edit this entry through the form — or null.
function _acctEditBlock(e){
  if(!e)return 'Entry not found.';
  if(!_acctCanEntry())return 'You cannot change entries.';
  if(_acctOutFloats.has(e._id))return _ACCT_OUT_FLOAT;
  if(e.status==='void')return 'This entry is void — it stays on the record as it was.';
  if(!_ACCT_EDIT_TYPES.includes(e.type))return 'An opening balance is corrected by Afnan or Ammar.';
  if(e.legacyId)return 'Imported from the old cash ledger — ask Afnan or Ammar to correct it.';
  if(e.meterKey)return 'Generated from the daily log — correct the log, void this bill and generate it again.';
  const cl=_acctLastClose();
  if(_acctMonthClosed(e.month)||(cl&&String(e.month||'')<=cl.month))return _acctMonthLabel(e.month)+' is closed — ask Afnan or Ammar.';
  if(_acctIsSuper())return null;
  if(e.type==='adjust'&&!_acctCanAdmin())return 'Adjustments are corrected by an owner.';
  if(e.status==='pending')return 'This cash in is waiting for you to confirm it — confirm it, or void it.';
  if(e.by!==_acctUser().by)return `Entered by ${e.byName||e.by} — ask Afnan or Ammar to change it.`;
  if(e.reviewedAt)return 'An owner has reviewed this entry — ask Afnan or Ammar to change it.';
  return null;
}
// The float a bill or change-back is on, when that entry is the one being edited.
function _acctEditFloat(){const e=_acctEditId&&_acctById(_acctEditId);return e&&e.floatId||null;}
// The open floats, plus the float the edited entry is on even if it no longer
// counts as open — a bill that closed its float must still be able to name it.
function _acctFloatsFor(keepId){
  const open=_acctOpenFloats();
  if(!keepId||open.some(f=>f.id===keepId))return open;
  const f=_acctBalances().floats[keepId];
  return f?open.concat([Object.assign({},f,{left:f.out-f.used-f.back})]):open;
}
// The form's `pre` for an entry: what the forms already know how to take.
function _acctEditPre(e){
  const l0=(e.lines&&e.lines[0])||{};
  return {vendorId:e.vendorId||'',person:e.person||'',category:e.category||'',floatId:e.floatId||'',payee:e.payee||'',
    hasVendor:!!e.vendorId,kind:e.expense?'expense':'stock',
    source:e.source==='float'?'float:'+e.floatId:(e.source||'cash'),
    desc:e.expense?(l0.desc||''):'',amount:e.expense?String(Math.round(e.amount||0)):''};
}
function _acctEditBanner(e){
  const note=[
    e.saleRef?`It came from gate pass <b>${_acctEsc(e.saleRef)}</b> — the gate pass itself is not changed.`:'',
    e.type==='purchase'&&(e.lines||[]).some(l=>l.itemCode)&&e.stockPosted!==undefined?'A changed quantity posts only the <b>difference</b> into inventory.':''
  ].filter(Boolean).join(' ');
  return `<div class="acct-alert info" style="cursor:default;margin-bottom:10px">Changing a <b>${_acctEsc((ACCT_TYPES[e.type]||{}).label||e.type)}</b> of ${_acctPKR(e.amount)} from ${_acctDateLabel(e.date)}, entered by ${_acctEsc(e.byName||e.by)}. ${_acctIsSuper()?'':'The change is kept with the entry and goes to Afnan and Ammar for review. '}${note}</div>
    <div class="field" style="margin-bottom:12px"><label>Why is it being changed? *</label><input id="f-edit-reason" placeholder="e.g. typed 1,200 — the bill says 1,500" maxlength="200"></div>`;
}
function _acctPhotoPaint(id,url){
  const st=document.getElementById(id+'-st');if(!st)return;
  st.innerHTML=url?`<a href="${_acctEsc(url)}" target="_blank" rel="noopener" style="color:var(--accent-success);font-weight:700">✓ Attached — view</a> <button type="button" class="acct-link" onclick="window.acctClearPhoto('${id}')">remove</button>`:'';
}
// Puts the entry's own values into the rendered form. Runs AFTER the form's
// own defaults (a payment's amount = the balance, Cash picked) so it wins.
function _acctFillEdit(e){
  const set=(id,v)=>{const el=document.getElementById(id);if(el&&v!=null)el.value=v;};
  set('f-date',e.date);set('f-ref',e.ref||'');set('f-note',e.note||'');
  if(e.type!=='purchase')set('f-amount',String(Math.round(e.amount||0)));
  if(['cash_in','float_out'].includes(e.type))set('f-person',e.person||'');
  // a runner's select lists the spelling on their newest float; the entry may
  // carry another, so match by the case-folded key rather than the text
  if(e.type==='runner_pay'){const el=document.getElementById('f-person');const k=_acctRunnerKey(e.person);const o=el&&el.options?[...el.options].find(x=>_acctRunnerKey(x.value)===k):null;if(el)el.value=o?o.value:(e.person||'');}
  if(e.type==='float_in')set('f-float',e.floatId||'');
  if(e.type==='payment')set('f-vendor',e.vendorId||'');
  if(document.getElementById('f-acc')&&e.account)window.acctChip('f-acc',e.account);
  if(document.getElementById('f-to')&&e.toAccount)window.acctChip('f-to',e.toAccount);
  if(document.getElementById('f-via')&&e.via)window.acctChip('f-via',e.via);
  if(e.type==='purchase'){
    // the paid-via chip first: picking a float re-points the category at the
    // float's own, so the entry's category is put back after it
    window.acctChip('f-source',e.source==='float'?'float:'+e.floatId:(e.source||'cash'));
    const c=document.getElementById('f-cat');if(c&&e.category){c.value=e.category;c.dataset.prev=e.category;}
  }else if(e.type==='float_out'){const c=document.getElementById('f-cat');if(c&&e.category){c.value=e.category;c.dataset.prev=e.category;}}
  if(e.photo){window._acctPhoto['f-photo']=e.photo;_acctPhotoPaint('f-photo',e.photo);}
}
window.acctEditEntry=function(id){
  const e=_acctById(id);const why=_acctEditBlock(e);
  if(why){showToast(why,true);return;}
  window.acctForm(e.type,{edit:e._id});
};
// Pure: what an edit changes. `next` is the entry the form built; only the
// editable fields are read from it, and a field that is empty on both sides
// is not a change. Returns {fields,patch,before,after}. A patch value of
// undefined removes the field (payee, expense and via exist only when set).
const _ACCT_EDIT_OPTIONAL=['payee','expense','via'];
function _acctEditNorm(k,v){
  if(v===undefined||v===null||v==='')return null;
  if(k==='expense')return v?true:null;
  if(k==='amount')return Math.round(Number(v)||0);
  if(k==='lines')return (v||[]).map(l=>{const o={itemCode:l.itemCode||'',desc:l.desc||'',qty:Number(l.qty)||0,unit:l.unit||'',rate:Number(l.rate)||0,total:Math.round(Number(l.total)||0)};const sz=l.sizes&&typeof l.sizes==='object'?Object.entries(l.sizes).filter(([,x])=>Number(x)).map(([k,x])=>[k,Number(x)]).sort((p,q)=>p[0]<q[0]?-1:1):[];if(sz.length)o.sizes=Object.fromEntries(sz);return o;});
  return v;
}
function _acctEditDiff(old,next){
  const out={fields:[],patch:{},before:{},after:{}};
  for(const k of _ACCT_EDIT_FIELDS){
    if(k==='month'||k==='vendorName')continue;
    const a=_acctEditNorm(k,old[k]),b=_acctEditNorm(k,next[k]);
    if(JSON.stringify(a)===JSON.stringify(b))continue;
    out.fields.push(k);
    out.before[k]=a;out.after[k]=b;
    out.patch[k]=b===null?(_ACCT_EDIT_OPTIONAL.includes(k)?undefined:(['person','category','ref','note'].includes(k)?'':null)):(k==='lines'?next.lines:b);
  }
  if('date' in out.patch)out.patch.month=_acctMonthOf(out.patch.date);
  if('vendorId' in out.patch)out.patch.vendorName=out.patch.vendorId?((_acctVendor(out.patch.vendorId)||{}).name||''):'';
  return out;
}
// The write. Only the changed fields and the edit's own bookkeeping are sent
// (an updateMask), so nothing this tab did not change can be put back.
// Which entry forms carry which of these inputs. An edit keeps a stored value
// the form never showed (a gate-pass sale's 'Fabric sale' category, a ref set
// through the admin edit) instead of reading its absence as "cleared".
const _ACCT_FORM_HAS={ref:['payment','cash_in','runner_pay','purchase'],category:['purchase','float_out'],via:['cash_in']};
function _acctKeepUnshown(old,next){
  for(const[k,types]of Object.entries(_ACCT_FORM_HAS))if(!types.includes(old.type))next[k]=old[k];
  return next;
}
// Settled-with-runner money the books no longer explain, per runner: what has
// been paid to a runner beyond everything their floats ran over. `with` is
// the version of the entry being edited to count (the stored one is left out
// of _acctLive while its form is open).
function _acctRunnerExcess(withEntry){
  _acctEditPreview=withEntry||null;
  try{const out={};for(const r of Object.values(_acctRunnerOwed()))if(r.paid>r.over)out[r.key]={name:r.name,amt:r.paid-r.over};return out;}
  finally{_acctEditPreview=null;}
}
// An edit to a float, a bill on one, or change back can shrink what a runner
// was owed below what has ALREADY been handed to them — that money would then
// be accounted for nowhere. Refused, naming the runner; a new entry cannot
// reach this state, only an edit (or a void) can.
function _acctEditOverpaysRunner(old,next){
  if(!['float_out','float_in','purchase','runner_pay'].includes(old.type))return null;
  const cand=Object.assign({},old,next,{_id:old._id,status:old.status,month:_acctMonthOf(next.date||old.date)});
  const before=_acctRunnerExcess(old),after=_acctRunnerExcess(cand);
  for(const[k,v]of Object.entries(after)){const was=before[k]?before[k].amt:0;if(v.amt>was)return `${_acctPKR(v.amt-was)} has already been settled with ${v.name} for an over-spend this change would remove. Void that settlement first (or ask Afnan or Ammar), then edit.`;}
  return null;
}
async function _acctSaveEdit(old,next){
  const why=_acctEditBlock(old);if(why){showToast(why,true);return null;}
  if(_acctOutWrite(next))return null;
  _acctKeepUnshown(old,next);
  const over=_acctEditOverpaysRunner(old,next);if(over){showToast(over,true);return null;}
  if(_acctBusy){showToast('Please wait…',true);return null;}
  const reason=String((document.getElementById('f-edit-reason')||{}).value||'').trim();
  if(!reason){showToast('Say why it is being changed — it is kept with the entry.',true);document.getElementById('f-edit-reason')?.focus();return null;}
  if(!next.date||!/^\d{4}-\d{2}-\d{2}$/.test(next.date)){showToast('Enter a valid date.',true);return null;}
  if(next.date>_acctToday()){showToast('The date cannot be in the future.',true);return null;}
  const month=_acctMonthOf(next.date);const cl=_acctLastClose();
  if(_acctMonthClosed(month)||(cl&&month<=cl.month)){showToast(_acctMonthLabel(month)+' is closed — pick a date after the close.',true);return null;}
  const ch=_acctEditDiff(old,next);
  if(!ch.fields.length){showToast('Nothing changed.');return null;}
  const u=_acctUser();const sup=_acctIsSuper();
  const merged=Object.assign({},old,ch.patch);
  const flags=_acctReviewFlags(merged);
  // Raees's edit always goes to the owners. An owner's own edit does not flag
  // itself, but does not clear an 'edited' flag still waiting for review.
  if(!sup||((old.reviewFlags||[]).includes('edited')&&!old.reviewedAt))flags.push('edited');
  const edit={at:Date.now(),by:u.by,byName:u.byName,reason:reason.slice(0,200),fields:ch.fields,before:ch.before,after:ch.after};
  const meta={edits:(old.edits||[]).concat([edit]),editedAt:edit.at,editedBy:u.by,reviewFlags:flags,needsReview:flags.length>0&&!old.reviewedAt};
  const data=Object.assign({},ch.patch,meta);
  const fields=Object.keys(data);
  _acctBusy=true;
  try{await _acctFsMask('acct_entries',old._id,data,fields);}
  catch(err){_acctBusy=false;showToast('Edit refused: '+(err.message||err),true);return null;}
  _acctBusy=false;
  for(const k of fields){if(data[k]===undefined)delete old[k];else old[k]=data[k];}
  _acctSort(acctEntries);_acctWhTouched(old);
  _acctLog('Accounts entry edited',`${_acctParticulars(old)} ${_acctPKR(old.amount)} — ${ch.fields.join(', ')} — ${reason}`);
  return {entry:old,change:ch};
}
// After the form's own checks: save, then bring inventory in line if the
// lines changed (only the difference is posted — see _acctStockSync).
async function _acctFinishEdit(old,next){
  const btn=document.getElementById('f-submit');if(btn){btn.disabled=true;btn.textContent='Saving…';}
  const had=(old.lines||[]).some(l=>l.itemCode)||old.stockPosted!==undefined;
  const codes=_acctStockChangedCodes(old,next);
  const r=await _acctSaveEdit(old,next);
  if(!r){if(btn){btn.disabled=false;btn.textContent='Save changes';}return;}
  delete window._acctPhoto['f-photo'];
  window.acctModalClose();
  showToast(_acctIsSuper()?'Entry updated ✓':'Entry updated ✓ — sent to Afnan and Ammar for review');
  _acctRerender();
  if(r.entry.type==='purchase'&&r.change.fields.includes('lines')&&(had||(r.entry.lines||[]).some(l=>l.itemCode))){
    if(codes.length){await _acctStockSync(r.entry,{codes});_acctRerender();}
    if(r.entry.stockPosted)showToast('Inventory brought in line with the change ✓');
  }
}
// How a stored value reads in the edit history. User text is escaped.
function _acctEditVal(k,v,e){
  if(v===null||v===undefined||v==='')return '<i>none</i>';
  switch(k){
    case 'date':return _acctDateLabel(v);
    case 'amount':return _acctPKR(v);
    case 'vendorId':{const vd=_acctVendor(v);return _acctEsc(vd?vd.name:(_acctOutside.some(o=>o._id===v&&!o.moved)?'an outside work vendor':(_acctOutside.find(o=>o._id===v)||{}).name||v));}
    case 'account':case 'toAccount':return _acctEsc(_acctAccountLabel(v));
    case 'source':return _acctEsc(v==='credit'?'On credit':v==='float'?'A float':(_acctIsMoney(v)?_acctAccountLabel(v):v));
    case 'via':return _acctIsBank(v)?_acctEsc(_acctAccountLabel(v))+' transfer':'Physical cash';
    case 'floatId':{const f=_acctById(v);return f?_acctEsc('Float to '+(f.person||'runner')+' · '+_acctDateLabel(f.date)):'another float';}
    case 'photo':return /^https:\/\//.test(v)?'<a class="acct-link" href="'+_acctEsc(v)+'" target="_blank" rel="noopener">a photo</a>':'a photo';
    case 'expense':return 'Expense / service';
    case 'lines':return (v||[]).map(l=>_acctEsc((l.desc||l.itemCode||'line')+' · '+(l.qty||0)+(l.unit?' '+l.unit:'')+' @ '+_acctRatePKR(l.rate))).join('<br>')||'<i>none</i>';
  }
  return _acctEsc(v);
}
const _ACCT_EDIT_LABELS={date:'Date',amount:'Amount',vendorId:'Vendor',payee:'Paid to',person:'Person',account:'Account',toAccount:'To account',via:'Arrived as',source:'Paid via',floatId:'Float',category:'Category',ref:'Ref',note:'Note',photo:'Photo',lines:'Lines',expense:'Kind'};
function _acctEditHistoryHTML(e){
  const eds=(e.edits||[]).slice().reverse();
  if(!eds.length)return '';
  return `<div class="acct-hist"><div class="acct-hist-title">Edit history · ${eds.length}</div>${eds.map(x=>`<div class="acct-hist-row">
    <div class="acct-hist-head"><b>${_acctEsc(x.byName||x.by)}</b> · ${new Date(x.at||0).toLocaleString('en-PK',{day:'2-digit',month:'short',hour:'numeric',minute:'2-digit'})}${x.admin?' <span class="acct-chip">admin</span>':''}</div>
    ${x.reason?`<div class="acct-hist-why">“${_acctEsc(x.reason)}”</div>`:''}
    ${(x.fields||[]).map(k=>`<div class="acct-hist-ch"><span>${_ACCT_EDIT_LABELS[k]||_acctEsc(k)}</span><span class="acct-hist-v">${_acctEditVal(k,(x.before||{})[k],e)} → ${_acctEditVal(k,(x.after||{})[k],e)}</span></div>`).join('')}
  </div>`).join('')}</div>`;
}

/* ════════════════════════ ENTRY DETAIL ════════════════════════ */
window.acctOpenEntry=function(id){
  _acctEditId=null;   // Cancel on an edit form comes back here
  const e=_acctById(id);if(!e){showToast('Entry not found.',true);return;}
  // Why an entry-user cannot edit this one (said once, plainly) — nothing
  // for someone who cannot record entries at all, or for a void.
  const may=_acctCanEntry()&&e.status!=='void',editWhy=may?_acctEditBlock(e):null;
  const fx=_acctEffect(Object.assign({},e,{status:'posted'}));
  const kv=(k,v)=>v?`<div class="acct-kv"><span>${k}</span><b>${v}</b></div>`:'';
  let lines='';
  if(e.expense&&e.lines&&e.lines[0]){
    lines=`<div class="acct-kv-grid" style="margin-top:8px">${kv('Work / service',_acctEsc(e.lines[0].desc||''))}${kv('Amount',_acctPKR(e.lines[0].total))}</div>`;
  }else if(e.lines&&e.lines.length){
    lines=`<table class="acct-table" style="margin-top:10px"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Total</th></tr></thead><tbody>${e.lines.map(l=>`<tr><td class="part">${_acctEsc(l.desc||l.itemCode)}${l.itemCode?` <span class="ref">${_acctEsc(l.itemCode)}</span>`:''}${l.sizes?`<div style="font-size:12px;color:var(--muted)">${Object.entries(l.sizes).map(([k,v])=>k+': '+v).join(' · ')}</div>`:''}</td><td class="num">${l.qty} ${_acctEsc(l.unit||'')}</td><td class="num">${_acctRatePKR(l.rate)}</td><td class="num bal">${_acctPKR(l.total)}</td></tr>`).join('')}</tbody></table>`;
  }
  let float='';
  if(e.type==='float_out'){const f=_acctBalances().floats[e._id];if(f){const left=f.out-f.used-f.back;float=`<div class="acct-kv-grid" style="margin-top:8px">${_acctOutFloats.has(e._id)?'':kv('Spent on bills',_acctPKR(f.used))}${kv('Change returned',_acctPKR(f.back))}${kv('Still to account for',left>0?`<span style="color:var(--accent-urgent)">${_acctPKR(left)}</span>`:(left<0?`<span style="color:var(--accent-urgent)">over by ${_acctPKR(-left)} — owed to ${_acctEsc(f.person)}</span>`:'<span style="color:var(--accent-success)">closed ✓</span>'))}</div>${left>0&&_acctCanEntry()&&e.status!=='void'?`<div style="display:flex;gap:8px;margin-top:8px"><button class="btn-outline" onclick="window.acctModalClose();window.acctForm('purchase',{source:'float:${e._id}',category:_acctById('${e._id}')?.category||''})">Record a bill from it</button><button class="btn-outline" onclick="window.acctModalClose();window.acctForm('float_in',{floatId:'${e._id}'})">Change back</button></div>`:''}`;}}
  const body=`
    <div class="acct-kv-grid">
      ${kv('Type',ACCT_TYPES[e.type]?ACCT_TYPES[e.type].label:e.type)}${kv('Date',_acctDateLabel(e.date))}${kv('Amount',_acctPKR(e.amount))}
      ${kv('Vendor',e.vendorId&&_acctVendorName(e)?`<a class="acct-link" onclick="window.acctModalClose();window.acctOpenVendor('${e.vendorId}')">${_acctEsc(_acctVendorName(e))}</a>`:'')}${kv('Paid to',!e.vendorId&&e.payee?_acctEsc(e.payee)+' <span class="acct-chip">no vendor account</span>':'')}${kv('Person',e.type==='runner_pay'||e.type==='float_out'||e.type==='float_in'?`<a class="acct-link" onclick="window.acctModalClose();window.acctOpenRunner(this.textContent)">${_acctEsc(e.person)}</a>`:_acctEsc(e.person))}
      ${kv('Source / account',_acctEsc(_acctSourceLabel(e)))}${e.toAccount?kv('To',_acctAccountLabel(e.toAccount)):''}
      ${e.src==='wh'?kv('From the warehouse',`Sale ${_acctEsc(e.whOrder||e.ref)} · bill ${_acctPKR(e.whSaleTotal)}${e.whKind==='collected'?' · pay-later bill collected':' · paid at the counter'}${e.whSaleDate?' · '+_acctEsc(_acctDateLabel(e.whSaleDate)):''}${Math.round(e.whSaleTotal||0)!==Math.round(e.amount||0)?` <span class="acct-chip urgent">received ${_acctSigned(Math.round(e.amount||0)-Math.round(e.whSaleTotal||0))} vs the bill</span>`:''}`):''}
      ${kv('Ref',_acctEsc(e.ref))}${kv('Category',e.category?`<a class="acct-link" onclick="window.acctModalClose();window.acctOpenCategory(this.textContent)">${_acctEsc(e.category)}</a>`:'')}${kv('Note',_acctEsc(e.note))}${kv('Added anyway',_acctEsc(e.twinReason))}
      ${kv('Entered by',_acctEsc(e.byName||e.by)+' · '+new Date(e.ts||0).toLocaleString('en-PK'))}
      ${kv('Effect',ACCT_ACCOUNTS.map(a=>fx[a.key]?_acctEsc(a.short)+' '+_acctSigned(fx[a.key]):'').concat([fx.payable?'Owed to vendor '+_acctSigned(fx.payable):'',fx.floatUsed?'Float used '+_acctPKR(fx.floatUsed):'',fx.floatBack?'Float returned '+_acctPKR(fx.floatBack):'',fx.runnerPaid?'Owed to runner '+_acctSigned(-fx.runnerPaid):'']).filter(Boolean).join(' · '))}
      ${e.vendorBillAmount!=null?kv("Vendor's bill",_acctPKR(e.vendorBillAmount)+(Math.round(e.vendorBillAmount)===Math.round(e.amount)?' <span class="acct-chip ok">matches</span>':` <span class="acct-chip urgent">${_acctSigned(Math.round(e.vendorBillAmount)-Math.round(e.amount))} vs ours</span>`)):''}
      ${e.stockPosted===true?kv('Inventory','<span class="acct-chip ok">stock posted ✓</span>'):(ssStockUnposted(e,Date.now())?kv('Inventory',`<span class="acct-chip urgent">not posted</span> ${_acctEsc(e.stockError||'')} ${may?`<button class="btn-outline" style="padding:3px 8px;font-size:12px" onclick="window.acctRetryStock('${e._id}')">Retry</button>`:''}`):'')}
      ${e.status==='pending'?kv('Status','<span class="acct-chip warn">pending confirmation</span>'):''}
      ${e.status==='void'?kv('Status',`<span class="acct-chip">VOID</span> by ${_acctEsc(e.voidedBy)} · ${new Date(e.voidedAt||0).toLocaleString('en-PK')}<br>${_acctEsc(e.voidReason)}`):''}
      ${e.needsReview?kv('Review',e.reviewedAt?`cleared by ${_acctEsc(e.reviewedBy)}`:`<span class="acct-chip urgent">${(e.reviewFlags||[]).join(', ')}</span>`):''}
      ${e.legacyId?kv('Imported','from the old cash ledger'):''}
    </div>
    ${lines}${float}${_acctOutFloats.has(e._id)?`<div class="acct-outnote" style="margin:8px 0 0">${ACCT_OUT_BAL_LINE}</div>`:''}
    ${e.photo?`<a href="${_acctEsc(e.photo)}" target="_blank" rel="noopener" class="acct-photo-link">📎 View attached receipt</a>`:''}
    ${editWhy?`<div class="acct-edit-lock">Can't be edited here: ${_acctEsc(editWhy)}</div>`:''}
    ${_acctEditHistoryHTML(e)}`;
  const foot=[
    e.status==='pending'&&_acctCanEntry()?`<button class="btn-primary" style="width:auto;margin:0;padding:9px 14px" onclick="window.acctConfirmCashIn('${e._id}')">Confirm received</button>`:'',
    e.needsReview&&!e.reviewedAt&&e.status!=='void'&&_acctCanAdmin()?`<button class="btn-outline" onclick="window.acctReview('${e._id}');window.acctModalClose()">Clear review</button>`:'',
    !editWhy&&may?`<button class="btn-outline" onclick="window.acctEditEntry('${e._id}')">Edit…</button>`:'',
    may?`<button class="btn-outline" style="color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.acctVoid('${e._id}')">Void…</button>`:'',
    // A bill generated from a daily log carries its month in meterKey; the
    // PDF is the same one the consumables page prints, reachable from the
    // vendor page's statement through this detail.
    e.meterKey&&e.vendorId?`<button class="btn-outline" onclick="window.acctConsPdf('${e.vendorId}','${_acctEsc(String(e.meterKey).slice(-7))}')">Print log (PDF)</button>`:'',
    _acctIsSuper()?`<button class="btn-outline acct-super" onclick="window.acctAdminEdit('${e._id}')">Edit (admin)…</button><button class="btn-outline acct-super" style="color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.acctAdminDelete('${e._id}')">Delete (admin)…</button>`:'',
    `<button class="btn-outline" onclick="window.acctModalClose()">Close</button>`
  ].filter(Boolean).join('');
  _acctModal(_acctEsc(_acctParticulars(e)),body,foot,{width:620});
};

/* ════════════════════════ ADMIN TOOLS (Afnan + Ammar) ════════════════════════
   Afnan: "put a button in afnan view only to reset + edit + delete record
   of things." The module's standing rule is void-never-edit and
   nothing-is-deleted, and that rule stays for everyone else — these are
   the owner's own correction tools, gated on _acctIsSuper() here and on
   isAcctSuper() in firestore.rules, so a UI leak is not a boundary leak.
   None of them touch inventory: a purchase that posted stock keeps its
   store_transactions rows, and every confirm says so. */
// The fields an admin edit may rewrite. Effects are DERIVED from these at
// render (_acctEffect), so changing an amount or an account re-balances
// every book without a stored balance to fix. `month` follows `date`
// because the loader range-queries on it.
const _ACCT_ADMIN_FIELDS=['date','amount','vendorId','payee','person','account','toAccount','source','category','ref','note'];
window.acctAdminEdit=function(id){
  if(!_acctIsSuper())return;
  const e=_acctById(id);if(!e){showToast('Entry not found.',true);return;}
  const T=ACCT_TYPES[e.type]||{label:e.type};
  // Other is a payment-only choice; offering it on a cash_in would mint money from nowhere
  const accOpts=(sel,other)=>`<option value="">— none —</option>`+ACCT_ACCOUNTS.concat(other?[ACCT_OTHER]:[]).map(a=>`<option value="${a.key}"${sel===a.key?' selected':''}>${_acctEsc(a.label)}</option>`).join('');
  const srcOpts=sel=>[''].concat(ACCT_ACCOUNTS.map(a=>a.key),['credit','float']).map(k=>`<option value="${k}"${(sel||'')===k?' selected':''}>${k||'— none —'}</option>`).join('');
  const body=`
    <div class="acct-alert info" style="cursor:default;margin-bottom:10px">Admin correction of a <b>${_acctEsc(T.label)}</b> entered by ${_acctEsc(e.byName||e.by)}. The change is written in place and logged under your name. ${e.stockPosted===true?'<b>Inventory is not touched</b> — the stock this purchase posted stays as it is.':''}${e.status==='void'?' This entry is VOID; editing does not un-void it.':''} These raw fields are not checked the way a new entry is${_acctEditBlock(e)?'':' — <b>Edit…</b> on the entry is the checked way'}.</div>
    <div class="form-grid">
      <div class="field"><label>Date</label><input id="ae-date" type="date" value="${_acctEsc(e.date||'')}"></div>
      <div class="field"><label>Amount (₨)${e.type==='adjust'?' — signed':''}</label><input id="ae-amount" type="number" inputmode="numeric" value="${Math.round(e.amount||0)}"></div>
      <div class="field"><label>Vendor</label><select id="ae-vendor"><option value="">— none —</option>${acctVendors.slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(v=>`<option value="${v._id}"${e.vendorId===v._id?' selected':''}>${_acctEsc(v.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Paid to (no vendor)</label><input id="ae-payee" value="${_acctEsc(e.payee||'')}"></div>
      <div class="field"><label>Person</label><input id="ae-person" value="${_acctEsc(e.person||'')}"></div>
      <div class="field"><label>Account</label><select id="ae-account">${accOpts(e.account,e.type==='payment'||e.type==='runner_pay')}</select></div>
      <div class="field"><label>To account (transfer)</label><select id="ae-to">${accOpts(e.toAccount)}</select></div>
      <div class="field"><label>Source (purchase)</label><select id="ae-source">${srcOpts(e.source)}</select></div>
      <div class="field"><label>Category</label><input id="ae-category" value="${_acctEsc(e.category||'')}"></div>
      <div class="field"><label>Ref</label><input id="ae-ref" value="${_acctEsc(e.ref||'')}"></div>
      <div class="field" style="grid-column:1/-1"><label>Note</label><input id="ae-note" value="${_acctEsc(e.note||'')}"></div>
      <div class="field" style="grid-column:1/-1"><label>Why (kept in the entry's history)</label><input id="ae-reason" maxlength="200" placeholder="optional"></div>
    </div>`;
  _acctModal('Edit entry (admin)',body,`<button class="btn-outline" onclick="window.acctOpenEntry('${e._id}')">Cancel</button><button class="btn-primary" style="width:auto;margin:0;padding:10px 18px" id="ae-submit" onclick="window.acctAdminSave('${e._id}')">Save changes</button>`,{sticky:true,width:640});
};
// Pure: the patch an admin save writes, from the form's raw values. Only
// the fields that CHANGED are returned, so the activity line names them
// and an untouched entry writes nothing. `month` rides along with `date`.
function _acctAdminPatch(e,vals){
  const p={};
  const date=String(vals.date||'').trim();
  if(date&&date!==e.date){p.date=date;p.month=_acctMonthOf(date);}
  const amt=parseInt(vals.amount);
  if(!isNaN(amt)&&amt!==Math.round(e.amount||0))p.amount=amt;
  const vid=vals.vendorId||null;
  if(vid!==(e.vendorId||null)){p.vendorId=vid;p.vendorName=vid?((_acctVendor(vid)||{}).name||''):'';}
  const str=(k,v)=>{v=String(v||'').trim();if(v!==String(e[k]||''))p[k]=v;};
  str('person',vals.person);str('payee',vals.payee);str('category',vals.category);str('ref',vals.ref);str('note',vals.note);
  const nul=(k,v)=>{v=v||null;if(v!==(e[k]||null))p[k]=v;};
  nul('account',vals.account);nul('toAccount',vals.toAccount);nul('source',vals.source);
  // an expense is one description line whose rate and total ARE the amount
  if(p.amount!=null&&e.expense&&e.lines&&e.lines[0])p.lines=[Object.assign({},e.lines[0],{rate:p.amount,total:p.amount})];
  return p;
}
window.acctAdminSave=async function(id){
  if(!_acctIsSuper())return;
  const e=_acctById(id);if(!e)return;
  const g=k=>{const el=document.getElementById('ae-'+k);return el?el.value:'';};
  const vals={date:g('date'),amount:g('amount'),vendorId:g('vendor'),payee:g('payee'),person:g('person'),account:g('account'),toAccount:g('to'),source:g('source'),category:g('category'),ref:g('ref'),note:g('note')};
  if(vals.date&&vals.date>_acctToday()){showToast('The date cannot be in the future.',true);return;}
  if(e.type!=='adjust'&&!(parseInt(vals.amount)>0)){showToast('Enter an amount above zero.',true);return;}
  const p=_acctAdminPatch(e,vals);
  if(!Object.keys(p).length){showToast('Nothing changed.');window.acctOpenEntry(id);return;}
  // A closed month is inside its checkpoint: an entry moved into one (or
  // changed while in one) would change Cash with nothing in the close to
  // match, and drop out of the loaded window on the next visit. Reopen first.
  const cl=_acctLastClose();const shut=mo=>mo&&(_acctMonthClosed(mo)||(cl&&mo<=cl.month));
  if(shut(e.month)||shut(p.month)){showToast(_acctMonthLabel(shut(e.month)?e.month:p.month)+' is closed — reopen it from Review & close first.',true);return;}
  const u=_acctUser();
  const changed=Object.keys(p).filter(k=>!/^(editedAt|editedBy|month|vendorName|lines)$/.test(k));
  const at=Date.now();
  const hist={at,by:u.by,byName:u.byName,reason:String(g('reason')||'').trim().slice(0,200)||'Admin correction',admin:true,fields:changed,before:{},after:{}};
  for(const k of changed){hist.before[k]=e[k]===undefined?null:e[k];hist.after[k]=p[k]===undefined?null:p[k];}
  Object.assign(p,{editedAt:at,editedBy:u.by,edits:(e.edits||[]).concat([hist])});
  const btn=document.getElementById('ae-submit');if(btn)btn.disabled=true;
  try{await _acctFsMask('acct_entries',id,p,Object.keys(p));}
  catch(err){if(btn)btn.disabled=false;showToast('Edit refused: '+(err.message||err),true);return;}
  Object.assign(e,p);_acctSort(acctEntries);_acctWhTouched(e);
  _acctLog('Accounts entry edited (admin)',`${_acctParticulars(e)} ${_acctPKR(e.amount)} — ${changed.join(', ')}`);
  showToast('Entry updated.');window.acctModalClose();_acctRerender();
};
window.acctAdminDelete=async function(id){
  if(!_acctIsSuper())return;
  const e=_acctById(id);if(!e)return;
  const stock=e.stockPosted===true?'\n\nThis purchase posted stock into inventory. Deleting the money entry does NOT reverse that — correct the Store side by hand if needed.':'';
  if(!confirm(`Delete this ${(ACCT_TYPES[e.type]||{}).label||e.type} of ${_acctPKR(e.amount)} dated ${_acctDateLabel(e.date)} for good?\n\nUnlike a void, a deleted entry leaves NO trace on the ledger. There is no undo.${stock}`))return;
  try{await fsDelete('acct_entries',id);}
  catch(err){showToast('Delete refused: '+(err.message||err),true);return;}
  acctEntries=acctEntries.filter(x=>x._id!==id);_acctWhTouched(e,true);
  _acctLog('Accounts entry deleted (admin)',`${_acctParticulars(e)} ${_acctPKR(e.amount)} · ${_acctDateLabel(e.date)} · entered by ${e.byName||e.by}`);
  showToast('Entry deleted.');window.acctModalClose();_acctRerender();
};
// Delete a vendor (Afnan + Ammar; rules: acct_vendors delete is isAcctSuper()).
// REFUSED while any entry names the vendor — in memory (the live window)
// AND in Firestore (closed months are not loaded), because an entry whose
// vendor is gone drops out of every statement, the payables tile and the
// rate card while still moving Cash. Deactivate is the right tool for a
// vendor with history; delete is for one entered by mistake. A consumable
// vendor's daily meter logs go with it, and the vendor document goes LAST,
// so a refusal part-way leaves the vendor intact and says how far it got.
window.acctVendorDelete=async function(id){
  if(!_acctIsSuper())return;
  const v=_acctVendor(id);if(!v){showToast('Vendor not found.',true);return;}
  const live=acctEntries.filter(e=>e.vendorId===id).length;
  if(live){showToast(`${v.name} has ${live} ledger entr${live===1?'y':'ies'} — delete or void those first, or Deactivate the vendor instead.`,true);return;}
  let older;
  try{older=await fsQueryWhere('acct_entries','vendorId',id,1);}
  catch(err){showToast('Could not check this vendor\'s history ('+(err.message||err)+') — not deleting.',true);return;}
  if(older.length){showToast(`${v.name} has entries in a closed month — Deactivate the vendor instead, or reopen and delete those first.`,true);return;}
  const meterNote=v.kind==='consumable'?'\n\nTheir daily consumable logs are removed with them.':'';
  if(!confirm(`Delete vendor ${v.name} for good?\n\nThey have no ledger entries. The profile, terms and contact details are gone with no undo.${meterNote}`))return;
  let logs=0;
  try{
    if(v.kind==='consumable'){
      const rows=await fsQueryWhere('acct_meter_logs','vendorId',id,1000);
      for(const r of rows){await fsDelete('acct_meter_logs',r._id);logs++;}
    }
    await fsDelete('acct_vendors',id);
  }catch(err){
    showToast(`Delete refused${logs?` after ${logs} log${logs===1?'':'s'}`:''}: ${err.message||err}`,true);return;
  }
  acctVendors=acctVendors.filter(x=>x._id!==id);
  for(const k of Object.keys(_acctMeterCache))if(k.startsWith(id+'|'))delete _acctMeterCache[k];
  _acctLog('Accounts vendor deleted (admin)',`${v.name} · ${v.kind}${logs?` · ${logs} meter log${logs===1?'':'s'} removed`:''}`);
  showToast(`Vendor ${v.name} deleted.`);
  window.acctModalClose();
  if(_acctVendorId===id)_acctVendorId=null;
  window.acctGo('acct-vendors');
};
// Reopen a closed month: delete its checkpoint. Only the LATEST close can
// go — the loader reads from the month after the last close, so reopening
// an earlier one would leave a later checkpoint counting a month that has
// come back into the live ledger. Entries at or before that month reload.
window.acctAdminReopen=async function(month){
  if(!_acctIsSuper())return;
  const last=_acctLastClose();
  if(!last||last.month!==month){showToast('Only the most recently closed month can be reopened.',true);return;}
  if(!confirm(`Reopen ${_acctMonthLabel(month)}?\n\nIts closing checkpoint is deleted, its entries come back into the live ledger, and it can be edited, voided and closed again.`))return;
  try{await fsDelete('acct_closes',month);}
  catch(err){showToast('Reopen refused: '+(err.message||err),true);return;}
  _acctLog('Accounts month reopened (admin)',_acctMonthLabel(month));
  showToast(_acctMonthLabel(month)+' reopened — reloading the ledger…');
  try{await loadAccountsData(true);}catch(_){}
  _acctRerender();
};
// RESET — wipe the module. Entries, daily meter logs and month closes
// always; vendors only when asked (they are the address book, and a reset
// after a test run usually wants to keep them). Every document is removed
// one by one over REST — js/store.js has no batch endpoint — with a live
// count, and the pass stops at the first refusal so a rules problem cannot
// half-empty the ledger silently. Confirmed by typing RESET.
const _ACCT_RESET_COLS=['acct_entries','acct_meter_logs','acct_closes'];
window.acctAdminResetPrompt=function(){
  if(!_acctIsSuper())return;
  const body=`
    <div class="acct-alert urgent" style="cursor:default;margin-bottom:10px"><b>This removes every Store Accounts record.</b> All entries (purchases, payments, cash in, floats, adjustments), every daily consumable log and every month close — for good. Inventory (<code>store_items</code>, <code>store_transactions</code>) is not touched. There is no undo.</div>
    <div class="field" style="margin-bottom:10px"><label><input type="checkbox" id="ar-vendors"> Also remove the vendors</label></div>
    <div class="field"><label>Type <b>RESET</b> to confirm</label><input id="ar-word" autocomplete="off" autofocus></div>
    <div id="ar-progress" style="font-size:13px;color:var(--muted);margin-top:8px;min-height:18px"></div>`;
  _acctModal('Reset Store Accounts (admin)',body,`<button class="btn-outline" onclick="window.acctModalClose()">Cancel</button><button class="btn-primary" id="ar-go" style="width:auto;margin:0;padding:10px 18px;background:var(--accent-urgent)" onclick="window.acctAdminReset()">Reset everything</button>`,{sticky:true,width:560});
};
window.acctAdminReset=async function(){
  if(!_acctIsSuper())return;
  const word=(document.getElementById('ar-word')||{}).value||'';
  if(word.trim()!=='RESET'){showToast('Type RESET to confirm.',true);return;}
  const vendorsToo=!!(document.getElementById('ar-vendors')||{}).checked;
  const cols=_ACCT_RESET_COLS.concat(vendorsToo?['acct_vendors']:[]);
  const btn=document.getElementById('ar-go');if(btn)btn.disabled=true;
  const prog=document.getElementById('ar-progress');const say=t=>{if(prog)prog.textContent=t;};
  let done=0;
  try{
    for(const col of cols){
      say(`Reading ${col}…`);
      const docs=await _fsListAll(col);
      for(const d of docs){await fsDelete(col,d._id);done++;say(`Removed ${done} record${done===1?'':'s'}… (${col})`);}
    }
  }catch(err){
    say('');if(btn)btn.disabled=false;
    showToast(`Reset stopped after ${done} record${done===1?'':'s'}: ${err.message||err}`,true);
    _acctLog('Accounts reset (admin) — stopped',`${done} removed · ${err.message||err}`);
    try{await loadAccountsData(true);}catch(_){}
    _acctRerender();return;
  }
  _acctMeterCache={};
  _acctLog('Accounts reset (admin)',`${done} record${done===1?'':'s'} removed · ${cols.join(', ')}`);
  showToast(`Store Accounts reset — ${done} record${done===1?'':'s'} removed.`);
  window.acctModalClose();
  try{await loadAccountsData(true);}catch(_){}
  _acctRerender();
};
window.acctExportPrompt=function(){
  const b=_acctPeriodBounds();
  const from=b.from<'1900-01-01'?(acctEntries.length?acctEntries[acctEntries.length-1].date:_acctToday()):b.from;
  const to=b.to>'9999-01-01'?_acctToday():(b.to>_acctToday()?_acctToday():b.to);
  _acctModal('Export cash statement',`<div class="form-grid"><div class="field"><label>From</label><input id="x-from" type="date" value="${from}"></div><div class="field"><label>To</label><input id="x-to" type="date" value="${to}" max="${_acctToday()}"></div></div><div style="font-size:13px;color:var(--muted);margin-top:8px">One workbook: Summary (opening / closing per account, payables by vendor) · ${ACCT_ACCOUNTS.map(a=>_acctEsc(a.short)+' book').join(' · ')} · All entries.</div>`,
    `<button class="btn-outline" onclick="window.acctModalClose()">Cancel</button><button class="btn-primary" style="width:auto;margin:0;padding:10px 18px" onclick="window.acctExportStatement(document.getElementById('x-from').value,document.getElementById('x-to').value);window.acctModalClose()">Download .xlsx</button>`,{width:440});
};

/* ════════════════════════ VENDOR WIZARD ════════════════════════ */
// Five questions, branching on the answers, so the profile matches the terms.
window.acctVendorWizard=function(vendorId,presetKind,opts){
  if(!_acctCanEntry()||_acctOutRefuse(vendorId))return;
  const v=vendorId?_acctVendor(vendorId):null;
  _acctWizard={step:0,editing:!!v,id:vendorId||null,then:opts&&opts.then||null,
    data:v?JSON.parse(JSON.stringify(v)):{name:'',kind:presetKind||'',terms:{mode:'',creditDays:30,creditLimit:'',billDay:'',billWeekdays:[],expectedAmount:''},meter:{type:'count',unit:'',rate:'',label:''},contact:{person:'',phone:'',address:''},supplies:[],notes:'',openingBalance:0,openingDate:_acctToday(),active:true}};
  if(!_acctWizard.data.terms)_acctWizard.data.terms={mode:'cash'};
  if(!v&&presetKind&&!_acctWizard.data.terms.mode)_acctWizard.data.terms.mode=_acctWzDefaultMode(presetKind);
  if(!_acctWizard.data.meter)_acctWizard.data.meter={type:'count',unit:'',rate:'',label:''};
  if(!_acctWizard.data.contact)_acctWizard.data.contact={person:'',phone:'',address:''};
  _acctWizardRender();
};
const _ACCT_WZ_STEPS=['Who','What they supply','How you pay','Contact','Opening balance','Check & create'];
function _acctWizardRender(){
  const w=_acctWizard;if(!w)return;const d=w.data;const s=w.step;
  const steps=_ACCT_WZ_STEPS.filter((_,i)=>!(w.editing&&i===4));
  const vis=w.editing&&s>=4?s-1:s; // step index within visible list when editing skips opening balance
  let body=`<div class="acct-steps">${steps.map((t,i)=>`<span class="${i===vis?'on':(i<vis?'done':'')}">${i+1}. ${t}</span>`).join('')}</div>`;
  const radio=(name,opts,val)=>`<div class="acct-radios">${opts.map(o=>`<label class="acct-radio${val===o.key?' on':''}"><input type="radio" name="${name}" value="${o.key}"${val===o.key?' checked':''} onchange="window.acctWzSet('${name}',this.value)"><b>${o.label}</b><span>${o.hint}</span></label>`).join('')}</div>`;
  if(s===0)body+=`<div class="field"><label>Vendor / business name *</label><input id="wz-name" value="${_acctEsc(d.name)}" placeholder="e.g. Karachi Thread House" autofocus></div>`;
  else if(s===1)body+=`<div class="field"><label>What does ${_acctEsc(d.name||'this vendor')} supply? *</label>${radio('kind',ACCT_VENDOR_KINDS,d.kind)}</div>${_acctSeesOutside()?`<div class="field" style="margin-top:12px"><label>Outside work (printing, embroidery, sublimation, garment dye)?</label><select id="wz-outside"><option value="">Decide by the name and the gate passes</option><option value="yes"${d.outside===true?' selected':''}>Yes: hide the bills and balance from Raees and Arfat</option><option value="no"${d.outside===false?' selected':''}>No: Raees sees everything</option></select></div>`:''}`;
  else if(s===2){
    body+=`<div class="field"><label>How do you pay them? *</label>${radio('mode',ACCT_TERM_MODES,d.terms.mode)}</div><div id="wz-terms" class="form-grid" style="margin-top:12px">${_acctWzTermsHTML(d)}</div>`;
    if(d.kind==='consumable')body+=`<div style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px"><div class="field"><label>How is it metered? *</label>${radio('mtype',[{key:'count',label:'Counted',hint:'e.g. bottles delivered per day'},{key:'weighed',label:'Weighed with a return',hint:'e.g. gas: kg delivered minus kg left in the returned cylinder'}],d.meter.type)}</div>
      <div class="form-grid" style="margin-top:10px"><div class="field"><label>Unit *</label><input id="wz-munit" value="${_acctEsc(d.meter.unit)}" placeholder="${d.meter.type==='weighed'?'kg':'bottle'}"></div><div class="field"><label>Rate per unit (₨) *</label><input id="wz-mrate" type="number" inputmode="decimal" min="0" step="any" value="${_acctEsc(d.meter.rate)}" placeholder="0"></div><div class="field" style="grid-column:1/-1"><label>What is it called on the log</label><input id="wz-mlabel" value="${_acctEsc(d.meter.label)}" placeholder="${d.meter.type==='weighed'?'Gas':'Bottled water'}"></div></div></div>`;
  }
  else if(s===3)body+=`<div class="form-grid"><div class="field"><label>Contact person</label><input id="wz-person" value="${_acctEsc(d.contact.person)}"></div><div class="field"><label>Phone</label><input id="wz-phone" type="tel" value="${_acctEsc(d.contact.phone)}" placeholder="03xx-xxxxxxx"></div><div class="field" style="grid-column:1/-1"><label>Address / area</label><input id="wz-address" value="${_acctEsc(d.contact.address)}"></div><div class="field" style="grid-column:1/-1"><label>Product types (comma separated)</label><input id="wz-supplies" value="${_acctEsc((d.supplies||[]).join(', '))}" placeholder="e.g. Thread, Elastic, Labels"></div><div class="field" style="grid-column:1/-1"><label>Notes</label><input id="wz-notes" value="${_acctEsc(d.notes||'')}" placeholder="anything the next person should know"></div></div>`;
  else if(s===4)body+=`<div class="form-grid"><div class="field"><label>Do you already owe them anything today? (₨)</label><input id="wz-opening" type="number" inputmode="numeric" min="0" value="${d.openingBalance||''}" placeholder="0"></div><div class="field"><label>As of</label><input id="wz-opening-date" type="date" value="${_acctEsc(d.openingDate||_acctToday())}" max="${_acctToday()}"></div></div><div style="font-size:13px;color:var(--muted);margin-top:8px">Recorded as an <b>Opening balance</b> entry on the ledger, so the statement starts from a number you can point at.</div>`;
  else if(s===5){
    const kind=(ACCT_VENDOR_KINDS.find(k=>k.key===d.kind)||{}).label||'—';
    body+=`<div class="acct-kv-grid">
      <div class="acct-kv"><span>Name</span><b>${_acctEsc(d.name)}</b></div><div class="acct-kv"><span>Supplies</span><b>${_acctEsc(kind)}</b></div>
      <div class="acct-kv"><span>Terms</span><b>${_acctEsc(_acctTermsLabel(d))}</b></div>
      ${d.kind==='consumable'?`<div class="acct-kv"><span>Meter</span><b>${d.meter.type==='weighed'?'weighed':'counted'} · ${_acctEsc(d.meter.unit)} @ ${_acctPKR(d.meter.rate)}</b></div>`:''}
      <div class="acct-kv"><span>Contact</span><b>${_acctEsc([d.contact.person,d.contact.phone,d.contact.address].filter(Boolean).join(' · ')||'—')}</b></div>
      ${(d.supplies||[]).length?`<div class="acct-kv"><span>Products</span><b>${_acctEsc(d.supplies.join(', '))}</b></div>`:''}
      ${!w.editing?`<div class="acct-kv"><span>Opening balance</span><b>${_acctPKR(d.openingBalance||0)}${d.openingBalance?' as of '+_acctDateLabel(d.openingDate):''}</b></div>`:''}
    </div>
    <div style="font-size:13px;color:var(--muted);margin-top:10px">${d.terms.mode==='credit'?`Purchases from ${_acctEsc(d.name)} will default to <b>on credit</b>; bills older than ${d.terms.creditDays||0} days show as overdue.`:d.terms.mode==='monthly'?`The ledger will remind you when ${_acctEsc(d.name)}'s bill for the month has not been recorded by day ${d.terms.billDay||'—'}.`:d.terms.mode==='weekly'?`The ledger will remind you each ${_acctDaysLabel(_acctBillDays(d.terms))} when ${_acctEsc(d.name)}'s bill has not been recorded since the last one.`:`Purchases from ${_acctEsc(d.name)} will default to <b>paid in cash</b>.`}${d.kind==='consumable'?' A daily log page is created for them under Consumables.':''}</div>`;
  }
  const last=s===5;
  const foot=`${s>0?`<button class="btn-outline" onclick="window.acctWzNav(-1)">← Back</button>`:`<button class="btn-outline" onclick="window.acctModalClose()">Cancel</button>`}<button class="btn-primary" style="width:auto;margin:0;padding:10px 18px" id="wz-next" onclick="window.acctWzNav(1)">${last?(w.editing?'Save profile':'Create vendor'):'Next →'}</button>`;
  _acctModal(w.editing?'Edit vendor profile':'New vendor',body,foot,{sticky:true,width:600});
}
function _acctWzTermsHTML(d){
  const t=d.terms||{};
  if(t.mode==='credit')return `<div class="field"><label>Paid within (days) *</label><input id="wz-days" type="number" min="0" value="${_acctEsc(t.creditDays!=null?t.creditDays:30)}"></div><div class="field"><label>Credit limit (₨, optional)</label><input id="wz-limit" type="number" min="0" value="${_acctEsc(t.creditLimit||'')}" placeholder="warn when the balance passes this"></div>`;
  if(t.mode==='monthly')return `<div class="field"><label>Bill arrives on day *</label><input id="wz-billday" type="number" min="1" max="28" value="${_acctEsc(t.billDay||'')}" placeholder="1–28"></div><div class="field"><label>Typical amount (₨, optional)</label><input id="wz-expected" type="number" min="0" value="${_acctEsc(t.expectedAmount||'')}"></div>`;
  if(t.mode==='weekly'){const on=_acctBillDays(t);return `<div class="field" style="grid-column:1/-1"><label>Bill arrives every * <span style="font-weight:400;color:var(--muted)">(the store's payable days are ticked)</span></label><div style="display:flex;flex-wrap:wrap;gap:6px 14px">${_ACCT_WEEKDAYS.map((n,i)=>`<label style="display:flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" id="wz-wd-${i}"${on.includes(i)?' checked':''}> ${n}</label>`).join('')}</div></div><div class="field"><label>Typical amount (₨, optional)</label><input id="wz-expected" type="number" min="0" value="${_acctEsc(t.expectedAmount||'')}"></div>`;}
  return '';
}
function _acctWzDefaultMode(kind){return (kind==='utility'||kind==='consumable')?'monthly':'';}
window.acctWzSet=function(name,val){
  const d=_acctWizard.data;
  if(name==='kind'){d.kind=val;if(!d.terms.mode)d.terms.mode=_acctWzDefaultMode(val);}
  if(name==='mode'){d.terms.mode=val;const box=document.getElementById('wz-terms');if(box)box.innerHTML=_acctWzTermsHTML(d);}
  if(name==='mtype'){d.meter.type=val;_acctWizardRender();return;}
  document.querySelectorAll(`.acct-radio input[name="${name}"]`).forEach(i=>i.closest('.acct-radio').classList.toggle('on',i.value===val));
};
window.acctWzNav=async function(dir){
  const w=_acctWizard;if(!w)return;const d=w.data;const g=id=>{const el=document.getElementById(id);return el?el.value:'';};
  if(dir>0){
    if(w.step===0){d.name=(g('wz-name')||'').trim();if(!d.name){showToast('Enter the vendor name.',true);return;}
      const dup=acctVendors.find(v=>v._id!==w.id&&(v.name||'').trim().toLowerCase()===d.name.toLowerCase());if(dup){showToast('A vendor with that name already exists.',true);return;}
      if(_acctMovedName(d.name)){showToast(_ACCT_MOVED_NO,true);return;}
      if(!_acctSeesOutside()&&_acctOutName(d.name)){showToast('This is an outside work vendor. '+_ACCT_OUT_NO,true);return;}}
    if(w.step===1&&!d.kind){showToast('Pick what they supply.',true);return;}
    if(w.step===1&&document.getElementById('wz-outside')){const o=g('wz-outside');if(o)d.outside=o==='yes';else delete d.outside;}
    if(w.step===2){
      if(!d.terms.mode){showToast('Pick how you pay them.',true);return;}
      if(d.terms.mode==='credit'){d.terms.creditDays=parseInt(g('wz-days'));if(isNaN(d.terms.creditDays)||d.terms.creditDays<0){showToast('Enter the credit days.',true);return;}d.terms.creditLimit=parseInt(g('wz-limit'))||0;}
      if(d.terms.mode==='monthly'){d.terms.billDay=parseInt(g('wz-billday'));if(!(d.terms.billDay>=1&&d.terms.billDay<=28)){showToast('Bill day must be 1–28.',true);return;}d.terms.expectedAmount=parseInt(g('wz-expected'))||0;}
      if(d.terms.mode==='weekly'){d.terms.billWeekdays=_ACCT_WEEKDAYS.map((_,i)=>i).filter(i=>document.getElementById('wz-wd-'+i)?.checked);if(!d.terms.billWeekdays.length){showToast('Tick at least one day the bill arrives.',true);return;}d.terms.expectedAmount=parseInt(g('wz-expected'))||0;}
      if(d.kind==='consumable'){d.meter.unit=(g('wz-munit')||'').trim();d.meter.rate=parseFloat(g('wz-mrate'));d.meter.label=(g('wz-mlabel')||'').trim()||d.name;if(!d.meter.unit||!(d.meter.rate>=0)){showToast('Enter the unit and rate.',true);return;}}
    }
    if(w.step===3){d.contact={person:(g('wz-person')||'').trim(),phone:(g('wz-phone')||'').trim(),address:(g('wz-address')||'').trim()};d.supplies=String(g('wz-supplies')||'').split(',').map(x=>x.trim()).filter(Boolean);d.notes=(g('wz-notes')||'').trim();}
    if(w.step===4){d.openingBalance=parseInt(g('wz-opening'))||0;d.openingDate=g('wz-opening-date')||_acctToday();if(d.openingBalance&&_acctMonthClosed(_acctMonthOf(d.openingDate))){showToast('That date is in a closed month.',true);return;}}
    if(w.step===5){await _acctWzSave();return;}
    w.step++;if(w.editing&&w.step===4)w.step=5;
  }else{w.step--;if(w.editing&&w.step===4)w.step=3;}
  _acctWizardRender();
};
async function _acctWzSave(){
  const w=_acctWizard;const d=w.data;
  const btn=document.getElementById('wz-next');if(btn){btn.disabled=true;btn.textContent='Saving…';}
  const doc={name:d.name,kind:d.kind,terms:{mode:d.terms.mode,creditDays:d.terms.mode==='credit'?(d.terms.creditDays||0):0,creditLimit:d.terms.mode==='credit'?(d.terms.creditLimit||0):0,billDay:d.terms.mode==='monthly'?(d.terms.billDay||0):0,billWeekdays:d.terms.mode==='weekly'?_acctBillDays(d.terms):[],expectedAmount:(d.terms.mode==='monthly'||d.terms.mode==='weekly')?(d.terms.expectedAmount||0):0},
    meter:d.kind==='consumable'?{type:d.meter.type||'count',unit:d.meter.unit,rate:Number(d.meter.rate)||0,label:d.meter.label||d.name}:null,
    contact:d.contact,supplies:d.supplies||[],notes:d.notes||'',active:d.active!==false,updatedAt:Date.now()};
  if(typeof d.outside==='boolean')doc.outside=d.outside;
  try{
    let id=w.id;
    if(w.editing){
      const old=_acctVendor(id);Object.assign(doc,{openingBalance:old.openingBalance||0,openingDate:old.openingDate||null,createdAt:old.createdAt,createdBy:old.createdBy});
      await fsSet('acct_vendors',id,doc);if(!('outside' in doc))delete old.outside;Object.assign(old,doc);
      showToast('Vendor profile saved ✓');
    }else{
      Object.assign(doc,{openingBalance:d.openingBalance||0,openingDate:d.openingBalance?d.openingDate:null,createdAt:Date.now(),createdBy:_acctUser().by});
      id=await fsAdd('acct_vendors',doc);
      acctVendors.push(Object.assign({},doc,{_id:id}));
      if(d.openingBalance>0){
        const e=Object.assign(_acctBase('opening'),{vendorId:id,vendorName:d.name,amount:d.openingBalance,date:d.openingDate,note:'Opening balance when the vendor was created'});
        await _acctWrite(e,true);
      }
      _acctLog('Vendor created',d.name);
      showToast('Vendor created ✓');
    }
    window.acctModalClose();
    if(w.then)w.then(id);else{_acctVendorId=id;if(String(currentPage).startsWith('acct-'))window.showPage('acct-vendor');}
  }catch(e){showToast('Save failed: '+(e.message||e),true);if(btn){btn.disabled=false;btn.textContent=w.editing?'Save profile':'Create vendor';}}
}

/* ════════════════════════ LEGACY IMPORT (owners) ════════════════════════ */
// Old store_cash_ledger rows → acct_entries, once, keyed by legacyId.
window.acctImportLegacy=async function(){
  if(!_acctCanAdmin())return;
  const log=document.getElementById('acct-import-log');const say=t=>{if(log)log.innerHTML=t;};
  say('Reading the old ledger…');
  let rows,oldVendors,oldCats;
  try{[rows,oldVendors,oldCats]=await Promise.all([fsList('store_cash_ledger',500),fsList('store_cash_vendors',300),fsList('store_cash_categories',300)]);}
  catch(e){say(`<span style="color:var(--accent-urgent)">Could not read the old ledger: ${_acctEsc(e.message||e)}</span>`);return;}
  if(!rows.length){say('The old ledger is empty — nothing to import.');return;}
  const have=new Set(acctEntries.filter(e=>e.legacyId).map(e=>e.legacyId));
  const todo=rows.filter(r=>!have.has(r._id)).sort((a,b)=>(a.ts||0)-(b.ts||0));
  if(!todo.length){say(`All ${rows.length} old entries were already imported.`);return;}
  if(!confirm(`Import ${todo.length} old entries (${rows.length-todo.length} already imported)? Vendors named in them are created if missing.`))return;
  const vendorByName=n=>acctVendors.find(v=>(v.name||'').trim().toLowerCase()===String(n||'').trim().toLowerCase());
  // A money-account key the old ledger carried is kept; anything else
  // (SadaPay, EasyPaisa) is Cash with the original named in the note.
  const accMap=k=>_acctIsMoney(k)?k:'cash';
  const catLabel=id=>{const c=oldCats.find(x=>x._id===id);return c?c.label:(id||'');};
  let n=0,skipped=0;
  for(const r of todo){
    let e=null;const date=r.date||_acctDayStr(new Date(r.ts||Date.now()));const note=[r.note,r.account&&!_acctIsMoney(r.account)?'legacy account: '+r.account:''].filter(Boolean).join(' · ');
    const base=Object.assign(_acctBase('purchase'),{date,month:_acctMonthOf(date),ts:r.ts||Date.now(),by:r.by||'legacy',byName:r.by||'legacy',note,photo:r.billPhoto||r.proofPhoto||null,legacyId:r._id,category:catLabel(r.category)||''});
    let vendor=null;
    if(r.vendorId&&r.vendorId!=='walkin'){const ov=oldVendors.find(x=>x._id===r.vendorId);const nm=ov?ov.name:r.vendorId;vendor=vendorByName(nm);
      if(!vendor){const doc={name:nm,kind:ov&&ov.reimbursePerson?'service':'goods',terms:{mode:'credit',creditDays:30,creditLimit:0,billDay:0,expectedAmount:0},meter:null,contact:{person:'',phone:ov&&ov.phone||'',address:ov&&ov.address||''},supplies:ov&&ov.productTypes||[],notes:'Imported from the old cash ledger',active:true,openingBalance:ov&&ov.openingOutstanding||0,openingDate:null,createdAt:Date.now(),createdBy:_acctUser().by,updatedAt:Date.now()};
        try{const id=await fsAdd('acct_vendors',doc);vendor=Object.assign({},doc,{_id:id});acctVendors.push(vendor);if(doc.openingBalance>0)await _acctWrite(Object.assign(_acctBase('opening'),{vendorId:id,vendorName:nm,amount:doc.openingBalance,date:'2026-01-01',month:'2026-01',note:'Opening outstanding from the old cash ledger'}),true);}catch(_){skipped++;continue;}}}
    const amt=Math.round(r.amount||0);
    switch(r.kind){
      case 'expense':case 'issue':e=Object.assign(base,{type:'purchase',vendorId:vendor?vendor._id:null,vendorName:vendor?vendor.name:(r.payee||''),source:r.account?accMap(r.account):'cash',account:r.account?accMap(r.account):(r.fromFloat?null:'cash'),amount:amt,lines:(r.items&&r.items.length?r.items.map(i=>({itemCode:'',desc:i.name||'',qty:i.qty||1,unit:i.unit||'',rate:i.price||0,total:Math.round(i.total||0)})):[{itemCode:'',desc:catLabel(r.category)||r.note||'Expense',qty:1,unit:'',rate:amt,total:amt}]),person:r.payee||''});
        if(r.fromFloat){e.source='cash';e.account=null;e.note=(e.note?e.note+' · ':'')+'settled from a runner float (legacy)';}break;
      case 'credit_purchase':e=Object.assign(base,{type:'purchase',vendorId:vendor?vendor._id:null,vendorName:vendor?vendor.name:(r.paidBy||''),source:'credit',account:null,amount:amt,lines:(r.items&&r.items.length?r.items.map(i=>({itemCode:'',desc:i.name||'',qty:i.qty||1,unit:i.unit||'',rate:i.price||0,total:Math.round(i.total||0)})):[{itemCode:'',desc:catLabel(r.category)||r.note||'Credit purchase',qty:1,unit:'',rate:amt,total:amt}]),person:r.payee||''});break;
      case 'vendor_payment':e=Object.assign(base,{type:'payment',vendorId:vendor?vendor._id:null,vendorName:vendor?vendor.name:'',account:accMap(r.account),amount:amt,ref:''});break;
      case 'topup':e=Object.assign(base,{type:'cash_in',account:accMap(r.account),via:_acctIsBank(accMap(r.account))?accMap(r.account):'cash',amount:amt,person:''});break;
      case 'transfer':e=Object.assign(base,{type:'transfer',account:accMap(r.account),toAccount:accMap(r.counterAccount),amount:amt});if(e.account===e.toAccount){skipped++;continue;}break;
      case 'settle':e=Object.assign(base,{type:'cash_in',account:accMap(r.account),via:'cash',amount:amt,person:r.payee||'',note:(note?note+' · ':'')+'change returned from a runner float (legacy)'});break;
      case 'adjust':e=Object.assign(base,{type:'adjust',account:accMap(r.account),amount:Math.round(r.amount||0),note:(r.adjustsReason||r.note||'legacy adjustment'),reviewedAt:Date.now(),reviewedBy:_acctUser().by});break;
      case 'income':e=Object.assign(base,{type:'cash_in',account:accMap(r.account),via:'cash',amount:amt});break;
      default:skipped++;continue;
    }
    if(!e.vendorId&&(e.type==='payment')){skipped++;continue;}
    if(e.type==='purchase'&&!e.vendorId){
      let walk=vendorByName('Walk-in / direct');
      if(!walk){try{const doc={name:'Walk-in / direct',kind:'goods',terms:{mode:'cash',creditDays:0,creditLimit:0,billDay:0,expectedAmount:0},meter:null,contact:{person:'',phone:'',address:''},supplies:[],notes:'Purchases with no named vendor (imported)',active:true,openingBalance:0,openingDate:null,createdAt:Date.now(),createdBy:_acctUser().by,updatedAt:Date.now()};const id=await fsAdd('acct_vendors',doc);walk=Object.assign({},doc,{_id:id});acctVendors.push(walk);}catch(_){skipped++;continue;}}
      e.vendorId=walk._id;e.vendorName=walk.name;
    }
    if(_acctMonthClosed(e.month)){skipped++;continue;}
    e.reviewedAt=e.reviewedAt||Date.now();e.reviewedBy=e.reviewedBy||_acctUser().by;   // history, not new work for the queue
    try{const id=await fsAdd('acct_entries',e);acctEntries.push(Object.assign({},e,{_id:id}));n++;say(`Imported ${n} of ${todo.length}…`);}catch(err){skipped++;}
  }
  _acctSort(acctEntries);
  _acctLog('Legacy cash ledger imported',`${n} entries`);
  say(`Done — imported ${n}, skipped ${skipped}.`);
  showToast(`Imported ${n} legacy entries ✓`);
  setTimeout(_acctRerender,600);
};

/* ════════════════════════ HOOKS FROM OTHER MODULES ════════════════════════ */
// A fabric sale on a gate pass (js/gatepass.js) is money in: a cash_in
// against the customer, referenced by the pass id. Returns the row or null;
// the caller says out loud when it is null (the issuer may lack entry rights,
// or the month may be closed) rather than losing a sale silently.
window.acctPostSale=async function(o){
  o=o||{};
  if(!_acctCanEntry())return null;
  try{await loadAccountsData();}catch(_){}
  // Any money-account key is honoured (gatepass.js offers Cash / MCB only —
  // _acctSaleAccounts); anything else falls back to Cash, as before.
  const acc=_acctIsMoney(o.account)?o.account:'cash';
  const e=Object.assign(_acctBase('cash_in'),{account:acc,via:acc,amount:Math.round(o.amount||0),person:String(o.customer||'').trim(),ref:String(o.ref||''),note:String(o.note||''),category:String(o.category||'Fabric sale'),date:/^\d{4}-\d{2}-\d{2}$/.test(o.date||'')?o.date:_acctToday(),saleRef:o.ref||null});
  if(e.amount<=0)return null;
  return _acctWrite(e,true);
};
